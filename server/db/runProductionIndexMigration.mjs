#!/usr/bin/env node
// server/db/runProductionIndexMigration.mjs
// ============================================================================
// CLI Runner for Controlled, Reversible Production Index Migration (OPTION 2)
//
// Safe defaults:
//   - Runs in --dry-run mode unless --execute is explicitly passed.
//   - Requires explicit --expected-db=<dbName> matching connected db.databaseName.
//   - Requires --backup-verified-sha256=<64-hex> when --execute is used against 'akesevai'.
//   - Never prints MONGODB_URI, credentials, phone numbers, or customer PII.
//
// Usage examples:
//   # Dry-run inspection against scratch or Production (ZERO writes):
//   node server/db/runProductionIndexMigration.mjs --expected-db=akesevai --dry-run
//
//   # Live execution of ONLY the 2 legacy conflicts + 5 explicit non-unique indexes:
//   node server/db/runProductionIndexMigration.mjs --expected-db=akesevai --execute --backup-verified-sha256=<sha256>
//
//   # Live rollback (reverts 2 indexes to non-unique and drops 5 explicit new indexes):
//   node server/db/runProductionIndexMigration.mjs --expected-db=akesevai --rollback --execute --backup-verified-sha256=<sha256>
// ============================================================================

import fs from 'node:fs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  executeIndexMigration,
  rollbackIndexMigration
} from './productionIndexMigration.js';

const require = createRequire(import.meta.url);
const { MongoClient } = require('mongodb');
const dotenv = require('dotenv');

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(name);
const getArg = (prefix) => {
  const hit = args.find((a) => a.startsWith(`${prefix}=`));
  return hit ? hit.slice(prefix.length + 1).trim() : '';
};

const expectedDbName = getArg('--expected-db');
const envFile = getArg('--env-file');
const backupSha = getArg('--backup-verified-sha256').toLowerCase();
const backupFile = getArg('--backup-file');
const execute = hasFlag('--execute') && !hasFlag('--dry-run');
const rollback = hasFlag('--rollback');
const skipNewIndexes = hasFlag('--only-two-conflicts');

if (!expectedDbName) {
  console.error('ERROR: --expected-db=<databaseName> is required.');
  process.exit(2);
}

if (execute && expectedDbName === 'akesevai') {
  if (!/^[0-9a-f]{64}$/.test(backupSha) || !backupFile) {
    console.error('ERROR: Production execution requires --backup-file=<fresh mongodump archive> and --backup-verified-sha256=<64-hex-sha256>.');
    process.exit(2);
  }
  let actualSha;
  try {
    const stat = fs.statSync(backupFile);
    if (!stat.isFile() || stat.size <= 0) throw new Error('Backup path must be a non-empty regular file.');
    actualSha = createHash('sha256').update(fs.readFileSync(backupFile)).digest('hex');
  } catch (error) {
    console.error(`ERROR: Cannot verify Production backup file: ${error.message}`);
    process.exit(2);
  }
  const expected = Buffer.from(backupSha, 'hex');
  const actual = Buffer.from(actualSha, 'hex');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    console.error('ERROR: Production backup SHA-256 mismatch. Migration blocked; no database writes were attempted.');
    process.exit(2);
  }
  console.log(JSON.stringify({ productionBackupVerified: true, backupFile, sha256: actualSha }));
}

let mongoUri = String(process.env.MONGODB_URI || '').trim();
if (!mongoUri && envFile) {
  const parsed = dotenv.parse(fs.readFileSync(envFile, 'utf8'));
  mongoUri = String(parsed.MONGODB_URI || '').trim();
}
mongoUri = mongoUri.replace(/^["']|["']$/g, '');

if (!mongoUri || !/^mongodb(?:\+srv)?:\/\//i.test(mongoUri)) {
  console.error('ERROR: Valid MONGODB_URI must be provided via environment variable or --env-file.');
  process.exit(2);
}

const client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 15000 });
try {
  await client.connect();
  const db = client.db(expectedDbName);

  const result = rollback
    ? await rollbackIndexMigration(db, {
        expectedDbName,
        dryRun: !execute,
        removeNewIndexes: !skipNewIndexes
      })
    : await executeIndexMigration(db, {
        expectedDbName,
        dryRun: !execute,
        includeNewIndexes: !skipNewIndexes
      });

  console.log(JSON.stringify({
    mode: rollback ? 'rollback' : 'migrate',
    dryRun: result.dryRun,
    database: result.database,
    ok: result.ok,
    actions: result.actions,
    verificationErrors: result.verificationErrors || [],
    preCounts: result.preCounts || null,
    postCounts: result.postCounts || null,
    postIndexSummary: {
      otpsessions: (result.postIndexes?.otpsessions || []).map((i) => ({
        name: i.name,
        key: i.key,
        unique: Boolean(i.unique),
        expireAfterSeconds: i.expireAfterSeconds
      })),
      tokens: (result.postIndexes?.tokens || []).map((i) => ({
        name: i.name,
        key: i.key,
        unique: Boolean(i.unique),
        partialFilterExpression: i.partialFilterExpression || null
      })),
      notificationsCount: (result.postIndexes?.notifications || []).length
    }
  }, null, 2));

  if (!result.ok) {
    process.exit(1);
  }
} finally {
  await client.close().catch(() => {});
}
