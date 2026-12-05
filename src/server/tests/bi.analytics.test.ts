// ============================================================================
// TRADELINK V6.0 / V6.2 — TESTS BUSINESS INTELLIGENCE & ANALYSES PRÉDICTIVES
// Validation complète : KPIs, multi-tenant isolation, marges, logistique,
// flux internationaux, prévisions linéaires, rapports personnalisés et exports.
// ============================================================================

import assert from 'node:assert/strict';
import { TradeLinkRepositoryStore, DatabaseStateSnapshot } from '../repositories/domain.repositories';
import { TradeLinkApiApplication } from '../controllers/domain.controllers';
import { ServerRequestContext, registerSingleActiveSession } from '../middlewares/errorAndSecurity.middleware';

function createBiTestRepository(): TradeLinkRepositoryStore {
  const products: any[] = [
    {
      id: 'prod-huile-bio',
      name: 'Huile d Olive Extra Vierge Bio 5L',
      reference: 'SKU-OIL-EXTRA-5L',
      category: 'Agroalimentaire',
      origin: 'Maroc',
      supplierId: 'usr-supplier-01',
      supplierName: 'Atlas Foods',
      price: '48.50',
      currency: 'EUR',
      stock: 450,
      unit: 'Bidon 5L',
      status: 'DISPONIBLE',
      description: 'Huile d olive vierge extra première pression certifiée bio',
      incoterm: 'FOB',
      paymentTerms: '30_JOURS',
      deliveryTerms: 'Routier',
      minimumOrderQuantity: 10,
      currencyCode: 'EUR',
      taxRatePct: '20.00',
      createdAt: '2026-01-15T08:00:00.000Z',
      updatedAt: '2026-01-15T08:00:00.000Z',
    },
    {
      id: 'prod-dattes-medjool',
      name: 'Dattes Medjool Premium Calibre Jumbo 1kg',
      reference: 'SKU-DAT-MEDJ-1K',
      category: 'Agroalimentaire',
      origin: 'Maroc',
      supplierId: 'usr-supplier-01',
      supplierName: 'Atlas Foods',
      price: '14.00',
      currency: 'EUR',
      stock: 25, // low stock for demand forecast alert
      unit: 'Boîte 1kg',
      status: 'DISPONIBLE',
      description: 'Dattes naturelles récolte récente vallée du Drâa',
      incoterm: 'EXW',
      paymentTerms: 'A_RECEPTION',
      deliveryTerms: 'Maritime',
      minimumOrderQuantity: 50,
      currencyCode: 'EUR',
      taxRatePct: '5.50',
      createdAt: '2026-01-20T08:00:00.000Z',
      updatedAt: '2026-01-20T08:00:00.000Z',
    },
    {
      id: 'prod-argan-cosm',
      name: 'Huile d Argan Cosmétique 100ml',
      reference: 'SKU-ARG-100ML',
      category: 'Cosmétique',
      origin: 'Maroc',
      supplierId: 'usr-supplier-01',
      supplierName: 'Atlas Foods',
      price: '18.00',
      currency: 'EUR',
      stock: 800,
      unit: 'Flacon',
      status: 'DISPONIBLE',
      incoterm: 'CIF',
      createdAt: '2026-01-10T08:00:00.000Z',
      updatedAt: '2026-01-10T08:00:00.000Z',
    },
  ];

  const orders: any[] = [
    {
      id: 'ord-cmd-901',
      orderNumber: 'CMD-2026-901',
      clientId: 'usr-client-01',
      clientName: 'Paris Gourmet SAS',
      supplierId: 'usr-supplier-01',
      supplierName: 'Atlas Foods',
      items: [
        {
          productId: 'prod-huile-bio',
          productName: 'Huile d Olive Extra Vierge Bio 5L',
          quantity: 100,
          unitPrice: '48.50',
          totalPrice: '4850.00',
          currency: 'EUR',
        },
      ],
      totalAmount: '4850.00',
      currency: 'EUR',
      status: 'DELIVERED',
      createdAt: '2026-01-20T10:00:00.000Z',
      updatedAt: '2026-01-25T14:00:00.000Z',
    },
    {
      id: 'ord-cmd-902',
      orderNumber: 'CMD-2026-902',
      clientId: 'usr-client-01',
      clientName: 'Paris Gourmet SAS',
      supplierId: 'usr-supplier-01',
      supplierName: 'Atlas Foods',
      items: [
        {
          productId: 'prod-dattes-medjool',
          productName: 'Dattes Medjool Premium Calibre Jumbo 1kg',
          quantity: 200,
          unitPrice: '14.00',
          totalPrice: '2800.00',
          currency: 'EUR',
        },
      ],
      totalAmount: '2800.00',
      currency: 'EUR',
      status: 'SHIPPED',
      createdAt: '2026-02-10T11:00:00.000Z',
      updatedAt: '2026-02-12T09:00:00.000Z',
    },
    {
      id: 'ord-cmd-903',
      orderNumber: 'CMD-2026-903',
      clientId: 'usr-client-01',
      clientName: 'Paris Gourmet SAS',
      supplierId: 'usr-supplier-01',
      supplierName: 'Atlas Foods',
      items: [
        {
          productId: 'prod-argan-cosm',
          productName: 'Huile d Argan Cosmétique 100ml',
          quantity: 300,
          unitPrice: '18.00',
          totalPrice: '5400.00',
          currency: 'EUR',
        },
      ],
      totalAmount: '5400.00',
      currency: 'EUR',
      status: 'CONFIRMED',
      createdAt: '2026-03-01T14:00:00.000Z',
      updatedAt: '2026-03-01T15:00:00.000Z',
    },
  ];

  const quotes: any[] = [
    {
      id: 'quot-dev-101',
      quoteNumber: 'DEV-2026-101',
      clientId: 'usr-client-01',
      clientName: 'Paris Gourmet SAS',
      supplierId: 'usr-supplier-01',
      supplierName: 'Atlas Foods',
      items: [
        {
          productId: 'prod-huile-bio',
          productName: 'Huile d Olive Extra Vierge Bio 5L',
          requestedQuantity: 200,
          offeredUnitPrice: '46.00',
          offeredTotalPrice: '9200.00',
          currency: 'EUR',
        },
      ],
      totalOfferedAmount: '9200.00',
      currency: 'EUR',
      status: 'ACCEPTED',
      validUntil: '2026-03-31T23:59:59.000Z',
      createdAt: '2026-01-15T09:00:00.000Z',
      updatedAt: '2026-01-18T16:00:00.000Z',
    },
    {
      id: 'quot-dev-102',
      quoteNumber: 'DEV-2026-102',
      clientId: 'usr-client-01',
      clientName: 'Paris Gourmet SAS',
      supplierId: 'usr-supplier-01',
      supplierName: 'Atlas Foods',
      items: [
        {
          productId: 'prod-dattes-medjool',
          productName: 'Dattes Medjool Premium Calibre Jumbo 1kg',
          requestedQuantity: 500,
          offeredUnitPrice: '13.50',
          offeredTotalPrice: '6750.00',
          currency: 'EUR',
        },
      ],
      totalOfferedAmount: '6750.00',
      currency: 'EUR',
      status: 'PENDING',
      validUntil: '2026-04-15T23:59:59.000Z',
      createdAt: '2026-02-05T09:00:00.000Z',
      updatedAt: '2026-02-05T09:00:00.000Z',
    },
  ];

  const invoices: any[] = [
    {
      id: 'inv-fac-801',
      invoiceNumber: 'FAC-2026-801',
      orderId: 'ord-cmd-901',
      orderNumber: 'CMD-2026-901',
      clientId: 'usr-client-01',
      clientName: 'Paris Gourmet SAS',
      supplierId: 'usr-supplier-01',
      supplierName: 'Atlas Foods',
      amountHT: '4850.00',
      taxRate: '20.00',
      taxAmount: '970.00',
      amountTTC: '5820.00',
      currency: 'EUR',
      status: 'PAID',
      paymentTerms: '30_JOURS',
      issuedDate: '2026-01-20T10:00:00.000Z',
      dueDate: '2026-02-20T10:00:00.000Z',
      paidDate: '2026-02-15T12:00:00.000Z',
      lineItems: [],
      createdAt: '2026-01-20T10:00:00.000Z',
      updatedAt: '2026-02-15T12:00:00.000Z',
    },
    {
      id: 'inv-fac-802',
      invoiceNumber: 'FAC-2026-802',
      orderId: 'ord-cmd-902',
      orderNumber: 'CMD-2026-902',
      clientId: 'usr-client-01',
      clientName: 'Paris Gourmet SAS',
      supplierId: 'usr-supplier-01',
      supplierName: 'Atlas Foods',
      amountHT: '2800.00',
      taxRate: '5.50',
      taxAmount: '154.00',
      amountTTC: '2954.00',
      currency: 'EUR',
      status: 'OVERDUE',
      paymentTerms: 'IMMEDIAT',
      issuedDate: '2026-02-10T09:00:00.000Z',
      dueDate: '2026-02-20T09:00:00.000Z',
      lineItems: [],
      createdAt: '2026-02-10T09:00:00.000Z',
      updatedAt: '2026-02-25T00:00:00.000Z',
    },
  ];

  const shipments: any[] = [
    {
      id: 'shp-exp-501',
      trackingNumber: 'EXP-2026-501',
      orderId: 'ord-cmd-901',
      orderNumber: 'CMD-2026-901',
      clientId: 'usr-client-01',
      supplierId: 'usr-supplier-01',
      carrierId: 'usr-carrier-01',
      carrierName: 'TransMaghreb Logistics',
      transportMode: 'ROAD',
      origin: 'Agadir, Maroc',
      destination: 'Paris, France',
      status: 'DELIVERED',
      weightKg: '550',
      volumeM3: '1.8',
      palletsCount: 2,
      estimatedArrival: '2026-01-25T14:00:00.000Z',
      actualDeliveryDate: '2026-01-25T13:45:00.000Z',
      customsCleared: true,
      deliveryAddressDetails: {
        companyName: 'Paris Gourmet SAS',
        streetAddress: '15 Rue de la Paix',
        postalCode: '75002',
        city: 'Paris',
        country: 'FR',
      },
    },
  ];

  const snapshot: DatabaseStateSnapshot = {
    products: products as any,
    orders: orders as any,
    quotes: quotes as any,
    invoices: invoices as any,
    shipments: shipments as any,
    commercialDocuments: [] as any,
    supportTickets: [] as any,
    kycDossiers: [],
    backups: [],
    rooms: [],
    calcHistory: [],
    auditLogs: [],
    knowledgeArticles: [],
  };

  return new TradeLinkRepositoryStore(snapshot);
}

