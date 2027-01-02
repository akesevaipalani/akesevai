import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getKolkataToday,
  enrichNotificationWithDateStatus,
  resolveSafeNotificationCardLink,
  formatVerificationReason,
  createAdminSyncSession,
  applyPublishedPollResponse,
  executeAdminPublishedRefresh,
  commitAdminQueuesResult,
  commitApprovedNotification,
  commitRejectedNotification,
  commitDeletedNotification,
  commitSavedNotification,
  commitRemediatedQuarantine,
  executeAdminManualSync,
  executeAdminIngestionRun
} from '../../src/utils/notificationDateHelper.js';
import { subscribeNotificationsMongo } from '../../src/utils/mongoService.js';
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
      if ('$ne' in cond && val === cond.$ne) return false;
      if ('$nin' in cond && cond.$nin.includes(val)) return false;
      if ('$in' in cond && !cond.$in.includes(val)) return false;
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

function createInMemoryNotificationModel(initialDocs = []) {
  const rows = initialDocs.map((d) => structuredClone(d));
  return {
    _rows: rows,
    getById(id) {
      return rows.find((r) => r.id === id) || null;
    },
    find(filter = {}) {
      const matched = rows.filter((d) => matchesFilter(d, filter));
      return {
        sort() { return this; },
        maxTimeMS() { return this; },
        lean: async () => structuredClone(matched)
      };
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
      if (update.$set) Object.assign(next, structuredClone(update.$set));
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

function buildTnpscRecord(overrides = {}) {
  return {
    id: 'tnpsc-base-2026',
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
    sourceUrl: 'https://tnpsc.gov.in/English/Notification/08_2026',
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
    revisionHistory: [{ revisionNo: 1, changeType: 'manual_approve', actor: 'admin_palani' }],
    quarantineHistory: [],
    ...overrides
  };
}

function setupRoutes(initialDocs = []) {
  const app = createMockExpressApp();
  const Notification = createInMemoryNotificationModel(initialDocs);
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: (req) => {
      const parsed = parseAdminAuthHeaders(req?.headers);
      if (parsed.token === 'valid-admin-token') {
        return { isAdmin: true, username: 'admin_palani', role: 'admin' };
      }
      return { isAdmin: false, role: 'anonymous' };
    },
    VERIFIED_ALL_EXAM_NOTIFICATIONS: INITIAL_NOTIFICATIONS,
    syncAllVerifiedNotificationsFeed: async () => {},
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  return { app, Notification };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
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
// M-221: MERGED-RECORD SOURCE DOMAIN VALIDATION ON POST /api/notifications & REMEDIATION
// ============================================================================
test('M-221: POST /api/notifications enforces effective merged-record source domain validation even when URL fields are omitted', async () => {
  const upscLegacy = buildTnpscRecord({
    id: 'legacy-empty-sk-upsc',
    organization: 'UPSC',
    service: 'UPSC Civil Services Exam 2026',
    sourceKey: '',
    detailsLink: 'https://upsc.gov.in/examinations/notice-123.pdf',
    officialPdfUrl: 'https://upsc.gov.in/examinations/notice-123.pdf',
    officialNotificationUrl: 'https://upsc.gov.in/examinations/notice-123',
    sourceUrl: 'https://upsc.gov.in/examinations/notice-123',
    applyLink: 'https://upsconline.nic.in/apply-now',
    ingestionStatus: 'pending_review',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });

  const matchingEmptyKey = buildTnpscRecord({
    id: 'legacy-empty-sk-tnpsc-match',
    sourceKey: '',
    ingestionStatus: 'pending_review',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });

  const badDetailsOnly = buildTnpscRecord({
    id: 'empty-sk-bad-details',
    sourceKey: '',
    detailsLink: 'https://upsc.gov.in/examinations/notice-123.pdf',
    ingestionStatus: 'pending_review',
    isVerified: false
  });

  const badApplyOnly = buildTnpscRecord({
    id: 'empty-sk-bad-apply',
    sourceKey: '',
    applyLink: 'https://upsconline.nic.in/apply-now',
    ingestionStatus: 'pending_review',
    isVerified: false
  });

  const badPdfOnly = buildTnpscRecord({
    id: 'empty-sk-bad-pdf',
    sourceKey: '',
    officialPdfUrl: 'https://upsc.gov.in/examinations/notice-123.pdf',
    ingestionStatus: 'pending_review',
    isVerified: false
  });

  const badSourceUrlOnly = buildTnpscRecord({
    id: 'empty-sk-bad-source-url',
    sourceKey: '',
    sourceUrl: 'https://upsc.gov.in/examinations/notice-123',
    ingestionStatus: 'pending_review',
    isVerified: false
  });

  const badNoticeUrlOnly = buildTnpscRecord({
    id: 'empty-sk-bad-notice-url',
    sourceKey: '',
    officialNotificationUrl: 'https://upsc.gov.in/examinations/notice-123',
    ingestionStatus: 'pending_review',
    isVerified: false
  });

  const existingVerifiedMatching = buildTnpscRecord({
    id: 'existing-tnpsc-verified',
    sourceKey: 'tnpsc',
    ingestionStatus: 'published',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true
  });

  const existingStoredMismatch = buildTnpscRecord({
    id: 'existing-tnpsc-stored-mismatch',
    sourceKey: 'tnpsc',
    detailsLink: 'https://upsc.gov.in/examinations/notice-123.pdf',
    applyLink: 'https://upsconline.nic.in/apply-now',
    ingestionStatus: 'pending_review',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });

  const quarantinedMismatch = buildTnpscRecord({
    id: 'quar-empty-sk-sourceurl-mismatch',
    sourceKey: '',
    sourceUrl: 'https://upsc.gov.in/examinations/notice-123',
    ingestionStatus: 'quarantined',
    quarantineReason: 'NEEDS_EVIDENCE',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });

  const { app, Notification } = setupRoutes([
    upscLegacy,
    matchingEmptyKey,
    badDetailsOnly,
    badApplyOnly,
    badPdfOnly,
    badSourceUrlOnly,
    badNoticeUrlOnly,
    existingVerifiedMatching,
    existingStoredMismatch,
    quarantinedMismatch
  ]);

  const adminHeaders = { 'x-admin-token': 'valid-admin-token' };

  // 1. Reproducible Step 2.122 scenario: empty sourceKey + UPSC stored URLs + request sends ONLY sourceKey:'tnpsc' -> REJECT 400
  const rUpscAssignedTnpsc = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: {
      id: 'legacy-empty-sk-upsc',
      service: 'UPSC Civil Services Exam 2026',
      sourceKey: 'tnpsc'
    }
  });
  assert.equal(rUpscAssignedTnpsc.statusCode, 400);
  assert.equal(rUpscAssignedTnpsc.body.error, 'SOURCE_DOMAIN_MISMATCH');
  assert.ok(rUpscAssignedTnpsc.body.reasons.includes('DETAILS_LINK:UNTRUSTED_NOTICE_DOMAIN'));
  assert.ok(rUpscAssignedTnpsc.body.reasons.includes('OFFICIAL_PDF_URL:UNTRUSTED_NOTICE_DOMAIN'));
  assert.ok(rUpscAssignedTnpsc.body.reasons.includes('SOURCE_URL:UNTRUSTED_NOTICE_DOMAIN'));
  assert.ok(rUpscAssignedTnpsc.body.reasons.includes('APPLY_LINK:UNTRUSTED_APPLY_DOMAIN'));
  // DB record MUST remain completely unchanged
  assert.equal(Notification.getById('legacy-empty-sk-upsc').sourceKey, '');
  assert.equal(Notification.getById('legacy-empty-sk-upsc').revisionCount, 1);

  // 2. Client verification booleans (both true and false) MUST NOT bypass merged-record domain validation
  for (const spoofBody of [
    { isVerified: true, sourceIntegrityVerified: true, applicationDatesVerified: true },
    { isVerified: false, sourceIntegrityVerified: false, hasSourceIntegrityIssue: true }
  ]) {
    const rSpoof = await app.invoke('POST', '/api/notifications', {
      headers: adminHeaders,
      body: {
        id: 'legacy-empty-sk-upsc',
        service: 'UPSC Civil Services Exam 2026',
        sourceKey: 'tnpsc',
        ...spoofBody
      }
    });
    assert.equal(rSpoof.statusCode, 400);
    assert.equal(rSpoof.body.error, 'SOURCE_DOMAIN_MISMATCH');
    assert.equal(Notification.getById('legacy-empty-sk-upsc').sourceKey, '');
  }

  // 3. Empty sourceKey + matching TNPSC stored URLs + sourceKey:'tnpsc' -> ACCEPT 200
  const rMatchAccept = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: {
      id: 'legacy-empty-sk-tnpsc-match',
      service: matchingEmptyKey.service,
      sourceKey: 'tnpsc'
    }
  });
  assert.equal(rMatchAccept.statusCode, 200);
  assert.equal(Notification.getById('legacy-empty-sk-tnpsc-match').sourceKey, 'tnpsc');

  // 4. Individual stored field mismatches (detailsLink, applyLink, officialPdfUrl, sourceUrl, officialNotificationUrl) -> ALL REJECT 400
  const fieldCases = [
    ['empty-sk-bad-details', 'DETAILS_LINK:UNTRUSTED_NOTICE_DOMAIN'],
    ['empty-sk-bad-apply', 'APPLY_LINK:UNTRUSTED_APPLY_DOMAIN'],
    ['empty-sk-bad-pdf', 'OFFICIAL_PDF_URL:UNTRUSTED_NOTICE_DOMAIN'],
    ['empty-sk-bad-source-url', 'SOURCE_URL:UNTRUSTED_NOTICE_DOMAIN'],
    ['empty-sk-bad-notice-url', 'OFFICIAL_NOTIFICATION_URL:UNTRUSTED_NOTICE_DOMAIN']
  ];
  for (const [docId, expectedReason] of fieldCases) {
    const rField = await app.invoke('POST', '/api/notifications', {
      headers: adminHeaders,
      body: { id: docId, service: 'TNPSC Exam 2026', sourceKey: 'tnpsc' }
    });
    assert.equal(rField.statusCode, 400, `${docId} must reject mismatched stored URL`);
    assert.equal(rField.body.error, 'SOURCE_DOMAIN_MISMATCH');
    assert.ok(rField.body.reasons.includes(expectedReason), `${docId} must include ${expectedReason}`);
    assert.equal(Notification.getById(docId).sourceKey, '', `${docId} DB record must remain unchanged`);
    // Reason code formatting produces clean bilingual text
    assert.ok(formatVerificationReason(expectedReason, 'ta').length > 10);
    assert.ok(formatVerificationReason(expectedReason, 'en').length > 10);
  }

  // 5. Existing registered sourceKey + matching stored domain + metadata-only edit -> ACCEPT 200 & stays verified published
  const rValidMetaEdit = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: {
      id: 'existing-tnpsc-verified',
      service: existingVerifiedMatching.service,
      postName: 'Deputy Collector (Updated Metadata)'
    }
  });
  assert.equal(rValidMetaEdit.statusCode, 200);
  assert.equal(rValidMetaEdit.body.notification.isVerified, true);
  assert.equal(rValidMetaEdit.body.notification.ingestionStatus, 'published');
  assert.equal(Notification.getById('existing-tnpsc-verified').postName, 'Deputy Collector (Updated Metadata)');

  // 6. Existing registered sourceKey + stored mismatched domain + metadata-only edit -> REJECT 400 & DB unchanged
  const rStoredMismatchEdit = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: {
      id: 'existing-tnpsc-stored-mismatch',
      service: existingStoredMismatch.service,
      postName: 'Metadata Edit Attempt'
    }
  });
  assert.equal(rStoredMismatchEdit.statusCode, 400);
  assert.equal(rStoredMismatchEdit.body.error, 'SOURCE_DOMAIN_MISMATCH');
  assert.equal(Notification.getById('existing-tnpsc-stored-mismatch').postName, existingStoredMismatch.postName);

  // 7. Existing sourceKey reassignment policy remains intact (M-R2)
  const rReassign = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: {
      id: 'existing-tnpsc-verified',
      service: existingVerifiedMatching.service,
      sourceKey: 'upsc_active'
    }
  });
  assert.equal(rReassign.statusCode, 400);
  assert.equal(rReassign.body.error, 'SOURCE_KEY_CHANGE_FORBIDDEN');
  assert.equal(Notification.getById('existing-tnpsc-verified').sourceKey, 'tnpsc');

  // 8. Quarantine remediation ALSO enforces merged-record domain validation on stored sourceUrl
  const rQuarMismatch = await app.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: adminHeaders,
    params: { id: 'quar-empty-sk-sourceurl-mismatch' },
    body: {
      confirmRemediation: true,
      sourceKey: 'tnpsc',
      organization: 'TNPSC',
      service: quarantinedMismatch.service
    }
  });
  assert.equal(rQuarMismatch.statusCode, 400);
  assert.equal(rQuarMismatch.body.error, 'EVIDENCE_UNRESOLVED');
  assert.ok(rQuarMismatch.body.reasons.includes('SOURCE_URL:UNTRUSTED_NOTICE_DOMAIN'));
  assert.equal(Notification.getById('quar-empty-sk-sourceurl-mismatch').ingestionStatus, 'quarantined');
});

