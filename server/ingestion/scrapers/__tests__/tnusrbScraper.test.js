import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTnusrbNotificationsHtml } from '../tnStateScraper.js';

const sourceUrl = 'https://www.tnusrb.tn.gov.in/';

test('TNUSRB parser keeps recruitment notices and resolves relative official links', () => {
  const html = `
    <ul>
      <li><a href="/notifications/si-2027.pdf">Direct Recruitment of Sub-Inspectors 2027</a></li>
      <li><a href="constable-2027.html">Common Recruitment of Grade II Police Constables</a></li>
    </ul>`;
  const items = parseTnusrbNotificationsHtml(html, sourceUrl);
  assert.equal(items.length, 2);
  assert.equal(items[0].detailsLink, 'https://www.tnusrb.tn.gov.in/notifications/si-2027.pdf');
  assert.equal(items[1].detailsLink, 'https://www.tnusrb.tn.gov.in/constable-2027.html');
});

test('TNUSRB parser excludes results, hall tickets, answer keys and irrelevant links', () => {
  const html = `
    <a href="/result.pdf">Sub-Inspector Recruitment Result 2026</a>
    <a href="/hallticket">Constable Hall Ticket</a>
    <a href="/key.pdf">Common Recruitment Answer Key</a>
    <a href="/tender.pdf">Police Recruitment Building Tender</a>
    <a href="/about">About TNUSRB</a>`;
  assert.deepEqual(parseTnusrbNotificationsHtml(html, sourceUrl), []);
});

test('TNUSRB parser deduplicates notices and does not invent dates, fees or apply URLs', () => {
  const html = `
    <a href="/si.pdf">Sub-Inspector Recruitment</a>
    <a href="/si.pdf">Sub-Inspector Recruitment Notification PDF</a>`;
  const [item] = parseTnusrbNotificationsHtml(html, sourceUrl);
  assert.equal(parseTnusrbNotificationsHtml(html, sourceUrl).length, 1);
  assert.equal(item.openingDate, '');
  assert.equal(item.closingDate, '');
  assert.equal(item.examDate, '');
  assert.equal(item.applicationFee, 'As per the official notification');
  assert.equal(item.qualification, 'As per the official notification');
  assert.equal(item.ageLimit, 'As per the official notification');
  assert.equal(item.applyLink, '');
});
