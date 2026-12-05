// ============================================================================
// TRADELINK V6.2 — SUITE LOT 12 : SÉCURITÉ AUTH/MFA/30M/CSRF & ISOLATION MULTI-TENANT
// Vérifie :
// 1. Expiration de session 30 min (1800s) + cookie Max-Age=1800 + blocage refresh expiré
// 2. MFA obligatoire en session pour tous les rôles opérationnels + blocage /mfa/recovery-codes pré-MFA + VISITEUR
// 3. CSRF strict sur /api/v1/auth/* mutantes authentifiées par cookie
// 4. JWT alg:none rejeté + validateProductionSecurityEnv() fail-closed + zéro fuite sandbox en prod
// 5. Migration Prisma Organization + Product (organizationId, sku) multi-tenant en PGlite/PG16
// 6. Isolation inter-organisations 403 (Org A vs Org B) sur les 18 vecteurs IDOR
// ============================================================================

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../app';
import { TradeLinkPostgresManager } from '../database/prisma.client';
import { TradeLinkRedisManager } from '../database/redis.client';
import { TradeLinkRepositoryStore, DatabaseStateSnapshot } from '../repositories/domain.repositories';
import { TradeLinkApiApplication } from '../controllers/domain.controllers';
import { TradeLinkDomainServices } from '../services/domain.services';
import { registerSingleActiveSession, ServerRequestContext } from '../middlewares/errorAndSecurity.middleware';
import { computeCurrentTotpCode, verifyJwtAccessToken } from '../../services/securityCrypto';
import { BillingDocumentEngine, BillingDocumentError } from '../../services/billingDocumentEngine';
import { defaultCatalogEngine } from '../../services/catalogEngine';
import { GlobalSearchEngine, SearchAndAnalyticsCache } from '../../services/globalSearchAndAnalyticsEngine';
import { defaultStockEngine } from '../../services/stockEngine';
import { loginWithMfa } from './helpers/authTestHelper';

function httpRequestJson(
  options: http.RequestOptions,
  body?: string
): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: any }> {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: data ? JSON.parse(data) : {},
          });
        } catch {
          resolve({ statusCode: res.statusCode ?? 0, headers: res.headers, body: data });
        }
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function registerAndOnboardUser(
  app: TradeLinkApiApplication,
  repo: TradeLinkRepositoryStore,
  params: {
    email: string;
    password: string;
    companyName: string;
    requestedRole: 'CLIENT' | 'FOURNISSEUR' | 'TRANSPORTEUR';
    taxId: string;
    country?: string;
  }
) {
  const regRes = app.handleRequest({
    method: 'POST',
    path: '/api/v1/auth/register',
    headers: {},
    query: {},
    params: {},
    body: {
      email: params.email,
      password: params.password,
      companyName: params.companyName,
      requestedRole: params.requestedRole,
      taxId: params.taxId,
      country: params.country ?? 'MA',
      termsAccepted: true,
      privacyAccepted: true,
    },
    correlationId: `reg-${params.email}`,
    ipAddress: '127.0.0.1',
  });
  assert.strictEqual(regRes.statusCode, 201, `Inscription ${params.email} doit réussir`);
  const otp = (regRes.body.data as any).sandboxOtpCode as string;
  assert.ok(otp, 'Sandbox OTP code doit être émis en test');

  const verifyOtpRes = app.handleRequest({
    method: 'POST',
    path: '/api/v1/auth/verify-otp',
    headers: {},
    query: {},
    params: {},
    body: { email: params.email, code: otp },
    correlationId: `otp-${params.email}`,
    ipAddress: '127.0.0.1',
  });
  assert.strictEqual(verifyOtpRes.statusCode, 200, `OTP ${params.email} doit réussir`);

  const visitorAuth = loginWithMfa(app, {
    email: params.email,
    password: params.password,
  });
  assert.strictEqual(visitorAuth.user.role, 'VISITEUR', 'Le compte reste visiteur avant la décision KYC');
  const dossier = repo.getSnapshot().kycDossiers.find((candidate) => candidate.userId === visitorAuth.user.id);
  assert.ok(dossier, `Un dossier KYC doit être initialisé pour ${params.email}`);
  repo.executeTransaction((tx) => {
    const reviewableDossier = tx.kycDossiers.find((candidate) => candidate.id === dossier.id);
    if (!reviewableDossier) throw new Error(`Dossier KYC introuvable pour ${params.email}`);
    reviewableDossier.status = 'SUBMITTED_IN_TIME_PENDING_REVIEW';
    reviewableDossier.submittedAt = new Date().toISOString();
  });

  const kycAdminActor: NonNullable<ServerRequestContext['user']> = {
    id: 'usr-lot12-kyc-admin',
    email: 'kyc-admin@tradelink.ma',
    role: 'ADMIN',
    sessionId: 'sess-lot12-kyc-admin',
    companyName: 'TradeLink KYC Administration',
    organizationId: 'org-tradelink-hq',
    mfaVerified: true,
  };
  registerSingleActiveSession(kycAdminActor.id, kycAdminActor.sessionId, true);
  const decisionRes = app.handleRequest({
    method: 'PUT',
    path: `/api/v1/kyc/${dossier.id}/decision`,
    headers: {},
    query: {},
    params: {},
    body: { decision: 'VALIDATED' },
    correlationId: `lot12-kyc-approved-${visitorAuth.user.id}`,
    ipAddress: '127.0.0.1',
    user: kycAdminActor,
  });
  assert.strictEqual(decisionRes.statusCode, 200, `Le dossier KYC de ${params.email} doit être approuvé`);

  const activeAuth = loginWithMfa(app, {
    email: params.email,
    password: params.password,
  });
  assert.strictEqual(activeAuth.user.role, params.requestedRole, 'Le rôle demandé est attribué après validation KYC');
  return activeAuth;
}

function createInitialSnapshot(): DatabaseStateSnapshot {
  return {
    products: [],
    orders: [],
    kycDossiers: [],
    backups: [],
    rooms: [],
    calcHistory: [],
    auditLogs: [],
    quotes: [],
    invoices: [],
    payments: [],
    shipments: [],
    commercialDocuments: [],
  };
}

