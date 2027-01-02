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
  parseDateDetailed,
  NOTIFICATION_LIFECYCLE_STATUS,
  RECRUITMENT_AUDIT_STATUS,
  VALID_LIFECYCLE_STATUS_SET,
  auditNotificationsLifecycle
} from '../../src/utils/notificationDateHelper.js';
import {
  OFFICIAL_EXAM_SOURCES,
  TN_38_DISTRICT_SOURCES,
  ALL_INGESTION_SOURCES,
  INGESTION_CONFIG,
  resolveSchedulerIntervalHours,
  findRegisteredSourceByKey,
  getRegisteredIngestionSources
} from './sourcesConfig.js';
import {
  generateNotificationFingerprint,
  buildIdentityFingerprint,
  computeContentHash
} from './deduplicationHelper.js';
import {
  extractSnapshotValues,
  buildNonDestructiveMerge
} from './corrigendumHelper.js';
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
  recomputeJobSummary,
  getResultMonitoringTargets
} from './ingestionManager.js';
import {
  isCleanupSchedulerAllowedInEnvironment,
  resolveAppEnvironment
} from '../db/databaseIsolation.js';
import { findExpiredExamCandidates } from '../cleanup/expiredExamCleanupHelper.js';
import { buildRecruitmentCoverageReport, buildRuntimeSourceCoverageSummary } from './recruitmentCoverageReport.js';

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

  const noticeFields = ['detailsLink', 'officialPdfUrl', 'officialNotificationUrl', 'sourceUrl', 'resultUrl', 'verifiedResultLink', 'admitCardUrl', 'answerKeyUrl'];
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
    sourceUrl: 'SOURCE_URL',
    resultUrl: 'RESULT_URL',
    verifiedResultLink: 'RESULT_URL',
    admitCardUrl: 'ADMIT_CARD_URL',
    answerKeyUrl: 'ANSWER_KEY_URL'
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

function resolveValidatedSourceKey(sourceKey, { includeDistricts = false, allowDisabledDistrictPreview = false } = {}) {
  const pool = getRegisteredIngestionSources({ includeDistricts });
  if (sourceKey === undefined) {
    return { valid: true, normalized: '', sources: pool.filter((s) => s.enabled) };
  }
  const normalized = String(sourceKey).trim();
  const matchedSingle = normalized ? findRegisteredSourceByKey(normalized) : null;
  const isPreviewableDisabledDistrict =
    allowDisabledDistrictPreview &&
    includeDistricts &&
    matchedSingle?.enabled === false &&
    Boolean(matchedSingle?.districtId) &&
    matchedSingle?.requiresManualReview === true;
  const matched = matchedSingle && (matchedSingle.enabled !== false || isPreviewableDisabledDistrict) ? [matchedSingle] : [];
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
        validSourceKeys: ALL_INGESTION_SOURCES.filter((s) => s.enabled !== false).map((s) => s.key)
      }
    };
  }
  return { valid: true, normalized, sources: matched };
}

function resolveDisabledDistrictPreviewRequest(req, { dryRunCheck, includeDistricts, sourceKey }) {
  const requested = String(getRequestParam(req, 'previewDisabledSources') || '').trim().toLowerCase() === 'true';
  if (!requested) return { valid: true, enabled: false };
  const source = sourceKey ? findRegisteredSourceByKey(String(sourceKey).trim()) : null;
  const allowed =
    dryRunCheck?.valid === true &&
    dryRunCheck.value === true &&
    includeDistricts === true &&
    Boolean(sourceKey) &&
    source?.enabled === false &&
    Boolean(source?.districtId) &&
    source?.requiresManualReview === true;
  if (!allowed) {
    return {
      valid: false,
      status: 400,
      body: {
        success: false,
        error: 'INVALID_DISABLED_SOURCE_PREVIEW',
        message: 'previewDisabledSources=true requires dryRun=true, includeDistricts=true, and exactly one registered disabled district source.'
      }
    };
  }
  return { valid: true, enabled: true };
}

function buildEnforcedNoAutoPublishEnv(env = {}) {
  return {
    ...(env || {}),
    AUTO_PUBLISH_ENABLED: 'false',
    AUTO_PUBLISH_RESULTS: 'false'
  };
}

/**
 * M-227-1: Strict allowlist for corrigendum parent notifications.
 * Only an active published (or legacy un-flagged null/empty ingestionStatus) notification
 * without any active quarantineReason is eligible for corrigendum merge.
 * Rejects archived, pending_review, update_review_pending, merging_corrigendum,
 * merged_corrigendum, rejected, quarantined, or any other non-published state.
 */
function isPublishedCorrigendumParent(parentDoc = null) {
  if (!parentDoc || typeof parentDoc !== 'object') return false;
  if (String(parentDoc.quarantineReason || '').trim()) return false;
  const status = parentDoc.ingestionStatus;
  return status === 'published' || status === undefined || status === null || status === '';
}

function isEligibleForCorrigendumMergeParent(parentDoc = null) {
  if (!isPublishedCorrigendumParent(parentDoc)) return false;
  const recStatus = String(parentDoc.status || '').trim().toLowerCase();
  if (recStatus === 'archived' || recStatus === 'cancelled') return false;
  if (String(parentDoc.lifecycleStatus || '').trim().toUpperCase() === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED) {
    return false;
  }
  return true;
}

/**
 * M-227-2: Checks whether a `merging_corrigendum` claim has exceeded its lease timeout
 * (indicating a crash or interrupted approval between claim and finalization).
 */
function isStaleMergingClaim(doc, nowMs = Date.now(), staleMs = 60 * 1000) {
  if (!doc || doc.ingestionStatus !== 'merging_corrigendum') return false;
  const claimRaw = doc.mergingClaimedAt || doc.updatedAt;
  if (!claimRaw) return true;
  const claimMs = new Date(claimRaw).getTime();
  if (!Number.isFinite(claimMs)) return true;
  return (nowMs - claimMs) >= staleMs;
}

function buildStaleMergingCutoffFilter(staleCutoff) {
  return {
    $or: [
      { mergingClaimedAt: { $ne: null, $lte: staleCutoff } },
      { mergingClaimedAt: null, updatedAt: { $ne: null, $lte: staleCutoff } },
      { mergingClaimedAt: { $exists: false }, updatedAt: { $ne: null, $lte: staleCutoff } },
      { mergingClaimedAt: null, updatedAt: null },
      { mergingClaimedAt: null, updatedAt: { $exists: false } },
      { mergingClaimedAt: { $exists: false }, updatedAt: null },
      { mergingClaimedAt: { $exists: false }, updatedAt: { $exists: false } }
    ]
  };
}

/**
 * L-229-1 / M-227-2: Shared pending-queue filter used consistently across
 * GET /api/notifications/pending, GET /api/notifications/ingestion-status,
 * POST /api/notifications/sync-all, and POST /api/notifications/sync-banking.
 */
function buildPendingQueueFilter(staleCutoff) {
  return {
    $or: [
      { ingestionStatus: { $in: ['pending_review', 'update_review_pending'] } },
      {
        ingestionStatus: 'merging_corrigendum',
        corrigendumResolved: { $ne: true },
        ...buildStaleMergingCutoffFilter(staleCutoff)
      }
    ]
  };
}

/**
 * M-227-2: Verifies whether a parent notification's revisionHistory already records
 * an approved merge for the given corrigendum proposalId (enabling idempotent recovery
 * with zero duplicate revision entries and zero lost updates).
 */
function parentAlreadyAppliedCorrigendumProposal(parentDoc, proposalId) {
  const targetId = String(proposalId || '').trim();
  if (!targetId || !parentDoc || !Array.isArray(parentDoc.revisionHistory)) return false;
  return parentDoc.revisionHistory.some(
    (entry) =>
      entry &&
      entry.changeType === 'admin_corrigendum_approved' &&
      String(entry.proposalId || '').trim() === targetId
  );
}

/**
 * Validates that a pending notification or merged corrigendum parent contains no hard-unsafe URLs,
 * no cross-domain mismatches against its registered sourceKey, no invalid/contradictory dates
 * (including examDate before openingDate or applicable closingDate), and at least one verified
 * specific official notice/PDF URL (blocking generic-homepage-only blind approval).
 */
function validateRecordForAdminApproval(record = {}, effectiveSourceKey = '') {
  const hardUnsafeReasons = collectHardUnsafeUrlReasons(record);
  if (hardUnsafeReasons.length > 0) {
    return {
      ok: false,
      status: 400,
      error: 'APPROVAL_BLOCKED_UNSAFE_URL',
      message: 'Approval rejected: notification contains unsafe, non-HTTPS, malformed, internal, or untrusted URL(s). Edit and verify official links first.',
      reasons: hardUnsafeReasons
    };
  }

  const cleanKey = String(effectiveSourceKey || record?.sourceKey || '').trim();
  if (cleanKey) {
    const domainMismatchReasons = collectSourceDomainMismatchReasons(record, cleanKey);
    if (domainMismatchReasons.length > 0) {
      return {
        ok: false,
        status: 400,
        error: 'APPROVAL_BLOCKED_SOURCE_DOMAIN_MISMATCH',
        message: `Approval rejected: official URL(s) do not match the registered allowlist for sourceKey '${cleanKey}'.`,
        reasons: domainMismatchReasons
      };
    }
  }

  // M-227-3: Block blind approval when only a generic official homepage/listing exists without verified specific notice/PDF evidence
  const officialNoticeCandidates = [
    String(record?.officialPdfUrl || '').trim(),
    String(record?.officialNotificationUrl || '').trim(),
    String(record?.detailsLink || '').trim()
  ].filter(Boolean);
  const hasSpecificOfficialNoticeOrPdf = officialNoticeCandidates.some((candidateUrl) => {
    const policy = evaluateOfficialNoticeDetailsUrlPolicy(candidateUrl);
    return policy.valid && !isGenericListingOrDirectoryUrl(candidateUrl);
  });
  const rawSourceUrl = String(record?.sourceUrl || '').trim();
  const sourceUrlIsGenericOnly = Boolean(
    rawSourceUrl &&
    (!evaluateOfficialNoticeDetailsUrlPolicy(rawSourceUrl).valid || isGenericListingOrDirectoryUrl(rawSourceUrl))
  );
  if (!hasSpecificOfficialNoticeOrPdf) {
    const genericReasons = [];
    for (const candidateUrl of officialNoticeCandidates) {
      const policy = evaluateOfficialNoticeDetailsUrlPolicy(candidateUrl);
      if (!policy.valid && policy.reason && !genericReasons.includes(policy.reason)) {
        genericReasons.push(policy.reason);
      } else if (isGenericListingOrDirectoryUrl(candidateUrl) && !genericReasons.includes('DETAILS_LINK:GENERIC_LISTING_PAGE')) {
        genericReasons.push('DETAILS_LINK:GENERIC_LISTING_PAGE');
      }
    }
    if (officialNoticeCandidates.length === 0 && sourceUrlIsGenericOnly) {
      const srcPolicy = evaluateOfficialNoticeDetailsUrlPolicy(rawSourceUrl);
      genericReasons.push(srcPolicy.reason || 'DETAILS_LINK:GENERIC_ROOT_HOMEPAGE');
    }
    if (!genericReasons.includes('MISSING_VERIFIED_OFFICIAL_NOTICE_OR_PDF')) {
      genericReasons.push('MISSING_VERIFIED_OFFICIAL_NOTICE_OR_PDF');
    }
    return {
      ok: false,
      status: 400,
      error: 'APPROVAL_BLOCKED_GENERIC_SOURCE_ONLY',
      message: officialNoticeCandidates.length > 0 || sourceUrlIsGenericOnly
        ? 'Approval rejected: notification only references a generic official homepage or listing without a verified specific official notice or PDF URL.'
        : 'Approval rejected: missing verified official notice or PDF URL evidence. Attach specific official notice/PDF evidence before approval.',
      reasons: genericReasons
    };
  }

  // M-227-3, Step 2.142 & L-2143-1: Strict calendar & chronological validation (IST)
  // Covers openingDate, closingDate/extendedClosingDate, admitCardDate, examDate, answerKeyDate, and resultDate.
  const todayIst = getKolkataToday();
  const dateReasons = [];
  const openParsed = parseDateDetailed(record?.openingDate || '');
  const closeParsed = parseDateDetailed(record?.extendedClosingDate || record?.revisedClosingDate || record?.closingDate || '');
  const admitParsed = parseDateDetailed(record?.admitCardDate || '');
  const examParsed = parseDateDetailed(record?.examDate || '');
  const answerKeyRaw = String(record?.answerKeyDate || '').trim();
  const answerKeyParsed = parseDateDetailed(answerKeyRaw);
  const resultParsed = parseDateDetailed(record?.resultDate || record?.resultPublishedAt || '');
  const normalizedNoticeType = String(record?.noticeType || '').trim().toLowerCase();
  const isPostExamNotice = ['result', 'result_key', 'answer_key', 'cut_off'].includes(normalizedNoticeType);
  if (openParsed.kind === 'invalid_calendar') dateReasons.push('OPENING_DATE:INVALID_CALENDAR_DATE');
  if (closeParsed.kind === 'invalid_calendar') dateReasons.push('CLOSING_DATE:INVALID_CALENDAR_DATE');
  if (admitParsed.kind === 'invalid_calendar') dateReasons.push('ADMIT_CARD_DATE:INVALID_CALENDAR_DATE');
  if (examParsed.kind === 'invalid_calendar') dateReasons.push('EXAM_DATE:INVALID_CALENDAR_DATE');
  if (answerKeyRaw && (answerKeyParsed.kind === 'invalid_calendar' || (!answerKeyParsed.valid && answerKeyParsed.kind !== 'not_announced'))) {
    dateReasons.push('ANSWER_KEY_DATE:INVALID_CALENDAR_DATE');
  }
  if (resultParsed.kind === 'invalid_calendar') dateReasons.push('RESULT_DATE:INVALID_CALENDAR_DATE');
  if (openParsed.valid && closeParsed.valid && closeParsed.components.epochDays < openParsed.components.epochDays) {
    dateReasons.push('DATE_CONFLICT:CLOSING_BEFORE_OPENING');
  }
  if (admitParsed.valid && openParsed.valid && admitParsed.components.epochDays < openParsed.components.epochDays) {
    dateReasons.push('DATE_CONFLICT:ADMIT_CARD_BEFORE_OPENING');
  }
  if (admitParsed.valid && examParsed.valid && admitParsed.components.epochDays > examParsed.components.epochDays) {
    dateReasons.push('DATE_CONFLICT:ADMIT_CARD_AFTER_EXAM');
  }
  if (examParsed.valid && openParsed.valid && examParsed.components.epochDays < openParsed.components.epochDays) {
    dateReasons.push('DATE_CONFLICT:EXAM_BEFORE_OPENING');
  }
  if (!isPostExamNotice && examParsed.valid && closeParsed.valid && examParsed.components.epochDays < closeParsed.components.epochDays) {
    dateReasons.push('DATE_CONFLICT:EXAM_BEFORE_CLOSING');
  }
  if (answerKeyParsed.valid) {
    if (answerKeyParsed.components.epochDays > todayIst.epochDays) {
      dateReasons.push('DATE_CONFLICT:FUTURE_ANSWER_KEY_DATE');
    }
    if (examParsed.valid && answerKeyParsed.components.epochDays < examParsed.components.epochDays) {
      dateReasons.push('DATE_CONFLICT:ANSWER_KEY_BEFORE_EXAM');
    }
    if (openParsed.valid && answerKeyParsed.components.epochDays < openParsed.components.epochDays) {
      dateReasons.push('DATE_CONFLICT:ANSWER_KEY_BEFORE_OPENING');
    }
  }
  if (resultParsed.valid) {
    if (resultParsed.components.epochDays > todayIst.epochDays) {
      dateReasons.push('DATE_CONFLICT:FUTURE_RESULT_DATE');
    }
    if (examParsed.valid && resultParsed.components.epochDays < examParsed.components.epochDays) {
      dateReasons.push('DATE_CONFLICT:RESULT_BEFORE_EXAM');
    }
    if (openParsed.valid && resultParsed.components.epochDays < openParsed.components.epochDays) {
      dateReasons.push('DATE_CONFLICT:RESULT_BEFORE_OPENING');
    }
  }
  if (dateReasons.length > 0) {
    return {
      ok: false,
      status: 400,
      error: 'APPROVAL_BLOCKED_INVALID_DATES',
      message: 'Approval rejected: notification contains invalid or contradictory application/admit-card/exam/answer-key/result dates. Correct dates first.',
      reasons: dateReasons
    };
  }

  // M-2145-2: Verified HTTPS non-generic result / answer-key URL validation & append-only resultHistory helpers
  const validateVerifiedHttpsResultUrl = (rawUrl) => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return { valid: false, url: '', reason: 'RESULT_URL:MISSING_URL' };
    if (!/^https:\/\//i.test(trimmed)) return { valid: false, url: '', reason: 'RESULT_URL:NON_HTTPS_URL' };
    const policy = evaluateOfficialNoticeDetailsUrlPolicy(trimmed);
    if (!policy.valid || isGenericListingOrDirectoryUrl(trimmed)) {
      return { valid: false, url: '', reason: policy.reason || 'RESULT_URL:GENERIC_OR_MISSING' };
    }
    return { valid: true, url: trimmed, reason: '' };
  };

  // Step 2.142 & M-2143-3 & M-2145-2: Verified Result & Answer-Key Publication Gate
  // Never invent or approve RESULT_PUBLISHED / result_key without a verified specific HTTPS official result URL.
  const rawNoticeTypeLower = String(record?.noticeType || '').trim().toLowerCase();
  const rawUpdateCategoryLower = String(record?.updateCategory || '').trim().toLowerCase();
  const rawLifecycleUpper = String(record?.lifecycleStatus || '').trim().toUpperCase();
  const candidateResUrl = String(record?.resultUrl || record?.verifiedResultLink || '').trim();
  const candidateAkUrl = String(record?.answerKeyUrl || '').trim();

  if (candidateAkUrl) {
    const akCheck = validateVerifiedHttpsResultUrl(candidateAkUrl);
    if (!akCheck.valid) {
      return {
        ok: false,
        status: 400,
        error: 'APPROVAL_BLOCKED_UNVERIFIED_RESULT',
        message: 'Approval rejected: official answer key URL must be a verified specific HTTPS official URL.',
        reasons: [akCheck.reason.replace(/^RESULT_URL:/, 'ANSWER_KEY_URL:')]
      };
    }
  }

  const isAnswerKeyOnlyNotice = Boolean(
    (rawUpdateCategoryLower === 'answer_key' || Boolean(candidateAkUrl)) &&
    !candidateResUrl &&
    rawLifecycleUpper !== NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED &&
    record?.resultPublished !== true
  );
  const requestedResultPublished = Boolean(
    rawLifecycleUpper === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED ||
    record?.resultPublished === true ||
    rawUpdateCategoryLower === 'result_announcement' ||
    (rawNoticeTypeLower === 'result_key' && !isAnswerKeyOnlyNotice)
  );
  if (requestedResultPublished || Boolean(candidateResUrl)) {
    const resCheck = validateVerifiedHttpsResultUrl(candidateResUrl);
    if (!resCheck.valid) {
      return {
        ok: false,
        status: 400,
        error: 'APPROVAL_BLOCKED_UNVERIFIED_RESULT',
        message: 'Approval rejected: official result cannot be published without a verified specific HTTPS official result URL. Retain EXAM_COMPLETED_RESULT_AWAITED until verified.',
        reasons: [resCheck.reason]
      };
    }
  }

  return { ok: true, reasons: [] };
}

function validateVerifiedHttpsOfficialResultUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { valid: false, url: '', reason: 'RESULT_URL:MISSING_URL' };
  if (!/^https:\/\//i.test(trimmed)) return { valid: false, url: '', reason: 'RESULT_URL:NON_HTTPS_URL' };
  const policy = evaluateOfficialNoticeDetailsUrlPolicy(trimmed);
  if (!policy.valid || isGenericListingOrDirectoryUrl(trimmed)) {
    return { valid: false, url: '', reason: policy.reason || 'RESULT_URL:GENERIC_OR_MISSING' };
  }
  return { valid: true, url: trimmed, reason: '' };
}

function normalizeResultHistoryUrlForDedupe(rawUrl) {
  return String(rawUrl || '').split('#')[0].trim().toLowerCase();
}

function hasDuplicateResultHistoryEntry(existingHistory = [], nextEntry = {}) {
  if (!Array.isArray(existingHistory) || existingHistory.length === 0) return false;
  const targetType = String(nextEntry?.type || '').trim().toLowerCase();
  const targetUrl = normalizeResultHistoryUrlForDedupe(nextEntry?.url);
  const targetDate = String(nextEntry?.date || '').trim();
  const targetProposalId = String(nextEntry?.proposalId || '').trim();
  return existingHistory.some((h) => {
    if (!h || typeof h !== 'object') return false;
    const hType = String(h.type || '').trim().toLowerCase();
    if (hType !== targetType) return false;
    const hProposalId = String(h.proposalId || '').trim();
    if (targetProposalId && hProposalId && hProposalId === targetProposalId) return true;
    return normalizeResultHistoryUrlForDedupe(h.url) === targetUrl && String(h.date || '').trim() === targetDate;
  });
}

