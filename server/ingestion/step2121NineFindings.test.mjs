import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getKolkataToday,
  isSafeHttpsUrl,
  resolveSafeNotificationCardLink,
  isSafePdfPathnameUrl,
  isApprovedOfficialHost,
  isBlockedLocalOrInternalHost,
  evaluateOfficialNoticeDetailsUrlPolicy,
  evaluateDirectApplyUrlPolicy,
  enrichNotificationWithDateStatus,
  computeAdminDashboardCounts,
  formatAdminMutationError,
  createRequestVersionTracker,
  createInFlightActionLock,
  resolveNotificationDateForSave
} from '../../src/utils/notificationDateHelper.js';
import {
  fetchNotificationsResultMongo,
  fetchPendingNotificationsResultMongo,
  fetchQuarantinedNotificationsResultMongo,
  fetchRejectedNotificationsResultMongo,
  fetchIngestionStatusResultMongo,
  approveNotificationResultMongo,
  rejectNotificationResultMongo,
  deleteNotificationResultMongo
} from '../../src/utils/mongoService.js';
import { INITIAL_NOTIFICATIONS } from '../../src/data/initialNotifications.js';
import {
  registerNotificationAndIngestionRoutes,
  parseAdminAuthHeaders
} from './ingestionRoutes.js';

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
      if ('$ne' in cond) {
        if (val === cond.$ne) return false;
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

function createInMemoryNotificationModel(initialDocs = [], opts = {}) {
  const rows = initialDocs.map((d) => structuredClone(d));
  const throwOnFind = Boolean(opts.throwOnFind);
  const throwOnCount = Boolean(opts.throwOnCount);
  const errorMsg = opts.errorMsg || 'mongodb+srv://secret_user:secret_pass@cluster0.example.net/akesevai timeout';

  function makeCursor(arr) {
    return {
      sort() { return this; },
      maxTimeMS() { return this; },
      lean: async () => {
        if (throwOnFind) throw new Error(errorMsg);
        return structuredClone(arr);
      }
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
      if (throwOnCount) throw new Error(errorMsg);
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
    notificationDate: '01-11-2026',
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
  const Notification = createInMemoryNotificationModel(initialDocs, opts);
  const mongooseConn = { readyState: opts.dbReady === false ? 0 : 1 };
  const validTokens = new Set(['valid-admin-token', 'valid-bearer-token']);
  const env = {
    AUTO_PUBLISH_ENABLED: 'false',
    AUTO_PUBLISH_RESULTS: 'false',
    ...(opts.env || {})
  };
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    mongooseConnection: mongooseConn,
    resolveAuthContext: (req) => {
      const parsed = parseAdminAuthHeaders(req?.headers);
      if (parsed.token && validTokens.has(parsed.token)) {
        return { isAdmin: true, username: 'admin_palani', role: 'admin' };
      }
      return { isAdmin: false, role: 'anonymous' };
    },
    VERIFIED_ALL_EXAM_NOTIFICATIONS: opts.seedFallback ?? INITIAL_NOTIFICATIONS,
    syncAllVerifiedNotificationsFeed: async () => {},
    env
  });
  return { app, Notification, mongooseConn, env };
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
// M-201: MALFORMED JSON / HTML RESPONSE MUST NEVER COLLAPSE TO EMPTY QUEUE
// ============================================================================
test('M-201: Queue & feed clients separate valid JSON, genuine empty queue, malformed JSON, HTML 200, 401, 403, and 500', async () => {
  // 1. Valid JSON response
  const validPending = await withMockFetch(async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json; charset=utf-8' }),
    json: async () => ({ success: true, count: 1, notifications: [{ id: 'p-1', service: 'TNPSC Notice' }] })
  }), () => fetchPendingNotificationsResultMongo());
  assert.equal(validPending.ok, true);
  assert.equal(validPending.malformedResponse, false);
  assert.equal(validPending.notifications.length, 1);

  // 2. Genuine empty valid queue
  const emptyQueue = await withMockFetch(async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ success: true, count: 0, notifications: [] })
  }), () => fetchQuarantinedNotificationsResultMongo());
  assert.equal(emptyQueue.ok, true);
  assert.equal(emptyQueue.malformedResponse, false);
  assert.deepEqual(emptyQueue.notifications, []);

  // 3. Malformed JSON (HTTP 200 where res.json() throws SyntaxError)
  const malformedQueue = await withMockFetch(async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => { throw new SyntaxError('Unexpected token < in JSON'); }
  }), () => fetchPendingNotificationsResultMongo());
  assert.equal(malformedQueue.ok, false);
  assert.equal(malformedQueue.malformedResponse, true);
  assert.equal(malformedQueue.code, 'MALFORMED_JSON_RESPONSE');
  assert.equal(formatAdminMutationError(malformedQueue, 'ta').isMalformedResponse, true);

  // 3b. HTTP 200 JSON missing notifications array (shape corruption)
  const badShapeQueue = await withMockFetch(async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ success: true, unexpected: true })
  }), () => fetchRejectedNotificationsResultMongo());
  assert.equal(badShapeQueue.ok, false);
  assert.equal(badShapeQueue.malformedResponse, true);
  assert.equal(badShapeQueue.code, 'MALFORMED_JSON_RESPONSE');

  // 4. HTML response instead of JSON (HTTP 200 proxy/error page)
  const htmlPending = await withMockFetch(async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
    json: async () => { throw new SyntaxError('Unexpected token <'); }
  }), () => fetchPendingNotificationsResultMongo());
  assert.equal(htmlPending.ok, false);
  assert.equal(htmlPending.malformedResponse, true);
  assert.equal(htmlPending.code, 'MALFORMED_JSON_RESPONSE');

  const htmlPublished = await withMockFetch(async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'text/html' }),
    json: async () => { throw new SyntaxError('Unexpected token <'); }
  }), () => fetchNotificationsResultMongo('all', 'all', { includeExpired: true, adminView: true }));
  assert.equal(htmlPublished.ok, false);
  assert.equal(htmlPublished.malformedResponse, true);
  assert.equal(htmlPublished.code, 'MALFORMED_JSON_RESPONSE');

  // 5. HTTP 401
  const res401 = await withMockFetch(async () => ({
    ok: false,
    status: 401,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ success: false, error: 'ADMIN_SESSION_EXPIRED' })
  }), () => fetchPendingNotificationsResultMongo());
  assert.equal(res401.ok, false);
  assert.equal(res401.status, 401);
  assert.equal(res401.authExpired, true);
  assert.equal(res401.malformedResponse, false);

  // 6. HTTP 403
  const res403 = await withMockFetch(async () => ({
    ok: false,
    status: 403,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ success: false, error: 'FORBIDDEN' })
  }), () => fetchQuarantinedNotificationsResultMongo());
  assert.equal(res403.ok, false);
  assert.equal(res403.status, 403);
  assert.equal(res403.authExpired, true);

  // 7. HTTP 500
  const res500 = await withMockFetch(async () => ({
    ok: false,
    status: 500,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ success: false, error: 'INTERNAL_ERROR' })
  }), () => fetchRejectedNotificationsResultMongo());
  assert.equal(res500.ok, false);
  assert.equal(res500.status, 500);
  assert.equal(res500.authExpired, false);
  assert.equal(res500.malformedResponse, false);

  // Frontend dashboard state separation: malformed error -> null ('—'), NEVER 0; genuine empty -> 0
  const errorDash = computeAdminDashboardCounts({
    isAdmin: true,
    isLoading: false,
    publishedList: [{ id: 'existing-pub' }],
    pendingList: [{ id: 'existing-valid-pending' }],
    queueStates: {
      pending: { status: 'error', authExpired: false, error: 'Malformed server response' },
      quarantined: { status: 'ready', authExpired: false, error: '' },
      rejected: { status: 'ready', authExpired: false, error: '' },
      telemetry: { status: 'ready', authExpired: false, error: '' }
    },
    today: TODAY
  });
  assert.equal(errorDash.counts.pending, null, 'Malformed pending response must render error (null), not 0');
  assert.equal(errorDash.counts.quarantine, 0, 'Genuine ready empty queue renders 0');
});

