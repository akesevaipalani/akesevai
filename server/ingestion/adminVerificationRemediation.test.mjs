import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enrichNotificationWithDateStatus,
  resolveNotificationAdminStatus,
  isNotificationEligibleForPublicView,
  getKolkataToday
} from '../../src/utils/notificationDateHelper.js';
import { registerNotificationAndIngestionRoutes } from './ingestionRoutes.js';

// Fixed reference date for deterministic offline tests: 2026-11-30 IST
const TODAY = getKolkataToday(new Date('2026-11-30T06:00:00Z'));

function createMockExpressApp() {
  const routes = new Map();
  return {
    get(path, handler) {
      routes.set(`GET:${path}`, handler);
    },
    post(path, handler) {
      routes.set(`POST:${path}`, handler);
    },
    delete(path, handler) {
      routes.set(`DELETE:${path}`, handler);
    },
    async invoke(method, path, { params = {}, query = {}, body = {}, headers = {} } = {}) {
      const handler = routes.get(`${method}:${path}`);
      if (!handler) throw new Error(`Route not found: ${method}:${path}`);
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
  const store = new Map();
  for (const d of initialDocs) {
    store.set(d.id, structuredClone(d));
  }

  function makeCursor(arr) {
    let items = arr;
    return {
      sort() { return this; },
      maxTimeMS() { return this; },
      lean: async () => structuredClone(items)
    };
  }

  return {
    _store: store,
    find(filter = {}) {
      const matched = Array.from(store.values()).filter((d) => matchesFilter(d, filter));
      return makeCursor(matched);
    },
    findOne(filter = {}) {
      const found = Array.from(store.values()).find((d) => matchesFilter(d, filter)) || null;
      return {
        lean: async () => (found ? structuredClone(found) : null)
      };
    },
    async countDocuments(filter = {}) {
      return Array.from(store.values()).filter((d) => matchesFilter(d, filter)).length;
    },
    async findOneAndUpdate(filter, update, options = {}) {
      let existing = Array.from(store.values()).find((d) => matchesFilter(d, filter)) || null;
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
      if (!next.id) next.id = `notif-${store.size + 1}`;
      store.set(next.id, next);
      return structuredClone(next);
    },
    async deleteMany(filter = {}) {
      for (const [id, doc] of store.entries()) {
        if (matchesFilter(doc, filter)) store.delete(id);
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
    ...overrides
  };
}

function setupRoutes(initialDocs = [], envOverrides = {}, seedNotifications = []) {
  const app = createMockExpressApp();
  const Notification = createInMemoryNotificationModel(initialDocs);
  const env = {
    AUTO_PUBLISH_ENABLED: 'false',
    AUTO_PUBLISH_RESULTS: 'false',
    ...envOverrides
  };
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    isDbReady: () => true,
    resolveAuthContext: (req) => {
      const token = req.headers?.['x-admin-token'];
      if (token === 'valid-admin-token') {
        return { isAdmin: true, username: 'admin_palani' };
      }
      return { isAdmin: false };
    },
    VERIFIED_ALL_EXAM_NOTIFICATIONS: seedNotifications,
    syncAllVerifiedNotificationsFeed: async () => {},
    env
  });
  return { app, Notification, env };
}

test('1. Verified vs unverified status mapping separates all 8 labels and never weakens public Apply CTA', () => {
  const verified = enrichNotificationWithDateStatus(buildValidOfficialNotification(), TODAY, { lang: 'en' });
  assert.equal(verified.canShowApplyCta, true);
  assert.equal(verified.applyCtaState, 'ACTIVE');
  assert.equal(verified.adminVerificationStatus.code, 'PUBLISHED_VERIFIED');
  assert.equal(verified.adminVerificationStatus.label, 'Published & Verified');
  assert.equal(verified.adminVerificationStatus.verifiedBy, 'admin_palani');

  // Legacy published record with isVerified=true but missing strict PR #2 verification booleans
  const legacyMissingSource = enrichNotificationWithDateStatus(buildValidOfficialNotification({
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    officialPdfUrl: '',
    detailsLink: 'https://tnpsc.gov.in/',
    applyLink: 'https://tnpsc.gov.in/'
  }), TODAY, { lang: 'en' });
  assert.equal(legacyMissingSource.canShowApplyCta, false);
  assert.equal(legacyMissingSource.adminVerificationStatus.code, 'OFFICIAL_SOURCE_MISSING');
  assert.equal(legacyMissingSource.adminVerificationStatus.label, 'Official Source Missing');
  assert.ok(legacyMissingSource.adminVerificationStatus.blockingReasons.some((r) => r.code === 'OFFICIAL_SOURCE_MISSING'));
  assert.ok(legacyMissingSource.adminVerificationStatus.blockingReasons.some((r) => r.code === 'DIRECT_APPLY_LINK_MISSING'));

  // Official source verified, valid dates, but generic root apply URL -> Direct Apply Link Missing
  const genericApply = enrichNotificationWithDateStatus(buildValidOfficialNotification({
    applyLink: 'https://tnpsc.gov.in/'
  }), TODAY, { lang: 'en' });
  assert.equal(genericApply.canShowApplyCta, false);
  assert.equal(genericApply.adminVerificationStatus.code, 'DIRECT_APPLY_LINK_MISSING');
  assert.equal(genericApply.adminVerificationStatus.label, 'Direct Apply Link Missing');

  // Exam date before closing date -> Date Correction Needed
  const badDate = enrichNotificationWithDateStatus(buildValidOfficialNotification({
    openingDate: '01-11-2026',
    closingDate: '19-12-2026',
    examDate: '14-12-2026'
  }), TODAY, { lang: 'en' });
  assert.equal(badDate.canShowApplyCta, false);
  assert.equal(badDate.adminVerificationStatus.code, 'DATE_CORRECTION_NEEDED');
  assert.equal(badDate.adminVerificationStatus.label, 'Date Correction Needed');

  // Closed notification -> Application Closed
  const closed = enrichNotificationWithDateStatus(buildValidOfficialNotification({
    openingDate: '01-10-2026',
    closingDate: '20-11-2026',
    examDate: '15-01-2027'
  }), TODAY, { lang: 'en' });
  assert.equal(closed.canShowApplyCta, false);
  assert.equal(closed.adminVerificationStatus.code, 'APPLICATION_CLOSED');
  assert.equal(closed.adminVerificationStatus.label, 'Application Closed');

  // Queue lifecycle statuses strictly separated from Published
  const pending = resolveNotificationAdminStatus(buildValidOfficialNotification({ ingestionStatus: 'pending_review' }), { today: TODAY, lang: 'en' });
  assert.equal(pending.code, 'AWAITING_ADMIN_APPROVAL');
  assert.equal(pending.label, 'Awaiting Admin Approval');

  const quarantined = resolveNotificationAdminStatus(buildValidOfficialNotification({ ingestionStatus: 'quarantined', quarantineReason: 'MALFORMED_PDF' }), { today: TODAY, lang: 'en' });
  assert.equal(quarantined.code, 'QUARANTINED_EVIDENCE_REQUIRED');
  assert.equal(quarantined.label, 'Quarantined — Evidence Required');

  const rejected = resolveNotificationAdminStatus(buildValidOfficialNotification({ ingestionStatus: 'rejected' }), { today: TODAY, lang: 'en' });
  assert.equal(rejected.code, 'REJECTED');
  assert.equal(rejected.label, 'Rejected');
});

test('2. Missing evidence & client-forced verification flags are rejected fail-closed on POST /api/notifications', async () => {
  const { app } = setupRoutes([]);
  const resp = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'missing-ev-1',
      organization: 'TNPSC',
      service: 'TNPSC Group 2 Recruitment 2026',
      detailsLink: 'https://tnpsc.gov.in/',
      applyLink: 'https://tnpsc.gov.in/',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      examDate: '15-02-2027',
      // Attempt to spoof verification flags from client
      isVerified: true,
      sourceIntegrityVerified: true,
      applicationDatesVerified: true,
      ingestionStatus: 'published'
    }
  });

  assert.equal(resp.statusCode, 200);
  assert.equal(resp.body.success, true);
  assert.equal(resp.body.notification.isVerified, false);
  assert.equal(resp.body.notification.sourceIntegrityVerified, false);
  assert.equal(resp.body.notification.applicationDatesVerified, false);
  assert.equal(resp.body.notification.canShowApplyCta, false);
  assert.equal(resp.body.verification.isVerified, false);
  assert.ok(resp.body.verification.reasons.includes('MISSING_OFFICIAL_SOURCE_EVIDENCE'));
  assert.ok(resp.body.verification.reasons.includes('APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE'));
});

