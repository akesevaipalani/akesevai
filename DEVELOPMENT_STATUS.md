# AK E-Sevai 2 Web Portal — Development & Final Release Status

- **Last Updated:** 2026-12-23
- **Target Integration Worktree:** `D:/AkeSevai-integration-staging`
- **Integration Branch:** `integration/staging-reconciliation`
- **Deployed & Verified Staging Commits:** Backend `c6767cb` (`dep-dcki7340916s73e0rbtg`) • Frontend `fbaa292` (`dpl_4YDPRRs2L142f8DYqVsru8CrKhHP`)
- **Production Branch (`origin/main`):** Untouched (`66ee774179e390c7689d816d1eced74421281a1c`)
- **Release Readiness Status:** **PRE-FLIGHT COMPLETE — AWAITING EXPLICIT OWNER AUTHORIZATION** (Full 15-collection Production backup verified on disk; desktop header fix verified live in `fbaa292`; Production index remediation & `main` merge/deploy gated on explicit approval)

---

## 1. Completed Milestones & Progress Log

### Phase A — Staging Functional QA & Critical Security Hardening (STEP 2.163 – STEP 2.185A)
- **FAIL-1 (OTP Delivery Integrity):** Eliminated false-success HTTP 200 responses when SMS gateway is unconfigured or dispatch fails; returns fail-closed HTTP 503 (`SMS_GATEWAY_NOT_CONFIGURED`) / 502 (`SMS_DISPATCH_FAILED`) without persisting cooldown or OTP records.
- **FAIL-2 & Option A (Payment Safety):** Disabled online customer UPI/QR/UTR payment initiation consistently across both Staging and Production (`ONLINE_PAYMENT_ENABLED = false`, `providerAdapter = null`, webhook returns HTTP 503). Stripped real merchant UPI ID and mobile number from `/api/settings/live-queue` and built frontend bundles.
- **FAIL-3 (API Auth & OTP Token Security):** Hardened `POST /api/applications`, `POST /api/customers` (blocked customer self-minted `lastToken` and forged `applications[]` stage/status/remarks), and `verifiedToken` validation (timing-safe comparison, atomic `$inc` attempts, phone + purpose binding, single-use consumption, phone-scoped concurrency lock, `E11000` recovery, active `verifiedTokenHash` protection).
- **Staging MongoDB Unique Index Remediation (STEP 2.174D):** Verified and recreated `akesevai_staging.otpsessions.phone_1` as `{ phone: 1 }, unique: true` alongside `expiresAt_1` (`expireAfterSeconds: 0`).
- **Staging Verification (STEP 2.184A & 2.185A):** Verified Render Staging API (`akesevai-staging-api-jqp2.onrender.com`) and Vercel Preview deployment configuration on `9474bc1`.

### Phase B — Autonomous Final Release Audit & Remediation (Current Pass)

#### 1. Notification Accuracy, Date Logic & Scraper Filtering
- **`src/utils/notificationDateHelper.js`**:
  - Added canonical `APPLICATION_UPCOMING` lifecycle status (`#b45309` / `#fffbeb` / `#fde68a`) with bilingual Tamil & English labels (`filterUpcomingApp`, `cardPublishedPrefix`, `cardOpeningPrefix`).
  - Fixed upcoming applications (`openingDate > today`) so they remain visible in active public opportunities (`isNotificationActive === true`, `isActivePublicOpportunity === true`, `isUpcomingApplication === true`) instead of being hidden or misclassified as `EXPIRED`.
  - Guarded `APPLICATION_OPEN` against completed-exam anomalies (`!examStatus?.isCompleted`) so completed or expired notices never display as Open.
  - Added `statusFilter === 'upcoming_applications'` support in `filterNotificationsForView()` and preserved `sourcePublishedAt` fallback for `formattedNotificationDate`.
- **`server/ingestion/trustScoringEngine.js`**:
  - Exported shared `isNonRecruitmentNotice(rawTitle)` and expanded non-recruitment exclusions to reject tenders, e-tenders, quotations, auctions, scrap sales/disposal, RFP/RFQ/NIT, procurement/supply notices, transfer/posting orders, seniority/promotion panels, holiday lists, RTI disclosures, electoral rolls, gram sabha/grievance day notices, land acquisition, Section 144 prohibitory orders, traffic/weather alerts, tax notices, civic camps, and obituaries — while protecting genuine recruitments, exams, admissions, hall tickets, answer keys, results, and corrigenda.
  - Wired `isNonRecruitmentNotice()` into `evaluateContentHygiene()`.
