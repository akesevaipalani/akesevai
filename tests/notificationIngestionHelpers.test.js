import test from 'node:test';
import assert from 'node:assert/strict';
import { getKolkataToday } from '../src/utils/notificationDateHelper.js';
import {
  normalizeText,
  generateNotificationFingerprint,
  buildDeterministicId,
  isDuplicateNotification
} from '../server/ingestion/deduplicationHelper.js';
import {
  buildIdentityFingerprint,
  computeContentHash,
  buildNonDestructiveMerge,
  stripCorrigendumMarkers
} from '../server/ingestion/corrigendumHelper.js';
import {
  isBlockedIp,
  isShortenerHost,
  validateExplicitSourceUrl
} from '../server/ingestion/officialDomainPolicy.js';

const notice = {
  sourceKey: 'tnpsc',
  category: 'tnpsc',
  organization: 'Tamil Nadu Public Service Commission',
  service: 'Combined Civil Services Examination',
  notificationNo: 'TNPSC 01/2026',
  closingDate: '31-12-2026',
  detailsLink: 'https://www.tnpsc.gov.in/notification.pdf'
};

test('notification fingerprints and IDs are deterministic', () => {
  assert.equal(generateNotificationFingerprint(notice), generateNotificationFingerprint({...notice}));
  assert.equal(buildDeterministicId('tnpsc', notice), buildDeterministicId('tnpsc', notice));
  assert.match(buildDeterministicId('tnpsc', notice), /^notif-tnpsc-[a-f0-9]{16}$/);
  assert.equal(normalizeText('  TNPSC:  JOB   Notice! '), 'tnpsc job notice');
});

test('identity fingerprint ignores changing closing date but content hash detects it', () => {
  const extended = {...notice, closingDate: '15-01-2027'};
  assert.equal(buildIdentityFingerprint(notice), buildIdentityFingerprint(extended));
  assert.notEqual(computeContentHash(notice), computeContentHash(extended));
});

test('non-destructive merge does not erase valid values with blank or placeholder fields', () => {
  const existing = {...notice, examDate: '20-02-2027', posts: '120'};
  const result = buildNonDestructiveMerge(existing, {
    ...notice,
    examDate: 'Announced Soon',
    posts: '',
    closingDate: '15-01-2027'
  });
  assert.deepEqual(result.changedFields, ['closingDate']);
  assert.deepEqual(result.merged, {closingDate: '15-01-2027'});
  assert.equal(result.previousValues.examDate, '20-02-2027');
});

test('corrigendum markers are stripped without losing base title', () => {
  assert.equal(stripCorrigendumMarkers('Corrigendum: Combined Civil Services Examination'), 'Combined Civil Services Examination');
});

test('deduplication distinguishes new notices and exact duplicates', () => {
  const candidate = {...notice};
  const fresh = isDuplicateNotification(candidate, []);
  assert.equal(fresh.isDuplicate, false);
  assert.equal(fresh.reason, 'NEW_RECORD');

  const duplicate = isDuplicateNotification(candidate, [{...notice}]);
  assert.equal(duplicate.isDuplicate, true);
  assert.equal(duplicate.isCorrigendumCandidate, false);
});

test('SSRF policy blocks loopback/private/reserved IPs and malformed IPs', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '192.168.1.1', '169.254.169.254', '::1', 'not-an-ip']) {
    assert.equal(isBlockedIp(ip), true, ip);
  }
  assert.equal(isBlockedIp('8.8.8.8'), false);
});

test('URL shortener host detection is case-insensitive', () => {
  assert.equal(isShortenerHost('BIT.LY'), true);
  assert.equal(isShortenerHost('example.com'), false);
});

test('official source policy accepts TNPSC official host and rejects untrusted host', () => {
  const official = validateExplicitSourceUrl('https://www.tnpsc.gov.in/notification.pdf', 'tnpsc', 'notice');
  assert.equal(official.valid, true);
  const untrusted = validateExplicitSourceUrl('https://example.com/notification.pdf', 'tnpsc', 'notice');
  assert.equal(untrusted.valid, false);
});


