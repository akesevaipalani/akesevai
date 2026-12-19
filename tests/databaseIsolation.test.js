import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMongoDatabaseName,
  maskMongoUri,
  resolveAppEnvironment,
  validateDatabaseEnvironmentIsolation,
  validateActualConnectedDatabase,
  isCleanupSchedulerAllowedInEnvironment
} from '../server/db/databaseIsolation.js';

test('extracts database names from standard and SRV MongoDB URIs', () => {
  assert.equal(extractMongoDatabaseName('mongodb://localhost:27017/akesevai_test?retryWrites=true'), 'akesevai_test');
  assert.equal(extractMongoDatabaseName('mongodb+srv://user:pass@cluster.example/akesevai_staging?retryWrites=true'), 'akesevai_staging');
  assert.equal(extractMongoDatabaseName('mongodb://localhost:27017'), null);
});

test('masks MongoDB credentials without changing host/database', () => {
  const masked = maskMongoUri('mongodb+srv://user:secret@cluster.example/akesevai_test');
  assert.equal(masked, 'mongodb+srv://[CREDENTIALS_REDACTED]@cluster.example/akesevai_test');
  assert.equal(masked.includes('secret'), false);
});

test('resolves explicit test environment', () => {
  assert.equal(resolveAppEnvironment({ NODE_ENV: 'test' }), 'test');
});

test('allows isolated test database and rejects staging/production databases', () => {
  assert.equal(validateDatabaseEnvironmentIsolation({
    uri: 'mongodb://127.0.0.1:27017/akesevai_test',
    env: { NODE_ENV: 'test' },
    exitOnError: false
  }).targetDb, 'akesevai_test');

  for (const db of ['akesevai', 'akesevai_staging']) {
    assert.throws(() => validateDatabaseEnvironmentIsolation({
      uri: `mongodb://127.0.0.1:27017/${db}`,
      env: { NODE_ENV: 'test' },
      exitOnError: false
    }), /CRITICAL_DATABASE_ISOLATION_VIOLATION/);
  }
});

test('runtime verification rejects live databases in test mode', () => {
  assert.deepEqual(
    validateActualConnectedDatabase({ connectedDbName: 'akesevai_test', appEnv: 'test', exitOnError: false }),
    { ok: true, connectedDbName: 'akesevai_test', appEnv: 'test' }
  );
  assert.throws(() => validateActualConnectedDatabase({
    connectedDbName: 'akesevai',
    appEnv: 'test',
    exitOnError: false
  }), /CRITICAL_RUNTIME_DATABASE_VIOLATION/);
});

test('cleanup scheduler remains dry-run by default and blocks production', () => {
  const staging = isCleanupSchedulerAllowedInEnvironment({
    env: { APP_ENV: 'staging' },
    activeDbName: 'akesevai_staging'
  });
  assert.equal(staging.allowed, true);
  assert.equal(staging.dryRun, true);

  const production = isCleanupSchedulerAllowedInEnvironment({
    env: { APP_ENV: 'production', RENDER_SERVICE_NAME: 'akesevai' },
    activeDbName: 'akesevai'
  });
  assert.equal(production.allowed, false);
});
