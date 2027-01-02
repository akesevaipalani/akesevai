import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getKolkataToday,
  isSafeHttpUrl,
  isSafePdfPathnameUrl,
  evaluateOfficialNoticeDetailsUrlPolicy,
  evaluateDirectApplyUrlPolicy,
  enrichNotificationWithDateStatus,
  deduplicateNotificationsById,
  classifyPublishedBreakdown,
  computeAdminDashboardCounts,
  formatAdminMutationError,
  syncLegacyGenericDetailsLink
} from '../../src/utils/notificationDateHelper.js';
import {
  fetchPendingNotificationsResultMongo,
  fetchQuarantinedNotificationsResultMongo,
  fetchRejectedNotificationsResultMongo,
  fetchIngestionStatusResultMongo,
  rejectNotificationResultMongo,
  deleteNotificationResultMongo,
  fetchPendingNotificationsMongo,
  fetchAllTokensMongo,
  fetchSingleCustomerProfileMongo
} from '../../src/utils/mongoService.js';
import { INITIAL_NOTIFICATIONS } from '../../src/data/initialNotifications.js';
import { registerNotificationAndIngestionRoutes } from './ingestionRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const TODAY = getKolkataToday(new Date('2026-11-30T06:00:00Z'));

function createMockExpressApp() {
  const routes = new Map();
  return {
    get(routePath, handler) {
      routes.set(`GET:${routePath}`, handler);
    },
    post(routePath, handler) {
      if (Array.isArray(routePath)) {
        routePath.forEach((p) => routes.set(`POST:${p}`, handler));
      } else {
        routes.set(`POST:${routePath}`, handler);
      }
    },
    delete(routePath, handler) {
      routes.set(`DELETE:${routePath}`, handler);
    },
    async invoke(method, routePath, { params = {}, query = {}, body = {}, headers = {} } = {}) {
      const handler = routes.get(`${method}:${routePath}`);
      if (!handler) throw new Error(`Route not found: ${method}:${routePath}`);
      let statusCode = 200;
      let jsonBody = null;
      const res = {
        status(code) {
          statusCode = code;
          return this;
        },
        json(payload) {
          jsonBody = payload;
          return this;
        }
      };
      await handler({ params, query, body, headers }, res);
      return { statusCode, body: jsonBody };
    }
  };
}

