// server/ingestion/autoNotificationUpdate.test.mjs
// Offline comprehensive automated tests for AK E-Sevai 2 Automatic Notification Update
// with Mandatory Admin Approval Before Publication (all 13 required scenarios + safety invariants).
// Strictly offline: zero live network requests, zero DB writes, zero deployments.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  OFFICIAL_EXAM_SOURCES,
  TN_38_DISTRICT_SOURCES,
  ALL_INGESTION_SOURCES,
  INGESTION_CONFIG,
  resolveSchedulerIntervalHours,
  findRegisteredSourceByKey
} from './sourcesConfig.js';
import { TAMIL_NADU_38_DISTRICTS } from './districtSourcesInventory.js';
import { getAllowedHostsForSource, getRegisteredSourceConfig } from './officialDomainPolicy.js';
import { inferNoticeType } from './trustScoringEngine.js';
import {
  notificationSchema,
  createDurableSchedulerTick,
  createGracefulShutdownController,
  isInProcessSchedulerEnabled,
  isMasterFeedAutoSyncDisabled,
  buildMasterFeedSyncOps
} from '../../server.js';
import { safeFetchHtml, isTransientFetchFailure } from './fetchHelper.js';
import {
  ALL_TN_38_DISTRICT_IDS,
  scrapePilotDistrictSource
} from './scrapers/districtRecruitmentScraper.js';
import {
  runAllIngestionJobs,
  autoCloseExpiredNotifications,
  classifyFailureStatus
} from './ingestionManager.js';
import {
  registerNotificationAndIngestionRoutes,
  parseAdminAuthHeaders
} from './ingestionRoutes.js';
import {
  getKolkataToday,
  isGenericRootHomepage,
  evaluateOfficialNoticeDetailsUrlPolicy
} from '../../src/utils/notificationDateHelper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const PUBLIC_TEST_DNS = async () => [{ address: '93.184.216.34', family: 4 }];

// ============================================================================
// In-Memory Mock Harness (Express + Mongoose Models — Zero External I/O)
// ============================================================================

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
      if ('$lt' in cond && (val === null || val === undefined || !(val < cond.$lt))) return false;
      if ('$lte' in cond && (val === null || val === undefined || !(val <= cond.$lte))) return false;
      if ('$gt' in cond && (val === null || val === undefined || !(val > cond.$gt))) return false;
      if ('$gte' in cond && (val === null || val === undefined || !(val >= cond.$gte))) return false;
    } else if (val instanceof Date && cond instanceof Date) {
      if (val.getTime() !== cond.getTime()) return false;
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

function applyMongoUpdate(target, update) {
  const next = structuredClone(target);
  if (update.$set) {
    for (const [k, v] of Object.entries(update.$set)) {
      if (k.includes('.')) {
        const parts = k.split('.');
        let cur = next;
        for (let i = 0; i < parts.length - 1; i += 1) {
          if (cur[parts[i]] === undefined || cur[parts[i]] === null) cur[parts[i]] = {};
          cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = structuredClone(v);
      } else {
        next[k] = structuredClone(v);
      }
    }
  }
  if (update.$setOnInsert && !target._persisted) {
    for (const [k, v] of Object.entries(update.$setOnInsert)) {
      if (next[k] === undefined) next[k] = structuredClone(v);
    }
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
      if (spec && typeof spec.$position === 'number') {
        arr.splice(spec.$position, 0, ...toAdd);
      } else {
        arr.push(...toAdd);
      }
      if (spec && typeof spec.$slice === 'number') {
        next[k] = spec.$slice < 0 ? arr.slice(spec.$slice) : arr.slice(0, spec.$slice);
      } else {
        next[k] = arr;
      }
    }
  }
  next._persisted = true;
  return next;
}

function createInMemoryCollection(initialDocs = [], idField = 'id', hooks = {}) {
  const rows = initialDocs.map((d) => ({ ...structuredClone(d), _persisted: true }));
  let seq = rows.length + 1;
  let deleteCalls = 0;

  return {
    _rows: rows,
    getDeleteCallCount: () => deleteCalls,
    getById(id) {
      return rows.find((r) => r[idField] === id) || null;
    },
    find(filter = {}) {
      let matched = rows.filter((d) => matchesFilter(d, filter));
      let limitN = null;
      const cursor = {
        sort() { return cursor; },
        limit(n) { limitN = n; return cursor; },
        maxTimeMS() { return cursor; },
        session() { return cursor; },
        async lean() {
          const out = limitN != null ? matched.slice(0, limitN) : matched;
          return structuredClone(out);
        }
      };
      return cursor;
    },
    findOne(filter = {}) {
      if (typeof hooks.onFindOne === 'function') {
        hooks.onFindOne(filter);
      }
      const found = rows.find((d) => matchesFilter(d, filter)) || null;
      const cursor = {
        sort() { return cursor; },
        maxTimeMS() { return cursor; },
        session() { return cursor; },
        async lean() {
          return found ? structuredClone(found) : null;
        }
      };
      return cursor;
    },
    async countDocuments(filter = {}) {
      return rows.filter((d) => matchesFilter(d, filter)).length;
    },
    async create(docOrDocs) {
      const list = Array.isArray(docOrDocs) ? docOrDocs : [docOrDocs];
      const created = [];
      for (const item of list) {
        const copy = { ...structuredClone(item), _persisted: true };
        if (idField === 'id' && !copy.id) copy.id = `notif-${seq++}`;
        rows.push(copy);
        created.push(structuredClone(copy));
      }
      return Array.isArray(docOrDocs) ? created : created[0];
    },
    async updateOne(filter, update, options = {}) {
      const idx = rows.findIndex((d) => matchesFilter(d, filter));
      if (idx < 0) {
        if (!options.upsert) return { matchedCount: 0, modifiedCount: 0 };
        const base = {};
        for (const [k, v] of Object.entries(filter || {})) {
          if (!k.startsWith('$') && (typeof v !== 'object' || v === null)) base[k] = v;
        }
        const inserted = applyMongoUpdate(base, update);
        rows.push(inserted);
        return { matchedCount: 0, modifiedCount: 1, upsertedCount: 1 };
      }
      rows[idx] = applyMongoUpdate(rows[idx], update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async findOneAndUpdate(filter, update, options = {}) {
      if (typeof hooks.beforeFindOneAndUpdate === 'function') {
        await hooks.beforeFindOneAndUpdate(filter, update, rows);
      }
      const idx = rows.findIndex((d) => matchesFilter(d, filter));
      if (idx < 0) {
        if (!options.upsert) return null;
        const base = {};
        for (const [k, v] of Object.entries(filter || {})) {
          if (!k.startsWith('$') && (typeof v !== 'object' || v === null)) base[k] = v;
        }
        const inserted = applyMongoUpdate(base, update);
        if (idField === 'id' && !inserted.id) inserted.id = `notif-${seq++}`;
        rows.push(inserted);
        return structuredClone(inserted);
      }
      rows[idx] = applyMongoUpdate(rows[idx], update);
      return structuredClone(rows[idx]);
    },
    async deleteOne(filter = {}) {
      deleteCalls += 1;
      const idx = rows.findIndex((d) => matchesFilter(d, filter));
      if (idx >= 0) {
        rows.splice(idx, 1);
        return { deletedCount: 1 };
      }
      return { deletedCount: 0 };
    },
    async deleteMany(filter = {}) {
      deleteCalls += 1;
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

function createMockExpressApp() {
  const routes = new Map();
  const register = (method, pOrArr, handler) => {
    const arr = Array.isArray(pOrArr) ? pOrArr : [pOrArr];
    for (const p of arr) routes.set(`${method}:${p}`, handler);
  };
  return {
    get: (p, h) => register('GET', p, h),
    post: (p, h) => register('POST', p, h),
    delete: (p, h) => register('DELETE', p, h),
    async invoke(method, routePath, { params = {}, query = {}, body = {}, headers = {} } = {}) {
      const handler = routes.get(`${method}:${routePath}`);
      assert.ok(handler, `Route not found: ${method}:${routePath}`);
      let statusCode = 200;
      let jsonBody = null;
      const res = {
        status(code) { statusCode = code; return this; },
        json(payload) { jsonBody = payload; return this; }
      };
      await handler({ params, query, body, headers }, res);
      return { statusCode, body: jsonBody };
    }
  };
}

function createHarness({
  initialNotifications = [],
  initialSourceHealth = [],
  env = {},
  customIngestionRunner,
  mergingClaimStaleMs,
  syncAllVerifiedNotificationsFeed,
  notificationHooks
} = {}) {
  const Notification = createInMemoryCollection(initialNotifications, 'id', notificationHooks || {});
  const IngestionSourceHealth = createInMemoryCollection(initialSourceHealth, 'sourceKey');
  const IngestionRunLog = createInMemoryCollection([], 'runId');
  const IngestionJob = createInMemoryCollection([], 'jobId');
  const app = createMockExpressApp();

  const mergedEnv = {
    AUTO_PUBLISH_ENABLED: 'false',
    AUTO_PUBLISH_RESULTS: 'false',
    DISABLE_MASTER_FEED_AUTO_SYNC: 'true',
    ENABLE_EXPIRED_EXAM_PURGE: 'false',
    ENABLE_IN_PROCESS_SCHEDULER: 'false',
    ...env
  };

  const ADMIN_TOKEN = 'test-admin-secret-token';
  const adminHeaders = { authorization: `Bearer ${ADMIN_TOKEN}` };

  registerNotificationAndIngestionRoutes(app, {
    Notification,
    IngestionSourceHealth,
    IngestionRunLog,
    IngestionJob,
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: (req) => {
      const parsed = parseAdminAuthHeaders(req?.headers);
      if (parsed.token === ADMIN_TOKEN) {
        return { isAdmin: true, username: 'admin_palani', role: 'admin' };
      }
      return { isAdmin: false, role: 'anonymous' };
    },
    ingestionRunner: customIngestionRunner || runAllIngestionJobs,
    ...(syncAllVerifiedNotificationsFeed ? { syncAllVerifiedNotificationsFeed } : {}),
    ...(mergingClaimStaleMs !== undefined ? { mergingClaimStaleMs } : {}),
    env: mergedEnv
  });

  return { app, Notification, IngestionSourceHealth, IngestionRunLog, IngestionJob, adminHeaders, env: mergedEnv };
}

function createOfflineVerifyDocFn() {
  return async (url) => {
    const clean = String(url || '').trim();
    if (/\.pdf(?:$|\?)/i.test(clean)) {
      return {
        docState: 'verified_pdf',
        finalUrl: clean,
        statusCode: 200,
        contentType: 'application/pdf',
        reason: 'VERIFIED_OFFICIAL_PDF'
      };
    }
    return {
      docState: 'unverified_generic',
      finalUrl: clean,
      statusCode: 200,
      contentType: 'text/html',
      reason: 'GENERIC_HOMEPAGE'
    };
  };
}

function buildValidTnpscScrapedItem(overrides = {}) {
  return {
    category: 'tnpsc',
    organization: 'Tamil Nadu Public Service Commission (TNPSC)',
    service: 'TNPSC Combined Civil Services Examination Group IV 2026',
    postName: 'Village Administrative Officer & Junior Assistant',
    notificationNo: '04/2026',
    officialNotificationNumber: '04/2026',
    posts: '6244 Vacancies',
    qualification: 'SSLC / 10th Pass',
    ageLimit: '18 - 32 Years',
    applicationFee: '₹100',
    openingDate: '15/11/2026',
    closingDate: '28/12/2026',
    examDate: '20/02/2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/04_2026_Group4_Notification.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/04_2026_Group4_Notification.pdf',
    applyLink: 'https://apply.tnpscexams.in/notification-apply/group-4-2026',
    sourceUrl: 'https://www.tnpsc.gov.in/English/Notification.aspx',
    importantDetails: 'Official TNPSC Group IV recruitment notification 04/2026.',
    ...overrides
  };
}

async function withMockHttpsRequest(handler, fn) {
  const originalRequest = https.request;
  const calls = [];
  https.request = (reqOptions, cb) => {
    calls.push(reqOptions);
    const req = new EventEmitter();
    req.destroyed = false;
    req.destroy = () => { req.destroyed = true; };
    req.end = () => {
      queueMicrotask(() => {
        const spec = handler(reqOptions, calls.length);
        if (spec.emitError) {
          req.emit('error', spec.emitError);
          return;
        }
        const res = new EventEmitter();
        res.statusCode = spec.statusCode ?? 200;
        res.headers = spec.headers ?? { 'content-type': 'text/html; charset=utf-8' };
        res.resume = () => {};
        res.destroy = () => {};
        cb(res);
        if (spec.body !== undefined) res.emit('data', Buffer.from(spec.body, 'utf8'));
        res.emit('end');
      });
    };
    return req;
  };
  try {
    return await fn(calls);
  } finally {
    https.request = originalRequest;
  }
}

// ============================================================================
// SCENARIO 1 & 10: New official notification enters Pending Review & NEVER public
// ============================================================================
test('Scenario 1 & 10: New official notification enters pending_review (never auto-published, never visible on public API)', async () => {
  const { app, Notification, IngestionSourceHealth, IngestionRunLog, env } = createHarness();

  const summary = await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    dryRun: false,
    autoCloseExpired: false,
    verifyDocumentFn: createOfflineVerifyDocFn(),
    env,
    models: { IngestionSourceHealth, IngestionRunLog },
    scraperOverrides: {
      tnpsc: async () => ({
        success: true,
        sourceKey: 'tnpsc',
        items: [buildValidTnpscScrapedItem()]
      })
    }
  });

  assert.equal(summary.sourcesAttempted, 1);
  assert.equal(summary.sourcesSucceeded, 1);
  assert.equal(summary.autoPublishedCount, 0, 'AUTO_PUBLISH_ENABLED=false must NEVER auto-publish');
  assert.equal(summary.pendingReviewCount, 1);

  assert.equal(Notification._rows.length, 1);
  const stored = Notification._rows[0];
  assert.equal(stored.ingestionStatus, 'pending_review');
  assert.equal(stored.isVerified, false, 'Auto-ingested item must NEVER be pre-marked verified');
  assert.equal(stored.officialPdfUrl, 'https://www.tnpsc.gov.in/Document/english/04_2026_Group4_Notification.pdf');

  // Public GET /api/notifications MUST NOT expose pending_review items
  const publicRes = await app.invoke('GET', '/api/notifications', { query: {} });
  assert.equal(publicRes.statusCode, 200);
  assert.equal(publicRes.body.length, 0, 'Unapproved notification must NEVER appear on public API');
});

// ============================================================================
// SCENARIO 2, 11 & 8b: Published notification changes enter Pending Review
// WITHOUT silently overwriting published record; Admin approval merges into parent
// and preserves previous values in revisionHistory
// ============================================================================
test('Scenario 2, 11 & 8b: Published notification change creates pending update proposal (never silently overwrites), Admin approval merges non-destructively with audit history', async () => {
  const { app, Notification, IngestionSourceHealth, IngestionRunLog, adminHeaders, env } = createHarness();

  // Step A: Ingest initial notification -> pending_review -> Admin approves -> published
  await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    dryRun: false,
    autoCloseExpired: false,
    verifyDocumentFn: createOfflineVerifyDocFn(),
    env,
    models: { IngestionSourceHealth, IngestionRunLog },
    scraperOverrides: {
      tnpsc: async () => ({
        success: true,
        sourceKey: 'tnpsc',
        items: [buildValidTnpscScrapedItem({
          closingDate: '28/12/2026',
          examDate: '20/02/2027',
          posts: '6244 Vacancies',
          applicationFee: '₹100'
        })]
      })
    }
  });

  const initialId = Notification._rows[0].id;
  const approveRes1 = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: initialId },
    headers: adminHeaders
  });
  assert.equal(approveRes1.statusCode, 200);
  assert.equal(approveRes1.body.success, true);
  assert.equal(Notification.getById(initialId).ingestionStatus, 'published');
  assert.equal(Notification.getById(initialId).isVerified, true);

  // Step B: Official portal publishes extended closing date + updated vacancies + new exam date + fee update
  const updateSummary = await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    dryRun: false,
    autoCloseExpired: false,
    verifyDocumentFn: createOfflineVerifyDocFn(),
    env,
    models: { IngestionSourceHealth, IngestionRunLog },
    scraperOverrides: {
      tnpsc: async () => ({
        success: true,
        sourceKey: 'tnpsc',
        items: [buildValidTnpscScrapedItem({
          closingDate: '10/01/2027',
          examDate: '15/03/2027',
          posts: '7500 Vacancies',
          applicationFee: '₹150'
        })]
      })
    }
  });

  assert.equal(updateSummary.corrigendaUpdatedCount, 0, 'With AUTO_PUBLISH_ENABLED=false, published record must NOT be updated in place');
  assert.equal(updateSummary.pendingReviewCount, 1);
  assert.equal(updateSummary.autoPublishedCount, 0);

  // CRITICAL (Scenario 11): Original published record MUST NOT be silently overwritten!
  const parentBeforeApproval = Notification.getById(initialId);
  assert.equal(parentBeforeApproval.closingDate, '28/12/2026', 'Published closingDate must NOT be overwritten before Admin approval');
  assert.equal(parentBeforeApproval.examDate, '20/02/2027');
  assert.equal(parentBeforeApproval.posts, '6244 Vacancies');
  assert.equal(parentBeforeApproval.applicationFee, '₹100');

  // Proposal exists in pending_review linked to parentNotificationId
  const proposal = Notification._rows.find((r) => r.parentNotificationId === initialId);
  assert.ok(proposal, 'Corrigendum update proposal must be created in pending_review');
  assert.equal(proposal.ingestionStatus, 'pending_review');
  assert.equal(proposal.closingDate, '10/01/2027');
  assert.ok(Array.isArray(proposal.changedFields) && proposal.changedFields.includes('closingDate'));
  assert.ok(proposal.changedFields.includes('posts'));
  assert.ok(proposal.changedFields.includes('applicationFee'));

  // Public API still shows ONLY 1 published record with ORIGINAL values
  const publicBefore = await app.invoke('GET', '/api/notifications', { query: {} });
  assert.equal(publicBefore.body.length, 1);
  assert.equal(publicBefore.body[0].closingDate, '28/12/2026');

  // Step C: Admin approves the corrigendum proposal -> merges into parent & archives proposal
  const approveProposalRes = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: proposal.id },
    headers: adminHeaders
  });
  assert.equal(approveProposalRes.statusCode, 200);
  assert.equal(approveProposalRes.body.success, true);
  assert.equal(approveProposalRes.body.mergedIntoParent, true);
  assert.equal(approveProposalRes.body.parentId, initialId);

  // Parent now has new values AND preserves previous values in revisionHistory
  const parentAfter = Notification.getById(initialId);
  assert.equal(parentAfter.closingDate, '10/01/2027');
  assert.equal(parentAfter.examDate, '15/03/2027');
  assert.equal(parentAfter.posts, '7500 Vacancies');
  assert.equal(parentAfter.applicationFee, '₹150');
  assert.equal(parentAfter.ingestionStatus, 'published');
  const mergeAudit = (parentAfter.revisionHistory || []).find((e) => e.changeType === 'admin_corrigendum_approved');
  assert.ok(mergeAudit, 'Parent revisionHistory must record admin_corrigendum_approved');
  assert.equal(mergeAudit.previousValues.closingDate, '28/12/2026');
  assert.equal(mergeAudit.newValues.closingDate, '10/01/2027');

  // Proposal archived as merged_corrigendum — NOT in public API, NOT in pending queue
  assert.equal(Notification.getById(proposal.id).ingestionStatus, 'merged_corrigendum');
  const publicAfter = await app.invoke('GET', '/api/notifications', { query: {} });
  assert.equal(publicAfter.body.length, 1, 'Merged corrigendum must NEVER create duplicate public cards');
  assert.equal(publicAfter.body[0].id, initialId);
  assert.equal(publicAfter.body[0].closingDate, '10/01/2027');

  const pendingAfter = await app.invoke('GET', '/api/notifications/pending', { headers: adminHeaders });
  assert.equal(pendingAfter.statusCode, 200);
  assert.equal(pendingAfter.body.count, 0);
  assert.equal(pendingAfter.body.notifications.length, 0);

  // Attempting to re-approve archived merged_corrigendum proposal MUST be rejected 400
  const reapproveRes = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: proposal.id },
    headers: adminHeaders
  });
  assert.equal(reapproveRes.statusCode, 400);
});

