import crypto from 'node:crypto';
import { APIRequestContext } from '@playwright/test';
import { expect, test } from './fixtures/test.fixture';
import { authedApiCall } from './helpers/api-client';
import {
  AuthenticatedSession,
  loginSeededAdmin,
  loginSeededComptable,
  registerVerifyAndLogin,
} from './helpers/auth-fixtures';
import { uniqueCompanyName, uniqueId } from './helpers/test-data';

async function createSupplierProduct(
  api: APIRequestContext,
  supplier: AuthenticatedSession,
  overrides: {
    sku?: string;
    nameFr?: string;
    unitPrice?: string;
    stockAvailable?: number;
    minOrderQuantity?: number;
  } = {}
): Promise<{ id: string; sku: string; stockAvailable: number }> {
  const sku = overrides.sku ?? `E2E-SKU-${uniqueId('p').toUpperCase()}`;
  const res = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
    data: {
      sku,
      category: 'INDUSTRIAL_AUTOMATION',
      name: {
        fr: overrides.nameFr ?? `Équipement Industriel ${sku}`,
        en: `Industrial Equipment ${sku}`,
        ar: `معدات صناعية ${sku}`,
      },
      description: {
        fr: 'Module industriel certifié CE pour chaîne logistique B2B',
        en: 'CE certified industrial module for B2B supply chain',
        ar: 'وحدة صناعية معتمدة لسلسلة الإمداد',
      },
      unitPrice: overrides.unitPrice ?? '1250.00',
      currency: 'EUR',
      unit: 'UNIT',
      stockAvailable: overrides.stockAvailable ?? 40,
      minOrderQuantity: overrides.minOrderQuantity ?? 1,
      minStockAlert: 5,
      originCountry: 'DE',
      incoterm: 'DDP',
      leadTimeDays: 7,
    },
  });
  expect(res.status(), `Product creation failed: ${await res.text()}`).toBe(201);
  const body = (await res.json()) as {
    data: { id: string; sku: string; stockAvailable: number };
  };
  return body.data;
}

async function fetchUserFirstKycDossierId(
  api: APIRequestContext,
  auth: AuthenticatedSession
): Promise<string> {
  const res = await authedApiCall(api, auth.session, 'GET', '/api/v1/kyc/status');
  expect(res.status()).toBe(200);
  const json = (await res.json()) as {
    data: Array<{ dossier: { id: string; userId: string; status: string } }>;
  };
  expect(Array.isArray(json.data)).toBe(true);
  expect(
    json.data.length,
    `Expected at least one KYC dossier for ${auth.email} via /api/v1/kyc/status`
  ).toBeGreaterThan(0);
  return json.data[0].dossier.id;
}

