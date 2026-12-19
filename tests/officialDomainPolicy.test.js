import test from 'node:test';
import assert from 'node:assert/strict';
import { validateExplicitSourceUrl } from '../server/ingestion/officialDomainPolicy.js';

test('registered TNPSC notice host is accepted', () => {
  const result = validateExplicitSourceUrl('https://www.tnpsc.gov.in/notice', 'tnpsc', 'notice');
  assert.equal(result.valid, true);
  assert.equal(result.host, 'www.tnpsc.gov.in');
});

test('unregistered source key is rejected even for a government-looking domain', () => {
  const result = validateExplicitSourceUrl('https://example.gov.in/notice', 'unknown_recruitment_source', 'notice');
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'UNREGISTERED_SOURCE_POLICY');
});

test('untrusted application domain is rejected for a registered source', () => {
  const result = validateExplicitSourceUrl('https://apply.example.gov.in/form', 'tnpsc', 'apply');
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'UNTRUSTED_APPLY_DOMAIN');
});

test('review-only third-party application vendor is not auto-accepted', () => {
  const result = validateExplicitSourceUrl('https://jobapply.in/bel/form', 'bel_psu', 'apply');
  assert.equal(result.valid, false);
  assert.equal(result.reviewOnlyVendor, true);
  assert.equal(result.reason, 'THIRD_PARTY_APPLY_VENDOR_REQUIRES_REVIEW');
  assert.equal(result.severity, 'review');
});

test('registered TNPSC application host is accepted', () => {
  const result = validateExplicitSourceUrl('https://apply.tnpscexams.in/form', 'tnpsc', 'apply');
  assert.equal(result.valid, true);
});