- **All 6 Official Scrapers (`districtRecruitmentScraper.js`, `tnStateScraper.js`, `centralGovtScraper.js`, `bankingScraper.js`, `defenceTeachingScraper.js`, `insurancePsuScraper.js`)**:
  - Wired `isNonRecruitmentNotice()` across all state, central, banking, defence, teaching, PSU, and 38-district scrapers.
  - Fixed `extractS3waasTableNotifications` leading numeric `Sl.No` column mis-extraction (no longer picks `"1"` as post title).
  - Added `validateDistrictDatePair()` across S3WaaS, eCourts, and Municipal Corporation extractors to validate `openingDate` and quarantine reversed `closingDate < openingDate` (`CLOSING_BEFORE_OPENING_DATE`) and invalid opening dates (`INVALID_OPENING_DATE`).
  - Upgraded `extractMunicipalCorpNotifications` to use `extractInlineDateFields()` for labeled and month-name dates (`05 Dec 2026`, `Last Date: 30 Dec 2026`) without duplicating a single date into both `openingDate` and `closingDate`.
- **`server/ingestion/ingestionRoutes.js`**:
  - Strictly coerced `req.query` parameters (`category`, `status`, `search`, `ingestionStatus`, `includePending`, `includeExpired`, `adminView`) to plain strings to block NoSQL operator injection (e.g., `?category[$ne]=...`).
  - Added API filtering for `?status=upcoming_applications` / `APPLICATION_UPCOMING` while preserving fail-closed `pending_review` / `quarantined` / `rejected` / `archived` / `cancelled` public isolation.
  - Sanitized HTTP 500 error responses on lifecycle-audit and sync routes.

#### 2. Backend Security, Session Revocation & Reliability (`server.js`)
- **Customer Session Revocation:** Added `revokedSessionTokens` and `passwordChangedAt` to `customerSchema`, bounded in-memory revocation sets, and DB-backed checks in `resolveAuthContextAsync()`. `POST /api/customer/logout` immediately revokes tokens in memory and MongoDB; `setCustomerPassword` immediately invalidates all prior customer tokens while issuing a fresh post-rotation token.
- **Auth Rate Limiting:** Added `customerAuthLimiter` (20 req / 5 min) to `/api/customer/login`, `/api/customer/register`, `/api/customer/set-password`, `/api/customer/session`; added `publicTrackerLimiter` to `GET /api/applications/:id` and `GET /api/tokens/check-utr/:utr` (now also authenticated).
- **DB-Backed Admin Session Consistency:** Upgraded remaining sync `resolveAuthContext()` routes across customers, applications, mobile tracking, tokens, deleted-customers, admin verify/change-password, and advertisements to `await resolveAuthContextAsync()`.
- **Constant-Time Secret Check:** Replaced direct string comparison for `ADMIN_MASTER_TOKEN` with SHA-256 + `crypto.timingSafeEqual`.
- **Advertisement & Token Hardening:** Gated `GET /api/advertisements?all=true` behind `auth.isAdmin`; hardened `isSafeUrl` and added `isSafeAdImageUrl` (blocking `data:text/html`, `data:image/svg+xml`, `javascript:`, `file:`, protocol-relative `//`); allowlisted `POST /api/advertisements` fields and stripped reserved/`$`/dotted keys from `POST /api/tokens`.
- **Error, CORS & Log Hygiene:** Disallowed CORS origins return clean HTTP `403 CORS_ORIGIN_NOT_ALLOWED` (instead of HTTP `500`); malformed JSON returns clean HTTP `400 INVALID_REQUEST_PAYLOAD`; raw `err.message` removed from HTTP 500 JSON responses; all outbound SMS log lines mask phone numbers via `maskPhoneForLog()`; attached `.on('index', ...)` listeners on `OtpSession`, `Notification`, `Customer`, and `Token` for startup index error visibility.

