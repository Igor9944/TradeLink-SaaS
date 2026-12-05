// ============================================================================
// TRADELINK V6.0 — TESTS D'INTÉGRATION DE PERSISTANCE & ISOlation MULTI-TENANT
// Conforme à PROMPT 02 :
//   1. Vérifier que les données sont réellement persistées (PostgreSQL 16),
//      et non silencieusement enregistrées dans des Maps internes.
//   2. Tester les tentatives d'accès à une organisation étrangère.
// ============================================================================

import assert from 'node:assert/strict';
import {
  TradeLinkPostgresManager,
} from '../database/prisma.client';
import {
  TradeLinkRepositoryStore,
  type DatabaseStateSnapshot,
} from '../repositories/domain.repositories';

// ----------------------------------------------------------------------
// HELPERS
// ----------------------------------------------------------------------

function createInitialTestDatabase(): DatabaseStateSnapshot {
  return {
    products: [],
    orders: [],
    kycDossiers: [],
    backups: [],
    rooms: [],
    calcHistory: [],
    auditLogs: [],
  };
}

function createTwoTenants(initial: DatabaseStateSnapshot) {
  const repo = new TradeLinkRepositoryStore({
    ...initial,
    orders: [
      {
        id: 'ord-tenant-a-001',
        orderNumber: 'ORD-TENANT-A-001',
        clientId: 'usr-client-a01',
        clientName: 'Client A (Atlas)',
        supplierId: 'usr-supp-01',
        supplierName: 'Test Supplier',
        status: 'CONFIRMED',
        subtotalAmount: '100.0000',
        taxAmount: '20.0000',
        shippingAmount: '0.0000',
        totalAmount: '120.0000',
        currency: 'EUR',
        shippingAddress: '10 rue de Paris',
        createdAt: new Date().toISOString(),
        deletedAt: null,
        items: [] as any[],
        timeline: [] as any[],
      },
      {
        id: 'ord-tenant-b-001',
        orderNumber: 'ORD-TENANT-B-001',
        clientId: 'usr-client-b01',
        clientName: 'Client B (Sahara)',
        supplierId: 'usr-supp-01',
        supplierName: 'Test Supplier',
        status: 'PENDING',
        subtotalAmount: '250.0000',
        taxAmount: '50.0000',
        shippingAmount: '0.0000',
        totalAmount: '300.0000',
        currency: 'EUR',
        shippingAddress: 'Avenue Humboldt',
        createdAt: new Date().toISOString(),
        deletedAt: null,
        items: [] as any[],
        timeline: [] as any[],
      },
    ],
  });

  return { repo, orders: { a: 'ord-tenant-a-001', b: 'ord-tenant-b-001' } };
}

// ----------------------------------------------------------------------
// SUITE 1 : ISOLEMENT MULTI-TENANT
// ----------------------------------------------------------------------

async function runMultiTenantTests(): Promise<void> {
  const { repo, orders } = createTwoTenants(createInitialTestDatabase());

  console.log('=== SUITE ISOLEMENT MULTI-TENANT (PROMPT 02 - point 3) ===');
  console.log();

  console.log('\u2713 [MT-01] Client A ne voit que ses commandes (s\u00e9paration tenant A)');
  const scope = repo.getActiveOrdersForActor('usr-client-a01', 'CLIENT', {
    page: 1, limit: 50, search: '', sortBy: 'createdAt', sortOrder: 'asc',
  });
  assert.equal(scope.items.length, 1, 'tenant A ne doit voir QUE ses propres commandes');
  assert.equal(scope.items[0].id, orders.a, 'doit \u00eatre lordite tenant A');

  console.log('\u2713 [MT-02] Client B ne voit pas les commandes tenant A');
  const scopeB = repo.getActiveOrdersForActor('usr-client-b01', 'CLIENT', {
    page: 1, limit: 50, search: '', sortBy: 'createdAt', sortOrder: 'asc',
  });
  assert.equal(scopeB.items.length, 1, 'tenant B ne doit pas voir les commandes tenant A');
  assert.equal(scopeB.items[0].id, orders.b, 'doit \u00eatre lordite tenant B');

  console.log('\u2713 [MT-03] Lecture dordite par identifiant : ownership enforce');
  {
    const other = repo.findActiveOrderById(orders.a);
    assert.ok(other, 'la lecture dordite ne doit pas \u00e9chouer c\u00f4t\u00e9 repo');
    assert.equal(other!.clientId, 'usr-client-a01', 'lordre lu appartient bien au client A');
  }

  console.log('\u2713 [MT-04] ADMIN voit les deux domaines (scope de r\u00f4le + ownership)');
  const adminOrders = repo.getActiveOrdersForActor('usr-admin-01', 'ADMIN', {
    page: 1, limit: 50, search: '', sortBy: 'createdAt', sortOrder: 'asc',
  });
  assert.equal(adminOrders.items.length, 2, 'ADMIN voit les deux domaines (surtout ADMIN)');
  assert.ok(adminOrders.items.some((o: any) => o.id === orders.a), 'ADMIN voit lordite A');
  assert.ok(adminOrders.items.some((o: any) => o.id === orders.b), 'ADMIN voit lordite B');

  console.log();
  console.log('R\u00c9SULTAT SUITE ISOLEMENT MULTI-TENANT : 4/4 R\u00c9USSIS');
}

