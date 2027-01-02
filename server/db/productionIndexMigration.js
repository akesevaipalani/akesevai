// server/db/productionIndexMigration.js
// ============================================================================
// AK E-SEVAI 2 — CONTROLLED, REVERSIBLE PRODUCTION INDEX MIGRATION ENGINE
//
// Scope:
//   A) Exactly 2 legacy index conflict remediations (MongoDB Code 85):
//      1. otpsessions.phone_1  -> { phone: 1 }, { unique: true, name: 'phone_1' }
//      2. tokens.utr_1         -> { utr: 1 }, {
//           unique: true,
//           name: 'utr_1',
//           partialFilterExpression: {
//             utr: { $gt: '' },
//             paymentStatus: { $in: ['PENDING_VERIFICATION', 'VERIFIED'] }
//           }
//         }
//   B) Exactly 5 explicit non-unique query indexes (for OPTION 2 where Production
//      runs with Mongoose autoIndex: false by default):
//      1. notifications.examLifecycleStatus_1 -> { examLifecycleStatus: 1 }
//      2. notifications.resultPending_1       -> { resultPending: 1 }
//      3. notifications.lifecycleStatus_1     -> { lifecycleStatus: 1 }
//      4. notifications.isArchived_1          -> { isArchived: 1 }
//      5. otpsessions.verifiedTokenHash_1     -> { verifiedTokenHash: 1 }
//
// Safety Guarantees:
//   - Defaults to dryRun=true (ZERO database writes unless explicitly overridden).
//   - Requires explicit expectedDbName matching db.databaseName.
//   - Verifies 0 duplicate/invalid phones in otpsessions and 0 duplicate active
//     UTRs in tokens BEFORE dropping any existing index.
//   - Never touches _id_, otpsessions.expiresAt_1 (TTL), tokens.id_1, or any
//     customer/application/document/payment/notification documents.
//   - Provides symmetric, verified rollbackIndexMigration().
// ============================================================================

export const CONFLICT_INDEX_MIGRATIONS = Object.freeze([
  Object.freeze({
    collection: 'otpsessions',
    name: 'phone_1',
    key: Object.freeze({ phone: 1 }),
    targetOptions: Object.freeze({
      unique: true,
      name: 'phone_1'
    }),
    rollbackOptions: Object.freeze({
      name: 'phone_1'
    }),
    protectedIndexes: Object.freeze(['_id_', 'expiresAt_1'])
  }),
  Object.freeze({
    collection: 'tokens',
    name: 'utr_1',
    key: Object.freeze({ utr: 1 }),
    targetOptions: Object.freeze({
      unique: true,
      name: 'utr_1',
      partialFilterExpression: Object.freeze({
        utr: Object.freeze({ $gt: '' }),
        paymentStatus: Object.freeze({ $in: Object.freeze(['PENDING_VERIFICATION', 'VERIFIED']) })
      })
    }),
    rollbackOptions: Object.freeze({
      name: 'utr_1'
    }),
    protectedIndexes: Object.freeze(['_id_', 'id_1'])
  })
]);

export const EXPLICIT_NON_UNIQUE_INDEXES = Object.freeze([
  Object.freeze({
    collection: 'notifications',
    name: 'examLifecycleStatus_1',
    key: Object.freeze({ examLifecycleStatus: 1 }),
    options: Object.freeze({ name: 'examLifecycleStatus_1' })
  }),
  Object.freeze({
    collection: 'notifications',
    name: 'resultPending_1',
    key: Object.freeze({ resultPending: 1 }),
    options: Object.freeze({ name: 'resultPending_1' })
  }),
  Object.freeze({
    collection: 'notifications',
    name: 'lifecycleStatus_1',
    key: Object.freeze({ lifecycleStatus: 1 }),
    options: Object.freeze({ name: 'lifecycleStatus_1' })
  }),
  Object.freeze({
    collection: 'notifications',
    name: 'isArchived_1',
    key: Object.freeze({ isArchived: 1 }),
    options: Object.freeze({ name: 'isArchived_1' })
  }),
  Object.freeze({
    collection: 'otpsessions',
    name: 'verifiedTokenHash_1',
    key: Object.freeze({ verifiedTokenHash: 1 }),
    options: Object.freeze({ name: 'verifiedTokenHash_1' })
  })
]);

