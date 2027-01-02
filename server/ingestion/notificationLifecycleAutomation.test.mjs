// server/ingestion/notificationLifecycleAutomation.test.mjs
// Step 2.142: Comprehensive offline automated tests for Notification Lifecycle Automation,
// 7-Status Examination Lifecycle, Result Matching & Verification, 5-Date IST Validation,
// Deadline Extension Reopening, Non-Destructive Archiving, and 7 Dashboard Views.
// Strictly offline: zero live DB writes, zero Production access, zero deployments.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  NOTIFICATION_LIFECYCLE_STATUS,
  RECRUITMENT_AUDIT_STATUS,
  getKolkataToday,
  enrichNotificationWithDateStatus,
  resolveNotificationLifecycleStatus,
  validateNotificationDateForm,
  isNotificationActive,
  formatDisplayDate,
  classifyRecruitmentAuditStatus,
  auditNotificationsLifecycle,
  calculateResultStatus,
  calculateInterviewStatus,
  hasFutureMonthOrPendingStage,
  filterNotificationsForView,
  resolvePublicNotificationsApiStatus,
  isNotificationEligibleForPublicView,
  applyPublicNotificationsPollResponse,
  executePublicNotificationsRefresh,
  createAdminSyncSession
} from '../../src/utils/notificationDateHelper.js';
import {
  deleteNotificationMongo,
  fetchNotificationsResultMongo,
  subscribeNotificationsMongo
} from '../../src/utils/mongoService.js';
import {
  stripCorrigendumMarkers,
  evaluateCorrigendumUpdate,
  buildIdentityFingerprint,
  computeContentHash
} from './corrigendumHelper.js';
import { isDuplicateNotification } from './deduplicationHelper.js';
import { autoCloseExpiredNotifications, runAllIngestionJobs, getResultMonitoringTargets } from './ingestionManager.js';
import { registerNotificationAndIngestionRoutes } from './ingestionRoutes.js';
import { notificationSchema } from '../../server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const FUTURE_CLOSING_DATE = getKolkataToday(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)).displayDate;

// Minimal Mongo-faithful in-memory collection harness
function createInMemoryCollection(initialRows = [], keyField = 'id') {
  const rows = initialRows.map((r) => ({ ...r }));
  let deleteCallCount = 0;

  function matchesCondition(doc, cond) {
    if (!cond || typeof cond !== 'object') return true;
    for (const [k, v] of Object.entries(cond)) {
      if (k === '$and') {
        if (!Array.isArray(v) || !v.every((sub) => matchesCondition(doc, sub))) return false;
        continue;
      }
      if (k === '$or') {
        if (!Array.isArray(v) || !v.some((sub) => matchesCondition(doc, sub))) return false;
        continue;
      }
      const dv = doc[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
        if ('$exists' in v && Boolean(k in doc && dv !== undefined) !== Boolean(v.$exists)) return false;
        if ('$ne' in v && dv === v.$ne) return false;
        if ('$in' in v && !v.$in.includes(dv)) return false;
        if ('$nin' in v && v.$nin.includes(dv)) return false;
        if ('$gt' in v && !(dv > v.$gt)) return false;
        if ('$lte' in v) {
          if (dv === null || dv === undefined) return false;
          if (!(new Date(dv).getTime() <= new Date(v.$lte).getTime())) return false;
        }
        continue;
      }
      if (dv !== v) return false;
    }
    return true;
  }

  function applyUpdate(doc, update) {
    if (update.$set) {
      Object.assign(doc, update.$set);
    }
    if (update.$inc) {
      for (const [k, delta] of Object.entries(update.$inc)) {
        doc[k] = Number(doc[k] || 0) + Number(delta);
      }
    }
    if (update.$push) {
      for (const [k, spec] of Object.entries(update.$push)) {
        if (!Array.isArray(doc[k])) doc[k] = [];
        if (spec && typeof spec === 'object' && Array.isArray(spec.$each)) {
          doc[k].push(...spec.$each);
          if (typeof spec.$slice === 'number' && spec.$slice < 0) {
            doc[k] = doc[k].slice(spec.$slice);
          }
        } else {
          doc[k].push(spec);
        }
      }
    }
  }

  function wrapQuery(result) {
    return {
      sort() { return this; },
      limit() { return this; },
      maxTimeMS() { return this; },
      async lean() { return result; },
      then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); }
    };
  }

  return {
    _rows: rows,
    getDeleteCallCount: () => deleteCallCount,
    getById: (id) => rows.find((r) => r[keyField] === id) || null,
    find(filter = {}) {
      const matched = rows.filter((r) => matchesCondition(r, filter)).map((r) => ({ ...r }));
      return wrapQuery(matched);
    },
    findOne(filter = {}) {
      const found = rows.find((r) => matchesCondition(r, filter));
      return wrapQuery(found ? { ...found } : null);
    },
    async countDocuments(filter = {}) {
      return rows.filter((r) => matchesCondition(r, filter)).length;
    },
    async create(docOrArr) {
      const items = Array.isArray(docOrArr) ? docOrArr : [docOrArr];
      const created = [];
      for (const d of items) {
        if (d[keyField] && rows.some((r) => r[keyField] === d[keyField])) {
          const err = new Error(`E11000 duplicate key ${d[keyField]}`);
          err.code = 11000;
          throw err;
        }
        const clone = { ...d };
        rows.push(clone);
        created.push(clone);
      }
      return Array.isArray(docOrArr) ? created : created[0];
    },
    async updateOne(filter, update) {
      const found = rows.find((r) => matchesCondition(r, filter));
      if (!found) return { matchedCount: 0, modifiedCount: 0 };
      applyUpdate(found, update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async findOneAndUpdate(filter, update, opts = {}) {
      let found = rows.find((r) => matchesCondition(r, filter));
      if (!found && opts.upsert) {
        const nextId = update?.$set?.[keyField] || filter?.[keyField];
        if (nextId && rows.some((r) => r[keyField] === nextId)) {
          const err = new Error(`E11000 duplicate key ${nextId}`);
          err.code = 11000;
          throw err;
        }
        found = { ...(filter.id ? { id: filter.id } : {}) };
        rows.push(found);
      }
      if (!found) return null;
      applyUpdate(found, update);
      return { ...found, toObject: () => ({ ...found }) };
    },
    async deleteMany(filter = {}) {
      deleteCallCount++;
      let count = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (matchesCondition(rows[i], filter)) {
          rows.splice(i, 1);
          count++;
        }
      }
      return { deletedCount: count };
    }
  };
}

function createExpressHarness() {
  const routes = new Map();
  const app = {
    get(p, h) { routes.set(`GET ${p}`, h); },
    post(p, h) {
      for (const pathItem of (Array.isArray(p) ? p : [p])) routes.set(`POST ${pathItem}`, h);
    },
    delete(p, h) { routes.set(`DELETE ${p}`, h); }
  };
  async function invoke(method, routePattern, { params = {}, query = {}, body = {}, headers = {} } = {}) {
    const handler = routes.get(`${method} ${routePattern}`);
    assert.ok(handler, `Route not registered: ${method} ${routePattern}`);
    let statusCode = 200;
    let jsonPayload = null;
    const res = {
      status(code) { statusCode = code; return this; },
      json(payload) { jsonPayload = payload; return this; }
    };
    await handler({ params, query, body, headers }, res);
    return { status: statusCode, body: jsonPayload };
  }
  return { app, invoke };
}

// ============================================================================
// TEST 1: All 7 Canonical Examination Lifecycle Statuses (IST)
// ============================================================================
test('Step 2.142 — Canonical 7-status lifecycle engine resolves all 7 statuses accurately in IST and preserves finished exams awaiting results', () => {
  const today = getKolkataToday(new Date('2026-12-11T09:00:00Z')); // 11-12-2026 IST

  // 1. APPLICATION_OPEN
  const openNotif = enrichNotificationWithDateStatus({
    id: 'AKSEV-QA-2134-OPEN',
    service: 'AKSEV-QA-2134 Open Exam',
    openingDate: '01-12-2026',
    closingDate: '31-12-2026',
    examDate: '28-02-2027',
    ingestionStatus: 'published',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/open_2026.pdf',
    applyLink: 'https://apply.tnpscexams.in/open-2026'
  }, today);
  assert.equal(openNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_OPEN);
  assert.equal(openNotif.isActiveApplication, true);
  assert.equal(openNotif.isNotificationActive, true);

  // 2. APPLICATION_CLOSED (no upcoming/completed exam)
  const closedNotif = enrichNotificationWithDateStatus({
    id: 'AKSEV-QA-2134-CLOSED',
    service: 'AKSEV-QA-2134 Closed Only Recruitment',
    openingDate: '01-10-2026',
    closingDate: '15-11-2026',
    examDate: 'To Be Announced',
    ingestionStatus: 'published',
    isVerified: true
  }, today);
  assert.equal(closedNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED);
  assert.equal(closedNotif.isActiveApplication, false);
  assert.equal(closedNotif.isNotificationActive, false);
  assert.equal(closedNotif.isApplicationArchived, true);

  // 3. EXAM_SCHEDULED (application closed, exam upcoming)
  const scheduledNotif = enrichNotificationWithDateStatus({
    id: 'AKSEV-QA-2134-SCHEDULED',
    service: 'AKSEV-QA-2134 Scheduled Exam',
    openingDate: '01-10-2026',
    closingDate: '15-11-2026',
    admitCardDate: '20-12-2026',
    examDate: '10-01-2027',
    ingestionStatus: 'published',
    isVerified: true
  }, today);
  assert.equal(scheduledNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.EXAM_SCHEDULED);
  assert.equal(scheduledNotif.isActiveApplication, false);
  assert.equal(scheduledNotif.isNotificationActive, true);

  // 4. EXAM_COMPLETED_RESULT_AWAITED (exam finished, NO verified result -> MUST remain active & visible!)
  const awaitedNotif = enrichNotificationWithDateStatus({
    id: 'AKSEV-QA-2134-AWAITED',
    service: 'AKSEV-QA-2134 Finished Exam Result Awaited',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '20-11-2026',
    ingestionStatus: 'published',
    isVerified: true
  }, today);
  assert.equal(awaitedNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED);
  assert.equal(awaitedNotif.isExamResultAwaited, true);
  assert.equal(awaitedNotif.isNotificationActive, true, 'Finished exam without verified result MUST stay visible on public feed');
  assert.equal(awaitedNotif.isApplicationArchived, false);

  // Unverified result link / future result date MUST retain EXAM_COMPLETED_RESULT_AWAITED (never invent result!)
  const unverifiedResultNotif = enrichNotificationWithDateStatus({
    id: 'AKSEV-QA-2134-UNVERIFIED-RES',
    service: 'AKSEV-QA-2134 Unverified Result Attempt',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '20-11-2026',
    resultDate: '25-12-2026', // future in IST
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/future_res.pdf',
    resultPublished: true,
    resultVerified: true,
    ingestionStatus: 'published',
    isVerified: true
  }, today);
  assert.equal(unverifiedResultNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED);
  assert.equal(unverifiedResultNotif.isResultPublished, false);

  // 5. RESULT_PUBLISHED (verified official result with valid past/today date & official URL)
  const publishedResultNotif = enrichNotificationWithDateStatus({
    id: 'AKSEV-QA-2134-RESULT',
    service: 'AKSEV-QA-2134 Result Published Exam',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '20-11-2026',
    resultDate: '05-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/group4_result_2026.pdf',
    resultPublished: true,
    resultVerified: true,
    ingestionStatus: 'published',
    isVerified: true
  }, today);
  assert.equal(publishedResultNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED);
  assert.equal(publishedResultNotif.isResultPublished, true);
  assert.equal(publishedResultNotif.verifiedResultUrl, 'https://www.tnpsc.gov.in/Document/english/group4_result_2026.pdf');
  assert.equal(publishedResultNotif.isNotificationActive, true);

  // 6. POSTPONED
  const postponedNotif = enrichNotificationWithDateStatus({
    id: 'AKSEV-QA-2134-POSTPONED',
    service: 'AKSEV-QA-2134 Postponed Exam',
    openingDate: '01-10-2026',
    closingDate: '15-11-2026',
    examDate: '20-12-2026',
    lifecycleStatus: 'POSTPONED',
    ingestionStatus: 'published',
    isVerified: true
  }, today);
  assert.equal(postponedNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.POSTPONED);
  assert.equal(postponedNotif.isPostponed, true);
  assert.equal(postponedNotif.isNotificationActive, true);
  assert.equal(postponedNotif.isActiveApplication, false);

  // 7. CANCELLED
  const cancelledNotif = enrichNotificationWithDateStatus({
    id: 'AKSEV-QA-2134-CANCELLED',
    service: 'AKSEV-QA-2134 Cancelled Exam',
    openingDate: '01-12-2026',
    closingDate: '31-12-2026',
    examDate: '28-02-2027',
    lifecycleStatus: 'CANCELLED',
    ingestionStatus: 'published',
    isVerified: true
  }, today);
  assert.equal(cancelledNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.CANCELLED);
  assert.equal(cancelledNotif.isCancelled, true);
  assert.equal(cancelledNotif.isNotificationActive, false);
  assert.equal(cancelledNotif.isActiveApplication, false);
  assert.equal(cancelledNotif.isApplicationArchived, true);
});

// ============================================================================
// TEST 2: Non-Destructive Lifecycle Automation (autoCloseExpiredNotifications)
// ============================================================================
test('Step 2.142 — autoCloseExpiredNotifications marks closed applications without archiving or deleting records', async () => {
  const today = getKolkataToday(new Date('2026-12-11T09:00:00Z'));
  const Notification = createInMemoryCollection([
    {
      id: 'AKSEV-QA-2134-AUTO-CLOSE',
      service: 'AKSEV-QA-2134 Expired Application Only',
      ingestionStatus: 'published',
      status: 'active',
      openingDate: '01-10-2026',
      closingDate: '15-11-2026',
      examDate: 'To Be Announced',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/expired_only.pdf',
      revisionCount: 1,
      revisionHistory: [{ revisionNo: 1, changeType: 'manual_approve' }]
    },
    {
      id: 'AKSEV-QA-2134-AUTO-SCHED',
      service: 'AKSEV-QA-2134 Closed App Upcoming Exam',
      ingestionStatus: 'published',
      status: 'active',
      openingDate: '01-10-2026',
      closingDate: '15-11-2026',
      examDate: '20-01-2027',
      revisionCount: 1,
      revisionHistory: []
    },
    {
      id: 'AKSEV-QA-2134-AUTO-AWAITED',
      service: 'AKSEV-QA-2134 Finished Exam Awaiting Result',
      ingestionStatus: 'published',
      status: 'active',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '25-11-2026',
      revisionCount: 1,
      revisionHistory: []
    }
  ], 'id');

  const res = await autoCloseExpiredNotifications(Notification, { today });

  assert.equal(Notification.getDeleteCallCount(), 0, 'MUST NEVER delete historical notification records');
  assert.equal(Notification._rows.length, 3);
  assert.deepEqual(res.closedIds, ['AKSEV-QA-2134-AUTO-CLOSE']);
  assert.deepEqual(res.examScheduledIds, ['AKSEV-QA-2134-AUTO-SCHED']);
  assert.deepEqual(res.resultAwaitedIds, ['AKSEV-QA-2134-AUTO-AWAITED']);

  const closed = Notification.getById('AKSEV-QA-2134-AUTO-CLOSE');
  assert.equal(closed.lifecycleStatus, 'APPLICATION_CLOSED');
  assert.equal(closed.isArchived, false);
  assert.equal(closed.status, 'closed');
  assert.equal(closed.archivedAt, undefined);
  assert.equal(closed.detailsLink, 'https://www.tnpsc.gov.in/Document/english/expired_only.pdf');
  assert.equal(closed.revisionHistory.length, 2, 'Original audit history preserved and new transition appended');

  const sched = Notification.getById('AKSEV-QA-2134-AUTO-SCHED');
  assert.equal(sched.lifecycleStatus, 'EXAM_SCHEDULED');
  assert.equal(sched.isArchived, false);

  const awaited = Notification.getById('AKSEV-QA-2134-AUTO-AWAITED');
  assert.equal(awaited.lifecycleStatus, 'EXAM_COMPLETED_RESULT_AWAITED');
  assert.equal(awaited.isArchived, false);
  assert.equal(awaited.isExpired, false);
});

test('10-day IST grace period marks closure without archiving on day 10 and uses the revised closing date', async () => {
  const Notification = createInMemoryCollection([
    {
      id: 'AKSEV-QA-10DAY-BOUNDARY',
      ingestionStatus: 'published',
      status: 'active',
      openingDate: '01-12-2026',
      closingDate: '02-12-2026',
      examDate: 'To Be Announced',
      revisionCount: 0,
      revisionHistory: []
    },
    {
      id: 'AKSEV-QA-10DAY-EXTENSION',
      ingestionStatus: 'published',
      status: 'active',
      openingDate: '01-12-2026',
      closingDate: '01-12-2026',
      extendedClosingDate: '10-12-2026',
      examDate: 'To Be Announced',
      revisionCount: 0,
      revisionHistory: []
    }
  ], 'id');

  // 9 days after 02-12-2026: do not archive.
  const dayNine = getKolkataToday(new Date('2026-12-11T09:00:00Z'));
  const firstRun = await autoCloseExpiredNotifications(Notification, { today: dayNine });
  assert.deepEqual(firstRun.closedIds, []);
  assert.equal(Notification.getById('AKSEV-QA-10DAY-BOUNDARY').isArchived, undefined);

  // 10 days after 02-12-2026: archive.
  const dayTen = getKolkataToday(new Date('2026-12-12T09:00:00Z'));
  const secondRun = await autoCloseExpiredNotifications(Notification, { today: dayTen });
  assert.deepEqual(secondRun.closedIds, ['AKSEV-QA-10DAY-BOUNDARY']);

  // The revised deadline is 10-12-2026, so it remains unarchived at day 9.
  const extensionDayNine = getKolkataToday(new Date('2026-12-19T09:00:00Z'));
  const extensionRun = await autoCloseExpiredNotifications(Notification, { today: extensionDayNine });
  assert.deepEqual(extensionRun.closedIds, []);
  assert.equal(Notification.getById('AKSEV-QA-10DAY-EXTENSION').isArchived, undefined);

  // It archives only on day 10 after the revised deadline.
  const extensionDayTen = getKolkataToday(new Date('2026-12-20T09:00:00Z'));
  const extensionFinalRun = await autoCloseExpiredNotifications(Notification, { today: extensionDayTen });
  assert.deepEqual(extensionFinalRun.closedIds, ['AKSEV-QA-10DAY-EXTENSION']);
  assert.equal(Notification.getDeleteCallCount(), 0, '10-day lifecycle must archive, never hard-delete');
  assert.equal(Notification._rows.length, 2);
});

// ============================================================================
// TEST 3: Result Monitoring Matches Existing Exam (No Duplicate!) & Mandatory Admin Approval
// ============================================================================
test('Step 2.142 — Official result announcement matches existing exam without duplicating, enforces AUTO_PUBLISH_RESULTS=false, blocks unverified results, and publishes on Admin approval', async () => {
  const today = getKolkataToday(new Date('2026-12-11T09:00:00Z'));
  const parentExam = {
    id: 'AKSEV-QA-2134-PARENT-G4',
    service: 'AKSEV-QA-2134 TNPSC Combined Civil Services Group 4 Exam 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    notificationNo: 'Advt. 04/2026',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '20-11-2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026.pdf',
    applyLink: 'https://apply.tnpscexams.in/group4-2026',
    ingestionStatus: 'published',
    status: 'active',
    lifecycleStatus: 'EXAM_COMPLETED_RESULT_AWAITED',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    revisionCount: 1,
    revisionHistory: []
  };
  parentExam.identityFingerprint = buildIdentityFingerprint(parentExam);
  parentExam.contentHash = computeContentHash(parentExam);

  // 1. Scraped result announcement with result suffix matches existing parent exam (no duplicate!)
  const resultCandidate = {
    id: 'notif-tnpsc-result-9999',
    service: 'AKSEV-QA-2134 TNPSC Combined Civil Services Group 4 Exam 2026 - Written Exam Result Published',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    noticeType: 'result_key',
    resultDate: '05-12-2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_result.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_result.pdf',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_result.pdf'
  };
  assert.equal(
    stripCorrigendumMarkers(resultCandidate.service),
    stripCorrigendumMarkers(parentExam.service)
  );
  const dup = isDuplicateNotification(resultCandidate, [parentExam]);
  assert.equal(dup.isDuplicate, true);
  assert.equal(dup.isCorrigendumCandidate, true);
  assert.equal(dup.matchedExistingId, parentExam.id, 'Result notice MUST match existing parent exam, not create duplicate');

  // 2. Corrigendum evaluator forces Admin review even if caller tries AUTO_PUBLISH_RESULTS=false
  const corrEval = evaluateCorrigendumUpdate({
    existing: parentExam,
    candidate: resultCandidate,
    docVerification: { docState: 'structurally_verified', reason: 'PDF_OK' },
    today,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(corrEval.decision, 'pending_corrigendum_review');
  assert.equal(corrEval.reason, 'AUTO_PUBLISH_RESULTS_DISABLED_PROPOSAL');
  assert.equal(corrEval.updateCategory, 'result_announcement');
  assert.equal(corrEval.proposedFields.resultUrl, 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_result.pdf');
  assert.equal(corrEval.proposedFields.resultDate, '05-12-2026');
  assert.equal(corrEval.proposedFields.lifecycleStatus, 'RESULT_PUBLISHED');

  // 3. Full ingestion run queues result proposal in Admin review, NEVER auto-publishes or duplicates!
  const Notification = createInMemoryCollection([parentExam], 'id');
  const ingestRes = await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    skipDocVerification: false,
    verifyDocumentFn: async () => ({ docState: 'structurally_verified', reason: 'PDF_OK' }),
    scraperOverrides: {
      tnpsc: async () => ({ success: true, items: [resultCandidate] })
    },
    env: { AUTO_PUBLISH_ENABLED: 'true', AUTO_PUBLISH_RESULTS: 'true' }, // Hard-locked OFF internally!
    now: new Date('2026-12-11T09:00:00Z')
  });
  assert.equal(ingestRes.autoPublishedCount, 0, 'AUTO_PUBLISH_RESULTS=false MUST never auto-publish results');
  assert.equal(Notification._rows.length, 2, 'Parent + 1 pending result proposal');

  const proposal = Notification._rows.find((r) => r.parentNotificationId === parentExam.id);
  assert.ok(proposal, 'Result proposal linked to parentNotificationId');
  assert.equal(proposal.ingestionStatus, 'pending_review');
  assert.equal(proposal.approvalQueueState, 'UPDATE_REVIEW_PENDING');
  assert.equal(proposal.updateCategory, 'result_announcement');
  assert.equal(proposal.resultPublished, false);

  // Parent MUST still be EXAM_COMPLETED_RESULT_AWAITED before Admin approval!
  assert.equal(Notification.getById(parentExam.id).lifecycleStatus, 'EXAM_COMPLETED_RESULT_AWAITED');

  // 4. Mount real routes, test unverified result rejection, then approve verified result proposal!
  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'valid-admin', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  // 4a. Unverified result with generic homepage MUST be blocked and retain EXAM_COMPLETED_RESULT_AWAITED
  await Notification.create({
    id: 'AKSEV-QA-2134-BAD-RESULT-PROP',
    parentNotificationId: parentExam.id,
    service: parentExam.service,
    organization: 'TNPSC',
    sourceKey: 'tnpsc',
    ingestionStatus: 'update_review_pending',
    updateCategory: 'result_announcement',
    detailsLink: parentExam.detailsLink,
    officialPdfUrl: parentExam.officialPdfUrl,
    resultDate: '05-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/English/',
    lifecycleStatus: 'RESULT_PUBLISHED',
    proposedFields: {
      resultDate: '05-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/English/',
      lifecycleStatus: 'RESULT_PUBLISHED'
    },
    changedFields: ['resultDate', 'resultUrl', 'lifecycleStatus']
  });
  const badResApprove = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'AKSEV-QA-2134-BAD-RESULT-PROP' },
    headers: { 'x-admin-token': 'valid-admin' }
  });
  assert.equal(badResApprove.status, 400);
  assert.equal(badResApprove.body.error, 'APPROVAL_BLOCKED_UNVERIFIED_RESULT');
  assert.equal(Notification.getById(parentExam.id).lifecycleStatus, 'EXAM_COMPLETED_RESULT_AWAITED');

  // 4b. Approve the legitimate verified result proposal -> updates existing parent in place, zero duplicate!
  const approveRes = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: proposal.id },
    headers: { 'x-admin-token': 'valid-admin' }
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.body.mergedIntoParent, true);

  const updatedParent = Notification.getById(parentExam.id);
  assert.equal(updatedParent.lifecycleStatus, 'RESULT_PUBLISHED');
  assert.equal(updatedParent.resultPublished, true);
  assert.equal(updatedParent.resultVerified, true);
  assert.equal(updatedParent.resultDate, '05-12-2026');
  assert.equal(updatedParent.resultUrl, 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_result.pdf');
  assert.ok(updatedParent.lastVerifiedAt);
  assert.equal(updatedParent.revisionCount, 2);
  assert.equal(updatedParent.revisionHistory.length, 1);

  // Public API shows strictly ONE published notification (no duplicate!) in results_published view
  const pubRes = await invoke('GET', '/api/notifications', { query: { status: 'results_published' } });
  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.body.length, 1);
  assert.equal(pubRes.body[0].id, parentExam.id);
  assert.equal(pubRes.body[0].lifecycleStatus, 'RESULT_PUBLISHED');
});

