import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReadinessStatus } from './readiness.js';

const stagingEnv = {
  APP_ENV: 'staging',
  NODE_ENV: 'production',
  RENDER: 'true',
  RENDER_SERVICE_NAME: 'akesevai-staging-api-jqp2',
  RENDER_EXTERNAL_HOSTNAME: 'akesevai-staging-api-jqp2.onrender.com'
};

test('readiness passes only for connected, isolated staging database and verified identity', () => {
  const result = buildReadinessStatus({
    env: stagingEnv,
    mongoUri: 'mongodb+srv://user:secret@cluster.example/akesevai_staging',
    mongooseConnection: { readyState: 1, name: 'akesevai_staging' }
  });

  assert.equal(result.status, 'ready');
  assert.deepEqual(result.checks, {
    databaseConnected: true,
    databaseIsolated: true,
    environmentIdentityVerified: true
  });
  assert.equal(JSON.stringify(result).includes('secret'), false);
});

test('readiness fails when MongoDB is disconnected', () => {
  const result = buildReadinessStatus({
    env: stagingEnv,
    mongoUri: 'mongodb+srv://cluster.example/akesevai_staging',
    mongooseConnection: { readyState: 0, name: 'akesevai_staging' }
  });
  assert.equal(result.status, 'not_ready');
  assert.equal(result.checks.databaseConnected, false);
});

test('readiness fails closed when staging points at production database', () => {
  const result = buildReadinessStatus({
    env: stagingEnv,
    mongoUri: 'mongodb+srv://cluster.example/akesevai',
    mongooseConnection: { readyState: 1, name: 'akesevai' }
  });
  assert.equal(result.status, 'not_ready');
  assert.equal(result.checks.databaseIsolated, false);
});

test('readiness fails closed for an unverified Render staging identity', () => {
  const result = buildReadinessStatus({
    env: { ...stagingEnv, RENDER_EXTERNAL_HOSTNAME: 'unknown.onrender.com' },
    mongoUri: 'mongodb+srv://cluster.example/akesevai_staging',
    mongooseConnection: { readyState: 1, name: 'akesevai_staging' }
  });
  assert.equal(result.status, 'not_ready');
  assert.equal(result.checks.environmentIdentityVerified, false);
});

test('readiness does not accept missing or malformed environment identity', () => {
  const result = buildReadinessStatus({
    env: { NODE_ENV: 'production', RENDER: 'true' },
    mongoUri: 'mongodb+srv://cluster.example/akesevai_staging',
    mongooseConnection: { readyState: 1, name: 'akesevai_staging' }
  });
  assert.equal(result.status, 'not_ready');
  assert.equal(result.environment, 'misconfigured');
});
