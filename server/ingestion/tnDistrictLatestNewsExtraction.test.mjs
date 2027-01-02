import test from 'node:test';
import assert from 'node:assert/strict';
import { extractDistrictLatestNewsPdfNotifications } from './scrapers/districtRecruitmentScraper.js';

const sourceConfig = {
  sourceKey: 'dist_chennai_collectorate',
  key: 'dist_chennai_collectorate',
  districtId: 'chennai',
  departmentId: 'district_collectorate',
  departmentNameEn: 'District Collector Office',
  organization: 'Chennai District Administration',
  officialWebsiteUrl: 'https://chennai.nic.in/',
  recruitmentUrl: 'https://chennai.nic.in/notice_category/recruitment/',
  officialDomainPattern: 'chennai.nic.in'
};

test('district homepage Latest News discovers job-specific S3WaaS PDF links outside Recruitment category', () => {
  const html = `
    <section class="latest-news">
      <h2>Latest News</h2>
      <a href="https://cdn.s3waas.gov.in/s313f3cf8c531952d72e5847c4183e6910/uploads/2027/01/technical-assistant.pdf">
        APPLICATION FOR THE POST OF TECHNICAL ASSISTANT – DISTRICT CLIMATE CHANGE MISSION – CHENNAI
      </a>
      <a href="https://cdn.s3waas.gov.in/s313f3cf8c531952d72e5847c4183e6910/uploads/2027/01/office-assistant.pdf">
        RECRUITMENT FOR THE POST OF OFFICE ASSISTANT OFFICE OF THE JOINT DIRECTOR OF STATISTICS
      </a>
      <a href="https://cdn.s3waas.gov.in/s313f3cf8c531952d72e5847c4183e6910/uploads/2027/01/daily-wages.pdf">
        Rates of Daily Wages for the year 2026-2027
      </a>
      <a href="https://chennai.nic.in/category/press-release/">Press Releases</a>
    </section>`;
  const result = extractDistrictLatestNewsPdfNotifications(html, sourceConfig, { todayIso: '2027-01-02' });
  assert.equal(result.items.length, 2);
  assert.match(result.items[0].postName, /TECHNICAL ASSISTANT/i);
  assert.match(result.items[1].postName, /OFFICE ASSISTANT/i);
  for (const item of result.items) {
    assert.equal(item.district, 'chennai');
    assert.equal(item.ingestionStatus, 'pending_review');
    assert.equal(item.openingDate, '');
    assert.equal(item.closingDate, '');
    assert.equal(item.isExpired, false);
    assert.equal(item.applyLink, '');
    assert.match(item.pdfUrl, /^https:\/\/cdn\.s3waas\.gov\.in\/.+\.pdf$/i);
  }
});

test('district homepage Latest News rejects non-job notices and duplicate PDF links', () => {
  const pdf = 'https://cdn.s3waas.gov.in/s313f3cf8c531952d72e5847c4183e6910/uploads/2027/01/naturalist.pdf';
  const html = `
    <a href="${pdf}">Applications Invited for the Post of Nature Conservation Practitioner (Intern/Naturalist)</a>
    <a href="${pdf}">Applications Invited for the Post of Nature Conservation Practitioner (Intern/Naturalist)</a>
    <a href="https://cdn.s3waas.gov.in/s313f3cf8c531952d72e5847c4183e6910/uploads/2027/01/daily-wages.pdf">Rates of Daily Wages for the year 2026-2027</a>`;
  const result = extractDistrictLatestNewsPdfNotifications(html, sourceConfig, { todayIso: '2027-01-02' });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].pdfUrl, pdf);
  assert.equal(result.items[0].ingestionStatus, 'pending_review');
});