function buildResultHistoryEntry({
  type = 'result',
  date = '',
  url = '',
  sourceUrl = '',
  fetchedAt = '',
  proposalId = '',
  approvedBy = 'admin',
  approvedAt = new Date(),
  summary = ''
} = {}) {
  return {
    type,
    date: String(date || '').trim(),
    url: String(url || '').trim(),
    sourceUrl: String(sourceUrl || url || '').trim(),
    fetchedAt: fetchedAt || (approvedAt instanceof Date ? approvedAt.toISOString() : new Date().toISOString()),
    proposalId: String(proposalId || '').trim(),
    approvedBy: String(approvedBy || 'admin').trim(),
    approvedAt,
    summary: String(summary || '').trim()
  };
}

const CORRIGENDUM_PROPOSAL_SYNC_FIELDS = new Set([
  'service',
  'postName',
  'notificationNo',
  'openingDate',
  'closingDate',
  'extendedClosingDate',
  'revisedClosingDate',
  'originalClosingDate',
  'admitCardDate',
  'admitCardUrl',
  'examDate',
  'examLifecycleStatus',
  'answerKeyDate',
  'answerKeyUrl',
  'resultDate',
  'resultUrl',
  'verifiedResultLink',
  'resultPending',
  'lifecycleStatus',
  'postponedReason',
  'cancelledReason',
  'updateCategory',
  'posts',
  'qualification',
  'ageLimit',
  'applicationFee',
  'detailsLink',
  'applyLink',
  'officialPdfUrl',
  'officialNotificationUrl',
  'sourcePublishedAt'
]);

function isNonEmptyProposalValue(val) {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  return true;
}

/**
 * M-231-1: Single canonical effective corrigendum proposal view shared across
 * POST /api/notifications/:id/approve, POST /api/notifications edits, and buildPendingFieldDiffs().
 * - Non-empty top-level fields (including Admin edits) ALWAYS take precedence over stale proposedFields.
 * - Valid non-empty proposedFields not populated at top level are preserved.
 * - Empty strings, null, and undefined never erase valid populated proposal values.
 */
function resolveEffectiveCorrigendumProposal(item = {}) {
  const base = item && typeof item === 'object' ? { ...item } : {};
  const proposed = item?.proposedFields && typeof item.proposedFields === 'object' && !Array.isArray(item.proposedFields)
    ? item.proposedFields
    : {};
  const effective = { ...proposed, ...base };
  for (const [k, proposedVal] of Object.entries(proposed)) {
    if (!isNonEmptyProposalValue(base[k]) && isNonEmptyProposalValue(proposedVal)) {
      effective[k] = proposedVal;
    }
  }
  return effective;
}

function buildPendingFieldDiffs(item = {}) {
  const prev = item?.previousValuesSnapshot && typeof item.previousValuesSnapshot === 'object'
    ? item.previousValuesSnapshot
    : null;
  const effective = resolveEffectiveCorrigendumProposal(item);
  const proposedKeys = item?.proposedFields && typeof item.proposedFields === 'object' && !Array.isArray(item.proposedFields)
    ? Object.keys(item.proposedFields)
    : [];
  const changedList = Array.isArray(item?.changedFields) ? item.changedFields : [];
  const fields = [...new Set([...changedList, ...proposedKeys])];
  if (!prev || fields.length === 0) return [];
  return fields
    .filter((f) => f && f !== 'contentHash')
    .map((field) => ({
      field,
      oldValue: String(prev[field] ?? '').trim() || '—',
      newValue: String(effective[field] ?? '').trim() || '—'
    }));
}

