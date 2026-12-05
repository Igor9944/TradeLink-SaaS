import { TradeLinkApiApplication } from '../controllers/domain.controllers';
import { TradeLinkRepositoryStore } from '../repositories/domain.repositories';
import { TradeLinkPostgresManager } from '../database/prisma.client';
import {
  decryptAuthState,
  encryptAuthState,
} from '../../services/securityCrypto';
import { registerSingleActiveSession, ServerRequestContext } from '../middlewares/errorAndSecurity.middleware';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`[FAIL] ${message}`);
}

function createApp(): TradeLinkApiApplication {
  return new TradeLinkApiApplication(
    new TradeLinkRepositoryStore(
      {
        products: [],
        orders: [],
        kycDossiers: [],
        backups: [],
        rooms: [],
        calcHistory: [],
        auditLogs: [],
      },
      false
    )
  );
}

function makeRequest(
  app: TradeLinkApiApplication,
  params: {
    method: 'POST';
    path: string;
    body: Record<string, unknown>;
    correlationId: string;
    user?: NonNullable<ServerRequestContext['user']>;
  }
) {
  return app.handleAsyncRequest({
    ...params,
    headers: {},
    query: {},
    params: {},
    ipAddress: '127.0.0.1',
  });
}

async function run(): Promise<void> {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const previousEncryptionKey = process.env.AUTH_STATE_ENCRYPTION_KEY;

  try {
    process.env.NODE_ENV = 'test';
    delete process.env.DATABASE_URL;
    process.env.AUTH_STATE_ENCRYPTION_KEY = 'a'.repeat(64);
    await TradeLinkPostgresManager.initDatabaseConnection();

    const encrypted = encryptAuthState('auth-state-round-trip');
    assert(decryptAuthState(encrypted) === 'auth-state-round-trip', 'Encrypted auth state should round-trip');
    let tamperRejected = false;
    try {
      const tag = Buffer.from(encrypted.authTag, 'base64');
      tag[0] ^= 1;
      decryptAuthState({ ...encrypted, authTag: tag.toString('base64') });
    } catch {
      tamperRejected = true;
    }
    assert(tamperRejected, 'Tampered auth state must fail AES-GCM authentication');

    const registrationApp = createApp();
    const registration = await makeRequest(registrationApp, {
      method: 'POST',
      path: '/api/v1/auth/register',
      correlationId: 'auth-persist-register',
      body: {
        email: 'auth-persist@example.test',
        password: 'TradeLink!Persistence2026',
        companyName: 'Persistence Test Ltd',
        country: 'MA',
        requestedRole: 'CLIENT',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });
    assert(registration.statusCode === 201, 'Registration should succeed through the persistent auth handler');
    const registrationData = registration.body.data as Record<string, unknown>;
    const otp = registrationData.sandboxOtpCode;
    assert(typeof otp === 'string', 'Test-mode registration should expose its sandbox OTP');

    const engine = await TradeLinkPostgresManager.getOrInitPostgres16Engine();
    const storedRows = await engine.query<{ encryptedPayload: string }>(
      `SELECT "encryptedPayload" FROM "AuthStateSnapshot" WHERE "id" = 'global'`
    );
    assert(storedRows.rows.length === 1, 'Auth state should be stored in PostgreSQL');
    assert(
      !storedRows.rows[0].encryptedPayload.includes('auth-persist@example.test'),
      'Stored auth state must not expose account data in plaintext'
    );

    const verification = await makeRequest(createApp(), {
      method: 'POST',
      path: '/api/v1/auth/verify-otp',
      correlationId: 'auth-persist-verify',
      body: { email: 'auth-persist@example.test', code: otp },
    });
    assert(verification.statusCode === 200, 'A second app instance should restore and verify the pending account');

    const emailChangeActor: NonNullable<ServerRequestContext['user']> = {
      id: verification.body.data.userId,
      email: verification.body.data.email,
      role: verification.body.data.role,
      sessionId: 'sess-auth-state-email-change',
      companyName: verification.body.data.companyName,
      mfaVerified: true,
    };
    registerSingleActiveSession(emailChangeActor.id, emailChangeActor.sessionId, true);

    const emailChangeRequest = await makeRequest(createApp(), {
      method: 'POST',
      path: '/api/v1/auth/change-email/request',
      correlationId: 'auth-persist-email-change-request',
      user: emailChangeActor,
      body: {
        newEmail: 'auth-persist-changed@example.test',
        currentPassword: 'TradeLink!Persistence2026',
      },
    });
    assert(emailChangeRequest.statusCode === 202, 'Email change request should succeed');
    const emailChangeCode = (emailChangeRequest.body.data as Record<string, unknown>).sandboxOtpCode;
    assert(typeof emailChangeCode === 'string', 'Email change OTP should be available in test mode');

    const emailChangeVerification = await makeRequest(createApp(), {
      method: 'POST',
      path: '/api/v1/auth/change-email/verify',
      correlationId: 'auth-persist-email-change-verify',
      user: emailChangeActor,
      body: { code: emailChangeCode as string },
    });
    assert(
      emailChangeVerification.statusCode === 200,
      'Pending email and OTP should survive restoring the encrypted auth snapshot'
    );
    assert(
      (emailChangeVerification.body.data as Record<string, unknown>).email === 'auth-persist-changed@example.test',
      'Restored email change should activate the verified new address'
    );
    const newEmailLogin = await makeRequest(createApp(), {
      method: 'POST',
      path: '/api/v1/auth/login',
      correlationId: 'auth-persist-new-email-login',
      body: { email: 'auth-persist-changed@example.test', password: 'TradeLink!Persistence2026' },
    });
    assert(newEmailLogin.statusCode === 200, 'The changed email should be restorable and usable for login');

    const lockedRegistration = await makeRequest(createApp(), {
      method: 'POST',
      path: '/api/v1/auth/register',
      correlationId: 'auth-persist-lock-register',
      body: {
        email: 'auth-persist-lock@example.test',
        password: 'TradeLink!Persistence2026',
        companyName: 'OTP Lock Test Ltd',
        country: 'MA',
        requestedRole: 'CLIENT',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });
    assert(lockedRegistration.statusCode === 201, 'Second registration should succeed');
    const lockedOtp = (lockedRegistration.body.data as Record<string, unknown>).sandboxOtpCode;
    assert(typeof lockedOtp === 'string', 'Second registration should issue an OTP');
    const wrongOtp = lockedOtp === '000000' ? '000001' : '000000';

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const failedVerification = await makeRequest(createApp(), {
        method: 'POST',
        path: '/api/v1/auth/verify-otp',
        correlationId: `auth-persist-wrong-otp-${attempt}`,
        body: { email: 'auth-persist-lock@example.test', code: wrongOtp },
      });
      assert(
        failedVerification.statusCode === (attempt === 5 ? 429 : 400),
        `Failed OTP attempt ${attempt} should persist and return the expected status`
      );
    }

    const lockedAfterRestart = await makeRequest(createApp(), {
      method: 'POST',
      path: '/api/v1/auth/verify-otp',
      correlationId: 'auth-persist-otp-locked-after-reload',
      body: { email: 'auth-persist-lock@example.test', code: lockedOtp },
    });
    assert(lockedAfterRestart.statusCode === 429, 'OTP lockout must survive restoring state in another app instance');

    console.log('✅ Encrypted auth state round-trip, integrity, persistence, and failed-attempt durability passed.');
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
    if (previousEncryptionKey === undefined) delete process.env.AUTH_STATE_ENCRYPTION_KEY;
    else process.env.AUTH_STATE_ENCRYPTION_KEY = previousEncryptionKey;
  }
}

run().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
