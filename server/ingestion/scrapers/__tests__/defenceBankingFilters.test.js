import test from 'node:test';
import assert from 'node:assert/strict';
import { isDefenceNonRecruitmentNotice } from '../defenceTeachingScraper.js';
import { isBankingNonRecruitmentNotice } from '../bankingScraper.js';

test('defence scraper filter excludes outcomes and keeps recruitment notices', () => {
  for (const title of ['Final Result of Agniveer Recruitment', 'Admit Card Download', 'Answer Key', 'Merit List']) {
    assert.equal(isDefenceNonRecruitmentNotice(title), true, title);
  }
  for (const title of ['Agniveer Recruitment Notification', 'Navy SSC Officer Entry', 'Air Force Intake Notification', 'Agniveer Recruitment corrigendum: revised age limit']) {
    assert.equal(isDefenceNonRecruitmentNotice(title), false, title);
  }
});

test('banking scraper filter excludes outcomes and keeps recruitment notices', () => {
  for (const title of ['IBPS CRP Result', 'SBI Clerk Admit Card', 'Answer Key', 'Candidates provisionally selected']) {
    assert.equal(isBankingNonRecruitmentNotice(title), true, title);
  }
  for (const title of ['IBPS CRP PO Recruitment', 'Recruitment of Specialist Officers', 'SBI Clerk Recruitment', 'IBPS CRP PO corrigendum: revised application deadline']) {
    assert.equal(isBankingNonRecruitmentNotice(title), false, title);
  }
});
