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

test('explicit disabled district preview executes one source only in strict read-only dry-run', async () => {
  let scraperCalls = 0;
  const writeCalls = [];
  const forbiddenWrite = async (...args) => {
    writeCalls.push(args);
    throw new Error('DRY_RUN_MUST_NOT_WRITE');
  };
  const NotificationModel = {
    find: () => ({ lean: async () => [] }),
    create: forbiddenWrite,
    updateOne: forbiddenWrite,
    findOneAndUpdate: forbiddenWrite,
    bulkWrite: forbiddenWrite
  };
  const result = await runAllIngestionJobs(NotificationModel, {
    sourceKey: 'dist_dindigul_collectorate',
    dryRun: true,
    includeDistricts: true,
    allowDisabledDistrictPreview: true,
    scraperOverrides: {
      dist_dindigul_collectorate: async () => {
        scraperCalls += 1;
        return {
          success: true,
          items: [{
            service: 'Sample District Recruitment',
            postName: 'Sample District Recruitment',
            notificationNo: 'DR-2027-01',
            openingDate: '2027-01-01',
            closingDate: '2027-01-09',
            detailsLink: '',
            officialPdfUrl: ''
          }]
        };
      }
    },
    includePreviewItems: true,
    now: new Date('2026-12-31T07:00:00.000Z')
  });

  assert.equal(scraperCalls, 1);
  assert.equal(result.dryRun, true);
  assert.equal(result.readOnly, true);
  assert.equal(result.persisted, false);
  assert.equal(writeCalls.length, 0);
  assert.equal(result.sourcesQueued, 1);
  assert.equal(result.sourcesAttempted, 1);
  assert.equal(result.sourcesSucceeded, 1);
  assert.equal(result.newRecordsInserted, 1); // Preview estimate only; persisted remains false.
  assert.equal(result.autoPublishedCount, 0);
  assert.equal(result.sourceResults.dist_dindigul_collectorate.success, true);
  assert.equal(result.sourceResults.dist_dindigul_collectorate.previewItems.length, 1);
  assert.equal(result.sourceResults.dist_dindigul_collectorate.previewItems[0].service, 'Sample District Recruitment');
  assert.equal(result.sourceResults.dist_dindigul_collectorate.previewItems[0].closingDate, '2027-01-09');
});

test('disabled district preview flag cannot bypass strict dry-run', async () => {
  const result = await runAllIngestionJobs({
    find: () => ({ lean: async () => [] })
  }, {
    sourceKey: 'dist_dindigul_collectorate',
    dryRun: false,
    includeDistricts: true,
    allowDisabledDistrictPreview: true,
    scraperOverrides: {
      dist_dindigul_collectorate: async () => ({ success: true, items: [] })
    }
  });
  assert.equal(result.status, 'rejected');
  assert.equal(result.error, 'SOURCE_DISABLED_OR_UNKNOWN');
  assert.equal(result.persisted, false);
});
