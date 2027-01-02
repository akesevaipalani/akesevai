import test from 'node:test';
import assert from 'node:assert/strict';
import { TN_38_DISTRICT_SOURCES } from './sourcesConfig.js';
import { TAMIL_NADU_38_DISTRICTS, DISTRICT_OFFICIAL_SOURCES_REGISTRY } from './districtSourcesInventory.js';
import { buildRecruitmentCoverageReport } from './recruitmentCoverageReport.js';
import { getAllowedHostsForSource } from './officialDomainPolicy.js';

test('38 district collectorate sources remain disabled pending per-district live validation', () => {
  assert.equal(TAMIL_NADU_38_DISTRICTS.length, 38);
  assert.equal(TN_38_DISTRICT_SOURCES.length, 38);
  assert.equal(new Set(TN_38_DISTRICT_SOURCES.map((s) => s.districtId)).size, 38);
  assert.ok(TN_38_DISTRICT_SOURCES.every((s) => s.enabled === false));
});

test('district department inventory is registered but not falsely marked operational', () => {
  assert.equal(DISTRICT_OFFICIAL_SOURCES_REGISTRY.length, 38 * 4 + 21);
  assert.ok(DISTRICT_OFFICIAL_SOURCES_REGISTRY.every((s) => s.enabled === false && s.requiresManualReview === true));
  const report = buildRecruitmentCoverageReport();
  assert.equal(report.tamilNadu.districtsInMasterList, 38);
  assert.equal(report.tamilNadu.enabledCollectorateScraperSources, 0);
  assert.equal(report.tamilNadu.enabledDepartmentSources, 0);
  assert.equal(report.tamilNadu.enabledLocalBodySources, 0);
});

test('every district and municipal source uses an explicit exact-host notice allowlist', () => {
  for (const source of DISTRICT_OFFICIAL_SOURCES_REGISTRY) {
    const policy = getAllowedHostsForSource(source.sourceKey);
    if (source.sourceType === 'ecourts_recruitment_table' && !source.officialDomainPattern) {
      assert.equal(policy.known, false, source.sourceKey + ' must be blocked until official court URL verification');
      assert.equal(source.officialWebsiteUrl, '');
      assert.equal(source.recruitmentUrl, '');
    } else {
      assert.equal(policy.known, true, source.sourceKey + ' must have an explicit domain policy');
      const host = new URL(source.officialWebsiteUrl).hostname.toLowerCase();
      assert.ok(policy.noticeHosts.has(host), source.sourceKey + ' official website host must be allowlisted');
      const recruitmentHost = new URL(source.recruitmentUrl).hostname.toLowerCase();
      assert.ok(policy.noticeHosts.has(recruitmentHost), source.sourceKey + ' recruitment URL host must be allowlisted');
    }
    assert.equal(source.enabled, false, source.sourceKey + ' remains disabled until live validation');
    assert.equal(source.requiresManualReview, true);
  }
});
