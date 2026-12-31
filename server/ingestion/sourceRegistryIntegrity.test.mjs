import test from 'node:test';
import assert from 'node:assert/strict';
import { OFFICIAL_EXAM_SOURCES, STATE_PSC_DIRECTORY_SOURCES, TN_38_DISTRICT_SOURCES } from './sourcesConfig.js';
import { getScraperForSource } from './ingestionManager.js';
import { getAllowedHostsForSource } from './officialDomainPolicy.js';
import { DISTRICT_OFFICIAL_SOURCES_REGISTRY } from './districtSourcesInventory.js';

const allSources = [...OFFICIAL_EXAM_SOURCES, ...STATE_PSC_DIRECTORY_SOURCES, ...TN_38_DISTRICT_SOURCES];


test('all 38 district collectorates and all catalogued district departments/local bodies resolve to the district scraper', () => {
  for (const source of TN_38_DISTRICT_SOURCES) {
    assert.equal(typeof getScraperForSource(source.key), 'function', source.key + ' must route to district scraper');
  }
  for (const source of DISTRICT_OFFICIAL_SOURCES_REGISTRY) {
    assert.equal(typeof getScraperForSource(source.sourceKey), 'function', source.sourceKey + ' must route to district scraper');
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
