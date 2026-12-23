# AK E-Sevai 2 Web Portal — Final Release Deployment, Backup & Rollback Runbook

**Scope:** Controlled promotion of `integration/staging-reconciliation` (Staging Backend verified on `c6767cb`; Staging Frontend verified on `fbaa292`) to Production (`main`) under the owner's standing project authorization, subject to all release gates below.
**Last Updated:** 2026-12-23
**Mandatory Policy:** Do **NOT** deploy to Production or merge into `main` until every applicable pre-flight gate below is verified. The owner has granted standing authorization for routine merge/deployment decisions; this does not waive backup, health, CI, smoke-test, or rollback safeguards.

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
All **176 / 176** tests (latest owner-reported local verification) must pass with exit code `0`. The latest local test report is owner-provided; CI independently confirms the `Notification Lifecycle Tests` workflow passed.

### Gate 2 — Verified Production MongoDB Backup (`mongodump 100.20.1` — COMPLETED & VERIFIED)
Read-only Atlas inspection of Production **`Project 0` → `Cluster0`** (`MongoDB 8.0.40`, AWS Mumbai `ap-south-1`) confirmed:
- **Cluster Tier:** `M0 Free Tier` (`512 MB` quota; `akesevai` DB = `4.93 MB` data / `6.82 MB` storage across `15` collections).
- **Atlas Cloud Backup Status:** **`BACKUP: INACTIVE`** (`0` Atlas snapshots; automated Cloud Backup and On-Demand Snapshots are unavailable on M0 Free Tier without upgrading or purchasing Atlas Daily Backups).

#### Verified Official `mongodump 100.20.1` Backup Executed (2026-12-23T08:13:02Z — Read-Only, ZERO Production Writes)
- **Tool:** Official `mongodump version: 100.20.1` (`C:\Program Files\MongoDB\Tools\100\bin\mongodump.exe`), `--readPreference=secondaryPreferred`.
- **Secure Storage Location (Outside All Git Repos, NTFS ACL Locked via `icacls` to `admin`, `SYSTEM`, `Administrators` ONLY):**
  `D:\AK_ESEVAI_BACKUPS\prod_akesevai_mongodump_20261223_081302Z`
- **Single Compressed Archive (`--gzip --archive`):**
  - Path: `D:\AK_ESEVAI_BACKUPS\prod_akesevai_mongodump_20261223_081302Z\akesevai_prod_20261223_081302Z.archive.gz`
  - Size: `2,866,726` bytes compressed (`4,941,803` bytes uncompressed), valid mongodump archive magic `6de29981`, `archiveValid: true`, `missingInArchive: []`.
  - SHA-256: `f9e81556159ea7c5d60f23682a4465f49d4797dc03afe5fa00138604d796a7dd`
- **Per-Collection Gzipped Directory (`--gzip --out`):**
  - Path: `D:\AK_ESEVAI_BACKUPS\prod_akesevai_mongodump_20261223_081302Z\dump\akesevai`
  - Files: **15 / 15 `.bson.gz`** + **15 / 15 `.metadata.json.gz`**
  - Offline Verification: **385 / 385 BSON documents** verified by BOTH `BSON.deserialize` AND official **`bsondump 100.20.1 --quiet --type=debug`** (`bsondumpVerified: true` on all 15 collections):
    `adminauths` (`1`), `advertisements` (`1`), `applications` (`5`), `centersettings` (`1`), `cleanup_schedule_state` (`1`), `customers` (`15`), `deletedcustomers` (`2`), `documents` (`8`), `ingestion_jobs` (`79`), `ingestion_locks` (`1`), `ingestion_run_logs` (`34`), `ingestion_source_health` (`20`), `notifications` (`216`), `otpsessions` (`0`), `tokens` (`1`).
