import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { registerNotificationAndIngestionRoutes } from '../server/ingestion/ingestionRoutes.js';

async function withServer(run) {
  const app = express();
  app.use(express.json());
  registerNotificationAndIngestionRoutes(app, {
    Notification: {},
    mongooseConnection: { readyState: 0 },
    resolveAuthContext: () => ({ isAdmin: false, customerPhone: null }),
    syncAllVerifiedNotificationsFeed: async () => {},
    VERIFIED_ALL_EXAM_NOTIFICATIONS: [],
    env: {}
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const address = server.address();
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test('public notification listing returns an empty JSON array when isolated registry is empty', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/notifications`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), []);
  });
});

test('unauthenticated caller cannot create notifications', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/notifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ service: 'Synthetic test notice' })
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'FORBIDDEN');
  });
});

test('unauthenticated caller cannot delete notifications', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/notifications/synthetic-id`, { method: 'DELETE' });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'FORBIDDEN');
  });
});

test('ingestion endpoint fails closed when no admin or secret is configured', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/notifications/ingest-job`, { method: 'POST' });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'FORBIDDEN');
  });
});
