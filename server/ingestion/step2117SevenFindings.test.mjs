import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getKolkataToday,
  enrichNotificationWithDateStatus,
  evaluateDirectApplyUrlPolicy,
  isGenericOrListingApplyUrl,
  isGenericNoticeListingUrl,
  deduplicateNotificationsById,
  formatVerificationReason,
  formatVerificationReasonsList,
  formatAdminMutationError,
  syncLegacyGenericDetailsLink,
  resolveModalNotificationCategory,
  computeAdminDashboardCounts
} from '../../src/utils/notificationDateHelper.js';
import {
  fetchNotificationsMongo,
  fetchNotificationsResultMongo,
  saveNotificationMongo,
  resolveQuarantinedEvidenceMongo,
  fetchAllTokensMongo,
  fetchSingleCustomerProfileMongo,
  normalizeAdminMutationResult
} from '../../src/utils/mongoService.js';
import { INITIAL_NOTIFICATIONS } from '../../src/data/initialNotifications.js';
import {
  registerNotificationAndIngestionRoutes,
  sanitizeAuditNote,
  normalizeCategoryStr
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

function createInMemoryNotificationModel(initialDocs = [], { failFind = false } = {}) {
  const rows = initialDocs.map((d) => structuredClone(d));

  function makeCursor(arr) {
    return {
      sort() { return this; },
      maxTimeMS() { return this; },
      lean: async () => {
        if (failFind) throw new Error('Simulated DB read failure');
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
      const matched = rows.filter((d) => matchesFilter(d, filter));
      return makeCursor(matched);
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
      if (idx >= 0) {
        rows[idx] = next;
      } else {
        rows.push(next);
      }
      return structuredClone(next);
    },
    async deleteMany(filter = {}) {
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (matchesFilter(rows[i], filter)) rows.splice(i, 1);
      }
      return { deletedCount: 1 };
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
  const Notification = createInMemoryNotificationModel(initialDocs, { failFind: Boolean(opts.failFind) });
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
// H-1: ADMIN COUNTS MUST MATCH BACKEND DATABASE COUNTS
// ============================================================================
test('H-1: Admin fetch sends includeExpired=true while public fetch remains unchanged', async () => {
  const requestedUrls = [];
  await withMockFetch(async (url) => {
    requestedUrls.push(String(url));
    return {
      ok: true,
      status: 200,
      json: async () => []
    };
  }, async () => {
    await fetchNotificationsMongo('all', 'all');
    await fetchNotificationsResultMongo('all', 'all', { includeExpired: true });
  });

  assert.equal(requestedUrls.length, 2);
  assert.doesNotMatch(requestedUrls[0], /includeExpired=true/, 'Public fetch must NOT pass includeExpired=true');
  assert.match(requestedUrls[1], /\/notifications\?includeExpired=true$/, 'Admin fetch MUST pass includeExpired=true');

  // Verify NotificationTables.jsx wires Admin fetch with includeExpired: true and never falls back to INITIAL_NOTIFICATIONS in Admin mode
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationTables.jsx'), 'utf8');
  assert.match(tablesSrc, /includeExpired:\s*true/);
  assert.match(tablesSrc, /useState\(\(\) => \(isAdmin \? \[\] : INITIAL_NOTIFICATIONS\)\)/);
  assert.doesNotMatch(tablesSrc, /isAdmin && \(!data \|\| data\.length === 0\)[\s\S]{0,200}syncBankingNotificationsCloud/);
});

test('H-1: Empty DB, Loading state, and Fetch Error never show INITIAL_NOTIFICATIONS seed counts in Admin mode', async () => {
  // 1. Backend GET /api/notifications?includeExpired=true on genuine empty DB returns [] (never seed fallback)
  const { app: emptyApp } = setupRoutes([], { seedFallback: INITIAL_NOTIFICATIONS });
  const adminEmptyResp = await emptyApp.invoke('GET', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    query: { includeExpired: 'true' }
  });
  assert.equal(adminEmptyResp.statusCode, 200);
  assert.deepEqual(adminEmptyResp.body, [], 'Admin genuine empty DB must return [] rather than INITIAL_NOTIFICATIONS');

  // Public GET /api/notifications unchanged (still serves public fallback when DB empty)
  const publicEmptyResp = await emptyApp.invoke('GET', '/api/notifications', {});
  assert.equal(publicEmptyResp.statusCode, 200);
  assert.ok(publicEmptyResp.body.length > 0, 'Public listing fallback behavior must remain unchanged');

  // 2. Backend DB read failure for Admin returns HTTP 503 (never silent seed data)
  const { app: failApp } = setupRoutes([], { failFind: true, seedFallback: INITIAL_NOTIFICATIONS });
  const adminFailResp = await failApp.invoke('GET', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    query: { includeExpired: 'true' }
  });
  assert.equal(adminFailResp.statusCode, 503);
  assert.equal(adminFailResp.body.success, false);

  // 3. Frontend Admin state machine: Loading, Fetch Error, Genuine Empty DB
  const loadingView = computeAdminDashboardCounts({
    isAdmin: true,
    isLoading: true,
    publishedList: [],
    today: TODAY,
    lang: 'ta'
  });
  assert.equal(loadingView.state, 'loading');
  assert.equal(loadingView.counts.verified, null);
  assert.equal(loadingView.counts.reviewNeeded, null);
  assert.equal(loadingView.counts.closed, null);
  assert.equal(loadingView.enrichedPublished.length, 0);

  const errorView = computeAdminDashboardCounts({
    isAdmin: true,
    isLoading: false,
    fetchError: 'Database unavailable',
    publishedList: [],
    today: TODAY,
    lang: 'ta'
  });
  assert.equal(errorView.state, 'error');
  assert.equal(errorView.counts.verified, null);
  assert.equal(errorView.counts.reviewNeeded, null);
  assert.equal(errorView.counts.closed, null);
  assert.equal(errorView.enrichedPublished.length, 0);

  const emptyView = computeAdminDashboardCounts({
    isAdmin: true,
    isLoading: false,
    fetchError: null,
    publishedList: [],
    pendingList: [],
    quarantinedList: [],
    rejectedList: [],
    today: TODAY,
    lang: 'ta'
  });
  assert.equal(emptyView.state, 'empty');
  assert.equal(emptyView.counts.published, 0);
  assert.equal(emptyView.counts.verified, 0);
  assert.equal(emptyView.counts.reviewNeeded, 0);
  assert.equal(emptyView.counts.closed, 0);
  assert.equal(emptyView.enrichedPublished.length, 0);
});

test('H-1: Deduplication by stable ID and exact parity between backend telemetry counts and Admin UI buckets', async () => {
  const verifiedDoc = buildValidOfficialNotification({ id: 'pub-verified-1' });
  const reviewNeededDoc = buildValidOfficialNotification({
    id: 'pub-review-1',
    sourceIntegrityVerified: false,
    isVerified: false,
    officialPdfUrl: '',
    detailsLink: 'https://tnpsc.gov.in/'
  });
  const closedDoc = buildValidOfficialNotification({
    id: 'pub-closed-1',
    openingDate: '01-01-2025',
    closingDate: '15-01-2025',
    examDate: '10-02-2025'
  });
  // Intentional duplicate row with same stable id to verify deduplication
  const duplicateVerifiedDoc = buildValidOfficialNotification({
    id: 'pub-verified-1',
    updatedAt: new Date('2026-11-29T12:00:00Z')
  });
  const pendingDoc = buildValidOfficialNotification({ id: 'pend-1', ingestionStatus: 'pending_review', isVerified: false });
  const quarantinedDoc = buildValidOfficialNotification({ id: 'quar-1', ingestionStatus: 'quarantined', quarantineReason: 'TEST', isVerified: false });
  const rejectedDoc = buildValidOfficialNotification({ id: 'rej-1', ingestionStatus: 'rejected', isVerified: false });

  const { app } = setupRoutes([
    verifiedDoc,
    duplicateVerifiedDoc,
    reviewNeededDoc,
    closedDoc,
    pendingDoc,
    quarantinedDoc,
    rejectedDoc
  ]);

  const adminFeed = await app.invoke('GET', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    query: { includeExpired: 'true' }
  });
  const telemetry = await app.invoke('GET', '/api/notifications/ingestion-status', {
    headers: { 'x-admin-token': 'valid-admin-token' }
  });

  assert.equal(adminFeed.statusCode, 200);
  assert.equal(telemetry.statusCode, 200);
  // Deduplicated: 3 unique published records (1 verified + 1 reviewNeeded + 1 closed), including expired closedDoc!
  assert.equal(adminFeed.body.length, 3);
  assert.equal(telemetry.body.counts.published, 3);
  assert.equal(telemetry.body.counts.verified, 1);
  assert.equal(telemetry.body.counts.reviewNeeded, 1);
  assert.equal(telemetry.body.counts.closed, 1);
  assert.equal(telemetry.body.counts.pending, 1);
  assert.equal(telemetry.body.counts.quarantined, 1);
  assert.equal(telemetry.body.counts.rejected, 1);

  const dashboard = computeAdminDashboardCounts({
    isAdmin: true,
    isLoading: false,
    fetchError: null,
    publishedList: adminFeed.body,
    pendingList: [pendingDoc],
    quarantinedList: [quarantinedDoc],
    rejectedList: [rejectedDoc],
    ingestionTelemetry: telemetry.body,
    today: TODAY,
    lang: 'en'
  });

  assert.equal(dashboard.counts.published, telemetry.body.counts.published);
  assert.equal(dashboard.counts.verified, telemetry.body.counts.verified);
  assert.equal(dashboard.counts.reviewNeeded, telemetry.body.counts.reviewNeeded);
  assert.equal(dashboard.counts.closed, telemetry.body.counts.closed);
  assert.equal(dashboard.counts.pending, telemetry.body.counts.pending);
  assert.equal(dashboard.counts.quarantine, telemetry.body.counts.quarantined);
  assert.equal(dashboard.counts.rejected, telemetry.body.counts.rejected);

  // Public feed without includeExpired still hides the 2025 expired record
  const publicFeed = await app.invoke('GET', '/api/notifications', {});
  assert.equal(publicFeed.body.some((x) => x.id === 'pub-closed-1'), false);
});

// ============================================================================
// H-2: EVIDENCE VALIDATION REASONS MUST REACH ADMIN UI
// ============================================================================
test('H-2: HTTP 400 EVIDENCE_UNRESOLVED reasons, unknown reason codes, HTTP 403, HTTP 200, network failure, and fetchJson regression', async () => {
  // 1. HTTP 400 EVIDENCE_UNRESOLVED with multiple reasons + unknown reason code + sensitive field non-leakage
  const res400 = await withMockFetch(async () => ({
    ok: false,
    status: 400,
    json: async () => ({
      success: false,
      error: 'EVIDENCE_UNRESOLVED',
      message: 'Quarantined notification still has unresolved issues.',
      reasons: [
        'MISSING_OFFICIAL_SOURCE_EVIDENCE',
        'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE',
        'UNKNOWN_FUTURE_POLICY_CODE_99'
      ],
      internalDebugSecret: 'MUST_NOT_LEAK_TO_UI'
    })
  }), () => resolveQuarantinedEvidenceMongo('q-1', { confirmRemediation: true }));

  assert.equal(res400.success, false);
  assert.equal(res400.status, 400);
  assert.equal(res400.authExpired, false);
  assert.deepEqual(res400.reasons, [
    'MISSING_OFFICIAL_SOURCE_EVIDENCE',
    'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE',
    'UNKNOWN_FUTURE_POLICY_CODE_99'
  ]);
  assert.equal(Object.prototype.hasOwnProperty.call(res400, 'internalDebugSecret'), false);

  const formattedTa = formatAdminMutationError(res400, 'ta');
  assert.equal(formattedTa.isAuthError, false);
  assert.equal(formattedTa.reasons.length, 3);
  assert.match(formattedTa.reasons[0].label, /PDF URL/);
  assert.match(formattedTa.reasons[1].label, /நேரடி விண்ணப்ப/);
  assert.match(formattedTa.reasons[2].label, /UNKNOWN_FUTURE_POLICY_CODE_99/);
  assert.equal(JSON.stringify(formattedTa).includes('MUST_NOT_LEAK_TO_UI'), false);

  // 2. HTTP 403 expired session explicitly detected (never collapsed to null/generic validation failure)
  const res403 = await withMockFetch(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' })
  }), () => saveNotificationMongo({ id: 'n-1', service: 'Test' }));
  assert.equal(res403.success, false);
  assert.equal(res403.status, 403);
  assert.equal(res403.authExpired, true);
  const formatted403 = formatAdminMutationError(res403, 'ta');
  assert.equal(formatted403.isAuthError, true);
  assert.match(formatted403.title, /401\/403|session expired|அமர்வு காலாவதியானது/i);

  // Null response must never be treated as success or generic validation failure
  const formattedNull = formatAdminMutationError(null, 'en');
  assert.equal(formattedNull.isAuthError, true);
  assert.match(formattedNull.title, /session expired|permission denied/i);

  // 3. Normal HTTP 200 success
  const res200 = await withMockFetch(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ success: true, notification: { id: 'n-1', service: 'OK' } })
  }), () => saveNotificationMongo({ id: 'n-1', service: 'OK' }));
  assert.equal(res200.success, true);
  assert.equal(res200.notification.id, 'n-1');

  // 4. Network failure
  const resNetErr = await withMockFetch(async () => {
    throw new TypeError('Failed to fetch');
  }, () => resolveQuarantinedEvidenceMongo('q-1', { confirmRemediation: true }));
  assert.equal(resNetErr.success, false);
  assert.equal(resNetErr.networkError, true);
  const formattedNet = formatAdminMutationError(resNetErr, 'en');
  assert.equal(formattedNet.isNetworkError, true);
  assert.match(formattedNet.title, /Network connection error/i);

  // 5. Existing fetchJson() callers regression (403 -> null/[], 400 -> throws Error with err.data)
  const tokens403 = await withMockFetch(async () => ({
    ok: false,
    status: 403,
    json: async () => ({ error: 'FORBIDDEN' })
  }), () => fetchAllTokensMongo());
  assert.deepEqual(tokens403, [], 'Existing fetchJson() caller fetchAllTokensMongo must keep returning [] on 403');

  await assert.rejects(
    () => withMockFetch(async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: 'INVALID_PHONE', message: 'Bad phone number' })
    }), () => fetchSingleCustomerProfileMongo('9876543210')),
    (err) => {
      assert.equal(err.status, 400);
      assert.equal(err.data?.error, 'INVALID_PHONE');
      return true;
    }
  );

  // Verify normalizeAdminMutationResult handles null cleanly
  assert.equal(normalizeAdminMutationResult(null).networkError, true);
});

