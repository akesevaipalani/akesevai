import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRecruitmentCoverageReport } from './recruitmentCoverageReport.js';

test('recruitment coverage report distinguishes registered sources from verified automation coverage', () => {
  const report = buildRecruitmentCoverageReport();
  assert.equal(report.scope, 'registered-source-inventory-and-code-wiring; not proof of live scraper success');
  assert.equal(report.tamilNadu.districtsInMasterList, 38);
  assert.equal(report.tamilNadu.departmentTypes, 21);
  assert.ok(report.tamilNadu.enabledCollectorateScraperSources <= 38);
  assert.equal(report.india.allStatePscCoverageVerified, false);
  assert.ok(report.india.scraperWiredSources >= report.india.enabledScraperSources);
  assert.ok(report.india.manualReviewSources >= 28);
  assert.ok(report.india.registeredWithoutScraper > 0);
  assert.equal(report.totals.scraperWiredRecords <= report.totals.registeredSourceRecords, true);
  assert.equal(report.totals.manualReviewRecords >= 28, true);
  assert.equal(report.india.registeredStatePscSources, 29, 'TNPSC plus 28 state/J&K PSC directory entries must be inventoried');
  assert.equal(report.india.enabledStatePscSources, 0, 'PSC sources remain disabled until individual scraper validation');
  assert.equal(report.tamilNadu.enabledLocalBodySources, 0, 'local body sources must not be reported active before scraper validation');
  assert.equal(report.totals.registeredSourceRecords, report.india.registeredNationalAndStateSources + report.tamilNadu.enabledCollectorateScraperSources + report.tamilNadu.departmentSourceRecords);
});

test('every TN department classification appears exactly once in coverage report', () => {
  const report = buildRecruitmentCoverageReport();
  assert.equal(report.tamilNadu.departments.length, 21);
  assert.equal(new Set(report.tamilNadu.departments.map((item) => item.departmentId)).size, 21);
  assert.ok(report.tamilNadu.departments.every((item) => item.registeredSources >= 0 && item.enabledSources <= item.registeredSources));
});