function buildSourceHealthCardView(sourceCfg, persistedDoc = null) {
  const doc = persistedDoc || {};
  const sourceKey = sourceCfg?.key || doc.sourceKey || '';
  const enabled = sourceCfg ? sourceCfg.enabled !== false : doc.enabled !== false;
  const defaultStatus = !enabled && sourceCfg?.requiresCaptcha ? 'captcha_blocked' : 'never_run';
  const lastStatus = doc.lastStatus || defaultStatus;
  const coverageTier = sourceCfg?.coverageTier || doc.coverageTier || (sourceCfg?.districtId || doc.districtId ? 'tn_district_38' : 'national_state');
  const itemsExtracted = Number(doc.lastItemsExtracted || 0);
  const hasSuccessfulCheck = Boolean(enabled && lastStatus === 'ok' && doc.lastSuccessAt);
  // Step 2.143 Honesty Policy: Never claim a source is live-verified unless an actual live fetch + parsing test succeeded
  const liveVerified = Boolean(hasSuccessfulCheck && itemsExtracted > 0);
  let coverageStatus = 'configured_not_live_verified';
  if (!enabled && sourceCfg?.requiresCaptcha) {
    coverageStatus = 'captcha_blocked';
  } else if (!enabled) {
    coverageStatus = 'disabled';
  } else if (liveVerified) {
    coverageStatus = 'live_verified';
  } else if (hasSuccessfulCheck) {
    coverageStatus = 'reachable_zero_items';
  } else if (lastStatus !== 'never_run') {
    coverageStatus = 'failed_or_timeout';
  }
  return {
    sourceKey,
    sourceName: sourceCfg?.name || doc.sourceName || sourceKey,
    category: sourceCfg?.category || doc.category || 'other',
    coverageTier,
    districtId: sourceCfg?.districtId || doc.districtId || '',
    districtNameEn: sourceCfg?.districtNameEn || '',
    districtNameTa: sourceCfg?.districtNameTa || '',
    url: sourceCfg?.url || doc.url || '',
    homepage: sourceCfg?.homepage || doc.homepage || sourceCfg?.url || doc.url || '',
    enabled,
    liveVerified,
    coverageStatus,
    requiresCaptcha: Boolean(sourceCfg?.requiresCaptcha),
    disabledReason: !enabled && sourceCfg?.requiresCaptcha ? 'CAPTCHA_REQUIRED' : (!enabled ? 'DISABLED_IN_CONFIG' : ''),
    lastAttemptAt: doc.lastAttemptAt || null,
    lastSuccessAt: doc.lastSuccessAt || null,
    lastFailureAt: doc.lastFailureAt || null,
    lastStatus,
    lastError: lastStatus === 'ok' ? '' : String(doc.lastError || '').slice(0, 500),
    lastFailureCode: lastStatus === 'ok' ? '' : String(doc.lastFailureCode || ''),
    lastHttpStatus: doc.lastHttpStatus ?? null,
    lastDurationMs: doc.lastDurationMs || 0,
    lastItemsExtracted: doc.lastItemsExtracted || 0,
    lastInserted: doc.lastInserted || 0,
    lastUpdated: doc.lastUpdated || 0,
    lastDuplicatesSkipped: doc.lastDuplicatesSkipped || 0,
    lastQuarantined: doc.lastQuarantined || 0,
    lastInvalidDateCount: doc.lastInvalidDateCount || 0,
    consecutiveFailures: doc.consecutiveFailures || 0,
    totalRuns: doc.totalRuns || 0,
    totalSuccesses: doc.totalSuccesses || 0,
    totalFailures: doc.totalFailures || 0,
    recentRuns: Array.isArray(doc.recentRuns) ? doc.recentRuns.slice(-10) : []
  };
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
    ingestionRunner = runAllIngestionJobs,
    mergingClaimStaleMs,
    getKolkataToday: getToday = getKolkataToday
  } = deps;

  const parsedMergingStaleMs = Number(mergingClaimStaleMs ?? env?.MERGING_CLAIM_STALE_MS);
  const effectiveMergingClaimStaleMs = Number.isFinite(parsedMergingStaleMs) && parsedMergingStaleMs > 0
    ? parsedMergingStaleMs
    : 60 * 1000;

  const isDbReady = () => !mongooseConnection || mongooseConnection.readyState === 1;

  async function executeWorkerTickRequest(req, res, { isSecretValid }) {
    const rawSourceKey = getRequestParam(req, 'sourceKey');
    const includeDistricts = String(getRequestParam(req, 'includeDistricts') || '').trim().toLowerCase() === 'true';
    const dryRunCheck = resolveDryRunParam(req);
    if (!dryRunCheck.valid) {
      return res.status(dryRunCheck.status).json(dryRunCheck.body);
    }
    const previewCheck = resolveDisabledDistrictPreviewRequest(req, {
      dryRunCheck,
      includeDistricts,
      sourceKey: rawSourceKey
    });
    if (!previewCheck.valid) return res.status(previewCheck.status).json(previewCheck.body);
    const sourceCheck = resolveValidatedSourceKey(rawSourceKey, {
      includeDistricts,
      allowDisabledDistrictPreview: previewCheck.enabled
    });
    if (!sourceCheck.valid) {
      return res.status(sourceCheck.status).json(sourceCheck.body);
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
        includeDistricts,
        allowDisabledDistrictPreview: previewCheck.enabled,
        includePreviewItems: previewCheck.enabled,
        sourceOffset,
        dryRun: true,
        maxSources: batchLimit,
        triggerType: isSecretValid ? 'worker_cron' : 'manual_admin',
        env: buildEnforcedNoAutoPublishEnv(env),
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

    // 3. Execute bounded live worker tick using ingestionRunner (AUTO_PUBLISH hard-locked OFF)
    const summary = await ingestionRunner(Notification, {
      sourceKey: sourceCheck.normalized || undefined,
      dryRun: parsedDryRun,
      maxSources: batchLimit,
      triggerType: isSecretValid ? 'worker_cron' : 'manual_admin',
      env: buildEnforcedNoAutoPublishEnv(env),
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
    const rawQuery = req.query || {};
    const safeQueryStr = (val) => (typeof val === 'string' ? val.trim() : '');
    const category = safeQueryStr(rawQuery.category);
    const status = safeQueryStr(rawQuery.status);
    const search = safeQueryStr(rawQuery.search);
    const includePending = safeQueryStr(rawQuery.includePending);
    const includeExpired = safeQueryStr(rawQuery.includeExpired);
    const ingestionStatusQuery = safeQueryStr(rawQuery.ingestionStatus);
    const today = getKolkataToday();
    const auth = resolveAuthContext(req);
    const parsedAdminAuth = parseAdminAuthHeaders(req.headers);
    const isAdminViewRequested = safeQueryStr(rawQuery.adminView).toLowerCase() === 'true';

    // H-R1 / L-201: Never silently downgrade invalid, expired, or malformed Admin auth headers to public seed fallback
    if (
      !auth.isAdmin &&
      (isAdminViewRequested || (parsedAdminAuth.hasAuthHeader && (includeExpired === 'true' || includePending === 'true')))
    ) {
      return res.status(401).json({
        success: false,
        error: 'ADMIN_SESSION_EXPIRED',
        code: 'ADMIN_SESSION_EXPIRED',
        message: 'Admin session token is invalid, malformed, or expired. Please sign in again.'
      });
    }

    const normStatusQuery = String(status || '').trim();
    const normStatusLower = normStatusQuery.toLowerCase();

    // M-2147-1: Admin-only archived and cancelled lifecycle views (fail-closed 403 for unauthenticated/public callers)
    if (
      normStatusLower === 'archived' ||
      normStatusQuery === RECRUITMENT_AUDIT_STATUS.ARCHIVED ||
      normStatusLower === 'cancelled' ||
      normStatusQuery === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED
    ) {
      if (!auth.isAdmin) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Admin authorization is required to view archived or cancelled notifications.'
        });
      }
    }

    // Admin-only Pending Approval filter (fail-closed 403 for unauthenticated/public callers)
    if (normStatusLower === 'pending_approval' || normStatusLower === 'pending') {
      if (!auth.isAdmin) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Admin authorization is required to view pending approval notifications.'
        });
      }
      const staleCutoff = new Date(Date.now() - effectiveMergingClaimStaleMs);
      const basePendingFilter = buildPendingQueueFilter(staleCutoff);
      const pendingQueryFilter = (category && category !== 'all')
        ? {
            $and: [
              basePendingFilter,
              { $or: [{ category }, { category: normalizeCategoryStr(category) }] }
            ]
          }
        : basePendingFilter;
      const pendingDocs = isDbReady()
        ? await Notification.find(pendingQueryFilter).sort({ updatedAt: -1, _id: -1 }).maxTimeMS(4000).lean()
        : [];
      let pendingProcessed = (pendingDocs || []).map((item) => {
        const base = enrichNotificationWithDateStatus(item, today);
        const isUpdateProposal = Boolean(String(item?.parentNotificationId || '').trim());
        return {
          ...base,
          isUpdateProposal,
          fieldDiffs: isUpdateProposal ? buildPendingFieldDiffs(item) : []
        };
      });
      if (search && String(search).trim()) {
        const q = String(search).trim().toLowerCase();
        pendingProcessed = pendingProcessed.filter((item) => {
          const text = `${item.service} ${item.organization || ''} ${item.postName || ''} ${item.qualification || ''} ${item.importantDetails || ''} ${item.category || ''} ${item.formattedExamDate} ${item.formattedClosingDate}`.toLowerCase();
          return text.includes(q);
        });
      }
      return res.json(pendingProcessed);
    }

    const isAdminFullListing = Boolean(auth.isAdmin && (includeExpired === 'true' || isAdminViewRequested));

    const ALLOWED_INGESTION_STATUSES = new Set(['published', 'pending_review', 'quarantined', 'rejected']);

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
        } else if (ingestionStatusQuery && ingestionStatusQuery !== 'all' && ALLOWED_INGESTION_STATUSES.has(ingestionStatusQuery)) {
          filter.ingestionStatus = ingestionStatusQuery;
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

    // Never substitute static seed notifications for Admin full DB listings or explicit status filters
    // (explicit status views on genuine empty DB must return [] rather than leaking unverified seeds).
    if (!isAdminFullListing && !normStatusLower && (!rawList || rawList.length === 0)) {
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

    // M-2147-1: Authoritative server-side public visibility gate enforced across ALL non-admin views.
    // Non-admin callers MUST NEVER receive archived, cancelled, unverified (isVerified: false),
    // quarantined, rejected, draft, or unpublished records regardless of status filter or query params.
    const isPubliclyExposableNotification = (n) => {
      if (!n || typeof n !== 'object') return false;
      if (n.published === false || n.isPublished === false) return false;
      if (n.isArchived === true) return false;
      if (n.isCancelled === true || n.examCancelled === true) return false;
      if (n.isQuarantined === true || n.quarantined === true || Boolean(String(n.quarantineReason || '').trim())) return false;
      // Public exposure is fail-closed for both DB records and static seed fallback.
      // Missing verification flags are legacy/unknown, never proof of official verification.
      if (n.isVerified !== true || n.sourceIntegrityVerified !== true) return false;
      const lifecycleUpper = String(n.lifecycleStatus || '').trim().toUpperCase();
      if (
        lifecycleUpper === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED ||
        lifecycleUpper === RECRUITMENT_AUDIT_STATUS.ARCHIVED
      ) {
        return false;
      }
      const recordStatusLower = String(n.status || '').trim().toLowerCase();
      if (['archived', 'cancelled', 'draft', 'rejected', 'quarantined'].includes(recordStatusLower)) {
        return false;
      }
      const ingStatusLower = String(n.ingestionStatus || '').trim().toLowerCase();
      if (ingStatusLower && ingStatusLower !== 'published') {
        return false;
      }
      return true;
    };

    if (!auth.isAdmin) {
      processedList = processedList.filter((n) => isPubliclyExposableNotification(n));
    }

    if (search && String(search).trim()) {
      const q = String(search).trim().toLowerCase();
      processedList = processedList.filter((item) => {
        const text = `${item.service} ${item.organization || ''} ${item.postName || ''} ${item.qualification || ''} ${item.importantDetails || ''} ${item.category || ''} ${item.formattedExamDate} ${item.formattedClosingDate}`.toLowerCase();
        return text.includes(q);
      });
    }

    if (normStatusLower === 'active_public' || normStatusLower === 'current_opportunities') {
      processedList = processedList.filter((n) => n.isActivePublicOpportunity === true);
    } else if (normStatusLower === 'active' || normStatusLower === 'active_app' || normStatusLower === 'active_jobs' || normStatusLower === 'open' || normStatusQuery === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_OPEN) {
      processedList = processedList.filter((n) => n.isActiveApplication === true);
    } else if (normStatusLower === 'upcoming_applications' || normStatusLower === 'not_started' || normStatusQuery === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_UPCOMING) {
      processedList = processedList.filter((n) => n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_UPCOMING || n.isUpcomingApplication === true);
    } else if (normStatusLower === 'closed_applications') {
      processedList = processedList.filter((n) => n.appStatus.isExpired || n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED);
    } else if (normStatusLower === 'upcoming_exams' || normStatusLower === 'upcoming_exam' || normStatusLower === 'upcoming' || normStatusQuery === NOTIFICATION_LIFECYCLE_STATUS.EXAM_SCHEDULED || normStatusQuery === RECRUITMENT_AUDIT_STATUS.UPCOMING_EXAM) {
      processedList = processedList.filter((n) => n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_SCHEDULED || n.examStatus.isUpcoming || n.examStatus.isToday);
    } else if (normStatusLower === 'exam_completed' || normStatusLower === 'completed_exams' || normStatusQuery === 'EXAM_COMPLETED') {
      processedList = processedList.filter((n) => n.examLifecycleStatus === 'EXAM_COMPLETED' || n.examStatus.isCompleted);
    } else if (normStatusLower === 'results_awaited' || normStatusLower === 'result_awaited' || normStatusLower === 'results_pending' || normStatusLower === 'exam_completed_result_awaited' || normStatusQuery === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED || normStatusQuery === 'RESULT_AWAITED') {
      processedList = processedList.filter((n) => (
        n.resultPending === true || n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED
      ));
    } else if (normStatusLower === 'results_published' || normStatusQuery === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED) {
      processedList = processedList.filter((n) => (
        (n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED || n.isResultPublished === true) &&
        (auth.isAdmin || n.resultStatus?.isPublished === true)
      ));
    } else if (normStatusLower === 'updates') {
      processedList = processedList.filter((n) => {
        const updateText = `${n.service || ''} ${n.importantDetails || ''}`.toLowerCase();
        return Boolean(
          n.resultStatus?.isPublished ||
          n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED ||
          (auth.isAdmin && n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED) ||
          n.examStatus?.isCompleted ||
          n.admitCardDate ||
          n.admitCardUrl ||
          n.answerKeyDate ||
          n.answerKeyUrl ||
          updateText.includes('result') ||
          updateText.includes('admit') ||
          updateText.includes('hall ticket') ||
          updateText.includes('answer key')
        );
      });
    } else if (normStatusLower === 'postponed' || normStatusQuery === NOTIFICATION_LIFECYCLE_STATUS.POSTPONED) {
      processedList = processedList.filter((n) => n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.POSTPONED);
    } else if (normStatusLower === 'cancelled' || normStatusQuery === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED) {
      processedList = processedList.filter((n) => (
        n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED ||
        n.isCancelled === true ||
        String(n.status || '').trim().toLowerCase() === 'cancelled'
      ));
    } else if (normStatusLower === 'upcoming_interviews' || normStatusLower === 'interviews') {
      processedList = processedList.filter((n) => n.interviewStatus?.isUpcoming || n.interviewStatus?.isToday);
    } else if (normStatusLower === 'closing_soon') {
      processedList = processedList.filter((n) => n.isClosingSoon);
    } else if (normStatusLower === 'archived' || normStatusQuery === RECRUITMENT_AUDIT_STATUS.ARCHIVED) {
      processedList = processedList.filter((n) => (
        n.isArchived === true ||
        (n.isArchived !== false && (n.isApplicationArchived || n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED || n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED || !n.isNotificationActive))
      ));
    } else if (normStatusLower === 'expired' || normStatusQuery === RECRUITMENT_AUDIT_STATUS.EXPIRED) {
      processedList = processedList.filter((n) => n.auditClassification === RECRUITMENT_AUDIT_STATUS.EXPIRED || n.isArchived === true || n.isApplicationArchived || !n.isNotificationActive);
    } else if (normStatusLower === 'app_closed' || normStatusQuery === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED) {
      processedList = processedList.filter((n) => n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED || n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED || n.isApplicationArchived || !n.isNotificationActive || n.appStatus.isExpired);
    } else if (includeExpired !== 'true') {
      // By default for public feed, show active opportunities, upcoming exams, postponed exams,
      // completed exams awaiting results, and published verified results (excluding closed/archived & cancelled)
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

  // 1B. Read-Only Recruitment Lifecycle Audit Endpoint (Admin Only)
  // Audits all stored notifications into the exact 7 categories:
  // APPLICATION_OPEN | UPCOMING_EXAM | EXAM_COMPLETED_RESULT_AWAITED | RESULT_PUBLISHED | APPLICATION_CLOSED | EXPIRED | ARCHIVED
  app.get('/api/notifications/lifecycle-audit', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Admin authorization is required to run lifecycle audit.'
        });
      }
      if (!isDbReady()) {
        return res.status(503).json({
          success: false,
          error: 'DATABASE_UNAVAILABLE',
          message: 'Database is currently unavailable for lifecycle audit.'
        });
      }
      const today = getToday();
      const allDocs = await Notification.find({}).sort({ updatedAt: -1, _id: -1 }).maxTimeMS(4000).lean();
      const auditReport = auditNotificationsLifecycle(deduplicateNotificationsById(allDocs || []), today);
      return res.json({
        success: true,
        readOnly: true,
        ...auditReport
      });
    } catch (err) {
      console.error('Lifecycle audit error:', err?.message || 'Unknown error');
      return res.status(500).json({ success: false, error: 'LIFECYCLE_AUDIT_ERROR', message: 'Failed to execute lifecycle audit.' });
    }
  });

  // 2. Sync Master Exam Registry (Admin Only — never auto-publishes; distinguishes queued pending vs already published)
  app.post('/api/notifications/sync-all', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      const syncResult = (await syncAllVerifiedNotificationsFeed()) || {};
      if (syncResult.error) {
        return res.status(500).json({
          success: false,
          error: 'SYNC_ERROR',
          message: String(syncResult.error)
        });
      }
      const staleCutoff = new Date(Date.now() - effectiveMergingClaimStaleMs);
      const [all, pendingCount] = await Promise.all([
        Notification.find({
          $or: [{ ingestionStatus: 'published' }, { ingestionStatus: { $exists: false } }, { ingestionStatus: null }, { ingestionStatus: '' }]
        }).sort({ updatedAt: -1 }).lean(),
        Notification.countDocuments(buildPendingQueueFilter(staleCutoff))
      ]);
      const newlyQueuedPendingCount = Number(syncResult?.newlyQueuedPendingCount || 0);
      const publishedCount = all.length;
      res.json({
        success: true,
        message: newlyQueuedPendingCount > 0
          ? `✅ Master registry sync complete: ${newlyQueuedPendingCount} new notification(s) queued for Admin Pending Review (auto-publish OFF; ${pendingCount} total pending, ${publishedCount} already published).`
          : `✅ Master registry sync complete: 0 new notifications queued for Admin Pending Review (${pendingCount} total pending, ${publishedCount} already published; auto-publish OFF).`,
        newlyQueuedPendingCount,
        pendingCount,
        publishedCount,
        autoPublishedCount: 0,
        count: publishedCount,
        notifications: all
      });
    } catch (err) {
      console.error('Master notification sync error:', err?.message || 'Unknown error');
      res.status(500).json({ success: false, error: 'SYNC_ERROR', message: 'Failed to sync notifications.' });
    }
  });

  // 3. Sync Banking Exam Feed Endpoint (Admin Only — never auto-publishes; distinguishes queued pending vs already published)
  app.post('/api/notifications/sync-banking', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      const syncResult = (await syncAllVerifiedNotificationsFeed()) || {};
      if (syncResult.error) {
        return res.status(500).json({
          success: false,
          error: 'SYNC_ERROR',
          message: String(syncResult.error)
        });
      }
      const staleCutoff = new Date(Date.now() - effectiveMergingClaimStaleMs);
      const [all, pendingCount] = await Promise.all([
        Notification.find({
          $or: [{ ingestionStatus: 'published' }, { ingestionStatus: { $exists: false } }, { ingestionStatus: null }, { ingestionStatus: '' }]
        }).sort({ updatedAt: -1 }).lean(),
        Notification.countDocuments(buildPendingQueueFilter(staleCutoff))
      ]);
      const newlyQueuedPendingCount = Number(syncResult?.newlyQueuedPendingCount || 0);
      const publishedCount = all.length;
      res.json({
        success: true,
        message: newlyQueuedPendingCount > 0
          ? `✅ Banking & Govt registry sync complete: ${newlyQueuedPendingCount} new notification(s) queued for Admin Pending Review (auto-publish OFF; ${pendingCount} total pending, ${publishedCount} already published).`
          : `✅ Banking & Govt registry sync complete: 0 new notifications queued for Admin Pending Review (${pendingCount} total pending, ${publishedCount} already published; auto-publish OFF).`,
        newlyQueuedPendingCount,
        pendingCount,
        publishedCount,
        autoPublishedCount: 0,
        count: publishedCount,
        notifications: all
      });
    } catch (err) {
      console.error('Master notification sync error:', err?.message || 'Unknown error');
      res.status(500).json({ success: false, error: 'SYNC_ERROR', message: 'Failed to sync notifications.' });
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
    'extendedClosingDate',
    'revisedClosingDate',
    'originalClosingDate',
    'admitCardDate',
    'admitCardUrl',
    'examDate',
    'answerKeyDate',
    'answerKeyUrl',
    'resultDate',
    'resultUrl',
    'verifiedResultLink',
    'lifecycleStatus',
    'postponedReason',
    'cancelledReason',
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

      // L-231-2: Strictly validate rawData.organization before constructing any MongoDB filter.
      // Accept only string or missing/null/undefined; reject objects, arrays, numbers, booleans, and MongoDB operators.
      const hasRawOrganization = Object.prototype.hasOwnProperty.call(rawData, 'organization');
      let safeOrg = '';
      if (hasRawOrganization && rawData.organization !== undefined && rawData.organization !== null) {
        if (typeof rawData.organization !== 'string') {
          return res.status(400).json({
            success: false,
            error: 'INVALID_ORGANIZATION',
            message: 'Invalid organization value. Expected a string.'
          });
        }
        safeOrg = rawData.organization.trim();
      }
      if (hasRawOrganization && rawData.organization !== undefined) {
        data.organization = safeOrg;
      }

      // L-2147-1: Deterministic canonical ID for ID-less creates anchored on existing unique index { id: 1 }.
      // Avoids adding a broad unique index on (service, organization) while guaranteeing race-safe atomic
      // concurrency protection when identical ID-less Admin creates race concurrently.
      const rawId = typeof rawData.id === 'string' ? rawData.id.trim() : '';
      const buildDeterministicAutoNotificationId = (svc, org) => {
        const normSvc = String(svc || '').trim().toLowerCase().replace(/\s+/g, ' ');
        const normOrg = String(org || '').trim().toLowerCase().replace(/\s+/g, ' ');
        const digest = crypto.createHash('sha256').update(`${normSvc}|${normOrg}`).digest('hex').slice(0, 16);
        return `notif-auto-${digest}`;
      };
      const deterministicAutoId = rawId ? '' : buildDeterministicAutoNotificationId(data.service, safeOrg);
      const id = rawId || deterministicAutoId;
      const keyFilter = rawId
        ? { id: rawId }
        : { service: data.service, organization: safeOrg };

      // H-229-1: Strict status protection on POST /api/notifications.
      // Quarantined, rejected, merging_corrigendum, merged_corrigendum, archived, draft, and unknown non-editable
      // states can NEVER be overwritten or promoted to published via POST /api/notifications.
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
        if (existingDoc.ingestionStatus === 'merging_corrigendum') {
          return res.status(409).json({
            success: false,
            error: 'CONCURRENT_CORRIGENDUM_APPROVAL',
            message: 'Update proposal is currently being merged and cannot be modified or published via POST /api/notifications.'
          });
        }
        if (existingDoc.ingestionStatus === 'merged_corrigendum') {
          return res.status(400).json({
            success: false,
            error: 'CORRIGENDUM_ALREADY_MERGED',
            message: 'Archived merged_corrigendum records cannot be overwritten or resurrected via POST /api/notifications.'
          });
        }
        const existingStatusVal = existingDoc.ingestionStatus;
        const isEditableExistingStatus =
          existingStatusVal === undefined ||
          existingStatusVal === null ||
          existingStatusVal === '' ||
          existingStatusVal === 'published' ||
          existingStatusVal === 'pending_review' ||
          existingStatusVal === 'update_review_pending';
        if (!isEditableExistingStatus) {
          return res.status(400).json({
            success: false,
            error: 'NON_EDITABLE_NOTIFICATION_STATUS',
            message: `Notifications in '${existingStatusVal}' status cannot be modified or promoted to published via POST /api/notifications.`
          });
        }
      }

      // H-229-1: Never allow direct creation/publication of a corrigendum child carrying parentNotificationId via POST /api/notifications
      const rawParentNotificationId = typeof rawData.parentNotificationId === 'string'
        ? rawData.parentNotificationId.trim()
        : '';
      const hasCorrigendumParentLink = Boolean(
        String(existingDoc?.parentNotificationId || '').trim() || rawParentNotificationId
      );
      if (!existingDoc && rawParentNotificationId) {
        return res.status(400).json({
          success: false,
          error: 'APPROVAL_REQUIRED_FOR_PUBLICATION',
          message: 'Corrigendum update proposals carrying parentNotificationId cannot be directly published via POST /api/notifications.'
        });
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

      // H-229-1: Explicitly validate ingestionStatus against strict allowlist and block promoting ANY pending
      // or corrigendum proposal record to 'published' via POST /api/notifications (explicit /approve required).
      let targetIngestionStatus = existingDoc?.ingestionStatus || 'published';
      const existingIsPendingOrProposal = Boolean(
        existingDoc &&
        (
          existingDoc.ingestionStatus === 'pending_review' ||
          existingDoc.ingestionStatus === 'update_review_pending' ||
          hasCorrigendumParentLink
        )
      );
      if (rawData.ingestionStatus !== undefined) {
        const normalizedStatus = typeof rawData.ingestionStatus === 'string' ? rawData.ingestionStatus.trim() : '';
        const allowedForRequest = existingDoc?.ingestionStatus === 'update_review_pending'
          ? new Set(['published', 'pending_review', 'update_review_pending'])
          : ALLOWED_ADMIN_INGESTION_STATUSES;
        if (!allowedForRequest.has(normalizedStatus)) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_INGESTION_STATUS',
            message: 'Invalid ingestionStatus. Allowed values are "published" or "pending_review".'
          });
        }
        if (existingIsPendingOrProposal && normalizedStatus === 'published') {
          return res.status(400).json({
            success: false,
            error: 'APPROVAL_REQUIRED_FOR_PUBLICATION',
            message: 'Pending notifications and corrigendum update proposals cannot be promoted to published via POST /api/notifications. Use POST /api/notifications/:id/approve for explicit Admin publication.'
          });
        }
        targetIngestionStatus = normalizedStatus;
      } else if (existingIsPendingOrProposal) {
        // Preserve pending_review / update_review_pending queue state across metadata/evidence edits
        targetIngestionStatus = existingDoc.ingestionStatus || 'pending_review';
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

      // M-231-1: For existing corrigendum proposals, never let blank/null/undefined Admin inputs erase
      // valid populated proposal values, and base mergedContent on the canonical effective proposal view.
      const isExistingCorrigendumProposal = Boolean(
        existingDoc &&
        (
          String(existingDoc.parentNotificationId || '').trim() ||
          existingDoc.ingestionStatus === 'update_review_pending' ||
          (existingDoc.proposedFields && typeof existingDoc.proposedFields === 'object' && !Array.isArray(existingDoc.proposedFields))
        )
      );
      const effectiveBaseDoc = isExistingCorrigendumProposal
        ? resolveEffectiveCorrigendumProposal(existingDoc)
        : (existingDoc || {});
      if (isExistingCorrigendumProposal) {
        for (const field of CORRIGENDUM_PROPOSAL_SYNC_FIELDS) {
          if (
            Object.prototype.hasOwnProperty.call(data, field) &&
            !isNonEmptyProposalValue(data[field]) &&
            isNonEmptyProposalValue(effectiveBaseDoc[field])
          ) {
            delete data[field];
          }
        }
      }

      const effectiveId = existingDoc?.id || id;
      const mergedContent = { ...effectiveBaseDoc, ...data, id: effectiveId };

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

      const evalResultUrl = String(mergedContent.resultUrl || mergedContent.verifiedResultLink || '').trim();
      const hasEvalVerifiedResultUrl = validateVerifiedHttpsOfficialResultUrl(evalResultUrl).valid;
      const isResultLifecycleWithVerifiedUrl = Boolean(
        hasEvalVerifiedResultUrl && (
          String(mergedContent.lifecycleStatus || '').trim().toUpperCase() === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED ||
          rawData.resultPublished === true ||
          String(mergedContent.noticeType || '').trim().toLowerCase() === 'result_key' ||
          Boolean(String(mergedContent.resultDate || '').trim())
        )
      );
      const mergedForEval = {
        ...mergedContent,
        ...(isResultLifecycleWithVerifiedUrl && (!String(mergedContent.noticeType || '').trim() || !String(mergedContent.applyLink || '').trim())
          ? { noticeType: 'result_key' }
          : {}),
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

      // Step 2.142: Strictly validate explicit lifecycleStatus if supplied
      if (Object.prototype.hasOwnProperty.call(rawData, 'lifecycleStatus') && rawData.lifecycleStatus !== undefined && rawData.lifecycleStatus !== null) {
        const normalizedLifecycle = typeof rawData.lifecycleStatus === 'string' ? rawData.lifecycleStatus.trim().toUpperCase() : '__INVALID__';
        if (normalizedLifecycle !== '' && !VALID_LIFECYCLE_STATUS_SET.has(normalizedLifecycle)) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_LIFECYCLE_STATUS',
            message: `Invalid lifecycleStatus '${String(rawData.lifecycleStatus)}'. Must be one of: ${Array.from(VALID_LIFECYCLE_STATUS_SET).join(', ')}.`
          });
        }
        data.lifecycleStatus = normalizedLifecycle;
      }

      // L-203, M-229-2, Step 2.142 & L-2143-1: Reject invalid calendar dates or chronological conflicts across all dates (IST)
      const todayForSave = getKolkataToday();
      const DATE_FIELD_NAMES = ['openingDate', 'closingDate', 'extendedClosingDate', 'admitCardDate', 'examDate', 'answerKeyDate', 'resultDate', 'notificationDate'];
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
      const closeVal = String(mergedContent.extendedClosingDate || mergedContent.revisedClosingDate || mergedContent.closingDate || '').trim();
      const admitVal = String(mergedContent.admitCardDate || '').trim();
      const examVal = String(mergedContent.examDate || '').trim();
      const answerKeyVal = String(mergedContent.answerKeyDate || '').trim();
      const resultVal = String(mergedContent.resultDate || '').trim();
      const openParsed = openVal ? parseDateDetailed(openVal) : null;
      const closeParsed = closeVal ? parseDateDetailed(closeVal) : null;
      const admitParsed = admitVal ? parseDateDetailed(admitVal) : null;
      const examParsed = examVal ? parseDateDetailed(examVal) : null;
      const answerKeyParsed = answerKeyVal ? parseDateDetailed(answerKeyVal) : null;
      const resultParsed = resultVal ? parseDateDetailed(resultVal) : null;
      const normalizedPostNoticeType = String(mergedContent.noticeType || '').trim().toLowerCase();
      const isPostExamPostNotice = ['result', 'result_key', 'answer_key', 'cut_off'].includes(normalizedPostNoticeType);
      const hasInvalidAnswerKeyDate = Boolean(
        answerKeyVal &&
        answerKeyParsed &&
        (answerKeyParsed.kind === 'invalid_calendar' || (!answerKeyParsed.valid && answerKeyParsed.kind !== 'not_announced'))
      );
      const hasReversedOpenClose = Boolean(
        openParsed?.valid && closeParsed?.valid && closeParsed.components.epochDays < openParsed.components.epochDays
      );
      const hasAdmitBeforeOpen = Boolean(
        admitParsed?.valid && openParsed?.valid && admitParsed.components.epochDays < openParsed.components.epochDays
      );
      const hasAdmitAfterExam = Boolean(
        admitParsed?.valid && examParsed?.valid && admitParsed.components.epochDays > examParsed.components.epochDays
      );
      const hasExamBeforeOpening = Boolean(
        examParsed?.valid && openParsed?.valid && examParsed.components.epochDays < openParsed.components.epochDays
      );
      const hasExamBeforeClosing = Boolean(
        !isPostExamPostNotice &&
        examParsed?.valid &&
        closeParsed?.valid &&
        examParsed.components.epochDays < closeParsed.components.epochDays
      );
      const hasFutureAnswerKeyDate = Boolean(
        answerKeyParsed?.valid && answerKeyParsed.components.epochDays > todayForSave.epochDays
      );
      const hasAnswerKeyBeforeExam = Boolean(
        answerKeyParsed?.valid && examParsed?.valid && answerKeyParsed.components.epochDays < examParsed.components.epochDays
      );
      const hasAnswerKeyBeforeOpening = Boolean(
        answerKeyParsed?.valid && openParsed?.valid && answerKeyParsed.components.epochDays < openParsed.components.epochDays
      );
      const hasFutureResultDate = Boolean(
        resultParsed?.valid && resultParsed.components.epochDays > todayForSave.epochDays
      );
      const hasResultBeforeExam = Boolean(
        resultParsed?.valid && examParsed?.valid && resultParsed.components.epochDays < examParsed.components.epochDays
      );
      const hasResultBeforeOpening = Boolean(
        resultParsed?.valid && openParsed?.valid && resultParsed.components.epochDays < openParsed.components.epochDays
      );
      if (
        hasSubmittedInvalidDate ||
        hasInvalidAnswerKeyDate ||
        hasReversedOpenClose ||
        hasAdmitBeforeOpen ||
        hasAdmitAfterExam ||
        hasExamBeforeOpening ||
        hasExamBeforeClosing ||
        hasFutureAnswerKeyDate ||
        hasAnswerKeyBeforeExam ||
        hasAnswerKeyBeforeOpening ||
        hasFutureResultDate ||
        hasResultBeforeExam ||
        hasResultBeforeOpening
      ) {
        const dateConflictReasons = [...verificationReasons];
        if (hasInvalidAnswerKeyDate && !dateConflictReasons.includes('ANSWER_KEY_DATE:INVALID_CALENDAR_DATE')) {
          dateConflictReasons.push('ANSWER_KEY_DATE:INVALID_CALENDAR_DATE');
        }
        if (hasReversedOpenClose && !dateConflictReasons.includes('DATE_CONFLICT:CLOSING_BEFORE_OPENING')) {
          dateConflictReasons.push('DATE_CONFLICT:CLOSING_BEFORE_OPENING');
        }
        if (hasAdmitBeforeOpen && !dateConflictReasons.includes('DATE_CONFLICT:ADMIT_CARD_BEFORE_OPENING')) {
          dateConflictReasons.push('DATE_CONFLICT:ADMIT_CARD_BEFORE_OPENING');
        }
        if (hasAdmitAfterExam && !dateConflictReasons.includes('DATE_CONFLICT:ADMIT_CARD_AFTER_EXAM')) {
          dateConflictReasons.push('DATE_CONFLICT:ADMIT_CARD_AFTER_EXAM');
        }
        if (hasExamBeforeOpening && !dateConflictReasons.includes('DATE_CONFLICT:EXAM_BEFORE_OPENING')) {
          dateConflictReasons.push('DATE_CONFLICT:EXAM_BEFORE_OPENING');
        }
        if (hasExamBeforeClosing && !dateConflictReasons.includes('DATE_CONFLICT:EXAM_BEFORE_CLOSING')) {
          dateConflictReasons.push('DATE_CONFLICT:EXAM_BEFORE_CLOSING');
        }
        if (hasFutureAnswerKeyDate && !dateConflictReasons.includes('DATE_CONFLICT:FUTURE_ANSWER_KEY_DATE')) {
          dateConflictReasons.push('DATE_CONFLICT:FUTURE_ANSWER_KEY_DATE');
        }
        if (hasAnswerKeyBeforeExam && !dateConflictReasons.includes('DATE_CONFLICT:ANSWER_KEY_BEFORE_EXAM')) {
          dateConflictReasons.push('DATE_CONFLICT:ANSWER_KEY_BEFORE_EXAM');
        }
        if (hasAnswerKeyBeforeOpening && !dateConflictReasons.includes('DATE_CONFLICT:ANSWER_KEY_BEFORE_OPENING')) {
          dateConflictReasons.push('DATE_CONFLICT:ANSWER_KEY_BEFORE_OPENING');
        }
        if (hasFutureResultDate && !dateConflictReasons.includes('DATE_CONFLICT:FUTURE_RESULT_DATE')) {
          dateConflictReasons.push('DATE_CONFLICT:FUTURE_RESULT_DATE');
        }
        if (hasResultBeforeExam && !dateConflictReasons.includes('DATE_CONFLICT:RESULT_BEFORE_EXAM')) {
          dateConflictReasons.push('DATE_CONFLICT:RESULT_BEFORE_EXAM');
        }
        if (hasResultBeforeOpening && !dateConflictReasons.includes('DATE_CONFLICT:RESULT_BEFORE_OPENING')) {
          dateConflictReasons.push('DATE_CONFLICT:RESULT_BEFORE_OPENING');
        }
        return res.status(400).json({
          success: false,
          error: 'EVIDENCE_VALIDATION_FAILED',
          message: 'Notification rejected due to invalid or chronologically reversed application/admit-card/exam/answer-key/result dates.',
          reasons: dateConflictReasons.length > 0 ? dateConflictReasons : ['MISSING_OR_INVALID_APPLICATION_DATES']
        });
      }

      // Step 2.142 & M-2145-2: Verify official result & answer-key URLs, protect existing verified results
      // against unverified overwrites, and never mark results published before Admin approval.
      const existingVerifiedResultUrl = String(existingDoc?.verifiedResultLink || existingDoc?.resultUrl || '').trim();
      const existingHasVerifiedResult = Boolean(
        existingDoc &&
        (existingDoc.resultPublished === true || existingDoc.resultVerified === true) &&
        validateVerifiedHttpsOfficialResultUrl(existingVerifiedResultUrl).valid
      );
      const hasRawResultUrlField = Object.prototype.hasOwnProperty.call(rawData, 'resultUrl') || Object.prototype.hasOwnProperty.call(rawData, 'verifiedResultLink');
      const submittedResultUrl = hasRawResultUrlField
        ? String((Object.prototype.hasOwnProperty.call(rawData, 'resultUrl') ? rawData.resultUrl : rawData.verifiedResultLink) ?? '').trim()
        : String(mergedContent.resultUrl || mergedContent.verifiedResultLink || '').trim();
      const submittedResultCheck = validateVerifiedHttpsOfficialResultUrl(submittedResultUrl);
      const hasVerifiedResultUrl = submittedResultCheck.valid;

      if (
        existingHasVerifiedResult &&
        (
          (hasRawResultUrlField && !hasVerifiedResultUrl) ||
          rawData.resultVerified === false ||
          (rawData.resultPublished === false && !hasVerifiedResultUrl) ||
          clientForcedUnverified ||
          clientForcedIntegrityIssue ||
          !canVerifyEvidence
        )
      ) {
        return res.status(400).json({
          success: false,
          error: 'VERIFIED_RESULT_OVERWRITE_BLOCKED',
          message: 'Existing verified official result data cannot be overwritten with empty, non-HTTPS, generic, or unverified result data.',
          reasons: Array.from(new Set([
            ...(clientForcedUnverified ? ['CLIENT_FORCED_UNVERIFIED'] : []),
            ...(clientForcedIntegrityIssue ? ['CLIENT_FORCED_INTEGRITY_ISSUE'] : []),
            ...(!hasVerifiedResultUrl && submittedResultCheck.reason ? [submittedResultCheck.reason] : []),
            ...verificationReasons
          ].filter(Boolean)))
        });
      }

      if (hasRawResultUrlField && submittedResultUrl && !hasVerifiedResultUrl) {
        return res.status(400).json({
          success: false,
          error: 'EVIDENCE_VALIDATION_FAILED',
          message: 'Official result URL must be a verified specific HTTPS official link (not HTTP or generic homepage/listing).',
          reasons: [submittedResultCheck.reason || 'RESULT_URL:GENERIC_OR_MISSING']
        });
      }

      const hasRawAnswerKeyUrlField = Object.prototype.hasOwnProperty.call(rawData, 'answerKeyUrl');
      const submittedAnswerKeyUrl = String(mergedContent.answerKeyUrl || '').trim();
      const submittedAnswerKeyCheck = validateVerifiedHttpsOfficialResultUrl(submittedAnswerKeyUrl);
      if (hasRawAnswerKeyUrlField && submittedAnswerKeyUrl && !submittedAnswerKeyCheck.valid) {
        return res.status(400).json({
          success: false,
          error: 'EVIDENCE_VALIDATION_FAILED',
          message: 'Official answer key URL must be a verified specific HTTPS official link (not HTTP or generic homepage/listing).',
          reasons: [submittedAnswerKeyCheck.reason.replace(/^RESULT_URL:/, 'ANSWER_KEY_URL:')]
        });
      }

      const isDirectAnswerKeyOnlySave = Boolean(
        (String(mergedContent.updateCategory || '').trim().toLowerCase() === 'answer_key' || Boolean(submittedAnswerKeyUrl)) &&
        !submittedResultUrl &&
        data.lifecycleStatus !== NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED &&
        rawData.resultPublished !== true
      );
      const isDirectResultPublicationIntent = Boolean(
        data.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED ||
        rawData.resultPublished === true ||
        (normalizedPostNoticeType === 'result_key' && !isDirectAnswerKeyOnlySave) ||
        Boolean(submittedResultUrl && (resultVal || hasRawResultUrlField || existingDoc?.resultPublished === true))
      );
      if (
        (
          data.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED ||
          rawData.resultPublished === true ||
          (isPublishedTarget && normalizedPostNoticeType === 'result_key' && !isDirectAnswerKeyOnlySave)
        ) &&
        !hasVerifiedResultUrl
      ) {
        return res.status(400).json({
          success: false,
          error: 'EVIDENCE_VALIDATION_FAILED',
          message: 'Verified specific HTTPS official result URL is required before marking RESULT_PUBLISHED. Retain EXAM_COMPLETED_RESULT_AWAITED until verified.',
          reasons: [submittedResultCheck.reason || 'RESULT_URL:GENERIC_OR_MISSING']
        });
      }

      // M-2147-3: Never allow contradictory unverified result publication (isVerified: false, missing
      // officialNotificationNumber, invalid source evidence, or clientForcedUnverified) on direct create/edit.
      if (
        isPublishedTarget &&
        isDirectResultPublicationIntent &&
        (!canVerifyOnCreate || !sourceIntegrityVerified || clientForcedUnverified || clientForcedIntegrityIssue)
      ) {
        const resultVerificationReasons = Array.from(new Set([
          ...(clientForcedUnverified ? ['CLIENT_FORCED_UNVERIFIED'] : []),
          ...(clientForcedIntegrityIssue ? ['CLIENT_FORCED_INTEGRITY_ISSUE'] : []),
          ...verificationReasons
        ].filter(Boolean)));
        return res.status(400).json({
          success: false,
          error: 'RESULT_VERIFICATION_REQUIRED',
          message: 'Official result cannot be published until full server-side source integrity and official notification evidence verification succeeds.',
          reasons: resultVerificationReasons.length > 0 ? resultVerificationReasons : ['MISSING_OFFICIAL_SOURCE_EVIDENCE']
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

      const isDirectResultIntent = isDirectResultPublicationIntent;
      const canMarkResultPublishedOnSave = Boolean(
        isPublishedTarget &&
        canVerifyOnCreate &&
        sourceIntegrityVerified &&
        !clientForcedUnverified &&
        !clientForcedIntegrityIssue &&
        hasVerifiedResultUrl &&
        !hasFutureResultDate &&
        !hasResultBeforeExam &&
        !hasResultBeforeOpening &&
        isDirectResultIntent
      );
      const effectivePublishedResultUrl = canMarkResultPublishedOnSave
        ? submittedResultCheck.url
        : (existingHasVerifiedResult && isPublishedTarget ? existingVerifiedResultUrl : '');
      const isResultPublishedAfterSave = Boolean(
        isPublishedTarget && (canMarkResultPublishedOnSave || existingHasVerifiedResult)
      );

      const enrichedPreviewForLifecycle = enrichNotificationWithDateStatus({
        ...mergedContent,
        ingestionStatus: targetIngestionStatus,
        isVerified: canVerifyOnCreate,
        resultUrl: effectivePublishedResultUrl || (hasVerifiedResultUrl ? submittedResultCheck.url : ''),
        verifiedResultLink: isResultPublishedAfterSave ? effectivePublishedResultUrl : '',
        resultPublished: isResultPublishedAfterSave,
        resultVerified: isResultPublishedAfterSave
      }, todayForSave);
      const resolvedLifecycleStatusOnSave = data.lifecycleStatus || (
        canMarkResultPublishedOnSave
          ? NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED
          : enrichedPreviewForLifecycle.lifecycleStatus
      );
      const isCancelledOnSave = resolvedLifecycleStatusOnSave === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED;

      // M-2145-2 & M-2147-3: Append-only resultHistory for direct Admin create/edit of published results & answer keys
      // (strictly gated on isPublishedTarget AND full server-side verification so unverified or pending saves
      // NEVER record verified publication entries in resultHistory).
      const directResultHistoryAdditions = [];
      if (
        isPublishedTarget &&
        !isCancelledOnSave &&
        canVerifyOnCreate &&
        sourceIntegrityVerified &&
        !clientForcedUnverified &&
        !clientForcedIntegrityIssue
      ) {
        if (canMarkResultPublishedOnSave) {
          const directResultEntry = buildResultHistoryEntry({
            type: 'result',
            date: resultVal,
            url: submittedResultCheck.url,
            sourceUrl: String(mergedContent.officialNotificationUrl || mergedContent.detailsLink || submittedResultCheck.url),
            fetchedAt: now.toISOString(),
            proposalId: '',
            approvedBy: adminActor,
            approvedAt: now,
            summary: existingDoc
              ? `Official result updated and verified by Admin (${adminActor})`
              : `Official result created and published by Admin (${adminActor})`
          });
          if (!hasDuplicateResultHistoryEntry(existingDoc?.resultHistory, directResultEntry)) {
            directResultHistoryAdditions.push(directResultEntry);
          }
        }
        if (
          submittedAnswerKeyCheck.valid &&
          (
            hasRawAnswerKeyUrlField ||
            Boolean(answerKeyVal) ||
            String(mergedContent.updateCategory || '').trim().toLowerCase() === 'answer_key'
          )
        ) {
          const directAkEntry = buildResultHistoryEntry({
            type: 'answer_key',
            date: answerKeyVal,
            url: submittedAnswerKeyCheck.url,
            sourceUrl: String(mergedContent.officialNotificationUrl || mergedContent.detailsLink || submittedAnswerKeyCheck.url),
            fetchedAt: now.toISOString(),
            proposalId: '',
            approvedBy: adminActor,
            approvedAt: now,
            summary: existingDoc
              ? `Official answer key updated by Admin (${adminActor})`
              : `Official answer key published by Admin (${adminActor})`
          });
          if (!hasDuplicateResultHistoryEntry(existingDoc?.resultHistory, directAkEntry)) {
            directResultHistoryAdditions.push(directAkEntry);
          }
        }
      }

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
        status: isCancelledOnSave ? 'cancelled' : resolvedStatus,
        lifecycleStatus: resolvedLifecycleStatusOnSave,
        examLifecycleStatus: enrichedPreviewForLifecycle.examLifecycleStatus,
        resultPending: canMarkResultPublishedOnSave ? false : Boolean(enrichedPreviewForLifecycle.resultPending),
        ...(isPublishedTarget
          ? (canMarkResultPublishedOnSave
            ? {
              resultUrl: submittedResultCheck.url,
              verifiedResultLink: submittedResultCheck.url,
              resultPublished: true,
              resultVerified: true
            }
            : (existingHasVerifiedResult
              ? {
                resultUrl: existingDoc.resultUrl || existingVerifiedResultUrl,
                verifiedResultLink: existingDoc.verifiedResultLink || existingVerifiedResultUrl,
                resultPublished: true,
                resultVerified: true
              }
              : {
                verifiedResultLink: '',
                resultPublished: false,
                resultVerified: false
              }))
          : {
            ...(hasVerifiedResultUrl ? { resultUrl: submittedResultCheck.url } : {}),
            verifiedResultLink: '',
            resultPublished: false,
            resultVerified: false
          }),
        ...(isCancelledOnSave ? { isArchived: true, archivedAt: now, archiveReason: 'EXAM_CANCELLED' } : {}),
        isVerified: canVerifyOnCreate,
        sourceIntegrityVerified: Boolean(isPublishedTarget ? sourceIntegrityVerified : canVerifyEvidence && sourceIntegrityVerified),
        applicationDatesVerified: Boolean(isPublishedTarget ? applicationDatesVerified : canVerifyEvidence && applicationDatesVerified),
        hasSourceIntegrityIssue: !sourceIntegrityVerified || clientForcedIntegrityIssue,
        needsOfficialSource: !evidenceEval.hasOfficialEvidence || rawData.needsOfficialSource === true,
        evidenceClassification: clientBlockedClassification || (!sourceIntegrityVerified
          ? 'NEEDS_OFFICIAL_SOURCE'
          : (canVerifyEvidence
            ? ((evidenceEval.isResultNotice || canMarkResultPublishedOnSave) ? 'VERIFIED_OFFICIAL_RESULT' : 'VERIFIED_OFFICIAL_NOTICE')
            : '')),
        evidenceVerifiedAt: canVerifyEvidence ? now : null,
        lastVerifiedAt: canVerifyEvidence ? now : (existingDoc?.lastVerifiedAt || null),
        verifiedBy: canVerifyEvidence ? adminActor : '',
        auditNote: normalizedAuditNote,
        updatedAt: now
      };

      // M-231-1: Synchronize Admin-edited fields into canonical proposal data, proposedFields, and changedFields
      // so approval and pending diff display ALWAYS use the latest Admin-saved values without losing unedited proposed fields.
      if (isExistingCorrigendumProposal) {
        const existingProposed = existingDoc.proposedFields && typeof existingDoc.proposedFields === 'object' && !Array.isArray(existingDoc.proposedFields)
          ? { ...existingDoc.proposedFields }
          : {};
        const prevSnapshot = existingDoc.previousValuesSnapshot && typeof existingDoc.previousValuesSnapshot === 'object'
          ? existingDoc.previousValuesSnapshot
          : {};
        const nextProposedFields = { ...existingProposed };
        const nextChangedSet = new Set(Array.isArray(existingDoc.changedFields) ? existingDoc.changedFields.filter(Boolean) : []);

        for (const [field, val] of Object.entries(data)) {
          if (!CORRIGENDUM_PROPOSAL_SYNC_FIELDS.has(field)) continue;
          if (!isNonEmptyProposalValue(val)) continue;
          const normalizedVal = typeof val === 'string' ? val.trim() : val;
          const prevVal = String(prevSnapshot[field] ?? '').trim();
          const existingTopVal = String(existingDoc[field] ?? '').trim();
          const wasAlreadyProposed = Object.prototype.hasOwnProperty.call(existingProposed, field) || nextChangedSet.has(field);
          if (wasAlreadyProposed || String(normalizedVal) !== existingTopVal || (prevVal && String(normalizedVal) !== prevVal)) {
            nextProposedFields[field] = normalizedVal;
            nextChangedSet.add(field);
          }
        }

        // Preserve any valid unedited proposedFields on the canonical top-level proposal document too
        for (const [field, propVal] of Object.entries(nextProposedFields)) {
          if (
            CORRIGENDUM_PROPOSAL_SYNC_FIELDS.has(field) &&
            isNonEmptyProposalValue(propVal) &&
            !isNonEmptyProposalValue(updatePayload[field]) &&
            !isNonEmptyProposalValue(existingDoc[field])
          ) {
            updatePayload[field] = propVal;
          }
        }

        updatePayload.proposedFields = nextProposedFields;
        updatePayload.changedFields = Array.from(nextChangedSet);
      }

      const savePushOps = {
        revisionHistory: { $each: [auditEntry], $slice: -20 },
        ...(directResultHistoryAdditions.length > 0
          ? { resultHistory: { $each: directResultHistoryAdditions, $slice: -20 } }
          : {})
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
            $push: savePushOps
          },
          { returnDocument: 'after' }
        );
        if (!result) {
          return res.status(409).json({
            success: false,
            error: 'CONCURRENT_MODIFICATION_CONFLICT',
            message: 'Notification changed concurrently (e.g. quarantined, rejected, or updated). Refresh and retry.'
          });
        }
      } else {
        // L-2147-1: Atomic create path anchored on unique index { id: effectiveId } (deterministic for ID-less
        // creates, explicit for ID-bearing creates) so concurrent identical creates resolve atomically via E11000 -> 409.
        const atomicCreateFilter = {
          id: effectiveId,
          ingestionStatus: {
            $nin: [
              'quarantined',
              'rejected',
              'merging_corrigendum',
              'merged_corrigendum',
              'archived',
              'draft',
              'pending_review',
              'update_review_pending'
            ]
          },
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
              $push: savePushOps
            },
            { upsert: true, returnDocument: 'after' }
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

  // H-2143-2 & M-2143-1: Shared strict published allowlist, optimistic revision guard, and trusted QA delete helpers
  const PUBLISHED_ONLY_FILTER = {
    $or: [
      { ingestionStatus: 'published' },
      { ingestionStatus: { $exists: false } },
      { ingestionStatus: null },
      { ingestionStatus: '' }
    ]
  };
  const NO_QUARANTINE_FILTER = {
    $or: [
      { quarantineReason: '' },
      { quarantineReason: null },
      { quarantineReason: { $exists: false } }
    ]
  };
  const NO_PARENT_PROPOSAL_FILTER = {
    $or: [
      { parentNotificationId: '' },
      { parentNotificationId: null },
      { parentNotificationId: { $exists: false } }
    ]
  };
  const buildOptimisticRevisionGuard = (doc) => {
    const rev = Number(doc?.revisionCount ?? 0);
    return rev === 0
      ? { $or: [{ revisionCount: 0 }, { revisionCount: { $exists: false } }] }
      : { revisionCount: rev };
  };
  const TRUSTED_QA_ID_RE = /^AKSEV-QA-\d{3,6}-[A-Z0-9][A-Z0-9_-]{0,60}$/;
  const isTrustedQaCleanupTarget = (recordId, existingDoc = null) => {
    const cleanId = String(recordId || '').trim();
    if (!TRUSTED_QA_ID_RE.test(cleanId)) return false;
    if (!existingDoc) return true;
    if (String(existingDoc.id || '').trim() !== cleanId) return false;
    const ingestionSrc = String(existingDoc.ingestionSource || '').trim().toLowerCase();
    if (ingestionSrc.startsWith('scraper_')) return false;
    return true;
  };
  const hasExplicitPermanentDeleteApproval = (req) => Boolean(
    req?.query?.confirmPermanentDelete === 'true' ||
    req?.body?.confirmPermanentDelete === true ||
    String(req?.headers?.['x-confirm-permanent-delete'] || '').trim().toLowerCase() === 'true'
  );

  // 5A. Archive Notification Non-Destructively (Admin Only — strict published allowlist, atomic guard, preserves audit history)
  app.post('/api/notifications/:id/archive', async (req, res) => {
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

      // H-2143-2: Strict published-state allowlist — never archive quarantined, rejected, pending, merging, or merged records
      if (existing.ingestionStatus === 'quarantined' || String(existing.quarantineReason || '').trim()) {
        return res.status(400).json({
          success: false,
          error: 'QUARANTINED_RECORD_CANNOT_BE_ARCHIVED',
          message: 'Quarantined notifications cannot be archived. Remediate or reject through the Quarantine queue.'
        });
      }
      if (existing.ingestionStatus === 'rejected') {
        return res.status(400).json({
          success: false,
          error: 'REJECTED_RECORD_CANNOT_BE_ARCHIVED',
          message: 'Rejected notifications cannot be archived.'
        });
      }
      if (existing.ingestionStatus === 'merging_corrigendum') {
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_CORRIGENDUM_APPROVAL',
          message: 'Corrigendum proposal is currently being merged and cannot be archived.'
        });
      }
      if (existing.ingestionStatus === 'merged_corrigendum') {
        return res.status(400).json({
          success: false,
          error: 'CORRIGENDUM_ALREADY_MERGED',
          message: 'Merged corrigendum records cannot be re-archived.'
        });
      }
      if (!isPublishedCorrigendumParent(existing) || String(existing.parentNotificationId || '').trim()) {
        return res.status(400).json({
          success: false,
          error: 'ARCHIVE_REQUIRES_PUBLISHED_RECORD',
          message: `Only published standalone notifications can be archived (current status: '${existing.ingestionStatus || 'unknown'}').`
        });
      }

      const today = getKolkataToday();
      // H-2143-2: Idempotency guard — prevent duplicate manual_archive revision entries
      if (existing.isArchived === true) {
        return res.json({
          success: true,
          archived: true,
          alreadyArchived: true,
          message: `Notification ${existing.id} is already archived (audit trail preserved).`,
          notification: enrichNotificationWithDateStatus(existing, today)
        });
      }

      const enriched = enrichNotificationWithDateStatus(existing, today);
      const forceArchive = req.body?.forceArchive === true;

      if (
        (enriched.resultPending === true || enriched.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED) &&
        !forceArchive
      ) {
        return res.status(400).json({
          success: false,
          error: 'ARCHIVE_BLOCKED_RESULT_PENDING',
          message: 'Result-pending examinations must remain active in Admin tracking until the official result is published (or explicitly pass forceArchive: true).'
        });
      }

      // H-2143-2: Protect ALL genuinely open applications, including unverified-source records with future closing dates
      const isGenuinelyOpenApplication = Boolean(
        enriched.isActiveApplication === true ||
        (
          enriched.appStatus?.isOpen === true &&
          enriched.appStatus?.isExpired !== true &&
          !enriched.isCancelled &&
          !enriched.isPostponed
        )
      );
      if (isGenuinelyOpenApplication && !forceArchive) {
        return res.status(400).json({
          success: false,
          error: 'ARCHIVE_BLOCKED_ACTIVE_APPLICATION',
          message: 'Active open applications cannot be archived before their closing date passes (or explicitly pass forceArchive: true).'
        });
      }

      const now = new Date();
      const reason = sanitizeAuditNote(req.body?.reason) || 'ADMIN_ARCHIVED';
      const prevSnap = extractSnapshotValues(existing);
      const isCancelledBeforeArchive = Boolean(
        existing.status === 'cancelled' ||
        String(existing.lifecycleStatus || '').trim().toUpperCase() === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED ||
        existing.examCancelled === true
      );
      const capturedPreArchiveState = {
        status: isCancelledBeforeArchive ? 'cancelled' : (existing.status || 'active'),
        lifecycleStatus: isCancelledBeforeArchive
          ? NOTIFICATION_LIFECYCLE_STATUS.CANCELLED
          : (existing.lifecycleStatus || enriched.lifecycleStatus),
        isExpired: Boolean(existing.isExpired),
        examCancelled: Boolean(existing.examCancelled || isCancelledBeforeArchive)
      };
      const revEntry = {
        revisionNo: (existing.revisionCount || 0) + 1,
        revisedAt: now,
        changeType: 'manual_archive',
        triggerSource: 'admin_panel',
        verifiedDocUrl: String(existing.officialPdfUrl || existing.detailsLink || ''),
        summary: `Archived non-destructively by Admin (${adminActor}): ${reason}`,
        changedFields: ['isArchived', 'archivedAt', 'archiveReason', 'isExpired'],
        previousValues: prevSnap,
        newValues: prevSnap,
        actor: adminActor
      };

      const atomicArchiveFilter = {
        id: existing.id,
        isArchived: { $ne: true },
        $and: [
          PUBLISHED_ONLY_FILTER,
          NO_QUARANTINE_FILTER,
          NO_PARENT_PROPOSAL_FILTER,
          buildOptimisticRevisionGuard(existing)
        ]
      };

      const archivedDoc = await Notification.findOneAndUpdate(
        atomicArchiveFilter,
        {
          $set: {
            isArchived: true,
            archivedAt: now,
            archivedBy: adminActor,
            archiveReason: reason,
            preArchiveState: capturedPreArchiveState,
            isExpired: true,
            status: isCancelledBeforeArchive ? 'cancelled' : 'closed',
            lifecycleStatus: isCancelledBeforeArchive
              ? NOTIFICATION_LIFECYCLE_STATUS.CANCELLED
              : (existing.lifecycleStatus || enriched.lifecycleStatus),
            examLifecycleStatus: enriched.examLifecycleStatus,
            resultPending: Boolean(enriched.resultPending),
            updatedAt: now
          },
          $inc: { revisionCount: 1 },
          $push: { revisionHistory: { $each: [revEntry], $slice: -20 } }
        },
        { returnDocument: 'after' }
      );

      if (!archivedDoc) {
        const latest = await Notification.findOne({ id: existing.id }).lean();
        if (latest && latest.isArchived === true && isPublishedCorrigendumParent(latest)) {
          return res.json({
            success: true,
            archived: true,
            alreadyArchived: true,
            message: `Notification ${existing.id} is already archived (audit trail preserved).`,
            notification: enrichNotificationWithDateStatus(latest, today)
          });
        }
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_ARCHIVE_CONFLICT',
          message: 'Notification state changed concurrently during archive. Refresh and retry.'
        });
      }

      const obj = archivedDoc.toObject ? archivedDoc.toObject() : archivedDoc;
      return res.json({
        success: true,
        archived: true,
        message: `Notification ${existing.id} archived non-destructively (audit trail preserved).`,
        notification: enrichNotificationWithDateStatus(obj, today)
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: 'ARCHIVE_ERROR', message: err.message });
    }
  });

  // 5B. Reversible Restore from Archive (Admin Only — strict published allowlist, atomic guard, preserves CANCELLED)
  app.post('/api/notifications/:id/restore', async (req, res) => {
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

      // H-2143-2: Strict published-state allowlist — NEVER activate quarantined, rejected, pending, merging, or merged records
      if (existing.ingestionStatus === 'quarantined' || String(existing.quarantineReason || '').trim()) {
        return res.status(400).json({
          success: false,
          error: 'QUARANTINED_RECORD_CANNOT_BE_RESTORED',
          message: 'Quarantined notifications cannot be restored directly. Remediate evidence to pending_review first.'
        });
      }
      if (existing.ingestionStatus === 'rejected') {
        return res.status(400).json({
          success: false,
          error: 'REJECTED_RECORD_CANNOT_BE_RESTORED',
          message: 'Rejected notifications cannot be restored via archive restore.'
        });
      }
      if (existing.ingestionStatus === 'merging_corrigendum') {
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_CORRIGENDUM_APPROVAL',
          message: 'Corrigendum proposal is currently being merged and cannot be restored.'
        });
      }
      if (existing.ingestionStatus === 'merged_corrigendum') {
        return res.status(400).json({
          success: false,
          error: 'CORRIGENDUM_ALREADY_MERGED',
          message: 'Archived merged_corrigendum records cannot be restored or activated.'
        });
      }
      if (!isPublishedCorrigendumParent(existing) || String(existing.parentNotificationId || '').trim()) {
        return res.status(400).json({
          success: false,
          error: 'NON_PUBLISHED_RECORD_CANNOT_BE_RESTORED',
          message: `Only published archived notifications can be restored (current status: '${existing.ingestionStatus || 'unknown'}').`
        });
      }

      const isCurrentlyArchived = Boolean(
        existing.isArchived === true ||
        String(existing.lifecycleStatus || '').trim().toUpperCase() === RECRUITMENT_AUDIT_STATUS.ARCHIVED ||
        existing.status === 'archived'
      );
      if (!isCurrentlyArchived) {
        return res.status(400).json({
          success: false,
          error: 'RECORD_NOT_ARCHIVED',
          message: 'This notification is not archived and does not require restoration.'
        });
      }

      const now = new Date();
      const today = getKolkataToday(now);
      const reason = sanitizeAuditNote(req.body?.reason) || 'ADMIN_RESTORED_FROM_ARCHIVE';
      const prior = existing.preArchiveState && typeof existing.preArchiveState === 'object'
        ? existing.preArchiveState
        : {};
      const wasCancelled = Boolean(
        existing.status === 'cancelled' ||
        String(existing.lifecycleStatus || '').trim().toUpperCase() === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED ||
        existing.examCancelled === true ||
        prior.status === 'cancelled' ||
        String(prior.lifecycleStatus || '').trim().toUpperCase() === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED ||
        prior.examCancelled === true
      );
      const restoredStatus = wasCancelled
        ? 'cancelled'
        : (prior.status && !['archived', 'quarantined', 'rejected'].includes(prior.status) ? prior.status : 'active');
      const restoredLifecycleHint = wasCancelled
        ? NOTIFICATION_LIFECYCLE_STATUS.CANCELLED
        : (prior.lifecycleStatus && prior.lifecycleStatus !== 'ARCHIVED' ? prior.lifecycleStatus : '');

      const candidateRestored = {
        ...existing,
        isArchived: false,
        archivedAt: null,
        archiveReason: '',
        preArchiveState: null,
        isExpired: wasCancelled ? true : false,
        status: restoredStatus,
        lifecycleStatus: restoredLifecycleHint,
        ...(wasCancelled ? { examCancelled: true } : {})
      };
      const enrichedRestored = enrichNotificationWithDateStatus(candidateRestored, today);
      const finalLifecycleStatus = wasCancelled
        ? NOTIFICATION_LIFECYCLE_STATUS.CANCELLED
        : enrichedRestored.lifecycleStatus;
      const finalExamLifecycleStatus = wasCancelled
        ? 'EXAM_CANCELLED'
        : enrichedRestored.examLifecycleStatus;
      const finalIsExpired = wasCancelled ? true : Boolean(enrichedRestored.isExpired);
      const finalResultPending = wasCancelled ? false : Boolean(enrichedRestored.resultPending);

      const prevSnap = extractSnapshotValues(existing);
      const revEntry = {
        revisionNo: (existing.revisionCount || 0) + 1,
        revisedAt: now,
        changeType: 'manual_restore',
        triggerSource: 'admin_panel',
        verifiedDocUrl: String(existing.officialPdfUrl || existing.detailsLink || ''),
        summary: `Restored reversibly from archive by Admin (${adminActor}): ${reason}`,
        changedFields: ['isArchived', 'archivedAt', 'archiveReason', 'status', 'lifecycleStatus', 'restoredAt', 'restoredBy'],
        previousValues: {
          ...prevSnap,
          isArchived: Boolean(existing.isArchived),
          status: existing.status || '',
          lifecycleStatus: existing.lifecycleStatus || ''
        },
        newValues: {
          ...prevSnap,
          isArchived: false,
          status: restoredStatus,
          lifecycleStatus: finalLifecycleStatus
        },
        actor: adminActor
      };

      const atomicRestoreFilter = {
        id: existing.id,
        $and: [
          PUBLISHED_ONLY_FILTER,
          NO_QUARANTINE_FILTER,
          NO_PARENT_PROPOSAL_FILTER,
          buildOptimisticRevisionGuard(existing),
          {
            $or: [
              { isArchived: true },
              { lifecycleStatus: RECRUITMENT_AUDIT_STATUS.ARCHIVED },
              { status: 'archived' }
            ]
          }
        ]
      };

      const restoredDoc = await Notification.findOneAndUpdate(
        atomicRestoreFilter,
        {
          $set: {
            isArchived: false,
            archivedAt: null,
            archivedBy: '',
            archiveReason: '',
            preArchiveState: null,
            restoredAt: now,
            restoredBy: adminActor,
            isExpired: finalIsExpired,
            status: restoredStatus,
            lifecycleStatus: finalLifecycleStatus,
            examLifecycleStatus: finalExamLifecycleStatus,
            resultPending: finalResultPending,
            ...(wasCancelled ? { examCancelled: true } : {}),
            updatedAt: now
          },
          $inc: { revisionCount: 1 },
          $push: { revisionHistory: { $each: [revEntry], $slice: -20 } }
        },
        { returnDocument: 'after' }
      );

      if (!restoredDoc) {
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_RESTORE_CONFLICT',
          message: 'Notification state changed concurrently during restore. Refresh and retry.'
        });
      }

      const obj = restoredDoc.toObject ? restoredDoc.toObject() : restoredDoc;
      return res.json({
        success: true,
        restored: true,
        message: `Notification ${existing.id} restored from archive with full audit history preserved.`,
        notification: enrichNotificationWithDateStatus(obj, today)
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: 'RESTORE_ERROR', message: err.message });
    }
  });

  // 5. Delete Notification (Admin Only — strict permanent-delete guard, merging/merged protection, trusted QA identity only)
  app.delete('/api/notifications/:id', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
      }
      const existing = await Notification.findOne({ id: req.params.id }).lean();

      // M-2143-1: Protect merged_corrigendum and merging_corrigendum records unconditionally on DELETE
      if (existing?.ingestionStatus === 'merged_corrigendum') {
        return res.status(400).json({
          success: false,
          error: 'CORRIGENDUM_ALREADY_MERGED',
          message: 'Merged corrigendum audit records cannot be deleted.'
        });
      }
      if (existing?.ingestionStatus === 'merging_corrigendum') {
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_CORRIGENDUM_APPROVAL',
          message: 'Corrigendum proposal is currently being merged and cannot be deleted.'
        });
      }

      // M-2143-1: QA exemption relies ONLY on trusted server/QA identity, NEVER user/scraper-controlled titles
      const isQaTestRecord = isTrustedQaCleanupTarget(req.params.id, existing);
      const hasExplicitDeleteApproval = hasExplicitPermanentDeleteApproval(req);
      if (existing && !isQaTestRecord && !hasExplicitDeleteApproval) {
        return res.status(400).json({
          success: false,
          error: 'EXPLICIT_DELETE_APPROVAL_REQUIRED',
          message: 'Permanent deletion of real recruitment notifications requires explicit approval (confirmPermanentDelete=true or x-confirm-permanent-delete: true). Use POST /api/notifications/:id/archive to retain history.'
        });
      }
      const delRes = await Notification.deleteMany({
        id: req.params.id,
        ingestionStatus: { $nin: ['merging_corrigendum', 'merged_corrigendum'] }
      });
      if (existing && (delRes?.deletedCount ?? 0) === 0) {
        const latest = await Notification.findOne({ id: req.params.id }).lean();
        if (latest?.ingestionStatus === 'merged_corrigendum') {
          return res.status(400).json({
            success: false,
            error: 'CORRIGENDUM_ALREADY_MERGED',
            message: 'Merged corrigendum audit records cannot be deleted.'
          });
        }
        if (latest?.ingestionStatus === 'merging_corrigendum') {
          return res.status(409).json({
            success: false,
            error: 'CONCURRENT_CORRIGENDUM_APPROVAL',
            message: 'Corrigendum proposal transitioned to merging_corrigendum and cannot be deleted.'
          });
        }
      }
      res.json({ success: true, deleted: true, message: `Notification ${req.params.id} deleted` });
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
      const includeDistricts = String(getRequestParam(req, 'includeDistricts') || '').trim().toLowerCase() === 'true';
      const dryRun = getRequestParam(req, 'dryRun');
      const enqueueOnly = getRequestParam(req, 'enqueueOnly');
      const action = getRequestParam(req, 'action');
      const maxSources = getRequestParam(req, 'maxSources');
      const rawOffset = getRequestParam(req, 'offset');

      // Route 6A: Worker processing action (?action=work or ?action=worker_tick)
      if (action === 'work' || action === 'worker_tick') {
        return await executeWorkerTickRequest(req, res, { isSecretValid });
      }

      const dryRunCheck = resolveDryRunParam(req);
      if (!dryRunCheck.valid) {
        return res.status(dryRunCheck.status).json(dryRunCheck.body);
      }
      const previewCheck = resolveDisabledDistrictPreviewRequest(req, {
        dryRunCheck,
        includeDistricts,
        sourceKey
      });
      if (!previewCheck.valid) return res.status(previewCheck.status).json(previewCheck.body);
      const sourceCheck = resolveValidatedSourceKey(sourceKey, {
        includeDistricts,
        allowDisabledDistrictPreview: previewCheck.enabled
      });
      if (!sourceCheck.valid) {
        return res.status(sourceCheck.status).json(sourceCheck.body);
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
        includeDistricts,
        allowDisabledDistrictPreview: previewCheck.enabled,
        includePreviewItems: previewCheck.enabled,
        sourceOffset: Number.isInteger(parsedOffset) && parsedOffset >= 0 ? parsedOffset : undefined,
        dryRun: isDryRunRequest,
        maxSources: Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : undefined,
        triggerType: isSecretValid ? 'external_cron' : 'manual_admin',
        env: buildEnforcedNoAutoPublishEnv(env),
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
      const now = new Date();
      const staleCutoff = new Date(now.getTime() - effectiveMergingClaimStaleMs);
      const pendingList = await Notification.find(buildPendingQueueFilter(staleCutoff))
        .sort({ updatedAt: -1, _id: -1 })
        .maxTimeMS(4000)
        .lean();

      const enriched = (pendingList || []).map((item) => {
        const base = enrichNotificationWithDateStatus(item, today);
        const isUpdateProposal = Boolean(String(item?.parentNotificationId || '').trim());
        const isStaleMerging = item?.ingestionStatus === 'merging_corrigendum';
        const isDateCorrectionPending = Boolean(
          isUpdateProposal ||
          base.needsDateVerification ||
          ['date_correction', 'deadline_extension', 'result_announcement', 'answer_key', 'admit_card', 'postponement', 'cancellation'].includes(String(item?.updateCategory || '').trim().toLowerCase())
        );
        return {
          ...base,
          approvalQueueState: isStaleMerging
            ? 'STALE_MERGE_RECOVERY_PENDING'
            : (item?.approvalQueueState || (isUpdateProposal ? 'UPDATE_REVIEW_PENDING' : 'PENDING')),
          isUpdateProposal,
          isNewPending: !isUpdateProposal,
          isDateCorrectionPending,
          updateCategory: item?.updateCategory || (isUpdateProposal ? 'corrigendum' : 'new_notification'),
          staleMergeRecoveryNeeded: isStaleMerging,
          fieldDiffs: isUpdateProposal ? buildPendingFieldDiffs(item) : []
        };
      });

      const type = String(req.query?.type || 'all').toLowerCase();
      let filtered = enriched;
      if (type === 'current') {
        filtered = enriched.filter((n) => n.isNotificationActive && !n.needsDateVerification);
      } else if (type === 'expired' || type === 'expired_pending') {
        filtered = enriched.filter((n) => !n.isNotificationActive);
      } else if (type === 'missing_date') {
        filtered = enriched.filter((n) => n.needsDateVerification);
      } else if (type === 'new_pending' || type === 'new') {
        filtered = enriched.filter((n) => n.isNewPending);
      } else if (type === 'date_corrections' || type === 'updates') {
        filtered = enriched.filter((n) => n.isDateCorrectionPending);
      }

      const currentCount = enriched.filter((n) => n.isNotificationActive && !n.needsDateVerification).length;
      const expiredCount = enriched.filter((n) => !n.isNotificationActive).length;
      const missingDateCount = enriched.filter((n) => n.needsDateVerification).length;
      const newPendingCount = enriched.filter((n) => n.isNewPending).length;
      const dateCorrectionPendingCount = enriched.filter((n) => n.isDateCorrectionPending).length;

      res.json({
        success: true,
        count: filtered.length,
        totalPending: enriched.length,
        currentCount,
        expiredCount,
        missingDateCount,
        newPendingCount,
        dateCorrectionPendingCount,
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
        { returnDocument: 'after' }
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

      if (existing.ingestionStatus === 'merged_corrigendum') {
        return res.status(400).json({
          success: false,
          error: 'CORRIGENDUM_ALREADY_MERGED',
          message: 'This update proposal has already been merged into its parent notification.'
        });
      }

      const now = new Date();
      const isMergingCorrigendum = existing.ingestionStatus === 'merging_corrigendum';
      const staleMerging = isMergingCorrigendum
        ? isStaleMergingClaim(existing, now.getTime(), effectiveMergingClaimStaleMs)
        : false;
      const staleCutoff = new Date(now.getTime() - effectiveMergingClaimStaleMs);

      if (isMergingCorrigendum && !staleMerging) {
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_CORRIGENDUM_APPROVAL',
          message: 'This update proposal is currently being approved by another request. Refresh and check status.'
        });
      }

      // Corrigendum / Change Proposal Approval: merge non-destructively into parentNotificationId
      // while preserving parent's previous values in revisionHistory (zero duplicate public cards)
      const parentId = String(existing.parentNotificationId || '').trim();
      if (isMergingCorrigendum && !parentId) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_STALE_CORRIGENDUM_STATE',
          message: 'Stale merging_corrigendum record is missing parentNotificationId and cannot be published standalone.'
        });
      }

      // H-229-1: Strict status allowlist for Admin approval — only pending_review / update_review_pending
      // (or stale merging_corrigendum with parentId) may enter the approval pipeline.
      // Rejects archived, draft, published, or any other non-pending status fail-closed.
      const APPROVABLE_PENDING_STATUSES = new Set(['pending_review', 'update_review_pending']);
      if (!isMergingCorrigendum && !APPROVABLE_PENDING_STATUSES.has(existing.ingestionStatus)) {
        return res.status(400).json({
          success: false,
          error: 'RECORD_NOT_APPROVABLE',
          message: `Notification in '${existing.ingestionStatus || 'unknown'}' status is not eligible for Admin approval. Only pending_review or update_review_pending records may be approved.`
        });
      }

      if (parentId) {
        const parentDoc = await Notification.findOne({ id: parentId }).lean();
        if (!parentDoc) {
          return res.status(404).json({
            success: false,
            error: 'PARENT_NOTIFICATION_NOT_FOUND',
            message: `Parent notification '${parentId}' no longer exists. An orphan update proposal cannot be published standalone.`
          });
        }

        const today = getKolkataToday();

        // M-227-2: Idempotent crash-recovery check — if parent revisionHistory already recorded this proposalId,
        // archive the proposal cleanly to merged_corrigendum without duplicating revision entries or re-modifying parent.
        if (parentAlreadyAppliedCorrigendumProposal(parentDoc, existing.id)) {
          const finalizeFilter = staleMerging
            ? {
                id: existing.id,
                ingestionStatus: 'merging_corrigendum',
                corrigendumResolved: { $ne: true },
                ...buildStaleMergingCutoffFilter(staleCutoff)
              }
            : {
                id: existing.id,
                ingestionStatus: { $in: ['pending_review', 'update_review_pending'] },
                corrigendumResolved: { $ne: true }
              };
          const finalizedProposal = await Notification.findOneAndUpdate(
            finalizeFilter,
            {
              $set: {
                ingestionStatus: 'merged_corrigendum',
                approvalQueueState: 'APPROVED',
                corrigendumResolved: true,
                mergingClaimedAt: null,
                mergingClaimToken: '',
                autoPublished: false,
                verifiedBy: adminActor,
                updatedAt: now
              }
            },
            { returnDocument: 'after' }
          );
          if (!finalizedProposal) {
            return res.status(409).json({
              success: false,
              error: 'CONCURRENT_CORRIGENDUM_APPROVAL',
              message: 'This update proposal was already finalized or is being processed concurrently. Refresh and check status.'
            });
          }
          return res.json({
            success: true,
            mergedIntoParent: true,
            recoveredStaleMerge: true,
            idempotentRecovery: true,
            parentId: parentDoc.id,
            proposalId: existing.id,
            changedFields: Array.isArray(existing.changedFields) ? existing.changedFields : [],
            message: '✅ Recovered stale corrigendum approval idempotently: parent already recorded this proposal revision; archived without duplicating history.',
            notification: enrichNotificationWithDateStatus(parentDoc, today)
          });
        }

        // M-227-1: Strict published-parent allowlist (rejects archived, cancelled, pending, merging, merged, rejected, quarantined, or non-published parents)
        if (!isEligibleForCorrigendumMergeParent(parentDoc)) {
          const displayStatus = String(parentDoc.quarantineReason || '').trim()
            ? `${parentDoc.ingestionStatus || 'unknown'} (quarantined: ${String(parentDoc.quarantineReason).trim()})`
            : String(parentDoc.ingestionStatus || 'unknown');
          return res.status(400).json({
            success: false,
            error: 'PARENT_NOT_PUBLISHABLE',
            message: `Parent notification '${parentId}' is currently '${displayStatus}' and is not an active published record eligible for corrigendum merge.`
          });
        }

        // M-231-1: Use the single canonical effective proposal view so Admin-edited top-level values
        // are NEVER overwritten by stale proposedFields while valid unedited proposedFields remain preserved.
        const candidateForMerge = resolveEffectiveCorrigendumProposal(existing);
        const { merged, changedFields, previousValues } = buildNonDestructiveMerge(parentDoc, candidateForMerge);
        const effectiveMergedParent = {
          ...parentDoc,
          ...merged,
          ingestionStatus: 'published'
        };

        // C-226-1 & M-227-3: Enforce hard-unsafe URL, registered source-domain, generic-source, and date validation BEFORE touching DB
        const mergeValidation = validateRecordForAdminApproval(
          effectiveMergedParent,
          parentDoc.sourceKey || existing.sourceKey || ''
        );
        if (!mergeValidation.ok) {
          return res.status(mergeValidation.status).json({
            success: false,
            error: mergeValidation.error,
            message: mergeValidation.message,
            reasons: mergeValidation.reasons
          });
        }

        // M-2147-3: Evaluate server-side source integrity & official evidence BEFORE claiming/updating DB
        // so contradictory unverified result publications are ALWAYS blocked while keeping both parent
        // and proposal cleanly in Admin review without modifying resultHistory.
        const parentVerifiedResultUrl = String(parentDoc.verifiedResultLink || parentDoc.resultUrl || '').trim();
        const parentHasVerifiedResult = Boolean(
          (parentDoc.resultPublished === true || parentDoc.resultVerified === true) &&
          validateVerifiedHttpsOfficialResultUrl(parentVerifiedResultUrl).valid
        );
        const mergedResultUrl = String(merged.resultUrl || merged.verifiedResultLink || candidateForMerge.resultUrl || candidateForMerge.verifiedResultLink || '').trim();
        const mergedResultCheck = validateVerifiedHttpsOfficialResultUrl(mergedResultUrl);
        const requestedMergedLifecycle = String(merged.lifecycleStatus || candidateForMerge.lifecycleStatus || '').trim().toUpperCase();
        const candidateUpdateCatLower = String(candidateForMerge.updateCategory || '').trim().toLowerCase();
        const candidateNoticeTypeLower = String(candidateForMerge.noticeType || '').trim().toLowerCase();
        const mergedAnswerKeyUrl = String(merged.answerKeyUrl || candidateForMerge.answerKeyUrl || '').trim();
        const mergedAnswerKeyCheck = validateVerifiedHttpsOfficialResultUrl(mergedAnswerKeyUrl);
        const isMergeAnswerKeyOnly = Boolean(
          (candidateUpdateCatLower === 'answer_key' || Boolean(mergedAnswerKeyUrl)) &&
          !mergedResultUrl &&
          requestedMergedLifecycle !== NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED &&
          candidateForMerge.resultPublished !== true
        );
        const isMergeResultAttempt = Boolean(
          requestedMergedLifecycle === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED ||
          candidateForMerge.resultPublished === true ||
          candidateUpdateCatLower === 'result_announcement' ||
          (candidateNoticeTypeLower === 'result_key' && !isMergeAnswerKeyOnly) ||
          Boolean(merged.resultDate) ||
          Boolean(mergedResultUrl && mergedResultUrl !== parentVerifiedResultUrl)
        );
        const mergedEvalCandidate = {
          ...effectiveMergedParent,
          ...(isMergeResultAttempt && mergedResultCheck.valid && (!String(effectiveMergedParent.noticeType || '').trim() || !String(effectiveMergedParent.applyLink || '').trim())
            ? { noticeType: 'result_key' }
            : {}),
          ingestionStatus: 'published'
        };
        const mergedVerification = evaluateNotificationVerificationFlags(
          mergedEvalCandidate,
          { allowPromotionEvaluation: true, allowVerifiedDocState: true }
        );
        const isMergedResultLike = Boolean(mergedVerification.isResultNotice || (isMergeResultAttempt && mergedResultCheck.valid));
        const mergedDetailsPolicy = evaluateOfficialNoticeDetailsUrlPolicy(String(effectiveMergedParent.detailsLink || '').trim());
        const mergedApplyPolicy = !isMergedResultLike
          ? evaluateDirectApplyUrlPolicy(String(effectiveMergedParent.applyLink || '').trim())
          : { valid: true, reason: '' };
        const mergedSourceIntegrityVerified = Boolean(
          mergedVerification.sourceIntegrityVerified &&
          mergedDetailsPolicy.valid &&
          (isMergedResultLike || mergedApplyPolicy.valid)
        );
        const mergedApplicationDatesVerified = Boolean(
          mergedSourceIntegrityVerified && mergedVerification.applicationDatesVerified
        );
        const mergedCanVerify = isMergedResultLike
          ? Boolean(mergedSourceIntegrityVerified)
          : Boolean(mergedSourceIntegrityVerified && mergedApplicationDatesVerified);

        if (isMergeResultAttempt && (!mergedResultCheck.valid || !mergedCanVerify || !mergedSourceIntegrityVerified)) {
          const mergeResultReasons = Array.from(new Set([
            ...(!mergedResultCheck.valid && mergedResultCheck.reason ? [mergedResultCheck.reason] : []),
            ...(mergedVerification.reasons || []),
            ...(!mergedDetailsPolicy.valid && mergedDetailsPolicy.reason ? [mergedDetailsPolicy.reason] : []),
            ...(!isMergedResultLike && !mergedApplyPolicy.valid && mergedApplyPolicy.reason ? [mergedApplyPolicy.reason] : [])
          ].filter(Boolean)));
          return res.status(400).json({
            success: false,
            error: 'APPROVAL_BLOCKED_UNVERIFIED_RESULT',
            message: 'Result corrigendum approval blocked: parent and proposed result require full server-side source integrity and official notification evidence verification before publishing a result. Proposal remains in Admin review.',
            reasons: mergeResultReasons.length > 0 ? mergeResultReasons : ['MISSING_OFFICIAL_SOURCE_EVIDENCE']
          });
        }

        // H-226-1, M-227-2 & M-229-1: Atomically claim pending proposal (or safely re-claim stale merging_corrigendum)
        // with a unique per-claim fencing token (mergingClaimToken) so a stalled worker can NEVER clobber a newer claim.
        const claimToken = crypto.randomUUID();
        const claimFilter = staleMerging
          ? {
              id: existing.id,
              ingestionStatus: 'merging_corrigendum',
              corrigendumResolved: { $ne: true },
              ...buildStaleMergingCutoffFilter(staleCutoff)
            }
          : {
              id: existing.id,
              ingestionStatus: { $in: ['pending_review', 'update_review_pending'] },
              corrigendumResolved: { $ne: true }
            };
        const claimedProposal = await Notification.findOneAndUpdate(
          claimFilter,
          {
            $set: {
              ingestionStatus: 'merging_corrigendum',
              mergingClaimedAt: now,
              mergingClaimToken: claimToken,
              updatedAt: now
            }
          },
          { returnDocument: 'after' }
        );
        if (!claimedProposal) {
          return res.status(409).json({
            success: false,
            error: 'CONCURRENT_CORRIGENDUM_APPROVAL',
            message: 'This update proposal has already been approved or is being processed concurrently.'
          });
        }

        const newContentHash = computeContentHash(effectiveMergedParent);
        const nextSnap = extractSnapshotValues({ ...effectiveMergedParent, contentHash: newContentHash });
        const parentRevEntry = {
          revisionNo: (parentDoc.revisionCount || 0) + 1,
          revisedAt: now,
          changeType: 'admin_corrigendum_approved',
          triggerSource: 'admin_panel',
          proposalId: existing.id,
          verifiedDocUrl: String(effectiveMergedParent.officialPdfUrl || effectiveMergedParent.detailsLink || ''),
          summary: existing.corrigendumSummary
            ? `Admin (${adminActor}) approved update proposal (${existing.id}): ${existing.corrigendumSummary}`
            : `Admin (${adminActor}) approved update proposal (${existing.id}) for fields: ${changedFields.join(', ') || 'metadata'}`,
          changedFields,
          previousValues,
          newValues: nextSnap,
          actor: adminActor,
          verifiedBy: mergedCanVerify ? adminActor : '',
          verifiedAt: mergedCanVerify ? now : null
        };

        // H-226-4: If approved deadline extension moves closingDate to today/future, re-open an auto-closed parent
        const effectiveCloseStr = String(
          effectiveMergedParent.extendedClosingDate ||
          effectiveMergedParent.revisedClosingDate ||
          effectiveMergedParent.closingDate ||
          ''
        ).trim();
        const parsedMergedClose = parseDateDetailed(effectiveCloseStr);
        const hasExtendedActiveDeadline = Boolean(
          parsedMergedClose.valid &&
          parsedMergedClose.components &&
          parsedMergedClose.components.epochDays >= today.epochDays
        );
        const existingParentCloseParsed = parseDateDetailed(parentDoc.closingDate || '');
        const isVerifiedDeadlineExtension = Boolean(
          parsedMergedClose.valid &&
          existingParentCloseParsed.valid &&
          parsedMergedClose.components.epochDays > existingParentCloseParsed.components.epochDays
        );

        // Step 2.142, M-2145-2 & M-2147-3: Verified result announcement, answer-key, postponement, cancellation, and extension lifecycle persistence
        const isApprovingVerifiedResult = Boolean(
          isMergeResultAttempt &&
          mergedResultCheck.valid &&
          mergedCanVerify &&
          mergedSourceIntegrityVerified
        );
        // Never allow a corrigendum without verified result data to clear an already-verified parent result
        if (parentHasVerifiedResult && !isApprovingVerifiedResult) {
          merged.resultUrl = parentDoc.resultUrl || parentVerifiedResultUrl;
          merged.verifiedResultLink = parentDoc.verifiedResultLink || parentVerifiedResultUrl;
        }
        const isApprovingCancelled = requestedMergedLifecycle === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED;
        const isApprovingPostponed = requestedMergedLifecycle === NOTIFICATION_LIFECYCLE_STATUS.POSTPONED;

        const wasClosedOrExpired = parentDoc.status === 'closed' || parentDoc.status === 'expired';
        const resolvedParentStatus = isApprovingCancelled
          ? 'cancelled'
          : (isApprovingPostponed
            ? 'postponed'
            : (mergedCanVerify
              ? ((parentDoc.status === 'under_review' || (wasClosedOrExpired && hasExtendedActiveDeadline)) ? 'active' : (parentDoc.status || 'active'))
              : (wasClosedOrExpired && !hasExtendedActiveDeadline ? parentDoc.status : 'under_review')));

        const enrichedMergedForLifecycle = enrichNotificationWithDateStatus({
          ...effectiveMergedParent,
          status: resolvedParentStatus,
          isVerified: mergedCanVerify,
          ...(isApprovingVerifiedResult ? {
            resultUrl: mergedResultUrl,
            verifiedResultLink: mergedResultUrl,
            resultPublished: true,
            resultVerified: true,
            lifecycleStatus: NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED
          } : {}),
          ...(isApprovingCancelled ? { lifecycleStatus: NOTIFICATION_LIFECYCLE_STATUS.CANCELLED, isArchived: true } : {}),
          ...(isApprovingPostponed ? { lifecycleStatus: NOTIFICATION_LIFECYCLE_STATUS.POSTPONED, isArchived: false } : {}),
          ...(hasExtendedActiveDeadline ? { isExpired: false, isArchived: false } : {})
        }, today);
        const nextParentLifecycleStatus = isApprovingCancelled
          ? NOTIFICATION_LIFECYCLE_STATUS.CANCELLED
          : (isApprovingVerifiedResult
            ? NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED
            : (isApprovingPostponed
              ? NOTIFICATION_LIFECYCLE_STATUS.POSTPONED
              : enrichedMergedForLifecycle.lifecycleStatus));

        // M-227-1: Atomic published-parent allowlist + optimistic state guards inside MongoDB update filter
        const parentGuards = buildAtomicStateGuards(parentDoc);
        const publishedParentFilter = {
          id: parentDoc.id,
          $and: [
            ...(Array.isArray(parentGuards.$and) ? parentGuards.$and : []),
            {
              $or: [
                { ingestionStatus: 'published' },
                { ingestionStatus: { $exists: false } },
                { ingestionStatus: null },
                { ingestionStatus: '' }
              ]
            },
            { status: { $nin: ['archived', 'cancelled'] } },
            { lifecycleStatus: { $ne: NOTIFICATION_LIFECYCLE_STATUS.CANCELLED } }
          ]
        };

        const parentPushOps = {
          revisionHistory: { $each: [parentRevEntry], $slice: -20 }
        };
        const isApprovingAnswerKey = Boolean(
          mergedAnswerKeyCheck.valid &&
          mergedCanVerify &&
          mergedSourceIntegrityVerified &&
          (
            candidateUpdateCatLower === 'answer_key' ||
            Boolean(merged.answerKeyDate) ||
            Boolean(mergedAnswerKeyUrl && mergedAnswerKeyUrl !== String(parentDoc.answerKeyUrl || '').trim())
          )
        );
        const mergeResultHistoryAdditions = [];
        if (isApprovingAnswerKey) {
          const mergeAkEntry = buildResultHistoryEntry({
            type: 'answer_key',
            date: String(merged.answerKeyDate || candidateForMerge.answerKeyDate || ''),
            url: mergedAnswerKeyCheck.url,
            sourceUrl: String(existing.updateEvidence?.sourceUrl || existing.updateEvidence?.officialSourceUrl || mergedAnswerKeyCheck.url),
            fetchedAt: existing.updateEvidence?.fetchedAt || existing.corrigendumDetectedAt || now.toISOString(),
            proposalId: existing.id,
            approvedBy: adminActor,
            approvedAt: now,
            summary: existing.corrigendumSummary || 'Official answer key approved by Admin'
          });
          if (!hasDuplicateResultHistoryEntry(parentDoc.resultHistory, mergeAkEntry)) {
            mergeResultHistoryAdditions.push(mergeAkEntry);
          }
        }
        if (isApprovingVerifiedResult) {
          const mergeResultEntry = buildResultHistoryEntry({
            type: 'result',
            date: String(merged.resultDate || candidateForMerge.resultDate || ''),
            url: mergedResultCheck.url,
            sourceUrl: String(existing.updateEvidence?.sourceUrl || existing.updateEvidence?.officialSourceUrl || mergedResultCheck.url),
            fetchedAt: existing.updateEvidence?.fetchedAt || existing.corrigendumDetectedAt || now.toISOString(),
            proposalId: existing.id,
            approvedBy: adminActor,
            approvedAt: now,
            summary: existing.corrigendumSummary || 'Official result approved by Admin'
          });
          if (!hasDuplicateResultHistoryEntry(parentDoc.resultHistory, mergeResultEntry)) {
            mergeResultHistoryAdditions.push(mergeResultEntry);
          }
        }
        if (mergeResultHistoryAdditions.length > 0) {
          parentPushOps.resultHistory = {
            $each: mergeResultHistoryAdditions,
            $slice: -20
          };
        }

        const updatedParent = await Notification.findOneAndUpdate(
          publishedParentFilter,
          {
            $set: {
              ...merged,
              contentHash: newContentHash,
              ingestionStatus: 'published',
              approvalQueueState: 'APPROVED',
              status: resolvedParentStatus,
              lifecycleStatus: nextParentLifecycleStatus,
              examLifecycleStatus: enrichedMergedForLifecycle.examLifecycleStatus,
              resultPending: isApprovingVerifiedResult ? false : Boolean(enrichedMergedForLifecycle.resultPending),
              ...(isVerifiedDeadlineExtension ? {
                originalClosingDate: parentDoc.originalClosingDate || parentDoc.closingDate || '',
                extendedClosingDate: effectiveCloseStr,
                closingDate: effectiveCloseStr
              } : {}),
              ...(hasExtendedActiveDeadline ? { isExpired: false, isArchived: false, closedAt: null, archivedAt: null, autoClosedReason: '', archiveReason: '' } : {}),
              ...(isApprovingVerifiedResult
                ? {
                  resultUrl: mergedResultUrl,
                  verifiedResultLink: mergedResultUrl,
                  resultPublished: true,
                  resultVerified: true,
                  isArchived: false
                }
                : (!parentHasVerifiedResult
                  ? {
                    verifiedResultLink: '',
                    resultPublished: false,
                    resultVerified: false
                  }
                  : {})),
              ...(isApprovingCancelled ? {
                isArchived: true,
                archivedAt: now,
                archiveReason: 'EXAM_CANCELLED'
              } : {}),
              ...(isApprovingPostponed ? { isArchived: false } : {}),
              isVerified: mergedCanVerify,
              sourceIntegrityVerified: mergedSourceIntegrityVerified,
              applicationDatesVerified: mergedApplicationDatesVerified,
              hasSourceIntegrityIssue: !mergedSourceIntegrityVerified,
              needsOfficialSource: !mergedVerification.hasOfficialEvidence,
              evidenceClassification: mergedCanVerify
                ? ((mergedVerification.isResultNotice || isApprovingVerifiedResult) ? 'VERIFIED_OFFICIAL_RESULT' : 'VERIFIED_OFFICIAL_NOTICE')
                : (parentDoc.evidenceClassification || 'NEEDS_OFFICIAL_SOURCE'),
              evidenceVerifiedAt: mergedCanVerify ? now : parentDoc.evidenceVerifiedAt || null,
              lastVerifiedAt: now,
              verifiedBy: mergedCanVerify ? adminActor : (parentDoc.verifiedBy || ''),
              hasCorrigendum: false,
              corrigendumResolved: true,
              corrigendumSummary: existing.corrigendumSummary || parentDoc.corrigendumSummary || '',
              manualOverrideLock: true,
              autoPublished: false,
              updatedAt: now
            },
            $inc: { revisionCount: 1 },
            $push: parentPushOps
          },
          { returnDocument: 'after' }
        );

        if (!updatedParent) {
          // M-227-2 & M-229-1: Check if parent already received this exact proposal concurrently before rolling back
          const latestParent = await Notification.findOne({ id: parentDoc.id }).lean().catch(() => null);
          if (parentAlreadyAppliedCorrigendumProposal(latestParent, existing.id)) {
            await Notification.findOneAndUpdate(
              { id: existing.id, corrigendumResolved: { $ne: true } },
              {
                $set: {
                  ingestionStatus: 'merged_corrigendum',
                  approvalQueueState: 'APPROVED',
                  corrigendumResolved: true,
                  mergingClaimedAt: null,
                  mergingClaimToken: '',
                  autoPublished: false,
                  verifiedBy: adminActor,
                  updatedAt: now
                }
              },
              { returnDocument: 'after' }
            ).catch(() => null);
            return res.json({
              success: true,
              mergedIntoParent: true,
              recoveredStaleMerge: true,
              idempotentRecovery: true,
              parentId: parentDoc.id,
              proposalId: existing.id,
              changedFields,
              message: '✅ Recovered corrigendum approval idempotently after concurrent parent update without duplicating history.',
              notification: enrichNotificationWithDateStatus(latestParent, today)
            });
          }

          // M-229-1: Fenced rollback using exact mergingClaimToken so a stalled older worker can NEVER overwrite a newer live claim
          const rollbackStatus = staleMerging ? 'update_review_pending' : (existing.ingestionStatus || 'pending_review');
          await Notification.findOneAndUpdate(
            {
              id: existing.id,
              ingestionStatus: 'merging_corrigendum',
              mergingClaimToken: claimToken
            },
            {
              $set: {
                ingestionStatus: rollbackStatus,
                mergingClaimedAt: null,
                mergingClaimToken: '',
                updatedAt: new Date()
              }
            }
          ).catch(() => null);
          return res.status(409).json({
            success: false,
            error: 'CONCURRENT_APPROVAL_CONFLICT',
            message: 'Parent notification changed concurrently while approving update proposal. Refresh and retry.'
          });
        }

        // M-229-1: Fenced archival requiring matching mergingClaimToken; verify matched update & safely retry archival if parent committed proposalId
        let finalizedProposal = await Notification.findOneAndUpdate(
          {
            id: existing.id,
            ingestionStatus: 'merging_corrigendum',
            mergingClaimToken: claimToken
          },
          {
            $set: {
              ingestionStatus: 'merged_corrigendum',
              approvalQueueState: 'APPROVED',
              corrigendumResolved: true,
              mergingClaimedAt: null,
              mergingClaimToken: '',
              autoPublished: false,
              verifiedBy: adminActor,
              updatedAt: now
            }
          },
          { returnDocument: 'after' }
        );
        if (!finalizedProposal) {
          const verifiedParent = await Notification.findOne({ id: parentDoc.id }).lean().catch(() => null);
          if (parentAlreadyAppliedCorrigendumProposal(verifiedParent, existing.id)) {
            finalizedProposal = await Notification.findOneAndUpdate(
              { id: existing.id, corrigendumResolved: { $ne: true } },
              {
                $set: {
                  ingestionStatus: 'merged_corrigendum',
                  approvalQueueState: 'APPROVED',
                  corrigendumResolved: true,
                  mergingClaimedAt: null,
                  mergingClaimToken: '',
                  autoPublished: false,
                  verifiedBy: adminActor,
                  updatedAt: now
                }
              },
              { returnDocument: 'after' }
            ).catch(() => null);
          }
        }

        const parentObj = updatedParent.toObject ? updatedParent.toObject() : updatedParent;
        return res.json({
          success: true,
          mergedIntoParent: true,
          recoveredStaleMerge: staleMerging,
          proposalArchived: Boolean(finalizedProposal),
          parentId: parentDoc.id,
          proposalId: existing.id,
          changedFields,
          message: staleMerging
            ? '✅ Stale corrigendum approval recovered and safely merged into parent notification (previous values preserved in audit history).'
            : '✅ Update proposal approved and safely merged into parent notification (previous values preserved in audit history).',
          notification: enrichNotificationWithDateStatus(parentObj, today)
        });
      }

      // C-226-1: Enforce hard-unsafe URL, registered source-domain, and date validation on standalone approval
      const standaloneValidation = validateRecordForAdminApproval(existing, existing.sourceKey || '');
      if (!standaloneValidation.ok) {
        return res.status(standaloneValidation.status).json({
          success: false,
          error: standaloneValidation.error,
          message: standaloneValidation.message,
          reasons: standaloneValidation.reasons
        });
      }

      // M-2145-2 & M-2147-3: Detect standalone result (`result_key` / `RESULT_PUBLISHED`) and answer-key approvals,
      // and strictly gate verified result publication & resultHistory on full server-side verification.
      const standaloneResultCheck = validateVerifiedHttpsOfficialResultUrl(existing.resultUrl || existing.verifiedResultLink || '');
      const standaloneAnswerKeyCheck = validateVerifiedHttpsOfficialResultUrl(existing.answerKeyUrl || '');
      const existingNoticeTypeLower = String(existing.noticeType || '').trim().toLowerCase();
      const existingUpdateCategoryLower = String(existing.updateCategory || '').trim().toLowerCase();
      const existingLifecycleUpper = String(existing.lifecycleStatus || '').trim().toUpperCase();
      const isStandaloneAnswerKey = Boolean(
        standaloneAnswerKeyCheck.valid &&
        (
          existingUpdateCategoryLower === 'answer_key' ||
          Boolean(existing.answerKeyUrl) ||
          Boolean(existing.answerKeyDate)
        )
      );
      const isStandaloneResultAttempt = Boolean(
        existingLifecycleUpper === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED ||
        existing.resultPublished === true ||
        existingUpdateCategoryLower === 'result_announcement' ||
        (existingNoticeTypeLower === 'result_key' && !isStandaloneAnswerKey) ||
        Boolean(existing.resultUrl || existing.verifiedResultLink)
      );

      const verification = evaluateNotificationVerificationFlags(
        {
          ...existing,
          ...(isStandaloneResultAttempt && standaloneResultCheck.valid && (!existingNoticeTypeLower || !String(existing.applyLink || '').trim())
            ? { noticeType: 'result_key' }
            : {}),
          ingestionStatus: 'published'
        },
        { allowPromotionEvaluation: true, allowVerifiedDocState: true }
      );
      const isStandaloneResultLike = Boolean(verification.isResultNotice || (isStandaloneResultAttempt && standaloneResultCheck.valid));
      const approveDetailsPolicy = evaluateOfficialNoticeDetailsUrlPolicy(String(existing.detailsLink || '').trim());
      const hasInvalidDetailsOnApprove = Boolean(!approveDetailsPolicy.valid);
      const existingApplyUrl = String(existing.applyLink || '').trim();
      const approveApplyPolicy = !isStandaloneResultLike
        ? evaluateDirectApplyUrlPolicy(existingApplyUrl)
        : { valid: true, reason: '' };
      const hasInvalidApplyOnApprove = Boolean(!isStandaloneResultLike && !approveApplyPolicy.valid);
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
      const canVerifyOnApprove = isStandaloneResultLike
        ? Boolean(sourceIntegrityVerified)
        : Boolean(sourceIntegrityVerified && applicationDatesVerified);

      // M-2147-3: Block contradictory unverified result publication on standalone approval so pending_review
      // records lacking verified official evidence stay in Admin review with zero resultHistory writes.
      if (isStandaloneResultAttempt && (!standaloneResultCheck.valid || !canVerifyOnApprove || !sourceIntegrityVerified)) {
        const resultApproveReasons = Array.from(new Set([
          ...(!standaloneResultCheck.valid && standaloneResultCheck.reason ? [standaloneResultCheck.reason] : []),
          ...approveReasons
        ].filter(Boolean)));
        return res.status(400).json({
          success: false,
          error: 'APPROVAL_BLOCKED_UNVERIFIED_RESULT',
          message: 'Official result approval blocked: full server-side source integrity and official notification evidence verification must pass before publishing a result. Record remains in Admin Pending Review.',
          reasons: resultApproveReasons.length > 0 ? resultApproveReasons : ['MISSING_OFFICIAL_SOURCE_EVIDENCE']
        });
      }

      const isStandaloneVerifiedResult = Boolean(
        isStandaloneResultAttempt &&
        standaloneResultCheck.valid &&
        canVerifyOnApprove &&
        sourceIntegrityVerified
      );
      const resolvedStatus = canVerifyOnApprove
        ? (existing.status === 'under_review' ? 'active' : (existing.status || 'active'))
        : (existing.status === 'closed' || existing.status === 'expired' ? existing.status : 'under_review');
      const resolvedClassification = canVerifyOnApprove
        ? (isStandaloneResultLike ? 'VERIFIED_OFFICIAL_RESULT' : 'VERIFIED_OFFICIAL_NOTICE')
        : (existing.evidenceClassification && !['VERIFIED_OFFICIAL_NOTICE', 'VERIFIED_OFFICIAL_RESULT'].includes(existing.evidenceClassification)
          ? existing.evidenceClassification
          : 'NEEDS_OFFICIAL_SOURCE');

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
          'status',
          ...(isStandaloneVerifiedResult ? ['resultPublished', 'resultVerified', 'verifiedResultLink', 'lifecycleStatus'] : [])
        ],
        previousValues: prevSnap,
        newValues: prevSnap,
        actor: adminActor,
        verifiedBy: canVerifyOnApprove ? adminActor : '',
        verifiedAt: canVerifyOnApprove ? now : null
      };

      const standaloneResultHistoryAdditions = [];
      if (isStandaloneAnswerKey && canVerifyOnApprove && sourceIntegrityVerified) {
        const standaloneAkEntry = buildResultHistoryEntry({
          type: 'answer_key',
          date: String(existing.answerKeyDate || ''),
          url: standaloneAnswerKeyCheck.url,
          sourceUrl: String(existing.updateEvidence?.sourceUrl || existing.officialNotificationUrl || existing.detailsLink || standaloneAnswerKeyCheck.url),
          fetchedAt: existing.updateEvidence?.fetchedAt || existing.firstDetectedAt || now.toISOString(),
          proposalId: existing.id,
          approvedBy: adminActor,
          approvedAt: now,
          summary: `Official answer key approved by Admin (${adminActor})`
        });
        if (!hasDuplicateResultHistoryEntry(existing.resultHistory, standaloneAkEntry)) {
          standaloneResultHistoryAdditions.push(standaloneAkEntry);
        }
      }
      if (isStandaloneVerifiedResult) {
        const standaloneResEntry = buildResultHistoryEntry({
          type: 'result',
          date: String(existing.resultDate || existing.resultPublishedAt || ''),
          url: standaloneResultCheck.url,
          sourceUrl: String(existing.updateEvidence?.sourceUrl || existing.officialNotificationUrl || existing.detailsLink || standaloneResultCheck.url),
          fetchedAt: existing.updateEvidence?.fetchedAt || existing.firstDetectedAt || now.toISOString(),
          proposalId: existing.id,
          approvedBy: adminActor,
          approvedAt: now,
          summary: `Official result approved and published by Admin (${adminActor})`
        });
        if (!hasDuplicateResultHistoryEntry(existing.resultHistory, standaloneResEntry)) {
          standaloneResultHistoryAdditions.push(standaloneResEntry);
        }
      }

      // H-229-1: Atomic standalone approval filter enforcing strict pending allowlist + optimistic state guards
      const standaloneGuards = buildAtomicStateGuards(existing);
      const atomicApproveFilter = {
        id: req.params.id,
        ingestionStatus: existing.ingestionStatus,
        $and: [
          ...(Array.isArray(standaloneGuards.$and) ? standaloneGuards.$and : []),
          { ingestionStatus: { $in: ['pending_review', 'update_review_pending'] } }
        ]
      };

      const standaloneEnrichedLifecycle = enrichNotificationWithDateStatus({
        ...existing,
        ingestionStatus: 'published',
        status: resolvedStatus,
        isVerified: canVerifyOnApprove,
        ...(isStandaloneVerifiedResult ? {
          resultUrl: standaloneResultCheck.url,
          verifiedResultLink: standaloneResultCheck.url,
          resultPublished: true,
          resultVerified: true,
          lifecycleStatus: NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED
        } : {
          verifiedResultLink: '',
          resultPublished: false,
          resultVerified: false
        })
      }, getKolkataToday(now));

      const standalonePushOps = {
        revisionHistory: { $each: [revEntry], $slice: -20 },
        ...(standaloneResultHistoryAdditions.length > 0
          ? { resultHistory: { $each: standaloneResultHistoryAdditions, $slice: -20 } }
          : {})
      };

      const notif = await Notification.findOneAndUpdate(
        atomicApproveFilter,
        {
          $set: {
            ingestionStatus: 'published',
            approvalQueueState: 'APPROVED',
            status: resolvedStatus,
            lifecycleStatus: isStandaloneVerifiedResult
              ? NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED
              : (existing.lifecycleStatus || standaloneEnrichedLifecycle.lifecycleStatus),
            examLifecycleStatus: standaloneEnrichedLifecycle.examLifecycleStatus,
            resultPending: isStandaloneVerifiedResult ? false : Boolean(standaloneEnrichedLifecycle.resultPending),
            ...(isStandaloneVerifiedResult ? {
              resultUrl: standaloneResultCheck.url,
              verifiedResultLink: standaloneResultCheck.url,
              resultPublished: true,
              resultVerified: true,
              isArchived: false
            } : {
              verifiedResultLink: '',
              resultPublished: false,
              resultVerified: false
            }),
            isVerified: canVerifyOnApprove,
            sourceIntegrityVerified,
            applicationDatesVerified,
            hasSourceIntegrityIssue: !sourceIntegrityVerified,
            needsOfficialSource: !verification.hasOfficialEvidence,
            evidenceClassification: resolvedClassification,
            evidenceVerifiedAt: canVerifyOnApprove ? now : null,
            lastVerifiedAt: canVerifyOnApprove ? now : (existing.lastVerifiedAt || null),
            verifiedBy: canVerifyOnApprove ? adminActor : '',
            autoPublished: false,
            quarantineReason: '',
            manualOverrideLock: true,
            updatedAt: now
          },
          $inc: { revisionCount: 1 },
          $push: standalonePushOps
        },
        { returnDocument: 'after' }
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

      const existing = await Notification.findOne({ id: req.params.id }).lean();
      if (!existing) {
        if (req.query?.purge === 'true') {
          // M-2143-1: Close permanent-delete bypass on reject?purge=true — require trusted QA ID or explicit confirmation
          if (!isTrustedQaCleanupTarget(req.params.id, null) && !hasExplicitPermanentDeleteApproval(req)) {
            return res.status(400).json({
              success: false,
              error: 'EXPLICIT_DELETE_APPROVAL_REQUIRED',
              message: 'Permanent purge requires explicit approval (confirmPermanentDelete=true or x-confirm-permanent-delete: true).'
            });
          }
          await Notification.deleteMany({
            id: req.params.id,
            ingestionStatus: { $nin: ['merging_corrigendum', 'merged_corrigendum'] }
          });
          return res.json({
            success: true,
            purged: true,
            message: `Notification ${req.params.id} permanently purged.`
          });
        }
        return res.status(404).json({ success: false, error: 'NOT_FOUND', message: 'Notification not found' });
      }

      const now = new Date();
      const staleCutoff = new Date(now.getTime() - effectiveMergingClaimStaleMs);

      // L-231-1: Protect merged_corrigendum and active merging_corrigendum states from accidental rejection or purge
      if (existing.ingestionStatus === 'merged_corrigendum') {
        return res.status(400).json({
          success: false,
          error: 'CORRIGENDUM_ALREADY_MERGED',
          message: 'This corrigendum proposal has already been merged into its parent notification and cannot be rejected.'
        });
      }

      const isRejectTargetMerging = existing.ingestionStatus === 'merging_corrigendum';
      const isRejectTargetStaleMerging = isRejectTargetMerging
        ? isStaleMergingClaim(existing, now.getTime(), effectiveMergingClaimStaleMs)
        : false;
      if (isRejectTargetMerging && !isRejectTargetStaleMerging) {
        return res.status(409).json({
          success: false,
          error: 'CONCURRENT_CORRIGENDUM_APPROVAL',
          message: 'This update proposal is currently being merged into its parent notification and cannot be rejected.'
        });
      }

      // L-231-1: Before rejecting a stale merging_corrigendum (or any corrigendum proposal), verify parent revisionHistory
      // does not already contain this proposalId — never reject or overwrite a proposal already applied to its parent.
      const rejectParentId = String(existing.parentNotificationId || '').trim();
      if (rejectParentId) {
        const rejectParentDoc = await Notification.findOne({ id: rejectParentId }).lean();
        if (parentAlreadyAppliedCorrigendumProposal(rejectParentDoc, existing.id)) {
          await Notification.findOneAndUpdate(
            { id: existing.id, corrigendumResolved: { $ne: true } },
            {
              $set: {
                ingestionStatus: 'merged_corrigendum',
                approvalQueueState: 'APPROVED',
                corrigendumResolved: true,
                mergingClaimedAt: null,
                mergingClaimToken: '',
                autoPublished: false,
                updatedAt: now
              }
            }
          ).catch(() => null);
          return res.status(400).json({
            success: false,
            error: 'CORRIGENDUM_ALREADY_MERGED',
            message: 'This corrigendum proposal has already been applied to its parent notification and cannot be rejected.'
          });
        }
      }

      if (req.query?.purge === 'true') {
        // M-2143-1: Enforce identical permanent-delete approval & trusted QA identity guards on reject?purge=true
        if (!isTrustedQaCleanupTarget(req.params.id, existing) && !hasExplicitPermanentDeleteApproval(req)) {
          return res.status(400).json({
            success: false,
            error: 'EXPLICIT_DELETE_APPROVAL_REQUIRED',
            message: 'Permanent purge of real recruitment notifications requires explicit approval (confirmPermanentDelete=true or x-confirm-permanent-delete: true). Omit ?purge=true to store rejection memory safely.'
          });
        }
        const purgeRes = await Notification.deleteMany({
          id: req.params.id,
          ingestionStatus: { $nin: ['merging_corrigendum', 'merged_corrigendum'] }
        });
        if ((purgeRes?.deletedCount ?? 0) === 0) {
          const latest = await Notification.findOne({ id: req.params.id }).lean();
          if (latest?.ingestionStatus === 'merging_corrigendum') {
            return res.status(409).json({
              success: false,
              error: 'CONCURRENT_CORRIGENDUM_APPROVAL',
              message: 'This update proposal is currently being merged and cannot be purged.'
            });
          }
          if (latest?.ingestionStatus === 'merged_corrigendum') {
            return res.status(400).json({
              success: false,
              error: 'CORRIGENDUM_ALREADY_MERGED',
              message: 'This corrigendum proposal has already been merged and cannot be purged.'
            });
          }
        }
        return res.json({
          success: true,
          purged: true,
          message: `Notification ${req.params.id} permanently purged.`
        });
      }

      // M-202: Server-side idempotency guard — duplicate reject calls never duplicate revisionHistory or quarantineHistory
      if (existing.ingestionStatus === 'rejected') {
        return res.json({
          success: true,
          alreadyRejected: true,
          message: `Notification ${req.params.id} is already rejected.`
        });
      }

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
      const revGuard = rev === 0
        ? { $or: [{ revisionCount: 0 }, { revisionCount: { $exists: false } }] }
        : { revisionCount: rev };

      // L-231-1: Atomic reject filter strictly excludes rejected, merging_corrigendum, and merged_corrigendum
      // (only allowing a verified stale unapplied merging_corrigendum to transition cleanly if still stale).
      const atomicRejectFilter = isRejectTargetStaleMerging
        ? {
            id: req.params.id,
            ingestionStatus: 'merging_corrigendum',
            corrigendumResolved: { $ne: true },
            $and: [
              revGuard,
              buildStaleMergingCutoffFilter(staleCutoff)
            ]
          }
        : {
            id: req.params.id,
            ingestionStatus: { $nin: ['rejected', 'merging_corrigendum', 'merged_corrigendum'] },
            ...revGuard
          };

      const updatedRejected = await Notification.findOneAndUpdate(
        atomicRejectFilter,
        {
          $set: {
            ingestionStatus: 'rejected',
            isVerified: false,
            autoPublished: false,
            status: 'inactive',
            mergingClaimedAt: null,
            mergingClaimToken: '',
            rejectedAt: now,
            rejectedReason: reason,
            rejectedContentHash: rejectedHash,
            updatedAt: now
          },
          $inc: { revisionCount: 1 },
          $push: pushOps
        },
        { returnDocument: 'after' }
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
        if (latest?.ingestionStatus === 'merging_corrigendum') {
          return res.status(409).json({
            success: false,
            error: 'CONCURRENT_CORRIGENDUM_APPROVAL',
            message: 'This update proposal is currently being merged into its parent notification and cannot be rejected.'
          });
        }
        if (latest?.ingestionStatus === 'merged_corrigendum') {
          return res.status(400).json({
            success: false,
            error: 'CORRIGENDUM_ALREADY_MERGED',
            message: 'This corrigendum proposal has already been merged into its parent notification and cannot be rejected.'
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

      let pendingNewCount = 0;
      let pendingUpdateProposalCount = 0;
      let pendingMissingEvidenceCount = 0;

      try {
        const publishedFilter = {
          $or: [
            { ingestionStatus: 'published' },
            { ingestionStatus: { $exists: false } },
            { ingestionStatus: null },
            { ingestionStatus: '' }
          ]
        };
        const staleCutoff = new Date(Date.now() - effectiveMergingClaimStaleMs);
        const pendingFilter = buildPendingQueueFilter(staleCutoff);
        const countPromises = [
          Notification.countDocuments(publishedFilter),
          Notification.countDocuments(pendingFilter),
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
          const [pubDocs, pendingDocs] = await Promise.all([
            Notification.find(publishedFilter).maxTimeMS(4000).lean(),
            Notification.find(pendingFilter, {
              id: 1,
              parentNotificationId: 1,
              officialPdfUrl: 1,
              detailsLink: 1,
              applyLink: 1,
              sourceIntegrityVerified: 1,
              needsOfficialSource: 1,
              hasSourceIntegrityIssue: 1,
              docVerificationStatus: 1
            }).maxTimeMS(4000).lean()
          ]);
          const breakdown = classifyPublishedBreakdown(pubDocs || [], getKolkataToday());
          publishedCount = breakdown.totalPublished;
          verifiedPublishedCount = breakdown.verified;
          reviewNeededPublishedCount = breakdown.reviewNeeded;
          closedPublishedCount = breakdown.closed;
          publishedDiagnostics = breakdown.diagnostics;

          const pendArr = Array.isArray(pendingDocs) ? pendingDocs : [];
          pendingUpdateProposalCount = pendArr.filter((d) => Boolean(String(d?.parentNotificationId || '').trim())).length;
          pendingNewCount = Math.max(0, pendArr.length - pendingUpdateProposalCount);
          pendingMissingEvidenceCount = pendArr.filter((d) => {
            const hasPdf = Boolean(String(d?.officialPdfUrl || '').trim()) || /\.pdf(?:$|\?)/i.test(String(d?.detailsLink || ''));
            return !hasPdf || d?.needsOfficialSource === true || d?.hasSourceIntegrityIssue === true;
          }).length;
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
          coverageTier: 1,
          districtId: 1,
          url: 1,
          homepage: 1,
          enabled: 1,
          lastAttemptAt: 1,
          lastSuccessAt: 1,
          lastFailureAt: 1,
          lastStatus: 1,
          lastError: 1,
          lastFailureCode: 1,
          lastHttpStatus: 1,
          lastDurationMs: 1,
          lastItemsExtracted: 1,
          lastInserted: 1,
          lastUpdated: 1,
          lastDuplicatesSkipped: 1,
          lastQuarantined: 1,
          lastInvalidDateCount: 1,
          consecutiveFailures: 1,
          totalRuns: 1,
          totalSuccesses: 1,
          totalFailures: 1,
          recentRuns: 1
        }).sort({ sourceKey: 1 }).lean();
      }

      const persistedByKey = new Map();
      for (const sh of (persistentSourceHealth || [])) {
        if (sh?.sourceKey) persistedByKey.set(sh.sourceKey, sh);
      }
      const mergedSourceHealth = ALL_INGESTION_SOURCES.map((cfg) =>
        buildSourceHealthCardView(cfg, persistedByKey.get(cfg.key))
      );
      // Include any extra persisted legacy/custom source keys not in ALL_INGESTION_SOURCES
      for (const [key, doc] of persistedByKey.entries()) {
        if (!findRegisteredSourceByKey(key)) {
          mergedSourceHealth.push(buildSourceHealthCardView(null, doc));
        }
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

      // Fail-closed opt-in scheduler check (must explicitly set ENABLE_IN_PROCESS_SCHEDULER=true)
      const schedulerEnabled =
        String(env.ENABLE_IN_PROCESS_SCHEDULER || '').trim().toLowerCase() === 'true' &&
        String(env.INGESTION_SCHEDULER_DISABLED || '').trim().toLowerCase() !== 'true';
      const intervalHours = resolveSchedulerIntervalHours(env);
      const intervalMs = intervalHours * 60 * 60 * 1000;
      const lastAutomaticUpdateAt =
        latestRuns[0]?.completedAt ||
        latestRuns[0]?.startedAt ||
        memoryStatus.lastRunAt ||
        null;
      const nextScheduledUpdateAt = schedulerEnabled
        ? new Date((lastAutomaticUpdateAt ? new Date(lastAutomaticUpdateAt).getTime() : Date.now()) + intervalMs).toISOString()
        : null;

      const enabledCards = mergedSourceHealth.filter((c) => c.enabled);
      const successfulSourcesCount = enabledCards.filter((c) => c.lastStatus === 'ok').length;
      const liveVerifiedSourcesCount = enabledCards.filter((c) => c.liveVerified === true).length;
      const neverRunSourcesCount = enabledCards.filter((c) => c.lastStatus === 'never_run').length;
      const failedOrTimeoutSourcesCount = enabledCards.filter((c) => c.lastStatus !== 'ok' && c.lastStatus !== 'never_run').length;
      const disabledSourcesCount = mergedSourceHealth.filter((c) => !c.enabled).length;
      const district38Cards = mergedSourceHealth.filter((c) => c.coverageTier === 'tn_district_38');
      const district38VerifiedHealthyCount = district38Cards.filter((c) => c.lastStatus === 'ok').length;
      const district38LiveVerifiedCount = district38Cards.filter((c) => c.liveVerified === true).length;
      const duplicateRecordsDetected = latestRuns.length > 0
        ? latestRuns.reduce((sum, r) => sum + Number(r?.duplicatesSkipped || 0), 0)
        : mergedSourceHealth.reduce((sum, s) => sum + Number(s?.lastDuplicatesSkipped || 0), 0);

      // Build Duplicate Detection Report & Recent Admin Approval History (Section 7)
      const duplicateReport = {
        totalDuplicatesPrevented: duplicateRecordsDetected,
        rejectedMemoryCount: rejectedCount,
        bySource: mergedSourceHealth
          .filter((s) => Number(s.lastDuplicatesSkipped || 0) > 0)
          .map((s) => ({
            sourceKey: s.sourceKey,
            sourceName: s.sourceName,
            duplicatesSkipped: Number(s.lastDuplicatesSkipped || 0),
            lastCheckedAt: s.lastAttemptAt || null
          }))
          .slice(0, 20)
      };

      let recentApprovalHistory = [];
      try {
        if (typeof Notification.find === 'function') {
          const auditedDocs = await Notification.find(
            {
              $or: [
                { revisionCount: { $gt: 0 } },
                { 'revisionHistory.0': { $exists: true } }
              ]
            },
            { id: 1, service: 1, sourceKey: 1, ingestionStatus: 1, revisionHistory: 1, updatedAt: 1 }
          )
            .sort({ updatedAt: -1 })
            .limit(30)
            .maxTimeMS(3000)
            .lean();
          const ADMIN_AUDIT_TYPES = new Set([
            'manual_approve',
            'admin_corrigendum_approved',
            'manual_reject',
            'manual_archive',
            'manual_restore',
            'quarantine_remediated_to_pending_review',
            'admin_evidence_update'
          ]);
          const flattened = [];
          for (const doc of (auditedDocs || [])) {
            for (const rev of (Array.isArray(doc?.revisionHistory) ? doc.revisionHistory : [])) {
              if (!ADMIN_AUDIT_TYPES.has(rev?.changeType)) continue;
              flattened.push({
                notificationId: doc.id,
                service: doc.service || doc.id,
                sourceKey: doc.sourceKey || '',
                ingestionStatus: doc.ingestionStatus || 'published',
                changeType: rev.changeType,
                actor: rev.actor || rev.verifiedBy || 'admin',
                at: rev.revisedAt || doc.updatedAt || null,
                summary: String(rev.summary || '').slice(0, 220),
                changedFields: Array.isArray(rev.changedFields) ? rev.changedFields : []
              });
            }
          }
          flattened.sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime());
          recentApprovalHistory = flattened.slice(0, 15);
        }
      } catch (_) {
        recentApprovalHistory = [];
      }

      const masterFeedAutoSyncDisabled =
        String(env.DISABLE_MASTER_FEED_AUTO_SYNC || '').trim().toLowerCase() === 'true' ||
        String(env.ENABLE_MASTER_FEED_AUTO_SYNC || '').trim().toLowerCase() !== 'true';

      let lifecycleCounts = {
        openApplications: 0,
        upcomingExams: 0,
        resultsAwaited: 0,
        resultsPublished: 0,
        closedArchived: 0,
        postponed: 0,
        cancelled: 0
      };
      let adminFilterCounts = {
        activeApplications: 0,
        closedApplications: 0,
        upcomingExams: 0,
        completedExams: 0,
        resultsPending: 0,
        resultsPublished: 0,
        archived: 0,
        pendingApproval: pendingCount
      };
      let resultMonitoring = { totalResultAwaited: 0, uniqueSourceKeys: [], targets: [] };
      try {
        if (typeof Notification.find === 'function') {
          const todayIst = getKolkataToday();
          const publishedFilter = {
            $or: [
              { ingestionStatus: 'published' },
              { ingestionStatus: { $exists: false } },
              { ingestionStatus: null },
              { ingestionStatus: '' }
            ]
          };
          const [pubForLifecycle, monitoringPlan] = await Promise.all([
            Notification.find(publishedFilter).maxTimeMS(4000).lean(),
            getResultMonitoringTargets(Notification, { today: todayIst })
          ]);
          for (const doc of deduplicateNotificationsById(pubForLifecycle || [])) {
            const enr = enrichNotificationWithDateStatus(doc, todayIst);
            if (enr.isActiveApplication) adminFilterCounts.activeApplications++;
            if (enr.appStatus.isExpired || enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED) adminFilterCounts.closedApplications++;
            if (enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_SCHEDULED || enr.examStatus.isUpcoming || enr.examStatus.isToday) adminFilterCounts.upcomingExams++;
            if (enr.examLifecycleStatus === 'EXAM_COMPLETED' || enr.examStatus.isCompleted) adminFilterCounts.completedExams++;
            if (enr.resultPending === true || enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED) {
              adminFilterCounts.resultsPending++;
            }
            if (enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED || enr.isResultPublished) adminFilterCounts.resultsPublished++;
            if (enr.isArchived === true || (enr.isArchived !== false && (enr.isApplicationArchived || enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED || enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED))) adminFilterCounts.archived++;

            if (enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_OPEN && enr.isActiveApplication) lifecycleCounts.openApplications++;
            else if (enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_SCHEDULED) lifecycleCounts.upcomingExams++;
            else if (enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED) lifecycleCounts.resultsAwaited++;
            else if (enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED) lifecycleCounts.resultsPublished++;
            else if (enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.POSTPONED) lifecycleCounts.postponed++;
            else if (enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED) lifecycleCounts.cancelled++;
            else lifecycleCounts.closedArchived++;
          }
          resultMonitoring = {
            totalResultAwaited: monitoringPlan.totalResultAwaited,
            uniqueSourceKeys: monitoringPlan.uniqueSourceKeys,
            targets: (monitoringPlan.targets || []).slice(0, 50)
          };
        }
      } catch (_) {
        // Keep safe defaults
      }

      res.json({
        status: 'ok',
        safetyFlags: {
          autoPublishEnabled: false,
          autoPublishResults: false,
          autoPublishHardLockedOff: true,
          masterFeedAutoSyncDisabled
        },
        scheduler: {
          enabled: schedulerEnabled,
          intervalHours,
          intervalMs,
          lastAutomaticUpdateAt,
          nextScheduledUpdateAt
        },
        recruitmentCoverage: {
          inventory: buildRecruitmentCoverageReport(),
          runtime: buildRuntimeSourceCoverageSummary(mergedSourceHealth)
        },
        dashboardSummary: {
          totalSourcesRegistered: mergedSourceHealth.length,
          totalSourcesMonitored: enabledCards.length,
          disabledSourcesCount,
          nationalStateSourcesCount: OFFICIAL_EXAM_SOURCES.length,
          nationalStateEnabledCount: OFFICIAL_EXAM_SOURCES.filter((s) => s.enabled).length,
          district38SourcesCount: TN_38_DISTRICT_SOURCES.length,
          district38VerifiedHealthyCount,
          district38LiveVerifiedCount,
          successfulSources: successfulSourcesCount,
          liveVerifiedSources: liveVerifiedSourcesCount,
          failedOrTimeoutSources: failedOrTimeoutSourcesCount,
          neverRunSources: neverRunSourcesCount,
          newlyDetectedNotifications: pendingNewCount,
          updatedNotificationsAwaitingApproval: pendingUpdateProposalCount,
          pendingAdminApprovals: pendingCount,
          duplicateRecordsDetected,
          missingEvidenceCount: reviewNeededPublishedCount + quarantinedCount + pendingMissingEvidenceCount,
          lifecycleCounts,
          adminFilterCounts,
          resultMonitoring
        },
        duplicateReport,
        recentApprovalHistory,
        diagnostics: memoryStatus,
        lockState,
        activeJob,
        sourceHealth: mergedSourceHealth,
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

  // 11B. Per-Source Detailed Health, Failure History & Discovered/Pending Notifications (Admin Only)
  app.get('/api/notifications/source-health/:sourceKey', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Admin authorization is required to inspect source health details.'
        });
      }

      const rawKey = String(req.params?.sourceKey || '').trim();
      if (!rawKey || !/^[a-z0-9_]+$/i.test(rawKey)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_SOURCE_KEY',
          message: 'A valid sourceKey is required.'
        });
      }

      if (!isDbReady()) {
        return res.status(503).json({
          success: false,
          error: 'DATABASE_UNAVAILABLE',
          message: 'Database is currently unavailable.'
        });
      }

      const sourceCfg = findRegisteredSourceByKey(rawKey);
      const healthDoc = IngestionSourceHealth
        ? await IngestionSourceHealth.findOne({ sourceKey: rawKey }, { _id: 0 }).lean()
        : null;

      if (!sourceCfg && !healthDoc) {
        return res.status(404).json({
          success: false,
          error: 'SOURCE_NOT_FOUND',
          message: `Source '${rawKey}' is not registered.`
        });
      }

      const today = getKolkataToday();
      const sourceNotifications = typeof Notification.find === 'function'
        ? await Notification.find({ sourceKey: rawKey })
            .sort({ updatedAt: -1, _id: -1 })
            .limit(40)
            .maxTimeMS(4000)
            .lean()
        : [];

      const enriched = (sourceNotifications || []).map((n) => {
        const base = enrichNotificationWithDateStatus(n, today);
        const isUpdateProposal = Boolean(String(n?.parentNotificationId || '').trim());
        return {
          ...base,
          approvalQueueState: n?.approvalQueueState || (isUpdateProposal ? 'UPDATE_REVIEW_PENDING' : (n.ingestionStatus === 'pending_review' ? 'PENDING' : '')),
          fieldDiffs: isUpdateProposal ? buildPendingFieldDiffs(n) : []
        };
      });
      const pendingNotifications = enriched.filter((n) => n.ingestionStatus === 'pending_review' || n.ingestionStatus === 'update_review_pending');
      const quarantinedNotifications = enriched.filter((n) => n.ingestionStatus === 'quarantined');
      const publishedNotifications = enriched.filter(
        (n) => !n.ingestionStatus || n.ingestionStatus === 'published'
      );
      const allowedHosts = getAllowedHostsForSource(rawKey);
      const healthCard = buildSourceHealthCardView(sourceCfg, healthDoc);

      return res.json({
        success: true,
        source: {
          ...healthCard,
          expectedFields: sourceCfg?.expectedFields || [],
          parserType: sourceCfg?.parserType || '',
          allowedNoticeHosts: Array.from(allowedHosts.noticeHosts || []),
          allowedApplyHosts: Array.from(allowedHosts.applyHosts || [])
        },
        counts: {
          totalDiscovered: enriched.length,
          published: publishedNotifications.length,
          pending: pendingNotifications.length,
          quarantined: quarantinedNotifications.length,
          updatedAwaitingApproval: pendingNotifications.filter((n) => Boolean(String(n.parentNotificationId || '').trim())).length
        },
        discoveredNotifications: enriched.slice(0, 25),
        pendingNotifications
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: 'SOURCE_HEALTH_DETAIL_ERROR' });
    }
  });

  // 11C. Manual Single-Source Retry Endpoint (Admin Only — strictly enforces AUTO_PUBLISH_ENABLED=false)
  const sourceRetryTimestamps = new Map();
  app.post('/api/notifications/source-health/:sourceKey/retry', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Admin authorization is required to retry a source.'
        });
      }

      const rawKey = String(req.params?.sourceKey || '').trim();
      const sourceCfg = rawKey ? findRegisteredSourceByKey(rawKey) : null;
      if (!sourceCfg) {
        return res.status(404).json({
          success: false,
          error: 'SOURCE_NOT_FOUND',
          message: `Unknown sourceKey '${rawKey}'.`
        });
      }
      if (sourceCfg.enabled === false) {
        return res.status(400).json({
          success: false,
          error: 'SOURCE_DISABLED',
          message: sourceCfg.requiresCaptcha
            ? `Source '${rawKey}' is disabled because the official portal enforces interactive CAPTCHA.`
            : `Source '${rawKey}' is currently disabled in source configuration.`
        });
      }

      // Bounded per-source retry rate guard (max 10 manual retries per minute per sourceKey, with stale bucket pruning)
      const nowMs = Date.now();
      for (const [k, stamps] of sourceRetryTimestamps.entries()) {
        const active = stamps.filter((ts) => nowMs - ts < 60 * 1000);
        if (active.length === 0) sourceRetryTimestamps.delete(k);
        else sourceRetryTimestamps.set(k, active);
      }
      const recentWindow = (sourceRetryTimestamps.get(rawKey) || []).filter((ts) => nowMs - ts < 60 * 1000);
      if (recentWindow.length >= 10) {
        return res.status(429).json({
          success: false,
          error: 'RATE_LIMITED',
          message: `Too many retry requests for '${rawKey}'. Please wait a minute and retry.`
        });
      }
      recentWindow.push(nowMs);
      sourceRetryTimestamps.set(rawKey, recentWindow);

      const safeRetryEnv = buildEnforcedNoAutoPublishEnv(env);

      const summary = await ingestionRunner(Notification, {
        sourceKey: sourceCfg.key,
        maxSources: 1,
        dryRun: false,
        triggerType: 'manual_source_retry',
        env: safeRetryEnv,
        models: {
          IngestionJob,
          IngestionLock,
          IngestionSourceHealth,
          IngestionRunLog,
          mongooseConnection
        }
      });

      const updatedHealthDoc = IngestionSourceHealth
        ? await IngestionSourceHealth.findOne({ sourceKey: sourceCfg.key }, { _id: 0 }).lean()
        : null;

      return res.json({
        success: true,
        sourceKey: sourceCfg.key,
        message: summary.sourcesSucceeded > 0
          ? `✅ Source '${sourceCfg.key}' retried successfully (new items placed in Admin Pending Review).`
          : `⚠️ Source '${sourceCfg.key}' retry completed with failure: ${summary.errors?.[0] || 'Check source health details.'}`,
        sourceHealth: buildSourceHealthCardView(sourceCfg, updatedHealthDoc),
        summary
      });
    } catch (err) {
      if (err.code === 'CONCURRENT_INGESTION_LOCKED' || err.message === 'INGESTION_IN_PROGRESS') {
        return res.status(409).json({
          success: false,
          error: 'CONFLICT',
          code: 'INGESTION_IN_PROGRESS',
          message: 'Another ingestion job is currently running. Retry after it completes.'
        });
      }
      return res.status(500).json({ success: false, error: 'SOURCE_RETRY_ERROR', message: err.message });
    }
  });

  // Read-only Admin preview: never acquires locks, writes schedule state, or deletes records.
  app.post('/api/notifications/cleanup-dry-run', async (req, res) => {
    try {
      const auth = resolveAuthContext(req);
      if (!auth.isAdmin) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'Admin authorization is required.'
        });
      }

      if (!isDbReady()) {
        return res.status(503).json({
          success: false,
          error: 'DATABASE_NOT_READY',
          message: 'Database connection is not ready.'
        });
      }

      const activeDbName = Notification?.db?.name || mongooseConnection?.name || 'unknown';
      if (activeDbName !== 'akesevai_staging') {
        return res.status(403).json({
          success: false,
          error: 'STAGING_ONLY',
          message: 'Cleanup preview is restricted to the akesevai_staging database.'
        });
      }

      const purgeEnabled = String(env.ENABLE_EXPIRED_EXAM_PURGE || '').trim().toLowerCase() === 'true';
      if (purgeEnabled) {
        return res.status(409).json({
          success: false,
          error: 'PURGE_MUST_REMAIN_DISABLED',
          message: 'Read-only preview is blocked while permanent cleanup is enabled. Disable purge first.'
        });
      }

      const todayObj = getKolkataToday();
      const candidates = await findExpiredExamCandidates(Notification, todayObj);
      return res.json({
        success: true,
        mode: 'dry_run',
        dryRun: true,
        readOnly: true,
        persisted: false,
        deletedCount: 0,
        database: activeDbName,
        todayIst: todayObj.isoDate,
        gracePeriodDays: 10,
        candidatesFound: candidates.length,
        candidates
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        error: 'CLEANUP_DRY_RUN_ERROR',
        message: err.message
      });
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