// ============================================================================
// H-3: LEGACY GENERIC detailsLink MUST NOT ACCIDENTALLY UNVERIFY PUBLISHED RECORDS
// ============================================================================
test('H-3: Legacy generic detailsLink syncs from valid official PDF/notice URL and preserves published records on failure', async () => {
  // Frontend helper sync tests
  const syncedFromPdf = syncLegacyGenericDetailsLink(
    { detailsLink: 'https://tnpsc.gov.in/', officialPdfUrl: '' },
    'officialPdfUrl',
    'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf'
  );
  assert.equal(syncedFromPdf.detailsLink, 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf');

  const syncedFromNotice = syncLegacyGenericDetailsLink(
    { detailsLink: 'https://tnpsc.gov.in/', officialNotificationUrl: '' },
    'officialNotificationUrl',
    'https://tnpsc.gov.in/English/Notification/08_2026'
  );
  assert.equal(syncedFromNotice.detailsLink, 'https://tnpsc.gov.in/English/Notification/08_2026');

  // Generic homepage entered into officialPdfUrl must NEVER be promoted
  const notPromotedGeneric = syncLegacyGenericDetailsLink(
    { detailsLink: 'https://tnpsc.gov.in/', officialPdfUrl: '' },
    'officialPdfUrl',
    'https://tnpsc.gov.in/'
  );
  assert.equal(notPromotedGeneric.detailsLink, 'https://tnpsc.gov.in/');
  assert.equal(isGenericNoticeListingUrl(notPromotedGeneric.detailsLink), true);

  // Backend test 1: Legacy generic detailsLink + valid official PDF evidence + valid direct apply URL -> verifies cleanly!
  const legacyPublished = buildValidOfficialNotification({
    id: 'legacy-pub-1',
    detailsLink: 'https://tnpsc.gov.in/',
    officialPdfUrl: '',
    officialNotificationNumber: '',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    status: 'under_review'
  });
  const verifiedPublished = buildValidOfficialNotification({ id: 'already-verified-1' });
  const { app, Notification } = setupRoutes([legacyPublished, verifiedPublished]);

  const pdfUpgrade = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'legacy-pub-1',
      organization: 'Tamil Nadu Public Service Commission (TNPSC)',
      service: legacyPublished.service,
      officialNotificationNumber: 'Advt. No. 08/2026',
      officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      detailsLink: 'https://tnpsc.gov.in/', // Legacy generic detailsLink still in payload!
      applyLink: 'https://apply.tnpscexams.in/apply-now?advt=08-2026',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      examDate: '15-02-2027'
    }
  });
  assert.equal(pdfUpgrade.statusCode, 200);
  assert.equal(pdfUpgrade.body.notification.detailsLink, 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf');
  assert.equal(pdfUpgrade.body.notification.isVerified, true);
  assert.equal(pdfUpgrade.body.notification.sourceIntegrityVerified, true);
  assert.equal(pdfUpgrade.body.notification.applicationDatesVerified, true);
  assert.equal(pdfUpgrade.body.notification.status, 'active');
  assert.equal(pdfUpgrade.body.notification.canShowApplyCta, true);

  // Backend test 2: Legacy generic detailsLink + valid officialNotificationUrl (no PDF yet) -> syncs detailsLink, stays unverified (incomplete evidence)
  const legacyForNoticeOnly = buildValidOfficialNotification({
    id: 'legacy-pub-notice-only',
    detailsLink: 'https://tnpsc.gov.in/',
    officialPdfUrl: '',
    officialNotificationUrl: '',
    officialNotificationNumber: '',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });
  const { app: app2 } = setupRoutes([legacyForNoticeOnly]);
  const noticeOnlyRes = await app2.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'legacy-pub-notice-only',
      organization: 'Tamil Nadu Public Service Commission (TNPSC)',
      service: legacyForNoticeOnly.service,
      officialNotificationUrl: 'https://tnpsc.gov.in/English/Notification/08_2026',
      detailsLink: 'https://tnpsc.gov.in/',
      applyLink: 'https://apply.tnpscexams.in/apply-now?advt=08-2026',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      examDate: '15-02-2027',
      isVerified: true // Client spoof must be ignored!
    }
  });
  assert.equal(noticeOnlyRes.statusCode, 200);
  assert.equal(noticeOnlyRes.body.notification.detailsLink, 'https://tnpsc.gov.in/English/Notification/08_2026');
  assert.equal(noticeOnlyRes.body.notification.isVerified, false, 'Incomplete evidence without official PDF must NOT become verified');
  assert.equal(noticeOnlyRes.body.notification.canShowApplyCta, false);

  // Backend test 3: Generic URL only -> REJECTED with HTTP 400 and existing record untouched
  const genericOnlyRes = await app2.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'legacy-pub-notice-only',
      organization: 'Tamil Nadu Public Service Commission (TNPSC)',
      service: 'Attempted overwrite with generic homepage',
      officialPdfUrl: 'https://tnpsc.gov.in/',
      detailsLink: 'https://tnpsc.gov.in/',
      applyLink: 'https://tnpsc.gov.in/',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026'
    }
  });
  assert.equal(genericOnlyRes.statusCode, 400);
  assert.ok(genericOnlyRes.body.reasons.some((r) => r.includes('GENERIC')));

  // Backend test 4: Validation failure on already-verified published record preserves existing data untouched (no destructive demotion)
  const demotionAttempt = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'already-verified-1',
      organization: 'TNPSC',
      service: 'Accidental bad edit that drops evidence',
      officialNotificationNumber: '',
      officialPdfUrl: '',
      detailsLink: 'https://tnpsc.gov.in/',
      applyLink: 'https://tnpsc.gov.in/notifications',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026'
    }
  });
  assert.equal(demotionAttempt.statusCode, 400);
  assert.equal(demotionAttempt.body.error, 'EVIDENCE_UPDATE_REJECTED');
  assert.ok(Array.isArray(demotionAttempt.body.reasons) && demotionAttempt.body.reasons.length > 0);

  const preserved = Notification.getById('already-verified-1');
  assert.equal(preserved.isVerified, true);
  assert.equal(preserved.sourceIntegrityVerified, true);
  assert.equal(preserved.applicationDatesVerified, true);
  assert.equal(preserved.status, 'active');
  assert.equal(preserved.service, verifiedPublished.service, 'Existing verified published title must NOT be overwritten on validation failure');
});

