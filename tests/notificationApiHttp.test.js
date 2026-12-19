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


test('public notification feed never exposes pending, quarantined, or rejected fallback records', async () => {
  const app = express();
  app.use(express.json());
  const registry = [
    { id: 'published-1', service: 'Published synthetic notice', ingestionStatus: 'published', openingDate: '2026-01-01', closingDate: '2027-01-01' },
    { id: 'legacy-1', service: 'Legacy synthetic notice', openingDate: '2026-01-01', closingDate: '2027-01-01' },
    { id: 'pending-1', service: 'Pending synthetic notice', ingestionStatus: 'pending_review' },
    { id: 'quarantined-1', service: 'Quarantined synthetic notice', ingestionStatus: 'quarantined' },
    { id: 'rejected-1', service: 'Rejected synthetic notice', ingestionStatus: 'rejected' }
  ];
  registerNotificationAndIngestionRoutes(app, {
    Notification: {},
    mongooseConnection: { readyState: 0 },
    resolveAuthContext: () => ({ isAdmin: false, customerPhone: null }),
    syncAllVerifiedNotificationsFeed: async () => {},
    VERIFIED_ALL_EXAM_NOTIFICATIONS: registry,
    env: {}
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications`);
    assert.equal(response.status, 200);
    const records = await response.json();
    const ids = records.map((item) => item.id);
    assert.deepEqual(ids.sort(), ['legacy-1', 'published-1']);
    assert.equal(ids.some((id) => ['pending-1', 'quarantined-1', 'rejected-1'].includes(id)), false);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});


test('unauthenticated caller cannot read private notification revision history', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/notifications/synthetic-id/revisions`);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'FORBIDDEN');
  });
});

test('unauthenticated caller cannot approve a pending notification', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/notifications/synthetic-id/approve`, { method: 'POST' });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'FORBIDDEN');
  });
});

test('unauthenticated caller cannot reject a notification', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/notifications/synthetic-id/reject`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'synthetic test' })
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, 'FORBIDDEN');
  });
});


test('admin can read the stored revision history for a notification', async () => {
  const stored = {
    id: 'revision-test-1',
    service: 'Synthetic revision notice',
    revisionCount: 1,
    hasCorrigendum: true,
    corrigendumSummary: 'Closing date extended',
    manualOverrideLock: false,
    revisionHistory: [{ revisionNo: 1, changeType: 'deadline_extended', previousValues: { closingDate: '31-12-2026' }, newValues: { closingDate: '15-01-2027' } }]
  };
  const app = express();
  app.use(express.json());
  registerNotificationAndIngestionRoutes(app, {
    Notification: { findOne: () => ({ lean: async () => stored }) },
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: () => ({ isAdmin: true, customerPhone: null }),
    syncAllVerifiedNotificationsFeed: async () => {},
    VERIFIED_ALL_EXAM_NOTIFICATIONS: [],
    env: {}
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications/revision-test-1/revisions`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.revisionCount, 1);
    assert.equal(body.revisionHistory[0].previousValues.closingDate, '31-12-2026');
    assert.equal(body.revisionHistory[0].newValues.closingDate, '15-01-2027');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('admin revision history endpoint returns 404 for an unknown notification', async () => {
  const app = express();
  app.use(express.json());
  registerNotificationAndIngestionRoutes(app, {
    Notification: { findOne: () => ({ lean: async () => null }) },
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: () => ({ isAdmin: true, customerPhone: null }),
    syncAllVerifiedNotificationsFeed: async () => {},
    VERIFIED_ALL_EXAM_NOTIFICATIONS: [],
    env: {}
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications/missing-id/revisions`);
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error, 'NOT_FOUND');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});