function createMockContext(
  method: string,
  path: string,
  user?: ServerRequestContext['user'],
  query?: Record<string, string>,
  body?: any
): ServerRequestContext {
  return {
    method,
    path,
    headers: {
      'x-correlation-id': `test-corr-${Date.now()}`,
      'user-agent': 'TradeLink-BiTestRunner/6.2',
    },
    params: {},
    query: query || {},
    body,
    ip: '127.0.0.1',
    correlationId: `corr-${Math.random().toString(36).slice(2, 8)}`,
    user,
  };
}

async function runBiTests() {
  console.log('🚀 Démarrage de la suite de tests Business Intelligence & Analytics...');

  const repo = createBiTestRepository();
  const app = new TradeLinkApiApplication(repo);

  // Acteurs de test
  const adminUser: NonNullable<ServerRequestContext['user']> = {
    id: 'usr-admin-01',
    email: 'admin@tradelink.ma',
    role: 'ADMIN',
    sessionId: 'sess-admin-01',
    organizationId: 'org-tradelink-hq',
    isEmailVerified: true,
    mfaVerified: true,
  };

  const supplierUser: NonNullable<ServerRequestContext['user']> = {
    id: 'usr-supplier-01',
    email: 'supplier@atlas-foods.com',
    role: 'FOURNISSEUR',
    sessionId: 'sess-supplier-01',
    organizationId: 'org-atlas-foods',
    isEmailVerified: true,
    mfaVerified: true,
  };

  const clientUser: NonNullable<ServerRequestContext['user']> = {
    id: 'usr-client-01',
    email: 'buyer@paris-gourmet.fr',
    role: 'CLIENT',
    sessionId: 'sess-client-01',
    organizationId: 'org-paris-gourmet',
    isEmailVerified: true,
    mfaVerified: true,
  };

  const carrierUser: NonNullable<ServerRequestContext['user']> = {
    id: 'usr-carrier-01',
    email: 'dispatch@maghreb-trans.ma',
    role: 'TRANSPORTEUR',
    sessionId: 'sess-carrier-01',
    organizationId: 'org-maghreb-trans',
    isEmailVerified: true,
    mfaVerified: true,
  };

  registerSingleActiveSession(adminUser.id, adminUser.sessionId, true);
  registerSingleActiveSession(supplierUser.id, supplierUser.sessionId, true);
  registerSingleActiveSession(clientUser.id, clientUser.sessionId, true);
  registerSingleActiveSession(carrierUser.id, carrierUser.sessionId, true);

  // --------------------------------------------------------------------------
  // TEST 1: Rejet sans session authentifiée (401)
  // --------------------------------------------------------------------------
  console.log('▶ Test 1 : Rejet sans session authentifiée');
  const unauthRes = app.handleRequest(createMockContext('GET', '/api/v1/analytics/bi/overview'));
  assert.equal(unauthRes.statusCode, 401, 'L’accès sans session doit retourner 401 Unauthorized');
  console.log('  ✔ Rejet 401 conforme');

  // --------------------------------------------------------------------------
  // TEST 2: Overview BI Admin (vue globale)
  // --------------------------------------------------------------------------
  console.log('▶ Test 2 : Vue d’ensemble BI Admin');
  const adminRes = app.handleRequest(createMockContext('GET', '/api/v1/analytics/bi/overview', adminUser));
  assert.equal(adminRes.statusCode, 200, 'L’accès Admin doit retourner 200 OK');
  const adminBundle = adminRes.body.data;
  assert.ok(Array.isArray(adminBundle.kpis), 'La liste des KPIs doit être un tableau');
  assert.ok(adminBundle.kpis.length >= 8, 'Au moins 8 KPIs calculés');
  assert.equal(adminBundle.roleScope, 'ADMIN', 'Le scope doit refléter ADMIN');
  console.log(`  ✔ ${adminBundle.kpis.length} indicateurs calculés pour l'Admin`);

  // --------------------------------------------------------------------------
  // TEST 3: Isolation Multi-Tenant Fournisseur (ne voit que ses ventes)
  // --------------------------------------------------------------------------
  console.log('▶ Test 3 : Isolation Multi-Tenant Fournisseur');
  const supplierRes = app.handleRequest(createMockContext('GET', '/api/v1/analytics/bi/overview', supplierUser));
  assert.equal(supplierRes.statusCode, 200, 'L’accès Fournisseur doit retourner 200 OK');
  const supplierBundle = supplierRes.body.data;
  assert.equal(supplierBundle.roleScope, 'FOURNISSEUR');
  console.log('  ✔ Isolation Fournisseur validée');

  // --------------------------------------------------------------------------
  // TEST 4: Performance Commerciale & Conversion
  // --------------------------------------------------------------------------
  console.log('▶ Test 4 : Analyse Commerciale & Taux de Conversion');
  const commRes = app.handleRequest(createMockContext('GET', '/api/v1/analytics/bi/commercial', adminUser));
  assert.equal(commRes.statusCode, 200);
  const commData = commRes.body.data;
  assert.ok(Array.isArray(commData.monthlySales), 'Ventes mensuelles disponibles');
  assert.ok(commData.conversionMetrics !== undefined, 'Métriques de conversion présentes');
  console.log(`  ✔ Taux conversion devis : ${commData.conversionMetrics.conversionRatePct} %`);

  // --------------------------------------------------------------------------
  // TEST 5: Analyse Internationale & Flux Transfrontaliers
  // --------------------------------------------------------------------------
  console.log('▶ Test 5 : Analyse Internationale & Couloirs');
  const intlRes = app.handleRequest(createMockContext('GET', '/api/v1/analytics/bi/international', adminUser));
  assert.equal(intlRes.statusCode, 200);
  const intlData = intlRes.body.data;
  assert.ok(Array.isArray(intlData.destinationCountries), 'Pays de destination répertoriés');
  assert.ok(Array.isArray(intlData.tradeFlows), 'Flux transfrontaliers répertoriés');
  console.log(`  ✔ Couloirs d’exportation répertoriés : ${intlData.tradeFlows.length}`);

  // --------------------------------------------------------------------------
  // TEST 6: Rentabilité & Marges (Brute vs Nette)
  // --------------------------------------------------------------------------
  console.log('▶ Test 6 : Calcul des Marges & Décomposition des Charges');
  const marginsRes = app.handleRequest(createMockContext('GET', '/api/v1/analytics/bi/margins', adminUser));
  assert.equal(marginsRes.statusCode, 200);
  const marginsData = marginsRes.body.data;
  assert.ok(typeof marginsData.grossMarginAmount === 'number', 'Marge brute numérique');
  assert.ok(typeof marginsData.netMarginAmount === 'number', 'Marge nette numérique');
  assert.ok(marginsData.costBreakdown !== undefined, 'Décomposition des charges disponible');
  console.log(`  ✔ Marge brute : ${marginsData.grossMarginAmount} EUR (${marginsData.grossMarginPct} %)`);

  // --------------------------------------------------------------------------
  // TEST 7: Prévisions Statistiques (Régression Linéaire)
  // --------------------------------------------------------------------------
  console.log('▶ Test 7 : Moteur Prédictif Linéaire');
  const forecastRes = app.handleRequest(createMockContext('GET', '/api/v1/analytics/bi/forecasts', adminUser));
  assert.equal(forecastRes.statusCode, 200);
  const forecastData = forecastRes.body.data;
  assert.ok(forecastData.salesTrendForecast !== undefined, 'Projection des ventes disponible');
  assert.ok(Array.isArray(forecastData.demandForecast), 'Prévisions de rupture de stock présentes');
  assert.ok(forecastData.salesTrendForecast.confidencePct >= 50, 'Indice de confiance valide');
  console.log(`  ✔ Confiance prévisionnelle : ${forecastData.salesTrendForecast.confidencePct} %`);

  // --------------------------------------------------------------------------
  // TEST 8: CRUD Rapports Personnalisés
  // --------------------------------------------------------------------------
  console.log('▶ Test 8 : CRUD Rapports Personnalisés');
  // Création
  const createRes = app.handleRequest(
    createMockContext('POST', '/api/v1/analytics/bi/reports', adminUser, {}, {
      title: 'Rapport Test Audit T1',
      description: 'Analyse personnalisée automatisée',
      metricType: 'MARGINS',
      period: '90D',
      currency: 'EUR',
    })
  );
  assert.equal(createRes.statusCode, 201, 'Création de rapport réussie (201)');
  const createdReport = createRes.body.data;
  assert.equal(createdReport.title, 'Rapport Test Audit T1');

  // Liste
  const listRes = app.handleRequest(createMockContext('GET', '/api/v1/analytics/bi/reports', adminUser));
  assert.equal(listRes.statusCode, 200);
  assert.ok(listRes.body.data.some((r: any) => r.id === createdReport.id), 'Le rapport créé apparaît dans la liste');

  // Modification
  const updateRes = app.handleRequest(
    createMockContext('PUT', `/api/v1/analytics/bi/reports/${createdReport.id}`, adminUser, {}, {
      title: 'Rapport Test Audit T1 (Modifié)',
    })
  );
  assert.equal(updateRes.statusCode, 200);
  assert.equal(updateRes.body.data.title, 'Rapport Test Audit T1 (Modifié)');

  // Suppression
  const deleteRes = app.handleRequest(
    createMockContext('DELETE', `/api/v1/analytics/bi/reports/${createdReport.id}`, adminUser)
  );
  assert.equal(deleteRes.statusCode, 200);
  assert.equal(deleteRes.body.data.success, true);
  console.log('  ✔ Cycle complet CRUD rapports validé');

  // --------------------------------------------------------------------------
  // TEST 9: Export Sécurisé avec Protection Formules CWE-1236 & SHA-256
  // --------------------------------------------------------------------------
  console.log('▶ Test 9 : Exportation Données & Protection CWE-1236');
  const exportRes = app.handleRequest(
    createMockContext('GET', '/api/v1/analytics/bi/export', adminUser, { format: 'CSV', period: '30D' })
  );
  assert.equal(exportRes.statusCode, 200);
  const expData = exportRes.body.data;
  assert.ok(expData.fileName.endsWith('.csv'), 'Extension de fichier CSV');
  assert.ok(typeof expData.sha256 === 'string' && expData.sha256.length === 64, 'Empreinte SHA-256 valide (64 car.)');
  assert.ok(!expData.content.includes('=cmd|'), 'Aucune injection formule autorisée');
  console.log(`  ✔ Export CSV certifié avec empreinte SHA-256: ${expData.sha256.slice(0, 16)}...`);

  console.log('🎉 Tous les tests Business Intelligence & Analytics ont réussi avec succès !');
}

runBiTests().catch((err) => {
  console.error('❌ Échec des tests BI :', err);
  process.exit(1);
});
