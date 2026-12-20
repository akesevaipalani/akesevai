import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUpscNotificationsHtml } from '../centralGovtScraper.js';

const baseUrl = 'https://upsc.gov.in/examinations/active-examinations';

test('UPSC parser keeps recruitment notices and resolves relative links', () => {
  const html = `
    <div class="views-row"><a href="/examinations/notice-1">Civil Services Examination 2027 - Notification</a></div>
    <div class="views-row"><a href="../nda">National Defence Academy Examination</a></div>
  `;
  const items = parseUpscNotificationsHtml(html, baseUrl);
  assert.equal(items.length, 2);
  assert.equal(items[0].detailsLink, 'https://upsc.gov.in/examinations/notice-1');
  assert.equal(items[0].openingDate, '');
  assert.equal(items[0].applyLink, '');
  assert.equal(items[1].detailsLink, 'https://upsc.gov.in/nda');
});

test('UPSC parser excludes results, admit cards and unrelated administrative notices', () => {
  const html = `
    <div class="views-row"><a href="/result">Civil Services Examination Final Result</a></div>
    <div class="views-row"><a href="/admit">NDA Admit Card</a></div>
    <div class="views-row"><a href="/tender">Tender for office supplies</a></div>
    <div class="views-row"><a href="/seniority">Seniority List of Officers</a></div>
  `;
  assert.deepEqual(parseUpscNotificationsHtml(html, baseUrl), []);
});

test('UPSC parser deduplicates repeated titles and ignores rows without links', () => {
  const html = `
    <div class="views-row"><a href="/notice-a">Recruitment Advertisement for CAPF</a></div>
    <div class="views-row"><a href="/notice-b">Recruitment Advertisement for CAPF</a></div>
    <div class="views-row">Recruitment Notification without link</div>
  `;
  const items = parseUpscNotificationsHtml(html, baseUrl);
  assert.equal(items.length, 1);
  assert.equal(items[0].detailsLink, 'https://upsc.gov.in/notice-a');
});

test('UPSC parser normalizes multiline and repeated whitespace in titles', () => {
  const html = '<div class="views-row"><a href="/notice-space">Civil Services\\n     Examination   Notification</a></div>';
  const items = parseUpscNotificationsHtml(html, baseUrl);
  assert.equal(items.length, 1);
  assert.equal(items[0].service, 'Civil Services Examination Notification');
});
