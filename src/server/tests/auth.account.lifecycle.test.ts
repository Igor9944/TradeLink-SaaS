// ============================================================================
// TRADELINK V6.2 — AUTH ACCOUNT LIFECYCLE TEST SUITE
// LOT 9 : Tests du cycle de vie complet des comptes
// - Gel à 3 erreurs, déblocage admin, OTP reset, email non vérifié
// ============================================================================

import { TradeLinkRepositoryStore, DatabaseStateSnapshot } from '../repositories/domain.repositories';
import { TradeLinkApiApplication } from '../controllers/domain.controllers';
import { registerSingleActiveSession } from '../middlewares/errorAndSecurity.middleware';
import { UserRoleCode } from '../../types';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`[FAIL] ${message}`);
}

function makeDb(): DatabaseStateSnapshot {
  return { products: [], orders: [], kycDossiers: [], backups: [], rooms: [], calcHistory: [], auditLogs: [] };
}

export async function runAuthAccountLifecycleTests(): Promise<void> {
  console.log('\n================================================================');
  console.log('🔐 TRADELINK V6.2 — AUTH ACCOUNT LIFECYCLE TEST SUITE');
  console.log('Gel 3 erreurs, déblocage admin, OTP reset, email non vérifié');
  console.log('================================================================\n');

  const repo = new TradeLinkRepositoryStore(makeDb());
  const app = new TradeLinkApiApplication(repo);
  let frozenUserId = '';

  // ── [AAL-00] Explicit consent required ────────────────────────────────────
  {
    const registration = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/register',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-00-consent', ipAddress: '1.2.3.4',
      body: {
        email: 'aal_no_consent@example.com', password: 'TradeLink!Test2026',
        companyName: 'No Consent Corp', country: 'MA', requestedRole: 'CLIENT',
      },
    });
    assert(registration.statusCode === 400, `Missing consent should return 400, got ${registration.statusCode}`);
    assert(
      (registration.body.error as Record<string, unknown>)?.code === 'TERMS_ACCEPTANCE_REQUIRED',
      'Missing consent should be rejected explicitly'
    );
    console.log('  ✅ [AAL-00] Registration cannot proceed without explicit consent.');
  }

  // ── [AAL-00b] Public auth config only exposes configured contact ──────────
  {
    const previousEmail = process.env.ADMIN_CONTACT_EMAIL;
    let configured: ReturnType<TradeLinkApiApplication['handleRequest']>;
    try {
      process.env.ADMIN_CONTACT_EMAIL = 'admin@example.test';
      configured = app.handleRequest({
        method: 'GET', path: '/api/v1/auth/public-config',
        headers: {}, query: {}, params: {}, body: {},
        correlationId: 'aal-00b-config', ipAddress: '1.2.3.4',
      });
    } finally {
      if (previousEmail === undefined) delete process.env.ADMIN_CONTACT_EMAIL;
      else process.env.ADMIN_CONTACT_EMAIL = previousEmail;
    }
    assert(
      (configured.body.data as Record<string, unknown>)?.adminContactEmail === 'admin@example.test',
      'Public auth config should return the configured administrator contact'
    );
    console.log('  ✅ [AAL-00b] Public auth config returns the configured admin contact.');
  }

  // ── [AAL-00c] Production registration fails closed without SMTP ───────────
  {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousSmtpHost = process.env.SMTP_HOST;
    let response: ReturnType<TradeLinkApiApplication['handleRequest']>;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.SMTP_HOST;
      response = app.handleRequest({
        method: 'POST', path: '/api/v1/auth/register',
        headers: {}, query: {}, params: {},
        correlationId: 'aal-00c-smtp', ipAddress: '1.2.3.4',
        body: {
          email: 'aal_smtp_test@example.com', password: 'TradeLink!Test2026',
          companyName: 'SMTP Test Corp', country: 'MA', requestedRole: 'CLIENT',
          termsAccepted: true, privacyAccepted: true,
        },
      });
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      if (previousSmtpHost === undefined) delete process.env.SMTP_HOST;
      else process.env.SMTP_HOST = previousSmtpHost;
    }
    assert(response.statusCode === 503, `Production without SMTP should return 503, got ${response.statusCode}`);
    assert(
      (response.body.error as Record<string, unknown>)?.code === 'AUTH_EMAIL_DELIVERY_UNAVAILABLE',
      'Production without SMTP should return an explicit email delivery error'
    );
    console.log('  ✅ [AAL-00c] Production registration fails closed when SMTP is unavailable.');
  }

  // ── [AAL-01] Registration + account pending email verification ────────────
  console.log('🔹 [AAL-01] Registration creates account with PENDING_OTP status...');
  {
    const reg = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/register',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-01-reg', ipAddress: '1.2.3.4',
      body: {
        email: 'aal_test@example.com', password: 'TradeLink!Test2026',
        companyName: 'AAL Corp', taxId: 'ICE-TEST-01', country: 'MA',
        phone: '+212600000001', requestedRole: 'CLIENT',
        termsAccepted: true, privacyAccepted: true,
      },
    });
    assert(reg.statusCode === 201, `Registration should return 201, got ${reg.statusCode}`);
    const data = reg.body.data as Record<string, unknown>;
    assert(data.kycStatus === 'PENDING_OTP', 'New account should have kycStatus=PENDING_OTP');
    assert(data.otpIssued === true, 'OTP should have been issued');
    assert(
      data.termsVersion === (process.env.TERMS_VERSION?.trim() || 'v1') &&
      data.privacyVersion === (process.env.PRIVACY_VERSION?.trim() || 'v1'),
      'The server should record the active consent document versions'
    );
    console.log('  ✅ [AAL-01] Registration creates account pending email verification.');
  }

  // ── [AAL-02] Login blocked if email not verified ──────────────────────────
  console.log('🔹 [AAL-02] Login blocked when email not verified...');
  {
    const login = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-02-login', ipAddress: '1.2.3.4',
      body: { email: 'aal_test@example.com', password: 'TradeLink!Test2026' },
    });
    assert(login.statusCode === 403, `Login should be blocked (403), got ${login.statusCode}`);
    assert(
      (login.body.error as Record<string, unknown>)?.code === 'AUTH_EMAIL_NOT_VERIFIED',
      `Expected AUTH_EMAIL_NOT_VERIFIED, got ${(login.body.error as Record<string, unknown>)?.code}`
    );
    console.log('  ✅ [AAL-02] Login correctly blocked for unverified email.');
  }

  // ── [AAL-03] OTP verification activates account ───────────────────────────
  console.log('🔹 [AAL-03] OTP verification activates the account...');
  {
    // Get OTP from sandbox (only available in non-prod)
    const regAgain = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/register',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-03-reg', ipAddress: '1.2.3.4',
      body: {
        email: 'aal_otp_test@example.com', password: 'TradeLink!Test2026',
        companyName: 'OTP Test Corp', taxId: 'ICE-OTP-01', country: 'MA',
        phone: '+212600000002', requestedRole: 'CLIENT',
        termsAccepted: true, privacyAccepted: true,
      },
    });
    const sandboxOtp = (regAgain.body.data as Record<string, unknown>)?.sandboxOtpCode as string;
    assert(Boolean(sandboxOtp), 'Sandbox OTP should be present in non-prod');
    assert(/^\d{6}$/.test(sandboxOtp), `OTP should be 6 digits, got: ${sandboxOtp}`);

    // Wrong code first
    const wrongOtp = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/verify-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-03-wrong', ipAddress: '1.2.3.4',
      body: { email: 'aal_otp_test@example.com', code: '000000' },
    });
    assert(wrongOtp.statusCode === 400, `Wrong OTP should return 400, got ${wrongOtp.statusCode}`);

    // Correct code
    const verified = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/verify-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-03-verify', ipAddress: '1.2.3.4',
      body: { email: 'aal_otp_test@example.com', code: sandboxOtp },
    });
    assert(verified.statusCode === 200, `OTP verification should return 200, got ${verified.statusCode}`);
    const vData = verified.body.data as Record<string, unknown>;
    assert(vData.emailVerified === true, 'emailVerified should be true after OTP verification');
    console.log('  ✅ [AAL-03] OTP verification activates account correctly.');
  }

  // ── [AAL-04] 3 failed attempts → account frozen ───────────────────────────
  console.log('🔹 [AAL-04] 3 failed login attempts freeze the account permanently...');
  {
    // Register and verify a fresh account
    const reg = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/register',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-04-reg', ipAddress: '1.2.3.4',
      body: {
        email: 'aal_freeze@example.com', password: 'FreezeMe!2026',
        companyName: 'Freeze Corp', taxId: 'ICE-FRZ-01', country: 'MA',
        phone: '+212600000003', requestedRole: 'CLIENT',
        termsAccepted: true, privacyAccepted: true,
      },
    });
    const otp = (reg.body.data as Record<string, unknown>)?.sandboxOtpCode as string;
    frozenUserId = (reg.body.data as Record<string, unknown>)?.userId as string;
    app.handleRequest({
      method: 'POST', path: '/api/v1/auth/verify-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-04-verify', ipAddress: '1.2.3.4',
      body: { email: 'aal_freeze@example.com', code: otp },
    });
    const trustedLogin = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-04-trusted-login', ipAddress: '1.2.3.4',
      body: { email: 'aal_freeze@example.com', password: 'FreezeMe!2026' },
    });
    assert(trustedLogin.statusCode === 200, `Initial trusted login should return 200, got ${trustedLogin.statusCode}`);

    // 2 wrong passwords → 401 each
    for (let i = 1; i <= 2; i++) {
      const badLogin = app.handleRequest({
        method: 'POST', path: '/api/v1/auth/login',
        headers: {}, query: {}, params: {},
        correlationId: `aal-04-bad-${i}`, ipAddress: '1.2.3.4',
        body: { email: 'aal_freeze@example.com', password: `WrongPwd${i}!` },
      });
      assert(badLogin.statusCode === 401, `Attempt ${i} should be 401, got ${badLogin.statusCode}`);
      const remaining = (badLogin.body.error as Record<string, unknown>)?.message as string;
      assert(remaining.includes(`${3 - i} tentative`), `Message should show remaining attempts`);
    }

    // 3rd wrong password → account frozen (403)
    const thirdBad = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-04-bad-3', ipAddress: '1.2.3.4',
      body: { email: 'aal_freeze@example.com', password: 'WrongPwd3!' },
    });
    assert(thirdBad.statusCode === 403, `3rd attempt should freeze (403), got ${thirdBad.statusCode}`);
    assert(
      (thirdBad.body.error as Record<string, unknown>)?.code === 'AUTH_ACCOUNT_FROZEN',
      `Expected AUTH_ACCOUNT_FROZEN, got ${(thirdBad.body.error as Record<string, unknown>)?.code}`
    );

    // Correct password on frozen account → still 403
    const correctOnFrozen = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-04-correct-frozen', ipAddress: '1.2.3.4',
      body: { email: 'aal_freeze@example.com', password: 'FreezeMe!2026' },
    });
    assert(correctOnFrozen.statusCode === 403, `Correct pwd on frozen account should be 403, got ${correctOnFrozen.statusCode}`);
    assert(
      (correctOnFrozen.body.error as Record<string, unknown>)?.code === 'AUTH_ACCOUNT_FROZEN',
      'Frozen account should block even with correct password'
    );

    console.log('  ✅ [AAL-04] Account frozen after 3 failed attempts, correct password also blocked.');
  }

  // ── [AAL-05] Admin can list and unfreeze frozen accounts ─────────────────
  console.log('🔹 [AAL-05] Admin can list frozen accounts and unfreeze them...');
  {
    const adminUser = { id: 'usr-admin-01', email: 'admin.super@tradelink-saas.com', role: 'ADMIN' as UserRoleCode, sessionId: 'sess-admin-aal', companyName: 'TradeLink' };
    registerSingleActiveSession(adminUser.id, adminUser.sessionId);

    // List frozen accounts
    const listFrozen = app.handleRequest({
      method: 'GET', path: '/api/v1/admin/accounts/frozen',
      headers: {}, query: {}, params: {}, body: {},
      correlationId: 'aal-05-list', ipAddress: '1.2.3.4',
      user: adminUser,
    });
    assert(listFrozen.statusCode === 200, `List frozen should return 200, got ${listFrozen.statusCode}`);
    const frozenData = listFrozen.body.data as Record<string, unknown>;
    assert(Array.isArray(frozenData.frozenAccounts), 'frozenAccounts should be an array');
    assert((frozenData.count as number) >= 1, `Should have at least 1 frozen account, got ${frozenData.count}`);

    // Non-admin cannot list frozen accounts
    const clientUser = { id: 'usr-client-aal', email: 'client@example.com', role: 'CLIENT' as UserRoleCode, sessionId: 'sess-client-aal', companyName: 'Client' };
    registerSingleActiveSession(clientUser.id, clientUser.sessionId);
    const clientList = app.handleRequest({
      method: 'GET', path: '/api/v1/admin/accounts/frozen',
      headers: {}, query: {}, params: {}, body: {},
      correlationId: 'aal-05-client', ipAddress: '1.2.3.4',
      user: clientUser,
    });
    assert(clientList.statusCode === 403, `Non-admin should get 403, got ${clientList.statusCode}`);

    const clientUnfreeze = app.handleRequest({
      method: 'POST', path: '/api/v1/admin/accounts/unfreeze',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-05-client-unfreeze', ipAddress: '1.2.3.4',
      user: clientUser,
      body: { email: 'aal_freeze@example.com', reason: 'Tentative non autorisée.' },
    });
    assert(
      clientUnfreeze.statusCode === 403 &&
      clientUnfreeze.body.error?.code === 'FORBIDDEN_ACCOUNT_UNLOCK_PERMISSION',
      'A member without the dedicated account-unlock permission must be denied'
    );

    const invalidUnfreezeReason = app.handleRequest({
      method: 'POST', path: '/api/v1/admin/accounts/unfreeze',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-05-invalid-reason', ipAddress: '1.2.3.4',
      user: adminUser,
      body: { email: 'aal_freeze@example.com', reason: { note: 'not a string' } },
    });
    assert(
      invalidUnfreezeReason.statusCode === 400 &&
      invalidUnfreezeReason.body.error?.code === 'VALIDATION_UNFREEZE_FIELDS',
      'A non-string unlock reason must be rejected'
    );

    // Admin unfreezes the account
    const unfreeze = app.handleRequest({
      method: 'POST', path: '/api/v1/admin/accounts/unfreeze',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-05-unfreeze', ipAddress: '1.2.3.4',
      user: adminUser,
      body: { email: 'aal_freeze@example.com', reason: 'Identité vérifiée par téléphone. Gel accidentel confirmé.' },
    });
    assert(unfreeze.statusCode === 200, `Unfreeze should return 200, got ${unfreeze.statusCode}`);
    const unfreezeData = unfreeze.body.data as Record<string, unknown>;
    assert(unfreezeData.isFrozen === false, 'Account should no longer be frozen');

    // Audit log should record the unfreeze action
    const logs = repo.listAuditLogs().filter((l) => l.action === 'AUTH_ACCOUNT_UNFROZEN_BY_ADMIN');
    assert(logs.length >= 1, 'Audit log AUTH_ACCOUNT_UNFROZEN_BY_ADMIN should be recorded');
    const unlockNotification = repo.listNotifications({ userId: frozenUserId }).find(
      (notification) => notification.title === 'Votre compte TradeLink a été débloqué'
    );
    assert(Boolean(unlockNotification), 'The account owner should receive an in-app unlock notification');

    // After unfreeze, correct password should work
    const loginAfterUnfreeze = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-05-login-after', ipAddress: '1.2.3.4',
      body: { email: 'aal_freeze@example.com', password: 'FreezeMe!2026' },
    });
    assert(loginAfterUnfreeze.statusCode === 200, `Login after unfreeze should succeed (200), got ${loginAfterUnfreeze.statusCode}`);

    console.log('  ✅ [AAL-05] Admin successfully listed and unfroze the account; login restored.');
  }

  // ── [AAL-06] Password reset via OTP flow ─────────────────────────────────
  console.log('🔹 [AAL-06] Password reset via OTP flow...');
  {
    // Register and verify a fresh account
    const reg = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/register',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-06-reg', ipAddress: '1.2.3.4',
      body: {
        email: 'aal_reset@example.com', password: 'OriginalPwd!2026',
        companyName: 'Reset Corp', taxId: 'ICE-RST-01', country: 'MA',
        phone: '+212600000004', requestedRole: 'CLIENT',
        termsAccepted: true, privacyAccepted: true,
      },
    });
    const resetDossier = repo
      .getSnapshot()
      .kycDossiers.find((dossier) => dossier.companyName === 'Reset Corp');
    assert(
      resetDossier !== undefined &&
        Boolean(resetDossier.organizationId) &&
        resetDossier.organizationId === `org-${resetDossier.userId}`,
      'The KYC dossier should be linked to the organization created during registration'
    );
    const otp = (reg.body.data as Record<string, unknown>)?.sandboxOtpCode as string;
    app.handleRequest({
      method: 'POST', path: '/api/v1/auth/verify-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-06-verify', ipAddress: '1.2.3.4',
      body: { email: 'aal_reset@example.com', code: otp },
    });

    // Request password reset OTP
    const resetReq = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/forgot-password-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-06-forgot', ipAddress: '1.2.3.4',
      body: { email: 'aal_reset@example.com' },
    });
    assert(resetReq.statusCode === 200, `Forgot password OTP should return 200, got ${resetReq.statusCode}`);
    assert((resetReq.body.data as Record<string, unknown>)?.accepted === true, 'Response should confirm accepted');
    const resetOtp = (resetReq.body.data as Record<string, unknown>)?.sandboxOtpCode as string;
    assert(Boolean(resetOtp), 'Sandbox reset OTP should be present');

    // Wrong OTP → 400
    const wrongReset = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/verify-reset-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-06-wrong-otp', ipAddress: '1.2.3.4',
      body: { email: 'aal_reset@example.com', code: '000000' },
    });
    assert(wrongReset.statusCode === 400, `Wrong reset OTP should return 400, got ${wrongReset.statusCode}`);

    // Correct OTP → get reset token
    const verifiedReset = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/verify-reset-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-06-verify-otp', ipAddress: '1.2.3.4',
      body: { email: 'aal_reset@example.com', code: resetOtp },
    });
    assert(verifiedReset.statusCode === 200, `Correct reset OTP should return 200, got ${verifiedReset.statusCode}`);
    const resetToken = (verifiedReset.body.data as Record<string, unknown>)?.resetToken as string;
    assert(Boolean(resetToken), 'Reset token should be returned after OTP verification');

    // Set new password
    const newPassword = 'NewSecureP@ssw0rd2026';
    const resetPwd = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/reset-password',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-06-reset', ipAddress: '1.2.3.4',
      body: { token: resetToken, newPassword },
    });
    assert(resetPwd.statusCode === 200, `Password reset should return 200, got ${resetPwd.statusCode}`);

    // Login with new password succeeds
    const loginNew = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-06-login-new', ipAddress: '1.2.3.4',
      body: { email: 'aal_reset@example.com', password: newPassword },
    });
    assert(loginNew.statusCode === 200, `Login with new password should succeed (200), got ${loginNew.statusCode}`);

    // Login with old password fails
    const loginOld = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-06-login-old', ipAddress: '1.2.3.4',
      body: { email: 'aal_reset@example.com', password: 'OriginalPwd!2026' },
    });
    assert(loginOld.statusCode === 401, `Login with old password should fail (401), got ${loginOld.statusCode}`);

    // Replay of reset token → 400
    const replayReset = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/reset-password',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-06-replay', ipAddress: '1.2.3.4',
      body: { token: resetToken, newPassword: 'AnotherPwd!2026' },
    });
    assert(replayReset.statusCode === 400, `Replay of reset token should return 400, got ${replayReset.statusCode}`);

    console.log('  ✅ [AAL-06] Password reset OTP flow: request → verify → reset → login with new password.');
  }

  // ── [AAL-07] Reset password does NOT unfreeze frozen account ─────────────
  console.log('🔹 [AAL-07] Password reset does not automatically unfreeze a frozen account...');
  {
    // Register and verify
    const reg = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/register',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-07-reg', ipAddress: '1.2.3.4',
      body: {
        email: 'aal_rule9@example.com', password: 'Rule9Pwd!2026',
        companyName: 'Rule 9 Corp', taxId: 'ICE-R9-01', country: 'MA',
        phone: '+212600000005', requestedRole: 'CLIENT',
        termsAccepted: true, privacyAccepted: true,
      },
    });
    const otp = (reg.body.data as Record<string, unknown>)?.sandboxOtpCode as string;
    app.handleRequest({
      method: 'POST', path: '/api/v1/auth/verify-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-07-verify', ipAddress: '1.2.3.4',
      body: { email: 'aal_rule9@example.com', code: otp },
    });
    const trustedLogin = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-07-trusted-login', ipAddress: '1.2.3.4',
      body: { email: 'aal_rule9@example.com', password: 'Rule9Pwd!2026' },
    });
    assert(trustedLogin.statusCode === 200, `Initial trusted login should return 200, got ${trustedLogin.statusCode}`);

    // Freeze the account with 3 wrong passwords
    for (let i = 1; i <= 3; i++) {
      app.handleRequest({
        method: 'POST', path: '/api/v1/auth/login',
        headers: {}, query: {}, params: {},
        correlationId: `aal-07-bad-${i}`, ipAddress: '1.2.3.4',
        body: { email: 'aal_rule9@example.com', password: `Bad${i}!` },
      });
    }

    // Request and verify reset OTP
    const resetReq = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/forgot-password-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-07-forgot', ipAddress: '1.2.3.4',
      body: { email: 'aal_rule9@example.com' },
    });
    const resetOtp = (resetReq.body.data as Record<string, unknown>)?.sandboxOtpCode as string;
    const verifiedReset = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/verify-reset-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-07-verify-otp', ipAddress: '1.2.3.4',
      body: { email: 'aal_rule9@example.com', code: resetOtp },
    });
    const resetToken = (verifiedReset.body.data as Record<string, unknown>)?.resetToken as string;

    // Reset password succeeds
    const resetPwd = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/reset-password',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-07-reset', ipAddress: '1.2.3.4',
      body: { token: resetToken, newPassword: 'NewRule9Pwd!2026' },
    });
    assert(resetPwd.statusCode === 200, `Password reset should succeed (200), got ${resetPwd.statusCode}`);

    // But login with new password is STILL blocked (account still frozen)
    const loginAfterReset = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-07-login-after', ipAddress: '1.2.3.4',
      body: { email: 'aal_rule9@example.com', password: 'NewRule9Pwd!2026' },
    });
    assert(
      loginAfterReset.statusCode === 403 &&
      (loginAfterReset.body.error as Record<string, unknown>)?.code === 'AUTH_ACCOUNT_FROZEN',
      `Login with new password on frozen account should still return AUTH_ACCOUNT_FROZEN (403), got ${loginAfterReset.statusCode} / ${(loginAfterReset.body.error as Record<string, unknown>)?.code}`
    );

    console.log('  ✅ [AAL-07] Rule 9 confirmed: password reset does NOT unfreeze the account.');
  }

  // ── [AAL-08] Resend OTP for registration ─────────────────────────────────
  console.log('🔹 [AAL-08] Resend OTP for registration...');
  {
    app.handleRequest({
      method: 'POST', path: '/api/v1/auth/register',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-08-reg', ipAddress: '1.2.3.4',
      body: {
        email: 'aal_resend@example.com', password: 'ResendPwd!2026',
        companyName: 'Resend Corp', taxId: 'ICE-RS-01', country: 'MA',
        phone: '+212600000006', requestedRole: 'CLIENT',
        termsAccepted: true, privacyAccepted: true,
      },
    });

    const resend = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/resend-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-08-resend', ipAddress: '1.2.3.4',
      body: { email: 'aal_resend@example.com', purpose: 'REGISTRATION_VERIFICATION' },
    });
    assert(resend.statusCode === 200, `Resend OTP should return 200, got ${resend.statusCode}`);
    const newOtp = (resend.body.data as Record<string, unknown>)?.sandboxOtpCode as string;
    assert(/^\d{6}$/.test(newOtp || ''), `Resent OTP should be 6 digits, got: ${newOtp}`);

    const invalidPurpose = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/resend-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-08-invalid-purpose', ipAddress: '1.2.3.4',
      body: { email: 'aal_resend@example.com', purpose: 'LOGIN_VERIFICATION' },
    });
    assert(
      invalidPurpose.statusCode === 400 &&
      (invalidPurpose.body.error as Record<string, unknown>)?.code === 'VALIDATION_RESEND_OTP',
      'Resend OTP must reject purposes that are not enabled for this endpoint'
    );

    // Can verify with new OTP
    const verified = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/verify-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-08-verify', ipAddress: '1.2.3.4',
      body: { email: 'aal_resend@example.com', code: newOtp },
    });
    assert(verified.statusCode === 200, `Verification with resent OTP should succeed, got ${verified.statusCode}`);

    console.log('  ✅ [AAL-08] OTP resend works and new code can verify the account.');
  }

  // ── [AAL-09] Anti-enumeration: unknown email returns generic response ──────
  console.log('🔹 [AAL-09] Anti-enumeration: forgot password returns same response for unknown email...');
  {
    const unknownEmail = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/forgot-password-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-09-unknown', ipAddress: '1.2.3.4',
      body: { email: 'doesnotexist@nowhere.com' },
    });
    assert(unknownEmail.statusCode === 200, `Unknown email should return 200 (anti-enum), got ${unknownEmail.statusCode}`);
    assert((unknownEmail.body.data as Record<string, unknown>)?.accepted === true, 'Response should always be accepted=true');
    // No sandboxOtpCode for unknown email
    assert(
      !(unknownEmail.body.data as Record<string, unknown>)?.sandboxOtpCode,
      'No sandbox OTP for unknown email (anti-enumeration)'
    );
    console.log('  ✅ [AAL-09] Anti-enumeration: identical response for unknown email.');
  }

  // ── [AAL-10] Unknown sources cannot freeze an account ───────────────────
  console.log('🔹 [AAL-10] Unknown sources are throttled without freezing the account...');
  {
    const registration = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/register',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-10-register', ipAddress: '1.2.3.4',
      body: {
        email: 'aal_source_lock@example.com', password: 'SourceLock!2026',
        companyName: 'Source Lock Corp', country: 'MA', requestedRole: 'CLIENT',
        termsAccepted: true, privacyAccepted: true,
      },
    });
    const otp = (registration.body.data as Record<string, unknown>)?.sandboxOtpCode as string;
    app.handleRequest({
      method: 'POST', path: '/api/v1/auth/verify-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-10-verify', ipAddress: '1.2.3.4',
      body: { email: 'aal_source_lock@example.com', code: otp },
    });

    const first = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-10-bad-1', ipAddress: '203.0.113.90',
      body: { email: 'aal_source_lock@example.com', password: 'WrongSource1!' },
    });
    const second = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-10-bad-2', ipAddress: '203.0.113.90',
      body: { email: 'aal_source_lock@example.com', password: 'WrongSource2!' },
    });
    const third = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-10-bad-3', ipAddress: '203.0.113.90',
      body: { email: 'aal_source_lock@example.com', password: 'WrongSource3!' },
    });
    const retryFromThrottledSource = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-10-throttled-retry', ipAddress: '203.0.113.90',
      body: { email: 'aal_source_lock@example.com', password: 'SourceLock!2026' },
    });
    const loginFromAnotherSource = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-10-other-source', ipAddress: '198.51.100.90',
      body: { email: 'aal_source_lock@example.com', password: 'SourceLock!2026' },
    });

    assert(first.statusCode === 401 && second.statusCode === 401, 'First two unknown-source failures should remain ordinary credential errors');
    assert(
      third.statusCode === 429 &&
      (third.body.error as Record<string, unknown>)?.code === 'AUTH_SOURCE_RATE_LIMITED',
      'Third unknown-source failure should throttle only that source'
    );
    assert(
      retryFromThrottledSource.statusCode === 429,
      'The throttled source should be denied even with the correct password during the lockout window'
    );
    assert(
      loginFromAnotherSource.statusCode === 200,
      'An unknown source must not freeze the account or block a valid login from another source'
    );
    console.log('  ✅ [AAL-10] Unverified source is throttled without freezing the account.');
  }

  // ── [AAL-11] Authenticated password change ───────────────────────────────
  console.log('🔹 [AAL-11] Authenticated password change verifies the current password...');
  {
    const registration = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/register',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-11-register', ipAddress: '1.2.3.4',
      body: {
        email: 'aal_password_change@example.com', password: 'CurrentPassword!2026',
        companyName: 'Password Change Corp', country: 'MA', requestedRole: 'CLIENT',
        termsAccepted: true, privacyAccepted: true,
      },
    });
    const registrationData = registration.body.data as Record<string, unknown>;
    const userId = registrationData.userId as string;
    const otp = registrationData.sandboxOtpCode as string;
    app.handleRequest({
      method: 'POST', path: '/api/v1/auth/verify-otp',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-11-verify', ipAddress: '1.2.3.4',
      body: { email: 'aal_password_change@example.com', code: otp },
    });
    const login = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-11-login', ipAddress: '1.2.3.4',
      body: { email: 'aal_password_change@example.com', password: 'CurrentPassword!2026' },
    });
    assert(login.statusCode === 200, 'A verified user should be able to establish a session before changing password');
    const sessionId = (login.body.data as Record<string, unknown>).sessionId as string;
    const user = {
      id: userId,
      email: 'aal_password_change@example.com',
      role: 'VISITEUR' as UserRoleCode,
      sessionId,
      companyName: 'Password Change Corp',
    };

    const invalidCurrentPassword = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/change-password',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-11-wrong-current', ipAddress: '1.2.3.4',
      user,
      body: { currentPassword: 'IncorrectPassword!2026', newPassword: 'NewPasswordSecure!2026' },
    });
    assert(
      invalidCurrentPassword.statusCode === 401 &&
      invalidCurrentPassword.body.error?.code === 'AUTH_INVALID_CURRENT_PASSWORD',
      'Incorrect current password should be rejected'
    );

    const changed = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/change-password',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-11-change', ipAddress: '1.2.3.4',
      user,
      body: { currentPassword: 'CurrentPassword!2026', newPassword: 'NewPasswordSecure!2026' },
    });
    assert(changed.statusCode === 200, `Password change should return 200, got ${changed.statusCode}`);

    const oldPasswordLogin = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-11-old-password-login', ipAddress: '1.2.3.4',
      body: { email: 'aal_password_change@example.com', password: 'CurrentPassword!2026' },
    });
    const newPasswordLogin = app.handleRequest({
      method: 'POST', path: '/api/v1/auth/login',
      headers: {}, query: {}, params: {},
      correlationId: 'aal-11-new-password-login', ipAddress: '1.2.3.4',
      body: { email: 'aal_password_change@example.com', password: 'NewPasswordSecure!2026' },
    });
    assert(oldPasswordLogin.statusCode === 401, 'The previous password must stop authenticating after change');
    assert(newPasswordLogin.statusCode === 200, 'The new password must authenticate after change');
    assert(
      repo.listAuditLogs().some((log) => log.action === 'AUTH_PASSWORD_CHANGED' && log.targetId === userId),
      'Password changes should be recorded without including password values'
    );
    console.log('  ✅ [AAL-11] Current password verified, password changed, and audit event recorded.');
  }

  console.log('\n================================================================');
  console.log('🎉 ALL AUTH ACCOUNT LIFECYCLE TESTS PASSED (11/11)!');
  console.log('================================================================\n');
}

// Auto-run when executed directly (CJS bundle via run-test.cjs)
if (typeof __filename !== 'undefined' && typeof require !== 'undefined' && require.main === module) {
  runAuthAccountLifecycleTests()
    .then(() => process.exit(0))
    .catch((err) => { console.error('❌ Test suite failed:', err); process.exit(1); });
}
