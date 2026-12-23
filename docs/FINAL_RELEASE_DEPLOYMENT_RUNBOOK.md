# AK E-Sevai 2 Web Portal — Final Release Deployment, Backup & Rollback Runbook

**Scope:** Controlled promotion of `integration/staging-reconciliation` (Staging Backend verified on `c6767cb`; Staging Frontend verified on `fbaa292`) to Production (`main`) ONLY after explicit owner authorization.
**Last Updated:** 2026-12-23
**Mandatory Policy:** Do **NOT** deploy to Production, drop/create Production indexes, modify Production data, or merge into `main` without completing every pre-flight gate below and receiving explicit final release authorization.

---

## 1. Environment Topology & Strict Isolation

| Environment | Frontend Host | Backend Host | MongoDB Database | Git Branch | Auto-Deploy |
|---|---|---|---|---|---|
| **Staging** | Vercel Preview (`akesevai-w9pv-git-integration-s-2940d8-akesevaipalanis-projects.vercel.app`) | `https://akesevai-staging-api-jqp2.onrender.com` | `akesevai_staging` | `integration/staging-reconciliation` | OFF (manual deploy) |
| **Production** | `https://www.akesevai.com` (Vercel) | `https://akesevai.onrender.com` (Render) | `akesevai` | `main` | Controlled |
| **Legacy (DO NOT USE)** | — | `akesevai-staging-apifg` | — | — | Retire / Ignore |

---

## 2. Mandatory Pre-Deployment Checklist

### Gate 1 — Local Code, Build & Test Verification (Completed)
Verify in `D:/AkeSevai-integration-staging`:
```powershell
$env:DISABLE_AUTO_START='true'; $env:NODE_ENV='test'
node --check server.js
$nonIso = Get-ChildItem -Recurse -Include *.test.mjs | Where-Object { $_.FullName -notmatch 'node_modules' -and $_.Name -ne 'autoNotificationUpdate.test.mjs' } | ForEach-Object { $_.FullName }
node --test $nonIso
node --test --test-isolation=none server/ingestion/autoNotificationUpdate.test.mjs
npm run build
node api/_prepare.mjs
git diff --check
```
All **173 / 173** tests must pass with exit code `0`.

### Gate 2 — Verified Production MongoDB Backup (M0 Free Tier — COMPLETED & VERIFIED)
Read-only Atlas inspection of Production **`Project 0` → `Cluster0`** (`MongoDB 8.0.40`, AWS Mumbai `ap-south-1`) confirmed:
- **Cluster Tier:** `M0 Free Tier` (`512 MB` quota; `akesevai` DB = `4.93 MB` data / `6.82 MB` storage across `15` collections).
- **Atlas Cloud Backup Status:** **`BACKUP: INACTIVE`** (`0` Atlas snapshots; automated Cloud Backup and On-Demand Snapshots are unavailable on M0 Free Tier without upgrading or purchasing Atlas Daily Backups).

#### Verified Local Backup Executed (2026-12-23T07:47:44Z — Read-Only, ZERO Production Writes)
- **Destination Path (Outside All Git Repos):** `D:\AK_ESEVAI_BACKUPS\prod_akesevai_20261223_074744Z`
- **Format:** Native `mongodump --gzip` compatible BSON directory (`akesevai\<collection>.bson.gz` + `akesevai\<collection>.metadata.json.gz`, 30 archive files + `backup_manifest.json`).
- **Manifest SHA-256 (`backup_manifest.json`):** `a8d90443145078b0c9f347f8ba7fd3c23e2889612ab6d0a99e59c61cbe5113d6`
- **Coverage & Offline Integrity Verification:** **15 / 15 collections**, **385 / 385 BSON documents** deserialized and count-matched offline, **`2,494,917` compressed bytes (`~2.38 MB`)**, `allCollectionsIntegrityVerified: true`:
  - `adminauths` (`1`), `advertisements` (`1`), `applications` (`5`), `centersettings` (`1`), `cleanup_schedule_state` (`1`), `customers` (`15`), `deletedcustomers` (`2`), `documents` (`8`), `ingestion_jobs` (`79`), `ingestion_locks` (`1`), `ingestion_run_logs` (`34`), `ingestion_source_health` (`20`), `notifications` (`216`), `otpsessions` (`0`), `tokens` (`1`).
- **Security Hygiene:** Copy the backup folder to encrypted offline / private cloud storage before starting Production maintenance. Never commit backup files or URIs to Git.

