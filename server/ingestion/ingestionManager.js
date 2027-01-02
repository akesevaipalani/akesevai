// server/ingestion/ingestionManager.js
// Durable, Fenced, Trust-Scored Notification Ingestion Orchestrator

import {
  OFFICIAL_EXAM_SOURCES,
  STATE_PSC_DIRECTORY_SOURCES,
  TN_38_DISTRICT_SOURCES,
  ALL_INGESTION_SOURCES,
  INGESTION_CONFIG,
  findRegisteredSourceByKey,
  getRegisteredIngestionSources
} from './sourcesConfig.js';
import {
  generateNotificationFingerprint,
  buildDeterministicId,
  isDuplicateNotification
} from './deduplicationHelper.js';
import {
  buildIdentityFingerprint,
  computeContentHash,
  evaluateCorrigendumUpdate
} from './corrigendumHelper.js';
import { safeVerifyOfficialDocument } from './fetchHelper.js';
import { evaluateCandidateTrust } from './trustScoringEngine.js';
import {
  DEFAULT_LOCK_KEY,
  LEASE_DURATION_MS,
  HEARTBEAT_INTERVAL_MS,
  generateRunId,
  generateJobId,
  supportsMongoTransactions,
  acquireIngestionLock,
  renewIngestionLock,
  assertLockOwnership,
  releaseIngestionLock,
  recoverStaleIngestionJobs
} from './ingestionLockHelper.js';
import {
  getKolkataToday,
  isSafePdfPathnameUrl,
  parseDateDetailed,
  calculateApplicationStatus,
  calculateExamStatus,
  calculateResultStatus,
  resolveNotificationLifecycleStatus,
  enrichNotificationWithDateStatus,
  deduplicateNotificationsById,
  NOTIFICATION_LIFECYCLE_STATUS
} from '../../src/utils/notificationDateHelper.js';

import { scrapeTnpscNotifications, scrapeTnusrbNotifications, scrapeTrbNotifications, scrapeMrbNotifications } from './scrapers/tnStateScraper.js';
import { scrapeIbpsNotifications, scrapeSbiNotifications, scrapeRbiNotifications } from './scrapers/bankingScraper.js';
import { scrapeUpscNotifications, scrapeSscNotifications, scrapeRrbNotifications, scrapeIndiaPostNotifications, scrapeIcmrRecruitmentNotifications, scrapeCentralRecruitmentLinks } from './scrapers/centralGovtScraper.js';
import {
  scrapeIndianArmyNotifications,
  scrapeIndianNavyNotifications,
  scrapeIndianAirforceNotifications,
  scrapeCtetNotifications,
  scrapeKvsNotifications
} from './scrapers/defenceTeachingScraper.js';
import {
  scrapeLicNotifications,
  scrapeNiaclNotifications,
  scrapeBelNotifications,
  scrapeBhelNotifications
} from './scrapers/insurancePsuScraper.js';
import { DISTRICT_OFFICIAL_SOURCES_REGISTRY } from './districtSourcesInventory.js';
import { scrapePilotDistrictSource } from './scrapers/districtRecruitmentScraper.js';

// Handler map from source key to scraper function
const SCRAPER_MAP = {
  tnpsc: scrapeTnpscNotifications,
  tnusrb: scrapeTnusrbNotifications,
  trb_tn: scrapeTrbNotifications,
  mrb_tn: scrapeMrbNotifications,
  ibps: scrapeIbpsNotifications,
  sbi_careers: scrapeSbiNotifications,
  rbi_vacancies: scrapeRbiNotifications,
  tnrd_recruitment: scrapeCentralRecruitmentLinks,
  upsc_active: scrapeUpscNotifications,
  ssc_notices: scrapeSscNotifications,
  rrb_chennai: scrapeRrbNotifications,
  india_post_gds: scrapeIndiaPostNotifications,
  icmr_recruitment: scrapeIcmrRecruitmentNotifications,
  isro_careers: scrapeCentralRecruitmentLinks,
  drdo_careers: scrapeCentralRecruitmentLinks,
  bhel_psu: scrapeCentralRecruitmentLinks,
  ncs_govt_jobs: scrapeCentralRecruitmentLinks,
  nabard_careers: scrapeCentralRecruitmentLinks,
  gic_careers: scrapeCentralRecruitmentLinks,
  canara_bank_careers: scrapeCentralRecruitmentLinks,
  union_bank_careers: scrapeCentralRecruitmentLinks,
  indian_bank_careers: scrapeCentralRecruitmentLinks,
  central_bank_careers: scrapeCentralRecruitmentLinks,
  bank_of_india_careers: scrapeCentralRecruitmentLinks,
  iob_careers: scrapeCentralRecruitmentLinks,
  exim_bank_careers: scrapeCentralRecruitmentLinks,
  indian_coast_guard: scrapeCentralRecruitmentLinks,
  capf_crpf: scrapeCentralRecruitmentLinks,
  csir_careers: scrapeCentralRecruitmentLinks,
  icar_asrb: scrapeCentralRecruitmentLinks,
  aiims_exams: scrapeCentralRecruitmentLinks,
  central_univ_cutn: scrapeCentralRecruitmentLinks,
  ...Object.fromEntries(STATE_PSC_DIRECTORY_SOURCES.map((source) => [source.key, scrapeCentralRecruitmentLinks])),
  ...Object.fromEntries(TN_38_DISTRICT_SOURCES.map((source) => [source.key, scrapePilotDistrictSource])),
  ...Object.fromEntries(DISTRICT_OFFICIAL_SOURCES_REGISTRY.map((source) => [source.sourceKey, scrapePilotDistrictSource])),
  indian_army: scrapeIndianArmyNotifications,
  indian_navy: scrapeIndianNavyNotifications,
  indian_airforce: scrapeIndianAirforceNotifications,
  ctet_cbse: scrapeCtetNotifications,
  kvs_delhi: scrapeKvsNotifications,
  lic_careers: scrapeLicNotifications,
  niacl_careers: scrapeNiaclNotifications,
  bel_psu: scrapeBelNotifications,
  bhel_psu: scrapeBhelNotifications
};

export function getScraperForSource(sourceKey) {
  return SCRAPER_MAP[String(sourceKey || '')] || null;
}

// Fallback in-memory diagnostics cache (supplemented by persistent MongoDB models when available)
let lastIngestionState = {
  lastRunAt: null,
  lastJobId: null,
  lastRunId: null,
  lastFencingToken: 0,
  durationMs: 0,
  sourcesAttempted: 0,
  sourcesSucceeded: 0,
  sourcesFailed: 0,
  newRecordsInserted: 0,
  autoPublishedCount: 0,
  pendingReviewCount: 0,
  quarantinedCount: 0,
  corrigendaUpdatedCount: 0,
  duplicatesSkipped: 0,
  rejectedSkipped: 0,
  errors: [],
  sourceResults: {}
};

// In-process concurrency fallback when running without IngestionLock model
let isInMemoryRunning = false;
let currentRunStartedAt = null;

export function isIngestionInProgress() {
  return isInMemoryRunning;
}

export function getIngestionStatus() {
  return {
    isIngestionRunning: isInMemoryRunning,
    currentRunStartedAt,
    ...lastIngestionState
  };
}

function emptySourceStats() {
  return {
    itemsFound: 0,
    newlyInserted: 0,
    autoPublished: 0,
    pendingReview: 0,
    quarantined: 0,
    corrigendaUpdated: 0,
    duplicatesSkipped: 0,
    rejectedSkipped: 0,
    invalidDateCount: 0
  };
}

function isPlaceholderPostsValue(val) {
  const norm = String(val ?? '').trim().toLowerCase();
  return !norm || norm === 'not specified' || norm === 'multiple posts';
}

/**
 * Normalizes scraped `vacancies` into the Mongoose `notificationSchema.posts` field
 * without discarding or overwriting an existing valid `posts` value.
 */
export function normalizeNotificationPosts(item = {}) {
  const existingPosts = String(item?.posts ?? '').trim();
  const rawVacancies = String(item?.vacancies ?? '').trim();

  if (!isPlaceholderPostsValue(existingPosts)) {
    return existingPosts;
  }
  if (!isPlaceholderPostsValue(rawVacancies)) {
    return rawVacancies;
  }
  if (existingPosts) {
    return existingPosts;
  }
  if (rawVacancies) {
    return rawVacancies;
  }
  return 'Not Specified';
}

/**
 * Recomputes aggregate job summary strictly from current per-source checkpoints.
 * Prevents cumulative += double-counting if any interrupted source is retried after crash.
 */
export function recomputeJobSummary(sourceQueue = []) {
  const agg = {
    sourcesQueued: sourceQueue.length,
    sourcesRemaining: 0,
    sourcesAttempted: 0,
    sourcesSucceeded: 0,
    sourcesFailed: 0,
    newRecordsInserted: 0,
    autoPublishedCount: 0,
    pendingReviewCount: 0,
    quarantinedCount: 0,
    corrigendaUpdatedCount: 0,
    duplicatesSkipped: 0,
    rejectedSkipped: 0
  };

  for (const slot of sourceQueue) {
    if (slot.status === 'completed' || slot.status === 'failed') {
      agg.sourcesAttempted++;
    } else {
      agg.sourcesRemaining++;
    }
    if (slot.status === 'completed') {
      agg.sourcesSucceeded++;
    } else if (slot.status === 'failed') {
      agg.sourcesFailed++;
    }
    const st = slot.stats || {};
    agg.newRecordsInserted += st.newlyInserted || 0;
    agg.autoPublishedCount += st.autoPublished || 0;
    agg.pendingReviewCount += st.pendingReview || 0;
    agg.quarantinedCount += st.quarantined || 0;
    agg.corrigendaUpdatedCount += st.corrigendaUpdated || 0;
    agg.duplicatesSkipped += st.duplicatesSkipped || 0;
    agg.rejectedSkipped += st.rejectedSkipped || 0;
  }

  return agg;
}

