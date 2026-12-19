import test from 'node:test';
import assert from 'node:assert/strict';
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