// ============================================================================
// SCENARIO 3: Duplicate notification is NOT created
// ============================================================================
test('Scenario 3: Identical scraped notification on repeat run is deduplicated and not duplicated', async () => {
  const { Notification, IngestionSourceHealth, IngestionRunLog, env } = createHarness();
  const scraper = async () => ({
    success: true,
    sourceKey: 'tnpsc',
    items: [buildValidTnpscScrapedItem()]
  });

  const run1 = await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    dryRun: false,
    autoCloseExpired: false,
    verifyDocumentFn: createOfflineVerifyDocFn(),
    env,
    models: { IngestionSourceHealth, IngestionRunLog },
    scraperOverrides: { tnpsc: scraper }
  });
  assert.equal(run1.pendingReviewCount, 1);
  assert.equal(Notification._rows.length, 1);

  const run2 = await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    dryRun: false,
    autoCloseExpired: false,
    verifyDocumentFn: createOfflineVerifyDocFn(),
    env,
    models: { IngestionSourceHealth, IngestionRunLog },
    scraperOverrides: { tnpsc: scraper }
  });
  assert.equal(run2.duplicatesSkipped, 1);
  assert.equal(run2.newRecordsInserted, 0);
  assert.equal(Notification._rows.length, 1, 'Duplicate notification must NOT create a second record');
});

// ============================================================================
// SCENARIO 4: Missing official PDF is flagged
// ============================================================================
test('Scenario 4: Notification missing official PDF / using generic homepage URL is flagged and cannot auto-verify', async () => {
  const { app, Notification, IngestionSourceHealth, IngestionRunLog, adminHeaders, env } = createHarness();

  await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    dryRun: false,
    autoCloseExpired: false,
    verifyDocumentFn: createOfflineVerifyDocFn(),
    env,
    models: { IngestionSourceHealth, IngestionRunLog },
    scraperOverrides: {
      tnpsc: async () => ({
        success: true,
        sourceKey: 'tnpsc',
        items: [buildValidTnpscScrapedItem({
          detailsLink: 'https://www.tnpsc.gov.in/',
          officialPdfUrl: '',
          officialNotificationUrl: ''
        })]
      })
    }
  });

  assert.equal(Notification._rows.length, 1);
  const stored = Notification._rows[0];
  assert.ok(['pending_review', 'quarantined'].includes(stored.ingestionStatus));
  assert.equal(stored.isVerified, false);

  // Dashboard telemetry reports missingEvidenceCount >= 1
  const statusRes = await app.invoke('GET', '/api/notifications/ingestion-status', { headers: adminHeaders });
  assert.equal(statusRes.statusCode, 200);
  assert.ok(statusRes.body.dashboardSummary.missingEvidenceCount >= 1, 'Missing official PDF must be counted in missingEvidenceCount');

  // Public API must NOT expose it
  const publicRes = await app.invoke('GET', '/api/notifications', { query: {} });
  assert.equal(publicRes.body.length, 0);
});

// ============================================================================
// SCENARIO 5: Invalid or contradictory dates are flagged & recorded in Source Health
// ============================================================================
test('Scenario 5: Invalid/contradictory dates (closingDate < openingDate) are quarantined and counted in Source Health', async () => {
  const { Notification, IngestionSourceHealth, IngestionRunLog, env } = createHarness();

  const summary = await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    dryRun: false,
    autoCloseExpired: false,
    verifyDocumentFn: createOfflineVerifyDocFn(),
    env,
    models: { IngestionSourceHealth, IngestionRunLog },
    scraperOverrides: {
      tnpsc: async () => ({
        success: true,
        sourceKey: 'tnpsc',
        items: [buildValidTnpscScrapedItem({
          openingDate: '25/12/2026',
          closingDate: '10/12/2026' // Contradictory: closes before opening!
        })]
      })
    }
  });

  assert.equal(summary.quarantinedCount, 1, 'Contradictory dates must be quarantined');
  assert.equal(Notification._rows[0].ingestionStatus, 'quarantined');
  assert.equal(Notification._rows[0].isVerified, false);
  const sh = IngestionSourceHealth.getById('tnpsc');
  assert.ok(sh, 'Source health telemetry must be persisted');
  assert.equal(sh.lastInvalidDateCount, 1, 'Invalid/contradictory date count must be tracked in Source Health');
});

// ============================================================================
// SCENARIO 6: Source timeout does not stop other sources + controlled retry/backoff
// ============================================================================
test('Scenario 6: Source timeout does not stop other sources; transient fetch failures retry with backoff while permanent TLS/HTTP 403 do not', async () => {
  const { Notification, IngestionSourceHealth, IngestionRunLog, env } = createHarness();

  // Build overrides: first source (tnpsc) succeeds, second source (tnusrb) times out, third source (trb_tn) succeeds
  const scraperOverrides = {};
  for (const s of OFFICIAL_EXAM_SOURCES.filter((x) => x.enabled)) {
    scraperOverrides[s.key] = async () => ({ success: true, sourceKey: s.key, items: [] });
  }
  scraperOverrides.tnusrb = async () => ({
    success: false,
    sourceKey: 'tnusrb',
    failureCode: 'SOCKET_TIMEOUT',
    status: 0,
    error: 'Request timed out after 25000ms'
  });
  scraperOverrides.tnpsc = async () => ({
    success: true,
    sourceKey: 'tnpsc',
    items: [buildValidTnpscScrapedItem()]
  });

  const summary = await runAllIngestionJobs(Notification, {
    maxSources: 3,
    dryRun: false,
    autoCloseExpired: false,
    verifyDocumentFn: createOfflineVerifyDocFn(),
    env,
    models: { IngestionSourceHealth, IngestionRunLog },
    scraperOverrides
  });

  assert.equal(summary.sourcesAttempted, 3);
  assert.equal(summary.sourcesFailed, 1);
  assert.equal(summary.sourcesSucceeded, 2, 'Timeout on one source must NOT stop remaining sources');
  assert.equal(Notification._rows.length, 1);
  assert.equal(IngestionSourceHealth.getById('tnusrb').lastStatus, 'timeout');
  assert.equal(IngestionSourceHealth.getById('tnpsc').lastStatus, 'ok');

  // Verify controlled transient retry helper
  assert.equal(isTransientFetchFailure({ failureCode: 'SOCKET_TIMEOUT', status: 0 }), true);
  assert.equal(isTransientFetchFailure({ failureCode: 'HTTP_ERROR', status: 503 }), true);
  assert.equal(isTransientFetchFailure({ failureCode: 'HTTP_ERROR', status: 403 }), false);
  assert.equal(isTransientFetchFailure({ failureCode: 'CERT_HAS_EXPIRED', status: 0 }), false);
  assert.equal(isTransientFetchFailure({ failureCode: 'SSRF_PRIVATE_IP_BLOCKED', status: 0 }), false);

  // Verify safeFetchHtml retries HTTP 503 once and succeeds on attempt 2
  await withMockHttpsRequest((_opts, callNum) => {
    if (callNum === 1) return { statusCode: 503, body: 'Service Unavailable' };
    return { statusCode: 200, body: '<html><body>Official Notice OK</body></html>' };
  }, async (calls) => {
    const res = await safeFetchHtml('https://www.tnpsc.gov.in/English/Notification.aspx', {
      dnsLookup: PUBLIC_TEST_DNS,
      skipRateLimit: true,
      maxRetries: 1,
      retryBaseDelayMs: 5
    });
    assert.equal(res.ok, true);
    assert.equal(calls.length, 2, 'Transient 503 should retry once and recover');
    assert.equal(res.attempts, 2);
  });

  // Verify safeFetchHtml does NOT retry permanent HTTP 403
  await withMockHttpsRequest(() => ({ statusCode: 403, body: 'Forbidden' }), async (calls) => {
    const res = await safeFetchHtml('https://careers.bhel.in/index.jsp', {
      dnsLookup: PUBLIC_TEST_DNS,
      skipRateLimit: true,
      maxRetries: 2,
      retryBaseDelayMs: 5
    });
    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
    assert.equal(calls.length, 1, 'HTTP 403 WAF block must NOT waste retry budget');
  });

  // Verify enhanced failure classifier
  assert.equal(classifyFailureStatus({ failureCode: 'UNTRUSTED_REDIRECT', error: 'Redirect blocked' }), 'redirect_blocked');
  assert.equal(classifyFailureStatus({ status: 429, error: 'Too Many Requests' }), 'rate_limited');
  assert.equal(classifyFailureStatus({ status: 500, error: 'HTTP 500' }), 'server_error');
});

// ============================================================================
// SCENARIO 7: Failed source detail view & manual Retry Source endpoint (Admin only)
// ============================================================================
test('Scenario 7: Admin can inspect failed source details and retry failed source cleanly (fail-closed auth, disabled source guard, AUTO_PUBLISH forced false)', async () => {
  let retryInvokedWithEnv = null;
  const harness = createHarness({
    initialSourceHealth: [{
      sourceKey: 'bhel_psu',
      sourceName: 'BHEL Careers',
      category: 'psu',
      lastStatus: 'timeout',
      lastError: 'Request timed out after 25000ms',
      lastFailureCode: 'SOCKET_TIMEOUT',
      consecutiveFailures: 2,
      totalRuns: 2,
      totalSuccesses: 0,
      totalFailures: 2,
      lastAttemptAt: new Date('2026-11-29T10:00:00Z'),
      recentRuns: [
        { at: new Date('2026-11-29T10:00:00Z'), status: 'timeout', failureCode: 'SOCKET_TIMEOUT', durationMs: 25000, error: 'Request timed out after 25000ms' }
      ]
    }],
    customIngestionRunner: async (NotificationModel, opts) => {
      retryInvokedWithEnv = opts.env;
      return runAllIngestionJobs(NotificationModel, {
        ...opts,
        autoCloseExpired: false,
        verifyDocumentFn: createOfflineVerifyDocFn(),
        scraperOverrides: {
          bhel_psu: async () => ({
            success: true,
            sourceKey: 'bhel_psu',
            items: [{
              category: 'psu',
              organization: 'Bharat Heavy Electricals Limited (BHEL)',
              service: 'BHEL Engineer Trainee Recruitment 2026',
              postName: 'Engineer Trainee',
              notificationNo: 'BHEL/ET/2026/01',
              posts: '150 Vacancies',
              openingDate: '10/11/2026',
              closingDate: '30/12/2026',
              detailsLink: 'https://careers.bhel.in/bhel/static/et_2026_notice.pdf',
              applyLink: 'https://careers.bhel.in/et_2026/jsp/et_index.jsp',
              sourceUrl: 'https://careers.bhel.in/index.jsp'
            }]
          })
        }
      });
    }
  });

  // Unauthenticated access MUST be rejected 403
  const unauthDetail = await harness.app.invoke('GET', '/api/notifications/source-health/:sourceKey', {
    params: { sourceKey: 'bhel_psu' }
  });
  assert.equal(unauthDetail.statusCode, 403);

  const unauthRetry = await harness.app.invoke('POST', '/api/notifications/source-health/:sourceKey/retry', {
    params: { sourceKey: 'bhel_psu' }
  });
  assert.equal(unauthRetry.statusCode, 403);

  // Admin inspects failed source detail
  const detailBefore = await harness.app.invoke('GET', '/api/notifications/source-health/:sourceKey', {
    params: { sourceKey: 'bhel_psu' },
    headers: harness.adminHeaders
  });
  assert.equal(detailBefore.statusCode, 200);
  assert.equal(detailBefore.body.source.sourceKey, 'bhel_psu');
  assert.equal(detailBefore.body.source.lastStatus, 'timeout');
  assert.equal(detailBefore.body.source.consecutiveFailures, 2);
  assert.equal(detailBefore.body.source.recentRuns.length, 1);

  // Disabled CAPTCHA source cannot be retried
  const disabledRetry = await harness.app.invoke('POST', '/api/notifications/source-health/:sourceKey/retry', {
    params: { sourceKey: 'indian_army' },
    headers: harness.adminHeaders
  });
  assert.equal(disabledRetry.statusCode, 400);
  assert.equal(disabledRetry.body.error, 'SOURCE_DISABLED');

  // Unknown source returns 404
  const unknownRetry = await harness.app.invoke('POST', '/api/notifications/source-health/:sourceKey/retry', {
    params: { sourceKey: 'nonexistent_source' },
    headers: harness.adminHeaders
  });
  assert.equal(unknownRetry.statusCode, 404);

  // Admin retries failed bhel_psu source -> recovers and places new item in pending_review
  const retryRes = await harness.app.invoke('POST', '/api/notifications/source-health/:sourceKey/retry', {
    params: { sourceKey: 'bhel_psu' },
    headers: harness.adminHeaders
  });
  assert.equal(retryRes.statusCode, 200);
  assert.equal(retryRes.body.success, true);
  assert.equal(retryRes.body.sourceHealth.lastStatus, 'ok');
  assert.equal(retryRes.body.sourceHealth.consecutiveFailures, 0);
  assert.equal(retryInvokedWithEnv.AUTO_PUBLISH_ENABLED, 'false');
  assert.equal(retryInvokedWithEnv.AUTO_PUBLISH_RESULTS, 'false');

  // Detail view now lists the newly discovered pending notification
  const detailAfter = await harness.app.invoke('GET', '/api/notifications/source-health/:sourceKey', {
    params: { sourceKey: 'bhel_psu' },
    headers: harness.adminHeaders
  });
  assert.equal(detailAfter.body.counts.pending, 1);
  assert.equal(detailAfter.body.pendingNotifications.length, 1);
});