test('3. Invalid or generic application URLs remain blocked on both edit and quarantine remediation', async () => {
  const quarantinedDoc = buildValidOfficialNotification({
    id: 'q-generic-apply',
    ingestionStatus: 'quarantined',
    quarantineReason: 'GENERIC_URLS',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });
  const { app, Notification } = setupRoutes([quarantinedDoc]);

  // Try remediating with a generic root apply URL
  const badRoot = await app.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-generic-apply' },
    body: {
      organization: 'TNPSC',
      service: quarantinedDoc.service,
      officialNotificationNumber: 'Advt. No. 08/2026',
      officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      detailsLink: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      applyLink: 'https://tnpsc.gov.in/',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      examDate: '15-02-2027',
      confirmRemediation: true
    }
  });
  assert.equal(badRoot.statusCode, 400);
  assert.equal(badRoot.body.error, 'EVIDENCE_UNRESOLVED');
  assert.ok(badRoot.body.reasons.some((r) => r.includes('APPLY_LINK')));

  // Try remediating with a third-party aggregator URL
  const badThirdParty = await app.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-generic-apply' },
    body: {
      organization: 'TNPSC',
      service: quarantinedDoc.service,
      officialNotificationNumber: 'Advt. No. 08/2026',
      officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      detailsLink: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      applyLink: 'https://www.sarkariresult.com/tnpsc-apply',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      examDate: '15-02-2027',
      confirmRemediation: true
    }
  });
  assert.equal(badThirdParty.statusCode, 400);
  assert.equal(badThirdParty.body.error, 'EVIDENCE_UNRESOLVED');

  // Record must still remain quarantined untouched
  const stored = Notification._store.get('q-generic-apply');
  assert.equal(stored.ingestionStatus, 'quarantined');
});