// ============================================================================
// M-1: FRONTEND / BACKEND APPLY URL VALIDATION ALIGNMENT
// ============================================================================
test('M-1: Shared Apply URL policy blocks root/listings/PDFs/third-party/non-HTTPS, allows official portals & /login with backend domain gate', async () => {
  // Browser-bundle safety: notificationDateHelper.js MUST NOT import Node-only built-ins
  const helperSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'utils', 'notificationDateHelper.js'), 'utf8');
  assert.doesNotMatch(helperSrc, /from\s+['"](node:|fs|net|path|crypto|http|https|dns)['"]/);

  const blockedCases = [
    ['root homepage', 'https://tnpsc.gov.in/', 'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE'],
    ['apply root homepage', 'https://apply.tnpscexams.in/', 'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE'],
    ['/notifications listing', 'https://tnpsc.gov.in/notifications', 'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE'],
    ['/notices listing', 'https://ssc.gov.in/notices', 'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE'],
    ['/vacancies listing', 'https://opportunities.rbi.org.in/vacancies', 'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE'],
    ['/results listing', 'https://tnpsc.gov.in/results', 'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE'],
    ['/careers/current-openings', 'https://sbi.co.in/web/careers/current-openings', 'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE'],
    ['PDF document as applyLink', 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf', 'APPLY_LINK:PDF_URL_FORBIDDEN'],
    ['third-party aggregator', 'https://www.sarkariresult.com/tnpsc-apply', 'APPLY_LINK:UNTRUSTED_OR_THIRD_PARTY_HOST'],
    ['URL shortener', 'https://bit.ly/tnpsc-apply', 'APPLY_LINK:UNTRUSTED_OR_THIRD_PARTY_HOST'],
    ['HTTP non-HTTPS', 'http://apply.tnpscexams.in/apply-now', 'APPLY_LINK:NON_HTTPS_URL'],
    ['javascript protocol', 'javascript:alert(1)', 'APPLY_LINK:NON_HTTPS_URL']
  ];

  for (const [label, url, expectedReason] of blockedCases) {
    const policy = evaluateDirectApplyUrlPolicy(url);
    assert.equal(policy.valid, false, `${label} must be blocked by shared policy`);
    assert.equal(policy.reason, expectedReason, `${label} expected reason ${expectedReason}, got ${policy.reason}`);
    assert.equal(isGenericOrListingApplyUrl(url), true);

    // Frontend CTA enrichment parity: blocked URL must NEVER enable Apply CTA
    const enriched = enrichNotificationWithDateStatus(buildValidOfficialNotification({ applyLink: url }), TODAY, { lang: 'en' });
    assert.equal(enriched.canShowApplyCta, false, `Frontend CTA must stay disabled for ${label}`);
  }

  const allowedPathCases = [
    ['official apply portal', 'https://apply.tnpscexams.in/apply-now?advt=08-2026'],
    ['IBPS online portal', 'https://ibpsonline.ibps.in/sbipo26/'],
    ['official SSC /login portal', 'https://ssc.gov.in/login'],
    ['official Navy /en/account/login portal', 'https://www.joinindiannavy.gov.in/en/account/login']
  ];

  for (const [label, url] of allowedPathCases) {
    const policy = evaluateDirectApplyUrlPolicy(url);
    assert.equal(policy.valid, true, `${label} must pass shared Apply URL path policy`);
    assert.equal(isGenericOrListingApplyUrl(url), false);
  }

  // Backend final authority parity:
  // 1) Official SSC /login WITH matching SSC sourceKey & SSC notice -> PASSES
  const sscPending = buildValidOfficialNotification({
    id: 'ssc-login-ok',
    sourceKey: 'ssc_notices',
    category: 'ssc',
    organization: 'Staff Selection Commission (SSC)',
    service: 'SSC CGL Examination 2026',
    officialNotificationNumber: 'F.No. 3/1/2026-P&P-I',
    officialPdfUrl: 'https://ssc.gov.in/api/attachment/cgl-2026.pdf',
    detailsLink: 'https://ssc.gov.in/api/attachment/cgl-2026.pdf',
    applyLink: 'https://ssc.gov.in/login',
    ingestionStatus: 'quarantined',
    quarantineReason: 'DOC_CHECK',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });
  const { app } = setupRoutes([sscPending]);
  const sscOk = await app.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'ssc-login-ok' },
    body: {
      organization: sscPending.organization,
      service: sscPending.service,
      officialNotificationNumber: sscPending.officialNotificationNumber,
      officialPdfUrl: sscPending.officialPdfUrl,
      detailsLink: sscPending.detailsLink,
      applyLink: 'https://ssc.gov.in/login',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      examDate: '15-02-2027',
      confirmRemediation: true
    }
  });
  assert.equal(sscOk.statusCode, 200, 'Official https://ssc.gov.in/login must be accepted when backed by official SSC allowlist');

  // 2) Untrusted external /login -> STILL REJECTED by backend official domain policy!
  const untrustedLoginDoc = buildValidOfficialNotification({
    id: 'untrusted-login-q',
    sourceKey: '',
    ingestionStatus: 'quarantined',
    quarantineReason: 'BAD_HOST',
    isVerified: false
  });
  const { app: appUntrusted } = setupRoutes([untrustedLoginDoc]);
  const untrustedLoginRes = await appUntrusted.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'untrusted-login-q' },
    body: {
      organization: 'TNPSC',
      service: untrustedLoginDoc.service,
      officialNotificationNumber: 'Advt. No. 08/2026',
      officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      detailsLink: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      applyLink: 'https://random-fake-portal.com/login',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      examDate: '15-02-2027',
      confirmRemediation: true
    }
  });
  assert.equal(untrustedLoginRes.statusCode, 400);
  assert.equal(untrustedLoginRes.body.error, 'EVIDENCE_UNRESOLVED');
  assert.ok(untrustedLoginRes.body.reasons.some((r) => r.includes('UNVERIFIED_EXTERNAL_DOMAIN')));
});