// ============================================================================
// M-202: DUPLICATE CLICKS, STALE RESPONSES & APPROVE CONTRACT
// ============================================================================
test('M-202: Per-item in-flight locks, stale response ordering guard, Approve contract, and backend reject idempotency', async () => {
  // 1. Per-item in-flight action lock prevents double-click Approve / Reject / Delete
  const lock = createInFlightActionLock();
  assert.equal(lock.tryAcquire('notif-1', 'approve'), true);
  assert.equal(lock.tryAcquire('notif-1', 'approve'), false, 'Double-click Approve must be blocked');
  assert.equal(lock.tryAcquire('notif-1', 'reject'), false, 'Concurrent Reject on locked item must be blocked');
  assert.equal(lock.tryAcquire('notif-2', 'delete'), true, 'Distinct item can run independently');
  assert.equal(lock.tryAcquire('notif-2', 'delete'), false, 'Double-click Delete must be blocked');
  lock.release('notif-1');
  assert.equal(lock.tryAcquire('notif-1', 'reject'), true, 'Lock releases cleanly after failure/completion');
  assert.equal(lock.tryAcquire('notif-1', 'reject'), false, 'Double-click Reject must be blocked');
  lock.release('notif-1');
  lock.release('notif-2');

  // 2. Stale response after a newer response is discarded by version tracker
  const tracker = createRequestVersionTracker();
  const v1 = tracker.next('queues');
  const v2 = tracker.next('queues');
  assert.equal(tracker.isLatest('queues', v2), true);
  assert.equal(tracker.isLatest('queues', v1), false, 'Stale older response must NOT overwrite newer UI state');

  // 3. Approve endpoint method, URL encoding, and response contract
  let capturedUrl = '';
  let capturedMethod = '';
  const approveOk = await withMockFetch(async (url, opts) => {
    capturedUrl = String(url);
    capturedMethod = opts?.method || 'GET';
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ success: true, message: 'Approved', notification: { id: 'id/with space', ingestionStatus: 'published' } })
    };
  }, () => approveNotificationResultMongo('id/with space'));
  assert.equal(capturedMethod, 'POST');
  assert.match(capturedUrl, /\/notifications\/id%2Fwith%20space\/approve$/);
  assert.equal(approveOk.success, true);

  // 4. API failure after click (network / 403 / 500) -> success: false (never mislabeled as success)
  const approveNetFail = await withMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  }, () => approveNotificationResultMongo('p-1'));
  assert.equal(approveNetFail.success, false);
  assert.equal(approveNetFail.networkError, true);
  assert.equal(formatAdminMutationError(approveNetFail, 'en').isNetworkError, true);
  assert.equal(formatAdminMutationError(approveNetFail, 'en').isAuthError, false);

  const rejectFail = await withMockFetch(async () => ({
    ok: false,
    status: 500,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ success: false, error: 'INTERNAL_ERROR' })
  }), () => rejectNotificationResultMongo('p-1'));
  assert.equal(rejectFail.success, false);

  const deleteFail = await withMockFetch(async () => ({
    ok: false,
    status: 403,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ success: false, error: 'FORBIDDEN' })
  }), () => deleteNotificationResultMongo('n-1'));
  assert.equal(deleteFail.success, false);
  assert.equal(deleteFail.authExpired, true);

  // 5. Server-side duplicate Reject idempotency (never duplicates revisionHistory or quarantineHistory)
  const qDoc = buildValidOfficialNotification({
    id: 'q-double-rej',
    ingestionStatus: 'quarantined',
    quarantineReason: 'BAD_PDF',
    isVerified: false,
    revisionCount: 1,
    revisionHistory: [{ revisionNo: 1, changeType: 'ingested' }],
    quarantineHistory: []
  });
  const { app, Notification } = setupRoutes([qDoc]);
  const r1 = await app.invoke('POST', '/api/notifications/:id/reject', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-double-rej' },
    body: { reason: 'Duplicate notice' }
  });
  assert.equal(r1.statusCode, 200);
  assert.equal(r1.body.success, true);
  const r2 = await app.invoke('POST', '/api/notifications/:id/reject', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-double-rej' },
    body: { reason: 'Duplicate notice' }
  });
  assert.equal(r2.statusCode, 200);
  assert.equal(r2.body.alreadyRejected, true);
  const stored = Notification.getById('q-double-rej');
  assert.equal(stored.revisionHistory.length, 2, 'Duplicate reject must not append second revision entry');
  assert.equal(stored.quarantineHistory.length, 1, 'Duplicate reject must not append second quarantineHistory entry');

  // 6. Verify NotificationTables.jsx wires actionLockRef, requestTrackerRef, and approveNotificationResultCloud
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationTables.jsx'), 'utf8');
  assert.match(tablesSrc, /actionLockRef\.current\.tryAcquire\(id, 'approve'\)/);
  assert.match(tablesSrc, /actionLockRef\.current\.tryAcquire\(id, 'reject'\)/);
  assert.match(tablesSrc, /actionLockRef\.current\.tryAcquire\(id, 'delete'\)/);
  assert.match(tablesSrc, /approveNotificationResultCloud\(id\)/);
  assert.match(tablesSrc, /requestTrackerRef\.current\.isLatest\('queues', reqVersion\)/);
});