test('4. Closing-date validation blocks missing, reversed, or exam-before-closing dates', async () => {
  const qDoc = buildValidOfficialNotification({
    id: 'q-bad-dates',
    ingestionStatus: 'quarantined',
    quarantineReason: 'DATE_CONFLICT',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false
  });
  const { app } = setupRoutes([qDoc]);

  // Missing closingDate
  const missingClose = await app.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-bad-dates' },
    body: {
      organization: 'TNPSC',
      service: qDoc.service,
      officialNotificationNumber: 'Advt. No. 08/2026',
      officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      detailsLink: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      applyLink: 'https://apply.tnpscexams.in/apply-now?advt=08-2026',
      openingDate: '01-11-2026',
      closingDate: '',
      examDate: '15-02-2027',
      confirmRemediation: true
    }
  });
  assert.equal(missingClose.statusCode, 400);
  assert.equal(missingClose.body.error, 'EVIDENCE_UNRESOLVED');
  assert.ok(missingClose.body.reasons.includes('MISSING_OR_INVALID_APPLICATION_DATES'));

  // Exam date earlier than closing date
  const examBeforeClose = await app.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-bad-dates' },
    body: {
      organization: 'TNPSC',
      service: qDoc.service,
      officialNotificationNumber: 'Advt. No. 08/2026',
      officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      detailsLink: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      applyLink: 'https://apply.tnpscexams.in/apply-now?advt=08-2026',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      examDate: '10-12-2026',
      confirmRemediation: true
    }
  });
  assert.equal(examBeforeClose.statusCode, 400);
  assert.equal(examBeforeClose.body.error, 'EVIDENCE_UNRESOLVED');
  assert.ok(examBeforeClose.body.reasons.includes('DATE_CONSISTENCY_CONFLICT'));
});