function matchesFilter(doc, filter) {
  if (!filter || typeof filter !== 'object') return true;
  for (const [k, cond] of Object.entries(filter)) {
    if (k === '$and') {
      if (!cond.every((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    if (k === '$or') {
      if (!cond.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    const val = doc[k];
    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
      if ('$exists' in cond) {
        const exists = Object.prototype.hasOwnProperty.call(doc, k) && val !== undefined;
        if (Boolean(cond.$exists) !== exists) return false;
      }
      if ('$nin' in cond) {
        if (cond.$nin.includes(val)) return false;
      }
      if ('$in' in cond) {
        if (!cond.$in.includes(val)) return false;
      }
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

function createInMemoryNotificationModel(initialDocs = []) {
  const rows = initialDocs.map((d) => structuredClone(d));

  function makeCursor(arr) {
    return {
      sort() { return this; },
      maxTimeMS() { return this; },
      lean: async () => structuredClone(arr)
    };
  }

  return {
    _rows: rows,
    getById(id) {
      return rows.find((r) => r.id === id) || null;
    },
    find(filter = {}) {
      return makeCursor(rows.filter((d) => matchesFilter(d, filter)));
    },
    findOne(filter = {}) {
      const found = rows.find((d) => matchesFilter(d, filter)) || null;
      return {
        lean: async () => (found ? structuredClone(found) : null)
      };
    },
    async countDocuments(filter = {}) {
      return rows.filter((d) => matchesFilter(d, filter)).length;
    },
    async findOneAndUpdate(filter, update, options = {}) {
      const idx = rows.findIndex((d) => matchesFilter(d, filter));
      let existing = idx >= 0 ? rows[idx] : null;
      if (!existing) {
        if (!options.upsert) return null;
        existing = {};
      }
      const next = structuredClone(existing);
      if (update.$set) {
        Object.assign(next, structuredClone(update.$set));
      }
      if (update.$inc) {
        for (const [k, delta] of Object.entries(update.$inc)) {
          next[k] = Number(next[k] || 0) + Number(delta);
        }
      }
      if (update.$push) {
        for (const [k, spec] of Object.entries(update.$push)) {
          const arr = Array.isArray(next[k]) ? next[k] : [];
          const toAdd = spec && Array.isArray(spec.$each) ? structuredClone(spec.$each) : [structuredClone(spec)];
          arr.push(...toAdd);
          const sliceN = spec && typeof spec.$slice === 'number' ? spec.$slice : null;
          next[k] = sliceN && sliceN < 0 ? arr.slice(sliceN) : arr;
        }
      }
      if (!next.id) next.id = `notif-${rows.length + 1}`;
      if (idx >= 0) rows[idx] = next;
      else rows.push(next);
      return structuredClone(next);
    },
    async deleteMany(filter = {}) {
      let deleted = 0;
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (matchesFilter(rows[i], filter)) {
          rows.splice(i, 1);
          deleted += 1;
        }
      }
      return { deletedCount: deleted };
    }
  };
}

function buildValidOfficialNotification(overrides = {}) {
  return {
    id: 'tnpsc-verified-2026',
    category: 'tnpsc',
    organization: 'Tamil Nadu Public Service Commission (TNPSC)',
    service: 'TNPSC Combined Civil Services Examination Group II 2026',
    postName: 'Deputy Commercial Tax Officer',
    posts: '500 Posts',
    openingDate: '01-11-2026',
    closingDate: '25-12-2026',
    examDate: '15-02-2027',
    officialNotificationNumber: 'Advt. No. 08/2026',
    officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
    officialNotificationUrl: 'https://tnpsc.gov.in/English/Notification/08_2026',
    detailsLink: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
    applyLink: 'https://apply.tnpscexams.in/apply-now?advt=08-2026',
    sourceKey: 'tnpsc',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    hasSourceIntegrityIssue: false,
    needsOfficialSource: false,
    evidenceClassification: 'VERIFIED_OFFICIAL_NOTICE',
    verifiedBy: 'admin_palani',
    evidenceVerifiedAt: new Date('2026-11-28T10:00:00Z'),
    revisionCount: 1,
    revisionHistory: [{ revisionNo: 1, changeType: 'manual_approve', actor: 'admin_palani', summary: 'Initial approval' }],
    quarantineHistory: [],
    ...overrides
  };
}

function setupRoutes(initialDocs = [], opts = {}) {
  const app = createMockExpressApp();
  const Notification = createInMemoryNotificationModel(initialDocs);
  const env = {
    AUTO_PUBLISH_ENABLED: 'false',
    AUTO_PUBLISH_RESULTS: 'false',
    ...(opts.env || {})
  };
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    mongooseConnection: { readyState: opts.dbReady === false ? 0 : 1 },
    resolveAuthContext: (req) => {
      const token = req.headers?.['x-admin-token'];
      if (token === 'valid-admin-token') {
        return { isAdmin: true, username: 'admin_palani' };
      }
      return { isAdmin: false };
    },
    VERIFIED_ALL_EXAM_NOTIFICATIONS: opts.seedFallback ?? INITIAL_NOTIFICATIONS,
    syncAllVerifiedNotificationsFeed: async () => {},
    env
  });
  return { app, Notification, env };
}

async function withMockFetch(handler, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// ============================================================================
// H-R1: ADMIN SESSION EXPIRY MUST NOT LOOK LIKE EMPTY QUEUES
// ============================================================================
test('H-R1: Structured Admin queue helpers surface 401/403/network errors separately from genuine empty queues and keep fetchJson intact', async () => {
  // 1. Pending queue HTTP 403
  const pend403 = await withMockFetch(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' })
  }), () => fetchPendingNotificationsResultMongo());
  assert.equal(pend403.ok, false);
  assert.equal(pend403.status, 403);
  assert.equal(pend403.authExpired, true);

  // 2. Quarantined queue HTTP 401
  const quar401 = await withMockFetch(async () => ({
    ok: false,
    status: 401,
    json: async () => ({ success: false, error: 'UNAUTHORIZED', message: 'Token expired.' })
  }), () => fetchQuarantinedNotificationsResultMongo());
  assert.equal(quar401.ok, false);
  assert.equal(quar401.status, 401);
  assert.equal(quar401.authExpired, true);

  // 3. Rejected queue HTTP 403
  const rej403 = await withMockFetch(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ success: false, error: 'FORBIDDEN' })
  }), () => fetchRejectedNotificationsResultMongo());
  assert.equal(rej403.ok, false);
  assert.equal(rej403.status, 403);
  assert.equal(rej403.authExpired, true);

  // 4. Ingestion telemetry HTTP 403
  const tel403 = await withMockFetch(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ success: false, error: 'FORBIDDEN' })
  }), () => fetchIngestionStatusResultMongo());
  assert.equal(tel403.ok, false);
  assert.equal(tel403.status, 403);
  assert.equal(tel403.authExpired, true);
  assert.equal(tel403.telemetry, null);

  // 5. Genuine empty queue HTTP 200 + []
  const pendEmpty = await withMockFetch(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ success: true, count: 0, notifications: [] })
  }), () => fetchPendingNotificationsResultMongo());
  assert.equal(pendEmpty.ok, true);
  assert.equal(pendEmpty.status, 200);
  assert.deepEqual(pendEmpty.notifications, []);

  // 6. Queue fetch error state (500 / network error) -> Admin counts show null ('—'), NEVER 0!
  const pendNetErr = await withMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  }, () => fetchPendingNotificationsResultMongo());
  assert.equal(pendNetErr.ok, false);
  assert.equal(pendNetErr.networkError, true);

  const authErrorDash = computeAdminDashboardCounts({
    isAdmin: true,
    isLoading: false,
    publishedList: [],
    pendingList: [],
    quarantinedList: [],
    rejectedList: [],
    queueStates: {
      pending: { status: 'auth_error', authExpired: true, error: 'Session expired' },
      quarantined: { status: 'auth_error', authExpired: true, error: 'Session expired' },
      rejected: { status: 'error', authExpired: false, error: 'Network error' },
      telemetry: { status: 'auth_error', authExpired: true, error: 'Session expired' }
    },
    today: TODAY,
    lang: 'ta'
  });
  assert.equal(authErrorDash.hasQueueAuthError, true);
  assert.equal(authErrorDash.counts.pending, null, '403 pending queue MUST NOT render as 0');
  assert.equal(authErrorDash.counts.quarantine, null, '401 quarantine queue MUST NOT render as 0');
  assert.equal(authErrorDash.counts.rejected, null, 'Fetch-failed rejected queue MUST NOT render as 0');

  // 7. Existing fetchJson() callers regression (backward compatibility preserved)
  const legacyPending403 = await withMockFetch(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ error: 'FORBIDDEN' })
  }), () => fetchPendingNotificationsMongo());
  assert.deepEqual(legacyPending403, []);

  const legacyTokens403 = await withMockFetch(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ error: 'FORBIDDEN' })
  }), () => fetchAllTokensMongo());
  assert.deepEqual(legacyTokens403, []);

  await assert.rejects(
    () => withMockFetch(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: 'BAD_REQUEST', message: 'Invalid phone' })
    }), () => fetchSingleCustomerProfileMongo('9876543210')),
    (err) => err.status === 400 && err.data?.error === 'BAD_REQUEST'
  );
});

