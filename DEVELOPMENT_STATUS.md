# AK E-Sevai 2 Web Portal — Development & Final Release Status

- **Last Updated:** 2026-12-21
- **Target Integration Worktree:** `D:/AkeSevai-integration-staging`
- **Integration Branch:** `integration/staging-reconciliation`
- **Baseline Commit Before Final Release Pass:** `56bfc2c36d4c508414360cafdeb51fae04240c35` (reconciled cleanly atop all 40 prior Staging commits from `9474bc1..56bfc2c`)
- **Production Branch (`origin/main`):** Untouched (`66ee774179e390c7689d816d1eced74421281a1c`)
- **Release Readiness Status:** **READY FOR STAGING DEPLOYMENT & PRODUCTION PRE-FLIGHT** (Production release gated on explicit user authorization and Production `akesevai.otpsessions.phone_1` read-only inspection)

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
| Non-Isolated Test Suites (14 files) | `node --test <14 suites>` | **PASS** — **142 / 142** passed (0 failed, 0 skipped) |
| Isolated Ingestion Suite | `node --test --test-isolation=none server/ingestion/autoNotificationUpdate.test.mjs` | **PASS** — **30 / 30** passed (0 failed, 0 skipped) |
| **Total Automated Tests** | **15 test files** | **PASS** — **172 / 172 passed (100%)** |
| Production Frontend Build | `npm run build` | **PASS** (`dist/assets/index-*.js` = `411.19 kB`, built in `1.77s`) |
| Vercel SSR Template Prep | `node api/_prepare.mjs` | **PASS** (`api/_template/index.html` + `templateFallback.js` generated) |
| Sitemap & SEO Parity | `public/sitemap.xml` vs `seoRoutesConfig.js` | **PASS** (**78 / 78** canonical URLs, 0 missing, 0 extra) |
| Secret & Payment String Scan | Regex scan across `src/`, `server/`, `api/`, `server.js`, `dist/` | **PASS** (0 UPI deep links, 0 real merchant UPI/phones, 0 hardcoded secrets; only non-payment Admin-verified Token Slip QR present) |
| Git Whitespace / Diff Check | `git diff --check` | **PASS** (Exit 0) |

---

## 3. Active Safety Flags & Invariants Preserved

- `ONLINE_PAYMENT_ENABLED = false` (Option A enforced in Production and Staging; webhook fails closed with HTTP `503`).
- `AUTO_PUBLISH_ENABLED = false` and `AUTO_PUBLISH_RESULTS = false` (all scraped records & corrigenda require Admin review).
- `ENABLE_IN_PROCESS_SCHEDULER` remains disabled by default (opt-in only).
- Strict official-domain allowlist (`officialDomainPolicy.js`) and SSRF-safe fetch protections (`fetchHelper.js`) preserved across all 20 national/state sources and 38 TN districts.
- Database-environment isolation (`databaseIsolation.js`) strictly isolates `akesevai` (Production) from `akesevai_staging` (Staging).

---

## 4. Remaining Pre-Production Prerequisites (Blockers Before Production Go-Live)

1. **Production MongoDB `akesevai.otpsessions.phone_1` Index Inspection (MANDATORY):**
   - `server.js` declares `otpSchema.phone` with `{ unique: true, index: true }`.
   - Staging (`akesevai_staging`) was already inspected and remediated in STEP 2.174D.
   - **Production (`akesevai`) has NOT yet been inspected** for an existing non-unique `phone_1` index (`IndexOptionsConflict`, code 85) or duplicate phone documents (`DuplicateKey`, code 11000).
   - Must complete a separately authorized read-only Atlas inspection (and backup + controlled index remediation if non-unique) BEFORE deploying to Production.
2. **Staging Deployment & Live Smoke Verification:**
   - Push `integration/staging-reconciliation` and deploy Render Staging (`akesevai-staging-api-jqp2`) + Vercel Preview once authorized, then run live smoke QA.
3. **Explicit Final Production Release Authorization:**
   - Merge into `main`, take verified MongoDB Atlas backup snapshot, and deploy to Production ONLY after explicit owner approval (see [`docs/FINAL_RELEASE_DEPLOYMENT_RUNBOOK.md`](docs/FINAL_RELEASE_DEPLOYMENT_RUNBOOK.md)).