test('5. Quarantine remediation requires confirmation, moves ONLY to pending_review, preserves history, and blocks blind approve/overwrite', async () => {
  const qDoc = buildValidOfficialNotification({
    id: 'q-valid-remediate',
    ingestionStatus: 'quarantined',
    quarantineReason: 'DOC_URL_MALFORMED',
    trustScore: 40,
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    rejectedReason: 'Earlier duplicate draft note',
    revisionCount: 1,
    revisionHistory: [{ revisionNo: 1, changeType: 'ingested', summary: 'Initial quarantine' }]
  });
  const { app, Notification } = setupRoutes([qDoc]);

  // 5a. Blind Approve on quarantined record STILL fails closed (HTTP 400)
  const blindApprove = await app.invoke('POST', '/api/notifications/:id/approve', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-valid-remediate' }
  });
  assert.equal(blindApprove.statusCode, 400);
  assert.equal(blindApprove.body.error, 'QUARANTINED_RECORD_CANNOT_BE_VERIFIED');

  // 5b. Blind overwrite via POST /api/notifications STILL fails closed (HTTP 400)
  const blindOverwrite = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: { ...buildValidOfficialNotification({ id: 'q-valid-remediate' }) }
  });
  assert.equal(blindOverwrite.statusCode, 400);
  assert.equal(blindOverwrite.body.error, 'QUARANTINED_RECORD_CANNOT_BE_OVERWRITTEN');

  // 5c. Remediate without explicit Admin confirmation fails closed (HTTP 400)
  const noConfirm = await app.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-valid-remediate' },
    body: {
      organization: 'TNPSC',
      service: qDoc.service,
      officialNotificationNumber: 'Advt. No. 08/2026',
      officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      detailsLink: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      applyLink: 'https://apply.tnpscexams.in/apply-now?advt=08-2026',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      examDate: '15-02-2027',
      confirmRemediation: false
    }
  });
  assert.equal(noConfirm.statusCode, 400);
  assert.equal(noConfirm.body.error, 'ADMIN_CONFIRMATION_REQUIRED');

  // 5d. Valid remediation with explicit Admin confirmation moves strictly to pending_review (NEVER published!)
  const okRemediate = await app.invoke('POST', '/api/notifications/:id/resolve-evidence', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-valid-remediate' },
    body: {
      organization: 'Tamil Nadu Public Service Commission (TNPSC)',
      service: qDoc.service,
      officialNotificationNumber: 'Advt. No. 08/2026',
      officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      officialNotificationUrl: 'https://tnpsc.gov.in/English/Notification/08_2026',
      detailsLink: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      applyLink: 'https://apply.tnpscexams.in/apply-now?advt=08-2026',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      examDate: '15-02-2027',
      auditNote: 'Verified PDF & direct apply link',
      ingestionStatus: 'published', // Client spoof attempt must be ignored!
      confirmRemediation: true
    }
  });
  assert.equal(okRemediate.statusCode, 200);
  assert.equal(okRemediate.body.success, true);

  const stored = Notification._store.get('q-valid-remediate');
  assert.equal(stored.ingestionStatus, 'pending_review');
  assert.equal(stored.autoPublished, false);
  assert.equal(stored.quarantineReason, '');
  assert.equal(stored.verifiedBy, 'admin_palani');
  assert.ok(stored.evidenceVerifiedAt instanceof Date);
  // Preserved quarantine & rejection & revision histories
  assert.equal(stored.rejectedReason, 'Earlier duplicate draft note');
  assert.equal(stored.quarantineHistory.length, 1);
  assert.equal(stored.quarantineHistory[0].previousQuarantineReason, 'DOC_URL_MALFORMED');
  assert.equal(stored.quarantineHistory[0].remediatedBy, 'admin_palani');
  assert.equal(stored.quarantineHistory[0].movedToStatus, 'pending_review');
  assert.equal(stored.revisionHistory.length, 2);
  assert.equal(stored.revisionHistory[1].changeType, 'quarantine_remediated_to_pending_review');
  assert.equal(stored.revisionHistory[1].actor, 'admin_palani');

  // 5e. Public GET /api/notifications MUST NOT expose the remediated pending_review record yet
  const publicFeed = await app.invoke('GET', '/api/notifications', {});
  assert.equal(publicFeed.statusCode, 200);
  assert.equal(publicFeed.body.some((x) => x.id === 'q-valid-remediate'), false);

  // 5f. Explicit final Admin Approve publishes it as Published & Verified with audit trail
  const finalApprove = await app.invoke('POST', '/api/notifications/:id/approve', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'q-valid-remediate' }
  });
  assert.equal(finalApprove.statusCode, 200);
  assert.equal(finalApprove.body.notification.ingestionStatus, 'published');
  assert.equal(finalApprove.body.notification.isVerified, true);
  assert.equal(finalApprove.body.notification.verifiedBy, 'admin_palani');
  assert.equal(finalApprove.body.notification.canShowApplyCta, true);
  assert.equal(finalApprove.body.notification.adminVerificationStatus.code, 'PUBLISHED_VERIFIED');
});