function normalizeIndexOptions(opts = {}) {
  const out = {};
  if (opts.unique === true) out.unique = true;
  if (opts.sparse === true) out.sparse = true;
  if (opts.expireAfterSeconds !== undefined) out.expireAfterSeconds = opts.expireAfterSeconds;
  if (opts.expires !== undefined) out.expireAfterSeconds = opts.expires;
  if (opts.partialFilterExpression !== undefined) {
    out.partialFilterExpression = opts.partialFilterExpression;
  }
  return out;
}

function stableJson(val) {
  if (Array.isArray(val)) return `[${val.map(stableJson).join(',')}]`;
  if (val && typeof val === 'object') {
    const keys = Object.keys(val).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(val[k])}`).join(',')}}`;
  }
  return JSON.stringify(val);
}

/**
 * Verifies that all 2 conflict index targets and all 5 explicit non-unique indexes
 * exactly match the live Mongoose schemas declared in server.js.
 *
 * @param {{ otpSchema: Object, tokenSchema: Object, notificationSchema: Object }} schemas
 */
export function verifyMigrationSpecsAgainstSchemas({ otpSchema, tokenSchema, notificationSchema }) {
  const schemaByCollection = {
    otpsessions: otpSchema,
    tokens: tokenSchema,
    notifications: notificationSchema
  };

  const mismatches = [];
  const verified = [];

  const checkSpec = (collection, name, key, expectedOpts) => {
    const schema = schemaByCollection[collection];
    if (!schema || typeof schema.indexes !== 'function') {
      mismatches.push({ collection, name, reason: 'MISSING_SCHEMA' });
      return;
    }
    const schemaIndexes = schema.indexes();
    const match = schemaIndexes.find(([fields]) => stableJson(fields) === stableJson(key));
    if (!match) {
      mismatches.push({ collection, name, reason: 'INDEX_NOT_DECLARED_IN_SCHEMA', key });
      return;
    }
    const actualNorm = normalizeIndexOptions(match[1] || {});
    const expectedNorm = normalizeIndexOptions(expectedOpts || {});
    if (stableJson(actualNorm) !== stableJson(expectedNorm)) {
      mismatches.push({
        collection,
        name,
        reason: 'OPTIONS_MISMATCH',
        expected: expectedNorm,
        actual: actualNorm
      });
      return;
    }
    verified.push({ collection, name, key, options: expectedNorm });
  };

  for (const m of CONFLICT_INDEX_MIGRATIONS) {
    checkSpec(m.collection, m.name, m.key, m.targetOptions);
  }
  for (const idx of EXPLICIT_NON_UNIQUE_INDEXES) {
    checkSpec(idx.collection, idx.name, idx.key, idx.options);
  }

  return {
    ok: mismatches.length === 0,
    verifiedCount: verified.length,
    verified,
    mismatches
  };
}

/**
 * Strictly read-only pre-migration safety verification against a connected MongoDB db handle.
 */