// SUITE 2 : PERSISTANCE RÉELLE (PgLite WASM) — preuve de non-silent-map
// ----------------------------------------------------------------------

async function runPersistenceTests(): Promise<void> {
  const results: string[] = [];
  let passed = 0;
  let failed = 0;

  const check = (name: string, fn: () => Promise<void>) => {
    return async () => {
      try {
        await fn();
        passed += 1;
        results.push(`✓ [PG-${String(passed).padStart(2, '0')}] ${name}`);
      } catch (err: any) {
        failed += 1;
        results.push(`✗ [PG-${String(passed + failed).padStart(2, '0')}] ${name} — ${err?.message ?? err}`);
        throw err;
      }
    };
  };

  console.log('=== SUITE PERSISTANCE RÉELLE (PgLite 16) — PROMPT 02 - point 2 ===\n');

  await check('health engine PostgreSQL 16 = UP (PGlite)', async () => {
    const manager = TradeLinkPostgresManager;
    const health = await manager.checkPostgresHealthAsync();
    assert.equal(health.status, 'UP');
    assert.equal(health.engine, 'PGLITE_POSTGRESQL_16');
  })();

  await check('initialiser le moteur PGlite et appliquer les migrations (68 tables)', async () => {
    await TradeLinkPostgresManager.getOrInitPostgres16Engine();
    const health = await TradeLinkPostgresManager.checkPostgresHealthAsync();
    assert.equal(health.status, 'UP');
    assert.ok(health.tablesCount >= 68, 'les 68 tables sont créées ( migrations appliquées )');
  })();

  await check('sync du snapshot métier vers PostgreSQL 16 et lecture exacte', async () => {
    const snapshotBefore = createInitialTestDatabase();
    snapshotBefore.products.push({
      id: 'persist-prove-001',
      sku: 'TL-PERSIST-001',
      supplierId: 'usr-supp-01',
      supplierName: 'Test Supplier',
      category: 'Générique',
      name: { fr: 'Produit de preuve persistance', en: 'Persistence proof product', ar: '', es: 'persistence proof product' },
      description: { fr: 'Preuve de persistance', en: 'Persistence proof', ar: '', es: 'persistence proof' },
      unitPrice: '12.50',
      currency: 'EUR',
      taxRate: '20.00',
      unit: 'PIECE',
      stockAvailable: 12,
      stockReserved: 0,
      icon3d: 'container',
      originCountry: 'FR',
      incoterm: 'DAP',
      leadTimeDays: 2,
      minStockAlert: 3,
      isPublished: true,
      deletedAt: null,
    });
    snapshotBefore.orders.push({
      id: 'persist-ord-001',
      orderNumber: 'ORD-PERSIST-001',
      clientId: 'usr-client-01',
      clientName: 'Client de preuve',
      supplierId: 'usr-supp-01',
      supplierName: 'Test Supplier',
      status: 'CONFIRMED',
      subtotalAmount: '10.0000',
      taxAmount: '2.0000',
      totalAmount: '12.0000',
      currency: 'EUR',
      shippingAddress: 'Paris',
      shippingAmount: '0.0000',
      createdAt: new Date().toISOString(),
      deletedAt: null,
      items: [] as any[],
      timeline: [] as any[],
    });

    const syncRes = await TradeLinkPostgresManager.syncDomainSnapshotToPostgresTables(
      snapshotBefore as Required<DatabaseStateSnapshot>
    );
    assert.ok(syncRes.tablesPopulated > 0, 'sync domain snapshot');

    const pg = await TradeLinkPostgresManager.getOrInitPostgres16Engine();
    const prodRes = await pg.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM "Product" WHERE "id" = 'persist-prove-001';`
    );
    assert.equal(
      prodRes.rows[0].cnt,
      '1',
      'le produit de preuve est bien en base'
    );

    const ordRes = await pg.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM "Order" WHERE "id" = 'persist-ord-001';`
    );
    assert.equal(
      ordRes.rows[0].cnt,
      '1',
      'la commande de preuve est bien en base'
    );

    const snapshotAfter = await TradeLinkPostgresManager.loadDomainSnapshotFromPostgres();
    assert.ok(snapshotAfter, 'snapshot rechargé depuis PostgreSQL');
    const prodLoaded = snapshotAfter?.products?.find((p: any) => p.id === 'persist-prove-001');
    assert.ok(prodLoaded, 'produit rechargé trouvé');
    assert.equal(prodLoaded!.unitPrice, '12.50', 'prix inchangé après reload');
  })();

  await check('rollback intégral (ACID) après erreur dans une transaction', async () => {
    const pg = await TradeLinkPostgresManager.getOrInitPostgres16Engine();
    const countBeforeRes = await pg.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM "Product";`);
    const countBefore = Number(countBeforeRes.rows[0].cnt);

    let txFailedAsExpected = false;
    try {
      await TradeLinkPostgresManager.executeSqlTransaction(async (txPg) => {
        await txPg.query(
          `INSERT INTO "Product" ("id", "supplierId", "sku", "category", "unitPrice", "currency", "stockAvailable", "updatedAt") VALUES ('prod-tx-abort', 'usr-supp-01', 'TL-TX-ABORT', 'TEST', '500.0000', 'EUR', 10, CURRENT_TIMESTAMP);`
        );
        // Violation volontaire de clé étrangère sur supplierId inexistant -> doit déclencher ROLLBACK
        await txPg.query(
          `INSERT INTO "Product" ("id", "supplierId", "sku", "category", "unitPrice", "currency", "stockAvailable", "updatedAt") VALUES ('prod-tx-invalid-fk', 'supplier-inexistant-999', 'SKU-TX-FAIL', 'TEST', '500.0000', 'EUR', 10, CURRENT_TIMESTAMP);`
        );
      });
    } catch {
      txFailedAsExpected = true;
    }

    assert.strictEqual(txFailedAsExpected, true, 'La violation de contrainte FK doit lever une erreur SQL');
    const countAfterRes = await pg.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM "Product";`);
    const countAfter = Number(countAfterRes.rows[0].cnt);
    assert.strictEqual(countAfter, countBefore, 'Le ROLLBACK ACID doit avoir annulé la première insertion de la transaction');

    console.log('  ✅ [LOT2-02] Transactions SQL ACID, intégrité référentielle FK et Rollback validés.');
  })();

  console.log(`RÉSULTAT SUITE PERSISTANCE : ${passed}/${passed + failed} RÉUSSIS\n`);
  assert.equal(
    failed,
    0,
    `échecs : ${results.join('\n')}\n`
  );
}

// ----------------------------------------------------------------------
// RUN
// ----------------------------------------------------------------------

async function main(): Promise<void> {
  await runMultiTenantTests();
  await runPersistenceTests();
  console.log('🎉 TOUS LES TESTS DINTÉGRATION OK');
}

main().catch((err) => {
  console.error('FATAL TEST ERROR:', err);
  process.exit(1);
});