// ============================================================================
// M-203: REGISTERED sourceKey & OFFICIAL SOURCE DOMAIN MATCHING
// ============================================================================
test('M-203: Enforces registered sourceKey, source-domain matching, case-insensitive hosts, and subdomain policy across create & update', async () => {
  const validTnpscBody = {
    organization: 'Tamil Nadu Public Service Commission (TNPSC)',
    service: 'TNPSC Group II Recruitment 2026',
    officialNotificationNumber: 'Advt. No. 08/2026',
    officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
    detailsLink: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
    applyLink: 'https://apply.tnpscexams.in/apply-now?advt=08-2026',
    openingDate: '01-11-2026',
    closingDate: '25-12-2026',
    examDate: '15-02-2027',
    ingestionStatus: 'pending_review'
  };

  // 1. Registered sourceKey + matching official domain (create) -> PASS
  const { app: appCreate } = setupRoutes([]);
  const okCreate = await appCreate.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { ...validTnpscBody, id: 'create-tnpsc-ok', sourceKey: 'tnpsc' }
  });
  assert.equal(okCreate.statusCode, 200);
  assert.equal(okCreate.body.notification.sourceKey, 'tnpsc');

  // 2. Case-insensitive hostname handling + allowed www subdomain -> PASS
  const okCaseSub = await appCreate.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      ...validTnpscBody,
      id: 'create-tnpsc-upper',
      sourceKey: 'tnpsc',
      officialPdfUrl: 'https://WWW.TNPSC.GOV.IN/Document/english/08_2026_Group2.pdf',
      detailsLink: 'https://WWW.TNPSC.GOV.IN/Document/english/08_2026_Group2.pdf',
      applyLink: 'https://APPLY.TNPSCEXAMS.IN/apply-now?advt=08-2026'
    }
  });
  assert.equal(okCaseSub.statusCode, 200);

  // 3. Unauthorized subdomain NOT in tnpsc registered allowlist (evil.tnpsc.gov.in) -> REJECTED 400
  const badSubdomain = await appCreate.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      ...validTnpscBody,
      id: 'create-tnpsc-badsub',
      sourceKey: 'tnpsc',
      detailsLink: 'https://unlisted.tnpsc.gov.in/Document/08_2026.pdf'
    }
  });
  assert.equal(badSubdomain.statusCode, 400);
  assert.equal(badSubdomain.body.error, 'SOURCE_DOMAIN_MISMATCH');

  // 4. Registered sourceKey + mismatched domain on CREATE -> REJECTED 400
  const badCreateMismatch = await appCreate.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      ...validTnpscBody,
      id: 'create-tnpsc-mismatch',
      sourceKey: 'tnpsc',
      detailsLink: 'https://upsc.gov.in/examinations/notice-123.pdf',
      applyLink: 'https://upsconline.nic.in/apply-now'
    }
  });
  assert.equal(badCreateMismatch.statusCode, 400);
  assert.equal(badCreateMismatch.body.error, 'SOURCE_DOMAIN_MISMATCH');
  assert.ok(badCreateMismatch.body.reasons.includes('DETAILS_LINK:UNTRUSTED_NOTICE_DOMAIN'));
  assert.ok(badCreateMismatch.body.reasons.includes('APPLY_LINK:UNTRUSTED_APPLY_DOMAIN'));

  // 5. Unregistered sourceKey on CREATE -> REJECTED 400
  const badCreateUnreg = await appCreate.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { ...validTnpscBody, id: 'create-unreg', sourceKey: 'fake_unregistered_source' }
  });
  assert.equal(badCreateUnreg.statusCode, 400);
  assert.equal(badCreateUnreg.body.error, 'UNREGISTERED_SOURCE_KEY');

  // 6. Registered sourceKey + mismatched domain on UNVERIFIED pending_review UPDATE -> REJECTED 400
  const pendingTnpsc = buildValidOfficialNotification({
    id: 'pend-tnpsc-mismatch',
    sourceKey: 'tnpsc',
    ingestionStatus: 'pending_review',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });
  const emptyKeyDoc = buildValidOfficialNotification({
    id: 'empty-sk-doc',
    sourceKey: '',
    ingestionStatus: 'pending_review',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });
  const { app: appUpd, Notification: NUpd } = setupRoutes([pendingTnpsc, emptyKeyDoc]);

  const badUnverifiedUpdate = await appUpd.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'pend-tnpsc-mismatch',
      service: pendingTnpsc.service,
      detailsLink: 'https://upsc.gov.in/examinations/notice-123.pdf',
      applyLink: 'https://upsconline.nic.in/apply-now'
    }
  });
  assert.equal(badUnverifiedUpdate.statusCode, 400);
  assert.equal(badUnverifiedUpdate.body.error, 'SOURCE_DOMAIN_MISMATCH');
  assert.equal(NUpd.getById('pend-tnpsc-mismatch').detailsLink, pendingTnpsc.detailsLink);

  // 7. Unregistered sourceKey on empty-sourceKey UPDATE -> REJECTED 400
  const badEmptyKeyUnreg = await appUpd.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'empty-sk-doc',
      service: emptyKeyDoc.service,
      sourceKey: 'fake_unregistered_source'
    }
  });
  assert.equal(badEmptyKeyUnreg.statusCode, 400);
  assert.equal(badEmptyKeyUnreg.body.error, 'UNREGISTERED_SOURCE_KEY');
  assert.equal(NUpd.getById('empty-sk-doc').sourceKey, '');

  // 8. SourceKey reassignment attempt -> REJECTED 400 SOURCE_KEY_CHANGE_FORBIDDEN
  const badReassign = await appUpd.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'pend-tnpsc-mismatch',
      service: pendingTnpsc.service,
      sourceKey: 'upsc_active'
    }
  });
  assert.equal(badReassign.statusCode, 400);
  assert.equal(badReassign.body.error, 'SOURCE_KEY_CHANGE_FORBIDDEN');
  assert.equal(NUpd.getById('pend-tnpsc-mismatch').sourceKey, 'tnpsc');
});