// ============================================================================
// TEST 4: 5-Date IST Validation & Verified Deadline Extension Reopening
// ============================================================================
test('Step 2.142 — 5-date IST validation rejects invalid admitCardDate/resultDate and approved deadline extension reopens closed application with originalClosingDate preserved', async () => {
  const closedParent = {
    id: 'AKSEV-QA-2134-EXT-PARENT',
    service: 'AKSEV-QA-2134 TNPSC Extension QA',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    notificationNo: 'Advt. 12/2026',
    officialNotificationNumber: 'Advt. 12/2026',
    openingDate: '01-10-2026',
    closingDate: '15-11-2026',
    examDate: '25-02-2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/ext_qa.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/ext_qa.pdf',
    applyLink: 'https://apply.tnpscexams.in/ext-qa',
    ingestionStatus: 'published',
    status: 'closed',
    lifecycleStatus: 'APPLICATION_CLOSED',
    isExpired: true,
    isArchived: true,
    closedAt: new Date('2026-11-16T00:00:00Z'),
    archivedAt: new Date('2026-11-16T00:00:00Z'),
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    revisionCount: 1,
    revisionHistory: []
  };
  const extProposal = {
    id: 'AKSEV-QA-2134-EXT-PROP',
    parentNotificationId: closedParent.id,
    service: closedParent.service,
    organization: 'TNPSC',
    sourceKey: 'tnpsc',
    ingestionStatus: 'update_review_pending',
    updateCategory: 'deadline_extension',
    closingDate: FUTURE_CLOSING_DATE,
    extendedClosingDate: FUTURE_CLOSING_DATE,
    admitCardDate: '15-02-2027',
    detailsLink: closedParent.detailsLink,
    officialPdfUrl: closedParent.officialPdfUrl,
    applyLink: closedParent.applyLink,
    proposedFields: {
      closingDate: FUTURE_CLOSING_DATE,
      extendedClosingDate: FUTURE_CLOSING_DATE,
      admitCardDate: '15-02-2027'
    },
    previousValuesSnapshot: { closingDate: '15-11-2026', admitCardDate: '' },
    changedFields: ['closingDate', 'extendedClosingDate', 'admitCardDate']
  };

  const Notification = createInMemoryCollection([closedParent, extProposal], 'id');
  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: () => ({ isAdmin: true, actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  // 1. Validate 5-date helper directly (admitCardDate & resultDate errors)
  const formInvalidAdmit = validateNotificationDateForm('01-12-2026', '31-12-2026', '15-01-2027', {
    lang: 'en',
    admitCardDate: '20-01-2027' // after examDate
  });
  assert.equal(formInvalidAdmit.isValid, false);

  const formInvalidResultBeforeExam = validateNotificationDateForm('01-10-2026', '15-10-2026', '20-11-2026', {
    lang: 'en',
    resultDate: '10-11-2026' // before examDate
  });
  assert.equal(formInvalidResultBeforeExam.isValid, false);

  // 2. Backend POST /api/notifications rejects admitCardDate > examDate and resultDate < examDate
  const badAdmitResp = await invoke('POST', '/api/notifications', {
    body: {
      id: 'AKSEV-QA-2134-BAD-ADMIT',
      service: 'AKSEV-QA-2134 Bad Admit',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      ingestionStatus: 'pending_review',
      openingDate: '01-12-2026',
      closingDate: '31-12-2026',
      admitCardDate: '25-01-2027',
      examDate: '15-01-2027',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/bad_admit.pdf'
    }
  });
  assert.equal(badAdmitResp.status, 400);
  assert.ok(badAdmitResp.body.reasons.includes('DATE_CONFLICT:ADMIT_CARD_AFTER_EXAM'));

  const badResultDateResp = await invoke('POST', '/api/notifications', {
    body: {
      id: 'AKSEV-QA-2134-BAD-RESDATE',
      service: 'AKSEV-QA-2134 Bad Result Date',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      ingestionStatus: 'pending_review',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '20-11-2026',
      resultDate: '10-11-2026',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/bad_resdate.pdf'
    }
  });
  assert.equal(badResultDateResp.status, 400);
  assert.ok(badResultDateResp.body.reasons.includes('DATE_CONFLICT:RESULT_BEFORE_EXAM'));

  // 3. Approve verified extension proposal -> reopens closedParent cleanly to APPLICATION_OPEN
  const approveExt = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: extProposal.id }
  });
  assert.equal(approveExt.status, 200);
  const reopened = Notification.getById(closedParent.id);
  assert.equal(reopened.closingDate, FUTURE_CLOSING_DATE);
  assert.equal(reopened.extendedClosingDate, FUTURE_CLOSING_DATE);
  assert.equal(reopened.originalClosingDate, '15-11-2026');
  assert.equal(reopened.admitCardDate, '15-02-2027');
  assert.equal(reopened.status, 'active');
  assert.equal(reopened.isExpired, false);
  assert.equal(reopened.isArchived, false);
  assert.equal(reopened.lifecycleStatus, 'APPLICATION_OPEN');
});