test('admin approval records a revision and applies the 20-entry history cap', async () => {
  const existing = {
    id: 'approval-test-1',
    sourceKey: 'tnpsc',
    service: 'Synthetic approval notice',
    ingestionStatus: 'pending_review',
    revisionCount: 19,
    detailsLink: 'https://www.tnpsc.gov.in/notice',
    applyLink: 'https://apply.tnpscexams.in/form',
    title: 'Synthetic notice',
    openingDate: '01-12-2026',
    closingDate: '31-12-2026'
  };
  let capturedFilter;
  let capturedUpdate;
  const app = express();
  app.use(express.json());
  registerNotificationAndIngestionRoutes(app, {
    Notification: {
      findOne: () => ({ lean: async () => existing }),
      findOneAndUpdate: async (filter, update) => {
        capturedFilter = filter;
        capturedUpdate = update;
        return { ...existing, ingestionStatus: 'published', isVerified: true, revisionCount: 20, manualOverrideLock: true };
      }
    },
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: () => ({ isAdmin: true, customerPhone: null }),
    syncAllVerifiedNotificationsFeed: async () => {},
    VERIFIED_ALL_EXAM_NOTIFICATIONS: [],
    env: {}
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications/approval-test-1/approve`, { method: 'POST' });
    assert.equal(response.status, 200);
    assert.equal(capturedFilter.id, 'approval-test-1');
    assert.equal(capturedUpdate.$inc.revisionCount, 1);
    assert.equal(capturedUpdate.$set.ingestionStatus, 'published');
    assert.equal(capturedUpdate.$set.manualOverrideLock, true);
    assert.equal(capturedUpdate.$push.revisionHistory.$slice, -20);
    assert.equal(capturedUpdate.$push.revisionHistory.$each[0].revisionNo, 20);
    assert.equal(capturedUpdate.$push.revisionHistory.$each[0].changeType, 'manual_approve');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});


test('admin approval rejects missing or non-HTTPS source and invalid date range without publishing', async () => {
  const existing = {
    id: 'approval-invalid-test',
    service: 'Synthetic invalid approval notice',
    ingestionStatus: 'pending_review',
    detailsLink: 'http://example.gov.in/notice',
    openingDate: '',
    closingDate: 'not-a-date'
  };
  let updateCalled = false;
  const app = express();
  app.use(express.json());
  registerNotificationAndIngestionRoutes(app, {
    Notification: {
      findOne: () => ({ lean: async () => existing }),
      findOneAndUpdate: async () => { updateCalled = true; }
    },
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: () => ({ isAdmin: true, customerPhone: null }),
    syncAllVerifiedNotificationsFeed: async () => {},
    VERIFIED_ALL_EXAM_NOTIFICATIONS: [],
    env: {}
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications/approval-invalid-test/approve`, { method: 'POST' });
    const body = await response.json();
    assert.equal(response.status, 422);
    assert.equal(body.error, 'APPROVAL_VALIDATION_FAILED');
    assert.equal(body.validation.officialNoticeDomain, false);
    assert.equal(body.validation.noticePolicyReason, 'NON_HTTPS_URL');
    assert.equal(body.validation.openingDate, false);
    assert.equal(body.validation.closingDate, false);
    assert.equal(updateCalled, false);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});


test('admin approval rejects an untrusted application domain without publishing', async () => {
  const existing = {
    id: 'approval-untrusted-apply',
    sourceKey: 'tnpsc',
    service: 'Synthetic notice',
    ingestionStatus: 'pending_review',
    detailsLink: 'https://www.tnpsc.gov.in/notice',
    applyLink: 'https://apply.example.gov.in/form',
    openingDate: '01-12-2026',
    closingDate: '31-12-2026'
  };
  let updateCalled = false;
  const app = express();
  app.use(express.json());
  registerNotificationAndIngestionRoutes(app, {
    Notification: {
      findOne: () => ({ lean: async () => existing }),
      findOneAndUpdate: async () => { updateCalled = true; }
    },
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: () => ({ isAdmin: true, customerPhone: null }),
    syncAllVerifiedNotificationsFeed: async () => {},
    VERIFIED_ALL_EXAM_NOTIFICATIONS: [],
    env: {}
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications/approval-untrusted-apply/approve`, { method: 'POST' });
    const body = await response.json();
    assert.equal(response.status, 422);
    assert.equal(body.error, 'APPROVAL_VALIDATION_FAILED');
    assert.equal(body.validation.officialNoticeDomain, true);
    assert.equal(body.validation.applicationDomain, false);
    assert.equal(body.validation.applicationPolicyReason, 'UNTRUSTED_APPLY_DOMAIN');
    assert.equal(updateCalled, false);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('admin approval blocks review-only application vendors until reviewed', async () => {
  const existing = {
    id: 'approval-review-vendor',
    sourceKey: 'bel_psu',
    service: 'Synthetic BEL notice',
    ingestionStatus: 'pending_review',
    detailsLink: 'https://bel-india.in/notice',
    applyLink: 'https://jobapply.in/bel/form',
    openingDate: '01-12-2026',
    closingDate: '31-12-2026'
  };
  let updateCalled = false;
  const app = express();
  app.use(express.json());
  registerNotificationAndIngestionRoutes(app, {
    Notification: {
      findOne: () => ({ lean: async () => existing }),
      findOneAndUpdate: async () => { updateCalled = true; }
    },
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: () => ({ isAdmin: true, customerPhone: null }),
    syncAllVerifiedNotificationsFeed: async () => {},
    VERIFIED_ALL_EXAM_NOTIFICATIONS: [],
    env: {}
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications/approval-review-vendor/approve`, { method: 'POST' });
    const body = await response.json();
    assert.equal(response.status, 422);
    assert.equal(body.error, 'APPROVAL_VALIDATION_FAILED');
    assert.equal(body.validation.applicationDomain, false);
    assert.equal(body.validation.applicationPolicyReason, 'THIRD_PARTY_APPLY_VENDOR_REQUIRES_REVIEW');
    assert.equal(updateCalled, false);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});


test('admin approval rejects an unregistered source policy without publishing', async () => {
  const existing = {
    id: 'approval-unknown-source',
    sourceKey: 'unregistered_department',
    service: 'Synthetic notice',
    ingestionStatus: 'pending_review',
    detailsLink: 'https://example.gov.in/notice',
    openingDate: '01-12-2026',
    closingDate: '31-12-2026'
  };
  let updateCalled = false;
  const app = express();
  app.use(express.json());
  registerNotificationAndIngestionRoutes(app, {
    Notification: {
      findOne: () => ({ lean: async () => existing }),
      findOneAndUpdate: async () => { updateCalled = true; }
    },
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: () => ({ isAdmin: true, customerPhone: null }),
    syncAllVerifiedNotificationsFeed: async () => {},
    VERIFIED_ALL_EXAM_NOTIFICATIONS: [],
    env: {}
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications/approval-unknown-source/approve`, { method: 'POST' });
    const body = await response.json();
    assert.equal(response.status, 422);
    assert.equal(body.error, 'APPROVAL_VALIDATION_FAILED');
    assert.equal(body.validation.officialNoticeDomain, false);
    assert.equal(body.validation.noticePolicyReason, 'UNREGISTERED_SOURCE_POLICY');
    assert.equal(updateCalled, false);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('admin rejection records a revision and rejection reason', async () => {
  const existing = {
    id: 'rejection-test-1',
    service: 'Synthetic rejection notice',
    ingestionStatus: 'pending_review',
    revisionCount: 2,
    contentHash: 'synthetic-hash',
    detailsLink: 'https://www.tnpsc.gov.in/notice',
    title: 'Synthetic notice',
    closingDate: '31-12-2026'
  };
  let capturedUpdate;
  const app = express();
  app.use(express.json());
  registerNotificationAndIngestionRoutes(app, {
    Notification: {
      findOne: () => ({ lean: async () => existing }),
      findOneAndUpdate: async (_filter, update) => {
        capturedUpdate = update;
        return { ...existing, ingestionStatus: 'rejected', revisionCount: 3 };
      }
    },
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: () => ({ isAdmin: true, customerPhone: null }),
    syncAllVerifiedNotificationsFeed: async () => {},
    VERIFIED_ALL_EXAM_NOTIFICATIONS: [],
    env: {}
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications/rejection-test-1/reject`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'Duplicate official notice' })
    });
    assert.equal(response.status, 200);
    assert.equal(capturedUpdate.$inc.revisionCount, 1);
    assert.equal(capturedUpdate.$push.revisionHistory.$slice, -20);
    const revision = capturedUpdate.$push.revisionHistory.$each[0];
    assert.equal(revision.revisionNo, 3);
    assert.equal(revision.changeType, 'manual_reject');
    assert.equal(revision.summary, 'Duplicate official notice');
    assert.equal(revision.newValues.ingestionStatus, 'rejected');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});


