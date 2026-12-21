import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose from 'mongoose';

const mongoUri = process.env.MONGODB_URI || '';

function assertIsolatedMongoTarget(uri) {
  const parsed = new URL(uri);
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, '').split('/')[0] || '');
  assert.equal(process.env.NODE_ENV, 'test', 'Admin auth integration tests require NODE_ENV=test');
  assert.equal(['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname), true,
    'Refusing to connect admin auth integration tests to a non-local MongoDB host');
  assert.equal(databaseName, 'akesevai_migration_test',
    'Refusing to use a database other than akesevai_migration_test');
}

test('Admin authentication routes enforce login, expiry, password rotation and logout', {
  skip: !mongoUri ? 'MONGODB_URI is not configured; MongoDB integration test is opt-in' : false
}, async (t) => {
  assertIsolatedMongoTarget(mongoUri);
  process.env.DISABLE_AUTO_START = 'true';
  process.env.ADMIN_PASSWORD = 'Initial-Test-Password-2026';
  const { app, activeAdminTokensSet, ADMIN_SESSION_TTL_MS } = await import('../../../../server.js');

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000, maxPoolSize: 3 });
  const adminCollection = mongoose.connection.collection('adminauth');
  const existingAdmin = await adminCollection.findOne({ username: 'admin' });
  assert.equal(existingAdmin, null,
    'Refusing to modify an existing admin account in the shared integration database');

  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    instance.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const request = (path, options = {}) => fetch(`${baseUrl}${path}`, options);
  const jsonPost = (path, body, token) => request(path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-admin-token': token } : {})
    },
    body: JSON.stringify(body)
  });

  t.after(async () => {
    activeAdminTokensSet.clear();
    await adminCollection.deleteOne({ username: 'admin' });
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  });

  await t.test('rejects missing and incorrect credentials', async () => {
    const missing = await jsonPost('/api/admin/login', {});
    assert.equal(missing.status, 400);
    const incorrect = await jsonPost('/api/admin/login', { password: 'Wrong-Test-Password' });
    assert.equal(incorrect.status, 401);
  });

  let firstToken = '';
  await t.test('issues a dynamic session token for valid credentials', async () => {
    const response = await jsonPost('/api/admin/login', { password: 'Initial-Test-Password-2026' });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.success, true);
    assert.match(body.token, /^admin_sess_\d{13}_[a-f0-9]{64}$/);
    firstToken = body.token;
    const verify = await request('/api/admin/verify-session', {
      headers: { 'x-admin-token': firstToken }
    });
    assert.equal(verify.status, 200);
    assert.deepEqual(await verify.json(), { authenticated: true, role: 'admin' });
  });

  await t.test('rejects expired and legacy session tokens', async () => {
    const expiredToken = `admin_sess_${Date.now() - ADMIN_SESSION_TTL_MS - 1000}_${crypto.randomBytes(32).toString('hex')}`;
    activeAdminTokensSet.add(expiredToken);
    const expired = await request('/api/admin/verify-session', {
      headers: { 'x-admin-token': expiredToken }
    });
    assert.equal(expired.status, 401);
    const legacy = await request('/api/admin/verify-session', {
      headers: { 'x-admin-token': `admin_sess_${crypto.randomBytes(32).toString('hex')}` }
    });
    assert.equal(legacy.status, 401);
    activeAdminTokensSet.delete(expiredToken);
  });

  let rotatedToken = '';
  await t.test('requires authorization and correct current password for password change', async () => {
    const unauthorized = await jsonPost('/api/admin/change-password', {
      currentPassword: 'Initial-Test-Password-2026',
      newPassword: 'Rotated-Test-Password-2026'
    });
    assert.equal(unauthorized.status, 403);

    const wrongCurrent = await jsonPost('/api/admin/change-password', {
      currentPassword: 'Wrong-Test-Password',
      newPassword: 'Rotated-Test-Password-2026'
    }, firstToken);
    assert.equal(wrongCurrent.status, 401);
  });

  await t.test('rotates password, invalidates prior sessions and issues a new session', async () => {
    const response = await jsonPost('/api/admin/change-password', {
      currentPassword: 'Initial-Test-Password-2026',
      newPassword: 'Rotated-Test-Password-2026'
    }, firstToken);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.success, true);
    rotatedToken = body.token;
    assert.match(rotatedToken, /^admin_sess_\d{13}_[a-f0-9]{64}$/);

    const oldSession = await request('/api/admin/verify-session', {
      headers: { 'x-admin-token': firstToken }
    });
    const newSession = await request('/api/admin/verify-session', {
      headers: { 'x-admin-token': rotatedToken }
    });
    assert.equal(oldSession.status, 401);
    assert.equal(newSession.status, 200);

    const oldPasswordLogin = await jsonPost('/api/admin/login', {
      password: 'Initial-Test-Password-2026'
    });
    const newPasswordLogin = await jsonPost('/api/admin/login', {
      password: 'Rotated-Test-Password-2026'
    });
    assert.equal(oldPasswordLogin.status, 401);
    assert.equal(newPasswordLogin.status, 200);
  });

  await t.test('logout revokes the active session', async () => {
    const response = await jsonPost('/api/admin/logout', {}, rotatedToken);
    assert.equal(response.status, 200);
    const verify = await request('/api/admin/verify-session', {
      headers: { 'x-admin-token': rotatedToken }
    });
    assert.equal(verify.status, 401);
  });
});