/**
 * Executes a callback inside a MongoDB transaction when replica-set transactions are supported,
 * verifying lock ownership on every retry, or executes directly in standalone/mock mode.
 */
async function executeWithTransactionOrStandalone({
  useTransactions,
  mongooseConnection,
  IngestionLock,
  lockKey,
  runId,
  fencingToken,
  getNow,
  workFn
}) {
  if (!useTransactions || !mongooseConnection || typeof mongooseConnection.startSession !== 'function') {
    await assertLockOwnership(IngestionLock, { lockKey, runId, fencingToken, now: getNow() });
    return await workFn(null);
  }

  const maxTxAttempts = 2;
  for (let attempt = 1; attempt <= maxTxAttempts; attempt++) {
    const session = await mongooseConnection.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        await assertLockOwnership(IngestionLock, { lockKey, runId, fencingToken, now: getNow(), session });
        result = await workFn(session);
      });
      return result;
    } catch (txErr) {
      if (txErr?.code === 'FENCING_OWNERSHIP_LOST') {
        throw txErr;
      }
      const isTransient =
        txErr?.errorLabels?.includes('TransientTransactionError') ||
        txErr?.code === 112 ||
        String(txErr?.message || '').includes('WriteConflict');

      if (!isTransient || attempt >= maxTxAttempts) {
        throw txErr;
      }
      // Verify ownership BEFORE retrying a TransientTransactionError
      await assertLockOwnership(IngestionLock, { lockKey, runId, fencingToken, now: getNow() });
    } finally {
      await session.endSession();
    }
  }
}

/**
 * Idempotently updates persistent IngestionSourceHealth telemetry using fencing guard
 * and per-job once-only counter tracking (`lastCountedJobId !== jobId`).
 */
async function persistSourceHealthTelemetry(IngestionSourceHealth, params) {
  if (!IngestionSourceHealth || params?.dryRun) return;
  const {
    source,
    jobId,
    runId,
    fencingToken,
    ranAt,
    durationMs,
    status,
    error = '',
    failureCode = '',
    httpStatus = null,
    stats = {}
  } = params;

  const parsedHttpStatus = Number.isFinite(Number(httpStatus)) && Number(httpStatus) > 0 ? Number(httpStatus) : null;

  const baseSet = {
    sourceName: source.name,
    category: source.category,
    coverageTier: source.coverageTier || (source.districtId ? 'tn_district_38' : 'national_state'),
    districtId: source.districtId || '',
    url: source.url || source.recruitmentUrl || '',
    homepage: source.homepage || '',
    enabled: Boolean(source.enabled),
    lastAttemptAt: ranAt,
    lastStatus: status,
    lastError: status === 'ok' ? '' : String(error || '').slice(0, 500),
    lastFailureCode: status === 'ok' ? '' : String(failureCode || '').slice(0, 80),
    lastHttpStatus: status === 'ok' ? 200 : parsedHttpStatus,
    lastDurationMs: durationMs,
    lastItemsExtracted: stats.itemsFound || 0,
    lastInserted: stats.newlyInserted || 0,
    lastUpdated: stats.corrigendaUpdated || 0,
    lastDuplicatesSkipped: stats.duplicatesSkipped || 0,
    lastQuarantined: stats.quarantined || 0,
    lastInvalidDateCount: stats.invalidDateCount || 0,
    lastRunId: runId,
    lastJobId: jobId,
    lastWriteFencingToken: fencingToken,
    updatedAt: ranAt,
    ...(status === 'ok' ? { lastSuccessAt: ranAt } : { lastFailureAt: ranAt })
  };

  // Update metadata fenced by lastWriteFencingToken <= fencingToken
  await IngestionSourceHealth.updateOne(
    {
      sourceKey: source.key,
      $or: [
        { lastWriteFencingToken: { $exists: false } },
        { lastWriteFencingToken: { $lte: fencingToken } }
      ]
    },
    {
      $setOnInsert: {
        sourceKey: source.key,
        totalRuns: 0,
        totalSuccesses: 0,
        totalFailures: 0,
        consecutiveFailures: 0,
        recentRuns: []
      },
      $set: baseSet
    },
    { upsert: true }
  ).catch(async (err) => {
    if (err?.code === 11000) {
      await IngestionSourceHealth.updateOne(
        {
          sourceKey: source.key,
          $or: [
            { lastWriteFencingToken: { $exists: false } },
            { lastWriteFencingToken: { $lte: fencingToken } }
          ]
        },
        { $set: baseSet }
      );
    }
  });

  // Increment cumulative counters AT MOST ONCE per jobId even if source is retried after crash
  const runEntry = {
    jobId,
    runId,
    ranAt,
    status,
    durationMs,
    itemsFound: stats.itemsFound || 0,
    inserted: stats.newlyInserted || 0,
    updated: stats.corrigendaUpdated || 0,
    duplicatesSkipped: stats.duplicatesSkipped || 0,
    quarantined: stats.quarantined || 0,
    invalidDateCount: stats.invalidDateCount || 0,
    failureCode: status === 'ok' ? '' : String(failureCode || '').slice(0, 80),
    httpStatus: status === 'ok' ? 200 : parsedHttpStatus,
    error: status === 'ok' ? '' : String(error || '').slice(0, 300)
  };

  const counterSet = {
    lastCountedJobId: jobId
  };
  if (status === 'ok') {
    counterSet.consecutiveFailures = 0;
  }

  await IngestionSourceHealth.updateOne(
    {
      sourceKey: source.key,
      lastCountedJobId: { $ne: jobId },
      $or: [
        { lastWriteFencingToken: { $exists: false } },
        { lastWriteFencingToken: { $lte: fencingToken } }
      ]
    },
    {
      $inc: {
        totalRuns: 1,
        totalSuccesses: status === 'ok' ? 1 : 0,
        totalFailures: status === 'ok' ? 0 : 1,
        ...(status !== 'ok' ? { consecutiveFailures: 1 } : {})
      },
      $set: counterSet,
      $push: {
        recentRuns: { $each: [runEntry], $slice: -10 }
      }
    }
  );
}

export function classifyFailureStatus(result = {}) {
  const errLower = String(result.error || '').toLowerCase();
  const failureCode = String(result.failureCode || '').toUpperCase();
  const status = Number(result.status);

  // 1. CAPTCHA challenges & Bot detection walls
  if (result.requiresCaptcha || /captcha|challenge-running|cf-turnstile|recaptcha/i.test(errLower)) {
    return 'captcha_blocked';
  }

  // 2. DNS Resolution failures
  if (
    failureCode === 'ENOTFOUND' ||
    failureCode === 'EAI_AGAIN' ||
    failureCode === 'DNS_EMPTY' ||
    /getaddrinfo\s+enotfound|dns resolution returned no addresses|dns_empty/i.test(errLower)
  ) {
    return 'dns_failed';
  }

  // 3. TCP Connection failures (refused, unreachable host/network, connection reset)
  if (
    failureCode === 'ECONNREFUSED' ||
    failureCode === 'EHOSTUNREACH' ||
    failureCode === 'ENETUNREACH' ||
    failureCode === 'ECONNRESET' ||
    /econnrefused|ehostunreach|enetunreach|econnreset|connection refused|host unreachable/i.test(errLower)
  ) {
    return 'tcp_failed';
  }

  // 4. TLS / SSL Certificate / Handshake failures
  if (
    failureCode === 'CERT_HAS_EXPIRED' ||
    failureCode === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
    failureCode === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
    failureCode === 'ERR_TLS_CERT_ALTNAME_INVALID' ||
    failureCode === 'CERT_UNTRUSTED' ||
    failureCode === 'EPROTO' ||
    /tls|ssl|handshake|certificate|unable to verify leaf|cert_has_expired|eproto/i.test(errLower)
  ) {
    return 'tls_failed';
  }

  // 4B. Redirect policy / loop rejections
  if (
    failureCode === 'UNTRUSTED_REDIRECT' ||
    failureCode === 'TOO_MANY_REDIRECTS' ||
    failureCode === 'REDIRECT_ERROR' ||
    /untrusted_redirect|too_many_redirects/i.test(errLower)
  ) {
    return 'redirect_blocked';
  }

  // 5. Geographic / IP Blocking
  if (/geo[-_]?block|geographic|region[-_]?block|country[-_]?block/i.test(errLower)) {
    return 'geo_blocked';
  }

  // 5B. HTTP 429 Rate Limited
  if (status === 429 || /\b429\b|too many requests|rate limit/i.test(errLower)) {
    return 'rate_limited';
  }

  // 6. HTTP 403 Forbidden
  if (status === 403 || /\b403\b|forbidden/i.test(errLower)) {
    return 'http_403';
  }

  // 7. HTTP 404 Not Found
  if (status === 404 || /\b404\b|not found/i.test(errLower)) {
    return 'http_404';
  }

  // 8. Timeouts (Socket, Wall-clock, Connect)
  if (
    failureCode === 'ETIMEDOUT' ||
    failureCode === 'WALL_CLOCK_TIMEOUT' ||
    failureCode === 'SOCKET_TIMEOUT' ||
    status === 408 ||
    /timed out|timeout|etimedout/i.test(errLower)
  ) {
    return 'timeout';
  }

  // 9. Server 5xx Errors
  if ((status >= 500 && status < 600) || /internal server error|\bhttp 50\d\b|\b500\b|\b502\b|\b503\b|\b504\b|bad gateway|service unavailable/i.test(errLower)) {
    return 'server_error';
  }

  return 'failed';
}