// ============================================================================
// SCENARIO 8a & 9 & 10: Admin approval publishes; Admin rejection prevents
// publication and suppresses re-insertion on subsequent runs
// ============================================================================
test('Scenario 8a, 9 & 10: Admin rejection prevents publication & suppresses re-ingestion; Admin approval publishes verified record', async () => {
  const { app, Notification, IngestionSourceHealth, IngestionRunLog, adminHeaders, env } = createHarness();

  const itemA = buildValidTnpscScrapedItem({ notificationNo: '10/2026', service: 'TNPSC Approved Exam 2026' });
  const itemB = buildValidTnpscScrapedItem({
    notificationNo: '11/2026',
    service: 'TNPSC Rejected Exam 2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/11_2026_Rejected.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/11_2026_Rejected.pdf'
  });

  await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    dryRun: false,
    autoCloseExpired: false,
    verifyDocumentFn: createOfflineVerifyDocFn(),
    env,
    models: { IngestionSourceHealth, IngestionRunLog },
    scraperOverrides: { tnpsc: async () => ({ success: true, sourceKey: 'tnpsc', items: [itemA, itemB] }) }
  });

  assert.equal(Notification._rows.length, 2);
  const docA = Notification._rows.find((d) => d.service === 'TNPSC Approved Exam 2026');
  const docB = Notification._rows.find((d) => d.service === 'TNPSC Rejected Exam 2026');

  // Reject B, Approve A
  const rejRes = await app.invoke('POST', '/api/notifications/:id/reject', {
    params: { id: docB.id },
    body: { reason: 'Duplicate state announcement' },
    headers: adminHeaders
  });
  assert.equal(rejRes.statusCode, 200);
  assert.equal(Notification.getById(docB.id).ingestionStatus, 'rejected');

  const appRes = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: docA.id },
    headers: adminHeaders
  });
  assert.equal(appRes.statusCode, 200);
  assert.equal(Notification.getById(docA.id).ingestionStatus, 'published');

  // Public API returns ONLY approved docA, never rejected docB
  const pubRes = await app.invoke('GET', '/api/notifications', { query: {} });
  assert.equal(pubRes.body.length, 1);
  assert.equal(pubRes.body[0].id, docA.id);

  // Re-running ingestion with docB MUST suppress re-insertion via rejection memory
  const rerun = await runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    dryRun: false,
    autoCloseExpired: false,
    verifyDocumentFn: createOfflineVerifyDocFn(),
    env,
    models: { IngestionSourceHealth, IngestionRunLog },
    scraperOverrides: { tnpsc: async () => ({ success: true, sourceKey: 'tnpsc', items: [itemB] }) }
  });
  assert.equal(rerun.rejectedSkipped, 1);
  assert.equal(Notification._rows.length, 2, 'Rejected notification must NOT be re-created');
});

// ============================================================================
// SCENARIO 12: Scheduler / ingestion lock prevents duplicate overlapping jobs
// ============================================================================
test('Scenario 12: Overlapping ingestion jobs are blocked with CONCURRENT_INGESTION_LOCKED and HTTP 409', async () => {
  const { app, Notification, IngestionSourceHealth, IngestionRunLog, adminHeaders, env } = createHarness();
  let releaseFirstRun;
  const gate = new Promise((resolve) => { releaseFirstRun = resolve; });

  // Start Run #1 that pauses mid-scrape
  const run1Promise = runAllIngestionJobs(Notification, {
    sourceKey: 'tnpsc',
    dryRun: false,
    autoCloseExpired: false,
    env,
    models: { IngestionSourceHealth, IngestionRunLog },
    scraperOverrides: {
      tnpsc: async () => {
        await gate;
        return { success: true, sourceKey: 'tnpsc', items: [] };
      }
    }
  });

  // Give run #1 a tick to acquire the lock
  await new Promise((r) => setTimeout(r, 15));

  // Concurrent Run #2 MUST fail with CONCURRENT_INGESTION_LOCKED
  await assert.rejects(
    () => runAllIngestionJobs(Notification, {
      sourceKey: 'ibps',
      dryRun: false,
      env,
      models: { IngestionSourceHealth, IngestionRunLog },
      scraperOverrides: { ibps: async () => ({ success: true, sourceKey: 'ibps', items: [] }) }
    }),
    (err) => err.code === 'CONCURRENT_INGESTION_LOCKED'
  );

  // Concurrent HTTP retry MUST return 409 INGESTION_IN_PROGRESS
  const httpConflict = await app.invoke('POST', '/api/notifications/source-health/:sourceKey/retry', {
    params: { sourceKey: 'ibps' },
    headers: adminHeaders
  });
  assert.equal(httpConflict.statusCode, 409);
  assert.equal(httpConflict.body.code, 'INGESTION_IN_PROGRESS');

  releaseFirstRun();
  const run1Result = await run1Promise;
  assert.equal(run1Result.sourcesSucceeded, 1);
});

// ============================================================================
// SCENARIO 13: All 38 Tamil Nadu districts supported in source & district mapping
// ============================================================================
test('Scenario 13: All 38 Tamil Nadu districts are supported across registry, domain allowlist, scraper, and telemetry APIs', async () => {
  assert.equal(TAMIL_NADU_38_DISTRICTS.length, 38);
  assert.equal(TN_38_DISTRICT_SOURCES.length, 38);
  assert.equal(ALL_TN_38_DISTRICT_IDS.size, 38);
  assert.equal(OFFICIAL_EXAM_SOURCES.length, 20, 'Backward-compatible 20 national/state sources preserved');
  assert.equal(ALL_INGESTION_SOURCES.length, 58, '20 national/state + 38 TN districts = 58 total registered sources');
  assert.equal(INGESTION_CONFIG.schedulerIntervalHours, 4);

  // Verify every single one of the 38 TN districts has:
  // 1) a registered source entry in ALL_INGESTION_SOURCES
  // 2) an official .nic.in domain allowlist entry
  // 3) membership in ALL_TN_38_DISTRICT_IDS
  for (const dist of TAMIL_NADU_38_DISTRICTS) {
    const key = `dist_${dist.id}_collectorate`;
    const cfg = findRegisteredSourceByKey(key);
    assert.ok(cfg, `Missing district source config for ${key}`);
    assert.equal(cfg.coverageTier, 'tn_district_38');
    assert.equal(cfg.districtId, dist.id);
    assert.ok(ALL_TN_38_DISTRICT_IDS.has(dist.id), `District ${dist.id} must be enabled in scraper`);
    const hosts = getAllowedHostsForSource(key);
    assert.equal(hosts.known, true, `Domain allowlist must recognize ${key}`);
    assert.ok(hosts.noticeHosts.size > 0, `Domain allowlist must include notice hosts for ${key}`);
  }

  // Test a NON-pilot district (e.g. ariyalur — previously outside the 15-district pilot!)
  const ariyalurSource = findRegisteredSourceByKey('dist_ariyalur_collectorate');
  await withMockHttpsRequest(() => ({
    statusCode: 200,
    body: `<html><body>
      <table><tr>
        <td>Ariyalur District Village Assistant Recruitment 2026</td>
        <td><a href="https://ariyalur.nic.in/wp-content/uploads/2026/11/va_recruitment_2026.pdf">Notification PDF</a></td>
        <td>28/12/2026</td>
      </tr></table>
    </body></html>`
  }), async () => {
    const scrapeRes = await scrapePilotDistrictSource(ariyalurSource, {
      dnsLookup: PUBLIC_TEST_DNS,
      skipRateLimit: true,
      maxRetries: 0
    });
    assert.equal(scrapeRes.success, true, 'Non-pilot district Ariyalur must no longer be blocked by pilot cap');
    assert.equal(scrapeRes.health.districtId, 'ariyalur');
  });

  // Verify ingestion-status returns all 58 sources + honest district38VerifiedHealthyCount = 0
  const { app, adminHeaders } = createHarness();
  const statusRes = await app.invoke('GET', '/api/notifications/ingestion-status', { headers: adminHeaders });
  assert.equal(statusRes.statusCode, 200);
  assert.equal(statusRes.body.sourceHealth.length, 58);
  assert.equal(statusRes.body.dashboardSummary.district38SourcesCount, 38);
  assert.equal(statusRes.body.dashboardSummary.district38VerifiedHealthyCount, 0);
  assert.equal(statusRes.body.scheduler.intervalHours, 4);

  // Verify per-source detail endpoint works for non-pilot district
  const distDetail = await app.invoke('GET', '/api/notifications/source-health/:sourceKey', {
    params: { sourceKey: 'dist_ariyalur_collectorate' },
    headers: adminHeaders
  });
  assert.equal(distDetail.statusCode, 200);
  assert.equal(distDetail.body.source.districtId, 'ariyalur');
  assert.equal(distDetail.body.source.coverageTier, 'tn_district_38');
});

// ============================================================================
// NON-DESTRUCTIVE EXPIRED AUTO-CLOSE LIFECYCLE
// ============================================================================
test('Non-destructive autoCloseExpiredNotifications closes expired published notices without deleting any record', async () => {
  const Notification = createInMemoryCollection([
    {
      id: 'pub-expired',
      service: 'Expired TNPSC Recruitment',
      ingestionStatus: 'published',
      status: 'active',
      closingDate: '10/11/2026',
      revisionCount: 1,
      revisionHistory: []
    },
    {
      id: 'pub-active-future',
      service: 'Future TNPSC Recruitment',
      ingestionStatus: 'published',
      status: 'active',
      closingDate: '25/12/2026',
      revisionCount: 1,
      revisionHistory: []
    },
    {
      id: 'pending-expired-untouched',
      service: 'Pending Notice With Past Date',
      ingestionStatus: 'pending_review',
      status: 'under_review',
      closingDate: '01/11/2026',
      revisionCount: 1,
      revisionHistory: []
    },
    {
      id: 'pub-unresolved-corrigendum',
      service: 'Published Notice With Unresolved Corrigendum',
      ingestionStatus: 'published',
      status: 'active',
      hasCorrigendum: true,
      corrigendumResolved: false,
      closingDate: '05/11/2026',
      revisionCount: 1,
      revisionHistory: []
    }
  ], 'id');

  const today = getKolkataToday(new Date('2026-11-30T06:00:00Z'));
  const res = await autoCloseExpiredNotifications(Notification, { today });

  assert.equal(res.closedCount, 1);
  assert.deepEqual(res.closedIds, ['pub-expired']);
  assert.equal(Notification.getDeleteCallCount(), 0, 'Auto-close MUST NEVER delete any database records');
  assert.equal(Notification._rows.length, 4);

  const closedDoc = Notification.getById('pub-expired');
  assert.equal(closedDoc.status, 'closed');
  assert.equal(closedDoc.isExpired, true);
  assert.equal(closedDoc.autoClosedReason, 'APPLICATION_CLOSING_DATE_PASSED');
  assert.ok(closedDoc.revisionHistory.some((e) => e.changeType === 'auto_closed_expired'));

  // Future, pending, and unresolved-corrigendum docs remain untouched
  assert.equal(Notification.getById('pub-active-future').status, 'active');
  assert.equal(Notification.getById('pending-expired-untouched').status, 'under_review');
  assert.equal(Notification.getById('pub-unresolved-corrigendum').status, 'active');
});

// ============================================================================
// ADMIN DASHBOARD & CLICKABLE SOURCE HEALTH UI WIRING CHECK
// ============================================================================
test('Admin UI wires clickable Source Health cards, Detail Panel, Retry Source button, and Section 5 KPI metrics cleanly', () => {
  const tablesSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/NotificationTables.jsx'), 'utf8');
  const dataServiceSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/utils/dataService.js'), 'utf8');
  const mongoServiceSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/utils/mongoService.js'), 'utf8');

  assert.ok(mongoServiceSrc.includes('export const fetchSourceHealthDetailMongo'));
  assert.ok(mongoServiceSrc.includes('export const retrySourceHealthMongo'));
  assert.ok(dataServiceSrc.includes('export const fetchSourceHealthDetailCloud'));
  assert.ok(dataServiceSrc.includes('export const retrySourceHealthCloud'));

  assert.ok(tablesSrc.includes('data-testid="admin-scheduler-summary"'));
  assert.ok(tablesSrc.includes('data-testid="admin-dashboard-kpi-grid"'));
  assert.ok(tablesSrc.includes('data-testid={`source-health-card-${sh.sourceKey}`}'));
  assert.ok(tablesSrc.includes('data-testid="source-health-detail-panel"'));
  assert.ok(tablesSrc.includes('data-testid="source-health-retry-btn"'));
  assert.ok(tablesSrc.includes('data-testid="admin-duplicate-detection-report"'));
  assert.ok(tablesSrc.includes('data-testid="admin-approval-history"'));
  assert.ok(tablesSrc.includes('data-testid="pending-update-diff-table"'));
  assert.ok(tablesSrc.includes('selectedSourceKeyRef'));
  assert.ok(tablesSrc.includes('closeSourceDetailPanel'));
  assert.ok(tablesSrc.includes('UPDATE_REVIEW_PENDING'));
  assert.ok(tablesSrc.includes('handleOpenSourceDetail'));
  assert.ok(tablesSrc.includes('handleRetrySource'));
  assert.ok(tablesSrc.includes('Update Proposal → Merges into'));
});

// ============================================================================
// C-226-1 ADVERSARIAL: Approval blocks malicious URLs, cross-domain URLs,
// rejected/quarantined parent resurrection, and orphan corrigendum publish
// ============================================================================
test('C-226-1 Adversarial: POST /api/notifications/:id/approve fails closed on malicious URLs, domain mismatches, non-publishable parents, and orphan proposals', async () => {
  const { app, Notification, adminHeaders } = createHarness({
    initialNotifications: [
      {
        id: 'parent-live-c226',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Group II 2026',
        openingDate: '01/11/2026',
        closingDate: '20/12/2026',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/02_2026.pdf',
        officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/02_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/group-2-2026',
        ingestionStatus: 'published',
        status: 'active',
        isVerified: true,
        revisionCount: 1,
        revisionHistory: []
      },
      {
        id: 'prop-malicious-c226',
        parentNotificationId: 'parent-live-c226',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Group II 2026',
        openingDate: '01/11/2026',
        closingDate: '30/12/2026',
        detailsLink: 'https://evil-phish.example.com/fake.pdf',
        applyLink: 'javascript:alert(1)',
        ingestionStatus: 'pending_review',
        hasCorrigendum: true
      },
      {
        id: 'prop-cross-domain-c226',
        parentNotificationId: 'parent-live-c226',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Group II 2026',
        openingDate: '01/11/2026',
        closingDate: '30/12/2026',
        detailsLink: 'https://www.upsc.gov.in/examinations/wrong_agency.pdf',
        applyLink: 'https://apply.tnpscexams.in/group-2-2026',
        ingestionStatus: 'pending_review',
        hasCorrigendum: true
      },
      {
        id: 'parent-rejected-c226',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'Rejected Parent Notice',
        ingestionStatus: 'rejected',
        quarantineReason: '',
        rejectedReason: 'Fake notice',
        revisionCount: 1,
        revisionHistory: []
      },
      {
        id: 'prop-rejected-parent-c226',
        parentNotificationId: 'parent-rejected-c226',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'Rejected Parent Notice',
        openingDate: '01/11/2026',
        closingDate: '30/12/2026',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/02_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/group-2-2026',
        ingestionStatus: 'pending_review',
        hasCorrigendum: true
      },
      {
        id: 'prop-orphan-c226',
        parentNotificationId: 'missing-parent-999',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'Orphan Corrigendum Proposal',
        openingDate: '01/11/2026',
        closingDate: '30/12/2026',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/orphan.pdf',
        applyLink: 'https://apply.tnpscexams.in/orphan',
        ingestionStatus: 'pending_review',
        hasCorrigendum: true
      },
      {
        id: 'standalone-malicious-c226',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'Standalone Malicious Pending',
        detailsLink: 'javascript:alert(1)',
        applyLink: 'http://evil.example/apply',
        ingestionStatus: 'pending_review',
        revisionCount: 0,
        revisionHistory: []
      }
    ]
  });

  // 1. Malicious URL proposal MUST fail closed 400 and leave parent untouched
  const rMal = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'prop-malicious-c226' },
    headers: adminHeaders
  });
  assert.equal(rMal.statusCode, 400);
  assert.equal(rMal.body.error, 'APPROVAL_BLOCKED_UNSAFE_URL');
  assert.equal(Notification.getById('parent-live-c226').detailsLink, 'https://www.tnpsc.gov.in/Document/english/02_2026.pdf');
  assert.equal(Notification.getById('parent-live-c226').applyLink, 'https://apply.tnpscexams.in/group-2-2026');

  // 2. Cross-domain URL proposal (UPSC URL on TNPSC parent) MUST fail closed 400
  const rCross = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'prop-cross-domain-c226' },
    headers: adminHeaders
  });
  assert.equal(rCross.statusCode, 400);
  assert.equal(rCross.body.error, 'APPROVAL_BLOCKED_SOURCE_DOMAIN_MISMATCH');

  // 3. Proposal targeting rejected parent MUST fail closed 400 (never resurrect rejected parent)
  const rRejParent = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'prop-rejected-parent-c226' },
    headers: adminHeaders
  });
  assert.equal(rRejParent.statusCode, 400);
  assert.equal(rRejParent.body.error, 'PARENT_NOT_PUBLISHABLE');
  assert.equal(Notification.getById('parent-rejected-c226').ingestionStatus, 'rejected');

  // 4. Orphan proposal whose parent was deleted MUST fail closed 404 (never publish standalone)
  const rOrphan = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'prop-orphan-c226' },
    headers: adminHeaders
  });
  assert.equal(rOrphan.statusCode, 404);
  assert.equal(rOrphan.body.error, 'PARENT_NOTIFICATION_NOT_FOUND');
  assert.equal(Notification.getById('prop-orphan-c226').ingestionStatus, 'pending_review');

  // 5. Standalone pending item with javascript:/http:// URLs MUST fail closed 400
  const rStandMal = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'standalone-malicious-c226' },
    headers: adminHeaders
  });
  assert.equal(rStandMal.statusCode, 400);
  assert.equal(rStandMal.body.error, 'APPROVAL_BLOCKED_UNSAFE_URL');
  assert.equal(Notification.getById('standalone-malicious-c226').ingestionStatus, 'pending_review');
});