test('H-R1: GET /api/notifications rejects invalid Admin token with 401 while keeping public listing unchanged; Reject & Delete require confirmed success', async () => {
  const { app } = setupRoutes([], { seedFallback: INITIAL_NOTIFICATIONS });

  // Invalid Admin token + includeExpired=true -> HTTP 401 (no silent downgrade to seed fallback!)
  const invalidAdminResp = await app.invoke('GET', '/api/notifications', {
    headers: { 'x-admin-token': 'expired-or-fake-token' },
    query: { includeExpired: 'true' }
  });
  assert.equal(invalidAdminResp.statusCode, 401);
  assert.equal(invalidAdminResp.body.success, false);
  assert.equal(invalidAdminResp.body.error, 'ADMIN_SESSION_EXPIRED');

  // adminView=true with missing token -> HTTP 401
  const missingTokenAdminView = await app.invoke('GET', '/api/notifications', {
    query: { includeExpired: 'true', adminView: 'true' }
  });
  assert.equal(missingTokenAdminView.statusCode, 401);
  assert.equal(missingTokenAdminView.body.error, 'ADMIN_SESSION_EXPIRED');

  // No Admin token + normal public listing -> HTTP 200 unchanged
  const publicResp = await app.invoke('GET', '/api/notifications', {});
  assert.equal(publicResp.statusCode, 200);
  assert.ok(Array.isArray(publicResp.body) && publicResp.body.length > 0);

  // Reject 403 & Delete 403 -> structured failure; local state must remain untouched
  const reject403 = await withMockFetch(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' })
  }), () => rejectNotificationResultMongo('p-1'));
  assert.equal(reject403.success, false);
  assert.equal(reject403.status, 403);
  assert.equal(reject403.authExpired, true);
  assert.equal(formatAdminMutationError(reject403, 'ta').isAuthError, true);

  const delete403 = await withMockFetch(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' })
  }), () => deleteNotificationResultMongo('n-1'));
  assert.equal(delete403.success, false);
  assert.equal(delete403.status, 403);
  assert.equal(delete403.authExpired, true);

  // Reject success & Delete success -> confirmed success
  const rejectOk = await withMockFetch(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ success: true, message: 'Rejected' })
  }), () => rejectNotificationResultMongo('p-1', 'Duplicate'));
  assert.equal(rejectOk.success, true);

  const deleteOk = await withMockFetch(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ success: true, message: 'Deleted' })
  }), () => deleteNotificationResultMongo('n-1'));
  assert.equal(deleteOk.success, true);

  // Verify NotificationTables.jsx wires session-expired banner and guards Reject/Delete state updates behind res.success
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationTables.jsx'), 'utf8');
  assert.match(tablesSrc, /admin-session-expired-banner/);
  assert.match(tablesSrc, /rejectNotificationResultCloud\(id\)[\s\S]{0,200}if \(!res \|\| !res\.success\)/);
  assert.match(tablesSrc, /deleteNotificationResultCloud\(id\)[\s\S]{0,200}if \(!res \|\| !res\.success\)/);
});