#### 3. Frontend UX, Bilingual Quality, Accessibility, SEO & Performance
- **`src/config/translations.js`:** Translated remaining Tamil-in-English strings (`topAnnouncementText`, `aadhaarMarqueeText`, `adTitle`, `searchPlaceholder`) cleanly into English while preserving natural Tamil copy in `ta`.
- **`src/components/NotificationCard.jsx`:** Added Publication Date (`formattedNotificationDate`) and Application Opening Date (`formattedOpeningDate`) tiles alongside Closing Date, Admit Card Date, Exam Date, and Result Status.
- **`src/components/NotificationTables.jsx`:** Added Upcoming Applications count & filter pill (`lifecycle-view-upcoming-applications`), fixed mobile card grid overflow (`minmax(min(100%, 320px), 1fr)`), and displayed publication dates sourced from `sourcePublishedAt` as well as `notificationDate`.
- **`src/App.jsx` & `src/styles/index.css`:** Added accessible skip-to-content link (`#main-content`), `document.documentElement.lang` synchronization, `aria-label` on `<nav>`, `aria-expanded` + `aria-controls` on mobile hamburger toggle, `Escape` key handler for mobile drawer, `:focus-visible` keyboard focus styles, and `rel="noopener noreferrer"` on external footer social links.
- **`vite.config.js`:** Added code-splitting groups (`data-seo-catalog`, `utils-notifications`, `utils-data-sync`), shrinking the primary `dist/assets/index-*.js` entry bundle by **60.1%** (from `1,030.17 kB` down to `411.19 kB` / `95.04 kB` gzip).
- **SEO & Sitemap Verification:** Verified exact **78 / 78** canonical URL parity between `public/sitemap.xml`, `PAGE_SEO_MAP`, and `PHOTO_TOOLS_CATALOG`, and verified Vercel SSR template generation via `node api/_prepare.mjs`.

---

## 2. Automated Verification Results (All Executed Locally)

| Check | Command | Result |
|---|---|---|
| Backend Syntax Check | `node --check server.js` | **PASS** (Exit 0) |
| Non-Isolated Test Suites (14 files) | `node --test <14 suites>` | **PASS** — **145 / 145** passed (0 failed, 0 skipped) |
| Isolated Ingestion Suite | `node --test --test-isolation=none server/ingestion/autoNotificationUpdate.test.mjs` | **PASS** — **30 / 30** passed (0 failed, 0 skipped) |
| **Total Automated Tests** | **15 test files** | **PASS** — **175 / 175 passed (100%)** |
| Production Frontend Build | `npm run build` | **PASS** (`dist/assets/index-*.js` = `411.19 kB` prod build) |
| Vercel SSR Template Prep | `node api/_prepare.mjs` | **PASS** (`api/_template/index.html` + `templateFallback.js` generated) |
| Sitemap & SEO Parity | `public/sitemap.xml` vs `seoRoutesConfig.js` | **PASS** (**78 / 78** canonical URLs, 0 missing, 0 extra) |
| Secret & Payment String Scan | Regex scan across `src/`, `server/`, `api/`, `server.js`, `dist/` | **PASS** (0 UPI deep links, 0 real merchant UPI/phones, 0 hardcoded secrets) |
| Git Whitespace / Diff Check | `git diff --check` | **PASS** (Exit 0) |

### Phase C — Live Staging Deployment, Remediation & Smoke QA (`c6767cb`)
- **Render Staging (`akesevai-staging-api` / `srv-dbrbv3gae00c73f7elog`):**
  - Initial deploy `dep-dcke37gm7kps73d0g9n0` (`1c2c467`) surfaced two live runtime bugs via our new index error listener and smoke suite:
    1. `Token.utr_1` MongoDB `code=67` (`cannot mix "partialFilterExpression" and "sparse" options`, plus unsupported `$ne` inside partial indexes). Fixed in `c6767cb` using `{ unique: true, partialFilterExpression: { utr: { $gt: '' }, paymentStatus: { $in: ['PENDING_VERIFICATION', 'VERIFIED'] } } }`.
    2. `matchesAllowedCorsOrigin` off-by-one wildcard protocol bug (`e31ece9`) and missing project-scoped suffix matching. Fixed in `c6767cb` with unit tests (`finalReleaseQa.test.mjs` Test 8).
  - Re-deploy `dep-dcki7340916s73e0rbtg` (`c6767cb`, Auto-Deploy confirmed **OFF**, duration `46.5s`): **Live**, `[Database Isolation Verified]: Target Database = akesevai_staging`, **0 `[MongoDB Index Error]` lines**.
