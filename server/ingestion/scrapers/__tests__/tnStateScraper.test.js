import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTnpscNotificationsHtml } from '../tnStateScraper.js';

const sourceUrl = 'https://www.tnpsc.gov.in/English/Notification.aspx';
const fixture = `
<table>
  <tr><th>S.No</th><th>Notification No</th><th>Name of the Post</th><th>Application From</th><th>Application To</th><th>Action</th></tr>
  <tr>
    <td>1</td>
    <td>12/2027</td>
    <td><a href="/files/notification-12-2027.pdf">Combined   Civil Services\n      Examination</a></td>
    <td>15-01-2027</td>
    <td>14-02-2027</td>
    <td><a href="/files/notification-12-2027.pdf">PDF</a></td>
  </tr>
  <tr>
    <td>2</td><td></td><td>Apply Online</td><td></td><td></td><td></td>
  </tr>
</table>`;

test('parses TNPSC recruitment row and preserves application dates', () => {
  const items = parseTnpscNotificationsHtml(fixture, sourceUrl);
  assert.equal(items.length, 1);
  assert.equal(items[0].notificationNo, '12/2027');
  assert.equal(items[0].service, 'Combined Civil Services Examination');
  assert.equal(items[0].openingDate, '15-01-2027');
  assert.equal(items[0].closingDate, '14-02-2027');
  assert.equal(items[0].detailsLink, 'https://www.tnpsc.gov.in/files/notification-12-2027.pdf');
  assert.equal(items[0].qualification, 'As per the official notification');
  assert.equal(items[0].ageLimit, 'As per the official notification');
  assert.equal(items[0].applicationFee, 'As per the official notification');
  assert.equal(items[0].applyLink, '');
  assert.equal(items[0].examDate, '');
});

test('does not mislabel a future application opening date as publication date', () => {
  const [item] = parseTnpscNotificationsHtml(fixture, sourceUrl);
  assert.equal(Object.hasOwn(item, 'sourcePublishedAt'), false);
  assert.equal(item.openingDate, '15-01-2027');
});

test('uses official source URL when a notification row has no document link', () => {
  const html = '<table><tr><th>A</th></tr><tr><td>1</td><td>13/2027</td><td>Junior Assistant Recruitment</td><td>01-01-2027</td><td>31-01-2027</td></tr></table>';
  const [item] = parseTnpscNotificationsHtml(html, sourceUrl);
  assert.equal(item.detailsLink, sourceUrl);
});