- **Manifest (`backup_manifest.json`):** SHA-256 `9ae08c00344d87ac127658b0fc2ed6c879f92dcd5d173fb8e6418ea4dbc7a534`
- **Live Isolated Scratch Restore & Reversible Migration Rehearsal Proof (2026-12-23 — MongoDB `8.0.40`):**
  - Executed official `mongorestore 100.20.1` (`--dryRun` + live `--drop`) of `akesevai_prod_20261223_081302Z.archive.gz` into an ephemeral localhost-only `mongod v8.0.40` (`127.0.0.1:27099`, DB `akesevai_recovery_test`, matching Production Atlas `8.0.40`).
  - **Restore Proof:** **15 / 15 collections**, **385 / 385 documents**, **52 / 52 live Production indexes**, **`0` mismatches**.
  - **Migration Proof (`server/db/productionIndexMigration.js`):** Dry-run planned exact 7 actions (2 conflict remediations + 5 explicit non-unique indexes); live run succeeded with **`0` errors**, idempotent on 2nd run (`allSkipped: true`), and proved real MongoDB `8.0.40` constraint enforcement (`otpsessions` duplicate phone → `E11000`; `tokens` duplicate active UTR → `E11000`; multiple `REJECTED`/empty UTRs → allowed).
  - **Rollback Proof (`rollbackIndexMigration`):** Reverted cleanly back to the exact **52-index** pre-migration baseline with all document counts preserved (`otpsessions: 0`, `tokens: 1`, `notifications: 216`). Ephemeral scratch DB was immediately shut down and wiped (`scratchDbWiped: true`).
- **Historical Off-Machine Encrypted Storage Gate (OWNER-REPORTED PASS, 2026-12-23):** Owner supplied a verification report that the archive and manifest were encrypted using AES-256-GCM with scrypt-derived key material, uploaded to a private owner-only Google Drive folder, downloaded again, and SHA-256 compared byte-for-byte. No plaintext backup was uploaded. Encrypted archive SHA-256: `3289b5f3a72ed3946d8d7d0e6cff4e7905302b65194c91a8904ac35058c3799b`; encrypted manifest SHA-256: `9af73d8e19ff65fbdf8ed68e8a27ed54023272493f9c5984c6a6ac0dca8d5e1e`. Receipt SHA-256: `7da4641a3065f76b434aa92297d9a80aa65485a361421f09affa207c3c0a356a`. Private folder: `https://drive.google.com/drive/folders/1_3g3EFl8q8Bmk71sxcOl8bIsQW1VIl58`. This is an owner-reported PASS and has not been independently revalidated by this assistant.

#### Final Cutover Backup & Encrypted Off-Machine Copy (OWNER-REPORTED PASS, 2026-12-23)
- Plaintext archive (local secured storage only): `D:\\AK_ESEVAI_BACKUPS\\final_cutover\\akesevai_prod_final_cutover_20261223_122443Z.archive.gz`.
- Plaintext archive SHA-256: `f064710eae1ad030ba54a9fe0e5681faaae32b46773d25559a684dedd53e4aa3` (2,805,494 bytes).
- Encrypted AES-256-GCM archive: `akesevai_prod_final_cutover_20261223_122443Z.archive.gz.enc`; SHA-256 `c4f946fe91866d5cf5a40aefede51dd140426a935097d4dac878a7f1d3991087` (2,805,562 bytes).
- Non-secret receipt `final_cutover_encrypted_checksums.sha256.json`; SHA-256 `249e0a89f29574b8e0909aee7d95c0bbcfb4c0ab05dab80a0734602f7ea6e62e`.
- Owner reports AES-GCM decrypt roundtrip and byte-for-byte verification passed; only encrypted archive + non-secret receipt uploaded to private owner-only Drive, downloaded, and SHA-256/byte equality verified. No plaintext archive or passphrase uploaded. Passphrase remains in the owner's password manager; never put it in this runbook.
- This fresh cutover archive was used as the migration backup. The migration report records the exact SHA-256 above and confirms the archive hash was rechecked before execution. This is an owner-provided execution report, not independently revalidated by this assistant.

#### Standard Official `mongodump` Commands (Validated Against `mongodump 100.20.1`)
Supply the Production URI strictly via a temporary shell variable (`$env:PROD_MONGODB_URI`) — never echo, log, or commit the URI:
```powershell
$toolsBin = "C:\Program Files\MongoDB\Tools\100\bin"
$ts = (Get-Date).ToUniversalTime().ToString("yyyyMMdd_HHmmssZ")
$backupDir = "D:\AK_ESEVAI_BACKUPS\prod_akesevai_mongodump_$ts"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null

# Option A — Compressed single archive of all 15 collections in akesevai (read-only)
& "$toolsBin\mongodump.exe" --uri="$env:PROD_MONGODB_URI" --db=akesevai --readPreference=secondaryPreferred --gzip --archive="$backupDir\akesevai_prod_$ts.archive.gz"

# Option B — Per-collection gzipped BSON + metadata directory
& "$toolsBin\mongodump.exe" --uri="$env:PROD_MONGODB_URI" --db=akesevai --readPreference=secondaryPreferred --gzip --out="$backupDir\dump"

# Restrict folder ACLs to current user, SYSTEM, and Administrators only
icacls "$backupDir" /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Administrators:(OI)(CI)F"
```

