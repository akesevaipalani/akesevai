import test from 'node:test';
import assert from 'node:assert/strict';
import { extractS3waasTableNotifications, classifyDistrictAggregatorNotice, scrapePilotDistrictSource } from './scrapers/districtRecruitmentScraper.js';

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


test('shared district aggregator classifies only explicit DHS and DRDA keywords', () => {
  assert.deepEqual(classifyDistrictAggregatorNotice('Recruitment for 12 Posts - Staff Nurse'), {
    departmentId: 'district_health_society',
    department: 'District Health Society (DHS / NHM)',
    category: 'medical'
  });
  assert.deepEqual(classifyDistrictAggregatorNotice('Recruitment for 8 Posts - Road Overseer, DRDA'), {
    departmentId: 'rural_development_panchayat_raj',
    department: 'District Rural Development Agency (DRDA)',
    category: 'other'
  });
  assert.deepEqual(classifyDistrictAggregatorNotice('Recruitment for Office Assistant'), {
    departmentId: 'district_collectorate',
    department: 'District Collector Office',
    category: 'other'
  });
});

test('S3WaaS aggregator extraction classifies each row from its content, not the configured child department', () => {
  const html = '<table><tbody><tr><td>Recruitment for 4 Posts - Staff Nurse</td><td>District Health Society</td><td>30/12/2026</td><td>12/01/2027</td><td><a href="https://cdn.s3waas.gov.in/s3waas-assets/nurse.pdf">View PDF</a></td></tr><tr><td>Recruitment for 2 Posts - Road Overseer</td><td>DRDA</td><td>30/12/2026</td><td>12/01/2027</td><td><a href="https://cdn.s3waas.gov.in/s3waas-assets/overseer.pdf">View PDF</a></td></tr></tbody></table>';
  const result = extractS3waasTableNotifications(html, sourceConfig, { todayIso: '2026-12-31' });
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].departmentId, 'district_health_society');
  assert.equal(result.items[0].category, 'medical');
  assert.equal(result.items[1].departmentId, 'rural_development_panchayat_raj');
  assert.equal(result.items[1].category, 'other');
});

test('shared NIC aggregator cannot be executed once per DHS / DRDA child source', async () => {
  const result = await scrapePilotDistrictSource({
    ...sourceConfig,
    key: 'dist_coimbatore_health_society',
    sourceKey: 'dist_coimbatore_health_society',
    departmentId: 'district_health_society',
    recruitmentUrl: 'https://coimbatore.nic.in/notice_category/recruitment/'
  });
  assert.equal(result.success, false);
  assert.equal(result.status, 409);
  assert.equal(result.failureCode, 'SHARED_AGGREGATOR_REQUIRES_SINGLE_SOURCE');
  assert.equal(result.health.status, 'shared_aggregator_blocked');
  assert.deepEqual(result.items, []);
});