// ============================================================================
// M-2: PRESERVE EXISTING sourceKey DURING QUARANTINE REMEDIATION
// ============================================================================
test('M-2: Quarantine remediation preserves existing tnpsc sourceKey across empty, null, omitted, and blocks mismatched host', async () => {
  const makeQuarantinedTnpsc = (id) => buildValidOfficialNotification({
    id,
    sourceKey: 'tnpsc',
    ingestionStatus: 'quarantined',
    quarantineReason: 'MISSING_EVIDENCE',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });

  const baseValidBody = {
    organization: 'Tamil Nadu Public Service Commission (TNPSC)',
    service: 'TNPSC Group II 2026',
    officialNotificationNumber: 'Advt. No. 08/2026',
    officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
    detailsLink: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
    applyLink: 'https://apply.tnpscexams.in/apply-now?advt=08-2026',
    openingDate: '01-11-2026',
    closingDate: '25-12-2026',
    examDate: '15-02-2027',
    confirmRemediation: true
  };

  // 1. Existing tnpsc + sourceKey: '' -> preserved
  const { app: app1, Notification: N1 } = setupRoutes([makeQuarantinedTnpsc('q-sk-empty')]);
  const rEmpty = await app1.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-sk-empty' },
    body: { ...baseValidBody, sourceKey: '' }
  });
  assert.equal(rEmpty.statusCode, 200);
  assert.equal(N1.getById('q-sk-empty').sourceKey, 'tnpsc');

  // 2. Existing tnpsc + sourceKey: null -> preserved
  const { app: app2, Notification: N2 } = setupRoutes([makeQuarantinedTnpsc('q-sk-null')]);
  const rNull = await app2.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-sk-null' },
    body: { ...baseValidBody, sourceKey: null }
  });
  assert.equal(rNull.statusCode, 200);
  assert.equal(N2.getById('q-sk-null').sourceKey, 'tnpsc');

  // 3. Existing tnpsc + sourceKey omitted -> preserved
  const { app: app3, Notification: N3 } = setupRoutes([makeQuarantinedTnpsc('q-sk-omit')]);
  const rOmit = await app3.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-sk-omit' },
    body: { ...baseValidBody }
  });
  assert.equal(rOmit.statusCode, 200);
  assert.equal(N3.getById('q-sk-omit').sourceKey, 'tnpsc');

  // 4. Existing tnpsc + sourceKey: '' + mismatched host (upsc.gov.in) -> STILL REJECTED against tnpsc allowlist!
  const { app: app4, Notification: N4 } = setupRoutes([makeQuarantinedTnpsc('q-sk-mismatch')]);
  const rMismatch = await app4.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-sk-mismatch' },
    body: {
      ...baseValidBody,
      sourceKey: '',
      officialPdfUrl: 'https://upsc.gov.in/sites/default/files/Notice-2026.pdf',
      detailsLink: 'https://upsc.gov.in/sites/default/files/Notice-2026.pdf',
      applyLink: 'https://upsconline.nic.in/upsc/OTRP/index.php'
    }
  });
  assert.equal(rMismatch.statusCode, 400);
  assert.equal(rMismatch.body.error, 'EVIDENCE_UNRESOLVED');
  assert.equal(N4.getById('q-sk-mismatch').ingestionStatus, 'quarantined');
  assert.equal(N4.getById('q-sk-mismatch').sourceKey, 'tnpsc');

  // 5. Attempting to reassign existing tnpsc sourceKey to another source is blocked
  const rSwitch = await app4.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-sk-mismatch' },
    body: { ...baseValidBody, sourceKey: 'upsc_active' }
  });
  assert.equal(rSwitch.statusCode, 400);
  assert.equal(rSwitch.body.error, 'SOURCE_KEY_CHANGE_FORBIDDEN');
  assert.equal(N4.getById('q-sk-mismatch').sourceKey, 'tnpsc');
});