### Gate 3 — Verified Production Index Audit & Legacy Conflict Remediation (COMPLETED & VERIFIED — DO NOT RERUN)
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

#### Audited Automated Migration & Rollback CLI (`OPTION 2`: 2 Conflicts + 5 Explicit Non-Unique Indexes)
Implemented in `server/db/productionIndexMigration.js` and `server/db/runProductionIndexMigration.mjs` (all 7 index specs verified 100% against Mongoose `OtpSession`, `Token`, and `Notification` schemas by automated Test 10 in `server/ingestion/finalReleaseQa.test.mjs`, and proven live + rolled back on restored MongoDB `8.0.40` scratch clone):

- **The 5 Explicit Non-Unique Indexes (created alongside the 2 conflict remediations so Production stays `autoIndex: false`):**
  1. `akesevai.notifications`: `{ examLifecycleStatus: 1 }` (`examLifecycleStatus_1`)
  2. `akesevai.notifications`: `{ resultPending: 1 }` (`resultPending_1`)
  3. `akesevai.notifications`: `{ lifecycleStatus: 1 }` (`lifecycleStatus_1`)
  4. `akesevai.notifications`: `{ isArchived: 1 }` (`isArchived_1`)
  5. `akesevai.otpsessions`: `{ verifiedTokenHash: 1 }` (`verifiedTokenHash_1`)

```powershell
# 1. Pre-migration dry-run check against Production (ZERO writes; verifies 0 duplicates & exact plan):
$env:MONGODB_URI = $env:PROD_MONGODB_URI
**Backup integrity enforcement:** for Production `--execute` and `--rollback`, the CLI now requires both `--backup-file` and `--backup-verified-sha256`. It reads the specified non-empty archive, computes SHA-256 itself, and uses a constant-time comparison; missing files, unreadable files, or mismatches exit before opening the MongoDB connection. The encrypted off-machine copy remains a separate required gate.

node server/db/runProductionIndexMigration.mjs --expected-db=akesevai --dry-run

# 2. Live execution (ONLY AFTER encrypted off-machine backup + fresh cutover mongodump SHA-256 verified):
node server/db/runProductionIndexMigration.mjs --expected-db=akesevai --execute --backup-file="D:\\AK_ESEVAI_BACKUPS\\<FRESH_ARCHIVE>.archive.gz" --backup-verified-sha256="<FRESH_CUTOVER_ARCHIVE_SHA256>"

# 3. Reversible rollback (reverts phone_1 & utr_1 to non-unique and drops the 5 new non-unique indexes):
node server/db/runProductionIndexMigration.mjs --expected-db=akesevai --rollback --execute --backup-file="D:\\AK_ESEVAI_BACKUPS\\<FRESH_ARCHIVE>.archive.gz" --backup-verified-sha256="<FRESH_CUTOVER_ARCHIVE_SHA256>"
```

#### Startup `autoIndex` Protection (Hardened in `server.js` — OPTION 2 Fail-Closed in Production)
- **Index Drops / Mutations:** **NONE.** Zero calls to `syncIndexes()`, `dropIndex()`, `reIndex()`, `collMod()`, or imperative `createIndex()` exist anywhere in `server.js`, `server/**`, or `api/**`.
- **Production Startup `autoIndex` Guard (`resolveMongooseAutoIndex()` in `server.js`):**
  - Production startup passes **`autoIndex: false`** to `mongoose.connect(...)` by default whenever `APP_ENV=production`, Render identity indicates Production (`akesevai.onrender.com`), or environment metadata is ambiguous/misconfigured — **guaranteeing application startup CANNOT unexpectedly create, drop, or modify ANY Production index before or after the planned migration** unless explicitly opted in via `MONGOOSE_AUTO_INDEX=true`.
  - Staging (`APP_ENV=staging`, even with `NODE_ENV=production`), Development, and Test retain default `autoIndex: true` unless explicitly disabled via `MONGOOSE_AUTO_INDEX=false`.
  - `/api/health` exposes `database.autoIndexEnabled` (`false` in Production by default; `true` in Staging) and startup logs emit `📑 [MongoDB AutoIndex Policy]: autoIndex=false (env=production)`.
  - Verified by automated unit tests Test 9 & Test 10 in `server/ingestion/finalReleaseQa.test.mjs` (`176 / 176` passing per latest owner-reported local verification).