// ============================================================================
// M-204: NotificationCard.jsx SAFE HTTPS-ONLY LINK GUARD
// ============================================================================
test('M-204: NotificationCard safe link resolver enforces HTTPS-only, blocks unsafe schemes/HTTP/malformed, and never renders unsafe <a>', () => {
  // 1. Valid HTTPS official URL
  assert.equal(isSafeHttpsUrl('https://tnpsc.gov.in/Document/08_2026.pdf'), true);
  const resOfficial = resolveSafeNotificationCardLink(
    { detailsLink: 'https://tnpsc.gov.in/Document/08_2026.pdf' },
    { canShowApplyCta: false }
  );
  assert.deepEqual(resOfficial, { href: 'https://tnpsc.gov.in/Document/08_2026.pdf', isClickable: true });

  // 2. External safe HTTPS URL
  const resExternal = resolveSafeNotificationCardLink(
    { detailsLink: 'https://example.org/official-portal' },
    { canShowApplyCta: false }
  );
  assert.deepEqual(resExternal, { href: 'https://example.org/official-portal', isClickable: true });

  // 3. HTTP URL -> BLOCKED (HTTPS only!)
  assert.equal(isSafeHttpsUrl('http://tnpsc.gov.in/Document/08_2026.pdf'), false);
  assert.deepEqual(
    resolveSafeNotificationCardLink({ detailsLink: 'http://tnpsc.gov.in/Document/08_2026.pdf' }, { canShowApplyCta: false }),
    { href: '', isClickable: false }
  );

  // 4-7. JavaScript, Data, File, VBScript, Malformed, Empty -> BLOCKED
  for (const unsafe of [
    'javascript:alert(1)',
    '  JAVASCRIPT:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'vbscript:msgbox(1)',
    '//evil.example/notice.pdf',
    'https://user:pass@tnpsc.gov.in/doc.pdf',
    'not a valid url',
    '',
    null,
    undefined
  ]) {
    assert.equal(isSafeHttpsUrl(unsafe), false, `isSafeHttpsUrl must reject: ${String(unsafe)}`);
    const resolved = resolveSafeNotificationCardLink(
      { detailsLink: unsafe, href: unsafe, applyLink: unsafe },
      { canShowApplyCta: false }
    );
    assert.equal(resolved.isClickable, false, `Unsafe URL must not be clickable: ${String(unsafe)}`);
    assert.equal(resolved.href, '');
  }

  // 8. Verify NotificationCard.jsx uses resolveSafeNotificationCardLink, rel="noopener noreferrer", and non-<a> fallback
  const cardSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationCard.jsx'), 'utf8');
  assert.match(cardSrc, /resolveSafeNotificationCardLink\(notification, enriched\)/);
  assert.match(cardSrc, /rel="noopener noreferrer"/);
  assert.match(cardSrc, /data-unsafe-link-blocked="true"/);
  assert.doesNotMatch(cardSrc, /href=\{linkHref\}/);
});

