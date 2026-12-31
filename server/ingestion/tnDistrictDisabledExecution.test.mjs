import test from 'node:test';
import assert from 'node:assert/strict';
import { runAllIngestionJobs } from './ingestionManager.js';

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
