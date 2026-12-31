import test from 'node:test';
import assert from 'node:assert/strict';
import { extractS3waasTableNotifications } from './scrapers/districtRecruitmentScraper.js';

const sourceConfig = {
  key: 'dist_coimbatore_collectorate',
  sourceKey: 'dist_coimbatore_collectorate',
  districtId: 'coimbatore',
  departmentId: 'district_health_society',
  departmentNameEn: 'District Health Society',
  organization: 'District Health Society, Coimbatore',
  recruitmentUrl: 'https://coimbatore.nic.in/notice_category/recruitment/',
  officialDomainPattern: 'coimbatore.nic.in'
};

test('S3WaaS recruitment table extracts notice title, dates, official PDF and apply link', () => {
  const html = '<table class="views-table"><tbody><tr><td class="views-field-title">Recruitment for 12 Posts - Lab Technician</td><td>District Health Society</td><td class="views-field-field-start-date">30/12/2026</td><td class="views-field-field-end-date">12/01/2027</td><td><a href="https://cdn.s3waas.gov.in/s3waas-assets/example.pdf">View PDF</a><a href="https://coimbatore.nic.in/apply-online/notice-12">Apply Online</a></td></tr></tbody></table>';
  const result = extractS3waasTableNotifications(html, sourceConfig, { todayIso: '2026-12-31' });
  assert.equal(result.items.length, 1);
  const item = result.items[0];
  assert.equal(item.district, 'coimbatore');
  assert.equal(item.postName, 'Recruitment for 12 Posts - Lab Technician');
  assert.equal(item.posts, '12 Posts');
  assert.equal(item.openingDate, '30/12/2026');
  assert.equal(item.closingDate, '12/01/2027');
  assert.equal(item.pdfUrl, 'https://cdn.s3waas.gov.in/s3waas-assets/example.pdf');
  assert.equal(item.applyLink, 'https://coimbatore.nic.in/apply-online/notice-12');
  assert.equal(item.ingestionStatus, 'pending_review');
});

test('S3WaaS row without an official PDF remains quarantined, never auto-published', () => {
  const html = '<table><tbody><tr><td>Recruitment for 3 Posts - Helper</td><td>District Office</td><td>30/12/2026</td><td>12/01/2027</td><td><a href="https://coimbatore.nic.in/apply-online/notice-3">Apply Online</a></td></tr></tbody></table>';
  const result = extractS3waasTableNotifications(html, sourceConfig, { todayIso: '2026-12-31' });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].pdfUrl, '');
  assert.equal(result.items[0].ingestionStatus, 'quarantined');
  assert.equal(result.items[0].quarantineReason, 'MISSING_OFFICIAL_SOURCE_EVIDENCE');
});
