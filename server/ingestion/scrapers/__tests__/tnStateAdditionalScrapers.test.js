import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTrbNotificationsHtml,
  parseMrbNotificationsHtml
} from '../tnStateScraper.js';

const baseUrl = 'https://example.gov.in/recruitment/';

test('TRB parser skips header rows and extracts dates and relative notice links', () => {
  const html = `
    <table>
      <tr><th>S.No</th><th>Notification No</th><th>Name of the Post</th><th>From</th><th>To</th><th>Exam</th><th>Action</th></tr>
      <tr><td>1</td><td>TRB-01/2027</td><td>Graduate Teacher Recruitment</td><td>10-01-2027</td><td>31-01-2027</td><td>15-03-2027</td><td><a href="../docs/trb-01.pdf">PDF</a></td></tr>
    </table>`;
  const items = parseTrbNotificationsHtml(html, baseUrl);
  assert.equal(items.length, 1);
  assert.equal(items[0].notificationNo, 'TRB-01/2027');
  assert.equal(items[0].openingDate, '10-01-2027');
  assert.equal(items[0].closingDate, '31-01-2027');
  assert.equal(items[0].examDate, '15-03-2027');
  assert.equal(items[0].detailsLink, 'https://example.gov.in/docs/trb-01.pdf');
});

test('TRB parser ignores empty and header-like rows', () => {
  const html = `
    <table>
      <tr><td>1</td><td>Notification No</td><td>Name of the Post</td><td>From</td><td>To</td></tr>
      <tr><td></td><td></td><td></td><td></td><td></td></tr>
    </table>`;
  assert.deepEqual(parseTrbNotificationsHtml(html, baseUrl), []);
});

test('MRB parser extracts post name and prioritizes notification PDF link', () => {
  const html = `
    <table>
      <tr><th>S.No</th><th>Notification No</th><th>Description</th></tr>
      <tr><td>1</td><td>通知-12/2027</td><td>Notification for the post of Staff Nurse (Temporary)
        <a href="../pdf/staff-nurse.pdf">Notification for Staff Nurse</a>
      </td></tr>
    </table>`;
  const items = parseMrbNotificationsHtml(html, baseUrl);
  assert.equal(items.length, 1);
  assert.equal(items[0].postName, 'MRB Staff Nurse');
  assert.equal(items[0].notificationNo, '通知-12/2027');
  assert.equal(items[0].detailsLink, 'https://example.gov.in/pdf/staff-nurse.pdf');
  assert.equal(items[0].openingDate, '');
  assert.equal(items[0].closingDate, '');
});

test('MRB parser rejects header rows and rows without notification identifiers', () => {
  const html = `
    <table>
      <tr><th>S.No</th><th>Notification No</th><th>Description</th></tr>
      <tr><td>1</td><td>Notification No</td><td>Notification for Pharmacist</td></tr>
      <tr><td>2</td><td></td><td>Notification for Lab Technician</td></tr>
    </table>`;
  assert.deepEqual(parseMrbNotificationsHtml(html, baseUrl), []);
});