async function runLot12Tests() {
  console.log('================================================================================');
  console.log('🔐 TRADELINK V6.2 — SUITE LOT 12 : AUTH/MFA/30M/CSRF & ISOLATION MULTI-TENANT');
  console.log('================================================================================\n');

  const repo = new TradeLinkRepositoryStore(createInitialSnapshot());
  const app = new TradeLinkApiApplication(repo);

  // --------------------------------------------------------------------------
  // 1. Session Expiry 30 Minutes (1800s) + Expired Session Refresh Block
  // --------------------------------------------------------------------------
  {
    assert.strictEqual(TradeLinkRedisManager.getSessionTtlSeconds(), 1800, 'TTL session par défaut = 1800s (30 min)');

    const loginRes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/auth/login',
      headers: {},
      query: {},
      params: {},
      body: { email: 's.mansouri@atlas-import.ma', password: 'ClientAtlas!2026' },
      correlationId: 'lot12-ttl-login',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(loginRes.statusCode, 200);
    const setCookie = loginRes.headers['Set-Cookie'] ?? '';
    assert.ok(setCookie.includes('Max-Age=1800'), `Cookie login doit inclure Max-Age=1800 (reçu: ${setCookie})`);

    const loginData = loginRes.body.data as any;
    const savedSessions = repo.getUserSessions(loginData.userId);
    const currentSess = savedSessions.find((s) => s.id === loginData.sessionId);
    assert.ok(currentSess, 'Session persistée dans le repository');
    const ttlDeltaMs = new Date(currentSess!.expiresAt).getTime() - new Date(currentSess!.createdAt).getTime();
    assert.ok(ttlDeltaMs >= 1790 * 1000 && ttlDeltaMs <= 1810 * 1000, `expiresAt doit être ~1800s (reçu ${ttlDeltaMs}ms)`);

    // MFA setup + verify refreshes Set-Cookie Max-Age=1800
    const pendingUser: NonNullable<ServerRequestContext['user']> = {
      id: loginData.userId,
      email: loginData.email,
      role: loginData.role,
      sessionId: loginData.sessionId,
      companyName: loginData.companyName,
      organizationId: loginData.organizationId,
      mfaVerified: false,
    };

    // Calling /mfa/verify before /mfa/setup on a fresh non-admin without secret -> 400 MFA_NOT_CONFIGURED
    const verifyBeforeSetup = app.handleRequest({
      method: 'POST',
      path: '/api/v1/auth/mfa/verify',
      headers: {},
      query: {},
      params: {},
      body: { code: '123456' },
      correlationId: 'lot12-mfa-before-setup',
      ipAddress: '127.0.0.1',
      user: pendingUser,
    });
    assert.strictEqual(verifyBeforeSetup.statusCode, 400);
    assert.strictEqual(verifyBeforeSetup.body.error?.code, 'MFA_NOT_CONFIGURED');

    // Pre-MFA block on /api/v1/auth/mfa/recovery-codes & business routes -> 403 SESSION_MFA_MANDATORY
    const preMfaRecovery = app.handleRequest({
      method: 'POST',
      path: '/api/v1/auth/mfa/recovery-codes',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'lot12-premfa-rec',
      ipAddress: '127.0.0.1',
      user: pendingUser,
    });
    assert.strictEqual(preMfaRecovery.statusCode, 403);
    assert.strictEqual(preMfaRecovery.body.error?.code, 'SESSION_MFA_MANDATORY');

    const preMfaOrders = app.handleRequest({
      method: 'GET',
      path: '/api/v1/orders',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'lot12-premfa-orders',
      ipAddress: '127.0.0.1',
      user: pendingUser,
    });
    assert.strictEqual(preMfaOrders.statusCode, 403);
    assert.strictEqual(preMfaOrders.body.error?.code, 'SESSION_MFA_MANDATORY');

    // Additional pre-MFA blocked paths (/auth/profile, /auth/sessions, /auth/devices, /auth/login-attempts)
    for (const [m, p, b] of [
      ['PUT', '/api/v1/auth/profile', { firstName: 'NoMfa' }],
      ['GET', '/api/v1/auth/sessions', {}],
      ['GET', '/api/v1/auth/devices', {}],
      ['DELETE', '/api/v1/auth/devices/dev-any', {}],
      ['GET', '/api/v1/auth/login-attempts', {}],
    ] as const) {
      const blockedPreMfa = app.handleRequest({
        method: m,
        path: p,
        headers: {},
        query: {},
        params: {},
        body: b,
        correlationId: `lot12-premfa-${m}-${p}`,
        ipAddress: '127.0.0.1',
        user: pendingUser,
      });
      assert.strictEqual(blockedPreMfa.statusCode, 403, `${m} ${p} pré-MFA doit retourner 403`);
      assert.strictEqual(blockedPreMfa.body.error?.code, 'SESSION_MFA_MANDATORY');
    }

    // /auth/mfa/verify-recovery is allowed pre-MFA (not blocked by SESSION_MFA_MANDATORY)
    const preMfaVerifyRecovery = app.handleRequest({
      method: 'POST',
      path: '/api/v1/auth/mfa/verify-recovery',
      headers: {},
      query: {},
      params: {},
      body: { recoveryCode: 'INVALID-CODE-0000' },
      correlationId: 'lot12-premfa-verify-recovery',
      ipAddress: '127.0.0.1',
      user: pendingUser,
    });
    assert.strictEqual(preMfaVerifyRecovery.statusCode, 401);
    assert.strictEqual(preMfaVerifyRecovery.body.error?.code, 'MFA_RECOVERY_CODE_INVALID_OR_USED');

    // Setup + Verify MFA
    const setupRes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/auth/mfa/setup',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'lot12-mfa-setup',
      ipAddress: '127.0.0.1',
      user: pendingUser,
    });
    assert.strictEqual(setupRes.statusCode, 200);
    const code = computeCurrentTotpCode((setupRes.body.data as any).secretBase32);
    const verifyRes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/auth/mfa/verify',
      headers: {},
      query: {},
      params: {},
      body: { code },
      correlationId: 'lot12-mfa-verify',
      ipAddress: '127.0.0.1',
      user: pendingUser,
    });
    assert.strictEqual(verifyRes.statusCode, 200);
    assert.ok((verifyRes.headers['Set-Cookie'] ?? '').includes('Max-Age=1800'), 'Cookie /mfa/verify doit inclure Max-Age=1800');

    // Post-MFA recovery-codes works (200)
    const authedUser = { ...pendingUser, mfaVerified: true };
    const postMfaRecovery = app.handleRequest({
      method: 'POST',
      path: '/api/v1/auth/mfa/recovery-codes',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'lot12-postmfa-rec',
      ipAddress: '127.0.0.1',
      user: authedUser,
    });
    assert.strictEqual(postMfaRecovery.statusCode, 200);

    // Refresh token succeeds while session is active and preserves mfaVerified + Max-Age=1800
    const refreshOk = app.handleRequest({
      method: 'POST',
      path: '/api/v1/auth/refresh',
      headers: {},
      query: {},
      params: {},
      body: { refreshToken: loginData.refreshToken },
      correlationId: 'lot12-refresh-ok',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(refreshOk.statusCode, 200);
    assert.ok((refreshOk.headers['Set-Cookie'] ?? '').includes('Max-Age=1800'));
    const rotatedAccess = verifyJwtAccessToken((refreshOk.body.data as any).accessToken);
    assert.strictEqual(rotatedAccess?.mfaVerified, true);

    // Simulate expired/revoked 30-min session -> refresh MUST fail with 401 SESSION_REVOKED_SINGLE_ACCESS_POLICY
    TradeLinkRedisManager.revokeActiveSessionForUser(loginData.userId);
    const refreshExpired = app.handleRequest({
      method: 'POST',
      path: '/api/v1/auth/refresh',
      headers: {},
      query: {},
      params: {},
      body: { refreshToken: (refreshOk.body.data as any).refreshToken },
      correlationId: 'lot12-refresh-exp',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(refreshExpired.statusCode, 401);
    assert.strictEqual(refreshExpired.body.error?.code, 'SESSION_REVOKED_SINGLE_ACCESS_POLICY');
    console.log('✓ [LOT12-01] Session TTL 1800s (30 min), MFA obligatoire session, blocage recovery-codes pré-MFA & blocage refresh expiré validés.');
  }

  // --------------------------------------------------------------------------
  // 2. JWT alg:none Rejection & Production Env Security Enforcement
  // --------------------------------------------------------------------------
  {
    const serverApp = createApp({ repositoryStore: repo });
    const srv = http.createServer(serverApp);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const { port } = srv.address() as { port: number };
    try {
      const algNoneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const algNonePayload = Buffer.from(
        JSON.stringify({
          sub: 'usr-admin-01',
          email: 'k.benali@tradelink-global.com',
          role: 'ADMIN',
          sessionId: 'sess-forged',
          mfaVerified: true,
          exp: Math.floor(Date.now() / 1000) + 3600,
        })
      ).toString('base64url');
      const forgedToken = `${algNoneHeader}.${algNonePayload}.`;

      const algNoneRes = await httpRequestJson({
        hostname: '127.0.0.1',
        port,
        path: '/api/v1/orders',
        method: 'GET',
        headers: { Authorization: `Bearer ${forgedToken}` },
      });
      assert.strictEqual(algNoneRes.statusCode, 401, 'JWT alg:none doit être strictement rejeté (401)');

      // Cookie mutation on /api/v1/auth/mfa/recovery-codes and /api/v1/auth/profile without CSRF -> 403
      const clientAuth = loginWithMfa(app, {
        email: 's.mansouri@atlas-import.ma',
        password: 'ClientAtlas!2026',
      });
      const csrfTokenRes = await httpRequestJson({
        hostname: '127.0.0.1',
        port,
        path: '/api/v1/auth/csrf-token',
        method: 'GET',
      });
      const csrfTok = csrfTokenRes.body.data.csrfToken as string;
      const cookieHdr = `tradelink_session=${clientAuth.accessToken}; tradelink_csrf=${csrfTok}`;

      const profileNoCsrf = await httpRequestJson(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/v1/auth/profile',
          method: 'PUT',
          headers: { Cookie: cookieHdr },
        },
        JSON.stringify({ firstName: 'Sofia' })
      );
      assert.strictEqual(profileNoCsrf.statusCode, 403);
      assert.strictEqual(profileNoCsrf.body.error?.code, 'CSRF_TOKEN_INVALID');

      const recNoCsrf = await httpRequestJson(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/v1/auth/mfa/recovery-codes',
          method: 'POST',
          headers: { Cookie: cookieHdr },
        },
        '{}'
      );
      assert.strictEqual(recNoCsrf.statusCode, 403);
      assert.strictEqual(recNoCsrf.body.error?.code, 'CSRF_TOKEN_INVALID');
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
    console.log('✓ [LOT12-02] Rejet JWT alg:none (401) & CSRF double-submit sur /auth/profile et /auth/mfa/recovery-codes (403) validés.');
  }

  // --------------------------------------------------------------------------
  // 3. PGlite Multi-Tenant Schema: Organization Table, GOOGLE_GEMINI Default, Same SKU Across Orgs
  // --------------------------------------------------------------------------
  {
    const pgHealth = await TradeLinkPostgresManager.checkPostgresHealth();
    assert.strictEqual(pgHealth.status, 'UP');
    assert.ok(pgHealth.tablesCount >= 69, `Au moins 69 tables requises (reçu ${pgHealth.tablesCount})`);

    const pg = await TradeLinkPostgresManager.getOrInitPostgres16Engine();
    const aiDefaultRes = await pg.query<{ column_default: string | null }>(
      `SELECT column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'AIConversation' AND column_name = 'provider';`
    );
    assert.ok(
      String(aiDefaultRes.rows[0]?.column_default || '').includes('GOOGLE_GEMINI'),
      `AIConversation.provider doit avoir pour défaut GOOGLE_GEMINI (reçu: ${aiDefaultRes.rows[0]?.column_default})`
    );

    // Same SKU across Org A and Org B in PostgreSQL/PGlite MUST succeed without collision
    const suffix = Date.now().toString(36);
    const orgAId = `org-pglite-a-${suffix}`;
    const orgBId = `org-pglite-b-${suffix}`;
    const suppAId = `usr-supp-pglite-a-${suffix}`;
    const suppBId = `usr-supp-pglite-b-${suffix}`;

    await pg.query(
      `INSERT INTO "Organization" ("id", "name", "slug", "type", "status", "country") VALUES
       ($1, 'Org A PG', $2, 'SUPPLIER', 'ACTIVE', 'MA'),
       ($3, 'Org B PG', $4, 'SUPPLIER', 'ACTIVE', 'FR');`,
      [orgAId, `org-a-${suffix}`, orgBId, `org-b-${suffix}`]
    );
    await pg.query(
      `INSERT INTO "User" ("id", "organizationId", "email", "passwordHash", "firstName", "lastName") VALUES
       ($1, $2, $3, 'argon2id-test', 'Supp', 'A'),
       ($4, $5, $6, 'argon2id-test', 'Supp', 'B');`,
      [suppAId, orgAId, `${suppAId}@orga.test`, suppBId, orgBId, `${suppBId}@orgb.test`]
    );
    await pg.query(
      `INSERT INTO "Supplier" ("id", "organizationId", "userId", "supplierCode", "warehouseAddr") VALUES
       ($1, $2, $1, $3, 'Casablanca'),
       ($4, $5, $4, $6, 'Marseille');`,
      [suppAId, orgAId, `SUP-A-${suffix}`, suppBId, orgBId, `SUP-B-${suffix}`]
    );
    await pg.query(
      `INSERT INTO "KYC" ("id", "organizationId", "userId", "actorType", "jurisdiction", "deadlineAt", "updatedAt") VALUES
       ($1, $2, $3, 'FOURNISSEUR', 'MA', CURRENT_TIMESTAMP + INTERVAL '7 days', CURRENT_TIMESTAMP),
       ($4, $5, $3, 'FOURNISSEUR', 'FR', CURRENT_TIMESTAMP + INTERVAL '7 days', CURRENT_TIMESTAMP);`,
      [`kyc-a-${suffix}`, orgAId, suppAId, `kyc-b-${suffix}`, orgBId]
    );
    const sharedUserDossiers = await pg.query<{ id: string }>(
      `SELECT "id" FROM "KYC" WHERE "userId" = $1 AND "id" IN ($2, $3);`,
      [suppAId, `kyc-a-${suffix}`, `kyc-b-${suffix}`]
    );
    assert.strictEqual(sharedUserDossiers.rows.length, 2, 'Une identité doit pouvoir porter un dossier KYC par organisation');
    let duplicateOrganizationDossierRejected = false;
    try {
      await pg.query(
        `INSERT INTO "KYC" ("id", "organizationId", "userId", "actorType", "jurisdiction", "deadlineAt", "updatedAt")
         VALUES ($1, $2, $3, 'FOURNISSEUR', 'MA', CURRENT_TIMESTAMP + INTERVAL '7 days', CURRENT_TIMESTAMP);`,
        [`kyc-a-duplicate-${suffix}`, orgAId, suppAId]
      );
    } catch {
      duplicateOrganizationDossierRejected = true;
    }
    assert.ok(duplicateOrganizationDossierRejected, 'Deux dossiers du même utilisateur dans la même organisation doivent être refusés');

    const sharedSku = `SKU-SHARED-${suffix}`;
    await pg.query(
      `INSERT INTO "Product" ("id", "organizationId", "supplierId", "sku", "category", "unitPrice", "currency", "stockAvailable", "minStockAlert", "isPublished") VALUES
       ($1, $2, $3, $4, 'INDUSTRIAL', 100.0000, 'EUR', 50, 5, true),
       ($5, $6, $7, $4, 'INDUSTRIAL', 120.0000, 'EUR', 80, 5, true);`,
      [`prod-a-${suffix}`, orgAId, suppAId, sharedSku, `prod-b-${suffix}`, orgBId, suppBId]
    );

    const skuRows = await pg.query<{ id: string; organizationId: string }>(
      `SELECT "id", "organizationId" FROM "Product" WHERE "sku" = $1 ORDER BY "id";`,
      [sharedSku]
    );
    assert.strictEqual(skuRows.rows.length, 2, 'Le même SKU doit pouvoir exister dans Org A et Org B');
    console.log('✓ [LOT12-03] Schéma PGlite/PG16 Organization (>=69 tables), KYC multi-organisation, défaut GOOGLE_GEMINI et même SKU multi-org validés.');
  }

  // --------------------------------------------------------------------------
  // 4. End-to-End Cross-Organization Isolation (Org A vs Org B -> 403) across All 18 Vectors
  // --------------------------------------------------------------------------
  {
    const buyerA = registerAndOnboardUser(app, repo, {
      email: 'buyer.orga@alpha-trade.ma',
      password: 'BuyerOrgA!Strong2026',
      companyName: 'Alpha Trade Org A',
      requestedRole: 'CLIENT',
      taxId: 'ICE-ALPHA-001',
    });
    const buyerB = registerAndOnboardUser(app, repo, {
      email: 'buyer.orgb@beta-trade.ma',
      password: 'BuyerOrgB!Strong2026',
      companyName: 'Beta Trade Org B',
      requestedRole: 'CLIENT',
      taxId: 'ICE-BETA-001',
    });
    const supplierA = registerAndOnboardUser(app, repo, {
      email: 'supp.orga@gamma-supply.de',
      password: 'SuppOrgA!Strong2026',
      companyName: 'Gamma Supply Org A',
      requestedRole: 'FOURNISSEUR',
      taxId: 'DE-GAMMA-001',
    });
    const supplierB = registerAndOnboardUser(app, repo, {
      email: 'supp.orgb@delta-supply.de',
      password: 'SuppOrgB!Strong2026',
      companyName: 'Delta Supply Org B',
      requestedRole: 'FOURNISSEUR',
      taxId: 'DE-DELTA-001',
    });
    const carrierA = registerAndOnboardUser(app, repo, {
      email: 'carrier.orga@cargo-a.ma',
      password: 'CarrOrgA!Strong2026',
      companyName: 'Cargo Org A',
      requestedRole: 'TRANSPORTEUR',
      taxId: 'ICE-CARR-A',
    });
    const carrierB = registerAndOnboardUser(app, repo, {
      email: 'carrier.orgb@cargo-b.ma',
      password: 'CarrOrgB!Strong2026',
      companyName: 'Cargo Org B',
      requestedRole: 'TRANSPORTEUR',
      taxId: 'ICE-CARR-B',
    });

    assert.ok(buyerA.user.organizationId && buyerB.user.organizationId);
    assert.notStrictEqual(buyerA.user.organizationId, buyerB.user.organizationId, 'Org A et Org B doivent avoir des organizationId distincts');

    // #1 Session revocation IDOR: buyerB revoking buyerA's session -> 403
    const sessIdor = app.handleRequest({
      method: 'DELETE',
      path: `/api/v1/auth/sessions/${buyerA.sessionId}`,
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'lot12-idor-sess',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(sessIdor.statusCode, 403);

    // #9 Product supplierId spoofing: supplierB tries to create product claiming supplierId = supplierA.user.id -> forced to supplierB
    const spoofProdRes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/products',
      headers: {},
      query: {},
      params: {},
      body: {
        sku: `SKU-SPOOF-${Date.now()}`,
        supplierId: supplierA.user.id,
        supplierName: 'Spoofed Name',
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Produit B', en: 'Product B', ar: 'منتج ب', es: 'product b' },
        description: { fr: 'Desc', en: 'Desc', ar: 'وصف', es: 'desc' },
        unitPrice: '50.00',
        currency: 'EUR',
        taxRate: '20.00',
        unit: 'UNIT',
        stockAvailable: 100,
        minStockAlert: 10,
        icon3d: 'pallet-load',
        originCountry: 'DE',
        incoterm: 'CIP',
        leadTimeDays: 5,
      },
      correlationId: 'lot12-prod-spoof',
      ipAddress: '127.0.0.1',
      user: supplierB.user,
    });
    assert.strictEqual(spoofProdRes.statusCode, 201, `La création fournisseur doit réussir: ${JSON.stringify(spoofProdRes.body)}`);
    assert.strictEqual((spoofProdRes.body.data as any).supplierId, supplierB.user.id, 'supplierId forcé au fournisseur authentifié');
    assert.strictEqual((spoofProdRes.body.data as any).organizationId, supplierB.user.organizationId);
    assert.strictEqual((spoofProdRes.body.data as any).status, 'DRAFT', 'Un fournisseur ne peut pas publier directement un produit');
    assert.strictEqual((spoofProdRes.body.data as any).isPublished, false, 'La publication reste contrôlée par le workflow admin');

    // Create legitimate product for supplierA
    const prodARes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/products',
      headers: {},
      query: {},
      params: {},
      body: {
        sku: `SKU-ORGA-${Date.now()}`,
        supplierId: supplierA.user.id,
        supplierName: supplierA.user.companyName,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Compresseur Org A', en: 'Compressor Org A', ar: 'ضاغط أ', es: 'compressor org a' },
        description: { fr: 'Desc A', en: 'Desc A', ar: 'وصف', es: 'desc a' },
        unitPrice: '500.00',
        currency: 'EUR',
        taxRate: '20.00',
        unit: 'UNIT',
        stockAvailable: 50,
        minStockAlert: 5,
        icon3d: 'pallet-load',
        originCountry: 'DE',
        incoterm: 'CIP',
        leadTimeDays: 5,
      },
      correlationId: 'lot12-prod-a',
      ipAddress: '127.0.0.1',
      user: supplierA.user,
    });
    assert.strictEqual(prodARes.statusCode, 201, `La création fournisseur doit réussir: ${JSON.stringify(prodARes.body)}`);
    const prodA = prodARes.body.data as any;
    assert.strictEqual(prodA.status, 'DRAFT');

    const catalogAdminActor: NonNullable<ServerRequestContext['user']> = {
      id: 'usr-lot12-catalog-admin',
      email: 'catalog-admin@tradelink.ma',
      role: 'ADMIN',
      sessionId: 'sess-lot12-catalog-admin',
      companyName: 'TradeLink Catalog Administration',
      organizationId: 'org-tradelink-hq',
      mfaVerified: true,
    };
    registerSingleActiveSession(catalogAdminActor.id, catalogAdminActor.sessionId, true);
    const productSubmission = app.handleRequest({
      method: 'POST',
      path: `/api/v1/catalog/products/${prodA.id}/submit`,
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'lot12-prod-a-submit',
      ipAddress: '127.0.0.1',
      user: supplierA.user,
    });
    assert.strictEqual(productSubmission.statusCode, 200);
    assert.strictEqual((productSubmission.body.data as any).product.status, 'PENDING_REVIEW');
    const productApproval = app.handleRequest({
      method: 'PUT',
      path: `/api/v1/catalog/products/${prodA.id}/moderate`,
      headers: {},
      query: {},
      params: {},
      body: { action: 'APPROVE' },
      correlationId: 'lot12-prod-a-approve',
      ipAddress: '127.0.0.1',
      user: catalogAdminActor,
    });
    assert.strictEqual(productApproval.statusCode, 200);
    assert.strictEqual((productApproval.body.data as any).status, 'PUBLISHED');

    // #17 Order creation + anti-query-bypass (?orgId= & ?userId=) + read isolation
    const orderARes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/orders',
      headers: {},
      query: { orgId: buyerB.user.organizationId!, userId: buyerB.user.id },
      params: {},
      body: {
        shippingAddress: 'Port Casablanca Zone 1',
        lines: [{ productId: prodA.id, quantity: 4 }],
      },
      correlationId: 'lot12-ord-a',
      ipAddress: '127.0.0.1',
      user: buyerA.user,
    });
    assert.strictEqual(orderARes.statusCode, 201);
    const orderA = orderARes.body.data as any;
    assert.strictEqual(orderA.clientId, buyerA.user.id, '?userId= ne doit jamais contourner l acteur JWT');
    assert.strictEqual(orderA.organizationId, buyerA.user.organizationId, '?orgId= ne doit jamais contourner organizationId JWT');

    const crossReadOrder = app.handleRequest({
      method: 'GET',
      path: `/api/v1/orders/${orderA.id}`,
      headers: {},
      query: { orgId: buyerA.user.organizationId! },
      params: {},
      body: {},
      correlationId: 'lot12-ord-idor',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(crossReadOrder.statusCode, 403);

    // #2 Invoice generation by supplierB on supplierA's order -> 403
    const crossInvoiceGen = app.handleRequest({
      method: 'POST',
      path: '/api/v1/invoices/generate',
      headers: {},
      query: {},
      params: {},
      body: { orderId: orderA.id },
      correlationId: 'lot12-inv-idor',
      ipAddress: '127.0.0.1',
      user: supplierB.user,
    });
    assert.strictEqual(crossInvoiceGen.statusCode, 403);

    // Legitimate invoice generation by supplierA
    const invARes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/invoices/generate',
      headers: {},
      query: {},
      params: {},
      body: { orderId: orderA.id },
      correlationId: 'lot12-inv-a',
      ipAddress: '127.0.0.1',
      user: supplierA.user,
    });
    assert.strictEqual(invARes.statusCode, 201);
    const invA = invARes.body.data as any;

    // #5 Stripe checkout by buyerB on buyerA's order/invoice -> 403
    const crossStripe = app.handleRequest({
      method: 'POST',
      path: '/api/v1/payments/stripe/checkout-session',
      headers: {},
      query: {},
      params: {},
      body: { orderId: orderA.id, invoiceId: invA.id },
      correlationId: 'lot12-stripe-idor',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(crossStripe.statusCode, 403);

    // #6 Payment initiate by buyerB on buyerA's order -> 403
    const crossPayInit = app.handleRequest({
      method: 'POST',
      path: '/api/v1/payments/initiate',
      headers: {},
      query: {},
      params: {},
      body: { orderId: orderA.id, invoiceId: invA.id, provider: 'STRIPE' },
      correlationId: 'lot12-pay-init-idor',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(crossPayInit.statusCode, 403);

    // Legitimate payment initiation by buyerA -> then #7 fail/cancel by buyerB -> 403
    const payARes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/payments/initiate',
      headers: {},
      query: {},
      params: {},
      body: { orderId: orderA.id, invoiceId: invA.id, provider: 'STRIPE' },
      correlationId: 'lot12-pay-init-a',
      ipAddress: '127.0.0.1',
      user: buyerA.user,
    });
    assert.strictEqual(payARes.statusCode, 201);
    const paymentA = repo.getSnapshot().payments.find((p) => p.orderId === orderA.id)!;
    assert.ok(paymentA);

    const crossFailPay = app.handleRequest({
      method: 'POST',
      path: `/api/v1/payments/${paymentA.id}/fail`,
      headers: {},
      query: {},
      params: {},
      body: { reason: 'Tentative IDOR' },
      correlationId: 'lot12-pay-fail-idor',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(crossFailPay.statusCode, 403);

    // #3 & #4 Quote creation, expired sweep isolation, and convertQuoteToOrder isolation
    const quoteARes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/quotes',
      headers: {},
      query: {},
      params: {},
      body: {
        clientId: buyerA.user.id,
        clientName: buyerA.user.companyName,
        supplierId: supplierA.user.id,
        supplierName: supplierA.user.companyName,
        validUntil: '2020-01-01',
        lines: [{ productId: prodA.id, description: 'Compresseur Org A', quantity: 2, unitPrice: '500.00' }],
      },
      correlationId: 'lot12-quote-a',
      ipAddress: '127.0.0.1',
      user: buyerA.user,
    });
    assert.strictEqual(quoteARes.statusCode, 201);
    const quoteA = quoteARes.body.data as any;

    const sweepByB = app.handleRequest({
      method: 'POST',
      path: '/api/v1/quotes/sweep-expired',
      headers: {},
      query: {},
      params: {},
      body: { asOfDate: '2026-12-01' },
      correlationId: 'lot12-quote-sweep-b',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(sweepByB.statusCode, 200);
    assert.strictEqual(repo.findQuoteById(quoteA.id)?.status, 'SENT', 'Sweep par Org B ne doit pas expirer le devis Org A');

    const crossConvertBySuppB = app.handleRequest({
      method: 'POST',
      path: `/api/v1/quotes/${quoteA.id}/convert`,
      headers: {},
      query: {},
      params: {},
      body: { shippingAddress: 'Pirate Port' },
      correlationId: 'lot12-quote-conv-idor',
      ipAddress: '127.0.0.1',
      user: supplierB.user,
    });
    assert.strictEqual(crossConvertBySuppB.statusCode, 403);

    // #8 Transport documents IDOR: create shipment for orderA with carrierA, then carrierB & supplierB -> 403
    const shipARes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/logistics/shipments',
      headers: {},
      query: {},
      params: {},
      body: {
        orderId: orderA.id,
        carrierId: carrierA.user.id,
        carrierName: carrierA.user.companyName,
        packages: [{ packageNumber: 'PKG-1', type: 'PALLET', weightKg: 100, volumeM3: 1, itemCount: 4 }],
        pickupAddress: { companyName: 'Gamma', streetAddress: 'Hamburg 1', city: 'Hamburg', postalCode: '20457', country: 'DE' },
        deliveryAddress: { companyName: 'Alpha', streetAddress: 'Casa 1', city: 'Casablanca', postalCode: '20000', country: 'MA' },
      },
      correlationId: 'lot12-ship-a',
      ipAddress: '127.0.0.1',
      user: supplierA.user,
    });
    assert.strictEqual(shipARes.statusCode, 201);
    const shipmentA = (shipARes.body.data as any).shipment;

    const crossDocsCarrierB = app.handleRequest({
      method: 'POST',
      path: `/api/v1/logistics/shipments/${shipmentA.id}/documents`,
      headers: {},
      query: {},
      params: {},
      body: { fullBundle: true },
      correlationId: 'lot12-ship-docs-idor-carr',
      ipAddress: '127.0.0.1',
      user: carrierB.user,
    });
    assert.strictEqual(crossDocsCarrierB.statusCode, 403);

    const crossDocsSuppB = app.handleRequest({
      method: 'POST',
      path: `/api/v1/logistics/shipments/${shipmentA.id}/documents`,
      headers: {},
      query: {},
      params: {},
      body: { fullBundle: true },
      correlationId: 'lot12-ship-docs-idor-supp',
      ipAddress: '127.0.0.1',
      user: supplierB.user,
    });
    assert.strictEqual(crossDocsSuppB.statusCode, 403);

    // #10, #11, #12 Stock reserve/release/fulfill & alert resolve isolation
    const crossReserveClientB = app.handleRequest({
      method: 'POST',
      path: '/api/v1/stocks/reserve',
      headers: {},
      query: {},
      params: {},
      body: {
        orderId: orderA.id,
        clientId: buyerA.user.id,
        items: [{ productId: prodA.id, quantity: 1 }],
      },
      correlationId: 'lot12-stk-res-idor',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(crossReserveClientB.statusCode, 403);

    const crossReserveSuppB = app.handleRequest({
      method: 'POST',
      path: '/api/v1/stocks/reserve',
      headers: {},
      query: {},
      params: {},
      body: {
        orderId: `ord-stk-legit-${Date.now()}`,
        clientId: buyerA.user.id,
        items: [{ productId: prodA.id, quantity: 1 }],
      },
      correlationId: 'lot12-stk-res-supp-idor',
      ipAddress: '127.0.0.1',
      user: supplierB.user,
    });
    assert.strictEqual(crossReserveSuppB.statusCode, 403);

    const legitReserveA = app.handleRequest({
      method: 'POST',
      path: '/api/v1/stocks/reserve',
      headers: {},
      query: {},
      params: {},
      body: {
        orderId: orderA.id,
        items: [{ productId: prodA.id, quantity: 2 }],
      },
      correlationId: 'lot12-stk-res-ok',
      ipAddress: '127.0.0.1',
      user: buyerA.user,
    });
    assert.strictEqual(legitReserveA.statusCode, 201);

    const crossReleaseB = app.handleRequest({
      method: 'POST',
      path: '/api/v1/stocks/release',
      headers: {},
      query: {},
      params: {},
      body: { orderId: orderA.id, reason: 'IDOR release' },
      correlationId: 'lot12-stk-rel-idor',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(crossReleaseB.statusCode, 403);

    const crossFulfillB = app.handleRequest({
      method: 'POST',
      path: '/api/v1/stocks/fulfill',
      headers: {},
      query: {},
      params: {},
      body: { orderId: orderA.id, reason: 'IDOR fulfill' },
      correlationId: 'lot12-stk-ful-idor',
      ipAddress: '127.0.0.1',
      user: supplierB.user,
    });
    assert.strictEqual(crossFulfillB.statusCode, 403);

    // Trigger low-stock alert for prodA and verify supplierB gets 403 resolving it
    const adjLowRes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/stocks/adjust',
      headers: {},
      query: {},
      params: {},
      body: { productId: prodA.id, newStockAvailable: 2, reason: 'Inventaire bas' },
      correlationId: 'lot12-stk-low',
      ipAddress: '127.0.0.1',
      user: supplierA.user,
    });
    assert.strictEqual(adjLowRes.statusCode, 200);
    const alertA = defaultStockEngine.getAlerts(supplierA.user.id, true)[0];
    assert.ok(alertA, 'Alerte stock faible générée pour supplierA');
    const crossResolveAlert = app.handleRequest({
      method: 'POST',
      path: `/api/v1/stocks/alerts/${alertA.id}/resolve`,
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'lot12-stk-alert-idor',
      ipAddress: '127.0.0.1',
      user: supplierB.user,
    });
    assert.strictEqual(crossResolveAlert.statusCode, 403);

    // #13 OCR queue isolation & SHA-256 duplicate cross-org privacy
    const pdfContentB64 = Buffer.from(`%PDF-1.7\nSecret Org A Invoice ${Date.now()}\nTotal: 9999.00 EUR`, 'utf-8').toString('base64');
    const ocrUploadA = app.handleRequest({
      method: 'POST',
      path: '/api/v1/ocr/upload',
      headers: {},
      query: {},
      params: {},
      body: {
        fileName: 'secret-orga-invoice.pdf',
        fileBytesBase64: pdfContentB64,
        fileSizeBytes: 6 * 1024 * 1024, // >5MB triggers queue job
        mimeType: 'application/pdf',
        profile: 'FACTURE',
      },
      correlationId: 'lot12-ocr-a',
      ipAddress: '127.0.0.1',
      user: buyerA.user,
    });
    assert.strictEqual(ocrUploadA.statusCode, 201);
    const ocrDocAId = (ocrUploadA.body.data as any).document.id;

    // Org B uploading same content hash MUST NOT fail with 409 revealing Org A's fileName/ID
    const ocrUploadBSameHash = app.handleRequest({
      method: 'POST',
      path: '/api/v1/ocr/upload',
      headers: {},
      query: {},
      params: {},
      body: {
        fileName: 'orgb-copy.pdf',
        fileBytesBase64: pdfContentB64,
        fileSizeBytes: 1024,
        mimeType: 'application/pdf',
        profile: 'FACTURE',
      },
      correlationId: 'lot12-ocr-b-hash',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(ocrUploadBSameHash.statusCode, 201, 'Doublon SHA-256 scopé par organisation ne doit pas fuiter entre Org A et Org B');

    const queueB = app.handleRequest({
      method: 'GET',
      path: '/api/v1/ocr/queue',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'lot12-ocr-queue-b',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(queueB.statusCode, 200);
    assert.ok(
      !(queueB.body.data as any).queue.some((j: any) => j.documentId === ocrDocAId),
      'Org B ne doit pas voir les jobs OCR d Org A'
    );

    // #14 Global Search DOCUMENTS isolation
    repo.executeTransaction((tx) => {
      tx.commercialDocuments.push({
        id: 'doc-comm-orga-secret',
        documentType: 'COMMERCIAL_INVOICE',
        documentNumber: 'DOC-SECRET-ORGA-777',
        version: 1,
        status: 'EMITTED',
        jurisdiction: 'MOROCCO',
        issuedAt: new Date().toISOString(),
        orderId: orderA.id,
        orderNumber: orderA.orderNumber,
        emitter: { companyName: 'Gamma', taxId: 'DE-GAMMA', address: 'Hamburg', country: 'DE' },
        recipient: { companyName: 'Alpha', taxId: 'ICE-ALPHA', address: 'Casa', country: 'MA' },
        lines: [],
        totals: { totalHT: '2000', totalTax: '400', totalTTC: '2400', currency: 'EUR' },
      } as any);
    });
    const searchB = app.handleRequest({
      method: 'GET',
      path: '/api/v1/search',
      headers: {},
      query: { q: 'DOC-SECRET-ORGA-777', domains: 'DOCUMENTS' },
      params: {},
      body: {},
      correlationId: 'lot12-search-b',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(searchB.statusCode, 200);
    assert.strictEqual((searchB.body.data as any).items.length, 0, 'Org B ne doit pas trouver les documents commerciaux d Org A');

    // #15 Room Live non-private cross-org isolation
    const roomARes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/rooms',
      headers: {},
      query: {},
      params: {},
      body: { title: 'Org A Non-Private Room', isPrivate: false, isImmediate: true },
      correlationId: 'lot12-room-a',
      ipAddress: '127.0.0.1',
      user: supplierA.user,
    });
    assert.strictEqual(roomARes.statusCode, 201);
    const roomA = roomARes.body.data as any;
    assert.ok(!roomA.allowedUserIds.includes('usr-client-01'), 'Pas de usr-client-01 codé en dur dans allowedUserIds');

    const roomsListB = app.handleRequest({
      method: 'GET',
      path: '/api/v1/rooms',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'lot12-rooms-b',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(roomsListB.statusCode, 200);
    assert.ok(!(roomsListB.body.data as any[]).some((r) => r.id === roomA.id), 'Org B ne doit pas lister la salle d Org A');

    const joinRoomAByB = app.handleRequest({
      method: 'POST',
      path: `/api/v1/rooms/${roomA.id}/join`,
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'lot12-room-join-idor',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(joinRoomAByB.statusCode, 403);

    // #16 Messaging cross-org order hijacking & unlinked direct conversation blocked -> 403
    const hijackConv = app.handleRequest({
      method: 'POST',
      path: '/api/v1/messaging/conversations',
      headers: {},
      query: {},
      params: {},
      body: {
        type: 'ORDER_THREAD',
        title: 'Hijack Order A',
        participants: [
          { id: buyerB.user.id, name: 'Buyer B', role: 'CLIENT', email: buyerB.user.email },
          { id: supplierA.user.id, name: 'Supp A', role: 'FOURNISSEUR', email: supplierA.user.email },
        ],
        relatedEntityId: orderA.id,
        relatedEntityType: 'ORDER',
      },
      correlationId: 'lot12-msg-hijack',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(hijackConv.statusCode, 403);

    const unlinkedDirectConv = app.handleRequest({
      method: 'POST',
      path: '/api/v1/messaging/conversations',
      headers: {},
      query: {},
      params: {},
      body: {
        type: 'DIRECT',
        title: 'Unsolicited Org B -> Org A',
        participants: [
          { id: buyerB.user.id, name: 'Buyer B', role: 'CLIENT', email: buyerB.user.email },
          { id: buyerA.user.id, name: 'Buyer A', role: 'CLIENT', email: buyerA.user.email },
        ],
      },
      correlationId: 'lot12-msg-direct-idor',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(unlinkedDirectConv.statusCode, 403);

    // #18 VISITEUR blocked on stocks/overview -> 403 VISITOR_ACCOUNT_PENDING_APPROVAL
    const visSessId = 'sess-lot12-vis';
    registerSingleActiveSession('usr-lot12-vis', visSessId, false);
    const visStocksRes = app.handleRequest({
      method: 'GET',
      path: '/api/v1/stocks/overview',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'lot12-vis-stocks',
      ipAddress: '127.0.0.1',
      user: {
        id: 'usr-lot12-vis',
        email: 'vis@test.ma',
        role: 'VISITEUR',
        sessionId: visSessId,
        companyName: 'Visitor Co',
      },
    });
    assert.strictEqual(visStocksRes.statusCode, 403);
    assert.strictEqual(visStocksRes.body.error?.code, 'VISITOR_ACCOUNT_PENDING_APPROVAL');

    // #19 Commercial Documents (/api/v1/documents/*) cross-org isolation -> strictly 403 (never 500)
    const commInvoiceARes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/documents',
      headers: {},
      query: {},
      params: {},
      body: {
        documentType: 'COMMERCIAL_INVOICE',
        jurisdiction: 'MA',
        orderId: orderA.id,
        orderNumber: orderA.orderNumber,
        issuer: {
          companyName: supplierA.user.companyName,
          taxId: 'DE-SUPP-A',
          address: 'Hamburg 1',
          country: 'DE',
        },
        recipient: {
          companyName: buyerA.user.companyName,
          taxId: 'MA-ICE-A',
          address: 'Casablanca 1',
          country: 'MA',
        },
        lines: [
          {
            sku: prodA.sku,
            description: { fr: 'Compresseur Org A', en: 'Compressor Org A', ar: 'ضاغط أ', es: 'compressor org a' },
            quantity: 2,
            unit: 'UNIT',
            unitPrice: '500.00',
            taxRatePct: '20.00',
          },
        ],
      },
      correlationId: 'lot12-comm-doc-a',
      ipAddress: '127.0.0.1',
      user: supplierA.user,
    });
    assert.strictEqual(commInvoiceARes.statusCode, 201);
    const commInvoiceA = (commInvoiceARes.body.data as any).document;
    assert.strictEqual(commInvoiceA.organizationId, buyerA.user.organizationId);
    assert.strictEqual(commInvoiceA.supplierOrganizationId, supplierA.user.organizationId);

    for (const crossActor of [buyerB.user, supplierB.user, carrierB.user]) {
      const getDocRes = app.handleRequest({
        method: 'GET',
        path: `/api/v1/documents/${commInvoiceA.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: `lot12-doc-idor-get-${crossActor.id}`,
        ipAddress: '127.0.0.1',
        user: crossActor,
      });
      assert.strictEqual(getDocRes.statusCode, 403, `GET /documents/:id cross-org doit retourner 403 (pas 500) pour ${crossActor.role}`);

      const previewDocRes = app.handleRequest({
        method: 'GET',
        path: `/api/v1/documents/${commInvoiceA.id}/preview`,
        headers: {},
        query: { locale: 'fr' },
        params: {},
        body: {},
        correlationId: `lot12-doc-idor-prev-${crossActor.id}`,
        ipAddress: '127.0.0.1',
        user: crossActor,
      });
      assert.strictEqual(previewDocRes.statusCode, 403, `GET /documents/:id/preview cross-org doit retourner 403 pour ${crossActor.role}`);

      const pdfDocRes = app.handleRequest({
        method: 'GET',
        path: `/api/v1/documents/${commInvoiceA.id}/pdf`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: `lot12-doc-idor-pdf-${crossActor.id}`,
        ipAddress: '127.0.0.1',
        user: crossActor,
      });
      assert.strictEqual(pdfDocRes.statusCode, 403, `GET /documents/:id/pdf cross-org doit retourner 403 pour ${crossActor.role}`);

      const tokenDocRes = app.handleRequest({
        method: 'POST',
        path: `/api/v1/documents/${commInvoiceA.id}/token`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: `lot12-doc-idor-tok-${crossActor.id}`,
        ipAddress: '127.0.0.1',
        user: crossActor,
      });
      assert.strictEqual(tokenDocRes.statusCode, 403, `POST /documents/:id/token cross-org doit retourner 403 pour ${crossActor.role}`);

      const creditNoteDocRes = app.handleRequest({
        method: 'POST',
        path: `/api/v1/documents/${commInvoiceA.id}/credit-note`,
        headers: {},
        query: {},
        params: {},
        body: { reason: 'Tentative avoir cross-org IDOR' },
        correlationId: `lot12-doc-idor-cn-${crossActor.id}`,
        ipAddress: '127.0.0.1',
        user: crossActor,
      });
      assert.strictEqual(creditNoteDocRes.statusCode, 403, `POST /documents/:id/credit-note cross-org doit retourner 403 pour ${crossActor.role}`);
    }

    // Cross-org orderId attachment on POST /api/v1/documents -> 403
    const crossAttachOrderDoc = app.handleRequest({
      method: 'POST',
      path: '/api/v1/documents',
      headers: {},
      query: {},
      params: {},
      body: {
        documentType: 'QUOTE',
        jurisdiction: 'MA',
        orderId: orderA.id,
        issuer: { companyName: buyerB.user.companyName, address: 'Tanger', country: 'MA' },
        recipient: { companyName: supplierA.user.companyName, address: 'Hamburg', country: 'DE' },
        lines: [{ sku: prodA.sku, description: { fr: 'Test', en: 'Test', ar: 'اختبار', es: 'test' }, quantity: 1, unit: 'UNIT', unitPrice: '100.00' }],
      },
      correlationId: 'lot12-doc-attach-idor',
      ipAddress: '127.0.0.1',
      user: buyerB.user,
    });
    assert.strictEqual(crossAttachOrderDoc.statusCode, 403);

    console.log('✓ [LOT12-04] Isolation multi-tenant 403 (Org A vs Org B) vérifiée sur l ensemble des 19 vecteurs IDOR.');

    // ------------------------------------------------------------------------
    // 5. Challenger Iteration 1 Regression Suite (Findings 1-5 & Edge Cases)
    // ------------------------------------------------------------------------
    // Finding 2A: Direct GlobalSearchEngine.executeGlobalSearch with duplicate companyName & undefined === undefined
    SearchAndAnalyticsCache.clear();
    {
      const directSnapshot = {
        products: [],
        orders: [
          {
            id: 'ord-direct-undef',
            orderNumber: 'CMD-DIRECT-UNDEF-01',
            clientId: buyerA.user.id,
            clientName: undefined as any,
            supplierId: supplierA.user.id,
            supplierName: undefined as any,
            items: [],
            totalAmount: '1000.00',
            currency: 'EUR',
            status: 'CONFIRMED',
            createdAt: '2026-11-25T10:00:00Z',
          } as any,
          {
            id: 'ord-direct-dupname',
            orderNumber: 'CMD-DIRECT-DUP-02',
            clientId: buyerA.user.id,
            clientName: 'Duplicate Company SAS',
            supplierId: supplierA.user.id,
            supplierName: 'Duplicate Supplier SAS',
            items: [],
            totalAmount: '2000.00',
            currency: 'EUR',
            status: 'CONFIRMED',
            createdAt: '2026-11-25T10:00:00Z',
          } as any,
        ],
        quotes: [],
        invoices: [],
        shipments: [],
        documents: [],
        tickets: [],
        conversations: [],
        usersDirectory: [],
      };
      const undefRes = GlobalSearchEngine.executeGlobalSearch({
        query: { query: 'CMD-DIRECT-UNDEF-01', domains: ['ORDERS'] },
        actor: { id: buyerB.user.id, role: 'CLIENT', companyName: undefined },
        snapshot: directSnapshot,
      });
      assert.strictEqual(undefRes.items.length, 0, 'undefined === undefined sur clientName ne doit jamais matcher');

      const dupClientRes = GlobalSearchEngine.executeGlobalSearch({
        query: { query: 'CMD-DIRECT-DUP-02', domains: ['ORDERS'] },
        actor: { id: buyerB.user.id, role: 'CLIENT', companyName: 'Duplicate Company SAS' },
        snapshot: directSnapshot,
      });
      assert.strictEqual(dupClientRes.items.length, 0, 'companyName dupliqué sur CLIENT ne doit jamais matcher');

      const dupSuppRes = GlobalSearchEngine.executeGlobalSearch({
        query: { query: 'CMD-DIRECT-DUP-02', domains: ['ORDERS'] },
        actor: { id: supplierB.user.id, role: 'FOURNISSEUR', companyName: 'Duplicate Supplier SAS' },
        snapshot: directSnapshot,
      });
      assert.strictEqual(dupSuppRes.items.length, 0, 'companyName dupliqué sur FOURNISSEUR ne doit jamais matcher');

      const suppUndefRes = GlobalSearchEngine.executeGlobalSearch({
        query: { query: 'CMD-DIRECT-UNDEF-01', domains: ['ORDERS'] },
        actor: { id: supplierB.user.id, role: 'FOURNISSEUR', companyName: undefined },
        snapshot: directSnapshot,
      });
      assert.strictEqual(suppUndefRes.items.length, 0, 'undefined === undefined sur supplierName ne doit jamais matcher');
    }

    // Finding 2B: Global Search ORDERS/QUOTES/INVOICES/SHIPMENTS/TICKETS cross-org isolation
    SearchAndAnalyticsCache.clear();
    const dupBuyerB = registerAndOnboardUser(app, repo, {
      email: 'dup.company.orgb@beta-trade.ma',
      password: 'DupBuyerOrgB!Strong2026',
      companyName: buyerA.user.companyName!,
      requestedRole: 'CLIENT',
      taxId: 'ICE-DUP-BETA-001',
    });
    const searchDupCompany = app.handleRequest({
      method: 'GET',
      path: '/api/v1/search',
      headers: {},
      query: { q: orderA.orderNumber, domains: 'ORDERS' },
      params: {},
      body: {},
      correlationId: 'lot12-search-dup-company',
      ipAddress: '127.0.0.1',
      user: dupBuyerB.user,
    });
    assert.strictEqual(searchDupCompany.statusCode, 200);
    assert.strictEqual(
      (searchDupCompany.body.data as any).items.length,
      0,
      'Org B partageant le même companyName ne doit jamais voir les commandes d Org A via Global Search'
    );
    const searchLegitBuyerA = app.handleRequest({
      method: 'GET',
      path: '/api/v1/search',
      headers: {},
      query: { q: orderA.orderNumber, domains: 'ORDERS' },
      params: {},
      body: {},
      correlationId: 'lot12-search-legit-a',
      ipAddress: '127.0.0.1',
      user: buyerA.user,
    });
    assert.strictEqual(searchLegitBuyerA.statusCode, 200);
    assert.strictEqual(
      (searchLegitBuyerA.body.data as any).items.length,
      1,
      'Org A doit retrouver sa propre commande via Global Search'
    );

    // Seed a ticket for buyerA and verify cross-org search across QUOTES, INVOICES, SHIPMENTS, TICKETS
    const ticketARes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/support/tickets',
      headers: {},
      query: {},
      params: {},
      body: {
        subject: 'Ticket Secret Org A Search',
        description: 'Demande confidentielle Org A',
        category: 'ORDER_ISSUE',
        priority: 'HIGH',
      },
      correlationId: 'lot12-ticket-a',
      ipAddress: '127.0.0.1',
      user: buyerA.user,
    });
    assert.strictEqual(ticketARes.statusCode, 201);
    const ticketA = ticketARes.body.data as any;

    const supportSearchActor: NonNullable<ServerRequestContext['user']> = {
      id: 'usr-lot12-support',
      email: 'support.lot12@tradelink.ma',
      role: 'SUPPORT',
      sessionId: 'sess-lot12-support',
      companyName: 'TradeLink Support',
      organizationId: 'org-tradelink-hq',
      mfaVerified: true,
    };
    const comptableActor: NonNullable<ServerRequestContext['user']> = {
      id: 'usr-lot12-compta',
      email: 'compta.lot12@tradelink.ma',
      role: 'COMPTABLE',
      sessionId: 'sess-lot12-compta',
      companyName: 'Cabinet Audit',
      organizationId: 'org-tradelink-hq',
      mfaVerified: true,
    };
    const adminActor: NonNullable<ServerRequestContext['user']> = {
      id: 'usr-admin-01',
      email: 'k.benali@tradelink-global.com',
      role: 'ADMIN',
      sessionId: 'sess-lot12-admin',
      companyName: 'TradeLink Global HQ',
      organizationId: 'org-tradelink-hq',
      mfaVerified: true,
    };
    registerSingleActiveSession(supportSearchActor.id, supportSearchActor.sessionId, true);
    registerSingleActiveSession(comptableActor.id, comptableActor.sessionId, true);
    registerSingleActiveSession(adminActor.id, adminActor.sessionId, true);

    for (const [actor, qStr, dom] of [
      [dupBuyerB.user, quoteA.quoteNumber, 'QUOTES'],
      [dupBuyerB.user, invA.invoiceNumber, 'INVOICES'],
      [dupBuyerB.user, shipmentA.trackingNumber, 'SHIPMENTS'],
      [dupBuyerB.user, ticketA.id, 'TICKETS'],
      [supplierB.user, quoteA.quoteNumber, 'QUOTES'],
      [supplierB.user, invA.invoiceNumber, 'INVOICES'],
      [supplierB.user, shipmentA.trackingNumber, 'SHIPMENTS'],
      [supplierB.user, ticketA.id, 'TICKETS'],
      [carrierB.user, shipmentA.trackingNumber, 'SHIPMENTS'],
      [carrierB.user, orderA.orderNumber, 'ORDERS'],
      [supportSearchActor, orderA.orderNumber, 'ORDERS'],
      [supportSearchActor, quoteA.quoteNumber, 'QUOTES'],
      [supportSearchActor, invA.invoiceNumber, 'INVOICES'],
      [supportSearchActor, shipmentA.trackingNumber, 'SHIPMENTS'],
    ] as const) {
      const res = app.handleRequest({
        method: 'GET',
        path: '/api/v1/search',
        headers: {},
        query: { q: qStr, domains: dom },
        params: {},
        body: {},
        correlationId: `lot12-search-cross-${actor.role}-${dom}`,
        ipAddress: '127.0.0.1',
        user: actor,
      });
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        (res.body.data as any).items.length,
        0,
        `${actor.role} (${actor.email}) ne doit rien trouver dans ${dom} pour ${qStr}`
      );
    }

    // Finding 3 & B3 Adjacent: sweep-overdue RBAC (403 CLIENT/TRANSPORTEUR/SUPPORT) + sweep-expired quotes RBAC & Org B FOURNISSEUR isolation
    for (const deniedActor of [buyerA.user, carrierA.user, supportSearchActor]) {
      const invSweepDenied = app.handleRequest({
        method: 'POST',
        path: '/api/v1/invoices/sweep-overdue',
        headers: {},
        query: {},
        params: {},
        body: { asOfDate: '2026-12-01' },
        correlationId: `lot12-inv-sweep-403-${deniedActor.role}`,
        ipAddress: '127.0.0.1',
        user: deniedActor,
      });
      assert.strictEqual(invSweepDenied.statusCode, 403, `${deniedActor.role} doit recevoir 403 sur /invoices/sweep-overdue`);
    }

    for (const deniedActor of [carrierA.user, supportSearchActor, comptableActor]) {
      const qSweepDenied = app.handleRequest({
        method: 'POST',
        path: '/api/v1/quotes/sweep-expired',
        headers: {},
        query: {},
        params: {},
        body: { asOfDate: '2026-12-01' },
        correlationId: `lot12-quote-sweep-403-${deniedActor.role}`,
        ipAddress: '127.0.0.1',
        user: deniedActor,
      });
      assert.strictEqual(qSweepDenied.statusCode, 403, `${deniedActor.role} doit recevoir 403 sur /quotes/sweep-expired`);
    }

    repo.executeTransaction((tx) => {
      const targetQuote = tx.quotes.find((q) => q.id === quoteA.id);
      assert.ok(targetQuote, 'Devis Org A présent dans le repo');
      targetQuote!.status = 'SENT';
      targetQuote!.validUntil = '2020-01-01';
    });

    const sweepQuoteBySuppB = app.handleRequest({
      method: 'POST',
      path: '/api/v1/quotes/sweep-expired',
      headers: {},
      query: {},
      params: {},
      body: { asOfDate: '2026-12-01' },
      correlationId: 'lot12-quote-sweep-suppb',
      ipAddress: '127.0.0.1',
      user: supplierB.user,
    });
    assert.strictEqual(sweepQuoteBySuppB.statusCode, 200);
    assert.strictEqual((sweepQuoteBySuppB.body.data as any).expiredCount, 0);
    assert.strictEqual(repo.findQuoteById(quoteA.id)?.status, 'SENT', 'Org B FOURNISSEUR ne doit pas expirer quoteA');

    const sweepQuoteBySuppA = app.handleRequest({
      method: 'POST',
      path: '/api/v1/quotes/sweep-expired',
      headers: {},
      query: {},
      params: {},
      body: { asOfDate: '2026-12-01' },
      correlationId: 'lot12-quote-sweep-suppa',
      ipAddress: '127.0.0.1',
      user: supplierA.user,
    });
    assert.strictEqual(sweepQuoteBySuppA.statusCode, 200);
    assert.strictEqual((sweepQuoteBySuppA.body.data as any).expiredCount, 1);
    assert.strictEqual(repo.findQuoteById(quoteA.id)?.status, 'EXPIRED');

    // Finding 3: POST /api/v1/invoices/sweep-overdue as Org B FOURNISSEUR must NOT touch Org A invoice
    repo.executeTransaction((tx) => {
      const targetInv = tx.invoices.find((i) => i.id === invA.id);
      assert.ok(targetInv, 'Facture Org A présente dans le repo');
      targetInv!.status = 'ISSUED';
      targetInv!.dueAt = '2020-01-01';
    });
    const sweepOverdueBySuppB = app.handleRequest({
      method: 'POST',
      path: '/api/v1/invoices/sweep-overdue',
      headers: {},
      query: {},
      params: {},
      body: { asOfDate: '2026-12-01' },
      correlationId: 'lot12-inv-sweep-idor',
      ipAddress: '127.0.0.1',
      user: supplierB.user,
    });
    assert.strictEqual(sweepOverdueBySuppB.statusCode, 200);
    assert.strictEqual((sweepOverdueBySuppB.body.data as any).overdueCount, 0);
    assert.strictEqual(
      repo.getSnapshot().invoices.find((i) => i.id === invA.id)?.status,
      'ISSUED',
      'Sweep overdue par Supplier B ne doit pas muter ni exposer la facture Org A'
    );
    const sweepOverdueBySuppA = app.handleRequest({
      method: 'POST',
      path: '/api/v1/invoices/sweep-overdue',
      headers: {},
      query: {},
      params: {},
      body: { asOfDate: '2026-12-01' },
      correlationId: 'lot12-inv-sweep-ok',
      ipAddress: '127.0.0.1',
      user: supplierA.user,
    });
    assert.strictEqual(sweepOverdueBySuppA.statusCode, 200);
    assert.strictEqual((sweepOverdueBySuppA.body.data as any).overdueCount, 1);
    assert.strictEqual(repo.getSnapshot().invoices.find((i) => i.id === invA.id)?.status, 'OVERDUE');

    // Finding 4: GET /api/v1/stocks/overview on empty repo (CLIENT, ADMIN, COMPTABLE, Org B FOURNISSEUR) & /stocks/movements scoping
    const emptyStockRepo = new TradeLinkRepositoryStore(createInitialSnapshot());
    const emptyStockApp = new TradeLinkApiApplication(emptyStockRepo);
    try {
      defaultCatalogEngine.syncProducts(
        [
          {
            id: 'prod-unpub-leak',
            sku: 'SKU-UNPUB-LEAK',
            supplierId: supplierA.user.id,
            supplierName: supplierA.user.companyName || 'Gamma',
            category: 'INDUSTRIAL',
            name: { fr: 'Secret Draft', en: 'Secret Draft', ar: 'مسودة', es: 'secret draft' },
            description: { fr: 'Secret', en: 'Secret', ar: 'سري', es: 'secret' },
            unitPrice: '999.00',
            currency: 'EUR',
            taxRate: '20.00',
            unit: 'UNIT',
            stockAvailable: 42,
            stockReserved: 0,
            minStockAlert: 5,
            icon3d: 'pallet-load',
            originCountry: 'DE',
            incoterm: 'CIP',
            leadTimeDays: 5,
            isPublished: false,
          },
        ],
        true
      );
      for (const actor of [buyerB.user, adminActor, comptableActor, supplierB.user]) {
        const emptyStocks = emptyStockApp.handleRequest({
          method: 'GET',
          path: '/api/v1/stocks/overview',
          headers: {},
          query: { supplierId: supplierA.user.id },
          params: {},
          body: {},
          correlationId: `lot12-stock-empty-${actor.role}`,
          ipAddress: '127.0.0.1',
          user: actor,
        });
        assert.strictEqual(emptyStocks.statusCode, 200);
        assert.strictEqual(
          (emptyStocks.body.data as any).products.length,
          0,
          `${actor.role} ne doit voir aucun produit du singleton lorsque repo.products est vide`
        );
        assert.strictEqual((emptyStocks.body.data as any).totalReferences, 0);
        assert.strictEqual((emptyStocks.body.data as any).totalAvailable, 0);
      }

      const emptyMovementsAdmin = emptyStockApp.handleRequest({
        method: 'GET',
        path: '/api/v1/stocks/movements',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-mov-empty-admin',
        ipAddress: '127.0.0.1',
        user: adminActor,
      });
      assert.strictEqual(emptyMovementsAdmin.statusCode, 200);
      assert.strictEqual((emptyMovementsAdmin.body.data as any[]).length, 0);
    } finally {
      defaultCatalogEngine.syncProducts([], true);
    }

    // Movements isolation: supplierB cannot read supplierA's stock movements even with ?supplierId=supplierA
    const movBySuppB = app.handleRequest({
      method: 'GET',
      path: '/api/v1/stocks/movements',
      headers: {},
      query: { productId: prodA.id, supplierId: supplierA.user.id },
      params: {},
      body: {},
      correlationId: 'lot12-mov-supp-idor',
      ipAddress: '127.0.0.1',
      user: supplierB.user,
    });
    assert.strictEqual(movBySuppB.statusCode, 200);
    assert.strictEqual((movBySuppB.body.data as any[]).length, 0, 'Org B FOURNISSEUR ne doit jamais voir les mouvements de stock d Org A');

    // Finding 5: SESSION_TTL_SECONDS edge inputs + end-to-end Set-Cookie Max-Age=1800
    const prevSessionTtlEnv = process.env.SESSION_TTL_SECONDS;
    try {
      for (const badTtl of ['0.5', '0.9', '-5', '0', 'NaN', 'Infinity', '   ']) {
        process.env.SESSION_TTL_SECONDS = badTtl;
        assert.strictEqual(
          TradeLinkRedisManager.getSessionTtlSeconds(),
          1800,
          `SESSION_TTL_SECONDS="${badTtl}" doit retomber sur 1800s`
        );
      }
      process.env.SESSION_TTL_SECONDS = '0.5';
      const ttlLoginRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/auth/login',
        headers: {},
        query: {},
        params: {},
        body: { email: 's.mansouri@atlas-import.ma', password: 'ClientAtlas!2026' },
        correlationId: 'lot12-ttl-frac-cookie',
        ipAddress: '127.0.0.1',
      });
      assert.strictEqual(ttlLoginRes.statusCode, 200);
      assert.ok(
        (ttlLoginRes.headers['Set-Cookie'] ?? '').includes('Max-Age=1800'),
        'Set-Cookie doit contenir Max-Age=1800 lorsque SESSION_TTL_SECONDS=0.5'
      );

      process.env.SESSION_TTL_SECONDS = '1';
      assert.strictEqual(TradeLinkRedisManager.getSessionTtlSeconds(), 1);
    } finally {
      if (prevSessionTtlEnv === undefined) {
        delete process.env.SESSION_TTL_SECONDS;
      } else {
        process.env.SESSION_TTL_SECONDS = prevSessionTtlEnv;
      }
    }

    // Finding 1: PGlite persistent dataDir double-init + data survival (init -> insert -> shutdown -> re-init)
    const pgliteReinitDir = path.join(process.cwd(), 'dist', `.lot12-pglite-reinit-${Date.now()}`);
    await TradeLinkPostgresManager.shutdownDatabase();
    try {
      const pgFirst = await TradeLinkPostgresManager.getOrInitPostgres16Engine(pgliteReinitDir);
      const firstHealth = await TradeLinkPostgresManager.checkPostgresHealth();
      assert.strictEqual(firstHealth.status, 'UP');
      assert.ok(firstHealth.tablesCount >= 69, `Init 1 tablesCount >= 69 (reçu ${firstHealth.tablesCount})`);

      const surviveSuffix = Date.now().toString(36);
      const surviveOrgId = `org-survive-${surviveSuffix}`;
      const surviveUserId = `usr-survive-${surviveSuffix}`;
      const surviveProdId = `prod-survive-${surviveSuffix}`;
      await pgFirst.query(
        `INSERT INTO "Organization" ("id", "name", "slug", "type", "status", "country") VALUES ($1, 'Survive Org', $2, 'SUPPLIER', 'ACTIVE', 'MA');`,
        [surviveOrgId, `survive-org-${surviveSuffix}`]
      );
      await pgFirst.query(
        `INSERT INTO "User" ("id", "organizationId", "email", "passwordHash", "firstName", "lastName") VALUES ($1, $2, $3, 'argon2id-test', 'Survive', 'User');`,
        [surviveUserId, surviveOrgId, `${surviveUserId}@survive.test`]
      );
      await pgFirst.query(
        `INSERT INTO "Supplier" ("id", "organizationId", "userId", "supplierCode", "warehouseAddr") VALUES ($1, $2, $1, $3, 'Tanger');`,
        [surviveUserId, surviveOrgId, `SUP-SRV-${surviveSuffix}`]
      );
      await pgFirst.query(
        `INSERT INTO "Product" ("id", "organizationId", "supplierId", "sku", "category", "unitPrice", "currency", "stockAvailable", "minStockAlert", "isPublished") VALUES ($1, $2, $3, $4, 'INDUSTRIAL', 250.0000, 'EUR', 20, 2, true);`,
        [surviveProdId, surviveOrgId, surviveUserId, `SKU-SRV-${surviveSuffix}`]
      );

      await TradeLinkPostgresManager.shutdownDatabase();

      const pgReopened = await TradeLinkPostgresManager.getOrInitPostgres16Engine(pgliteReinitDir);
      const secondHealth = await TradeLinkPostgresManager.checkPostgresHealth();
      assert.strictEqual(secondHealth.status, 'UP');
      assert.ok(secondHealth.tablesCount >= 69, `Re-init tablesCount >= 69 (reçu ${secondHealth.tablesCount})`);
      const migRows = await pgReopened.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM "_tradelink_pglite_migrations";`
      );
      assert.ok(Number(migRows.rows[0]?.cnt ?? 0) >= 3, 'Toutes les migrations Prisma doivent être tracées dans _tradelink_pglite_migrations');

      const survivedOrg = await pgReopened.query<{ id: string }>(
        `SELECT "id" FROM "Organization" WHERE "id" = $1;`,
        [surviveOrgId]
      );
      const survivedProd = await pgReopened.query<{ id: string; organizationId: string }>(
        `SELECT "id", "organizationId" FROM "Product" WHERE "id" = $1;`,
        [surviveProdId]
      );
      assert.strictEqual(survivedOrg.rows.length, 1, 'Organization insérée doit survivre au shutdown + re-init PGlite');
      assert.strictEqual(survivedProd.rows.length, 1, 'Product inséré doit survivre au shutdown + re-init PGlite');
      assert.strictEqual(survivedProd.rows[0].organizationId, surviveOrgId);
    } finally {
      await TradeLinkPostgresManager.shutdownDatabase();
      fs.rmSync(pgliteReinitDir, { recursive: true, force: true });
    }

    console.log('✓ [LOT12-05] Non-régression Challenger Findings 1-5 & Edge Cases validée.');

    // ------------------------------------------------------------------------
    // 6. Positive Same-Org Multi-User Collaboration (userA1 & userA2 share organizationId, blocked from Org B)
    // ------------------------------------------------------------------------
    {
      const buyerCollab1 = registerAndOnboardUser(app, repo, {
        email: 'collab.buyer1@omega-org.ma',
        password: 'CollabBuyer1!Strong2026',
        companyName: 'Omega Collab Buyer SARL',
        requestedRole: 'CLIENT',
        taxId: 'ICE-OMEGA-001',
      });
      const buyerCollab2Init = registerAndOnboardUser(app, repo, {
        email: 'collab.buyer2@omega-org.ma',
        password: 'CollabBuyer2!Strong2026',
        companyName: 'Omega Collab Buyer SARL',
        requestedRole: 'CLIENT',
        taxId: 'ICE-OMEGA-001',
      });
      const buyerCollab3Init = registerAndOnboardUser(app, repo, {
        email: 'collab.buyer3@omega-org.ma',
        password: 'CollabBuyer3!Strong2026',
        companyName: 'Omega Collab Buyer SARL',
        requestedRole: 'CLIENT',
        taxId: 'ICE-OMEGA-001',
      });
      const compBuyerRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/companies',
        headers: {},
        query: {},
        params: {},
        body: {
          legalName: 'Omega Collab Buyer SARL',
          actorType: 'CLIENT',
          legalForm: 'SARL',
          registrationNumber: `RC-OMEGA-${Date.now()}`,
          taxId: `ICE-OMEGA-${Date.now()}`,
          countryCode: 'MA',
          headquartersAddress: '1 Avenue Mohammed V',
          city: 'Casablanca',
          postalCode: '20000',
          contactEmail: buyerCollab1.user.email,
          contactPhone: '+212600000001',
        },
        correlationId: 'lot12-collab-comp-buyer',
        ipAddress: '127.0.0.1',
        user: buyerCollab1.user,
      });
      assert.strictEqual(compBuyerRes.statusCode, 201, `Création organisation acheteur: ${JSON.stringify(compBuyerRes.body)}`);
      const compBuyerId = (compBuyerRes.body.data as any).id;

      const invBuyerRes = app.handleRequest({
        method: 'POST',
        path: `/api/v1/companies/${compBuyerId}/invitations`,
        headers: {},
        query: {},
        params: {},
        body: {
          invitedEmail: buyerCollab2Init.user.email,
          targetInternalRole: 'COMPANY_BUYER',
          resourceScopes: { quotes: 'TEAM' },
          teamId: 'team-buyers-west',
        },
        correlationId: 'lot12-collab-inv-buyer',
        ipAddress: '127.0.0.1',
        user: buyerCollab1.user,
      });
      assert.strictEqual(invBuyerRes.statusCode, 201);
      const invBuyerData = invBuyerRes.body.data as any;

      const acceptBuyerRes = app.handleRequest({
        method: 'POST',
        path: `/api/v1/companies/${compBuyerId}/invitations/${invBuyerData.invitation.id}/accept`,
        headers: {},
        query: {},
        params: {},
        body: { token: invBuyerData.rawInvitationToken },
        correlationId: 'lot12-collab-acc-buyer',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Init.user,
      });
      assert.strictEqual(acceptBuyerRes.statusCode, 200);
      const buyerCollab2Member = acceptBuyerRes.body.data as any;
      assert.strictEqual(buyerCollab2Member.resourceScopes.quotes, 'TEAM');
      assert.strictEqual(buyerCollab2Member.teamId, 'team-buyers-west');

      const inviteBuyer3 = app.handleRequest({
        method: 'POST',
        path: `/api/v1/companies/${compBuyerId}/invitations`,
        headers: {},
        query: {},
        params: {},
        body: {
          invitedEmail: buyerCollab3Init.user.email,
          targetInternalRole: 'COMPANY_BUYER',
          teamId: 'team-buyers-west',
        },
        correlationId: 'lot12-collab-inv-buyer3',
        ipAddress: '127.0.0.1',
        user: buyerCollab1.user,
      });
      assert.strictEqual(inviteBuyer3.statusCode, 201);
      const inviteBuyer3Data = inviteBuyer3.body.data as any;
      const acceptBuyer3 = app.handleRequest({
        method: 'POST',
        path: `/api/v1/companies/${compBuyerId}/invitations/${inviteBuyer3Data.invitation.id}/accept`,
        headers: {},
        query: {},
        params: {},
        body: { token: inviteBuyer3Data.rawInvitationToken },
        correlationId: 'lot12-collab-acc-buyer3',
        ipAddress: '127.0.0.1',
        user: buyerCollab3Init.user,
      });
      assert.strictEqual(acceptBuyer3.statusCode, 200);

      // Re-login both users with MFA so JWT/session carries the shared organizationId = compBuyerId
      const buyerCollab1Authed = loginWithMfa(app, {
        email: buyerCollab1.user.email,
        password: 'CollabBuyer1!Strong2026',
      });
      const buyerCollab2Authed = loginWithMfa(app, {
        email: buyerCollab2Init.user.email,
        password: 'CollabBuyer2!Strong2026',
      });
      const buyerCollab3Authed = loginWithMfa(app, {
        email: buyerCollab3Init.user.email,
        password: 'CollabBuyer3!Strong2026',
      });
      assert.strictEqual(buyerCollab1Authed.user.organizationId, compBuyerId);
      assert.strictEqual(buyerCollab2Authed.user.organizationId, compBuyerId);
      assert.strictEqual(buyerCollab3Authed.user.organizationId, compBuyerId);
      assert.notStrictEqual(buyerCollab1Authed.user.id, buyerCollab2Authed.user.id);
      const updateBuyer2ResourceAccess = (body: Record<string, unknown>, correlationId: string) =>
        app.handleRequest({
          method: 'PUT',
          path: `/api/v1/companies/${compBuyerId}/members/${buyerCollab2Member.memberId}/permissions`,
          headers: {},
          query: {},
          params: {},
          body,
          correlationId,
          ipAddress: '127.0.0.1',
          user: buyerCollab1Authed.user,
        });

      // Same for Supplier org (suppCollab1 & suppCollab2)
      const suppCollab1 = registerAndOnboardUser(app, repo, {
        email: 'collab.supp1@sigma-org.de',
        password: 'CollabSupp1!Strong2026',
        companyName: 'Sigma Collab Supply GmbH',
        requestedRole: 'FOURNISSEUR',
        taxId: 'DE-SIGMA-001',
      });
      const suppCollab2Init = registerAndOnboardUser(app, repo, {
        email: 'collab.supp2@sigma-org.de',
        password: 'CollabSupp2!Strong2026',
        companyName: 'Sigma Collab Supply GmbH',
        requestedRole: 'FOURNISSEUR',
        taxId: 'DE-SIGMA-001',
      });
      const compSuppRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/companies',
        headers: {},
        query: {},
        params: {},
        body: {
          legalName: 'Sigma Collab Supply GmbH',
          actorType: 'FOURNISSEUR',
          legalForm: 'GmbH',
          registrationNumber: `HRB-SIGMA-${Date.now()}`,
          taxId: `DE-SIGMA-${Date.now()}`,
          countryCode: 'DE',
          headquartersAddress: '1 Musterstraße',
          city: 'Berlin',
          postalCode: '10115',
          contactEmail: suppCollab1.user.email,
          contactPhone: '+493012345678',
        },
        correlationId: 'lot12-collab-comp-supp',
        ipAddress: '127.0.0.1',
        user: suppCollab1.user,
      });
      assert.strictEqual(compSuppRes.statusCode, 201, `Création organisation fournisseur: ${JSON.stringify(compSuppRes.body)}`);
      const compSuppId = (compSuppRes.body.data as any).id;

      const invSuppRes = app.handleRequest({
        method: 'POST',
        path: `/api/v1/companies/${compSuppId}/invitations`,
        headers: {},
        query: {},
        params: {},
        body: { invitedEmail: suppCollab2Init.user.email, targetInternalRole: 'COMPANY_SALES' },
        correlationId: 'lot12-collab-inv-supp',
        ipAddress: '127.0.0.1',
        user: suppCollab1.user,
      });
      assert.strictEqual(invSuppRes.statusCode, 201, `Invitation fournisseur: ${JSON.stringify(invSuppRes.body)}`);
      const invSuppData = invSuppRes.body.data as any;

      const acceptSuppRes = app.handleRequest({
        method: 'POST',
        path: `/api/v1/companies/${compSuppId}/invitations/${invSuppData.invitation.id}/accept`,
        headers: {},
        query: {},
        params: {},
        body: { token: invSuppData.rawInvitationToken },
        correlationId: 'lot12-collab-acc-supp',
        ipAddress: '127.0.0.1',
        user: suppCollab2Init.user,
      });
      assert.strictEqual(acceptSuppRes.statusCode, 200);

      const suppCollab1Authed = loginWithMfa(app, {
        email: suppCollab1.user.email,
        password: 'CollabSupp1!Strong2026',
      });
      const suppCollab2Authed = loginWithMfa(app, {
        email: suppCollab2Init.user.email,
        password: 'CollabSupp2!Strong2026',
      });
      assert.strictEqual(suppCollab1Authed.user.organizationId, compSuppId);
      assert.strictEqual(suppCollab2Authed.user.organizationId, compSuppId);

      // suppCollab1 creates product + inbound stock -> suppCollab2 sees overview & movements
      const collabProdRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/products',
        headers: {},
        query: {},
        params: {},
        body: {
          sku: `SKU-SIGMA-COLLAB-${Date.now()}`,
          supplierId: suppCollab1Authed.user.id,
          supplierName: 'Sigma Collab Supply GmbH',
          category: 'INDUSTRIAL_EQUIPMENT',
          name: { fr: 'Pompe Sigma Collab', en: 'Sigma Collab Pump', ar: 'مضخة سيجما', es: 'sigma collab pump' },
          description: { fr: 'Collab', en: 'Collab', ar: 'تعاون', es: 'collab' },
          unitPrice: '800.00',
          currency: 'EUR',
          taxRate: '20.00',
          unit: 'UNIT',
          stockAvailable: 30,
          minStockAlert: 5,
          icon3d: 'pallet-load',
          originCountry: 'DE',
          incoterm: 'CIP',
          leadTimeDays: 5,
        },
        correlationId: 'lot12-collab-prod',
        ipAddress: '127.0.0.1',
        user: suppCollab1Authed.user,
      });
      assert.strictEqual(collabProdRes.statusCode, 201, `Création produit collaboratif: ${JSON.stringify(collabProdRes.body)}`);
      const collabProd = collabProdRes.body.data as any;
      assert.strictEqual(collabProd.organizationId, compSuppId);
      assert.strictEqual(collabProd.status, 'DRAFT');
      assert.strictEqual(collabProd.isPublished, false);

      const collabInbound = app.handleRequest({
        method: 'POST',
        path: '/api/v1/stocks/inbound',
        headers: {},
        query: {},
        params: {},
        body: { productId: collabProd.id, quantity: 10, reason: 'Réception Sigma' },
        correlationId: 'lot12-collab-inbound',
        ipAddress: '127.0.0.1',
        user: suppCollab1Authed.user,
      });
      assert.strictEqual(collabInbound.statusCode, 201);

      const supp2Stocks = app.handleRequest({
        method: 'GET',
        path: '/api/v1/stocks/overview',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-supp2-stocks',
        ipAddress: '127.0.0.1',
        user: suppCollab2Authed.user,
      });
      assert.strictEqual(supp2Stocks.statusCode, 200);
      assert.ok((supp2Stocks.body.data as any).products.some((p: any) => p.id === collabProd.id));

      const supp2Movements = app.handleRequest({
        method: 'GET',
        path: '/api/v1/stocks/movements',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-supp2-mov',
        ipAddress: '127.0.0.1',
        user: suppCollab2Authed.user,
      });
      assert.strictEqual(supp2Movements.statusCode, 200);
      assert.ok(
        (supp2Movements.body.data as any[]).some((m: any) => m.productId === collabProd.id),
        'suppCollab2 de la même organisation doit voir les mouvements de stock de suppCollab1'
      );

      // buyerCollab1 creates order + quote + invoice -> buyerCollab2 & suppCollab2 can read them
      const collabOrderRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/orders',
        headers: {},
        query: {},
        params: {},
        body: {
          shippingAddress: 'Port Casablanca Omega',
          lines: [{ productId: collabProd.id, quantity: 3 }],
        },
        correlationId: 'lot12-collab-ord',
        ipAddress: '127.0.0.1',
        user: buyerCollab1Authed.user,
      });
      assert.strictEqual(collabOrderRes.statusCode, 201);
      const collabOrder = collabOrderRes.body.data as any;

      const teamOrderRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/orders',
        headers: {},
        query: {},
        params: {},
        body: {
          shippingAddress: 'Port Casablanca Omega',
          lines: [{ productId: collabProd.id, quantity: 1 }],
        },
        correlationId: 'lot12-collab-team-order',
        ipAddress: '127.0.0.1',
        user: buyerCollab3Authed.user,
      });
      assert.strictEqual(teamOrderRes.statusCode, 201);
      const teamOrder = teamOrderRes.body.data as any;
      const teamScopeSet = updateBuyer2ResourceAccess({ resourceScopes: { orders: 'TEAM' } }, 'lot12-collab-team-scope-set');
      assert.strictEqual(teamScopeSet.statusCode, 200);
      const teamOrderAllowed = app.handleRequest({
        method: 'GET',
        path: `/api/v1/orders/${teamOrder.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-team-scope-allow',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(teamOrderAllowed.statusCode, 200, 'Les membres de la même équipe peuvent consulter leurs commandes partagées.');
      const otherTeamOrderDenied = app.handleRequest({
        method: 'GET',
        path: `/api/v1/orders/${collabOrder.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-team-scope-deny',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(otherTeamOrderDenied.statusCode, 403, 'TEAM ne doit pas s’étendre aux membres hors équipe.');

      const ownOrderRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/orders',
        headers: {},
        query: {},
        params: {},
        body: {
          shippingAddress: 'Port Casablanca Omega',
          lines: [{ productId: collabProd.id, quantity: 1 }],
        },
        correlationId: 'lot12-collab-own-order',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(ownOrderRes.statusCode, 201);
      const ownOrder = ownOrderRes.body.data as any;
      const ownScopeSet = updateBuyer2ResourceAccess({ resourceScopes: { orders: 'OWN_RECORDS' } }, 'lot12-collab-own-scope-set');
      assert.strictEqual(ownScopeSet.statusCode, 200);
      const ownOrderAllowed = app.handleRequest({
        method: 'GET',
        path: `/api/v1/orders/${ownOrder.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-own-scope-allow',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(ownOrderAllowed.statusCode, 200);
      const otherOwnOrderDenied = app.handleRequest({
        method: 'GET',
        path: `/api/v1/orders/${collabOrder.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-own-scope-deny',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(otherOwnOrderDenied.statusCode, 403);

      repo.executeTransaction((tx) => {
        const order = tx.orders.find((candidate) => candidate.id === collabOrder.id);
        if (order) (order as typeof order & { assignedUserIds?: string[] }).assignedUserIds = [buyerCollab2Authed.user.id];
      });
      const assignedScopeSet = updateBuyer2ResourceAccess({ resourceScopes: { orders: 'ASSIGNED_RECORDS' } }, 'lot12-collab-assigned-scope-set');
      assert.strictEqual(assignedScopeSet.statusCode, 200);
      const assignedOrderAllowed = app.handleRequest({
        method: 'GET',
        path: `/api/v1/orders/${collabOrder.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-assigned-scope-allow',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(assignedOrderAllowed.statusCode, 200);
      repo.executeTransaction((tx) => {
        const order = tx.orders.find((candidate) => candidate.id === collabOrder.id) as
          | (typeof tx.orders[number] & { assignedUserIds?: string[] })
          | undefined;
        if (order) order.assignedUserIds = [];
      });
      const unassignedOrderDenied = app.handleRequest({
        method: 'GET',
        path: `/api/v1/orders/${collabOrder.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-assigned-scope-deny',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(unassignedOrderDenied.statusCode, 403);

      const readOnlyScopeSet = updateBuyer2ResourceAccess({ resourceScopes: { orders: 'READ_ONLY' } }, 'lot12-collab-readonly-scope-set');
      assert.strictEqual(readOnlyScopeSet.statusCode, 200);
      const readOnlyMutation = app.handleRequest({
        method: 'POST',
        path: `/api/v1/orders/${ownOrder.id}/cancel`,
        headers: {},
        query: {},
        params: {},
        body: { reason: 'Read-only scope regression' },
        correlationId: 'lot12-collab-readonly-mutation',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(readOnlyMutation.statusCode, 403);
      assert.strictEqual(readOnlyMutation.body.error?.code, 'COMPANY_RESOURCE_READ_ONLY');

      const restoreOrgOrderScopeAfterScopeTests = updateBuyer2ResourceAccess({ resourceScopes: { orders: 'ORGANIZATION' } }, 'lot12-collab-org-order-scope-restore');
      assert.strictEqual(restoreOrgOrderScopeAfterScopeTests.statusCode, 200);

      const collabShipmentRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/logistics/shipments',
        headers: {},
        query: {},
        params: {},
        body: {
          orderId: collabOrder.id,
          carrierId: carrierA.user.id,
          carrierName: carrierA.user.companyName,
          packages: [{ packageNumber: 'COLLAB-PKG-1', type: 'PALLET', weightKg: 20, volumeM3: 0.5, itemCount: 1 }],
          pickupAddress: { companyName: 'Sigma', streetAddress: '1 Musterstraße', city: 'Berlin', postalCode: '10115', country: 'DE' },
          deliveryAddress: { companyName: 'Omega', streetAddress: '1 Port', city: 'Casablanca', postalCode: '20000', country: 'MA' },
        },
        correlationId: 'lot12-collab-shipment',
        ipAddress: '127.0.0.1',
        user: suppCollab1Authed.user,
      });
      assert.strictEqual(collabShipmentRes.statusCode, 201);
      const collabShipment = (collabShipmentRes.body.data as any).shipment;

      const setCustomLogisticsScope = updateBuyer2ResourceAccess({
        resourceScopes: { logistics: 'CUSTOM' },
        customResourceIds: { logistics: ['other-shipment'] },
      }, 'lot12-collab-custom-logistics-scope-set');
      assert.strictEqual(setCustomLogisticsScope.statusCode, 200);
      const customShipmentDenied = app.handleRequest({
        method: 'GET',
        path: `/api/v1/logistics/shipments/${collabShipment.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-custom-logistics-deny',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(customShipmentDenied.statusCode, 403);
      const allowSpecificShipment = updateBuyer2ResourceAccess({
        resourceScopes: { logistics: 'CUSTOM' },
        customResourceIds: { logistics: [collabShipment.id] },
      }, 'lot12-collab-custom-logistics-allow-set');
      assert.strictEqual(allowSpecificShipment.statusCode, 200);
      const customShipmentAllowed = app.handleRequest({
        method: 'GET',
        path: `/api/v1/logistics/shipments/${collabShipment.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-custom-logistics-allow',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(customShipmentAllowed.statusCode, 200);
      const restoreOrgLogisticsScope = updateBuyer2ResourceAccess({ resourceScopes: { logistics: 'ORGANIZATION' } }, 'lot12-collab-logistics-scope-restore');
      assert.strictEqual(restoreOrgLogisticsScope.statusCode, 200);

      const collabInvRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/invoices/generate',
        headers: {},
        query: {},
        params: {},
        body: { orderId: collabOrder.id },
        correlationId: 'lot12-collab-inv',
        ipAddress: '127.0.0.1',
        user: suppCollab1Authed.user,
      });
      assert.strictEqual(collabInvRes.statusCode, 201);
      const collabInv = collabInvRes.body.data as any;

      const setCustomInvoiceScope = updateBuyer2ResourceAccess({
        resourceScopes: { invoices: 'CUSTOM' },
        customResourceIds: { invoices: ['other-invoice'] },
      }, 'lot12-collab-custom-invoice-scope-set');
      assert.strictEqual(setCustomInvoiceScope.statusCode, 200);
      const customInvoiceDenied = app.handleRequest({
        method: 'GET',
        path: `/api/v1/invoices/${collabInv.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-custom-invoice-deny',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(customInvoiceDenied.statusCode, 403);
      const allowSpecificInvoice = updateBuyer2ResourceAccess({
        resourceScopes: { invoices: 'CUSTOM' },
        customResourceIds: { invoices: [collabInv.id] },
      }, 'lot12-collab-custom-invoice-allow-set');
      assert.strictEqual(allowSpecificInvoice.statusCode, 200);
      const customInvoiceAllowed = app.handleRequest({
        method: 'GET',
        path: `/api/v1/invoices/${collabInv.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-custom-invoice-allow',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(customInvoiceAllowed.statusCode, 200);
      const restoreOrgInvoiceScope = updateBuyer2ResourceAccess({ resourceScopes: { invoices: 'ORGANIZATION' } }, 'lot12-collab-invoice-scope-restore');
      assert.strictEqual(restoreOrgInvoiceScope.statusCode, 200);

      const setCustomOrderScope = app.handleRequest({
        method: 'PUT',
        path: `/api/v1/companies/${compBuyerId}/members/${buyerCollab2Member.memberId}/permissions`,
        headers: {},
        query: {},
        params: {},
        body: {
          resourceScopes: { orders: 'CUSTOM' },
          customResourceIds: { orders: ['another-order'] },
        },
        correlationId: 'lot12-collab-custom-order-scope-deny',
        ipAddress: '127.0.0.1',
        user: buyerCollab1Authed.user,
      });
      assert.strictEqual(setCustomOrderScope.statusCode, 200);
      const customScopeDenied = app.handleRequest({
        method: 'GET',
        path: `/api/v1/orders/${collabOrder.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-custom-order-scope-read-deny',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(customScopeDenied.statusCode, 403);
      assert.strictEqual(customScopeDenied.body.error?.code, 'COMPANY_RESOURCE_SCOPE_DENIED');

      const allowSpecificOrder = app.handleRequest({
        method: 'PUT',
        path: `/api/v1/companies/${compBuyerId}/members/${buyerCollab2Member.memberId}/permissions`,
        headers: {},
        query: {},
        params: {},
        body: {
          resourceScopes: { orders: 'CUSTOM' },
          customResourceIds: { orders: [collabOrder.id] },
        },
        correlationId: 'lot12-collab-custom-order-scope-allow',
        ipAddress: '127.0.0.1',
        user: buyerCollab1Authed.user,
      });
      assert.strictEqual(allowSpecificOrder.statusCode, 200);
      const customScopeAllowed = app.handleRequest({
        method: 'GET',
        path: `/api/v1/orders/${collabOrder.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-custom-order-scope-read-allow',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(customScopeAllowed.statusCode, 200);

      const restoreOrgOrderScope = app.handleRequest({
        method: 'PUT',
        path: `/api/v1/companies/${compBuyerId}/members/${buyerCollab2Member.memberId}/permissions`,
        headers: {},
        query: {},
        params: {},
        body: { resourceScopes: { orders: 'ORGANIZATION' } },
        correlationId: 'lot12-collab-org-order-scope-restore',
        ipAddress: '127.0.0.1',
        user: buyerCollab1Authed.user,
      });
      assert.strictEqual(restoreOrgOrderScope.statusCode, 200);

      const buyer2ReadOrder = app.handleRequest({
        method: 'GET',
        path: `/api/v1/orders/${collabOrder.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-ord',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2ReadOrder.statusCode, 200, 'buyerCollab2 doit lire la commande de buyerCollab1 (même org)');

      const buyer2ReadInv = app.handleRequest({
        method: 'GET',
        path: `/api/v1/invoices/${collabInv.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-inv',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2ReadInv.statusCode, 200, 'buyerCollab2 doit lire la facture de buyerCollab1 (même org)');

      const buyer2ReadsOrgShipment = app.handleRequest({
        method: 'GET',
        path: `/api/v1/logistics/shipments/${collabShipment.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-shipment',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(
        buyer2ReadsOrgShipment.statusCode,
        200,
        'Un membre ayant la permission logistique doit voir les expéditions de son organisation'
      );

      SearchAndAnalyticsCache.clear();
      const buyer2SearchOrd = app.handleRequest({
        method: 'GET',
        path: '/api/v1/search',
        headers: {},
        query: { q: collabOrder.orderNumber, domains: 'ORDERS' },
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-search',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2SearchOrd.statusCode, 200);
      assert.strictEqual((buyer2SearchOrd.body.data as any).items.length, 1);

      const collabPaymentInit = app.handleRequest({
        method: 'POST',
        path: '/api/v1/payments/initiate',
        headers: {},
        query: {},
        params: {},
        body: { orderId: collabOrder.id, invoiceId: collabInv.id, provider: 'STRIPE' },
        correlationId: 'lot12-collab-payment-scope-create',
        ipAddress: '127.0.0.1',
        user: buyerCollab1Authed.user,
      });
      assert.strictEqual(collabPaymentInit.statusCode, 201);
      const collabPayment = repo.getSnapshot().payments.find((payment) => payment.orderId === collabOrder.id);
      assert.ok(collabPayment, 'Le paiement collaboratif doit exister avant de vérifier son périmètre');

      const grantBuyerPaymentPermissions = updateBuyer2ResourceAccess({
        permissions: ['company:payments:view', 'company:payments:initiate'],
        resourceScopes: { payments: 'CUSTOM' },
        customResourceIds: { payments: ['other-payment'] },
      }, 'lot12-collab-custom-payment-scope-set');
      assert.strictEqual(grantBuyerPaymentPermissions.statusCode, 200);
      const customPaymentListDenied = app.handleRequest({
        method: 'GET',
        path: '/api/v1/payments',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-custom-payment-scope-deny',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(customPaymentListDenied.statusCode, 200);
      assert.ok(!(customPaymentListDenied.body.data as any[]).some((payment) => payment.id === collabPayment!.id));

      const allowSpecificPayment = updateBuyer2ResourceAccess({
        permissions: ['company:payments:view', 'company:payments:initiate'],
        resourceScopes: { payments: 'CUSTOM' },
        customResourceIds: { payments: [collabPayment!.id] },
      }, 'lot12-collab-custom-payment-scope-allow-set');
      assert.strictEqual(allowSpecificPayment.statusCode, 200);
      const customPaymentListAllowed = app.handleRequest({
        method: 'GET',
        path: '/api/v1/payments',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-custom-payment-scope-allow',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(customPaymentListAllowed.statusCode, 200);
      assert.ok((customPaymentListAllowed.body.data as any[]).some((payment) => payment.id === collabPayment!.id));

      const setPaymentReadOnly = updateBuyer2ResourceAccess({
        permissions: ['company:payments:view', 'company:payments:initiate'],
        resourceScopes: { payments: 'READ_ONLY' },
      }, 'lot12-collab-payment-read-only-scope-set');
      assert.strictEqual(setPaymentReadOnly.statusCode, 200);
      const readOnlyPaymentMutation = app.handleRequest({
        method: 'POST',
        path: '/api/v1/payments/initiate',
        headers: {},
        query: {},
        params: {},
        body: { orderId: collabOrder.id, invoiceId: collabInv.id, provider: 'STRIPE' },
        correlationId: 'lot12-collab-payment-read-only-mutation',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(readOnlyPaymentMutation.statusCode, 403);
      const restoreOrgPaymentScope = updateBuyer2ResourceAccess({ resourceScopes: { payments: 'ORGANIZATION' } }, 'lot12-collab-payment-scope-restore');
      assert.strictEqual(restoreOrgPaymentScope.statusCode, 200);

      const restrictBuyerPermissions = app.handleRequest({
        method: 'PUT',
        path: `/api/v1/companies/${compBuyerId}/members/${buyerCollab2Member.memberId}/permissions`,
        headers: {},
        query: {},
        params: {},
        body: { permissions: ['company:invoices:view'] },
        correlationId: 'lot12-collab-b2-restrict-permissions',
        ipAddress: '127.0.0.1',
        user: buyerCollab1Authed.user,
      });
      assert.strictEqual(restrictBuyerPermissions.statusCode, 200);

      const buyer2BlockedShipmentList = app.handleRequest({
        method: 'GET',
        path: '/api/v1/logistics/shipments',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-shipment-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2BlockedShipmentList.statusCode, 403);

      const buyer2BlockedOrderList = app.handleRequest({
        method: 'GET',
        path: '/api/v1/orders',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-orders-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(
        buyer2BlockedOrderList.statusCode,
        403,
        'Un membre sans permission de lecture des commandes ne doit pas voir celles de son organisation'
      );
      assert.strictEqual(buyer2BlockedOrderList.body.error?.code, 'COMPANY_INTERNAL_PERMISSION_DENIED');

      const buyer2BlockedOrderDetail = app.handleRequest({
        method: 'GET',
        path: `/api/v1/orders/${collabOrder.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-order-detail-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2BlockedOrderDetail.statusCode, 403);

      const buyer2BlockedQuoteList = app.handleRequest({
        method: 'GET',
        path: '/api/v1/quotes',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-quote-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2BlockedQuoteList.statusCode, 403);

      const buyer2BlockedOrderSearch = app.handleRequest({
        method: 'GET',
        path: '/api/v1/search',
        headers: {},
        query: { q: collabOrder.orderNumber, domains: 'ORDERS' },
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-order-search-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2BlockedOrderSearch.statusCode, 403);

      const buyer2BlockedOrderCreate = app.handleRequest({
        method: 'POST',
        path: '/api/v1/orders',
        headers: {},
        query: {},
        params: {},
        body: {
          shippingAddress: 'Port Casablanca Omega',
          lines: [{ productId: collabProd.id, quantity: 1 }],
        },
        correlationId: 'lot12-collab-b2-order-create-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2BlockedOrderCreate.statusCode, 403);

      const buyer2StillReadsInvoices = app.handleRequest({
        method: 'GET',
        path: '/api/v1/invoices',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-invoice-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(
        buyer2StillReadsInvoices.statusCode,
        200,
        'La permission invoices:view doit rester indépendante de la permission de lecture des commandes'
      );

      const buyer2ReadsInvoiceDetail = app.handleRequest({
        method: 'GET',
        path: `/api/v1/invoices/${collabInv.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-invoice-detail-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2ReadsInvoiceDetail.statusCode, 200);

      const buyer2BlockedPayments = app.handleRequest({
        method: 'GET',
        path: '/api/v1/payments',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-payment-read-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2BlockedPayments.statusCode, 403);

      const buyer2BlockedPaymentInitiation = app.handleRequest({
        method: 'POST',
        path: '/api/v1/payments/initiate',
        headers: {},
        query: {},
        params: {},
        body: { orderId: collabOrder.id, provider: 'STRIPE' },
        correlationId: 'lot12-collab-b2-payment-init-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2BlockedPaymentInitiation.statusCode, 403);

      const buyer2BlockedOrderExport = app.handleRequest({
        method: 'POST',
        path: '/api/v1/export',
        headers: {},
        query: {},
        params: {},
        body: { entity: 'ORDERS', format: 'JSON' },
        correlationId: 'lot12-collab-b2-order-export-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2BlockedOrderExport.statusCode, 403);

      const buyer2PermissionScopedDashboard = app.handleRequest({
        method: 'GET',
        path: '/api/v1/analytics/dashboard',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-dashboard-permissions',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2PermissionScopedDashboard.statusCode, 200);
      assert.strictEqual(
        ((buyer2PermissionScopedDashboard.body.data as any).kpis as any[]).find(
          (metric) => metric.id === 'kpi-active-orders'
        )?.numericValue,
        0,
        'Le tableau de bord ne doit pas exposer les indicateurs de commande sans orders:view'
      );

      const buyer2ScopedInvoiceExport = app.handleRequest({
        method: 'POST',
        path: '/api/v1/export',
        headers: {},
        query: {},
        params: {},
        body: { entity: 'INVOICES', format: 'JSON' },
        correlationId: 'lot12-collab-b2-invoice-export-scope',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2ScopedInvoiceExport.statusCode, 200);
      assert.strictEqual(
        (buyer2ScopedInvoiceExport.body.data as any).rowsCount,
        1,
        'L’export facture doit rester limité à l’organisation autorisée'
      );

      // Both collab users remain strictly blocked (403) from Org A / Org B external orders/invoices
      const buyer2BlockedOrderA = app.handleRequest({
        method: 'GET',
        path: `/api/v1/orders/${orderA.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-idor',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2BlockedOrderA.statusCode, 403);

      const supp2BlockedInvA = app.handleRequest({
        method: 'GET',
        path: `/api/v1/invoices/${invA.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-s2-idor',
        ipAddress: '127.0.0.1',
        user: suppCollab2Authed.user,
      });
      assert.strictEqual(supp2BlockedInvA.statusCode, 403);

      // Same-org collaboration on /api/v1/documents/* (Client org + Supplier org) vs cross-org 403
      const buyer1DocRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/documents',
        headers: {},
        query: {},
        params: {},
        body: {
          documentType: 'PURCHASE_ORDER',
          jurisdiction: 'MA',
          orderId: collabOrder.id,
          orderNumber: collabOrder.orderNumber,
          issuer: { companyName: 'Omega Collab Buyer SARL', address: 'Casablanca', city: 'Casablanca', country: 'MA' },
          recipient: { companyName: 'Sigma Collab Supply GmbH', address: 'Hamburg', city: 'Hamburg', country: 'DE' },
          lines: [{ sku: collabProd.sku, description: { fr: 'Pompe Sigma', en: 'Sigma Pump', ar: 'مضخة', es: 'sigma pump' }, quantity: 3, unit: 'UNIT', unitPrice: '800.00' }],
        },
        correlationId: 'lot12-collab-b1-doc',
        ipAddress: '127.0.0.1',
        user: buyerCollab1Authed.user,
      });
      assert.strictEqual(buyer1DocRes.statusCode, 201);
      const collabPoDoc = (buyer1DocRes.body.data as any).document;
      assert.strictEqual(collabPoDoc.organizationId, compBuyerId);
      assert.strictEqual(collabPoDoc.supplierOrganizationId, compSuppId);

      const buyer2BlockedDocumentUpload = app.handleRequest({
        method: 'POST',
        path: '/api/v1/documents',
        headers: {},
        query: {},
        params: {},
        body: {
          documentType: 'PURCHASE_ORDER',
          jurisdiction: 'MA',
          orderId: collabOrder.id,
          orderNumber: collabOrder.orderNumber,
          issuer: { companyName: 'Omega Collab Buyer SARL', address: 'Casablanca', city: 'Casablanca', country: 'MA' },
          recipient: { companyName: 'Sigma Collab Supply GmbH', address: 'Hamburg', city: 'Hamburg', postalCode: '10115', country: 'DE' },
          lines: [{ sku: collabProd.sku, description: { fr: 'Pompe Sigma', en: 'Sigma Pump', ar: 'مضخة' }, quantity: 3, unit: 'UNIT', unitPrice: '800.00' }],
        },
        correlationId: 'lot12-collab-b2-doc-upload-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2BlockedDocumentUpload.statusCode, 403);
      assert.strictEqual(buyer2BlockedDocumentUpload.body.error?.code, 'COMPANY_INTERNAL_PERMISSION_DENIED');

      // Members need explicit document permission in addition to belonging to the organization.
      const buyer2ListDocs = app.handleRequest({
        method: 'GET',
        path: '/api/v1/documents',
        headers: {},
        query: { documentType: 'PURCHASE_ORDER' },
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-doc-list',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2ListDocs.statusCode, 200);
      assert.ok(
        !(buyer2ListDocs.body.data as any).documents.some((d: any) => d.id === collabPoDoc.id),
        'Sans documents:view, la liste ne doit pas exposer les documents de l’organisation'
      );

      const buyer2BlockedDocumentDetail = app.handleRequest({
        method: 'GET',
        path: `/api/v1/documents/${collabPoDoc.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-doc-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2BlockedDocumentDetail.statusCode, 403);

      const grantBuyerDocumentPermission = app.handleRequest({
        method: 'PUT',
        path: `/api/v1/companies/${compBuyerId}/members/${buyerCollab2Member.memberId}/permissions`,
        headers: {},
        query: {},
        params: {},
        body: { permissions: ['company:invoices:view', 'company:documents:view'] },
        correlationId: 'lot12-collab-b2-grant-docs-view',
        ipAddress: '127.0.0.1',
        user: buyerCollab1Authed.user,
      });
      assert.strictEqual(grantBuyerDocumentPermission.statusCode, 200);

      const buyer2DocsAfterPermission = app.handleRequest({
        method: 'GET',
        path: '/api/v1/documents',
        headers: {},
        query: { documentType: 'PURCHASE_ORDER' },
        params: {},
        body: {},
        correlationId: 'lot12-collab-b2-doc-list-after-permission',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(buyer2DocsAfterPermission.statusCode, 200);
      assert.ok((buyer2DocsAfterPermission.body.data as any).documents.some((d: any) => d.id === collabPoDoc.id));

      const restrictDocumentScope = updateBuyer2ResourceAccess({
        resourceScopes: { documents: 'CUSTOM' },
        customResourceIds: { documents: ['other-document'] },
      }, 'lot12-collab-custom-document-scope-set');
      assert.strictEqual(restrictDocumentScope.statusCode, 200);
      const customDocumentDenied = app.handleRequest({
        method: 'GET',
        path: `/api/v1/documents/${collabPoDoc.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-custom-document-scope-deny',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(customDocumentDenied.statusCode, 403);
      const allowSpecificDocument = updateBuyer2ResourceAccess({
        resourceScopes: { documents: 'CUSTOM' },
        customResourceIds: { documents: [collabPoDoc.id] },
      }, 'lot12-collab-custom-document-scope-allow-set');
      assert.strictEqual(allowSpecificDocument.statusCode, 200);
      const customDocumentAllowed = app.handleRequest({
        method: 'GET',
        path: `/api/v1/documents/${collabPoDoc.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-collab-custom-document-scope-allow',
        ipAddress: '127.0.0.1',
        user: buyerCollab2Authed.user,
      });
      assert.strictEqual(customDocumentAllowed.statusCode, 200);
      const restoreOrgDocumentScope = updateBuyer2ResourceAccess({ resourceScopes: { documents: 'ORGANIZATION' } }, 'lot12-collab-document-scope-restore');
      assert.strictEqual(restoreOrgDocumentScope.statusCode, 200);

      for (const [m, p] of [
        ['GET', `/api/v1/documents/${collabPoDoc.id}`],
        ['GET', `/api/v1/documents/${collabPoDoc.id}/preview`],
        ['GET', `/api/v1/documents/${collabPoDoc.id}/pdf`],
        ['POST', `/api/v1/documents/${collabPoDoc.id}/token`],
      ] as const) {
        const collabOk = app.handleRequest({
          method: m,
          path: p,
          headers: {},
          query: {},
          params: {},
          body: {},
          correlationId: `lot12-collab-b2-${m}-${p}`,
          ipAddress: '127.0.0.1',
          user: buyerCollab2Authed.user,
        });
        assert.strictEqual(collabOk.statusCode, 200, `buyerCollab2 (même org) doit accéder à ${m} ${p}`);

        const crossOrgBlocked = app.handleRequest({
          method: m,
          path: p,
          headers: {},
          query: {},
          params: {},
          body: {},
          correlationId: `lot12-collab-b-ext-${m}-${p}`,
          ipAddress: '127.0.0.1',
          user: buyerB.user,
        });
        assert.strictEqual(crossOrgBlocked.statusCode, 403, `buyerB (Org B) doit recevoir 403 sur ${m} ${p}`);
      }

      // suppCollab1 creates COMMERCIAL_INVOICE -> suppCollab2 (same supplier org) can read & issue credit note (201), while supplierB gets 403
      const supp1InvDocRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/documents',
        headers: {},
        query: {},
        params: {},
        body: {
          documentType: 'COMMERCIAL_INVOICE',
          jurisdiction: 'FR_UE',
          orderId: collabOrder.id,
          orderNumber: collabOrder.orderNumber,
          issuer: { companyName: 'Sigma Collab Supply GmbH', address: 'Hamburg', city: 'Hamburg', country: 'DE' },
          recipient: { companyName: 'Omega Collab Buyer SARL', address: 'Casablanca', city: 'Casablanca', country: 'MA' },
          lines: [{ sku: collabProd.sku, description: { fr: 'Pompe Sigma', en: 'Sigma Pump', ar: 'مضخة', es: 'sigma pump' }, quantity: 3, unit: 'UNIT', unitPrice: '800.00' }],
        },
        correlationId: 'lot12-collab-s1-invdoc',
        ipAddress: '127.0.0.1',
        user: suppCollab1Authed.user,
      });
      assert.strictEqual(supp1InvDocRes.statusCode, 201);
      const collabInvDoc = (supp1InvDocRes.body.data as any).document;

      const suppBBlockedCredit = app.handleRequest({
        method: 'POST',
        path: `/api/v1/documents/${collabInvDoc.id}/credit-note`,
        headers: {},
        query: {},
        params: {},
        body: { reason: 'Cross-org supplier B attempt' },
        correlationId: 'lot12-collab-suppb-cn-idor',
        ipAddress: '127.0.0.1',
        user: supplierB.user,
      });
      assert.strictEqual(suppBBlockedCredit.statusCode, 403);

      const supp2CreditRes = app.handleRequest({
        method: 'POST',
        path: `/api/v1/documents/${collabInvDoc.id}/credit-note`,
        headers: {},
        query: {},
        params: {},
        body: { reason: 'Avoir émis par collaborateur fournisseur même org' },
        correlationId: 'lot12-collab-s2-cn',
        ipAddress: '127.0.0.1',
        user: suppCollab2Authed.user,
      });
      assert.strictEqual(
        supp2CreditRes.statusCode,
        201,
        `suppCollab2 (même org fournisseur) doit pouvoir émettre un avoir: ${JSON.stringify(supp2CreditRes.body)}`
      );

      const companyAdmin: NonNullable<ServerRequestContext['user']> = {
        id: 'usr-lot12-company-status-admin',
        email: 'company-status-admin@tradelink.ma',
        role: 'ADMIN',
        sessionId: 'sess-lot12-company-status-admin',
        companyName: 'TradeLink Administration',
        mfaVerified: true,
      };
      registerSingleActiveSession(companyAdmin.id, companyAdmin.sessionId, true);
      const suspendCompany = app.handleRequest({
        method: 'PUT',
        path: `/api/v1/companies/${compBuyerId}/status`,
        headers: {},
        query: {},
        params: {},
        body: { status: 'SUSPENDED', reason: 'Audit de conformité requis' },
        correlationId: 'lot12-company-status-suspend',
        ipAddress: '127.0.0.1',
        user: companyAdmin,
      });
      assert.strictEqual(suspendCompany.statusCode, 200);
      assert.ok(
        repo.getSnapshot().auditLogs.some(
          (entry) =>
            entry.action === 'COMPANY_STATUS_UPDATED' &&
            entry.targetId === compBuyerId &&
            entry.result === 'SUCCESS'
        ),
        'Le changement de statut doit être présent dans le journal d’audit'
      );

      const suspendedCompanyOrderAccess = app.handleRequest({
        method: 'GET',
        path: '/api/v1/orders',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-suspended-company-order-denied',
        ipAddress: '127.0.0.1',
        user: buyerCollab1Authed.user,
      });
      assert.strictEqual(suspendedCompanyOrderAccess.statusCode, 403);
      assert.strictEqual(suspendedCompanyOrderAccess.body.error?.code, 'COMPANY_STATUS_ACCESS_DENIED');

      const invalidCompanyTransition = app.handleRequest({
        method: 'PUT',
        path: `/api/v1/companies/${compBuyerId}/status`,
        headers: {},
        query: {},
        params: {},
        body: { status: 'DRAFT', reason: 'Tentative de transition invalide' },
        correlationId: 'lot12-company-status-invalid-transition',
        ipAddress: '127.0.0.1',
        user: companyAdmin,
      });
      assert.strictEqual(invalidCompanyTransition.statusCode, 409);

      const reactivateCompany = app.handleRequest({
        method: 'PUT',
        path: `/api/v1/companies/${compBuyerId}/status`,
        headers: {},
        query: {},
        params: {},
        body: { status: 'ACTIVE', reason: 'Contrôle terminé sans anomalie' },
        correlationId: 'lot12-company-status-reactivate',
        ipAddress: '127.0.0.1',
        user: companyAdmin,
      });
      assert.strictEqual(reactivateCompany.statusCode, 200);

      console.log('✓ [LOT12-06] Collaboration positive intra-organisation (Client & Fournisseur, y compris /documents/*) et blocage inter-org 403 validés.');
    }

    // ------------------------------------------------------------------------
    // 7. Challenger Iteration 2 Regression Suite (Unassigned DELIVERY_NOTE IDOR,
    //    shipmentId forwarding, POST /documents RBAC & 400 validation,
    //    JWT exp vs SESSION_TTL_SECONDS, and defense-in-depth unit guards)
    // ------------------------------------------------------------------------
    {
      // 7.1 Unassigned & Carrier-bound DELIVERY_NOTE cross-org TRANSPORTEUR IDOR + shipmentId forwarding
      const delNoteUnassignedRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/documents',
        headers: {},
        query: {},
        params: {},
        body: {
          documentType: 'DELIVERY_NOTE',
          jurisdiction: 'FR_UE',
          issuer: { companyName: supplierA.user.companyName, address: 'Hamburg', country: 'DE' },
          recipient: { companyName: buyerA.user.companyName, address: 'Casablanca', country: 'MA' },
          lines: [
            {
              sku: prodA.sku,
              description: { fr: 'BL Sans Transporteur', en: 'Unassigned DN', ar: 'إشعار تسليم', es: 'unassigned dn' },
              quantity: 1,
              unit: 'UNIT',
              unitPrice: '500.00',
            },
          ],
        },
        correlationId: 'lot12-it2-dn-unassigned',
        ipAddress: '127.0.0.1',
        user: supplierA.user,
      });
      assert.strictEqual(delNoteUnassignedRes.statusCode, 201);
      const delNoteUnassigned = (delNoteUnassignedRes.body.data as any).document;

      const delNoteBoundRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/documents',
        headers: {},
        query: {},
        params: {},
        body: {
          documentType: 'DELIVERY_NOTE',
          jurisdiction: 'FR_UE',
          issuer: { companyName: supplierA.user.companyName, address: 'Hamburg', country: 'DE' },
          recipient: { companyName: buyerA.user.companyName, address: 'Casablanca', country: 'MA' },
          carrier: { companyName: carrierA.user.companyName, email: carrierA.user.email, address: 'Tanger', country: 'MA' },
          lines: [
            {
              sku: prodA.sku,
              description: { fr: 'BL Assigné Carrier A', en: 'Assigned DN', ar: 'إشعار تسليم', es: 'assigned dn' },
              quantity: 1,
              unit: 'UNIT',
              unitPrice: '500.00',
            },
          ],
        },
        correlationId: 'lot12-it2-dn-bound',
        ipAddress: '127.0.0.1',
        user: supplierA.user,
      });
      assert.strictEqual(delNoteBoundRes.statusCode, 201);
      const delNoteBound = (delNoteBoundRes.body.data as any).document;

      // carrierB (Org B TRANSPORTEUR) must be excluded in list & get 403 on all endpoints for BOTH unassigned & bound DELIVERY_NOTE
      const carrierBList = app.handleRequest({
        method: 'GET',
        path: '/api/v1/documents',
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-it2-carrierb-list',
        ipAddress: '127.0.0.1',
        user: carrierB.user,
      });
      assert.strictEqual(carrierBList.statusCode, 200);
      const carrierBDocIds = ((carrierBList.body.data as any).documents as any[]).map((d) => d.id);
      assert.ok(!carrierBDocIds.includes(delNoteUnassigned.id), 'GET /documents doit exclure le DELIVERY_NOTE sans transporteur de Org A');
      assert.ok(!carrierBDocIds.includes(delNoteBound.id), 'GET /documents doit exclure le DELIVERY_NOTE assigné à carrierA');

      for (const targetDn of [delNoteUnassigned, delNoteBound]) {
        for (const [m, p] of [
          ['GET', `/api/v1/documents/${targetDn.id}`],
          ['GET', `/api/v1/documents/${targetDn.id}/preview`],
          ['GET', `/api/v1/documents/${targetDn.id}/pdf`],
          ['POST', `/api/v1/documents/${targetDn.id}/token`],
        ] as const) {
          const idorRes = app.handleRequest({
            method: m,
            path: p,
            headers: {},
            query: {},
            params: {},
            body: {},
            correlationId: `lot12-it2-dn-idor-${m}`,
            ipAddress: '127.0.0.1',
            user: carrierB.user,
          });
          assert.strictEqual(idorRes.statusCode, 403, `carrierB doit recevoir 403 sur ${m} ${p}`);
        }
      }

      // carrierA CAN access the bound DELIVERY_NOTE
      const carrierAReadBound = app.handleRequest({
        method: 'GET',
        path: `/api/v1/documents/${delNoteBound.id}`,
        headers: {},
        query: {},
        params: {},
        body: {},
        correlationId: 'lot12-it2-carriera-bound',
        ipAddress: '127.0.0.1',
        user: carrierA.user,
      });
      assert.strictEqual(carrierAReadBound.statusCode, 200);

      // Cross-org shipmentId on POST /api/v1/documents -> 403 (must NOT be dropped by controller)
      const crossShipmentDocRes = app.handleRequest({
        method: 'POST',
        path: '/api/v1/documents',
        headers: {},
        query: {},
        params: {},
        body: {
          documentType: 'TRANSPORT_DOCUMENT',
          jurisdiction: 'FR_UE',
          shipmentId: shipmentA.id,
          trackingNumber: shipmentA.trackingNumber,
          issuer: { companyName: carrierB.user.companyName, address: 'Tanger', country: 'MA' },
          recipient: { companyName: buyerB.user.companyName, address: 'Rabat', country: 'MA' },
          lines: [
            {
              sku: prodA.sku,
              description: { fr: 'CMR Piraté', en: 'Hijacked CMR', ar: 'شحن', es: 'hijacked cmr' },
              quantity: 1,
              unit: 'UNIT',
              unitPrice: '100.00',
            },
          ],
        },
        correlationId: 'lot12-it2-ship-idor',
        ipAddress: '127.0.0.1',
        user: carrierB.user,
      });
      assert.strictEqual(crossShipmentDocRes.statusCode, 403, 'POST /api/v1/documents avec shipmentId cross-org doit retourner 403');

      // 7.2 POST /api/v1/documents RBAC: TRANSPORTEUR, SUPPORT, VISITEUR, COMPTABLE blocked (403) on COMMERCIAL_INVOICE
      const visDocSess = 'sess-lot12-it2-vis';
      registerSingleActiveSession('usr-lot12-it2-vis', visDocSess, false);
      const visDocActor: NonNullable<ServerRequestContext['user']> = {
        id: 'usr-lot12-it2-vis',
        email: 'vis.doc@test.ma',
        role: 'VISITEUR',
        sessionId: visDocSess,
        companyName: 'Visitor Doc Co',
      };
      const supDocSess = 'sess-lot12-it2-sup';
      registerSingleActiveSession('usr-lot12-it2-sup', supDocSess, true);
      const supDocActor: NonNullable<ServerRequestContext['user']> = {
        id: 'usr-lot12-it2-sup',
        email: 'sup.doc@tradelink.ma',
        role: 'SUPPORT',
        sessionId: supDocSess,
        companyName: 'TradeLink Support',
        organizationId: 'org-tradelink-hq',
        mfaVerified: true,
      };
      const comptaDocSess = 'sess-lot12-it2-compta';
      registerSingleActiveSession('usr-lot12-it2-compta', comptaDocSess, true);
      const comptaDocActor: NonNullable<ServerRequestContext['user']> = {
        id: 'usr-lot12-it2-compta',
        email: 'compta.doc@tradelink.ma',
        role: 'COMPTABLE',
        sessionId: comptaDocSess,
        companyName: 'Cabinet Audit',
        organizationId: 'org-tradelink-hq',
        mfaVerified: true,
      };

      for (const deniedRoleActor of [carrierA.user, supDocActor, visDocActor, comptaDocActor, buyerA.user]) {
        const invCreateDenied = app.handleRequest({
          method: 'POST',
          path: '/api/v1/documents',
          headers: {},
          query: {},
          params: {},
          body: {
            documentType: 'COMMERCIAL_INVOICE',
            jurisdiction: 'FR_UE',
            issuer: { companyName: 'Test Issuer', address: 'Paris', country: 'FR' },
            recipient: { companyName: 'Test Recipient', address: 'Lyon', country: 'FR' },
            lines: [
              {
                sku: 'SKU-RBAC-01',
                description: { fr: 'Test', en: 'Test', ar: 'اختبار', es: 'test' },
                quantity: 1,
                unit: 'UNIT',
                unitPrice: '100.00',
              },
            ],
          },
          correlationId: `lot12-it2-rbac-inv-${deniedRoleActor.role}`,
          ipAddress: '127.0.0.1',
          user: deniedRoleActor,
        });
        assert.strictEqual(invCreateDenied.statusCode, 403, `${deniedRoleActor.role} ne doit jamais créer COMMERCIAL_INVOICE (403)`);
      }

      // TRANSPORTEUR is allowed to create TRANSPORT_DOCUMENT / DELIVERY_NOTE (201), but blocked on QUOTE / PURCHASE_ORDER (403)
      const carrierQuoteDenied = app.handleRequest({
        method: 'POST',
        path: '/api/v1/documents',
        headers: {},
        query: {},
        params: {},
        body: {
          documentType: 'QUOTE',
          jurisdiction: 'FR_UE',
          issuer: { companyName: carrierA.user.companyName, address: 'Tanger', country: 'MA' },
          recipient: { companyName: buyerA.user.companyName, address: 'Casablanca', country: 'MA' },
          lines: [{ sku: 'SKU-1', description: { fr: 'A', en: 'A', ar: 'أ', es: 'a' }, quantity: 1, unit: 'UNIT', unitPrice: '50.00' }],
        },
        correlationId: 'lot12-it2-carrier-quote-403',
        ipAddress: '127.0.0.1',
        user: carrierA.user,
      });
      assert.strictEqual(carrierQuoteDenied.statusCode, 403);

      const carrierCmrOk = app.handleRequest({
        method: 'POST',
        path: '/api/v1/documents',
        headers: {},
        query: {},
        params: {},
        body: {
          documentType: 'TRANSPORT_DOCUMENT',
          jurisdiction: 'FR_UE',
          shipmentId: shipmentA.id,
          trackingNumber: shipmentA.trackingNumber,
          issuer: { companyName: carrierA.user.companyName, address: 'Tanger', country: 'MA' },
          recipient: { companyName: buyerA.user.companyName, address: 'Casablanca', country: 'MA' },
          lines: [{ sku: 'SKU-CMR-1', description: { fr: 'Fret', en: 'Freight', ar: 'شحن', es: 'freight' }, quantity: 1, unit: 'PALLET', unitPrice: '250.00' }],
        },
        correlationId: 'lot12-it2-carrier-cmr-ok',
        ipAddress: '127.0.0.1',
        user: carrierA.user,
      });
      assert.strictEqual(carrierCmrOk.statusCode, 201);
      assert.strictEqual((carrierCmrOk.body.data as any).document.shipmentId, shipmentA.id);

      // 7.3 POST /api/v1/documents malformed payloads -> 400 (never 500)
      for (const [label, badBody] of [
        ['empty_object', {}],
        [
          'missing_recipient',
          {
            documentType: 'COMMERCIAL_INVOICE',
            jurisdiction: 'FR_UE',
            issuer: { companyName: supplierA.user.companyName, address: 'Hamburg', country: 'DE' },
            lines: [{ sku: 'SKU-1', description: { fr: 'A', en: 'A', ar: 'أ', es: 'a' }, quantity: 1, unit: 'UNIT', unitPrice: '10.00' }],
          },
        ],
        [
          'invalid_unitPrice',
          {
            documentType: 'COMMERCIAL_INVOICE',
            jurisdiction: 'FR_UE',
            issuer: { companyName: supplierA.user.companyName, address: 'Hamburg', country: 'DE' },
            recipient: { companyName: buyerA.user.companyName, address: 'Casa', country: 'MA' },
            lines: [{ sku: 'SKU-1', description: { fr: 'A', en: 'A', ar: 'أ', es: 'a' }, quantity: 1, unit: 'UNIT', unitPrice: 'NOT_A_NUMBER' }],
          },
        ],
        [
          'invalid_taxRatePct',
          {
            documentType: 'COMMERCIAL_INVOICE',
            jurisdiction: 'FR_UE',
            issuer: { companyName: supplierA.user.companyName, address: 'Hamburg', country: 'DE' },
            recipient: { companyName: buyerA.user.companyName, address: 'Casa', country: 'MA' },
            lines: [{ sku: 'SKU-1', description: { fr: 'A', en: 'A', ar: 'أ', es: 'a' }, quantity: 1, unit: 'UNIT', unitPrice: '10.00', taxRatePct: 'BAD_TAX' }],
          },
        ],
      ] as const) {
        const badDocRes = app.handleRequest({
          method: 'POST',
          path: '/api/v1/documents',
          headers: {},
          query: {},
          params: {},
          body: badBody,
          correlationId: `lot12-it2-bad-doc-${label}`,
          ipAddress: '127.0.0.1',
          user: supplierA.user,
        });
        assert.strictEqual(badDocRes.statusCode, 400, `Payload invalide (${label}) doit retourner 400 (jamais 500)`);
      }

      // 7.4 SESSION_TTL_SECONDS=60 -> JWT exp - iat === 60 and payload.ttlSeconds === undefined across all 4 auth endpoints
      const savedTtlEnv = process.env.SESSION_TTL_SECONDS;
      try {
        process.env.SESSION_TTL_SECONDS = '60';
        const ttlEmail = `ttl60.it2.${Date.now()}@alpha-trade.ma`;
        const ttlPass = 'Ttl60It2!Strong2026';
        const regTtl = app.handleRequest({
          method: 'POST',
          path: '/api/v1/auth/register',
          headers: {},
          query: {},
          params: {},
          body: {
            email: ttlEmail,
            password: ttlPass,
            companyName: 'TTL60 Test Co',
            requestedRole: 'CLIENT',
            taxId: `ICE-TTL60-${Date.now()}`,
            country: 'MA',
            termsAccepted: true,
            privacyAccepted: true,
          },
          correlationId: 'lot12-it2-ttl60-reg',
          ipAddress: '127.0.0.1',
        });
        assert.strictEqual(regTtl.statusCode, 201);
        const otpTtl = (regTtl.body.data as any).sandboxOtpCode as string;
        const verifyOtpTtl = app.handleRequest({
          method: 'POST',
          path: '/api/v1/auth/verify-otp',
          headers: {},
          query: {},
          params: {},
          body: { email: ttlEmail, code: otpTtl },
          correlationId: 'lot12-it2-ttl60-otp',
          ipAddress: '127.0.0.1',
        });
        assert.strictEqual(verifyOtpTtl.statusCode, 200);

        // (a) /api/v1/auth/login
        const loginTtlRes = app.handleRequest({
          method: 'POST',
          path: '/api/v1/auth/login',
          headers: {},
          query: {},
          params: {},
          body: { email: ttlEmail, password: ttlPass },
          correlationId: 'lot12-it2-ttl60-login',
          ipAddress: '127.0.0.1',
        });
        assert.strictEqual(loginTtlRes.statusCode, 200);
        const loginTtlData = loginTtlRes.body.data as any;
        const jwtLogin = verifyJwtAccessToken(loginTtlData.accessToken);
        assert.ok(jwtLogin, 'JWT login valide');
        assert.strictEqual(jwtLogin!.exp - jwtLogin!.iat, 60, 'login JWT exp - iat doit valoir 60');
        assert.strictEqual(jwtLogin!.ttlSeconds, undefined, 'login JWT payload.ttlSeconds doit être undefined');

        const ttlPendingUser: NonNullable<ServerRequestContext['user']> = {
          id: loginTtlData.userId,
          email: loginTtlData.email,
          role: loginTtlData.role,
          sessionId: loginTtlData.sessionId,
          companyName: loginTtlData.companyName,
          organizationId: loginTtlData.organizationId,
          mfaVerified: false,
        };

        // (b) /api/v1/auth/mfa/verify
        const setupTtl = app.handleRequest({
          method: 'POST',
          path: '/api/v1/auth/mfa/setup',
          headers: {},
          query: {},
          params: {},
          body: {},
          correlationId: 'lot12-it2-ttl60-mfa-setup',
          ipAddress: '127.0.0.1',
          user: ttlPendingUser,
        });
        assert.strictEqual(setupTtl.statusCode, 200);
        const totpTtl = computeCurrentTotpCode((setupTtl.body.data as any).secretBase32);
        const mfaVerifyTtlRes = app.handleRequest({
          method: 'POST',
          path: '/api/v1/auth/mfa/verify',
          headers: {},
          query: {},
          params: {},
          body: { code: totpTtl },
          correlationId: 'lot12-it2-ttl60-mfa-verify',
          ipAddress: '127.0.0.1',
          user: ttlPendingUser,
        });
        assert.strictEqual(mfaVerifyTtlRes.statusCode, 200);
        const jwtMfaVerify = verifyJwtAccessToken((mfaVerifyTtlRes.body.data as any).accessToken);
        assert.ok(jwtMfaVerify, 'JWT mfa/verify valide');
        assert.strictEqual(jwtMfaVerify!.exp - jwtMfaVerify!.iat, 60, 'mfa/verify JWT exp - iat doit valoir 60');
        assert.strictEqual(jwtMfaVerify!.ttlSeconds, undefined, 'mfa/verify JWT payload.ttlSeconds doit être undefined');

        // (c) /api/v1/auth/refresh
        const refreshTtlRes = app.handleRequest({
          method: 'POST',
          path: '/api/v1/auth/refresh',
          headers: {},
          query: {},
          params: {},
          body: { refreshToken: loginTtlData.refreshToken },
          correlationId: 'lot12-it2-ttl60-refresh',
          ipAddress: '127.0.0.1',
        });
        assert.strictEqual(refreshTtlRes.statusCode, 200);
        const jwtRefresh = verifyJwtAccessToken((refreshTtlRes.body.data as any).accessToken);
        assert.ok(jwtRefresh, 'JWT refresh valide');
        assert.strictEqual(jwtRefresh!.exp - jwtRefresh!.iat, 60, 'refresh JWT exp - iat doit valoir 60');
        assert.strictEqual(jwtRefresh!.ttlSeconds, undefined, 'refresh JWT payload.ttlSeconds doit être undefined');

        // (d) /api/v1/auth/mfa/verify-recovery
        const ttlAuthedUser = { ...ttlPendingUser, mfaVerified: true };
        const recCodesRes = app.handleRequest({
          method: 'POST',
          path: '/api/v1/auth/mfa/recovery-codes',
          headers: {},
          query: {},
          params: {},
          body: {},
          correlationId: 'lot12-it2-ttl60-reccodes',
          ipAddress: '127.0.0.1',
          user: ttlAuthedUser,
        });
        assert.strictEqual(recCodesRes.statusCode, 200);
        const recCode0 = ((recCodesRes.body.data as any).recoveryCodes as string[])[0];
        const verifyRecTtlRes = app.handleRequest({
          method: 'POST',
          path: '/api/v1/auth/mfa/verify-recovery',
          headers: {},
          query: {},
          params: {},
          body: { recoveryCode: recCode0 },
          correlationId: 'lot12-it2-ttl60-verify-rec',
          ipAddress: '127.0.0.1',
          user: ttlPendingUser,
        });
        assert.strictEqual(verifyRecTtlRes.statusCode, 200);
        const jwtVerifyRec = verifyJwtAccessToken((verifyRecTtlRes.body.data as any).accessToken);
        assert.ok(jwtVerifyRec, 'JWT verify-recovery valide');
        assert.strictEqual(jwtVerifyRec!.exp - jwtVerifyRec!.iat, 60, 'verify-recovery JWT exp - iat doit valoir 60');
        assert.strictEqual(jwtVerifyRec!.ttlSeconds, undefined, 'verify-recovery JWT payload.ttlSeconds doit être undefined');
      } finally {
        if (savedTtlEnv === undefined) {
          delete process.env.SESSION_TTL_SECONDS;
        } else {
          process.env.SESSION_TTL_SECONDS = savedTtlEnv;
        }
      }

      // 7.5 Direct unit checks: undefined actor.id in BillingDocumentEngine & GlobalSearchEngine, plus direct getStockOverviewService RBAC
      assert.throws(
        () => {
          BillingDocumentEngine.enforceDocumentAccess(
            { id: undefined as any, email: '', role: 'CLIENT' },
            { ...commInvoiceA, clientId: undefined, createdByUserId: undefined, organizationId: undefined, recipientOrganizationId: undefined },
            'VIEW'
          );
        },
        (err: unknown) => err instanceof BillingDocumentError && err.statusCode === 403,
        'actor.id undefined ne doit jamais matcher document.clientId undefined'
      );

      assert.throws(
        () => {
          BillingDocumentEngine.enforceDocumentAccess(
            { id: undefined as any, email: '', role: 'TRANSPORTEUR' },
            { ...delNoteUnassigned, carrierId: undefined, createdByUserId: undefined, organizationId: undefined, supplierOrganizationId: undefined, carrierOrganizationId: undefined },
            'VIEW'
          );
        },
        (err: unknown) => err instanceof BillingDocumentError && err.statusCode === 403,
        'TRANSPORTEUR avec actor.id undefined ne doit jamais accéder à un DELIVERY_NOTE sans org'
      );

      SearchAndAnalyticsCache.clear();
      const searchConvUndef = GlobalSearchEngine.executeGlobalSearch({
        query: { query: undefined as any, domains: ['MESSAGES'] },
        actor: { id: undefined as any, role: 'CLIENT' },
        snapshot: {
          products: [],
          orders: [],
          quotes: [],
          invoices: [],
          shipments: [],
          documents: [],
          tickets: [],
          conversations: [
            {
              id: 'conv-undef-guard',
              type: 'DIRECT',
              title: 'Secret Conversation',
              participantIds: [undefined as any],
              participants: [],
              unreadCountByUser: {},
              lastMessageSnippet: 'Confidential',
              updatedAt: '2026-11-25T10:00:00Z',
            } as any,
          ],
          usersDirectory: [],
        },
      });
      assert.strictEqual(searchConvUndef.items.length, 0, 'undefined actor.id ne doit jamais matcher participantIds=[undefined] ni lever TypeError sur query.query undefined');

      const directSvc = new TradeLinkDomainServices(repo);
      for (const badStockActor of [undefined, supDocActor, carrierA.user, visDocActor]) {
        assert.throws(
          () => {
            directSvc.getStockOverviewService(badStockActor);
          },
          (err: any) => err?.statusCode === 403,
          `getStockOverviewService doit refuser (403) l acteur ${badStockActor?.role ?? 'undefined'}`
        );
      }

      console.log('✓ [LOT12-07] Non-régression Challenger Iteration 2 (DELIVERY_NOTE IDOR, shipmentId, RBAC/400 /documents, JWT TTL=60s, guards unitaires) validée.');
    }
  }

  console.log('\n🎉 TOUS LES TESTS LOT 12 (MULTI-TENANT & SÉCURITÉ AUTH/MFA/30M/CSRF) ONT RÉUSSI (6/6) !');
}

runLot12Tests().catch((err) => {
  console.error('❌ ÉCHEC SUITE LOT 12:', err);
  process.exit(1);
});
