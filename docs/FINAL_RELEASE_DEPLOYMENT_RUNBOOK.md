# AK E-Sevai 2 Web Portal — Final Release Deployment, Backup & Rollback Runbook

**Scope:** Controlled promotion of `integration/staging-reconciliation` to Staging and (after explicit owner authorization) to Production (`main`).  
**Last Updated:** 2026-12-21  
**Mandatory Policy:** Do **NOT** deploy to Production or merge to `main` without completing every pre-flight gate below and receiving explicit final release authorization.

---

## 1. Environment Topology & Strict Isolation

| Environment | Frontend Host | Backend Host | MongoDB Database | Git Branch | Auto-Deploy |
|---|---|---|---|---|---|
| **Staging** | Vercel Preview (`akesevai-w9pv-git-integration-s-...vercel.app`) | `https://akesevai-staging-api-jqp2.onrender.com` | `akesevai_staging` | `integration/staging-reconciliation` | OFF (manual deploy) |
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
All **166 / 166** tests must pass with exit code `0`.

### Gate 2 — Verified MongoDB Atlas Backup (MANDATORY Before Any Production Change)
Before running any index check/migration or Production deploy:
1. Open MongoDB Atlas → **Production Project / Cluster** (`akesevai` database).
2. Confirm automated snapshot or trigger an **On-Demand Backup Snapshot** (or run read-only `mongodump --db=akesevai --archive=akesevai_pre_release_YYYYMMDD.gz --gzip` to secure local encrypted storage).
3. Record the Snapshot ID / backup timestamp and verify non-zero collection sizes (`customers`, `applications`, `documents`, `tokens`, `notifications`, `advertisements`, `centersettings`, `adminauths`).
4. **Never** delete or drop customer, application, document, token, or payment collections.

### Gate 3 — Production `akesevai.otpsessions.phone_1` Index Prerequisite (MANDATORY)
`server.js` defines `otpSchema.phone` with `{ unique: true, index: true }`. While Staging (`akesevai_staging`) already has `{ phone: 1 }, unique: true` verified (STEP 2.174D), **Production (`akesevai`) must be inspected read-only first**:
1. In Atlas Data Explorer (`akesevai` → `otpsessions` → **Indexes** & **Documents**):
   - Check `countDocuments()` and verify zero duplicate `phone` values exist.
   - Inspect `phone_1`: confirm whether `unique: true` is already set.
   - Inspect `expiresAt_1`: confirm TTL `expireAfterSeconds: 0`.
2. If `phone_1` is currently non-unique:
   - Wait until `otpsessions` has 0 duplicate active records (expired records auto-purge via TTL `expireAfterSeconds: 0`; never manually wipe active user data without approval).
   - Drop ONLY non-unique `phone_1` and immediately recreate `{ phone: 1 }` with `unique: true`, name `phone_1` (TTL/Partial/Sparse/Wildcard unchecked).
   - Verify all 3 indexes are READY: `_id_` (UNIQUE), `expiresAt_1` (TTL `expireAfterSeconds: 0`), `phone_1` (UNIQUE).
3. Note: Startup `.on('index', ...)` listeners in `server.js` will loudly log any `IndexOptionsConflict` (85) or `DuplicateKey` (11000) if this prerequisite is skipped.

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
| `ONLINE_PAYMENT_ENABLED` | *(code-locked `false`)* | *(code-locked `false`)* | Option A: remains disabled until separate verified gateway approval |

On **Vercel**:
- **Preview (Staging):** `VITE_API_URL=https://akesevai-staging-api-jqp2.onrender.com`, `VITE_APP_ENV=staging`
- **Production:** `VITE_API_URL=https://akesevai.onrender.com` (or relative `/api` rewrite to `https://akesevai.onrender.com`), `VITE_APP_ENV=production`

---

## 3. Controlled Deployment Procedure

