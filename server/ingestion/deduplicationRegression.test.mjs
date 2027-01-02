import test from 'node:test';
import assert from 'node:assert/strict';
import { isDuplicateNotification } from './deduplicationHelper.js';
import { buildIdentityFingerprint, computeContentHash } from './corrigendumHelper.js';

function notice(overrides = {}) {
  const item = {
    id: 'notice-1', sourceKey: 'ibps', category: 'banking', organization: 'Institute of Banking Personnel Selection',
    service: 'IBPS PO Recruitment 2026', notificationNo: 'CRP PO/2026',
    openingDate: '01-10-2026', closingDate: '20-10-2026', detailsLink: 'https://www.ibps.in/po-2026.pdf',
    ingestionStatus: 'published', ...overrides
  };
  item.identityFingerprint = buildIdentityFingerprint(item);
  item.contentHash = computeContentHash(item);
  return item;
}

test('deduplication suppresses an identical notification without proposing a corrigendum', () => {
  const existing = notice();
  const candidate = notice({ id: 'candidate-2' });
  const result = isDuplicateNotification(candidate, [existing]);
  assert.equal(result.isDuplicate, true);
  assert.equal(result.isCorrigendumCandidate, false);
  assert.equal(result.matchedExistingId, existing.id);
});

test('deduplication detects a changed deadline as a corrigendum candidate for the same official notice number', () => {
  const existing = notice();
  const candidate = notice({ id: 'candidate-3', closingDate: '30-10-2026' });
  const result = isDuplicateNotification(candidate, [existing]);
  assert.equal(result.isDuplicate, true);
  assert.equal(result.isCorrigendumCandidate, true);
  assert.equal(result.reason, 'IDENTITY_FINGERPRINT_MATCH');
  assert.equal(result.matchedExistingId, existing.id);
});

test('deduplication remembers rejected content and does not requeue an unchanged rejected notice', () => {
  const rejected = notice({ ingestionStatus: 'rejected' });
  const candidate = notice({ id: 'candidate-4' });
  const result = isDuplicateNotification(candidate, [rejected]);
  assert.equal(result.isDuplicate, true);
  assert.equal(result.isRejectedHit, true);
  assert.equal(result.reason, 'REJECTED_MEMORY_SKIP');
});