/**
 * Loads existing notifications with all fields required for deduplication,
 * rejection memory, corrigendum comparison, manual override protection, and fencing.
 */
async function loadExistingNotifications(NotificationModel) {
  return NotificationModel.find({}, {
    id: 1,
    category: 1,
    sourceKey: 1,
    organization: 1,
    service: 1,
    postName: 1,
    notificationNo: 1,
    officialNotificationNumber: 1,
    openingDate: 1,
    closingDate: 1,
    examDate: 1,
    posts: 1,
    qualification: 1,
    ageLimit: 1,
    applicationFee: 1,
    detailsLink: 1,
    officialPdfUrl: 1,
    officialNotificationUrl: 1,
    applyLink: 1,
    sourcePublishedAt: 1,
    ingestionStatus: 1,
    isVerified: 1,
    fingerprint: 1,
    identityFingerprint: 1,
    contentHash: 1,
    rejectedContentHash: 1,
    manualOverrideLock: 1,
    revisionCount: 1,
    originJobId: 1,
    lastWriteFencingToken: 1
  }).lean();
}

/**
 * Runs durable ingestion across registered official exam sources.
 * Supports crash-resumable source checkpoints, monotonic fencing-token locks,
 * SSRF/PDF verification, trust scoring, corrigendum reconciliation, and telemetry.
 */