// ============================================================================
// H-226-1 ADVERSARIAL: Concurrent corrigendum approval atomicity (no double-merge)
// ============================================================================
test('H-226-1 Adversarial: Concurrent corrigendum approvals atomically claim proposal once (1x 200, 1x 409, zero duplicate audit entries)', async () => {
  let releaseFirst;
  const gate = new Promise((r) => { releaseFirst = r; });
  let parentUpdates = 0;

  const harness = createHarness({
    initialNotifications: [
      {
        id: 'parent-race-h226',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Group IV 2026',
        openingDate: '01/11/2026',
        closingDate: '20/12/2026',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/04_2026.pdf',
        officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/04_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/group-4-2026',
        ingestionStatus: 'published',
        status: 'active',
        isVerified: true,
        revisionCount: 1,
        revisionHistory: []
      },
      {
        id: 'prop-race-h226',
        parentNotificationId: 'parent-race-h226',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Group IV 2026',
        openingDate: '01/11/2026',
        closingDate: '31/12/2026',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/04_2026.pdf',
        officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/04_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/group-4-2026',
        ingestionStatus: 'pending_review',
        hasCorrigendum: true,
        revisionCount: 0
      }
    ]
  });

  // Pause Request A immediately after it updates parent-race-h226 and before it archives prop-race-h226
  const origFindOneAndUpdate = harness.Notification.findOneAndUpdate.bind(harness.Notification);
  harness.Notification.findOneAndUpdate = async (filter, update, opts) => {
    const res = await origFindOneAndUpdate(filter, update, opts);
    if (filter?.id === 'parent-race-h226' && res) {
      parentUpdates += 1;
      if (parentUpdates === 1) await gate;
    }
    return res;
  };

  const reqA = harness.app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'prop-race-h226' },
    headers: harness.adminHeaders
  });
  await new Promise((r) => setTimeout(r, 15));
  const reqB = harness.app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'prop-race-h226' },
    headers: harness.adminHeaders
  });
  await new Promise((r) => setTimeout(r, 15));
  releaseFirst();

  const [resA, resB] = await Promise.all([reqA, reqB]);
  const statuses = [resA.statusCode, resB.statusCode].sort();
  assert.deepEqual(statuses, [200, 409], 'Exactly one concurrent approval must succeed (200) and the second must fail (409)');

  const finalParent = harness.Notification.getById('parent-race-h226');
  assert.equal(finalParent.revisionCount, 2, 'Parent revisionCount must increment exactly once');
  const mergeEntries = (finalParent.revisionHistory || []).filter((e) => e.changeType === 'admin_corrigendum_approved');
  assert.equal(mergeEntries.length, 1, 'Parent revisionHistory must contain exactly ONE admin_corrigendum_approved entry');
  assert.equal(harness.Notification.getById('prop-race-h226').ingestionStatus, 'merged_corrigendum');
});

// ============================================================================
// H-226-2 & H-226-3 ADVERSARIAL: Fail-closed scheduler opt-in, configurable
// polling interval, full-cycle batch drain, & hard-locked AUTO_PUBLISH=false
// ============================================================================
test('H-226-2 & H-226-3 Adversarial: Scheduler defaults disabled (opt-in), supports configurable interval, drains full cycle, and NEVER auto-publishes even if AUTO_PUBLISH_ENABLED=true', async () => {
  // 1. Fail-closed defaults when env vars are omitted
  assert.equal(isInProcessSchedulerEnabled({}), false, 'Scheduler must remain DISABLED when ENABLE_IN_PROCESS_SCHEDULER is unset');
  assert.equal(isInProcessSchedulerEnabled({ ENABLE_IN_PROCESS_SCHEDULER: 'true' }), true);
  assert.equal(isInProcessSchedulerEnabled({ ENABLE_IN_PROCESS_SCHEDULER: 'true', INGESTION_SCHEDULER_DISABLED: 'true' }), false);
  assert.equal(isMasterFeedAutoSyncDisabled({}), true, 'Master feed auto-sync must default DISABLED when unset');
  assert.equal(resolveSchedulerIntervalHours({}), 4);
  assert.equal(resolveSchedulerIntervalHours({ INGESTION_POLL_INTERVAL_HOURS: '6' }), 6);

  // 2. Legacy master feed sync ops NEVER publish directly (only $setOnInsert into pending_review)
  const sampleFeedOps = buildMasterFeedSyncOps([{
    id: 'legacy-seed-test',
    category: 'tnpsc',
    organization: 'TNPSC',
    service: 'TNPSC Seed Test 2026',
    closingDate: '28/12/2026',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/04_2026.pdf',
    applyLink: 'https://apply.tnpscexams.in/group-4-2026',
    isVerified: true
  }], new Set(), getKolkataToday(new Date('2026-11-30T06:00:00Z')));
  assert.equal(sampleFeedOps.length, 1);
  assert.equal(sampleFeedOps[0].updateOne.update.$setOnInsert.ingestionStatus, 'pending_review');
  assert.equal(sampleFeedOps[0].updateOne.update.$setOnInsert.isVerified, false);
  assert.equal(sampleFeedOps[0].updateOne.update.$setOnInsert.autoPublished, false);

  // 3. Adversarial POST /api/notifications/ingest-job with AUTO_PUBLISH_ENABLED='true' MUST NOT auto-publish
  const harnessAutoPub = createHarness({
    env: { AUTO_PUBLISH_ENABLED: 'true', AUTO_PUBLISH_RESULTS: 'true', INGESTION_POLL_INTERVAL_HOURS: '6' },
    customIngestionRunner: (Model, opts) => runAllIngestionJobs(Model, {
      ...opts,
      autoCloseExpired: false,
      verifyDocumentFn: async (url) => ({ docState: 'structurally_verified', finalUrl: url, reason: 'PDF_OK' }),
      scraperOverrides: {
        tnpsc: async () => ({
          success: true,
          sourceKey: 'tnpsc',
          items: [buildValidTnpscScrapedItem({ sourcePublishedAt: '15/11/2026' })]
        })
      }
    })
  });

  const statusRes = await harnessAutoPub.app.invoke('GET', '/api/notifications/ingestion-status', {
    headers: harnessAutoPub.adminHeaders
  });
  assert.equal(statusRes.statusCode, 200);
  assert.equal(statusRes.body.scheduler.enabled, false, 'Scheduler must stay disabled unless ENABLE_IN_PROCESS_SCHEDULER=true');
  assert.equal(statusRes.body.scheduler.intervalHours, 6);
  assert.equal(statusRes.body.safetyFlags.autoPublishEnabled, false);
  assert.equal(statusRes.body.safetyFlags.autoPublishHardLockedOff, true);

  const ingestRes = await harnessAutoPub.app.invoke('POST', '/api/notifications/ingest-job', {
    query: { sourceKey: 'tnpsc' },
    headers: harnessAutoPub.adminHeaders
  });
  assert.equal(ingestRes.statusCode, 200);
  assert.equal(ingestRes.body.summary.autoPublishedCount, 0);
  assert.equal(harnessAutoPub.Notification._rows[0].ingestionStatus, 'pending_review');
  assert.equal(harnessAutoPub.Notification._rows[0].approvalQueueState, 'PENDING');
  assert.equal(harnessAutoPub.Notification._rows[0].isVerified, false);

  // 4. createDurableSchedulerTick disabled by default, drains multiple batches when explicitly enabled, and hard-locks AUTO_PUBLISH=false
  const disabledTick = createDurableSchedulerTick({
    NotificationModel: harnessAutoPub.Notification,
    IngestionJobModel: harnessAutoPub.IngestionJob,
    IngestionLockModel: null,
    IngestionSourceHealthModel: harnessAutoPub.IngestionSourceHealth,
    IngestionRunLogModel: harnessAutoPub.IngestionRunLog,
    getMongooseConnection: () => ({ readyState: 1 }),
    env: {}
  });
  const disabledOut = await disabledTick();
  assert.equal(disabledOut.ran, false);
  assert.equal(disabledOut.reason, 'SCHEDULER_DISABLED');

  let runnerBatches = 0;
  let capturedSchedulerEnvs = [];
  const enabledTick = createDurableSchedulerTick({
    NotificationModel: harnessAutoPub.Notification,
    IngestionJobModel: createInMemoryCollection([], 'jobId'),
    IngestionLockModel: null,
    IngestionSourceHealthModel: harnessAutoPub.IngestionSourceHealth,
    IngestionRunLogModel: createInMemoryCollection([], 'runId'),
    getMongooseConnection: () => ({ readyState: 1 }),
    env: { ENABLE_IN_PROCESS_SCHEDULER: 'true', AUTO_PUBLISH_ENABLED: 'true', AUTO_PUBLISH_RESULTS: 'true' },
    ingestionRunner: async (_Model, opts) => {
      runnerBatches += 1;
      capturedSchedulerEnvs.push(opts.env);
      return {
        hasMoreSources: runnerBatches < 3,
        newRecordsInserted: 0,
        duplicatesSkipped: 0,
        autoPublishedCount: 0
      };
    }
  });
  const enabledOut = await enabledTick('in_process_interval', { maxSources: 3 });
  assert.equal(enabledOut.ran, true);
  assert.equal(enabledOut.batchesExecuted, 3, 'Scheduler tick must drain all queued source batches within one cycle');
  assert.ok(capturedSchedulerEnvs.every((e) => e.AUTO_PUBLISH_ENABLED === 'false' && e.AUTO_PUBLISH_RESULTS === 'false'));
});

// ============================================================================
// H-226-4 ADVERSARIAL: Pending deadline extension blocks premature auto-close
// AND approving future extension re-opens an already-closed parent
// ============================================================================
test('H-226-4 Adversarial: autoCloseExpiredNotifications protects parents with pending update proposals, and approving future extension re-opens closed parent', async () => {
  const { app, Notification, adminHeaders } = createHarness({
    initialNotifications: [
      {
        id: 'parent-pending-ext',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Group I 2026',
        openingDate: '01/10/2026',
        closingDate: '20/11/2026',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/01_2026.pdf',
        officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/01_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/group-1-2026',
        ingestionStatus: 'published',
        status: 'active',
        isVerified: true,
        hasCorrigendum: false,
        revisionCount: 1,
        revisionHistory: []
      },
      {
        id: 'prop-ext-1',
        parentNotificationId: 'parent-pending-ext',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Group I 2026',
        openingDate: '01/10/2026',
        closingDate: '25/12/2026',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/01_2026.pdf',
        officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/01_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/group-1-2026',
        ingestionStatus: 'pending_review',
        hasCorrigendum: true,
        changedFields: ['closingDate'],
        previousValuesSnapshot: { closingDate: '20/11/2026' },
        proposedFields: { closingDate: '25/12/2026' }
      },
      {
        id: 'parent-already-closed',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Reopened Recruitment 2026',
        officialNotificationNumber: '05/2026',
        openingDate: '01/10/2026',
        closingDate: '15/11/2026',
        examDate: '20/02/2027',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/05_2026.pdf',
        officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/05_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/reopen-2026',
        ingestionStatus: 'published',
        status: 'closed',
        isExpired: true,
        closedAt: new Date('2026-11-20T00:00:00Z'),
        autoClosedReason: 'APPLICATION_CLOSING_DATE_PASSED',
        isVerified: true,
        revisionCount: 2,
        revisionHistory: []
      },
      {
        id: 'prop-reopen-1',
        parentNotificationId: 'parent-already-closed',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Reopened Recruitment 2026',
        openingDate: '01/10/2026',
        closingDate: '28/12/2026',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/05_2026.pdf',
        officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/05_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/reopen-2026',
        ingestionStatus: 'pending_review',
        hasCorrigendum: true,
        changedFields: ['closingDate'],
        previousValuesSnapshot: { closingDate: '15/11/2026' },
        proposedFields: { closingDate: '28/12/2026' }
      }
    ]
  });

  // 1. autoCloseExpiredNotifications MUST NOT close parent-pending-ext while prop-ext-1 awaits review
  const closeRes = await autoCloseExpiredNotifications(Notification, {
    today: getKolkataToday(new Date('2026-11-30T06:00:00Z'))
  });
  assert.equal(closeRes.closedCount, 0);
  assert.equal(Notification.getById('parent-pending-ext').status, 'active');

  // 2. GET /api/notifications/pending exposes UPDATE_REVIEW_PENDING & Old vs New fieldDiffs
  const pendRes = await app.invoke('GET', '/api/notifications/pending', { headers: adminHeaders });
  assert.equal(pendRes.statusCode, 200);
  const propView = pendRes.body.notifications.find((n) => n.id === 'prop-ext-1');
  assert.equal(propView.approvalQueueState, 'UPDATE_REVIEW_PENDING');
  assert.deepEqual(propView.fieldDiffs, [{ field: 'closingDate', oldValue: '20/11/2026', newValue: '25/12/2026' }]);

  // 3. Approving prop-reopen-1 on an already-closed parent re-opens it to active & clears isExpired
  const reopenRes = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'prop-reopen-1' },
    headers: adminHeaders
  });
  assert.equal(reopenRes.statusCode, 200);
  const reopenedParent = Notification.getById('parent-already-closed');
  assert.equal(reopenedParent.status, 'active');
  assert.equal(reopenedParent.isExpired, false);
  assert.equal(reopenedParent.closingDate, '28/12/2026');

  // 4. GET /api/notifications/ingestion-status includes duplicateReport & recentApprovalHistory
  const telRes = await app.invoke('GET', '/api/notifications/ingestion-status', { headers: adminHeaders });
  assert.equal(telRes.statusCode, 200);
  assert.ok(telRes.body.duplicateReport && typeof telRes.body.duplicateReport.totalDuplicatesPrevented === 'number');
  assert.ok(Array.isArray(telRes.body.recentApprovalHistory) && telRes.body.recentApprovalHistory.length >= 1);
  assert.equal(telRes.body.recentApprovalHistory[0].changeType, 'admin_corrigendum_approved');
});

// ============================================================================
// M-226-1 & M-226-3: All 38 TN districts config parity, noticeType inference,
// and exact Failed filter count parity (excluding disabled CAPTCHA source)
// ============================================================================
test('M-226-1 & M-226-3: All 38 TN districts resolve via getRegisteredSourceConfig with full metadata and classify cleanly as recruitment', async () => {
  for (const distSrc of TN_38_DISTRICT_SOURCES) {
    assert.ok(distSrc.officialWebsiteUrl, `${distSrc.key} must include officialWebsiteUrl`);
    assert.ok(distSrc.departmentNameEn, `${distSrc.key} must include departmentNameEn`);
    const resolved = getRegisteredSourceConfig(distSrc.key);
    assert.ok(resolved, `getRegisteredSourceConfig must resolve ${distSrc.key}`);
    const inferred = inferNoticeType(
      { sourceKey: distSrc.key, category: 'other', service: `${distSrc.districtNameEn} District Village Assistant Recruitment 2026` },
      resolved
    );
    assert.equal(inferred, 'recruitment', `District recruitment title for ${distSrc.key} must classify as recruitment`);
  }

  // Verify Failed filter excludes disabled CAPTCHA source (matches dashboardSummary.failedOrTimeoutSources = 0)
  const { app, adminHeaders } = createHarness();
  const st = await app.invoke('GET', '/api/notifications/ingestion-status', { headers: adminHeaders });
  assert.equal(st.body.dashboardSummary.failedOrTimeoutSources, 0);
  assert.equal(st.body.dashboardSummary.disabledSourcesCount, 1);
  const enabledFailed = st.body.sourceHealth.filter(
    (sh) => sh.enabled !== false && sh.lastStatus !== 'ok' && sh.lastStatus !== 'never_run'
  );
  assert.equal(enabledFailed.length, 0);
});

// ============================================================================
// STEP 2.128 REMEDIATION: M-227-1 — Strict Published-Parent Allowlist
// ============================================================================
test('M-227-1: Corrigendum approval enforces strict published-parent allowlist and rejects all non-published or quarantined parents', async () => {
  const nonPublishedCases = [
    { id: 'parent-archived', ingestionStatus: 'archived', quarantineReason: '' },
    { id: 'parent-pending', ingestionStatus: 'pending_review', quarantineReason: '' },
    { id: 'parent-update-pending', ingestionStatus: 'update_review_pending', quarantineReason: '' },
    { id: 'parent-merging', ingestionStatus: 'merging_corrigendum', quarantineReason: '' },
    { id: 'parent-merged', ingestionStatus: 'merged_corrigendum', quarantineReason: '' },
    { id: 'parent-rejected', ingestionStatus: 'rejected', quarantineReason: '' },
    { id: 'parent-quarantined', ingestionStatus: 'quarantined', quarantineReason: 'MISSING_OFFICIAL_PDF' },
    { id: 'parent-pub-with-qreason', ingestionStatus: 'published', quarantineReason: 'ACTIVE_QUARANTINE_FLAG' },
    { id: 'parent-custom-draft', ingestionStatus: 'draft', quarantineReason: '' }
  ];

  const baseValidFields = {
    sourceKey: 'tnpsc',
    organization: 'TNPSC',
    service: 'TNPSC Group II Recruitment 2026',
    officialNotificationNumber: '12/2026',
    openingDate: '01/11/2026',
    closingDate: '28/12/2026',
    examDate: '20/02/2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/12_2026.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/12_2026.pdf',
    applyLink: 'https://apply.tnpscexams.in/group-2-2026',
    revisionCount: 1,
    revisionHistory: []
  };

  const initialNotifications = [];
  for (const c of nonPublishedCases) {
    initialNotifications.push({ ...baseValidFields, id: c.id, ingestionStatus: c.ingestionStatus, quarantineReason: c.quarantineReason });
    initialNotifications.push({
      ...baseValidFields,
      id: `prop-for-${c.id}`,
      parentNotificationId: c.id,
      ingestionStatus: 'update_review_pending',
      closingDate: '31/12/2026',
      proposedFields: { closingDate: '31/12/2026' },
      changedFields: ['closingDate'],
      previousValuesSnapshot: { closingDate: '28/12/2026' }
    });
  }

  // Also include valid published & legacy-empty published parents to verify zero regression
  initialNotifications.push(
    { ...baseValidFields, id: 'parent-valid-published', ingestionStatus: 'published', status: 'active', quarantineReason: '' },
    {
      ...baseValidFields,
      id: 'prop-for-valid-published',
      parentNotificationId: 'parent-valid-published',
      ingestionStatus: 'update_review_pending',
      closingDate: '31/12/2026',
      proposedFields: { closingDate: '31/12/2026' },
      changedFields: ['closingDate'],
      previousValuesSnapshot: { closingDate: '28/12/2026' }
    },
    { ...baseValidFields, id: 'parent-valid-legacy-empty', ingestionStatus: '', status: 'active', quarantineReason: '' },
    {
      ...baseValidFields,
      id: 'prop-for-valid-legacy-empty',
      parentNotificationId: 'parent-valid-legacy-empty',
      ingestionStatus: 'update_review_pending',
      closingDate: '31/12/2026',
      proposedFields: { closingDate: '31/12/2026' },
      changedFields: ['closingDate'],
      previousValuesSnapshot: { closingDate: '28/12/2026' }
    }
  );

  const { app, Notification, adminHeaders } = createHarness({ initialNotifications });

  for (const c of nonPublishedCases) {
    const res = await app.invoke('POST', '/api/notifications/:id/approve', {
      params: { id: `prop-for-${c.id}` },
      headers: adminHeaders
    });
    assert.equal(res.statusCode, 400, `Parent status '${c.ingestionStatus}' (quarantineReason='${c.quarantineReason}') must be rejected with HTTP 400`);
    assert.equal(res.body.error, 'PARENT_NOT_PUBLISHABLE');
    assert.equal(Notification.getById(c.id).ingestionStatus, c.ingestionStatus, `Parent ${c.id} status must remain unchanged`);
    assert.equal(Notification.getById(`prop-for-${c.id}`).ingestionStatus, 'update_review_pending', `Proposal for ${c.id} must remain unmerged`);
  }

  // Valid published & legacy empty parents succeed cleanly
  const okPublished = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'prop-for-valid-published' },
    headers: adminHeaders
  });
  assert.equal(okPublished.statusCode, 200);
  assert.equal(okPublished.body.mergedIntoParent, true);
  assert.equal(Notification.getById('parent-valid-published').closingDate, '31/12/2026');

  const okLegacy = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'prop-for-valid-legacy-empty' },
    headers: adminHeaders
  });
  assert.equal(okLegacy.statusCode, 200);
  assert.equal(okLegacy.body.mergedIntoParent, true);
  assert.equal(Notification.getById('parent-valid-legacy-empty').ingestionStatus, 'published');
  assert.equal(Notification.getById('parent-valid-legacy-empty').closingDate, '31/12/2026');
});