- **Other Startup Hooks Verified Safe / Fail-Closed:**
  - `initializeAdminAuth()` (`server.js:2286`): Read-only when `adminauths` already exists (`1` doc present in Production).
  - `isMasterFeedAutoSyncDisabled()` (`server.js:1868`): **Fail-closed (disabled)** unless `ENABLE_MASTER_FEED_AUTO_SYNC=true`.
  - `isInProcessSchedulerEnabled()` (`server.js:1876`): **Fail-closed (disabled)** unless `ENABLE_IN_PROCESS_SCHEDULER=true`.
  - `ENABLE_EXPIRED_EXAM_PURGE` (`server.js:1951`): **Fail-closed (dry-run)** unless `ENABLE_EXPIRED_EXAM_PURGE=true`.
  - `recoverStaleIngestionJobs()` (`server.js:6445`): Only resets stale `status: 'running'` jobs whose lease expired (can also be skipped via `DISABLE_STARTUP_JOB_RECOVERY=true`).

### Gate 4 — Verified Production Environment & Deployment Configuration Audit (Read-Only Dashboard Audit Completed; Health Check Still Pending)
Read-only audit of Render Production (**`akesevai`**, `srv-da7d3tid0e5s73e6qsvg`, `https://akesevai.onrender.com`, Free plan, Oregon, Branch `main`) and Vercel Production (**`akesevai-w9pv`**, Hobby plan, Node `24.x`, Branch `main`, Domains `www.akesevai.com`, `akesevai.com` 308→www, `akesevai-w9pv.vercel.app`) verified:
- **CRITICAL — Render & Vercel Auto-Deploy on `main`:** Render Production has **`Auto-Deploy = On Commit`** on `main` and Vercel Production tracks `main`. Merging to `main` will immediately trigger BOTH Production deployments. The Production index migration is already complete; do not repeat it.
- **Render Production Environment Variables — configured and read back (no deployment triggered):** `ALLOWED_ORIGINS=https://www.akesevai.com,https://akesevai.com`, `APP_ENV=production`, `AUTO_PUBLISH_ENABLED=false`, `AUTO_PUBLISH_RESULTS=false`, `ENABLE_IN_PROCESS_SCHEDULER=false`, `ENABLE_PROD_CLEANUP_SCHEDULER=false`, `ENABLE_EXPIRED_EXAM_PURGE=false`, `ALLOW_TEST_OTP=false`. Existing variables were preserved; `MONGOOSE_AUTO_INDEX` remains unset and safely defaults to `false` in Production.
- **Remaining Render configuration blocker:** Health Check Path is still empty. Set it to `/api/health` in the Render service Dashboard. The `/api/health` route exists in the current PR source, but no successful live GET or Render health-check probe has yet been verified.
- **Vercel Production (`akesevai-w9pv`) Verified Clean:**
  - `vercel.json` overrides Build Command (`npm run build && node api/_prepare.mjs`), Output Directory (`dist`), security headers, SSR (`api/ssr-seo.js`), and `/api/*` rewrites for `www.akesevai.com` and `akesevai.com` → `https://akesevai.onrender.com/api/*`.
  - `VITE_API_URL` and `VITE_APP_ENV` are scoped strictly to `Preview` (absent in Production): on `www.akesevai.com` / `akesevai.com`, `mongoService.js` cleanly resolves to same-origin `/api` proxied via `vercel.json` (zero CORS issues), while `.vercel.app` aliases remain isolated.