export async function runAllIngestionJobs(NotificationModel, options = {}) {
  const models = options.models || {};
  const IngestionJob = models.IngestionJob || null;
  const IngestionLock = models.IngestionLock || null;
  const IngestionSourceHealth = models.IngestionSourceHealth || null;
  const IngestionRunLog = models.IngestionRunLog || null;
  const mongooseConnection = models.mongooseConnection || null;

  const getNow = typeof options.now === 'function'
    ? options.now
    : () => (options.now instanceof Date ? options.now : new Date());

  const isStrictReadOnlyDryRun = options.dryRun === true || String(options.dryRun ?? '').trim().toLowerCase() === 'true';
  const lockKey = options.lockKey || DEFAULT_LOCK_KEY;
  const leaseMs = options.leaseMs || LEASE_DURATION_MS;
  const heartbeatMs = options.heartbeatMs || HEARTBEAT_INTERVAL_MS;
  const runId = options.runId || generateRunId();

  // In-memory lock fallback if no distributed lock model is supplied (skipped in strict read-only dry-run)
  if (!isStrictReadOnlyDryRun && !IngestionLock && isInMemoryRunning) {
    const error = new Error('INGESTION_IN_PROGRESS');
    error.code = 'CONCURRENT_INGESTION_LOCKED';
    error.status = 409;
    error.startedAt = currentRunStartedAt;
    throw error;
  }

  let fencingToken = isStrictReadOnlyDryRun ? 0 : 1;
  let acquiredLock = false;
  let heartbeatTimer = null;
  let leaseLost = false;
  let leaseLostReason = '';

  const startTime = getNow().getTime();
  const runStartedIso = new Date(startTime).toISOString();
  if (!isStrictReadOnlyDryRun) {
    isInMemoryRunning = true;
    currentRunStartedAt = runStartedIso;
  }

  try {
    // 1. Recover any crashed stale jobs whose leases expired before acquiring lock
    if (!isStrictReadOnlyDryRun && IngestionJob) {
      await recoverStaleIngestionJobs(IngestionJob, { now: getNow(), maxAttempts: options.maxAttempts || 3 });
    }

    // 2. Acquire durable distributed lock (monotonic fencingToken)
    if (!isStrictReadOnlyDryRun && IngestionLock) {
      const lockRes = await acquireIngestionLock(IngestionLock, {
        lockKey,
        leaseMs,
        runId,
        now: getNow()
      });
      if (!lockRes.acquired) {
        const error = new Error('INGESTION_IN_PROGRESS');
        error.code = 'CONCURRENT_INGESTION_LOCKED';
        error.status = 409;
        error.reason = lockRes.reason;
        error.startedAt = lockRes.existingExpiresAt ? new Date(lockRes.existingExpiresAt).toISOString() : runStartedIso;
        throw error;
      }
      fencingToken = lockRes.fencingToken;
      acquiredLock = true;
    }

    // Check replica-set transaction capability once per run (never needed in read-only dry-run)
    const useTransactions = isStrictReadOnlyDryRun
      ? false
      : await supportsMongoTransactions(mongooseConnection, {
        forceStandaloneMode: Boolean(options.forceStandaloneMode)
      });

    if (!NotificationModel) {
      return {
        runId,
        fencingToken,
        dryRun: isStrictReadOnlyDryRun,
        readOnly: isStrictReadOnlyDryRun,
        persisted: false,
        startedAt: runStartedIso,
        completedAt: getNow().toISOString(),
        durationMs: 0,
        sourcesQueued: 0,
        sourcesRemaining: 0,
        sourcesAttempted: 0,
        sourcesSucceeded: 0,
        sourcesFailed: 0,
        newRecordsInserted: 0,
        autoPublishedCount: 0,
        pendingReviewCount: 0,
        quarantinedCount: 0,
        corrigendaUpdatedCount: 0,
        duplicatesSkipped: 0,
        rejectedSkipped: 0,
        errors: ['NotificationModel is required for persistence'],
        sourceResults: {}
      };
    }

    const hasExplicitSourceKey = options.sourceKey !== undefined && options.sourceKey !== null && options.sourceKey !== '';
    const requestedSourceKey = hasExplicitSourceKey ? String(options.sourceKey).trim() : '';
    const includeDistricts = Boolean(options.includeDistricts);
    const catalogPool = getRegisteredIngestionSources({ includeDistricts });
    if (hasExplicitSourceKey) {
      const matchedSource = requestedSourceKey
        ? findRegisteredSourceByKey(requestedSourceKey)
        : null;
      const allowDisabledDistrictPreview =
        isStrictReadOnlyDryRun &&
        options.allowDisabledDistrictPreview === true &&
        includeDistricts &&
        matchedSource?.enabled === false &&
        Boolean(matchedSource?.districtId) &&
        matchedSource?.requiresManualReview === true;
      if (!matchedSource || (matchedSource.enabled === false && !allowDisabledDistrictPreview)) {
        const rejectReason = !requestedSourceKey
          ? 'sourceKey cannot be empty or whitespace when explicitly provided'
          : (!matchedSource
            ? `Unknown sourceKey '${requestedSourceKey}'`
            : `Source '${requestedSourceKey}' is disabled and cannot be executed`);
        return {
          runId,
          fencingToken,
          dryRun: isStrictReadOnlyDryRun,
          readOnly: isStrictReadOnlyDryRun,
          persisted: false,
          status: 'rejected',
          error: 'SOURCE_DISABLED_OR_UNKNOWN',
          startedAt: runStartedIso,
          completedAt: getNow().toISOString(),
          durationMs: 0,
          sourcesQueued: 0,
          sourcesRemaining: 0,
          sourcesAttempted: 0,
          sourcesSucceeded: 0,
          sourcesFailed: 0,
          newRecordsInserted: 0,
          autoPublishedCount: 0,
          pendingReviewCount: 0,
          quarantinedCount: 0,
          corrigendaUpdatedCount: 0,
          duplicatesSkipped: 0,
          rejectedSkipped: 0,
          errors: [rejectReason],
          sourceResults: {}
        };
      }
    }

    const allowDisabledDistrictPreview =
      isStrictReadOnlyDryRun &&
      options.allowDisabledDistrictPreview === true &&
      includeDistricts &&
      Boolean(requestedSourceKey);
    const allMatchingSources = requestedSourceKey
      ? (() => {
          const matched = findRegisteredSourceByKey(requestedSourceKey);
          const isAllowedDisabledDistrict =
            allowDisabledDistrictPreview &&
            matched?.enabled === false &&
            Boolean(matched?.districtId) &&
            matched?.requiresManualReview === true;
          return matched && (matched.enabled !== false || isAllowedDisabledDistrict) ? [matched] : [];
        })()
      : catalogPool.filter((s) => s.enabled);

    // L-2143-3: Operationally invoke getResultMonitoringTargets() inside the existing ingestion lifecycle
    // (read-only target discovery; keeps AUTO_PUBLISH_RESULTS=false, preserves mandatory Admin approval,
    // never enables schedulers, and avoids duplicate monitoring jobs or duplicate notifications).
    const resultMonitoringPlan = await getResultMonitoringTargets(NotificationModel, {
      today: getKolkataToday(getNow())
    }).catch(() => ({ totalResultAwaited: 0, uniqueSourceKeys: [], targets: [] }));
    const resultMonitoringKeySet = new Set(resultMonitoringPlan.uniqueSourceKeys || []);
    const prioritizedSources = [];
    const remainingSources = [];
    for (const src of allMatchingSources) {
      if (resultMonitoringKeySet.has(src.key)) {
        prioritizedSources.push(src);
      } else {
        remainingSources.push(src);
      }
    }
    const orderedMatchingSources = [...prioritizedSources, ...remainingSources];
    const prioritizedResultSourceKeys = prioritizedSources.map((s) => s.key);
    const totalSourcesMatching = orderedMatchingSources.length;
    const rawOffset = Number(options.sourceOffset);
    const effectiveOffset = isStrictReadOnlyDryRun && Number.isInteger(rawOffset) && rawOffset >= 0
      ? Math.min(rawOffset, totalSourcesMatching)
      : 0;
    const sourcesToRun = effectiveOffset > 0
      ? orderedMatchingSources.slice(effectiveOffset)
      : orderedMatchingSources;

    // 3. Create or resume durable IngestionJob bound with same (runId, fencingToken)
    let activeJob = null;
    let jobId = options.jobId || (isStrictReadOnlyDryRun ? `dryrun_${generateJobId()}` : generateJobId());
    let isDryRun = isStrictReadOnlyDryRun;

    if (!isStrictReadOnlyDryRun && IngestionJob) {
      if (!options.sourceKey && !isStrictReadOnlyDryRun) {
        // Attempt to resume oldest recovered pending or retry_pending job first
        const pendingJob = await IngestionJob.findOne({ status: { $in: ['pending', 'retry_pending'] } })
          .sort({ createdAt: 1 })
          .lean();
        if (pendingJob) {
          const resetQueue = (pendingJob.sourceQueue || []).map((slot) =>
            slot.status === 'running' ? { ...slot, status: 'pending' } : slot
          );
          const claimFilter = {
            jobId: pendingJob.jobId,
            status: { $in: ['pending', 'retry_pending'] }
          };
          if (IngestionLock) {
            claimFilter.$or = [{ fencingToken: { $lt: fencingToken } }, { fencingToken: null }];
          } else {
            claimFilter.$or = [{ fencingToken: { $lte: fencingToken } }, { fencingToken: null }];
          }
          const claimedJob = await IngestionJob.findOneAndUpdate(
            claimFilter,
            {
              $set: {
                status: 'running',
                ownerRunId: runId,
                fencingToken,
                sourceQueue: resetQueue,
                lastResumedAt: getNow(),
                heartbeatAt: getNow(),
                leaseExpiresAt: new Date(getNow().getTime() + leaseMs)
              },
              $inc: { attemptCount: 1 }
            },
            { returnDocument: 'after' }
          );
          if (claimedJob) {
            activeJob = claimedJob.toObject ? claimedJob.toObject() : claimedJob;
            jobId = activeJob.jobId;
            isDryRun = options.dryRun !== undefined ? Boolean(options.dryRun) : Boolean(activeJob.dryRun);
          }
        }
      }

      if (!activeJob) {
        const initialQueue = sourcesToRun.map((src) => ({
          sourceKey: src.key,
          status: 'pending',
          attempts: 0,
          stats: emptySourceStats(),
          lastError: '',
          startedAt: null,
          completedAt: null,
          durationMs: 0
        }));

        const created = await IngestionJob.create({
          jobId,
          triggerType: options.triggerType || 'manual_admin',
          status: 'running',
          dryRun: isDryRun,
          sourceKeyFilter: options.sourceKey || '',
          ownerRunId: runId,
          fencingToken,
          attemptCount: 1,
          maxAttempts: options.maxAttempts || 3,
          sourceQueue: initialQueue,
          summary: recomputeJobSummary(initialQueue),
          errors: [],
          startedAt: getNow(),
          heartbeatAt: getNow(),
          leaseExpiresAt: new Date(getNow().getTime() + leaseMs),
          createdAt: getNow()
        });
        activeJob = created.toObject ? created.toObject() : created;
      }
    }

    // 4. Start periodic 45-second lease renewal heartbeat (live runs only)
    if (!isStrictReadOnlyDryRun && IngestionLock && heartbeatMs > 0) {
      heartbeatTimer = setInterval(async () => {
        try {
          const nowDt = getNow();
          const renewed = await renewIngestionLock(IngestionLock, {
            lockKey,
            runId,
            fencingToken,
            leaseMs,
            now: nowDt
          });
          if (!renewed.renewed) {
            leaseLost = true;
            leaseLostReason = renewed.reason || 'HEARTBEAT_RENEWAL_FAILED';
            return;
          }
          if (IngestionJob) {
            const jobMirror = await IngestionJob.findOneAndUpdate(
              { jobId, ownerRunId: runId, fencingToken, status: 'running' },
              { $set: { heartbeatAt: nowDt, leaseExpiresAt: renewed.leaseExpiresAt } },
              { returnDocument: 'after' }
            );
            if (!jobMirror) {
              leaseLost = true;
              leaseLostReason = 'JOB_OWNERSHIP_LOST';
            }
          }
        } catch (hbErr) {
          leaseLost = true;
          leaseLostReason = hbErr.message;
        }
      }, heartbeatMs);
    }

    const errors = [...(activeJob?.errors || [])];
    const sourceResults = {};
    let sourceQueue = activeJob?.sourceQueue
      ? activeJob.sourceQueue.map((s) => ({ ...s, stats: { ...emptySourceStats(), ...(s.stats || {}) } }))
      : sourcesToRun.map((s) => ({ sourceKey: s.key, status: 'pending', attempts: 0, stats: emptySourceStats() }));

    // Preserve completed checkpoints from earlier crash recovery runs
    for (const slot of sourceQueue) {
      if (slot.status === 'completed' || slot.status === 'failed') {
        sourceResults[slot.sourceKey] = {
          success: slot.status === 'completed',
          resumedFromCheckpoint: true,
          ...(slot.stats || {}),
          error: slot.lastError || undefined
        };
      }
    }

    // Fetch existing notifications index once and refresh incrementally in memory
    let existingList = await loadExistingNotifications(NotificationModel);

    const verifyDocFn = options.verifyDocumentFn
      || (options.skipDocVerification
        ? async () => ({ docState: 'unavailable', reason: 'DOC_VERIFICATION_SKIPPED' })
        : (url, sKey, meta) => safeVerifyOfficialDocument(url, sKey, {
          ...meta,
          dnsLookup: options.dnsLookup,
          allowHttpForLocalMock: Boolean(options.allowHttpForLocalMock),
          skipRateLimit: Boolean(options.skipRateLimit)
        }));

    // 5. Iterate ONLY incomplete ('pending') source checkpoints
    const maxSourcesThisTick = typeof options.maxSources === 'number' && options.maxSources > 0
      ? options.maxSources
      : sourceQueue.length;
    let processedThisTick = 0;

    for (let idx = 0; idx < sourceQueue.length; idx++) {
      const slot = sourceQueue[idx];
      if (slot.status === 'completed' || slot.status === 'failed') {
        continue; // STRICT: Never re-execute completed checkpoints
      }
      if (processedThisTick >= maxSourcesThisTick) {
        break;
      }

      if (leaseLost) {
        const err = new Error(`FENCING_OWNERSHIP_LOST: ${leaseLostReason}`);
        err.code = 'FENCING_OWNERSHIP_LOST';
        throw err;
      }

      // Authoritative check before touching next source
      if (!isStrictReadOnlyDryRun) {
        await assertLockOwnership(IngestionLock, { lockKey, runId, fencingToken, now: getNow() });
      }

      const source = findRegisteredSourceByKey(slot.sourceKey);
      if (!source) {
        slot.status = 'failed';
        slot.lastError = 'Source missing from registry';
        continue;
      }

      processedThisTick++;
      const srcStartTime = getNow();

      // Mark slot running in durable job checkpoint
      slot.status = 'running';
      slot.attempts = (slot.attempts || 0) + 1;
      slot.startedAt = srcStartTime;
      if (!isStrictReadOnlyDryRun && IngestionJob) {
        const markRes = await IngestionJob.updateOne(
          { jobId, ownerRunId: runId, fencingToken, status: 'running' },
          { $set: { [`sourceQueue.${idx}.status`]: 'running', [`sourceQueue.${idx}.attempts`]: slot.attempts, [`sourceQueue.${idx}.startedAt`]: srcStartTime, currentSourceKey: source.key, heartbeatAt: srcStartTime } }
        );
        if ((markRes?.matchedCount ?? markRes?.n ?? 1) === 0) {
          const err = new Error(`FENCING_OWNERSHIP_LOST while marking source ${source.key} running`);
          err.code = 'FENCING_OWNERSHIP_LOST';
          throw err;
        }
      }

      const scraperFn = options.scraperOverrides?.[source.key] || SCRAPER_MAP[source.key] || ((source.districtId || source.key?.startsWith('dist_') || source.key?.startsWith('corp_')) ? scrapePilotDistrictSource : null);
      if (!scraperFn) {
        const failErr = 'No scraper implemented';
        slot.status = 'failed';
        slot.lastError = failErr;
        slot.completedAt = getNow();
        sourceResults[source.key] = { success: false, error: failErr, itemsFound: 0 };
        errors.push(`[${source.key}] ${failErr}`);
        if (!isDryRun) {
          await persistSourceHealthTelemetry(IngestionSourceHealth, {
            source, jobId, runId, fencingToken, ranAt: getNow(), durationMs: 0, status: 'failed', error: failErr, dryRun: isDryRun
          });
        }
        continue;
      }

      try {
        const scrapeResult = await scraperFn(source, {
          sourceKey: source.key,
          dnsLookup: options.dnsLookup,
          allowHttpForLocalMock: options.allowHttpForLocalMock,
          skipRateLimit: Boolean(options.skipRateLimit)
        });

        if (!scrapeResult || !scrapeResult.success) {
          const failStatus = classifyFailureStatus(scrapeResult);
          const failErr = scrapeResult?.error || 'Scrape failed';
          const srcDur = getNow().getTime() - srcStartTime.getTime();
          slot.status = 'failed';
          slot.lastError = failErr;
          slot.completedAt = getNow();
          slot.durationMs = srcDur;
          slot.stats = emptySourceStats();
          sourceResults[source.key] = { success: false, error: failErr, status: failStatus, itemsFound: 0 };
          errors.push(`[${source.key}] ${failErr}`);

          if (!isStrictReadOnlyDryRun) {
            await assertLockOwnership(IngestionLock, { lockKey, runId, fencingToken, now: getNow() });
          }
          if (!isDryRun) {
            await persistSourceHealthTelemetry(IngestionSourceHealth, {
              source,
              jobId,
              runId,
              fencingToken,
              ranAt: getNow(),
              durationMs: srcDur,
              status: failStatus,
              error: failErr,
              failureCode: scrapeResult?.failureCode || '',
              httpStatus: scrapeResult?.status ?? null,
              stats: slot.stats,
              dryRun: isDryRun
            });
          }
          if (!isStrictReadOnlyDryRun && IngestionJob) {
            const recomputed = recomputeJobSummary(sourceQueue);
            const cpRes = await IngestionJob.updateOne(
              { jobId, ownerRunId: runId, fencingToken, status: 'running' },
              { $set: { [`sourceQueue.${idx}`]: slot, summary: recomputed, heartbeatAt: getNow() }, $push: { errors: `[${source.key}] ${failErr}` } }
            );
            if ((cpRes?.matchedCount ?? cpRes?.n ?? 1) === 0) {
              const fenceErr = new Error(`FENCING_OWNERSHIP_LOST on checkpoint for ${source.key}`);
              fenceErr.code = 'FENCING_OWNERSHIP_LOST';
              throw fenceErr;
            }
          }
          continue;
        }

        const extractedItems = scrapeResult.items || [];
        const srcStats = emptySourceStats();
        srcStats.itemsFound = extractedItems.length;
        const previewItems = [];
        const includePreviewItems = isStrictReadOnlyDryRun && options.includePreviewItems === true;

        const nowDt = getNow();
        const todayKolkata = getKolkataToday(nowDt);

        for (const rawItem of extractedItems) {
          if (leaseLost) {
            const err = new Error(`FENCING_OWNERSHIP_LOST: ${leaseLostReason}`);
            err.code = 'FENCING_OWNERSHIP_LOST';
            throw err;
          }

          const resolvedDetailsLink = String(rawItem.detailsLink || '').trim();
          const derivedOfficialPdfUrl = String(rawItem.officialPdfUrl || '').trim() ||
            (isSafePdfPathnameUrl(resolvedDetailsLink) ? resolvedDetailsLink : '');
          const derivedOfficialNotificationUrl = String(rawItem.officialNotificationUrl || '').trim() ||
            (!derivedOfficialPdfUrl && resolvedDetailsLink ? resolvedDetailsLink : '');

          const item = {
            ...rawItem,
            sourceKey: rawItem.sourceKey || source.key,
            officialPdfUrl: derivedOfficialPdfUrl,
            officialNotificationUrl: derivedOfficialNotificationUrl,
            posts: normalizeNotificationPosts(rawItem)
          };
          if (includePreviewItems && previewItems.length < 25) {
            const previewFields = [
              'service', 'postName', 'notificationNo', 'officialNotificationNumber',
              'organization', 'vacancies', 'qualification', 'ageLimit', 'applicationFee',
              'openingDate', 'closingDate', 'examDate', 'sourcePublishedAt',
              'detailsLink', 'officialPdfUrl', 'officialNotificationUrl', 'applyLink'
            ];
            const previewItem = { sourceKey: source.key };
            for (const field of previewFields) {
              const value = item[field];
              if (typeof value === 'string') previewItem[field] = value.slice(0, 1000);
              else if (typeof value === 'number' || typeof value === 'boolean') previewItem[field] = value;
            }
            if (Array.isArray(item.invalidDateFields)) {
              previewItem.invalidDateFields = item.invalidDateFields.slice(0, 20).map((v) => String(v).slice(0, 120));
            }
            previewItems.push(previewItem);
          }
          if (Array.isArray(item.invalidDateFields) && item.invalidDateFields.length > 0) {
            srcStats.invalidDateCount++;
          }
          const fingerprint = generateNotificationFingerprint(item);
          const identityFingerprint = buildIdentityFingerprint(item);
          const contentHash = computeContentHash(item);
          const stableId = buildDeterministicId(source.key, item);

          const enrichedCandidate = {
            ...item,
            id: stableId,
            fingerprint,
            identityFingerprint,
            contentHash
          };

          const dupCheck = isDuplicateNotification(enrichedCandidate, existingList);

          // A. Rejection Memory Hit -> skip without re-inserting
          if (dupCheck.isRejectedHit) {
            srcStats.rejectedSkipped++;
            continue;
          }

          // B. Exact content duplicate (or same-job retry) -> touch lastScrapedAt safely with fence
          if (dupCheck.isDuplicate && !dupCheck.isCorrigendumCandidate) {
            const matched = dupCheck.matchedExisting;
            // If item was inserted in an interrupted attempt of THIS SAME jobId, preserve accurate count once
            if (matched?.originJobId && matched.originJobId === jobId) {
              srcStats.newlyInserted++;
              if (matched.autoPublished) srcStats.autoPublished++;
              else if (matched.ingestionStatus === 'quarantined') srcStats.quarantined++;
              else srcStats.pendingReview++;
            } else {
              srcStats.duplicatesSkipped++;
              if (!isDryRun && dupCheck.matchedExistingId) {
                await NotificationModel.updateOne(
                  {
                    id: dupCheck.matchedExistingId,
                    $or: [
                      { lastWriteFencingToken: { $exists: false } },
                      { lastWriteFencingToken: { $lte: fencingToken } }
                    ]
                  },
                  { $set: { lastScrapedAt: nowDt, lastWriteFencingToken: fencingToken } }
                ).catch(() => {});
              }
            }
            continue;
          }

          // Run bounded SSRF-safe document verification for new items & corrigenda
          const docVerification = await verifyDocFn(item.detailsLink, source.key, {
            expectedTitle: item.service,
            notificationNo: item.notificationNo
          });

          // C. Corrigendum / Deadline-Extension / Update Reconciliation
          // STRICT POLICY: Automated ingestion ALWAYS enforces AUTO_PUBLISH_ENABLED=false & AUTO_PUBLISH_RESULTS=false.
          const enforcedNoAutoPublishEnv = {
            ...(options.env || process.env),
            AUTO_PUBLISH_ENABLED: 'false',
            AUTO_PUBLISH_RESULTS: 'false'
          };
          if (dupCheck.isDuplicate && dupCheck.isCorrigendumCandidate && dupCheck.matchedExisting) {
            const existingDoc = dupCheck.matchedExisting;
            const corrDecision = evaluateCorrigendumUpdate({
              existing: existingDoc,
              candidate: enrichedCandidate,
              ambiguousMatchCount: dupCheck.ambiguousCount || 1,
              docVerification,
              runId,
              fencingToken,
              jobId,
              now: nowDt,
              today: todayKolkata,
              env: enforcedNoAutoPublishEnv,
              allowHttpForLocalMock: Boolean(options.allowHttpForLocalMock)
            });

            if (corrDecision.decision === 'exact_duplicate') {
              srcStats.duplicatesSkipped++;
              continue;
            }

            if (corrDecision.decision === 'apply_corrigendum_update') {
              if (!isDryRun) {
                await executeWithTransactionOrStandalone({
                  useTransactions,
                  mongooseConnection,
                  IngestionLock,
                  lockKey,
                  runId,
                  fencingToken,
                  getNow,
                  workFn: async (session) => {
                    const updateQuery = {
                      id: existingDoc.id,
                      manualOverrideLock: { $ne: true },
                      revisionCount: corrDecision.expectedRevisionCount,
                      $or: [
                        { lastWriteFencingToken: { $exists: false } },
                        { lastWriteFencingToken: { $lt: fencingToken } },
                        { lastWriteFencingToken: fencingToken, lastIngestedJobId: jobId }
                      ]
                    };
                    const updateOp = {
                      $set: {
                        ...corrDecision.mergedFields,
                        lastWriteFencingToken: fencingToken,
                        lastIngestedJobId: jobId
                      },
                      $inc: { revisionCount: 1 },
                      $push: {
                        revisionHistory: {
                          $each: [corrDecision.revisionEntry],
                          $slice: -20
                        }
                      }
                    };
                    const call = session
                      ? NotificationModel.updateOne(updateQuery, updateOp, { session })
                      : NotificationModel.updateOne(updateQuery, updateOp);
                    const updRes = await call;
                    if ((updRes?.matchedCount ?? updRes?.n ?? 0) === 0) {
                      const conflictErr = new Error(`FENCED_CORRIGENDUM_CONFLICT for ${existingDoc.id}`);
                      conflictErr.code = 'CORRIGENDUM_CONFLICT';
                      throw conflictErr;
                    }
                  }
                });
                // Update local index copy
                Object.assign(existingDoc, corrDecision.mergedFields, {
                  revisionCount: (existingDoc.revisionCount || 0) + 1
                });
              }
              srcStats.corrigendaUpdated++;
              continue;
            }

            // Conflicting / Manual-Locked / AUTO_PUBLISH_ENABLED=false corrigendum -> queue isolated proposal
            const isQuarantineCorr = corrDecision.decision === 'quarantined_corrigendum';
            if (isQuarantineCorr && /DATE|CLOSING_BEFORE|EXAM_BEFORE/i.test(String(corrDecision.reason || ''))) {
              srcStats.invalidDateCount++;
            }
            const revProposalId = `${stableId}-rev-${contentHash.slice(0, 8)}`;
            const existingProposal = existingList.find((e) => e.id === revProposalId);
            if (existingProposal) {
              if (existingProposal.originJobId && existingProposal.originJobId === jobId) {
                srcStats.newlyInserted++;
                if (existingProposal.ingestionStatus === 'quarantined') srcStats.quarantined++;
                else srcStats.pendingReview++;
              } else {
                srcStats.duplicatesSkipped++;
              }
              continue;
            }

            const resolvedProposalEvidence = corrDecision.updateEvidence || {
              sourceUrl: enrichedCandidate.sourceUrl || enrichedCandidate.detailsLink || '',
              officialSourceUrl: enrichedCandidate.officialPdfUrl || enrichedCandidate.detailsLink || '',
              fetchedAt: nowDt.toISOString(),
              publicationDate: String(enrichedCandidate.sourcePublishedDate || enrichedCandidate.sourcePublishedAt || '').trim(),
              detectedChanges: Array.isArray(corrDecision.changedFields) ? corrDecision.changedFields : [],
              previousValues: corrDecision.previousValues || {},
              newValues: corrDecision.proposedFields || {},
              docVerificationStatus: docVerification.docState,
              matchedReason: dupCheck.reason || '',
              updateCategory: corrDecision.updateCategory || 'corrigendum',
              detectedAt: nowDt.toISOString()
            };
            const proposalAuditEntry = corrDecision.revisionEntry || {
              revisionNo: 1,
              revisedAt: nowDt,
              fetchedAt: resolvedProposalEvidence.fetchedAt || nowDt.toISOString(),
              changeType: 'update_proposal_queued',
              triggerSource: `scraper_${source.key}`,
              runId,
              fencingToken,
              sourceUrl: resolvedProposalEvidence.sourceUrl || resolvedProposalEvidence.officialSourceUrl || '',
              verifiedDocUrl: resolvedProposalEvidence.officialSourceUrl || '',
              summary: corrDecision.corrigendumSummary || `Pending update (${corrDecision.reason})`,
              changedFields: Array.isArray(corrDecision.changedFields) ? corrDecision.changedFields : [],
              previousValues: corrDecision.previousValues || {},
              newValues: corrDecision.proposedFields || {},
              evidence: resolvedProposalEvidence,
              actor: 'automated_ingestion'
            };

            const proposalPayload = {
              ...enrichedCandidate,
              ...(corrDecision.proposedFields?.extendedClosingDate ? { extendedClosingDate: corrDecision.proposedFields.extendedClosingDate } : {}),
              ...(corrDecision.proposedFields?.originalClosingDate ? { originalClosingDate: corrDecision.proposedFields.originalClosingDate } : {}),
              id: revProposalId,
              parentNotificationId: existingDoc.id,
              changedFields: Array.isArray(corrDecision.changedFields) ? corrDecision.changedFields : [],
              previousValuesSnapshot: corrDecision.previousValues || null,
              proposedFields: corrDecision.proposedFields || null,
              updateCategory: corrDecision.updateCategory || 'corrigendum',
              updateEvidence: resolvedProposalEvidence,
              revisionCount: 1,
              revisionHistory: [proposalAuditEntry],
              ingestionStatus: isQuarantineCorr ? 'quarantined' : 'pending_review',
              approvalQueueState: isQuarantineCorr ? 'QUARANTINED' : 'UPDATE_REVIEW_PENDING',
              isVerified: false,
              sourceIntegrityVerified: false,
              applicationDatesVerified: false,
              resultPublished: false,
              resultVerified: false,
              autoPublished: false,
              quarantineReason: isQuarantineCorr ? corrDecision.reason : '',
              hasCorrigendum: true,
              corrigendumSummary: corrDecision.corrigendumSummary || `Pending update (${corrDecision.reason})`,
              corrigendumDetectedAt: nowDt,
              noticeType: corrDecision.updateCategory === 'result_announcement' ? 'result_key' : 'corrigendum',
              docVerificationStatus: docVerification.docState,
              ingestionSource: `scraper_${source.key}_corrigendum`,
              originJobId: jobId,
              originFencingToken: fencingToken,
              lastWriteFencingToken: fencingToken,
              lastIngestedJobId: jobId,
              firstDetectedAt: nowDt,
              lastScrapedAt: nowDt,
              updatedAt: nowDt
            };

            if (!isDryRun) {
              await insertNotificationIdempotently({
                NotificationModel,
                candidate: proposalPayload,
                existingList,
                useTransactions,
                mongooseConnection,
                IngestionLock,
                lockKey,
                runId,
                fencingToken,
                getNow
              });
            } else {
              existingList.push({ ...proposalPayload });
            }
            if (isQuarantineCorr) srcStats.quarantined++;
            else srcStats.pendingReview++;
            srcStats.newlyInserted++;
            continue;
          }

          // D. Brand-New Candidate -> Trust Score & Non-Compensatory Hard Gate Evaluation
          const trustEval = evaluateCandidateTrust(enrichedCandidate, {
            sourceKey: source.key,
            sourceConfig: source,
            docVerification,
            today: todayKolkata,
            now: nowDt,
            env: enforcedNoAutoPublishEnv,
            allowHttpForLocalMock: Boolean(options.allowHttpForLocalMock)
          });

          if (
            trustEval.ingestionStatus === 'quarantined' &&
            /INVALID_CALENDAR_DATE|CHRONOLOGY|CLOSING_BEFORE_OPENING|EXAM_BEFORE_OPENING/i.test(String(trustEval.quarantineReason || '')) &&
            !(Array.isArray(item.invalidDateFields) && item.invalidDateFields.length > 0)
          ) {
            srcStats.invalidDateCount++;
          }

          // HARD INVARIANT: Automated ingestion NEVER auto-publishes or pre-verifies records
          const safeIngestionStatus = trustEval.ingestionStatus === 'quarantined' ? 'quarantined' : 'pending_review';
          const recordToPersist = {
            ...enrichedCandidate,
            sourceKey: source.key,
            noticeType: trustEval.noticeType,
            ingestionStatus: safeIngestionStatus,
            approvalQueueState: safeIngestionStatus === 'quarantined' ? 'QUARANTINED' : 'PENDING',
            isVerified: false,
            sourceIntegrityVerified: false,
            applicationDatesVerified: false,
            autoPublished: false,
            trustScore: trustEval.trustScore,
            trustTier: trustEval.trustTier,
            trustBreakdown: trustEval.breakdown,
            quarantineReason: trustEval.quarantineReason,
            docVerificationStatus: trustEval.docVerificationStatus,
            docVerificationReason: trustEval.docVerificationReason,
            publishRunId: '',
            originJobId: jobId,
            originFencingToken: fencingToken,
            lastWriteFencingToken: fencingToken,
            lastIngestedJobId: jobId,
            isNew: true,
            status: 'active',
            ingestionSource: `scraper_${source.key}`,
            firstDetectedAt: nowDt,
            lastScrapedAt: nowDt,
            updatedAt: nowDt
          };

          if (!isDryRun) {
            const insRes = await insertNotificationIdempotently({
              NotificationModel,
              candidate: recordToPersist,
              existingList,
              useTransactions,
              mongooseConnection,
              IngestionLock,
              lockKey,
              runId,
              fencingToken,
              getNow
            });
            if (insRes.duplicateRace) {
              srcStats.duplicatesSkipped++;
              continue;
            }
          } else {
            existingList.push({ ...recordToPersist });
          }

          srcStats.newlyInserted++;
          if (trustEval.ingestionStatus === 'published') srcStats.autoPublished++;
          else if (trustEval.ingestionStatus === 'quarantined') srcStats.quarantined++;
          else srcStats.pendingReview++;
        }

        // Source completed cleanly -> Step 2 (SourceHealth) then Step 3 (Job Checkpoint LAST)
        const srcDur = getNow().getTime() - srcStartTime.getTime();
        slot.status = 'completed';
        slot.stats = srcStats;
        slot.lastError = '';
        slot.completedAt = getNow();
        slot.durationMs = srcDur;
        sourceResults[source.key] = {
          success: true,
          ...srcStats,
          inserted: srcStats.newlyInserted,
          duplicates: srcStats.duplicatesSkipped,
          ...(includePreviewItems ? { previewItems } : {})
        };

        if (!isStrictReadOnlyDryRun) {
          await assertLockOwnership(IngestionLock, { lockKey, runId, fencingToken, now: getNow() });
        }

        if (!isDryRun) {
          await persistSourceHealthTelemetry(IngestionSourceHealth, {
            source, jobId, runId, fencingToken, ranAt: getNow(), durationMs: srcDur, status: 'ok', stats: srcStats, dryRun: isDryRun
          });
        }

        if (!isStrictReadOnlyDryRun && IngestionJob) {
          const recomputed = recomputeJobSummary(sourceQueue);
          const cpRes = await IngestionJob.updateOne(
            { jobId, ownerRunId: runId, fencingToken, status: 'running' },
            {
              $set: {
                [`sourceQueue.${idx}`]: slot,
                summary: recomputed,
                currentSourceKey: '',
                heartbeatAt: getNow()
              }
            }
          );
          if ((cpRes?.matchedCount ?? cpRes?.n ?? 1) === 0) {
            const fenceErr = new Error(`FENCING_OWNERSHIP_LOST on checkpoint commit for ${source.key}`);
            fenceErr.code = 'FENCING_OWNERSHIP_LOST';
            throw fenceErr;
          }
        }
      } catch (sourceErr) {
        if (sourceErr?.code === 'FENCING_OWNERSHIP_LOST') {
          throw sourceErr;
        }
        const srcDur = getNow().getTime() - srcStartTime.getTime();
        slot.status = 'failed';
        slot.lastError = sourceErr.message;
        slot.completedAt = getNow();
        slot.durationMs = srcDur;
        sourceResults[source.key] = { success: false, error: sourceErr.message, itemsFound: 0 };
        errors.push(`[${source.key}] Unexpected exception: ${sourceErr.message}`);

        if (!isDryRun) {
          await persistSourceHealthTelemetry(IngestionSourceHealth, {
            source, jobId, runId, fencingToken, ranAt: getNow(), durationMs: srcDur, status: 'failed', error: sourceErr.message, dryRun: isDryRun
          }).catch(() => {});
        }

        if (!isStrictReadOnlyDryRun && IngestionJob) {
          const recomputed = recomputeJobSummary(sourceQueue);
          await IngestionJob.updateOne(
            { jobId, ownerRunId: runId, fencingToken, status: 'running' },
            { $set: { [`sourceQueue.${idx}`]: slot, summary: recomputed, heartbeatAt: getNow() }, $push: { errors: `[${source.key}] ${sourceErr.message}` } }
          ).catch(() => {});
        }
      }
    }

    let autoClosedSummary = { closedCount: 0, closedIds: [] };
    if (!isDryRun && !isStrictReadOnlyDryRun && options.autoCloseExpired !== false && NotificationModel) {
      autoClosedSummary = await autoCloseExpiredNotifications(NotificationModel, {
        now: getNow(),
        runId,
        fencingToken
      }).catch(() => ({ closedCount: 0, closedIds: [] }));
    }

    const endTime = getNow().getTime();
    const finalAgg = recomputeJobSummary(sourceQueue);
    const hasRemainingPending = sourceQueue.some((s) => s.status === 'pending' || s.status === 'running');
    const finalJobStatus = hasRemainingPending
      ? 'pending'
      : (finalAgg.sourcesFailed === 0 ? 'completed' : (finalAgg.sourcesSucceeded === 0 ? 'failed' : 'completed_with_errors'));

    const nextOffset = effectiveOffset + finalAgg.sourcesAttempted;
    const summary = {
      jobId,
      runId,
      fencingToken,
      dryRun: isDryRun,
      readOnly: isDryRun,
      persisted: !isDryRun && !isStrictReadOnlyDryRun,
      status: finalJobStatus,
      startedAt: runStartedIso,
      completedAt: new Date(endTime).toISOString(),
      durationMs: endTime - startTime,
      totalSourcesMatching,
      sourceOffset: effectiveOffset,
      nextOffset,
      hasMoreSources: isStrictReadOnlyDryRun ? nextOffset < totalSourcesMatching : hasRemainingPending,
      autoClosedExpiredCount: autoClosedSummary.closedCount,
      autoClosedExpiredIds: autoClosedSummary.closedIds,
      resultMonitoring: {
        totalResultAwaited: resultMonitoringPlan.totalResultAwaited,
        uniqueSourceKeys: resultMonitoringPlan.uniqueSourceKeys,
        prioritizedSourceKeys: prioritizedResultSourceKeys,
        autoPublishResults: false,
        targets: (resultMonitoringPlan.targets || []).slice(0, 50)
      },
      ...finalAgg,
      errors,
      sourceResults
    };

    if (!isStrictReadOnlyDryRun && IngestionJob) {
      const finalJobRes = await IngestionJob.updateOne(
        { jobId, ownerRunId: runId, fencingToken, status: 'running' },
        {
          $set: {
            status: finalJobStatus,
            summary: finalAgg,
            completedAt: hasRemainingPending ? null : new Date(endTime),
            heartbeatAt: new Date(endTime)
          }
        }
      );
      if ((finalJobRes?.matchedCount ?? finalJobRes?.n ?? 1) === 0) {
        const fenceErr = new Error('FENCING_OWNERSHIP_LOST on final job status commit');
        fenceErr.code = 'FENCING_OWNERSHIP_LOST';
        throw fenceErr;
      }
    }

    if (IngestionRunLog && !isDryRun) {
      await IngestionRunLog.create({
        runId,
        jobId,
        fencingToken,
        triggerType: options.triggerType || 'manual_admin',
        status: finalJobStatus === 'pending' ? 'partial' : finalJobStatus,
        startedAt: new Date(startTime),
        completedAt: new Date(endTime),
        durationMs: endTime - startTime,
        sourcesAttempted: finalAgg.sourcesAttempted,
        sourcesSucceeded: finalAgg.sourcesSucceeded,
        sourcesFailed: finalAgg.sourcesFailed,
        autoPublishedCount: finalAgg.autoPublishedCount,
        pendingReviewCount: finalAgg.pendingReviewCount,
        quarantinedCount: finalAgg.quarantinedCount,
        corrigendaUpdatedCount: finalAgg.corrigendaUpdatedCount,
        duplicatesSkipped: finalAgg.duplicatesSkipped,
        rejectedSkipped: finalAgg.rejectedSkipped,
        errors: errors.slice(0, 50),
        createdAt: new Date(endTime)
      }).catch(() => {});
    }

    if (!isDryRun && !isStrictReadOnlyDryRun) {
      lastIngestionState = {
        lastRunAt: summary.completedAt,
        lastJobId: jobId,
        lastRunId: runId,
        lastFencingToken: fencingToken,
        ...summary
      };
    }

    return summary;
  } finally {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
    }
    if (!isStrictReadOnlyDryRun && IngestionLock && acquiredLock) {
      await releaseIngestionLock(IngestionLock, {
        lockKey,
        runId,
        fencingToken,
        now: getNow()
      }).catch(() => {});
    }
    if (!isStrictReadOnlyDryRun) {
      isInMemoryRunning = false;
      currentRunStartedAt = null;
    }
  }
}