// ============================================================================
// TEST 5: All 7 Dashboard Views, API Filters, Schema & UI Wiring
// ============================================================================
test('Step 2.142 — All 7 dashboard views, pending sub-queues, lifecycleCounts telemetry, schema fields, and UI controls are properly wired', async () => {
  // 1. Verify notificationSchema contains all new lifecycle & result fields
  for (const field of [
    'admitCardDate',
    'extendedClosingDate',
    'originalClosingDate',
    'resultDate',
    'resultUrl',
    'verifiedResultLink',
    'resultPublished',
    'resultVerified',
    'lifecycleStatus',
    'isArchived',
    'archivedAt',
    'archiveReason',
    'lastVerifiedAt',
    'updateCategory'
  ]) {
    assert.ok(notificationSchema.path(field), `notificationSchema must define '${field}'`);
  }

  // 2. Verify GET /api/notifications filters, GET /api/notifications/pending sub-views, and ingestion-status lifecycleCounts
  const Notification = createInMemoryCollection([
    {
      id: 'AKSEV-QA-2134-V-OPEN',
      service: 'Open App QA',
      organization: 'TNPSC',
      openingDate: '01-12-2026',
      closingDate: FUTURE_CLOSING_DATE,
      examDate: '28-02-2027',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/v_open.pdf',
      applyLink: 'https://apply.tnpscexams.in/v-open',
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true,
      applicationDatesVerified: true
    },
    {
      id: 'AKSEV-QA-2134-V-UPCOMING',
      service: 'Upcoming Exam QA',
      organization: 'TNPSC',
      openingDate: '01-10-2026',
      closingDate: '15-11-2026',
      examDate: '20-01-2027',
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'AKSEV-QA-2134-V-AWAITED',
      service: 'Result Awaited Exam QA',
      organization: 'TNPSC',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '20-11-2026',
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'AKSEV-QA-2134-V-PUBLISHED',
      service: 'Result Published Exam QA',
      organization: 'TNPSC',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '10-11-2026',
      resultDate: '01-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/v_res.pdf',
      resultPublished: true,
      resultVerified: true,
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'AKSEV-QA-2134-V-ARCHIVED',
      service: 'Closed Archived App QA',
      organization: 'TNPSC',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      examDate: 'To Be Announced',
      ingestionStatus: 'published',
      status: 'closed',
      isArchived: true,
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'AKSEV-QA-2134-V-NEW-PEND',
      service: 'New Pending QA',
      organization: 'TNPSC',
      openingDate: '01-12-2026',
      closingDate: '31-12-2026',
      examDate: '28-02-2027',
      ingestionStatus: 'pending_review'
    },
    {
      id: 'AKSEV-QA-2134-V-CORR-PEND',
      parentNotificationId: 'AKSEV-QA-2134-V-OPEN',
      service: 'Open App QA',
      organization: 'TNPSC',
      closingDate: '15-01-2027',
      updateCategory: 'deadline_extension',
      ingestionStatus: 'update_review_pending'
    }
  ], 'id');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  // Public default feed includes OPEN, UPCOMING, AWAITED, PUBLISHED, and excludes ARCHIVED + pending!
  const defaultPub = await invoke('GET', '/api/notifications');
  const defaultIds = defaultPub.body.map((n) => n.id);
  assert.ok(defaultIds.includes('AKSEV-QA-2134-V-OPEN'));
  assert.ok(defaultIds.includes('AKSEV-QA-2134-V-UPCOMING'));
  assert.ok(defaultIds.includes('AKSEV-QA-2134-V-AWAITED'), 'Completed exam awaiting result MUST stay visible on default public feed');
  assert.ok(defaultIds.includes('AKSEV-QA-2134-V-PUBLISHED'));
  assert.ok(!defaultIds.includes('AKSEV-QA-2134-V-ARCHIVED'), 'Closed/archived application MUST be excluded from default active public feed');
  assert.ok(!defaultIds.includes('AKSEV-QA-2134-V-NEW-PEND'));
  assert.ok(!defaultIds.includes('AKSEV-QA-2134-V-CORR-PEND'));

  // Specific lifecycle views
  const awaitedRes = await invoke('GET', '/api/notifications', { query: { status: 'results_awaited' } });
  assert.deepEqual(awaitedRes.body.map((n) => n.id), ['AKSEV-QA-2134-V-AWAITED']);

  const publishedRes = await invoke('GET', '/api/notifications', { query: { status: 'results_published' } });
  assert.deepEqual(publishedRes.body.map((n) => n.id), ['AKSEV-QA-2134-V-PUBLISHED']);

  const publicArchivedRes = await invoke('GET', '/api/notifications', { query: { status: 'archived' } });
  assert.equal(publicArchivedRes.status, 403, 'Public callers MUST be denied access to status=archived');

  const archivedRes = await invoke('GET', '/api/notifications', {
    query: { status: 'archived' },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(archivedRes.status, 200);
  assert.ok(archivedRes.body.some((n) => n.id === 'AKSEV-QA-2134-V-ARCHIVED'));

  // Admin pending sub-views: new_pending vs date_corrections
  const pendingNew = await invoke('GET', '/api/notifications/pending', {
    query: { type: 'new_pending' },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(pendingNew.status, 200);
  assert.equal(pendingNew.body.newPendingCount, 1);
  assert.deepEqual(pendingNew.body.notifications.map((n) => n.id), ['AKSEV-QA-2134-V-NEW-PEND']);

  const pendingDateCorr = await invoke('GET', '/api/notifications/pending', {
    query: { type: 'date_corrections' },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(pendingDateCorr.status, 200);
  assert.ok(pendingDateCorr.body.notifications.some((n) => n.id === 'AKSEV-QA-2134-V-CORR-PEND'));

  // Telemetry lifecycleCounts
  const statusResp = await invoke('GET', '/api/notifications/ingestion-status', {
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(statusResp.status, 200);
  assert.equal(statusResp.body.safetyFlags.autoPublishEnabled, false);
  assert.equal(statusResp.body.safetyFlags.autoPublishResults, false);
  assert.deepEqual(statusResp.body.dashboardSummary.lifecycleCounts, {
    openApplications: 1,
    upcomingExams: 1,
    resultsAwaited: 1,
    resultsPublished: 1,
    closedArchived: 1,
    postponed: 0,
    cancelled: 0
  });

  // UI controls wired cleanly in NotificationTables.jsx & NotificationCard.jsx
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/NotificationTables.jsx'), 'utf8');
  const cardSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/NotificationCard.jsx'), 'utf8');
  for (const tid of [
    'lifecycle-view-open',
    'lifecycle-view-upcoming-exams',
    'lifecycle-view-results-awaited',
    'lifecycle-view-results-published',
    'lifecycle-view-closed-archived',
    'pending-tab-new',
    'pending-tab-date-corrections',
    'card-lifecycle-badge',
    'modal-notif-admit-card-date',
    'modal-notif-result-date',
    'modal-notif-result-url',
    'modal-notif-lifecycle-status'
  ]) {
    assert.ok(tablesSrc.includes(tid), `NotificationTables.jsx must include '${tid}'`);
  }
  assert.ok(cardSrc.includes('data-lifecycle-status'));
  assert.ok(cardSrc.includes('formattedLastVerifiedAt'));
  assert.ok(isNotificationActive(Notification.getById('AKSEV-QA-2134-V-AWAITED'), getKolkataToday(new Date('2026-12-11T09:00:00Z'))));
});

// ============================================================================
// TEST 6: Step 2.143 — EXAM_COMPLETED + resultPending Tracking & Date Not Announced Formatting
// ============================================================================
test('Step 2.143 — Exam transitions to EXAM_COMPLETED with resultPending=true, never deleted, and unannounced dates always render "Date Not Announced"', async () => {
  const fixedToday = getKolkataToday(new Date('2026-12-11T09:00:00Z'));

  // 1. Verify Date Not Announced formatting across all missing/placeholder strings (en & ta)
  for (const placeholder of ['', null, undefined, 'To Be Announced', 'TBA', 'TBD', 'Announced Soon', 'NOT_ANNOUNCED', 'Date Not Announced', 'To be notified']) {
    const enLabel = formatDisplayDate(placeholder, { lang: 'en' });
    const taLabel = formatDisplayDate(placeholder, { lang: 'ta' });
    assert.equal(enLabel, '📅 Date Not Announced', `Expected "Date Not Announced" for '${placeholder}' (en)`);
    assert.equal(taLabel, '📅 தேதி அறிவிக்கப்படவில்லை', `Expected Tamil Date Not Announced for '${placeholder}' (ta)`);
  }

  // 2. Verify EXAM_COMPLETED + resultPending tracking before vs after verified result publication
  const examCompletedPendingResult = enrichNotificationWithDateStatus({
    id: 'AKSEV-QA-2143-EXAM-DONE',
    service: 'TNPSC Group 2 Recruitment 2026',
    organization: 'TNPSC',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '20-11-2026',
    ingestionStatus: 'published',
    isVerified: true
  }, fixedToday, { lang: 'en' });

  assert.equal(examCompletedPendingResult.examLifecycleStatus, 'EXAM_COMPLETED');
  assert.equal(examCompletedPendingResult.resultPending, true);
  assert.equal(examCompletedPendingResult.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED);
  assert.equal(examCompletedPendingResult.formattedResultDate, '📅 Date Not Announced');

  const examWithVerifiedResult = enrichNotificationWithDateStatus({
    id: 'AKSEV-QA-2143-EXAM-RESULT',
    service: 'TNPSC Group 2 Recruitment 2026',
    organization: 'TNPSC',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '20-11-2026',
    resultDate: '05-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/g2_result_2026.pdf',
    resultPublished: true,
    resultVerified: true,
    ingestionStatus: 'published',
    isVerified: true
  }, fixedToday, { lang: 'en' });

  assert.equal(examWithVerifiedResult.examLifecycleStatus, 'EXAM_COMPLETED');
  assert.equal(examWithVerifiedResult.resultPending, false);
  assert.equal(examWithVerifiedResult.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED);

  // 3. autoCloseExpiredNotifications marks EXAM_COMPLETED + resultPending=true without archiving or deleting
  const Notification = createInMemoryCollection([
    {
      id: 'AKSEV-QA-2143-AUTO-DONE',
      service: 'TNUSRB SI Exam 2026',
      organization: 'TNUSRB',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '25-11-2026',
      status: 'active',
      ingestionStatus: 'published',
      isVerified: true
    }
  ], 'id');

  const summary = await autoCloseExpiredNotifications(Notification, { today: fixedToday });
  assert.equal(summary.resultAwaitedCount, 1);
  assert.equal(Notification.getDeleteCallCount(), 0, 'Must never delete result-pending examination records');

  const updated = Notification.getById('AKSEV-QA-2143-AUTO-DONE');
  assert.equal(updated.examLifecycleStatus, 'EXAM_COMPLETED');
  assert.equal(updated.resultPending, true);
  assert.equal(updated.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED);
  assert.equal(updated.isArchived, false);
});

// ============================================================================
// TEST 7: Step 2.143 — Answer Key & Hall Ticket Detection, Parent Matching, Evidence & Mandatory Admin Review
// ============================================================================
test('Step 2.143 — Answer key & hall ticket updates match existing parent with updateEvidence and require Admin approval (no auto-publish)', async () => {
  // Verify stripCorrigendumMarkers strips answer key & hall ticket suffixes for accurate matching
  assert.equal(
    stripCorrigendumMarkers('TNPSC Combined Civil Services Group IV Tentative Answer Key 2026'),
    stripCorrigendumMarkers('TNPSC Combined Civil Services Group IV 2026')
  );
  assert.equal(
    stripCorrigendumMarkers('TNPSC Combined Civil Services Group IV Hall Ticket Download 2026'),
    stripCorrigendumMarkers('TNPSC Combined Civil Services Group IV 2026')
  );

  const parent = {
    id: 'AKSEV-QA-2143-PARENT-AK',
    service: 'TNPSC Combined Civil Services Group IV 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    notificationNo: '05/2026',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '20-11-2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/05_2026_notfn.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/05_2026_notfn.pdf',
    applyLink: 'https://apply.tnpscexams.in/g4-2026',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    revisionCount: 1,
    revisionHistory: []
  };

  // 1. Official Answer Key update matches parent, saves updateEvidence, and forces Admin review when AUTO_PUBLISH_RESULTS=false (even if AUTO_PUBLISH_ENABLED=true)
  const answerKeyCandidate = {
    service: 'TNPSC Combined Civil Services Group IV Tentative Answer Key 2026',
    organization: 'TNPSC',
    sourceKey: 'tnpsc',
    notificationNo: '05/2026',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '20-11-2026',
    answerKeyDate: '28-11-2026',
    answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/05_2026_answer_key.pdf',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/05_2026_answer_key.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/05_2026_answer_key.pdf',
    sourcePublishedDate: '28-11-2026'
  };

  const akEval = evaluateCorrigendumUpdate({
    existing: parent,
    candidate: answerKeyCandidate,
    sourceKey: 'tnpsc',
    trustReport: { trustScore: 94, quarantine: false },
    docVerification: { docState: 'structurally_verified', reason: 'PDF_OK' },
    env: { AUTO_PUBLISH_ENABLED: 'true', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(akEval.decision, 'pending_corrigendum_review');
  assert.equal(akEval.reason, 'AUTO_PUBLISH_RESULTS_DISABLED_PROPOSAL');
  assert.equal(akEval.updateCategory, 'answer_key');
  assert.equal(akEval.proposedFields.service, undefined, 'Parent title must NOT be overwritten by answer-key wrapper title');
  assert.equal(akEval.proposedFields.answerKeyUrl, 'https://www.tnpsc.gov.in/Document/english/05_2026_answer_key.pdf');
  assert.equal(akEval.proposedFields.answerKeyDate, '28-11-2026');
  assert.ok(akEval.updateEvidence, 'updateEvidence must be recorded');
  assert.equal(akEval.updateEvidence.officialSourceUrl, 'https://www.tnpsc.gov.in/Document/english/05_2026_answer_key.pdf');
  assert.equal(akEval.updateEvidence.publicationDate, '28-11-2026');
  assert.equal(akEval.updateEvidence.docVerificationStatus, 'structurally_verified');
  assert.equal(akEval.updateEvidence.updateCategory, 'answer_key');
  assert.ok(akEval.updateEvidence.detectedChanges.includes('answerKeyUrl'));

  // 2. Hall Ticket / Admit Card update matches parent & records admitCardUrl + updateEvidence
  const hallTicketCandidate = {
    service: 'TNPSC Combined Civil Services Group IV Hall Ticket 2026',
    organization: 'TNPSC',
    sourceKey: 'tnpsc',
    notificationNo: '05/2026',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    admitCardDate: '10-11-2026',
    admitCardUrl: 'https://www.tnpsc.gov.in/Document/english/05_2026_hall_ticket.pdf',
    examDate: '20-11-2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/05_2026_hall_ticket.pdf',
    sourcePublishedDate: '10-11-2026'
  };
  const htEval = evaluateCorrigendumUpdate({
    existing: parent,
    candidate: hallTicketCandidate,
    sourceKey: 'tnpsc',
    trustReport: { trustScore: 92, quarantine: false },
    docVerification: { docState: 'structurally_verified', reason: 'PDF_OK' },
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(htEval.decision, 'pending_corrigendum_review');
  assert.equal(htEval.updateCategory, 'admit_card');
  assert.equal(htEval.proposedFields.admitCardUrl, 'https://www.tnpsc.gov.in/Document/english/05_2026_hall_ticket.pdf');
  assert.equal(htEval.updateEvidence.officialSourceUrl, 'https://www.tnpsc.gov.in/Document/english/05_2026_hall_ticket.pdf');

  // 3. Admin approves the Answer Key proposal -> merges cleanly into parent with zero duplicates
  const akProposal = {
    id: 'AKSEV-QA-2143-PROP-AK',
    parentNotificationId: parent.id,
    service: parent.service,
    organization: parent.organization,
    sourceKey: parent.sourceKey,
    notificationNo: parent.notificationNo,
    answerKeyDate: '28-11-2026',
    answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/05_2026_answer_key.pdf',
    detailsLink: parent.detailsLink,
    officialPdfUrl: parent.officialPdfUrl,
    applyLink: parent.applyLink,
    openingDate: parent.openingDate,
    closingDate: parent.closingDate,
    examDate: parent.examDate,
    updateCategory: 'answer_key',
    changedFields: ['answerKeyDate', 'answerKeyUrl'],
    previousValuesSnapshot: akEval.previousValues,
    proposedFields: { answerKeyDate: '28-11-2026', answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/05_2026_answer_key.pdf' },
    updateEvidence: akEval.updateEvidence,
    ingestionStatus: 'update_review_pending',
    approvalQueueState: 'UPDATE_REVIEW_PENDING'
  };

  const Notification = createInMemoryCollection([parent, akProposal], 'id');
  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  // Pending endpoint exposes updateEvidence and old->new fieldDiffs
  const pendingResp = await invoke('GET', '/api/notifications/pending', {
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(pendingResp.status, 200);
  const queued = pendingResp.body.notifications.find((n) => n.id === akProposal.id);
  assert.ok(queued?.updateEvidence?.officialSourceUrl);
  assert.ok(queued.fieldDiffs.some((d) => d.field === 'answerKeyUrl'));

  // Approve merges into parent without creating a second published card
  const approveResp = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: akProposal.id },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(approveResp.status, 200);
  assert.equal(approveResp.body.mergedIntoParent, true);

  const updatedParent = Notification.getById(parent.id);
  assert.equal(updatedParent.answerKeyDate, '28-11-2026');
  assert.equal(updatedParent.answerKeyUrl, 'https://www.tnpsc.gov.in/Document/english/05_2026_answer_key.pdf');
  assert.equal(updatedParent.revisionHistory.length, 1);

  const publicResp = await invoke('GET', '/api/notifications');
  assert.equal(publicResp.body.filter((n) => n.service === parent.service).length, 1, 'Zero duplicate public records allowed');
});

// ============================================================================
// TEST 8: Step 2.143 — Honest Live-Verified Source Telemetry & All 7 Admin Filters
// ============================================================================
test('Step 2.143 — Source telemetry distinguishes liveVerified vs configured/zero-item/failed sources and supports all 7 Admin filters', async () => {
  // Check new Step 2.143 schema fields
  for (const field of ['admitCardUrl', 'examLifecycleStatus', 'answerKeyDate', 'answerKeyUrl', 'resultPending', 'updateEvidence']) {
    assert.ok(notificationSchema.path(field), `notificationSchema must define '${field}'`);
  }

  const Notification = createInMemoryCollection([
    {
      id: 'AKSEV-QA-2143-F-OPEN',
      service: 'Active App QA',
      organization: 'TNPSC',
      openingDate: '01-12-2026',
      closingDate: FUTURE_CLOSING_DATE,
      examDate: '28-02-2027',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/f_open.pdf',
      applyLink: 'https://apply.tnpscexams.in/f-open',
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true,
      applicationDatesVerified: true
    },
    {
      id: 'AKSEV-QA-2143-F-UPCOMING',
      service: 'Closed App + Upcoming Exam QA',
      organization: 'TNPSC',
      openingDate: '01-10-2026',
      closingDate: '15-11-2026',
      examDate: '20-01-2027',
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'AKSEV-QA-2143-F-PENDING-RES',
      service: 'Completed Exam Result Pending QA',
      organization: 'TNPSC',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '20-11-2026',
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'AKSEV-QA-2143-F-PUBLISHED-RES',
      service: 'Completed Exam Result Published QA',
      organization: 'TNPSC',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '10-11-2026',
      resultDate: '01-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/f_res.pdf',
      resultPublished: true,
      resultVerified: true,
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'AKSEV-QA-2143-F-ARCHIVED',
      service: 'Archived Closed App QA',
      organization: 'TNPSC',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      examDate: 'To Be Announced',
      ingestionStatus: 'published',
      status: 'closed',
      isArchived: true,
      isVerified: true
    }
  ], 'id');

  const IngestionSourceHealth = createInMemoryCollection([
    {
      sourceKey: 'tnpsc',
      lastStatus: 'ok',
      lastSuccessAt: new Date('2026-12-11T08:00:00Z'),
      lastAttemptAt: new Date('2026-12-11T08:00:00Z'),
      lastItemsExtracted: 7
    },
    {
      sourceKey: 'upsc_active',
      lastStatus: 'ok',
      lastSuccessAt: new Date('2026-12-11T08:00:00Z'),
      lastAttemptAt: new Date('2026-12-11T08:00:00Z'),
      lastItemsExtracted: 0
    },
    {
      sourceKey: 'ibps',
      lastStatus: 'timeout',
      lastFailureAt: new Date('2026-12-11T08:00:00Z'),
      lastAttemptAt: new Date('2026-12-11T08:00:00Z'),
      lastError: 'ETIMEDOUT',
      consecutiveFailures: 2
    }
  ], 'sourceKey');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    IngestionSourceHealth,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  // 1. Honest liveVerified telemetry check
  const statusResp = await invoke('GET', '/api/notifications/ingestion-status', {
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(statusResp.status, 200);
  const byKey = new Map(statusResp.body.sourceHealth.map((s) => [s.sourceKey, s]));
  assert.equal(byKey.get('tnpsc').liveVerified, true, 'Only ok + lastSuccessAt + itemsExtracted > 0 may be liveVerified');
  assert.equal(byKey.get('tnpsc').coverageStatus, 'live_verified');
  assert.equal(byKey.get('upsc_active').liveVerified, false, 'Zero-item OK fetch must NOT claim liveVerified');
  assert.equal(byKey.get('upsc_active').coverageStatus, 'reachable_zero_items');
  assert.equal(byKey.get('ibps').liveVerified, false);
  assert.equal(byKey.get('ibps').coverageStatus, 'failed_or_timeout');
  assert.equal(byKey.get('dist_chennai_collectorate').liveVerified, false, 'Never-run district source must NOT claim liveVerified');
  assert.equal(byKey.get('dist_chennai_collectorate').coverageStatus, 'disabled');
  assert.equal(statusResp.body.dashboardSummary.liveVerifiedSources, 1);

  // 2. Verify all 7 Admin filter counts on ingestion-status & GET /api/notifications queries
  const afc = statusResp.body.dashboardSummary.adminFilterCounts;
  assert.equal(afc.activeApplications, 1);
  assert.equal(afc.closedApplications, 4);
  assert.equal(afc.upcomingExams, 2); // OPEN (future exam) + UPCOMING
  assert.equal(afc.completedExams, 2); // PENDING-RES + PUBLISHED-RES
  assert.equal(afc.resultsPending, 1);
  assert.equal(afc.resultsPublished, 1);
  assert.equal(afc.archived, 1);

  const qAdmin = { includeExpired: 'true', adminView: 'true' };
  const hAdmin = { 'x-admin-token': 'adm' };
  const f1 = await invoke('GET', '/api/notifications', { query: { ...qAdmin, status: 'active_app' }, headers: hAdmin });
  assert.deepEqual(f1.body.map((n) => n.id), ['AKSEV-QA-2143-F-OPEN']);
  const f2 = await invoke('GET', '/api/notifications', { query: { ...qAdmin, status: 'closed_applications' }, headers: hAdmin });
  assert.equal(f2.body.length, 4);
  const f3 = await invoke('GET', '/api/notifications', { query: { ...qAdmin, status: 'upcoming_exams' }, headers: hAdmin });
  assert.equal(f3.body.length, 2);
  const f4 = await invoke('GET', '/api/notifications', { query: { ...qAdmin, status: 'exam_completed' }, headers: hAdmin });
  assert.equal(f4.body.length, 2);
  const f5 = await invoke('GET', '/api/notifications', { query: { ...qAdmin, status: 'results_pending' }, headers: hAdmin });
  assert.deepEqual(f5.body.map((n) => n.id), ['AKSEV-QA-2143-F-PENDING-RES']);
  const f6 = await invoke('GET', '/api/notifications', { query: { ...qAdmin, status: 'results_published' }, headers: hAdmin });
  assert.deepEqual(f6.body.map((n) => n.id), ['AKSEV-QA-2143-F-PUBLISHED-RES']);
  const f7 = await invoke('GET', '/api/notifications', { query: { ...qAdmin, status: 'archived' }, headers: hAdmin });
  assert.deepEqual(f7.body.map((n) => n.id), ['AKSEV-QA-2143-F-ARCHIVED']);

  // 3. UI controls wired in NotificationTables.jsx
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/NotificationTables.jsx'), 'utf8');
  for (const marker of [
    'lifecycle-view-open',
    'lifecycle-view-closed-applications',
    'lifecycle-view-upcoming-exams',
    'lifecycle-view-completed-exams',
    'lifecycle-view-results-awaited',
    'lifecycle-view-results-published',
    'lifecycle-view-closed-archived',
    'pending-update-evidence',
    'source-coverage-badge-',
    'admin-archive-btn',
    'Date Not Announced'
  ]) {
    assert.ok(tablesSrc.includes(marker), `NotificationTables.jsx must include '${marker}'`);
  }
});

// ============================================================================
// TEST 9: Step 2.143 — Non-Destructive Archive Policy & Explicit Permanent-Delete Safeguard
// ============================================================================
test('Step 2.143 — Archive endpoint protects result-pending exams & open apps, and DELETE guards real records behind explicit approval', async () => {
  const Notification = createInMemoryCollection([
    {
      id: 'notif-real-pending-res',
      service: 'TNPSC Group 1 2026',
      organization: 'TNPSC',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '20-11-2026',
      ingestionStatus: 'published',
      isVerified: true,
      revisionCount: 1,
      revisionHistory: []
    },
    {
      id: 'notif-real-open-app',
      service: 'SSC CGL 2026',
      organization: 'SSC',
      openingDate: '01-12-2026',
      closingDate: FUTURE_CLOSING_DATE,
      examDate: '20-02-2027',
      detailsLink: 'https://ssc.gov.in/api/attachment/uploads/cgl_2026.pdf',
      applyLink: 'https://ssc.gov.in/portal/apply-cgl-2026',
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true,
      applicationDatesVerified: true,
      revisionCount: 1,
      revisionHistory: []
    },
    {
      id: 'notif-real-result-done',
      service: 'IBPS PO 2026',
      organization: 'IBPS',
      openingDate: '01-07-2026',
      closingDate: '31-07-2026',
      examDate: '15-10-2026',
      resultDate: '01-12-2026',
      resultUrl: 'https://www.ibps.in/index.php/po-result-2026-pdf',
      resultPublished: true,
      resultVerified: true,
      ingestionStatus: 'published',
      isVerified: true,
      revisionCount: 1,
      revisionHistory: []
    },
    {
      id: 'AKSEV-QA-2143-TEMP',
      service: 'AKSEV-QA-2143 Temporary QA Record',
      organization: 'TNPSC',
      ingestionStatus: 'pending_review'
    }
  ], 'id');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  // 1. Archive requires Admin auth
  const unauthArchive = await invoke('POST', '/api/notifications/:id/archive', {
    params: { id: 'notif-real-result-done' }
  });
  assert.equal(unauthArchive.status, 403);

  // 2. Archive BLOCKS result-pending exam without forceArchive
  const blockResultPending = await invoke('POST', '/api/notifications/:id/archive', {
    params: { id: 'notif-real-pending-res' },
    headers: { 'x-admin-token': 'adm' },
    body: { reason: 'cleanup' }
  });
  assert.equal(blockResultPending.status, 400);
  assert.equal(blockResultPending.body.error, 'ARCHIVE_BLOCKED_RESULT_PENDING');
  assert.equal(Notification.getById('notif-real-pending-res').isArchived, undefined);

  // 3. Archive BLOCKS active open application without forceArchive
  const blockOpenApp = await invoke('POST', '/api/notifications/:id/archive', {
    params: { id: 'notif-real-open-app' },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(blockOpenApp.status, 400);
  assert.equal(blockOpenApp.body.error, 'ARCHIVE_BLOCKED_ACTIVE_APPLICATION');

  // 4. Archive SUCCEEDS non-destructively on completed exam with published result (preserves audit trail, 0 deletes)
  const okArchive = await invoke('POST', '/api/notifications/:id/archive', {
    params: { id: 'notif-real-result-done' },
    headers: { 'x-admin-token': 'adm' },
    body: { reason: 'CYCLE_COMPLETED' }
  });
  assert.equal(okArchive.status, 200);
  assert.equal(okArchive.body.archived, true);
  assert.equal(Notification.getDeleteCallCount(), 0, 'Archive must NEVER delete records');
  const archivedRec = Notification.getById('notif-real-result-done');
  assert.equal(archivedRec.isArchived, true);
  assert.equal(archivedRec.archiveReason, 'CYCLE_COMPLETED');
  assert.ok(archivedRec.revisionHistory.some((r) => r.changeType === 'manual_archive'));

  // 5. DELETE on real non-QA record WITHOUT explicit confirmation MUST fail closed with 400
  const blockedDelete = await invoke('DELETE', '/api/notifications/:id', {
    params: { id: 'notif-real-result-done' },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(blockedDelete.status, 400);
  assert.equal(blockedDelete.body.error, 'EXPLICIT_DELETE_APPROVAL_REQUIRED');
  assert.ok(Notification.getById('notif-real-result-done'), 'Real record must remain intact when permanent delete is unapproved');

  // 6. DELETE on real non-QA record WITH explicit x-confirm-permanent-delete: true succeeds
  const approvedDelete = await invoke('DELETE', '/api/notifications/:id', {
    params: { id: 'notif-real-result-done' },
    headers: { 'x-admin-token': 'adm', 'x-confirm-permanent-delete': 'true' }
  });
  assert.equal(approvedDelete.status, 200);
  assert.equal(Notification.getById('notif-real-result-done'), null);

  // 7. DELETE on AKSEV-QA-* QA test record succeeds cleanly for QA cleanup
  const qaDelete = await invoke('DELETE', '/api/notifications/:id', {
    params: { id: 'AKSEV-QA-2143-TEMP' },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(qaDelete.status, 200);
  assert.equal(Notification.getById('AKSEV-QA-2143-TEMP'), null);
});

// ============================================================================
// TEST 10: Step 2.142 (Audit) — IST UTC-Offset Midnight Boundaries & 7-Category Lifecycle Audit Endpoint
// ============================================================================
test('Step 2.142 — IST midnight boundary (23:59 IST vs 00:01 IST) and 7-category lifecycle audit endpoint work accurately', async () => {
  // Closing date = 11-12-2026:
  // 2026-12-11T18:29:00Z == 11-12-2026 23:59 IST -> MUST still be OPEN
  // 2026-12-11T18:31:00Z == 12-12-2026 00:01 IST (same UTC date, next IST date!) -> MUST be CLOSED
  const ist2359 = getKolkataToday(new Date('2026-12-11T18:29:00Z'));
  const ist0001 = getKolkataToday(new Date('2026-12-11T18:31:00Z'));
  assert.equal(ist2359.displayDate, '11-12-2026');
  assert.equal(ist0001.displayDate, '12-12-2026');

  const boundaryNotice = {
    id: 'AKSEV-QA-2142-IST-BOUND',
    service: 'TNPSC IST Midnight Boundary Test',
    organization: 'TNPSC',
    openingDate: '01-12-2026',
    closingDate: '11-12-2026',
    examDate: 'To Be Announced',
    ingestionStatus: 'published',
    isVerified: true
  };
  const beforeMidnight = enrichNotificationWithDateStatus(boundaryNotice, ist2359);
  const afterMidnight = enrichNotificationWithDateStatus(boundaryNotice, ist0001);
  assert.equal(beforeMidnight.appStatus.isOpen, true, 'At 23:59 IST on closing date, application MUST remain OPEN');
  assert.equal(beforeMidnight.auditClassification, RECRUITMENT_AUDIT_STATUS.APPLICATION_OPEN);
  assert.equal(afterMidnight.appStatus.isOpen, false, 'At 00:01 IST next day (still previous UTC day!), application MUST be CLOSED');
  assert.equal(afterMidnight.appStatus.isExpired, true);
  assert.equal(afterMidnight.auditClassification, RECRUITMENT_AUDIT_STATUS.APPLICATION_CLOSED);

  // Verify all 7 exact audit categories + anomaly detection via auditNotificationsLifecycle & GET /api/notifications/lifecycle-audit
  const auditDataset = [
    {
      id: 'audit-open',
      service: 'Open App',
      openingDate: '01-12-2026',
      closingDate: '25-12-2026',
      examDate: 'To Be Announced',
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'audit-upcoming',
      service: 'Upcoming Exam',
      openingDate: '01-10-2026',
      closingDate: '20-11-2026',
      examDate: '18-01-2027',
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'audit-result-awaited',
      service: 'Exam Done Awaiting Result',
      sourceKey: 'tnpsc',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '25-11-2026',
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'audit-result-published',
      service: 'Result Published',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '10-11-2026',
      resultDate: '01-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/audit_res.pdf',
      resultPublished: true,
      resultVerified: true,
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'audit-app-closed',
      service: 'Pure Closed App',
      openingDate: '01-10-2026',
      closingDate: '20-11-2026',
      examDate: 'To Be Announced',
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'audit-expired-old',
      service: 'Legacy 2024 Expired Exam',
      openingDate: '01-08-2024',
      closingDate: '21-08-2024',
      examDate: '25-10-2024',
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'audit-archived',
      service: 'Explicitly Archived Record',
      openingDate: '01-10-2026',
      closingDate: '20-11-2026',
      examDate: '18-01-2027',
      isArchived: true,
      ingestionStatus: 'published',
      isVerified: true
    }
  ];

  const fixedToday = getKolkataToday(new Date('2026-12-11T09:00:00Z'));
  const openAuditDiagnostic = enrichNotificationWithDateStatus(auditDataset[0], fixedToday);
  assert.equal(
    openAuditDiagnostic.appStatus.isOpen,
    true,
    `audit-open application date diagnostic: ${JSON.stringify({ appStatus: openAuditDiagnostic.appStatus, auditClassification: openAuditDiagnostic.auditClassification, today: fixedToday })}`
  );
  assert.equal(
    openAuditDiagnostic.auditClassification,
    RECRUITMENT_AUDIT_STATUS.APPLICATION_OPEN,
    `audit-open audit category diagnostic: ${JSON.stringify({ appStatus: openAuditDiagnostic.appStatus, auditClassification: openAuditDiagnostic.auditClassification, lifecycleStatus: openAuditDiagnostic.lifecycleStatus, today: fixedToday })}`
  );

  const directAudit = auditNotificationsLifecycle(auditDataset, fixedToday);
  assert.equal(
    directAudit.records.find((record) => record.id === 'audit-open')?.auditStatus,
    RECRUITMENT_AUDIT_STATUS.APPLICATION_OPEN,
    `audit-open aggregate record diagnostic: ${JSON.stringify({ record: directAudit.records.find((record) => record.id === 'audit-open'), counts: directAudit.counts, source: auditDataset[0] })}`
  );
  assert.deepEqual(directAudit.counts, {
    APPLICATION_OPEN: 1,
    UPCOMING_EXAM: 1,
    EXAM_COMPLETED_RESULT_AWAITED: 1,
    RESULT_PUBLISHED: 1,
    APPLICATION_CLOSED: 1,
    EXPIRED: 1,
    ARCHIVED: 1
  });
  assert.equal(directAudit.resultAwaitedCount, 1);
  assert.equal(directAudit.resultAwaitedTargets[0].id, 'audit-result-awaited');
  assert.equal(directAudit.resultAwaitedTargets[0].resultAwaitedStatus, 'RESULT_AWAITED');

  // HTTP endpoint GET /api/notifications/lifecycle-audit requires Admin auth (403 for public)
  const Notification = createInMemoryCollection(auditDataset, 'id');
  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    getKolkataToday: () => fixedToday,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  const unauthAudit = await invoke('GET', '/api/notifications/lifecycle-audit');
  assert.equal(unauthAudit.status, 403);

  const adminAudit = await invoke('GET', '/api/notifications/lifecycle-audit', {
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(adminAudit.status, 200);
  assert.equal(adminAudit.body.readOnly, true);
  assert.equal(adminAudit.body.totalAudited, 7);
  assert.deepEqual(adminAudit.body.counts, directAudit.counts);
});

// ============================================================================
// TEST 11: Step 2.142 — Active Public Separation, Archived Exclusion & RESULT_AWAITED Monitoring Targets
// ============================================================================
test('Step 2.142 — Active public listings exclude expired/completed/archived notices while preserving RESULT_AWAITED for continuous source monitoring', async () => {
  const fixedToday = getKolkataToday(new Date('2026-12-11T09:00:00Z'));
  const Notification = createInMemoryCollection([
    {
      id: 'pub-open',
      service: 'Active Recruitment 2026',
      sourceKey: 'tnpsc',
      openingDate: '01-12-2026',
      closingDate: '25-12-2026',
      examDate: '20-02-2027',
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'pub-upcoming',
      service: 'Upcoming Exam 2027',
      sourceKey: 'ssc',
      openingDate: '01-10-2026',
      closingDate: '20-11-2026',
      examDate: '18-01-2027',
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'pub-result-awaited',
      service: 'Completed Exam Awaiting Result',
      sourceKey: 'tnusrb',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '25-11-2026',
      detailsLink: 'https://www.tnusrb.tn.gov.in/pdfs/si_2026.pdf',
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'pub-result-done',
      service: 'Completed Exam Result Out',
      sourceKey: 'ibps',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '10-11-2026',
      resultDate: '01-12-2026',
      resultUrl: 'https://www.ibps.in/index.php/result-2026-pdf',
      resultPublished: true,
      resultVerified: true,
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'pub-archived-future-exam',
      service: 'Archived Even Though Exam Future',
      sourceKey: 'tnpsc',
      openingDate: '01-10-2026',
      closingDate: '20-11-2026',
      examDate: '25-02-2027',
      isArchived: true,
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true
    }
  ], 'id');

  // Archived record MUST NOT be considered active even if exam date is future
  assert.equal(isNotificationActive(Notification.getById('pub-archived-future-exam'), fixedToday), false);

  // Continuous result monitoring targets identify ONLY non-archived RESULT_AWAITED exams
  const monitoring = await getResultMonitoringTargets(Notification, { today: fixedToday });
  assert.equal(monitoring.totalResultAwaited, 1);
  assert.deepEqual(monitoring.uniqueSourceKeys, ['tnusrb']);
  assert.equal(monitoring.targets[0].id, 'pub-result-awaited');
  assert.equal(monitoring.targets[0].resultAwaitedStatus, 'RESULT_AWAITED');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  // status=active_public returns ONLY open applications & upcoming exams (excludes completed, result-published, archived!)
  const activePublic = await invoke('GET', '/api/notifications', { query: { status: 'active_public' } });
  assert.equal(activePublic.status, 200);
  assert.deepEqual(activePublic.body.map((n) => n.id).sort(), ['pub-open', 'pub-upcoming']);

  // status=result_awaited preserves pending-result examination
  const awaitedOnly = await invoke('GET', '/api/notifications', { query: { status: 'result_awaited' } });
  assert.deepEqual(awaitedOnly.body.map((n) => n.id), ['pub-result-awaited']);

  // ingestion-status surfaces resultMonitoring telemetry
  const telemetry = await invoke('GET', '/api/notifications/ingestion-status', {
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(telemetry.status, 200);
  assert.equal(telemetry.body.dashboardSummary.resultMonitoring.totalResultAwaited, 1);
  assert.deepEqual(telemetry.body.dashboardSummary.resultMonitoring.uniqueSourceKeys, ['tnusrb']);
});

// ============================================================================
// TEST 12: Step 2.142 — Vacancy Update Evidence, Proposal Audit Trail & Append-Only resultHistory
// ============================================================================
test('Step 2.142 — Vacancy updates capture sourceUrl/fetchedAt/old/new evidence and verified result approvals preserve append-only resultHistory', async () => {
  for (const field of ['archivedBy', 'preArchiveState', 'restoredAt', 'restoredBy', 'resultHistory']) {
    assert.ok(notificationSchema.path(field), `notificationSchema must define '${field}'`);
  }

  const parent = {
    id: 'AKSEV-QA-2142-PARENT-VAC',
    service: 'TNPSC Combined Technical Services 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    notificationNo: '09/2026',
    posts: '500 Posts',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '15-11-2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/09_2026_notfn.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/09_2026_notfn.pdf',
    applyLink: 'https://apply.tnpscexams.in/cts-2026',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    revisionCount: 1,
    revisionHistory: [],
    resultHistory: []
  };

  // 1. Vacancy addendum detected -> classified as vacancy_update with fetchedAt, sourceUrl, previousValues, newValues, and evidence
  const vacEval = evaluateCorrigendumUpdate({
    existing: parent,
    candidate: {
      service: 'TNPSC Combined Technical Services Corrigendum 2026',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      notificationNo: '09/2026',
      posts: '1250 Posts',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '15-11-2026',
      sourceUrl: 'https://www.tnpsc.gov.in/Document/english/09_2026_addendum_vacancies.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/09_2026_addendum_vacancies.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/09_2026_addendum_vacancies.pdf',
      fetchedAt: '2026-12-11T08:15:00.000Z'
    },
    sourceKey: 'tnpsc',
    docVerification: { docState: 'structurally_verified', reason: 'PDF_OK' },
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(vacEval.decision, 'pending_corrigendum_review');
  assert.equal(vacEval.updateCategory, 'vacancy_update');
  assert.equal(vacEval.updateEvidence.fetchedAt, '2026-12-11T08:15:00.000Z');
  assert.equal(vacEval.updateEvidence.sourceUrl, 'https://www.tnpsc.gov.in/Document/english/09_2026_addendum_vacancies.pdf');
  assert.equal(vacEval.updateEvidence.previousValues.posts, '500 Posts');
  assert.equal(vacEval.updateEvidence.newValues.posts, '1250 Posts');
  assert.equal(vacEval.revisionEntry.fetchedAt, '2026-12-11T08:15:00.000Z');
  assert.ok(vacEval.revisionEntry.evidence);

  // 2. Sequential Admin approvals (Answer Key -> Official Result) preserve append-only resultHistory
  const akProp = {
    id: 'AKSEV-QA-2142-PROP-AK',
    parentNotificationId: parent.id,
    service: parent.service,
    organization: parent.organization,
    sourceKey: parent.sourceKey,
    notificationNo: parent.notificationNo,
    answerKeyDate: '22-11-2026',
    answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/09_2026_ak.pdf',
    openingDate: parent.openingDate,
    closingDate: parent.closingDate,
    examDate: parent.examDate,
    detailsLink: parent.detailsLink,
    officialPdfUrl: parent.officialPdfUrl,
    applyLink: parent.applyLink,
    updateCategory: 'answer_key',
    changedFields: ['answerKeyDate', 'answerKeyUrl'],
    proposedFields: { answerKeyDate: '22-11-2026', answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/09_2026_ak.pdf' },
    updateEvidence: { sourceUrl: 'https://www.tnpsc.gov.in/Document/english/09_2026_ak.pdf', fetchedAt: '2026-11-22T10:00:00Z' },
    ingestionStatus: 'update_review_pending'
  };
  const resProp = {
    id: 'AKSEV-QA-2142-PROP-RES',
    parentNotificationId: parent.id,
    service: parent.service,
    organization: parent.organization,
    sourceKey: parent.sourceKey,
    notificationNo: parent.notificationNo,
    resultDate: '05-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/09_2026_final_result.pdf',
    lifecycleStatus: 'RESULT_PUBLISHED',
    openingDate: parent.openingDate,
    closingDate: parent.closingDate,
    examDate: parent.examDate,
    detailsLink: parent.detailsLink,
    officialPdfUrl: parent.officialPdfUrl,
    applyLink: parent.applyLink,
    updateCategory: 'result_announcement',
    changedFields: ['resultDate', 'resultUrl', 'lifecycleStatus'],
    proposedFields: { resultDate: '05-12-2026', resultUrl: 'https://www.tnpsc.gov.in/Document/english/09_2026_final_result.pdf', lifecycleStatus: 'RESULT_PUBLISHED' },
    updateEvidence: { sourceUrl: 'https://www.tnpsc.gov.in/Document/english/09_2026_final_result.pdf', fetchedAt: '2026-12-05T10:00:00Z' },
    ingestionStatus: 'update_review_pending'
  };

  const Notification = createInMemoryCollection([parent, akProp, resProp], 'id');
  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  const a1 = await invoke('POST', '/api/notifications/:id/approve', { params: { id: akProp.id }, headers: { 'x-admin-token': 'adm' } });
  assert.equal(a1.status, 200);
  const a2 = await invoke('POST', '/api/notifications/:id/approve', { params: { id: resProp.id }, headers: { 'x-admin-token': 'adm' } });
  assert.equal(a2.status, 200);

  const finalParent = Notification.getById(parent.id);
  assert.equal(finalParent.lifecycleStatus, 'RESULT_PUBLISHED');
  assert.equal(finalParent.resultPending, false);
  assert.equal(finalParent.resultHistory.length, 2, 'Both answer_key and result entries must be preserved in append-only resultHistory');
  assert.equal(finalParent.resultHistory[0].type, 'answer_key');
  assert.equal(finalParent.resultHistory[1].type, 'result');
  assert.equal(finalParent.resultHistory[1].url, 'https://www.tnpsc.gov.in/Document/english/09_2026_final_result.pdf');
});

// ============================================================================
// TEST 13: Step 2.142 — Reversible Archive & Restore, Security Guards & All 8 Admin Filters
// ============================================================================
test('Step 2.142 — Reversible archive/restore preserves full audit trail, blocks quarantined/rejected restore, and exposes all 8 Admin filters with 403 public isolation', async () => {
  const Notification = createInMemoryCollection([
    {
      id: 'notif-restorable',
      service: 'Closed App Restorable Exam',
      organization: 'TNPSC',
      openingDate: '01-07-2026',
      closingDate: '31-07-2026',
      examDate: '15-10-2026',
      resultDate: '01-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/restorable_res.pdf',
      resultPublished: true,
      resultVerified: true,
      status: 'active',
      ingestionStatus: 'published',
      isVerified: true,
      revisionCount: 1,
      revisionHistory: []
    },
    {
      id: 'notif-active-not-archived',
      service: 'Active Open App',
      organization: 'TNPSC',
      openingDate: '01-12-2026',
      closingDate: '31-12-2026',
      examDate: '20-02-2027',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: true
    },
    {
      id: 'notif-quarantined-no-restore',
      service: 'Quarantined Bad Source',
      organization: 'Unknown',
      isArchived: true,
      ingestionStatus: 'quarantined',
      quarantineReason: 'UNTRUSTED_DOMAIN'
    },
    {
      id: 'notif-rejected-no-restore',
      service: 'Rejected Notice',
      organization: 'TNPSC',
      isArchived: true,
      ingestionStatus: 'rejected',
      rejectedReason: 'Duplicate'
    },
    {
      id: 'notif-pending-admin-only',
      service: 'Pending Approval Notice',
      organization: 'TNPSC',
      openingDate: '01-12-2026',
      closingDate: '31-12-2026',
      ingestionStatus: 'pending_review'
    }
  ], 'id');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  // 1. Archive non-destructively -> captures preArchiveState + archivedBy + leaves public active feed
  const archResp = await invoke('POST', '/api/notifications/:id/archive', {
    params: { id: 'notif-restorable' },
    headers: { 'x-admin-token': 'adm' },
    body: { reason: 'SEASON_ARCHIVE' }
  });
  assert.equal(archResp.status, 200);
  assert.equal(archResp.body.archived, true);
  assert.equal(Notification.getDeleteCallCount(), 0);
  const archivedDoc = Notification.getById('notif-restorable');
  assert.equal(archivedDoc.isArchived, true);
  assert.equal(archivedDoc.archivedBy, 'qa-admin');
  assert.equal(archivedDoc.preArchiveState.status, 'active');

  const pubWhileArchived = await invoke('GET', '/api/notifications');
  assert.ok(!pubWhileArchived.body.some((n) => n.id === 'notif-restorable'), 'Archived notification MUST leave default public feed');

  // 2. Restore requires Admin auth
  const unauthRestore = await invoke('POST', '/api/notifications/:id/restore', {
    params: { id: 'notif-restorable' }
  });
  assert.equal(unauthRestore.status, 403);

  // 3. Restore reversibly restores record + records manual_restore while keeping manual_archive history
  const restoreResp = await invoke('POST', '/api/notifications/:id/restore', {
    params: { id: 'notif-restorable' },
    headers: { 'x-admin-token': 'adm' },
    body: { reason: 'ADMIN_REOPENED_FOR_REFERENCE' }
  });
  assert.equal(restoreResp.status, 200);
  assert.equal(restoreResp.body.restored, true);
  const restoredDoc = Notification.getById('notif-restorable');
  assert.equal(restoredDoc.isArchived, false);
  assert.equal(restoredDoc.restoredBy, 'qa-admin');
  assert.ok(restoredDoc.restoredAt);
  assert.ok(restoredDoc.revisionHistory.some((r) => r.changeType === 'manual_archive'));
  assert.ok(restoredDoc.revisionHistory.some((r) => r.changeType === 'manual_restore'));

  // 4. Fail-closed restore guards: quarantined, rejected, and non-archived records blocked with 400
  const quarRestore = await invoke('POST', '/api/notifications/:id/restore', {
    params: { id: 'notif-quarantined-no-restore' },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(quarRestore.status, 400);
  assert.equal(quarRestore.body.error, 'QUARANTINED_RECORD_CANNOT_BE_RESTORED');

  const rejRestore = await invoke('POST', '/api/notifications/:id/restore', {
    params: { id: 'notif-rejected-no-restore' },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(rejRestore.status, 400);
  assert.equal(rejRestore.body.error, 'REJECTED_RECORD_CANNOT_BE_RESTORED');

  const notArchRestore = await invoke('POST', '/api/notifications/:id/restore', {
    params: { id: 'notif-active-not-archived' },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(notArchRestore.status, 400);
  assert.equal(notArchRestore.body.error, 'RECORD_NOT_ARCHIVED');

  // 5. Public API MUST reject status=pending_approval with 403 while Admin receives pending items
  const pubPend = await invoke('GET', '/api/notifications', { query: { status: 'pending_approval' } });
  assert.equal(pubPend.status, 403);

  const admPend = await invoke('GET', '/api/notifications', {
    query: { status: 'pending_approval' },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(admPend.status, 200);
  assert.deepEqual(admPend.body.map((n) => n.id), ['notif-pending-admin-only']);

  // 6. All 8 Admin filter controls & Restore UI button wired in NotificationTables.jsx
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/NotificationTables.jsx'), 'utf8');
  for (const tid of [
    'lifecycle-view-open',
    'lifecycle-view-upcoming-exams',
    'lifecycle-view-closed-applications',
    'lifecycle-view-completed-exams',
    'lifecycle-view-results-awaited',
    'lifecycle-view-results-published',
    'lifecycle-view-closed-archived',
    'lifecycle-view-pending-approval',
    'admin-archive-btn',
    'admin-restore-btn'
  ]) {
    assert.ok(tablesSrc.includes(tid), `NotificationTables.jsx must include '${tid}'`);
  }
});

// ============================================================================
// STEP 2.144 REGRESSION TESTS (H-2143-1, H-2143-2, M-2143-1..3, L-2143-1..2)
// ============================================================================

test('Step 2.144 (H-2143-1) — manualOverrideLock and unverified-doc proposals preserve updateCategory, deadline extensions, summaries, official evidence, revision history, and resultHistory', async () => {
  const today = getKolkataToday(new Date('2026-12-11T09:00:00Z'));
  const lockedParent = {
    id: 'AKSEV-QA-2144-LOCKED-PARENT',
    service: 'TNPSC Combined Civil Services Group 4 Recruitment 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    notificationNo: 'Advt. 04/2026',
    posts: '500 Posts',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '20-11-2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026.pdf',
    applyLink: 'https://apply.tnpscexams.in/g4-2026',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    manualOverrideLock: true,
    revisionCount: 2,
    revisionHistory: [{ revisionNo: 1, changeType: 'manual_approve' }],
    resultHistory: []
  };
  lockedParent.identityFingerprint = buildIdentityFingerprint(lockedParent);
  lockedParent.contentHash = computeContentHash(lockedParent);

  // 1. Official result on manualOverrideLock=true parent preserves full metadata & queues for Admin review
  const resEval = evaluateCorrigendumUpdate({
    existing: lockedParent,
    candidate: {
      ...lockedParent,
      service: 'TNPSC Combined Civil Services Group 4 Recruitment 2026 - Written Exam Result Published',
      noticeType: 'result_key',
      resultDate: '05-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_result.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_result.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_result.pdf'
    },
    docVerification: { docState: 'structurally_verified', reason: 'PDF_OK' },
    today,
    env: { AUTO_PUBLISH_ENABLED: 'true', AUTO_PUBLISH_RESULTS: 'true' }
  });
  assert.equal(resEval.decision, 'pending_corrigendum_review');
  assert.equal(resEval.reason, 'MANUAL_OVERRIDE_LOCKED');
  assert.equal(resEval.updateCategory, 'result_announcement');
  assert.equal(resEval.proposedFields.lifecycleStatus, 'RESULT_PUBLISHED');
  assert.ok(resEval.corrigendumSummary.includes('Official result announcement detected'));
  assert.equal(resEval.updateEvidence.officialSourceUrl, 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_result.pdf');
  assert.equal(resEval.revisionEntry.changeType, 'result_announced');

  // 2. Deadline extension on manualOverrideLock=true parent preserves extendedClosingDate & originalClosingDate
  const extEval = evaluateCorrigendumUpdate({
    existing: lockedParent,
    candidate: {
      ...lockedParent,
      closingDate: '31-12-2026',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_ext.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_ext.pdf'
    },
    docVerification: { docState: 'structurally_verified', reason: 'PDF_OK' },
    today,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(extEval.decision, 'pending_corrigendum_review');
  assert.equal(extEval.reason, 'MANUAL_OVERRIDE_LOCKED');
  assert.equal(extEval.updateCategory, 'deadline_extension');
  assert.equal(extEval.isDateExtended, true);
  assert.equal(extEval.proposedFields.extendedClosingDate, '31-12-2026');
  assert.equal(extEval.proposedFields.originalClosingDate, '31-08-2026');
  assert.ok(extEval.updateEvidence);
  assert.ok(extEval.revisionEntry);

  // 3. Vacancy update on manualOverrideLock=true parent AND unverified-doc candidate both preserve vacancy_update metadata
  const vacEval = evaluateCorrigendumUpdate({
    existing: lockedParent,
    candidate: {
      ...lockedParent,
      posts: '1450 Posts',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_vac.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_vac.pdf'
    },
    docVerification: { docState: 'unavailable', reason: 'TIMEOUT' },
    today,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(vacEval.decision, 'pending_corrigendum_review');
  assert.equal(vacEval.updateCategory, 'vacancy_update');
  assert.equal(vacEval.updateEvidence.previousValues.posts, '500 Posts');
  assert.equal(vacEval.updateEvidence.newValues.posts, '1450 Posts');
  assert.ok(vacEval.corrigendumSummary.includes('Vacancies updated: 500 Posts -> 1450 Posts'));
  assert.equal(vacEval.revisionEntry.changeType, 'vacancy_updated');

  // Unverified doc on unlocked parent ALSO preserves updateCategory/evidence/summary
  const unvDocEval = evaluateCorrigendumUpdate({
    existing: { ...lockedParent, manualOverrideLock: false },
    candidate: {
      ...lockedParent,
      posts: '1450 Posts',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_vac.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_vac.pdf'
    },
    docVerification: { docState: 'unavailable', reason: 'TIMEOUT' },
    today,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(unvDocEval.decision, 'pending_corrigendum_review');
  assert.equal(unvDocEval.reason, 'CORRIGENDUM_DOC_UNAVAILABLE');
  assert.equal(unvDocEval.updateCategory, 'vacancy_update');
  assert.ok(unvDocEval.updateEvidence);
  assert.ok(unvDocEval.corrigendumSummary);
  assert.ok(unvDocEval.revisionEntry);

  // 4. End-to-end ingestion -> pending -> Admin approval for answer key (without answerKeyDate) on manualOverrideLock=true parent populates resultHistory
  const Notification = createInMemoryCollection([lockedParent], 'id');
  const ingestSummary = await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    verifyDocumentFn: async () => ({ docState: 'structurally_verified', reason: 'PDF_OK' }),
    scraperOverrides: {
      tnpsc: async () => ({
        success: true,
        items: [{
          service: 'TNPSC Combined Civil Services Group 4 Recruitment Tentative Answer Key 2026',
          organization: 'TNPSC',
          category: 'tnpsc',
          sourceKey: 'tnpsc',
          notificationNo: 'Advt. 04/2026',
          openingDate: '01-08-2026',
          closingDate: '31-08-2026',
          examDate: '20-11-2026',
          answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_ak.pdf',
          detailsLink: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_ak.pdf',
          officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_ak.pdf'
        }]
      })
    },
    env: { AUTO_PUBLISH_ENABLED: 'true', AUTO_PUBLISH_RESULTS: 'true' },
    now: new Date('2026-12-11T09:00:00Z')
  });
  assert.equal(ingestSummary.autoPublishedCount, 0);
  const queuedAk = Notification._rows.find((r) => r.parentNotificationId === lockedParent.id);
  assert.ok(queuedAk);
  assert.equal(queuedAk.updateCategory, 'answer_key');
  assert.ok(queuedAk.updateEvidence?.officialSourceUrl);
  assert.equal(Notification.getById(lockedParent.id).answerKeyUrl, undefined, 'Parent must remain unmodified before Admin approval');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  const approveAk = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: queuedAk.id },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(approveAk.status, 200);
  const updatedParent = Notification.getById(lockedParent.id);
  assert.equal(updatedParent.answerKeyUrl, 'https://www.tnpsc.gov.in/Document/english/advt_04_2026_ak.pdf');
  assert.equal(updatedParent.resultHistory.length, 1);
  assert.equal(updatedParent.resultHistory[0].type, 'answer_key');
});

test('Step 2.144 (H-2143-2) — Archive and Restore enforce strict published allowlists, open-app protection (incl. unverified), idempotency, concurrency guards, CANCELLED preservation, and fresh preArchiveState', async () => {
  const Notification = createInMemoryCollection([
    { id: 'quar-arch', service: 'Quarantined', ingestionStatus: 'quarantined', quarantineReason: 'BAD_URL', revisionCount: 1 },
    { id: 'rej-arch', service: 'Rejected', ingestionStatus: 'rejected', revisionCount: 1 },
    { id: 'pend-arch', service: 'Pending', ingestionStatus: 'pending_review', isArchived: true, revisionCount: 1 },
    { id: 'upd-arch', service: 'Update Pending', ingestionStatus: 'update_review_pending', isArchived: true, revisionCount: 1 },
    { id: 'draft-arch', service: 'Draft', ingestionStatus: 'draft', isArchived: true, revisionCount: 1 },
    { id: 'merg-arch', service: 'Merging', ingestionStatus: 'merging_corrigendum', isArchived: true, revisionCount: 1 },
    { id: 'merged-arch', service: 'Merged', ingestionStatus: 'merged_corrigendum', isArchived: true, revisionCount: 1 },
    {
      id: 'open-unverified',
      service: 'Open Unverified App',
      openingDate: '01-12-2026',
      closingDate: FUTURE_CLOSING_DATE,
      ingestionStatus: 'published',
      status: 'active',
      isVerified: false,
      sourceIntegrityVerified: false,
      revisionCount: 1,
      revisionHistory: []
    },
    {
      id: 'canc-no-pre',
      service: 'Cancelled No PreArchiveState',
      openingDate: '01-10-2026',
      closingDate: '15-11-2026',
      status: 'cancelled',
      lifecycleStatus: 'CANCELLED',
      isArchived: true,
      ingestionStatus: 'published',
      isVerified: true,
      revisionCount: 1,
      revisionHistory: []
    },
    {
      id: 'cycle-2x',
      service: 'Two Archive Restore Cycles',
      openingDate: '01-10-2026',
      closingDate: '15-11-2026',
      examDate: '20-01-2027',
      status: 'active',
      lifecycleStatus: 'EXAM_SCHEDULED',
      ingestionStatus: 'published',
      isVerified: true,
      revisionCount: 1,
      revisionHistory: []
    },
    {
      id: 'auto-closed-restore',
      service: 'Auto Closed Record',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      examDate: 'To Be Announced',
      status: 'closed',
      lifecycleStatus: 'APPLICATION_CLOSED',
      isArchived: true,
      preArchiveState: { status: 'active', lifecycleStatus: 'APPLICATION_OPEN', isExpired: false },
      ingestionStatus: 'published',
      isVerified: true,
      revisionCount: 1,
      revisionHistory: []
    }
  ], 'id');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  const h = { 'x-admin-token': 'adm' };

  // 1. Archive strict allowlist blocks ALL non-published records
  assert.equal((await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'quar-arch' }, headers: h })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'rej-arch' }, headers: h })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'pend-arch' }, headers: h })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'upd-arch' }, headers: h })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'draft-arch' }, headers: h })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'merg-arch' }, headers: h })).status, 409);
  assert.equal((await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'merged-arch' }, headers: h })).status, 400);

  // 2. Unverified open application blocked without forceArchive, allowed with forceArchive: true
  const blockUnvOpen = await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'open-unverified' }, headers: h });
  assert.equal(blockUnvOpen.status, 400);
  assert.equal(blockUnvOpen.body.error, 'ARCHIVE_BLOCKED_ACTIVE_APPLICATION');
  assert.equal(Notification.getById('open-unverified').isArchived, undefined);

  const forceUnvOpen = await invoke('POST', '/api/notifications/:id/archive', {
    params: { id: 'open-unverified' },
    headers: h,
    body: { forceArchive: true, reason: 'ADMIN_FORCE' }
  });
  assert.equal(forceUnvOpen.status, 200);
  assert.equal(Notification.getById('open-unverified').isArchived, true);
  assert.equal(Notification.getById('open-unverified').revisionHistory.length, 1);

  // 3. Duplicate archive is idempotent and appends ZERO duplicate manual_archive entries
  const dupArch = await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'open-unverified' }, headers: h });
  assert.equal(dupArch.status, 200);
  assert.equal(dupArch.body.alreadyArchived, true);
  assert.equal(Notification.getById('open-unverified').revisionHistory.length, 1);

  // 4. Restore strict allowlist blocks quarantined, rejected, pending, update_pending, draft, merging, merged
  assert.equal((await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'quar-arch' }, headers: h })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'rej-arch' }, headers: h })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'pend-arch' }, headers: h })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'upd-arch' }, headers: h })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'draft-arch' }, headers: h })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'merg-arch' }, headers: h })).status, 409);
  assert.equal((await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'merged-arch' }, headers: h })).status, 400);

  // 5. Restore on CANCELLED notification preserves CANCELLED state (never resurrects as active!)
  const restoreCanc = await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'canc-no-pre' }, headers: h });
  assert.equal(restoreCanc.status, 200);
  const restoredCanc = Notification.getById('canc-no-pre');
  assert.equal(restoredCanc.status, 'cancelled');
  assert.equal(restoredCanc.lifecycleStatus, 'CANCELLED');
  assert.equal(restoredCanc.examLifecycleStatus, 'EXAM_CANCELLED');
  assert.equal(restoredCanc.isArchived, false);

  // 6. Two archive/restore cycles clear preArchiveState cleanly so 2nd archive captures fresh state
  assert.equal((await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'cycle-2x' }, headers: h })).status, 200);
  assert.equal(Notification.getById('cycle-2x').preArchiveState.lifecycleStatus, 'EXAM_SCHEDULED');
  assert.equal((await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'cycle-2x' }, headers: h })).status, 200);
  assert.equal(Notification.getById('cycle-2x').preArchiveState, null);
  // Progress record to RESULT_PUBLISHED then archive again -> preArchiveState MUST capture RESULT_PUBLISHED
  Notification.getById('cycle-2x').lifecycleStatus = 'RESULT_PUBLISHED';
  Notification.getById('cycle-2x').resultPublished = true;
  Notification.getById('cycle-2x').resultVerified = true;
  Notification.getById('cycle-2x').resultUrl = 'https://www.tnpsc.gov.in/Document/english/c2x_res.pdf';
  assert.equal((await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'cycle-2x' }, headers: h })).status, 200);
  assert.equal(Notification.getById('cycle-2x').preArchiveState.lifecycleStatus, 'RESULT_PUBLISHED');

  // 7. Restoring auto-closed APPLICATION_CLOSED record removes it from status=archived & blocks repeated restore
  const restClosed1 = await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'auto-closed-restore' }, headers: h });
  assert.equal(restClosed1.status, 200);
  assert.equal(Notification.getById('auto-closed-restore').isArchived, false);
  const archView = await invoke('GET', '/api/notifications', { query: { status: 'archived', includeExpired: 'true', adminView: 'true' }, headers: h });
  assert.ok(!archView.body.some((n) => n.id === 'auto-closed-restore'), 'Restored closed record must leave archived filter');
  const restClosed2 = await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'auto-closed-restore' }, headers: h });
  assert.equal(restClosed2.status, 400);
  assert.equal(restClosed2.body.error, 'RECORD_NOT_ARCHIVED');

  // 8. Concurrent archive conflict (revisionCount mismatch) fails closed with 409
  const origFau = Notification.findOneAndUpdate;
  Notification.findOneAndUpdate = async () => null;
  Notification.getById('cycle-2x').isArchived = false;
  const raceArch = await invoke('POST', '/api/notifications/:id/archive', { params: { id: 'cycle-2x' }, headers: h });
  assert.equal(raceArch.status, 409);
  assert.equal(raceArch.body.error, 'CONCURRENT_ARCHIVE_CONFLICT');
  Notification.getById('cycle-2x').isArchived = true;
  const raceRest = await invoke('POST', '/api/notifications/:id/restore', { params: { id: 'cycle-2x' }, headers: h });
  assert.equal(raceRest.status, 409);
  assert.equal(raceRest.body.error, 'CONCURRENT_RESTORE_CONFLICT');
  Notification.findOneAndUpdate = origFau;
});