// ============================================================================
// L-1: ADD MISSING "other" CATEGORY OPTION
// ============================================================================
test('L-1: Category modal option "other" exists, preserves existing other & unknown legacy categories across save/reopen', async () => {
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'NotificationTables.jsx'), 'utf8');
  assert.match(tablesSrc, /<option value="other">/, 'Modal dropdown must include <option value="other">');

  // Existing 'other' record edit
  assert.equal(resolveModalNotificationCategory('other', normalizeCategoryStr), 'other');
  // Unknown legacy category mapping must map to 'other' (NEVER 'banking')
  assert.equal(resolveModalNotificationCategory('municipal_legacy_board', normalizeCategoryStr), 'other');
  assert.equal(resolveModalNotificationCategory('judiciary_special', normalizeCategoryStr), 'other');
  assert.equal(resolveModalNotificationCategory('', normalizeCategoryStr), 'other');
  assert.equal(resolveModalNotificationCategory(null, normalizeCategoryStr), 'other');

  // Existing standard categories remain unchanged
  for (const cat of ['banking', 'upsc', 'ssc', 'railway', 'tnpsc', 'police_defence', 'teaching', 'medical', 'entrance', 'psu']) {
    assert.equal(resolveModalNotificationCategory(cat, normalizeCategoryStr), cat);
  }

  // Save / reopen category persistence through POST /api/notifications
  const otherDoc = buildValidOfficialNotification({ id: 'other-cat-1', category: 'other' });
  const { app, Notification } = setupRoutes([otherDoc]);
  const saveRes = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      ...otherDoc,
      category: resolveModalNotificationCategory(otherDoc.category, normalizeCategoryStr),
      auditNote: 'Re-verified other category notice'
    }
  });
  assert.equal(saveRes.statusCode, 200);
  assert.equal(Notification.getById('other-cat-1').category, 'other');
  assert.equal(resolveModalNotificationCategory(Notification.getById('other-cat-1').category, normalizeCategoryStr), 'other');
});