test('6. Evidence verification edit on pending_review never auto-publishes and preserves AUTO_PUBLISH=false', async () => {
  const pendingDoc = buildValidOfficialNotification({
    id: 'pend-no-autopub',
    ingestionStatus: 'pending_review',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    officialPdfUrl: '',
    officialNotificationNumber: ''
  });
  const { app, Notification, env } = setupRoutes([pendingDoc]);
  assert.equal(env.AUTO_PUBLISH_ENABLED, 'false');
  assert.equal(env.AUTO_PUBLISH_RESULTS, 'false');

  // Attempting to force published via POST /api/notifications on pending_review is blocked
  const forcedPublish = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      ...buildValidOfficialNotification({ id: 'pend-no-autopub' }),
      ingestionStatus: 'published'
    }
  });
  assert.equal(forcedPublish.statusCode, 400);
  assert.equal(forcedPublish.body.error, 'APPROVAL_REQUIRED_FOR_PUBLICATION');

  // Editing evidence without specifying ingestionStatus preserves pending_review (no auto-publish)
  const editRes = await app.invoke('POST', '/api/notifications', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    body: {
      id: 'pend-no-autopub',
      organization: 'TNPSC',
      service: pendingDoc.service,
      officialNotificationNumber: 'Advt. No. 08/2026',
      officialPdfUrl: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      detailsLink: 'https://tnpsc.gov.in/Document/english/08_2026_Group2.pdf',
      applyLink: 'https://apply.tnpscexams.in/apply-now?advt=08-2026',
      openingDate: '01-11-2026',
      closingDate: '25-12-2026',
      examDate: '15-02-2027'
    }
  });
  assert.equal(editRes.statusCode, 200);
  const stored = Notification._store.get('pend-no-autopub');
  assert.equal(stored.ingestionStatus, 'pending_review');
  assert.equal(stored.verifiedBy, 'admin_palani');
  assert.equal(editRes.body.verification.evidenceReady, true);
  assert.equal(editRes.body.verification.isVerified, false); // Not published yet!
});