// ============================================================================
// M-205: localhost, .localhost, .internal, PRIVATE/RESERVED IP & EXTERNAL DOMAINS
// ============================================================================
test('M-205: Browser & backend URL policy blocks localhost, .localhost, .internal, private/loopback/link-local IPs, unregistered domains, suffix spoofing, HTTP, and redirects', async () => {
  // Allowed official domains & allowed subdomains
  for (const goodUrl of [
    'https://tnpsc.gov.in/Document/english/08_2026.pdf',
    'https://www.tnpsc.gov.in/English/Notification/08_2026',
    'https://opportunities.rbi.org.in/Scripts/bs_viewcontent.aspx?Id=4410',
    'https://sub.tn.gov.in/Document/notice.pdf'
  ]) {
    assert.equal(evaluateOfficialNoticeDetailsUrlPolicy(goodUrl).valid, true, `Valid official notice must pass: ${goodUrl}`);
  }
  assert.equal(evaluateDirectApplyUrlPolicy('https://apply.tnpscexams.in/apply-now?advt=08-2026').valid, true);
  assert.equal(isApprovedOfficialHost('www.tnpsc.gov.in'), true);
  assert.equal(isApprovedOfficialHost('tnpsc.gov.in.evil.com'), false);
  assert.equal(isBlockedLocalOrInternalHost('abc.localhost'), true);
  assert.equal(isBlockedLocalOrInternalHost('metadata.google.internal'), true);

  // All blocked URLs (must fail BOTH frontend shared policies AND backend create/update even with isVerified:false)
  const blockedUrls = [
    ['localhost', 'https://localhost/notice.pdf'],
    ['abc.localhost', 'https://abc.localhost/notice.pdf'],
    ['.internal', 'https://metadata.google.internal/computeMetadata/v1/'],
    ['private IPv4 10/8', 'https://10.0.0.1/notice.pdf'],
    ['private IPv4 172.16/12', 'https://172.16.0.5/notice.pdf'],
    ['private IPv4 192.168/16', 'https://192.168.1.10/notice.pdf'],
    ['loopback IPv4', 'https://127.0.0.1/notice.pdf'],
    ['loopback IPv6', 'https://[::1]/notice.pdf'],
    ['loopback decimal IP', 'https://2130706433/notice.pdf'],
    ['link-local IPv4', 'https://169.254.169.254/latest/meta-data/'],
    ['link-local IPv6', 'https://[fe80::1]/notice.pdf'],
    ['public unregistered domain', 'https://evil-phishing.example/notice.pdf'],
    ['domain suffix spoofing', 'https://example.gov.in.evil.com/notice.pdf'],
    ['HTTP URL', 'http://tnpsc.gov.in/Document/08_2026.pdf'],
    ['redirect param bypass', 'https://tnpsc.gov.in/notice?redirect=https://evil.example/phish'],
    ['double-encoded redirect bypass', 'https://tnpsc.gov.in/notice?url=https%253A%252F%252Fevil.example']
  ];

  const existingUnverified = buildValidOfficialNotification({
    id: 'unv-m205',
    sourceKey: '',
    ingestionStatus: 'pending_review',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });
  const { app, Notification } = setupRoutes([existingUnverified]);

  for (const [label, badUrl] of blockedUrls) {
    assert.equal(evaluateOfficialNoticeDetailsUrlPolicy(badUrl).valid, false, `Frontend notice policy must block ${label}`);
    assert.equal(evaluateDirectApplyUrlPolicy(badUrl).valid, false, `Frontend apply policy must block ${label}`);

    // Backend CREATE path (existingDoc === null) must reject HTTP 400
    const rCreate = await app.invoke('POST', '/api/notifications', {
      headers: { 'x-admin-token': 'valid-admin-token' },
      body: {
        id: `new-bad-${label}`,
        service: 'Attempt Create Bad URL',
        detailsLink: badUrl,
        isVerified: false
      }
    });
    assert.equal(rCreate.statusCode, 400, `Backend CREATE must reject ${label}`);
    assert.equal(rCreate.body.error, 'UNSAFE_URL_REJECTED');

    // Backend UPDATE path via officialPdfUrl / sourceUrl must ALSO reject HTTP 400
    const rUpdate = await app.invoke('POST', '/api/notifications', {
      headers: { 'x-admin-token': 'valid-admin-token' },
      body: {
        id: 'unv-m205',
        service: existingUnverified.service,
        officialPdfUrl: badUrl,
        sourceUrl: badUrl,
        isVerified: false
      }
    });
    assert.equal(rUpdate.statusCode, 400, `Backend UPDATE officialPdfUrl/sourceUrl must reject ${label}`);
    assert.equal(rUpdate.body.error, 'UNSAFE_URL_REJECTED');
  }
  assert.equal(Notification.getById('unv-m205').officialPdfUrl, existingUnverified.officialPdfUrl);
});