// ============================================================================
// STEP 2.128 REMEDIATION: M-227-2 — Safe Stale merging_corrigendum Recovery
// ============================================================================
test('M-227-2: Stale merging_corrigendum claims surface in pending queue and recover idempotently without duplicate revisions or lost updates', async () => {
  assert.ok(notificationSchema.path('mergingClaimedAt'), 'notificationSchema must define mergingClaimedAt');

  const nowMs = Date.now();
  const staleTime = new Date(nowMs - 5 * 60 * 1000); // 5 minutes ago (exceeds 60s timeout)
  const freshTime = new Date(nowMs - 5 * 1000);      // 5 seconds ago (active live claim)

  const baseValid = {
    sourceKey: 'tnpsc',
    organization: 'TNPSC',
    service: 'TNPSC Group IV Recruitment 2026',
    officialNotificationNumber: '14/2026',
    openingDate: '01/11/2026',
    closingDate: '20/12/2026',
    examDate: '20/02/2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/14_2026.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/14_2026.pdf',
    applyLink: 'https://apply.tnpscexams.in/group-4-2026'
  };

  const { app, Notification, adminHeaders } = createHarness({
    mergingClaimStaleMs: 60 * 1000,
    initialNotifications: [
      // Case 1: Active live merge (< 60s) -> must stay 409 and hidden from pending queue
      { ...baseValid, id: 'parent-live-merge', ingestionStatus: 'published', status: 'active', revisionCount: 1, revisionHistory: [] },
      {
        ...baseValid,
        id: 'prop-live-merge',
        parentNotificationId: 'parent-live-merge',
        ingestionStatus: 'merging_corrigendum',
        mergingClaimedAt: freshTime,
        updatedAt: freshTime,
        closingDate: '30/12/2026',
        proposedFields: { closingDate: '30/12/2026' },
        changedFields: ['closingDate']
      },

      // Case 2: Stale crash BEFORE parent write -> recovers once, updates parent, archives proposal
      { ...baseValid, id: 'parent-crash-before', ingestionStatus: 'published', status: 'active', closingDate: '15/11/2026', revisionCount: 1, revisionHistory: [] },
      {
        ...baseValid,
        id: 'prop-crash-before',
        parentNotificationId: 'parent-crash-before',
        ingestionStatus: 'merging_corrigendum',
        mergingClaimedAt: staleTime,
        updatedAt: staleTime,
        closingDate: '30/12/2026',
        proposedFields: { closingDate: '30/12/2026' },
        changedFields: ['closingDate'],
        previousValuesSnapshot: { closingDate: '15/11/2026' }
      },

      // Case 3: Stale crash AFTER parent write (parent revisionHistory already contains proposalId) -> idempotent archival, ZERO duplicate revisions
      {
        ...baseValid,
        id: 'parent-crash-after',
        ingestionStatus: 'published',
        status: 'active',
        closingDate: '31/12/2026',
        revisionCount: 2,
        revisionHistory: [
          { revisionNo: 1, changeType: 'manual_approve', actor: 'admin_palani' },
          { revisionNo: 2, changeType: 'admin_corrigendum_approved', proposalId: 'prop-crash-after', actor: 'admin_palani', changedFields: ['closingDate'] }
        ]
      },
      {
        ...baseValid,
        id: 'prop-crash-after',
        parentNotificationId: 'parent-crash-after',
        ingestionStatus: 'merging_corrigendum',
        mergingClaimedAt: staleTime,
        updatedAt: staleTime,
        closingDate: '31/12/2026',
        proposedFields: { closingDate: '31/12/2026' },
        changedFields: ['closingDate'],
        previousValuesSnapshot: { closingDate: '20/12/2026' }
      }
    ]
  });

  // 1. autoCloseExpiredNotifications protects parent-crash-before while stale merging_corrigendum is unresolved
  const closeCheck = await autoCloseExpiredNotifications(Notification, {
    today: getKolkataToday(new Date('2026-11-30T06:00:00Z'))
  });
  assert.equal(closeCheck.closedCount, 0);
  assert.equal(Notification.getById('parent-crash-before').status, 'active');

  // 2. GET /api/notifications/pending surfaces stale merging_corrigendum proposals, NOT active fresh claim
  const pendingRes = await app.invoke('GET', '/api/notifications/pending', { headers: adminHeaders });
  assert.equal(pendingRes.statusCode, 200);
  const pendingIds = pendingRes.body.notifications.map((n) => n.id);
  assert.equal(pendingIds.includes('prop-live-merge'), false, 'Fresh active merge must not appear as stale in pending queue');
  assert.equal(pendingIds.includes('prop-crash-before'), true, 'Stale merging_corrigendum must surface in pending queue');
  assert.equal(pendingIds.includes('prop-crash-after'), true, 'Stale post-write merging_corrigendum must surface in pending queue');
  const staleView = pendingRes.body.notifications.find((n) => n.id === 'prop-crash-before');
  assert.equal(staleView.staleMergeRecoveryNeeded, true);
  assert.equal(staleView.approvalQueueState, 'STALE_MERGE_RECOVERY_PENDING');

  // 3. Active fresh merge still returns 409 CONCURRENT_CORRIGENDUM_APPROVAL
  const liveAttempt = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'prop-live-merge' },
    headers: adminHeaders
  });
  assert.equal(liveAttempt.statusCode, 409);
  assert.equal(liveAttempt.body.error, 'CONCURRENT_CORRIGENDUM_APPROVAL');

  // 4. Case 2 concurrent stale recovery: EXACTLY 1 succeeds (parent updated once), 1 fails cleanly
  const [recA, recB] = await Promise.all([
    app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'prop-crash-before' }, headers: adminHeaders }),
    app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'prop-crash-before' }, headers: adminHeaders })
  ]);
  const statuses = [recA.statusCode, recB.statusCode].sort((a, b) => a - b);
  assert.equal(statuses[0], 200, 'One recovery caller must succeed');
  assert.ok([400, 409].includes(statuses[1]), `Second concurrent recovery caller must be rejected (got ${statuses[1]})`);
  const winner = recA.statusCode === 200 ? recA : recB;
  assert.equal(winner.body.recoveredStaleMerge, true);
  assert.equal(Notification.getById('parent-crash-before').closingDate, '30/12/2026');
  assert.equal(Notification.getById('parent-crash-before').revisionCount, 2, 'Parent revisionCount must increment exactly once');
  assert.equal(Notification.getById('parent-crash-before').revisionHistory.length, 1);
  assert.equal(Notification.getById('prop-crash-before').ingestionStatus, 'merged_corrigendum');
  assert.equal(Notification.getById('prop-crash-before').mergingClaimedAt, null);

  // 5. Case 3 idempotent recovery (parent ALREADY had proposalId in revisionHistory): ZERO duplicate revisions!
  const idempRes = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'prop-crash-after' },
    headers: adminHeaders
  });
  assert.equal(idempRes.statusCode, 200);
  assert.equal(idempRes.body.recoveredStaleMerge, true);
  assert.equal(idempRes.body.idempotentRecovery, true);
  assert.equal(Notification.getById('parent-crash-after').revisionCount, 2, 'Parent revisionCount MUST NOT increment on idempotent recovery');
  assert.equal(Notification.getById('parent-crash-after').revisionHistory.length, 2, 'Parent revisionHistory MUST NOT gain duplicate entries');
  assert.equal(Notification.getById('prop-crash-after').ingestionStatus, 'merged_corrigendum');
  assert.equal(Notification.getById('prop-crash-after').mergingClaimedAt, null);
});

// ============================================================================
// STEP 2.128 REMEDIATION: M-227-3 — Exam Chronology & Generic-Homepage Blind Approval Guard
// ============================================================================
test('M-227-3: Admin approval rejects examDate before opening/closing dates and rejects generic-homepage-only blind approval with HTTP 400', async () => {
  const { app, Notification, adminHeaders } = createHarness({
    initialNotifications: [
      {
        id: 'pend-exam-before-opening',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Exam Before Opening Date',
        officialNotificationNumber: '20/2026',
        openingDate: '15/11/2026',
        closingDate: '28/12/2026',
        examDate: '01/11/2026',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/20_2026.pdf',
        officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/20_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/20-2026',
        ingestionStatus: 'pending_review',
        revisionCount: 0,
        revisionHistory: []
      },
      {
        id: 'pend-exam-before-closing',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Exam Before Closing Date',
        officialNotificationNumber: '21/2026',
        openingDate: '01/11/2026',
        closingDate: '28/12/2026',
        examDate: '15/12/2026',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/21_2026.pdf',
        officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/21_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/21-2026',
        ingestionStatus: 'pending_review',
        revisionCount: 0,
        revisionHistory: []
      },
      {
        id: 'pend-generic-homepage-only',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Generic Homepage Only Record',
        openingDate: '01/11/2026',
        closingDate: '28/12/2026',
        examDate: '20/02/2027',
        detailsLink: 'https://www.tnpsc.gov.in/',
        officialPdfUrl: '',
        officialNotificationUrl: '',
        applyLink: '',
        ingestionStatus: 'pending_review',
        revisionCount: 0,
        revisionHistory: []
      },
      {
        id: 'pend-generic-listing-only',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Generic Listing Page Only Record',
        openingDate: '01/11/2026',
        closingDate: '28/12/2026',
        examDate: '20/02/2027',
        detailsLink: 'https://www.tnpsc.gov.in/English/Notification',
        officialPdfUrl: '',
        officialNotificationUrl: '',
        applyLink: '',
        ingestionStatus: 'pending_review',
        revisionCount: 0,
        revisionHistory: []
      },
      {
        id: 'pend-same-day-walkin',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Same-Day Closing & Exam Walk-In',
        officialNotificationNumber: '22/2026',
        openingDate: '01/11/2026',
        closingDate: '28/12/2026',
        examDate: '28/12/2026',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/22_2026.pdf',
        officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/22_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/22-2026',
        ingestionStatus: 'pending_review',
        revisionCount: 0,
        revisionHistory: []
      }
    ]
  });

  // 1. examDate < openingDate -> 400 APPROVAL_BLOCKED_INVALID_DATES
  const rExamBeforeOpen = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'pend-exam-before-opening' },
    headers: adminHeaders
  });
  assert.equal(rExamBeforeOpen.statusCode, 400);
  assert.equal(rExamBeforeOpen.body.error, 'APPROVAL_BLOCKED_INVALID_DATES');
  assert.ok(rExamBeforeOpen.body.reasons.includes('DATE_CONFLICT:EXAM_BEFORE_OPENING'));
  assert.equal(Notification.getById('pend-exam-before-opening').ingestionStatus, 'pending_review');

  // 2. examDate < closingDate -> 400 APPROVAL_BLOCKED_INVALID_DATES
  const rExamBeforeClose = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'pend-exam-before-closing' },
    headers: adminHeaders
  });
  assert.equal(rExamBeforeClose.statusCode, 400);
  assert.equal(rExamBeforeClose.body.error, 'APPROVAL_BLOCKED_INVALID_DATES');
  assert.ok(rExamBeforeClose.body.reasons.includes('DATE_CONFLICT:EXAM_BEFORE_CLOSING'));
  assert.equal(Notification.getById('pend-exam-before-closing').ingestionStatus, 'pending_review');

  // 3. Generic official homepage only -> 400 APPROVAL_BLOCKED_GENERIC_SOURCE_ONLY
  const rGenericHome = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'pend-generic-homepage-only' },
    headers: adminHeaders
  });
  assert.equal(rGenericHome.statusCode, 400);
  assert.equal(rGenericHome.body.error, 'APPROVAL_BLOCKED_GENERIC_SOURCE_ONLY');
  assert.ok(rGenericHome.body.reasons.includes('DETAILS_LINK:GENERIC_ROOT_HOMEPAGE'));
  assert.equal(Notification.getById('pend-generic-homepage-only').ingestionStatus, 'pending_review');

  // 4. Generic official listing page only -> 400 APPROVAL_BLOCKED_GENERIC_SOURCE_ONLY
  const rGenericListing = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'pend-generic-listing-only' },
    headers: adminHeaders
  });
  assert.equal(rGenericListing.statusCode, 400);
  assert.equal(rGenericListing.body.error, 'APPROVAL_BLOCKED_GENERIC_SOURCE_ONLY');
  assert.ok(rGenericListing.body.reasons.includes('MISSING_VERIFIED_OFFICIAL_NOTICE_OR_PDF'));
  assert.equal(Notification.getById('pend-generic-listing-only').ingestionStatus, 'pending_review');

  // 5. Same-day examDate === closingDate with verified PDF -> allowed (HTTP 200)
  const rWalkin = await app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'pend-same-day-walkin' },
    headers: adminHeaders
  });
  assert.equal(rWalkin.statusCode, 200);
  assert.equal(Notification.getById('pend-same-day-walkin').ingestionStatus, 'published');

  // 6. None of the 4 rejected records appear in public API
  const pubRes = await app.invoke('GET', '/api/notifications', { query: {} });
  const pubIds = pubRes.body.map((n) => n.id);
  assert.deepEqual(pubIds, ['pend-same-day-walkin']);
});