- **Vercel Preview (`akesevai-w9pv`):**
  - Deployment `dpl_3ZnkhcQ2NC34ezqqedb2wcYaAxWR` (`c6767cb`): **Ready** (`9s`), Branch Alias `https://akesevai-w9pv-git-integration-s-2940d8-akesevaipalanis-projects.vercel.app/`.
- **Live Staging Smoke QA Results (`c6767cb`):**
  - **API Probes (18 checks):** `/api/health` (`200`, `commitSha: "c6767cb"`, `akesevai_staging` isolated), Branch Preview CORS (`200`), Disallowed Origin CORS (`403`), `/api/settings/live-queue` (`200`, Option A `paymentEnabled: false`, 0 UPI leakage), `/api/notifications` + NoSQL operator probe + `upcoming_applications` (`200`, 0 non-published leak), `pending_approval` (`403`), `/api/otp/send` & `/resend` (`503 SMS_GATEWAY_NOT_CONFIGURED`), `/api/tokens/webhook/payment-success` & `/request` (`503`), `/api/tokens/check-utr` (`401`), anon `POST /api/applications` (`401`), anon `POST /api/advertisements` (`403`), malformed JSON (`400`).
  - **Frontend Desktop (1280×800) & Mobile (375×812) QA:** Home, EN↔TA language toggle, `/services` (98 services, clean English banners), `/notifications` (12 categories + 9 status pills incl. `Upcoming Applications`, 0 horizontal overflow at 375px), `/token-generator` (Staging warning + disabled submit, 0 UPI/QR), `/customer` & `/admin` (validation + 401 on invalid password), `/photo-tools` (32 tools), `/status-track`, `/sitemap.xml` (78 URLs), mobile drawer `aria-expanded` + `Escape` close — **ALL PASS**, 0 app JS errors, 0 Production API calls.
  - *Optional Render Staging env improvement (not changed without approval):* Adding `ALLOWED_ORIGIN_SUFFIXES=-akesevaipalanis-projects.vercel.app` on Render Staging will also permit commit-specific Vercel Preview URLs alongside the already-working Branch Alias URL.

---

## 3. Active Safety Flags & Invariants Preserved

- `ONLINE_PAYMENT_ENABLED = false` (Option A enforced in Production and Staging; webhook fails closed with HTTP `503`).
- `AUTO_PUBLISH_ENABLED = false` and `AUTO_PUBLISH_RESULTS = false` (all scraped records & corrigenda require Admin review).
- `ENABLE_IN_PROCESS_SCHEDULER` remains disabled by default (opt-in only).
- Strict official-domain allowlist (`officialDomainPolicy.js`) and SSRF-safe fetch protections (`fetchHelper.js`) preserved across all 20 national/state sources and 38 TN districts.
- Database-environment isolation (`databaseIsolation.js`) strictly isolates `akesevai` (Production) from `akesevai_staging` (Staging).

---

## 4. Production Pre-Flight Audit & Verified Backup (2026-12-23 — ZERO Production Mutations)

Read-only inspection and read-only backup of Production MongoDB Atlas (`Project 0` → `Cluster0`, **M0 Free Tier**, MongoDB `8.0.40`, AWS Mumbai `ap-south-1`, `akesevai` DB: 15 collections, `4.93 MB` data / `6.82 MB` storage, **ZERO writes/mutations**) completed all pre-flight checks:

1. **Verified Official `mongodump 100.20.1` Full 15-Collection Production Backup (COMPLETED):**
   - Installed official `MongoDB.DatabaseTools 100.20.1` (`mongodump`, `mongorestore`, `bsondump`) and executed strictly read-only (`--readPreference=secondaryPreferred`) into `D:\AK_ESEVAI_BACKUPS\prod_akesevai_mongodump_20261223_081302Z` (NTFS ACLs locked down via `icacls` to `admin`, `SYSTEM`, `Administrators` only; outside all Git repos).
   - Single archive `akesevai_prod_20261223_081302Z.archive.gz` (`2,866,726` bytes compressed / `4,941,803` bytes uncompressed, magic `6de29981`, SHA-256 `f9e81556159ea7c5d60f23682a4465f49d4797dc03afe5fa00138604d796a7dd`) + per-collection `dump\akesevai\` (`15` `.bson.gz` + `15` `.metadata.json.gz`, **385 / 385 BSON documents** cross-verified by `BSON.deserialize` AND `bsondump 100.20.1`, manifest SHA-256 `9ae08c00344d87ac127658b0fc2ed6c879f92dcd5d173fb8e6418ea4dbc7a534`).
2. **Real Isolated MongoDB `8.0.40` Scratch Restore & Reversible Migration Rehearsal (COMPLETED — 100% PASS):**
   - Restored `akesevai_prod_20261223_081302Z.archive.gz` via official `mongorestore 100.20.1` (`--dryRun` + live `--drop`) into an ephemeral localhost-only `mongod v8.0.40` (`akesevai_recovery_test`): verified **15 / 15 collections**, **385 / 385 docs**, **52 / 52 live Production indexes**, **`0` mismatches**.
   - Created audited migration & rollback engine (`server/db/productionIndexMigration.js` + `server/db/runProductionIndexMigration.mjs`, 7/7 index specs verified against Mongoose models by Test 10 in `finalReleaseQa.test.mjs`).
   - Rehearsed full migration (`otpsessions.phone_1`, `tokens.utr_1` + 5 explicit non-unique indexes), idempotency, real `E11000` runtime constraint enforcement, and full reversible rollback back to exact 52-index pre-migration baseline — then cleanly shut down and wiped scratch DB (`scratchDbWiped: true`).
3. **Production Startup `autoIndex` Guard — OPTION 2 (COMPLETED):**
   - Hardened `server.js` with `resolveMongooseAutoIndex()`: **Production startup defaults fail-closed to `autoIndex: false`** (exposed in `/api/health` as `database.autoIndexEnabled`), while Staging (`APP_ENV=staging`), Development, and Test remain unaffected (`autoIndex: true`, verified by Test 9 & Test 10, **175 / 175** tests passing).
3. **Read-Only Production Render & Vercel Configuration Review (COMPLETED):**
   - Audited Render Production (`akesevai`, `srv-da7d3tid0e5s73e6qsvg`, `main`, **Auto-Deploy = On Commit**) and Vercel Production (`akesevai-w9pv`, `main`, `www.akesevai.com`). Identified exact pre-deploy configuration items: add `ALLOWED_ORIGINS=https://www.akesevai.com,https://akesevai.com`, add `APP_ENV=production`, set Health Check Path `/api/health`, verify masked safety flags remain `false`, and remove/disable `ALLOW_TEST_OTP` (already hard-blocked in code in Production).
4. **Live Official Recruitment Source Data Accuracy Probe — Separate From Fixtures (COMPLETED — READ-ONLY):**
   - Probed **15 / 15 real official portals** (TNPSC, TNUSRB, TRB, MRB, UPSC, SSC, RRB Chennai, India Post GDS, IBPS, SBI, RBI, Dindigul, Chennai, Coimbatore, Madurai) read-only: **15 / 15 HTTP 200**, **79 live items extracted**, **`0` non-recruitment notices leaked**, **`0` reversed dates**, **`0` expired applications shown as Open**, **`0` invalid/unofficial domains**.
   - Offline audit of all **216** existing Production `notifications` from backup: `103` published (`0` non-recruitment, `0` reversed dates, `0` expired-active, `0` domain policy violations), `34` pending_review, `46` quarantined, `33` rejected.
5. **Desktop Header Alignment Fix (COMPLETED & VERIFIED LIVE):**
   - Resolved in commit `fbaa292` (`src/styles/index.css`), deployed and visually verified on Vercel Preview `dpl_4YDPRRs2L142f8DYqVsru8CrKhHP` (`1280×800`: **+79.53px Tamil headroom**, **+215.8px English headroom**, 0 clipping/overlap; `375×812`: 0 horizontal overflow).
6. **Remaining Actions Gated on Explicit Owner Approval:**
   - Update recommended Render Production env vars (`ALLOWED_ORIGINS`, `APP_ENV=production`, confirm masked flags, `/api/health`).
   - Execute Gate 3 migration strictly for `akesevai.otpsessions.phone_1` and `akesevai.tokens.utr_1` (NOT executed).
   - Merge `integration/staging-reconciliation` → `main` (which triggers Render + Vercel Production Auto-Deploy) (NOT executed).