| Variable | Render Staging | Render Production | Notes |
|---|---|---|---|
| `NODE_ENV` | `production` | `production` (Present) | Standard Express runtime |
| `APP_ENV` | `staging` | `production` (configured/read back) | Verified by `databaseIsolation.js` |
| `MONGODB_URI` | Staging URI (`.../akesevai_staging`) | Prod URI (`.../akesevai`, Present) | Fail-closed isolation check on boot |
| `ALLOWED_ORIGINS` | Staging Vercel Preview URL | `https://www.akesevai.com,https://akesevai.com` (configured/read back) | Enables strict HTTP `403` CORS enforcement |
| `CUSTOMER_AUTH_SECRET` | Strong 32+ byte secret | Present (Masked) | Required in prod |
| `DOCUMENT_ENCRYPTION_SECRET` | Strong 32+ byte secret | Present (Masked) | AES-256-GCM vault key |
| `MONGOOSE_AUTO_INDEX` | *(unset → `true`)* | *(unset → `false`, fail-closed)* | Prevents unexpected Production index builds on boot |
| `AUTO_PUBLISH_ENABLED` | `false` | Present *(confirm `false`)* | Keep manual Admin approval gate |
| `AUTO_PUBLISH_RESULTS` | `false` | Present *(confirm `false`)* | Keep manual Admin result verification |
| `ENABLE_IN_PROCESS_SCHEDULER` | `false` | Present *(confirm `false`)* | Opt-in only |
| `ENABLE_PROD_CLEANUP_SCHEDULER` | `false` | Present *(confirm `false`)* | Opt-in only |
| `ENABLE_EXPIRED_EXAM_PURGE` | `false` | Present *(confirm `false`)* | Fail-closed dry-run by default |
| `ALLOW_TEST_OTP` | *(unset)* | Present *(recommend remove / `false`)* | Code-hardblocked in Production regardless |
| `ONLINE_PAYMENT_ENABLED` | *(code-locked `false`)* | *(code-locked `false`)* | Option A: remains disabled until separate verified gateway approval |

---

## 3. Controlled Deployment Procedure

### Stage A — Staging Release & Verification (COMPLETED & VERIFIED)
- Render Staging (`akesevai-staging-api`, `srv-dbrbv3gae00c73f7elog`): Live on `dep-dcki7340916s73e0rbtg` (`c6767cb`, Auto-Deploy OFF, `akesevai_staging` isolated, **0 `[MongoDB Index Error]` lines**, 18/18 API/security probes verified).
- Vercel Preview (`akesevai-w9pv`): Live on `dpl_4YDPRRs2L142f8DYqVsru8CrKhHP` (`fbaa292`, Branch Alias `https://akesevai-w9pv-git-integration-s-2940d8-akesevaipalanis-projects.vercel.app/`, 0 app JS errors, 0 Production API calls, Tamil `+79.53px` & English `+215.8px` desktop header headroom at `1280×800`, 0 horizontal overflow at `375×812`).

### Stage B — Controlled Production Release (Standing Owner Authorization; All Gates Required)
1. Gate 1: local test/build evidence is owner-reported (176/176 tests); the current PR-head Notification Lifecycle Tests push run #44 and PR run #45 both completed successfully. Vercel and Netlify deploy-preview status checks are also Success.
2. Gate 2: the fresh cutover archive and encrypted off-machine copy are recorded above as owner-reported PASS. The archive SHA-256 was checked by the migration CLI immediately before execution.
3. Gate 3: Production index migration is already complete per owner report: 7/7 target indexes READY; schema parity 42/42 across 15 collections; reported document counts unchanged at 384 total; protected indexes unchanged; follow-up dry-run idempotent. Do NOT rerun migration or rollback during normal release.
4. Gate 4: Render environment variables are configured and read back. **Health Check Path `/api/health` remains the outstanding manual Dashboard setting**; successful live health GET and post-deployment read-only smoke tests are still required.
5. Review current PR head, full diff, current CI/status checks, and rollback readiness immediately before promotion. PR #8 must remain Draft/unmerged while Health Check and live verification are incomplete.
6. After all blockers are closed, promote `integration/staging-reconciliation` → `main` under the owner's standing authorization. Merge triggers Render and Vercel Production auto-deploy; do not separately trigger a duplicate deployment.
7. Immediately run read-only smoke checks against Production (`https://akesevai.onrender.com/api/health`, `/api/settings/live-queue`, `/api/notifications`, `https://www.akesevai.com/sitemap.xml`, desktop/mobile UI verification).
8. Inspect Render startup logs for:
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
**CRITICAL RULE:** Always test-restore into a scratch/recovery database (e.g. `akesevai_recovery_test`) FIRST and verify document counts against the specific backup's manifest before ever touching Production `akesevai`. The historical archive described above contains 385 documents; the later index-migration report recorded 384 documents at its checkpoint. Do not assume those counts are interchangeable. Stop/pause Production Render traffic during any Production restore to avoid split-brain writes.

