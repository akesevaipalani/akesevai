import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DISABLE_AUTO_START = 'true';

const {
  createAdminSessionToken,
  isAdminSessionTokenValid,
  ADMIN_SESSION_TTL_MS
} = await import('../../../../server.js');

test('admin session token is valid immediately after issue', () => {
  const now = Date.now();
  const token = createAdminSessionToken(now);
  assert.equal(isAdminSessionTokenValid(token, now), true);
});

test('admin session token expires after eight hours', () => {
  const now = Date.now();
  const token = createAdminSessionToken(now);
  assert.equal(ADMIN_SESSION_TTL_MS, 8 * 60 * 60 * 1000);
  assert.equal(isAdminSessionTokenValid(token, now + ADMIN_SESSION_TTL_MS), false);
});

test('legacy admin session tokens without issue time are rejected', () => {
  assert.equal(isAdminSessionTokenValid(`admin_sess_${'a'.repeat(64)}`), false);
});

test('admin session tokens with future issue time or malformed signature are rejected', () => {
  const now = Date.now();
  assert.equal(isAdminSessionTokenValid(createAdminSessionToken(now + 1000), now), false);
  assert.equal(isAdminSessionTokenValid(`admin_sess_${now}_not-a-signature`, now), false);
});


test('ADMIN_MASTER_TOKEN is not accepted as a general Admin API credential', async () => {
  const { isAdminAuthorized, resolveAuthContext } = await import('../../../../server.js');
  const masterToken = 'test-only-master-secret';
  process.env.ADMIN_MASTER_TOKEN = masterToken;
  const req = { headers: { 'x-admin-token': masterToken } };

  assert.equal(isAdminAuthorized(req), false);
  assert.equal(resolveAuthContext(req).isAdmin, false);

  delete process.env.ADMIN_MASTER_TOKEN;
});