/**
 * Inserts a new notification with transaction fencing + E11000 duplicate-key safety.
 */
async function insertNotificationIdempotently({
  NotificationModel,
  candidate,
  existingList,
  useTransactions,
  mongooseConnection,
  IngestionLock,
  lockKey,
  runId,
  fencingToken,
  getNow
}) {
  try {
    await executeWithTransactionOrStandalone({
      useTransactions,
      mongooseConnection,
      IngestionLock,
      lockKey,
      runId,
      fencingToken,
      getNow,
      workFn: async (session) => {
        if (session) {
          await NotificationModel.create([candidate], { session });
        } else {
          await NotificationModel.create(candidate);
        }
      }
    });
    existingList.push(candidate);
    return { inserted: true, duplicateRace: false };
  } catch (err) {
    if (err?.code === 11000 || String(err?.message || '').includes('E11000')) {
      const existing = await NotificationModel.findOne({ id: candidate.id }).lean();
      if (existing) existingList.push(existing);
      return { inserted: false, duplicateRace: true };
    }
    throw err;
  }
}

/**
 * Non-destructive lifecycle automation (IST):
 * 1. Published notices whose effective application closing date passed at least 10 IST calendar days ago (with no upcoming/completed-result-awaited exam):
 *    marks `status: 'closed'`, `lifecycleStatus: 'APPLICATION_CLOSED'`, `isArchived: true`, `archivedAt` (NEVER deletes!).
 * 2. Published notices whose closing date has passed while exam is still upcoming:
 *    marks `lifecycleStatus: 'EXAM_SCHEDULED'`, `closedAt`, `isArchived: false` (keeps visible under Upcoming Exams).
 * 3. Published notices whose exam date has passed without an officially verified result:
 *    marks `lifecycleStatus: 'EXAM_COMPLETED_RESULT_AWAITED'`, `isArchived: false` (NEVER removes/archives merely because exam passed).
 * NEVER deletes records, NEVER touches pending/quarantined/rejected/cancelled or unresolved corrigenda,
 * and appends bounded audit entries to `revisionHistory`.
 */