#### Standard Official `mongodump` Commands (For Workstations With MongoDB Database Tools Installed)
Supply the Production URI strictly via a temporary shell variable (`$env:PROD_MONGODB_URI`) — never echo, log, or commit the URI:
```powershell
$ts = (Get-Date).ToUniversalTime().ToString("yyyyMMdd_HHmmssZ")
$backupDir = "D:\AK_ESEVAI_BACKUPS\prod_akesevai_$ts"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null

# Option A — Compressed single archive of all 15 collections in akesevai (read-only)
mongodump --uri="$env:PROD_MONGODB_URI" --db=akesevai --readPreference=secondaryPreferred --gzip --archive="$backupDir\akesevai_prod_$ts.archive.gz"

# Option B — Per-collection gzipped BSON + metadata directory (matches verified backup layout)
mongodump --uri="$env:PROD_MONGODB_URI" --db=akesevai --readPreference=secondaryPreferred --gzip --out="$backupDir"

# Verify archive readability (dry-run, zero writes)
mongorestore --gzip --archive="$backupDir\akesevai_prod_$ts.archive.gz" --dryRun
```
*(If a fresh delta occurs between this pre-flight backup and the final Production cutover window, take one final fresh backup right before running index remediation.)*

### Gate 3 — Verified Production Index Audit & Legacy Conflict Remediation (DO NOT EXECUTE WITHOUT APPROVAL)
An offline programmatic diff of all **15 Production collections** against all **15 Mongoose schemas** (`server.js` + `server/cleanup/expiredExamCleanupHelper.js`) verified:
- **35 / 35** existing non-`_id_` indexes match identically.
- **0** unmodeled Production collections; **0** Production-only orphan indexes.
- **Exactly 2 legacy index conflicts (`MongoDB IndexOptionsConflict`, code 85)** require explicit remediation BEFORE Production deploy:

#### Conflict 1 — `akesevai.otpsessions.phone_1`
- **Verified Live State:** `0` documents (`0` duplicate phone groups, `0` invalid phone docs).
  - Existing indexes: `_id_` (UNIQUE), `phone_1` (**NON-UNIQUE** `{ key: { phone: 1 } }`), `expiresAt_1` (TTL `expireAfterSeconds: 0`).
- **Required Target:** `{ phone: 1 }` with `unique: true`, name `phone_1` (`expiresAt_1` and `_id_` UNTOUCHED).
- **Option A — Atlas Data Explorer UI (Recommended — Identical to Staging STEP 2.174D):**
  1. Confirm breadcrumbs: `Project 0` → `Cluster0` → `akesevai` → `otpsessions`.
  2. Refresh Documents and confirm `0` documents (or `0` duplicate phones).
  3. Drop ONLY non-unique `phone_1`.
  4. Immediately create index: Field `phone`, Order `1`, **Create unique index: CHECKED**, Name `phone_1` (TTL/Partial/Sparse/Collation/Wildcard UNCHECKED).
  5. Verify READY indexes: `_id_` (UNIQUE), `expiresAt_1` (TTL `expireAfterSeconds: 0`), `phone_1` (UNIQUE).
- **Option B — `mongosh` (Against `akesevai` ONLY, After Backup):**
  ```javascript
  // Confirm target DB === 'akesevai' and zero duplicate phones first
  assert.eq(db.getName(), 'akesevai');
  assert.eq(db.otpsessions.aggregate([
    { $group: { _id: '$phone', c: { $sum: 1 } } },
    { $match: { c: { $gt: 1 } } }
  ]).toArray().length, 0);

  db.otpsessions.dropIndex('phone_1');
  db.otpsessions.createIndex({ phone: 1 }, { unique: true, name: 'phone_1' });
  db.otpsessions.getIndexes();
  ```

#### Conflict 2 — `akesevai.tokens.utr_1`
- **Verified Live State:** `1` document (`1` active non-empty UTR, `0` duplicate active UTR groups).
  - Existing indexes: `_id_` (UNIQUE), `id_1` (UNIQUE), `utr_1` (**plain NON-UNIQUE, NON-SPARSE, NON-PARTIAL** `{ key: { utr: 1 } }`).
