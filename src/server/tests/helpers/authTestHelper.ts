import { TradeLinkApiApplication } from '../../controllers/domain.controllers';
import { ServerRequestContext } from '../../middlewares/errorAndSecurity.middleware';
import { computeCurrentTotpCode } from '../../../services/securityCrypto';
import { UserRoleCode } from '../../../types';

export interface LoginWithMfaResult {
  user: NonNullable<ServerRequestContext['user']>;
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  deviceId: string;
  secretBase32: string;
  loginData: Record<string, any>;
}

export function loginWithMfa(
  app: TradeLinkApiApplication,
  params: {
    email: string;
    password: string;
    ipAddress?: string;
    correlationId?: string;
    companyName?: string;
    deviceName?: string;
    userAgent?: string;
  }
): LoginWithMfaResult {
  const ipAddress = params.ipAddress ?? '127.0.0.1';
  const correlationId = params.correlationId ?? `corr-mfa-login-${Date.now()}`;

  const loginRes = app.handleRequest({
    method: 'POST',
    path: '/api/v1/auth/login',
    headers: {},
    query: {},
    params: {},
    body: {
      email: params.email,
      password: params.password,
      companyName: params.companyName,
      deviceName: params.deviceName,
      userAgent: params.userAgent,
    },
    ipAddress,
    correlationId,
  });

  if (loginRes.statusCode !== 200 || !loginRes.body?.data) {
    throw new Error(
      `loginWithMfa failed at /auth/login for ${params.email}: ${loginRes.statusCode} ${JSON.stringify(loginRes.body)}`
    );
  }

  const loginData = loginRes.body.data as Record<string, any>;
  const pendingUser: NonNullable<ServerRequestContext['user']> = {
    id: loginData.userId,
    email: loginData.email,
    role: loginData.role as UserRoleCode,
    sessionId: loginData.sessionId,
    companyName: loginData.companyName,
    organizationId: loginData.organizationId,
    companyId: loginData.companyId ?? loginData.organizationId,
    mfaVerified: Boolean(loginData.mfaVerified),
  };

  if (loginData.mfaVerified === true || pendingUser.role === 'VISITEUR') {
    return {
      user: pendingUser,
      accessToken: loginData.accessToken,
      refreshToken: loginData.refreshToken,
      sessionId: loginData.sessionId,
      deviceId: loginData.deviceId,
      secretBase32: '',
      loginData,
    };
  }

  const setupRes = app.handleRequest({
    method: 'POST',
    path: '/api/v1/auth/mfa/setup',
    headers: {},
    query: {},
    params: {},
    body: {},
    ipAddress,
    correlationId: `${correlationId}-setup`,
    user: pendingUser,
  });

  const setupData = setupRes.body?.data as Record<string, any> | undefined;
  if (setupRes.statusCode !== 200 || !setupData?.secretBase32) {
    throw new Error(
      `loginWithMfa failed at /auth/mfa/setup for ${params.email}: ${setupRes.statusCode} ${JSON.stringify(setupRes.body)}`
    );
  }

  const secretBase32 = String(setupData.secretBase32);
  const code = computeCurrentTotpCode(secretBase32);

  const verifyRes = app.handleRequest({
    method: 'POST',
    path: '/api/v1/auth/mfa/verify',
    headers: {},
    query: {},
    params: {},
    body: { code },
    ipAddress,
    correlationId: `${correlationId}-verify`,
    user: pendingUser,
  });

  const verifyData = verifyRes.body?.data as Record<string, any> | undefined;
  if (verifyRes.statusCode !== 200 || !verifyData?.accessToken) {
    throw new Error(
      `loginWithMfa failed at /auth/mfa/verify for ${params.email}: ${verifyRes.statusCode} ${JSON.stringify(verifyRes.body)}`
    );
  }

  return {
    user: {
      ...pendingUser,
      mfaVerified: true,
    },
    accessToken: String(verifyData.accessToken),
    refreshToken: String(loginData.refreshToken),
    sessionId: String(loginData.sessionId),
    deviceId: String(loginData.deviceId),
    secretBase32,
    loginData,
  };
}