export async function runPreMigrationChecks(db, { expectedDbName }) {
  if (!expectedDbName || typeof expectedDbName !== 'string') {
    throw new Error('PRECONDITION_FAILED: expectedDbName is required');
  }
  if (!db || db.databaseName !== expectedDbName) {
    throw new Error(
      `PRECONDITION_FAILED: Connected database '${db?.databaseName || 'unknown'}' does not match expectedDbName '${expectedDbName}'`
    );
  }

  const otpCol = db.collection('otpsessions');
  const tokenCol = db.collection('tokens');
  const notifCol = db.collection('notifications');

  const [
    otpCount,
    tokenCount,
    notifCount,
    otpIndexes,
    tokenIndexes,
    notifIndexes,
    otpDupPhones,
    otpInvalidPhones,
    tokenDupActiveUtrs
  ] = await Promise.all([
    otpCol.countDocuments(),
    tokenCol.countDocuments(),
    notifCol.countDocuments(),
    otpCol.indexes(),
    tokenCol.indexes(),
    notifCol.indexes(),
    otpCol.aggregate([
      { $match: { phone: { $exists: true, $type: 'string' } } },
      { $group: { _id: '$phone', count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } }
    ]).toArray(),
    otpCol.countDocuments({
      $or: [
        { phone: { $exists: false } },
        { phone: null },
        { phone: '' },
        { phone: { $not: { $type: 'string' } } }
      ]
    }),
    tokenCol.aggregate([
      { $match: { utr: { $gt: '' }, paymentStatus: { $in: ['PENDING_VERIFICATION', 'VERIFIED'] } } },
      { $group: { _id: '$utr', count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } }
    ]).toArray()
  ]);

  const blockers = [];
  if (otpDupPhones.length > 0) {
    blockers.push(`DUPLICATE_OTP_PHONES:${otpDupPhones.length}`);
  }
  if (otpInvalidPhones > 0) {
    blockers.push(`INVALID_OTP_PHONES:${otpInvalidPhones}`);
  }
  if (tokenDupActiveUtrs.length > 0) {
    blockers.push(`DUPLICATE_ACTIVE_TOKEN_UTRS:${tokenDupActiveUtrs.length}`);
  }

  const hasOtpTtl = otpIndexes.some(
    (ix) => ix.name === 'expiresAt_1' && ix.expireAfterSeconds === 0
  );
  if (!hasOtpTtl) {
    blockers.push('MISSING_OTP_EXPIRES_AT_TTL_INDEX');
  }

  return {
    ok: blockers.length === 0,
    database: db.databaseName,
    blockers,
    counts: {
      otpsessions: otpCount,
      tokens: tokenCount,
      notifications: notifCount
    },
    dataIntegrity: {
      otpDuplicatePhoneGroups: otpDupPhones.length,
      otpInvalidPhoneDocs: otpInvalidPhones,
      tokenDuplicateActiveUtrGroups: tokenDupActiveUtrs.length,
      otpTtlVerified: hasOtpTtl
    },
    currentIndexes: {
      otpsessions: otpIndexes,
      tokens: tokenIndexes,
      notifications: notifIndexes
    }
  };
}

function indexMatchesSpec(existingIndex, key, targetOptions) {
  if (!existingIndex) return false;
  return (
    stableJson(existingIndex.key) === stableJson(key) &&
    stableJson(normalizeIndexOptions(existingIndex)) === stableJson(normalizeIndexOptions(targetOptions))
  );
}

/**
 * Executes the planned 2-index conflict migration + 5 explicit non-unique index builds.
 * Defaults to dryRun=true. Fails closed on any precondition violation.
 */