- **Required Target:** `{ utr: 1 }` with `unique: true` and `partialFilterExpression: { utr: { $gt: '' }, paymentStatus: { $in: ['PENDING_VERIFICATION', 'VERIFIED'] } }`, name `utr_1` (`_id_`, `id_1`, and token documents UNTOUCHED).
- **Option A — Atlas Data Explorer UI:**
  1. Confirm breadcrumbs: `Project 0` → `Cluster0` → `akesevai` → `tokens`.
  2. Drop ONLY legacy plain `utr_1` (do NOT touch `_id_` or `id_1`).
  3. Immediately create index: Field `utr`, Order `1`, **Create unique index: CHECKED**, **Partial Filter Expression: CHECKED** with `{ "utr": { "$gt": "" }, "paymentStatus": { "$in": ["PENDING_VERIFICATION", "VERIFIED"] } }`, Name `utr_1` (Sparse/TTL/Wildcard UNCHECKED).
  4. Verify READY indexes: `_id_` (UNIQUE), `id_1` (UNIQUE), `utr_1` (UNIQUE + PARTIAL).
- **Option B — `mongosh` (Against `akesevai` ONLY, After Backup):**
  ```javascript
  assert.eq(db.getName(), 'akesevai');
  assert.eq(db.tokens.aggregate([
    { $match: { utr: { $gt: '' }, paymentStatus: { $in: ['PENDING_VERIFICATION', 'VERIFIED'] } } },
    { $group: { _id: '$utr', c: { $sum: 1 } } },
    { $match: { c: { $gt: 1 } } }
  ]).toArray().length, 0);

  db.tokens.dropIndex('utr_1');
  db.tokens.createIndex(
    { utr: 1 },
    {
      unique: true,
      name: 'utr_1',
      partialFilterExpression: {
        utr: { $gt: '' },
        paymentStatus: { $in: ['PENDING_VERIFICATION', 'VERIFIED'] }
      }
    }
  );
  db.tokens.getIndexes();
  ```

#### Startup `autoIndex: true` Audit Finding (`server.js:6504`)
- **Index Drops / Mutations:** **NONE.** Zero calls to `syncIndexes()`, `dropIndex()`, `reIndex()`, `collMod()`, or imperative `createIndex()` exist anywhere in `server.js`, `server/**`, or `api/**`.
- **Automatic Index Builds on Startup:** **`server.js:6504`** (inherited from `origin/main:server.js:5075`) currently passes **`autoIndex: true`** unconditionally to `mongoose.connect(...)`. On Production startup, Mongoose will automatically execute background `createIndexes()` for **5 new non-conflicting, non-unique single-field indexes**:
  1. `akesevai.notifications`: `{ examLifecycleStatus: 1 }`
  2. `akesevai.notifications`: `{ resultPending: 1 }`
  3. `akesevai.notifications`: `{ lifecycleStatus: 1 }`
  4. `akesevai.notifications`: `{ isArchived: 1 }`
  5. `akesevai.otpsessions`: `{ verifiedTokenHash: 1 }`
- **Risk Assessment:** All 5 indexes are non-unique single-field indexes on small collections (`216` notification docs, `0` OTP docs; build time `< 50 ms`, zero duplicate-key risk). However, if the owner prefers **strictly zero implicit index builds on Production startup**, approve adding an explicit env guard (`autoIndex: process.env.MONGOOSE_AUTO_INDEX === 'true' || !isProd`) at `server.js:6504` and pre-creating those 5 non-unique indexes during the approved maintenance window.
- **Other Startup Hooks Verified Safe / Fail-Closed:**
  - `initializeAdminAuth()` (`server.js:2286`): Read-only when `adminauths` already exists (`1` doc present in Production).
  - `isMasterFeedAutoSyncDisabled()` (`server.js:1868`): **Fail-closed (disabled)** unless `ENABLE_MASTER_FEED_AUTO_SYNC=true`.
  - `isInProcessSchedulerEnabled()` (`server.js:1876`): **Fail-closed (disabled)** unless `ENABLE_IN_PROCESS_SCHEDULER=true`.
  - `ENABLE_EXPIRED_EXAM_PURGE` (`server.js:1951`): **Fail-closed (dry-run)** unless `ENABLE_EXPIRED_EXAM_PURGE=true`.
  - `recoverStaleIngestionJobs()` (`server.js:6445`): Only resets stale `status: 'running'` jobs whose lease expired (can also be skipped via `DISABLE_STARTUP_JOB_RECOVERY=true`).

### Gate 4 — Environment Variable & Safety Flag Verification
Confirm the following variables on Render & Vercel before deploying (never commit secrets to Git):