test('application URLs require the source-specific explicit apply-domain allowlist', () => {
  const allowed = validateExplicitSourceUrl('https://apply.tnpscexams.in/apply', 'tnpsc', 'apply');
  assert.equal(allowed.valid, true);

  const untrusted = validateExplicitSourceUrl('https://example.com/apply', 'tnpsc', 'apply');
  assert.equal(untrusted.valid, false);
  assert.equal(untrusted.reason, 'UNTRUSTED_APPLY_DOMAIN');

  const reviewOnly = validateExplicitSourceUrl('https://jobapply.in/apply', 'bel_psu', 'apply');
  assert.equal(reviewOnly.valid, false);
  assert.equal(reviewOnly.severity, 'review');
  assert.equal(reviewOnly.reviewOnlyVendor, true);
});

test('unsafe notification URLs are rejected before any fetch or publication', () => {
  const cases = [
    ['javascript:alert(1)', 'tnpsc', 'UNSAFE_URI_SCHEME'],
    ['https://user:pass@www.tnpsc.gov.in/notice.pdf', 'tnpsc', 'URL_CREDENTIALS_FORBIDDEN'],
    ['https://www.tnpsc.gov.in:8443/notice.pdf', 'tnpsc', 'NON_STANDARD_PORT'],
    ['https://127.0.0.1/notice.pdf', 'tnpsc', 'IP_LITERAL_FORBIDDEN'],
    ['https://bit.ly/tnpsc-notice', 'tnpsc', 'URL_SHORTENER_FORBIDDEN'],
    ['https://example.com/notice.pdf', 'unknown_source', 'UNREGISTERED_SOURCE_POLICY']
  ];

  for (const [url, sourceKey, reason] of cases) {
    const result = validateExplicitSourceUrl(url, sourceKey, 'notice');
    assert.equal(result.valid, false, url);
    assert.equal(result.reason, reason, url);
  }
});


import { evaluateCorrigendumUpdate } from '../server/ingestion/corrigendumHelper.js';

const corrigendumExisting = {
  ...notice,
  openingDate: '01-12-2026',
  sourcePublishedAt: '01-12-2026',
  closingDate: '31-12-2026',
  examDate: '20-02-2027',
  revisionCount: 2,
  contentHash: computeContentHash({
    ...notice,
    openingDate: '01-12-2026',
    sourcePublishedAt: '01-12-2026',
    closingDate: '31-12-2026',
    examDate: '20-02-2027'
  })
};

const corrigendumCandidate = (overrides = {}) => ({
  ...corrigendumExisting,
  closingDate: '15-01-2027',
  ...overrides
});

const corrigendumOptions = {
  now: new Date('2026-12-19T06:30:00.000Z'),
  today: getKolkataToday(new Date('2026-12-19T06:30:00.000Z')),
  docVerification: { docState: 'structurally_verified', reason: 'PDF_STRUCTURE_VALID' },
  env: { AUTO_PUBLISH_ENABLED: 'true' }
};

test('corrigendum deadline extension creates a revision only after official document verification', () => {
  const result = evaluateCorrigendumUpdate({
    existing: corrigendumExisting,
    candidate: corrigendumCandidate(),
    ...corrigendumOptions
  });

  assert.equal(result.decision, 'apply_corrigendum_update');
  assert.equal(result.changeType, 'deadline_extended');
  assert.equal(result.isDateExtended, true);
  assert.equal(result.expectedRevisionCount, 2);
  assert.equal(result.revisionEntry.revisionNo, 3);
  assert.deepEqual(result.revisionEntry.previousValues.closingDate, '31-12-2026');
  assert.equal(result.mergedFields.closingDate, '15-01-2027');
});

test('corrigendum deadline shortening is held for manual review', () => {
  const result = evaluateCorrigendumUpdate({
    existing: corrigendumExisting,
    candidate: corrigendumCandidate({ closingDate: '20-12-2026' }),
    ...corrigendumOptions
  });

  assert.equal(result.decision, 'pending_corrigendum_review');
  assert.equal(result.reason, 'CLOSING_DATE_SHORTENED_REQUIRES_REVIEW');
});