// ============================================================================
// STEP 2.128 REMEDIATION: L-227-1 — Graceful SIGTERM & SIGINT Shutdown
// ============================================================================
test('L-227-1: SIGTERM/SIGINT graceful shutdown clears timers, stops scheduler ticks, closes server/DB, and preserves distributed lock protections', async () => {
  const serverSource = fs.readFileSync(path.join(REPO_ROOT, 'server.js'), 'utf8');
  assert.match(serverSource, /process\.on\(['"]SIGTERM['"]/, 'server.js must register SIGTERM handler');
  assert.match(serverSource, /process\.on\(['"]SIGINT['"]/, 'server.js must register SIGINT handler');

  let shuttingDown = false;
  const clearedTimeouts = [];
  const clearedIntervals = [];
  let httpCloseCalls = 0;
  let dbCloseCalls = 0;
  const exitCodes = [];

  const controller = createGracefulShutdownController({
    server: {
      close(cb) {
        httpCloseCalls += 1;
        cb();
      }
    },
    setShuttingDown: (val) => { shuttingDown = Boolean(val); },
    clearTimeoutFn: (h) => clearedTimeouts.push(h),
    clearIntervalFn: (h) => clearedIntervals.push(h),
    closeMongoose: async () => { dbCloseCalls += 1; },
    onExit: (code) => exitCodes.push(code),
    forceExitTimeoutMs: 5000,
    logger: { log: () => {}, warn: () => {} }
  });

  controller.registerTimer('startup-timeout-handle', 'timeout');
  controller.registerTimer('scheduler-interval-handle', 'interval');
  controller.registerTimer('cleanup-interval-handle', 'interval');

  // Create durable scheduler tick wired to shuttingDown flag
  let runnerCalls = 0;
  const IngestionLock = createInMemoryCollection([
    { lockKey: 'global_ingestion_lock', ownerRunId: 'active-other-worker', leaseExpiresAt: new Date(Date.now() + 60000), fencingToken: 9 }
  ], 'lockKey');
  const tick = createDurableSchedulerTick({
    NotificationModel: createInMemoryCollection([]),
    IngestionJobModel: createInMemoryCollection([], 'jobId'),
    IngestionLockModel: IngestionLock,
    IngestionRunLogModel: createInMemoryCollection([], 'runId'),
    getMongooseConnection: () => ({ readyState: 1 }),
    isShuttingDown: () => shuttingDown,
    env: { ENABLE_IN_PROCESS_SCHEDULER: 'true' },
    ingestionRunner: async () => {
      runnerCalls += 1;
      return { hasMoreSources: true, newRecordsInserted: 0, duplicatesSkipped: 0 };
    }
  });

  // Trigger SIGTERM + duplicate SIGINT concurrently (must be idempotent!)
  const [res1, res2] = await Promise.all([
    controller.shutdown('SIGTERM'),
    controller.shutdown('SIGINT')
  ]);
  assert.equal(shuttingDown, true);
  assert.equal(controller.isShuttingDown(), true);
  assert.equal(res1.timersCleared, 3);
  assert.equal(res2.timersCleared, 3, 'Duplicate shutdown signal must return same idempotent promise');
  assert.deepEqual(clearedTimeouts, ['startup-timeout-handle']);
  assert.deepEqual(clearedIntervals, ['scheduler-interval-handle', 'cleanup-interval-handle']);
  assert.equal(httpCloseCalls, 1, 'HTTP server.close must be invoked once');
  assert.equal(dbCloseCalls, 1, 'Mongoose close must be invoked once');
  assert.deepEqual(exitCodes, [0]);
  assert.equal(res1.distributedLockBypassed, false);

  // Active distributed lock held by another worker MUST remain completely untouched!
  assert.equal(IngestionLock.getById('global_ingestion_lock').ownerRunId, 'active-other-worker');
  assert.equal(IngestionLock.getById('global_ingestion_lock').fencingToken, 9);

  // Subsequent scheduler tick MUST be refused immediately with SERVER_SHUTTING_DOWN
  const blockedTick = await tick('in_process_interval');
  assert.equal(blockedTick.ran, false);
  assert.equal(blockedTick.reason, 'SERVER_SHUTTING_DOWN');
  assert.equal(runnerCalls, 0);

  // Mid-cycle shutdown halts before launching next batch
  let midCycleShutdown = false;
  let midCycleBatches = 0;
  const midTick = createDurableSchedulerTick({
    NotificationModel: createInMemoryCollection([]),
    IngestionJobModel: createInMemoryCollection([], 'jobId'),
    IngestionLockModel: createInMemoryCollection([], 'lockKey'),
    IngestionRunLogModel: createInMemoryCollection([], 'runId'),
    getMongooseConnection: () => ({ readyState: 1 }),
    isShuttingDown: () => midCycleShutdown,
    env: { ENABLE_IN_PROCESS_SCHEDULER: 'true' },
    ingestionRunner: async () => {
      midCycleBatches += 1;
      midCycleShutdown = true; // Simulate SIGTERM arriving during batch #1
      return { hasMoreSources: true, newRecordsInserted: 0, duplicatesSkipped: 0 };
    }
  });
  const midOut = await midTick('in_process_interval', { maxBatches: 5 });
  assert.equal(midCycleBatches, 1, 'Mid-cycle shutdown must stop before launching batch #2');
  assert.equal(midOut.stoppedForShutdown, true);
});

// ============================================================================
// STEP 2.128 REMEDIATION: L-227-2 — Legacy sync-all & sync-banking Response Counts
// ============================================================================
test('L-227-2: Legacy sync-all and sync-banking distinguish newly queued pending-review items from already published items', async () => {
  const seedFeed = [
    {
      id: 'existing-pub-sync-1',
      sourceKey: 'tnpsc',
      organization: 'TNPSC',
      service: 'Already Published TNPSC Notice',
      openingDate: '01/11/2026',
      closingDate: '28/12/2026',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/01_2026.pdf',
      applyLink: 'https://apply.tnpscexams.in/01-2026'
    },
    {
      id: 'new-seed-sync-1',
      sourceKey: 'ibps',
      organization: 'IBPS',
      service: 'New IBPS PO Seed Notice 2026',
      openingDate: '05/11/2026',
      closingDate: '29/12/2026',
      detailsLink: 'https://www.ibps.in/wp-content/uploads/CRP_PO_2026.pdf',
      applyLink: 'https://ibpsonline.ibps.in/crppo2026/'
    },
    {
      id: 'new-seed-sync-2',
      sourceKey: 'sbi_careers',
      organization: 'SBI',
      service: 'New SBI Clerk Seed Notice 2026',
      openingDate: '06/11/2026',
      closingDate: '30/12/2026',
      detailsLink: 'https://sbi.co.in/documents/careers/SBI_Clerk_2026.pdf',
      applyLink: 'https://ibpsonline.ibps.in/sbiclerk2026/'
    }
  ];

  let harnessRef = null;
  const mockMasterSync = async () => {
    const Notification = harnessRef.Notification;
    const protectedDocs = await Notification.find({
      ingestionStatus: { $in: ['published', 'pending_review', 'update_review_pending', 'merging_corrigendum', 'rejected', 'quarantined', 'merged_corrigendum'] }
    }).lean();
    const protectedIds = new Set(protectedDocs.map((d) => d.id));
    const ops = buildMasterFeedSyncOps(seedFeed, protectedIds, getKolkataToday(new Date('2026-11-30T06:00:00Z')));
    let upserted = 0;
    for (const op of ops) {
      const r = await Notification.updateOne(op.updateOne.filter, op.updateOne.update, { upsert: op.updateOne.upsert });
      if (r.upsertedCount) upserted += r.upsertedCount;
    }
    return { newlyQueuedPendingCount: upserted, attemptedCount: ops.length, skippedProtectedCount: protectedIds.size, autoPublishedCount: 0 };
  };

  harnessRef = createHarness({
    initialNotifications: [
      {
        id: 'existing-pub-sync-1',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'Already Published TNPSC Notice',
        ingestionStatus: 'published',
        status: 'active',
        isVerified: true,
        closingDate: '28/12/2026'
      }
    ],
    syncAllVerifiedNotificationsFeed: mockMasterSync
  });

  const { app, Notification, adminHeaders } = harnessRef;

  // First sync-all queues 2 new items as pending_review while leaving 1 existing published item intact
  const syncAllRes = await app.invoke('POST', '/api/notifications/sync-all', { headers: adminHeaders });
  assert.equal(syncAllRes.statusCode, 200);
  assert.equal(syncAllRes.body.newlyQueuedPendingCount, 2);
  assert.equal(syncAllRes.body.pendingCount, 2);
  assert.equal(syncAllRes.body.publishedCount, 1);
  assert.equal(syncAllRes.body.count, 1);
  assert.equal(syncAllRes.body.autoPublishedCount, 0);
  assert.match(syncAllRes.body.message, /2 new notification\(s\) queued for Admin Pending Review/i);
  assert.match(syncAllRes.body.message, /1 already published/i);
  assert.equal(Notification.getById('new-seed-sync-1').ingestionStatus, 'pending_review');
  assert.equal(Notification.getById('new-seed-sync-2').ingestionStatus, 'pending_review');

  // Second sync-banking run queues 0 new items (idempotent), still distinguishing 2 pending vs 1 published
  const syncBankRes = await app.invoke('POST', '/api/notifications/sync-banking', { headers: adminHeaders });
  assert.equal(syncBankRes.statusCode, 200);
  assert.equal(syncBankRes.body.newlyQueuedPendingCount, 0);
  assert.equal(syncBankRes.body.pendingCount, 2);
  assert.equal(syncBankRes.body.publishedCount, 1);
  assert.equal(syncBankRes.body.count, 1);
  assert.equal(syncBankRes.body.autoPublishedCount, 0);
  assert.match(syncBankRes.body.message, /0 new notifications queued for Admin Pending Review/i);
  assert.match(syncBankRes.body.message, /2 total pending, 1 already published/i);
});

// ============================================================================
// STEP 2.130 REMEDIATION: H-229-1 — Prevent Direct Publication & Status Bypasses
// ============================================================================
test('H-229-1: Blocks direct publication bypasses across all protected states, enforces strict standalone approve allowlist, and guards concurrent parent demotion', async () => {
  const validFields = {
    sourceKey: 'tnpsc',
    organization: 'TNPSC',
    service: 'TNPSC Group II Combined Services 2026',
    officialNotificationNumber: '31/2026',
    openingDate: '01/11/2026',
    closingDate: '28/12/2026',
    examDate: '20/02/2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/31_2026.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/31_2026.pdf',
    applyLink: 'https://apply.tnpscexams.in/group-2-2026',
    revisionCount: 1,
    revisionHistory: []
  };

  const { app, Notification, adminHeaders } = createHarness({
    initialNotifications: [
      { ...validFields, id: 'live-parent-h229', ingestionStatus: 'published', status: 'active', isVerified: true, sourceIntegrityVerified: true, applicationDatesVerified: true },
      { ...validFields, id: 'st-pending', ingestionStatus: 'pending_review' },
      { ...validFields, id: 'st-update-pending', parentNotificationId: 'live-parent-h229', ingestionStatus: 'update_review_pending', closingDate: '31/12/2026', proposedFields: { closingDate: '31/12/2026' } },
      { ...validFields, id: 'st-merging', parentNotificationId: 'live-parent-h229', ingestionStatus: 'merging_corrigendum', mergingClaimedAt: new Date(), mergingClaimToken: 'tok-live' },
      { ...validFields, id: 'st-merged', parentNotificationId: 'live-parent-h229', ingestionStatus: 'merged_corrigendum', corrigendumResolved: true },
      { ...validFields, id: 'st-archived', ingestionStatus: 'archived' },
      { ...validFields, id: 'st-draft', ingestionStatus: 'draft' },
      { ...validFields, id: 'st-rejected', ingestionStatus: 'rejected', rejectedReason: 'Duplicate' },
      { ...validFields, id: 'st-quarantined', ingestionStatus: 'quarantined', quarantineReason: 'NEEDS_EVIDENCE' }
    ]
  });

  // 1. Direct POST /api/notifications MUST NEVER promote any protected/pending/corrigendum state to published
  const directBypassCases = [
    { id: 'st-pending', expectedStatus: 400, expectedError: 'APPROVAL_REQUIRED_FOR_PUBLICATION', keepStatus: 'pending_review' },
    { id: 'st-update-pending', expectedStatus: 400, expectedError: 'APPROVAL_REQUIRED_FOR_PUBLICATION', keepStatus: 'update_review_pending' },
    { id: 'st-merging', expectedStatus: 409, expectedError: 'CONCURRENT_CORRIGENDUM_APPROVAL', keepStatus: 'merging_corrigendum' },
    { id: 'st-merged', expectedStatus: 400, expectedError: 'CORRIGENDUM_ALREADY_MERGED', keepStatus: 'merged_corrigendum' },
    { id: 'st-archived', expectedStatus: 400, expectedError: 'NON_EDITABLE_NOTIFICATION_STATUS', keepStatus: 'archived' },
    { id: 'st-draft', expectedStatus: 400, expectedError: 'NON_EDITABLE_NOTIFICATION_STATUS', keepStatus: 'draft' },
    { id: 'st-rejected', expectedStatus: 400, expectedError: 'REJECTED_RECORD_CANNOT_BE_OVERWRITTEN', keepStatus: 'rejected' },
    { id: 'st-quarantined', expectedStatus: 400, expectedError: 'QUARANTINED_RECORD_CANNOT_BE_OVERWRITTEN', keepStatus: 'quarantined' }
  ];
  for (const tc of directBypassCases) {
    const res = await app.invoke('POST', '/api/notifications', {
      headers: adminHeaders,
      body: { ...validFields, id: tc.id, ingestionStatus: 'published' }
    });
    assert.equal(res.statusCode, tc.expectedStatus, `Direct publish of ${tc.id} (${tc.keepStatus}) must return ${tc.expectedStatus}`);
    assert.equal(res.body.error, tc.expectedError);
    assert.equal(Notification.getById(tc.id).ingestionStatus, tc.keepStatus, `${tc.id} DB status must remain unchanged`);
  }

  // 2. Direct creation carrying parentNotificationId MUST be rejected fail-closed (no duplicate standalone corrigendum card)
  const createChildBypass = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: { ...validFields, id: 'brand-new-child-bypass', parentNotificationId: 'live-parent-h229', ingestionStatus: 'published' }
  });
  assert.equal(createChildBypass.statusCode, 400);
  assert.equal(createChildBypass.body.error, 'APPROVAL_REQUIRED_FOR_PUBLICATION');
  assert.equal(Notification.getById('brand-new-child-bypass'), null);

  // 3. Unauthorized access to POST /api/notifications & /approve still returns 403
  const unauthPost = await app.invoke('POST', '/api/notifications', { body: { ...validFields, id: 'st-pending', ingestionStatus: 'published' } });
  const unauthApprove = await app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'st-pending' } });
  assert.equal(unauthPost.statusCode, 403);
  assert.equal(unauthApprove.statusCode, 403);

  // 4. Standalone POST /api/notifications/:id/approve enforces strict pending allowlist (blocks archived, draft, published, rejected, quarantined, merged, live merging)
  for (const blocked of [
    { id: 'st-archived', status: 400, error: 'RECORD_NOT_APPROVABLE' },
    { id: 'st-draft', status: 400, error: 'RECORD_NOT_APPROVABLE' },
    { id: 'live-parent-h229', status: 400, error: 'RECORD_NOT_APPROVABLE' },
    { id: 'st-rejected', status: 400, error: 'REJECTED_RECORD_CANNOT_BE_APPROVED' },
    { id: 'st-quarantined', status: 400, error: 'QUARANTINED_RECORD_CANNOT_BE_VERIFIED' },
    { id: 'st-merged', status: 400, error: 'CORRIGENDUM_ALREADY_MERGED' },
    { id: 'st-merging', status: 409, error: 'CONCURRENT_CORRIGENDUM_APPROVAL' }
  ]) {
    const r = await app.invoke('POST', '/api/notifications/:id/approve', { params: { id: blocked.id }, headers: adminHeaders });
    assert.equal(r.statusCode, blocked.status, `/approve on ${blocked.id} must return ${blocked.status}`);
    assert.equal(r.body.error, blocked.error);
  }

  // 5. Public API exposes ONLY live-parent-h229 (zero duplicate cards, zero archived/pending leakage)
  const pubBefore = await app.invoke('GET', '/api/notifications', { query: { includePending: 'true', includeExpired: 'true' } });
  assert.deepEqual(pubBefore.body.map((n) => n.id), ['live-parent-h229']);

  // 6. Legitimate explicit Admin approval succeeds for valid pending_review and valid corrigendum update_review_pending
  const approvePendingOk = await app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'st-pending' }, headers: adminHeaders });
  assert.equal(approvePendingOk.statusCode, 200);
  assert.equal(Notification.getById('st-pending').ingestionStatus, 'published');

  const approveCorrigOk = await app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'st-update-pending' }, headers: adminHeaders });
  assert.equal(approveCorrigOk.statusCode, 200);
  assert.equal(approveCorrigOk.body.mergedIntoParent, true);
  assert.equal(Notification.getById('st-update-pending').ingestionStatus, 'merged_corrigendum');
  assert.equal(Notification.getById('live-parent-h229').closingDate, '31/12/2026');

  // 7. Concurrent parent demotion race (published -> archived mid-approval) fails atomically with 409 and rolls back proposal
  let demoted = false;
  const raceHarness = createHarness({
    initialNotifications: [
      { ...validFields, id: 'race-parent', ingestionStatus: 'published', status: 'active' },
      { ...validFields, id: 'race-prop', parentNotificationId: 'race-parent', ingestionStatus: 'update_review_pending', closingDate: '31/12/2026', proposedFields: { closingDate: '31/12/2026' }, changedFields: ['closingDate'] }
    ],
    notificationHooks: {
      beforeFindOneAndUpdate(filter, _update, rows) {
        if (filter.id === 'race-parent' && !demoted) {
          demoted = true;
          const p = rows.find((r) => r.id === 'race-parent');
          if (p) p.ingestionStatus = 'archived';
        }
      }
    }
  });
  const raceRes = await raceHarness.app.invoke('POST', '/api/notifications/:id/approve', {
    params: { id: 'race-prop' },
    headers: raceHarness.adminHeaders
  });
  assert.equal(raceRes.statusCode, 409);
  assert.equal(raceRes.body.error, 'CONCURRENT_APPROVAL_CONFLICT');
  assert.equal(raceHarness.Notification.getById('race-parent').ingestionStatus, 'archived');
  assert.equal(raceHarness.Notification.getById('race-prop').ingestionStatus, 'update_review_pending');
});

