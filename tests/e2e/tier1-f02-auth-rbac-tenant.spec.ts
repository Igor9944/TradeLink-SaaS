import { expect, test } from './fixtures/test.fixture';
import {
  ApiSession,
  authedApiCall,
  fetchCsrfToken,
  formatCookieHeader,
} from './helpers/api-client';
import {
  attachApiSessionToBrowser,
  generateTotp,
  loginUser,
  loginWithMfa,
  registerUser,
  registerVerifyAndLogin,
  setupAndVerifyMfa,
  verifyEmailOtp,
} from './helpers/auth-fixtures';
import { uniqueCompanyName, uniqueId } from './helpers/test-data';

test.describe('Tier 1 — F2 (Auth), F3 (MFA/RBAC), F4 (Multi-Tenant), F5 (Secrets) & F19 (Security)', () => {
  // =========================================================================
  // F2: Authentification, CSRF, Cookies 30m, Session, Refresh & Logout (5)
  // =========================================================================

  test('F2.1: GET /api/v1/auth/csrf-token returns token and sets tradelink_csrf cookie', async ({
    api,
  }) => {
    const res = await api.get('/api/v1/auth/csrf-token');
    expect(res.status()).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: { csrfToken: string };
    };
    expect(body.success).toBe(true);
    expect(body.data.csrfToken).toMatch(/^csrf-[a-f0-9]{64}$/);
    expect(res.headers()['x-csrf-token']).toBe(body.data.csrfToken);

    const setCookies = res
      .headersArray()
      .filter((h) => h.name.toLowerCase() === 'set-cookie')
      .map((h) => h.value);
    const csrfCookie = setCookies.find((c) => c.startsWith('tradelink_csrf='));
    expect(csrfCookie).toBeTruthy();
    expect(csrfCookie).toContain(`tradelink_csrf=${body.data.csrfToken}`);
    expect(csrfCookie).toMatch(/SameSite=Strict/i);
  });

  test('F2.2: register -> verify-otp -> login sets HttpOnly, SameSite=Strict cookie with Max-Age=1800 (30 min)', async ({
    api,
  }) => {
    const registered = await registerUser(api, { requestedRole: 'CLIENT' });
    expect(registered.role).toBe('VISITEUR');
    expect(registered.requestedRole).toBe('CLIENT');
    expect(registered.sandboxOtpCode).toMatch(/^\d{6}$/);

    const verified = await verifyEmailOtp(api, registered.email, registered.sandboxOtpCode!);
    expect(verified.emailVerified).toBe(true);
    expect(verified.role).toBe('CLIENT');

    const csrf = await fetchCsrfToken(api);
    const loginRes = await api.post('/api/v1/auth/login', {
      headers: {
        Cookie: formatCookieHeader(csrf.cookies),
        'X-CSRF-Token': csrf.csrfToken,
      },
      data: {
        email: registered.email,
        password: registered.password,
        companyName: registered.companyName,
      },
    });
    expect(loginRes.status()).toBe(200);

    const setCookies = loginRes
      .headersArray()
      .filter((h) => h.name.toLowerCase() === 'set-cookie')
      .map((h) => h.value);
    const sessionCookie = setCookies.find((c) => c.startsWith('tradelink_session='));
    expect(sessionCookie).toBeTruthy();
    expect(sessionCookie).toMatch(/HttpOnly/i);
    expect(sessionCookie).toMatch(/SameSite=Strict/i);
    expect(sessionCookie).toMatch(/Max-Age=1800\b/i);
  });

  test('F2.3: GET /api/v1/auth/session returns active authenticated user metadata', async ({
    api,
  }) => {
    const auth = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const sessionRes = await authedApiCall(api, auth.session, 'GET', '/api/v1/auth/session');
    expect(sessionRes.status()).toBe(200);

    const body = (await sessionRes.json()) as {
      success: boolean;
      data: {
        authenticated: boolean;
        user: {
          id: string;
          email: string;
          role: string;
          sessionId: string;
          companyName: string;
          mfaVerified: boolean;
        };
      };
    };

    expect(body.success).toBe(true);
    expect(body.data.authenticated).toBe(true);
    expect(body.data.user.id).toBe(auth.userId);
    expect(body.data.user.email).toBe(auth.email);
    expect(body.data.user.role).toBe('FOURNISSEUR');
    expect(body.data.user.sessionId).toBe(auth.sessionId);
    expect(body.data.user.companyName).toBe(auth.companyName);
  });

  test('F2.4: POST /api/v1/auth/refresh rotates refreshToken and rejects token replay', async ({
    api,
  }) => {
    const auth = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const firstRefreshToken = auth.refreshToken;

    const refreshRes = await authedApiCall(api, auth.session, 'POST', '/api/v1/auth/refresh', {
      data: { refreshToken: firstRefreshToken },
    });
    expect(refreshRes.status()).toBe(200);

    const refreshBody = (await refreshRes.json()) as {
      success: boolean;
      data: { accessToken: string; refreshToken: string };
    };
    expect(refreshBody.success).toBe(true);
    expect(refreshBody.data.accessToken).toBeTruthy();
    expect(refreshBody.data.refreshToken).toBeTruthy();
    expect(refreshBody.data.refreshToken).not.toBe(firstRefreshToken);

    const replayRes = await authedApiCall(api, auth.session, 'POST', '/api/v1/auth/refresh', {
      data: { refreshToken: firstRefreshToken },
    });
    expect(replayRes.status()).toBe(401);
  });

  test('F2.5: POST /api/v1/auth/logout revokes session (401 afterward) and /login & /register render cleanly', async ({
    api,
    page,
    assertCleanPage,
  }) => {
    const auth = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const logoutRes = await authedApiCall(api, auth.session, 'POST', '/api/v1/auth/logout', {
      data: {},
    });
    expect(logoutRes.status()).toBe(200);

    const afterLogoutRes = await api.get('/api/v1/auth/session', {
      headers: { Authorization: `Bearer ${auth.accessToken}` },
    });
    expect(afterLogoutRes.status()).toBe(401);

    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /Connexion Sécurisée/i })).toBeVisible();
    await expect(page.locator('#email')).toBeVisible();
    await expect(page.locator('#current-password')).toBeVisible();

    await page.goto('/register');
    await expect(page.getByRole('heading', { name: /Créer un Compte Entreprise/i })).toBeVisible();
    await expect(page.locator('#reg-email')).toBeVisible();
    await expect(page.locator('#reg-org')).toBeVisible();

    await assertCleanPage(page);
  });

  // =========================================================================
  // F3: MFA & RBAC / Permissions (5)
  // =========================================================================

  test('F3.1: POST /api/v1/auth/mfa/setup and /mfa/verify enable TOTP MFA cleanly', async ({
    api,
  }) => {
    const auth = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT', skipMfa: true });
    expect(auth.mfaVerified).toBe(false);
    const setupRes = await authedApiCall(api, auth.session, 'POST', '/api/v1/auth/mfa/setup', {
      data: {},
    });
    expect(setupRes.status()).toBe(200);

    const setupJson = (await setupRes.json()) as {
      data: { secretBase32: string; otpauthUri: string; digits: number; periodSeconds: number };
    };
    expect(setupJson.data.secretBase32.length).toBeGreaterThanOrEqual(16);
    expect(setupJson.data.otpauthUri).toContain('otpauth://totp/');
    expect(setupJson.data.digits).toBe(6);
    expect(setupJson.data.periodSeconds).toBe(30);

    const totpCode = generateTotp(setupJson.data.secretBase32);
    const verifyRes = await authedApiCall(api, auth.session, 'POST', '/api/v1/auth/mfa/verify', {
      data: { code: totpCode },
    });
    expect(verifyRes.status()).toBe(200);

    const verifyJson = (await verifyRes.json()) as {
      data: { mfaVerified: boolean; accessToken: string };
    };
    expect(verifyJson.data.mfaVerified).toBe(true);
    expect(verifyJson.data.accessToken).toBeTruthy();
  });

  test('F3.2: Admin without verified MFA receives 403 ADMIN_MFA_MANDATORY on /api/v1/users', async ({
    api,
  }) => {
    const admin = await loginUser(api, {
      email: 'k.benali@tradelink-global.com',
      password: 'AdminTradeLink!2026',
    });
    expect(admin.mfaRequired).toBe(true);
    expect(admin.mfaVerified).toBe(false);

    const usersRes = await authedApiCall(api, admin.session, 'GET', '/api/v1/users');
    expect(usersRes.status()).toBe(403);
    const errJson = (await usersRes.json()) as {
      success: boolean;
      error: { code: string };
    };
    expect(errJson.success).toBe(false);
    expect(errJson.error.code).toBe('ADMIN_MFA_MANDATORY');
  });

  test('F3.3: Admin with verified MFA receives 200 on /api/v1/users and /metrics', async ({
    api,
  }) => {
    const admin = await loginUser(api, {
      email: 'k.benali@tradelink-global.com',
      password: 'AdminTradeLink!2026',
    });
    const mfa = await setupAndVerifyMfa(api, admin);
    expect(mfa.mfaVerified).toBe(true);

    const usersRes = await authedApiCall(api, admin.session, 'GET', '/api/v1/users');
    expect(usersRes.status()).toBe(200);
    const usersJson = (await usersRes.json()) as {
      success: boolean;
      data: Array<{ userId: string; email: string; role: string }>;
    };
    expect(usersJson.success).toBe(true);
    expect(usersJson.data.length).toBeGreaterThanOrEqual(1);

    const metricsRes = await api.get('/metrics', {
      headers: { Authorization: `Bearer ${admin.accessToken}` },
    });
    expect(metricsRes.status()).toBe(200);
    expect(await metricsRes.text()).toContain('# HELP');
  });

  test('F3.4: non-admin (CLIENT) receives 403 on /api/v1/admin/* and /metrics', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const adminAlertsRes = await authedApiCall(
      api,
      client.session,
      'GET',
      '/api/v1/admin/security/alerts'
    );
    expect(adminAlertsRes.status()).toBe(403);

    const suspendRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/admin/users/suspend',
      {
        data: { email: client.email, reason: 'Unauthorized attempt' },
      }
    );
    expect(suspendRes.status()).toBe(403);

    const metricsRes = await authedApiCall(api, client.session, 'GET', '/metrics', {
      useBearer: true,
    });
    expect(metricsRes.status()).toBe(403);
  });

  test('F3.5: browser RoleGuard renders 403 RBAC / MFA guard when unauthorized', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    await attachApiSessionToBrowser(context, webBaseUrl, client);

    // Authenticated CLIENT profile accessing /admin/users and /fournisseur/stocks
    await page.goto('/admin/users');
    await expect(
      page.getByText(/403 — Accès Refusé à l'espace « Administration »|Vérification MFA TOTP Obligatoire/i)
    ).toBeVisible();

    await page.goto('/fournisseur/stocks');
    await expect(
      page.getByText(/403 — Accès Refusé à l'espace « Espace Fournisseur »/i)
    ).toBeVisible();

    await assertCleanPage(page);
  });

  // =========================================================================
  // F4: Multi-Tenant Isolation & Persistence (5)
  // =========================================================================

  test('F4.1: created users and companies belong to distinct organizationId scopes', async ({
    api,
  }) => {
    const userA = await registerVerifyAndLogin(api, {
      requestedRole: 'CLIENT',
      companyName: uniqueCompanyName('Org Alpha'),
    });
    const userB = await registerVerifyAndLogin(api, {
      requestedRole: 'CLIENT',
      companyName: uniqueCompanyName('Org Beta'),
    });

    const compARes = await authedApiCall(api, userA.session, 'POST', '/api/v1/companies', {
      data: {
        legalName: userA.companyName,
        actorType: 'CLIENT',
        registrationNumber: `RC-A-${uniqueId()}`,
        taxId: `ICE-A-${uniqueId()}`,
        countryCode: 'MA',
      },
    });
    expect(compARes.status()).toBe(201);
    const compA = ((await compARes.json()) as { data: { id: string; ownerUserId: string } }).data;

    const compBRes = await authedApiCall(api, userB.session, 'POST', '/api/v1/companies', {
      data: {
        legalName: userB.companyName,
        actorType: 'CLIENT',
        registrationNumber: `RC-B-${uniqueId()}`,
        taxId: `ICE-B-${uniqueId()}`,
        countryCode: 'FR',
      },
    });
    expect(compBRes.status()).toBe(201);
    const compB = ((await compBRes.json()) as { data: { id: string; ownerUserId: string } }).data;

    expect(compA.id).not.toBe(compB.id);
    expect(compA.ownerUserId).toBe(userA.userId);
    expect(compB.ownerUserId).toBe(userB.userId);
  });

  test('F4.2: Org A user lists Org A resources cleanly without leaking Org B companies', async ({
    api,
  }) => {
    const userA = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const userB = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const compARes = await authedApiCall(api, userA.session, 'POST', '/api/v1/companies', {
      data: {
        legalName: `Tenant A ${uniqueId()}`,
        actorType: 'CLIENT',
        registrationNumber: `RC-TA-${uniqueId()}`,
        taxId: `ICE-TA-${uniqueId()}`,
        countryCode: 'MA',
      },
    });
    expect(compARes.status()).toBe(201);
    const compA = ((await compARes.json()) as { data: { id: string } }).data;

    const compBRes = await authedApiCall(api, userB.session, 'POST', '/api/v1/companies', {
      data: {
        legalName: `Tenant B ${uniqueId()}`,
        actorType: 'CLIENT',
        registrationNumber: `RC-TB-${uniqueId()}`,
        taxId: `ICE-TB-${uniqueId()}`,
        countryCode: 'MA',
      },
    });
    expect(compBRes.status()).toBe(201);
    const compB = ((await compBRes.json()) as { data: { id: string } }).data;

    const listARes = await authedApiCall(api, userA.session, 'GET', '/api/v1/companies');
    expect(listARes.status()).toBe(200);
    const companiesA = ((await listARes.json()) as { data: Array<{ id: string }> }).data;
    const idsA = companiesA.map((c) => c.id);

    expect(idsA).toContain(compA.id);
    expect(idsA).not.toContain(compB.id);
  });

  test('F4.3: Org A user accessing Org B company, order, or document receives 403', async ({
    api,
  }) => {
    const orgAUser = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const orgBUser = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const compBRes = await authedApiCall(api, orgBUser.session, 'POST', '/api/v1/companies', {
      data: {
        legalName: `Isolated Org B ${uniqueId()}`,
        actorType: 'CLIENT',
        registrationNumber: `RC-IB-${uniqueId()}`,
        taxId: `ICE-IB-${uniqueId()}`,
        countryCode: 'MA',
      },
    });
    expect(compBRes.status()).toBe(201);
    const compB = ((await compBRes.json()) as { data: { id: string } }).data;

    // Supplier creates product and Org B places an order
    const prodRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `SKU-F4-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Pompe Hydraulique F4', en: 'Hydraulic Pump F4', ar: 'مضخة' },
        description: { fr: 'Description F4', en: 'F4 desc', ar: 'وصف' },
        unitPrice: '500.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 50,
        originCountry: 'DE',
        incoterm: 'CIP',
        leadTimeDays: 5,
      },
    });
    expect(prodRes.status()).toBe(201);
    const prod = ((await prodRes.json()) as { data: { id: string; sku: string } }).data;

    const orderBRes = await authedApiCall(api, orgBUser.session, 'POST', '/api/v1/orders', {
      data: {
        shippingAddress: '12 Port de Tanger Med, Maroc',
        lines: [{ productId: prod.id, quantity: 2 }],
      },
    });
    expect(orderBRes.status()).toBe(201);
    const orderB = ((await orderBRes.json()) as { data: { id: string } }).data;

    const docBRes = await authedApiCall(api, orgBUser.session, 'POST', '/api/v1/documents', {
      data: {
        documentType: 'QUOTE',
        jurisdiction: 'MA',
        issuer: {
          companyName: orgBUser.companyName,
          taxId: 'MA-ICE-B',
          address: 'Casablanca',
          country: 'MA',
        },
        recipient: {
          companyName: supplier.companyName,
          taxId: 'DE-SUPP',
          address: 'Hamburg',
          country: 'DE',
        },
        lines: [
          {
            sku: prod.sku,
            description: { fr: 'Pompe', en: 'Pump', ar: 'مضخة' },
            quantity: 2,
            unit: 'unité',
            unitPrice: '500.00',
          },
        ],
      },
    });
    expect(docBRes.status()).toBe(201);
    const docB = ((await docBRes.json()) as { data: { document: { id: string } } }).data.document;

    const readCompB = await authedApiCall(
      api,
      orgAUser.session,
      'GET',
      `/api/v1/companies/${compB.id}`
    );
    expect(readCompB.status()).toBe(403);

    const readOrderB = await authedApiCall(
      api,
      orgAUser.session,
      'GET',
      `/api/v1/orders/${orderB.id}`
    );
    expect(readOrderB.status()).toBe(403);

    const readDocB = await authedApiCall(
      api,
      orgAUser.session,
      'GET',
      `/api/v1/documents/${docB.id}`
    );
    expect(readDocB.status()).toBe(403);
  });

  test('F4.4: Org membership invite and accept scopes invited user to target organization', async ({
    api,
  }) => {
    const owner = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const invitee = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const compRes = await authedApiCall(api, owner.session, 'POST', '/api/v1/companies', {
      data: {
        legalName: `Invite Org ${uniqueId()}`,
        actorType: 'CLIENT',
        registrationNumber: `RC-INV-${uniqueId()}`,
        taxId: `ICE-INV-${uniqueId()}`,
        countryCode: 'MA',
      },
    });
    expect(compRes.status()).toBe(201);
    const company = ((await compRes.json()) as { data: { id: string } }).data;

    // Before accepting invite, invitee gets 403 on company
    const beforeAcceptRes = await authedApiCall(
      api,
      invitee.session,
      'GET',
      `/api/v1/companies/${company.id}`
    );
    expect(beforeAcceptRes.status()).toBe(403);

    const inviteRes = await authedApiCall(
      api,
      owner.session,
      'POST',
      `/api/v1/companies/${company.id}/invitations`,
      {
        data: {
          invitedEmail: invitee.email,
          targetInternalRole: 'COMPANY_BUYER',
        },
      }
    );
    expect(inviteRes.status()).toBe(201);
    const inviteJson = (await inviteRes.json()) as {
      data: { invitation: { id: string }; rawInvitationToken: string };
    };

    const acceptRes = await authedApiCall(
      api,
      invitee.session,
      'POST',
      `/api/v1/companies/${company.id}/invitations/${inviteJson.data.invitation.id}/accept`,
      {
        data: { token: inviteJson.data.rawInvitationToken },
      }
    );
    expect(acceptRes.status()).toBe(200);

    const afterAcceptRes = await authedApiCall(
      api,
      invitee.session,
      'GET',
      `/api/v1/companies/${company.id}`
    );
    expect(afterAcceptRes.status()).toBe(200);

    const membersRes = await authedApiCall(
      api,
      invitee.session,
      'GET',
      `/api/v1/companies/${company.id}/members`
    );
    expect(membersRes.status()).toBe(200);
    const members = ((await membersRes.json()) as { data: Array<{ email: string }> }).data;
    expect(members.some((m) => m.email === invitee.email)).toBe(true);
  });

  test('F4.5: created company persists across subsequent authenticated requests', async ({
    api,
  }) => {
    const user = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const legalName = `Persistent Corp ${uniqueId()}`;

    const createRes = await authedApiCall(api, user.session, 'POST', '/api/v1/companies', {
      data: {
        legalName,
        actorType: 'FOURNISSEUR',
        registrationNumber: `RC-PERS-${uniqueId()}`,
        taxId: `ICE-PERS-${uniqueId()}`,
        countryCode: 'DE',
      },
    });
    expect(createRes.status()).toBe(201);
    const created = ((await createRes.json()) as { data: { id: string; legalName: string } }).data;

    // Re-login with a brand new session to verify persistence beyond initial session state
    const freshLogin = await loginWithMfa(api, {
      email: user.email,
      password: user.password,
      companyName: user.companyName,
      mfaSecretBase32: user.mfaSecretBase32,
    });
    const fetchRes = await authedApiCall(
      api,
      freshLogin.session,
      'GET',
      `/api/v1/companies/${created.id}`
    );
    expect(fetchRes.status()).toBe(200);
    const fetched = ((await fetchRes.json()) as { data: { id: string; legalName: string } }).data;
    expect(fetched.id).toBe(created.id);
    expect(fetched.legalName).toBe(legalName);
  });

  // =========================================================================
  // F5: Secrets, Env & No Sensitive Leaks (5)
  // =========================================================================

  test('F5.1: /health and /api/v1/health expose zero secrets, API keys, or passwords', async ({
    api,
  }) => {
    for (const healthPath of ['/health', '/api/v1/health']) {
      const res = await api.get(healthPath);
      expect(res.status()).toBe(200);
      const rawText = await res.text();
      expect(rawText).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
      expect(rawText).not.toMatch(/sk_live_|sk_test_|GOCSPX-/);
      expect(rawText).not.toContain('JWT_SECRET');
      expect(rawText).not.toContain('GEMINI_API_KEY');
      expect(rawText).not.toContain('GOOGLE_CLIENT_SECRET');
      expect(rawText).not.toContain('passwordHash');
    }
  });

  test('F5.2: HTML and client JS responses contain no hardcoded API keys or JWT secrets', async ({
    page,
  }) => {
    const jsBodies: string[] = [];
    page.on('response', async (response) => {
      const url = response.url();
      const ct = response.headers()['content-type'] || '';
      if (response.status() === 200 && (url.endsWith('.js') || ct.includes('javascript'))) {
        try {
          jsBodies.push(await response.text());
        } catch {
          // ignore streaming/aborted responses
        }
      }
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const html = await page.content();

    const combined = [html, ...jsBodies].join('\n');
    expect(combined).not.toMatch(/AIza[0-9A-Za-z_-]{30,}/);
    expect(combined).not.toMatch(/GOCSPX-[0-9A-Za-z_-]{16,}/);
    expect(combined).not.toContain('tradelink-dev-jwt-secret');
    expect(combined).not.toContain('tradelink-secret-oauth-key');
  });

  test('F5.3: GET /api/v1/copilot/config reveals no GEMINI_API_KEY or credentials', async ({
    api,
  }) => {
    const res = await api.get('/api/v1/copilot/config');
    expect(res.status()).toBe(200);
    const raw = await res.text();
    expect(raw).not.toContain('GEMINI_API_KEY');
    expect(raw).not.toContain('apiKey');
    expect(raw).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
  });

  test('F5.4: GET /api/v1/rooms/google-meet/oauth-url reveals no GOOGLE_CLIENT_SECRET', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const res = await authedApiCall(
      api,
      supplier.session,
      'GET',
      '/api/v1/rooms/google-meet/oauth-url'
    );
    expect([200, 503]).toContain(res.status());
    const raw = await res.text();
    expect(raw).not.toContain('GOOGLE_CLIENT_SECRET');
    expect(raw).not.toContain('client_secret');
    expect(raw).not.toMatch(/GOCSPX-[0-9A-Za-z_-]+/);
  });

  test('F5.5: password hashes and MFA secrets are never returned in /auth/session or /users', async ({
    api,
  }) => {
    const admin = await loginUser(api, {
      email: 'k.benali@tradelink-global.com',
      password: 'AdminTradeLink!2026',
    });
    await setupAndVerifyMfa(api, admin);

    const sessionRes = await authedApiCall(api, admin.session, 'GET', '/api/v1/auth/session');
    expect(sessionRes.status()).toBe(200);
    const sessionRaw = await sessionRes.text();
    expect(sessionRaw).not.toContain('passwordHash');
    expect(sessionRaw).not.toContain('$argon2');
    expect(sessionRaw).not.toContain('mfaSecretBase32');

    const usersRes = await authedApiCall(api, admin.session, 'GET', '/api/v1/users');
    expect(usersRes.status()).toBe(200);
    const usersRaw = await usersRes.text();
    expect(usersRaw).not.toContain('passwordHash');
    expect(usersRaw).not.toContain('$argon2');
    expect(usersRaw).not.toContain('mfaSecretBase32');
  });

  // =========================================================================
  // F19: Sécurité Globale (401, Headers, CSRF, XSS, Audit LoginAttempts) (5)
  // =========================================================================

  test('F19.1: unauthenticated requests to protected business APIs return 401', async ({
    api,
  }) => {
    const protectedEndpoints = [
      '/api/v1/orders',
      '/api/v1/kyc/status',
      '/api/v1/documents',
      '/api/v1/messaging/conversations',
    ];

    for (const endpoint of protectedEndpoints) {
      const res = await api.get(endpoint);
      expect(res.status(), `Expected 401 on unauthenticated ${endpoint}`).toBe(401);
      const body = (await res.json()) as { success: boolean; error: { code: string } };
      expect(body.success).toBe(false);
      expect(body.error.code).toBe('AUTH_UNAUTHORIZED');
    }
  });

  test('F19.2: Helmet security headers (nosniff, frameguard / CSP) are present', async ({
    api,
  }) => {
    const healthRes = await api.get('/api/v1/health');
    expect(healthRes.status()).toBe(200);
    const healthHeaders = healthRes.headers();
    expect(healthHeaders['x-content-type-options']).toBe('nosniff');
    expect(healthHeaders['x-frame-options']).toBe('DENY');

    const auth = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const ordersRes = await authedApiCall(api, auth.session, 'GET', '/api/v1/orders');
    expect(ordersRes.status()).toBe(200);
    const ordersHeaders = ordersRes.headers();
    expect(ordersHeaders['x-content-type-options']).toBe('nosniff');
    expect(ordersHeaders['x-frame-options']).toBe('DENY');
  });

  test('F19.3: valid X-CSRF-Token allows authenticated cookie-session POST mutation', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const session: ApiSession = { cookies: { ...supplier.session.cookies } };
    await fetchCsrfToken(api, session);

    const res = await authedApiCall(api, session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `CSRF-OK-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Compresseur CSRF', en: 'Compressor CSRF', ar: 'ضاغط' },
        description: { fr: 'Test CSRF valide', en: 'Valid CSRF test', ar: 'اختبار' },
        unitPrice: '990.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 10,
        originCountry: 'DE',
        incoterm: 'EXW',
        leadTimeDays: 3,
      },
    });
    expect(res.status()).toBe(201);
  });

  test('F19.4: XSS payloads in API mutations are sanitized and stored without raw <script>', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const createRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      '/api/v1/catalog/products',
      {
        data: {
          sku: `XSS-SAFE-${uniqueId().toUpperCase()}`,
          category: 'INDUSTRIAL_EQUIPMENT',
          name: {
            fr: 'Valve <script>alert(1)</script> Industrielle',
            en: 'Valve <img src=x onerror=alert(1)> Industrial',
            ar: 'صمام',
          },
          description: {
            fr: 'Description sécurisée <script>document.cookie</script>',
            en: 'Safe description',
            ar: 'وصف',
          },
          unitPrice: '150.00',
          currency: 'EUR',
          unit: 'unité',
          stockAvailable: 25,
          originCountry: 'FR',
          incoterm: 'FOB',
          leadTimeDays: 4,
        },
      }
    );
    expect(createRes.status()).toBe(201);
    const created = ((await createRes.json()) as {
      data: { name: { fr: string; en: string }; description: { fr: string } };
    }).data;

    expect(created.name.fr).not.toContain('<script');
    expect(created.name.en).not.toContain('onerror=');
    expect(created.description.fr).not.toContain('<script');
  });

  test('F19.5: GET /api/v1/auth/login-attempts tracks successful and failed login attempts', async ({
    api,
  }) => {
    const user = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    // Trigger one failed login attempt
    const csrf = await fetchCsrfToken(api);
    const badRes = await api.post('/api/v1/auth/login', {
      headers: {
        Cookie: formatCookieHeader(csrf.cookies),
        'X-CSRF-Token': csrf.csrfToken,
      },
      data: {
        email: user.email,
        password: 'WrongPassword!12345',
      },
    });
    expect(badRes.status()).toBe(401);

    // Log back in cleanly and inspect login attempts
    const fresh = await loginWithMfa(api, {
      email: user.email,
      password: user.password,
      companyName: user.companyName,
      mfaSecretBase32: user.mfaSecretBase32,
    });
    const attemptsRes = await authedApiCall(
      api,
      fresh.session,
      'GET',
      '/api/v1/auth/login-attempts'
    );
    expect(attemptsRes.status()).toBe(200);

    const attempts = ((await attemptsRes.json()) as {
      data: Array<{ emailAttempted: string; isSuccess: boolean }>;
    }).data;
    const forUser = attempts.filter((a) => a.emailAttempted === user.email);
    expect(forUser.some((a) => a.isSuccess === false)).toBe(true);
    expect(forUser.some((a) => a.isSuccess === true)).toBe(true);
  });
});
