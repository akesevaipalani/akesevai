// server/ingestion/ingestionRoutes.js
// Modular Express Routes for Notifications, Trust-Gated Approval/Quarantine & Durable Ingestion

import crypto from 'crypto';
import {
  getKolkataToday,
  enrichNotificationWithDateStatus,
  evaluateDirectApplyUrlPolicy,
  evaluateOfficialNoticeDetailsUrlPolicy,
  isGenericNoticeListingUrl,
  deduplicateNotificationsById,
  classifyPublishedBreakdown,
  parseDateDetailed
} from '../../src/utils/notificationDateHelper.js';
import { OFFICIAL_EXAM_SOURCES } from './sourcesConfig.js';
import {
  generateNotificationFingerprint,
  buildIdentityFingerprint,
  computeContentHash
} from './deduplicationHelper.js';
import { extractSnapshotValues } from './corrigendumHelper.js';
import { generateJobId, recoverStaleIngestionJobs } from './ingestionLockHelper.js';
import {
  evaluateNotificationVerificationFlags,
  isGenericListingOrDirectoryUrl
} from './trustScoringEngine.js';
import {
  getAllowedHostsForSource,
  validateExplicitSourceUrl
} from './officialDomainPolicy.js';
import {
  runAllIngestionJobs,
  getIngestionStatus,
  recomputeJobSummary
} from './ingestionManager.js';
import {
  isCleanupSchedulerAllowedInEnvironment,
  resolveAppEnvironment
} from '../db/databaseIsolation.js';

export const normalizeCategoryStr = (cat) => {
  if (!cat) return 'all';
  const c = String(cat).toLowerCase().replace(/[^a-z]/g, '');
  if (c.includes('bank')) return 'banking';
  if (c.includes('upsc') || c.includes('central') || c.includes('ias')) return 'upsc';
  if (c.includes('ssc') || c.includes('cgl') || c.includes('chsl')) return 'ssc';
  if (c.includes('rail') || c.includes('rrb') || c.includes('rrc')) return 'railway';
  if (c.includes('tnpsc') || c.includes('state') || c.includes('vao')) return 'tnpsc';
  if (c.includes('police') || c.includes('defence') || c.includes('army') || c.includes('tnusrb')) return 'police_defence';
  if (c.includes('teach') || c.includes('trb') || c.includes('tet') || c.includes('school')) return 'teaching';
  if (c.includes('med') || c.includes('nurse') || c.includes('mrb') || c.includes('doctor') || c.includes('health') || c.includes('hospital')) return 'medical';
  if (c.includes('enter') || c.includes('entrance') || c.includes('jee') || c.includes('neet') || c.includes('cuet') || c.includes('gate') || c.includes('tancet')) return 'entrance';
  if (c.includes('psu') || c.includes('iocl') || c.includes('ongc') || c.includes('bhel') || c.includes('tneb') || c.includes('tech')) return 'psu';
  return cat;
};

/**
 * Safely normalizes Admin audit notes: accepts only string inputs, trims whitespace,
 * and caps length at 300 characters. Non-string inputs (null, undefined, objects,
 * arrays, numbers) cleanly normalize to '' so unintended values like "[object Object]"
 * are never stored in MongoDB or audit logs.
 */
export function sanitizeAuditNote(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 300);
}

/**
 * L-201: Strictly parses Admin authentication headers without leaking token values.
 * - Supports `x-admin-token: <token>` (single non-empty non-whitespace token) for backward compatibility.
 * - Supports `Authorization: Bearer <token>` ONLY with explicit `Bearer ` prefix and single non-empty token.
 * - Rejects missing Bearer prefix, empty Bearer token, Basic/other schemes, and malformed/multi-token headers.
 */
export function parseAdminAuthHeaders(headers = {}) {
  const safeHeaders = headers && typeof headers === 'object' ? headers : {};
  const findHeaderValue = (targetKey) => {
    const lower = targetKey.toLowerCase();
    for (const [k, v] of Object.entries(safeHeaders)) {
      if (String(k).toLowerCase() === lower) {
        return { present: v !== undefined, value: Array.isArray(v) ? v[0] : v };
      }
    }
    return { present: false, value: undefined };
  };

  const xAdmin = findHeaderValue('x-admin-token');
  const authHeader = findHeaderValue('authorization');
  const hasAuthHeader = Boolean(xAdmin.present || authHeader.present);

  let xAdminToken = '';
  let xAdminMalformed = false;
  if (xAdmin.present) {
    if (typeof xAdmin.value === 'string') {
      const trimmed = xAdmin.value.trim();
      if (trimmed && !/\s/.test(trimmed)) {
        xAdminToken = trimmed;
      } else {
        xAdminMalformed = true;
      }
    } else {
      xAdminMalformed = true;
    }
  }

  let bearerToken = '';
  let bearerMalformed = false;
  if (authHeader.present) {
    if (typeof authHeader.value === 'string') {
      const trimmed = authHeader.value.trim();
      const match = /^Bearer\s+(\S+)$/i.exec(trimmed);
      if (match && match[1]) {
        bearerToken = match[1];
      } else {
        bearerMalformed = true;
      }
    } else {
      bearerMalformed = true;
    }
  }

  if (xAdminToken) {
    return { token: xAdminToken, source: 'x-admin-token', hasAuthHeader, malformed: false };
  }
  if (bearerToken) {
    return { token: bearerToken, source: 'bearer', hasAuthHeader, malformed: false };
  }
  return {
    token: '',
    source: 'none',
    hasAuthHeader,
    malformed: Boolean(xAdminMalformed || bearerMalformed)
  };
}

const HARD_UNSAFE_URL_REASON_RE =
  /(NON_HTTPS_URL|MALFORMED_URL|URL_CREDENTIALS_FORBIDDEN|NON_STANDARD_PORT|UNTRUSTED_OR_THIRD_PARTY_HOST|UNVERIFIED_EXTERNAL_DOMAIN|SUSPICIOUS_REDIRECT_URL|INTERNAL_HOST_FORBIDDEN|IP_LITERAL_FORBIDDEN|URL_SHORTENER_FORBIDDEN|UNSAFE_URI_SCHEME|UNTRUSTED_NOTICE_DOMAIN|UNTRUSTED_APPLY_DOMAIN|UNREGISTERED_SOURCE_POLICY)/;

/**
 * M-R3 / M-205: Unconditional hard URL safety guard applied regardless of clientForcedUnverified
 * or clientForcedIntegrityIssue flags. Rejects javascript:, data:, file:, vbscript:, protocol-relative //,
 * non-HTTPS, credentials, non-standard ports, IP literals, localhost/.localhost/.local/.internal,
 * shorteners, third-party aggregators, arbitrary unapproved external domains, suffix spoofing,
 * and suspicious redirects across all supplied URL fields.
 */
function collectHardUnsafeUrlReasons(urlPayload = {}) {
  const reasons = [];
  const addReason = (r) => {
    if (r && !reasons.includes(r)) reasons.push(r);
  };

  const noticeFields = ['detailsLink', 'officialPdfUrl', 'officialNotificationUrl', 'sourceUrl'];
  for (const field of noticeFields) {
    if (!Object.prototype.hasOwnProperty.call(urlPayload, field)) continue;
    const raw = urlPayload[field];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== 'string') {
      addReason('DETAILS_LINK:MALFORMED_URL');
      continue;
    }
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const check = evaluateOfficialNoticeDetailsUrlPolicy(trimmed);
    if (!check.valid && HARD_UNSAFE_URL_REASON_RE.test(check.reason)) {
      addReason(check.reason);
    }
  }

  if (Object.prototype.hasOwnProperty.call(urlPayload, 'applyLink')) {
    const rawApply = urlPayload.applyLink;
    if (rawApply !== undefined && rawApply !== null) {
      if (typeof rawApply !== 'string') {
        addReason('APPLY_LINK:MALFORMED_URL');
      } else {
        const trimmedApply = rawApply.trim();
        if (trimmedApply) {
          const applyCheck = evaluateDirectApplyUrlPolicy(trimmedApply);
          if (!applyCheck.valid && HARD_UNSAFE_URL_REASON_RE.test(applyCheck.reason)) {
            addReason(applyCheck.reason);
          }
        }
      }
    }
  }

  return reasons;
}

/**
 * M-203 / M-221: Validates all non-empty official URLs on a payload or effective merged record
 * against the registered sourceKey's explicit host allowlist (fail-closed on unregistered
 * sourceKey or any stored/submitted URL field domain mismatch).
 */
function collectSourceDomainMismatchReasons(urlPayload = {}, sourceKey = '') {
  const cleanKey = String(sourceKey || '').trim();
  if (!cleanKey) return [];

  const allowed = getAllowedHostsForSource(cleanKey);
  if (!allowed.known) {
    return ['UNREGISTERED_SOURCE_POLICY'];
  }

  const reasons = [];
  const addReason = (r) => {
    if (r && !reasons.includes(r)) reasons.push(r);
  };

  const noticeFieldReasonPrefix = {
    detailsLink: 'DETAILS_LINK',
    officialPdfUrl: 'OFFICIAL_PDF_URL',
    officialNotificationUrl: 'OFFICIAL_NOTIFICATION_URL',
    sourceUrl: 'SOURCE_URL'
  };
  for (const [field, prefix] of Object.entries(noticeFieldReasonPrefix)) {
    if (!Object.prototype.hasOwnProperty.call(urlPayload, field)) continue;
    const raw = urlPayload[field];
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const check = validateExplicitSourceUrl(trimmed, cleanKey, 'notice');
    if (!check.valid) {
      addReason(`${prefix}:${check.reason || 'UNTRUSTED_NOTICE_DOMAIN'}`);
    }
  }

  if (Object.prototype.hasOwnProperty.call(urlPayload, 'applyLink')) {
    const rawApply = urlPayload.applyLink;
    if (typeof rawApply === 'string' && rawApply.trim()) {
      const applyCheck = validateExplicitSourceUrl(rawApply.trim(), cleanKey, 'apply');
      if (!applyCheck.valid) {
        addReason(`APPLY_LINK:${applyCheck.reason || 'UNTRUSTED_APPLY_DOMAIN'}`);
      }
    }
  }

  return reasons;
}

/**
 * M-R2 / M-203: Shared sourceKey ownership & registration guard for BOTH POST /api/notifications
 * (create & update) and POST /api/notifications/:id/resolve-evidence.
 * - Prevents clearing existing non-empty sourceKey via '', null, or omission.
 * - Blocks reassigning existing non-empty sourceKey to any different value.
 * - Rejects unregistered sourceKey values fail-closed on create or empty-key updates.
 */
function enforceExistingSourceKeyPolicy(existingDoc, rawData, data) {
  const existingSourceKey = String(existingDoc?.sourceKey || '').trim();
  const hasRawSourceKey = Object.prototype.hasOwnProperty.call(rawData, 'sourceKey');
  const rawVal = hasRawSourceKey ? rawData.sourceKey : undefined;
  const incomingSourceKey = typeof rawVal === 'string' ? rawVal.trim() : '';

  if (existingSourceKey) {
    if (hasRawSourceKey && incomingSourceKey && incomingSourceKey !== existingSourceKey) {
      return {
        ok: false,
        status: 400,
        body: {
          success: false,
          error: 'SOURCE_KEY_CHANGE_FORBIDDEN',
          message: `Existing sourceKey '${existingSourceKey}' cannot be changed during notification edit or quarantine remediation. Reassigning sourceKey requires a separate authorized workflow.`,
          reasons: ['SOURCE_KEY_CHANGE_FORBIDDEN']
        }
      };
    }
    data.sourceKey = existingSourceKey;
    return { ok: true };
  }

  if (hasRawSourceKey) {
    if (rawVal !== null && rawVal !== undefined && typeof rawVal !== 'string') {
      return {
        ok: false,
        status: 400,
        body: {
          success: false,
          error: 'UNREGISTERED_SOURCE_KEY',
          message: 'Invalid sourceKey value. Provide a valid registered sourceKey or leave it empty.',
          reasons: ['UNREGISTERED_SOURCE_POLICY']
        }
      };
    }
    if (incomingSourceKey) {
      if (!getAllowedHostsForSource(incomingSourceKey).known) {
        return {
          ok: false,
          status: 400,
          body: {
            success: false,
            error: 'UNREGISTERED_SOURCE_KEY',
            message: `Unregistered sourceKey '${incomingSourceKey}' is not allowed. Use a registered official sourceKey.`,
            reasons: ['UNREGISTERED_SOURCE_POLICY']
          }
        };
      }
      data.sourceKey = incomingSourceKey;
    } else {
      delete data.sourceKey;
    }
  }
  return { ok: true };
}

