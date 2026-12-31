import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCentralRecruitmentLinks } from './scrapers/centralGovtScraper.js';

test('BHEL parser accepts official careers links only', () => {
  const html = '<a href="/careers/job-openings">Recruitment of Engineer Trainees</a><a href="https://evil.example/job">Recruitment vacancy</a>';
  const items = parseCentralRecruitmentLinks(html, { key: 'bhel_psu', url: 'https://careers.bhel.in/' });
  assert.equal(items.length, 1);
  assert.equal(items[0].organization, 'Bharat Heavy Electricals Limited (BHEL)');
  assert.equal(items[0].detailsLink, 'https://careers.bhel.in/careers/job-openings');
});

test('NCS directory parser accepts only registered NCS links', () => {
  const html = '<a href="/pages/job-details.aspx?id=123">Government Recruitment Vacancy Notification</a><a href="https://fake.example/jobs">Government job recruitment vacancy</a>';
  const items = parseCentralRecruitmentLinks(html, { key: 'ncs_govt_jobs', url: 'https://www.ncs.gov.in/pages/govt-job-vacancies.aspx' });
  assert.equal(items.length, 1);
  assert.equal(items[0].organization, 'National Career Service Government Jobs Directory');
  assert.equal(items[0].detailsLink, 'https://www.ncs.gov.in/pages/job-details.aspx?id=123');
});