### Stage A — Staging Release & Verification (First)
1. Push `integration/staging-reconciliation` to `origin` (fast-forward only, never force-push).
2. Trigger manual deploy on Render service **`akesevai-staging-api-jqp2`** (Auto-Deploy remains OFF).
3. Verify Vercel Preview builds commit SHA cleanly via `npm run build && node api/_prepare.mjs`.
4. Run Staging post-deploy smoke checks:
   - `GET https://akesevai-staging-api-jqp2.onrender.com/api/health` → confirm `status: "ok"`, expected commit SHA, `database.name: "akesevai_staging"`, `database.isIsolated: true`.
   - `GET /api/settings/live-queue` → confirm `paymentEnabled: false`, zero real UPI ID or merchant phone.
   - `GET /api/notifications` → confirm only published active/upcoming opportunities return, zero `pending_review` leakage, `?category[$ne]=tnpsc` safely ignored.
   - `POST /api/otp/send` (when SMS unconfigured) → confirm HTTP `503 SMS_GATEWAY_NOT_CONFIGURED`.
   - `POST /api/tokens/webhook/payment-success` → confirm HTTP `503 PAYMENT_WEBHOOK_DISABLED`.
   - `GET /api/tokens/check-utr/TEST123` (unauthenticated) → confirm HTTP `401 UNAUTHORIZED`.
   - Verify disallowed `Origin: https://evil.example.com` returns HTTP `403 CORS_ORIGIN_NOT_ALLOWED`.
   - Verify frontend pages (`/`, `/notifications`, `/services`, `/photo-tools`, `/status-track`, `/sitemap.xml`) on desktop & mobile viewports with 0 console errors.

### Stage B — Production Release (ONLY After Explicit Owner Authorization)
1. Confirm Gates 1, 2, 3, 4 and Stage A are all **PASS**.
2. Obtain explicit owner sign-off to promote `integration/staging-reconciliation` → `main`.
3. Create an audited Pull Request or fast-forward/merge commit into `main` after reviewing the full diff (`git diff origin/main...integration/staging-reconciliation`).
4. Deploy Render Production (`akesevai.onrender.com`) and Vercel Production (`www.akesevai.com`).
5. Immediately run the same read-only smoke checks against Production (`https://akesevai.onrender.com/api/health`, `/api/settings/live-queue`, `/api/notifications`, `https://www.akesevai.com/sitemap.xml`, SSR meta tags on `/notifications` & `/services`).
6. Inspect Render startup logs for:
   - `[Database Isolation Verified]: Target Database = akesevai`
   - Zero `[MongoDB Index Error]` lines.
   - Zero `Unhandled Server Error` spikes.

---

## 4. Rollback Procedure

If any critical regression, health failure, auth issue, or unexpected 5xx spike occurs post-deploy:

### 1. Immediate Service Rollback (< 2 minutes)
- **Render Backend:** Render Dashboard → Service → **Events / Deploys** → select last known-good commit (`66ee774` for Production or `9474bc1` for Staging) → click **Rollback to this deploy**.
- **Vercel Frontend:** Vercel Dashboard → Project → **Deployments** → open previous Production deployment → click **Instant Rollback**.

### 2. Git Branch Rollback (Non-Destructive)
Never force-push `main`. Create a clean revert commit instead:
```bash
git checkout main
git revert --no-edit <release_merge_or_commit_sha>
git push origin main
```

### 3. Database & Index Rollback Notes
- Application code changes in this release are **backward-compatible** with existing MongoDB documents (new fields `revokedSessionTokens` and `passwordChangedAt` on `customers` default cleanly to `[]` and `null`, and are safely ignored by older server versions).
- **Index Caveat:** Dropping a unique `phone_1` index on `otpsessions` is NOT required when rolling back application code, because older `server.js` queries by `{ phone: cleanPhone }` work cleanly with a unique `phone_1` index.
- If data corruption ever occurred from an external operational mistake, restore from the Gate 2 Atlas backup snapshot into a staging/recovery cluster first, verify integrity, then promote carefully.