test('7. Admin authorization enforced on all verification, remediation, rejection, and audit trail endpoints', async () => {
  const qDoc = buildValidOfficialNotification({ id: 'auth-q-1', ingestionStatus: 'quarantined', quarantineReason: 'TEST' });
  const { app } = setupRoutes([qDoc]);

  const unauthSave = await app.invoke('POST', '/api/notifications', { body: { service: 'Test' } });
  const unauthRemediate = await app.invoke('POST', '/api/notifications/:id/resolve-evidence', { params: { id: 'auth-q-1' }, body: { confirmRemediation: true } });
  const unauthApprove = await app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'auth-q-1' } });
  const unauthReject = await app.invoke('POST', '/api/notifications/:id/reject', { params: { id: 'auth-q-1' } });
  const unauthRejectedList = await app.invoke('GET', '/api/notifications/rejected', {});
  const unauthRevisions = await app.invoke('GET', '/api/notifications/:id/revisions', { params: { id: 'auth-q-1' } });

  for (const r of [unauthSave, unauthRemediate, unauthApprove, unauthReject, unauthRejectedList, unauthRevisions]) {
    assert.equal(r.statusCode, 403);
    assert.equal(r.body.error, 'FORBIDDEN');
  }

  // Authorized reject preserves quarantineHistory and writes audit trail
  const authReject = await app.invoke('POST', '/api/notifications/:id/reject', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'auth-q-1' },
    body: { reason: 'Non-recruitment archive link' }
  });
  assert.equal(authReject.statusCode, 200);

  const rejectedList = await app.invoke('GET', '/api/notifications/rejected', {
    headers: { 'x-admin-token': 'valid-admin-token' }
  });
  assert.equal(rejectedList.statusCode, 200);
  assert.equal(rejectedList.body.count, 1);
  assert.equal(rejectedList.body.notifications[0].adminVerificationStatus.code, 'REJECTED');

  const revResp = await app.invoke('GET', '/api/notifications/:id/revisions', {
    headers: { 'x-admin-token': 'valid-admin-token' },
    params: { id: 'auth-q-1' }
  });
  assert.equal(revResp.statusCode, 200);
  assert.equal(revResp.body.rejectedReason, 'Non-recruitment archive link');
  assert.equal(revResp.body.quarantineHistory.length, 1);
  assert.equal(revResp.body.revisionHistory.length, 1);
  assert.equal(revResp.body.revisionHistory[0].actor, 'admin_palani');
});


test('8. Public notification visibility fails closed when legacy verification flags are missing', async () => {
  const verified = buildValidOfficialNotification({ id: 'public-verified' });
  const missingFlags = buildValidOfficialNotification({
    id: 'legacy-missing-verification',
    isVerified: undefined,
    sourceIntegrityVerified: undefined,
    applicationDatesVerified: undefined,
    sourceKey: ''
  });
  delete missingFlags.isVerified;
  delete missingFlags.sourceIntegrityVerified;
  delete missingFlags.applicationDatesVerified;

  const explicitlyUnverified = buildValidOfficialNotification({
    id: 'public-unverified',
    isVerified: false,
    sourceIntegrityVerified: false
  });

  assert.equal(isNotificationEligibleForPublicView(verified, { statusFilter: 'all', today: TODAY, lang: 'en' }), true);
  assert.equal(isNotificationEligibleForPublicView(missingFlags, { statusFilter: 'all', today: TODAY, lang: 'en' }), false);
  assert.equal(isNotificationEligibleForPublicView(explicitlyUnverified, { statusFilter: 'all', today: TODAY, lang: 'en' }), false);

  const { app } = setupRoutes([verified, missingFlags, explicitlyUnverified]);
  const publicFeed = await app.invoke('GET', '/api/notifications', {});
  assert.equal(publicFeed.statusCode, 200);
  assert.deepEqual(publicFeed.body.map((item) => item.id), ['public-verified']);

  // Empty DB seed fallback must obey the same strict verification rule.
  const { app: seedApp } = setupRoutes([], {}, [
    buildValidOfficialNotification({ id: 'seed-verified' }),
    buildValidOfficialNotification({ id: 'seed-unverified', isVerified: false, sourceIntegrityVerified: false })
  ]);
  const seedFeed = await seedApp.invoke('GET', '/api/notifications', {});
  assert.equal(seedFeed.statusCode, 200);
  assert.deepEqual(seedFeed.body.map((item) => item.id), ['seed-verified']);
});
