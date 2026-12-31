import test from 'node:test';
import assert from 'node:assert/strict';
import { TN_38_DISTRICT_SOURCES } from './sourcesConfig.js';
import { TAMIL_NADU_38_DISTRICTS, DISTRICT_OFFICIAL_SOURCES_REGISTRY } from './districtSourcesInventory.js';
import { buildRecruitmentCoverageReport } from './recruitmentCoverageReport.js';

test('38 district collectorate sources remain disabled pending per-district live validation', () => {
  assert.equal(TAMIL_NADU_38_DISTRICTS.length, 38);
  assert.equal(TN_38_DISTRICT_SOURCES.length, 38);
  assert.equal(new Set(TN_38_DISTRICT_SOURCES.map((s) => s.districtId)).size, 38);
  assert.ok(TN_38_DISTRICT_SOURCES.every((s) => s.enabled === false));
});

test('district department inventory is registered but not falsely marked operational', () => {
  assert.equal(DISTRICT_OFFICIAL_SOURCES_REGISTRY.length, 38 * 4 + 12);
  assert.ok(DISTRICT_OFFICIAL_SOURCES_REGISTRY.every((s) => s.enabled === false && s.requiresManualReview === true));
  const report = buildRecruitmentCoverageReport();
  assert.equal(report.tamilNadu.districtsInMasterList, 38);
  assert.equal(report.tamilNadu.enabledCollectorateScraperSources, 0);
  assert.equal(report.tamilNadu.enabledDepartmentSources, 0);
  assert.equal(report.tamilNadu.enabledLocalBodySources, 0);
});