/**
 * L-R2: Safely syncs legacy empty/generic detailsLink from valid specific HTTPS official evidence URLs
 * without ever promoting generic homepages, generic listings, non-HTTPS, or third-party URLs.
 */
function syncLegacyGenericDetailsLinkOnBackend(existingDoc, data) {
  const hasSubmittedDetails = Object.prototype.hasOwnProperty.call(data, 'detailsLink');
  const submittedDetails = hasSubmittedDetails ? String(data.detailsLink ?? '').trim() : '';
  const existingDetails = String(existingDoc?.detailsLink ?? '').trim();

  // Never silently overwrite when Admin explicitly submits a NEW non-empty generic detailsLink
  // that differs from the untouched legacy existingDoc.detailsLink — let policy validation reject it!
  if (hasSubmittedDetails && submittedDetails && (!existingDoc || submittedDetails !== existingDetails)) {
    return;
  }

  const rawCandidateDetails = hasSubmittedDetails ? submittedDetails : existingDetails;
  const detailsIsEmptyOrGeneric = Boolean(
    !rawCandidateDetails ||
    isGenericListingOrDirectoryUrl(rawCandidateDetails) ||
    isGenericNoticeListingUrl(rawCandidateDetails)
  );
  if (!detailsIsEmptyOrGeneric) return;

  const officialEvidenceCandidates = [
    String(data.officialPdfUrl ?? '').trim(),
    String(data.officialNotificationUrl ?? '').trim(),
    ...(!rawCandidateDetails ? [
      String(existingDoc?.officialPdfUrl ?? '').trim(),
      String(existingDoc?.officialNotificationUrl ?? '').trim()
    ] : [])
  ].filter(Boolean);

  const specificOfficialUrl = officialEvidenceCandidates.find((candidateUrl) => {
    const policy = evaluateOfficialNoticeDetailsUrlPolicy(candidateUrl);
    return policy.valid && !isGenericListingOrDirectoryUrl(candidateUrl);
  });

  if (specificOfficialUrl) {
    data.detailsLink = specificOfficialUrl;
  }
}

/**
 * Constant-time X-Ingestion-Secret / X-Cron-Secret validation (fail-closed if unset).
 */
export function verifyIngestionSecretHeader(req, env = process.env) {
  const secretHeader = req?.headers?.['x-ingestion-secret'] || req?.headers?.['x-cron-secret'];
  const rawEnvSecret = typeof env.INGESTION_SECRET_KEY === 'string' && env.INGESTION_SECRET_KEY.trim().length > 0
    ? env.INGESTION_SECRET_KEY.trim()
    : (typeof env.INGESTION_SECRET === 'string' ? env.INGESTION_SECRET.trim() : '');

  if (!rawEnvSecret || typeof secretHeader !== 'string' || secretHeader.trim().length === 0) {
    return false;
  }

  const headerBuf = Buffer.from(secretHeader.trim(), 'utf8');
  const envBuf = Buffer.from(rawEnvSecret, 'utf8');
  if (headerBuf.length !== envBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(headerBuf, envBuf);
}

function parseDryRunParam(val) {
  if (val === undefined) {
    return { valid: true, provided: false, value: false };
  }
  if (typeof val === 'boolean') {
    return { valid: true, provided: true, value: val };
  }
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true') {
      return { valid: true, provided: true, value: true };
    }
    if (normalized === 'false') {
      return { valid: true, provided: true, value: false };
    }
  }
  return {
    valid: false,
    provided: true,
    value: undefined,
    status: 400,
    body: {
      success: false,
      error: 'INVALID_DRY_RUN_PARAM',
      message: 'Invalid dryRun parameter. Allowed values are boolean true/false or string "true"/"false".'
    }
  };
}

function resolveDryRunParam(req) {
  const hasQuery = Boolean(
    req?.query &&
    Object.prototype.hasOwnProperty.call(req.query, 'dryRun') &&
    req.query.dryRun !== undefined
  );
  const hasBody = Boolean(
    req?.body &&
    typeof req.body === 'object' &&
    !Array.isArray(req.body) &&
    Object.prototype.hasOwnProperty.call(req.body, 'dryRun') &&
    req.body.dryRun !== undefined
  );

  if (hasQuery) {
    const queryCheck = parseDryRunParam(req.query.dryRun);
    if (!queryCheck.valid) return queryCheck;
    if (hasBody) {
      const bodyCheck = parseDryRunParam(req.body.dryRun);
      if (!bodyCheck.valid) return bodyCheck;
      if (queryCheck.value !== bodyCheck.value) {
        return {
          valid: false,
          provided: true,
          value: undefined,
          status: 400,
          body: {
            success: false,
            error: 'INVALID_DRY_RUN_PARAM',
            message: 'Conflicting dryRun values supplied in query and request body.'
          }
        };
      }
    }
    return queryCheck;
  }

  if (hasBody) {
    return parseDryRunParam(req.body.dryRun);
  }

  return parseDryRunParam(undefined);
}

function getRequestParam(req, key) {
  if (req?.query && req.query[key] !== undefined) return req.query[key];
  if (req?.body && typeof req.body === 'object' && req.body[key] !== undefined) return req.body[key];
  return undefined;
}

function resolveValidatedSourceKey(sourceKey) {
  if (sourceKey === undefined) {
    return { valid: true, normalized: '', sources: OFFICIAL_EXAM_SOURCES.filter((s) => s.enabled) };
  }
  const normalized = String(sourceKey).trim();
  const matched = normalized
    ? OFFICIAL_EXAM_SOURCES.filter((s) => s.key === normalized && s.enabled !== false)
    : [];
  if (matched.length === 0) {
    return {
      valid: false,
      status: 400,
      body: {
        success: false,
        error: 'INVALID_SOURCE_KEY',
        code: 'INVALID_SOURCE_KEY',
        message: normalized
          ? `Unknown or disabled sourceKey '${normalized}'. Provide a valid enabled sourceKey or omit sourceKey.`
          : 'sourceKey query parameter cannot be empty when explicitly supplied.',
        validSourceKeys: OFFICIAL_EXAM_SOURCES.filter((s) => s.enabled !== false).map((s) => s.key)
      }
    };
  }
  return { valid: true, normalized, sources: matched };
}

/**
 * Registers notification & automated ingestion endpoints on Express app.
 * Separated so synthetic unit/integration tests can verify HTTP behavior in isolation.
 */