test.describe('Tier 2 — Business Boundary, Corner & RBAC/Tenant (F9, F10, F11, F12 & Pagination)', () => {
  // =========================================================================
  // F9: KYC Module Boundaries & Security (5 tests)
  // =========================================================================

  test('F9.1: empty or missing KYC document fields are rejected with 400', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const missingFieldsRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/kyc/kyc-boundary-01/documents',
      { data: {} }
    );
    expect(missingFieldsRes.status()).toBe(400);
    const missingBody = (await missingFieldsRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(missingBody.success).toBe(false);
    expect(missingBody.error.code).toBe('VALIDATION_KYC_UPLOAD_FIELDS');

    const emptyStringsRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/kyc/kyc-boundary-01/documents',
      { data: { docType: '', fileName: '' } }
    );
    expect(emptyStringsRes.status()).toBe(400);
    const emptyBody = (await emptyStringsRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(emptyBody.success).toBe(false);
    expect(emptyBody.error.code).toBe('VALIDATION_KYC_UPLOAD_FIELDS');
  });

  test('F9.2: non-admin users (CLIENT & FOURNISSEUR) cannot approve or reject KYC dossiers (403)', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    for (const actor of [client, supplier]) {
      const approveRes = await authedApiCall(
        api,
        actor.session,
        'PUT',
        '/api/v1/kyc/kyc-target-01/decision',
        { data: { decision: 'VALIDATED' } }
      );
      expect(approveRes.status()).toBe(403);
      const approveJson = (await approveRes.json()) as {
        success: boolean;
        error: { code: string };
      };
      expect(approveJson.success).toBe(false);
      expect(approveJson.error.code).toBe('RBAC_FORBIDDEN_ROLE');

      const rejectRes = await authedApiCall(
        api,
        actor.session,
        'PUT',
        '/api/v1/kyc/kyc-target-01/decision',
        { data: { decision: 'REJECTED', reason: 'Tentative non autorisée' } }
      );
      expect(rejectRes.status()).toBe(403);
    }
  });

  test('F9.3: invalid KYC decision status or rejection without mandatory reason returns 400', async ({
    api,
  }) => {
    const admin = await loginSeededAdmin(api);

    const invalidStatusRes = await authedApiCall(
      api,
      admin.session,
      'PUT',
      '/api/v1/kyc/kyc-target-01/decision',
      { data: { decision: 'FORCE_APPROVE_NOW' } }
    );
    expect(invalidStatusRes.status()).toBe(400);
    const invalidJson = (await invalidStatusRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(invalidJson.success).toBe(false);
    expect(invalidJson.error.code).toBe('VALIDATION_INVALID_KYC_DECISION');

    const shortReasonRes = await authedApiCall(
      api,
      admin.session,
      'PUT',
      '/api/v1/kyc/kyc-target-01/decision',
      { data: { decision: 'REJECTED', reason: 'bad' } }
    );
    expect(shortReasonRes.status()).toBe(400);
    const shortReasonJson = (await shortReasonRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(shortReasonJson.success).toBe(false);
    expect(shortReasonJson.error.code).toBe('VALIDATION_KYC_REJECTION_REASON_REQUIRED');
  });

  test('F9.4: cross-org KYC preview and admin comment attempts return 403', async ({ api }) => {
    const orgAUser = await registerVerifyAndLogin(api, {
      requestedRole: 'CLIENT',
      companyName: uniqueCompanyName('OrgA KYC'),
    });
    const orgBUser = await registerVerifyAndLogin(api, {
      requestedRole: 'CLIENT',
      companyName: uniqueCompanyName('OrgB KYC'),
    });

    const dossierIdA = await fetchUserFirstKycDossierId(api, orgAUser);

    const uploadRes = await authedApiCall(
      api,
      orgAUser.session,
      'POST',
      `/api/v1/kyc/${dossierIdA}/documents`,
      {
        data: {
          docType: 'KBIS',
          fileName: 'kbis-org-a.pdf',
          fileSizeBytes: 2048,
          mimeType: 'application/pdf',
        },
      }
    );
    expect(uploadRes.status()).toBe(201);
    const uploadJson = (await uploadRes.json()) as {
      data: { uploadedDocument: { id: string } };
    };
    const docId = uploadJson.data.uploadedDocument.id;

    const crossPreviewRes = await authedApiCall(
      api,
      orgBUser.session,
      'GET',
      `/api/v1/kyc/${dossierIdA}/documents/${docId}/preview`
    );
    expect(crossPreviewRes.status()).toBe(403);
    const previewErr = (await crossPreviewRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(previewErr.success).toBe(false);
    expect(previewErr.error.code).toBe('RESOURCE_OWNERSHIP_VIOLATION');

    const crossCommentRes = await authedApiCall(
      api,
      orgBUser.session,
      'POST',
      `/api/v1/kyc/${dossierIdA}/comments`,
      { data: { comment: 'Commentaire inter-organisation non autorisé' } }
    );
    expect(crossCommentRes.status()).toBe(403);
  });

  test('F9.5: resubmitting and reactivating a rejected KYC dossier transitions cleanly to pending review then validated', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const admin = await loginSeededAdmin(api);

    const dossierId = await fetchUserFirstKycDossierId(api, client);

    const rejectRes = await authedApiCall(
      api,
      admin.session,
      'PUT',
      `/api/v1/kyc/${dossierId}/decision`,
      {
        data: {
          decision: 'REJECTED',
          reason: 'Extrait KBIS périmé de plus de 3 mois',
        },
      }
    );
    expect(rejectRes.status()).toBe(200);
    const rejectJson = (await rejectRes.json()) as {
      data: { dossier: { status: string } };
    };
    expect(rejectJson.data.dossier.status).toBe('REJECTED');

    const reactivateRes = await authedApiCall(
      api,
      admin.session,
      'POST',
      `/api/v1/kyc/${dossierId}/reactivate`,
      { data: { reason: 'Nouveau justificatif conforme soumis par le client' } }
    );
    expect(reactivateRes.status()).toBe(200);
    const reactivateJson = (await reactivateRes.json()) as {
      data: { dossier: { status: string } };
    };
    expect(reactivateJson.data.dossier.status).toBe('SUBMITTED_IN_TIME_PENDING_REVIEW');

    const validateRes = await authedApiCall(
      api,
      admin.session,
      'PUT',
      `/api/v1/kyc/${dossierId}/decision`,
      { data: { decision: 'VALIDATED', reason: 'Pièces conformes après réactivation' } }
    );
    expect(validateRes.status()).toBe(200);
    const validateJson = (await validateRes.json()) as {
      data: { dossier: { status: string } };
    };
    expect(validateJson.data.dossier.status).toBe('VALIDATED');
  });

  // =========================================================================
  // F10: Catalog & Stocks Boundaries & Isolation (5 tests)
  // =========================================================================

  test('F10.1: duplicate product SKU is rejected with 409 or 400', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const sharedSku = `DUP-SKU-${uniqueId('s').toUpperCase()}`;

    await createSupplierProduct(api, supplier, { sku: sharedSku });

    const dupRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: sharedSku,
        category: 'INDUSTRIAL_AUTOMATION',
        name: { fr: 'Produit Doublon', en: 'Duplicate Product', ar: 'منتج مكرر' },
        description: { fr: 'Test SKU dupliqué', en: 'Duplicate SKU test', ar: 'اختبار' },
        unitPrice: '99.00',
        currency: 'EUR',
        unit: 'UNIT',
        stockAvailable: 10,
        originCountry: 'FR',
        incoterm: 'EXW',
        leadTimeDays: 5,
      },
    });
    expect([400, 409]).toContain(dupRes.status());
    const dupJson = (await dupRes.json()) as { success: boolean; error: { code: string } };
    expect(dupJson.success).toBe(false);
    expect(dupJson.error.code).toMatch(/SKU|DUPLICATE|EXISTS/);
  });

  test('F10.2: negative or zero unit price on product creation is rejected with 400', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const negPriceRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      '/api/v1/catalog/products',
      {
        data: {
          sku: `NEG-${uniqueId('p').toUpperCase()}`,
          category: 'INDUSTRIAL_AUTOMATION',
          name: { fr: 'Prix Négatif', en: 'Negative Price', ar: 'سعر سلبي' },
          description: { fr: 'Test prix négatif', en: 'Negative price test', ar: 'اختبار' },
          unitPrice: '-25.50',
          currency: 'EUR',
          unit: 'UNIT',
          stockAvailable: 10,
          originCountry: 'DE',
          incoterm: 'DDP',
          leadTimeDays: 3,
        },
      }
    );
    expect(negPriceRes.status()).toBe(400);
    const negJson = (await negPriceRes.json()) as { success: boolean };
    expect(negJson.success).toBe(false);

    const zeroPriceRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      '/api/v1/catalog/products',
      {
        data: {
          sku: `ZERO-${uniqueId('p').toUpperCase()}`,
          category: 'INDUSTRIAL_AUTOMATION',
          name: { fr: 'Prix Zéro', en: 'Zero Price', ar: 'سعر صفر' },
          description: { fr: 'Test prix nul', en: 'Zero price test', ar: 'اختبار' },
          unitPrice: '0.00',
          currency: 'EUR',
          unit: 'UNIT',
          stockAvailable: 10,
          originCountry: 'DE',
          incoterm: 'DDP',
          leadTimeDays: 3,
        },
      }
    );
    expect(zeroPriceRes.status()).toBe(400);
    const zeroJson = (await zeroPriceRes.json()) as { success: boolean };
    expect(zeroJson.success).toBe(false);
  });

  test('F10.3: negative stock adjustment and reservation beyond available quantity are rejected', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const product = await createSupplierProduct(api, supplier, { stockAvailable: 10 });

    const negAdjustRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/stocks/adjust', {
      data: {
        productId: product.id,
        deltaAvailable: -50,
        reason: 'Tentative de passage en stock négatif',
      },
    });
    expect(negAdjustRes.status()).toBe(400);
    const negAdjustJson = (await negAdjustRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(negAdjustJson.success).toBe(false);
    expect(negAdjustJson.error.code).toBe('INVALID_NEGATIVE_STOCK');

    const overReserveRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      '/api/v1/stocks/reserve',
      {
        data: {
          orderId: `ord-over-${uniqueId('r')}`,
          items: [{ productId: product.id, quantity: 50 }],
        },
      }
    );
    expect([400, 409]).toContain(overReserveRes.status());
    const overJson = (await overReserveRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(overJson.success).toBe(false);
    expect(overJson.error.code).toMatch(/INSUFFICIENT_STOCK/);
  });

  test('F10.4: empty catalog search returns empty results cleanly with HTTP 200', async ({
    api,
  }) => {
    const impossibleQuery = `NO_SUCH_PRODUCT_${uniqueId('q')}`;

    const catalogRes = await api.get('/api/v1/catalog/products', {
      params: { search: impossibleQuery },
    });
    expect(catalogRes.status()).toBe(200);
    const catalogJson = (await catalogRes.json()) as {
      success: boolean;
      data: { products: unknown[]; total: number };
    };
    expect(catalogJson.success).toBe(true);
    expect(catalogJson.data.products).toEqual([]);
    expect(catalogJson.data.total).toBe(0);

    const legacyRes = await api.get('/api/v1/products', {
      params: { search: impossibleQuery },
    });
    expect(legacyRes.status()).toBe(200);
    const legacyJson = (await legacyRes.json()) as { success: boolean; data: unknown[] };
    expect(legacyJson.success).toBe(true);
    expect(legacyJson.data).toEqual([]);
  });

  test('F10.5: cross-org product edit and delete by another supplier return 403', async ({
    api,
  }) => {
    const supplierA = await registerVerifyAndLogin(api, {
      requestedRole: 'FOURNISSEUR',
      companyName: uniqueCompanyName('Supplier A'),
    });
    const supplierB = await registerVerifyAndLogin(api, {
      requestedRole: 'FOURNISSEUR',
      companyName: uniqueCompanyName('Supplier B'),
    });

    const productA = await createSupplierProduct(api, supplierA);

    const editRes = await authedApiCall(
      api,
      supplierB.session,
      'PUT',
      `/api/v1/catalog/products/${productA.id}`,
      { data: { unitPrice: '1.00' } }
    );
    expect(editRes.status()).toBe(403);
    const editJson = (await editRes.json()) as { success: boolean };
    expect(editJson.success).toBe(false);

    const delCatalogRes = await authedApiCall(
      api,
      supplierB.session,
      'DELETE',
      `/api/v1/catalog/products/${productA.id}`
    );
    expect(delCatalogRes.status()).toBe(403);

    const delLegacyRes = await authedApiCall(
      api,
      supplierB.session,
      'DELETE',
      `/api/v1/products/${productA.id}`
    );
    expect(delLegacyRes.status()).toBe(403);
    const delLegacyJson = (await delLegacyRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(delLegacyJson.error.code).toBe('RESOURCE_OWNERSHIP_VIOLATION');
  });

  // =========================================================================
  // F11: Quotes, Orders, Invoices & Payments Boundaries (5 tests)
  // =========================================================================

  test('F11.1: zero or negative cart and order quantities are rejected with 400', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const zeroCartRes = await authedApiCall(api, client.session, 'POST', '/api/v1/cart/validate', {
      data: { items: [{ productId: 'prod-1', quantity: 0 }] },
    });
    expect(zeroCartRes.status()).toBe(400);

    const negCartRes = await authedApiCall(api, client.session, 'POST', '/api/v1/cart/validate', {
      data: { items: [{ productId: 'prod-1', quantity: -4 }] },
    });
    expect(negCartRes.status()).toBe(400);

    const zeroOrderRes = await authedApiCall(api, client.session, 'POST', '/api/v1/orders', {
      data: {
        shippingAddress: '12 Avenue Hassan II, Casablanca, Maroc',
        lines: [{ productId: 'prod-1', quantity: 0 }],
      },
    });
    expect(zeroOrderRes.status()).toBe(400);
    const zeroOrderJson = (await zeroOrderRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(zeroOrderJson.success).toBe(false);
    expect(zeroOrderJson.error.code).toBe('VALIDATION_INVALID_ORDER_LINE');
  });

  test('F11.2: converting a draft (REQUESTED) or rejected quote fails with 400 or 409', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const product = await createSupplierProduct(api, supplier, { stockAvailable: 30 });

    const quoteRes = await authedApiCall(api, client.session, 'POST', '/api/v1/quotes', {
      data: {
        supplierId: supplier.userId,
        supplierName: supplier.companyName,
        currency: 'EUR',
        lines: [
          {
            productId: product.id,
            description: product.sku,
            quantity: 2,
            targetPrice: '1000.00',
          },
        ],
      },
    });
    expect(quoteRes.status()).toBe(201);
    const quoteJson = (await quoteRes.json()) as { data: { id: string; status: string } };
    const quoteId = quoteJson.data.id;

    const convertDraftRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/quotes/${quoteId}/convert`,
      { data: { shippingAddress: 'Port de Tanger Med, Lot 42' } }
    );
    expect([400, 409]).toContain(convertDraftRes.status());

    const rejectRes = await authedApiCall(
      api,
      client.session,
      'PUT',
      `/api/v1/quotes/${quoteId}/reject`,
      { data: { reason: 'Conditions tarifaires non retenues par les achats' } }
    );
    expect(rejectRes.status()).toBe(200);

    const convertRejectedRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/quotes/${quoteId}/convert`,
      { data: { shippingAddress: 'Port de Tanger Med, Lot 42' } }
    );
    expect([400, 409]).toContain(convertRejectedRes.status());
  });

  test('F11.3: invalid order status transition is rejected with 400', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const product = await createSupplierProduct(api, supplier, { stockAvailable: 30 });

    const orderRes = await authedApiCall(api, client.session, 'POST', '/api/v1/orders', {
      data: {
        shippingAddress: 'Zone Industrielle Ain Sebaa, Casablanca',
        lines: [{ productId: product.id, quantity: 2 }],
      },
    });
    expect(orderRes.status()).toBe(201);
    const orderJson = (await orderRes.json()) as { data: { id: string; status: string } };
    expect(orderJson.data.status).toBe('PENDING');

    const invalidTransitionRes = await authedApiCall(
      api,
      supplier.session,
      'PUT',
      `/api/v1/orders/${orderJson.data.id}/status`,
      { data: { status: 'DELIVERED', reason: 'Saut illégal de statut' } }
    );
    expect(invalidTransitionRes.status()).toBe(400);
    const errJson = (await invalidTransitionRes.json()) as { success: boolean };
    expect(errJson.success).toBe(false);
  });

  test('F11.4: Stripe webhook with invalid or missing signature is rejected (400 or 401)', async ({
    api,
  }) => {
    const payload = {
      id: `evt_invalid_${uniqueId('wh')}`,
      type: 'checkout.session.completed',
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: 'cs_test_tampered',
          payment_status: 'paid',
        },
      },
    };

    const noSigRes = await api.post('/api/v1/payments/stripe/webhook', {
      data: payload,
    });
    expect([400, 401]).toContain(noSigRes.status());
    const noSigBody = (await noSigRes.json()) as { success: boolean; error: { code: string } };
    expect(noSigBody.success).toBe(false);

    const forgedSigRes = await api.post('/api/v1/payments/stripe/webhook', {
      headers: {
        'Stripe-Signature': `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}`,
      },
      data: payload,
    });
    expect([400, 401]).toContain(forgedSigRes.status());
    const forgedBody = (await forgedSigRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(forgedBody.success).toBe(false);
    expect(forgedBody.error.code).toBe('STRIPE_WEBHOOK_SIGNATURE_INVALID');
  });

  test('F11.5: refund exceeding paid amount is rejected with 400', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const admin = await loginSeededAdmin(api);

    const product = await createSupplierProduct(api, supplier, {
      unitPrice: '500.00',
      stockAvailable: 20,
    });

    const orderRes = await authedApiCall(api, client.session, 'POST', '/api/v1/orders', {
      data: {
        shippingAddress: '10 Rue de la Logistique, Lyon, France',
        lines: [{ productId: product.id, quantity: 1 }],
      },
    });
    expect(orderRes.status()).toBe(201);
    const orderJson = (await orderRes.json()) as { data: { id: string } };

    const invRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/invoices/generate', {
      data: { orderId: orderJson.data.id, dueInDays: 30 },
    });
    expect(invRes.status()).toBe(201);
    const invJson = (await invRes.json()) as { data: { id: string } };

    const payInitRes = await authedApiCall(api, client.session, 'POST', '/api/v1/payments/initiate', {
      data: {
        orderId: orderJson.data.id,
        invoiceId: invJson.data.id,
        provider: 'STRIPE',
        customerEmail: client.email,
        currency: 'EUR',
      },
    });
    expect(payInitRes.status()).toBe(201);

    const listPayRes = await authedApiCall(api, admin.session, 'GET', '/api/v1/payments');
    expect(listPayRes.status()).toBe(200);
    const listPayJson = (await listPayRes.json()) as {
      data: Array<{ id: string; invoiceId: string }>;
    };
    const payment = listPayJson.data.find((p) => p.invoiceId === invJson.data.id);
    expect(payment).toBeDefined();

    const confirmRes = await authedApiCall(api, admin.session, 'POST', '/api/v1/payments/confirm', {
      data: { paymentId: payment!.id, providerTxId: `tx_${uniqueId('ok')}` },
    });
    expect(confirmRes.status()).toBe(200);

    const overRefundRes = await authedApiCall(
      api,
      admin.session,
      'POST',
      `/api/v1/payments/${payment!.id}/refund`,
      {
        data: {
          refundAmountStr: '9999999.00',
          reason: 'Tentative remboursement excessif',
        },
      }
    );
    expect(overRefundRes.status()).toBe(400);
    const overJson = (await overRefundRes.json()) as { success: boolean };
    expect(overJson.success).toBe(false);
  });

  // =========================================================================
  // F12: Accounting Boundaries & Stage 3 Read-Only Enforcement (5 tests)
  // =========================================================================

  test('F12.1: COMPTABLE Stage 3 is blocked from mutating commercial orders, quotes, and products (403 COMPTABLE_STAGE3_READONLY_SOURCE_DATA)', async ({
    api,
  }) => {
    const comptable = await loginSeededComptable(api);

    const createOrderRes = await authedApiCall(api, comptable.session, 'POST', '/api/v1/orders', {
      data: {
        shippingAddress: 'Adresse Test Stage 3',
        lines: [{ productId: 'prod-1', quantity: 1 }],
      },
    });
    expect(createOrderRes.status()).toBe(403);
    const orderErr = (await createOrderRes.json()) as { error: { code: string } };
    expect(orderErr.error.code).toBe('COMPTABLE_STAGE3_READONLY_SOURCE_DATA');

    const updateOrderRes = await authedApiCall(
      api,
      comptable.session,
      'PUT',
      '/api/v1/orders/ord-nonexistent/status',
      { data: { status: 'CANCELLED' } }
    );
    expect(updateOrderRes.status()).toBe(403);
    const updOrderErr = (await updateOrderRes.json()) as { error: { code: string } };
    expect(updOrderErr.error.code).toBe('COMPTABLE_STAGE3_READONLY_SOURCE_DATA');

    const createQuoteRes = await authedApiCall(api, comptable.session, 'POST', '/api/v1/quotes', {
      data: {
        supplierId: 'usr-supp-01',
        lines: [{ description: 'Test', quantity: 1 }],
      },
    });
    expect(createQuoteRes.status()).toBe(403);
    const quoteErr = (await createQuoteRes.json()) as { error: { code: string } };
    expect(quoteErr.error.code).toBe('COMPTABLE_STAGE3_READONLY_SOURCE_DATA');

    const createProductRes = await authedApiCall(
      api,
      comptable.session,
      'POST',
      '/api/v1/products',
      {
        data: { sku: 'COMP-MUTATE-01', name: { fr: 'Interdit' } },
      }
    );
    expect(createProductRes.status()).toBe(403);
    const prodErr = (await createProductRes.json()) as { error: { code: string } };
    expect(prodErr.error.code).toBe('COMPTABLE_STAGE3_READONLY_SOURCE_DATA');
  });

  test('F12.2: unbalanced journal entry (debit != credit) is rejected with 400', async ({ api }) => {
    const comptable = await loginSeededComptable(api);

    const res = await authedApiCall(api, comptable.session, 'POST', '/api/v1/accounting/entries', {
      data: {
        journalCode: 'OD',
        date: '2026-11-15',
        pieceReference: `OD-UNBAL-${uniqueId('j')}`,
        description: 'Test déséquilibre partie double',
        lines: [
          {
            accountCode: '411000',
            accountName: 'Clients',
            label: 'Débit test',
            debit: '1500.00',
            credit: '0.00',
          },
          {
            accountCode: '707000',
            accountName: 'Ventes de marchandises',
            label: 'Crédit incomplet',
            debit: '0.00',
            credit: '1200.00',
          },
        ],
      },
    });
    expect(res.status()).toBe(400);
    const body = (await res.json()) as { success: boolean; error: { code: string } };
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('UNBALANCED_ACCOUNTING_ENTRY');
  });

  test('F12.3: non-admin (COMPTABLE & CLIENT) is blocked from locking a fiscal period (403)', async ({
    api,
  }) => {
    const comptable = await loginSeededComptable(api);
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const comptableLockRes = await authedApiCall(
      api,
      comptable.session,
      'PUT',
      '/api/v1/accounting/fiscal-periods/2026-12/lock'
    );
    expect(comptableLockRes.status()).toBe(403);
    const comptableErr = (await comptableLockRes.json()) as { success: boolean };
    expect(comptableErr.success).toBe(false);

    const clientLockRes = await authedApiCall(
      api,
      client.session,
      'PUT',
      '/api/v1/accounting/fiscal-periods/2026-12/lock'
    );
    expect(clientLockRes.status()).toBe(403);
    const clientErr = (await clientLockRes.json()) as { success: boolean };
    expect(clientErr.success).toBe(false);
  });

  test('F12.4: zero or negative amortization principal is rejected with 400', async ({ api }) => {
    const comptable = await loginSeededComptable(api);

    for (const badPrincipal of ['0', '0.00', '-10000.00']) {
      const res = await authedApiCall(
        api,
        comptable.session,
        'POST',
        '/api/v1/accounting/calc/amortization',
        {
          data: {
            principalStr: badPrincipal,
            annualRatePctStr: '4.50',
            durationMonths: 12,
            startDateStr: '2026-01-01',
          },
        }
      );
      expect(res.status(), `Expected 400 for principalStr=${badPrincipal}`).toBe(400);
      const body = (await res.json()) as { success: boolean };
      expect(body.success).toBe(false);
    }
  });

  test('F12.5: FEC export on empty or locked fiscal year handles cleanly with valid header', async ({
    api,
  }) => {
    const comptable = await loginSeededComptable(api);

    const emptyYearRes = await authedApiCall(
      api,
      comptable.session,
      'GET',
      '/api/v1/accounting/export/fec',
      { params: { fiscalYear: 2099 } }
    );
    expect(emptyYearRes.status()).toBe(200);
    const fecText = await emptyYearRes.text();
    expect(fecText).toContain('JournalCode\tJournalLib\tEcritureNum');
  });

  // =========================================================================
  // Cross-Cutting Pagination, Empty States, 404 & Unicode Round-Trip (5 tests)
  // =========================================================================

  test('PAG.1: page=0 and negative limit are rejected safely with 400 (no 500)', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const pageZeroRes = await api.get('/api/v1/products', { params: { page: 0, limit: 20 } });
    expect(pageZeroRes.status()).toBe(400);
    const pageZeroJson = (await pageZeroRes.json()) as { error: { code: string } };
    expect(pageZeroJson.error.code).toBe('VALIDATION_INVALID_PAGE');

    const negLimitRes = await authedApiCall(api, client.session, 'GET', '/api/v1/orders', {
      params: { page: 1, limit: -5 },
    });
    expect(negLimitRes.status()).toBe(400);
    const negLimitJson = (await negLimitRes.json()) as { error: { code: string } };
    expect(negLimitJson.error.code).toBe('VALIDATION_INVALID_LIMIT');
  });

  test('PAG.2: huge limit=10000 is safely rejected or clamped <= 100 without 500', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const productsRes = await api.get('/api/v1/products', { params: { page: 1, limit: 10000 } });
    expect(productsRes.status()).not.toBe(500);
    if (productsRes.status() === 200) {
      const json = (await productsRes.json()) as { pagination?: { limit: number } };
      expect(json.pagination?.limit).toBeLessThanOrEqual(100);
    } else {
      expect(productsRes.status()).toBe(400);
      const err = (await productsRes.json()) as { error: { code: string } };
      expect(err.error.code).toBe('VALIDATION_INVALID_LIMIT');
    }

    const ticketsRes = await authedApiCall(
      api,
      client.session,
      'GET',
      '/api/v1/support/tickets',
      { params: { page: 1, limit: 10000 } }
    );
    expect(ticketsRes.status()).toBe(200);
    const ticketsJson = (await ticketsRes.json()) as { pagination: { limit: number } };
    expect(ticketsJson.pagination.limit).toBeLessThanOrEqual(100);
  });

  test('PAG.3: fresh CLIENT user receives empty orders and quotes arrays with HTTP 200', async ({
    api,
  }) => {
    const freshClient = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const ordersRes = await authedApiCall(api, freshClient.session, 'GET', '/api/v1/orders');
    expect(ordersRes.status()).toBe(200);
    const ordersJson = (await ordersRes.json()) as { success: boolean; data: unknown[] };
    expect(ordersJson.success).toBe(true);
    expect(ordersJson.data).toEqual([]);

    const quotesRes = await authedApiCall(api, freshClient.session, 'GET', '/api/v1/quotes');
    expect(quotesRes.status()).toBe(200);
    const quotesJson = (await quotesRes.json()) as { success: boolean; data: unknown[] };
    expect(quotesJson.success).toBe(true);
    expect(quotesJson.data).toEqual([]);
  });

  test('PAG.4: unknown resource IDs on /orders, /quotes, and /invoices return 404', async ({
    api,
  }) => {
    const admin = await loginSeededAdmin(api);
    const missingId = `nonexistent-${crypto.randomBytes(4).toString('hex')}`;

    const orderRes = await authedApiCall(api, admin.session, 'GET', `/api/v1/orders/${missingId}`);
    expect(orderRes.status()).toBe(404);
    const orderJson = (await orderRes.json()) as { error: { code: string } };
    expect(orderJson.error.code).toBe('ORDER_NOT_FOUND');

    const quoteRes = await authedApiCall(api, admin.session, 'GET', `/api/v1/quotes/${missingId}`);
    expect(quoteRes.status()).toBe(404);
    const quoteJson = (await quoteRes.json()) as { error: { code: string } };
    expect(quoteJson.error.code).toBe('QUOTE_NOT_FOUND');

    const invoiceRes = await authedApiCall(
      api,
      admin.session,
      'GET',
      `/api/v1/invoices/${missingId}`
    );
    expect(invoiceRes.status()).toBe(404);
    const invoiceJson = (await invoiceRes.json()) as { error: { code: string } };
    expect(invoiceJson.error.code).toBe('INVOICE_NOT_FOUND');
  });

  test('PAG.5: Unicode and special characters in company name and product name round-trip cleanly', async ({
    api,
  }) => {
    const unicodeCompany = `Société Atlas — أطلس للتجارة & Logistique #${uniqueId('u')}`;
    const supplier = await registerVerifyAndLogin(api, {
      requestedRole: 'FOURNISSEUR',
      companyName: unicodeCompany,
    });

    const sessionRes = await authedApiCall(api, supplier.session, 'GET', '/api/v1/auth/session');
    expect(sessionRes.status()).toBe(200);
    const sessionJson = (await sessionRes.json()) as { data: { user: { companyName: string } } };
    expect(sessionJson.data.user.companyName).toBe(unicodeCompany);

    const unicodeProductName = `Chariot Élévateur 48V — رافعة كهربائية (${uniqueId('p')})`;
    const product = await createSupplierProduct(api, supplier, { nameFr: unicodeProductName });

    const detailRes = await authedApiCall(
      api,
      supplier.session,
      'GET',
      `/api/v1/catalog/products/${product.id}`
    );
    expect(detailRes.status()).toBe(200);
    const detailJson = (await detailRes.json()) as { data: { name: { fr: string } } };
    expect(detailJson.data.name.fr).toBe(unicodeProductName);
  });
});
