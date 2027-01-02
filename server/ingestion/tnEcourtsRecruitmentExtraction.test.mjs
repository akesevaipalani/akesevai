import test from 'node:test';
import assert from 'node:assert/strict';
import { extractEcourtTableNotifications } from './scrapers/districtRecruitmentScraper.js';

const sourceConfig = {
  sourceKey: 'dist_coimbatore_ecourts',
  key: 'dist_coimbatore_ecourts',
  districtId: 'coimbatore',
  departmentId: 'other_institutions',
  departmentNameEn: 'District & Sessions Court (eCourts)',
  organization: 'Coimbatore District Judiciary',
  officialWebsiteUrl: 'https://coimbatore.dcourts.gov.in/',
  recruitmentUrl: 'https://coimbatore.dcourts.gov.in/notice-category/recruitments/',
  officialDomainPattern: 'coimbatore.dcourts.gov.in'
};

test('eCourts parser uses first-column notice title when description cell is empty', () => {
  const html = '<table><tbody><tr><td>Recruitment to the post of Data Entry Operator for e-SEWA Kendra</td><td></td><td>23/09/2026</td><td>29/09/2026</td><td><a href="https://cdnbbsr.s3waas.gov.in/s3waas-assets/court-notice.pdf">View PDF</a></td></tr></tbody></table>';
  const result = extractEcourtTableNotifications(html, sourceConfig, { todayIso: '2027-01-02' });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].postName, 'Recruitment to the post of Data Entry Operator for e-SEWA Kendra');
  assert.equal(result.items[0].pdfUrl, 'https://cdnbbsr.s3waas.gov.in/s3waas-assets/court-notice.pdf');
  assert.equal(result.items[0].district, 'coimbatore');
});

test('eCourts parser retains description fallback when title cell is empty', () => {
  const html = '<table><tbody><tr><td></td><td>Recruitment for Legal Aid Defence Counsel System</td><td>03/01/2026</td><td>23/01/2026</td><td><a href="https://cdnbbsr.s3waas.gov.in/s3waas-assets/dlsa-notice.pdf">View PDF</a></td></tr></tbody></table>';
  const result = extractEcourtTableNotifications(html, sourceConfig, { todayIso: '2027-01-02' });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].postName, 'Recruitment for Legal Aid Defence Counsel System');
});