export async function executeIndexMigration(
  db,
  { expectedDbName, dryRun = true, includeNewIndexes = true } = {}
) {
  const pre = await runPreMigrationChecks(db, { expectedDbName });
  if (!pre.ok) {
    throw new Error(`MIGRATION_BLOCKED: Preconditions failed: ${pre.blockers.join(', ')}`);
  }

  const actions = [];

  // Phase 1: Reconcile the 2 legacy conflicting indexes
  for (const spec of CONFLICT_INDEX_MIGRATIONS) {
    const col = db.collection(spec.collection);
    const indexes = await col.indexes();
    const existing = indexes.find((ix) => ix.name === spec.name || stableJson(ix.key) === stableJson(spec.key));

    if (indexMatchesSpec(existing, spec.key, spec.targetOptions)) {
      actions.push({
        phase: 'conflict_remediation',
        collection: spec.collection,
        index: spec.name,
        action: 'ALREADY_COMPLIANT_SKIP'
      });
      continue;
    }

    if (existing) {
      actions.push({
        phase: 'conflict_remediation',
        collection: spec.collection,
        index: existing.name,
        action: dryRun ? 'DRY_RUN_WOULD_DROP_AND_RECREATE' : 'DROPPED_AND_RECREATED',
        previousOptions: normalizeIndexOptions(existing),
        targetOptions: normalizeIndexOptions(spec.targetOptions)
      });
      if (!dryRun) {
        await col.dropIndex(existing.name);
        await col.createIndex(spec.key, { ...spec.targetOptions });
      }
    } else {
      actions.push({
        phase: 'conflict_remediation',
        collection: spec.collection,
        index: spec.name,
        action: dryRun ? 'DRY_RUN_WOULD_CREATE' : 'CREATED',
        targetOptions: normalizeIndexOptions(spec.targetOptions)
      });
      if (!dryRun) {
        await col.createIndex(spec.key, { ...spec.targetOptions });
      }
    }
  }

  // Phase 2: Create the 5 explicit non-unique query indexes
  if (includeNewIndexes) {
    for (const spec of EXPLICIT_NON_UNIQUE_INDEXES) {
      const col = db.collection(spec.collection);
      const indexes = await col.indexes();
      const existing = indexes.find((ix) => ix.name === spec.name || stableJson(ix.key) === stableJson(spec.key));
      if (indexMatchesSpec(existing, spec.key, spec.options)) {
        actions.push({
          phase: 'explicit_new_index',
          collection: spec.collection,
          index: spec.name,
          action: 'ALREADY_EXISTS_SKIP'
        });
        continue;
      }
      if (existing) {
        throw new Error(
          `UNEXPECTED_INDEX_CONFLICT: ${spec.collection}.${existing.name} already exists with different options`
        );
      }
      actions.push({
        phase: 'explicit_new_index',
        collection: spec.collection,
        index: spec.name,
        action: dryRun ? 'DRY_RUN_WOULD_CREATE' : 'CREATED',
        key: spec.key
      });
      if (!dryRun) {
        await col.createIndex(spec.key, { ...spec.options });
      }
    }
  }

  // Post-execution verification
  const post = await runPreMigrationChecks(db, { expectedDbName });
  const verificationErrors = [];
  if (!dryRun) {
    for (const spec of CONFLICT_INDEX_MIGRATIONS) {
      const list = post.currentIndexes[spec.collection] || [];
      const found = list.find((ix) => ix.name === spec.name);
      if (!indexMatchesSpec(found, spec.key, spec.targetOptions)) {
        verificationErrors.push(`POST_VERIFY_FAILED:${spec.collection}.${spec.name}`);
      }
      for (const pName of spec.protectedIndexes) {
        if (!list.some((ix) => ix.name === pName)) {
          verificationErrors.push(`PROTECTED_INDEX_MISSING:${spec.collection}.${pName}`);
        }
      }
    }
    if (includeNewIndexes) {
      for (const spec of EXPLICIT_NON_UNIQUE_INDEXES) {
        const list = post.currentIndexes[spec.collection] || [];
        const found = list.find((ix) => ix.name === spec.name);
        if (!indexMatchesSpec(found, spec.key, spec.options)) {
          verificationErrors.push(`POST_VERIFY_FAILED:${spec.collection}.${spec.name}`);
        }
      }
    }
    // Verify document counts unchanged
    for (const colName of ['otpsessions', 'tokens', 'notifications']) {
      if (pre.counts[colName] !== post.counts[colName]) {
        verificationErrors.push(`DOC_COUNT_CHANGED:${colName}:${pre.counts[colName]}->${post.counts[colName]}`);
      }
    }
  }

  return {
    ok: verificationErrors.length === 0,
    dryRun,
    database: db.databaseName,
    actions,
    verificationErrors,
    preCounts: pre.counts,
    postCounts: post.counts,
    postIndexes: post.currentIndexes
  };
}

/**
 * Reversibly rolls back the 2 migrated indexes to their pre-migration non-unique definitions
 * and optionally removes the 5 explicit non-unique indexes. Defaults to dryRun=true.
 */