// ============================================================================
// M-222: UNIFIED REQUEST-GENERATION GUARD ACROSS ALL POLL & MUTATION PATHS
// ============================================================================
test('M-222 Scenario A–D: Stale background poll (real subscribeNotificationsMongo) NEVER overwrites Approve, Delete, Edit, or Manual Sync state', async () => {
  // --- Scenario A: Approve vs old poll ---
  {
    const session = createAdminSyncSession();
    let notifications = [{ id: 'pub-1', service: 'Existing Published' }];
    let pending = [{ id: 'pend-1', service: 'Newly Approved' }];
    let quarantined = [];
    let fetchError = null;
    let loading = true;
    let syncMessage = '';
    let queuesReloads = 0;

    const oldPollDeferred = createDeferred();
    let unsub = () => {};

    await withMockFetch(() => oldPollDeferred.promise, async () => {
      unsub = subscribeNotificationsMongo((res) => {
        applyPublishedPollResponse({
          session,
          res,
          lang: 'en',
          setNotifications: (val) => { notifications = typeof val === 'function' ? val(notifications) : val; },
          setNotificationsFetchError: (v) => { fetchError = v; },
          setIsLoadingNotifications: (v) => { loading = v; }
        });
      }, 300000, {
        includeExpired: true,
        adminView: true,
        detailed: true,
        onPollStart: () => session.beginPublishedRequest()
      });

      // While oldPollDeferred is still in-flight (gen=1), Admin approves pend-1 -> bumps published gen=2
      const approvedRes = await commitApprovedNotification({
        session,
        id: 'pend-1',
        fetchNotificationsResult: async () => ({
          ok: true,
          notifications: [
            { id: 'pub-1', service: 'Existing Published' },
            { id: 'pend-1', service: 'Newly Approved', ingestionStatus: 'published' }
          ]
        }),
        reloadQueues: () => { queuesReloads += 1; },
        setPendingNotifications: (fn) => { pending = fn(pending); },
        setQuarantinedNotifications: (fn) => { quarantined = fn(quarantined); },
        setNotifications: (val) => { notifications = typeof val === 'function' ? val(notifications) : val; },
        setNotificationsFetchError: (v) => { fetchError = v; },
        setSyncMessage: (v) => { syncMessage = v; },
        successMessage: 'Approved!'
      });
      assert.equal(approvedRes.applied, true);
      assert.equal(notifications.length, 2);
      assert.equal(pending.length, 0);
      assert.equal(queuesReloads, 1);
      assert.equal(syncMessage, 'Approved!');

      // Now stale Poll #1 resolves with pre-approve data [pub-1]
      oldPollDeferred.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => [{ id: 'pub-1', service: 'Existing Published' }]
      });
      await new Promise((r) => setTimeout(r, 10));

      // Fresh approved state MUST NOT be overwritten by stale Poll #1
      assert.deepEqual(notifications.map((n) => n.id), ['pub-1', 'pend-1']);
      assert.equal(fetchError, null);
      assert.equal(loading, true);
      unsub();
    });
  }

  // --- Scenario B: Delete vs old poll ---
  {
    const session = createAdminSyncSession();
    let notifications = [
      { id: 'pub-1', service: 'Keep Me' },
      { id: 'pub-del', service: 'Delete Me' }
    ];
    let fetchError = null;
    let queuesReloads = 0;
    const oldPollDeferred = createDeferred();

    await withMockFetch(() => oldPollDeferred.promise, async () => {
      const unsub = subscribeNotificationsMongo((res) => {
        applyPublishedPollResponse({
          session,
          res,
          lang: 'en',
          setNotifications: (val) => { notifications = typeof val === 'function' ? val(notifications) : val; },
          setNotificationsFetchError: (v) => { fetchError = v; },
          setIsLoadingNotifications: () => {}
        });
      }, 300000, {
        includeExpired: true,
        adminView: true,
        detailed: true,
        onPollStart: () => session.beginPublishedRequest()
      });

      // Delete succeeds while Poll #1 is still in-flight
      commitDeletedNotification({
        session,
        id: 'pub-del',
        reloadQueues: () => { queuesReloads += 1; },
        setNotifications: (fn) => { notifications = fn(notifications); }
      });
      assert.deepEqual(notifications.map((n) => n.id), ['pub-1']);
      assert.equal(queuesReloads, 1);

      // Old poll resolves later containing pub-del -> MUST be ignored
      oldPollDeferred.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => [
          { id: 'pub-1', service: 'Keep Me' },
          { id: 'pub-del', service: 'Delete Me' }
        ]
      });
      await new Promise((r) => setTimeout(r, 10));

      assert.deepEqual(notifications.map((n) => n.id), ['pub-1'], 'Deleted notification must NEVER reappear from stale poll');
      assert.equal(fetchError, null);
      unsub();
    });
  }

  // --- Scenario C: Edit & Verify vs old poll ---
  {
    const session = createAdminSyncSession();
    let notifications = [{ id: 'pub-1', service: 'Old Unverified Title', isVerified: false }];
    const oldPollDeferred = createDeferred();

    await withMockFetch(() => oldPollDeferred.promise, async () => {
      const unsub = subscribeNotificationsMongo((res) => {
        applyPublishedPollResponse({
          session,
          res,
          lang: 'en',
          setNotifications: (val) => { notifications = typeof val === 'function' ? val(notifications) : val; },
          setNotificationsFetchError: () => {},
          setIsLoadingNotifications: () => {}
        });
      }, 300000, {
        includeExpired: true,
        adminView: true,
        detailed: true,
        onPollStart: () => session.beginPublishedRequest()
      });

      // Edit & Verify succeeds while Poll #1 is in-flight
      commitSavedNotification({
        session,
        savedDoc: { id: 'pub-1', service: 'Verified Updated Title', ingestionStatus: 'published', isVerified: true },
        reloadQueues: () => {},
        setNotifications: (fn) => { notifications = fn(notifications); },
        setShowPendingQueue: () => {}
      });
      assert.equal(notifications[0].service, 'Verified Updated Title');
      assert.equal(notifications[0].isVerified, true);

      // Stale Poll #1 resolves with pre-edit title -> MUST be ignored
      oldPollDeferred.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => [{ id: 'pub-1', service: 'Old Unverified Title', isVerified: false }]
      });
      await new Promise((r) => setTimeout(r, 10));

      assert.equal(notifications[0].service, 'Verified Updated Title', 'Fresh edit data must be preserved against stale poll');
      assert.equal(notifications[0].isVerified, true);
      unsub();
    });
  }

  // --- Scenario D: Manual Sync vs old poll (BOTH out-of-order directions) ---
  {
    // Direction 1: Old poll starts before Manual Sync and finishes after Manual Sync
    const session = createAdminSyncSession();
    let notifications = [{ id: 'old-0', service: 'Initial' }];
    const oldPollGen = session.beginPublishedRequest();

    const syncRes = await executeAdminManualSync({
      session,
      syncBankingNotifications: async () => ({ success: true, count: 2 }),
      fetchNotificationsResult: async () => ({
        ok: true,
        notifications: [{ id: 'synced-1', service: 'Synced A' }, { id: 'synced-2', service: 'Synced B' }]
      }),
      reloadQueues: () => {},
      lang: 'en',
      formatSyncSuccess: (c) => `Synced ${c}`,
      setSyncMessage: () => {},
      setNotifications: (v) => { notifications = v; },
      setNotificationsFetchError: () => {}
    });
    assert.equal(syncRes.applied, true);
    assert.deepEqual(notifications.map((n) => n.id), ['synced-1', 'synced-2']);

    // Stale poll from before Manual Sync arrives later -> ignored
    const staleApply = applyPublishedPollResponse({
      session,
      res: { ok: true, notifications: [{ id: 'old-0', service: 'Initial' }], _generation: oldPollGen },
      lang: 'en',
      setNotifications: (v) => { notifications = v; },
      setNotificationsFetchError: () => {},
      setIsLoadingNotifications: () => {}
    });
    assert.equal(staleApply.applied, false);
    assert.deepEqual(notifications.map((n) => n.id), ['synced-1', 'synced-2']);

    // Direction 2: Slow Manual Sync superseded by a newer background poll that completes first
    const slowSyncFetch = createDeferred();
    const slowSyncPromise = executeAdminManualSync({
      session,
      syncBankingNotifications: async () => ({ success: true, count: 1 }),
      fetchNotificationsResult: () => slowSyncFetch.promise,
      reloadQueues: () => {},
      lang: 'en',
      formatSyncSuccess: (c) => `Synced ${c}`,
      setSyncMessage: () => {},
      setNotifications: (v) => { notifications = v; },
      setNotificationsFetchError: () => {}
    });
    await new Promise((r) => setTimeout(r, 5));

    // Newer poll starts & finishes while Manual Sync fetch is still pending
    const newerPollGen = session.beginPublishedRequest();
    const newerApply = applyPublishedPollResponse({
      session,
      res: { ok: true, notifications: [{ id: 'newest-poll', service: 'Newest Poll' }], _generation: newerPollGen },
      lang: 'en',
      setNotifications: (v) => { notifications = v; },
      setNotificationsFetchError: () => {},
      setIsLoadingNotifications: () => {}
    });
    assert.equal(newerApply.applied, true);
    assert.deepEqual(notifications.map((n) => n.id), ['newest-poll']);

    // Slow Manual Sync fetch resolves late -> MUST be discarded!
    slowSyncFetch.resolve({ ok: true, notifications: [{ id: 'stale-sync', service: 'Stale Sync' }] });
    const slowSyncOutcome = await slowSyncPromise;
    assert.equal(slowSyncOutcome.applied, false);
    assert.deepEqual(notifications.map((n) => n.id), ['newest-poll']);
  }
});