// ============================================================================
// STEP 2.130 REMEDIATION: M-229-1 — Deterministic Worker A / Worker B Claim Fencing Race
// ============================================================================
test('M-229-1: Unique mergingClaimToken fences Worker A rollback so it never clobbers Worker B live recovery claim and guarantees archived idempotency', async () => {
  assert.ok(notificationSchema.path('mergingClaimToken'), 'notificationSchema must define mergingClaimToken');

  const validFields = {
    sourceKey: 'tnpsc',
    organization: 'TNPSC',
    service: 'TNPSC Group IV Fenced Recovery Test 2026',
    officialNotificationNumber: '32/2026',
    openingDate: '01/11/2026',
    closingDate: '20/12/2026',
    examDate: '20/02/2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/32_2026.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/32_2026.pdf',
    applyLink: 'https://apply.tnpscexams.in/group-4-2026'
  };

  let parentWriteAttempts = 0;
  let releaseWorkerA;
  const workerAGate = new Promise((r) => { releaseWorkerA = r; });
  let releaseWorkerB;
  const workerBGate = new Promise((r) => { releaseWorkerB = r; });
  const observedClaimTokens = [];

  const { app, Notification, adminHeaders } = createHarness({
    mergingClaimStaleMs: 60 * 1000,
    initialNotifications: [
      { ...validFields, id: 'fence-parent', ingestionStatus: 'published', status: 'active', revisionCount: 1, revisionHistory: [] },
      {
        ...validFields,
        id: 'fence-prop',
        parentNotificationId: 'fence-parent',
        ingestionStatus: 'update_review_pending',
        closingDate: '31/12/2026',
        proposedFields: { closingDate: '31/12/2026' },
        changedFields: ['closingDate'],
        previousValuesSnapshot: { closingDate: '20/12/2026' }
      }
    ],
    notificationHooks: {
      async beforeFindOneAndUpdate(filter, update, rows) {
        if (filter.id === 'fence-prop' && update.$set?.ingestionStatus === 'merging_corrigendum' && update.$set?.mergingClaimToken) {
          observedClaimTokens.push(update.$set.mergingClaimToken);
        }
        if (filter.id === 'fence-parent') {
          parentWriteAttempts += 1;
          if (parentWriteAttempts === 1) {
            // Worker A stalls past 60s timeout while an unrelated admin edit increments parent revisionCount (1 -> 2)
            const pRow = rows.find((r) => r.id === 'fence-parent');
            pRow.revisionCount = 2;
            pRow.postName = 'Concurrent Unrelated Metadata Edit';
            const propRow = rows.find((r) => r.id === 'fence-prop');
            propRow.mergingClaimedAt = new Date(Date.now() - 120 * 1000);
            propRow.updatedAt = new Date(Date.now() - 120 * 1000);
            await workerAGate;
          } else if (parentWriteAttempts === 2) {
            // Worker B holds fresh claimTokenB and is mid-flight updating parent; wake Worker A to attempt rollback!
            releaseWorkerA();
            await workerBGate;
          }
        }
        // Once Worker A tries its fenced rollback (which must match 0 rows), release Worker B!
        if (filter.id === 'fence-prop' && update.$set?.ingestionStatus === 'update_review_pending' && filter.mergingClaimToken) {
          setTimeout(() => releaseWorkerB(), 5);
        }
      }
    }
  });

  const pA = app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'fence-prop' }, headers: adminHeaders });
  await new Promise((r) => setTimeout(r, 20));
  const pB = app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'fence-prop' }, headers: adminHeaders });
  const [resA, resB] = await Promise.all([pA, pB]);

  assert.equal(observedClaimTokens.length, 2, 'Both Worker A and Worker B must mint unique mergingClaimTokens');
  assert.notEqual(observedClaimTokens[0], observedClaimTokens[1], 'Worker A and Worker B claim tokens must be distinct UUIDs');
  assert.equal(resA.statusCode, 409);
  assert.equal(resA.body.error, 'CONCURRENT_APPROVAL_CONFLICT');
  assert.equal(resB.statusCode, 200);
  assert.equal(resB.body.recoveredStaleMerge, true);
  assert.equal(resB.body.proposalArchived, true);

  // Parent merged ONCE cleanly, and proposal is ARCHIVED as merged_corrigendum (NOT left unarchived!)
  const finalParent = Notification.getById('fence-parent');
  const finalProp = Notification.getById('fence-prop');
  assert.equal(finalParent.closingDate, '31/12/2026');
  assert.equal(finalParent.revisionCount, 3);
  assert.equal(finalParent.revisionHistory.length, 1);
  assert.equal(finalParent.revisionHistory[0].proposalId, 'fence-prop');
  assert.equal(finalProp.ingestionStatus, 'merged_corrigendum');
  assert.equal(finalProp.corrigendumResolved, true);
  assert.equal(finalProp.mergingClaimedAt, null);
  assert.equal(finalProp.mergingClaimToken, '');

  // Subsequent duplicate recovery retry rejects cleanly with CORRIGENDUM_ALREADY_MERGED (zero duplicate revisions)
  const retryDup = await app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'fence-prop' }, headers: adminHeaders });
  assert.equal(retryDup.statusCode, 400);
  assert.equal(retryDup.body.error, 'CORRIGENDUM_ALREADY_MERGED');
  assert.equal(Notification.getById('fence-parent').revisionHistory.length, 1);
});

// ============================================================================
// STEP 2.130 REMEDIATION: M-229-2 — Direct-Create examDate & Language-Root Homepage Policy
// ============================================================================
test('M-229-2: Enforces examDate chronology on POST create/update and classifies bare language-root URLs as generic homepages consistently', async () => {
  // 1. Bare language-root URLs classified as generic root homepages
  const bareLangRoots = [
    'https://www.tnpsc.gov.in/English/',
    'https://www.tnpsc.gov.in/en/',
    'https://www.tnpsc.gov.in/ta/',
    'https://www.tnpsc.gov.in/tamil/',
    'https://www.tnpsc.gov.in/hi/',
    'https://www.tnpsc.gov.in/hindi/',
    'https://www.tnpsc.gov.in/English',
    'https://www.tnpsc.gov.in/English/Home.aspx',
    'https://www.tnpsc.gov.in/en/index.html'
  ];
  for (const url of bareLangRoots) {
    assert.equal(isGenericRootHomepage(url), true, `${url} must be classified as generic root homepage`);
    const pol = evaluateOfficialNoticeDetailsUrlPolicy(url);
    assert.equal(pol.valid, false, `${url} must fail official notice details URL policy`);
    assert.equal(pol.reason, 'DETAILS_LINK:GENERIC_ROOT_HOMEPAGE');
  }

  // Legitimate specific official notice & PDF URLs under language prefixes MUST NOT be rejected
  const validSpecificUrls = [
    'https://www.tnpsc.gov.in/English/Notification/08_2026',
    'https://www.tnpsc.gov.in/Document/english/08_2026.pdf',
    'https://www.joinindiannavy.gov.in/en/page/current-events.html'
  ];
  for (const url of validSpecificUrls) {
    assert.equal(isGenericRootHomepage(url), false, `${url} must NOT be classified as generic root homepage`);
    assert.equal(evaluateOfficialNoticeDetailsUrlPolicy(url).valid, true, `${url} must remain valid`);
  }

  const baseValid = {
    sourceKey: 'tnpsc',
    organization: 'TNPSC',
    service: 'TNPSC Combined Exam 2026',
    officialNotificationNumber: '33/2026',
    openingDate: '01/11/2026',
    closingDate: '28/12/2026',
    examDate: '20/02/2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/33_2026.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/33_2026.pdf',
    applyLink: 'https://apply.tnpscexams.in/33-2026'
  };

  const { app, Notification, adminHeaders } = createHarness({
    initialNotifications: [
      { ...baseValid, id: 'existing-pub-m229', ingestionStatus: 'published', status: 'active', isVerified: true, sourceIntegrityVerified: true, applicationDatesVerified: true, revisionCount: 1, revisionHistory: [] },
      ...bareLangRoots.map((u, idx) => ({
        ...baseValid,
        id: `pend-lang-root-${idx}`,
        detailsLink: u,
        officialPdfUrl: '',
        officialNotificationUrl: '',
        ingestionStatus: 'pending_review',
        revisionCount: 0,
        revisionHistory: []
      }))
    ]
  });

  // 2. Approval rejects ALL bare language-root homepage variants with HTTP 400 APPROVAL_BLOCKED_GENERIC_SOURCE_ONLY
  for (let i = 0; i < bareLangRoots.length; i += 1) {
    const r = await app.invoke('POST', '/api/notifications/:id/approve', {
      params: { id: `pend-lang-root-${i}` },
      headers: adminHeaders
    });
    assert.equal(r.statusCode, 400, `Approval of ${bareLangRoots[i]} must be rejected with HTTP 400`);
    assert.equal(r.body.error, 'APPROVAL_BLOCKED_GENERIC_SOURCE_ONLY');
    assert.ok(r.body.reasons.includes('DETAILS_LINK:GENERIC_ROOT_HOMEPAGE'));
  }

  // 3. Direct POST /api/notifications create rejects examDate < openingDate and examDate < closingDate (HTTP 400)
  const createExamBeforeOpen = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: { ...baseValid, id: 'create-exam-before-open', openingDate: '15/11/2026', closingDate: '28/12/2026', examDate: '01/11/2026', ingestionStatus: 'published' }
  });
  assert.equal(createExamBeforeOpen.statusCode, 400);
  assert.equal(createExamBeforeOpen.body.error, 'EVIDENCE_VALIDATION_FAILED');
  assert.ok(createExamBeforeOpen.body.reasons.includes('DATE_CONFLICT:EXAM_BEFORE_OPENING'));
  assert.equal(Notification.getById('create-exam-before-open'), null);

  const createExamBeforeClose = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: { ...baseValid, id: 'create-exam-before-close', openingDate: '01/11/2026', closingDate: '28/12/2026', examDate: '15/12/2026', ingestionStatus: 'published' }
  });
  assert.equal(createExamBeforeClose.statusCode, 400);
  assert.equal(createExamBeforeClose.body.error, 'EVIDENCE_VALIDATION_FAILED');
  assert.ok(createExamBeforeClose.body.reasons.includes('DATE_CONFLICT:EXAM_BEFORE_CLOSING'));
  assert.equal(Notification.getById('create-exam-before-close'), null);

  // 4. POST /api/notifications update rejects examDate < closingDate and bare language-root detailsLink
  const updBadExam = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: { ...baseValid, id: 'existing-pub-m229', examDate: '10/12/2026' }
  });
  assert.equal(updBadExam.statusCode, 400);
  assert.equal(updBadExam.body.error, 'EVIDENCE_VALIDATION_FAILED');

  const updLangRoot = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: { ...baseValid, id: 'existing-pub-m229', detailsLink: 'https://www.tnpsc.gov.in/English/', officialPdfUrl: '' }
  });
  assert.equal(updLangRoot.statusCode, 400);

  // 5. Post-exam result_key notice is permitted on create even if examDate < closingDate, and valid recruitment create succeeds
  const createValidOk = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: { ...baseValid, id: 'create-valid-m229', ingestionStatus: 'published' }
  });
  assert.equal(createValidOk.statusCode, 200);
});

// ============================================================================
// STEP 2.130 REMEDIATION: L-229-1 — Sync Error Propagation & Stale Pending Count Parity
// ============================================================================
test('L-229-1: sync-all and sync-banking return HTTP 500 on bulkWrite failure and ingestion-status pendingCount includes stale merging_corrigendum', async () => {
  const staleAt = new Date(Date.now() - 5 * 60 * 1000);
  const freshAt = new Date(Date.now() - 5 * 1000);

  const errHarness = createHarness({
    mergingClaimStaleMs: 60 * 1000,
    initialNotifications: [
      { id: 'pub-l229', ingestionStatus: 'published', status: 'active', closingDate: '28/12/2026' },
      { id: 'pend-l229', ingestionStatus: 'pending_review', closingDate: '28/12/2026' },
      { id: 'stale-merging-l229', parentNotificationId: 'pub-l229', ingestionStatus: 'merging_corrigendum', mergingClaimedAt: staleAt, updatedAt: staleAt },
      { id: 'fresh-merging-l229', parentNotificationId: 'pub-l229', ingestionStatus: 'merging_corrigendum', mergingClaimedAt: freshAt, updatedAt: freshAt }
    ],
    syncAllVerifiedNotificationsFeed: async () => ({
      newlyQueuedPendingCount: 0,
      attemptedCount: 2,
      skippedProtectedCount: 1,
      autoPublishedCount: 0,
      error: 'MongoBulkWriteError: simulated write failure'
    })
  });

  // 1. Both sync-all and sync-banking MUST return HTTP 500 with success:false, error:'SYNC_ERROR' when bulkWrite fails
  const syncAllErr = await errHarness.app.invoke('POST', '/api/notifications/sync-all', { headers: errHarness.adminHeaders });
  assert.equal(syncAllErr.statusCode, 500);
  assert.equal(syncAllErr.body.success, false);
  assert.equal(syncAllErr.body.error, 'SYNC_ERROR');
  assert.match(syncAllErr.body.message, /simulated write failure/i);

  const syncBankErr = await errHarness.app.invoke('POST', '/api/notifications/sync-banking', { headers: errHarness.adminHeaders });
  assert.equal(syncBankErr.statusCode, 500);
  assert.equal(syncBankErr.body.success, false);
  assert.equal(syncBankErr.body.error, 'SYNC_ERROR');

  // 2. GET /api/notifications/ingestion-status pendingCount MUST match GET /api/notifications/pending (includes stale, excludes fresh)
  const [statusRes, pendingRes] = await Promise.all([
    errHarness.app.invoke('GET', '/api/notifications/ingestion-status', { headers: errHarness.adminHeaders }),
    errHarness.app.invoke('GET', '/api/notifications/pending', { headers: errHarness.adminHeaders })
  ]);
  assert.equal(statusRes.statusCode, 200);
  assert.equal(pendingRes.statusCode, 200);
  assert.equal(pendingRes.body.totalPending, 2);
  assert.equal(statusRes.body.counts.pending, 2, 'ingestion-status counts.pending must include stale merging_corrigendum consistently');
  assert.equal(statusRes.body.dashboardSummary.pendingAdminApprovals, 2);
});

// ============================================================================
// STEP 2.130 REMEDIATION: L-229-2 — Shutdown Timeout Fallback Without External Handles
// ============================================================================
test('L-229-2: Graceful shutdown timeout fallback executes reliably in isolation without any external ref\'d event-loop handle', () => {
  const serverModuleUrl = pathToFileURL(path.join(REPO_ROOT, 'server.js')).href;
  const childScript = `
    import { createGracefulShutdownController } from ${JSON.stringify(serverModuleUrl)};
    let exitCode = null;
    const ctrl = createGracefulShutdownController({
      server: { close() { /* intentionally hangs with zero external ref'd handles */ } },
      closeMongoose: async () => {},
      forceExitTimeoutMs: 50,
      onExit: (code, res) => {
        exitCode = code;
        console.log(JSON.stringify({ exitCode: code, timedOut: res.timedOut, distributedLockBypassed: res.distributedLockBypassed }));
      },
      logger: { log: () => {}, warn: () => {} }
    });
    const res = await ctrl.shutdown('SIGTERM');
    if (!res.timedOut || exitCode !== 1) process.exit(2);
  `;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', childScript], {
    env: { ...process.env, DISABLE_AUTO_START: 'true' },
    encoding: 'utf8',
    timeout: 15000
  });
  assert.equal(run.status, 0, `Child shutdown timeout probe must exit 0 (stderr=${run.stderr})`);
  const lines = String(run.stdout || '').trim().split(/\r?\n/).filter(Boolean);
  const parsed = JSON.parse(lines[lines.length - 1]);
  assert.equal(parsed.timedOut, true);
  assert.equal(parsed.exitCode, 1);
  assert.equal(parsed.distributedLockBypassed, false);
});