test('corrigendum with unverified document cannot update the parent notice', () => {
  const result = evaluateCorrigendumUpdate({
    existing: corrigendumExisting,
    candidate: corrigendumCandidate(),
    ...corrigendumOptions,
    docVerification: { docState: 'unavailable', reason: 'FETCH_FAILED' }
  });

  assert.equal(result.decision, 'pending_corrigendum_review');
  assert.equal(result.reason, 'CORRIGENDUM_DOC_UNAVAILABLE');
});

test('corrigendum never overwrites an administrator manual override', () => {
  const result = evaluateCorrigendumUpdate({
    existing: { ...corrigendumExisting, manualOverrideLock: true },
    candidate: corrigendumCandidate(),
    ...corrigendumOptions
  });

  assert.equal(result.decision, 'pending_corrigendum_review');
  assert.equal(result.reason, 'MANUAL_OVERRIDE_LOCKED');
});


test('corrigendum exact duplicate does not create an unnecessary revision', () => {
  const result = evaluateCorrigendumUpdate({
    existing: corrigendumExisting,
    candidate: { ...corrigendumExisting }
  });
  assert.equal(result.decision, 'exact_duplicate');
  assert.equal(result.reason, 'CONTENT_HASH_MATCH');
});

test('corrigendum with multiple possible parent notices is held for review', () => {
  const result = evaluateCorrigendumUpdate({
    existing: corrigendumExisting,
    candidate: corrigendumCandidate(),
    ambiguousMatchCount: 2,
    ...corrigendumOptions
  });
  assert.equal(result.decision, 'pending_corrigendum_review');
  assert.equal(result.reason, 'AMBIGUOUS_PARENT_MATCH');
});

test('same-job retry is idempotent and does not create another revision', () => {
  const result = evaluateCorrigendumUpdate({
    existing: { ...corrigendumExisting, originJobId: 'job-123' },
    candidate: corrigendumCandidate(),
    jobId: 'job-123',
    ...corrigendumOptions
  });
  assert.equal(result.decision, 'exact_duplicate');
  assert.equal(result.reason, 'SAME_JOB_IDEMPOTENT_RETRY');
});

test('verified corrigendum remains a review proposal when auto-publish is disabled', () => {
  const result = evaluateCorrigendumUpdate({
    existing: corrigendumExisting,
    candidate: corrigendumCandidate(),
    ...corrigendumOptions,
    env: { AUTO_PUBLISH_ENABLED: 'false' }
  });
  assert.equal(result.decision, 'pending_corrigendum_review');
  assert.equal(result.reason, 'AUTO_PUBLISH_DISABLED_PROPOSAL');
  assert.equal(result.revisionEntry.revisionNo, 3);
  assert.equal(result.proposedFields.closingDate, '15-01-2027');
});

test('corrigendum with an impossible calendar date is quarantined', () => {
  const result = evaluateCorrigendumUpdate({
    existing: corrigendumExisting,
    candidate: corrigendumCandidate({ closingDate: '31-02-2027' }),
    ...corrigendumOptions
  });
  assert.equal(result.decision, 'quarantined_corrigendum');
  assert.equal(result.reason, 'CORRIGENDUM_INVALID_CALENDAR_DATE');
});


test('rejected notice with unchanged content is suppressed by rejection memory', () => {
  const rejected = {
    ...notice,
    ingestionStatus: 'rejected',
    rejectedContentHash: computeContentHash(notice)
  };
  const result = isDuplicateNotification({ ...notice }, [rejected]);
  assert.equal(result.isRejectedHit, true);
  assert.equal(result.reason, 'REJECTED_MEMORY_SKIP');
});

test('changed content for a rejected notice is routed to corrigendum review', () => {
  const rejected = {
    ...notice,
    ingestionStatus: 'rejected',
    rejectedContentHash: computeContentHash(notice)
  };
  const corrected = { ...notice, closingDate: '15-01-2027' };
  const result = isDuplicateNotification(corrected, [rejected]);
  assert.equal(result.isDuplicate, true);
  assert.equal(result.isRejectedHit, false);
  assert.equal(result.isCorrigendumCandidate, true);
});
