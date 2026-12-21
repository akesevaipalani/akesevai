import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLicRecruitmentTitle,
  isNiaclRecruitmentTitle
} from '../insurancePsuScraper.js';

test('LIC filter keeps recruitment notices and rejects unrelated assistant links', () => {
  assert.equal(isLicRecruitmentTitle('LIC AAO Recruitment 2027'), true);
  assert.equal(isLicRecruitmentTitle('Apprentice Development Officer Engagement'), true);
  assert.equal(isLicRecruitmentTitle('LIC Assistant Recruitment'), true);
  assert.equal(isLicRecruitmentTitle('Assistant Login'), false);
  assert.equal(isLicRecruitmentTitle('Recruitment Results Archive'), false);
});

test('NIACL filter keeps recruitment notices and rejects generic navigation links', () => {
  assert.equal(isNiaclRecruitmentTitle('Recruitment of Administrative Officers'), true);
  assert.equal(isNiaclRecruitmentTitle('Detailed Advertisement - Assistant Recruitment'), true);
  assert.equal(isNiaclRecruitmentTitle('Assistant Login'), false);
  assert.equal(isNiaclRecruitmentTitle('Officer Login'), false);
  assert.equal(isNiaclRecruitmentTitle('Investor Advertisement'), false);
  assert.equal(isNiaclRecruitmentTitle('Final Result Announced - Archive'), false);
});
