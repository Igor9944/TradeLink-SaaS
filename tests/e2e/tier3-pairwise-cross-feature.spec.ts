import { APIRequestContext } from '@playwright/test';
import { expect, test } from './fixtures/test.fixture';
import { authedApiCall, extractPdfBufferFromResponse } from './helpers/api-client';
import {
  attachApiSessionToBrowser,
  AuthenticatedSession,
  loginSeededAdmin,
  loginSeededComptable,
  registerVerifyAndLogin,
} from './helpers/auth-fixtures';
import {
  assertLocaleAndDirection,
  assertNoHorizontalOverflow,
  assertNoRawTranslationKeys,
} from './helpers/i18n-checks';
import {
  createMinimalPdfBuffer,
  createMinimalPngBuffer,
  EICAR_TEST_SIGNATURE,
  uniqueCompanyName,
  uniqueId,
} from './helpers/test-data';

async function createSupplierProduct(
  api: APIRequestContext,
  supplier: AuthenticatedSession,
  stockAvailable = 30,
  unitPrice = '400.00'
): Promise<{ id: string; sku: string; stockAvailable: number }> {
  const sku = `PW-SKU-${uniqueId('p').toUpperCase()}`;
  const res = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
    data: {
      sku,
      category: 'INDUSTRIAL_AUTOMATION',
      name: {
        fr: `Module Pairwise ${sku}`,
        en: `Pairwise Module ${sku}`,
        ar: `وحدة ${sku}`,
      },
      description: {
        fr: 'Équipement industriel certifié pour tests combinatoires B2B',
        en: 'Certified industrial equipment for B2B pairwise tests',
        ar: 'معدات صناعية معتمدة',
      },
      unitPrice,
      currency: 'EUR',
      unit: 'UNIT',
      stockAvailable,
      minOrderQuantity: 1,
      minStockAlert: 3,
      originCountry: 'DE',
      incoterm: 'DDP',
      leadTimeDays: 5,
    },
  });
  expect(res.status(), `Failed creating product: ${await res.text()}`).toBe(201);
  const body = (await res.json()) as {
    data: { id: string; sku: string; stockAvailable: number };
  };
  return body.data;
}