test('Step 2.144 (M-2143-1) — Closes permanent-delete bypasses on reject?purge=true, spoofed AKSEV-QA- titles, scraper QA IDs, merging/merged corrigenda, and legacy deleteNotificationMongo helper', async () => {
  const Notification = createInMemoryCollection([
    { id: 'real-pub-purge', service: 'Real Published Notification', ingestionStatus: 'published', status: 'active' },
    { id: 'real-spoof-title', service: 'AKSEV-QA-2144-SPOOFED-SCRAPED-TITLE', ingestionStatus: 'published', status: 'active' },
    { id: 'AKSEV-QA-2144-SCRAPER', service: 'Scraped QA ID', ingestionSource: 'scraper_tnpsc', ingestionStatus: 'pending_review' },
    { id: 'AKSEV-QA-2144-LEGIT', service: 'Legit Admin QA Record', ingestionSource: 'manual_admin', ingestionStatus: 'pending_review' },
    { id: 'active-merg-del', service: 'Active Merging', ingestionStatus: 'merging_corrigendum', mergingClaimedAt: new Date() },
    { id: 'already-merged-del', service: 'Already Merged', ingestionStatus: 'merged_corrigendum', corrigendumResolved: true }
  ], 'id');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  const h = { 'x-admin-token': 'adm' };
  const hConfirm = { 'x-admin-token': 'adm', 'x-confirm-permanent-delete': 'true' };

  // 1. reject?purge=true on real published record WITHOUT explicit confirmation MUST fail closed 400
  const unconfirmedPurge = await invoke('POST', '/api/notifications/:id/reject', {
    params: { id: 'real-pub-purge' },
    query: { purge: 'true' },
    headers: h
  });
  assert.equal(unconfirmedPurge.status, 400);
  assert.equal(unconfirmedPurge.body.error, 'EXPLICIT_DELETE_APPROVAL_REQUIRED');
  assert.ok(Notification.getById('real-pub-purge'), 'Record must remain intact when purge lacks explicit approval');

  // With explicit approval, purge succeeds cleanly
  const confirmedPurge = await invoke('POST', '/api/notifications/:id/reject', {
    params: { id: 'real-pub-purge' },
    query: { purge: 'true' },
    headers: hConfirm
  });
  assert.equal(confirmedPurge.status, 200);
  assert.equal(confirmedPurge.body.purged, true);
  assert.equal(Notification.getById('real-pub-purge'), null);

  // 2. Spoofed AKSEV-QA- title on non-QA ID MUST NOT bypass permanent-delete guard
  const spoofDel = await invoke('DELETE', '/api/notifications/:id', { params: { id: 'real-spoof-title' }, headers: h });
  assert.equal(spoofDel.status, 400);
  assert.equal(spoofDel.body.error, 'EXPLICIT_DELETE_APPROVAL_REQUIRED');
  assert.ok(Notification.getById('real-spoof-title'));

  // 3. Scraper-ingested record with QA-shaped ID MUST NOT be exempted from permanent-delete guard
  const scraperQaDel = await invoke('DELETE', '/api/notifications/:id', { params: { id: 'AKSEV-QA-2144-SCRAPER' }, headers: h });
  assert.equal(scraperQaDel.status, 400);
  assert.equal(scraperQaDel.body.error, 'EXPLICIT_DELETE_APPROVAL_REQUIRED');
  assert.ok(Notification.getById('AKSEV-QA-2144-SCRAPER'));

  // 4. DELETE on merging_corrigendum and merged_corrigendum MUST be blocked EVEN with x-confirm-permanent-delete: true
  const delMerging = await invoke('DELETE', '/api/notifications/:id', { params: { id: 'active-merg-del' }, headers: hConfirm });
  assert.equal(delMerging.status, 409);
  assert.equal(delMerging.body.error, 'CONCURRENT_CORRIGENDUM_APPROVAL');
  assert.ok(Notification.getById('active-merg-del'));

  const delMerged = await invoke('DELETE', '/api/notifications/:id', { params: { id: 'already-merged-del' }, headers: hConfirm });
  assert.equal(delMerged.status, 400);
  assert.equal(delMerged.body.error, 'CORRIGENDUM_ALREADY_MERGED');
  assert.ok(Notification.getById('already-merged-del'));

  // 5. Legitimate trusted QA record (non-scraper) deletes cleanly for QA cleanup
  const legitQaDel = await invoke('DELETE', '/api/notifications/:id', { params: { id: 'AKSEV-QA-2144-LEGIT' }, headers: h });
  assert.equal(legitQaDel.status, 200);
  assert.equal(Notification.getById('AKSEV-QA-2144-LEGIT'), null);

  // 6. Legacy deleteNotificationMongo helper fails closed (no confirmation header unless caller explicitly opts in)
  const capturedCalls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    capturedCalls.push({ url, headers: init.headers || {} });
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ success: true })
    };
  };
  try {
    await deleteNotificationMongo('real-record-1');
    await deleteNotificationMongo('real-record-1', { confirmPermanentDelete: true });
  } finally {
    globalThis.fetch = origFetch;
  }
  assert.equal(capturedCalls.length, 2);
  assert.equal(capturedCalls[0].headers['x-confirm-permanent-delete'], undefined, 'Legacy delete helper must NOT auto-confirm permanent deletion');
  assert.equal(capturedCalls[1].headers['x-confirm-permanent-delete'], 'true', 'Explicit opt-in attaches confirmation header');
});

test('Step 2.144 (M-2143-2) — filterNotificationsForView preserves selected empty Admin lifecycle filters and hides all archived records from default listing', () => {
  const today = getKolkataToday(new Date('2026-12-11T09:00:00Z'));
  const enrichedItems = [
    {
      id: 'item-open-unverified',
      category: 'tnpsc',
      service: 'Unverified Open App',
      openingDate: '01-12-2026',
      closingDate: '31-12-2026',
      examDate: '20-02-2027',
      ingestionStatus: 'published',
      isVerified: false,
      sourceIntegrityVerified: false
    },
    {
      id: 'item-upcoming',
      category: 'ssc',
      service: 'SSC Upcoming Exam',
      openingDate: '01-10-2026',
      closingDate: '15-11-2026',
      examDate: '18-01-2027',
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'item-archived-result',
      category: 'tnpsc',
      service: 'Archived Result Published Notice',
      openingDate: '01-07-2026',
      closingDate: '31-07-2026',
      examDate: '15-10-2026',
      resultDate: '01-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/arch_res.pdf',
      resultPublished: true,
      resultVerified: true,
      isArchived: true,
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'item-archived-sched',
      category: 'railway',
      service: 'Manually Archived Exam Scheduled',
      openingDate: '01-10-2026',
      closingDate: '15-11-2026',
      examDate: '25-01-2027',
      isArchived: true,
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'item-restored-closed',
      category: 'psu',
      service: 'Restored Closed Application',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      examDate: 'To Be Announced',
      isArchived: false,
      ingestionStatus: 'published',
      isVerified: true
    }
  ].map((n) => enrichNotificationWithDateStatus(n, today));

  // 1. Default 'all' listing hides ALL explicitly archived records (even when autoHideExpired=false AND autoHideExpired=true)
  const defaultFalse = filterNotificationsForView(enrichedItems, { statusFilter: 'all', autoHideExpired: false });
  assert.ok(!defaultFalse.some((n) => n.id === 'item-archived-result'), 'Manually archived RESULT_PUBLISHED must be hidden from default listing');
  assert.ok(!defaultFalse.some((n) => n.id === 'item-archived-sched'), 'Manually archived EXAM_SCHEDULED must be hidden from default listing');
  assert.ok(defaultFalse.some((n) => n.id === 'item-upcoming'));

  const defaultTrue = filterNotificationsForView(enrichedItems, { statusFilter: 'all', autoHideExpired: true });
  assert.ok(!defaultTrue.some((n) => n.isArchived === true));
  assert.ok(!defaultTrue.some((n) => n.id === 'item-restored-closed'), 'Closed app hidden on default all view when autoHideExpired=true');

  // 2. Empty selected Admin lifecycle filters MUST stay empty (NEVER fall back to showing all published records!)
  for (const emptyFilter of ['active_app', 'results_awaited', 'postponed']) {
    const resTrue = filterNotificationsForView(enrichedItems, { statusFilter: emptyFilter, autoHideExpired: true });
    const resFalse = filterNotificationsForView(enrichedItems, { statusFilter: emptyFilter, autoHideExpired: false });
    assert.deepEqual(resTrue, [], `Empty filter '${emptyFilter}' with autoHideExpired=true must return []`);
    assert.deepEqual(resFalse, [], `Empty filter '${emptyFilter}' with autoHideExpired=false must return []`);
  }

  // 3. Archived filter shows explicitly archived records and excludes explicitly restored (isArchived: false) closed records
  const archivedView = filterNotificationsForView(enrichedItems, { statusFilter: 'archived', autoHideExpired: true });
  assert.deepEqual(archivedView.map((n) => n.id).sort(), ['item-archived-result', 'item-archived-sched']);

  // 4. Even when every item in a category is archived, default 'all' fallback must NOT resurrect archived items
  const onlyArchivedCat = filterNotificationsForView(enrichedItems, { activeCategory: 'railway', statusFilter: 'all', autoHideExpired: true });
  assert.deepEqual(onlyArchivedCat, []);
});

