import test from 'node:test';
import assert from 'node:assert/strict';
import { OFFICIAL_EXAM_SOURCES, STATE_PSC_DIRECTORY_SOURCES, TN_38_DISTRICT_SOURCES, findRegisteredSourceByKey } from './sourcesConfig.js';
import { getScraperForSource } from './ingestionManager.js';
import { getAllowedHostsForSource } from './officialDomainPolicy.js';
import { DISTRICT_OFFICIAL_SOURCES_REGISTRY, VERIFIED_DISTRICT_COURT_PORTALS } from './districtSourcesInventory.js';

const allSources = [...OFFICIAL_EXAM_SOURCES, ...STATE_PSC_DIRECTORY_SOURCES, ...TN_38_DISTRICT_SOURCES];


test('all 38 district collectorates and all catalogued district departments/local bodies resolve to the district scraper', () => {
  for (const source of TN_38_DISTRICT_SOURCES) {
    assert.equal(typeof getScraperForSource(source.key), 'function', source.key + ' must route to district scraper');
  }
  for (const source of DISTRICT_OFFICIAL_SOURCES_REGISTRY) {
    assert.equal(typeof getScraperForSource(source.sourceKey), 'function', source.sourceKey + ' must route to district scraper');
  }
});

test('all district department and local-body sources are registered for controlled execution but remain disabled pending manual validation', () => {
  assert.equal(DISTRICT_OFFICIAL_SOURCES_REGISTRY.length, 173);
  for (const source of DISTRICT_OFFICIAL_SOURCES_REGISTRY) {
    const registered = findRegisteredSourceByKey(source.sourceKey);
    assert.ok(registered, source.sourceKey + ' must exist in the ingestion registry');
    assert.equal(registered.key, source.sourceKey, source.sourceKey + ' must use a normalized ingestion key');
    assert.equal(registered.enabled, false, source.sourceKey + ' must remain disabled until manually validated');
    assert.equal(typeof getScraperForSource(source.sourceKey), 'function', source.sourceKey + ' must resolve to the district scraper');
    const policy = getAllowedHostsForSource(source.sourceKey);\n    if (source.sourceType === 'ecourts_recruitment_table' && !source.officialDomainPattern) {\n      assert.equal(policy.known, false, source.sourceKey + ' must remain blocked until its official court portal is verified');\n      assert.equal(source.recruitmentUrl, '', source.sourceKey + ' must not use a synthesized legacy URL');\n    } else {\n      assert.equal(policy.known, true, source.sourceKey + ' must have an explicit district-domain policy');\n    }
  }
});

test('every enabled official recruitment source has a scraper and an explicit notice-domain policy', () => {
  const enabled = allSources.filter((source) => source.enabled === true);
  assert.ok(enabled.length > 0);
  for (const source of enabled) {
    assert.equal(typeof getScraperForSource(source.key), 'function', source.key + ' must have a scraper');
    const policy = getAllowedHostsForSource(source.key);
    assert.equal(policy.known, true, source.key + ' must have an explicit domain policy');
    assert.ok(policy.noticeHosts.size > 0, source.key + ' must allow at least one exact notice host');
    const configuredHost = new URL(source.url).hostname.toLowerCase();
    assert.ok(policy.noticeHosts.has(configuredHost), source.key + ' configured source host must be allowlisted');
  }
});

test('all 28 state PSC directory sources have a registered parser route and remain disabled for manual validation', () => {
  assert.equal(STATE_PSC_DIRECTORY_SOURCES.length, 28);
  for (const source of STATE_PSC_DIRECTORY_SOURCES) {
    assert.equal(typeof getScraperForSource(source.key), 'function', source.key + ' must have a parser route');
    assert.equal(source.enabled, false, source.key + ' must stay disabled until live validation');
    assert.equal(source.requiresManualReview, true);
    assert.equal(getAllowedHostsForSource(source.key).known, true, source.key + ' must have an explicit host policy');
  }
});


test('five pilot district court sources use individually verified official dCourts recruitment URLs', () => {
  const pilotIds = ['dindigul', 'chennai', 'coimbatore', 'madurai', 'tiruchirappalli'];
  assert.deepEqual(Object.keys(VERIFIED_DISTRICT_COURT_PORTALS).sort(), [...pilotIds].sort());
  for (const districtId of pilotIds) {
    const source = DISTRICT_OFFICIAL_SOURCES_REGISTRY.find(item =>
      item.sourceKey === `dist_${districtId}_ecourts`
    );
    const portal = VERIFIED_DISTRICT_COURT_PORTALS[districtId];
    assert.ok(source, `Missing court source for ${districtId}`);
    assert.equal(source.enabled, false);
    assert.equal(new URL(source.officialWebsiteUrl).hostname, portal.domain);
    assert.equal(new URL(source.recruitmentUrl).hostname, portal.domain);
    assert.equal(new URL(source.recruitmentUrl).pathname, '/notice-category/recruitments/');
    const policy = getAllowedHostsForSource(source.sourceKey);
    assert.equal(policy.known, true);
    assert.ok(policy.noticeHosts.has(portal.domain));
    assert.ok(policy.noticeHosts.has('cdnbbsr.s3waas.gov.in'));
  }
});

test('unverified non-pilot district court sources have no guessed URL and no outbound allowlist', () => {
  for (const source of DISTRICT_OFFICIAL_SOURCES_REGISTRY.filter(item =>
    item.sourceType === 'ecourts_recruitment_table' && !item.officialDomainPattern
  )) {
    assert.equal(source.enabled, false);
    assert.equal(source.recruitmentUrl, '');
    assert.equal(getAllowedHostsForSource(source.sourceKey).known, false);
  }
});
