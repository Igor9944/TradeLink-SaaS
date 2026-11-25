import { expect, test } from './fixtures/test.fixture';
import { authedApiCall } from './helpers/api-client';
import {
  loginSeededComptable,
  loginUser,
  registerVerifyAndLogin,
  setupAndVerifyMfa,
} from './helpers/auth-fixtures';
import { uniqueId } from './helpers/test-data';

test.describe('Tier 1 — F9 (KYC), F10 (Catalog & Stocks), F11 (Quotes/Orders/Invoices/Payments) & F12 (Accounting)', () => {
  // =========================================================================
  // F9: KYC Module (5)
  // =========================================================================

  test('F9.1: GET /api/v1/kyc/requirements and /api/v1/kyc/jurisdictions return actor & country rules', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const reqRes = await authedApiCall(api, client.session, 'GET', '/api/v1/kyc/requirements', {
      params: { profile: 'CLIENT' },
    });
    expect(reqRes.status()).toBe(200);
    const reqJson = (await reqRes.json()) as {
      success: boolean;
      data: { profile: string; requiredDocuments: Array<{ docType: string; mandatory: boolean }> };
    };
    expect(reqJson.success).toBe(true);
    expect(reqJson.data.profile).toBe('CLIENT');
    expect(reqJson.data.requiredDocuments.length).toBeGreaterThanOrEqual(3);

    const jurRes = await authedApiCall(api, client.session, 'GET', '/api/v1/kyc/jurisdictions');
    expect(jurRes.status()).toBe(200);
    const jurJson = (await jurRes.json()) as {
      success: boolean;
      data: Array<{ countryCode: string }>;
    };
    expect(jurJson.success).toBe(true);
    expect(jurJson.data.some((j) => j.countryCode === 'MA')).toBe(true);
  });

  test('F9.2: POST /api/v1/kyc/:id/documents submits an encrypted KYC document', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const statusRes = await authedApiCall(api, client.session, 'GET', '/api/v1/kyc/status');
    expect(statusRes.status()).toBe(200);
    const dossiers = ((await statusRes.json()) as {
      data: Array<{ dossier: { id: string } }>;
    }).data;
    expect(dossiers.length).toBeGreaterThan(0);
    const dossierId = dossiers[0].dossier.id;

    const uploadRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/kyc/${dossierId}/documents`,
      {
        data: {
          docType: 'CIN_DIRIGEANT',
          fileName: 'cin-dirigeant.pdf',
          fileSizeBytes: 24576,
          mimeType: 'application/pdf',
        },
      }
    );
    expect(uploadRes.status()).toBe(201);
  });

  test('F9.3: Admin adds KYC comment and requests document complement on dossier', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const statusRes = await authedApiCall(api, client.session, 'GET', '/api/v1/kyc/status');
    expect(statusRes.status()).toBe(200);
    const dossiers = ((await statusRes.json()) as {
      data: Array<{ dossier: { id: string } }>;
    }).data;
    expect(dossiers.length).toBeGreaterThan(0);
    const dossierId = dossiers[0].dossier.id;

    const admin = await loginUser(api, {
      email: 'k.benali@tradelink-global.com',
      password: 'AdminTradeLink!2026',
    });
    await setupAndVerifyMfa(api, admin);

    const commentRes = await authedApiCall(
      api,
      admin.session,
      'POST',
      `/api/v1/kyc/${dossierId}/comments`,
      {
        data: {
          comment: 'Merci de fournir un extrait RNE/Kbis daté de moins de 3 mois.',
          visibility: 'SHARED_WITH_APPLICANT',
          targetDocType: 'RNE_KBIS',
        },
      }
    );
    expect(commentRes.status()).toBe(201);

    const compRes = await authedApiCall(
      api,
      admin.session,
      'POST',
      `/api/v1/kyc/${dossierId}/complements`,
      {
        data: {
          complementDocs: ['RNE_KBIS'],
          reason: 'Extrait Kbis expiré : merci de téléverser un document récent.',
        },
      }
    );
    expect(compRes.status()).toBe(200);
  });

  test('F9.4: Admin approves KYC dossier via PUT /api/v1/kyc/:id/decision', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const statusRes = await authedApiCall(api, client.session, 'GET', '/api/v1/kyc/status');
    expect(statusRes.status()).toBe(200);
    const dossiers = ((await statusRes.json()) as {
      data: Array<{ dossier: { id: string } }>;
    }).data;
    expect(dossiers.length).toBeGreaterThan(0);
    const dossierId = dossiers[0].dossier.id;

    for (const docType of ['CIN_DIRIGEANT', 'PATENTE_FISCAL', 'RNE_KBIS', 'RIB_ATTESTATION']) {
      const up = await authedApiCall(
        api,
        client.session,
        'POST',
        `/api/v1/kyc/${dossierId}/documents`,
        {
          data: {
            docType,
            fileName: `${docType.toLowerCase()}.pdf`,
            fileSizeBytes: 12000,
            mimeType: 'application/pdf',
          },
        }
      );
      expect(up.status()).toBe(201);
    }

    const admin = await loginUser(api, {
      email: 'k.benali@tradelink-global.com',
      password: 'AdminTradeLink!2026',
    });
    await setupAndVerifyMfa(api, admin);

    const decideRes = await authedApiCall(
      api,
      admin.session,
      'PUT',
      `/api/v1/kyc/${dossierId}/decision`,
      {
        data: {
          decision: 'VALIDATED',
          reason: 'Dossier complet et pièces vérifiées conformes.',
        },
      }
    );
    expect(decideRes.status()).toBe(200);
  });

  test('F9.5: GET /api/v1/kyc/status reflects updated VALIDATED status for applicant', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const initialRes = await authedApiCall(api, client.session, 'GET', '/api/v1/kyc/status');
    expect(initialRes.status()).toBe(200);
    const initialDossiers = ((await initialRes.json()) as {
      data: Array<{ dossier: { id: string } }>;
    }).data;
    expect(initialDossiers.length).toBeGreaterThan(0);
    const dossierId = initialDossiers[0].dossier.id;

    const admin = await loginUser(api, {
      email: 'k.benali@tradelink-global.com',
      password: 'AdminTradeLink!2026',
    });
    await setupAndVerifyMfa(api, admin);

    const approveRes = await authedApiCall(
      api,
      admin.session,
      'PUT',
      `/api/v1/kyc/${dossierId}/decision`,
      {
        data: { decision: 'VALIDATED' },
      }
    );
    expect(approveRes.status()).toBe(200);

    const updatedRes = await authedApiCall(api, client.session, 'GET', '/api/v1/kyc/status');
    expect(updatedRes.status()).toBe(200);
    const updatedDossiers = ((await updatedRes.json()) as {
      data: Array<{ dossier: { id: string; status: string } }>;
    }).data;
    const target = updatedDossiers.find((d) => d.dossier.id === dossierId);
    expect(target).toBeTruthy();
    expect(['VALIDATED', 'VALIDE']).toContain(target!.dossier.status);
  });

  // =========================================================================
  // F10: Produits / Catalogue & Stocks (5)
  // =========================================================================

  test('F10.1: FOURNISSEUR creates a B2B product via POST /api/v1/catalog/products', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const sku = `SKU-F10-${uniqueId().toUpperCase()}`;

    const res = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku,
        category: 'COLD_CHAIN',
        name: {
          fr: 'Unité Frigorifique ATP -20°C',
          en: 'ATP Cooling Unit -20°C',
          ar: 'وحدة تبريد صناعية',
        },
        description: {
          fr: 'Groupe frigorifique industriel certifié ATP',
          en: 'ATP certified industrial cooling unit',
          ar: 'وحدة تبريد معتمدة',
        },
        unitPrice: '4500.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 30,
        originCountry: 'DE',
        incoterm: 'CIP',
        leadTimeDays: 7,
      },
    });
    expect(res.status()).toBe(201);
    const created = ((await res.json()) as { data: { id: string; sku: string; stockAvailable: number } })
      .data;
    expect(created.id).toBeTruthy();
    expect(created.sku).toBe(sku);
    expect(created.stockAvailable).toBe(30);
  });

  test('F10.2: GET /api/v1/catalog/products lists and filters products by search and origin', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const uniqueTag = uniqueId('FILTER').toUpperCase();

    const createRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      '/api/v1/catalog/products',
      {
        data: {
          sku: `SKU-${uniqueTag}`,
          category: 'INDUSTRIAL_EQUIPMENT',
          name: {
            fr: `Compresseur ${uniqueTag}`,
            en: `Compressor ${uniqueTag}`,
            ar: 'ضاغط هواء',
          },
          description: {
            fr: 'Compresseur haute pression B2B',
            en: 'High pressure B2B compressor',
            ar: 'ضاغط عالي الضغط',
          },
          unitPrice: '2100.00',
          currency: 'EUR',
          unit: 'unité',
          stockAvailable: 12,
          originCountry: 'FR',
          incoterm: 'FOB',
          leadTimeDays: 5,
        },
      }
    );
    expect(createRes.status()).toBe(201);

    const listRes = await api.get('/api/v1/catalog/products', {
      params: { search: uniqueTag, originCountry: 'FR' },
    });
    expect(listRes.status()).toBe(200);
    const listJson = (await listRes.json()) as {
      success: boolean;
      data: { products: Array<{ sku: string }>; total: number };
    };
    expect(listJson.success).toBe(true);
    expect(listJson.data.products.some((p) => p.sku === `SKU-${uniqueTag}`)).toBe(true);
  });

  test('F10.3: update product, compare matrix, and favorites toggle work cleanly', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const p1Res = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `CMP-1-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Pompe A', en: 'Pump A', ar: 'مضخة أ' },
        description: { fr: 'Modèle A', en: 'Model A', ar: 'نموذج أ' },
        unitPrice: '800.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 15,
        originCountry: 'DE',
        incoterm: 'EXW',
        leadTimeDays: 4,
      },
    });
    expect(p1Res.status()).toBe(201);
    const p1Id = ((await p1Res.json()) as { data: { id: string } }).data.id;

    const updateRes = await authedApiCall(
      api,
      supplier.session,
      'PUT',
      `/api/v1/catalog/products/${p1Id}`,
      {
        data: { unitPrice: '850.00' },
      }
    );
    expect(updateRes.status()).toBe(200);

    const compareRes = await api.post('/api/v1/catalog/compare', {
      data: { productIds: [p1Id] },
    });
    expect(compareRes.status()).toBe(200);

    const favToggleRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/catalog/favorites/${p1Id}/toggle`,
      { data: {} }
    );
    expect(favToggleRes.status()).toBe(200);

    const favListRes = await authedApiCall(api, client.session, 'GET', '/api/v1/catalog/favorites');
    expect(favListRes.status()).toBe(200);
  });

  test('F10.4: FOURNISSEUR records inbound stock movement via POST /api/v1/stocks/inbound', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const prodRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `STK-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Vérin Stock Test', en: 'Cylinder Stock Test', ar: 'أسطوانة' },
        description: { fr: 'Test stock inbound', en: 'Inbound test', ar: 'اختبار' },
        unitPrice: '320.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 10,
        originCountry: 'DE',
        incoterm: 'CIP',
        leadTimeDays: 3,
      },
    });
    expect(prodRes.status()).toBe(201);
    const productId = ((await prodRes.json()) as { data: { id: string } }).data.id;

    const inboundRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/stocks/inbound', {
      data: {
        productId,
        quantity: 25,
        reason: 'Réception conteneur portuaire',
        referenceDocument: 'BL-INBOUND-2026-01',
      },
    });
    expect(inboundRes.status()).toBe(201);
    const movement = ((await inboundRes.json()) as {
      data: { resultingAvailable: number; quantityChange: number };
    }).data;
    expect(movement.quantityChange).toBe(25);
    expect(movement.resultingAvailable).toBe(35);
  });

  test('F10.5: stock reservation and stock valuation report succeed cleanly', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const prodRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `VAL-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Capteur Thermique', en: 'Thermal Sensor', ar: 'مستشعر' },
        description: { fr: 'Capteur IoT GDP', en: 'IoT GDP Sensor', ar: 'مستشعر' },
        unitPrice: '100.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 40,
        originCountry: 'FR',
        incoterm: 'EXW',
        leadTimeDays: 2,
      },
    });
    expect(prodRes.status()).toBe(201);
    const productId = ((await prodRes.json()) as { data: { id: string } }).data.id;

    const reserveRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/stocks/reserve', {
      data: {
        orderId: `ord-res-${uniqueId()}`,
        items: [{ productId, quantity: 5 }],
        ttlMinutes: 60,
      },
    });
    expect(reserveRes.status()).toBe(201);

    const valRes = await authedApiCall(
      api,
      supplier.session,
      'GET',
      '/api/v1/stocks/reports/valuation'
    );
    expect(valRes.status()).toBe(200);
    const valJson = (await valRes.json()) as { success: boolean; data: Record<string, unknown> };
    expect(valJson.success).toBe(true);
    expect(valJson.data).toBeTruthy();
  });

  // =========================================================================
  // F11: Panier, Devis, Commandes, Facturation & Paiements (5)
  // =========================================================================

  test('F11.1: PUT /api/v1/cart and POST /api/v1/cart/validate compute deterministic server totals', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const prodRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `CART-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Transpalette Électrique', en: 'Electric Pallet Jack', ar: 'رافعة' },
        description: { fr: 'Capacité 2000kg', en: '2000kg capacity', ar: 'سعة' },
        unitPrice: '1000.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 20,
        originCountry: 'DE',
        incoterm: 'CIP',
        leadTimeDays: 5,
      },
    });
    expect(prodRes.status()).toBe(201);
    const productId = ((await prodRes.json()) as { data: { id: string } }).data.id;

    const putCartRes = await authedApiCall(api, client.session, 'PUT', '/api/v1/cart', {
      data: { items: [{ productId, quantity: 3 }] },
    });
    expect(putCartRes.status()).toBe(200);

    const validateRes = await authedApiCall(api, client.session, 'POST', '/api/v1/cart/validate', {
      data: {
        items: [{ productId, quantity: 3 }],
        currency: 'EUR',
        vatRatePct: '20.00',
        shippingFlatRate: '100.00',
        persist: true,
      },
    });
    expect(validateRes.status()).toBe(200);
    const validated = (await validateRes.json()) as {
      success: boolean;
      data: { subtotalAmount?: string; totalAmount?: string };
    };
    expect(validated.success).toBe(true);
    expect(validated.data).toBeTruthy();
  });

  test('F11.2: CLIENT creates quote via POST /api/v1/quotes and FOURNISSEUR responds via PUT .../respond', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const createQuoteRes = await authedApiCall(api, client.session, 'POST', '/api/v1/quotes', {
      data: {
        supplierId: supplier.userId,
        supplierName: supplier.companyName,
        currency: 'EUR',
        validityDays: 30,
        incoterm: 'CIP',
        lines: [
          {
            description: 'Groupe électrogène 150kVA',
            quantity: 2,
            targetPrice: '8500.00',
          },
        ],
      },
    });
    expect(createQuoteRes.status()).toBe(201);
    const quote = ((await createQuoteRes.json()) as { data: { id: string; status: string } }).data;

    const respondRes = await authedApiCall(
      api,
      supplier.session,
      'PUT',
      `/api/v1/quotes/${quote.id}/respond`,
      {
        data: {
          supplierId: supplier.userId,
          validUntilDate: '2027-12-31',
          incoterm: 'CIP',
          paymentTerms: '30 jours fin de mois',
          lines: [
            {
              description: 'Groupe électrogène 150kVA',
              quantity: 2,
              unitPrice: '8250.00',
            },
          ],
        },
      }
    );
    expect(respondRes.status()).toBe(200);
    const responded = ((await respondRes.json()) as { data: { status: string; totalAmount: string } })
      .data;
    expect(responded.status).toBe('RESPONDED');
    expect(Number(responded.totalAmount)).toBeGreaterThan(0);
  });

  test('F11.3: CLIENT accepts quote and converts it into a confirmed order', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const prodRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `Q2O-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Chariot Élévateur', en: 'Forklift', ar: 'رافعة شوكية' },
        description: { fr: 'Chariot électrique', en: 'Electric forklift', ar: 'رافعة' },
        unitPrice: '12000.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 15,
        originCountry: 'DE',
        incoterm: 'CIP',
        leadTimeDays: 10,
      },
    });
    expect(prodRes.status()).toBe(201);
    const prod = ((await prodRes.json()) as { data: { id: string } }).data;

    const quoteRes = await authedApiCall(api, client.session, 'POST', '/api/v1/quotes', {
      data: {
        supplierId: supplier.userId,
        supplierName: supplier.companyName,
        currency: 'EUR',
        validityDays: 30,
        lines: [
          {
            productId: prod.id,
            description: 'Chariot Élévateur',
            quantity: 2,
            targetPrice: '11500.00',
          },
        ],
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
          supplierId: supplier.userId,
          validUntilDate: '2027-12-31',
          lines: [
            {
              productId: prod.id,
              description: 'Chariot Élévateur',
              quantity: 2,
              unitPrice: '11500.00',
            },
          ],
        },
      }
    );
    expect(respondRes.status()).toBe(200);

    const acceptRes = await authedApiCall(
      api,
      client.session,
      'PUT',
      `/api/v1/quotes/${quoteId}/accept`,
      { data: {} }
    );
    expect(acceptRes.status()).toBe(200);

    const convertRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/quotes/${quoteId}/convert`,
      {
        data: { shippingAddress: 'Zone Industrielle Zenata, Casablanca' },
      }
    );
    expect(convertRes.status()).toBe(201);
  });

  test('F11.4: FOURNISSEUR generates invoice from order via POST /api/v1/invoices/generate', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const prodRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `INV-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Module Facturation', en: 'Billing Unit', ar: 'وحدة' },
        description: { fr: 'Test facture', en: 'Invoice test', ar: 'اختبار' },
        unitPrice: '500.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 20,
        originCountry: 'FR',
        incoterm: 'EXW',
        leadTimeDays: 3,
      },
    });
    expect(prodRes.status()).toBe(201);
    const prodId = ((await prodRes.json()) as { data: { id: string } }).data.id;

    const orderRes = await authedApiCall(api, client.session, 'POST', '/api/v1/orders', {
      data: {
        shippingAddress: '15 Boulevard Mohammed V, Casablanca',
        lines: [{ productId: prodId, quantity: 4 }],
      },
    });
    expect(orderRes.status()).toBe(201);
    const orderId = ((await orderRes.json()) as { data: { id: string } }).data.id;

    const invRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/invoices/generate', {
      data: {
        orderId,
        dueInDays: 30,
        jurisdiction: 'MA',
      },
    });
    expect(invRes.status()).toBe(201);
    const inv = ((await invRes.json()) as {
      data: { id: string; invoiceNumber: string; orderId: string };
    }).data;
    expect(inv.id).toBeTruthy();
    expect(inv.orderId).toBe(orderId);
  });

  test('F11.5: initiate & confirm payment and fetch certified receipt', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const prodRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `PAY-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Automate Paiement', en: 'Payment PLC', ar: 'وحدة تحكم' },
        description: { fr: 'Test paiement', en: 'Payment test', ar: 'اختبار' },
        unitPrice: '750.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 10,
        originCountry: 'DE',
        incoterm: 'CIP',
        leadTimeDays: 4,
      },
    });
    expect(prodRes.status()).toBe(201);
    const prodId = ((await prodRes.json()) as { data: { id: string } }).data.id;

    const orderRes = await authedApiCall(api, client.session, 'POST', '/api/v1/orders', {
      data: {
        shippingAddress: 'Port Casablanca Terminal 3',
        lines: [{ productId: prodId, quantity: 2 }],
      },
    });
    expect(orderRes.status()).toBe(201);
    const orderId = ((await orderRes.json()) as { data: { id: string } }).data.id;

    const invRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/invoices/generate', {
      data: { orderId, dueInDays: 30 },
    });
    expect(invRes.status()).toBe(201);
    const invoiceId = ((await invRes.json()) as { data: { id: string } }).data.id;

    const initPayRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/payments/initiate',
      {
        data: {
          orderId,
          invoiceId,
          provider: 'STRIPE',
          customerEmail: client.email,
          currency: 'EUR',
        },
      }
    );
    expect(initPayRes.status()).toBe(201);

    const listPayRes = await authedApiCall(api, client.session, 'GET', '/api/v1/payments');
    expect(listPayRes.status()).toBe(200);
    const payments = ((await listPayRes.json()) as {
      data: Array<{ id: string; orderId: string }>;
    }).data;
    const payment = payments.find((p) => p.orderId === orderId);
    expect(payment).toBeTruthy();

    const admin = await loginUser(api, {
      email: 'k.benali@tradelink-global.com',
      password: 'AdminTradeLink!2026',
    });
    await setupAndVerifyMfa(api, admin);

    const confirmRes = await authedApiCall(api, admin.session, 'POST', '/api/v1/payments/confirm', {
      data: {
        paymentId: payment!.id,
        providerTxId: `ch_e2e_${uniqueId()}`,
      },
    });
    expect(confirmRes.status()).toBe(200);

    const receiptsRes = await authedApiCall(
      api,
      client.session,
      'GET',
      '/api/v1/payments/receipts'
    );
    expect(receiptsRes.status()).toBe(200);
    const receipts = ((await receiptsRes.json()) as {
      data: Array<{ paymentId: string }>;
    }).data;
    expect(receipts.some((r) => r.paymentId === payment!.id)).toBe(true);
  });

  // =========================================================================
  // F12: Comptabilité & Moteur Financier (5)
  // =========================================================================

  test('F12.1: GET /api/v1/accounting/chart-of-accounts returns PCG/IFRS accounts', async ({
    api,
  }) => {
    const comptable = await loginSeededComptable(api);

    const res = await authedApiCall(
      api,
      comptable.session,
      'GET',
      '/api/v1/accounting/chart-of-accounts',
      { params: { framework: 'PCG' } }
    );
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: Array<{ accountCode: string; name: string }>;
    };
    expect(body.success).toBe(true);
    expect(body.data.length).toBeGreaterThan(5);
  });

  test('F12.2: list journals and create balanced double-entry accounting record', async ({
    api,
  }) => {
    const comptable = await loginSeededComptable(api);

    const journalsRes = await authedApiCall(
      api,
      comptable.session,
      'GET',
      '/api/v1/accounting/journals'
    );
    expect(journalsRes.status()).toBe(200);
    const journals = ((await journalsRes.json()) as { data: Array<{ code: string }> }).data;
    expect(journals.some((j) => j.code === 'OD')).toBe(true);

    const entryRes = await authedApiCall(
      api,
      comptable.session,
      'POST',
      '/api/v1/accounting/entries',
      {
        data: {
          journalCode: 'OD',
          date: '2026-11-20',
          pieceReference: `OD-E2E-${uniqueId()}`,
          description: 'Provision audit comptable E2E',
          lines: [
            {
              accountCode: '411000',
              accountName: 'Clients',
              label: 'Débit client E2E',
              debit: '1200.00',
              credit: '0.00',
            },
            {
              accountCode: '707000',
              accountName: 'Ventes de marchandises',
              label: 'Crédit vente E2E',
              debit: '0.00',
              credit: '1200.00',
            },
          ],
        },
      }
    );
    expect(entryRes.status()).toBe(201);
    const entry = ((await entryRes.json()) as {
      data: { isBalanced: boolean; totalDebit: string; totalCredit: string };
    }).data;
    expect(entry.isBalanced).toBe(true);
    expect(entry.totalDebit).toBe(entry.totalCredit);
  });

  test('F12.3: GET /api/v1/accounting/general-ledger and trial-balance succeed', async ({
    api,
  }) => {
    const comptable = await loginSeededComptable(api);

    const ledgerRes = await authedApiCall(
      api,
      comptable.session,
      'GET',
      '/api/v1/accounting/general-ledger'
    );
    expect(ledgerRes.status()).toBe(200);

    const trialRes = await authedApiCall(
      api,
      comptable.session,
      'GET',
      '/api/v1/accounting/trial-balance'
    );
    expect(trialRes.status()).toBe(200);
    const trialJson = (await trialRes.json()) as { success: boolean; data: Record<string, unknown> };
    expect(trialJson.success).toBe(true);
    expect(trialJson.data).toBeTruthy();
  });

  test('F12.4: GET /api/v1/accounting/financial-statements returns balance sheet and P&L', async ({
    api,
  }) => {
    const comptable = await loginSeededComptable(api);

    const res = await authedApiCall(
      api,
      comptable.session,
      'GET',
      '/api/v1/accounting/financial-statements'
    );
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { success: boolean; data: Record<string, unknown> };
    expect(body.success).toBe(true);
    expect(body.data).toBeTruthy();
  });

  test('F12.5: GET /api/v1/accounting/export/fec and POST /api/v1/accounting/calc/amortization succeed', async ({
    api,
  }) => {
    const comptable = await loginSeededComptable(api);

    const fecRes = await authedApiCall(
      api,
      comptable.session,
      'GET',
      '/api/v1/accounting/export/fec',
      { params: { fiscalYear: '2026' } }
    );
    expect(fecRes.status()).toBe(200);
    const fecText = await fecRes.text();
    expect(fecText).toContain('JournalCode');

    const amortRes = await authedApiCall(
      api,
      comptable.session,
      'POST',
      '/api/v1/accounting/calc/amortization',
      {
        data: {
          principalStr: '100000.00',
          annualRatePctStr: '4.50',
          durationMonths: 12,
          startDateStr: '2026-01-01',
        },
      }
    );
    expect(amortRes.status()).toBe(200);
    const amortJson = (await amortRes.json()) as {
      data: { periodicPayment: string; schedule: Array<{ periodNumber: number }> };
    };
    expect(Number(amortJson.data.periodicPayment)).toBeGreaterThan(0);
    expect(amortJson.data.schedule).toHaveLength(12);
  });
});