test('Step 2.144 (M-2143-3) — Enforces HTTPS-only verified result URLs across validation, corrigendum, API routes, NotificationCard.jsx, and NotificationTables.jsx', async () => {
  const today = getKolkataToday(new Date('2026-12-11T09:00:00Z'));

  // 1. Validation layer rejects cleartext http:// resultUrl (even if resultPublished/resultVerified flags are true)
  const httpResult = calculateResultStatus({
    examDate: '10-11-2026',
    resultDate: '01-12-2026',
    resultUrl: 'http://www.tnpsc.gov.in/Document/english/res.pdf',
    resultPublished: true,
    resultVerified: true,
    isVerified: true,
    ingestionStatus: 'published'
  }, today);
  assert.equal(httpResult.isPublished, false);
  assert.equal(httpResult.resultLink, '');
  assert.equal(httpResult.isInvalidUrl, true);

  const enrichedHttp = enrichNotificationWithDateStatus({
    id: 'http-res-card',
    service: 'TNPSC HTTP Result Attempt',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '10-11-2026',
    resultDate: '01-12-2026',
    resultUrl: 'http://www.tnpsc.gov.in/Document/english/res.pdf',
    resultPublished: true,
    resultVerified: true,
    isVerified: true,
    ingestionStatus: 'published'
  }, today);
  assert.equal(enrichedHttp.isResultPublished, false);
  assert.equal(enrichedHttp.verifiedResultUrl, '');
  assert.equal(enrichedHttp.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED);

  // Valid HTTPS resultUrl passes cleanly
  const httpsResult = calculateResultStatus({
    examDate: '10-11-2026',
    resultDate: '01-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/res.pdf',
    resultPublished: true,
    resultVerified: true,
    isVerified: true,
    ingestionStatus: 'published'
  }, today);
  assert.equal(httpsResult.isPublished, true);
  assert.equal(httpsResult.resultLink, 'https://www.tnpsc.gov.in/Document/english/res.pdf');

  // 2. Corrigendum evaluator quarantines http:// resultUrl
  const httpCorr = evaluateCorrigendumUpdate({
    existing: {
      id: 'p-https',
      service: 'TNPSC Group 2 Exam 2026',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '10-11-2026',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
      ingestionStatus: 'published'
    },
    candidate: {
      service: 'TNPSC Group 2 Exam 2026 Result Published',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      resultDate: '01-12-2026',
      resultUrl: 'http://www.tnpsc.gov.in/Document/english/g2_res.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/g2.pdf'
    },
    docVerification: { docState: 'structurally_verified' },
    today,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(httpCorr.decision, 'quarantined_corrigendum');
  assert.equal(httpCorr.reason, 'RESULT_URL_NON_HTTPS_URL');

  // 3. Backend create & approve reject http:// resultUrl
  const Notification = createInMemoryCollection([
    {
      id: 'pend-http-res',
      service: 'Pending HTTP Result',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '10-11-2026',
      resultDate: '01-12-2026',
      resultUrl: 'http://www.tnpsc.gov.in/Document/english/g2_res.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
      lifecycleStatus: 'RESULT_PUBLISHED',
      ingestionStatus: 'pending_review'
    }
  ], 'id');
  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: () => ({ isAdmin: true, actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  const createHttp = await invoke('POST', '/api/notifications', {
    body: {
      id: 'new-http-res',
      service: 'New HTTP Result',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '10-11-2026',
      resultDate: '01-12-2026',
      resultUrl: 'http://www.tnpsc.gov.in/Document/english/g2_res.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
      ingestionStatus: 'pending_review'
    }
  });
  assert.equal(createHttp.status, 400);
  const approveHttp = await invoke('POST', '/api/notifications/:id/approve', { params: { id: 'pend-http-res' } });
  assert.equal(approveHttp.status, 400);

  // 4. Rendering layer guards in NotificationCard.jsx and NotificationTables.jsx enforce isSafeHttpsUrl on result links
  const cardSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/NotificationCard.jsx'), 'utf8');
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/NotificationTables.jsx'), 'utf8');
  assert.ok(cardSrc.includes('isSafeHttpsUrl(enriched.verifiedResultUrl)'));
  assert.ok(tablesSrc.includes('isSafeHttpsUrl(resSt.resultLink)'));
  assert.ok(tablesSrc.includes('isSafeHttpsUrl(cand.resultUrl || cand.verifiedResultLink)'));
});

test('Step 2.144 (L-2143-1) — Validates answerKeyDate calendar correctness and chronology on create, edit, proposal, approval, and form validation', async () => {
  const today = getKolkataToday(new Date('2026-12-11T09:00:00Z'));

  // 1. Form helper rejects invalid calendar, future, and before-exam answerKeyDate; accepts valid post-exam answerKeyDate
  assert.equal(validateNotificationDateForm('01-08-2026', '31-08-2026', '20-11-2026', { answerKeyDate: '31-02-2026' }).isValid, false);
  assert.equal(validateNotificationDateForm('01-08-2026', '31-08-2026', '20-11-2026', { answerKeyDate: '10-11-2026' }).isValid, false);
  assert.equal(validateNotificationDateForm('01-08-2026', '31-08-2026', '20-11-2026', { answerKeyDate: '25-12-2099' }).isValid, false);
  assert.equal(validateNotificationDateForm('01-08-2026', '31-08-2026', '20-11-2026', { answerKeyDate: '25-11-2026' }).isValid, true);

  // 2. Corrigendum proposal quarantines invalid calendar, future, and before-exam answerKeyDate
  const baseParent = {
    id: 'ak-parent-1',
    service: 'TNPSC Group 2 Exam 2026',
    organization: 'TNPSC',
    sourceKey: 'tnpsc',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '20-11-2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
    ingestionStatus: 'published'
  };
  assert.equal(
    evaluateCorrigendumUpdate({
      existing: baseParent,
      candidate: { ...baseParent, answerKeyDate: '31-02-2026', answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/ak.pdf' },
      docVerification: { docState: 'structurally_verified' },
      today
    }).reason,
    'CORRIGENDUM_INVALID_CALENDAR_DATE'
  );
  assert.equal(
    evaluateCorrigendumUpdate({
      existing: baseParent,
      candidate: { ...baseParent, answerKeyDate: '15-11-2026', answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/ak.pdf' },
      docVerification: { docState: 'structurally_verified' },
      today
    }).reason,
    'CORRIGENDUM_ANSWER_KEY_BEFORE_EXAM'
  );
  assert.equal(
    evaluateCorrigendumUpdate({
      existing: baseParent,
      candidate: { ...baseParent, answerKeyDate: '25-12-2026', answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/ak.pdf' },
      docVerification: { docState: 'structurally_verified' },
      today
    }).reason,
    'CORRIGENDUM_FUTURE_ANSWER_KEY_DATE'
  );

  // 3. Routes: create, edit, and approve reject bad answerKeyDate and accept valid answerKeyDate
  const Notification = createInMemoryCollection([
    {
      id: 'ak-edit-target',
      service: 'TNPSC Edit Answer Key',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '20-11-2026',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
      ingestionStatus: 'pending_review',
      revisionCount: 1
    },
    {
      id: 'ak-approve-bad',
      service: 'TNPSC Approve Bad Answer Key',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '20-11-2026',
      answerKeyDate: '31-02-2026',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
      ingestionStatus: 'pending_review',
      revisionCount: 1
    },
    {
      id: 'ak-approve-before-exam',
      service: 'TNPSC Approve Early Answer Key',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '20-11-2026',
      answerKeyDate: '10-11-2026',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
      ingestionStatus: 'pending_review',
      revisionCount: 1
    }
  ], 'id');
  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: () => ({ isAdmin: true, actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  // Create with invalid calendar answerKeyDate -> 400
  const badCreate = await invoke('POST', '/api/notifications', {
    body: {
      id: 'ak-create-bad',
      service: 'Bad Create AK',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '20-11-2026',
      answerKeyDate: '31-02-2026',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/g2.pdf',
      ingestionStatus: 'pending_review'
    }
  });
  assert.equal(badCreate.status, 400);

  // Edit with invalid calendar / before-exam / future answerKeyDate -> 400
  assert.equal((await invoke('POST', '/api/notifications', {
    body: { id: 'ak-edit-target', service: 'TNPSC Edit Answer Key', organization: 'TNPSC', answerKeyDate: '31-02-2026' }
  })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications', {
    body: { id: 'ak-edit-target', service: 'TNPSC Edit Answer Key', organization: 'TNPSC', answerKeyDate: '10-11-2026' }
  })).status, 400);
  assert.equal((await invoke('POST', '/api/notifications', {
    body: { id: 'ak-edit-target', service: 'TNPSC Edit Answer Key', organization: 'TNPSC', answerKeyDate: '25-12-2099' }
  })).status, 400);

  // Edit with valid post-exam answerKeyDate -> 200, then approve -> 200
  const okEdit = await invoke('POST', '/api/notifications', {
    body: { id: 'ak-edit-target', service: 'TNPSC Edit Answer Key', organization: 'TNPSC', answerKeyDate: '25-11-2026' }
  });
  assert.equal(okEdit.status, 200);
  assert.equal((await invoke('POST', '/api/notifications/:id/approve', { params: { id: 'ak-edit-target' } })).status, 200);

  // Approve with bad or before-exam answerKeyDate -> 400
  const badApprove1 = await invoke('POST', '/api/notifications/:id/approve', { params: { id: 'ak-approve-bad' } });
  assert.equal(badApprove1.status, 400);
  assert.equal(badApprove1.body.error, 'APPROVAL_BLOCKED_INVALID_DATES');
  const badApprove2 = await invoke('POST', '/api/notifications/:id/approve', { params: { id: 'ak-approve-before-exam' } });
  assert.equal(badApprove2.status, 400);
  assert.ok(badApprove2.body.reasons.includes('DATE_CONFLICT:ANSWER_KEY_BEFORE_EXAM'));
});

test('Step 2.144 (L-2143-2) — Undated interview descriptions do not keep expired applications Active, while verified future interview dates remain Active', async () => {
  const today = getKolkataToday(new Date('2026-12-11T09:00:00Z'));

  // 1. Undated interview descriptions are NOT future stages
  for (const undated of ['Interview based on GATE Score', 'Walk-in Interview', 'Direct Interview', 'Interview based on GATE 2026 Score']) {
    assert.equal(hasFutureMonthOrPendingStage(undated, today), false, `'${undated}' must not be treated as a verified future date`);
    assert.equal(calculateInterviewStatus(undated, today).isUpcoming, false);
  }

  const ongcClosed = {
    id: 'psu-ongc-gt-2026',
    service: 'ONGC Graduate Trainee Recruitment through GATE 2026',
    organization: 'ONGC',
    openingDate: '01/10/2026',
    closingDate: '15/11/2026',
    examDate: 'Interview based on GATE Score',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
      sourceIntegrityVerified: true
  };
  assert.equal(isNotificationActive(ongcClosed, today), false);
  const enrichedOngc = enrichNotificationWithDateStatus(ongcClosed, today);
  assert.equal(enrichedOngc.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED);
  assert.equal(enrichedOngc.isNotificationActive, false);

  // 2. Verified future interview date / future month-year remains Active
  const scheduledInterview = {
    id: 'psu-interview-future-2026',
    service: 'PSU Specialist Officer Walk-in Interview 2026',
    organization: 'BHEL',
    openingDate: '01/10/2026',
    closingDate: '15/11/2026',
    examDate: 'Walk-in Interview on 28/12/2026',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
      sourceIntegrityVerified: true
  };
  assert.equal(calculateInterviewStatus('Walk-in Interview on 28/12/2026', today).isUpcoming, true);
  assert.equal(hasFutureMonthOrPendingStage('Interview January 2027', today), true);
  assert.equal(isNotificationActive(scheduledInterview, today), true);

  // 3. Default public GET /api/notifications excludes expired undated-interview record and includes future-dated interview
  const Notification = createInMemoryCollection([ongcClosed, scheduledInterview], 'id');
  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: () => ({ isAdmin: false, actor: 'public' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  const pubResp = await invoke('GET', '/api/notifications');
  assert.equal(pubResp.status, 200);
  assert.ok(!pubResp.body.some((n) => n.id === 'psu-ongc-gt-2026'), 'Expired undated-interview notification must not stay active publicly');
  assert.ok(pubResp.body.some((n) => n.id === 'psu-interview-future-2026'), 'Verified future interview date must remain active publicly');
});

// ============================================================================
// STEP 2.146 REGRESSION TESTS (M-2145-1, M-2145-2, M-2143-4, L-2143-3, L-2145-1)
// ============================================================================

// ============================================================================
// TEST 21: M-2145-1 — Quarantine Security With manualOverrideLock=true
// ============================================================================
test('Step 2.146 M-2145-1 — manualOverrideLock=true never bypasses HTTP/untrusted URL or malformed PDF quarantine while preserving legitimate Admin-approved updates', async () => {
  const today = getKolkataToday(new Date('2026-12-11T09:00:00Z'));
  const adminApprovedParent = {
    id: 'AKSEV-QA-2146-LOCKED-PARENT',
    service: 'TNPSC Group II & IIA Combined Civil Services Recruitment 2026',
    organization: 'Tamil Nadu Public Service Commission (TNPSC)',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    notificationNo: '08/2026',
    officialNotificationNumber: '08/2026',
    posts: '2327 Posts',
    openingDate: '01-11-2026',
    closingDate: '15-12-2026',
    examDate: '14-02-2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/08_2026_Group2_notfn.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/08_2026_Group2_notfn.pdf',
    applyLink: 'https://apply.tnpscexams.in/notification/group2-2026',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    verifiedBy: 'admin-qa',
    manualOverrideLock: true,
    revisionCount: 2,
    revisionHistory: []
  };

  // 1. manualOverrideLock=true + HTTP URL -> MUST quarantine (never MANUAL_OVERRIDE_LOCKED pending_corrigendum_review)
  const httpEval = evaluateCorrigendumUpdate({
    existing: adminApprovedParent,
    candidate: {
      ...adminApprovedParent,
      closingDate: '28-12-2026',
      detailsLink: 'http://www.tnpsc.gov.in/Document/english/08_2026_corrigendum.pdf',
      officialPdfUrl: 'http://www.tnpsc.gov.in/Document/english/08_2026_corrigendum.pdf'
    },
    sourceKey: 'tnpsc',
    docVerification: { docState: 'structurally_verified', reason: 'PDF_OK' },
    today,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(httpEval.decision, 'quarantined_corrigendum', 'HTTP notice URL on manualOverrideLock parent MUST route to quarantine');
  assert.match(httpEval.reason, /NON_HTTPS_URL/);

  // 2. manualOverrideLock=true + untrusted third-party HTTPS URL (on detailsLink, officialPdfUrl, and applyLink) -> MUST quarantine
  const untrustedDetailsEval = evaluateCorrigendumUpdate({
    existing: adminApprovedParent,
    candidate: {
      ...adminApprovedParent,
      closingDate: '28-12-2026',
      detailsLink: 'https://evil-jobportal.example.com/tnpsc-group2-fake.pdf',
      officialPdfUrl: 'https://evil-jobportal.example.com/tnpsc-group2-fake.pdf'
    },
    sourceKey: 'tnpsc',
    docVerification: { docState: 'structurally_verified', reason: 'PDF_OK' },
    today,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(untrustedDetailsEval.decision, 'quarantined_corrigendum', 'Untrusted HTTPS detailsLink on manualOverrideLock parent MUST route to quarantine');
  assert.match(untrustedDetailsEval.reason, /UNTRUSTED_NOTICE_DOMAIN/);

  const untrustedApplyEval = evaluateCorrigendumUpdate({
    existing: adminApprovedParent,
    candidate: {
      ...adminApprovedParent,
      closingDate: '28-12-2026',
      applyLink: 'https://phishing-apply.example.com/submit'
    },
    sourceKey: 'tnpsc',
    docVerification: { docState: 'structurally_verified', reason: 'PDF_OK' },
    today,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(untrustedApplyEval.decision, 'quarantined_corrigendum', 'Untrusted HTTPS applyLink on manualOverrideLock parent MUST route to quarantine');
  assert.match(untrustedApplyEval.reason, /UNTRUSTED_APPLY_DOMAIN/);

  // 3. manualOverrideLock=true + malformed PDF -> MUST quarantine (never pending_corrigendum_review)
  const malformedPdfEval = evaluateCorrigendumUpdate({
    existing: adminApprovedParent,
    candidate: {
      ...adminApprovedParent,
      posts: '2600 Posts',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/08_2026_addendum_corrupt.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/08_2026_addendum_corrupt.pdf'
    },
    sourceKey: 'tnpsc',
    docVerification: { docState: 'malformed', reason: 'INVALID_PDF_MAGIC_BYTES' },
    today,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(malformedPdfEval.decision, 'quarantined_corrigendum', 'Malformed PDF on manualOverrideLock parent MUST route to quarantine');
  assert.equal(malformedPdfEval.reason, 'CORRIGENDUM_DOC_MALFORMED');

  // 4. manualOverrideLock=true + valid official HTTPS source -> pending_corrigendum_review (Admin approval mandatory)
  const legitimateEval = evaluateCorrigendumUpdate({
    existing: adminApprovedParent,
    candidate: {
      ...adminApprovedParent,
      service: 'TNPSC Group II & IIA Combined Civil Services Corrigendum 2026',
      closingDate: '30-12-2026',
      posts: '2540 Posts',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/08_2026_ext_corr.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/08_2026_ext_corr.pdf',
      sourceUrl: 'https://www.tnpsc.gov.in/Document/english/08_2026_ext_corr.pdf',
      fetchedAt: '2026-12-11T10:00:00.000Z'
    },
    sourceKey: 'tnpsc',
    docVerification: { docState: 'structurally_verified', reason: 'PDF_OK' },
    today,
    env: { AUTO_PUBLISH_ENABLED: 'true', AUTO_PUBLISH_RESULTS: 'true' } // even if true, manualOverrideLock + Admin mandatory
  });
  assert.equal(legitimateEval.decision, 'pending_corrigendum_review', 'Valid HTTPS official corrigendum on locked parent MUST enter pending Admin review');
  assert.equal(legitimateEval.reason, 'MANUAL_OVERRIDE_LOCKED');
  assert.equal(legitimateEval.updateCategory, 'deadline_extension');
  assert.equal(legitimateEval.isDateExtended, true);
  assert.equal(legitimateEval.proposedFields.extendedClosingDate, '30-12-2026');
  assert.equal(legitimateEval.proposedFields.originalClosingDate, '15-12-2026');
  assert.equal(legitimateEval.proposedFields.posts, '2540 Posts');

  // 5. End-to-end runAllIngestionJobs: untrusted corrigendum against locked Admin-approved parent quarantines proposal & leaves parent intact
  const Notification = createInMemoryCollection([adminApprovedParent], 'id');
  const summary = await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    dryRun: false,
    autoCloseExpired: false,
    skipRateLimit: true,
    verifyDocumentFn: async () => ({ docState: 'structurally_verified', reason: 'PDF_OK' }),
    scraperOverrides: {
      tnpsc: async () => ({
        success: true,
        items: [{
          service: 'TNPSC Group II & IIA Combined Civil Services Corrigendum 2026',
          organization: 'Tamil Nadu Public Service Commission (TNPSC)',
          category: 'tnpsc',
          sourceKey: 'tnpsc',
          notificationNo: '08/2026',
          openingDate: '01-11-2026',
          closingDate: '30-12-2026',
          examDate: '14-02-2027',
          detailsLink: 'https://untrusted-mirror.example.org/08_2026_corr.pdf',
          officialPdfUrl: 'https://untrusted-mirror.example.org/08_2026_corr.pdf',
          applyLink: 'https://apply.tnpscexams.in/notification/group2-2026'
        }]
      })
    },
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  assert.equal(summary.quarantinedCount, 1, 'Untrusted corrigendum against locked parent must be quarantined by ingestionManager');
  assert.equal(summary.pendingReviewCount, 0);
  assert.equal(summary.autoPublishedCount, 0);
  const parentAfter = Notification.getById(adminApprovedParent.id);
  assert.equal(parentAfter.closingDate, '15-12-2026', 'Locked parent must remain completely untouched');
  const quarProposal = Notification._rows.find((r) => r.parentNotificationId === adminApprovedParent.id);
  assert.equal(quarProposal?.ingestionStatus, 'quarantined');
});

// ============================================================================
// TEST 22: M-2145-2 — Result History & Approval Across All 5 Result-Writing Paths
// ============================================================================
test('Step 2.146 M-2145-2 — All 5 result-writing paths persist resultPublished/resultVerified/verifiedResultLink/resultHistory without duplicates or unverified overwrites', async () => {
  const existingPriorEntry = {
    type: 'answer_key',
    date: '18-11-2026',
    url: 'https://www.tnpsc.gov.in/Document/english/07_2026_tentative_ak.pdf',
    sourceUrl: 'https://www.tnpsc.gov.in/Document/english/07_2026_tentative_ak.pdf',
    fetchedAt: '2026-11-18T10:00:00.000Z',
    proposalId: 'legacy-ak-1',
    approvedBy: 'admin-prior',
    approvedAt: new Date('2026-11-18T11:00:00.000Z'),
    summary: 'Previous tentative answer key'
  };

  const pendingResultKey = {
    id: 'AKSEV-QA-2146-PEND-RK',
    service: 'TNPSC Group IV Written Examination Result 2026',
    organization: 'Tamil Nadu Public Service Commission (TNPSC)',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    noticeType: 'result_key',
    notificationNo: '01/2026',
    officialNotificationNumber: '01/2026',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '15-11-2026',
    resultDate: '05-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/01_2026_Group4_Result.pdf',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/01_2026_Group4_Result.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/01_2026_Group4_Result.pdf',
    ingestionStatus: 'pending_review',
    isVerified: false,
    resultPublished: false,
    resultVerified: false,
    resultHistory: []
  };

  const pendingResultKeyHttp = {
    ...pendingResultKey,
    id: 'AKSEV-QA-2146-PEND-RK-HTTP',
    resultUrl: 'http://www.tnpsc.gov.in/Document/english/01_2026_Group4_Result.pdf'
  };

  const pendingAnswerKeyNoDate = {
    id: 'AKSEV-QA-2146-PEND-AK-NODATE',
    service: 'TNPSC Group IV Tentative Answer Key 2026',
    organization: 'Tamil Nadu Public Service Commission (TNPSC)',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    noticeType: 'result_key',
    updateCategory: 'answer_key',
    notificationNo: '02/2026',
    officialNotificationNumber: '02/2026',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '15-11-2026',
    answerKeyDate: '',
    answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/02_2026_Group4_AK.pdf',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/02_2026_Group4_AK.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/02_2026_Group4_AK.pdf',
    ingestionStatus: 'pending_review',
    isVerified: false,
    resultPublished: false,
    resultHistory: []
  };

  const pendingResultPublishedRec = {
    id: 'AKSEV-QA-2146-PEND-RP',
    service: 'TNPSC Combined Engineering Services Final Result 2026',
    organization: 'Tamil Nadu Public Service Commission (TNPSC)',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    noticeType: 'recruitment',
    notificationNo: '07/2026',
    officialNotificationNumber: '07/2026',
    openingDate: '01-07-2026',
    closingDate: '31-07-2026',
    examDate: '10-11-2026',
    resultDate: '04-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/07_2026_Final_Result.pdf',
    lifecycleStatus: 'RESULT_PUBLISHED',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/07_2026_Final_Result.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/07_2026_Final_Result.pdf',
    ingestionStatus: 'pending_review',
    isVerified: false,
    resultPublished: false,
    resultVerified: false,
    resultHistory: [existingPriorEntry]
  };

  const mergeParent = {
    id: 'AKSEV-QA-2146-MERGE-PARENT',
    service: 'TNUSRB Sub-Inspector Recruitment 2026',
    organization: 'TNUSRB',
    category: 'police_defence',
    sourceKey: 'tnusrb',
    notificationNo: '03/2026',
    officialNotificationNumber: '03/2026',
    openingDate: '01-07-2026',
    closingDate: '31-07-2026',
    examDate: '15-11-2026',
    detailsLink: 'https://www.tnusrb.tn.gov.in/pdfs/si_03_2026.pdf',
    officialPdfUrl: 'https://www.tnusrb.tn.gov.in/pdfs/si_03_2026.pdf',
    applyLink: 'https://www.tnusrb.tn.gov.in/apply/si2026',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    manualOverrideLock: true,
    revisionCount: 1,
    revisionHistory: [],
    resultHistory: [existingPriorEntry]
  };

  const mergeAkNoDateProp = {
    id: 'AKSEV-QA-2146-MERGE-AK-NODATE',
    parentNotificationId: mergeParent.id,
    service: mergeParent.service,
    organization: mergeParent.organization,
    sourceKey: mergeParent.sourceKey,
    notificationNo: mergeParent.notificationNo,
    openingDate: mergeParent.openingDate,
    closingDate: mergeParent.closingDate,
    examDate: mergeParent.examDate,
    answerKeyDate: '',
    answerKeyUrl: 'https://www.tnusrb.tn.gov.in/pdfs/si_03_2026_ak.pdf',
    detailsLink: mergeParent.detailsLink,
    officialPdfUrl: mergeParent.officialPdfUrl,
    applyLink: mergeParent.applyLink,
    updateCategory: 'answer_key',
    changedFields: ['answerKeyUrl'],
    proposedFields: { answerKeyUrl: 'https://www.tnusrb.tn.gov.in/pdfs/si_03_2026_ak.pdf' },
    ingestionStatus: 'update_review_pending'
  };

  const mergeResultProp = {
    id: 'AKSEV-QA-2146-MERGE-RES',
    parentNotificationId: mergeParent.id,
    service: mergeParent.service,
    organization: mergeParent.organization,
    sourceKey: mergeParent.sourceKey,
    notificationNo: mergeParent.notificationNo,
    openingDate: mergeParent.openingDate,
    closingDate: mergeParent.closingDate,
    examDate: mergeParent.examDate,
    resultDate: '06-12-2026',
    resultUrl: 'https://www.tnusrb.tn.gov.in/pdfs/si_03_2026_final_result.pdf',
    lifecycleStatus: 'RESULT_PUBLISHED',
    detailsLink: mergeParent.detailsLink,
    officialPdfUrl: mergeParent.officialPdfUrl,
    applyLink: mergeParent.applyLink,
    updateCategory: 'result_announcement',
    changedFields: ['resultDate', 'resultUrl', 'lifecycleStatus'],
    proposedFields: {
      resultDate: '06-12-2026',
      resultUrl: 'https://www.tnusrb.tn.gov.in/pdfs/si_03_2026_final_result.pdf',
      lifecycleStatus: 'RESULT_PUBLISHED'
    },
    ingestionStatus: 'update_review_pending'
  };

  const archivedParent = {
    ...mergeParent,
    id: 'AKSEV-QA-2146-ARCHIVED-PARENT',
    isArchived: true,
    status: 'archived'
  };
  const archivedParentProp = {
    ...mergeResultProp,
    id: 'AKSEV-QA-2146-ARCHIVED-PROP',
    parentNotificationId: archivedParent.id
  };
  const cancelledParent = {
    ...mergeParent,
    id: 'AKSEV-QA-2146-CANCELLED-PARENT',
    isArchived: true,
    status: 'cancelled',
    lifecycleStatus: 'CANCELLED'
  };
  const cancelledParentProp = {
    ...mergeResultProp,
    id: 'AKSEV-QA-2146-CANCELLED-PROP',
    parentNotificationId: cancelledParent.id
  };

  const Notification = createInMemoryCollection([
    pendingResultKey,
    pendingResultKeyHttp,
    pendingAnswerKeyNoDate,
    pendingResultPublishedRec,
    mergeParent,
    mergeAkNoDateProp,
    mergeResultProp,
    archivedParent,
    archivedParentProp,
    cancelledParent,
    cancelledParentProp
  ], 'id');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  const admHeaders = { 'x-admin-token': 'adm' };

  // --- PATH 1: Direct Admin creation of RESULT_PUBLISHED ---
  // 1a. Reject HTTP / generic / empty resultUrl
  const badDirectHttp = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: {
      id: 'AKSEV-QA-2146-DIRECT-BAD',
      service: 'TNPSC Direct Result Bad HTTP',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      officialNotificationNumber: '11/2026',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '15-11-2026',
      resultDate: '05-12-2026',
      resultUrl: 'http://www.tnpsc.gov.in/Document/english/11_2026_res.pdf',
      lifecycleStatus: 'RESULT_PUBLISHED',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/11_2026_res.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/11_2026_res.pdf',
      ingestionStatus: 'published'
    }
  });
  assert.equal(badDirectHttp.status, 400);

  // 1b. Pending create MUST NOT mark resultPublished=true or append resultHistory before Admin approval
  const pendingCreateRes = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: {
      id: 'AKSEV-QA-2146-DIRECT-PEND',
      service: 'TNPSC Pending Result Draft',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      officialNotificationNumber: '12/2026',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '15-11-2026',
      resultDate: '05-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/12_2026_res.pdf',
      lifecycleStatus: 'RESULT_PUBLISHED',
      resultPublished: true,
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/12_2026_res.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/12_2026_res.pdf',
      ingestionStatus: 'pending_review'
    }
  });
  assert.equal(pendingCreateRes.status, 200);
  const pendingDraftDoc = Notification.getById('AKSEV-QA-2146-DIRECT-PEND');
  assert.equal(pendingDraftDoc.resultPublished, false, 'Pending save MUST NOT mark resultPublished=true before Admin approval');
  assert.equal(pendingDraftDoc.resultVerified, false);
  assert.equal(pendingDraftDoc.verifiedResultLink, '');
  assert.equal((pendingDraftDoc.resultHistory || []).length, 0);

  // 1c. Valid direct Admin create of RESULT_PUBLISHED
  const directCreateRes = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: {
      id: 'AKSEV-QA-2146-DIRECT-PUB',
      service: 'TNPSC Group I Final Result 2026',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      officialNotificationNumber: '10/2026',
      openingDate: '01-07-2026',
      closingDate: '31-07-2026',
      examDate: '10-11-2026',
      resultDate: '05-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/10_2026_Result_v1.pdf',
      lifecycleStatus: 'RESULT_PUBLISHED',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/10_2026_Result_v1.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/10_2026_Result_v1.pdf',
      ingestionStatus: 'published'
    }
  });
  assert.equal(directCreateRes.status, 200);
  const directDoc1 = Notification.getById('AKSEV-QA-2146-DIRECT-PUB');
  assert.equal(directDoc1.resultPublished, true);
  assert.equal(directDoc1.resultVerified, true);
  assert.equal(directDoc1.verifiedResultLink, 'https://www.tnpsc.gov.in/Document/english/10_2026_Result_v1.pdf');
  assert.equal(directDoc1.resultHistory.length, 1);
  assert.equal(directDoc1.resultHistory[0].type, 'result');
  assert.equal(directDoc1.resultHistory[0].url, 'https://www.tnpsc.gov.in/Document/english/10_2026_Result_v1.pdf');

  // --- PATH 2: Direct Admin editing of published result ---
  // 2a. Unrelated metadata edit must NOT create duplicate resultHistory
  const noOpEditRes = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: {
      id: 'AKSEV-QA-2146-DIRECT-PUB',
      service: 'TNPSC Group I Final Result 2026',
      importantDetails: 'Updated verification remark only'
    }
  });
  assert.equal(noOpEditRes.status, 200);
  assert.equal(Notification.getById('AKSEV-QA-2146-DIRECT-PUB').resultHistory.length, 1, 'Unrelated edit must not duplicate resultHistory');

  // 2b. Unverified overwrite attempt (empty resultUrl or generic URL) MUST fail with 400 and preserve verified data
  const badOverwriteEmpty = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: {
      id: 'AKSEV-QA-2146-DIRECT-PUB',
      service: 'TNPSC Group I Final Result 2026',
      resultUrl: ''
    }
  });
  assert.equal(badOverwriteEmpty.status, 400);
  assert.equal(badOverwriteEmpty.body.error, 'VERIFIED_RESULT_OVERWRITE_BLOCKED');
  assert.equal(Notification.getById('AKSEV-QA-2146-DIRECT-PUB').verifiedResultLink, 'https://www.tnpsc.gov.in/Document/english/10_2026_Result_v1.pdf');

  const badOverwriteGeneric = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: {
      id: 'AKSEV-QA-2146-DIRECT-PUB',
      service: 'TNPSC Group I Final Result 2026',
      resultUrl: 'https://www.tnpsc.gov.in/'
    }
  });
  assert.equal(badOverwriteGeneric.status, 400);

  // 2c. Legitimate revised HTTPS result URL edit preserves previous history and appends once
  const revisedEditRes = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: {
      id: 'AKSEV-QA-2146-DIRECT-PUB',
      service: 'TNPSC Group I Final Result 2026',
      resultDate: '08-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/10_2026_Result_v2_Revised.pdf',
      answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/10_2026_Final_AK.pdf',
      answerKeyDate: ''
    }
  });
  assert.equal(revisedEditRes.status, 200);
  const directDoc2 = Notification.getById('AKSEV-QA-2146-DIRECT-PUB');
  assert.equal(directDoc2.verifiedResultLink, 'https://www.tnpsc.gov.in/Document/english/10_2026_Result_v2_Revised.pdf');
  assert.equal(directDoc2.resultHistory.length, 3, 'Must preserve v1 result + append v2 revised result + answer_key without answerKeyDate');
  assert.equal(directDoc2.resultHistory[0].url, 'https://www.tnpsc.gov.in/Document/english/10_2026_Result_v1.pdf');
  assert.equal(directDoc2.resultHistory[1].url, 'https://www.tnpsc.gov.in/Document/english/10_2026_Result_v2_Revised.pdf');
  assert.equal(directDoc2.resultHistory[2].type, 'answer_key');
  assert.equal(directDoc2.resultHistory[2].date, '');

  // --- PATH 3: Standalone approval of pending_review result_key notifications ---
  const badRkApprove = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: pendingResultKeyHttp.id },
    headers: admHeaders
  });
  assert.equal(badRkApprove.status, 400);

  const okRkApprove = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: pendingResultKey.id },
    headers: admHeaders
  });
  assert.equal(okRkApprove.status, 200);
  const approvedRk = Notification.getById(pendingResultKey.id);
  assert.equal(approvedRk.ingestionStatus, 'published');
  assert.equal(approvedRk.resultPublished, true);
  assert.equal(approvedRk.resultVerified, true);
  assert.equal(approvedRk.verifiedResultLink, 'https://www.tnpsc.gov.in/Document/english/01_2026_Group4_Result.pdf');
  assert.equal(approvedRk.lifecycleStatus, 'RESULT_PUBLISHED');
  assert.equal(approvedRk.resultPending, false);
  assert.equal(approvedRk.resultHistory.length, 1);
  assert.equal(approvedRk.resultHistory[0].type, 'result');
  assert.equal(approvedRk.resultHistory[0].proposalId, pendingResultKey.id);

  // Repeat approval MUST fail with 400 and NEVER duplicate resultHistory
  const repeatRkApprove = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: pendingResultKey.id },
    headers: admHeaders
  });
  assert.equal(repeatRkApprove.status, 400);
  assert.equal(Notification.getById(pendingResultKey.id).resultHistory.length, 1);

  // Standalone answer_key approval without answerKeyDate
  const okAkNoDateApprove = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: pendingAnswerKeyNoDate.id },
    headers: admHeaders
  });
  assert.equal(okAkNoDateApprove.status, 200);
  const approvedAk = Notification.getById(pendingAnswerKeyNoDate.id);
  assert.equal(approvedAk.resultPublished, false, 'Answer-key-only approval must not mark resultPublished=true');
  assert.equal(approvedAk.resultHistory.length, 1);
  assert.equal(approvedAk.resultHistory[0].type, 'answer_key');
  assert.equal(approvedAk.resultHistory[0].date, '');

  // --- PATH 4: Standalone approval of pending_review RESULT_PUBLISHED notification (preserving prior resultHistory) ---
  const okRpApprove = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: pendingResultPublishedRec.id },
    headers: admHeaders
  });
  assert.equal(okRpApprove.status, 200);
  const approvedRp = Notification.getById(pendingResultPublishedRec.id);
  assert.equal(approvedRp.resultPublished, true);
  assert.equal(approvedRp.resultVerified, true);
  assert.equal(approvedRp.isVerified, true);
  assert.equal(approvedRp.verifiedResultLink, 'https://www.tnpsc.gov.in/Document/english/07_2026_Final_Result.pdf');
  assert.equal(approvedRp.lifecycleStatus, 'RESULT_PUBLISHED');
  assert.equal(approvedRp.resultPending, false);
  assert.equal(approvedRp.resultHistory.length, 2, 'Must preserve previous answer_key entry and append new result entry');
  assert.equal(approvedRp.resultHistory[0].proposalId, 'legacy-ak-1');
  assert.equal(approvedRp.resultHistory[1].type, 'result');

  // Repeat approval MUST NOT duplicate history
  const repeatRpApprove = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: pendingResultPublishedRec.id },
    headers: admHeaders
  });
  assert.equal(repeatRpApprove.status, 400);
  assert.equal(Notification.getById(pendingResultPublishedRec.id).resultHistory.length, 2);

  // --- PATH 5: Corrigendum merge approval (answer key without answerKeyDate + official result + archived/CANCELLED parent protection) ---
  const archMergeBlocked = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: archivedParentProp.id },
    headers: admHeaders
  });
  assert.equal(archMergeBlocked.status, 400, 'Archived parent must remain protected against corrigendum merge');

  const cancMergeBlocked = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: cancelledParentProp.id },
    headers: admHeaders
  });
  assert.equal(cancMergeBlocked.status, 400, 'CANCELLED parent must remain protected against corrigendum merge');

  const mergeAkRes = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: mergeAkNoDateProp.id },
    headers: admHeaders
  });
  assert.equal(mergeAkRes.status, 200);

  const mergeFinalRes = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: mergeResultProp.id },
    headers: admHeaders
  });
  assert.equal(mergeFinalRes.status, 200);
  const mergedParentFinal = Notification.getById(mergeParent.id);
  assert.equal(mergedParentFinal.resultPublished, true);
  assert.equal(mergedParentFinal.resultVerified, true);
  assert.equal(mergedParentFinal.verifiedResultLink, 'https://www.tnusrb.tn.gov.in/pdfs/si_03_2026_final_result.pdf');
  assert.equal(mergedParentFinal.lifecycleStatus, 'RESULT_PUBLISHED');
  assert.equal(mergedParentFinal.resultHistory.length, 3, 'Must preserve prior entry + answer key (no date) + official result');
  assert.equal(mergedParentFinal.resultHistory[1].type, 'answer_key');
  assert.equal(mergedParentFinal.resultHistory[1].date, '');
  assert.equal(mergedParentFinal.resultHistory[2].type, 'result');

  // Repeated merge approval blocked with zero duplicate history
  const repeatMergeRes = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: mergeResultProp.id },
    headers: admHeaders
  });
  assert.equal(repeatMergeRes.status, 400);
  assert.equal(Notification.getById(mergeParent.id).resultHistory.length, 3);
});