// ============================================================================
// L-201: STRICT AUTHORIZATION HEADER PARSING
// ============================================================================
test('L-201: parseAdminAuthHeaders & endpoints enforce strict Bearer format, preserve x-admin-token, fail closed, and never leak tokens', async () => {
  // 1. Valid Bearer token
  assert.deepEqual(parseAdminAuthHeaders({ authorization: 'Bearer valid-bearer-token' }), {
    token: 'valid-bearer-token', source: 'bearer', hasAuthHeader: true, malformed: false
  });
  // 2. Missing Bearer prefix -> REJECTED (never accepted as valid token!)
  assert.deepEqual(parseAdminAuthHeaders({ authorization: 'valid-bearer-token' }), {
    token: '', source: 'none', hasAuthHeader: true, malformed: true
  });
  // 3. Empty Bearer token -> REJECTED
  assert.deepEqual(parseAdminAuthHeaders({ authorization: 'Bearer   ' }), {
    token: '', source: 'none', hasAuthHeader: true, malformed: true
  });
  // 4. Malformed header (Basic / multi-word Bearer) -> REJECTED
  assert.equal(parseAdminAuthHeaders({ authorization: 'Basic dXNlcjpwYXNz' }).token, '');
  assert.equal(parseAdminAuthHeaders({ authorization: 'Bearer tok1 tok2' }).token, '');
  // 5. Empty Authorization header -> REJECTED
  assert.deepEqual(parseAdminAuthHeaders({ authorization: '' }), {
    token: '', source: 'none', hasAuthHeader: true, malformed: true
  });
  // 6. Missing header
  assert.deepEqual(parseAdminAuthHeaders({}), {
    token: '', source: 'none', hasAuthHeader: false, malformed: false
  });
  // 7. Valid x-admin-token (backward compatibility)
  assert.deepEqual(parseAdminAuthHeaders({ 'x-admin-token': 'valid-admin-token' }), {
    token: 'valid-admin-token', source: 'x-admin-token', hasAuthHeader: true, malformed: false
  });

  // HTTP route behavior
  const { app } = setupRoutes([buildValidOfficialNotification()], { seedFallback: INITIAL_NOTIFICATIONS });

  // Valid Bearer token works on Admin GET & privileged queue
  const okBearer = await app.invoke('GET', '/api/notifications', {
    headers: { authorization: 'Bearer valid-bearer-token' },
    query: { includeExpired: 'true', adminView: 'true' }
  });
  assert.equal(okBearer.statusCode, 200);

  const okXAdmin = await app.invoke('GET', '/api/notifications/pending', {
    headers: { 'x-admin-token': 'valid-admin-token' }
  });
  assert.equal(okXAdmin.statusCode, 200);

  // Missing Bearer prefix, empty Bearer, malformed, invalid token -> 401 on Admin GET (NO downgrade!), 403 on privileged queue, NO token leakage
  for (const badHeaders of [
    { authorization: 'valid-bearer-token' },
    { authorization: 'Bearer ' },
    { authorization: 'Basic dXNlcjpwYXNz' },
    { authorization: '' },
    { authorization: 'Bearer secret-leaked-token-xyz' },
    { 'x-admin-token': 'secret-leaked-token-xyz' }
  ]) {
    const rGet = await app.invoke('GET', '/api/notifications', {
      headers: badHeaders,
      query: { includeExpired: 'true' }
    });
    assert.equal(rGet.statusCode, 401);
    assert.equal(rGet.body.error, 'ADMIN_SESSION_EXPIRED');
    assert.equal(JSON.stringify(rGet.body).includes('secret-leaked-token-xyz'), false);

    const rPriv = await app.invoke('GET', '/api/notifications/pending', { headers: badHeaders });
    assert.equal(rPriv.statusCode, 403);
    assert.equal(JSON.stringify(rPriv.body).includes('secret-leaked-token-xyz'), false);
  }

  // Public request without headers -> backward-compatible 200
  const rPublic = await app.invoke('GET', '/api/notifications', {});
  assert.equal(rPublic.statusCode, 200);
  assert.ok(Array.isArray(rPublic.body));
});

