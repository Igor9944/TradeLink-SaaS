import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthHeaders,
  clearAuthToken,
  getAuthToken,
  setAuthToken,
} from './authTokenStorage';

test('authTokenStorage stores, retrieves, builds Bearer headers, and clears token cleanly', () => {
  clearAuthToken();
  assert.equal(getAuthToken(), '');
  assert.equal(buildAuthHeaders().has('Authorization'), false);

  setAuthToken('jwt-demo-token-123');
  assert.equal(getAuthToken(), 'jwt-demo-token-123');

  const headers = buildAuthHeaders({ Accept: 'application/json' });
  assert.equal(headers.get('Accept'), 'application/json');
  assert.equal(headers.get('Authorization'), 'Bearer jwt-demo-token-123');

  const explicitHeaders = buildAuthHeaders({ Authorization: 'Bearer custom-token' });
  assert.equal(explicitHeaders.get('Authorization'), 'Bearer custom-token');

  clearAuthToken();
  assert.equal(getAuthToken(), '');
  assert.equal(buildAuthHeaders().has('Authorization'), false);
});
