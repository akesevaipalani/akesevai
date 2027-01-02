import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DISTRICT_DEPARTMENT_TYPES,
  TAMIL_NADU_38_DISTRICTS,
  TAMIL_NADU_MUNICIPAL_CORPORATIONS,
  DISTRICT_OFFICIAL_SOURCES_REGISTRY
} from './districtSourcesInventory.js';
import { findRegisteredSourceByKey } from './sourcesConfig.js';

test('Tamil Nadu district inventory contains 38 unique districts with official portal metadata', () => {
  assert.equal(TAMIL_NADU_38_DISTRICTS.length, 38);
  assert.equal(new Set(TAMIL_NADU_38_DISTRICTS.map((d) => d.id)).size, 38);
  for (const district of TAMIL_NADU_38_DISTRICTS) {
    assert.ok(district.nameEn && district.nameTa && district.domain, district.id);
    assert.equal(new URL(district.portalUrl).protocol, 'https:');
    assert.equal(new URL(district.recruitmentUrl).hostname, district.domain, district.id);
  }
});

test('district department taxonomy and generated registry cover every district', () => {
  assert.equal(DISTRICT_DEPARTMENT_TYPES.length, 21);
  const districtSources = DISTRICT_OFFICIAL_SOURCES_REGISTRY.filter((s) => s.districtId);
  const districtIds = new Set(districtSources.map((s) => s.districtId));
  assert.equal(districtIds.size, 38);
  for (const district of TAMIL_NADU_38_DISTRICTS) {
    const rows = districtSources.filter((s) => s.districtId === district.id);
    assert.ok(rows.some((s) => s.sourceKey === 'dist_' + district.id + '_collectorate'));
    assert.ok(rows.some((s) => s.sourceKey === 'dist_' + district.id + '_health_society'));
    assert.ok(rows.some((s) => s.sourceKey === 'dist_' + district.id + '_drda'));
    assert.ok(rows.some((s) => s.sourceKey === 'dist_' + district.id + '_ecourts'));
    assert.ok(rows.every((s) => s.enabled === false && s.requiresManualReview === true), district.id);
  }
});

test('municipal corporation sources are tied to known districts and remain review-gated', () => {
  const districtIds = new Set(TAMIL_NADU_38_DISTRICTS.map((d) => d.id));
  assert.ok(TAMIL_NADU_MUNICIPAL_CORPORATIONS.length >= 15);
  for (const corp of TAMIL_NADU_MUNICIPAL_CORPORATIONS) {
    assert.ok(districtIds.has(corp.districtId), corp.id);
    assert.equal(new URL(corp.portalUrl).protocol, 'https:');
    assert.equal(new URL(corp.recruitmentUrl).protocol, 'https:');
  }
  const corpSources = DISTRICT_OFFICIAL_SOURCES_REGISTRY.filter((s) => s.sourceKey.startsWith('corp_'));
  assert.equal(corpSources.length, TAMIL_NADU_MUNICIPAL_CORPORATIONS.length);
  assert.ok(corpSources.every((s) => s.enabled === false && s.requiresManualReview === true));
});

test('only the verified Chennai collectorate scans homepage Latest News and remains review-gated', () => {
  const collectorates = DISTRICT_OFFICIAL_SOURCES_REGISTRY.filter(
    (source) => source.sourceType === 'html_s3waas_table'
  );
  const chennai = collectorates.find((source) => source.districtId === 'chennai');
  assert.ok(chennai, 'Chennai collectorate source must exist');
  assert.equal(chennai.scanLatestNews, true);
  assert.equal(chennai.enabled, false);
  assert.equal(chennai.requiresManualReview, true);

  for (const source of collectorates.filter((entry) => entry.districtId !== 'chennai')) {
    assert.notEqual(source.scanLatestNews, true, source.sourceKey + ' has not been validated for homepage feed scanning');
    assert.equal(source.enabled, false, source.sourceKey + ' must remain disabled');
    assert.equal(source.requiresManualReview, true);
  }
});

test('source lookup returns canonical Chennai district config with Latest News parser flag', () => {
  const chennai = findRegisteredSourceByKey('dist_chennai_collectorate');
  assert.ok(chennai);
  assert.equal(chennai.key, 'dist_chennai_collectorate');
  assert.equal(chennai.sourceType, 'html_s3waas_table');
  assert.equal(chennai.scanLatestNews, true);
  assert.equal(chennai.enabled, false);
  assert.equal(chennai.requiresManualReview, true);

  const coimbatore = findRegisteredSourceByKey('dist_coimbatore_collectorate');
  assert.ok(coimbatore);
  assert.notEqual(coimbatore.scanLatestNews, true);
  assert.equal(coimbatore.enabled, false);
});