export async function autoCloseExpiredNotifications(NotificationModel, options = {}) {
  if (!NotificationModel || typeof NotificationModel.find !== 'function' || typeof NotificationModel.updateOne !== 'function') {
    return {
      closedCount: 0,
      closedIds: [],
      examScheduledCount: 0,
      examScheduledIds: [],
      resultAwaitedCount: 0,
      resultAwaitedIds: []
    };
  }
  const now = options.now instanceof Date ? options.now : new Date();
  const today = options.today || getKolkataToday(now);
  const runId = String(options.runId || '');
  const fencingToken = Number(options.fencingToken || 0);

  const candidates = await NotificationModel.find(
    {
      $or: [
        { ingestionStatus: 'published' },
        { ingestionStatus: { $exists: false } },
        { ingestionStatus: null },
        { ingestionStatus: '' }
      ]
    },
    {
      id: 1,
      status: 1,
      lifecycleStatus: 1,
      ingestionStatus: 1,
      openingDate: 1,
      closingDate: 1,
      extendedClosingDate: 1,
      revisedClosingDate: 1,
      admitCardDate: 1,
      examDate: 1,
      resultDate: 1,
      resultUrl: 1,
      verifiedResultLink: 1,
      resultPublished: 1,
      resultVerified: 1,
      isVerified: 1,
      noticeType: 1,
      isArchived: 1,
      closedAt: 1,
      hasCorrigendum: 1,
      corrigendumResolved: 1,
      manualOverrideLock: 1,
      revisionCount: 1
    }
  ).lean();

  // Protect any parent notification that has an active pending/merging/quarantined corrigendum or deadline-extension proposal
  const pendingChildProposals = await NotificationModel.find(
    {
      parentNotificationId: { $nin: [null, ''] },
      ingestionStatus: { $in: ['pending_review', 'update_review_pending', 'merging_corrigendum', 'quarantined'] }
    },
    { parentNotificationId: 1 }
  ).lean();
  const protectedParentIds = new Set(
    (pendingChildProposals || [])
      .map((p) => String(p?.parentNotificationId || '').trim())
      .filter(Boolean)
  );

  const closedIds = [];
  const examScheduledIds = [];
  const resultAwaitedIds = [];

  for (const doc of (candidates || [])) {
    if (!doc?.id) continue;
    // Protect unresolved corrigenda, parents with pending update proposals, and explicit CANCELLED/POSTPONED notices
    if ((doc.hasCorrigendum && !doc.corrigendumResolved) || protectedParentIds.has(doc.id)) continue;
    const rawLifecycle = String(doc.lifecycleStatus || '').trim().toUpperCase();
    if (
      rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED ||
      rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.POSTPONED ||
      doc.status === 'cancelled' ||
      doc.status === 'postponed'
    ) {
      continue;
    }

    const effectiveClosing = String(doc.extendedClosingDate || doc.revisedClosingDate || doc.closingDate || '').trim();
    const parsedClose = effectiveClosing ? parseDateDetailed(effectiveClosing) : { valid: false };
    const closingPassed = Boolean(parsedClose.valid && parsedClose.components && parsedClose.components.epochDays < today.epochDays);

    const appStatus = calculateApplicationStatus(doc.openingDate || '', doc.closingDate || '', today, {
      extendedClosingDate: doc.extendedClosingDate || doc.revisedClosingDate || ''
    });
    const examStatus = calculateExamStatus(doc.examDate || '', today);
    const resultStatus = calculateResultStatus(doc, today);
    const resolvedLifecycle = resolveNotificationLifecycleStatus(doc, appStatus, examStatus, resultStatus, today).status;

    // Transition 1: Exam date passed with NO verified official result -> mark EXAM_COMPLETED + EXAM_COMPLETED_RESULT_AWAITED (never delete/archive!)
    if (resolvedLifecycle === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED) {
      if (
        rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED &&
        doc.examLifecycleStatus === 'EXAM_COMPLETED' &&
        doc.resultPending === true &&
        doc.isArchived !== true
      ) {
        continue;
      }
      const revEntry = {
        revisionNo: (doc.revisionCount || 0) + 1,
        revisedAt: now,
        changeType: 'lifecycle_exam_completed_result_awaited',
        triggerSource: 'automated_lifecycle',
        runId,
        fencingToken,
        summary: `Examination date (${doc.examDate || 'scheduled'}) passed without verified result; marked EXAM_COMPLETED (resultPending=true) and retained as EXAM_COMPLETED_RESULT_AWAITED.`,
        changedFields: ['lifecycleStatus', 'examLifecycleStatus', 'resultPending', 'isArchived'],
        previousValues: { lifecycleStatus: rawLifecycle || doc.status || 'active', examLifecycleStatus: doc.examLifecycleStatus || '' },
        newValues: { lifecycleStatus: NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED, examLifecycleStatus: 'EXAM_COMPLETED', resultPending: true, isArchived: false },
        actor: 'automated_lifecycle'
      };
      const upd = await NotificationModel.updateOne(
        { id: doc.id, $or: [{ lifecycleStatus: { $ne: NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED } }, { examLifecycleStatus: { $ne: 'EXAM_COMPLETED' } }] },
        {
          $set: {
            lifecycleStatus: NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED,
            examLifecycleStatus: 'EXAM_COMPLETED',
            resultPending: true,
            isArchived: false,
            isExpired: false,
            ...(closingPassed && !doc.closedAt ? { closedAt: now } : {}),
            updatedAt: now
          },
          $inc: { revisionCount: 1 },
          $push: { revisionHistory: { $each: [revEntry], $slice: -20 } }
        }
      );
      if ((upd?.modifiedCount ?? upd?.nModified ?? 0) > 0) {
        resultAwaitedIds.push(doc.id);
      }
      continue;
    }

    // Transition 2: Application closing date passed while examination is still upcoming -> EXAM_SCHEDULED (not archived!)
    if (closingPassed && resolvedLifecycle === NOTIFICATION_LIFECYCLE_STATUS.EXAM_SCHEDULED) {
      if (rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.EXAM_SCHEDULED && doc.closedAt) {
        continue;
      }
      const revEntry = {
        revisionNo: (doc.revisionCount || 0) + 1,
        revisedAt: now,
        changeType: 'lifecycle_exam_scheduled',
        triggerSource: 'automated_lifecycle',
        runId,
        fencingToken,
        summary: `Application closing date (${effectiveClosing}) passed while exam (${doc.examDate}) is upcoming; transitioned to EXAM_SCHEDULED (removed from open applications, preserved for exam tracking).`,
        changedFields: ['lifecycleStatus', 'examLifecycleStatus', 'closedAt'],
        previousValues: { lifecycleStatus: rawLifecycle || 'APPLICATION_OPEN' },
        newValues: { lifecycleStatus: NOTIFICATION_LIFECYCLE_STATUS.EXAM_SCHEDULED, examLifecycleStatus: 'EXAM_UPCOMING' },
        actor: 'automated_lifecycle'
      };
      const upd = await NotificationModel.updateOne(
        { id: doc.id, lifecycleStatus: { $ne: NOTIFICATION_LIFECYCLE_STATUS.EXAM_SCHEDULED } },
        {
          $set: {
            lifecycleStatus: NOTIFICATION_LIFECYCLE_STATUS.EXAM_SCHEDULED,
            examLifecycleStatus: 'EXAM_UPCOMING',
            isArchived: false,
            closedAt: doc.closedAt || now,
            updatedAt: now
          },
          $inc: { revisionCount: 1 },
          $push: { revisionHistory: { $each: [revEntry], $slice: -20 } }
        }
      );
      if ((upd?.modifiedCount ?? upd?.nModified ?? 0) > 0) {
        examScheduledIds.push(doc.id);
      }
      continue;
    }

    // Transition 3: Pure closed application (closing date passed, no upcoming/completed-result-awaited exam, not result-published)
    if (!closingPassed) continue;
    if (resolvedLifecycle !== NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED) continue;
    if (doc.status === 'closed' || doc.status === 'expired') continue;

    // Keep a 10-day grace window after the EFFECTIVE closing date. A revised/extended
    // deadline automatically moves this threshold because effectiveClosing is resolved above.
    // Use IST calendar-day epochs (not elapsed milliseconds) to avoid timezone/DST drift.
    const daysSinceEffectiveClosing = today.epochDays - parsedClose.components.epochDays;
    if (daysSinceEffectiveClosing < 10) continue;

    const revEntry = {
      revisionNo: (doc.revisionCount || 0) + 1,
      revisedAt: now,
      changeType: 'auto_closed_expired',
      triggerSource: 'automated_lifecycle',
      runId,
      fencingToken,
      summary: `Application closing date (${effectiveClosing}) passed ${daysSinceEffectiveClosing} IST calendar days ago; marked APPLICATION_CLOSED and hidden from the public feed. Eligible records are permanently deleted by the separate guarded cleanup after the 10-day grace period.`,
      changedFields: ['status', 'lifecycleStatus', 'isExpired', 'isArchived', 'closedAt'],
      previousValues: { status: doc.status || 'active', lifecycleStatus: rawLifecycle || 'APPLICATION_OPEN' },
      newValues: { status: 'closed', lifecycleStatus: NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED, isExpired: true, isArchived: false },
      actor: 'automated_lifecycle'
    };

    const upd = await NotificationModel.updateOne(
      {
        id: doc.id,
        status: { $nin: ['closed', 'expired'] }
      },
      {
        $set: {
          status: 'closed',
          lifecycleStatus: NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED,
          isExpired: true,
          isArchived: false,
          closedAt: doc.closedAt || now,
          autoClosedReason: 'APPLICATION_CLOSING_DATE_PASSED',
          preArchiveState: {
            status: doc.status || 'active',
            lifecycleStatus: rawLifecycle || NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_OPEN,
            isExpired: Boolean(doc.isExpired)
          },
          updatedAt: now
        },
        $inc: { revisionCount: 1 },
        $push: { revisionHistory: { $each: [revEntry], $slice: -20 } }
      }
    );

    if ((upd?.modifiedCount ?? upd?.nModified ?? 0) > 0) {
      closedIds.push(doc.id);
    }
  }

  return {
    closedCount: closedIds.length,
    closedIds,
    examScheduledCount: examScheduledIds.length,
    examScheduledIds,
    resultAwaitedCount: resultAwaitedIds.length,
    resultAwaitedIds
  };
}

