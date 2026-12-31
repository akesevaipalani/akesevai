import {
  extractMongoDatabaseName,
  resolveAppEnvironment,
  resolveRenderCloudIdentity,
  PRODUCTION_DB_NAME,
  STAGING_DB_NAME,
  DEVELOPMENT_DB_NAME
} from '../db/databaseIsolation.js';

/**
 * Readiness is stricter than liveness: traffic is accepted only when MongoDB is
 * connected to the database assigned to the resolved environment and the
 * hosting identity is valid. The response intentionally excludes connection
 * strings, credentials, hostnames, and service metadata.
 */
export function buildReadinessStatus({
  env = process.env,
  mongooseConnection = null,
  mongoUri = ''
} = {}) {
  const safeEnv = env && typeof env === 'object' ? env : {};
  const connected = mongooseConnection?.readyState === 1;
  const databaseName = mongooseConnection?.name || extractMongoDatabaseName(mongoUri) || '';
  const identity = resolveRenderCloudIdentity(safeEnv);

  let appEnv = 'misconfigured';
  try {
    appEnv = resolveAppEnvironment(safeEnv);
  } catch {
    // Fail closed. Do not expose environment-resolution details publicly.
  }

  const expectedDatabase = {
    production: PRODUCTION_DB_NAME,
    staging: STAGING_DB_NAME,
    development: DEVELOPMENT_DB_NAME,
    test: 'akesevai_test'
  }[appEnv] || '';

  const databaseIsolated = Boolean(expectedDatabase && databaseName === expectedDatabase);
  const environmentIdentityVerified =
    appEnv === 'production'
      ? identity.isVerifiedRenderProd
      : appEnv === 'staging'
        ? (!identity.isRender || identity.isVerifiedRenderStaging)
        : appEnv === 'development'
          ? !identity.isRender
          : appEnv === 'test';

  const ready = connected && databaseIsolated && environmentIdentityVerified;

  return {
    status: ready ? 'ready' : 'not_ready',
    checks: {
      databaseConnected: connected,
      databaseIsolated,
      environmentIdentityVerified
    },
    environment: appEnv
  };
}