#### Method A — Official `mongorestore 100.20.1` (Validated Flags Against Installed Binary)
All flags (`--uri`, `--gzip`, `--archive`, `--dir`, `--nsFrom`, `--nsTo`, `--nsInclude`, `--drop`, `--dryRun`) were validated directly against `C:\Program Files\MongoDB\Tools\100\bin\mongorestore.exe` (`100.20.1`):
```powershell
$toolsBin  = "C:\Program Files\MongoDB\Tools\100\bin"
$backupDir = "D:\AK_ESEVAI_BACKUPS\prod_akesevai_mongodump_20261223_081302Z"
$archive   = "$backupDir\akesevai_prod_20261223_081302Z.archive.gz"

# Step 1: Re-verify archive & manifest SHA-256 checksums BEFORE restore
(Get-FileHash $archive -Algorithm SHA256).Hash.ToLower()
# Expected: f9e81556159ea7c5d60f23682a4465f49d4797dc03afe5fa00138604d796a7dd
(Get-FileHash "$backupDir\backup_manifest.json" -Algorithm SHA256).Hash.ToLower()
# Expected: 9ae08c00344d87ac127658b0fc2ed6c879f92dcd5d173fb8e6418ea4dbc7a534

# Step 2: Dry-run restore validation into an isolated recovery DB FIRST (zero Production impact)
& "$toolsBin\mongorestore.exe" --uri="$env:RECOVERY_MONGODB_URI" --gzip --archive="$archive" --nsFrom="akesevai.*" --nsTo="akesevai_recovery_test.*" --dryRun

# Step 3: Real test-restore into isolated scratch DB and verify 15 collections / 385 docs (historical archive manifest)
& "$toolsBin\mongorestore.exe" --uri="$env:RECOVERY_MONGODB_URI" --gzip --archive="$archive" --nsFrom="akesevai.*" --nsTo="akesevai_recovery_test.*" --drop

# Step 4 (ONLY IF Production restore is explicitly approved during a maintenance window with Render paused):
# Take a pre-restore safety dump of current Production first, then restore akesevai:
& "$toolsBin\mongorestore.exe" --uri="$env:PROD_MONGODB_URI" --gzip --archive="$archive" --nsInclude="akesevai.*" --drop
# (Or restore from the per-collection directory using: --dir="$backupDir\dump\akesevai" instead of --archive="$archive")
```

#### Method B — Node.js BSON Restore Fallback (When MongoDB Database Tools Are Not Installed)
Because the verified backup uses standard gzipped concatenated BSON streams (`<collection>.bson.gz`) plus `<collection>.metadata.json.gz`, it can also be restored losslessly using the project's bundled `mongodb` driver (`mongodb@6.20.0` `BSON.deserialize`):
1. Read `backup_manifest.json` and verify every `.bson.gz` and `.metadata.json.gz` SHA-256 hash matches the manifest before connecting.
2. For each of the 15 collections in a target recovery DB (never run against live Production without pausing Render and taking a pre-restore dump):
   - Gunzip `<collection>.bson.gz`, iterate BSON frames via `BSON.deserialize(buf.subarray(offset, offset + size))`, and `insertMany(docs, { ordered: true })` (skip when `docs.length === 0`, e.g. `otpsessions`).
   - Gunzip `<collection>.metadata.json.gz` and recreate every non-`_id_` index with its recorded `key` and exact options (`unique`, `expireAfterSeconds`, `partialFilterExpression`, `sparse`).
3. Verify restored collection counts match the manifest (`15` collections, `385` total documents) and all index counts match before re-enabling traffic.
