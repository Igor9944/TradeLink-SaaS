import crypto from 'node:crypto';
import { APIRequestContext, BrowserContext, expect } from '@playwright/test';
import {
  ApiSession,
  authedApiCall,
  fetchCsrfToken,
  mergeCookies,
} from './api-client';
import { uniqueCompanyName, uniqueEmail } from './test-data';

export type PublicRegistrableRole = 'CLIENT' | 'FOURNISSEUR' | 'TRANSPORTEUR';

export interface RegisterUserInput {
  email?: string;
  password?: string;
  fullName?: string;
  companyName?: string;
  taxId?: string;
  country?: string;
  phone?: string;
  requestedRole?: PublicRegistrableRole | string;
  termsAccepted?: boolean;
  privacyAccepted?: boolean;
}

export interface RegisterVerifyAndLoginOptions extends RegisterUserInput {
  skipMfa?: boolean;
}

export interface RegisteredUserResult {
  userId: string;
  email: string;
  password: string;
  companyName: string;
  role: string;
  requestedRole: string;
  sandboxOtpCode?: string;
  sandboxPhoneOtpCode?: string;
}

export interface AuthenticatedSession {
  session: ApiSession;
  userId: string;
  email: string;
  role: string;
  companyName: string;
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  mfaRequired: boolean;
  mfaVerified: boolean;
  mfaSecretBase32?: string;
}