/**
 * Identifies all completed examinations awaiting official result publication (RESULT_AWAITED)
 * so automated source monitoring keeps tracking their official boards until verified results arrive.
 */
export async function getResultMonitoringTargets(NotificationModel, { today = getKolkataToday() } = {}) {
  if (!NotificationModel || typeof NotificationModel.find !== 'function') {
    return { totalResultAwaited: 0, uniqueSourceKeys: [], targets: [] };
  }
  const docs = await NotificationModel.find({
    $or: [
      { ingestionStatus: 'published' },
      { ingestionStatus: { $exists: false } },
      { ingestionStatus: null },
      { ingestionStatus: '' }
    ],
    isArchived: { $ne: true }
  }).lean();

  const targets = [];
  const sourceKeySet = new Set();
  const seenTargetIds = new Set();
  for (const doc of deduplicateNotificationsById(docs || [])) {
    const enr = enrichNotificationWithDateStatus(doc, today);
    if (!enr) continue;
    const isAwaited = Boolean(
      enr.resultPending === true ||
      enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED
    );
    if (!isAwaited || enr.isResultPublished || enr.isCancelled) continue;
    const targetId = String(doc.id || '').trim();
    if (targetId && seenTargetIds.has(targetId)) continue;
    if (targetId) seenTargetIds.add(targetId);
    const sKey = String(doc.sourceKey || '').trim();
    if (sKey) sourceKeySet.add(sKey);
    targets.push({
      id: doc.id,
      service: doc.service || '',
      organization: doc.organization || '',
      sourceKey: sKey,
      examDate: doc.examDate || '',
      officialUrl: doc.officialNotificationUrl || doc.detailsLink || doc.sourceUrl || '',
      resultAwaitedStatus: 'RESULT_AWAITED',
      lastScrapedAt: doc.lastScrapedAt || null
    });
  }

  return {
    totalResultAwaited: targets.length,
    uniqueSourceKeys: Array.from(sourceKeySet),
    targets
  };
}
