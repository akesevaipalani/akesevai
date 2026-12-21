import test from 'node:test';
import assert from 'node:assert/strict';
import { isIndiaPostRecruitmentNotice } from '../centralGovtScraper.js';

test('India Post filter retains GDS recruitment corrigenda', () => {
  assert.equal(isIndiaPostRecruitmentNotice('GDS Online Engagement Schedule 2027'), true);
  assert.equal(isIndiaPostRecruitmentNotice('Corrigendum to GDS Online Engagement Notification'), true);
  assert.equal(isIndiaPostRecruitmentNotice('Corrigendum - Gramin Dak Sevak Recruitment'), true);
});

test('India Post filter excludes result, status and unrelated notices', () => {
  assert.equal(isIndiaPostRecruitmentNotice('GDS Online Engagement Result'), false);
  assert.equal(isIndiaPostRecruitmentNotice('Gramin Dak Sevak Merit List'), false);
  assert.equal(isIndiaPostRecruitmentNotice('Engagement Status Schedule'), false);
  assert.equal(isIndiaPostRecruitmentNotice('Special Drive for Office Transfers'), false);
});