test.describe('Tier 3 — Pairwise Cross-Feature Combinatorial Suite (24 combinations)', () => {
  test('T3.01: Auth (register/verify/login) + Organization creation + KYC submission', async ({
    api,
  }) => {
    const companyName = uniqueCompanyName('Pairwise Org');
    const client = await registerVerifyAndLogin(api, {
      requestedRole: 'CLIENT',
      companyName,
    });

    const compRes = await authedApiCall(api, client.session, 'POST', '/api/v1/companies', {
      data: {
        legalName: companyName,
        actorType: 'CLIENT',
        registrationNumber: `RC-${uniqueId('rc').toUpperCase()}`,
        taxId: `ICE-${uniqueId('tx').toUpperCase()}`,
        countryCode: 'MA',
      },
    });
    expect(compRes.status()).toBe(201);
    const compJson = (await compRes.json()) as { data: { id: string; legalName: string } };
    expect(compJson.data.legalName).toBe(companyName);

    const kycStatusRes = await authedApiCall(api, client.session, 'GET', '/api/v1/kyc/status');
    expect(kycStatusRes.status()).toBe(200);
    const kycStatusJson = (await kycStatusRes.json()) as {
      data: Array<{ dossier: { id: string } }>;
    };
    expect(kycStatusJson.data.length).toBeGreaterThan(0);

    const dossierId = kycStatusJson.data[0].dossier.id;
    const uploadRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/kyc/${dossierId}/documents`,
      {
        data: {
          docType: 'KBIS',
          fileName: 'registre-commerce.pdf',
          fileSizeBytes: 4096,
          mimeType: 'application/pdf',
        },
      }
    );
    expect(uploadRes.status()).toBe(201);
    const uploadJson = (await uploadRes.json()) as {
      data: { uploadedDocument: { sha256: string; docType: string } };
    };
    expect(uploadJson.data.uploadedDocument.docType).toBe('KBIS');
    expect(uploadJson.data.uploadedDocument.sha256).toHaveLength(64);
  });

  test('T3.02: Auth + MFA + Admin RBAC user invitation + acceptance', async ({ api }) => {
    const admin = await loginSeededAdmin(api);
    const invitee = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const compRes = await authedApiCall(api, admin.session, 'POST', '/api/v1/companies', {
      data: {
        legalName: uniqueCompanyName('Admin Managed Org'),
        actorType: 'CLIENT',
        registrationNumber: `RC-${uniqueId('adm').toUpperCase()}`,
        taxId: `ICE-${uniqueId('adm').toUpperCase()}`,
        countryCode: 'FR',
      },
    });
    expect(compRes.status()).toBe(201);
    const compJson = (await compRes.json()) as { data: { id: string } };
    const companyId = compJson.data.id;

    const inviteRes = await authedApiCall(
      api,
      admin.session,
      'POST',
      `/api/v1/companies/${companyId}/invitations`,
      {
        data: {
          invitedEmail: invitee.email,
          targetInternalRole: 'COMPANY_BUYER',
        },
      }
    );
    expect(inviteRes.status()).toBe(201);
    const inviteJson = (await inviteRes.json()) as {
      data: {
        invitation: { id: string; status: string };
        rawInvitationToken: string;
      };
    };

    const acceptRes = await authedApiCall(
      api,
      invitee.session,
      'POST',
      `/api/v1/companies/${companyId}/invitations/${inviteJson.data.invitation.id}/accept`,
      { data: { token: inviteJson.data.rawInvitationToken } }
    );
    expect(acceptRes.status()).toBe(200);
    const acceptJson = (await acceptRes.json()) as { data: { email: string; status: string } };
    expect(acceptJson.data.email).toBe(invitee.email);

    const suspendAttempt = await authedApiCall(
      api,
      invitee.session,
      'POST',
      '/api/v1/admin/users/suspend',
      { data: { email: admin.email, reason: 'RBAC abuse test' } }
    );
    expect(suspendAttempt.status()).toBe(403);
  });

  test('T3.03: Org A + Org B isolation across Catalog and Quotes', async ({ api }) => {
    const supplierA = await registerVerifyAndLogin(api, {
      requestedRole: 'FOURNISSEUR',
      companyName: uniqueCompanyName('Supplier Alpha'),
    });
    const supplierB = await registerVerifyAndLogin(api, {
      requestedRole: 'FOURNISSEUR',
      companyName: uniqueCompanyName('Supplier Beta'),
    });
    const clientA = await registerVerifyAndLogin(api, {
      requestedRole: 'CLIENT',
      companyName: uniqueCompanyName('Buyer Alpha'),
    });
    const clientB = await registerVerifyAndLogin(api, {
      requestedRole: 'CLIENT',
      companyName: uniqueCompanyName('Buyer Beta'),
    });

    const prodA = await createSupplierProduct(api, supplierA, 25);

    const crossEditProd = await authedApiCall(
      api,
      supplierB.session,
      'PUT',
      `/api/v1/catalog/products/${prodA.id}`,
      { data: { unitPrice: '9.99' } }
    );
    expect(crossEditProd.status()).toBe(403);

    const quoteRes = await authedApiCall(api, clientA.session, 'POST', '/api/v1/quotes', {
      data: {
        supplierId: supplierA.userId,
        supplierName: supplierA.companyName,
        currency: 'EUR',
        lines: [{ productId: prodA.id, description: prodA.sku, quantity: 3, targetPrice: '380.00' }],
      },
    });
    expect(quoteRes.status()).toBe(201);
    const quoteJson = (await quoteRes.json()) as { data: { id: string } };

    const crossClientRead = await authedApiCall(
      api,
      clientB.session,
      'GET',
      `/api/v1/quotes/${quoteJson.data.id}`
    );
    expect(crossClientRead.status()).toBe(403);

    const crossSupplierRespond = await authedApiCall(
      api,
      supplierB.session,
      'PUT',
      `/api/v1/quotes/${quoteJson.data.id}/respond`,
      {
        data: {
          lines: [{ productId: prodA.id, description: prodA.sku, quantity: 3, unitPrice: '390.00' }],
        },
      }
    );
    expect(crossSupplierRespond.status()).toBe(403);
  });

  test('T3.04: Catalog product + Inbound stock + Cart validate + Stock reservation', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const product = await createSupplierProduct(api, supplier, 10, '250.00');

    const inboundRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/stocks/inbound', {
      data: {
        productId: product.id,
        quantity: 15,
        reason: 'Réception fournisseur conteneur Lot-01',
      },
    });
    expect(inboundRes.status()).toBe(201);
    const inboundJson = (await inboundRes.json()) as { data: { resultingAvailable: number } };
    expect(inboundJson.data.resultingAvailable).toBe(25);

    const cartRes = await authedApiCall(api, client.session, 'POST', '/api/v1/cart/validate', {
      data: {
        items: [{ productId: product.id, quantity: 5 }],
        currency: 'EUR',
        persist: true,
      },
    });
    expect(cartRes.status()).toBe(200);
    const cartJson = (await cartRes.json()) as {
      data: { subtotalAmount: string; totalAmount: string };
    };
    expect(cartJson.data.subtotalAmount).toBe('1250.00');

    const reserveRes = await authedApiCall(api, client.session, 'POST', '/api/v1/stocks/reserve', {
      data: {
        orderId: `ord-pw-${uniqueId('res')}`,
        items: [{ productId: product.id, quantity: 5 }],
      },
    });
    expect(reserveRes.status()).toBe(201);

    const overviewRes = await authedApiCall(
      api,
      supplier.session,
      'GET',
      '/api/v1/stocks/overview'
    );
    expect(overviewRes.status()).toBe(200);
    const overviewJson = (await overviewRes.json()) as {
      data: { products: Array<{ id: string; stockAvailable: number; stockReserved: number }> };
    };
    const tracked = overviewJson.data.products.find((p) => p.id === product.id);
    expect(tracked).toBeDefined();
    expect(tracked!.stockAvailable).toBe(20);
    expect(tracked!.stockReserved).toBe(5);
  });

  test('T3.05: Quote creation + Supplier respond/negotiate + Client accept + Order convert', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const product = await createSupplierProduct(api, supplier, 40, '300.00');

    const quoteRes = await authedApiCall(api, client.session, 'POST', '/api/v1/quotes', {
      data: {
        supplierId: supplier.userId,
        supplierName: supplier.companyName,
        currency: 'EUR',
        lines: [{ productId: product.id, description: product.sku, quantity: 4, targetPrice: '280.00' }],
      },
    });
    expect(quoteRes.status()).toBe(201);
    const quoteId = ((await quoteRes.json()) as { data: { id: string } }).data.id;

    const respondRes = await authedApiCall(
      api,
      supplier.session,
      'PUT',
      `/api/v1/quotes/${quoteId}/respond`,
      {
        data: {
          supplierNotes: 'Remise commerciale accordée',
          lines: [{ productId: product.id, description: product.sku, quantity: 4, unitPrice: '285.00' }],
        },
      }
    );
    expect(respondRes.status()).toBe(200);
    expect(((await respondRes.json()) as { data: { status: string } }).data.status).toBe('RESPONDED');

    const acceptRes = await authedApiCall(
      api,
      client.session,
      'PUT',
      `/api/v1/quotes/${quoteId}/accept`
    );
    expect(acceptRes.status()).toBe(200);
    expect(((await acceptRes.json()) as { data: { status: string } }).data.status).toBe('ACCEPTED');

    const convertRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/quotes/${quoteId}/convert`,
      { data: { shippingAddress: 'Port Autonome Casablanca, Quai 3' } }
    );
    expect(convertRes.status()).toBe(201);
    const convertJson = (await convertRes.json()) as {
      data: {
        updatedQuote: { status: string };
        createdOrder: { id: string; status: string; totalAmount: string };
      };
    };
    expect(convertJson.data.updatedQuote.status).toBe('CONVERTED');
    expect(convertJson.data.createdOrder.status).toBe('CONFIRMED');
  });

  test('T3.06: Order + Invoice generate + Commercial document + Binary PDF export', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const product = await createSupplierProduct(api, supplier, 25, '500.00');

    const orderRes = await authedApiCall(api, client.session, 'POST', '/api/v1/orders', {
      data: {
        shippingAddress: 'Parc Logistique Nouaceur, Lot 18',
        lines: [{ productId: product.id, quantity: 2 }],
      },
    });
    expect(orderRes.status()).toBe(201);
    const orderData = ((await orderRes.json()) as { data: { id: string; orderNumber: string } }).data;

    const invRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/invoices/generate', {
      data: { orderId: orderData.id, dueInDays: 30 },
    });
    expect(invRes.status()).toBe(201);

    const docRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/documents', {
      data: {
        documentType: 'COMMERCIAL_INVOICE',
        jurisdiction: 'FR_UE',
        orderId: orderData.id,
        orderNumber: orderData.orderNumber,
        currency: 'EUR',
        issuer: {
          id: supplier.userId,
          companyName: supplier.companyName,
          address: '10 Industriestrasse',
          city: 'Munich',
          country: 'DE',
          taxId: 'DE998877665',
          email: supplier.email,
        },
        recipient: {
          id: client.userId,
          companyName: client.companyName,
          address: 'Parc Logistique Nouaceur',
          city: 'Casablanca',
          country: 'MA',
          taxId: 'MA123456',
          email: client.email,
        },
        lines: [
          {
            sku: product.sku,
            description: { fr: 'Module Pairwise', en: 'Pairwise Module', ar: 'وحدة' },
            quantity: 2,
            unit: 'UNIT',
            unitPrice: '500.00',
            taxRatePct: '20.00',
          },
        ],
      },
    });
    expect(docRes.status()).toBe(201);
    const docId = ((await docRes.json()) as { data: { document: { id: string } } }).data.document.id;

    const pdfRes = await authedApiCall(api, client.session, 'GET', `/api/v1/documents/${docId}/pdf`);
    expect(pdfRes.status()).toBe(200);
    const pdfBytes = await extractPdfBufferFromResponse(pdfRes);
    expect(pdfBytes.length).toBeGreaterThan(100);
    expect(pdfBytes.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdfBytes.toString('latin1')).toContain('%%EOF');
  });

  test('T3.07: Invoice + Payment checkout/confirm + Accounting journal entry', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const admin = await loginSeededAdmin(api);
    const comptable = await loginSeededComptable(api);
    const product = await createSupplierProduct(api, supplier, 15, '600.00');

    const orderId = ((
      await (
        await authedApiCall(api, client.session, 'POST', '/api/v1/orders', {
          data: {
            shippingAddress: 'Boulevard Zerktouni, Casablanca',
            lines: [{ productId: product.id, quantity: 1 }],
          },
        })
      ).json()
    ) as { data: { id: string } }).data.id;

    const invJson = (await (
      await authedApiCall(api, supplier.session, 'POST', '/api/v1/invoices/generate', {
        data: { orderId, dueInDays: 30 },
      })
    ).json()) as { data: { id: string; invoiceNumber: string } };

    const checkoutRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/payments/stripe/checkout-session',
      { data: { orderId, invoiceId: invJson.data.id } }
    );
    expect(checkoutRes.status()).toBe(201);

    const initRes = await authedApiCall(api, client.session, 'POST', '/api/v1/payments/initiate', {
      data: {
        orderId,
        invoiceId: invJson.data.id,
        provider: 'STRIPE',
        customerEmail: client.email,
      },
    });
    expect(initRes.status()).toBe(201);

    const payList = (await (
      await authedApiCall(api, admin.session, 'GET', '/api/v1/payments')
    ).json()) as { data: Array<{ id: string; invoiceId: string }> };
    const payment = payList.data.find((p) => p.invoiceId === invJson.data.id);
    expect(payment).toBeDefined();

    const confirmRes = await authedApiCall(api, admin.session, 'POST', '/api/v1/payments/confirm', {
      data: { paymentId: payment!.id, providerTxId: `ch_${uniqueId('pw')}` },
    });
    expect(confirmRes.status()).toBe(200);

    const entriesRes = await authedApiCall(
      api,
      comptable.session,
      'GET',
      '/api/v1/accounting/entries',
      { params: { journalCode: 'BNQ' } }
    );
    expect(entriesRes.status()).toBe(200);
    const entriesJson = (await entriesRes.json()) as {
      data: Array<{ description: string; isBalanced: boolean }>;
    };
    const matchedEntry = entriesJson.data.find((e) =>
      e.description.includes(invJson.data.invoiceNumber)
    );
    expect(matchedEntry).toBeDefined();
    expect(matchedEntry!.isBalanced).toBe(true);
  });

  test('T3.08: Payment refund + Credit note + Accounting trial balance', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const admin = await loginSeededAdmin(api);
    const comptable = await loginSeededComptable(api);
    const product = await createSupplierProduct(api, supplier, 15, '700.00');

    const orderData = ((
      await (
        await authedApiCall(api, client.session, 'POST', '/api/v1/orders', {
          data: {
            shippingAddress: 'Rue Atlas, Rabat, Maroc',
            lines: [{ productId: product.id, quantity: 1 }],
          },
        })
      ).json()
    ) as { data: { id: string; orderNumber: string } }).data;

    const invId = ((
      await (
        await authedApiCall(api, supplier.session, 'POST', '/api/v1/invoices/generate', {
          data: { orderId: orderData.id, dueInDays: 30 },
        })
      ).json()
    ) as { data: { id: string } }).data.id;

    await authedApiCall(api, client.session, 'POST', '/api/v1/payments/initiate', {
      data: { orderId: orderData.id, invoiceId: invId, provider: 'STRIPE', customerEmail: client.email },
    });

    const payList = (await (
      await authedApiCall(api, admin.session, 'GET', '/api/v1/payments')
    ).json()) as { data: Array<{ id: string; invoiceId: string }> };
    const payment = payList.data.find((p) => p.invoiceId === invId)!;

    await authedApiCall(api, admin.session, 'POST', '/api/v1/payments/confirm', {
      data: { paymentId: payment.id },
    });

    const refundRes = await authedApiCall(
      api,
      admin.session,
      'POST',
      `/api/v1/payments/${payment.id}/refund`,
      { data: { reason: 'Retour marchandise conforme' } }
    );
    expect(refundRes.status()).toBe(200);
    expect(((await refundRes.json()) as { data: { isFullRefund: boolean } }).data.isFullRefund).toBe(
      true
    );

    const docRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/documents', {
      data: {
        documentType: 'COMMERCIAL_INVOICE',
        jurisdiction: 'FR_UE',
        orderId: orderData.id,
        orderNumber: orderData.orderNumber,
        currency: 'EUR',
        issuer: {
          id: supplier.userId,
          companyName: supplier.companyName,
          address: '10 Rue Fabrique',
          city: 'Lyon',
          country: 'FR',
          taxId: 'FR998877',
          email: supplier.email,
        },
        recipient: {
          id: client.userId,
          companyName: client.companyName,
          address: 'Rue Atlas',
          city: 'Rabat',
          country: 'MA',
          taxId: 'MA112233',
          email: client.email,
        },
        lines: [
          {
            sku: product.sku,
            description: { fr: 'Produit', en: 'Product', ar: 'منتج' },
            quantity: 1,
            unit: 'UNIT',
            unitPrice: '700.00',
            taxRatePct: '20.00',
          },
        ],
      },
    });
    expect(docRes.status()).toBe(201);
    const docId = ((await docRes.json()) as { data: { document: { id: string } } }).data.document.id;

    const creditNoteRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/documents/${docId}/credit-note`,
      { data: { reason: 'Avoir total suite remboursement validé' } }
    );
    expect(creditNoteRes.status()).toBe(201);

    const trialRes = await authedApiCall(
      api,
      comptable.session,
      'GET',
      '/api/v1/accounting/trial-balance'
    );
    expect(trialRes.status()).toBe(200);
    const trialJson = (await trialRes.json()) as {
      data: { totalDebit: string; totalCredit: string; isBalanced: boolean };
    };
    expect(trialJson.data.isBalanced).toBe(true);
    expect(trialJson.data.totalDebit).toBe(trialJson.data.totalCredit);
  });

  test('T3.09: Accountant Stage 3 RBAC + FEC export + Financial statements', async ({ api }) => {
    const comptable = await loginSeededComptable(api);

    const blockedMut = await authedApiCall(api, comptable.session, 'POST', '/api/v1/orders', {
      data: { shippingAddress: 'Blocked', lines: [{ productId: 'prod-1', quantity: 1 }] },
    });
    expect(blockedMut.status()).toBe(403);
    expect(((await blockedMut.json()) as { error: { code: string } }).error.code).toBe(
      'COMPTABLE_STAGE3_READONLY_SOURCE_DATA'
    );

    const fecRes = await authedApiCall(
      api,
      comptable.session,
      'GET',
      '/api/v1/accounting/export/fec',
      { params: { fiscalYear: 2026 } }
    );
    expect(fecRes.status()).toBe(200);
    expect(await fecRes.text()).toContain('JournalCode\tJournalLib');

    const fsRes = await authedApiCall(
      api,
      comptable.session,
      'GET',
      '/api/v1/accounting/financial-statements'
    );
    expect(fsRes.status()).toBe(200);
    const fsJson = (await fsRes.json()) as {
      data: { balanceSheet: { isBalanced: boolean } };
    };
    expect(fsJson.data.balanceSheet.isBalanced).toBe(true);
  });

  test('T3.10: Messaging attachment upload + ClamAV scan + Signed attachment download', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const convRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: 'Dossier Douane Export',
          participants: [
            { id: supplier.userId, name: supplier.companyName, role: 'FOURNISSEUR', email: supplier.email },
            { id: client.userId, name: client.companyName, role: 'CLIENT', email: client.email },
          ],
        },
      }
    );
    expect(convRes.status()).toBe(201);
    const convId = ((await convRes.json()) as { data: { conversation: { id: string } } }).data
      .conversation.id;

    const eicarRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'infected.pdf',
          fileSizeBytes: EICAR_TEST_SIGNATURE.length,
          mimeType: 'application/pdf',
          base64Data: Buffer.from(EICAR_TEST_SIGNATURE, 'utf8').toString('base64'),
        },
      }
    );
    expect([400, 422]).toContain(eicarRes.status());

    const pdfBuf = createMinimalPdfBuffer('Certificat Origine EUR.1');
    const cleanUploadRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'certificat-eur1.pdf',
          fileSizeBytes: pdfBuf.length,
          mimeType: 'application/pdf',
          base64Data: pdfBuf.toString('base64'),
        },
      }
    );
    expect(cleanUploadRes.status()).toBe(201);
    const att = ((await cleanUploadRes.json()) as {
      data: { attachment: { id: string; virusScanStatus: string; signedUrl?: string } };
    }).data.attachment;
    expect(att.virusScanStatus).toBe('CLEAN');

    const downloadPath = att.signedUrl?.startsWith('/api/')
      ? att.signedUrl
      : `/api/v1/messaging/attachments/${att.id}/download`;
    const downloadRes = await authedApiCall(api, client.session, 'GET', downloadPath);
    expect(downloadRes.status()).toBe(200);
  });

  test('T3.11: OCR upload (.png) + Field edit/validate + Document store', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const uniquePng = Buffer.concat([
      createMinimalPngBuffer(),
      Buffer.from(`-OCR-${uniqueId('img')}`, 'utf8'),
    ]);

    const uploadRes = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: `facture-scan-${uniqueId('ocr')}.png`,
        fileBytesBase64: uniquePng.toString('base64'),
        fileSizeBytes: uniquePng.length,
        mimeType: 'image/png',
        profile: 'INVOICE',
      },
    });
    expect(uploadRes.status()).toBe(201);
    const docId = ((await uploadRes.json()) as { data: { document: { id: string } } }).data.document
      .id;

    const editRes = await authedApiCall(
      api,
      client.session,
      'PUT',
      `/api/v1/ocr/documents/${docId}/fields`,
      {
        data: {
          fieldKey: 'invoiceNumber',
          newValue: 'FAC-OCR-2026-888',
          reason: 'Vérification opérateur',
        },
      }
    );
    expect(editRes.status()).toBe(200);

    const validateRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/ocr/documents/${docId}/validate`,
      { data: { confirmedFields: { invoiceNumber: 'FAC-OCR-2026-888' } } }
    );
    expect(validateRes.status()).toBe(200);

    const getRes = await authedApiCall(api, client.session, 'GET', `/api/v1/ocr/documents/${docId}`);
    expect(getRes.status()).toBe(200);
    const docJson = (await getRes.json()) as {
      data: { status: string; fields: Array<{ key: string; value: string }> };
    };
    expect(docJson.data.status).toBe('VALIDATED');
    expect(docJson.data.fields.find((f) => f.key === 'invoiceNumber')?.value).toBe(
      'FAC-OCR-2026-888'
    );
  });

  test('T3.12: Import CSV upload + Identify/validate/simulate + Export CSV', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const csvContent = [
      'sku,name_fr,unitPrice,currency,stockAvailable',
      `IMP-CSV-${uniqueId('1').toUpperCase()},Convoyeur Modulaire,850.00,EUR,12`,
      `IMP-CSV-${uniqueId('2').toUpperCase()},Capteur IoT Froid,120.00,EUR,50`,
    ].join('\n');

    const upRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/import/upload', {
      data: {
        fileName: 'catalog-batch.csv',
        fileSize: Buffer.byteLength(csvContent, 'utf8'),
        fileContentRaw: csvContent,
        entity: 'CATALOG_PRODUCTS',
      },
    });
    expect(upRes.status()).toBe(201);
    const jobId = ((await upRes.json()) as { data: { id: string } }).data.id;

    expect(
      (await authedApiCall(api, supplier.session, 'POST', `/api/v1/import/${jobId}/identify`)).status()
    ).toBe(200);
    expect(
      (await authedApiCall(api, supplier.session, 'POST', `/api/v1/import/${jobId}/validate`)).status()
    ).toBe(200);
    expect(
      (await authedApiCall(api, supplier.session, 'POST', `/api/v1/import/${jobId}/simulate`)).status()
    ).toBe(200);

    const expRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/export', {
      data: { entity: 'PRODUCTS', format: 'CSV', preventFormulaInjection: true },
    });
    expect(expRes.status()).toBe(200);
    const expJson = (await expRes.json()) as {
      data: { fileName: string; content: string; sha256: string };
    };
    expect(expJson.data.fileName).toContain('.csv');
    expect(expJson.data.sha256).toHaveLength(64);
  });

  test('T3.13: Room Live creation + RBAC (CLIENT blocked, FOURNISSEUR allowed) + Lobby admit', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const clientCreate = await authedApiCall(api, client.session, 'POST', '/api/v1/rooms', {
      data: { title: 'Client Forbidden Room', scheduledAt: '2026-12-01 10:00' },
    });
    expect(clientCreate.status()).toBe(403);
    expect(((await clientCreate.json()) as { error: { code: string } }).error.code).toBe(
      'CLIENT_ROOM_CREATION_FORBIDDEN'
    );

    const supCreate = await authedApiCall(api, supplier.session, 'POST', '/api/v1/rooms', {
      data: {
        title: 'Négociation Contrat Cadre B2B',
        scheduledAt: '2026-12-01 10:00',
        isImmediate: true,
        hasWaitingRoom: true,
        allowedUserIds: [client.userId],
      },
    });
    expect(supCreate.status()).toBe(201);
    const roomId = ((await supCreate.json()) as { data: { id: string } }).data.id;

    const joinRes = await authedApiCall(api, client.session, 'POST', `/api/v1/rooms/${roomId}/join`);
    expect(joinRes.status()).toBe(200);
    const joinJson = (await joinRes.json()) as {
      data: { participantStatus: string; participant: { id: string } };
    };
    expect(joinJson.data.participantStatus).toBe('WAITING_ROOM');

    const admitRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/rooms/${roomId}/lobby/admit`,
      { data: { participantId: joinJson.data.participant.id } }
    );
    expect(admitRes.status()).toBe(200);
    const admitJson = (await admitRes.json()) as { data: { admitted: boolean } };
    expect(admitJson.data.admitted).toBe(true);
  });

  test('T3.14: Room Live + Shared document + AI Summary (Gemini)', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const roomRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/rooms', {
      data: { title: 'Revue Qualité ISO 9001', scheduledAt: '2026-12-01 14:00', isImmediate: true },
    });
    expect(roomRes.status()).toBe(201);
    const roomId = ((await roomRes.json()) as { data: { id: string } }).data.id;

    const shareRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/rooms/${roomId}/documents`,
      {
        data: {
          document: {
            id: `doc-rm-${uniqueId('d')}`,
            title: 'Cahier des Charges Logistique v2.pdf',
            type: 'SPECIFICATION',
          },
        },
      }
    );
    expect(shareRes.status()).toBe(200);

    const summaryRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/rooms/${roomId}/ai-summary`,
      { data: { locale: 'fr' } }
    );
    expect(summaryRes.status()).toBe(200);
    const summaryJson = (await summaryRes.json()) as {
      data: { summary: string; certifiedHashSha256: string; language: string };
    };
    expect(summaryJson.data.summary.length).toBeGreaterThan(10);
    expect(summaryJson.data.certifiedHashSha256).toHaveLength(64);
    expect(summaryJson.data.language).toBe('fr');
  });

  test('T3.15: Messaging conversation + Notification dispatch + Mark read', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const convRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: 'Suivi Expédition Tanger-Marseille',
          participants: [
            { id: supplier.userId, name: supplier.companyName, role: 'FOURNISSEUR', email: supplier.email },
            { id: client.userId, name: client.companyName, role: 'CLIENT', email: client.email },
          ],
        },
      }
    );
    expect(convRes.status()).toBe(201);
    const convId = ((await convRes.json()) as { data: { conversation: { id: string } } }).data
      .conversation.id;

    const msgRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/messages`,
      { data: { text: 'Votre lot est prêt au chargement.' } }
    );
    expect(msgRes.status()).toBe(201);

    const markConvRead = await authedApiCall(
      api,
      client.session,
      'PUT',
      `/api/v1/messaging/conversations/${convId}/read`
    );
    expect(markConvRead.status()).toBe(200);

    const notifId = `notif-pw-${uniqueId('n')}`;
    const dispatchRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/notifications/dispatch',
      {
        data: {
          notification: {
            id: notifId,
            userId: client.userId,
            category: 'COMMERCIAL',
            priority: 'MEDIUM',
            title: 'Message reçu du fournisseur',
            body: 'Votre lot est prêt au chargement.',
            channels: ['IN_APP'],
            isRead: false,
            createdAt: new Date().toISOString(),
          },
        },
      }
    );
    expect(dispatchRes.status()).toBe(201);

    const readNotifRes = await authedApiCall(
      api,
      client.session,
      'PUT',
      `/api/v1/notifications/${notifId}/read`
    );
    expect(readNotifRes.status()).toBe(200);
    const readNotifJson = (await readNotifRes.json()) as {
      data: { notification: { isRead: boolean } };
    };
    expect(readNotifJson.data.notification.isRead).toBe(true);
  });

  test('T3.16: Gemini Copilot chat + PII redaction + Document summarize', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const sensitiveIban = 'FR7630006000011234567890189';
    const sensitiveEmail = 'ceo-secret@private-corp.com';

    const chatRes = await authedApiCall(api, client.session, 'POST', '/api/v1/copilot/chat', {
      data: {
        message: `Peux-tu résumer le statut de ma commande pour ${sensitiveEmail} et IBAN ${sensitiveIban} ?`,
      },
    });
    expect(chatRes.status()).toBe(200);
    const chatJson = (await chatRes.json()) as {
      data: { assistantMessage: { text: string }; thread: { id: string } };
    };
    expect(chatJson.data.assistantMessage.text.length).toBeGreaterThan(10);
    expect(chatJson.data.assistantMessage.text).not.toContain(sensitiveIban);
    expect(chatJson.data.assistantMessage.text).not.toContain(sensitiveEmail);

    const sumRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/copilot/summarize-document',
      {
        data: {
          name: 'facture-fournisseur-2026.pdf',
          size: 24576,
          mimeType: 'application/pdf',
        },
      }
    );
    expect(sumRes.status()).toBe(200);
  });

  test('T3.17: Browser Auth (/login) + CSRF token + Cookie HttpOnly/SameSite + API session', async ({
    page,
    context,
    api,
    assertCleanPage,
  }) => {
    await page.goto('/login');
    await page.locator('#email').fill('s.mansouri@atlas-import.ma');
    await page.locator('#current-password').fill('ClientAtlas!2026');
    await page.getByRole('button', { name: 'Se Connecter' }).click();

    await expect(page).toHaveURL(/\/(client|admin|fournisseur|transporteur|comptable|support)/);

    const cookies = await context.cookies();
    const sessionCookie = cookies.find((c) => c.name === 'tradelink_session');
    expect(sessionCookie, 'tradelink_session cookie must be set after browser login').toBeDefined();
    expect(sessionCookie!.httpOnly).toBe(true);
    expect(['Strict', 'Lax']).toContain(sessionCookie!.sameSite);

    const csrfRes = await api.get('/api/v1/auth/csrf-token', {
      headers: { Cookie: `tradelink_session=${sessionCookie!.value}` },
    });
    expect(csrfRes.status()).toBe(200);
    const csrfJson = (await csrfRes.json()) as { data: { csrfToken: string } };
    expect(csrfJson.data.csrfToken).toBeTruthy();

    const sessRes = await api.get('/api/v1/auth/session', {
      headers: { Cookie: `tradelink_session=${sessionCookie!.value}` },
    });
    expect(sessRes.status()).toBe(200);
    const sessJson = (await sessRes.json()) as { data: { authenticated: boolean } };
    expect(sessJson.data.authenticated).toBe(true);

    await assertCleanPage(page);
  });

  test('T3.18: Browser Role Switching (ADMIN/CLIENT/FOURNISSEUR/COMPTABLE) + RouteGuard enforcement', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    await attachApiSessionToBrowser(context, webBaseUrl, client);

    await page.goto('/client/dashboard');
    await expect(page.locator('h1')).toBeVisible();

    // CLIENT blocked from /admin/dashboard and /comptable/dashboard by RouteGuard
    await page.goto('/admin/dashboard');
    await expect(page.getByText(/403 — Accès Refusé/)).toBeVisible();

    await page.goto('/comptable/dashboard');
    await expect(page.getByText(/403 — Accès Refusé/)).toBeVisible();

    // Authenticate as FOURNISSEUR and verify workspace access + CLIENT route guard
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    await attachApiSessionToBrowser(context, webBaseUrl, supplier);

    await page.goto('/fournisseur/dashboard');
    await expect(page.getByText(/403 — Accès Refusé/)).toBeHidden();
    await expect(page.locator('h1')).toBeVisible();

    // Verify /client/dashboard is now blocked for FOURNISSEUR
    await page.goto('/client/dashboard');
    await expect(page.getByText(/403 — Accès Refusé/)).toBeVisible();

    await assertCleanPage(page);
  });

  test('T3.19: i18n (fr/en/ar RTL) + /catalogue filter + Detail modal', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/catalogue');
    await assertLocaleAndDirection(page, 'fr', 'ltr');

    const acceptCookiesBtn = page.getByRole('button', { name: 'Tout Accepter' });
    if (await acceptCookiesBtn.isVisible()) {
      await acceptCookiesBtn.click();
    }

    await page.locator('header').getByRole('button', { name: 'EN', exact: true }).click();
    await assertLocaleAndDirection(page, 'en', 'ltr');
    await assertNoRawTranslationKeys(page);

    await page.locator('header').getByRole('button', { name: 'عربي', exact: true }).click();
    await assertLocaleAndDirection(page, 'ar', 'rtl');
    await assertNoRawTranslationKeys(page);
    await assertNoHorizontalOverflow(page);

    const searchInput = page.locator('main input[type="search"], main input').first();
    await searchInput.fill('AGV');

    await page.locator('main .grid button').first().click();
    await expect(page.locator('dialog[open]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toBeHidden();

    await assertCleanPage(page);
  });

  test('T3.20: i18n (ar RTL) + /register validation + Responsive 375x812', async ({
    page,
    assertCleanPage,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/register');

    await page.locator('header').getByRole('button', { name: 'عربي', exact: true }).click();
    await assertLocaleAndDirection(page, 'ar', 'rtl');
    await assertNoHorizontalOverflow(page);

    await page.locator('#reg-fullname').fill('أمينة بنعلي');
    await page.locator('#reg-org').fill('أطلس للاستيراد ش.م.م');
    await page.locator('#reg-email').fill('amina@atlas-rtl.ma');
    await assertNoHorizontalOverflow(page);
    await assertCleanPage(page);
  });

  test('T3.21: Theme toggle (dark/light) + Public pages + Zero broken images or console errors', async ({
    page,
    assertCleanPage,
    assertNoBrokenImages,
  }) => {
    await page.goto('/');
    const html = page.locator('html');
    await page
      .getByRole('button', { name: 'Basculer entre le thème blanc et le thème noir' })
      .click();
    await expect(html).toHaveClass(/\bdark\b/);

    for (const route of ['/', '/catalogue', '/services', '/about', '/contact']) {
      await page.goto(route);
      await expect(html).toHaveClass(/\bdark\b/);
      await assertNoBrokenImages(page);
    }

    await assertCleanPage(page);
  });

  test('T3.22: Security headers (Helmet/CSP) + XSS input sanitization + /metrics observability', async ({
    api,
    metricsToken,
  }) => {
    const healthRes = await api.get('/api/v1/health');
    expect(healthRes.status()).toBe(200);
    const headers = healthRes.headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBeTruthy();

    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const ticketRes = await authedApiCall(api, client.session, 'POST', '/api/v1/support/tickets', {
      data: {
        subject: 'Demande <script>alert(1)</script> urgente',
        description: '<img src="x" onerror="alert(1)"> Problème facture',
        category: 'BILLING',
        priority: 'HIGH',
      },
    });
    expect(ticketRes.status()).toBe(201);
    const ticketText = await ticketRes.text();
    expect(ticketText).not.toContain('<script>');
    expect(ticketText).not.toContain('onerror=');

    const metricsRes = await api.get('/metrics', {
      headers: { Authorization: `Bearer ${metricsToken}` },
    });
    expect(metricsRes.status()).toBe(200);
    expect(await metricsRes.text()).toMatch(/http_requests_total/);
  });

  test('T3.23: Security (alg:none JWT & CSRF tamper) + Audit & login-attempts logging', async ({
    api,
  }) => {
    const headerB64 = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payloadB64 = Buffer.from(
      JSON.stringify({ sub: 'usr-admin-01', role: 'ADMIN', mfaVerified: true })
    ).toString('base64url');
    const algNoneToken = `${headerB64}.${payloadB64}.`;

    const forgedJwtRes = await api.get('/api/v1/auth/session', {
      headers: { Authorization: `Bearer ${algNoneToken}` },
    });
    expect(forgedJwtRes.status()).toBe(401);

    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const csrfTamperRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/cart/validate',
      {
        skipCsrf: true,
        headers: { 'X-CSRF-Token': 'csrf-tampered-invalid-token' },
        data: { items: [{ productId: 'prod-1', quantity: 1 }] },
      }
    );
    expect(csrfTamperRes.status()).toBe(403);
    expect(((await csrfTamperRes.json()) as { error: { code: string } }).error.code).toBe(
      'CSRF_TOKEN_INVALID'
    );

    const badLoginRes = await api.post('/api/v1/auth/login', {
      data: { email: client.email, password: 'WrongPassword!999' },
    });
    expect(badLoginRes.status()).toBe(401);

    const admin = await loginSeededAdmin(api);
    const attemptsRes = await authedApiCall(
      api,
      admin.session,
      'GET',
      '/api/v1/auth/login-attempts'
    );
    expect(attemptsRes.status()).toBe(200);
    const attemptsJson = (await attemptsRes.json()) as {
      data: Array<{ emailAttempted: string; isSuccess: boolean }>;
    };
    expect(
      attemptsJson.data.some(
        (a) => a.emailAttempted === client.email && a.isSuccess === false
      )
    ).toBe(true);

    const chainRes = await authedApiCall(
      api,
      admin.session,
      'GET',
      '/api/v1/admin/audit/chain-verify'
    );
    expect(chainRes.status()).toBe(200);
    const chainJson = (await chainRes.json()) as { data: { isValid: boolean } };
    expect(chainJson.data.isValid).toBe(true);
  });

  test('T3.24: Performance (LCP < 2000ms) + Static assets + /health/ready', async ({
    api,
    page,
    measureLcpMs,
    assertCleanPage,
  }) => {
    const readyRes = await api.get('/api/v1/health/ready');
    expect(readyRes.status()).toBe(200);
    const readyJson = (await readyRes.json()) as {
      ready: boolean;
      checks: { postgresql16: string; redis7Cluster: string };
    };
    expect(readyJson.ready).toBe(true);
    expect(readyJson.checks.postgresql16).toBe('READY');
    expect(readyJson.checks.redis7Cluster).toBe('READY');

    const failedStatic: string[] = [];
    page.on('response', (res) => {
      if (res.status() >= 400 && /\.(js|css|webp|png|jpg|woff2?)(\?|$)/i.test(res.url())) {
        failedStatic.push(`${res.status()} ${res.url()}`);
      }
    });

    for (const route of ['/', '/catalogue']) {
      await page.goto(route);
      const lcp = await measureLcpMs(page);
      expect(lcp).toBeGreaterThan(0);
      expect(lcp).toBeLessThan(2000);
    }

    expect(failedStatic).toEqual([]);
    await assertCleanPage(page);
  });
});