| Variable | Render Staging | Render Production | Notes |
|---|---|---|---|
| `NODE_ENV` | `production` | `production` | Standard Express runtime |
| `APP_ENV` | `staging` | `production` | Verified by `databaseIsolation.js` |
| `MONGODB_URI` | Staging URI (`.../akesevai_staging`) | Prod URI (`.../akesevai`) | Fail-closed isolation check on boot |
| `ALLOWED_ORIGINS` | Staging Vercel Preview URL | `https://www.akesevai.com,https://akesevai.com` | Disallowed origins return HTTP `403` |
| `CUSTOMER_AUTH_SECRET` | Strong 32+ byte secret | Distinct strong 32+ byte secret | Required in prod |
| `DOCUMENT_ENCRYPTION_SECRET` | Strong 32+ byte secret | Distinct strong 32+ byte secret | AES-256-GCM vault key |
| `AUTO_PUBLISH_ENABLED` | `false` | `false` | Keep manual Admin approval gate |
| `AUTO_PUBLISH_RESULTS` | `false` | `false` | Keep manual Admin result verification |
| `ENABLE_IN_PROCESS_SCHEDULER` | `false` | `false` | Opt-in only |
| `ENABLE_MASTER_FEED_AUTO_SYNC` | `false` (or unset) | `false` (or unset) | Fail-closed by default |
| `ENABLE_EXPIRED_EXAM_PURGE` | `false` (or unset) | `false` (or unset) | Fail-closed dry-run by default |
| `ONLINE_PAYMENT_ENABLED` | *(code-locked `false`)* | *(code-locked `false`)* | Option A: remains disabled until separate verified gateway approval |

On **Vercel**:
- **Preview (Staging):** `VITE_API_URL=https://akesevai-staging-api-jqp2.onrender.com`, `VITE_APP_ENV=staging`
- **Production:** `VITE_API_URL=https://akesevai.onrender.com` (or relative `/api` rewrite to `https://akesevai.onrender.com`), `VITE_APP_ENV=production`

---

## 3. Controlled Deployment Procedure

### Stage A — Staging Release & Verification (COMPLETED & VERIFIED)
- Render Staging (`akesevai-staging-api`, `srv-dbrbv3gae00c73f7elog`): Live on `dep-dcki7340916s73e0rbtg` (`c6767cb`, Auto-Deploy OFF, `akesevai_staging` isolated, **0 `[MongoDB Index Error]` lines**, 18/18 API/security probes verified).
- Vercel Preview (`akesevai-w9pv`): Live on `dpl_4YDPRRs2L142f8DYqVsru8CrKhHP` (`fbaa292`, Branch Alias `https://akesevai-w9pv-git-integration-s-2940d8-akesevaipalanis-projects.vercel.app/`, 0 app JS errors, 0 Production API calls, Tamil `+79.53px` & English `+215.8px` desktop header headroom at `1280×800`, 0 horizontal overflow at `375×812`).

### Stage B — Production Release (ONLY After Explicit Owner Authorization)
1. Confirm Gates 1, 2, 3, 4 and Stage A are all **PASS** (take a final fresh backup if Production data changed since `2026-12-23T07:47:44Z`).
2. Obtain explicit owner sign-off to execute Gate 3 index remediation (`otpsessions.phone_1` & `tokens.utr_1`) on `akesevai`, and verify indexes READY before deploying code.
3. Obtain explicit owner sign-off to promote `integration/staging-reconciliation` → `main`.
4. Review the full diff (`git diff origin/main...integration/staging-reconciliation`) and merge into `main`.
5. Deploy Render Production (`akesevai.onrender.com`) and Vercel Production (`www.akesevai.com`).
6. Immediately run read-only smoke checks against Production (`https://akesevai.onrender.com/api/health`, `/api/settings/live-queue`, `/api/notifications`, `https://www.akesevai.com/sitemap.xml`, desktop/mobile UI verification).
7. Inspect Render startup logs for:
   - `[Database Isolation Verified]: Target Database = akesevai`
   - Zero `[MongoDB Index Error]` lines.
   - Zero `Unhandled Server Error` spikes.

---

## 4. Exact Rollback & Restore Instructions

If any critical regression, health failure, auth issue, or unexpected 5xx spike occurs post-deploy:

### 1. Immediate Application Rollback (< 2 Minutes — No Data Loss)
- **Render Backend:** Render Dashboard → `akesevai` Production Service → **Events / Deploys** → select last known-good Production commit (`66ee774`) → click **Rollback to this deploy**.
- **Vercel Frontend:** Vercel Dashboard → Production Project → **Deployments** → open previous Production deployment → click **Instant Rollback**.