export function registerNotificationAndIngestionRoutes(app, deps) {
  const {
    Notification,
    IngestionJob = null,
    IngestionLock = null,
    IngestionSourceHealth = null,
    IngestionRunLog = null,
    CleanupScheduleModel = null,
    mongooseConnection = null,
    resolveAuthContext,
    syncAllVerifiedNotificationsFeed,
    VERIFIED_ALL_EXAM_NOTIFICATIONS = [],
    env = process.env,
    ingestionRunner = runAllIngestionJobs
  } = deps;

  const isDbReady = () => !mongooseConnection || mongooseConnection.readyState === 1;

  async function executeWorkerTickRequest(req, res, { isSecretValid }) {
    const rawSourceKey = getRequestParam(req, 'sourceKey');
    const sourceCheck = resolveValidatedSourceKey(rawSourceKey);
    if (!sourceCheck.valid) {
      return res.status(sourceCheck.status).json(sourceCheck.body);
    }

    const dryRunCheck = resolveDryRunParam(req);
    if (!dryRunCheck.valid) {
      return res.status(dryRunCheck.status).json(dryRunCheck.body);
    }
    const parsedDryRun = dryRunCheck.provided ? dryRunCheck.value : undefined;
    const isDryRunRequest = dryRunCheck.value === true;
    const rawMaxSources = getRequestParam(req, 'maxSources');
    const rawBatchSize = getRequestParam(req, 'batchSize');
    const rawOffset = getRequestParam(req, 'offset');

    const parsedBatch = parseInt(String(rawBatchSize || rawMaxSources || '3'), 10);
    const batchLimit = Number.isFinite(parsedBatch) && parsedBatch > 0 ? Math.min(parsedBatch, 10) : 3;
    const parsedOffset = parseInt(String(rawOffset ?? '0'), 10);
    const sourceOffset = Number.isInteger(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;

    if (isDryRunRequest) {
      // Strictly read-only dry-run: zero DB recovery, zero job/lock creation, zero persistence
      const summary = await ingestionRunner(Notification, {
        sourceKey: sourceCheck.normalized || undefined,
        sourceOffset,
        dryRun: true,
        maxSources: batchLimit,
        triggerType: isSecretValid ? 'worker_cron' : 'manual_admin',
        env,
        models: {
          IngestionJob,
          IngestionLock,
          IngestionSourceHealth,
          IngestionRunLog,
          mongooseConnection
        }
      });

      const remainingSources = typeof summary.sourcesRemaining === 'number'
        ? summary.sourcesRemaining
        : Math.max(0, (summary.sourcesQueued || 0) - (summary.sourcesAttempted || 0));
      const isCompleted =
        summary.status === 'completed' ||
        summary.status === 'completed_with_errors' ||
        summary.status === 'failed' ||
        remainingSources === 0;

      return res.json({
        success: true,
        dryRun: true,
        readOnly: true,
        persisted: false,
        status: isCompleted ? (summary.status === 'pending' ? 'completed' : summary.status) : 'in_progress',
        jobId: summary.jobId,
        runId: summary.runId,
        sourceOffset: summary.sourceOffset ?? sourceOffset,
        nextOffset: summary.nextOffset ?? (sourceOffset + (summary.sourcesAttempted || 0)),
        sourcesProcessedThisTick: summary.sourcesAttempted,
        remainingSources,
        totalSourcesMatching: summary.totalSourcesMatching ?? sourceCheck.sources.length,
        isCompleted,
        recoveredCount: 0,
        summary
      });
    }

    // 1. Live mode: Auto-recover crashed/stale jobs whose lease expired
    let recoveredInfo = { recoveredCount: 0 };
    if (IngestionJob) {
      recoveredInfo = await recoverStaleIngestionJobs(IngestionJob, { maxAttempts: 3 });
    }

    // 2. Check if there are pending jobs to process
    let pendingJob = null;
    if (IngestionJob) {
      pendingJob = await IngestionJob.findOne({ status: { $in: ['pending', 'retry_pending'] } })
        .sort({ createdAt: 1 })
        .lean();
    }

    if (!pendingJob && IngestionJob) {
      const runningJob = await IngestionJob.findOne({ status: 'running' })
        .sort({ createdAt: -1 })
        .lean();
      if (runningJob) {
        return res.status(409).json({
          success: false,
          error: 'CONFLICT',
          code: 'INGESTION_IN_PROGRESS',
          message: 'An automated ingestion job is currently running. Please retry once the active lease advances.',
          activeJobDetails: {
            reason: 'JOB_RUNNING',
            jobId: runningJob.jobId,
            startedAt: runningJob.startedAt || null,
            leaseExpiresAt: runningJob.leaseExpiresAt || null,
            ownerRunId: runningJob.ownerRunId || null
          }
        });
      }

      return res.json({
        success: true,
        status: 'idle',
        message: 'No pending ingestion jobs in queue.',
        recoveredCount: recoveredInfo.recoveredCount
      });
    }

    // 3. Execute bounded live worker tick using ingestionRunner
    const summary = await ingestionRunner(Notification, {
      sourceKey: sourceCheck.normalized || undefined,
      dryRun: parsedDryRun,
      maxSources: batchLimit,
      triggerType: isSecretValid ? 'worker_cron' : 'manual_admin',
      env,
      models: {
        IngestionJob,
        IngestionLock,
        IngestionSourceHealth,
        IngestionRunLog,
        mongooseConnection
      }
    });

    const isCompleted = summary.status === 'completed' || summary.status === 'completed_with_errors' || summary.status === 'failed';
    const remainingSources = typeof summary.sourcesRemaining === 'number'
      ? summary.sourcesRemaining
      : Math.max(0, (summary.sourcesQueued || 0) - (summary.sourcesAttempted || 0));

    return res.json({
      success: true,
      status: isCompleted ? summary.status : 'in_progress',
      jobId: summary.jobId,
      runId: summary.runId,
      sourcesProcessedThisTick: summary.sourcesAttempted,
      remainingSources,
      isCompleted,
      recoveredCount: recoveredInfo.recoveredCount,
      summary
    });
  }

  // 1. GET all notifications (Public only sees 'published' or legacy; pending/quarantined/rejected isolated)
  app.get('/api/notifications', async (req, res) => {
    const { category, status, search, includePending } = req.query || {};
    const today = getKolkataToday();
    const auth = resolveAuthContext(req);
    const parsedAdminAuth = parseAdminAuthHeaders(req.headers);
    const isAdminViewRequested = String(req.query?.adminView || '').trim().toLowerCase() === 'true';

    // H-R1 / L-201: Never silently downgrade invalid, expired, or malformed Admin auth headers to public seed fallback
    if (
      !auth.isAdmin &&
      (isAdminViewRequested || (parsedAdminAuth.hasAuthHeader && (req.query?.includeExpired === 'true' || includePending === 'true')))
    ) {
      return res.status(401).json({
        success: false,
        error: 'ADMIN_SESSION_EXPIRED',
        code: 'ADMIN_SESSION_EXPIRED',
        message: 'Admin session token is invalid, malformed, or expired. Please sign in again.'
      });
    }

    const isAdminFullListing = Boolean(auth.isAdmin && (req.query?.includeExpired === 'true' || isAdminViewRequested));

    let rawList = [];
    let dbReadFailed = false;
    try {
      if (isDbReady()) {
        const filter = {};
        if (category && category !== 'all') {
          const norm = normalizeCategoryStr(category);
          filter.$or = [{ category }, { category: norm }];
        }

        if (!auth.isAdmin || includePending !== 'true') {
          const publishedCondition = {
            $or: [
              { ingestionStatus: 'published' },
              { ingestionStatus: { $exists: false } },
              { ingestionStatus: null },
              { ingestionStatus: '' }
            ]
          };
          if (filter.$or) {
            filter.$and = [{ $or: filter.$or }, publishedCondition];
            delete filter.$or;
          } else {
            filter.$or = publishedCondition.$or;
          }
        } else if (req.query.ingestionStatus && req.query.ingestionStatus !== 'all') {
          filter.ingestionStatus = req.query.ingestionStatus;
        }

        rawList = await Notification.find(filter).sort({ updatedAt: -1, _id: -1 }).maxTimeMS(4000).lean();
      } else if (isAdminFullListing) {
        return res.status(503).json({
          success: false,
          error: 'DATABASE_UNAVAILABLE',
          message: 'Database is currently unavailable. Admin listing will not fall back to static seed notifications.'
        });
      }
    } catch (dbErr) {
      dbReadFailed = true;
      console.warn('⚠️ [MongoDB Read Warning]: Falling back to local verified notifications registry.', dbErr.message);
      if (isAdminFullListing) {
        return res.status(503).json({
          success: false,
          error: 'DATABASE_READ_FAILED',
          message: 'Failed to read notifications from database. Admin listing will not fall back to static seed records.'
        });
      }
    }

    // Never substitute static seed notifications for Admin full DB listings (genuine empty DB must stay [])
    if (!isAdminFullListing && (!rawList || rawList.length === 0)) {
      rawList = VERIFIED_ALL_EXAM_NOTIFICATIONS.filter((item) => {
        if (!category || category === 'all') return true;
        return normalizeCategoryStr(item.category) === normalizeCategoryStr(category);
      });
      if (!auth.isAdmin || includePending !== 'true') {
        rawList = rawList.filter((item) => !item.ingestionStatus || item.ingestionStatus === 'published');
      }
    }

    const dedupedRawList = isAdminFullListing ? deduplicateNotificationsById(rawList || []) : (rawList || []);
    let processedList = dedupedRawList.map((item) => enrichNotificationWithDateStatus(item, today));

    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      processedList = processedList.filter((item) => {
        const text = `${item.service} ${item.organization || ''} ${item.postName || ''} ${item.qualification || ''} ${item.importantDetails || ''} ${item.category || ''} ${item.formattedExamDate} ${item.formattedClosingDate}`.toLowerCase();
        return text.includes(q);
      });
    }

    if (status === 'active' || status === 'active_app' || status === 'active_jobs' || status === 'open') {
      processedList = processedList.filter((n) => n.isActiveApplication === true);
    } else if (status === 'upcoming_exams' || status === 'upcoming') {
      processedList = processedList.filter((n) => n.examStatus.isUpcoming || n.examStatus.isToday);
    } else if (status === 'upcoming_interviews' || status === 'interviews') {
      processedList = processedList.filter((n) => n.interviewStatus?.isUpcoming || n.interviewStatus?.isToday);
    } else if (status === 'closing_soon') {
      processedList = processedList.filter((n) => n.isClosingSoon);
    } else if (status === 'expired' || status === 'app_closed' || status === 'archived') {
      processedList = processedList.filter((n) => !n.isNotificationActive || n.appStatus.isExpired);
    } else if (status === 'exam_completed') {
      processedList = processedList.filter((n) => n.examStatus.isCompleted);
    } else if (req.query.includeExpired !== 'true') {
      // By default for public feed, show ONLY current active notifications (no past 2015-2018 leaks)
      processedList = processedList.filter((n) => n.isNotificationActive);
    }

    processedList.sort((a, b) => {
      if (a.appStatus.isOpen !== b.appStatus.isOpen) {
        return a.appStatus.isOpen ? -1 : 1;
      }
      if (a.examStatus.isUpcoming !== b.examStatus.isUpcoming) {
        return a.examStatus.isUpcoming ? -1 : 1;
      }
      return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
    });

    return res.json(processedList);
  });

  // 2. Sync Master Exam Registry (Admin Only)
  app.post('/api/notifications/sync-all', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      await syncAllVerifiedNotificationsFeed();
      const all = await Notification.find({
        $or: [{ ingestionStatus: 'published' }, { ingestionStatus: { $exists: false } }, { ingestionStatus: null }, { ingestionStatus: '' }]
      }).sort({ updatedAt: -1 }).lean();
      res.json({
        success: true,
        message: '✅ All Official Govt & Competitive Exam Notifications synced successfully to MongoDB Atlas!',
        count: all.length,
        notifications: all
      });
    } catch (err) {
      res.status(500).json({ error: 'SYNC_ERROR', message: err.message });
    }
  });

  // 3. Sync Banking Exam Feed Endpoint (Admin Only)
  app.post('/api/notifications/sync-banking', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      await syncAllVerifiedNotificationsFeed();
      const all = await Notification.find({
        $or: [{ ingestionStatus: 'published' }, { ingestionStatus: { $exists: false } }, { ingestionStatus: null }, { ingestionStatus: '' }]
      }).sort({ updatedAt: -1 }).lean();
      res.json({
        success: true,
        message: '✅ Verified Banking & Govt Exam Notifications synced successfully to MongoDB Atlas!',
        count: all.length,
        notifications: all
      });
    } catch (err) {
      res.status(500).json({ error: 'SYNC_ERROR', message: err.message });
    }
  });

  // 4. Create / Update Notification (Admin Only — sets manualOverrideLock: true)
  const ALLOWED_ADMIN_INGESTION_STATUSES = new Set(['published', 'pending_review']);
  const ADMIN_EDITABLE_NOTIFICATION_FIELDS = [
    'category',
    'organization',
    'service',
    'postName',
    'qualification',
    'ageLimit',
    'posts',
    'openingDate',
    'closingDate',
    'examDate',
    'applicationFee',
    'notificationDate',
    'importantDetails',
    'detailsLink',
    'applyLink',
    'source',
    'isNew',
    'status',
    'sourceKey',
    'noticeType',
    'notificationNo',
    'officialNotificationNumber',
    'officialNotificationUrl',
    'officialPdfUrl',
    'sourcePublishedDate',
    'sourcePublishedAt',
    'sourceUrl',
    'auditNote',
    'isThirdParty',
    'sourceType',
    'isExpired',
    'isLegacy'
  ];

  function buildAtomicStateGuards(doc) {
    const rev = Number(doc.revisionCount ?? 0);
    const andConditions = [
      {
        $or: [
          { quarantineReason: '' },
          { quarantineReason: null },
          { quarantineReason: { $exists: false } }
        ]
      }
    ];
    if (rev === 0) {
      andConditions.push({ $or: [{ revisionCount: 0 }, { revisionCount: { $exists: false } }] });
    } else {
      andConditions.push({ revisionCount: rev });
    }
    const guardedFields = ['detailsLink', 'docVerificationStatus', 'officialPdfUrl', 'officialNotificationNumber'];
    for (const field of guardedFields) {
      const val = doc[field];
      if (val === undefined || val === null || val === '') {
        andConditions.push({ $or: [{ [field]: '' }, { [field]: null }, { [field]: { $exists: false } }] });
      } else {
        andConditions.push({ [field]: val });
      }
    }
    return {
      ingestionStatus: doc.ingestionStatus
        ? doc.ingestionStatus
        : { $nin: ['quarantined', 'rejected'] },
      $and: andConditions
    };
  }

  function resolveAdminActor(auth) {
    if (!auth || !auth.isAdmin) return 'unauthorized';
    const rawActor = String(auth.username || auth.actor || auth.adminUser || 'admin').trim();
    return rawActor ? rawActor.slice(0, 64) : 'admin';
  }

  app.post('/api/notifications', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      const adminActor = resolveAdminActor(auth);
      const rawData = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      if (!rawData.service || typeof rawData.service !== 'string' || !rawData.service.trim()) {
        return res.status(400).json({ error: 'Notification service/title is required' });
      }

      // Extract ONLY explicitly allowlisted admin-editable content fields (prevents mass assignment of _id, __v, corrigendum, trust, scraper metadata)
      const data = {};
      for (const field of ADMIN_EDITABLE_NOTIFICATION_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(rawData, field) && rawData[field] !== undefined) {
          data[field] = rawData[field];
        }
      }

      // L-2: Normalize and cap auditNote safely before $set so non-strings/oversized notes never persist
      const hasRawAuditNote = Object.prototype.hasOwnProperty.call(rawData, 'auditNote');
      if (hasRawAuditNote) {
        data.auditNote = sanitizeAuditNote(rawData.auditNote);
      }

      // M-R3: Unconditional hard URL safety validation (NEVER bypassed by clientForcedUnverified / clientForcedIntegrityIssue)
      const hardUnsafeUrlReasons = collectHardUnsafeUrlReasons(data);
      if (hardUnsafeUrlReasons.length > 0) {
        return res.status(400).json({
          success: false,
          error: 'UNSAFE_URL_REJECTED',
          message: 'Unsafe, malformed, non-HTTPS, credentialed, redirect, or third-party URLs are strictly forbidden.',
          reasons: hardUnsafeUrlReasons
        });
      }

      const rawId = typeof rawData.id === 'string' ? rawData.id.trim() : '';
      const id = rawId || `notif-${Date.now()}`;
      const keyFilter = rawId
        ? { id: rawId }
        : { service: data.service, organization: data.organization || '' };

      // Check existing DB state — quarantined & rejected records must never be overwritten via POST /api/notifications.
      const existingDoc = await Notification.findOne(keyFilter).lean();
      if (existingDoc) {
        if (existingDoc.ingestionStatus === 'quarantined' || String(existingDoc.quarantineReason || '').trim()) {
          return res.status(400).json({
            success: false,
            error: 'QUARANTINED_RECORD_CANNOT_BE_OVERWRITTEN',
            message: 'Quarantined notifications cannot be overwritten or published via POST /api/notifications. Use POST /api/notifications/:id/resolve-evidence to remediate to pending_review.'
          });
        }
        if (existingDoc.ingestionStatus === 'rejected') {
          return res.status(400).json({
            success: false,
            error: 'REJECTED_RECORD_CANNOT_BE_OVERWRITTEN',
            message: 'Rejected notifications cannot be overwritten via POST /api/notifications.'
          });
        }
      }

      // M-R2 / M-203: Enforce sourceKey ownership & registered sourceKey policy on BOTH create and update
      const sourceKeyGuard = enforceExistingSourceKeyPolicy(existingDoc, rawData, data);
      if (!sourceKeyGuard.ok) {
        return res.status(sourceKeyGuard.status).json(sourceKeyGuard.body);
      }

      // M-203: Enforce registered sourceKey <-> official URL domain match fail-closed on BOTH create and update
      const effectiveSourceKey = String(data.sourceKey ?? existingDoc?.sourceKey ?? '').trim();
      const sourceDomainMismatchReasons = collectSourceDomainMismatchReasons(data, effectiveSourceKey);
      if (sourceDomainMismatchReasons.length > 0) {
        return res.status(400).json({
          success: false,
          error: 'SOURCE_DOMAIN_MISMATCH',
          message: `Supplied official URL(s) do not match the registered official domain allowlist for sourceKey '${effectiveSourceKey}'.`,
          reasons: sourceDomainMismatchReasons
        });
      }

      // Explicitly validate ingestionStatus against strict allowlist ('published' | 'pending_review').
      // Never silently auto-publish an existing pending_review record during evidence edits.
      let targetIngestionStatus = existingDoc?.ingestionStatus || 'published';
      if (rawData.ingestionStatus !== undefined) {
        const normalizedStatus = typeof rawData.ingestionStatus === 'string' ? rawData.ingestionStatus.trim() : '';
        if (!ALLOWED_ADMIN_INGESTION_STATUSES.has(normalizedStatus)) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_INGESTION_STATUS',
            message: 'Invalid ingestionStatus. Allowed values are "published" or "pending_review".'
          });
        }
        if (existingDoc?.ingestionStatus === 'pending_review' && normalizedStatus === 'published') {
          return res.status(400).json({
            success: false,
            error: 'APPROVAL_REQUIRED_FOR_PUBLICATION',
            message: 'Evidence verification edits on pending_review records cannot auto-publish. Use POST /api/notifications/:id/approve for explicit Admin publication.'
          });
        }
        targetIngestionStatus = normalizedStatus;
      }

      // Preserve explicit fail-closed client assertions (clients may force unverified, never force verified).
      const clientForcedUnverified = rawData.isVerified === false || rawData.sourceIntegrityVerified === false;
      const clientForcedUnverifiedDates = rawData.applicationDatesVerified === false;
      const clientForcedIntegrityIssue = rawData.hasSourceIntegrityIssue === true || rawData.needsOfficialSource === true;
      const clientBlockedClassification = ['OFFICIAL_CALENDAR_ONLY', 'OLD_RECRUITMENT_CYCLE', 'HISTORICAL_CYCLE'].includes(
        String(rawData.evidenceClassification || '').trim()
      )
        ? String(rawData.evidenceClassification).trim()
        : '';

      // H-3 / L-R2: Safely sync legacy empty/generic detailsLink from valid specific HTTPS official evidence URLs
      syncLegacyGenericDetailsLinkOnBackend(existingDoc, data);

      const effectiveId = existingDoc?.id || id;
      const mergedContent = { ...(existingDoc || {}), ...data, id: effectiveId };

      // M-221: Always enforce registered sourceKey <-> official URL domain match on the EFFECTIVE merged record
      // (covers stored detailsLink/officialPdfUrl/officialNotificationUrl/sourceUrl/applyLink even when
      // request omits URL fields, e.g. assigning sourceKey onto an empty-sourceKey record or metadata-only edit).
      const mergedSourceDomainMismatchReasons = collectSourceDomainMismatchReasons(mergedContent, effectiveSourceKey);
      if (mergedSourceDomainMismatchReasons.length > 0) {
        return res.status(400).json({
          success: false,
          error: 'SOURCE_DOMAIN_MISMATCH',
          message: `Effective official URL(s) on this record do not match the registered official domain allowlist for sourceKey '${effectiveSourceKey}'.`,
          reasons: mergedSourceDomainMismatchReasons
        });
      }

      const contentHash = computeContentHash(mergedContent);
      const identityFingerprint = buildIdentityFingerprint(mergedContent);
      const fingerprint = generateNotificationFingerprint(mergedContent);

      // Preserve server-owned docVerificationStatus from existingDoc ONLY when detailsLink did not change.
      const incomingDetailsLink = String(data.detailsLink ?? existingDoc?.detailsLink ?? '').trim();
      const existingDetailsLink = String(existingDoc?.detailsLink || '').trim();
      const canReuseServerDocState = Boolean(
        existingDoc &&
        existingDoc.docVerificationStatus &&
        incomingDetailsLink &&
        incomingDetailsLink === existingDetailsLink
      );
      const trustedDocVerificationStatus = canReuseServerDocState ? existingDoc.docVerificationStatus : '';

      const mergedForEval = {
        ...mergedContent,
        ingestionStatus: targetIngestionStatus,
        docVerificationStatus: trustedDocVerificationStatus,
        hasSourceIntegrityIssue: clientForcedIntegrityIssue,
        needsOfficialSource: rawData.needsOfficialSource === true,
        evidenceClassification: clientBlockedClassification || (existingDoc?.isHistoricalCycle ? existingDoc.evidenceClassification : '')
      };

      // Evaluate official-source evidence and date validity fail-closed without trusting raw client verification flags.
      const evidenceEval = evaluateNotificationVerificationFlags(
        mergedForEval,
        {
          allowPromotionEvaluation: !clientForcedIntegrityIssue && !clientForcedUnverified,
          allowVerifiedDocState: canReuseServerDocState
        }
      );

      // L-R2 & M-1: Enforce shared detailsLink & direct applyLink policies aligned with frontend validation.
      // Backend official domain/source allowlist validation remains enforced inside evaluateNotificationVerificationFlags.
      const detailsUrlPolicy = evaluateOfficialNoticeDetailsUrlPolicy(incomingDetailsLink);
      const hasInvalidDetailsPolicy = Boolean(!detailsUrlPolicy.valid);

      const incomingApplyLink = String(mergedContent.applyLink || '').trim();
      const applyUrlPolicy = !evidenceEval.isResultNotice
        ? evaluateDirectApplyUrlPolicy(incomingApplyLink)
        : { valid: true, reason: '' };
      const hasInvalidApplyUrl = Boolean(!evidenceEval.isResultNotice && !applyUrlPolicy.valid);

      const verificationReasons = [...(evidenceEval.reasons || [])];
      if (hasInvalidDetailsPolicy && detailsUrlPolicy.reason && !verificationReasons.includes(detailsUrlPolicy.reason)) {
        verificationReasons.push(detailsUrlPolicy.reason);
      }
      if (hasInvalidApplyUrl && applyUrlPolicy.reason && !verificationReasons.includes(applyUrlPolicy.reason)) {
        verificationReasons.push(applyUrlPolicy.reason);
      }

      const isPublishedTarget = targetIngestionStatus === 'published';
      const sourceIntegrityVerified = Boolean(
        evidenceEval.sourceIntegrityVerified &&
        !hasInvalidDetailsPolicy &&
        !hasInvalidApplyUrl &&
        !clientForcedUnverified &&
        !clientForcedIntegrityIssue
      );
      const applicationDatesVerified = Boolean(
        sourceIntegrityVerified &&
        evidenceEval.applicationDatesVerified &&
        !clientForcedUnverifiedDates
      );
      const canVerifyEvidence = evidenceEval.isResultNotice
        ? Boolean(sourceIntegrityVerified)
        : Boolean(sourceIntegrityVerified && applicationDatesVerified);
      const canVerifyOnCreate = Boolean(isPublishedTarget && canVerifyEvidence);

      // L-203: Reject explicitly submitted invalid calendar dates or reversed open/close ranges on BOTH create & update
      const DATE_FIELD_NAMES = ['openingDate', 'closingDate', 'examDate', 'notificationDate'];
      const dateFieldSubmitted = DATE_FIELD_NAMES.some((f) => Object.prototype.hasOwnProperty.call(rawData, f));
      const hasSubmittedInvalidDate = DATE_FIELD_NAMES.some((f) => {
        if (!Object.prototype.hasOwnProperty.call(rawData, f)) return false;
        const val = String(rawData[f] ?? '').trim();
        if (!val) return false;
        const parsed = parseDateDetailed(val);
        if (f === 'examDate') return parsed.kind === 'invalid_calendar';
        return !parsed.valid;
      });
      const openVal = String(mergedContent.openingDate || '').trim();
      const closeVal = String(mergedContent.closingDate || '').trim();
      const openParsed = openVal ? parseDateDetailed(openVal) : null;
      const closeParsed = closeVal ? parseDateDetailed(closeVal) : null;
      const hasReversedOpenClose = Boolean(
        openParsed?.valid && closeParsed?.valid && closeParsed.components.epochDays < openParsed.components.epochDays
      );
      if (hasSubmittedInvalidDate || hasReversedOpenClose) {
        return res.status(400).json({
          success: false,
          error: 'EVIDENCE_VALIDATION_FAILED',
          message: 'Notification rejected due to invalid or chronologically reversed dates.',
          reasons: verificationReasons.length > 0 ? verificationReasons : ['MISSING_OR_INVALID_APPLICATION_DATES']
        });
      }

      // H-3 / M-R3 / L-R3: Non-destructive update protection for existing records.
      // 1. Hard unsafe URLs & sourceKey mismatches were already blocked unconditionally above (even if clientForcedUnverified=true).
      // 2. Never silently demote an already-verified published record due to incomplete/invalid edit evidence.
      // 3. Reject malformed/contradictory dates or invalid URLs submitted in update requests.
      // 4. Allow safe metadata-only edits (category, organization, postName, etc.) on pending_review
      //    or legacy unverified records without making them verified or opening Apply CTA.
      if (existingDoc) {
        const existingIsPublished = !existingDoc.ingestionStatus || existingDoc.ingestionStatus === 'published';
        const existingIsVerifiedPublished = Boolean(
          existingIsPublished &&
          existingDoc.isVerified === true &&
          existingDoc.sourceIntegrityVerified === true &&
          (evidenceEval.isResultNotice || existingDoc.applicationDatesVerified === true)
        );
        if (existingIsVerifiedPublished && !canVerifyEvidence && !clientForcedUnverified && !clientForcedIntegrityIssue) {
          return res.status(400).json({
            success: false,
            error: 'EVIDENCE_UPDATE_REJECTED',
            message: 'Update rejected to prevent demoting an existing verified published notification. Please resolve the listed validation issues and retry.',
            reasons: verificationReasons
          });
        }

        const URL_FIELD_NAMES = ['detailsLink', 'applyLink', 'officialPdfUrl', 'officialNotificationUrl', 'sourceUrl'];
        const urlFieldSubmitted = URL_FIELD_NAMES.some((f) => Object.prototype.hasOwnProperty.call(rawData, f));
        const sourceKeySubmitted = Object.prototype.hasOwnProperty.call(rawData, 'sourceKey');

        const hasDateConflictError = Boolean(
          (dateFieldSubmitted && verificationReasons.includes('DATE_CONSISTENCY_CONFLICT')) ||
          (isPublishedTarget && dateFieldSubmitted && verificationReasons.includes('MISSING_OR_INVALID_APPLICATION_DATES'))
        );

        const DOMAIN_AND_URL_ERROR_RE =
          /(NON_HTTPS_URL|MALFORMED_URL|UNTRUSTED_OR_THIRD_PARTY_HOST|UNVERIFIED_EXTERNAL_DOMAIN|SUSPICIOUS_REDIRECT_URL|URL_CREDENTIALS_FORBIDDEN|NON_STANDARD_PORT|SOURCE_DOMAIN_MISMATCH|HOST_NOT_IN_EXPLICIT_ALLOWLIST|UNTRUSTED_NOTICE_DOMAIN|UNTRUSTED_APPLY_DOMAIN|UNREGISTERED_SOURCE_POLICY|INTERNAL_HOST_FORBIDDEN|IP_LITERAL_FORBIDDEN|URL_SHORTENER_FORBIDDEN|UNSAFE_URI_SCHEME|THIRD_PARTY_APPLY_VENDOR_REQUIRES_REVIEW|CROSS_AGENCY_URL_MISMATCH|CROSS_AGENCY_DOC_URL_MISMATCH|APPLY_LINK:PDF_URL_FORBIDDEN)/;
        const SOURCE_DOMAIN_ONLY_ERROR_RE =
          /(SOURCE_DOMAIN_MISMATCH|HOST_NOT_IN_EXPLICIT_ALLOWLIST|UNTRUSTED_NOTICE_DOMAIN|UNTRUSTED_APPLY_DOMAIN|UNREGISTERED_SOURCE_POLICY|CROSS_AGENCY_URL_MISMATCH|CROSS_AGENCY_DOC_URL_MISMATCH)/;
        const hasDomainOrUrlError = Boolean(
          (urlFieldSubmitted && verificationReasons.some((r) => DOMAIN_AND_URL_ERROR_RE.test(r))) ||
          ((sourceKeySubmitted || Boolean(effectiveSourceKey)) && verificationReasons.some((r) => SOURCE_DOMAIN_ONLY_ERROR_RE.test(r)))
        );
        const hasGenericOnlyPublishedError = Boolean(
          isPublishedTarget &&
          urlFieldSubmitted &&
          !clientForcedUnverified &&
          !clientForcedIntegrityIssue &&
          (
            verificationReasons.includes('DETAILS_LINK:GENERIC_ROOT_HOMEPAGE') ||
            verificationReasons.includes('DETAILS_LINK:GENERIC_LISTING_PAGE') ||
            verificationReasons.includes('APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE') ||
            verificationReasons.includes('APPLY_LINK:GENERIC_ROOT_HOMEPAGE') ||
            verificationReasons.includes('APPLY_LINK:GENERIC_LISTING_PAGE')
          )
        );

        if (hasDateConflictError || hasDomainOrUrlError || hasGenericOnlyPublishedError) {
          return res.status(400).json({
            success: false,
            error: 'EVIDENCE_VALIDATION_FAILED',
            message: 'Notification update rejected due to invalid official source URL, application URL, or dates. Existing database record was preserved unchanged.',
            reasons: verificationReasons
          });
        }
      }

      const hasIntegrityGap = !canVerifyEvidence;
      const requestedStatus = data.status ?? existingDoc?.status ?? 'active';
      const resolvedStatus = (isPublishedTarget && !hasIntegrityGap && !clientForcedUnverified && !clientForcedIntegrityIssue)
        ? (requestedStatus === 'under_review' ? 'active' : (requestedStatus || 'active'))
        : (requestedStatus === 'closed' || requestedStatus === 'expired' ? requestedStatus : 'under_review');

      const now = new Date();
      const prevSnap = existingDoc ? extractSnapshotValues(existingDoc) : null;
      const newSnap = extractSnapshotValues(mergedContent);
      const normalizedAuditNote = hasRawAuditNote
        ? data.auditNote
        : sanitizeAuditNote(existingDoc?.auditNote);
      const auditEntry = {
        revisionNo: (existingDoc?.revisionCount || 0) + 1,
        revisedAt: now,
        changeType: existingDoc ? 'admin_evidence_update' : 'admin_manual_create',
        triggerSource: 'admin_panel',
        verifiedDocUrl: String(mergedContent.officialPdfUrl || mergedContent.detailsLink || ''),
        summary: canVerifyEvidence
          ? `Admin (${adminActor}) updated and verified official evidence (${targetIngestionStatus})`
          : `Admin (${adminActor}) saved record (${targetIngestionStatus}); pending evidence: ${verificationReasons.join(', ') || 'UNVERIFIED'}`,
        changedFields: Object.keys(data),
        previousValues: prevSnap,
        newValues: newSnap,
        actor: adminActor,
        verifiedBy: canVerifyEvidence ? adminActor : '',
        verifiedAt: canVerifyEvidence ? now : null,
        auditNote: normalizedAuditNote
      };

      const updatePayload = {
        ...data,
        id: effectiveId,
        contentHash,
        identityFingerprint,
        fingerprint,
        manualOverrideLock: true,
        ingestionStatus: targetIngestionStatus,
        ingestionSource: existingDoc?.ingestionSource || 'manual_admin',
        docVerificationStatus: trustedDocVerificationStatus,
        status: resolvedStatus,
        isVerified: canVerifyOnCreate,
        sourceIntegrityVerified: Boolean(isPublishedTarget ? sourceIntegrityVerified : canVerifyEvidence && sourceIntegrityVerified),
        applicationDatesVerified: Boolean(isPublishedTarget ? applicationDatesVerified : canVerifyEvidence && applicationDatesVerified),
        hasSourceIntegrityIssue: !sourceIntegrityVerified || clientForcedIntegrityIssue,
        needsOfficialSource: !evidenceEval.hasOfficialEvidence || rawData.needsOfficialSource === true,
        evidenceClassification: clientBlockedClassification || (!sourceIntegrityVerified
          ? 'NEEDS_OFFICIAL_SOURCE'
          : (canVerifyEvidence
            ? (evidenceEval.isResultNotice ? 'VERIFIED_OFFICIAL_RESULT' : 'VERIFIED_OFFICIAL_NOTICE')
            : '')),
        evidenceVerifiedAt: canVerifyEvidence ? now : null,
        verifiedBy: canVerifyEvidence ? adminActor : '',
        auditNote: normalizedAuditNote,
        updatedAt: now
      };

      let result;
      if (existingDoc) {
        // Atomic conditional update (upsert: false) — prevents overwriting concurrent quarantine/rejection/evidence changes
        const atomicUpdateFilter = {
          id: existingDoc.id,
          ...buildAtomicStateGuards(existingDoc)
        };
        result = await Notification.findOneAndUpdate(
          atomicUpdateFilter,
          {
            $set: updatePayload,
            $inc: { revisionCount: 1 },
            $push: { revisionHistory: { $each: [auditEntry], $slice: -20 } }
          },
          { new: true }
        );
        if (!result) {
          return res.status(409).json({
            success: false,
            error: 'CONCURRENT_MODIFICATION_CONFLICT',
            message: 'Notification changed concurrently (e.g. quarantined, rejected, or updated). Refresh and retry.'
          });
        }
      } else {
        // Atomic create path guarded against concurrent insert/quarantine on same key
        const atomicCreateFilter = {
          ...keyFilter,
          ingestionStatus: { $nin: ['quarantined', 'rejected'] },
          $and: [
            {
              $or: [
                { quarantineReason: '' },
                { quarantineReason: null },
                { quarantineReason: { $exists: false } }
              ]
            },
            { revisionCount: { $exists: false } }
          ]
        };
        try {
          result = await Notification.findOneAndUpdate(
            atomicCreateFilter,
            {
              $set: updatePayload,
              $inc: { revisionCount: 1 },
              $push: { revisionHistory: { $each: [auditEntry], $slice: -20 } }
            },
            { upsert: true, new: true }
          );
        } catch (upsertErr) {
          if (upsertErr?.code === 11000) {
            return res.status(409).json({
              success: false,
              error: 'CONCURRENT_CREATE_CONFLICT',
              message: 'A notification with this identifier was created or modified concurrently. Refresh and retry.'
            });
          }
          throw upsertErr;
        }
        if (!result) {
          return res.status(409).json({
            success: false,
            error: 'CONCURRENT_CREATE_CONFLICT',
            message: 'Notification could not be created due to a concurrent state conflict.'
          });
        }
      }

      const obj = result.toObject ? result.toObject() : result;
      const enrichedObj = enrichNotificationWithDateStatus(obj, getKolkataToday());
      res.json({
        success: true,
        ...enrichedObj,
        notification: enrichedObj,
        verification: {
          isVerified: canVerifyOnCreate,
          evidenceReady: canVerifyEvidence,
          sourceIntegrityVerified: Boolean(updatePayload.sourceIntegrityVerified),
          applicationDatesVerified: Boolean(updatePayload.applicationDatesVerified),
          verifiedBy: updatePayload.verifiedBy || null,
          verifiedAt: updatePayload.evidenceVerifiedAt || null,
          reasons: verificationReasons
        }
      });
    } catch (err) {
      if (err?.code === 11000) {
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_CREATE_CONFLICT',
          message: 'A notification with this identifier already exists.'
        });
      }
      res.status(500).json({ error: 'SAVE_ERROR', message: err.message });
    }
  });

  // 5. Delete Notification (Admin Only)
  app.delete('/api/notifications/:id', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      await Notification.deleteMany({ id: req.params.id });
      res.json({ success: true, message: `Notification ${req.params.id} deleted` });
    } catch (err) {
      res.status(500).json({ error: 'DELETE_ERROR', message: err.message });
    }
  });

  // 6. Trigger Automated Ingestion Job (Admin OR valid X-Ingestion-Secret)
  // Supports decoupled lifecycle:
  // - Enqueue Only: ?enqueueOnly=true or ?action=enqueue (creates/coalesces job)
  // - Worker Execution: POST /api/notifications/worker-tick or ?action=work (processes bounded batch)
  // - Synchronous Run: default (processes with optional ?maxSources limit)
  app.post('/api/notifications/ingest-job', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      const isSecretValid = verifyIngestionSecretHeader(req, env);

      if (!auth.isAdmin && !isSecretValid) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Admin authorization or valid X-Ingestion-Secret header is required to trigger ingestion.'
        });
      }

      const sourceKey = getRequestParam(req, 'sourceKey');
      const dryRun = getRequestParam(req, 'dryRun');
      const enqueueOnly = getRequestParam(req, 'enqueueOnly');
      const action = getRequestParam(req, 'action');
      const maxSources = getRequestParam(req, 'maxSources');
      const rawOffset = getRequestParam(req, 'offset');

      // Route 6A: Worker processing action (?action=work or ?action=worker_tick)
      if (action === 'work' || action === 'worker_tick') {
        return await executeWorkerTickRequest(req, res, { isSecretValid });
      }

      const sourceCheck = resolveValidatedSourceKey(sourceKey);
      if (!sourceCheck.valid) {
        return res.status(sourceCheck.status).json(sourceCheck.body);
      }

      const dryRunCheck = resolveDryRunParam(req);
      if (!dryRunCheck.valid) {
        return res.status(dryRunCheck.status).json(dryRunCheck.body);
      }
      const parsedDryRun = dryRunCheck.provided ? dryRunCheck.value : undefined;
      const isDryRunRequest = dryRunCheck.value === true;

      // Route 6B: Pure durable enqueue mode (creates/coalesces DB job ONLY when NOT dryRun)
      if (String(enqueueOnly) === 'true' || action === 'enqueue') {
        if (isDryRunRequest) {
          return res.status(202).json({
            success: true,
            dryRun: true,
            readOnly: true,
            persisted: false,
            simulated: true,
            jobId: `dryrun_${generateJobId()}`,
            status: 'dry_run_ready',
            sourceKeyFilter: sourceCheck.normalized,
            sourcesQueued: sourceCheck.sources.length,
            message: `Dry-run enqueue validated cleanly (${sourceCheck.sources.length} source(s)); 0 database records created.`
          });
        }

        if (!IngestionJob) {
          return res.status(503).json({
            success: false,
            error: 'SERVICE_UNAVAILABLE',
            message: 'Durable queue model is not initialized.'
          });
        }
        const existingPending = await IngestionJob.findOne({ status: { $in: ['pending', 'running', 'retry_pending'] } }).lean();
        if (existingPending) {
          return res.status(202).json({
            success: true,
            coalesced: true,
            jobId: existingPending.jobId,
            status: existingPending.status,
            message: 'An active durable ingestion job already exists.'
          });
        }

        const jobId = generateJobId();
        const queue = sourceCheck.sources.map((s) => ({
          sourceKey: s.key,
          status: 'pending',
          attempts: 0,
          stats: { itemsFound: 0, newlyInserted: 0, autoPublished: 0, pendingReview: 0, quarantined: 0, corrigendaUpdated: 0, duplicatesSkipped: 0, rejectedSkipped: 0 },
          lastError: ''
        }));

        await IngestionJob.create({
          jobId,
          triggerType: isSecretValid ? 'external_cron' : 'manual_admin',
          status: 'pending',
          dryRun: false,
          sourceKeyFilter: sourceCheck.normalized,
          sourceQueue: queue,
          summary: recomputeJobSummary(queue),
          errors: [],
          createdAt: new Date()
        });

        return res.status(202).json({
          success: true,
          jobId,
          status: 'pending',
          sourcesQueued: queue.length,
          message: `Durable ingestion job ${jobId} enqueued.`
        });
      }

      const parsedMax = maxSources ? parseInt(String(maxSources), 10) : undefined;
      const parsedOffset = rawOffset !== undefined ? parseInt(String(rawOffset), 10) : undefined;
      console.log(`📡 [Ingestion Trigger]: Running durable ingestion job (source: ${sourceCheck.normalized || 'ALL'}, dryRun: ${isDryRunRequest})...`);

      const summary = await ingestionRunner(Notification, {
        sourceKey: sourceCheck.normalized || undefined,
        sourceOffset: Number.isInteger(parsedOffset) && parsedOffset >= 0 ? parsedOffset : undefined,
        dryRun: isDryRunRequest,
        maxSources: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : undefined,
        triggerType: isSecretValid ? 'external_cron' : 'manual_admin',
        env,
        models: {
          IngestionJob,
          IngestionLock,
          IngestionSourceHealth,
          IngestionRunLog,
          mongooseConnection
        }
      });

      res.json({
        success: true,
        dryRun: isDryRunRequest,
        readOnly: isDryRunRequest,
        persisted: !isDryRunRequest,
        message: `Ingestion job ${summary.status || 'completed'}. New: ${summary.newRecordsInserted}, Updated: ${summary.corrigendaUpdatedCount || 0}, Quarantined: ${summary.quarantinedCount || 0}, Duplicates: ${summary.duplicatesSkipped}.`,
        summary
      });
    } catch (err) {
      if (err.code === 'CONCURRENT_INGESTION_LOCKED' || err.message === 'INGESTION_IN_PROGRESS') {
        return res.status(409).json({
          success: false,
          error: 'CONFLICT',
          code: 'INGESTION_IN_PROGRESS',
          message: 'An automated ingestion job already holds the distributed lock. Please wait for it to finish.',
          activeJobDetails: {
            reason: err.reason || 'LOCK_HELD',
            startedAt: err.startedAt || null,
            leaseExpiresAt: err.existingExpiresAt || null,
            ownerRunId: err.existingOwnerRunId || null
          }
        });
      }
      if (err.code === 'FENCING_OWNERSHIP_LOST') {
        return res.status(409).json({
          success: false,
          error: 'CONFLICT',
          code: 'FENCING_OWNERSHIP_LOST',
          message: 'Worker lease expired or was fenced out by a newer job.'
        });
      }
      if (err.code === 'DATA_CONFLICT') {
        return res.status(409).json({
          success: false,
          error: 'CONFLICT',
          code: 'DATA_CONFLICT',
          message: err.message || 'A data state conflict occurred during ingestion.'
        });
      }
      console.error('Ingestion job error:', err.message);
      res.status(500).json({ success: false, error: 'INGESTION_ERROR', message: err.message });
    }
  });

  // 6B. Dedicated Background Worker Consumer Endpoint
  // Decoupled from Enqueue: Picks up oldest pending job, processes a bounded batch (default: 3 sources),
  // persists progress checkpoints, and returns status: idle | in_progress | completed
  app.post(['/api/notifications/worker-tick', '/api/notifications/ingest-worker'], async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      const isSecretValid = verifyIngestionSecretHeader(req, env);

      if (!auth.isAdmin && !isSecretValid) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Admin authorization or valid X-Ingestion-Secret header is required to run the worker.'
        });
      }

      return await executeWorkerTickRequest(req, res, { isSecretValid });
    } catch (err) {
      if (err.code === 'CONCURRENT_INGESTION_LOCKED' || err.message === 'INGESTION_IN_PROGRESS') {
        return res.status(409).json({
          success: false,
          error: 'CONFLICT',
          code: 'INGESTION_IN_PROGRESS',
          message: 'An automated ingestion worker already holds the distributed lock. Please wait for it to finish.',
          activeJobDetails: {
            reason: err.reason || 'LOCK_HELD',
            startedAt: err.startedAt || null,
            leaseExpiresAt: err.existingExpiresAt || null,
            ownerRunId: err.existingOwnerRunId || null
          }
        });
      }
      if (err.code === 'FENCING_OWNERSHIP_LOST') {
        return res.status(409).json({
          success: false,
          error: 'CONFLICT',
          code: 'FENCING_OWNERSHIP_LOST',
          message: 'Worker lease expired or was fenced out by a newer worker.'
        });
      }
      if (err.code === 'DATA_CONFLICT') {
        return res.status(409).json({
          success: false,
          error: 'CONFLICT',
          code: 'DATA_CONFLICT',
          message: err.message || 'A data state conflict occurred during worker execution.'
        });
      }
      console.error('Worker tick error:', err.message);
      res.status(500).json({ success: false, error: 'WORKER_ERROR', message: err.message });
    }
  });

  // 7. Fetch Pending Review Notifications (Admin Only — partitioned by current, expired, missing date)
  app.get('/api/notifications/pending', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      const today = getKolkataToday();
      const pendingList = await Notification.find({ ingestionStatus: 'pending_review' })
        .sort({ updatedAt: -1, _id: -1 })
        .maxTimeMS(4000)
        .lean();

      const enriched = (pendingList || []).map((item) => enrichNotificationWithDateStatus(item, today));

      const type = String(req.query?.type || 'all').toLowerCase();
      let filtered = enriched;
      if (type === 'current') {
        filtered = enriched.filter((n) => n.isNotificationActive && !n.needsDateVerification);
      } else if (type === 'expired' || type === 'expired_pending') {
        filtered = enriched.filter((n) => !n.isNotificationActive);
      } else if (type === 'missing_date') {
        filtered = enriched.filter((n) => n.needsDateVerification);
      }

      const currentCount = enriched.filter((n) => n.isNotificationActive && !n.needsDateVerification).length;
      const expiredCount = enriched.filter((n) => !n.isNotificationActive).length;
      const missingDateCount = enriched.filter((n) => n.needsDateVerification).length;

      res.json({
        success: true,
        count: filtered.length,
        totalPending: enriched.length,
        currentCount,
        expiredCount,
        missingDateCount,
        notifications: filtered
      });
    } catch (err) {
      res.status(500).json({ success: false, error: 'INTERNAL_ERROR' });
    }
  });

  // 8. Fetch Quarantined Notifications (Admin Only)
  app.get('/api/notifications/quarantined', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      const today = getKolkataToday();
      const quarantinedList = await Notification.find({ ingestionStatus: 'quarantined' })
        .sort({ updatedAt: -1, _id: -1 })
        .maxTimeMS(4000)
        .lean();

      const enriched = (quarantinedList || []).map((item) => enrichNotificationWithDateStatus(item, today));
      res.json({ success: true, count: enriched.length, notifications: enriched });
    } catch (err) {
      res.status(500).json({ success: false, error: 'INTERNAL_ERROR' });
    }
  });

  // 8B. Fetch Rejected Notifications (Admin Only — preserves rejection & quarantine history)
  app.get('/api/notifications/rejected', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      const today = getKolkataToday();
      const rejectedList = await Notification.find({ ingestionStatus: 'rejected' })
        .sort({ rejectedAt: -1, updatedAt: -1, _id: -1 })
        .maxTimeMS(4000)
        .lean();

      const enriched = (rejectedList || []).map((item) => enrichNotificationWithDateStatus(item, today));
      res.json({ success: true, count: enriched.length, notifications: enriched });
    } catch (err) {
      res.status(500).json({ success: false, error: 'INTERNAL_ERROR' });
    }
  });

  // 9. Fetch Revision & Verification Audit History for a Notification (Admin Only)
  app.get('/api/notifications/:id/revisions', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      const doc = await Notification.findOne(
        { id: req.params.id },
        {
          id: 1,
          service: 1,
          ingestionStatus: 1,
          verifiedBy: 1,
          evidenceVerifiedAt: 1,
          quarantineReason: 1,
          quarantineHistory: 1,
          rejectedAt: 1,
          rejectedReason: 1,
          revisionCount: 1,
          hasCorrigendum: 1,
          corrigendumSummary: 1,
          manualOverrideLock: 1,
          revisionHistory: 1
        }
      ).lean();
      if (!doc) {
        return res.status(404).json({ success: false, error: 'NOT_FOUND', message: 'Notification not found' });
      }
      res.json({
        success: true,
        id: doc.id,
        service: doc.service,
        ingestionStatus: doc.ingestionStatus || 'published',
        verifiedBy: doc.verifiedBy || '',
        evidenceVerifiedAt: doc.evidenceVerifiedAt || null,
        quarantineReason: doc.quarantineReason || '',
        quarantineHistory: doc.quarantineHistory || [],
        rejectedAt: doc.rejectedAt || null,
        rejectedReason: doc.rejectedReason || '',
        revisionCount: doc.revisionCount || 0,
        hasCorrigendum: Boolean(doc.hasCorrigendum),
        corrigendumSummary: doc.corrigendumSummary || '',
        manualOverrideLock: Boolean(doc.manualOverrideLock),
        revisionHistory: doc.revisionHistory || []
      });
    } catch (err) {
      res.status(500).json({ success: false, error: 'INTERNAL_ERROR' });
    }
  });

  // 9B. Remediate Quarantined Notification Evidence (Admin Only — STRICTLY moves quarantined -> pending_review ONLY; NEVER auto-publishes)
  app.post('/api/notifications/:id/resolve-evidence', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      const adminActor = resolveAdminActor(auth);
      const rawData = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};

      if (rawData.confirmRemediation !== true) {
        return res.status(400).json({
          success: false,
          error: 'ADMIN_CONFIRMATION_REQUIRED',
          message: 'Explicit Admin confirmation (confirmRemediation: true) is required to remediate a quarantined record to pending_review.'
        });
      }

      const existing = await Notification.findOne({ id: req.params.id }).lean();
      if (!existing) {
        return res.status(404).json({ success: false, error: 'NOT_FOUND', message: 'Notification not found' });
      }

      const isCurrentlyQuarantined = Boolean(
        existing.ingestionStatus === 'quarantined' || String(existing.quarantineReason || '').trim()
      );
      if (!isCurrentlyQuarantined) {
        return res.status(400).json({
          success: false,
          error: 'NOT_QUARANTINED',
          message: 'Only quarantined notifications can be remediated via resolve-evidence.'
        });
      }
      if (existing.ingestionStatus === 'rejected') {
        return res.status(400).json({
          success: false,
          error: 'REJECTED_RECORD_CANNOT_BE_REMEDIATED',
          message: 'Rejected notifications cannot be remediated via resolve-evidence.'
        });
      }

      // Extract ONLY allowlisted content & evidence fields (client can never force published or verification booleans)
      const data = {};
      for (const field of ADMIN_EDITABLE_NOTIFICATION_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(rawData, field) && rawData[field] !== undefined) {
          data[field] = rawData[field];
        }
      }

      // L-2: Sanitize auditNote safely before $set
      const hasRawAuditNote = Object.prototype.hasOwnProperty.call(rawData, 'auditNote');
      if (hasRawAuditNote) {
        data.auditNote = sanitizeAuditNote(rawData.auditNote);
      }

      // M-R3: Unconditional hard URL safety check on remediation inputs
      const hardUnsafeUrlReasons = collectHardUnsafeUrlReasons(data);
      if (hardUnsafeUrlReasons.length > 0) {
        return res.status(400).json({
          success: false,
          error: 'EVIDENCE_UNRESOLVED',
          message: 'Unsafe, malformed, non-HTTPS, credentialed, redirect, or third-party URLs are strictly forbidden.',
          reasons: hardUnsafeUrlReasons
        });
      }

      // M-2 / M-R2 / M-203: Preserve existing non-empty sourceKey across '', null, omitted, block reassignment, and reject unregistered keys
      const sourceKeyGuard = enforceExistingSourceKeyPolicy(existing, rawData, data);
      if (!sourceKeyGuard.ok) {
        return res.status(sourceKeyGuard.status).json(sourceKeyGuard.body);
      }

      // M-203: Enforce sourceKey <-> official URL domain match fail-closed on remediation
      const effectiveRemediateSourceKey = String(data.sourceKey ?? existing.sourceKey ?? '').trim();
      const remediateSourceDomainErrors = collectSourceDomainMismatchReasons(data, effectiveRemediateSourceKey);
      if (remediateSourceDomainErrors.length > 0) {
        return res.status(400).json({
          success: false,
          error: 'EVIDENCE_UNRESOLVED',
          message: `Supplied official URL(s) do not match the registered official domain allowlist for sourceKey '${effectiveRemediateSourceKey}'.`,
          reasons: remediateSourceDomainErrors
        });
      }

      // H-3 / L-R2: Sync legacy generic detailsLink from valid specific HTTPS officialPdfUrl/officialNotificationUrl
      syncLegacyGenericDetailsLinkOnBackend(existing, data);

      // If Admin remediates a quarantined record by explicitly supplying a valid officialPdfUrl for
      // effectiveRemediateSourceKey without re-submitting a stale quarantined officialNotificationUrl,
      // clear that stale mismatched officialNotificationUrl so no mismatched URL persists post-remediation.
      if (
        effectiveRemediateSourceKey &&
        !Object.prototype.hasOwnProperty.call(rawData, 'officialNotificationUrl') &&
        typeof data.officialPdfUrl === 'string' &&
        data.officialPdfUrl.trim() &&
        typeof existing.officialNotificationUrl === 'string' &&
        existing.officialNotificationUrl.trim() &&
        !validateExplicitSourceUrl(existing.officialNotificationUrl.trim(), effectiveRemediateSourceKey, 'notice').valid
      ) {
        data.officialNotificationUrl = '';
      }

      const mergedContent = {
        ...existing,
        ...data,
        id: existing.id,
        ingestionStatus: 'pending_review',
        quarantineReason: ''
      };

      // M-221: Enforce registered sourceKey <-> official URL domain match on the EFFECTIVE merged remediation record
      const mergedRemediateSourceDomainErrors = collectSourceDomainMismatchReasons(mergedContent, effectiveRemediateSourceKey);
      if (mergedRemediateSourceDomainErrors.length > 0) {
        return res.status(400).json({
          success: false,
          error: 'EVIDENCE_UNRESOLVED',
          message: `Effective official URL(s) on this record do not match the registered official domain allowlist for sourceKey '${effectiveRemediateSourceKey}'.`,
          reasons: mergedRemediateSourceDomainErrors
        });
      }

      const reasons = [];
      if (!String(mergedContent.service || '').trim()) {
        reasons.push('MISSING_NOTIFICATION_TITLE');
      }
      if (!String(mergedContent.organization || '').trim()) {
        reasons.push('MISSING_ISSUING_DEPARTMENT');
      }

      // Evaluate official-source evidence, official domain allowlist, and dates fail-closed
      const evidenceEval = evaluateNotificationVerificationFlags(
        {
          ...mergedContent,
          ingestionStatus: 'pending_review',
          quarantineReason: '',
          docVerificationStatus: '',
          hasSourceIntegrityIssue: false,
          needsOfficialSource: false
        },
        {
          allowPromotionEvaluation: true,
          allowVerifiedDocState: false
        }
      );

      for (const r of evidenceEval.reasons || []) {
        if (!reasons.includes(r)) reasons.push(r);
      }

      // L-R2: Apply shared detailsLink policy aligned with frontend validation
      const detailsPolicy = evaluateOfficialNoticeDetailsUrlPolicy(String(mergedContent.detailsLink || '').trim());
      if (!detailsPolicy.valid && detailsPolicy.reason && !reasons.includes(detailsPolicy.reason)) {
        reasons.push(detailsPolicy.reason);
      }

      // M-1: Apply shared direct Apply URL policy aligned with frontend validation
      const applyLinkStr = String(mergedContent.applyLink || '').trim();
      const applyPolicy = !evidenceEval.isResultNotice
        ? evaluateDirectApplyUrlPolicy(applyLinkStr)
        : { valid: true, reason: '' };
      if (!evidenceEval.isResultNotice && !applyPolicy.valid) {
        if (applyPolicy.reason && !reasons.includes(applyPolicy.reason)) {
          reasons.push(applyPolicy.reason);
        }
      }

      if (reasons.length > 0 || !evidenceEval.isVerified) {
        return res.status(400).json({
          success: false,
          error: 'EVIDENCE_UNRESOLVED',
          message: 'Quarantined notification still has unresolved official source, application URL, or date validation issues. Record remains quarantined.',
          reasons
        });
      }

      const now = new Date();
      const contentHash = computeContentHash(mergedContent);
      const identityFingerprint = buildIdentityFingerprint(mergedContent);
      const fingerprint = generateNotificationFingerprint(mergedContent);
      const prevSnap = extractSnapshotValues(existing);
      const newSnap = extractSnapshotValues(mergedContent);
      const auditNote = hasRawAuditNote
        ? data.auditNote
        : sanitizeAuditNote(existing.auditNote);

      const quarantineHistoryEntry = {
        previousQuarantineReason: String(existing.quarantineReason || 'QUARANTINED'),
        previousTrustScore: typeof existing.trustScore === 'number' ? existing.trustScore : null,
        remediatedAt: now,
        remediatedBy: adminActor,
        movedToStatus: 'pending_review',
        auditNote: auditNote || 'Evidence corrected and confirmed by Admin',
        officialNotificationNumber: String(mergedContent.officialNotificationNumber || mergedContent.notificationNo || ''),
        officialPdfUrl: String(mergedContent.officialPdfUrl || ''),
        detailsLink: String(mergedContent.detailsLink || ''),
        applyLink: applyLinkStr
      };

      const revEntry = {
        revisionNo: (existing.revisionCount || 0) + 1,
        revisedAt: now,
        changeType: 'quarantine_remediated_to_pending_review',
        triggerSource: 'admin_panel',
        verifiedDocUrl: String(mergedContent.officialPdfUrl || mergedContent.detailsLink || ''),
        summary: `Quarantined record remediated by Admin (${adminActor}) and moved to pending_review (not published). Prior quarantine reason: ${existing.quarantineReason || 'QUARANTINED'}`,
        changedFields: [...new Set([...Object.keys(data), 'ingestionStatus', 'quarantineReason', 'verifiedBy'])],
        previousValues: prevSnap,
        newValues: newSnap,
        actor: adminActor,
        verifiedBy: adminActor,
        verifiedAt: now,
        auditNote: auditNote || 'Explicit Admin remediation confirmation recorded'
      };

      const rev = Number(existing.revisionCount ?? 0);
      const atomicRemediationFilter = {
        id: existing.id,
        ...(existing.ingestionStatus === 'quarantined'
          ? { ingestionStatus: 'quarantined' }
          : { quarantineReason: existing.quarantineReason }),
        ...(rev === 0
          ? { $or: [{ revisionCount: 0 }, { revisionCount: { $exists: false } }] }
          : { revisionCount: rev })
      };

      const updated = await Notification.findOneAndUpdate(
        atomicRemediationFilter,
        {
          $set: {
            ...data,
            id: existing.id,
            contentHash,
            identityFingerprint,
            fingerprint,
            // STRICT PUBLICATION SAFETY: Remediated quarantine moves ONLY to pending_review (NEVER published)
            ingestionStatus: 'pending_review',
            status: 'under_review',
            quarantineReason: '',
            autoPublished: false,
            manualOverrideLock: true,
            isVerified: false,
            sourceIntegrityVerified: true,
            applicationDatesVerified: Boolean(!evidenceEval.isResultNotice && evidenceEval.applicationDatesVerified),
            hasSourceIntegrityIssue: false,
            needsOfficialSource: false,
            evidenceClassification: evidenceEval.isResultNotice ? 'VERIFIED_OFFICIAL_RESULT' : 'VERIFIED_OFFICIAL_NOTICE',
            verifiedBy: adminActor,
            evidenceVerifiedAt: now,
            auditNote: hasRawAuditNote ? auditNote : sanitizeAuditNote(existing.auditNote),
            updatedAt: now
          },
          $inc: { revisionCount: 1 },
          $push: {
            quarantineHistory: { $each: [quarantineHistoryEntry], $slice: -20 },
            revisionHistory: { $each: [revEntry], $slice: -20 }
          }
        },
        { new: true }
      );

      if (!updated) {
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_REMEDIATION_CONFLICT',
          message: 'Quarantined notification changed concurrently during remediation. Refresh and retry.'
        });
      }

      const obj = updated.toObject ? updated.toObject() : updated;
      const enrichedObj = enrichNotificationWithDateStatus(obj, getKolkataToday());
      res.json({
        success: true,
        message: '✅ Evidence verified and quarantined record moved to Pending Review. Final publication requires explicit Admin approval.',
        notification: enrichedObj
      });
    } catch (err) {
      res.status(500).json({ success: false, error: 'REMEDIATION_ERROR', message: err.message });
    }
  });

  // 10. Approve Pending Notification & Publish to Public Feed (Admin Only — Quarantined & Rejected strictly blocked)
  app.post('/api/notifications/:id/approve', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      const adminActor = resolveAdminActor(auth);
      const existing = await Notification.findOne({ id: req.params.id }).lean();
      if (!existing) {
        return res.status(404).json({ success: false, error: 'NOT_FOUND', message: 'Notification not found' });
      }

      if (existing.ingestionStatus === 'quarantined' || String(existing.quarantineReason || '').trim()) {
        return res.status(400).json({
          success: false,
          error: 'QUARANTINED_RECORD_CANNOT_BE_VERIFIED',
          message: 'Quarantined notifications cannot be verified or published by blind approval. Remediate evidence to pending_review first.'
        });
      }

      if (existing.ingestionStatus === 'rejected') {
        return res.status(400).json({
          success: false,
          error: 'REJECTED_RECORD_CANNOT_BE_APPROVED',
          message: 'Rejected notifications cannot be approved directly.'
        });
      }

      const verification = evaluateNotificationVerificationFlags(
        { ...existing, ingestionStatus: 'published' },
        { allowPromotionEvaluation: true, allowVerifiedDocState: true }
      );
      const approveDetailsPolicy = evaluateOfficialNoticeDetailsUrlPolicy(String(existing.detailsLink || '').trim());
      const hasInvalidDetailsOnApprove = Boolean(!approveDetailsPolicy.valid);
      const existingApplyUrl = String(existing.applyLink || '').trim();
      const approveApplyPolicy = !verification.isResultNotice
        ? evaluateDirectApplyUrlPolicy(existingApplyUrl)
        : { valid: true, reason: '' };
      const hasInvalidApplyOnApprove = Boolean(!verification.isResultNotice && !approveApplyPolicy.valid);
      const approveReasons = [...(verification.reasons || [])];
      if (hasInvalidDetailsOnApprove && approveDetailsPolicy.reason && !approveReasons.includes(approveDetailsPolicy.reason)) {
        approveReasons.push(approveDetailsPolicy.reason);
      }
      if (hasInvalidApplyOnApprove && approveApplyPolicy.reason && !approveReasons.includes(approveApplyPolicy.reason)) {
        approveReasons.push(approveApplyPolicy.reason);
      }
      const sourceIntegrityVerified = Boolean(
        verification.sourceIntegrityVerified &&
        !hasInvalidDetailsOnApprove &&
        !hasInvalidApplyOnApprove
      );
      const applicationDatesVerified = Boolean(sourceIntegrityVerified && verification.applicationDatesVerified);
      const canVerifyOnApprove = verification.isResultNotice
        ? Boolean(sourceIntegrityVerified)
        : Boolean(sourceIntegrityVerified && applicationDatesVerified);
      const resolvedStatus = canVerifyOnApprove
        ? (existing.status === 'under_review' ? 'active' : (existing.status || 'active'))
        : (existing.status === 'closed' || existing.status === 'expired' ? existing.status : 'under_review');
      const resolvedClassification = canVerifyOnApprove
        ? (verification.isResultNotice ? 'VERIFIED_OFFICIAL_RESULT' : 'VERIFIED_OFFICIAL_NOTICE')
        : (existing.evidenceClassification && !['VERIFIED_OFFICIAL_NOTICE', 'VERIFIED_OFFICIAL_RESULT'].includes(existing.evidenceClassification)
          ? existing.evidenceClassification
          : 'NEEDS_OFFICIAL_SOURCE');

      const now = new Date();
      const prevSnap = extractSnapshotValues(existing);
      const revEntry = {
        revisionNo: (existing.revisionCount || 0) + 1,
        revisedAt: now,
        changeType: 'manual_approve',
        triggerSource: 'admin_panel',
        verifiedDocUrl: String(existing.officialPdfUrl || existing.detailsLink || ''),
        summary: canVerifyOnApprove
          ? `Approved and verified from ${existing.ingestionStatus || 'pending_review'} by Admin (${adminActor})`
          : `Manually published as unverified/review-only from ${existing.ingestionStatus || 'pending_review'} by Admin (${adminActor}) (${approveReasons.join(', ') || 'INSUFFICIENT_EVIDENCE'})`,
        changedFields: [
          'ingestionStatus',
          'isVerified',
          'sourceIntegrityVerified',
          'applicationDatesVerified',
          'verifiedBy',
          'status'
        ],
        previousValues: prevSnap,
        newValues: prevSnap,
        actor: adminActor,
        verifiedBy: canVerifyOnApprove ? adminActor : '',
        verifiedAt: canVerifyOnApprove ? now : null
      };

      const atomicApproveFilter = {
        id: req.params.id,
        ...buildAtomicStateGuards(existing)
      };

      const notif = await Notification.findOneAndUpdate(
        atomicApproveFilter,
        {
          $set: {
            ingestionStatus: 'published',
            status: resolvedStatus,
            isVerified: canVerifyOnApprove,
            sourceIntegrityVerified,
            applicationDatesVerified,
            hasSourceIntegrityIssue: !sourceIntegrityVerified,
            needsOfficialSource: !verification.hasOfficialEvidence,
            evidenceClassification: resolvedClassification,
            evidenceVerifiedAt: canVerifyOnApprove ? now : null,
            verifiedBy: canVerifyOnApprove ? adminActor : '',
            autoPublished: false,
            quarantineReason: '',
            manualOverrideLock: true,
            updatedAt: now
          },
          $inc: { revisionCount: 1 },
          $push: { revisionHistory: { $each: [revEntry], $slice: -20 } }
        },
        { new: true }
      );

      if (!notif) {
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_APPROVAL_CONFLICT',
          message: 'Notification state or evidence changed concurrently during approval. Refresh and retry.'
        });
      }

      const obj = notif.toObject ? notif.toObject() : notif;
      res.json({
        success: true,
        message: '✅ Notification approved and published to live /notifications page!',
        notification: enrichNotificationWithDateStatus(obj, getKolkataToday())
      });
    } catch (err) {
      res.status(500).json({ success: false, error: 'INTERNAL_ERROR' });
    }
  });

  // 11. Reject Candidate with Soft-Tombstone Memory (Admin Only — preserves existing rejection & quarantine history)
  // Prevents rejected notices with unchanged contentHash from being re-ingested every run.
  app.post('/api/notifications/:id/reject', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      const adminActor = resolveAdminActor(auth);

      if (req.query?.purge === 'true') {
        await Notification.deleteMany({ id: req.params.id });
        return res.json({
          success: true,
          purged: true,
          message: `Notification ${req.params.id} permanently purged.`
        });
      }

      const existing = await Notification.findOne({ id: req.params.id }).lean();
      if (!existing) {
        return res.status(404).json({ success: false, error: 'NOT_FOUND', message: 'Notification not found' });
      }

      // M-202: Server-side idempotency guard — duplicate reject calls never duplicate revisionHistory or quarantineHistory
      if (existing.ingestionStatus === 'rejected') {
        return res.json({
          success: true,
          alreadyRejected: true,
          message: `Notification ${req.params.id} is already rejected.`
        });
      }

      const now = new Date();
      const rejectedHash = existing.contentHash || computeContentHash(existing);
      // L-R1: Normalize reject reason via sanitizeAuditNote() (string-only, trimmed, 300-char cap, safe default)
      const reason = sanitizeAuditNote(req.body?.reason) || 'Rejected by Admin review';
      const prevSnap = extractSnapshotValues(existing);
      const rejectRevEntry = {
        revisionNo: (existing.revisionCount || 0) + 1,
        revisedAt: now,
        changeType: 'manual_reject',
        triggerSource: 'admin_panel',
        verifiedDocUrl: String(existing.detailsLink || ''),
        summary: `Rejected from ${existing.ingestionStatus || 'pending_review'} by Admin (${adminActor}): ${reason}`,
        changedFields: ['ingestionStatus', 'status', 'rejectedReason', 'rejectedAt'],
        previousValues: prevSnap,
        newValues: prevSnap,
        actor: adminActor
      };

      const pushOps = {
        revisionHistory: { $each: [rejectRevEntry], $slice: -20 }
      };
      if (existing.ingestionStatus === 'quarantined' || String(existing.quarantineReason || '').trim()) {
        pushOps.quarantineHistory = {
          $each: [{
            previousQuarantineReason: String(existing.quarantineReason || 'QUARANTINED'),
            remediatedAt: now,
            remediatedBy: adminActor,
            movedToStatus: 'rejected',
            auditNote: reason
          }],
          $slice: -20
        };
      }

      const rev = Number(existing.revisionCount ?? 0);
      const atomicRejectFilter = {
        id: req.params.id,
        ingestionStatus: { $ne: 'rejected' },
        ...(rev === 0
          ? { $or: [{ revisionCount: 0 }, { revisionCount: { $exists: false } }] }
          : { revisionCount: rev })
      };

      const updatedRejected = await Notification.findOneAndUpdate(
        atomicRejectFilter,
        {
          $set: {
            ingestionStatus: 'rejected',
            isVerified: false,
            autoPublished: false,
            status: 'inactive',
            rejectedAt: now,
            rejectedReason: reason,
            rejectedContentHash: rejectedHash,
            updatedAt: now
          },
          $inc: { revisionCount: 1 },
          $push: pushOps
        },
        { new: true }
      );

      if (!updatedRejected) {
        const latest = await Notification.findOne({ id: req.params.id }).lean();
        if (latest?.ingestionStatus === 'rejected') {
          return res.json({
            success: true,
            alreadyRejected: true,
            message: `Notification ${req.params.id} is already rejected.`
          });
        }
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_REJECTION_CONFLICT',
          message: 'Notification changed concurrently during rejection. Refresh and retry.'
        });
      }

      res.json({
        success: true,
        message: `Notification ${req.params.id} rejected and stored in rejection memory.`
      });
    } catch (err) {
      res.status(500).json({ success: false, error: 'INTERNAL_ERROR' });
    }
  });

  // 12. Ingestion Diagnostics & Persistent Source-Health Endpoint (SECURED: Admin OR Ingestion Secret)
  app.get('/api/notifications/ingestion-status', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      const isSecretValid = verifyIngestionSecretHeader(req, env);
      if (!auth.isAdmin && !isSecretValid) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Admin authorization or valid X-Ingestion-Secret header is required.'
        });
      }

      // L-204: Never return HTTP 200 with false zero counts when database is unavailable
      if (!isDbReady()) {
        return res.status(503).json({
          success: false,
          status: 'error',
          error: 'DATABASE_UNAVAILABLE',
          code: 'DATABASE_UNAVAILABLE',
          message: 'Database is currently unavailable. Ingestion telemetry counts cannot be retrieved.'
        });
      }

      const memoryStatus = getIngestionStatus();
      let publishedCount = 0;
      let verifiedPublishedCount = 0;
      let reviewNeededPublishedCount = 0;
      let closedPublishedCount = 0;
      let publishedDiagnostics = {
        actionablePublishedCount: 0,
        excludedLegacyCount: 0,
        legacyRejectedInPublished: 0,
        legacyQuarantinedInPublished: 0
      };
      let pendingCount = 0;
      let quarantinedCount = 0;
      let rejectedCount = 0;
      let totalCount = 0;
      let persistentSourceHealth = [];
      let latestRuns = [];
      let activeJob = null;
      let lockState = null;

      try {
        const publishedFilter = {
          $or: [
            { ingestionStatus: 'published' },
            { ingestionStatus: { $exists: false } },
            { ingestionStatus: null },
            { ingestionStatus: '' }
          ]
        };
        const countPromises = [
          Notification.countDocuments(publishedFilter),
          Notification.countDocuments({ ingestionStatus: 'pending_review' }),
          Notification.countDocuments({ ingestionStatus: 'quarantined' }),
          Notification.countDocuments({ ingestionStatus: 'rejected' }),
          Notification.countDocuments({})
        ];

        const [pub, pend, quar, rej, tot] = await Promise.all(countPromises);
        publishedCount = pub;
        pendingCount = pend;
        quarantinedCount = quar;
        rejectedCount = rej;
        totalCount = tot;

        // H-1 / M-R1 / L-204: Compute deduplicated published verification breakdown using the shared classifier (never swallow DB failures into zero counts)
        if (typeof Notification.find === 'function') {
          const pubDocs = await Notification.find(publishedFilter).maxTimeMS(4000).lean();
          const breakdown = classifyPublishedBreakdown(pubDocs || [], getKolkataToday());
          publishedCount = breakdown.totalPublished;
          verifiedPublishedCount = breakdown.verified;
          reviewNeededPublishedCount = breakdown.reviewNeeded;
          closedPublishedCount = breakdown.closed;
          publishedDiagnostics = breakdown.diagnostics;
        }
      } catch (_dbQueryErr) {
        return res.status(503).json({
          success: false,
          status: 'error',
          error: 'DATABASE_READ_FAILED',
          code: 'DATABASE_READ_FAILED',
          message: 'Failed to query ingestion telemetry from database.'
        });
      }

      if (IngestionSourceHealth) {
        persistentSourceHealth = await IngestionSourceHealth.find({}, {
          _id: 0,
          sourceKey: 1,
          sourceName: 1,
          category: 1,
          lastAttemptAt: 1,
          lastSuccessAt: 1,
          lastFailureAt: 1,
          lastStatus: 1,
          lastDurationMs: 1,
          lastItemsExtracted: 1,
          lastInserted: 1,
          lastUpdated: 1,
          lastQuarantined: 1,
          consecutiveFailures: 1,
          totalRuns: 1,
          totalSuccesses: 1,
          totalFailures: 1
        }).sort({ sourceKey: 1 }).lean();
      }

      if (IngestionRunLog) {
        latestRuns = await IngestionRunLog.find({}, { _id: 0, errors: 0 })
          .sort({ startedAt: -1 })
          .limit(10)
          .lean();
      }

      if (IngestionJob) {
        activeJob = await IngestionJob.findOne(
          { status: { $in: ['running', 'pending'] } },
          { _id: 0, jobId: 1, status: 1, triggerType: 1, attemptCount: 1, startedAt: 1, heartbeatAt: 1, summary: 1, currentSourceKey: 1 }
        ).sort({ createdAt: -1 }).lean();
      }

      if (IngestionLock) {
        const lockDoc = await IngestionLock.findOne({}, { _id: 0, lockKey: 1, fencingToken: 1, ownerRunId: 1, heartbeatAt: 1, leaseExpiresAt: 1 }).lean();
        if (lockDoc) {
          lockState = {
            lockKey: lockDoc.lockKey,
            fencingToken: lockDoc.fencingToken,
            locked: Boolean(lockDoc.ownerRunId && lockDoc.leaseExpiresAt && new Date(lockDoc.leaseExpiresAt) > new Date()),
            heartbeatAt: lockDoc.heartbeatAt,
            leaseExpiresAt: lockDoc.leaseExpiresAt
          };
        }
      }

      res.json({
        status: 'ok',
        safetyFlags: {
          autoPublishEnabled: String(env.AUTO_PUBLISH_ENABLED || '').trim().toLowerCase() === 'true',
          autoPublishResults: String(env.AUTO_PUBLISH_RESULTS || '').trim().toLowerCase() === 'true'
        },
        diagnostics: memoryStatus,
        lockState,
        activeJob,
        sourceHealth: persistentSourceHealth,
        recentRuns: latestRuns,
        counts: {
          published: publishedCount,
          verified: verifiedPublishedCount,
          reviewNeeded: reviewNeededPublishedCount,
          closed: closedPublishedCount,
          pending: pendingCount,
          quarantined: quarantinedCount,
          rejected: rejectedCount,
          total: totalCount
        },
        publishedDiagnostics
      });
    } catch (err) {
      res.status(500).json({ success: false, error: 'STATUS_ERROR' });
    }
  });

  // 12. 10-Day Expired Exam Cleanup Status Endpoint (Strictly Read-Only Telemetry)
  app.get('/api/notifications/cleanup-status', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      const isSecretValid = verifyIngestionSecretHeader(req, env);
      if (!auth.isAdmin && !isSecretValid) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Admin authorization or valid X-Ingestion-Secret header is required.'
        });
      }

      const purgeEnabled = String(env.ENABLE_EXPIRED_EXAM_PURGE || '').trim().toLowerCase() === 'true';
      let scheduleState = null;

      if (CleanupScheduleModel && isDbReady()) {
        scheduleState = await CleanupScheduleModel.findOne({ taskKey: 'expired_exam_cleanup' }).lean();
      }

      const activeDbName = (CleanupScheduleModel?.db?.name) || 'unknown';
      let appEnv = 'development';
      try {
        appEnv = resolveAppEnvironment(env);
      } catch (_) {
        appEnv = 'misconfigured';
      }
      const schedulerGate = isCleanupSchedulerAllowedInEnvironment({
        env,
        activeDbName
      });

      res.json({
        success: true,
        purgeEnabled,
        mode: purgeEnabled ? 'live_deletion' : 'dry_run',
        scheduleIntervalDays: 10,
        scheduleTargetIst: '02:00:00 AM IST',
        database: {
          name: activeDbName,
          isIsolated: activeDbName === 'akesevai_staging' || activeDbName === 'akesevai_dev' || activeDbName === 'akesevai'
        },
        schedulerGate: {
          allowed: schedulerGate.allowed,
          appEnv: schedulerGate.appEnv,
          reason: schedulerGate.reason || 'ALLOWED'
        },
        scheduleState: scheduleState || {
          taskKey: 'expired_exam_cleanup',
          status: 'not_initialized'
        }
      });
    } catch (err) {
      res.status(500).json({ success: false, error: 'CLEANUP_STATUS_ERROR', message: err.message });
    }
  });
}