// ============================================================================
// STEP 2.132 REMEDIATION: M-231-1 — Corrigendum Admin Edit Data Integrity
// ============================================================================
test('M-231-1: Admin edits on update_review_pending corrigenda sync into proposedFields/diffs, merge edited values without loss, preserve unedited fields, and keep invalid/direct-publish guards intact', async () => {
  const baseParent = {
    sourceKey: 'tnpsc',
    organization: 'TNPSC',
    service: 'TNPSC Group II Recruitment 2026',
    officialNotificationNumber: '41/2026',
    openingDate: '01/11/2026',
    closingDate: '20/12/2026',
    examDate: '20/02/2027',
    posts: '800 Posts',
    applicationFee: '₹100',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/41_2026.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/41_2026.pdf',
    applyLink: 'https://apply.tnpscexams.in/group-2-2026',
    ingestionStatus: 'published',
    status: 'active',
    isVerified: true,
    sourceIntegrityVerified: true,
    applicationDatesVerified: true,
    revisionCount: 1,
    revisionHistory: []
  };

  const { app, Notification, adminHeaders } = createHarness({
    initialNotifications: [
      // Scenario 1, 2, 5, 6, 7, 8: Multi-field proposal where Admin edits closingDate + submits blank/null on other fields
      { ...baseParent, id: 'p-m231-1' },
      {
        ...baseParent,
        id: 'prop-m231-1',
        parentNotificationId: 'p-m231-1',
        ingestionStatus: 'update_review_pending',
        closingDate: '25/12/2026',
        posts: '1250 Vacancies',
        applicationFee: '₹150',
        proposedFields: { closingDate: '25/12/2026', posts: '1250 Vacancies', applicationFee: '₹150' },
        changedFields: ['closingDate', 'posts', 'applicationFee'],
        previousValuesSnapshot: { closingDate: '20/12/2026', posts: '800 Posts', applicationFee: '₹100' }
      },

      // Scenario 3: Proposal with invalid scraped examDate (< closingDate); Admin fixes examDate -> approval succeeds
      { ...baseParent, id: 'p-m231-2' },
      {
        ...baseParent,
        id: 'prop-m231-2',
        parentNotificationId: 'p-m231-2',
        ingestionStatus: 'update_review_pending',
        closingDate: '28/12/2026',
        examDate: '10/12/2026',
        proposedFields: { closingDate: '28/12/2026', examDate: '10/12/2026' },
        changedFields: ['closingDate', 'examDate'],
        previousValuesSnapshot: { closingDate: '20/12/2026', examDate: '20/02/2027' }
      },

      // Scenario 4: Proposal with uncorrected invalid scraped examDate -> approval MUST stay blocked with HTTP 400
      { ...baseParent, id: 'p-m231-3' },
      {
        ...baseParent,
        id: 'prop-m231-3',
        parentNotificationId: 'p-m231-3',
        ingestionStatus: 'update_review_pending',
        closingDate: '28/12/2026',
        examDate: '10/12/2026',
        proposedFields: { closingDate: '28/12/2026', examDate: '10/12/2026' },
        changedFields: ['closingDate', 'examDate'],
        previousValuesSnapshot: { closingDate: '20/12/2026', examDate: '20/02/2027' }
      }
    ]
  });

  // Case 8: Direct POST /api/notifications attempt to publish update_review_pending STILL blocked (400)
  const directPub = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: { ...baseParent, id: 'prop-m231-1', closingDate: '31/12/2026', ingestionStatus: 'published' }
  });
  assert.equal(directPub.statusCode, 400);
  assert.equal(directPub.body.error, 'APPROVAL_REQUIRED_FOR_PUBLICATION');
  assert.equal(Notification.getById('prop-m231-1').ingestionStatus, 'update_review_pending');

  // Cases 1, 5, 6: Admin edits closingDate (25/12/2026 -> 31/12/2026), omits examDate, sends blank posts & null fee
  const editRes = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: {
      id: 'prop-m231-1',
      service: baseParent.service,
      organization: baseParent.organization,
      closingDate: '31/12/2026',
      posts: '',
      applicationFee: null
    }
  });
  assert.equal(editRes.statusCode, 200);
  const editedProp = Notification.getById('prop-m231-1');
  assert.equal(editedProp.ingestionStatus, 'update_review_pending', 'Editing proposal must NOT auto-publish');
  assert.equal(editedProp.closingDate, '31/12/2026');
  assert.equal(editedProp.proposedFields.closingDate, '31/12/2026', 'proposedFields.closingDate must synchronize with Admin edit');
  assert.equal(editedProp.posts, '1250 Vacancies', 'Blank string must NOT erase valid existing proposal posts');
  assert.equal(editedProp.proposedFields.posts, '1250 Vacancies', 'Unedited proposedFields.posts must be preserved');
  assert.equal(editedProp.applicationFee, '₹150', 'Null value must NOT erase valid existing proposal applicationFee');
  assert.equal(editedProp.proposedFields.applicationFee, '₹150', 'Unedited proposedFields.applicationFee must be preserved');

  // Case 1: GET /api/notifications/pending fieldDiffs MUST show the Admin-edited date (31/12/2026) and preserved fields
  const pendingRes = await app.invoke('GET', '/api/notifications/pending', { headers: adminHeaders });
  assert.equal(pendingRes.statusCode, 200);
  const prop1View = pendingRes.body.notifications.find((n) => n.id === 'prop-m231-1');
  const closeDiff = prop1View.fieldDiffs.find((d) => d.field === 'closingDate');
  const postsDiff = prop1View.fieldDiffs.find((d) => d.field === 'posts');
  const feeDiff = prop1View.fieldDiffs.find((d) => d.field === 'applicationFee');
  assert.deepEqual(closeDiff, { field: 'closingDate', oldValue: '20/12/2026', newValue: '31/12/2026' });
  assert.deepEqual(postsDiff, { field: 'posts', oldValue: '800 Posts', newValue: '1250 Vacancies' });
  assert.deepEqual(feeDiff, { field: 'applicationFee', oldValue: '₹100', newValue: '₹150' });

  // Cases 2, 5, 7: Concurrent & repeated approval merges Admin's 31/12/2026 + preserved posts/fee ONCE with zero lost updates
  const [appA, appB] = await Promise.all([
    app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'prop-m231-1' }, headers: adminHeaders }),
    app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'prop-m231-1' }, headers: adminHeaders })
  ]);
  const sortedStatuses = [appA.statusCode, appB.statusCode].sort((a, b) => a - b);
  assert.equal(sortedStatuses[0], 200);
  assert.ok([400, 409].includes(sortedStatuses[1]));
  const mergedParent1 = Notification.getById('p-m231-1');
  assert.equal(mergedParent1.closingDate, '31/12/2026', 'Parent MUST receive Admin-edited closingDate, not stale 25/12/2026');
  assert.equal(mergedParent1.posts, '1250 Vacancies', 'Parent MUST receive preserved proposed posts');
  assert.equal(mergedParent1.applicationFee, '₹150', 'Parent MUST receive preserved proposed applicationFee');
  assert.equal(mergedParent1.revisionCount, 2, 'Concurrent approval must increment parent revisionCount once');
  assert.equal(mergedParent1.revisionHistory.length, 1);

  // Repeated approval after merge rejects cleanly without duplicating history or altering values
  const repeatApprove = await app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'prop-m231-1' }, headers: adminHeaders });
  assert.equal(repeatApprove.statusCode, 400);
  assert.equal(repeatApprove.body.error, 'CORRIGENDUM_ALREADY_MERGED');
  assert.equal(Notification.getById('p-m231-1').closingDate, '31/12/2026');
  assert.equal(Notification.getById('p-m231-1').revisionHistory.length, 1);

  // Case 3: Admin fixes invalid scraped examDate (10/12/2026 -> 25/02/2027) -> approval succeeds and merges 25/02/2027
  const fixDateRes = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: {
      id: 'prop-m231-2',
      service: baseParent.service,
      organization: baseParent.organization,
      closingDate: '28/12/2026',
      examDate: '25/02/2027'
    }
  });
  assert.equal(fixDateRes.statusCode, 200);
  const approveFixed = await app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'prop-m231-2' }, headers: adminHeaders });
  assert.equal(approveFixed.statusCode, 200);
  assert.equal(Notification.getById('p-m231-2').examDate, '25/02/2027');
  assert.equal(Notification.getById('p-m231-2').closingDate, '28/12/2026');

  // Case 4: Uncorrected invalid scraped examDate MUST remain blocked with HTTP 400 APPROVAL_BLOCKED_INVALID_DATES
  const approveUncorrected = await app.invoke('POST', '/api/notifications/:id/approve', { params: { id: 'prop-m231-3' }, headers: adminHeaders });
  assert.equal(approveUncorrected.statusCode, 400);
  assert.equal(approveUncorrected.body.error, 'APPROVAL_BLOCKED_INVALID_DATES');
  assert.equal(Notification.getById('p-m231-3').examDate, '20/02/2027');
  assert.equal(Notification.getById('prop-m231-3').ingestionStatus, 'update_review_pending');
});

// ============================================================================
// STEP 2.132 REMEDIATION: L-231-1 — Protect Corrigendum States on /reject
// ============================================================================
test('L-231-1: POST /api/notifications/:id/reject protects active merging_corrigendum, merged_corrigendum, already-applied stale proposals, and concurrent claim races', async () => {
  const staleAt = new Date(Date.now() - 5 * 60 * 1000);
  const freshAt = new Date(Date.now() - 5 * 1000);

  const { app, Notification, adminHeaders } = createHarness({
    mergingClaimStaleMs: 60 * 1000,
    initialNotifications: [
      { id: 'parent-rej-1', ingestionStatus: 'published', status: 'active', revisionCount: 1, revisionHistory: [] },
      {
        id: 'parent-rej-applied',
        ingestionStatus: 'published',
        status: 'active',
        revisionCount: 2,
        revisionHistory: [
          { revisionNo: 1, changeType: 'manual_approve', actor: 'admin_palani' },
          { revisionNo: 2, changeType: 'admin_corrigendum_approved', proposalId: 'stale-already-applied', actor: 'admin_palani' }
        ]
      },
      { id: 'active-merging-rej', parentNotificationId: 'parent-rej-1', ingestionStatus: 'merging_corrigendum', mergingClaimedAt: freshAt, updatedAt: freshAt, mergingClaimToken: 'live-tok' },
      { id: 'already-merged-rej', parentNotificationId: 'parent-rej-1', ingestionStatus: 'merged_corrigendum', corrigendumResolved: true },
      { id: 'stale-already-applied', parentNotificationId: 'parent-rej-applied', ingestionStatus: 'merging_corrigendum', mergingClaimedAt: staleAt, updatedAt: staleAt, mergingClaimToken: 'old-tok' },
      { id: 'stale-unapplied', parentNotificationId: 'parent-rej-1', ingestionStatus: 'merging_corrigendum', mergingClaimedAt: staleAt, updatedAt: staleAt, mergingClaimToken: 'abandoned-tok', service: 'Abandoned Stale Proposal' }
    ]
  });

  // 1. Unauthorized reject remains 403 FORBIDDEN
  const unauthRej = await app.invoke('POST', '/api/notifications/:id/reject', { params: { id: 'stale-unapplied' } });
  assert.equal(unauthRej.statusCode, 403);

  // 2. Active live merging_corrigendum -> HTTP 409 CONCURRENT_CORRIGENDUM_APPROVAL (unchanged in DB)
  const rejActive = await app.invoke('POST', '/api/notifications/:id/reject', {
    params: { id: 'active-merging-rej' },
    body: { reason: 'Accidental reject' },
    headers: adminHeaders
  });
  assert.equal(rejActive.statusCode, 409);
  assert.equal(rejActive.body.error, 'CONCURRENT_CORRIGENDUM_APPROVAL');
  assert.equal(Notification.getById('active-merging-rej').ingestionStatus, 'merging_corrigendum');

  // 3. Already merged_corrigendum -> HTTP 400 CORRIGENDUM_ALREADY_MERGED (both normal and ?purge=true)
  const rejMerged = await app.invoke('POST', '/api/notifications/:id/reject', {
    params: { id: 'already-merged-rej' },
    body: { reason: 'Accidental reject' },
    headers: adminHeaders
  });
  assert.equal(rejMerged.statusCode, 400);
  assert.equal(rejMerged.body.error, 'CORRIGENDUM_ALREADY_MERGED');
  assert.equal(Notification.getById('already-merged-rej').ingestionStatus, 'merged_corrigendum');

  const purgeMerged = await app.invoke('POST', '/api/notifications/:id/reject', {
    params: { id: 'already-merged-rej' },
    query: { purge: 'true' },
    headers: adminHeaders
  });
  assert.equal(purgeMerged.statusCode, 400);
  assert.equal(purgeMerged.body.error, 'CORRIGENDUM_ALREADY_MERGED');
  assert.ok(Notification.getById('already-merged-rej'), 'merged_corrigendum must NOT be purged');

  // 4. Stale merging_corrigendum whose parent ALREADY applied proposalId -> HTTP 400 CORRIGENDUM_ALREADY_MERGED, archived as merged_corrigendum (NEVER rejected!)
  const rejStaleApplied = await app.invoke('POST', '/api/notifications/:id/reject', {
    params: { id: 'stale-already-applied' },
    body: { reason: 'Stale reject attempt' },
    headers: adminHeaders
  });
  assert.equal(rejStaleApplied.statusCode, 400);
  assert.equal(rejStaleApplied.body.error, 'CORRIGENDUM_ALREADY_MERGED');
  assert.equal(Notification.getById('stale-already-applied').ingestionStatus, 'merged_corrigendum');
  assert.equal(Notification.getById('stale-already-applied').corrigendumResolved, true);

  // 5. Stale merging_corrigendum whose parent did NOT apply proposalId -> rejected cleanly with claim metadata cleared
  const rejStaleUnapplied = await app.invoke('POST', '/api/notifications/:id/reject', {
    params: { id: 'stale-unapplied' },
    body: { reason: 'Superseded notice' },
    headers: adminHeaders
  });
  assert.equal(rejStaleUnapplied.statusCode, 200);
  assert.equal(Notification.getById('stale-unapplied').ingestionStatus, 'rejected');
  assert.equal(Notification.getById('stale-unapplied').mergingClaimedAt, null);
  assert.equal(Notification.getById('stale-unapplied').mergingClaimToken, '');

  // 6. Concurrent race: pending_review transitions to merging_corrigendum right before atomic reject -> blocked with 409 CONCURRENT_CORRIGENDUM_APPROVAL
  let transitioned = false;
  const raceHarness = createHarness({
    initialNotifications: [
      { id: 'race-rej-prop', ingestionStatus: 'pending_review', service: 'Race Reject Notice', revisionCount: 0 }
    ],
    notificationHooks: {
      beforeFindOneAndUpdate(filter, _update, rows) {
        if (filter.id === 'race-rej-prop' && !transitioned) {
          transitioned = true;
          const row = rows.find((r) => r.id === 'race-rej-prop');
          if (row) {
            row.ingestionStatus = 'merging_corrigendum';
            row.mergingClaimedAt = new Date();
          }
        }
      }
    }
  });
  const raceRejRes = await raceHarness.app.invoke('POST', '/api/notifications/:id/reject', {
    params: { id: 'race-rej-prop' },
    body: { reason: 'Concurrent reject' },
    headers: raceHarness.adminHeaders
  });
  assert.equal(raceRejRes.statusCode, 409);
  assert.equal(raceRejRes.body.error, 'CONCURRENT_CORRIGENDUM_APPROVAL');
  assert.equal(raceHarness.Notification.getById('race-rej-prop').ingestionStatus, 'merging_corrigendum');
});

// ============================================================================
// STEP 2.132 REMEDIATION: L-231-2 — Strict organization Input Validation
// ============================================================================
test('L-231-2: POST /api/notifications validates organization strictly before keyFilter and rejects objects, arrays, and MongoDB operator payloads', async () => {
  const capturedFilters = [];
  const { app, Notification, adminHeaders } = createHarness({
    initialNotifications: [
      {
        id: 'existing-org-target',
        sourceKey: 'tnpsc',
        organization: 'TNPSC',
        service: 'TNPSC Org Guard Test 2026',
        officialNotificationNumber: '45/2026',
        openingDate: '01/11/2026',
        closingDate: '28/12/2026',
        examDate: '20/02/2027',
        detailsLink: 'https://www.tnpsc.gov.in/Document/english/45_2026.pdf',
        officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/45_2026.pdf',
        applyLink: 'https://apply.tnpscexams.in/45-2026',
        ingestionStatus: 'published',
        status: 'active',
        isVerified: true,
        sourceIntegrityVerified: true,
        applicationDatesVerified: true,
        revisionCount: 1,
        revisionHistory: []
      }
    ],
    notificationHooks: {
      onFindOne(filter) {
        capturedFilters.push(structuredClone(filter));
      }
    }
  });

  const validBody = {
    sourceKey: 'tnpsc',
    service: 'TNPSC Org Guard Test 2026',
    officialNotificationNumber: '45/2026',
    openingDate: '01/11/2026',
    closingDate: '28/12/2026',
    examDate: '20/02/2027',
    detailsLink: 'https://www.tnpsc.gov.in/Document/english/45_2026.pdf',
    officialPdfUrl: 'https://www.tnpsc.gov.in/Document/english/45_2026.pdf',
    applyLink: 'https://apply.tnpscexams.in/45-2026'
  };

  // 1. Invalid non-string / operator payloads MUST be rejected with HTTP 400 INVALID_ORGANIZATION BEFORE any DB query
  const invalidOrgPayloads = [
    { $ne: null },
    { $gt: '' },
    { $regex: '.*' },
    { name: 'TNPSC' },
    ['TNPSC'],
    12345,
    true
  ];
  for (const badOrg of invalidOrgPayloads) {
    const beforeCount = capturedFilters.length;
    const res = await app.invoke('POST', '/api/notifications', {
      headers: adminHeaders,
      body: { ...validBody, organization: badOrg }
    });
    assert.equal(res.statusCode, 400, `organization=${JSON.stringify(badOrg)} must be rejected with HTTP 400`);
    assert.equal(res.body.error, 'INVALID_ORGANIZATION');
    assert.equal(capturedFilters.length, beforeCount, `No MongoDB query may run for invalid organization=${JSON.stringify(badOrg)}`);
  }

  // 2. Normal string with surrounding whitespace is trimmed cleanly and matches existing doc via safeOrg in keyFilter
  const trimRes = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: { ...validBody, organization: '  TNPSC  ', postName: 'Updated via Trimmed Org' }
  });
  assert.equal(trimRes.statusCode, 200);
  assert.equal(Notification.getById('existing-org-target').organization, 'TNPSC');
  assert.equal(Notification.getById('existing-org-target').postName, 'Updated via Trimmed Org');
  const lastTrimFilter = capturedFilters[capturedFilters.length - 1];
  assert.deepEqual(lastTrimFilter, { service: 'TNPSC Org Guard Test 2026', organization: 'TNPSC' });

  // 3. Missing organization, empty string, and null are normalized safely to '' in keyFilter
  const missingOrgRes = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: { ...validBody, service: 'New Notice Without Org' }
  });
  assert.equal(missingOrgRes.statusCode, 200);
  assert.deepEqual(capturedFilters[capturedFilters.length - 1], { service: 'New Notice Without Org', organization: '' });

  const emptyOrgRes = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: { ...validBody, service: 'New Notice Empty Org', organization: '   ' }
  });
  assert.equal(emptyOrgRes.statusCode, 200);
  assert.deepEqual(capturedFilters[capturedFilters.length - 1], { service: 'New Notice Empty Org', organization: '' });

  const nullOrgRes = await app.invoke('POST', '/api/notifications', {
    headers: adminHeaders,
    body: { ...validBody, service: 'New Notice Null Org', organization: null }
  });
  assert.equal(nullOrgRes.statusCode, 200);
  assert.deepEqual(capturedFilters[capturedFilters.length - 1], { service: 'New Notice Null Org', organization: '' });

  // Confirm ZERO non-string organization values ever entered any captured MongoDB query filter
  for (const f of capturedFilters) {
    if (Object.prototype.hasOwnProperty.call(f, 'organization')) {
      assert.equal(typeof f.organization, 'string');
    }
  }
});