// ============================================================================
// L-202: STRICT PATHNAME-ONLY PDF URL DETECTION
// ============================================================================
test('L-202: isSafePdfPathnameUrl parses URL pathname strictly across query strings, hashes, uppercase .PDF, and invalid URLs', () => {
  assert.equal(isSafePdfPathnameUrl('https://tnpsc.gov.in/notice.pdf'), true);
  assert.equal(isSafePdfPathnameUrl('https://tnpsc.gov.in/notice.pdf?download=1'), true);
  assert.equal(isSafePdfPathnameUrl('https://tnpsc.gov.in/notice.pdf#page=2'), true);
  assert.equal(isSafePdfPathnameUrl('https://tnpsc.gov.in/notice.PDF'), true);
  assert.equal(isSafePdfPathnameUrl('https://tnpsc.gov.in/notice'), false);
  assert.equal(isSafePdfPathnameUrl('https://tnpsc.gov.in/notice?file=notice.pdf'), false);
  assert.equal(isSafePdfPathnameUrl('https://tnpsc.gov.in/notice#notice.pdf'), false);
  assert.equal(isSafePdfPathnameUrl('https://tnpsc.gov.in/.pdf'), false);
  assert.equal(isSafePdfPathnameUrl('http://tnpsc.gov.in/notice.pdf'), false);
  assert.equal(isSafePdfPathnameUrl('not-a-valid-url.pdf'), false);
  assert.equal(isSafePdfPathnameUrl('javascript:alert(1)/notice.pdf'), false);

  // Verify NotificationTables.jsx no longer uses raw /\.pdf(\?|$)/i regex in populateModalFromItem
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationTables.jsx'), 'utf8');
  assert.doesNotMatch(tablesSrc, /\\\.pdf\(\\\?\|\$\)\/i/);
  assert.match(tablesSrc, /isSafePdfPathnameUrl\(item\.detailsLink\)/);
});

// ============================================================================
// L-203: NO CURRENT-DATE FABRICATION DURING METADATA-ONLY EDITS
// ============================================================================
test('L-203: Metadata-only edits preserve missing/existing notificationDate without inserting current date and stay fail-closed', async () => {
  // 1. Pure UI helper tests
  assert.equal(
    resolveNotificationDateForSave({ modalMode: 'edit', formData: { openingDate: '', notificationDate: '' }, editingNotification: { notificationDate: '' } }),
    '',
    'Missing notificationDate + metadata-only edit must stay empty (never fabricate today)'
  );
  assert.equal(
    resolveNotificationDateForSave({ modalMode: 'edit', formData: { openingDate: '', notificationDate: '' }, editingNotification: { notificationDate: '05-11-2026' } }),
    '05-11-2026',
    'Existing valid notificationDate must be preserved on metadata-only edit'
  );
  assert.equal(
    resolveNotificationDateForSave({ modalMode: 'edit', formData: { openingDate: '10-12-2026', notificationDate: '08-12-2026' }, editingNotification: { notificationDate: '05-11-2026' } }),
    '08-12-2026',
    'Explicit notificationDate update must be respected'
  );
  assert.equal(
    resolveNotificationDateForSave({ modalMode: 'create', formData: { openingDate: '', notificationDate: '' }, editingNotification: null }),
    '',
    'Create without date must not fabricate runtime today'
  );

  // 2. Backend metadata-only edit tests
  const pendNoDate = {
    id: 'pend-nodate-l203',
    category: 'other',
    organization: 'TNPSC',
    service: 'Draft Recruitment Notification 2026',
    openingDate: '',
    closingDate: '',
    examDate: '',
    notificationDate: '',
    detailsLink: 'https://tnpsc.gov.in/',
    applyLink: '',
    ingestionStatus: 'pending_review',
    status: 'under_review',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  };
  const pendWithDate = {
    ...pendNoDate,
    id: 'pend-withdate-l203',
    notificationDate: '05-11-2026'
  };
  const { app, Notification } = setupRoutes([pendNoDate, pendWithDate]);

  // Missing notificationDate + missing examDate + missing closingDate -> succeeds fail-closed, stays ''
  const rNoDate = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { id: 'pend-nodate-l203', service: pendNoDate.service, category: 'tnpsc', notificationDate: '' }
  });
  assert.equal(rNoDate.statusCode, 200);
  assert.equal(Notification.getById('pend-nodate-l203').notificationDate, '');
  assert.equal(rNoDate.body.notification.isVerified, false);
  assert.equal(rNoDate.body.notification.applicationDatesVerified, false);
  assert.equal(rNoDate.body.notification.ingestionStatus, 'pending_review');
  assert.equal(rNoDate.body.notification.canShowApplyCta, false);

  // Existing valid date + metadata-only edit -> preserved unchanged
  const rKeepDate = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { id: 'pend-withdate-l203', service: pendWithDate.service, postName: 'Assistant' }
  });
  assert.equal(rKeepDate.statusCode, 200);
  assert.equal(Notification.getById('pend-withdate-l203').notificationDate, '05-11-2026');

  // Explicit valid date update -> stored cleanly
  const rExplicit = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { id: 'pend-nodate-l203', service: pendNoDate.service, notificationDate: '12-11-2026' }
  });
  assert.equal(rExplicit.statusCode, 200);
  assert.equal(Notification.getById('pend-nodate-l203').notificationDate, '12-11-2026');

  // Invalid date input -> REJECTED HTTP 400
  const rBadDate = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { id: 'pend-nodate-l203', service: pendNoDate.service, notificationDate: '31-02-2026' }
  });
  assert.equal(rBadDate.statusCode, 400);

  // Verify NotificationTables.jsx uses resolveNotificationDateForSave (no today.displayDate fallback)
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationTables.jsx'), 'utf8');
  assert.match(tablesSrc, /resolveNotificationDateForSave\(\{ modalMode, formData, editingNotification \}\)/);
  assert.doesNotMatch(tablesSrc, /notificationDate:\s*\(formData\.openingDate \|\| today\.displayDate\)/);
});

