import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCentralRecruitmentLinks } from './scrapers/centralGovtScraper.js';

test('ISRO parser extracts only official recruitment links', () => {
  const html = '<a href="/careers/ScientistEngineerSC2026">Recruitment of Scientist/Engineer SC</a><a href="https://evil.example/jobs">Recruitment Engineer vacancy</a><a href="/results/2026">Result of Recruitment</a>';
  const items = parseCentralRecruitmentLinks(html, { key: 'isro_careers', url: 'https://www.isro.gov.in/CareerOpportunities.html' });
  assert.equal(items.length, 1);
  assert.equal(items[0].sourceKey, 'isro_careers');
  assert.equal(items[0].detailsLink, 'https://www.isro.gov.in/careers/ScientistEngineerSC2026');
});

test('DRDO parser extracts allowed RAC recruitment notices and rejects external hosts', () => {
  const html = '<a href="https://rac.gov.in/career">Recruitment of Scientist B</a><a href="https://evil.example/drdo">DRDO Recruitment Vacancy</a><a href="/tenders">Tender for recruitment office</a>';
  const items = parseCentralRecruitmentLinks(html, { key: 'drdo_careers', url: 'https://drdo.gov.in/drdo/en/how-can-i-join-drdo' });
  assert.equal(items.length, 1);
  assert.equal(items[0].sourceKey, 'drdo_careers');
  assert.equal(items[0].detailsLink, 'https://rac.gov.in/career');
});

test('central recruitment parser rejects unknown source keys', () => {
  assert.deepEqual(parseCentralRecruitmentLinks('<a href="/jobs">Recruitment vacancy notification</a>', { key: 'unknown', url: 'https://example.gov.in' }), []);
});