### 2. Git Branch Rollback (Non-Destructive)
Never force-push `main`. Create a clean revert commit instead:
```bash
git checkout main
git revert --no-edit <release_merge_or_commit_sha>
git push origin main
```

### 3. Backward-Compatibility & Index Rollback Notes
- Application code changes in this release are **backward-compatible** with existing MongoDB documents (new fields `revokedSessionTokens` and `passwordChangedAt` on `customers` default cleanly to `[]` and `null`, and are ignored by older server versions).
- **Index Rollback Caveat:** Dropping unique `otpsessions.phone_1`, unique partial `tokens.utr_1`, or the 5 non-unique query indexes is **NOT required** when rolling back application code to `66ee774`. Older queries continue to function safely with stricter indexes.
  - Only if an emergency explicitly requires restoring the pre-migration non-unique indexes:
    ```javascript
    // Run ONLY after explicit owner authorization
    assert.eq(db.getName(), 'akesevai');
    db.otpsessions.dropIndex('phone_1');
    db.otpsessions.createIndex({ phone: 1 }, { name: 'phone_1' });
    db.tokens.dropIndex('utr_1');
    db.tokens.createIndex({ utr: 1 }, { name: 'utr_1' });
    ```

### 4. Full Database Restore Procedure (Disaster Recovery ONLY — Requires Explicit Owner Approval)
**CRITICAL RULE:** Always test-restore into a scratch/recovery database (e.g. `akesevai_recovery_test`) FIRST and verify document counts (`385` total across `15` collections) BEFORE ever touching Production `akesevai`. Stop/pause Production Render traffic during any Production restore to avoid split-brain writes.

#### Method A — Official `mongorestore` (Recommended — Direct Compatibility With `D:\AK_ESEVAI_BACKUPS\prod_akesevai_20261223_074744Z`)
```powershell
$backupDir = "D:\AK_ESEVAI_BACKUPS\prod_akesevai_20261223_074744Z"

# Step 1: Verify backup manifest checksum BEFORE restore
(Get-FileHash "$backupDir\backup_manifest.json" -Algorithm SHA256).Hash.ToLower()
# Expected: a8d90443145078b0c9f347f8ba7fd3c23e2889612ab6d0a99e59c61cbe5113d6

# Step 2: Dry-run restore verification into an isolated recovery DB first (ZERO impact on Production akesevai)
mongorestore --uri="$env:RECOVERY_MONGODB_URI" --gzip --dir="$backupDir\akesevai" --nsFrom="akesevai.*" --nsTo="akesevai_recovery_test.*" --drop

# Step 3 (ONLY IF Production restore is explicitly approved during a maintenance window with backend paused):
# Take a pre-restore safety snapshot of current Production first, then restore akesevai:
mongorestore --uri="$env:PROD_MONGODB_URI" --gzip --dir="$backupDir\akesevai" --nsInclude="akesevai.*" --drop
```
*(If restoring from a single `.archive.gz` created via Option A above, replace `--dir="$backupDir\akesevai"` with `--archive="$backupDir\akesevai_prod_<ts>.archive.gz"`.)*

#### Method B — Node.js BSON Restore Fallback (When MongoDB Database Tools Are Not Installed)
Because the verified backup uses standard gzipped concatenated BSON streams (`<collection>.bson.gz`) plus `<collection>.metadata.json.gz`, it can also be restored losslessly using the project's bundled `mongodb` driver (`mongodb@6.20.0` `BSON.deserialize`):
1. Read `backup_manifest.json` and verify every `.bson.gz` and `.metadata.json.gz` SHA-256 hash matches the manifest before connecting.
2. For each of the 15 collections in a target recovery DB (never run against live Production without pausing Render and taking a pre-restore dump):
   - Gunzip `<collection>.bson.gz`, iterate BSON frames via `BSON.deserialize(buf.subarray(offset, offset + size))`, and `insertMany(docs, { ordered: true })` (skip when `docs.length === 0`, e.g. `otpsessions`).
   - Gunzip `<collection>.metadata.json.gz` and recreate every non-`_id_` index with its recorded `key` and exact options (`unique`, `expireAfterSeconds`, `partialFilterExpression`, `sparse`).
3. Verify restored collection counts match the manifest (`15` collections, `385` total documents) and all index counts match before re-enabling traffic.
