import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_ACCOUNTS,
  resolveWorkspaceRedirectTarget,
} from './demoAccounts';

test('DEMO_ACCOUNTS exposes all 6 TradeLink B2B roles with unique valid credentials', () => {
  assert.equal(DEMO_ACCOUNTS.length, 6);

  const roles = new Set(DEMO_ACCOUNTS.map((a) => a.role));
  assert.deepEqual(roles, new Set(['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']));

  const emails = new Set(DEMO_ACCOUNTS.map((a) => a.email));
  assert.equal(emails.size, 6);

  for (const account of DEMO_ACCOUNTS) {
    assert.ok(account.email.includes('@'), `Invalid email for ${account.role}`);
    assert.ok(account.password.length >= 12, `Password too short for ${account.role}`);
    assert.ok(account.workspacePath.startsWith('/'), `Invalid workspacePath for ${account.role}`);
  }
});

test('resolveWorkspaceRedirectTarget resolves direct dashboards and skips mfa paths', () => {
  assert.equal(resolveWorkspaceRedirectTarget('ADMIN', '/admin/mfa-challenge'), '/admin/dashboard');
  assert.equal(resolveWorkspaceRedirectTarget('CLIENT', '/mfa-challenge'), '/client/dashboard');
  assert.equal(resolveWorkspaceRedirectTarget('CLIENT', '/client'), '/client');
  assert.equal(resolveWorkspaceRedirectTarget('FOURNISSEUR', undefined), '/fournisseur/dashboard');
  assert.equal(resolveWorkspaceRedirectTarget('TRANSPORTEUR', null), '/transporteur/dashboard');
  assert.equal(resolveWorkspaceRedirectTarget('COMPTABLE'), '/comptable/dashboard');
  assert.equal(resolveWorkspaceRedirectTarget('SUPPORT'), '/support/dashboard');
  assert.equal(resolveWorkspaceRedirectTarget('VISITEUR'), '/');
});
