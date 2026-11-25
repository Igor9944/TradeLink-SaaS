import { APIRequestContext, APIResponse, expect } from '@playwright/test';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiSession {
  cookies: Record<string, string>;
  csrfToken?: string;
  accessToken?: string;
}

export interface MultipartFileValue {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export interface AuthedApiCallOptions {
  data?: unknown;
  headers?: Record<string, string>;
  params?: Record<string, string | number | boolean>;
  multipart?: Record<string, string | number | boolean | MultipartFileValue>;
  skipCsrf?: boolean;
  useBearer?: boolean;
}

const MUTATING_METHODS = new Set<HttpMethod>(['POST', 'PUT', 'PATCH', 'DELETE']);

export function parseSetCookieHeaders(
  headers: ReadonlyArray<{ name: string; value: string }>
): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (const header of headers) {
    if (header.name.toLowerCase() !== 'set-cookie') {
      continue;
    }
    const firstPair = header.value.split(';')[0]?.trim();
    if (!firstPair) {
      continue;
    }
    const eqIndex = firstPair.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const cookieName = firstPair.slice(0, eqIndex).trim();
    const cookieValue = firstPair.slice(eqIndex + 1).trim();
    if (cookieValue === '' || header.value.toLowerCase().includes('max-age=0')) {
      delete parsed[cookieName];
    } else {
      parsed[cookieName] = cookieValue;
    }
  }
  return parsed;
}

export function mergeCookies(
  existing: Record<string, string>,
  incomingHeaders: ReadonlyArray<{ name: string; value: string }>
): Record<string, string> {
  const merged = { ...existing };
  for (const header of incomingHeaders) {
    if (header.name.toLowerCase() !== 'set-cookie') {
      continue;
    }
    const firstPair = header.value.split(';')[0]?.trim();
    if (!firstPair) {
      continue;
    }
    const eqIndex = firstPair.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const cookieName = firstPair.slice(0, eqIndex).trim();
    const cookieValue = firstPair.slice(eqIndex + 1).trim();
    if (cookieValue === '' || header.value.toLowerCase().includes('max-age=0')) {
      delete merged[cookieName];
    } else {
      merged[cookieName] = cookieValue;
    }
  }
  return merged;
}

export function formatCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

export async function fetchCsrfToken(
  api: APIRequestContext,
  session?: ApiSession
): Promise<{ csrfToken: string; cookies: Record<string, string> }> {
  const headers: Record<string, string> = {};
  if (session && Object.keys(session.cookies).length > 0) {
    headers.Cookie = formatCookieHeader(session.cookies);
  }

  const response = await api.get('/api/v1/auth/csrf-token', { headers });
  if (!response.ok()) {
    throw new Error(`Failed to fetch CSRF token: HTTP ${response.status()} ${await response.text()}`);
  }

  const body = (await response.json()) as {
    data?: { csrfToken?: string };
  };
  const csrfToken = body.data?.csrfToken || response.headers()['x-csrf-token'] || '';
  if (!csrfToken) {
    throw new Error('CSRF token missing from /api/v1/auth/csrf-token response');
  }

  const nextCookies = mergeCookies(session?.cookies ?? {}, response.headersArray());
  if (!nextCookies.tradelink_csrf) {
    nextCookies.tradelink_csrf = csrfToken;
  }

  if (session) {
    session.cookies = nextCookies;
    session.csrfToken = csrfToken;
  }

  return { csrfToken, cookies: nextCookies };
}

export async function authedApiCall(
  api: APIRequestContext,
  session: ApiSession,
  method: HttpMethod,
  requestPath: string,
  options: AuthedApiCallOptions = {}
): Promise<APIResponse> {
  const isMutating = MUTATING_METHODS.has(method);
  if (isMutating && !options.skipCsrf && !options.useBearer && !session.csrfToken) {
    await fetchCsrfToken(api, session);
  }

  const headers: Record<string, string> = {
    ...(options.headers ?? {}),
  };

  if (options.useBearer && session.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  } else if (Object.keys(session.cookies).length > 0) {
    headers.Cookie = formatCookieHeader(session.cookies);
  }

  if (isMutating && !options.skipCsrf && !options.useBearer && session.csrfToken) {
    headers['X-CSRF-Token'] = session.csrfToken;
  }

  const response = await api.fetch(requestPath, {
    method,
    headers,
    data: options.data,
    params: options.params,
    multipart: options.multipart,
  });

  session.cookies = mergeCookies(session.cookies, response.headersArray());
  return response;
}

export async function extractPdfBufferFromResponse(pdfRes: APIResponse): Promise<Buffer> {
  const contentType = (pdfRes.headers()['content-type'] || '').toLowerCase();
  expect(
    contentType.includes('application/pdf') || contentType.includes('application/json'),
    `Unexpected PDF response content-type: ${contentType}`
  ).toBe(true);

  const rawBody = await pdfRes.body();
  let pdfBuffer: Buffer;

  if (rawBody.subarray(0, 5).toString('utf8') === '%PDF-') {
    pdfBuffer = rawBody;
  } else {
    const parsed = JSON.parse(rawBody.toString('utf8')) as {
      data?: { filename?: string; base64Pdf?: string };
    };
    expect(
      typeof parsed.data?.base64Pdf === 'string' && parsed.data.base64Pdf.length > 0,
      'Expected either raw %PDF- binary bytes or JSON { data: { base64Pdf } }'
    ).toBe(true);
    pdfBuffer = Buffer.from(parsed.data!.base64Pdf!, 'base64');
  }

  expect(pdfBuffer.length).toBeGreaterThan(100);
  expect(pdfBuffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');
  expect(pdfBuffer.toString('latin1')).toContain('%%EOF');
  return pdfBuffer;
}
