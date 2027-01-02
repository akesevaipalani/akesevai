import test from 'node:test';
import assert from 'node:assert/strict';
import { registerNotificationAndIngestionRoutes } from './ingestionRoutes.js';

function buildRouteHarness({ ingestionRunner = async () => ({ status: 'completed' }) } = {}) {
  const routes = new Map();
  const app = new Proxy({}, {
    get(_target, method) {
      return (...args) => {
        if (method === 'post' || method === 'get' || method === 'put' || method === 'delete' || method === 'patch') {
          const path = args[0];
          const handler = args[args.length - 1];
          if (typeof path === 'string' && typeof handler === 'function') {
            routes.set(`${method.toUpperCase()} ${path}`, handler);
          }
        }
      };
    }
  });

  registerNotificationAndIngestionRoutes(app, {
    Notification: { find: () => ({ lean: async () => [] }) },
    resolveAuthContext: () => ({ isAdmin: true }),
    ingestionRunner,
    env: { AUTO_PUBLISH_ENABLED: 'false' }
  });

  return routes;
}

function responseHarness() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('admin route accepts one disabled district only with explicit strict read-only preview flags', async () => {
  let runnerOptions = null;
  const routes = buildRouteHarness({
    ingestionRunner: async (_Notification, options) => {
      runnerOptions = options;
      return {
        status: 'completed',
        sourcesQueued: 1,
        sourcesAttempted: 1,
        sourcesSucceeded: 1,
        sourcesFailed: 0,
        sourcesRemaining: 0,
        newRecordsInserted: 0,
        autoPublishedCount: 0,
        pendingReviewCount: 0,
        quarantinedCount: 0,
        corrigendaUpdatedCount: 0,
        duplicatesSkipped: 0,
        rejectedSkipped: 0,
        errors: [],
        sourceResults: { dist_dindigul_collectorate: { success: true, itemsFound: 0 } }
      };
    }
  });
  const handler = routes.get('POST /api/notifications/ingest-job');
  assert.equal(typeof handler, 'function');

  const req = {
    headers: {},
    query: {},
    body: {
      sourceKey: 'dist_dindigul_collectorate',
      includeDistricts: true,
      dryRun: true,
      previewDisabledSources: true,
      maxSources: 1
    }
  };
  const res = responseHarness();
  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.dryRun, true);
  assert.equal(res.body.readOnly, true);
  assert.equal(res.body.persisted, false);
  assert.equal(runnerOptions.sourceKey, 'dist_dindigul_collectorate');
  assert.equal(runnerOptions.includeDistricts, true);
  assert.equal(runnerOptions.dryRun, true);
  assert.equal(runnerOptions.allowDisabledDistrictPreview, true);
  assert.equal(runnerOptions.includePreviewItems, true);
  assert.equal(runnerOptions.maxSources, 1);
});

test('admin route rejects disabled district preview without strict dry-run', async () => {
  let runnerCalls = 0;
  const routes = buildRouteHarness({
    ingestionRunner: async () => { runnerCalls += 1; return {}; }
  });
  const handler = routes.get('POST /api/notifications/ingest-job');
  const req = {
    headers: {},
    query: {},
    body: {
      sourceKey: 'dist_dindigul_collectorate',
      includeDistricts: true,
      dryRun: false,
      previewDisabledSources: true
    }
  };
  const res = responseHarness();
  await handler(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, 'INVALID_DISABLED_SOURCE_PREVIEW');
  assert.equal(runnerCalls, 0);
});

test('admin route keeps disabled source blocked when preview flag is omitted', async () => {
  let runnerCalls = 0;
  const routes = buildRouteHarness({
    ingestionRunner: async () => { runnerCalls += 1; return {}; }
  });
  const handler = routes.get('POST /api/notifications/ingest-job');
  const req = {
    headers: {},
    query: {},
    body: {
      sourceKey: 'dist_dindigul_collectorate',
      includeDistricts: true,
      dryRun: true
    }
  };
  const res = responseHarness();
  await handler(req, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error, 'INVALID_SOURCE_KEY');
  assert.equal(runnerCalls, 0);
});
