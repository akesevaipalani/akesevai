import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRecruitmentCoverageReport, buildRuntimeSourceCoverageSummary } from './recruitmentCoverageReport.js';
import { OFFICIAL_EXAM_SOURCES, STATE_PSC_DIRECTORY_SOURCES, TN_38_DISTRICT_SOURCES } from './sourcesConfig.js';
import { DISTRICT_OFFICIAL_SOURCES_REGISTRY } from './districtSourcesInventory.js';
import { getScraperForSource } from './ingestionManager.js';

test('recruitment coverage report distinguishes registered sources from verified automation coverage', () => {
  const report = buildRecruitmentCoverageReport();
  const allRegistered = [...OFFICIAL_EXAM_SOURCES, ...STATE_PSC_DIRECTORY_SOURCES, ...TN_38_DISTRICT_SOURCES, ...DISTRICT_OFFICIAL_SOURCES_REGISTRY];
  const indiaRegistered = [...OFFICIAL_EXAM_SOURCES, ...STATE_PSC_DIRECTORY_SOURCES, ...TN_38_DISTRICT_SOURCES];
  assert.equal(report.scope, 'registered-source-inventory-and-code-wiring; not proof of live scraper success');
  assert.equal(report.tamilNadu.districtsInMasterList, 38);
  assert.equal(report.tamilNadu.departmentTypes, 21);
  assert.ok(report.tamilNadu.enabledCollectorateScraperSources <= 38);
  assert.equal(report.india.allStatePscCoverageVerified, false);
  assert.ok(report.india.scraperWiredSources >= report.india.enabledScraperSources);
  assert.ok(report.india.scraperWiredSources >= 24, 'central agencies, insurance, PSU and seven additional bank parsers must be counted as wired');
  assert.ok(report.india.manualReviewSources >= 28);
  assert.equal(report.india.registeredWithoutScraper, indiaRegistered.filter((source) => !getScraperForSource(source.key || source.sourceKey)).length);
  assert.equal(report.india.enabledWithoutScraper, 0, 'enabled sources without routing must remain zero');
  assert.equal(report.totals.scraperWiredRecords, allRegistered.filter((source) => getScraperForSource(source.key || source.sourceKey)).length);
  assert.equal(report.totals.manualReviewRecords >= 28, true);
  assert.equal(report.india.registeredStatePscSources, 29, 'TNPSC plus 28 state/J&K PSC directory entries must be inventoried');
  assert.equal(report.india.enabledStatePscSources, 0, 'PSC sources remain disabled until individual scraper validation');
  assert.equal(report.tamilNadu.enabledLocalBodySources, 0, 'local body sources must not be reported active before scraper validation');
  assert.equal(report.totals.registeredSourceRecords, report.india.registeredNationalAndStateSources + report.tamilNadu.districtsInMasterList + report.tamilNadu.departmentSourceRecords);
});

test('coverage scraper-wired counts exactly match the real ingestion scraper map', () => {
  const report = buildRecruitmentCoverageReport();
  const allRegistered = [...OFFICIAL_EXAM_SOURCES, ...STATE_PSC_DIRECTORY_SOURCES, ...TN_38_DISTRICT_SOURCES, ...DISTRICT_OFFICIAL_SOURCES_REGISTRY];
  const indiaRegistered = [...OFFICIAL_EXAM_SOURCES, ...STATE_PSC_DIRECTORY_SOURCES, ...TN_38_DISTRICT_SOURCES];
  assert.equal(report.totals.registeredSourceRecords, allRegistered.length);
  assert.equal(report.totals.scraperWiredRecords, allRegistered.filter((source) => getScraperForSource(source.key || source.sourceKey)).length);
  assert.equal(report.india.scraperWiredSources, indiaRegistered.filter((source) => getScraperForSource(source.key || source.sourceKey)).length);
  assert.equal(report.india.registeredWithoutScraper, indiaRegistered.filter((source) => !getScraperForSource(source.key || source.sourceKey)).length);
  assert.equal(report.india.enabledWithoutScraper, 0);
});

test('adding a registered source with an existing scraper automatically increments coverage', () => {
  const before = buildRecruitmentCoverageReport();
  const testSource = { key: 'tnpsc', name: 'Coverage regression test source', enabled: false };
  OFFICIAL_EXAM_SOURCES.push(testSource);
  try {
    const after = buildRecruitmentCoverageReport();
    assert.equal(after.totals.registeredSourceRecords, before.totals.registeredSourceRecords + 1);
    assert.equal(after.totals.scraperWiredRecords, before.totals.scraperWiredRecords + 1);
    assert.equal(after.india.registeredNationalAndStateSources, before.india.registeredNationalAndStateSources + 1);
    assert.equal(after.india.scraperWiredSources, before.india.scraperWiredSources + 1);
  } finally { OFFICIAL_EXAM_SOURCES.pop(); }
});

test('district-like key prefixes without an actual map entry are not counted as scraper-wired', () => {
  const before = buildRecruitmentCoverageReport();
  const testSource = { key: 'dist_unregistered_fake_collectorate', districtId: 'fake', enabled: false };
  OFFICIAL_EXAM_SOURCES.push(testSource);
  try {
    const after = buildRecruitmentCoverageReport();
    assert.equal(after.totals.registeredSourceRecords, before.totals.registeredSourceRecords + 1);
    assert.equal(after.totals.scraperWiredRecords, before.totals.scraperWiredRecords);
    assert.equal(after.india.registeredWithoutScraper, before.india.registeredWithoutScraper + 1);
  } finally { OFFICIAL_EXAM_SOURCES.pop(); }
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
