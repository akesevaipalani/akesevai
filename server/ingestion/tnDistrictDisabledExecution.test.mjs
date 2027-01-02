import test from 'node:test';
import assert from 'node:assert/strict';
import { runAllIngestionJobs } from './ingestionManager.js';
import { PILOT_DISTRICT_IDS, scrapePilotDistrictSource } from './scrapers/districtRecruitmentScraper.js';

test('disabled district collectorate source cannot be executed even when explicitly requested', async () => {
  const result = await runAllIngestionJobs({}, {
    sourceKey: 'dist_dindigul_collectorate',
    dryRun: true,
    includeDistricts: true,
    now: new Date('2026-12-31T07:00:00.000Z')
  });
  assert.equal(result.status, 'rejected');
  assert.equal(result.error, 'SOURCE_DISABLED_OR_UNKNOWN');
  assert.match(result.errors[0], /disabled and cannot be executed/i);
  assert.equal(result.sourcesQueued, 0);
  assert.equal(result.sourcesAttempted, 0);
  assert.equal(result.persisted, false);
});


test('district scraper pilot boundary is exactly the five agreed pilot districts', () => {
  assert.deepEqual([...PILOT_DISTRICT_IDS].sort(), [
    'chennai',
    'coimbatore',
    'dindigul',
    'madurai',
    'tiruchirappalli'
  ]);
});

test('non-pilot district sources are blocked before any outbound request', async () => {
  const result = await scrapePilotDistrictSource({
    sourceKey: 'dist_salem_collectorate',
    districtId: 'salem',
    departmentId: 'district_collectorate',
    recruitmentUrl: 'https://salem.nic.in/notice_category/recruitment/'
  });
  assert.equal(result.success, false);
  assert.equal(result.status, 403);
  assert.equal(result.failureCode, 'OUTSIDE_PILOT_SCOPE');
  assert.equal(result.health.status, 'outside_pilot_scope');
  assert.deepEqual(result.items, []);
});

test('pilot district source still passes pilot gate and remains subject to strict official-domain validation', async () => {
  const result = await scrapePilotDistrictSource({
    sourceKey: 'dist_dindigul_collectorate',
    districtId: 'dindigul',
    departmentId: 'district_collectorate',
    recruitmentUrl: 'https://untrusted.example/notice_category/recruitment/'
  });
  assert.equal(result.success, false);
  assert.equal(result.failureCode, 'UNTRUSTED_NOTICE_DOMAIN');
  assert.equal(result.health.status, 'quarantined_domain_policy');
  assert.deepEqual(result.items, []);
});