// ============================================================================
// M-R1: CORRECT QUEUE COUNTS AFTER APPROVE / REJECT / REMEDIATE + RECONCILIATION
// ============================================================================
test('M-R1: Live queue counts drop immediately (5 -> 4) despite stale telemetry, and published breakdown reconciles with legacy diagnostics', async () => {
  const readyQueues = {
    pending: { status: 'ready', authExpired: false, error: '' },
    quarantined: { status: 'ready', authExpired: false, error: '' },
    rejected: { status: 'ready', authExpired: false, error: '' },
    telemetry: { status: 'ready', authExpired: false, error: '' }
  };
  const makeItems = (prefix, n) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i + 1}`, service: `${prefix} ${i + 1}` }));
  const staleTelemetry = { status: 'ok', counts: { pending: 5, quarantined: 5, rejected: 5, published: 10 } };

  // Pending 5 -> approve/reject -> 4 (even though stale telemetry still reports 5!)
  const afterPending4 = computeAdminDashboardCounts({
    isAdmin: true,
    isLoading: false,
    pendingList: makeItems('p', 4),
    quarantinedList: makeItems('q', 5),
    rejectedList: makeItems('r', 2),
    queueStates: readyQueues,
    ingestionTelemetry: staleTelemetry,
    today: TODAY
  });
  assert.equal(afterPending4.counts.pending, 4, 'Live pending count must drop 5 -> 4 even with stale telemetry=5');
  assert.equal(afterPending4.counts.rejected, 2, 'Live rejected count must reflect live list=2, not Math.max with stale telemetry=5');

  // Quarantine 5 -> remediate -> 4 (even with stale telemetry=5 and telemetry failure!)
  const afterQuarantine4 = computeAdminDashboardCounts({
    isAdmin: true,
    isLoading: false,
    pendingList: makeItems('p', 5),
    quarantinedList: makeItems('q', 4),
    rejectedList: [],
    queueStates: { ...readyQueues, telemetry: { status: 'error', authExpired: false, error: 'Telemetry failed' } },
    ingestionTelemetry: staleTelemetry,
    today: TODAY
  });
  assert.equal(afterQuarantine4.counts.quarantine, 4, 'Live quarantine count must drop 5 -> 4');
  assert.equal(afterQuarantine4.counts.rejected, 0, 'Genuine empty ready queue must be 0');

  // Published breakdown reconciliation including duplicates, legacy rejected, and legacy quarantined records
  const verifiedDoc = buildValidOfficialNotification({ id: 'rec-verified' });
  const duplicateVerified = buildValidOfficialNotification({ id: 'rec-verified', updatedAt: new Date('2026-11-29T12:00:00Z') });
  const reviewDoc = buildValidOfficialNotification({ id: 'rec-review', isVerified: false, sourceIntegrityVerified: false, officialPdfUrl: '' });
  const closedDoc = buildValidOfficialNotification({ id: 'rec-closed', openingDate: '01-01-2025', closingDate: '15-01-2025', examDate: '10-02-2025' });
  const legacyRejDoc = buildValidOfficialNotification({ id: 'rec-legacy-rej', ingestionStatus: '', status: 'rejected', isVerified: false });
  const legacyQuarDoc = buildValidOfficialNotification({ id: 'rec-legacy-quar', ingestionStatus: '', quarantineReason: 'OLD_FLAG', isVerified: false });

  const { app } = setupRoutes([verifiedDoc, duplicateVerified, reviewDoc, closedDoc, legacyRejDoc, legacyQuarDoc]);
  const telemetryResp = await app.invoke('GET', '/api/notifications/ingestion-status', {
    headers: { 'x-admin-token': 'valid-admin-token' }
  });
  assert.equal(telemetryResp.statusCode, 200);
  const c = telemetryResp.body.counts;
  const d = telemetryResp.body.publishedDiagnostics;
  assert.equal(c.published, 5);
  assert.equal(c.verified, 1);
  assert.equal(c.reviewNeeded, 1);
  assert.equal(c.closed, 1);
  assert.equal(d.legacyRejectedInPublished, 1);
  assert.equal(d.legacyQuarantinedInPublished, 1);
  assert.equal(d.excludedLegacyCount, 2);
  assert.equal(c.verified + c.reviewNeeded + c.closed + d.excludedLegacyCount, c.published);

  // Exact frontend parity via shared classifyPublishedBreakdown
  const feBreakdown = classifyPublishedBreakdown([verifiedDoc, duplicateVerified, reviewDoc, closedDoc, legacyRejDoc, legacyQuarDoc], TODAY, 'en');
  assert.equal(feBreakdown.totalPublished, c.published);
  assert.equal(feBreakdown.verified, c.verified);
  assert.equal(feBreakdown.reviewNeeded, c.reviewNeeded);
  assert.equal(feBreakdown.closed, c.closed);
  assert.deepEqual(feBreakdown.diagnostics, d);
});

// ============================================================================
// M-R2: PREVENT sourceKey REASSIGNMENT ON POST /api/notifications
// ============================================================================
test('M-R2: POST /api/notifications preserves existing sourceKey across omitted/empty/null and rejects reassignment with SOURCE_KEY_CHANGE_FORBIDDEN', async () => {
  const tnpscDoc = buildValidOfficialNotification({ id: 'edit-sk-tnpsc', sourceKey: 'tnpsc' });

  const baseBody = {
    id: 'edit-sk-tnpsc',
    organization: tnpscDoc.organization,
    service: tnpscDoc.service,
    officialNotificationNumber: tnpscDoc.officialNotificationNumber,
    officialPdfUrl: tnpscDoc.officialPdfUrl,
    detailsLink: tnpscDoc.detailsLink,
    applyLink: tnpscDoc.applyLink,
    openingDate: tnpscDoc.openingDate,
    closingDate: tnpscDoc.closingDate,
    examDate: tnpscDoc.examDate
  };

  // 1. Omitted -> preserved
  const { app: appOmit, Notification: NOmit } = setupRoutes([structuredClone(tnpscDoc)]);
  const rOmit = await appOmit.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { ...baseBody }
  });
  assert.equal(rOmit.statusCode, 200);
  assert.equal(NOmit.getById('edit-sk-tnpsc').sourceKey, 'tnpsc');

  // 2. Empty string -> preserved
  const { app: appEmpty, Notification: NEmpty } = setupRoutes([structuredClone(tnpscDoc)]);
  const rEmpty = await appEmpty.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { ...baseBody, sourceKey: '' }
  });
  assert.equal(rEmpty.statusCode, 200);
  assert.equal(NEmpty.getById('edit-sk-tnpsc').sourceKey, 'tnpsc');

  // 3. null -> preserved
  const { app: appNull, Notification: NNull } = setupRoutes([structuredClone(tnpscDoc)]);
  const rNull = await appNull.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { ...baseBody, sourceKey: null }
  });
  assert.equal(rNull.statusCode, 200);
  assert.equal(NNull.getById('edit-sk-tnpsc').sourceKey, 'tnpsc');

  // 4. Same sourceKey ('tnpsc') -> succeeds
  const { app: appSame, Notification: NSame } = setupRoutes([structuredClone(tnpscDoc)]);
  const rSame = await appSame.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { ...baseBody, sourceKey: 'tnpsc' }
  });
  assert.equal(rSame.statusCode, 200);
  assert.equal(NSame.getById('edit-sk-tnpsc').sourceKey, 'tnpsc');

  // 5. Different registered sourceKey ('upsc_active') -> HTTP 400 SOURCE_KEY_CHANGE_FORBIDDEN
  const { app: appSwitch, Notification: NSwitch } = setupRoutes([structuredClone(tnpscDoc)]);
  const rSwitch = await appSwitch.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { ...baseBody, sourceKey: 'upsc_active' }
  });
  assert.equal(rSwitch.statusCode, 400);
  assert.equal(rSwitch.body.error, 'SOURCE_KEY_CHANGE_FORBIDDEN');
  assert.equal(NSwitch.getById('edit-sk-tnpsc').sourceKey, 'tnpsc');

  // 6. Unregistered sourceKey on existing record -> HTTP 400 SOURCE_KEY_CHANGE_FORBIDDEN
  const rUnreg = await appSwitch.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { ...baseBody, sourceKey: 'fake_unregistered_source' }
  });
  assert.equal(rUnreg.statusCode, 400);
  assert.equal(rUnreg.body.error, 'SOURCE_KEY_CHANGE_FORBIDDEN');

  // 7. Existing tnpsc + mismatched UPSC hosts -> HTTP 400 rejected!
  const rHostMismatch = await appSwitch.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      ...baseBody,
      sourceKey: '',
      officialPdfUrl: 'https://upsc.gov.in/sites/default/files/Exam-2026.pdf',
      detailsLink: 'https://upsc.gov.in/sites/default/files/Exam-2026.pdf',
      applyLink: 'https://upsconline.nic.in/upsc/OTRP/index.php'
    }
  });
  assert.equal(rHostMismatch.statusCode, 400);
  assert.equal(NSwitch.getById('edit-sk-tnpsc').detailsLink, tnpscDoc.detailsLink);

  // 8. New record creation backward compatibility
  const { app: appNew } = setupRoutes([]);
  const rNew = await appNew.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { ...baseBody, id: 'brand-new-tnpsc-1', sourceKey: 'tnpsc', ingestionStatus: 'pending_review' }
  });
  assert.equal(rNew.statusCode, 200);
  assert.equal(rNew.body.notification.sourceKey, 'tnpsc');
});

// ============================================================================
// M-R3: HARD URL VALIDATION MUST NEVER BE BYPASSED + SAFE FRONTEND detailsLink
// ============================================================================
test('M-R3: Unsafe URLs are ALWAYS rejected (even with clientForcedUnverified/IntegrityIssue=true) and UI guards detailsLink anchors', async () => {
  const existing = buildValidOfficialNotification({ id: 'url-sec-1' });
  const { app, Notification } = setupRoutes([existing]);

  const unsafeUrls = [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    '//untrusted.example/notice.pdf',
    'http://untrusted.example/notice',
    'not-a-valid-url',
    'https://user:pass@tnpsc.gov.in/Document/08_2026.pdf',
    'https://tnpsc.gov.in/redirect?url=https://evil.example/phish',
    'https://www.sarkariresult.com/tnpsc-notice'
  ];

  for (const badUrl of unsafeUrls) {
    // 1. Even with clientForcedUnverified (isVerified: false) -> MUST reject 400
    const rUnverified = await app.invoke('POST', '/api/notifications', {
      headers: { 'x-admin-token': 'valid-admin-token' },
      body: {
        id: 'url-sec-1',
        service: 'Attempt unsafe detailsLink',
        detailsLink: badUrl,
        isVerified: false
      }
    });
    assert.equal(rUnverified.statusCode, 400, `isVerified:false must NOT bypass unsafe detailsLink: ${badUrl}`);
    assert.equal(rUnverified.body.error, 'UNSAFE_URL_REJECTED');

    // 2. Even with clientForcedIntegrityIssue (hasSourceIntegrityIssue: true) -> MUST reject 400
    const rIssue = await app.invoke('POST', '/api/notifications', {
      headers: { 'x-admin-token': 'valid-admin-token' },
      body: {
        id: 'url-sec-1',
        service: 'Attempt unsafe applyLink',
        applyLink: badUrl,
        hasSourceIntegrityIssue: true
      }
    });
    assert.equal(rIssue.statusCode, 400, `hasSourceIntegrityIssue:true must NOT bypass unsafe applyLink: ${badUrl}`);
    assert.equal(rIssue.body.error, 'UNSAFE_URL_REJECTED');
  }

  // Existing DB record must remain 100% untouched after all rejected attacks
  const preserved = Notification.getById('url-sec-1');
  assert.equal(preserved.detailsLink, existing.detailsLink);
  assert.equal(preserved.applyLink, existing.applyLink);
  assert.equal(preserved.isVerified, true);

  // Valid official HTTPS URL accepted
  const rValid = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'url-sec-1',
      organization: existing.organization,
      service: existing.service,
      officialNotificationNumber: existing.officialNotificationNumber,
      officialPdfUrl: existing.officialPdfUrl,
      detailsLink: existing.detailsLink,
      applyLink: existing.applyLink,
      openingDate: existing.openingDate,
      closingDate: existing.closingDate,
      examDate: existing.examDate
    }
  });
  assert.equal(rValid.statusCode, 200);

  // Frontend anchor safety: isSafeHttpUrl blocks all unsafe schemes/malformed/credentials/protocol-relative
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,hi'), false);
  assert.equal(isSafeHttpUrl('file:///etc/passwd'), false);
  assert.equal(isSafeHttpUrl('//untrusted.example/x'), false);
  assert.equal(isSafeHttpUrl('https://user:pass@tnpsc.gov.in/doc.pdf'), false);
  assert.equal(isSafeHttpUrl('not a url'), false);
  assert.equal(isSafeHttpUrl('https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf'), true);

  // Verify NotificationTables.jsx guards both detailsLink anchors with isSafeHttpUrl and rel="noopener noreferrer"
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationTables.jsx'), 'utf8');
  assert.match(tablesSrc, /\{isSafeHttpUrl\(notif\.detailsLink\) && \([\s\S]{0,200}rel="noopener noreferrer"/);
  assert.match(tablesSrc, /\{isSafeHttpUrl\(cand\.detailsLink\) && \([\s\S]{0,200}rel="noopener noreferrer"/);
});

// ============================================================================
// L-R1: NORMALIZE REJECT REASON
// ============================================================================
test('L-R1: POST /api/notifications/:id/reject normalizes reason via sanitizeAuditNote across all input types', async () => {
  const cases = [
    ['normal string', '  Duplicate advertisement  ', 'Duplicate advertisement'],
    ['>300 chars', 'R'.repeat(420), 'R'.repeat(300)],
    ['whitespace-only', '   \t\n  ', 'Rejected by Admin review'],
    ['null', null, 'Rejected by Admin review'],
    ['undefined', undefined, 'Rejected by Admin review'],
    ['object', { injected: true }, 'Rejected by Admin review'],
    ['array', ['a', 'b'], 'Rejected by Admin review'],
    ['number', 99999, 'Rejected by Admin review']
  ];

  for (const [label, inputReason, expected] of cases) {
    const qDoc = buildValidOfficialNotification({
      id: 'rej-norm-1',
      ingestionStatus: 'quarantined',
      quarantineReason: 'BAD_DOC',
      isVerified: false
    });
    const { app, Notification } = setupRoutes([qDoc]);
    const resp = await app.invoke('POST', '/api/notifications/:id/reject', {
      headers: { 'x-admin-token': 'valid-admin-token' },
      params: { id: 'rej-norm-1' },
      body: inputReason === undefined ? {} : { reason: inputReason }
    });
    assert.equal(resp.statusCode, 200, `${label} must succeed`);
    const stored = Notification.getById('rej-norm-1');
    assert.equal(stored.rejectedReason, expected, `${label} rejectedReason mismatch`);
    assert.equal(String(stored.rejectedReason).includes('[object Object]'), false);
    assert.equal(stored.quarantineHistory[0].auditNote, expected, `${label} quarantineHistory.auditNote mismatch`);
  }
});

// ============================================================================
// L-R2: ALIGN detailsLink FRONTEND / BACKEND VALIDATION & PATHNAME PDF CHECK
// ============================================================================
test('L-R2: Shared detailsLink policy aligns frontend & backend for generic listings, query-string PDFs, fake PDFs, non-HTTPS, third-party', async () => {
  // Generic listing paths blocked
  for (const badDetails of [
    'https://tnpsc.gov.in/notifications',
    'https://ssc.gov.in/notices',
    'https://opportunities.rbi.org.in/vacancies',
    'https://tnpsc.gov.in/results',
    'https://www.newindia.co.in/recruitments/list',
    'http://tnpsc.gov.in/Document/08_2026.pdf',
    'https://www.sarkariresult.com/notice.pdf'
  ]) {
    const pol = evaluateOfficialNoticeDetailsUrlPolicy(badDetails);
    assert.equal(pol.valid, false, `detailsLink must be blocked: ${badDetails}`);
    // Frontend sync helper must NEVER sync invalid detailsLink
    const synced = syncLegacyGenericDetailsLink({ detailsLink: 'https://tnpsc.gov.in/' }, 'officialPdfUrl', badDetails);
    assert.equal(synced.detailsLink, 'https://tnpsc.gov.in/');
  }

  // Valid official notice URL, official PDF, and PDF with query string (?download=1)
  assert.equal(evaluateOfficialNoticeDetailsUrlPolicy('https://tnpsc.gov.in/English/Notification/08_2026').valid, true);
  assert.equal(evaluateOfficialNoticeDetailsUrlPolicy('https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf').isPdf, true);
  assert.equal(isSafePdfPathnameUrl('https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf?download=1'), true);
  assert.equal(evaluateOfficialNoticeDetailsUrlPolicy('https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf?download=1').valid, true);

  // Query string ?x=fake.pdf with non-PDF pathname MUST NOT count as PDF
  assert.equal(isSafePdfPathnameUrl('https://tnpsc.gov.in/English/Notification/08_2026?x=fake.pdf'), false);
  assert.equal(evaluateOfficialNoticeDetailsUrlPolicy('https://tnpsc.gov.in/English/Notification/08_2026?x=fake.pdf').isPdf, false);

  // Frontend CTA parity: /recruitments/list or /notifications on detailsLink blocks Apply CTA
  const enrichedGenericDetails = enrichNotificationWithDateStatus(
    buildValidOfficialNotification({ detailsLink: 'https://tnpsc.gov.in/notifications' }),
    TODAY,
    { lang: 'en' }
  );
  assert.equal(enrichedGenericDetails.isGenericNoticeUrl, true);
  assert.equal(enrichedGenericDetails.canShowApplyCta, false);

  // Backend parity: /recruitments/list detailsLink rejected on resolve-evidence
  // (even if existing doc had a prior officialNotificationUrl, an explicitly submitted bad detailsLink is NEVER silently masked)
  const qDoc = buildValidOfficialNotification({
    id: 'q-details-list',
    sourceKey: 'niacl_careers',
    detailsLink: 'https://www.newindia.co.in/',
    officialPdfUrl: '',
    officialNotificationUrl: 'https://www.newindia.co.in/portal/advt-old-2025',
    ingestionStatus: 'quarantined',
    quarantineReason: 'GENERIC_DETAILS',
    isVerified: false
  });
  const { app } = setupRoutes([qDoc]);
  const resBadList = await app.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-details-list' },
    body: {
      organization: 'NIACL',
      service: 'NIACL AO Recruitment 2026',
      officialNotificationNumber: 'Advt. 01/2026',
      officialPdfUrl: '',
      officialNotificationUrl: '',
      detailsLink: 'https://www.newindia.co.in/recruitments/list',
      applyLink: 'https://ibpsonline.ibps.in/niaclao26/',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      confirmRemediation: true
    }
  });
  assert.equal(resBadList.statusCode, 400);
  assert.ok(resBadList.body.reasons.includes('DETAILS_LINK:GENERIC_LISTING_PAGE'));
});

// ============================================================================
// L-R3: ALLOW SAFE PARTIAL METADATA EDITS FOR pending_review
// ============================================================================
test('L-R3: Safe metadata-only edits on pending_review succeed fail-closed while invalid URLs/dates remain blocked', async () => {
  const pendingNoDates = {
    id: 'pend-partial-1',
    category: 'other',
    organization: 'Legacy Dept',
    service: 'Pending Recruitment Draft 2026',
    postName: 'Junior Officer',
    posts: '100 Posts',
    openingDate: '',
    closingDate: '',
    examDate: '',
    detailsLink: 'https://tnpsc.gov.in/',
    applyLink: '',
    ingestionStatus: 'pending_review',
    status: 'under_review',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    revisionCount: 1,
    revisionHistory: [{ revisionNo: 1, changeType: 'ingested', actor: 'system', summary: 'Ingested' }],
    quarantineHistory: [{ previousQuarantineReason: 'OLD', remediatedBy: 'admin_palani', movedToStatus: 'pending_review' }]
  };
  const verifiedPublished = buildValidOfficialNotification({ id: 'pub-verified-intact' });
  const { app, Notification } = setupRoutes([pendingNoDates, verifiedPublished]);

  // 1. Category-only update on pending_review without dates -> ALLOWED, stays unverified!
  const catRes = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'pend-partial-1',
      service: pendingNoDates.service,
      category: 'tnpsc'
    }
  });
  assert.equal(catRes.statusCode, 200);
  assert.equal(catRes.body.notification.category, 'tnpsc');
  assert.equal(catRes.body.notification.ingestionStatus, 'pending_review');
  assert.equal(catRes.body.notification.isVerified, false);
  assert.equal(catRes.body.notification.sourceIntegrityVerified, false);
  assert.equal(catRes.body.notification.applicationDatesVerified, false);
  assert.equal(catRes.body.notification.canShowApplyCta, false);

  // 2. Organization + safe metadata update -> ALLOWED, audit history preserved!
  const orgRes = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'pend-partial-1',
      service: pendingNoDates.service,
      organization: 'Tamil Nadu Public Service Commission (TNPSC)',
      postName: 'Assistant Section Officer',
      auditNote: 'Fixed department name pending official dates'
    }
  });
  assert.equal(orgRes.statusCode, 200);
  const stored = Notification.getById('pend-partial-1');
  assert.equal(stored.organization, 'Tamil Nadu Public Service Commission (TNPSC)');
  assert.equal(stored.revisionCount, 3);
  assert.equal(stored.revisionHistory.length, 3);
  assert.equal(stored.quarantineHistory.length, 1);

  // 3. pending_review + invalid URL -> REJECTED 400
  const badUrlRes = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'pend-partial-1',
      service: pendingNoDates.service,
      detailsLink: 'http://evil-untrusted.example/notice'
    }
  });
  assert.equal(badUrlRes.statusCode, 400);
  assert.equal(badUrlRes.body.error, 'UNSAFE_URL_REJECTED');

  // 4. pending_review + malformed/reversed dates -> REJECTED 400
  const badDateRes = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'pend-partial-1',
      service: pendingNoDates.service,
      openingDate: '25-12-2026',
      closingDate: '01-12-2026'
    }
  });
  assert.equal(badDateRes.statusCode, 400);

  // 5. Existing published verified record still strictly protected
  assert.equal(Notification.getById('pub-verified-intact').isVerified, true);
});

// ============================================================================
// L-R4: DETERMINISTIC DUPLICATE TIE-BREAKER
// ============================================================================
test('L-R4: deduplicateNotificationsById resolves newer/older/equal/missing/invalid updatedAt deterministically without mutating input', () => {
  // 1. Newer updatedAt wins regardless of order; older loses
  const older = { id: 'dup-1', _id: '650000000000000000000001', title: 'Older', updatedAt: '2026-11-20T10:00:00Z' };
  const newer = { id: 'dup-1', _id: '650000000000000000000002', title: 'Newer', updatedAt: '2026-11-25T10:00:00Z' };
  const input1 = [older, newer];
  const snapshot1 = structuredClone(input1);
  assert.equal(deduplicateNotificationsById(input1)[0].title, 'Newer');
  assert.equal(deduplicateNotificationsById([newer, older])[0].title, 'Newer');
  assert.deepEqual(input1, snapshot1, 'Input array must never be mutated');

  // 2. Equal updatedAt -> deterministic _id DESC tie-breaker
  const eqLowId = { id: 'dup-eq', _id: '650000000000000000000010', title: 'LowId', updatedAt: '2026-11-25T10:00:00Z' };
  const eqHighId = { id: 'dup-eq', _id: '650000000000000000000099', title: 'HighId', updatedAt: '2026-11-25T10:00:00Z' };
  assert.equal(deduplicateNotificationsById([eqLowId, eqHighId])[0].title, 'HighId');
  assert.equal(deduplicateNotificationsById([eqHighId, eqLowId])[0].title, 'HighId');

  // 3. Equal updatedAt without _id -> preserves first-seen (matching MongoDB sort order)
  const firstSeen = { id: 'dup-noid', title: 'First', updatedAt: '2026-11-25T10:00:00Z' };
  const secondSeen = { id: 'dup-noid', title: 'Second', updatedAt: '2026-11-25T10:00:00Z' };
  assert.equal(deduplicateNotificationsById([firstSeen, secondSeen])[0].title, 'First');

  // 4. Missing & invalid updatedAt -> valid timestamp beats missing/invalid
  const missingTs = { id: 'dup-ts', _id: '650000000000000000000099', title: 'MissingTs' };
  const invalidTs = { id: 'dup-ts', _id: '650000000000000000000098', title: 'InvalidTs', updatedAt: 'not-a-date' };
  const validTs = { id: 'dup-ts', _id: '650000000000000000000001', title: 'ValidTs', updatedAt: '2026-11-01T00:00:00Z' };
  assert.equal(deduplicateNotificationsById([missingTs, invalidTs, validTs])[0].title, 'ValidTs');
  assert.equal(deduplicateNotificationsById([validTs, missingTs, invalidTs])[0].title, 'ValidTs');

  // 5. Distinct IDs preserved
  const distinct = deduplicateNotificationsById([
    { id: 'a', title: 'A' },
    { id: 'b', title: 'B' },
    { id: 'a', title: 'A2', updatedAt: '2026-11-28T00:00:00Z' }
  ]);
  assert.equal(distinct.length, 2);
  assert.deepEqual(distinct.map((x) => x.id), ['a', 'b']);
  assert.equal(distinct[0].title, 'A2');
});