export async function rollbackIndexMigration(
  db,
  { expectedDbName, dryRun = true, removeNewIndexes = true } = {}
) {
  if (!expectedDbName || !db || db.databaseName !== expectedDbName) {
    throw new Error(
      `ROLLBACK_PRECONDITION_FAILED: Connected database '${db?.databaseName || 'unknown'}' does not match expectedDbName '${expectedDbName}'`
    );
  }

  const pre = await runPreMigrationChecks(db, { expectedDbName });
  if (!pre.ok) {
    throw new Error(`ROLLBACK_BLOCKED: Preconditions failed: ${pre.blockers.join(', ')}`);
  }

  const actions = [];

  for (const spec of CONFLICT_INDEX_MIGRATIONS) {
    const col = db.collection(spec.collection);
    const indexes = await col.indexes();
    const existing = indexes.find((ix) => ix.name === spec.name);

    if (indexMatchesSpec(existing, spec.key, spec.rollbackOptions)) {
      actions.push({
        phase: 'rollback_conflict_index',
        collection: spec.collection,
        index: spec.name,
        action: 'ALREADY_PRE_MIGRATION_STATE'
      });
      continue;
    }

    actions.push({
      phase: 'rollback_conflict_index',
      collection: spec.collection,
      index: spec.name,
      action: dryRun ? 'DRY_RUN_WOULD_ROLLBACK_TO_NON_UNIQUE' : 'ROLLED_BACK_TO_NON_UNIQUE'
    });

    if (!dryRun) {
      if (existing) {
        await col.dropIndex(existing.name);
      }
      await col.createIndex(spec.key, { ...spec.rollbackOptions });
    }
  }

  if (removeNewIndexes) {
    for (const spec of EXPLICIT_NON_UNIQUE_INDEXES) {
      const col = db.collection(spec.collection);
      const indexes = await col.indexes();
      const existing = indexes.find((ix) => ix.name === spec.name);
      if (!existing) {
        actions.push({
          phase: 'rollback_new_index',
          collection: spec.collection,
          index: spec.name,
          action: 'NOT_PRESENT_SKIP'
        });
        continue;
      }
      actions.push({
        phase: 'rollback_new_index',
        collection: spec.collection,
        index: spec.name,
        action: dryRun ? 'DRY_RUN_WOULD_DROP' : 'DROPPED'
      });
      if (!dryRun) {
        await col.dropIndex(spec.name);
      }
    }
  }

  const post = await runPreMigrationChecks(db, { expectedDbName });
  const verificationErrors = [];

  if (!post.ok) {
    verificationErrors.push(...post.blockers.map((item) => `POST_ROLLBACK_BLOCKER:${item}`));
  }

  // A dry-run deliberately performs no rollback writes. Verify protected indexes
  // and document counts, but only assert the restored target state after execution.
  for (const spec of CONFLICT_INDEX_MIGRATIONS) {
    const list = post.currentIndexes[spec.collection] || [];
    const found = list.find((ix) => ix.name === spec.name);
    if (!dryRun && !indexMatchesSpec(found, spec.key, spec.rollbackOptions)) {
      verificationErrors.push(`POST_ROLLBACK_VERIFY_FAILED:${spec.collection}.${spec.name}`);
    }
    for (const protectedName of spec.protectedIndexes) {
      if (!list.some((ix) => ix.name === protectedName)) {
        verificationErrors.push(`PROTECTED_INDEX_MISSING:${spec.collection}.${protectedName}`);
      }
    }
  }

  if (removeNewIndexes && !dryRun) {
    for (const spec of EXPLICIT_NON_UNIQUE_INDEXES) {
      const list = post.currentIndexes[spec.collection] || [];
      if (list.some((ix) => ix.name === spec.name)) {
        verificationErrors.push(`ROLLBACK_NEW_INDEX_STILL_PRESENT:${spec.collection}.${spec.name}`);
      }
    }
  }

  for (const colName of ['otpsessions', 'tokens', 'notifications']) {
    if (pre.counts[colName] !== post.counts[colName]) {
      verificationErrors.push(`DOC_COUNT_CHANGED:${colName}:${pre.counts[colName]}->${post.counts[colName]}`);
    }
  }

  return {
    ok: verificationErrors.length === 0,
    dryRun,
    database: db.databaseName,
    actions,
    verificationErrors,
    preCounts: pre.counts,
    postCounts: post.counts,
    postIndexes: post.currentIndexes
  };
}
