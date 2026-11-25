import crypto from 'node:crypto';
import { expect, test } from './fixtures/test.fixture';
import {
  authedApiCall,
  fetchCsrfToken,
  formatCookieHeader,
} from './helpers/api-client';
import {
  loginUser,
  registerUser,
  registerVerifyAndLogin,
  setupAndVerifyMfa,
} from './helpers/auth-fixtures';
import {
  SQLI_VECTORS,
  XSS_VECTORS,
  uniqueCompanyName,
  uniqueEmail,
  uniqueId,
} from './helpers/test-data';

function toBase64Url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

test.describe('Tier 2 — Security & Boundary Probes: F1, F2, F3, F4, F5 & F19', () => {
  // =========================================================================
  // F1: Boundary & Navigation Safety (5)
  // =========================================================================

  test('F1.B1: unknown SPA route renders graceful 404 view without uncaught pageerror', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/non-existent-route-xyz');
    await expect(page.getByRole('heading', { name: /404 — Ressource Introuvable/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /Retour à l’accueil TradeLink/i })).toBeVisible();
    await assertCleanPage(page);
  });

  test('F1.B2: malformed XSS query params on /catalogue?q=<script> render safely without execution', async ({
    page,
    assertCleanPage,
  }) => {
    let dialogTriggered = false;
    page.on('dialog', async (dialog) => {
      dialogTriggered = true;
      await dialog.dismiss();
    });

    await page.goto('/catalogue?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
    await expect(page.locator('h1')).toBeVisible();
    expect(dialogTriggered).toBe(false);
    await assertCleanPage(page);
  });

  test('F1.B3: browser reload preserves active SPA routes (/catalogue and /about)', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/catalogue');
    await expect(page.locator('h1')).toContainText('Équipements & Produits Homologués');
    await page.reload();
    expect(page.url()).toContain('/catalogue');
    await expect(page.locator('h1')).toContainText('Équipements & Produits Homologués');

    await page.goto('/about');
    await expect(page.getByText('À Propos de TRADELINK V6.0')).toBeVisible();
    await page.reload();
    expect(page.url()).toContain('/about');
    await expect(page.getByText('À Propos de TRADELINK V6.0')).toBeVisible();

    await assertCleanPage(page);
  });

  test('F1.B4: cookie banner "Essentiels Uniquement" persists essential_only consent across reload', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    const essentialBtn = page.getByRole('button', { name: 'Essentiels Uniquement' });
    await expect(essentialBtn).toBeVisible();
    await essentialBtn.click();
    await expect(essentialBtn).toBeHidden();

    const stored = await page.evaluate(() =>
      window.localStorage.getItem('tradelink_cookie_consent')
    );
    expect(stored).toBe('essential_only');

    await page.reload();
    await expect(essentialBtn).toBeHidden();
    await assertCleanPage(page);
  });

  test('F1.B5: /catalogue/invalid-id handles missing product gracefully without uncaught errors', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/catalogue/non-existent-product-id-999');
    await expect(page.locator('h1')).toBeVisible();
    await assertCleanPage(page);
  });

  // =========================================================================
  // F2: Auth Boundary & Session Hardening (5)
  // =========================================================================

  test('F2.B1: invalid email or short password rejected with 400 on /api/v1/auth/register', async ({
    api,
  }) => {
    const csrf = await fetchCsrfToken(api);

    const badEmailRes = await api.post('/api/v1/auth/register', {
      headers: {
        Cookie: formatCookieHeader(csrf.cookies),
        'X-CSRF-Token': csrf.csrfToken,
      },
      data: {
        email: 'not-an-email',
        password: 'ValidPassword!2026',
        companyName: uniqueCompanyName('BadEmail'),
        termsAccepted: true,
        privacyAccepted: true,
      },
    });
    expect(badEmailRes.status()).toBe(400);

    const shortPwdRes = await api.post('/api/v1/auth/register', {
      headers: {
        Cookie: formatCookieHeader(csrf.cookies),
        'X-CSRF-Token': csrf.csrfToken,
      },
      data: {
        email: uniqueEmail('short-pwd'),
        password: 'short',
        companyName: uniqueCompanyName('ShortPwd'),
        termsAccepted: true,
        privacyAccepted: true,
      },
    });
    expect(shortPwdRes.status()).toBe(400);
  });

  test('F2.B2: duplicate email registration rejected with 409 EMAIL_ALREADY_REGISTERED', async ({
    api,
  }) => {
    const first = await registerUser(api, { requestedRole: 'CLIENT' });
    const csrf = await fetchCsrfToken(api);

    const dupRes = await api.post('/api/v1/auth/register', {
      headers: {
        Cookie: formatCookieHeader(csrf.cookies),
        'X-CSRF-Token': csrf.csrfToken,
      },
      data: {
        email: first.email,
        password: 'AnotherValidPassword!2026',
        companyName: uniqueCompanyName('DuplicateCorp'),
        requestedRole: 'CLIENT',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });
    expect(dupRes.status()).toBe(409);
    const body = (await dupRes.json()) as { success: boolean; error: { code: string } };
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('EMAIL_ALREADY_REGISTERED');
  });

  test('F2.B3: wrong OTP code rejected with 400 OTP_INVALID_CODE', async ({ api }) => {
    const registered = await registerUser(api, { requestedRole: 'CLIENT' });
    const wrongOtp = registered.sandboxOtpCode === '123456' ? '654321' : '123456';

    const csrf = await fetchCsrfToken(api);
    const verifyRes = await api.post('/api/v1/auth/verify-otp', {
      headers: {
        Cookie: formatCookieHeader(csrf.cookies),
        'X-CSRF-Token': csrf.csrfToken,
      },
      data: {
        email: registered.email,
        code: wrongOtp,
      },
    });
    expect(verifyRes.status()).toBe(400);
    const body = (await verifyRes.json()) as { success: boolean; error: { code: string } };
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('OTP_INVALID_CODE');
  });

  test('F2.B4: brute-force >5 failed logins triggers account lockout (429)', async ({ api }) => {
    const user = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const csrf = await fetchCsrfToken(api);

    for (let attempt = 1; attempt <= 4; attempt++) {
      const res = await api.post('/api/v1/auth/login', {
        headers: {
          Cookie: formatCookieHeader(csrf.cookies),
          'X-CSRF-Token': csrf.csrfToken,
        },
        data: {
          email: user.email,
          password: 'InvalidPasswordAttempt!999',
        },
      });
      expect(res.status()).toBe(401);
    }

    const fifthRes = await api.post('/api/v1/auth/login', {
      headers: {
        Cookie: formatCookieHeader(csrf.cookies),
        'X-CSRF-Token': csrf.csrfToken,
      },
      data: {
        email: user.email,
        password: 'InvalidPasswordAttempt!999',
      },
    });
    expect(fifthRes.status()).toBe(429);

    // Even valid password must now be blocked during lockout window
    const lockedRes = await api.post('/api/v1/auth/login', {
      headers: {
        Cookie: formatCookieHeader(csrf.cookies),
        'X-CSRF-Token': csrf.csrfToken,
      },
      data: {
        email: user.email,
        password: user.password,
      },
    });
    expect(lockedRes.status()).toBe(429);
  });

  test('F2.B5: 30-minute session TTL (Max-Age=1800) enforced and invalid token returns 401', async ({
    api,
  }) => {
    const registered = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const csrf = await fetchCsrfToken(api);
    const loginRes = await api.post('/api/v1/auth/login', {
      headers: {
        Cookie: formatCookieHeader(csrf.cookies),
        'X-CSRF-Token': csrf.csrfToken,
      },
      data: {
        email: registered.email,
        password: registered.password,
      },
    });
    expect(loginRes.status()).toBe(200);

    const sessionCookie = loginRes
      .headersArray()
      .filter((h) => h.name.toLowerCase() === 'set-cookie')
      .map((h) => h.value)
      .find((c) => c.startsWith('tradelink_session='));
    expect(sessionCookie).toBeTruthy();
    expect(sessionCookie).toMatch(/Max-Age=1800\b/i);

    const payloadPart = registered.accessToken.split('.')[1] || '';
    const decoded = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as {
      iat: number;
      exp: number;
    };
    expect(decoded.exp - decoded.iat).toBeLessThanOrEqual(1800);

    const invalidTokenRes = await api.get('/api/v1/auth/session', {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    expect(invalidTokenRes.status()).toBe(401);
  });

  // =========================================================================
  // F3: RBAC & MFA Boundaries (5)
  // =========================================================================

  test('F3.B1: public signup cannot self-assign ADMIN, COMPTABLE, or SUPPORT (403)', async ({
    api,
  }) => {
    const csrf = await fetchCsrfToken(api);

    for (const restrictedRole of ['ADMIN', 'COMPTABLE', 'SUPPORT']) {
      const res = await api.post('/api/v1/auth/register', {
        headers: {
          Cookie: formatCookieHeader(csrf.cookies),
          'X-CSRF-Token': csrf.csrfToken,
        },
        data: {
          email: uniqueEmail(`esc-${restrictedRole.toLowerCase()}`),
          password: 'EscalationAttempt!2026',
          companyName: uniqueCompanyName('EscalationCorp'),
          requestedRole: restrictedRole,
          termsAccepted: true,
          privacyAccepted: true,
        },
      });
      expect(res.status(), `Expected 403 for public signup as ${restrictedRole}`).toBe(403);
    }
  });

  test('F3.B2: Admin without MFA verified is blocked (403) on admin mutations', async ({ api }) => {
    const admin = await loginUser(api, {
      email: 'k.benali@tradelink-global.com',
      password: 'AdminTradeLink!2026',
    });
    expect(admin.mfaVerified).toBe(false);

    const kmsRes = await authedApiCall(api, admin.session, 'POST', '/api/v1/admin/kms/rotate', {
      data: { keyAlias: 'tradelink-master-kek' },
    });
    expect(kmsRes.status()).toBe(403);

    const alertsRes = await authedApiCall(
      api,
      admin.session,
      'GET',
      '/api/v1/admin/security/alerts'
    );
    expect(alertsRes.status()).toBe(403);
  });

  test('F3.B3: invalid 6-digit TOTP code rejected (401) on /api/v1/auth/mfa/verify', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT', skipMfa: true });
    const setupRes = await authedApiCall(api, client.session, 'POST', '/api/v1/auth/mfa/setup', {
      data: {},
    });
    expect(setupRes.status()).toBe(200);

    const verifyRes = await authedApiCall(api, client.session, 'POST', '/api/v1/auth/mfa/verify', {
      data: { code: '000000' },
    });
    expect(verifyRes.status()).toBe(401);
  });

  test('F3.B4: suspended user token and subsequent login are rejected (401/403)', async ({
    api,
  }) => {
    const target = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const admin = await loginUser(api, {
      email: 'k.benali@tradelink-global.com',
      password: 'AdminTradeLink!2026',
    });
    await setupAndVerifyMfa(api, admin);

    const suspendRes = await authedApiCall(
      api,
      admin.session,
      'POST',
      '/api/v1/admin/users/suspend',
      {
        data: {
          userId: target.userId,
          reason: 'Violation conformité KYC E2E',
        },
      }
    );
    expect(suspendRes.status()).toBe(200);

    const oldTokenRes = await api.get('/api/v1/orders', {
      headers: { Authorization: `Bearer ${target.accessToken}` },
    });
    expect(oldTokenRes.status()).toBe(401);

    const csrf = await fetchCsrfToken(api);
    const loginAttempt = await api.post('/api/v1/auth/login', {
      headers: {
        Cookie: formatCookieHeader(csrf.cookies),
        'X-CSRF-Token': csrf.csrfToken,
      },
      data: {
        email: target.email,
        password: target.password,
      },
    });
    expect(loginAttempt.status()).toBe(403);
  });

  test('F3.B5: VISITOR (pre-OTP) account is blocked (403) from business mutations', async ({
    api,
  }) => {
    const visitor = await registerUser(api, { requestedRole: 'CLIENT' });
    expect(visitor.role).toBe('VISITEUR');

    // Login before verifying OTP -> still VISITEUR
    const visitorSession = await loginUser(api, {
      email: visitor.email,
      password: visitor.password,
      companyName: visitor.companyName,
    });
    expect(visitorSession.role).toBe('VISITEUR');

    const createCompRes = await authedApiCall(
      api,
      visitorSession.session,
      'POST',
      '/api/v1/companies',
      {
        data: {
          legalName: 'Visitor Blocked Corp',
          actorType: 'CLIENT',
          registrationNumber: `RC-VIS-${uniqueId()}`,
          taxId: `ICE-VIS-${uniqueId()}`,
          countryCode: 'MA',
        },
      }
    );
    expect(createCompRes.status()).toBe(403);
  });

  // =========================================================================
  // F4: Multi-Tenant IDOR & Query Tamper Probes (5)
  // =========================================================================

  test('F4.B1: ?orgId=<otherOrg> query parameter tamper cannot leak or access another org', async ({
    api,
  }) => {
    const userA = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const userB = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const compBRes = await authedApiCall(api, userB.session, 'POST', '/api/v1/companies', {
      data: {
        legalName: `Target Org B ${uniqueId()}`,
        actorType: 'CLIENT',
        registrationNumber: `RC-OB-${uniqueId()}`,
        taxId: `ICE-OB-${uniqueId()}`,
        countryCode: 'MA',
      },
    });
    expect(compBRes.status()).toBe(201);
    const compBId = ((await compBRes.json()) as { data: { id: string } }).data.id;

    const listTamperRes = await authedApiCall(api, userA.session, 'GET', '/api/v1/companies', {
      params: { orgId: compBId },
    });
    expect(listTamperRes.status()).toBe(200);
    const listData = ((await listTamperRes.json()) as { data: Array<{ id: string }> }).data;
    expect(listData.some((c) => c.id === compBId)).toBe(false);

    const directTamperRes = await authedApiCall(
      api,
      userA.session,
      'GET',
      `/api/v1/companies/${compBId}`,
      { params: { orgId: compBId } }
    );
    expect(directTamperRes.status()).toBe(403);
  });

  test('F4.B2: ?userId=<otherUser> query parameter tamper cannot read or mutate another user', async ({
    api,
  }) => {
    const userA = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const userB = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const workspaceTamper = await authedApiCall(
      api,
      userA.session,
      'GET',
      `/api/v1/users/${userB.userId}/workspace`,
      { params: { userId: userB.userId } }
    );
    expect(workspaceTamper.status()).toBe(403);

    const profileTamper = await authedApiCall(
      api,
      userA.session,
      'PUT',
      `/api/v1/users/${userB.userId}/profile`,
      {
        params: { userId: userB.userId },
        data: { fullName: 'Tampered Name' },
      }
    );
    expect(profileTamper.status()).toBe(403);
  });

  test('F4.B3: cross-org read on /api/v1/orders/:id returns 403', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const clientA = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const clientB = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const prodRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `IDOR-ORD-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Pompe IDOR', en: 'Pump IDOR', ar: 'مضخة' },
        description: { fr: 'Test IDOR', en: 'IDOR test', ar: 'اختبار' },
        unitPrice: '300.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 10,
        originCountry: 'DE',
        incoterm: 'CIP',
        leadTimeDays: 3,
      },
    });
    expect(prodRes.status()).toBe(201);
    const prodId = ((await prodRes.json()) as { data: { id: string } }).data.id;

    const orderBRes = await authedApiCall(api, clientB.session, 'POST', '/api/v1/orders', {
      data: {
        shippingAddress: 'Boulevard Zerktouni, Casablanca',
        lines: [{ productId: prodId, quantity: 1 }],
      },
    });
    expect(orderBRes.status()).toBe(201);
    const orderBId = ((await orderBRes.json()) as { data: { id: string } }).data.id;

    const crossRead = await authedApiCall(
      api,
      clientA.session,
      'GET',
      `/api/v1/orders/${orderBId}`
    );
    expect(crossRead.status()).toBe(403);
  });

  test('F4.B4: cross-org read on /api/v1/invoices/:id and /api/v1/kyc/:id/history returns 403', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const clientA = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const clientB = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const prodRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `IDOR-INV-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Module Facture IDOR', en: 'Invoice IDOR', ar: 'وحدة' },
        description: { fr: 'Test', en: 'Test', ar: 'اختبار' },
        unitPrice: '400.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 10,
        originCountry: 'FR',
        incoterm: 'EXW',
        leadTimeDays: 2,
      },
    });
    expect(prodRes.status()).toBe(201);
    const prodId = ((await prodRes.json()) as { data: { id: string } }).data.id;

    const orderBRes = await authedApiCall(api, clientB.session, 'POST', '/api/v1/orders', {
      data: {
        shippingAddress: 'Tanger Free Zone Lot 14',
        lines: [{ productId: prodId, quantity: 1 }],
      },
    });
    expect(orderBRes.status()).toBe(201);
    const orderBId = ((await orderBRes.json()) as { data: { id: string } }).data.id;

    const invBRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/invoices/generate', {
      data: { orderId: orderBId },
    });
    expect(invBRes.status()).toBe(201);
    const invBId = ((await invBRes.json()) as { data: { id: string } }).data.id;

    const crossInvRead = await authedApiCall(
      api,
      clientA.session,
      'GET',
      `/api/v1/invoices/${invBId}`
    );
    expect(crossInvRead.status()).toBe(403);

    const kycBRes = await authedApiCall(api, clientB.session, 'GET', '/api/v1/kyc/status');
    expect(kycBRes.status()).toBe(200);
    const dossiersB = ((await kycBRes.json()) as { data: Array<{ dossier: { id: string } }> }).data;
    expect(dossiersB.length).toBeGreaterThan(0);

    const crossKycHistory = await authedApiCall(
      api,
      clientA.session,
      'GET',
      `/api/v1/kyc/${dossiersB[0].dossier.id}/history`
    );
    expect(crossKycHistory.status()).toBe(403);
  });

  test('F4.B5: cross-org write/update on another organization company or product returns 403', async ({
    api,
  }) => {
    const supplierA = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const supplierB = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const compBRes = await authedApiCall(api, supplierB.session, 'POST', '/api/v1/companies', {
      data: {
        legalName: `Supplier B Corp ${uniqueId()}`,
        actorType: 'FOURNISSEUR',
        registrationNumber: `RC-SB-${uniqueId()}`,
        taxId: `ICE-SB-${uniqueId()}`,
        countryCode: 'DE',
      },
    });
    expect(compBRes.status()).toBe(201);
    const compBId = ((await compBRes.json()) as { data: { id: string } }).data.id;

    const crossCompanyUpdate = await authedApiCall(
      api,
      supplierA.session,
      'PUT',
      `/api/v1/companies/${compBId}`,
      { data: { tradeName: 'Hijacked Name' } }
    );
    expect(crossCompanyUpdate.status()).toBe(403);

    const prodBRes = await authedApiCall(api, supplierB.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `CROSS-PROD-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Produit B', en: 'Product B', ar: 'منتج' },
        description: { fr: 'Produit privé', en: 'Private product', ar: 'خاص' },
        unitPrice: '500.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 10,
        originCountry: 'DE',
        incoterm: 'CIP',
        leadTimeDays: 5,
      },
    });
    expect(prodBRes.status()).toBe(201);
    const prodBId = ((await prodBRes.json()) as { data: { id: string } }).data.id;

    const crossProductUpdate = await authedApiCall(
      api,
      supplierA.session,
      'PUT',
      `/api/v1/catalog/products/${prodBId}`,
      { data: { unitPrice: '1.00' } }
    );
    expect(crossProductUpdate.status()).toBe(403);
  });

  // =========================================================================
  // F5: JWT Cryptography & Secret Exposure Hardening (5)
  // =========================================================================

  test('F5.B1: unsigned JWT (alg: none) is rejected with 401', async ({ api }) => {
    const header = toBase64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }));
    const payload = toBase64Url(
      JSON.stringify({
        sub: 'usr-admin-01',
        email: 'k.benali@tradelink-global.com',
        role: 'ADMIN',
        sessionId: 'forged-session',
        mfaVerified: true,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 1800,
      })
    );
    const unsignedJwt = `${header}.${payload}.`;

    const res = await api.get('/api/v1/users', {
      headers: { Authorization: `Bearer ${unsignedJwt}` },
    });
    expect(res.status()).toBe(401);
  });

  test('F5.B2: tampered JWT signature is rejected with 401', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const parts = client.accessToken.split('.');
    expect(parts).toHaveLength(3);

    const forgedPayload = toBase64Url(
      JSON.stringify({
        sub: client.userId,
        email: client.email,
        role: 'ADMIN',
        sessionId: client.sessionId,
        mfaVerified: true,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 1800,
      })
    );
    const forgedSig = crypto.randomBytes(32).toString('base64url');
    const tamperedJwt = `${parts[0]}.${forgedPayload}.${forgedSig}`;

    const res = await api.get('/api/v1/users', {
      headers: { Authorization: `Bearer ${tamperedJwt}` },
    });
    expect(res.status()).toBe(401);
  });

  test('F5.B3: malformed Bearer Authorization header is rejected with 401', async ({ api }) => {
    for (const badHeader of ['Bearer ', 'Bearer abc', 'Basic dXNlcjpwYXNz', 'Token 12345']) {
      const res = await api.get('/api/v1/auth/session', {
        headers: { Authorization: badHeader },
      });
      expect(res.status()).toBe(401);
    }
  });

  test('F5.B4: weak or short bearer scrape token on /metrics is rejected with 401', async ({
    api,
  }) => {
    for (const weakToken of ['short', 'dev-metrics', '123456789012345', 'changeme-metrics']) {
      const res = await api.get('/metrics', {
        headers: { Authorization: `Bearer ${weakToken}` },
      });
      expect(res.status()).toBe(401);
    }
  });

  test('F5.B5: error responses (400/401/403/404) never leak stack traces or JWT_SECRET', async ({
    api,
  }) => {
    const probes = [
      { res: await api.get('/api/v1/orders'), expectedStatus: 401 },
      { res: await api.get('/api/v1/nonexistent-endpoint-security-check'), expectedStatus: 404 },
      {
        res: await api.post('/api/v1/auth/login', { data: { email: 'bad', password: '' } }),
        expectedStatus: 400,
      },
    ];

    for (const probe of probes) {
      expect(probe.res.status()).toBe(probe.expectedStatus);
      const raw = await probe.res.text();
      expect(raw).not.toMatch(/at\s+\S+\s+\(.*\.(?:ts|js):\d+:\d+\)/);
      expect(raw).not.toContain('JWT_SECRET');
      expect(raw).not.toContain('"stack"');
    }
  });

  // =========================================================================
  // F19: CSRF, XSS, SQLi & CSP Probes (5)
  // =========================================================================

  test('F19.B1: missing X-CSRF-Token on authenticated POST /api/v1/auth/logout and /mfa/setup returns 403', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const cookieOnlyHeader = `tradelink_session=${client.session.cookies.tradelink_session || client.accessToken}`;

    const logoutNoCsrf = await api.post('/api/v1/auth/logout', {
      headers: { Cookie: cookieOnlyHeader },
      data: {},
    });
    expect(logoutNoCsrf.status()).toBe(403);
    const logoutErr = (await logoutNoCsrf.json()) as { error: { code: string } };
    expect(logoutErr.error.code).toBe('CSRF_TOKEN_INVALID');

    const mfaNoCsrf = await api.post('/api/v1/auth/mfa/setup', {
      headers: { Cookie: cookieOnlyHeader },
      data: {},
    });
    expect(mfaNoCsrf.status()).toBe(403);
    const mfaErr = (await mfaNoCsrf.json()) as { error: { code: string } };
    expect(mfaErr.error.code).toBe('CSRF_TOKEN_INVALID');
  });

  test('F19.B2: mismatched X-CSRF-Token on authenticated POST /api/v1/products returns 403', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const csrf = await fetchCsrfToken(api, supplier.session);

    const mismatchedRes = await api.post('/api/v1/products', {
      headers: {
        Cookie: formatCookieHeader(supplier.session.cookies),
        'X-CSRF-Token': `${csrf.csrfToken}-tampered`,
      },
      data: {
        sku: `CSRF-BAD-${uniqueId()}`,
        name: { fr: 'Blocked', en: 'Blocked', ar: 'محظور' },
        description: { fr: 'Blocked', en: 'Blocked', ar: 'محظور' },
        unitPrice: '100.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 5,
      },
    });
    expect(mismatchedRes.status()).toBe(403);
    const errBody = (await mismatchedRes.json()) as { error: { code: string } };
    expect(errBody.error.code).toBe('CSRF_TOKEN_INVALID');
  });

  test('F19.B3: XSS vectors in /catalogue, /register, and API payloads never execute in DOM', async ({
    api,
    page,
    assertCleanPage,
  }) => {
    let dialogFired = false;
    page.on('dialog', async (d) => {
      dialogFired = true;
      await d.dismiss();
    });

    await page.goto('/catalogue');
    const searchInput = page.locator('input[placeholder*="Rechercher"]');
    for (const vector of XSS_VECTORS) {
      await searchInput.fill(vector);
      expect(dialogFired).toBe(false);
    }

    await page.goto('/register');
    await page.locator('#reg-org').fill(XSS_VECTORS[0]);
    expect(dialogFired).toBe(false);

    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const apiRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `XSS-VEC-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: XSS_VECTORS[1], en: XSS_VECTORS[3], ar: 'اختبار' },
        description: { fr: XSS_VECTORS[2], en: 'Safe', ar: 'آمن' },
        unitPrice: '100.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 5,
        originCountry: 'FR',
        incoterm: 'EXW',
        leadTimeDays: 2,
      },
    });
    expect(apiRes.status()).toBe(201);
    const bodyText = await apiRes.text();
    expect(bodyText).not.toContain('onerror=');
    expect(bodyText).not.toContain('onload=');
    expect(bodyText).not.toContain('javascript:');

    await assertCleanPage(page);
  });

  test('F19.B4: SQLi payloads in search and login inputs never cause 500 or bypass auth', async ({
    api,
  }) => {
    const csrf = await fetchCsrfToken(api);

    for (const sqli of SQLI_VECTORS) {
      const loginRes = await api.post('/api/v1/auth/login', {
        headers: {
          Cookie: formatCookieHeader(csrf.cookies),
          'X-CSRF-Token': csrf.csrfToken,
        },
        data: {
          email: sqli,
          password: sqli,
        },
      });
      expect([400, 401]).toContain(loginRes.status());

      const searchRes = await api.get('/api/v1/catalog/products', {
        params: { search: sqli },
      });
      expect(searchRes.status()).toBe(200);
    }

    // Also test non-scalar Express 5 query param injection (?search[x]=1)
    const nestedQueryRes = await api.get('/api/v1/products?search[x]=1');
    expect(nestedQueryRes.status()).toBe(400);
  });

  test('F19.B5: security headers enforce nosniff, X-Frame-Options DENY, and referrer-policy', async ({
    api,
  }) => {
    const res = await api.get('/api/v1/health');
    expect(res.status()).toBe(200);
    const headers = res.headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['strict-transport-security']).toContain('max-age=');
  });
});