test('admin-created notification defaults to pending review unless explicitly approved', async () => {
  let capturedUpdate;
  let storedRecord = null;
  const app = express();
  app.use(express.json());
  registerNotificationAndIngestionRoutes(app, {
    Notification: {
      findOneAndUpdate: async (_filter, update) => {
        capturedUpdate = update;
        storedRecord = { ...update.$set };
        return { ...update.$set, toObject() { return update.$set; } };
      },
      find: (filter) => ({
        sort() { return this; },
        maxTimeMS() { return this; },
        lean: async () => {
          if (!storedRecord) return [];
          const statusFilter = filter?.$or;
          if (statusFilter && storedRecord.ingestionStatus !== 'published') return [];
          return [storedRecord];
        }
      })
    },
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: () => ({ isAdmin: true, customerPhone: null }),
    syncAllVerifiedNotificationsFeed: async () => {},
    VERIFIED_ALL_EXAM_NOTIFICATIONS: [],
    env: {}
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'manual-pending-test', service: 'Synthetic manual notice' })
    });
    assert.equal(response.status, 200);
    assert.equal(capturedUpdate.$set.ingestionStatus, 'pending_review');
    assert.equal(capturedUpdate.$set.ingestionSource, 'manual_admin');
    assert.equal((await response.json()).success, true);

    const publicResponse = await fetch(`http://127.0.0.1:${server.address().port}/api/notifications`);
    assert.equal(publicResponse.status, 200);
    assert.deepEqual(await publicResponse.json(), []);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