// ============================================================================
// TEST 23: M-2143-4 — Real Public Frontend Integration (active_public vs results_published, API Calls, Error/Empty/Race Safety)
// ============================================================================
test('Step 2.146 M-2143-4 — Public frontend fetches status=active_public for active recruitments, status=results_published for results view, excludes disallowed records, and handles errors/empty safely', async () => {
  const fixedToday = getKolkataToday();
  const Notification = createInMemoryCollection([
    {
      id: 'pub-open-2146',
      service: 'TNPSC Open Recruitment 2026',
      organization: 'TNPSC',
      category: 'tnpsc',
      sourceKey: 'tnpsc',
      openingDate: '01-12-2026',
      closingDate: '28-12-2026',
      examDate: '20-02-2027',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/2146_open.pdf',
      applyLink: 'https://apply.tnpscexams.in/open-2146',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: true,
      sourceIntegrityVerified: true,
      applicationDatesVerified: true
    },
    {
      id: 'pub-upcoming-2146',
      service: 'SSC Upcoming Written Exam 2027',
      organization: 'SSC',
      category: 'ssc',
      sourceKey: 'ssc',
      openingDate: '01-10-2026',
      closingDate: '20-11-2026',
      examDate: '18-01-2027',
      detailsLink: 'https://ssc.gov.in/api/attachment/upcoming_2146.pdf',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: true,
      sourceIntegrityVerified: true,
      applicationDatesVerified: true
    },
    {
      id: 'pub-result-2146',
      service: 'IBPS PO Final Result Published 2026',
      organization: 'IBPS',
      category: 'banking',
      sourceKey: 'ibps',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '10-11-2026',
      resultDate: '01-12-2026',
      resultUrl: 'https://www.ibps.in/index.php/po-result-2026-pdf',
      verifiedResultLink: 'https://www.ibps.in/index.php/po-result-2026-pdf',
      resultPublished: true,
      resultVerified: true,
      lifecycleStatus: 'RESULT_PUBLISHED',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'pub-result-empty-url-2146',
      service: 'Legacy Corrupted Empty Result URL Record',
      organization: 'TNPSC',
      category: 'tnpsc',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '10-11-2026',
      resultUrl: '',
      resultPublished: true,
      lifecycleStatus: 'RESULT_PUBLISHED',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: true
    },
    {
      id: 'pub-unverified-2146',
      service: 'Unverified Seed Record Must Stay Hidden Publicly',
      organization: 'UPSC',
      category: 'upsc',
      openingDate: '01-12-2026',
      closingDate: '28-12-2026',
      examDate: '20-02-2027',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: false
    },
    {
      id: 'pub-archived-2146',
      service: 'Archived Recruitment Must Stay Hidden Publicly',
      organization: 'TNPSC',
      category: 'tnpsc',
      openingDate: '01-12-2026',
      closingDate: '28-12-2026',
      examDate: '20-02-2027',
      isArchived: true,
      ingestionStatus: 'published',
      status: 'archived',
      isVerified: true
    },
    {
      id: 'pub-cancelled-2146',
      service: 'Cancelled Exam Must Stay Hidden Publicly',
      organization: 'TNPSC',
      category: 'tnpsc',
      openingDate: '01-12-2026',
      closingDate: '28-12-2026',
      examDate: '20-02-2027',
      lifecycleStatus: 'CANCELLED',
      ingestionStatus: 'published',
      status: 'cancelled',
      isVerified: true
    },
    {
      id: 'pend-hidden-2146',
      service: 'Pending Approval Notice',
      organization: 'TNPSC',
      openingDate: '01-12-2026',
      closingDate: '28-12-2026',
      ingestionStatus: 'pending_review',
      isVerified: false
    },
    {
      id: 'quar-hidden-2146',
      service: 'Quarantined Notice',
      organization: 'TNPSC',
      openingDate: '01-12-2026',
      closingDate: '28-12-2026',
      ingestionStatus: 'quarantined',
      quarantineReason: 'UNTRUSTED_DOMAIN',
      isVerified: false
    },
    {
      id: 'rej-hidden-2146',
      service: 'Rejected Notice',
      organization: 'TNPSC',
      openingDate: '01-12-2026',
      closingDate: '28-12-2026',
      ingestionStatus: 'rejected',
      isVerified: false
    }
  ], 'id');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  // Route real fetch() calls from mongoService directly into the real Express notification routes
  const requestedUrls = [];
  let forceServerError = false;
  let forceEmptyResponse = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const urlStr = String(url);
    requestedUrls.push(urlStr);
    if (forceServerError) {
      return {
        ok: false,
        status: 500,
        headers: { get: () => 'application/json' },
        json: async () => ({ success: false, error: 'SERVER_ERROR', message: 'Simulated outage' })
      };
    }
    if (forceEmptyResponse) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => []
      };
    }
    const parsed = new URL(urlStr, 'http://localhost:5000');
    const query = Object.fromEntries(parsed.searchParams.entries());
    const resp = await invoke('GET', '/api/notifications', {
      query,
      headers: init.headers || {}
    });
    return {
      ok: resp.status >= 200 && resp.status < 300,
      status: resp.status,
      headers: { get: () => 'application/json' },
      json: async () => resp.body
    };
  };

  try {
    // 1. Default public active recruitment feed calls GET /api/notifications?status=active_public
    assert.equal(resolvePublicNotificationsApiStatus('all'), 'active_public');
    assert.equal(resolvePublicNotificationsApiStatus('active_app'), 'active_public');
    assert.equal(resolvePublicNotificationsApiStatus('upcoming_exams'), 'active_public');
    assert.equal(resolvePublicNotificationsApiStatus('results_published'), 'results_published');
    assert.equal(resolvePublicNotificationsApiStatus('results_awaited'), 'results_awaited');

    const session = createAdminSyncSession();
    let uiNotifications = [];
    let uiError = null;
    let uiLoading = true;

    await new Promise((resolve) => {
      let unsub;
      unsub = subscribeNotificationsMongo((res) => {
        applyPublicNotificationsPollResponse({
          session,
          res,
          statusFilter: 'active_public',
          lang: 'en',
          today: fixedToday,
          setNotifications: (v) => { uiNotifications = v; },
          setNotificationsFetchError: (v) => { uiError = v; },
          setIsLoadingNotifications: (v) => { uiLoading = v; }
        });
        if (unsub) unsub();
        resolve();
      }, 300000, {
        status: resolvePublicNotificationsApiStatus('all'),
        detailed: true,
        onPollStart: () => session.beginPublishedRequest()
      });
    });

    assert.match(requestedUrls[0], /\/notifications\?status=active_public$/, 'Public active feed MUST call GET /api/notifications?status=active_public');
    assert.equal(uiLoading, false);
    assert.equal(uiError, null);
    const renderedActive = filterNotificationsForView(uiNotifications, {
      statusFilter: 'all',
      isPublic: true
    });
    assert.deepEqual(
      renderedActive.map((n) => n.id).sort(),
      ['pub-open-2146', 'pub-upcoming-2146'],
      'Public active recruitment feed must ONLY show verified open recruitments & upcoming exams (zero RESULT_PUBLISHED/archived/pending/quarantined/rejected/unverified)'
    );

    // 2. Switching to Results Published calls GET /api/notifications?status=results_published and shows ONLY verified result
    const resRefresh = await executePublicNotificationsRefresh({
      session,
      statusFilter: 'results_published',
      fetchNotificationsResult: (apiStatus) => fetchNotificationsResultMongo('all', apiStatus),
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiNotifications = v; },
      setNotificationsFetchError: (v) => { uiError = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    assert.equal(resRefresh.ok, true);
    assert.equal(resRefresh.apiStatus, 'results_published');
    assert.match(requestedUrls[1], /\/notifications\?status=results_published$/, 'Dedicated results view MUST call GET /api/notifications?status=results_published');
    const renderedResults = filterNotificationsForView(uiNotifications, {
      statusFilter: 'results_published',
      isPublic: true
    });
    assert.deepEqual(
      renderedResults.map((n) => n.id),
      ['pub-result-2146'],
      'Results Published view must expose verified result and exclude empty-resultUrl/unverified/archived/pending records'
    );

    // 3. Stale active_public poll resolving AFTER switching to results_published is dropped by generation tracker
    const staleOutcome = applyPublicNotificationsPollResponse({
      session,
      res: { ok: true, notifications: [{ id: 'pub-open-2146' }], _generation: 1 },
      statusFilter: 'active_public',
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiNotifications = v; },
      setNotificationsFetchError: (v) => { uiError = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    assert.equal(staleOutcome.applied, false);
    assert.deepEqual(uiNotifications.map((n) => n.id), ['pub-result-2146']);

    // 4. API error (HTTP 500) sets safe error state & empties list (zero unverified seed fallback!)
    forceServerError = true;
    const errRefresh = await executePublicNotificationsRefresh({
      session,
      statusFilter: 'all',
      fetchNotificationsResult: (apiStatus) => fetchNotificationsResultMongo('all', apiStatus),
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiNotifications = v; },
      setNotificationsFetchError: (v) => { uiError = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    assert.equal(errRefresh.ok, false);
    assert.ok(uiError && uiError.length > 0, 'API error must populate public fetch error state');
    assert.deepEqual(uiNotifications, [], 'API error must clear notifications fail-closed without falling back to unverified seeds');

    // 5. Genuine empty API result [] renders empty cleanly with zero error & zero seed fallback
    forceServerError = false;
    forceEmptyResponse = true;
    const emptyRefresh = await executePublicNotificationsRefresh({
      session,
      statusFilter: 'all',
      fetchNotificationsResult: (apiStatus) => fetchNotificationsResultMongo('all', apiStatus),
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiNotifications = v; },
      setNotificationsFetchError: (v) => { uiError = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    assert.equal(emptyRefresh.ok, true);
    assert.equal(uiError, null);
    assert.deepEqual(uiNotifications, []);

    // 6. Defense-in-depth: even if disallowed records were injected client-side, isNotificationEligibleForPublicView blocks ALL of them
    const rawAllEnriched = Notification._rows.map((r) => enrichNotificationWithDateStatus(r, fixedToday));
    const filteredPublicAll = filterNotificationsForView(rawAllEnriched, { statusFilter: 'all', isPublic: true });
    assert.deepEqual(filteredPublicAll.map((n) => n.id).sort(), ['pub-open-2146', 'pub-upcoming-2146']);

    // 7. Admin lifecycle filters remain fully preserved when isPublic: false
    const adminArchived = filterNotificationsForView(rawAllEnriched, { statusFilter: 'archived', isPublic: false });
    assert.ok(adminArchived.some((n) => n.id === 'pub-archived-2146'), 'Admin archived filter must remain preserved');
    const adminResults = filterNotificationsForView(rawAllEnriched, { statusFilter: 'results_published', isPublic: false });
    assert.deepEqual(adminResults.map((n) => n.id), ['pub-result-2146']);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// ============================================================================
// TEST 24: L-2143-3 — Operational Invocation of getResultMonitoringTargets()
// ============================================================================
test('Step 2.146 L-2143-3 — runAllIngestionJobs() and GET /api/notifications/ingestion-status operationally invoke getResultMonitoringTargets() without enabling schedulers or auto-publishing', async () => {
  const fixedNow = new Date('2026-12-11T09:00:00Z');
  const awaitedParent = {
    id: 'AKSEV-QA-2146-MON-AWAITED',
    service: 'TNUSRB Police Constable Written Exam 2026',
    organization: 'TNUSRB',
    category: 'police_defence',
    sourceKey: 'tnusrb',
    notificationNo: '04/2026',
    officialNotificationNumber: '04/2026',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '20-11-2026',
    detailsLink: 'https://www.tnusrb.tn.gov.in/pdfs/pc_04_2026.pdf',
    officialPdfUrl: 'https://www.tnusrb.tn.gov.in/pdfs/pc_04_2026.pdf',
    applyLink: 'https://www.tnusrb.tn.gov.in/apply/pc2026',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    manualOverrideLock: true,
    revisionCount: 1,
    revisionHistory: []
  };

  const Notification = createInMemoryCollection([
    awaitedParent,
    // Duplicate DB row for same awaited exam -> must be deduplicated in monitoring targets
    { ...awaitedParent },
    {
      id: 'AKSEV-QA-2146-MON-OPEN',
      service: 'TNPSC Active Open Recruitment 2026',
      organization: 'TNPSC',
      category: 'tnpsc',
      sourceKey: 'tnpsc',
      openingDate: '01-12-2026',
      closingDate: '28-12-2026',
      examDate: '20-02-2027',
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'AKSEV-QA-2146-MON-ARCHIVED',
      service: 'TRB Archived Exam 2026',
      organization: 'TRB',
      category: 'teaching',
      sourceKey: 'trb_tn',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '15-11-2026',
      isArchived: true,
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'AKSEV-QA-2146-MON-CANCELLED',
      service: 'MRB Cancelled Exam 2026',
      organization: 'MRB',
      category: 'medical',
      sourceKey: 'mrb_tn',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '15-11-2026',
      lifecycleStatus: 'CANCELLED',
      ingestionStatus: 'published',
      isVerified: true
    }
  ], 'id');

  // 1. Operational invocation inside runAllIngestionJobs(): prioritizes RESULT_AWAITED source (tnusrb) first,
  // executes each source at most once, keeps AUTO_PUBLISH_RESULTS=false, and routes detected result to Admin Pending Review!
  const executionOrder = [];
  const summary = await runAllIngestionJobs(Notification, {
    dryRun: false,
    maxSources: 2,
    autoCloseExpired: false,
    skipRateLimit: true,
    now: () => fixedNow,
    verifyDocumentFn: async () => ({ docState: 'structurally_verified', reason: 'PDF_OK' }),
    scraperOverrides: {
      tnusrb: async () => {
        executionOrder.push('tnusrb');
        return {
          success: true,
          items: [{
            service: 'TNUSRB Police Constable Written Exam Result Published 2026',
            organization: 'TNUSRB',
            category: 'police_defence',
            sourceKey: 'tnusrb',
            notificationNo: '04/2026',
            openingDate: '01-08-2026',
            closingDate: '31-08-2026',
            examDate: '20-11-2026',
            resultDate: '10-12-2026',
            resultUrl: 'https://www.tnusrb.tn.gov.in/pdfs/pc_04_2026_result.pdf',
            detailsLink: 'https://www.tnusrb.tn.gov.in/pdfs/pc_04_2026_result.pdf',
            officialPdfUrl: 'https://www.tnusrb.tn.gov.in/pdfs/pc_04_2026_result.pdf',
            applyLink: 'https://www.tnusrb.tn.gov.in/apply/pc2026'
          }]
        };
      },
      tnpsc: async () => {
        executionOrder.push('tnpsc');
        return { success: true, items: [] };
      },
      upsc_active: async () => {
        executionOrder.push('upsc_active');
        return { success: true, items: [] };
      },
      ssc: async () => {
        executionOrder.push('ssc');
        return { success: true, items: [] };
      },
      ibps: async () => {
        executionOrder.push('ibps');
        return { success: true, items: [] };
      }
    },
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  assert.equal(summary.resultMonitoring.totalResultAwaited, 1, 'Must identify exactly 1 deduplicated RESULT_AWAITED exam');
  assert.deepEqual(summary.resultMonitoring.uniqueSourceKeys, ['tnusrb']);
  assert.deepEqual(summary.resultMonitoring.prioritizedSourceKeys, ['tnusrb']);
  assert.equal(summary.resultMonitoring.autoPublishResults, false);
  assert.equal(executionOrder[0], 'tnusrb', 'Result-awaited source tnusrb must be prioritized first in operational ingestion queue');
  assert.equal(executionOrder.filter((k) => k === 'tnusrb').length, 1, 'Must never create duplicate monitoring runs for tnusrb');
  assert.equal(summary.autoPublishedCount, 0, 'AUTO_PUBLISH_RESULTS=false must prevent any automatic result publication');
  assert.equal(summary.pendingReviewCount, 1, 'Detected result must enter Admin Pending Review');
  const pendingResultProposal = Notification._rows.find((r) => r.parentNotificationId === awaitedParent.id);
  assert.equal(pendingResultProposal?.ingestionStatus, 'pending_review');
  assert.equal(pendingResultProposal?.approvalQueueState, 'UPDATE_REVIEW_PENDING');
  assert.equal(pendingResultProposal?.resultPublished, false);
  assert.equal(Notification.getById(awaitedParent.id).resultPublished, undefined, 'Live parent must stay unchanged until Admin approval');

  // 2. Operational invocation inside GET /api/notifications/ingestion-status
  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  const statusResp = await invoke('GET', '/api/notifications/ingestion-status', {
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(statusResp.status, 200);
  assert.equal(statusResp.body.safetyFlags.autoPublishResults, false);
  assert.equal(statusResp.body.scheduler.enabled, false, 'Scheduler must remain disabled');
  assert.equal(statusResp.body.dashboardSummary.resultMonitoring.totalResultAwaited, 1);
  assert.deepEqual(statusResp.body.dashboardSummary.resultMonitoring.uniqueSourceKeys, ['tnusrb']);
  assert.equal(statusResp.body.dashboardSummary.resultMonitoring.targets[0].id, awaitedParent.id);
});

// ============================================================================
// TEST 25: L-2145-1 — Reject Legacy Published Records With Empty / Null / Missing / HTTP / Invalid resultUrl
// ============================================================================
test('Step 2.146 L-2145-1 — calculateResultStatus(), enrichNotificationWithDateStatus(), and classifyRecruitmentAuditStatus() fail closed on empty/null/missing/HTTP/invalid resultUrl and accept valid HTTPS', () => {
  const today = getKolkataToday(new Date('2026-12-11T09:00:00Z'));
  const baseCorrupted = {
    id: 'AKSEV-QA-2146-LEGACY-RES',
    service: 'TNPSC Legacy Published Result Record',
    organization: 'TNPSC',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '15-11-2026',
    resultDate: '01-12-2026',
    resultPublished: true,
    resultVerified: true,
    lifecycleStatus: 'RESULT_PUBLISHED',
    resultStatus: 'PUBLISHED',
    noticeType: 'result_key',
    ingestionStatus: 'published',
    isVerified: true
  };

  // 1. Empty string
  const emptyRecord = { ...baseCorrupted, resultUrl: '' };
  const emptySnapshot = JSON.stringify(emptyRecord);
  const resEmpty = calculateResultStatus(emptyRecord, today);
  assert.equal(resEmpty.isPublished, false, 'Empty string resultUrl MUST NOT be treated as verified published result');
  assert.equal(resEmpty.resultLink, '');
  assert.equal(resEmpty.code, 'NOT_PUBLISHED');
  assert.notEqual(enrichNotificationWithDateStatus(emptyRecord, today).lifecycleStatus, 'RESULT_PUBLISHED');
  assert.notEqual(classifyRecruitmentAuditStatus(emptyRecord, today), 'RESULT_PUBLISHED');
  assert.equal(JSON.stringify(emptyRecord), emptySnapshot, 'Fail-closed evaluation must never mutate record');

  // 2. Null
  const nullRecord = { ...baseCorrupted, resultUrl: null };
  const resNull = calculateResultStatus(nullRecord, today);
  assert.equal(resNull.isPublished, false, 'Null resultUrl MUST fail closed');
  assert.equal(resNull.resultLink, '');
  assert.notEqual(classifyRecruitmentAuditStatus(nullRecord, today), 'RESULT_PUBLISHED');

  // 3. Missing resultUrl
  const missingRecord = { ...baseCorrupted };
  delete missingRecord.resultUrl;
  const resMissing = calculateResultStatus(missingRecord, today);
  assert.equal(resMissing.isPublished, false, 'Missing resultUrl MUST fail closed');
  assert.equal(resMissing.resultLink, '');
  assert.notEqual(classifyRecruitmentAuditStatus(missingRecord, today), 'RESULT_PUBLISHED');

  // 4. HTTP URL
  const httpRecord = { ...baseCorrupted, resultUrl: 'http://www.tnpsc.gov.in/Document/english/01_2026_Result.pdf' };
  const resHttp = calculateResultStatus(httpRecord, today);
  assert.equal(resHttp.isPublished, false, 'Cleartext HTTP resultUrl MUST fail closed');
  assert.equal(resHttp.isInvalidUrl, true);
  assert.equal(resHttp.resultLink, '');
  assert.notEqual(classifyRecruitmentAuditStatus(httpRecord, today), 'RESULT_PUBLISHED');

  // 5. Invalid URLs (malformed, javascript:, generic root homepage)
  for (const badUrl of ['not-a-valid-url', 'javascript:alert(1)', 'https://www.tnpsc.gov.in/']) {
    const badRec = { ...baseCorrupted, resultUrl: badUrl };
    const resBad = calculateResultStatus(badRec, today);
    assert.equal(resBad.isPublished, false, `Invalid/generic resultUrl '${badUrl}' MUST fail closed`);
    assert.equal(resBad.isInvalidUrl, true);
    assert.equal(resBad.resultLink, '');
    assert.notEqual(classifyRecruitmentAuditStatus(badRec, today), 'RESULT_PUBLISHED');
  }

  // 6. Valid official HTTPS URL -> preserved cleanly as published
  const validHttpsUrl = 'https://www.tnpsc.gov.in/Document/english/01_2026_Result.pdf';
  const validRecord = { ...baseCorrupted, resultUrl: validHttpsUrl };
  const resValid = calculateResultStatus(validRecord, today);
  assert.equal(resValid.isPublished, true, 'Valid official HTTPS resultUrl MUST be recognized as published');
  assert.equal(resValid.code, 'PUBLISHED');
  assert.equal(resValid.resultLink, validHttpsUrl);
  assert.equal(enrichNotificationWithDateStatus(validRecord, today).lifecycleStatus, 'RESULT_PUBLISHED');
  assert.equal(classifyRecruitmentAuditStatus(validRecord, today), 'RESULT_PUBLISHED');
});

// ============================================================================
// TEST 26: Step 2.148 M-2147-1 — Public API Security Across ALL Status Filters, CANCELLED Isolation & Public Updates View
// ============================================================================
test('Step 2.148 M-2147-1 — Server-side public API blocks archived/CANCELLED/unverified/unpublished across all status filters while fixing public Updates view and preserving Admin access', async () => {
  const today = getKolkataToday();
  const Notification = createInMemoryCollection([
    {
      id: 'pub-open-2148',
      service: 'TNPSC Open Group 4 Recruitment 2026',
      organization: 'TNPSC',
      category: 'tnpsc',
      sourceKey: 'tnpsc',
      openingDate: '01-12-2026',
      closingDate: FUTURE_CLOSING_DATE,
      examDate: '25-02-2027',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/2148_open.pdf',
      applyLink: 'https://apply.tnpscexams.in/2148-open',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: true,
      sourceIntegrityVerified: true,
      applicationDatesVerified: true
    },
    {
      id: 'pub-upcoming-2148',
      service: 'SSC Upcoming Written Exam 2027',
      organization: 'SSC',
      category: 'ssc',
      sourceKey: 'ssc',
      openingDate: '01-10-2026',
      closingDate: '20-11-2026',
      examDate: '22-01-2027',
      detailsLink: 'https://ssc.gov.in/api/attachment/2148_upcoming.pdf',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: true,
      sourceIntegrityVerified: true,
      applicationDatesVerified: true
    },
    {
      id: 'pub-closed-legit-2148',
      service: 'TNPSC Closed Application Verified 2026',
      organization: 'TNPSC',
      category: 'tnpsc',
      sourceKey: 'tnpsc',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      examDate: 'To Be Announced',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/2148_closed.pdf',
      ingestionStatus: 'published',
      status: 'closed',
      isArchived: false,
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'pub-awaited-2148',
      service: 'TNUSRB Completed Exam Awaiting Result 2026',
      organization: 'TNUSRB',
      category: 'police_defence',
      sourceKey: 'tnusrb',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '20-11-2026',
      detailsLink: 'https://www.tnusrb.tn.gov.in/pdfs/2148_awaited.pdf',
      ingestionStatus: 'published',
      status: 'active',
      isArchived: false,
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'pub-result-2148',
      service: 'IBPS PO Final Result Published 2026',
      organization: 'IBPS',
      category: 'banking',
      sourceKey: 'ibps',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '10-11-2026',
      resultDate: '01-12-2026',
      resultUrl: 'https://www.ibps.in/index.php/2148-po-result-pdf',
      verifiedResultLink: 'https://www.ibps.in/index.php/2148-po-result-pdf',
      resultPublished: true,
      resultVerified: true,
      lifecycleStatus: 'RESULT_PUBLISHED',
      ingestionStatus: 'published',
      status: 'active',
      isArchived: false,
      isVerified: true,
      sourceIntegrityVerified: true
    },
    // --- DISALLOWED RECORDS THAT MUST NEVER LEAK TO PUBLIC ---
    {
      id: 'leak-archived-closed-2148',
      service: 'Archived Closed App Must Not Leak',
      organization: 'TNPSC',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      examDate: '15-11-2026',
      isArchived: true,
      status: 'archived',
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'leak-archived-upcoming-2148',
      service: 'Archived Upcoming Exam Must Not Leak',
      organization: 'SSC',
      openingDate: '01-10-2026',
      closingDate: '20-11-2026',
      examDate: '22-01-2027',
      isArchived: true,
      status: 'archived',
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'leak-cancelled-archived-2148',
      service: 'Archived Cancelled Exam Must Not Leak',
      organization: 'TNPSC',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      examDate: '15-11-2026',
      lifecycleStatus: 'CANCELLED',
      status: 'cancelled',
      isArchived: true,
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'leak-cancelled-restored-2148',
      service: 'Restored Cancelled Exam (isArchived:false) Must Not Leak',
      organization: 'TNPSC',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      examDate: '15-11-2026',
      lifecycleStatus: 'CANCELLED',
      status: 'cancelled',
      isArchived: false,
      ingestionStatus: 'published',
      isVerified: true
    },
    {
      id: 'leak-unverified-closed-2148',
      service: 'Unverified Closed & Completed Must Not Leak',
      organization: 'TNPSC',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      examDate: '15-11-2026',
      ingestionStatus: 'published',
      status: 'active',
      isArchived: false,
      isVerified: false
    },
    {
      id: 'leak-unverified-upcoming-2148',
      service: 'Unverified Upcoming Must Not Leak',
      organization: 'UPSC',
      openingDate: '01-10-2026',
      closingDate: '20-11-2026',
      examDate: '22-01-2027',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: false
    },
    {
      id: 'leak-pending-2148',
      service: 'Pending Review Must Not Leak',
      organization: 'TNPSC',
      openingDate: '01-12-2026',
      closingDate: '29-12-2026',
      ingestionStatus: 'pending_review',
      isVerified: false
    },
    {
      id: 'leak-rejected-2148',
      service: 'Rejected Must Not Leak',
      organization: 'TNPSC',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      ingestionStatus: 'rejected',
      isVerified: false
    },
    {
      id: 'leak-quarantined-2148',
      service: 'Quarantined Must Not Leak',
      organization: 'TNPSC',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      ingestionStatus: 'quarantined',
      quarantineReason: 'UNTRUSTED_DOMAIN',
      isVerified: false
    },
    {
      id: 'leak-draft-2148',
      service: 'Draft Must Not Leak',
      organization: 'TNPSC',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      ingestionStatus: 'draft',
      status: 'draft',
      isVerified: false
    }
  ], 'id');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  const admHeaders = { 'x-admin-token': 'adm' };
  const disallowedIds = new Set([
    'leak-archived-closed-2148',
    'leak-archived-upcoming-2148',
    'leak-cancelled-archived-2148',
    'leak-cancelled-restored-2148',
    'leak-unverified-closed-2148',
    'leak-unverified-upcoming-2148',
    'leak-pending-2148',
    'leak-rejected-2148',
    'leak-quarantined-2148',
    'leak-draft-2148'
  ]);

  // 1. Public archived & cancelled MUST fail closed with 403
  for (const forbiddenStatus of ['archived', 'ARCHIVED', 'cancelled', 'CANCELLED', 'pending_approval']) {
    const r = await invoke('GET', '/api/notifications', { query: { status: forbiddenStatus } });
    assert.equal(r.status, 403, `Public status=${forbiddenStatus} MUST fail closed with HTTP 403`);
  }

  // 2. Every public status filter MUST return 200 with ZERO disallowed leakage
  const publicExpectedMap = {
    active_public: ['pub-open-2148', 'pub-upcoming-2148'],
    closed_applications: ['pub-awaited-2148', 'pub-closed-legit-2148', 'pub-result-2148', 'pub-upcoming-2148'],
    exam_completed: ['pub-awaited-2148', 'pub-result-2148'],
    upcoming_exams: ['pub-open-2148', 'pub-upcoming-2148'],
    results_published: ['pub-result-2148'],
    results_awaited: ['pub-awaited-2148'],
    updates: ['pub-awaited-2148', 'pub-result-2148']
  };
  for (const [st, expectedIds] of Object.entries(publicExpectedMap)) {
    const resp = await invoke('GET', '/api/notifications', { query: { status: st } });
    assert.equal(resp.status, 200, `Public status=${st} must return 200`);
    const ids = resp.body.map((n) => n.id).sort();
    for (const id of ids) {
      assert.ok(!disallowedIds.has(id), `Public status=${st} leaked disallowed record '${id}'`);
    }
    assert.deepEqual(ids, [...expectedIds].sort(), `Public status=${st} must expose exact legitimate public records`);
  }

  // Even includeExpired=true without Admin auth MUST NEVER leak archived/cancelled/unverified records
  const pubIncExpired = await invoke('GET', '/api/notifications', { query: { includeExpired: 'true' } });
  assert.equal(pubIncExpired.status, 200);
  for (const row of pubIncExpired.body) {
    assert.ok(!disallowedIds.has(row.id), `Public includeExpired=true leaked disallowed record '${row.id}'`);
  }

  // 3. Admin retains full legitimate access to archived & cancelled lifecycle filters
  const admArchived = await invoke('GET', '/api/notifications', { query: { status: 'archived' }, headers: admHeaders });
  assert.equal(admArchived.status, 200);
  assert.ok(admArchived.body.some((n) => n.id === 'leak-archived-closed-2148'));
  assert.ok(admArchived.body.some((n) => n.id === 'leak-archived-upcoming-2148'));

  const admCancelled = await invoke('GET', '/api/notifications', { query: { status: 'cancelled' }, headers: admHeaders });
  assert.equal(admCancelled.status, 200);
  assert.deepEqual(
    admCancelled.body.map((n) => n.id).sort(),
    ['leak-cancelled-archived-2148', 'leak-cancelled-restored-2148']
  );

  // 4. Frontend public Updates mapping & restored CANCELLED defense-in-depth
  assert.equal(resolvePublicNotificationsApiStatus('updates'), 'updates', 'Updates MUST map to dedicated API status=updates (never all)');
  const updatesResp = await invoke('GET', '/api/notifications', { query: { status: resolvePublicNotificationsApiStatus('updates') } });
  const filteredUpdates = filterNotificationsForView(updatesResp.body, { statusFilter: 'updates', isPublic: true });
  assert.deepEqual(
    filteredUpdates.map((n) => n.id).sort(),
    ['pub-awaited-2148', 'pub-result-2148'],
    'Public Updates view MUST preserve RESULT_PUBLISHED and EXAM_COMPLETED_RESULT_AWAITED'
  );

  const restoredCancelledDoc = enrichNotificationWithDateStatus(Notification.getById('leak-cancelled-restored-2148'), today);
  assert.equal(
    isNotificationEligibleForPublicView(restoredCancelledDoc, { statusFilter: 'closed_applications', today }),
    false,
    'Restored CANCELLED record (isArchived:false) MUST NEVER be eligible for public closed_applications view'
  );
  assert.equal(
    isNotificationEligibleForPublicView(restoredCancelledDoc, { statusFilter: 'updates', today }),
    false,
    'Restored CANCELLED record MUST NEVER be eligible for public updates view'
  );
});

// ============================================================================
// TEST 27: Step 2.148 M-2147-2 — Answer-Key Corrigendum Quarantine Bypass & Raw vs Merged URL Validation
// ============================================================================
test('Step 2.148 M-2147-2 — Corrigendum quarantine gates validate ALL result/candidate/merged URLs before manualOverrideLock regardless of answer-key classification', () => {
  const today = getKolkataToday(new Date('2026-12-11T09:00:00Z'));
  const lockedParent = {
    id: 'AKSEV-QA-2148-LOCKED-PARENT',
    service: 'TNPSC Combined Civil Services Group 2 Exam 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    notificationNo: '06/2026',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '15-11-2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/06_2026_notfn.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/06_2026_notfn.pdf',
    applyLink: 'https://apply.tnpscexams.in/group2-2026',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
    manualOverrideLock: true
  };

  // 1. manualOverrideLock=true + title "Answer Key & Result" + HTTP resultUrl -> QUARANTINED
  const akHttpRes = evaluateCorrigendumUpdate({
    existing: lockedParent,
    candidate: {
      service: 'TNPSC Combined Civil Services Group 2 Exam 2026 - Final Answer Key & Result',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      answerKeyDate: '25-11-2026',
      answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak.pdf',
      resultDate: '05-12-2026',
      resultUrl: 'http://www.tnpsc.gov.in/Document/english/06_2026_res.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak.pdf'
    },
    docVerification: { docState: 'structurally_verified' },
    today
  });
  assert.equal(akHttpRes.decision, 'quarantined_corrigendum', 'Answer Key & Result with HTTP resultUrl MUST be quarantined before manualOverrideLock');

  // 2. manualOverrideLock=true + title "Answer Key & Result" + untrusted HTTPS resultUrl -> QUARANTINED
  const akUntrustedRes = evaluateCorrigendumUpdate({
    existing: lockedParent,
    candidate: {
      service: 'TNPSC Combined Civil Services Group 2 Exam 2026 - Answer Key & Result',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      answerKeyDate: '25-11-2026',
      answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak.pdf',
      resultUrl: 'https://evil-results.example.com/fake-result.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak.pdf'
    },
    docVerification: { docState: 'structurally_verified' },
    today
  });
  assert.equal(akUntrustedRes.decision, 'quarantined_corrigendum', 'Answer Key & Result with untrusted HTTPS resultUrl MUST be quarantined before manualOverrideLock');

  // 3. manualOverrideLock=true + valid answerKeyUrl + malicious verifiedResultLink (HTTP & untrusted HTTPS) -> QUARANTINED
  const akMaliciousVerifiedHttp = evaluateCorrigendumUpdate({
    existing: lockedParent,
    candidate: {
      service: 'TNPSC Combined Civil Services Group 2 Exam 2026 - Provisional Answer Key',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak_v2.pdf',
      verifiedResultLink: 'http://www.tnpsc.gov.in/Document/english/06_2026_res_bad.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak_v2.pdf'
    },
    docVerification: { docState: 'structurally_verified' },
    today
  });
  assert.equal(akMaliciousVerifiedHttp.decision, 'quarantined_corrigendum', 'Malicious HTTP verifiedResultLink alongside valid answerKeyUrl MUST quarantine');

  const akMaliciousVerifiedHost = evaluateCorrigendumUpdate({
    existing: lockedParent,
    candidate: {
      service: 'TNPSC Combined Civil Services Group 2 Exam 2026 - Provisional Answer Key',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak_v3.pdf',
      verifiedResultLink: 'https://phish-tnpsc.example.org/result.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak_v3.pdf'
    },
    docVerification: { docState: 'structurally_verified' },
    today
  });
  assert.equal(akMaliciousVerifiedHost.decision, 'quarantined_corrigendum', 'Untrusted HTTPS verifiedResultLink alongside valid answerKeyUrl MUST quarantine');

  // 4. Raw candidate URL vs merged URL mismatch (malicious candidate.applyLink / candidate.detailsLink) -> QUARANTINED
  const rawCandidateBadApply = evaluateCorrigendumUpdate({
    existing: lockedParent,
    candidate: {
      service: lockedParent.service,
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      posts: '950 Posts',
      detailsLink: lockedParent.detailsLink,
      applyLink: 'https://malicious-apply.example.com/steal'
    },
    docVerification: { docState: 'structurally_verified' },
    today
  });
  assert.equal(rawCandidateBadApply.decision, 'quarantined_corrigendum', 'Untrusted candidate.applyLink MUST quarantine before manualOverrideLock');

  // 5. Malformed PDF with manualOverrideLock=true -> QUARANTINED
  const malformedDocRes = evaluateCorrigendumUpdate({
    existing: lockedParent,
    candidate: {
      service: 'TNPSC Combined Civil Services Group 2 Exam 2026 - Answer Key',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak_corrupt.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak_corrupt.pdf'
    },
    docVerification: { docState: 'malformed', reason: 'INVALID_PDF_HEADER' },
    today
  });
  assert.equal(malformedDocRes.decision, 'quarantined_corrigendum');
  assert.equal(malformedDocRes.reason, 'CORRIGENDUM_DOC_MALFORMED');

  // 6. Valid official HTTPS answer key with manualOverrideLock=true -> pending_corrigendum_review (NEVER auto-published)
  const validAk = evaluateCorrigendumUpdate({
    existing: lockedParent,
    candidate: {
      service: 'TNPSC Combined Civil Services Group 2 Exam 2026 - Official Answer Key',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      answerKeyDate: '25-11-2026',
      answerKeyUrl: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak_valid.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/06_2026_ak_valid.pdf'
    },
    docVerification: { docState: 'structurally_verified' },
    today
  });
  assert.equal(validAk.decision, 'pending_corrigendum_review');
  assert.equal(validAk.reason, 'MANUAL_OVERRIDE_LOCKED');
  assert.equal(validAk.updateCategory, 'answer_key');

  // 7. Valid official HTTPS result with manualOverrideLock=true -> pending_corrigendum_review (NEVER auto-published)
  const validResult = evaluateCorrigendumUpdate({
    existing: lockedParent,
    candidate: {
      service: 'TNPSC Combined Civil Services Group 2 Exam 2026 - Written Exam Result',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      resultDate: '05-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/06_2026_result_valid.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/06_2026_result_valid.pdf'
    },
    docVerification: { docState: 'structurally_verified' },
    today
  });
  assert.equal(validResult.decision, 'pending_corrigendum_review');
  assert.equal(validResult.reason, 'MANUAL_OVERRIDE_LOCKED');
  assert.equal(validResult.updateCategory, 'result_announcement');
});

// ============================================================================
// TEST 28: Step 2.148 M-2147-3 — Result Verification Integrity & Result History Protection Across All 4 Paths
// ============================================================================
test('Step 2.148 M-2147-3 — Unverified result publication is strictly blocked across direct create, direct edit, standalone approve, and corrigendum merge approve with zero false resultHistory entries', async () => {
  const existingVerifiedDoc = {
    id: 'AKSEV-QA-2148-EXISTING-VERIFIED',
    service: 'TNPSC Existing Verified Result 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    officialNotificationNumber: '20/2026',
    openingDate: '01-07-2026',
    closingDate: '31-07-2026',
    examDate: '10-11-2026',
    resultDate: '01-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/20_2026_result_v1.pdf',
    verifiedResultLink: 'https://www.tnpsc.gov.in/Document/english/20_2026_result_v1.pdf',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/20_2026_result_v1.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/20_2026_result_v1.pdf',
    lifecycleStatus: 'RESULT_PUBLISHED',
    resultPublished: true,
    resultVerified: true,
    isVerified: true,
    sourceIntegrityVerified: true,
    ingestionStatus: 'published',
    status: 'active',
    revisionCount: 1,
    resultHistory: [{ type: 'result', date: '01-12-2026', url: 'https://www.tnpsc.gov.in/Document/english/20_2026_result_v1.pdf', proposalId: 'init-1' }]
  };

  const pendingMissingNoticeNo = {
    id: 'AKSEV-QA-2148-PEND-NO-NUM',
    service: 'TNPSC Pending Result Without Notice Number',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    noticeType: 'result_key',
    openingDate: '01-07-2026',
    closingDate: '31-07-2026',
    examDate: '10-11-2026',
    resultDate: '05-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/missing_no_res.pdf',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/missing_no_res.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/missing_no_res.pdf',
    lifecycleStatus: 'RESULT_PUBLISHED',
    ingestionStatus: 'pending_review',
    isVerified: false,
    resultPublished: false,
    resultVerified: false,
    verifiedResultLink: '',
    resultHistory: []
  };

  const pendingThirdPartyEvidence = {
    id: 'AKSEV-QA-2148-PEND-BAD-SRC',
    service: 'TNPSC Pending Result Third-Party Evidence',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    officialNotificationNumber: '21/2026',
    noticeType: 'result_key',
    isThirdParty: true,
    openingDate: '01-07-2026',
    closingDate: '31-07-2026',
    examDate: '10-11-2026',
    resultDate: '05-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/21_2026_res.pdf',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/21_2026_res.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/21_2026_res.pdf',
    lifecycleStatus: 'RESULT_PUBLISHED',
    ingestionStatus: 'pending_review',
    isVerified: false,
    resultPublished: false,
    resultVerified: false,
    verifiedResultLink: '',
    resultHistory: []
  };

  const pendingValidResult = {
    id: 'AKSEV-QA-2148-PEND-VALID',
    service: 'TNPSC Valid Standalone Result 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    officialNotificationNumber: '22/2026',
    noticeType: 'result_key',
    openingDate: '01-07-2026',
    closingDate: '31-07-2026',
    examDate: '10-11-2026',
    resultDate: '05-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/22_2026_res.pdf',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/22_2026_res.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/22_2026_res.pdf',
    lifecycleStatus: 'RESULT_PUBLISHED',
    ingestionStatus: 'pending_review',
    isVerified: false,
    resultPublished: false,
    resultVerified: false,
    verifiedResultLink: '',
    resultHistory: []
  };

  const unverifiedParent = {
    id: 'AKSEV-QA-2148-UNVER-PARENT',
    service: 'TNPSC Parent Missing Official Notice Number',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    openingDate: '01-07-2026',
    closingDate: '31-07-2026',
    examDate: '10-11-2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/unver_parent.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/unver_parent.pdf',
    applyLink: 'https://apply.tnpscexams.in/unver-parent',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: false,
    sourceIntegrityVerified: false,
    resultPublished: false,
    resultVerified: false,
    verifiedResultLink: '',
    revisionCount: 1,
    resultHistory: []
  };

  const mergePropUnverifiedParent = {
    id: 'AKSEV-QA-2148-PROP-UNVER',
    parentNotificationId: unverifiedParent.id,
    service: unverifiedParent.service,
    organization: 'TNPSC',
    sourceKey: 'tnpsc',
    resultDate: '05-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/unver_parent_res.pdf',
    lifecycleStatus: 'RESULT_PUBLISHED',
    updateCategory: 'result_announcement',
    proposedFields: {
      resultDate: '05-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/unver_parent_res.pdf',
      lifecycleStatus: 'RESULT_PUBLISHED'
    },
    changedFields: ['resultDate', 'resultUrl', 'lifecycleStatus'],
    ingestionStatus: 'update_review_pending'
  };

  const verifiedParentForConc = {
    id: 'AKSEV-QA-2148-CONC-PARENT',
    service: 'TNPSC Verified Parent Concurrent Merge 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    officialNotificationNumber: '23/2026',
    openingDate: '01-07-2026',
    closingDate: '31-07-2026',
    examDate: '10-11-2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/23_2026_notfn.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/23_2026_notfn.pdf',
    applyLink: 'https://apply.tnpscexams.in/23-2026',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    revisionCount: 1,
    resultHistory: []
  };

  const mergePropConc = {
    id: 'AKSEV-QA-2148-PROP-CONC',
    parentNotificationId: verifiedParentForConc.id,
    service: verifiedParentForConc.service,
    organization: 'TNPSC',
    sourceKey: 'tnpsc',
    officialNotificationNumber: '23/2026',
    resultDate: '05-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/23_2026_final_result.pdf',
    lifecycleStatus: 'RESULT_PUBLISHED',
    updateCategory: 'result_announcement',
    proposedFields: {
      resultDate: '05-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/23_2026_final_result.pdf',
      lifecycleStatus: 'RESULT_PUBLISHED'
    },
    changedFields: ['resultDate', 'resultUrl', 'lifecycleStatus'],
    ingestionStatus: 'update_review_pending'
  };

  const Notification = createInMemoryCollection([
    existingVerifiedDoc,
    pendingMissingNoticeNo,
    pendingThirdPartyEvidence,
    pendingValidResult,
    unverifiedParent,
    mergePropUnverifiedParent,
    verifiedParentForConc,
    mergePropConc
  ], 'id');
  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  const admHeaders = { 'x-admin-token': 'adm' };

  // 1. Direct create with isVerified=false (clientForcedUnverified) -> 400 RESULT_VERIFICATION_REQUIRED
  const directForcedUnver = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: {
      id: 'AKSEV-QA-2148-DIRECT-FORCED-UNVER',
      service: 'TNPSC Contradictory Unverified Result',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      officialNotificationNumber: '24/2026',
      openingDate: '01-07-2026',
      closingDate: '31-07-2026',
      examDate: '10-11-2026',
      resultDate: '05-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/24_2026_res.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/24_2026_res.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/24_2026_res.pdf',
      lifecycleStatus: 'RESULT_PUBLISHED',
      ingestionStatus: 'published',
      isVerified: false
    }
  });
  assert.equal(directForcedUnver.status, 400);
  assert.equal(directForcedUnver.body.error, 'RESULT_VERIFICATION_REQUIRED');
  assert.equal(Notification.getById('AKSEV-QA-2148-DIRECT-FORCED-UNVER'), null, 'Rejected unverified result MUST NOT persist');

  // 2. Direct create missing officialNotificationNumber -> 400 RESULT_VERIFICATION_REQUIRED
  const directMissingNum = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: {
      id: 'AKSEV-QA-2148-DIRECT-NO-NUM',
      service: 'TNPSC Result Missing Notice Number',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      openingDate: '01-07-2026',
      closingDate: '31-07-2026',
      examDate: '10-11-2026',
      resultDate: '05-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/no_num_res.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/no_num_res.pdf',
      officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/no_num_res.pdf',
      lifecycleStatus: 'RESULT_PUBLISHED',
      ingestionStatus: 'published'
    }
  });
  assert.equal(directMissingNum.status, 400);
  assert.equal(directMissingNum.body.error, 'RESULT_VERIFICATION_REQUIRED');
  assert.equal(Notification.getById('AKSEV-QA-2148-DIRECT-NO-NUM'), null);

  // 3. Direct create with invalid source evidence (generic homepage detailsLink) -> 400 RESULT_VERIFICATION_REQUIRED
  const directBadSrc = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: {
      id: 'AKSEV-QA-2148-DIRECT-BAD-SRC',
      service: 'TNPSC Result Generic Details Link',
      organization: 'TNPSC',
      sourceKey: 'tnpsc',
      officialNotificationNumber: '25/2026',
      openingDate: '01-07-2026',
      closingDate: '31-07-2026',
      examDate: '10-11-2026',
      resultDate: '05-12-2026',
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/25_2026_res.pdf',
      detailsLink: 'https://www.tnpsc.gov.in/',
      lifecycleStatus: 'RESULT_PUBLISHED',
      ingestionStatus: 'published'
    }
  });
  assert.equal(directBadSrc.status, 400);
  assert.equal(directBadSrc.body.error, 'RESULT_VERIFICATION_REQUIRED');

  // 4. Existing verified result protection against clientForcedUnverified=true overwrite
  const overwriteUnver = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: {
      id: existingVerifiedDoc.id,
      service: existingVerifiedDoc.service,
      isVerified: false,
      resultUrl: 'https://www.tnpsc.gov.in/Document/english/20_2026_result_v2.pdf'
    }
  });
  assert.equal(overwriteUnver.status, 400);
  assert.equal(overwriteUnver.body.error, 'VERIFIED_RESULT_OVERWRITE_BLOCKED');
  const preservedDoc = Notification.getById(existingVerifiedDoc.id);
  assert.equal(preservedDoc.verifiedResultLink, 'https://www.tnpsc.gov.in/Document/english/20_2026_result_v1.pdf');
  assert.equal(preservedDoc.resultHistory.length, 1);

  // 5. Standalone approve missing officialNotificationNumber -> 400 APPROVAL_BLOCKED_UNVERIFIED_RESULT, stays in pending_review
  const standNoNum = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: pendingMissingNoticeNo.id },
    headers: admHeaders
  });
  assert.equal(standNoNum.status, 400);
  assert.equal(standNoNum.body.error, 'APPROVAL_BLOCKED_UNVERIFIED_RESULT');
  const afterStandNoNum = Notification.getById(pendingMissingNoticeNo.id);
  assert.equal(afterStandNoNum.ingestionStatus, 'pending_review');
  assert.equal(afterStandNoNum.resultPublished, false);
  assert.equal(afterStandNoNum.resultVerified, false);
  assert.equal(afterStandNoNum.verifiedResultLink, '');
  assert.equal(afterStandNoNum.resultHistory.length, 0);

  // 6. Standalone approve with invalid third-party source evidence -> 400 APPROVAL_BLOCKED_UNVERIFIED_RESULT
  const standBadSrc = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: pendingThirdPartyEvidence.id },
    headers: admHeaders
  });
  assert.equal(standBadSrc.status, 400);
  assert.equal(standBadSrc.body.error, 'APPROVAL_BLOCKED_UNVERIFIED_RESULT');
  assert.equal(Notification.getById(pendingThirdPartyEvidence.id).ingestionStatus, 'pending_review');
  assert.equal(Notification.getById(pendingThirdPartyEvidence.id).resultHistory.length, 0);

  // 7. Corrigendum merge approve against unverified parent missing officialNotificationNumber -> 400 APPROVAL_BLOCKED_UNVERIFIED_RESULT
  const mergeUnverRes = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: mergePropUnverifiedParent.id },
    headers: admHeaders
  });
  assert.equal(mergeUnverRes.status, 400);
  assert.equal(mergeUnverRes.body.error, 'APPROVAL_BLOCKED_UNVERIFIED_RESULT');
  assert.equal(Notification.getById(unverifiedParent.id).resultPublished, false);
  assert.equal(Notification.getById(unverifiedParent.id).verifiedResultLink, '');
  assert.equal(Notification.getById(unverifiedParent.id).resultHistory.length, 0);
  assert.equal(Notification.getById(mergePropUnverifiedParent.id).ingestionStatus, 'update_review_pending', 'Blocked merge proposal MUST stay unclaimed in Admin review');

  // 8. Valid standalone result approval + repeated approval protection
  const standValid = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: pendingValidResult.id },
    headers: admHeaders
  });
  assert.equal(standValid.status, 200);
  const approvedStandalone = Notification.getById(pendingValidResult.id);
  assert.equal(approvedStandalone.isVerified, true);
  assert.equal(approvedStandalone.sourceIntegrityVerified, true);
  assert.equal(approvedStandalone.resultPublished, true);
  assert.equal(approvedStandalone.resultVerified, true);
  assert.equal(approvedStandalone.verifiedResultLink, 'https://www.tnpsc.gov.in/Document/english/22_2026_res.pdf');
  assert.equal(approvedStandalone.resultHistory.length, 1);

  const standRepeat = await invoke('POST', '/api/notifications/:id/approve', {
    params: { id: pendingValidResult.id },
    headers: admHeaders
  });
  assert.equal(standRepeat.status, 400);
  assert.equal(Notification.getById(pendingValidResult.id).resultHistory.length, 1);

  // 9. Concurrent corrigendum result approval -> strictly ONE succeeds, zero duplicate resultHistory
  const [c1, c2] = await Promise.all([
    invoke('POST', '/api/notifications/:id/approve', { params: { id: mergePropConc.id }, headers: admHeaders }),
    invoke('POST', '/api/notifications/:id/approve', { params: { id: mergePropConc.id }, headers: admHeaders })
  ]);
  const concStatuses = [c1.status, c2.status].sort((a, b) => a - b);
  assert.equal(concStatuses[0], 200);
  assert.ok([400, 409].includes(concStatuses[1]), `Second concurrent approval must fail cleanly with 400/409, got ${concStatuses[1]}`);
  const finalConcParent = Notification.getById(verifiedParentForConc.id);
  assert.equal(finalConcParent.isVerified, true);
  assert.equal(finalConcParent.resultPublished, true);
  assert.equal(finalConcParent.resultVerified, true);
  assert.equal(finalConcParent.resultHistory.length, 1, 'Concurrent approval MUST produce strictly one resultHistory entry');
});

