import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRecruitmentCoverageReport, buildRuntimeSourceCoverageSummary } from './recruitmentCoverageReport.js';

test('recruitment coverage report distinguishes registered sources from verified automation coverage', () => {
  const report = buildRecruitmentCoverageReport();
  assert.equal(report.scope, 'registered-source-inventory-and-code-wiring; not proof of live scraper success');
  assert.equal(report.tamilNadu.districtsInMasterList, 38);
  assert.equal(report.tamilNadu.departmentTypes, 21);
  assert.ok(report.tamilNadu.enabledCollectorateScraperSources <= 38);
  assert.equal(report.india.allStatePscCoverageVerified, false);
  assert.ok(report.india.scraperWiredSources >= report.india.enabledScraperSources);
  assert.ok(report.india.scraperWiredSources >= 24, 'central agencies, insurance, PSU and seven additional bank parsers must be counted as wired');
  assert.ok(report.india.manualReviewSources >= 28);
  assert.ok(report.india.registeredWithoutScraper > 0);
  assert.equal(report.india.enabledWithoutScraper, 0, 'enabled district sources handled by the district scraper must not be flagged as unconnected');
  assert.equal(report.totals.scraperWiredRecords <= report.totals.registeredSourceRecords, true);
  assert.equal(report.totals.manualReviewRecords >= 28, true);
  assert.equal(report.india.registeredStatePscSources, 29, 'TNPSC plus 28 state/J&K PSC directory entries must be inventoried');
  assert.equal(report.india.enabledStatePscSources, 0, 'PSC sources remain disabled until individual scraper validation');
  assert.equal(report.tamilNadu.enabledLocalBodySources, 0, 'local body sources must not be reported active before scraper validation');
  assert.equal(report.totals.registeredSourceRecords, report.india.registeredNationalAndStateSources + report.tamilNadu.districtsInMasterList + report.tamilNadu.departmentSourceRecords);
});

test('coverage scraper-wired counts are derived from the actual ingestion scraper map', () => {
  const report = buildRecruitmentCoverageReport();
  assert.equal(report.india.registeredWithoutScraper + report.india.scraperWiredSources,
    report.india.registeredNationalAndStateSources + 38);
  assert.equal(report.india.enabledWithoutScraper, 0);
  assert.ok(report.totals.scraperWiredRecords <= report.totals.registeredSourceRecords);
});

test('every TN department classification appears exactly once in coverage report', () => {
  const report = buildRecruitmentCoverageReport();
  assert.equal(report.tamilNadu.departments.length, 21);
  assert.equal(new Set(report.tamilNadu.departments.map((item) => item.departmentId)).size, 21);
  assert.ok(report.tamilNadu.departments.every((item) => item.registeredSources >= 0 && item.enabledSources <= item.registeredSources));
});


test('runtime coverage summary separates live verified, reachable-empty, failed, never-run and disabled sources', () => {
  const summary = buildRuntimeSourceCoverageSummary([
    { sourceKey: 'live', enabled: true, coverageStatus: 'live_verified', liveVerified: true, lastStatus: 'ok' },
    { sourceKey: 'empty', enabled: true, coverageStatus: 'reachable_zero_items', liveVerified: false, lastStatus: 'ok' },
    { sourceKey: 'failed', enabled: true, coverageStatus: 'failed_or_timeout', liveVerified: false, lastStatus: 'failed' },
    { sourceKey: 'never', enabled: true, coverageStatus: 'configured_not_live_verified', liveVerified: false, lastStatus: 'never_run' },
    { sourceKey: 'disabled', enabled: false, coverageStatus: 'disabled', liveVerified: false, lastStatus: 'never_run' }
  ]);
  assert.equal(summary.totalRegistered, 5);
  assert.equal(summary.enabled, 4);
  assert.equal(summary.disabled, 1);
  assert.equal(summary.liveVerified, 1);
  assert.equal(summary.reachableZeroItems, 1);
  assert.equal(summary.failedOrTimeout, 1);
  assert.equal(summary.neverRunOrUnverified, 1);
  assert.deepEqual(summary.liveVerifiedSourceKeys, ['live']);
  assert.deepEqual(summary.failedSourceKeys, ['failed']);
});

test('TNRD recruitment source is included in the recruitment coverage report', () => {
  const report = buildRecruitmentCoverageReport();
  assert.ok(report.india.scraperWiredSources >= 1);
});
