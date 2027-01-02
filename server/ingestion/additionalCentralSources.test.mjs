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

test('Coast Guard and CSIR sources use verified official recruitment hosts', async () => {
  const { OFFICIAL_EXAM_SOURCES } = await import('./sourcesConfig.js');
  const { EXPLICIT_SOURCE_DOMAIN_MAP } = await import('./officialDomainPolicy.js');
  const coast = OFFICIAL_EXAM_SOURCES.find((source) => source.key === 'indian_coast_guard');
  const csir = OFFICIAL_EXAM_SOURCES.find((source) => source.key === 'csir_careers');
  assert.equal(new URL(coast.url).hostname, 'indiancoastguard.gov.in');
  assert.equal(new URL(csir.url).hostname, 'recruitment.csir.res.in');
  assert.ok(EXPLICIT_SOURCE_DOMAIN_MAP.indian_coast_guard.allowedNoticeHosts.includes('indiancoastguard.gov.in'));
  assert.ok(EXPLICIT_SOURCE_DOMAIN_MAP.csir_careers.allowedNoticeHosts.includes('recruitment.csir.res.in'));
  assert.equal(coast.enabled, false);
  assert.equal(csir.enabled, false);
});