export interface MfaSetupResult {
  secretBase32: string;
  otpauthUri: string;
  codeUsed: string;
  mfaVerified: boolean;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function decodeBase32(secretBase32: string): Buffer {
  const cleaned = secretBase32.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned.charAt(i));
    if (idx === -1) {
      continue;
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(output);
}

export function generateTotp(
  secretBase32: string,
  timestampMs: number = Date.now(),
  timeStepOffset = 0
): string {
  const key = decodeBase32(secretBase32);
  const timeStep = Math.floor(timestampMs / 1000 / 30) + timeStepOffset;

  const counter = Buffer.alloc(8);
  let remaining = BigInt(timeStep);
  for (let i = 7; i >= 0; i--) {
    counter[i] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }

  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binaryCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binaryCode % 1_000_000;
  return otp.toString().padStart(6, '0');
}

export async function registerUser(
  api: APIRequestContext,
  overrides: RegisterUserInput = {}
): Promise<RegisteredUserResult> {
  const email = overrides.email ?? uniqueEmail('e2e-user');
  const password = overrides.password ?? 'TradeLink!2026Secure';
  const companyName = overrides.companyName ?? uniqueCompanyName('E2E Partner');

  const payload = {
    email,
    password,
    fullName: overrides.fullName ?? 'E2E Test Partner',
    companyName,
    taxId: overrides.taxId ?? 'MA-ICE-99887766',
    country: overrides.country ?? 'Maroc',
    phone: overrides.phone,
    requestedRole: overrides.requestedRole ?? 'CLIENT',
    termsAccepted: overrides.termsAccepted ?? true,
    privacyAccepted: overrides.privacyAccepted ?? true,
  };

  const csrf = await fetchCsrfToken(api);
  const response = await api.post('/api/v1/auth/register', {
    headers: {
      Cookie: `tradelink_csrf=${csrf.csrfToken}`,
      'X-CSRF-Token': csrf.csrfToken,
    },
    data: payload,
  });

  expect(response.status(), `Registration failed for ${email}: ${await response.text()}`).toBe(201);

  const json = (await response.json()) as {
    data: {
      userId: string;
      email: string;
      companyName: string;
      role: string;
      requestedRole: string;
      sandboxOtpCode?: string;
      sandboxPhoneOtpCode?: string;
    };
  };

  return {
    userId: json.data.userId,
    email: json.data.email,
    password,
    companyName: json.data.companyName,
    role: json.data.role,
    requestedRole: json.data.requestedRole,
    sandboxOtpCode: json.data.sandboxOtpCode,
    sandboxPhoneOtpCode: json.data.sandboxPhoneOtpCode,
  };
}

export async function verifyEmailOtp(
  api: APIRequestContext,
  email: string,
  code: string
): Promise<{ userId: string; email: string; role: string; emailVerified: boolean }> {
  const csrf = await fetchCsrfToken(api);
  const response = await api.post('/api/v1/auth/verify-otp', {
    headers: {
      Cookie: `tradelink_csrf=${csrf.csrfToken}`,
      'X-CSRF-Token': csrf.csrfToken,
    },
    data: { email, code },
  });

  expect(response.status(), `OTP verification failed for ${email}: ${await response.text()}`).toBe(200);

  const json = (await response.json()) as {
    data: {
      userId: string;
      email: string;
      role: string;
      emailVerified: boolean;
    };
  };

  return json.data;
}

export async function loginUser(
  api: APIRequestContext,
  credentials: {
    email: string;
    password: string;
    companyName?: string;
    mfaCode?: string;
  }
): Promise<AuthenticatedSession> {
  const session: ApiSession = { cookies: {} };
  await fetchCsrfToken(api, session);

  const response = await authedApiCall(api, session, 'POST', '/api/v1/auth/login', {
    data: {
      email: credentials.email,
      password: credentials.password,
      companyName: credentials.companyName,
      mfaCode: credentials.mfaCode,
    },
  });

  expect(
    response.status(),
    `Login failed for ${credentials.email}: ${await response.text()}`
  ).toBe(200);

  session.cookies = mergeCookies(session.cookies, response.headersArray());
  const json = (await response.json()) as {
    data: {
      userId: string;
      email: string;
      role: string;
      companyName: string;
      sessionId: string;
      accessToken: string;
      refreshToken: string;
      mfaRequired: boolean;
      mfaVerified: boolean;
    };
  };

  session.accessToken = json.data.accessToken;
  await fetchCsrfToken(api, session);

  return {
    session,
    userId: json.data.userId,
    email: json.data.email,
    role: json.data.role,
    companyName: json.data.companyName,
    sessionId: json.data.sessionId,
    accessToken: json.data.accessToken,
    refreshToken: json.data.refreshToken,
    mfaRequired: json.data.mfaRequired,
    mfaVerified: json.data.mfaVerified,
  };
}

export async function registerVerifyAndLogin(
  api: APIRequestContext,
  options: RegisterVerifyAndLoginOptions = {}
): Promise<AuthenticatedSession & { password: string }> {
  const registered = await registerUser(api, options);
  if (!registered.sandboxOtpCode) {
    throw new Error(`Expected sandboxOtpCode for ${registered.email} in non-production E2E mode`);
  }
  await verifyEmailOtp(api, registered.email, registered.sandboxOtpCode);

  const auth = await loginUser(api, {
    email: registered.email,
    password: registered.password,
    companyName: registered.companyName,
  });

  if (!options.skipMfa && auth.role !== 'VISITEUR' && !auth.mfaVerified) {
    await setupAndVerifyMfa(api, auth);
  }

  return {
    ...auth,
    password: registered.password,
  };
}

export async function setupAndVerifyMfa(
  api: APIRequestContext,
  authSession: AuthenticatedSession
): Promise<MfaSetupResult> {
  const setupRes = await authedApiCall(api, authSession.session, 'POST', '/api/v1/auth/mfa/setup', {
    data: {},
  });
  expect(
    setupRes.status(),
    `MFA setup failed for ${authSession.email}: ${await setupRes.text()}`
  ).toBe(200);

  const setupJson = (await setupRes.json()) as {
    data: { secretBase32: string; otpauthUri: string };
  };

  const secretBase32 = setupJson.data.secretBase32;
  const codeUsed = generateTotp(secretBase32);

  const verifyRes = await authedApiCall(api, authSession.session, 'POST', '/api/v1/auth/mfa/verify', {
    data: { code: codeUsed },
  });
  expect(
    verifyRes.status(),
    `MFA verify failed for ${authSession.email}: ${await verifyRes.text()}`
  ).toBe(200);

  authSession.session.cookies = mergeCookies(authSession.session.cookies, verifyRes.headersArray());
  const verifyJson = (await verifyRes.json()) as {
    data: { mfaVerified: boolean; accessToken?: string };
  };

  if (verifyJson.data.accessToken) {
    authSession.accessToken = verifyJson.data.accessToken;
    authSession.session.accessToken = verifyJson.data.accessToken;
    authSession.session.cookies.tradelink_session = verifyJson.data.accessToken;
  }
  authSession.mfaVerified = verifyJson.data.mfaVerified;
  authSession.mfaSecretBase32 = secretBase32;
  await fetchCsrfToken(api, authSession.session);

  return {
    secretBase32,
    otpauthUri: setupJson.data.otpauthUri,
    codeUsed,
    mfaVerified: verifyJson.data.mfaVerified,
  };
}

export async function loginWithMfa(
  api: APIRequestContext,
  credentials: {
    email: string;
    password: string;
    companyName?: string;
    mfaSecretBase32?: string;
  }
): Promise<AuthenticatedSession> {
  const mfaCode = credentials.mfaSecretBase32
    ? generateTotp(credentials.mfaSecretBase32)
    : undefined;
  const auth = await loginUser(api, {
    email: credentials.email,
    password: credentials.password,
    companyName: credentials.companyName,
    mfaCode,
  });

  if (credentials.mfaSecretBase32) {
    auth.mfaSecretBase32 = credentials.mfaSecretBase32;
  }
  if (auth.role !== 'VISITEUR' && !auth.mfaVerified) {
    await setupAndVerifyMfa(api, auth);
  }
  return auth;
}

export async function loginSeededAdmin(api: APIRequestContext): Promise<AuthenticatedSession> {
  return loginWithMfa(api, {
    email: 'k.benali@tradelink-global.com',
    password: 'AdminTradeLink!2026',
  });
}

export async function loginSeededComptable(api: APIRequestContext): Promise<AuthenticatedSession> {
  return loginWithMfa(api, {
    email: 'c.dupont@tradelink-audit.fr',
    password: 'ComptableSecure!2026',
  });
}

export async function attachApiSessionToBrowser(
  context: BrowserContext,
  webBaseUrl: string,
  auth: AuthenticatedSession
): Promise<void> {
  const url = new URL(webBaseUrl);
  const cookiesToAdd: Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'Strict' | 'Lax' | 'None';
  }> = [];

  if (auth.session.cookies.tradelink_session) {
    cookiesToAdd.push({
      name: 'tradelink_session',
      value: auth.session.cookies.tradelink_session,
      domain: url.hostname,
      path: '/',
      httpOnly: true,
      secure: url.protocol === 'https:',
      sameSite: 'Strict',
    });
  }
  if (auth.session.cookies.tradelink_csrf) {
    cookiesToAdd.push({
      name: 'tradelink_csrf',
      value: auth.session.cookies.tradelink_csrf,
      domain: url.hostname,
      path: '/',
      httpOnly: false,
      secure: url.protocol === 'https:',
      sameSite: 'Strict',
    });
  }

  if (cookiesToAdd.length > 0) {
    await context.addCookies(cookiesToAdd);
  }
}