// ============================================================================
// TEST 29: Step 2.148 L-2147-1 — Concurrent ID-less Duplicate Create Protection (Race-Safe Atomic)
// ============================================================================
test('Step 2.148 L-2147-1 — Concurrent ID-less POST /api/notifications creates resolve atomically via deterministic ID without duplicates while preserving historical and ID-bearing records', async () => {
  const baseCollection = createInMemoryCollection([
    // Pre-existing historical records sharing service & organization (proves no broad unique index breakage)
    {
      id: 'legacy-hist-1',
      service: 'Historical Legacy Exam 2024',
      organization: 'TNPSC',
      openingDate: '01-01-2024',
      closingDate: '31-01-2024',
      ingestionStatus: 'published',
      isVerified: true,
      revisionCount: 1
    },
    {
      id: 'legacy-hist-2',
      service: 'Historical Legacy Exam 2024',
      organization: 'TNPSC',
      openingDate: '01-01-2024',
      closingDate: '31-01-2024',
      ingestionStatus: 'published',
      isVerified: true,
      revisionCount: 1
    }
  ], 'id');

  // Force a real concurrency race window: release two concurrent findOne calls together before either upserts
  let barrierActive = true;
  let waitingResolvers = [];
  const origFindOne = baseCollection.findOne.bind(baseCollection);
  baseCollection.findOne = (filter = {}) => {
    const baseQuery = origFindOne(filter);
    if (!barrierActive) return baseQuery;
    return {
      ...baseQuery,
      async lean() {
        const res = await baseQuery.lean();
        await new Promise((resolve) => {
          waitingResolvers.push(resolve);
          if (waitingResolvers.length >= 2) {
            barrierActive = false;
            const toRelease = waitingResolvers;
            waitingResolvers = [];
            toRelease.forEach((fn) => fn());
          }
        });
        return res;
      }
    };
  };

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification: baseCollection,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });
  const admHeaders = { 'x-admin-token': 'adm' };

  const idLessPayload = {
    service: 'TNPSC Concurrent ID-less Create Test 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    officialNotificationNumber: '30/2026',
    openingDate: '01-12-2026',
    closingDate: '30-12-2026',
    examDate: '25-02-2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/30_2026_notfn.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/30_2026_notfn.pdf',
    applyLink: 'https://apply.tnpscexams.in/30-2026',
    ingestionStatus: 'published'
  };

  // 1. Two concurrent ID-less creates with identical (service, organization) -> [200, 409] & strictly ONE created doc
  const [r1, r2] = await Promise.all([
    invoke('POST', '/api/notifications', { headers: admHeaders, body: { ...idLessPayload } }),
    invoke('POST', '/api/notifications', { headers: admHeaders, body: { ...idLessPayload } })
  ]);
  const statuses = [r1.status, r2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409], `Concurrent ID-less creates MUST return [200, 409], got ${JSON.stringify(statuses)}`);
  const conflictResp = r1.status === 409 ? r1 : r2;
  assert.equal(conflictResp.body.error, 'CONCURRENT_CREATE_CONFLICT');
  const createdMatches = baseCollection._rows.filter((r) => r.service === idLessPayload.service);
  assert.equal(createdMatches.length, 1, 'Strictly ONE notification record must exist after concurrent ID-less creates');
  assert.match(createdMatches[0].id, /^notif-auto-[a-f0-9]{16}$/);

  // 2. Subsequent sequential ID-less update locates and updates the existing record cleanly
  const seqUpdate = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: { ...idLessPayload, posts: '750 Posts' }
  });
  assert.equal(seqUpdate.status, 200);
  assert.equal(baseCollection._rows.filter((r) => r.service === idLessPayload.service).length, 1);
  assert.equal(baseCollection.getById(createdMatches[0].id).posts, '750 Posts');

  // 3. Explicit ID-bearing notifications sharing identical (service, organization) remain allowed
  const exp1 = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: { ...idLessPayload, id: 'explicit-shared-1', service: 'TNPSC Shared Explicit Service' }
  });
  const exp2 = await invoke('POST', '/api/notifications', {
    headers: admHeaders,
    body: { ...idLessPayload, id: 'explicit-shared-2', service: 'TNPSC Shared Explicit Service' }
  });
  assert.equal(exp1.status, 200);
  assert.equal(exp2.status, 200);
  assert.equal(baseCollection._rows.filter((r) => r.service === 'TNPSC Shared Explicit Service').length, 2);

  // 4. Pre-existing historical duplicates remain intact
  assert.equal(baseCollection._rows.filter((r) => r.service === 'Historical Legacy Exam 2024').length, 2);
});

