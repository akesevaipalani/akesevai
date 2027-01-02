import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCentralRecruitmentLinks } from './scrapers/centralGovtScraper.js';

test('NABARD parser accepts official recruitment notice links', () => {
  const html = '<a href="/careers-notices1.aspx?id=42">Recruitment of Development Assistant</a><a href="https://evil.example/jobs">Recruitment Officer Vacancy</a>';
  const items = parseCentralRecruitmentLinks(html, { key: 'nabard_careers', url: 'https://www.nabard.org/careers-notices1.aspx' });
  assert.equal(items.length, 1);
  assert.equal(items[0].organization, 'National Bank for Agriculture and Rural Development (NABARD)');
  assert.equal(items[0].detailsLink, 'https://www.nabard.org/careers-notices1.aspx?id=42');
});

test('GIC Re parser accepts official career links and rejects untrusted domains', () => {
  const html = '<a href="/en/career-en">Recruitment of Assistant Manager</a><a href="https://evil.example/apply">Recruitment Apply</a>';
  const items = parseCentralRecruitmentLinks(html, { key: 'gic_careers', url: 'https://www.gicre.in/en/career-en' });
  assert.equal(items.length, 1);
  assert.equal(items[0].organization, 'General Insurance Corporation of India (GIC Re)');
  assert.equal(items[0].detailsLink, 'https://www.gicre.in/en/career-en');
});
