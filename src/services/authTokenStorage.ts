const AUTH_TOKEN_KEY = 'tl_access_token';
let inMemoryTokenFallback = '';

export function getAuthToken(): string {
  if (typeof window !== 'undefined') {
    try {
      const fromSession = window.sessionStorage.getItem(AUTH_TOKEN_KEY);
      if (fromSession) {
        inMemoryTokenFallback = fromSession;
        return fromSession;
      }
    } catch {
      // Sandboxed iframe contexts may block sessionStorage access.
    }
    try {
      const fromLocal = window.localStorage.getItem(AUTH_TOKEN_KEY);
      if (fromLocal) {
        inMemoryTokenFallback = fromLocal;
        return fromLocal;
      }
    } catch {
      // Sandboxed iframe contexts may block localStorage access.
    }
  }
  return inMemoryTokenFallback;
}

export function setAuthToken(token: string | null | undefined): void {
  const normalized = typeof token === 'string' ? token.trim() : '';
  inMemoryTokenFallback = normalized;
  if (typeof window === 'undefined') return;
  try {
    if (normalized) {
      window.sessionStorage.setItem(AUTH_TOKEN_KEY, normalized);
    } else {
      window.sessionStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {
    // Fallback to in-memory token when sessionStorage is restricted.
  }
  try {
    if (normalized) {
      window.localStorage.setItem(AUTH_TOKEN_KEY, normalized);
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {
    // Fallback to in-memory token when localStorage is restricted.
  }
}

export function clearAuthToken(): void {
  setAuthToken('');
}

export function buildAuthHeaders(existingHeaders?: HeadersInit): Headers {
  const headers = new Headers(existingHeaders);
  const token = getAuthToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}