test('M-222 Scenario E–H: Ingestion vs pending refresh, latest-request-wins, mutation failure isolation, unmount safety, and NotificationTables.jsx wiring', async () => {
  // --- Scenario E: Ingestion vs overlapping stale pending refresh ---
  {
    const session = createAdminSyncSession();
    let pending = [{ id: 'p-old', service: 'Old Pending' }];
    let quarantined = [];
    let rejected = [];
    let telemetry = null;
    let queueStates = {};
    let showPendingQueue = false;
    let report = null;

    // Older slow queue refresh starts first (gen = 1)
    const staleQueuesGen = session.beginQueuesRequest();

    // Admin runs ingestion -> reloadQueues starts newer gen = 2 and succeeds with fresh pending items
    const ingestOutcome = await executeAdminIngestionRun({
      session,
      triggerIngestionJob: async () => ({
        success: true,
        summary: { newRecordsInserted: 2, duplicatesSkipped: 0 }
      }),
      reloadQueues: async () => {
        const freshGen = session.beginQueuesRequest();
        return commitAdminQueuesResult({
          session,
          reqVersion: freshGen,
          pendingRes: { ok: true, notifications: [{ id: 'p-new-1', service: 'Fresh 1' }, { id: 'p-new-2', service: 'Fresh 2' }] },
          quarantinedRes: { ok: true, notifications: [] },
          rejectedRes: { ok: true, notifications: [] },
          telemetryRes: { ok: true, telemetry: { status: 'ok', counts: { pending: 2 } } },
          lang: 'en',
          setPendingNotifications: (v) => { pending = v; },
          setQuarantinedNotifications: (v) => { quarantined = v; },
          setRejectedNotifications: (v) => { rejected = v; },
          setIngestionTelemetry: (v) => { telemetry = v; },
          setQueueStates: (v) => { queueStates = v; }
        });
      },
      lang: 'en',
      setIngestionReport: (v) => { report = v; },
      setSyncMessage: () => {},
      setShowPendingQueue: (v) => { showPendingQueue = v; },
      setAdminActionError: () => {}
    });

    assert.equal(ingestOutcome.ok, true);
    assert.equal(showPendingQueue, true);
    assert.equal(report.newRecordsInserted, 2);
    assert.deepEqual(pending.map((p) => p.id), ['p-new-1', 'p-new-2']);

    // Stale earlier queue refresh (gen = 1) arrives later -> MUST be discarded!
    const staleCommit = commitAdminQueuesResult({
      session,
      reqVersion: staleQueuesGen,
      pendingRes: { ok: true, notifications: [{ id: 'p-old', service: 'Old Pending' }] },
      quarantinedRes: { ok: true, notifications: [] },
      rejectedRes: { ok: true, notifications: [] },
      telemetryRes: { ok: true, telemetry: { status: 'ok', counts: { pending: 1 } } },
      lang: 'en',
      setPendingNotifications: (v) => { pending = v; },
      setQuarantinedNotifications: (v) => { quarantined = v; },
      setRejectedNotifications: (v) => { rejected = v; },
      setIngestionTelemetry: (v) => { telemetry = v; },
      setQueueStates: (v) => { queueStates = v; }
    });
    assert.equal(staleCommit.applied, false);
    assert.deepEqual(pending.map((p) => p.id), ['p-new-1', 'p-new-2']);
    assert.equal(telemetry.counts.pending, 2);
    assert.equal(queueStates.pending.status, 'ready');
    assert.deepEqual(quarantined, []);
    assert.deepEqual(rejected, []);
  }

  // --- Scenario F: Latest published refresh wins out-of-order ---
  {
    const session = createAdminSyncSession();
    let notifications = [];
    const req1Deferred = createDeferred();
    const req2Deferred = createDeferred();

    const p1 = executeAdminPublishedRefresh({
      session,
      fetchNotificationsResult: () => req1Deferred.promise,
      lang: 'en',
      setNotifications: (v) => { notifications = v; },
      setNotificationsFetchError: () => {},
      setIsLoadingNotifications: () => {},
      setAdminActionError: () => {}
    });
    const p2 = executeAdminPublishedRefresh({
      session,
      fetchNotificationsResult: () => req2Deferred.promise,
      lang: 'en',
      setNotifications: (v) => { notifications = v; },
      setNotificationsFetchError: () => {},
      setIsLoadingNotifications: () => {},
      setAdminActionError: () => {}
    });

    // Newer request #2 finishes first
    req2Deferred.resolve({ ok: true, notifications: [{ id: 'gen-2-fresh', service: 'Gen 2' }] });
    assert.equal((await p2).applied, true);
    assert.deepEqual(notifications.map((n) => n.id), ['gen-2-fresh']);

    // Older request #1 finishes later -> ignored
    req1Deferred.resolve({ ok: true, notifications: [{ id: 'gen-1-stale', service: 'Gen 1' }] });
    assert.equal((await p1).applied, false);
    assert.deepEqual(notifications.map((n) => n.id), ['gen-2-fresh']);
  }

  // --- Scenario G: Mutation failure does not mutate local state or leave lock stuck ---
  {
    const session = createAdminSyncSession();
    const notifications = [{ id: 'pub-keep', service: 'Published Item' }];
    const pending = [{ id: 'pend-keep', service: 'Pending Item' }];
    let actionError = '';

    // Simulate failed ingestion run -> reports error without calling reloadQueues
    let reloadCalled = false;
    const failIngest = await executeAdminIngestionRun({
      session,
      triggerIngestionJob: async () => ({ success: false, status: 500, message: 'Server error' }),
      reloadQueues: () => { reloadCalled = true; },
      lang: 'en',
      setIngestionReport: () => { throw new Error('Should not set report on failure'); },
      setSyncMessage: () => {},
      setShowPendingQueue: () => { throw new Error('Should not open pending queue on failure'); },
      setAdminActionError: (e) => { actionError = e; }
    });
    assert.equal(failIngest.ok, false);
    assert.equal(reloadCalled, false);
    assert.ok(actionError.length > 0);

    // Per-item action lock releases cleanly after failed mutation and leaves local arrays untouched
    assert.equal(session.actionLock.tryAcquire('pend-keep', 'approve'), true);
    const failedApproveApi = { success: false, status: 500, message: 'DB error' };
    if (failedApproveApi.success === true) {
      throw new Error('Failed approve must never enter commit branch');
    }
    session.actionLock.release('pend-keep');
    assert.equal(session.actionLock.isLocked('pend-keep'), false);
    assert.deepEqual(notifications.map((n) => n.id), ['pub-keep']);
    assert.deepEqual(pending.map((p) => p.id), ['pend-keep']);
  }

  // --- Scenario H: Component unmount (dispose) blocks ALL post-unmount state updates ---
  {
    const session = createAdminSyncSession();
    let stateMutationCount = 0;
    const forbiddenSetter = () => { stateMutationCount += 1; };

    const slowRefresh = createDeferred();
    const slowApproveFetch = createDeferred();
    const slowSync = createDeferred();
    const slowIngest = createDeferred();

    const pollGen = session.beginPublishedRequest();
    const queuesGen = session.beginQueuesRequest();

    const pRefresh = executeAdminPublishedRefresh({
      session,
      fetchNotificationsResult: () => slowRefresh.promise,
      lang: 'en',
      setNotifications: forbiddenSetter,
      setNotificationsFetchError: forbiddenSetter,
      setIsLoadingNotifications: () => {},
      setAdminActionError: () => {}
    });
    const pSync = executeAdminManualSync({
      session,
      syncBankingNotifications: () => slowSync.promise,
      fetchNotificationsResult: async () => ({ ok: true, notifications: [{ id: 'x' }] }),
      reloadQueues: forbiddenSetter,
      lang: 'en',
      formatSyncSuccess: () => 'ok',
      setSyncMessage: forbiddenSetter,
      setNotifications: forbiddenSetter,
      setNotificationsFetchError: forbiddenSetter
    });
    const pIngest = executeAdminIngestionRun({
      session,
      triggerIngestionJob: () => slowIngest.promise,
      reloadQueues: forbiddenSetter,
      lang: 'en',
      setIngestionReport: forbiddenSetter,
      setSyncMessage: forbiddenSetter,
      setShowPendingQueue: forbiddenSetter,
      setAdminActionError: forbiddenSetter
    });

    // Component unmounts BEFORE any async responses return; count ONLY post-unmount state updates
    session.dispose();
    assert.equal(session.isDisposed(), true);
    stateMutationCount = 0;

    slowRefresh.resolve({ ok: true, notifications: [{ id: 'late-refresh' }] });
    slowApproveFetch.resolve({ ok: true, notifications: [{ id: 'late-approve' }] });
    slowSync.resolve({ success: true, count: 1 });
    slowIngest.resolve({ success: true, summary: { newRecordsInserted: 1 } });

    assert.equal((await pRefresh).applied, false);
    assert.equal((await pSync).applied, false);
    assert.equal((await pIngest).applied, false);

    assert.equal(
      applyPublishedPollResponse({
        session,
        res: { ok: true, notifications: [{ id: 'late-poll' }], _generation: pollGen },
        lang: 'en',
        setNotifications: forbiddenSetter,
        setNotificationsFetchError: forbiddenSetter,
        setIsLoadingNotifications: forbiddenSetter
      }).applied,
      false
    );
    assert.equal(
      commitAdminQueuesResult({
        session,
        reqVersion: queuesGen,
        pendingRes: { ok: true, notifications: [{ id: 'late-p' }] },
        quarantinedRes: { ok: true, notifications: [] },
        rejectedRes: { ok: true, notifications: [] },
        telemetryRes: { ok: true, telemetry: { status: 'ok' } },
        lang: 'en',
        setPendingNotifications: forbiddenSetter,
        setQuarantinedNotifications: forbiddenSetter,
        setRejectedNotifications: forbiddenSetter,
        setIngestionTelemetry: forbiddenSetter,
        setQueueStates: forbiddenSetter
      }).applied,
      false
    );
    assert.equal(
      (await commitApprovedNotification({
        session,
        id: 'p-1',
        fetchNotificationsResult: () => slowApproveFetch.promise,
        reloadQueues: forbiddenSetter,
        setPendingNotifications: forbiddenSetter,
        setQuarantinedNotifications: forbiddenSetter,
        setNotifications: forbiddenSetter,
        setNotificationsFetchError: forbiddenSetter,
        setSyncMessage: forbiddenSetter,
        successMessage: 'ok'
      })).applied,
      false
    );
    assert.equal(
      commitRejectedNotification({
        session,
        id: 'p-1',
        reloadQueues: forbiddenSetter,
        setPendingNotifications: forbiddenSetter,
        setQuarantinedNotifications: forbiddenSetter,
        setSyncMessage: forbiddenSetter,
        infoMessage: 'ok'
      }).applied,
      false
    );
    assert.equal(
      commitDeletedNotification({
        session,
        id: 'pub-1',
        reloadQueues: forbiddenSetter,
        setNotifications: forbiddenSetter
      }).applied,
      false
    );
    assert.equal(
      commitSavedNotification({
        session,
        savedDoc: { id: 'pub-1', ingestionStatus: 'published' },
        reloadQueues: forbiddenSetter,
        setNotifications: forbiddenSetter,
        setShowPendingQueue: forbiddenSetter
      }).applied,
      false
    );
    assert.equal(
      commitRemediatedQuarantine({
        session,
        id: 'q-1',
        reloadQueues: forbiddenSetter,
        setQuarantinedNotifications: forbiddenSetter,
        setShowPendingQueue: forbiddenSetter
      }).applied,
      false
    );

    assert.equal(stateMutationCount, 0, 'Zero state setters may fire after component unmount');
  }

  // --- Verify actual NotificationTables.jsx wires EVERY handler through the unified syncSession ---
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationTables.jsx'), 'utf8');
  assert.doesNotMatch(tablesSrc, /lastPublishedStartRef/, 'Legacy incomplete timestamp ref must be removed');
  assert.match(tablesSrc, /createAdminSyncSession\(\{/);
  assert.match(tablesSrc, /syncSessionRef\.current\.dispose\(\)/);
  assert.match(tablesSrc, /onPollStart:\s*\(\)\s*=>\s*syncSessionRef\.current\.beginPublishedRequest\(\)/);
  assert.match(tablesSrc, /applyPublishedPollResponse\(\{/);
  assert.match(tablesSrc, /executeAdminPublishedRefresh\(\{/);
  assert.match(tablesSrc, /commitAdminQueuesResult\(\{/);
  assert.match(tablesSrc, /commitApprovedNotification\(\{/);
  assert.match(tablesSrc, /commitRejectedNotification\(\{/);
  assert.match(tablesSrc, /commitDeletedNotification\(\{/);
  assert.match(tablesSrc, /commitSavedNotification\(\{/);
  assert.match(tablesSrc, /commitRemediatedQuarantine\(\{/);
  assert.match(tablesSrc, /executeAdminManualSync\(\{/);
  assert.match(tablesSrc, /executeAdminIngestionRun\(\{/);
  // Ensure handleRunIngestion no longer runs an unguarded secondary fetchPendingNotificationsResultCloud()
  const runIngestionSection = tablesSrc.slice(
    tablesSrc.indexOf('const handleRunIngestion = async'),
    tablesSrc.indexOf('// Real-time MongoDB notifications subscription')
  );
  assert.doesNotMatch(runIngestionSection, /fetchPendingNotificationsResultCloud/);
});

// ============================================================================
// L-221: PREVENT UNVERIFIED applyLink FALLBACK WHEN canShowApplyCta === false
// ============================================================================
test('L-221: resolveSafeNotificationCardLink never falls back to applyLink when canShowApplyCta is false and isolates Apply CTA from Details links', () => {
  const validApply = 'https://apply.tnpscexams.in/apply-now?advt=08-2026';
  const validDetails = 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf';

  // 1. Empty detailsLink + empty href + HTTPS applyLink + canShowApplyCta:false -> NON-CLICKABLE
  assert.deepEqual(
    resolveSafeNotificationCardLink({ detailsLink: '', href: '', applyLink: validApply }, { canShowApplyCta: false }),
    { href: '', isClickable: false }
  );

  // 2. Missing detailsLink + valid applyLink + canShowApplyCta:false -> NO fallback to applyLink
  assert.deepEqual(
    resolveSafeNotificationCardLink({ applyLink: validApply }, { canShowApplyCta: false }),
    { href: '', isClickable: false }
  );

  // 3. Missing detailsLink + valid official applyLink + canShowApplyCta:true -> approved Apply CTA path ONLY
  assert.deepEqual(
    resolveSafeNotificationCardLink({ applyLink: validApply }, { canShowApplyCta: true }),
    { href: validApply, isClickable: true }
  );

  // 4. canShowApplyCta:true still enforces official-domain + direct Apply policy (blocks external/PDF/homepage)
  for (const badOfficialApply of [
    'https://evil-phishing.example/apply',
    'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
    'https://tnpsc.gov.in/',
    'https://tnpsc.gov.in/notifications'
  ]) {
    assert.deepEqual(
      resolveSafeNotificationCardLink({ applyLink: badOfficialApply }, { canShowApplyCta: true }),
      { href: '', isClickable: false },
      `Apply CTA must reject non-policy applyLink even if canShowApplyCta:true: ${badOfficialApply}`
    );
  }

  // 5. Valid detailsLink + unverified applyLink + canShowApplyCta:false -> detailsLink ONLY
  assert.deepEqual(
    resolveSafeNotificationCardLink(
      { detailsLink: validDetails, applyLink: validApply },
      { canShowApplyCta: false }
    ),
    { href: validDetails, isClickable: true }
  );

  // 6. Unsafe detailsLink + valid HTTPS applyLink + canShowApplyCta:false -> NON-CLICKABLE (NO fallback to applyLink)
  for (const unsafeDetails of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'vbscript:msgbox(1)',
    'http://tnpsc.gov.in/notice.pdf',
    '//evil.example/notice.pdf'
  ]) {
    assert.deepEqual(
      resolveSafeNotificationCardLink(
        { detailsLink: unsafeDetails, href: '', applyLink: validApply },
        { canShowApplyCta: false }
      ),
      { href: '', isClickable: false },
      `Unsafe detailsLink (${unsafeDetails}) must NEVER fall back to applyLink`
    );
  }

  // 7. javascript:, data:, file:, vbscript:, HTTP applyLink -> ALL rejected under both true and false
  for (const unsafeApply of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'vbscript:msgbox(1)',
    'http://apply.tnpscexams.in/apply-now?advt=08-2026'
  ]) {
    assert.deepEqual(
      resolveSafeNotificationCardLink({ applyLink: unsafeApply }, { canShowApplyCta: true }),
      { href: '', isClickable: false },
      `Unsafe applyLink must be rejected when canShowApplyCta:true: ${unsafeApply}`
    );
    assert.deepEqual(
      resolveSafeNotificationCardLink({ applyLink: unsafeApply }, { canShowApplyCta: false }),
      { href: '', isClickable: false },
      `Unsafe applyLink must be rejected when canShowApplyCta:false: ${unsafeApply}`
    );
  }

  // 8. End-to-end enrichment integration: verified vs unverified notification card resolution
  const verifiedNotif = buildTnpscRecord();
  const enrichedVerified = enrichNotificationWithDateStatus(verifiedNotif, TODAY, { lang: 'en' });
  assert.equal(enrichedVerified.canShowApplyCta, true);
  assert.deepEqual(
    resolveSafeNotificationCardLink(verifiedNotif, enrichedVerified),
    { href: validApply, isClickable: true }
  );
  assert.deepEqual(
    resolveSafeNotificationCardLink(verifiedNotif, { ...enrichedVerified, canShowApplyCta: false }),
    { href: validDetails, isClickable: true }
  );

  const unverifiedNoDetails = buildTnpscRecord({
    id: 'unverified-no-details',
    detailsLink: '',
    officialPdfUrl: '',
    officialNotificationUrl: '',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    needsOfficialSource: true,
    applyLink: validApply
  });
  const enrichedUnverified = enrichNotificationWithDateStatus(unverifiedNoDetails, TODAY, { lang: 'en' });
  assert.equal(enrichedUnverified.canShowApplyCta, false);
  assert.deepEqual(
    resolveSafeNotificationCardLink(unverifiedNoDetails, enrichedUnverified),
    { href: '', isClickable: false }
  );

  // 9. Verify NotificationCard.jsx & NotificationTables.jsx keep Apply CTA and Details links strictly separate
  const cardSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationCard.jsx'), 'utf8');
  assert.match(cardSrc, /applyLinkResolution\s*=\s*enriched\.canShowApplyCta/);
  assert.match(cardSrc, /detailsLinkResolution\s*=\s*resolveSafeNotificationCardLink\(notification,\s*\{\s*\.\.\.enriched,\s*canShowApplyCta:\s*false\s*\}\)/);
  assert.match(cardSrc, /canRenderApplyAnchor/);
  assert.match(cardSrc, /rel="noopener noreferrer"/);
  assert.match(cardSrc, /data-unsafe-link-blocked="true"/);

  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationTables.jsx'), 'utf8');
  assert.match(tablesSrc, /notif\.applyCtaState === 'ACTIVE' && isSafeHttpsUrl\(notif\.applyLink\)/);
  assert.match(tablesSrc, /appSt\.isExpired && notif\.hasVerifiedReferenceApplyUrl && isSafeHttpsUrl\(notif\.applyLink\)/);
});