// ============================================================================
// TEST 30: Step 2.148 L-2147-2 — Manual Refresh Uses Resolved apiStatus Across All Public Views + Stale/Error/Empty Safety
// ============================================================================
test('Step 2.148 L-2147-2 — executePublicNotificationsRefresh passes resolved apiStatus to applyPublicNotificationsPollResponse across active_app, upcoming_exams, updates, and results_published', async () => {
  const fixedToday = getKolkataToday();
  const Notification = createInMemoryCollection([
    {
      id: 'ref-open-2148',
      service: 'TNPSC Open Recruitment Refresh 2026',
      organization: 'TNPSC',
      openingDate: '01-12-2026',
      closingDate: '29-12-2026',
      examDate: '25-02-2027',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'ref-upcoming-2148',
      service: 'SSC Upcoming Exam Refresh 2027',
      organization: 'SSC',
      openingDate: '01-10-2026',
      closingDate: '20-11-2026',
      examDate: '22-01-2027',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'ref-awaited-2148',
      service: 'TNUSRB Exam Completed Awaiting Result 2026',
      organization: 'TNUSRB',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '20-11-2026',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'ref-result-2148',
      service: 'IBPS PO Final Result Published 2026',
      organization: 'IBPS',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '10-11-2026',
      resultDate: '01-12-2026',
      resultUrl: 'https://www.ibps.in/index.php/ref-2148-po-result-pdf',
      verifiedResultLink: 'https://www.ibps.in/index.php/ref-2148-po-result-pdf',
      resultPublished: true,
      resultVerified: true,
      lifecycleStatus: 'RESULT_PUBLISHED',
      ingestionStatus: 'published',
      status: 'active',
      isVerified: true,
      sourceIntegrityVerified: true
    },
    {
      id: 'ref-cancelled-2148',
      service: 'Cancelled Exam Hidden On Refresh',
      organization: 'TNPSC',
      openingDate: '01-09-2026',
      closingDate: '30-09-2026',
      examDate: '15-11-2026',
      lifecycleStatus: 'CANCELLED',
      status: 'cancelled',
      isArchived: false,
      ingestionStatus: 'published',
      isVerified: true,
      sourceIntegrityVerified: true
    }
  ], 'id');

  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: () => ({ isAdmin: false, actor: 'public' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  const requestedUrls = [];
  let injectExtraLeakedResultOnActive = false;
  let forceError = false;
  let forceEmpty = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const urlStr = String(url);
    requestedUrls.push(urlStr);
    if (forceError) {
      return {
        ok: false,
        status: 500,
        headers: { get: () => 'application/json' },
        json: async () => ({ success: false, error: 'SERVER_ERROR' })
      };
    }
    if (forceEmpty) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => []
      };
    }
    const parsed = new URL(urlStr, 'http://localhost:5000');
    const query = Object.fromEntries(parsed.searchParams.entries());
    const resp = await invoke('GET', '/api/notifications', { query, headers: init.headers || {} });
    const body = Array.isArray(resp.body) ? [...resp.body] : resp.body;
    // Simulate a hostile/stale proxy injecting RESULT_PUBLISHED + CANCELLED into active_public response
    // to prove applyPublicNotificationsPollResponse receives apiStatus='active_public' (NOT raw 'active_app')!
    if (injectExtraLeakedResultOnActive && query.status === 'active_public' && Array.isArray(body)) {
      body.push(enrichNotificationWithDateStatus(Notification.getById('ref-result-2148'), fixedToday));
      body.push(enrichNotificationWithDateStatus(Notification.getById('ref-cancelled-2148'), fixedToday));
    }
    return {
      ok: resp.status >= 200 && resp.status < 300,
      status: resp.status,
      headers: { get: () => 'application/json' },
      json: async () => body
    };
  };

  try {
    const session = createAdminSyncSession();
    let uiList = [];
    let uiErr = null;
    let uiLoading = false;

    // 1. active_app -> requests status=active_public AND enforces active_public defense-in-depth (strips leaked RESULT_PUBLISHED & CANCELLED!)
    injectExtraLeakedResultOnActive = true;
    const activeAppRes = await executePublicNotificationsRefresh({
      session,
      statusFilter: 'active_app',
      fetchNotificationsResult: (apiStatus) => fetchNotificationsResultMongo('all', apiStatus),
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiList = v; },
      setNotificationsFetchError: (v) => { uiErr = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    assert.equal(activeAppRes.apiStatus, 'active_public');
    assert.match(requestedUrls[requestedUrls.length - 1], /status=active_public$/);
    assert.deepEqual(
      uiList.map((n) => n.id).sort(),
      ['ref-open-2148', 'ref-upcoming-2148'],
      'Manual refresh under active_app MUST pass apiStatus=active_public so leaked RESULT_PUBLISHED & CANCELLED are filtered out'
    );

    // 2. upcoming_exams -> requests status=active_public AND enforces active_public defense-in-depth
    const upcomingRes = await executePublicNotificationsRefresh({
      session,
      statusFilter: 'upcoming_exams',
      fetchNotificationsResult: (apiStatus) => fetchNotificationsResultMongo('all', apiStatus),
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiList = v; },
      setNotificationsFetchError: (v) => { uiErr = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    assert.equal(upcomingRes.apiStatus, 'active_public');
    assert.deepEqual(uiList.map((n) => n.id).sort(), ['ref-open-2148', 'ref-upcoming-2148']);
    injectExtraLeakedResultOnActive = false;

    // 3. updates -> requests status=updates AND preserves BOTH RESULT_PUBLISHED and EXAM_COMPLETED_RESULT_AWAITED
    const updatesRes = await executePublicNotificationsRefresh({
      session,
      statusFilter: 'updates',
      fetchNotificationsResult: (apiStatus) => fetchNotificationsResultMongo('all', apiStatus),
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiList = v; },
      setNotificationsFetchError: (v) => { uiErr = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    assert.equal(updatesRes.apiStatus, 'updates');
    assert.match(requestedUrls[requestedUrls.length - 1], /status=updates$/);
    assert.deepEqual(
      uiList.map((n) => n.id).sort(),
      ['ref-awaited-2148', 'ref-result-2148'],
      'Manual refresh under updates MUST call status=updates and preserve RESULT_PUBLISHED + EXAM_COMPLETED_RESULT_AWAITED'
    );

    // 4. results_published -> requests status=results_published and returns ONLY verified published result
    const resultsRes = await executePublicNotificationsRefresh({
      session,
      statusFilter: 'results_published',
      fetchNotificationsResult: (apiStatus) => fetchNotificationsResultMongo('all', apiStatus),
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiList = v; },
      setNotificationsFetchError: (v) => { uiErr = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    assert.equal(resultsRes.apiStatus, 'results_published');
    assert.deepEqual(uiList.map((n) => n.id), ['ref-result-2148']);

    // 5. Stale-poll generation protection: slow earlier refresh MUST NOT overwrite newer refresh
    let releaseSlowFetch;
    const slowRefreshPromise = executePublicNotificationsRefresh({
      session,
      statusFilter: 'updates',
      fetchNotificationsResult: () => new Promise((resolve) => {
        releaseSlowFetch = () => resolve({
          ok: true,
          notifications: [enrichNotificationWithDateStatus(Notification.getById('ref-awaited-2148'), fixedToday)]
        });
      }),
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiList = v; },
      setNotificationsFetchError: (v) => { uiErr = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    const fastRefresh = await executePublicNotificationsRefresh({
      session,
      statusFilter: 'results_published',
      fetchNotificationsResult: (apiStatus) => fetchNotificationsResultMongo('all', apiStatus),
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiList = v; },
      setNotificationsFetchError: (v) => { uiErr = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    assert.equal(fastRefresh.applied, true);
    assert.deepEqual(uiList.map((n) => n.id), ['ref-result-2148']);
    releaseSlowFetch();
    const slowOutcome = await slowRefreshPromise;
    assert.equal(slowOutcome.applied, false, 'Stale manual refresh MUST be discarded by generation tracker');
    assert.deepEqual(uiList.map((n) => n.id), ['ref-result-2148']);

    // 6. HTTP 500 error & genuine empty [] isolation (never falls back to unverified seed items)
    forceError = true;
    const errRes = await executePublicNotificationsRefresh({
      session,
      statusFilter: 'active_app',
      fetchNotificationsResult: (apiStatus) => fetchNotificationsResultMongo('all', apiStatus),
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiList = v; },
      setNotificationsFetchError: (v) => { uiErr = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    assert.equal(errRes.ok, false);
    assert.deepEqual(uiList, []);
    assert.ok(uiErr, 'Error state must be surfaced on HTTP 500');
    assert.equal(uiLoading, false);

    forceError = false;
    forceEmpty = true;
    const emptyRes = await executePublicNotificationsRefresh({
      session,
      statusFilter: 'updates',
      fetchNotificationsResult: (apiStatus) => fetchNotificationsResultMongo('all', apiStatus),
      lang: 'en',
      today: fixedToday,
      setNotifications: (v) => { uiList = v; },
      setNotificationsFetchError: (v) => { uiErr = v; },
      setIsLoadingNotifications: (v) => { uiLoading = v; }
    });
    assert.equal(emptyRes.ok, true);
    assert.deepEqual(uiList, []);
    assert.equal(uiErr, null);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// ============================================================================
// TEST 31: Step 2.150 L-2149-1 — Raw isCancelled: true Preservation & Public Feed Isolation
// ============================================================================
test('Step 2.150 L-2149-1 — Raw isCancelled:true records without lifecycleStatus/status/examCancelled stay CANCELLED across enrichment, audit classification, and all public feeds while preserving non-cancelled records', async () => {
  const fixedToday = getKolkataToday(new Date('2026-12-11T09:00:00Z'));

  const rawCancelledOpen = {
    id: 'raw-isCanc-open-2150',
    service: 'TNPSC Raw isCancelled Open Window Notice 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    openingDate: '01-12-2026',
    closingDate: '29-12-2026',
    examDate: '25-02-2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/2150_canc.pdf',
    applyLink: 'https://apply.tnpscexams.in/2150-canc',
    isCancelled: true,
    status: 'active',
    isArchived: false,
    ingestionStatus: 'published',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true
  };

  const rawCancelledWithResultUrl = {
    id: 'raw-isCanc-res-2150',
    service: 'TNPSC Raw isCancelled With Prior Result URL 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '10-11-2026',
    resultDate: '01-12-2026',
    resultUrl: 'https://www.tnpsc.gov.in/Document/english/2150_canc_res.pdf',
    verifiedResultLink: 'https://www.tnpsc.gov.in/Document/english/2150_canc_res.pdf',
    resultPublished: true,
    resultVerified: true,
    isCancelled: true,
    status: 'active',
    isArchived: false,
    ingestionStatus: 'published',
    isVerified: true,
    sourceIntegrityVerified: true
  };

  const legitOpen = {
    id: 'legit-open-2150',
    service: 'TNPSC Legitimate Non-Cancelled Open Recruitment 2026',
    organization: 'TNPSC',
    category: 'tnpsc',
    sourceKey: 'tnpsc',
    openingDate: '01-12-2026',
    closingDate: '29-12-2026',
    examDate: '25-02-2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/2150_open.pdf',
    applyLink: 'https://apply.tnpscexams.in/2150-open',
    isCancelled: false,
    status: 'active',
    isArchived: false,
    ingestionStatus: 'published',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true
  };

  const legitResult = {
    id: 'legit-res-2150',
    service: 'IBPS Legitimate Non-Cancelled Result 2026',
    organization: 'IBPS',
    category: 'banking',
    sourceKey: 'ibps',
    openingDate: '01-08-2026',
    closingDate: '31-08-2026',
    examDate: '10-11-2026',
    resultDate: '01-12-2026',
    resultUrl: 'https://www.ibps.in/index.php/2150-valid-res-pdf',
    verifiedResultLink: 'https://www.ibps.in/index.php/2150-valid-res-pdf',
    resultPublished: true,
    resultVerified: true,
    lifecycleStatus: 'RESULT_PUBLISHED',
    status: 'active',
    isArchived: false,
    ingestionStatus: 'published',
    isVerified: true,
    sourceIntegrityVerified: true
  };

  // 1. Direct helper checks for raw isCancelled:true records (NO lifecycleStatus/status/examCancelled)
  for (const rawRec of [rawCancelledOpen, rawCancelledWithResultUrl]) {
    const lcMeta = resolveNotificationLifecycleStatus(rawRec, { isOpen: true, isExpired: false }, {}, { isPublished: Boolean(rawRec.resultPublished) }, fixedToday);
    assert.equal(lcMeta.status, NOTIFICATION_LIFECYCLE_STATUS.CANCELLED, `${rawRec.id}: resolveNotificationLifecycleStatus must resolve CANCELLED`);

    const auditClass = classifyRecruitmentAuditStatus(rawRec, fixedToday);
    assert.equal(auditClass, RECRUITMENT_AUDIT_STATUS.EXPIRED, `${rawRec.id}: classifyRecruitmentAuditStatus must classify raw isCancelled:true as EXPIRED`);

    assert.equal(isNotificationActive(rawRec, fixedToday), false, `${rawRec.id}: isNotificationActive must return false`);

    const enriched = enrichNotificationWithDateStatus(rawRec, fixedToday);
    assert.equal(enriched.isCancelled, true, `${rawRec.id}: enrichNotificationWithDateStatus MUST preserve isCancelled=true (never overwrite to false)`);
    assert.equal(enriched.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.CANCELLED);
    assert.equal(enriched.examLifecycleStatus, 'EXAM_CANCELLED');
    assert.equal(enriched.isActivePublicOpportunity, false);
    assert.equal(enriched.isActiveApplication, false);
    assert.equal(enriched.isNotificationActive, false);
    assert.equal(enriched.resultPending, false);

    for (const sf of ['all', 'active_public', 'closed_applications', 'exam_completed', 'updates', 'results_published', 'results_awaited']) {
      assert.equal(
        isNotificationEligibleForPublicView(rawRec, { statusFilter: sf, today: fixedToday }),
        false,
        `${rawRec.id}: raw record must not be public-eligible for ${sf}`
      );
      assert.equal(
        isNotificationEligibleForPublicView(enriched, { statusFilter: sf, today: fixedToday }),
        false,
        `${rawRec.id}: enriched record must not be public-eligible for ${sf}`
      );
    }
  }

  // 2. Legitimate non-cancelled records remain completely intact
  const enrichedLegitOpen = enrichNotificationWithDateStatus(legitOpen, fixedToday);
  assert.equal(enrichedLegitOpen.isCancelled, false);
  assert.equal(enrichedLegitOpen.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_OPEN);
  assert.equal(enrichedLegitOpen.isActivePublicOpportunity, true);
  assert.equal(enrichedLegitOpen.isActiveApplication, true);
  assert.equal(classifyRecruitmentAuditStatus(legitOpen, fixedToday), RECRUITMENT_AUDIT_STATUS.APPLICATION_OPEN);

  const enrichedLegitRes = enrichNotificationWithDateStatus(legitResult, fixedToday);
  assert.equal(enrichedLegitRes.isCancelled, false);
  assert.equal(enrichedLegitRes.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED);
  assert.equal(classifyRecruitmentAuditStatus(legitResult, fixedToday), RECRUITMENT_AUDIT_STATUS.RESULT_PUBLISHED);

  // 3. Real Express GET /api/notifications across ALL public filters & includeExpired=true MUST exclude raw isCancelled:true
  const Notification = createInMemoryCollection([rawCancelledOpen, rawCancelledWithResultUrl, legitOpen, legitResult], 'id');
  const { app, invoke } = createExpressHarness();
  registerNotificationAndIngestionRoutes(app, {
    Notification,
    resolveAuthContext: (req) => ({ isAdmin: req.headers['x-admin-token'] === 'adm', actor: 'qa-admin' }),
    isDbReady: () => true,
    env: { AUTO_PUBLISH_ENABLED: 'false', AUTO_PUBLISH_RESULTS: 'false' }
  });

  const cancelledIds = new Set([rawCancelledOpen.id, rawCancelledWithResultUrl.id]);
  for (const q of [
    { status: 'active_public' },
    { status: 'active_app' },
    { status: 'closed_applications' },
    { status: 'exam_completed' },
    { status: 'upcoming_exams' },
    { status: 'results_published' },
    { status: 'results_awaited' },
    { status: 'updates' },
    { status: 'all' },
    {},
    { includeExpired: 'true' }
  ]) {
    const pub = await invoke('GET', '/api/notifications', { query: q });
    assert.equal(pub.status, 200);
    for (const item of pub.body) {
      assert.ok(!cancelledIds.has(item.id), `Public GET /api/notifications (${JSON.stringify(q)}) leaked raw isCancelled:true record '${item.id}'`);
    }
  }

  // Public active_public still serves legitOpen; results_published still serves legitResult
  const pubActive = await invoke('GET', '/api/notifications', { query: { status: 'active_public' } });
  assert.deepEqual(pubActive.body.map((n) => n.id), [legitOpen.id]);

  const pubRes = await invoke('GET', '/api/notifications', { query: { status: 'results_published' } });
  assert.deepEqual(pubRes.body.map((n) => n.id), [legitResult.id]);

  // Public status=cancelled stays 403; Admin status=cancelled surfaces both raw isCancelled:true records
  const pubCanc = await invoke('GET', '/api/notifications', { query: { status: 'cancelled' } });
  assert.equal(pubCanc.status, 403);

  const admCanc = await invoke('GET', '/api/notifications', {
    query: { status: 'cancelled' },
    headers: { 'x-admin-token': 'adm' }
  });
  assert.equal(admCanc.status, 200);
  assert.deepEqual(
    admCanc.body.map((n) => n.id).sort(),
    [rawCancelledOpen.id, rawCancelledWithResultUrl.id].sort()
  );
});


// Regression: an application deadline in the future must not be presented as
// "Application Open" when the associated exam date is already in the past.
test('Date conflict regression — open application + completed exam requires admin review and blocks Apply', () => {
  const today = getKolkataToday(new Date('2026-12-17T06:00:00Z'));
  const notice = {
    id: 'AKSEV-QA-OPEN-EXAM-CONFLICT',
    service: 'TNPSC Group 2 date conflict regression',
    organization: 'TNPSC',
    openingDate: '10-08-2026',
    closingDate: '19-12-2026',
    examDate: '14-12-2026',
    ingestionStatus: 'published',
    isVerified: true,
    isOfficialSourceVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    applyLink: 'https://www.tnpsc.gov.in/'
  };
  const enriched = enrichNotificationWithDateStatus(notice, today, { lang: 'en' });
  assert.equal(enriched.appStatus.isOpen, true, 'raw application date calculation remains available for audit');
  assert.ok(enriched.dateConsistency.issues.includes('APPLICATION_OPEN_EXAM_COMPLETED'));
  assert.equal(enriched.canShowApplyCta, false, 'Apply CTA must be blocked until date conflict is reviewed');
  assert.match(enriched.lifecycleMeta.label, /Date Verification Required/);
  assert.match(enriched.overallStageLabel, /Date Verification Required/);
});