// ============================================================================
// L-2: NORMALIZE AND CAP auditNote
// ============================================================================
test('L-2: sanitizeAuditNote & POST /api/notifications safely normalize, cap at 300 chars, reject non-strings and audit spoofing', async () => {
  // Pure helper unit assertions
  assert.equal(sanitizeAuditNote('  Verified official PDF  '), 'Verified official PDF');
  assert.equal(sanitizeAuditNote('x'.repeat(300)).length, 300);
  assert.equal(sanitizeAuditNote('y'.repeat(450)).length, 300);
  assert.equal(sanitizeAuditNote('   \t\n  '), '');
  assert.equal(sanitizeAuditNote(null), '');
  assert.equal(sanitizeAuditNote(undefined), '');
  assert.equal(sanitizeAuditNote({ note: 'injected' }), '');
  assert.equal(sanitizeAuditNote(['arr']), '');
  assert.equal(sanitizeAuditNote(123456), '');

  const baseDoc = buildValidOfficialNotification({
    id: 'audit-note-1',
    revisionCount: 2,
    revisionHistory: [
      { revisionNo: 1, changeType: 'ingested', actor: 'system', summary: 'Initial' },
      { revisionNo: 2, changeType: 'manual_approve', actor: 'admin_palani', summary: 'Approved' }
    ],
    quarantineHistory: [
      { previousQuarantineReason: 'INITIAL_CHECK', remediatedBy: 'admin_palani', movedToStatus: 'pending_review' }
    ]
  });

  const cases = [
    ['normal string', '  Verified official notice  ', 'Verified official notice'],
    ['300 chars', 'A'.repeat(300), 'A'.repeat(300)],
    ['>300 chars', 'B'.repeat(425), 'B'.repeat(300)],
    ['whitespace-only', '   \t\r\n   ', ''],
    ['null', null, ''],
    ['undefined', undefined, ''],
    ['object', { bad: 'object' }, ''],
    ['number', 987654, '']
  ];

  for (const [label, inputVal, expected] of cases) {
    const { app, Notification } = setupRoutes([structuredClone(baseDoc)]);
    const resp = await app.invoke('POST', '/api/notifications', {
      headers: { 'x-admin-token': 'valid-admin-token' },
      body: {
        id: 'audit-note-1',
        organization: baseDoc.organization,
        service: baseDoc.service,
        officialNotificationNumber: baseDoc.officialNotificationNumber,
        officialPdfUrl: baseDoc.officialPdfUrl,
        detailsLink: baseDoc.detailsLink,
        applyLink: baseDoc.applyLink,
        openingDate: baseDoc.openingDate,
        closingDate: baseDoc.closingDate,
        examDate: baseDoc.examDate,
        auditNote: inputVal,
        // Spoofing attempts on server-owned audit fields must be ignored!
        verifiedBy: 'spoofed_attacker',
        evidenceVerifiedAt: '2020-01-01T00:00:00Z',
        revisionCount: 999,
        revisionHistory: [],
        quarantineHistory: [],
        autoPublished: true
      }
    });
    assert.equal(resp.statusCode, 200, `${label} update must succeed`);
    const stored = Notification.getById('audit-note-1');
    assert.equal(stored.auditNote, expected, `${label} $set.auditNote mismatch`);
    assert.equal(String(stored.auditNote).includes('[object Object]'), false, `${label} must never store [object Object]`);
    assert.equal(stored.verifiedBy, 'admin_palani', `${label} must never accept spoofed verifiedBy`);
    assert.equal(stored.revisionCount, 3, `${label} must increment revisionCount server-side (2 -> 3)`);
    assert.equal(stored.revisionHistory.length, 3, `${label} must preserve existing revisionHistory and append 1`);
    assert.equal(stored.revisionHistory[2].auditNote, expected, `${label} auditEntry.auditNote mismatch`);
    assert.equal(stored.quarantineHistory.length, 1, `${label} must preserve existing quarantineHistory`);
  }
});
