import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import { registerNotificationAndIngestionRoutes } from '../ingestionRoutes.js';

const mongoUri = process.env.MONGODB_URI || '';
const hasMongoUri = Boolean(mongoUri);

function assertIsolatedMongoTarget(uri) {
  const parsed = new URL(uri);
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, '').split('/')[0] || '');
  const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname);
  assert.equal(process.env.NODE_ENV, 'test', 'Integration tests require NODE_ENV=test');
  assert.equal(isLocal, true, 'Refusing to connect integration tests to a non-local MongoDB host');
  assert.equal(databaseName, 'akesevai_migration_test', 'Refusing to use a database other than akesevai_migration_test');
}

test('notification API integrates with an isolated MongoDB test database', {
  skip: !hasMongoUri ? 'MONGODB_URI is not configured; MongoDB integration test is opt-in' : false
}, async (t) => {
  assertIsolatedMongoTarget(mongoUri);

  const connection = await mongoose.createConnection(mongoUri, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 3
  }).asPromise();

  const collectionName = `notification_api_it_${process.pid}_${Date.now()}`;
  const schema = new mongoose.Schema({
    id: { type: String, required: true, unique: true },
    service: { type: String, required: true },
    category: { type: String, default: 'tnpsc' },
    organization: { type: String, default: 'Integration Test Authority' },
    openingDate: { type: String, default: '' },
    closingDate: { type: String, default: '' },
    examDate: { type: String, default: '' },
    ingestionStatus: { type: String, default: 'published' },
    updatedAt: { type: Date, default: Date.now }
  }, { strict: false, collection: collectionName });
  const Notification = connection.model('NotificationApiIntegration', schema);

  const app = express();
  app.use(express.json());
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({
      isAdmin: req.headers['x-test-admin'] === 'true'
    }),
    env: { NODE_ENV: 'test' },
    VERIFIED_ALL_EXAM_NOTIFICATIONS: []
  });

  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    instance.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const request = (path, options = {}) => fetch(`${baseUrl}${path}`, options);

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await Notification.deleteMany({});
    await connection.close();
  });

  const suffix = `${process.pid}-${Date.now()}`;
  const openId = `it-open-${suffix}`;
  const closedId = `it-closed-${suffix}`;
  const pendingId = `it-pending-${suffix}`;

  await Notification.insertMany([
    {
      id: openId,
      service: 'TNPSC Integration Open Notice',
      category: 'tnpsc',
      openingDate: '01-01-2020',
      closingDate: '31-12-2099',
      ingestionStatus: 'published'
    },
    {
      id: closedId,
      service: 'TRB Integration Closed Notice',
      category: 'teaching',
      openingDate: '01-01-2019',
      closingDate: '01-01-2020',
      ingestionStatus: 'published'
    },
    {
      id: pendingId,
      service: 'MRB Integration Pending Notice',
      category: 'medical',
      openingDate: '01-01-2020',
      closingDate: '31-12-2099',
      ingestionStatus: 'pending_review'
    }
  ]);

  await t.test('public API hides pending-review notices', async () => {
    const response = await request('/api/notifications');
    assert.equal(response.status, 200);
    const rows = await response.json();
    assert.equal(rows.some((row) => row.id === pendingId), false);
    assert.equal(rows.some((row) => row.id === openId), true);
  });

  await t.test('admin API can explicitly inspect pending-review notices', async () => {
    const response = await request('/api/notifications?includePending=true', {
      headers: { 'x-test-admin': 'true' }
    });
    assert.equal(response.status, 200);
    const rows = await response.json();
    assert.equal(rows.some((row) => row.id === pendingId), true);
  });

  await t.test('application-open and application-closed filters return the correct records', async () => {
    const [openResponse, closedResponse] = await Promise.all([
      request('/api/notifications?status=open'),
      request('/api/notifications?status=expired')
    ]);
    assert.equal(openResponse.status, 200);
    assert.equal(closedResponse.status, 200);
    const [openRows, closedRows] = await Promise.all([openResponse.json(), closedResponse.json()]);
    assert.equal(openRows.some((row) => row.id === openId), true);
    assert.equal(openRows.some((row) => row.id === closedId), false);
    assert.equal(closedRows.some((row) => row.id === closedId), true);
    assert.equal(closedRows.some((row) => row.id === openId), false);
  });

  await t.test('notification writes require admin authorization', async () => {
    const response = await request('/api/notifications', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: `it-unauthorized-${suffix}`, service: 'Unauthorized test notice' })
    });
    assert.equal(response.status, 403);
  });

  await t.test('repeated writes with the same notification id update one MongoDB record', async () => {
    const id = `it-upsert-${suffix}`;
    const headers = {
      'content-type': 'application/json',
      'x-test-admin': 'true'
    };
    const first = await request('/api/notifications', {
      method: 'POST',
      headers,
      body: JSON.stringify({ id, service: 'TNPSC Initial Integration Notice', category: 'tnpsc' })
    });
    assert.equal(first.status, 200);
    const firstBody = await first.json();
    assert.equal(firstBody.success, true);
    assert.equal(firstBody.manualOverrideLock, true);

    const second = await request('/api/notifications', {
      method: 'POST',
      headers,
      body: JSON.stringify({ id, service: 'TNPSC Updated Integration Notice', category: 'tnpsc' })
    });
    assert.equal(second.status, 200);
    const secondBody = await second.json();
    assert.equal(secondBody.service, 'TNPSC Updated Integration Notice');
    assert.equal(await Notification.countDocuments({ id }), 1);
  });

  console.log('MONGODB NOTIFICATION API INTEGRATION: PASS');
});