// ============================================================================
// L-204: TELEMETRY HTTP 503 ON DB UNAVAILABLE / QUERY FAILURE (NO FALSE 0)
// ============================================================================
test('L-204: GET /api/notifications/ingestion-status returns 503 on DB unavailable/failure without leaking secrets and 200 on genuine empty/populated DB', async () => {
  // 1. DB available + records -> HTTP 200 with exact counts
  const { app: appPop } = setupRoutes([
    buildValidOfficialNotification({ id: 'p-1' }),
    buildValidOfficialNotification({ id: 'pend-1', ingestionStatus: 'pending_review', isVerified: false })
  ]);
  const rPop = await appPop.invoke('GET', '/api/notifications/ingestion-status', {
    headers: { 'x-admin-token': 'valid-admin-token' }
  });
  assert.equal(rPop.statusCode, 200);
  assert.equal(rPop.body.status, 'ok');
  assert.equal(rPop.body.counts.published, 1);
  assert.equal(rPop.body.counts.pending, 1);

  // 2. DB available + genuine zero records -> HTTP 200 with zero counts
  const { app: appEmpty } = setupRoutes([]);
  const rEmpty = await appEmpty.invoke('GET', '/api/notifications/ingestion-status', {
    headers: { 'x-admin-token': 'valid-admin-token' }
  });
  assert.equal(rEmpty.statusCode, 200);
  assert.equal(rEmpty.body.status, 'ok');
  assert.equal(rEmpty.body.counts.published, 0);
  assert.equal(rEmpty.body.counts.pending, 0);

  // 3. DB connection unavailable -> HTTP 503 DATABASE_UNAVAILABLE (NO false zero counts!)
  const { app: appDown, mongooseConn } = setupRoutes([], { dbReady: false });
  const rDown = await appDown.invoke('GET', '/api/notifications/ingestion-status', {
    headers: { 'x-admin-token': 'valid-admin-token' }
  });
  assert.equal(rDown.statusCode, 503);
  assert.equal(rDown.body.success, false);
  assert.equal(rDown.body.code, 'DATABASE_UNAVAILABLE');
  assert.equal(rDown.body.counts, undefined);

  // 4. Retry after DB recovers -> HTTP 200 succeeds!
  mongooseConn.readyState = 1;
  const rRecovered = await appDown.invoke('GET', '/api/notifications/ingestion-status', {
    headers: { 'x-admin-token': 'valid-admin-token' }
  });
  assert.equal(rRecovered.statusCode, 200);
  assert.equal(rRecovered.body.status, 'ok');

  // 5. DB query failure (find throws secret URI) -> HTTP 503 DATABASE_READ_FAILED without leaking credentials!
  const { app: appQueryErr } = setupRoutes([], { throwOnFind: true });
  const rQueryErr = await appQueryErr.invoke('GET', '/api/notifications/ingestion-status', {
    headers: { 'x-admin-token': 'valid-admin-token' }
  });
  assert.equal(rQueryErr.statusCode, 503);
  assert.equal(rQueryErr.body.code, 'DATABASE_READ_FAILED');
  assert.equal(rQueryErr.body.counts, undefined);
  assert.equal(JSON.stringify(rQueryErr.body).includes('secret_pass'), false);

  // 6. Frontend fetchIngestionStatusResultMongo surfaces HTTP 503 as explicit error (never ok/0)
  const fe503 = await withMockFetch(async () => ({
    ok: false,
    status: 503,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ success: false, status: 'error', error: 'DATABASE_UNAVAILABLE', code: 'DATABASE_UNAVAILABLE', message: 'Database unavailable.' })
  }), () => fetchIngestionStatusResultMongo());
  assert.equal(fe503.ok, false);
  assert.equal(fe503.status, 503);
  assert.equal(fe503.telemetry, null);
  assert.equal(formatAdminMutationError(fe503, 'en').isServerUnavailable, true);

  // 7. NotificationTables.jsx renders explicit telemetry error panel with Retry button
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationTables.jsx'), 'utf8');
  assert.match(tablesSrc, /data-testid="admin-telemetry-error"/);
});
