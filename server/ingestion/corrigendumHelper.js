// server/ingestion/corrigendumHelper.js
// Identity vs Content Hashing, Safe Corrigendum / Deadline-Extension Detection & Revision History

import crypto from 'crypto';
import {
  getKolkataToday,
  parseDateDetailed,
  isGenericRootHomepage
} from '../../src/utils/notificationDateHelper.js';
import { validateExplicitSourceUrl } from './officialDomainPolicy.js';
import { isGenericListingOrDirectoryUrl, isPdfPathname } from './trustScoringEngine.js';

export function normalizeCleanText(str) {
  if (!str) return '';
  return String(str)
    .toLowerCase()
    .replace(/[^\w\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips corrigendum / addendum / date-extension / result / admit-card / postponement / cancellation
 * wrappers from titles so lifecycle updates match back deterministically to their parent exam notice
 * instead of creating duplicate notifications.
 */
export function stripCorrigendumMarkers(title) {
  if (!title) return '';
  return String(title)
    .replace(/\b(corrigendum|addendum|extension notice|last date extended|date extended|revised notice|revised schedule|revised dates|updated notice|notice regarding extension|written exam result(?:s)? published|final result(?:s)? published|prelims result(?:s)? published|mains result(?:s)? published|result(?:s)? published|result(?:s)? declared|written exam result(?:s)?|final result(?:s)?|prelims result(?:s)?|mains result(?:s)?|selection list|merit list|shortlisted candidates|result notice|exam result(?:s)?|result(?:s)?|(?:tentative|provisional|final)?\s*answer key(?:s)?(?:\s+(?:download|released|published|available|link|out|issued))?|key challenge|objection tracker|(?:admit card(?:s)?|hall ticket(?:s)?|call letter(?:s)?)(?:\s+(?:download|released|published|available|link|out|issued))?|exam postponed notice|postponement notice|exam postponed|postponed|exam cancelled notice|cancellation notice|exam cancelled|cancelled|revised exam date|exam rescheduled)\b\s*[:\-–—]?\s*/gi, ' ')
    .replace(/\(\s*(corrigendum|addendum|date extended|extended|revised|updated|result(?:s)?|answer key|admit card|hall ticket|postponed|cancelled)\s*\)/gi, ' ')
    .replace(/[\-–—:]+\s*$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds an immutable identity fingerprint (explicitly excludes mutable deadlines & querystrings).
 */
export function buildIdentityFingerprint(item = {}) {
  const normSourceKey = normalizeCleanText(item.sourceKey || '');
  const normCategory = normalizeCleanText(item.category || 'other');
  const normOrg = normalizeCleanText(item.organization || '');
  const normNotifNo = normalizeCleanText(item.notificationNo || '');
  const normBaseService = normalizeCleanText(stripCorrigendumMarkers(item.service || ''));
  const normBaseLink = String(item.detailsLink || '').split('#')[0].split('?')[0].trim().toLowerCase();

  // When an official notificationNo is available within the org/category, key identity cleanly
  // around (category|org|notifNo) or canonical link/title fallback.
  const payload = normNotifNo && normNotifNo.length > 2
    ? `${normSourceKey}|${normCategory}|${normOrg}|NO:${normNotifNo}`
    : `${normSourceKey}|${normCategory}|${normOrg}|SVC:${normBaseService}|LNK:${normBaseLink}`;

  return crypto.createHash('sha256').update(payload).digest('hex');
}

function isPlaceholderValue(field, val) {
  const str = String(val || '').trim().toLowerCase();
  if (!str) return true;
  if (field === 'examDate' && (str === 'announced soon' || str === 'to be announced' || str === 'not_announced')) return true;
  if ((field === 'qualification' || field === 'ageLimit' || field === 'applicationFee') && (str === 'refer official notification' || str === 'not specified')) return true;
  if ((field === 'posts' || field === 'vacancies') && (str === 'not specified' || str === 'multiple posts')) return true;
  return false;
}

function normalizeHashField(field, val) {
  if (isPlaceholderValue(field, val)) return '';
  return normalizeCleanText(val || '');
}

/**
 * Computes full content hash over all mutable notification fields so any change
 * (closingDate extension, examDate reschedule, eligibility/fee/PDF/link or vacancy update) is detected.
 */
export function computeContentHash(item = {}) {
  const normalizedDetailsLink = String(item.detailsLink || '').split('#')[0].trim().toLowerCase();
  const normalizedOfficialPdf = String(item.officialPdfUrl || '').split('#')[0].trim().toLowerCase();
  const normalizedOfficialNotice = String(item.officialNotificationUrl || '').split('#')[0].trim().toLowerCase();
  const normalizedResultUrl = String(item.resultUrl || item.verifiedResultLink || '').split('#')[0].trim().toLowerCase();
  const canonical = {
    service: normalizeCleanText(item.service || ''),
    postName: normalizeCleanText(item.postName || ''),
    notificationNo: normalizeCleanText(item.notificationNo || ''),
    openingDate: normalizeCleanText(item.openingDate || ''),
    closingDate: normalizeCleanText(item.closingDate || ''),
    extendedClosingDate: normalizeCleanText(item.extendedClosingDate || ''),
    admitCardDate: normalizeCleanText(item.admitCardDate || ''),
    admitCardUrl: String(item.admitCardUrl || '').split('#')[0].trim().toLowerCase(),
    examDate: normalizeCleanText(item.examDate || ''),
    answerKeyDate: normalizeCleanText(item.answerKeyDate || ''),
    answerKeyUrl: String(item.answerKeyUrl || '').split('#')[0].trim().toLowerCase(),
    resultDate: normalizeCleanText(item.resultDate || ''),
    resultUrl: normalizedResultUrl,
    lifecycleStatus: normalizeCleanText(item.lifecycleStatus || ''),
    posts: normalizeCleanText(item.posts || ''),
    qualification: normalizeHashField('qualification', item.qualification),
    ageLimit: normalizeHashField('ageLimit', item.ageLimit),
    applicationFee: normalizeHashField('applicationFee', item.applicationFee),
    detailsLink: normalizedDetailsLink,
    applyLink: String(item.applyLink || '').split('#')[0].trim().toLowerCase(),
    officialPdfUrl: normalizedOfficialPdf && normalizedOfficialPdf !== normalizedDetailsLink ? normalizedOfficialPdf : '',
    officialNotificationUrl: normalizedOfficialNotice && normalizedOfficialNotice !== normalizedDetailsLink ? normalizedOfficialNotice : '',
    sourcePublishedAt: normalizeCleanText(item.sourcePublishedAt || '')
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

const SNAPSHOT_FIELDS = [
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
  'answerKeyDate',
  'answerKeyUrl',
  'resultDate',
  'resultUrl',
  'verifiedResultLink',
  'lifecycleStatus',
  'postponedReason',
  'cancelledReason',
  'posts',
  'qualification',
  'ageLimit',
  'applicationFee',
  'detailsLink',
  'applyLink',
  'officialPdfUrl',
  'officialNotificationUrl',
  'sourcePublishedAt',
  'contentHash'
];

export function extractSnapshotValues(doc = {}) {
  const snap = {};
  for (const field of SNAPSHOT_FIELDS) {
    snap[field] = doc[field] ?? '';
  }
  return snap;
}

/**
 * Safely merges non-empty candidate fields onto existing doc without ever overwriting
 * populated dates/metadata with blanks or "Announced Soon".
 */
export function buildNonDestructiveMerge(existing = {}, candidate = {}) {
  const merged = {};
  const changedFields = [];
  const previousValues = extractSnapshotValues(existing);

  const trackFields = [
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
    'answerKeyDate',
    'answerKeyUrl',
    'resultDate',
    'resultUrl',
    'verifiedResultLink',
    'lifecycleStatus',
    'postponedReason',
    'cancelledReason',
    'posts',
    'qualification',
    'ageLimit',
    'applicationFee',
    'detailsLink',
    'applyLink',
    'officialPdfUrl',
    'officialNotificationUrl',
    'sourcePublishedAt'
  ];

  for (const field of trackFields) {
    const newVal = String(candidate[field] ?? '').trim();
    const oldVal = String(existing[field] ?? '').trim();

    if (isPlaceholderValue(field, newVal)) {
      // Never erase valid existing field with empty or placeholder
      continue;
    }

    if (
      (field === 'officialPdfUrl' || field === 'officialNotificationUrl') &&
      !oldVal &&
      newVal.split('#')[0].trim().toLowerCase() === String(existing.detailsLink || '').split('#')[0].trim().toLowerCase()
    ) {
      // Legacy records store PDF/notice URL in detailsLink; do not create spurious diffs when identical
      continue;
    }

    if (normalizeCleanText(newVal) !== normalizeCleanText(oldVal) && newVal !== oldVal) {
      merged[field] = newVal;
      changedFields.push(field);
    }
  }

  return { merged, changedFields, previousValues };
}

/**
 * Evaluates a candidate against a matched parent record when contentHash differs.
 * Enforces manualOverrideLock protection, official document verification,
 * non-shortening closingDate rule, and complete revision history preservation.
 */
export function evaluateCorrigendumUpdate(params = {}) {
  const {
    existing,
    candidate,
    ambiguousMatchCount = 1,
    docVerification = { docState: 'unavailable', reason: 'NOT_RUN' },
    runId = '',
    fencingToken = 0,
    jobId = '',
    now = new Date(),
    today = getKolkataToday(now),
    env = process.env,
    allowHttpForLocalMock = false
  } = params;

  const autoPublishEnabled = String(env?.AUTO_PUBLISH_ENABLED || '').trim().toLowerCase() === 'true';
  const autoPublishResults = String(env?.AUTO_PUBLISH_RESULTS || '').trim().toLowerCase() === 'true';
  const candidateContentHash = computeContentHash(candidate);
  const existingContentHash = existing.contentHash || computeContentHash(existing);

  if (candidateContentHash === existingContentHash) {
    return { decision: 'exact_duplicate', reason: 'CONTENT_HASH_MATCH' };
  }

  // Same-job crash recovery safeguard: do not misclassify partial retry as corrigendum
  if (existing.originJobId && jobId && existing.originJobId === jobId) {
    return { decision: 'exact_duplicate', reason: 'SAME_JOB_IDEMPOTENT_RETRY' };
  }

  if (ambiguousMatchCount > 1) {
    return { decision: 'pending_corrigendum_review', reason: 'AMBIGUOUS_PARENT_MATCH' };
  }

  // Detect result announcement, answer key, admit card/hall ticket, postponement, cancellation, or deadline extension
  const candTitleLower = String(candidate.service || '').toLowerCase();
  const isAnswerKeyCandidate = Boolean(
    String(candidate.answerKeyUrl || '').trim() ||
    String(candidate.answerKeyDate || '').trim() ||
    /\b(answer key(?:s)?|tentative key|provisional key|final key|key challenge|objection tracker)\b/i.test(candTitleLower)
  );
  const isResultCandidate = Boolean(
    !isAnswerKeyCandidate && (
      candidate.noticeType === 'result_key' ||
      String(candidate.resultUrl || candidate.verifiedResultLink || '').trim() ||
      String(candidate.resultDate || '').trim() ||
      /\b(result(?:s)?|merit list|selection list|shortlisted candidates|score card)\b/i.test(candTitleLower)
    )
  );
  const isPostponedCandidate = Boolean(
    String(candidate.lifecycleStatus || '').toUpperCase() === 'POSTPONED' ||
    /\b(postponed|postponement|exam rescheduled)\b/i.test(candTitleLower)
  );
  const isCancelledCandidate = Boolean(
    String(candidate.lifecycleStatus || '').toUpperCase() === 'CANCELLED' ||
    /\b(cancelled|cancellation notice|withdrawn)\b/i.test(candTitleLower)
  );
  const isAdmitCardCandidate = Boolean(
    String(candidate.admitCardDate || '').trim() ||
    String(candidate.admitCardUrl || '').trim() ||
    /\b(admit card|hall ticket|call letter)\b/i.test(candTitleLower)
  );

  // For result / answer-key / admit-card notices matched onto an existing exam, preserve the parent's recruitment title
  // while proposing ONLY the verified event URL/date/status without overwriting core recruitment fields!
  const effectiveCandidate = { ...candidate };
  const candNoticeLink = String(candidate.officialPdfUrl || candidate.detailsLink || '').trim();
  const candHasSpecificUrl = Boolean(candNoticeLink && !isGenericRootHomepage(candNoticeLink) && !isGenericListingOrDirectoryUrl(candNoticeLink));
  if (isResultCandidate && existing.service && !effectiveCandidate.resultUrl && candHasSpecificUrl) {
    effectiveCandidate.resultUrl = candNoticeLink;
    effectiveCandidate.verifiedResultLink = candNoticeLink;
  }
  if (isAnswerKeyCandidate && existing.service && !effectiveCandidate.answerKeyUrl && candHasSpecificUrl) {
    effectiveCandidate.answerKeyUrl = candNoticeLink;
  }
  if (isAdmitCardCandidate && existing.service && !effectiveCandidate.admitCardUrl && candHasSpecificUrl) {
    effectiveCandidate.admitCardUrl = candNoticeLink;
  }
  if (
    (isResultCandidate || isAnswerKeyCandidate || isAdmitCardCandidate || isPostponedCandidate || isCancelledCandidate) &&
    existing.service &&
    stripCorrigendumMarkers(candidate.service).toLowerCase() === stripCorrigendumMarkers(existing.service).toLowerCase()
  ) {
    effectiveCandidate.service = existing.service;
  }
  if (isPostponedCandidate && !effectiveCandidate.lifecycleStatus) {
    effectiveCandidate.lifecycleStatus = 'POSTPONED';
  }
  if (isCancelledCandidate && !effectiveCandidate.lifecycleStatus) {
    effectiveCandidate.lifecycleStatus = 'CANCELLED';
  }

  const { merged, changedFields, previousValues } = buildNonDestructiveMerge(existing, effectiveCandidate);
  if (changedFields.length === 0) {
    return { decision: 'exact_duplicate', reason: 'NO_MATERIAL_FIELD_CHANGES' };
  }

  // Check if a populated closingDate/openingDate would be cleared (blocker)
  const existingClose = parseDateDetailed(existing.closingDate);
  const candClose = parseDateDetailed(effectiveCandidate.closingDate);
  const candOpen = parseDateDetailed(effectiveCandidate.openingDate || existing.openingDate);
  const candExam = parseDateDetailed(effectiveCandidate.examDate || existing.examDate);
  const candAdmit = parseDateDetailed(effectiveCandidate.admitCardDate || '');
  const candAnswerKeyRaw = String(effectiveCandidate.answerKeyDate || '').trim();
  const candAnswerKey = parseDateDetailed(candAnswerKeyRaw);
  const candResult = parseDateDetailed(effectiveCandidate.resultDate || '');
  const candPub = parseDateDetailed(effectiveCandidate.sourcePublishedAt || '');

  // Reject invalid calendar dates immediately (all dates including answerKeyDate in IST)
  const hasInvalidAnswerKeyDate = Boolean(
    candAnswerKeyRaw &&
    (candAnswerKey.kind === 'invalid_calendar' || (!candAnswerKey.valid && candAnswerKey.kind !== 'not_announced'))
  );
  if (
    candClose.kind === 'invalid_calendar' ||
    candOpen.kind === 'invalid_calendar' ||
    candExam.kind === 'invalid_calendar' ||
    candAdmit.kind === 'invalid_calendar' ||
    hasInvalidAnswerKeyDate ||
    candResult.kind === 'invalid_calendar' ||
    candPub.kind === 'invalid_calendar'
  ) {
    return { decision: 'quarantined_corrigendum', reason: 'CORRIGENDUM_INVALID_CALENDAR_DATE', changedFields, previousValues };
  }

  // Chronological conflicts across all dates (IST)
  if (candOpen.valid && candClose.valid && candClose.components.epochDays < candOpen.components.epochDays) {
    return { decision: 'quarantined_corrigendum', reason: 'CORRIGENDUM_CLOSING_BEFORE_OPENING', changedFields, previousValues };
  }
  if (candOpen.valid && candExam.valid && candExam.components.epochDays < candOpen.components.epochDays) {
    return { decision: 'quarantined_corrigendum', reason: 'CORRIGENDUM_EXAM_BEFORE_OPENING', changedFields, previousValues };
  }
  if (candAdmit.valid && candOpen.valid && candAdmit.components.epochDays < candOpen.components.epochDays) {
    return { decision: 'quarantined_corrigendum', reason: 'CORRIGENDUM_ADMIT_CARD_BEFORE_OPENING', changedFields, previousValues };
  }
  if (candAdmit.valid && candExam.valid && candAdmit.components.epochDays > candExam.components.epochDays) {
    return { decision: 'quarantined_corrigendum', reason: 'CORRIGENDUM_ADMIT_CARD_AFTER_EXAM', changedFields, previousValues };
  }
  if (candAnswerKey.valid) {
    if (candAnswerKey.components.epochDays > today.epochDays) {
      return { decision: 'quarantined_corrigendum', reason: 'CORRIGENDUM_FUTURE_ANSWER_KEY_DATE', changedFields, previousValues };
    }
    if (candExam.valid && candAnswerKey.components.epochDays < candExam.components.epochDays) {
      return { decision: 'quarantined_corrigendum', reason: 'CORRIGENDUM_ANSWER_KEY_BEFORE_EXAM', changedFields, previousValues };
    }
    if (candOpen.valid && candAnswerKey.components.epochDays < candOpen.components.epochDays) {
      return { decision: 'quarantined_corrigendum', reason: 'CORRIGENDUM_ANSWER_KEY_BEFORE_OPENING', changedFields, previousValues };
    }
  }
  if (candResult.valid) {
    if (candResult.components.epochDays > today.epochDays) {
      return { decision: 'quarantined_corrigendum', reason: 'CORRIGENDUM_FUTURE_RESULT_DATE', changedFields, previousValues };
    }
    if (candExam.valid && candResult.components.epochDays < candExam.components.epochDays) {
      return { decision: 'quarantined_corrigendum', reason: 'CORRIGENDUM_RESULT_BEFORE_EXAM', changedFields, previousValues };
    }
    if (candOpen.valid && candResult.components.epochDays < candOpen.components.epochDays) {
      return { decision: 'quarantined_corrigendum', reason: 'CORRIGENDUM_RESULT_BEFORE_OPENING', changedFields, previousValues };
    }
  }

  // H-2143-1: Always compute deadline-extension metadata, updateCategory, changeType, corrigendumSummary,
  // updateEvidence, and revisionEntry BEFORE manualOverrideLock / !docVerified / review gates so proposals
  // queued against Admin-approved or unverified parents never lose classification, extension dates, or evidence.
  let isDateExtended = false;
  let isClosingDateShortened = false;
  if (existingClose.valid && candClose.valid) {
    if (candClose.components.epochDays < existingClose.components.epochDays) {
      isClosingDateShortened = true;
    } else if (candClose.components.epochDays > existingClose.components.epochDays) {
      isDateExtended = true;
      if (!merged.extendedClosingDate) merged.extendedClosingDate = merged.closingDate || effectiveCandidate.closingDate;
      if (!existing.originalClosingDate && existing.closingDate) {
        merged.originalClosingDate = existing.closingDate;
      }
    }
  } else if (!existingClose.valid && candClose.valid && candClose.components.epochDays >= today.epochDays) {
    isDateExtended = true;
  }

  // M-2147-2: Independently validate EVERY candidate & merged result URL regardless of isAnswerKeyCandidate,
  // BEFORE computing lifecycleStatus / summary / evidence or hitting manualOverrideLock.
  const sourceKey = candidate.sourceKey || existing.sourceKey || '';
  const isHttpsOrAllowedMock = (rawUrl) => (
    allowHttpForLocalMock ? /^https?:\/\//i.test(rawUrl) : /^https:\/\//i.test(rawUrl)
  );
  const proposedResultUrl = String(merged.resultUrl || merged.verifiedResultLink || '').trim();
  let resultUrlGateFailure = null;
  const allResultUrlEntries = [
    ['RESULT_URL', candidate.resultUrl],
    ['RESULT_URL', merged.resultUrl],
    ['VERIFIED_RESULT_LINK', candidate.verifiedResultLink],
    ['VERIFIED_RESULT_LINK', merged.verifiedResultLink]
  ];
  for (const [label, rawResUrl] of allResultUrlEntries) {
    const trimmedRes = String(rawResUrl || '').trim();
    if (!trimmedRes) continue;
    const resCheck = validateExplicitSourceUrl(trimmedRes, sourceKey, 'notice', { allowHttpForLocalMock });
    if (!isHttpsOrAllowedMock(trimmedRes)) {
      resultUrlGateFailure = {
        decision: 'quarantined_corrigendum',
        reason: `${label}_NON_HTTPS_URL`
      };
      break;
    }
    if (!resCheck.valid && resCheck.severity === 'quarantine') {
      resultUrlGateFailure = {
        decision: 'quarantined_corrigendum',
        reason: `${label}_${resCheck.reason || 'UNTRUSTED_OR_MALFORMED'}`
      };
      break;
    }
  }
  if (!resultUrlGateFailure && isResultCandidate) {
    if (!proposedResultUrl) {
      resultUrlGateFailure = {
        decision: 'pending_corrigendum_review',
        reason: 'RESULT_URL_UNVERIFIED_RETAIN_RESULT_AWAITED'
      };
    } else {
      const resUrlCheck = validateExplicitSourceUrl(proposedResultUrl, sourceKey, 'notice', { allowHttpForLocalMock });
      if (!isHttpsOrAllowedMock(proposedResultUrl) || !resUrlCheck.valid || isGenericRootHomepage(proposedResultUrl) || isGenericListingOrDirectoryUrl(proposedResultUrl)) {
        resultUrlGateFailure = {
          decision: (!isHttpsOrAllowedMock(proposedResultUrl) || resUrlCheck.severity === 'quarantine') ? 'quarantined_corrigendum' : 'pending_corrigendum_review',
          reason: !isHttpsOrAllowedMock(proposedResultUrl)
            ? 'RESULT_URL_NON_HTTPS_URL'
            : `RESULT_URL_${resUrlCheck.reason || 'GENERIC_OR_UNVERIFIED'}`
        };
      } else if (!merged.lifecycleStatus) {
        merged.lifecycleStatus = 'RESULT_PUBLISHED';
        if (!changedFields.includes('lifecycleStatus')) changedFields.push('lifecycleStatus');
      }
    }
  }

  const docState = docVerification?.docState || 'unavailable';
  const docVerified = docState === 'structurally_verified' || docState === 'html_notice_verified';
  const nextSnapshot = extractSnapshotValues({ ...existing, ...merged, contentHash: candidateContentHash });
  const isVacancyUpdate = Boolean(
    changedFields.includes('posts') &&
    !isResultCandidate &&
    !isAnswerKeyCandidate &&
    !isCancelledCandidate &&
    !isPostponedCandidate &&
    !isDateExtended &&
    !isAdmitCardCandidate
  );
  const updateCategory = isResultCandidate
    ? 'result_announcement'
    : (isAnswerKeyCandidate
      ? 'answer_key'
      : (isCancelledCandidate
        ? 'cancellation'
        : (isPostponedCandidate
          ? 'postponement'
          : (isDateExtended
            ? 'deadline_extension'
            : (isAdmitCardCandidate
              ? 'admit_card'
              : (isVacancyUpdate
                ? 'vacancy_update'
                : (changedFields.some((f) => ['openingDate', 'closingDate', 'examDate', 'admitCardDate', 'resultDate', 'answerKeyDate'].includes(f))
                  ? 'date_correction'
                  : 'corrigendum')))))));
  const changeType = isResultCandidate
    ? 'result_announced'
    : (isAnswerKeyCandidate
      ? 'answer_key_released'
      : (isCancelledCandidate
        ? 'exam_cancelled'
        : (isPostponedCandidate
          ? 'exam_postponed'
          : (isDateExtended
            ? 'deadline_extended'
            : (isAdmitCardCandidate
              ? 'admit_card_released'
              : (isVacancyUpdate
                ? 'vacancy_updated'
                : (changedFields.includes('examDate') ? 'exam_rescheduled' : 'corrigendum_update')))))));

  const summaryParts = [];
  if (isResultCandidate) {
    summaryParts.push(`Official result announcement detected${merged.resultDate ? ` (${merged.resultDate})` : ''}`);
  }
  if (isAnswerKeyCandidate) {
    summaryParts.push(`Official answer key detected${merged.answerKeyDate ? ` (${merged.answerKeyDate})` : ''}`);
  }
  if (isPostponedCandidate) {
    summaryParts.push('Examination postponed notice detected');
  }
  if (isCancelledCandidate) {
    summaryParts.push('Examination cancellation notice detected');
  }
  if (merged.closingDate && existing.closingDate) {
    summaryParts.push(
      isClosingDateShortened
        ? `Closing date shortened: ${existing.closingDate} -> ${merged.closingDate}`
        : `Closing date extended: ${existing.closingDate} -> ${merged.closingDate}`
    );
  } else if (merged.closingDate) {
    summaryParts.push(`Closing date updated: ${merged.closingDate}`);
  }
  if (merged.admitCardDate || merged.admitCardUrl) {
    summaryParts.push(`Admit card / hall ticket update detected${merged.admitCardDate ? ` (${merged.admitCardDate})` : ''}`);
  }
  if (merged.examDate && existing.examDate) {
    summaryParts.push(`Exam date updated: ${existing.examDate} -> ${merged.examDate}`);
  }
  if (merged.posts && existing.posts) {
    summaryParts.push(`Vacancies updated: ${existing.posts} -> ${merged.posts}`);
  }
  if (merged.qualification) {
    summaryParts.push(`Qualification updated: ${merged.qualification}`);
  }
  if (merged.applicationFee) {
    summaryParts.push(`Fee updated: ${merged.applicationFee}`);
  }
  if (merged.officialPdfUrl) {
    summaryParts.push('Official PDF URL updated');
  }
  if (summaryParts.length === 0) {
    summaryParts.push(`Corrigendum updated fields: ${changedFields.join(', ')}`);
  }
  const corrigendumSummary = summaryParts.join(' | ');

  const officialSourceUrl = merged.resultUrl || merged.answerKeyUrl || merged.admitCardUrl || candidate.officialPdfUrl || candidate.detailsLink || existing.detailsLink || '';
  const fetchedAtIso = candidate.fetchedAt
    ? new Date(candidate.fetchedAt).toISOString()
    : (candidate.lastScrapedAt ? new Date(candidate.lastScrapedAt).toISOString() : now.toISOString());
  const updateEvidence = {
    sourceUrl: candidate.sourceUrl || officialSourceUrl,
    officialSourceUrl,
    fetchedAt: fetchedAtIso,
    publicationDate: String(candidate.sourcePublishedDate || candidate.sourcePublishedAt || merged.resultDate || merged.answerKeyDate || merged.admitCardDate || '').trim(),
    detectedChanges: changedFields,
    previousValues,
    newValues: nextSnapshot,
    docVerificationStatus: docState,
    updateCategory,
    detectedAt: now.toISOString()
  };

  const nextRevisionNo = (existing.revisionCount || 0) + 1;
  const revisionEntry = {
    revisionNo: nextRevisionNo,
    revisedAt: now,
    fetchedAt: fetchedAtIso,
    changeType,
    triggerSource: `scraper_${sourceKey}`,
    runId,
    fencingToken,
    sourceUrl: candidate.sourceUrl || officialSourceUrl,
    verifiedDocUrl: officialSourceUrl,
    summary: corrigendumSummary,
    changedFields,
    previousValues,
    newValues: nextSnapshot,
    evidence: updateEvidence,
    actor: 'automated_ingestion'
  };

  const richProposalMeta = {
    updateCategory,
    changeType,
    isDateExtended,
    updateEvidence,
    changedFields,
    previousValues,
    proposedFields: merged,
    revisionEntry,
    corrigendumSummary
  };

  // M-2145-1 & M-2147-2: Execute ALL security quarantine gates (ALL raw candidate + merged URLs and malformed documents)
  // BEFORE any manualOverrideLock or non-quarantine review early return so manualOverrideLock and answer-key
  // classification can NEVER bypass quarantine validation.
  if (resultUrlGateFailure && resultUrlGateFailure.decision === 'quarantined_corrigendum') {
    return {
      decision: resultUrlGateFailure.decision,
      reason: resultUrlGateFailure.reason,
      ...richProposalMeta
    };
  }

  const noticeUrlToCheck = String(candidate.detailsLink || existing.detailsLink || '').trim();
  const urlCheck = validateExplicitSourceUrl(noticeUrlToCheck, sourceKey, 'notice', { allowHttpForLocalMock });
  if (noticeUrlToCheck && !isHttpsOrAllowedMock(noticeUrlToCheck)) {
    return {
      decision: 'quarantined_corrigendum',
      reason: 'CORRIGENDUM_URL_NON_HTTPS_URL',
      ...richProposalMeta
    };
  }
  if (!urlCheck.valid && urlCheck.severity === 'quarantine') {
    return {
      decision: 'quarantined_corrigendum',
      reason: `CORRIGENDUM_URL_${urlCheck.reason}`,
      ...richProposalMeta
    };
  }

  const extraNoticeUrls = [
    ['CANDIDATE_DETAILS_LINK', candidate.detailsLink],
    ['MERGED_DETAILS_LINK', merged.detailsLink],
    ['OFFICIAL_PDF_URL', candidate.officialPdfUrl],
    ['MERGED_OFFICIAL_PDF_URL', merged.officialPdfUrl],
    ['OFFICIAL_NOTIFICATION_URL', candidate.officialNotificationUrl],
    ['MERGED_OFFICIAL_NOTIFICATION_URL', merged.officialNotificationUrl],
    ['SOURCE_URL', candidate.sourceUrl],
    ['CANDIDATE_RESULT_URL', candidate.resultUrl],
    ['CANDIDATE_VERIFIED_RESULT_LINK', candidate.verifiedResultLink],
    ['RESULT_URL', merged.resultUrl],
    ['VERIFIED_RESULT_LINK', merged.verifiedResultLink],
    ['CANDIDATE_ANSWER_KEY_URL', candidate.answerKeyUrl],
    ['ANSWER_KEY_URL', merged.answerKeyUrl],
    ['CANDIDATE_ADMIT_CARD_URL', candidate.admitCardUrl],
    ['ADMIT_CARD_URL', merged.admitCardUrl]
  ];
  for (const [label, rawExtraUrl] of extraNoticeUrls) {
    const trimmedExtra = String(rawExtraUrl || '').trim();
    if (!trimmedExtra) continue;
    if (!isHttpsOrAllowedMock(trimmedExtra)) {
      return {
        decision: 'quarantined_corrigendum',
        reason: `CORRIGENDUM_${label}_NON_HTTPS_URL`,
        ...richProposalMeta
      };
    }
    const extraCheck = validateExplicitSourceUrl(trimmedExtra, sourceKey, 'notice', { allowHttpForLocalMock });
    if (!extraCheck.valid && extraCheck.severity === 'quarantine') {
      return {
        decision: 'quarantined_corrigendum',
        reason: `CORRIGENDUM_${label}_${extraCheck.reason}`,
        ...richProposalMeta
      };
    }
  }

  let applyCheck = null;
  const applyUrlEntries = [
    ['CANDIDATE_APPLY_URL', candidate.applyLink],
    ['APPLY_URL', merged.applyLink]
  ];
  for (const [applyLabel, rawApplyUrl] of applyUrlEntries) {
    const trimmedApply = String(rawApplyUrl || '').trim();
    if (!trimmedApply) continue;
    if (!isHttpsOrAllowedMock(trimmedApply)) {
      return {
        decision: 'quarantined_corrigendum',
        reason: `CORRIGENDUM_${applyLabel}_NON_HTTPS_URL`,
        ...richProposalMeta
      };
    }
    const check = validateExplicitSourceUrl(trimmedApply, sourceKey, 'apply', { allowHttpForLocalMock });
    if (applyLabel === 'APPLY_URL') applyCheck = check;
    if (!check.valid && check.severity === 'quarantine') {
      return {
        decision: 'quarantined_corrigendum',
        reason: `CORRIGENDUM_${applyLabel}_${check.reason}`,
        ...richProposalMeta
      };
    }
  }

  if (!docVerified && docState === 'malformed') {
    return {
      decision: 'quarantined_corrigendum',
      reason: 'CORRIGENDUM_DOC_MALFORMED',
      ...richProposalMeta
    };
  }

  if (resultUrlGateFailure) {
    return {
      decision: resultUrlGateFailure.decision,
      reason: resultUrlGateFailure.reason,
      ...richProposalMeta
    };
  }

  // Future publication timestamp
  if (candPub.valid && (candPub.components.epochDays > today.epochDays || (candPub.instantMs !== null && candPub.instantMs > now.getTime()))) {
    return { decision: 'pending_corrigendum_review', reason: 'CORRIGENDUM_FUTURE_PUBLICATION_DATE', ...richProposalMeta };
  }

  // Manual Admin protection — NEVER overwrite Admin edits, while preserving full proposal classification & evidence
  if (existing.manualOverrideLock) {
    return { decision: 'pending_corrigendum_review', reason: 'MANUAL_OVERRIDE_LOCKED', ...richProposalMeta };
  }

  // Prevent empty/placeholder replacement when candidate dropped closingDate while changing title
  if (existingClose.valid && !candClose.valid && candidate.closingDate !== undefined && String(candidate.closingDate).trim() === '') {
    return { decision: 'pending_corrigendum_review', reason: 'CANDIDATE_MISSING_PREVIOUS_CLOSING_DATE', ...richProposalMeta };
  }

  // Never silently shorten an existing closing date
  if (isClosingDateShortened) {
    return {
      decision: 'pending_corrigendum_review',
      reason: 'CLOSING_DATE_SHORTENED_REQUIRES_REVIEW',
      ...richProposalMeta
    };
  }

  // Non-quarantine official host + document review checks required before any update
  if (!urlCheck.valid) {
    return {
      decision: 'pending_corrigendum_review',
      reason: `CORRIGENDUM_URL_${urlCheck.reason}`,
      ...richProposalMeta
    };
  }

  if (merged.applyLink) {
    if (applyCheck && !applyCheck.valid) {
      return {
        decision: 'pending_corrigendum_review',
        reason: `CORRIGENDUM_APPLY_URL_${applyCheck.reason}`,
        ...richProposalMeta
      };
    }
    if (isPdfPathname(merged.applyLink, { allowHttpForLocalMock })) {
      return {
        decision: 'pending_corrigendum_review',
        reason: 'CORRIGENDUM_APPLY_URL_IS_PDF',
        ...richProposalMeta
      };
    }
    if (isGenericRootHomepage(merged.applyLink)) {
      return {
        decision: 'pending_corrigendum_review',
        reason: 'CORRIGENDUM_GENERIC_APPLY_HOMEPAGE',
        ...richProposalMeta
      };
    }
    if (isGenericListingOrDirectoryUrl(merged.applyLink)) {
      return {
        decision: 'pending_corrigendum_review',
        reason: 'CORRIGENDUM_GENERIC_APPLY_LISTING_URL',
        ...richProposalMeta
      };
    }
  }

  if (!docVerified) {
    return {
      decision: 'pending_corrigendum_review',
      reason: `CORRIGENDUM_DOC_${docState.toUpperCase()}`,
      ...richProposalMeta
    };
  }

  if (!autoPublishEnabled || ((isResultCandidate || isAnswerKeyCandidate) && !autoPublishResults)) {
    return {
      decision: 'pending_corrigendum_review',
      reason: (isResultCandidate || isAnswerKeyCandidate) ? 'AUTO_PUBLISH_RESULTS_DISABLED_PROPOSAL' : 'AUTO_PUBLISH_DISABLED_PROPOSAL',
      ...richProposalMeta
    };
  }

  return {
    decision: 'apply_corrigendum_update',
    changeType,
    updateCategory,
    updateEvidence,
    isDateExtended,
    corrigendumSummary,
    changedFields,
    mergedFields: {
      ...merged,
      contentHash: candidateContentHash,
      hasCorrigendum: true,
      corrigendumSummary,
      corrigendumDetectedAt: now,
      lastScrapedAt: now,
      updatedAt: now
    },
    revisionEntry,
    expectedRevisionCount: existing.revisionCount || 0
  };
}
