// server/ingestion/finalReleaseQa.test.mjs
// Comprehensive Final Release QA Regression Suite for AK E-Sevai Web Portal
// Covers: Notification lifecycle/dates, non-recruitment noise filtering, district scrapers,
// NoSQL injection resistance, session revocation, URL/ad XSS defense, OTP E11000 verified-session guard,
// mounted Express endpoints, bilingual translations, accessibility markup, and SEO/sitemap parity.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

process.env.DISABLE_AUTO_START = 'true';
process.env.NODE_ENV = 'test';

import {
  NOTIFICATION_LIFECYCLE_STATUS,
  RECRUITMENT_AUDIT_STATUS,
  enrichNotificationWithDateStatus,
  filterNotificationsForView,
  resolveNotificationLifecycleStatus
} from '../../src/utils/notificationDateHelper.js';
import {
  isNonRecruitmentNotice,
  evaluateContentHygiene
} from './trustScoringEngine.js';
import {
  extractS3waasTableNotifications,
  extractEcourtTableNotifications,
  extractMunicipalCorpNotifications
} from './scrapers/districtRecruitmentScraper.js';
import { registerNotificationAndIngestionRoutes } from './ingestionRoutes.js';
import { translations } from '../../src/config/translations.js';
import { PAGE_SEO_MAP, BASE_URL, resolveRouteSeo } from '../../src/data/seoRoutesConfig.js';
import { PHOTO_TOOLS_CATALOG } from '../../src/data/photoToolsData.js';
import {
  CONFLICT_INDEX_MIGRATIONS,
  EXPLICIT_NON_UNIQUE_INDEXES,
  verifyMigrationSpecsAgainstSchemas
} from '../db/productionIndexMigration.js';
import {
  app as mainApp,
  notificationSchema,
  tokenSchema,
  otpSchema,
  matchesAllowedCorsOrigin,
  resolveMongooseAutoIndex,
  buildHealthStatusPayload,
  createOtpRouteHandlers,
  signCustomerToken,
  resolveAuthContext,
  resolveAuthContextAsync,
  revokeCustomerToken,
  recordCustomerPasswordRotation,
  clearRevokedCustomerSessionState,
  isSafeUrl,
  isSafeAdImageUrl,
  activeAdminTokensSet
} from '../../server.js';

const TODAY_IST = { isoDate: '2026-12-10', epochDays: 20797 };

async function withTestServer(expressApp, fn) {
  const server = await new Promise((resolve) => {
    const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(() => resolve()));
  }
}

// ============================================================================
// 1. NOTIFICATION LIFECYCLE, DATES & UPCOMING / EXPIRED INVARIANTS
// ============================================================================
test('1. Notification lifecycle accurately separates Upcoming, Open, Closed, Exam Scheduled, and Results Published', () => {
  // 1a. Upcoming application (openingDate in future)
  const upcomingNotif = enrichNotificationWithDateStatus(
    {
      id: 'tnpsc-upcoming-2027',
      category: 'tnpsc',
      organization: 'TNPSC',
      service: 'TNPSC Group II Recruitment 2027',
      notificationDate: '05-12-2026',
      openingDate: '20-12-2026',
      closingDate: '20-01-2027',
      examDate: '15-03-2027',
      isVerified: true,
      sourceIntegrityVerified: true,
      applicationDatesVerified: true,
      ingestionStatus: 'published'
    },
    TODAY_IST,
    { lang: 'en' }
  );

  assert.equal(upcomingNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_UPCOMING);
  assert.equal(upcomingNotif.isUpcomingApplication, true);
  assert.equal(upcomingNotif.isNotificationActive, true);
  assert.equal(upcomingNotif.isActivePublicOpportunity, true);
  assert.equal(upcomingNotif.isActiveApplication, false);
  assert.notEqual(upcomingNotif.auditClassification, RECRUITMENT_AUDIT_STATUS.EXPIRED);
  assert.equal(upcomingNotif.formattedNotificationDate, '05-12-2026');
  assert.equal(upcomingNotif.formattedOpeningDate, '20-12-2026');

  // 1b. Open application
  const openNotif = enrichNotificationWithDateStatus(
    {
      id: 'tnpsc-open-2026',
      category: 'tnpsc',
      organization: 'TNPSC',
      service: 'TNPSC Group IV Recruitment 2026',
      sourcePublishedAt: '01-12-2026',
      openingDate: '02-12-2026',
      closingDate: '25-12-2026',
      examDate: '20-02-2027',
      officialNotificationNumber: '04/2026',
      detailsLink: 'https://www.tnpsc.gov.in/Document/english/04_2026_group4.pdf',
      applyLink: 'https://apply.tnpscexams.in/notification-2026/group4/apply',
      isVerified: true,
      sourceIntegrityVerified: true,
      applicationDatesVerified: true,
      ingestionStatus: 'published'
    },
    TODAY_IST,
    { lang: 'en' }
  );

  assert.equal(openNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_OPEN);
  assert.equal(openNotif.isActiveApplication, true);
  assert.equal(openNotif.isActivePublicOpportunity, true);
  assert.equal(openNotif.formattedNotificationDate, '01-12-2026');

  // 1c. Expired application NEVER shown as Open
  const closedNotif = enrichNotificationWithDateStatus(
    {
      id: 'expired-app-2026',
      category: 'ssc',
      organization: 'SSC',
      service: 'SSC MTS 2026',
      openingDate: '01-10-2026',
      closingDate: '15-11-2026',
      examDate: 'To Be Announced',
      isVerified: true,
      ingestionStatus: 'published'
    },
    TODAY_IST,
    { lang: 'en' }
  );

  assert.equal(closedNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED);
  assert.equal(closedNotif.appStatus.isOpen, false);
  assert.equal(closedNotif.appStatus.isExpired, true);
  assert.equal(closedNotif.isActiveApplication, false);
  assert.equal(closedNotif.isActivePublicOpportunity, false);

  // 1d. Completed exam anomaly with future closingDate NEVER marked APPLICATION_OPEN
  const completedExamMeta = resolveNotificationLifecycleStatus(
    { openingDate: '01-11-2026', closingDate: '25-12-2026', examDate: '01-12-2026' },
    { isOpen: true, isUpcoming: false, isExpired: false, status: 'OPEN' },
    { isCompleted: true, isUpcoming: false, isToday: false },
    { isPublished: false },
    TODAY_IST,
    { lang: 'en' }
  );
  assert.notEqual(completedExamMeta.status, NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_OPEN);
  assert.equal(completedExamMeta.status, NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED);

  // 1e. Upcoming Applications filter isolates upcoming from open & closed
  const allThree = [upcomingNotif, openNotif, closedNotif];
  const onlyUpcoming = filterNotificationsForView(allThree, {
    activeCategory: 'all',
    statusFilter: 'upcoming_applications',
    isPublic: true
  });
  assert.deepEqual(onlyUpcoming.map((n) => n.id), ['tnpsc-upcoming-2027']);

  const onlyOpen = filterNotificationsForView(allThree, {
    activeCategory: 'all',
    statusFilter: 'active_app',
    isPublic: true
  });
  assert.deepEqual(onlyOpen.map((n) => n.id), ['tnpsc-open-2026']);

  // 1f. Results Published status
  const resultPublishedNotif = enrichNotificationWithDateStatus(
    {
      id: 'tnusrb-res-2026',
      category: 'police_defence',
      organization: 'TNUSRB',
      service: 'TNUSRB Police Constable 2026',
      openingDate: '01-08-2026',
      closingDate: '31-08-2026',
      examDate: '15-10-2026',
      resultPublished: true,
      resultVerified: true,
      resultDate: '05-12-2026',
      verifiedResultLink: 'https://www.tnusrb.tn.gov.in/results/pc-2026.pdf',
      isVerified: true,
      ingestionStatus: 'published'
    },
    TODAY_IST,
    { lang: 'ta' }
  );
  assert.equal(resultPublishedNotif.lifecycleStatus, NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED);
  assert.equal(resultPublishedNotif.isResultPublished, true);
});

// ============================================================================
// 2. NON-RECRUITMENT NOISE FILTERING (TENDERS, AUCTIONS, CIVIC, TRANSFERS)
// ============================================================================
test('2. Non-recruitment noise filter blocks tenders/auctions/transfers/holidays/RTI while preserving genuine recruitments', () => {
  const irrelevantNotices = [
    'E-Tender Notice for Supply of Office Stationery 2026',
    'Notice Inviting Quotation for AMC of Computers',
    'Public Auction Notice for Condemned Government Vehicles',
    'Scrap Disposal and Sale of Old Furniture',
    'Request for Proposal (RFP) for Smart City LED Lights',
    'General Transfer and Posting Order of Revenue Inspectors',
    'Provisional Seniority List of Junior Assistants 2026',
    'List of Public Holidays for Tamil Nadu Government Offices 2026',
    'RTI Disclosure under Section 4(1)(b) of Right to Information Act',
    'Draft Electoral Roll and Voter List Revision Schedule',
    'Gram Sabha Meeting and Farmers Grievance Day Notice',
    'Land Acquisition 4(1) Notification for Highway Expansion',
    'Section 144 Prohibitory Order and Traffic Diversion Alert',
    'Property Tax Assessment Revision and Water Tax Notice',
    'Medical Blood Donation Camp and Aadhaar Enrollment Camp'
  ];

  for (const notice of irrelevantNotices) {
    assert.equal(isNonRecruitmentNotice(notice), true, `Expected non-recruitment notice to be blocked: ${notice}`);
    const hygiene = evaluateContentHygiene({ service: notice });
    assert.equal(hygiene.clean, false, `Expected evaluateContentHygiene to reject: ${notice}`);
  }

  const genuineRecruitments = [
    'TNPSC Combined Civil Services Examination Group IV (VAO) 2026',
    'District Health Society Dindigul Recruitment of 25 Staff Nurses 2026',
    'UPSC Civil Services Examination (IAS / IPS) 2026',
    'Recruitment of Procurement Officer & Supply Chain Assistant 2026',
    'Corrigendum to Notification No. 04/2026 - Last Date Extended for Junior Assistant Recruitment',
    'TRB Tamil Nadu PG Assistants Written Examination Hall Ticket 2026',
    'SSC CGL Tier-I Exam Answer Key and Result Notice 2026',
    'RRB Chennai CEN 02/2026 ALP & Technician Recruitment 5696 Posts'
  ];

  for (const job of genuineRecruitments) {
    assert.equal(isNonRecruitmentNotice(job), false, `Expected genuine recruitment to pass: ${job}`);
  }
});

// ============================================================================
// 3. DISTRICT SCRAPER EXTRACTION ACCURACY (S3WAAS, ECOURTS, MUNICIPAL CORP)
// ============================================================================
test('3. District scrapers skip Sl.No columns, block tenders, parse month-name dates, and quarantine reversed dates', () => {
  const distCfg = {
    sourceKey: 'dist_dindigul_collectorate',
    districtId: 'dindigul',
    departmentId: 'district_health_society',
    departmentNameEn: 'District Health Society (DHS)',
    organization: 'Dindigul District Health Society',
    officialWebsiteUrl: 'https://dindigul.nic.in/',
    recruitmentUrl: 'https://dindigul.nic.in/notice_category/recruitment/',
    officialDomainPattern: 'dindigul.nic.in'
  };

  const s3waasHtml = `
    <table><tbody>
      <tr>
        <td>1</td>
        <td>Recruitment of 18 Staff Nurses in Dindigul DHS</td>
        <td>01-12-2026</td>
        <td>28-12-2026</td>
        <td><a href="/uploads/dhs_staff_nurse_2026.pdf">Download PDF</a></td>
      </tr>
      <tr>
        <td>2</td>
        <td>E-Tender Notice for Hospital Bed Procurement</td>
        <td>01-12-2026</td>
        <td>20-12-2026</td>
        <td><a href="/uploads/tender_beds.pdf">Download PDF</a></td>
      </tr>
      <tr>
        <td>3</td>
        <td>Recruitment of Data Entry Operator 4 Posts</td>
        <td>25-12-2026</td>
        <td>10-12-2026</td>
        <td><a href="/uploads/deo_2026.pdf">Download PDF</a></td>
      </tr>
    </tbody></table>
  `;

  const s3Res = extractS3waasTableNotifications(s3waasHtml, distCfg, { todayIso: '2026-12-10' });
  assert.equal(s3Res.items.length, 2, 'Tender row must be excluded while 2 recruitment rows remain');
  assert.equal(s3Res.items[0].service, 'Recruitment of 18 Staff Nurses in Dindigul DHS');
  assert.equal(s3Res.items[0].posts, '18 Posts');
  assert.equal(s3Res.items[0].openingDate, '01-12-2026');
  assert.equal(s3Res.items[0].closingDate, '28-12-2026');
  assert.equal(s3Res.items[0].ingestionStatus, 'pending_review');

  // Reversed date row must be quarantined with closingDate cleared
  assert.equal(s3Res.items[1].service, 'Recruitment of Data Entry Operator 4 Posts');
  assert.equal(s3Res.items[1].ingestionStatus, 'quarantined');
  assert.equal(s3Res.items[1].quarantineReason, 'CLOSING_BEFORE_OPENING_DATE');
  assert.equal(s3Res.items[1].closingDate, '');

  // eCourts filters tenders and preserves valid recruitment
  const ecourtCfg = {
    sourceKey: 'dist_madurai_ecourts',
    districtId: 'madurai',
    departmentId: 'other_institutions',
    departmentNameEn: 'District & Sessions Court (eCourts)',
    organization: 'Madurai District Judiciary',
    officialWebsiteUrl: 'https://districts.ecourts.gov.in/madurai',
    recruitmentUrl: 'https://districts.ecourts.gov.in/madurai/recruitment/',
    officialDomainPattern: 'districts.ecourts.gov.in'
  };
  const ecourtRes = extractEcourtTableNotifications(
    `<table><tbody>
      <tr><td>1</td><td>Quotation Notice for Court Photocopier Maintenance</td><td>01-12-2026</td><td>15-12-2026</td><td><a href="tender.pdf">PDF</a></td></tr>
      <tr><td>2</td><td>Office Assistant Recruitment 10 Posts</td><td>02-12-2026</td><td>29-12-2026</td><td><a href="oa_2026.pdf">PDF</a></td></tr>
    </tbody></table>`,
    ecourtCfg,
    { todayIso: '2026-12-10' }
  );
  assert.equal(ecourtRes.items.length, 1);
  assert.equal(ecourtRes.items[0].service, 'Office Assistant Recruitment 10 Posts');
  assert.equal(ecourtRes.items[0].ingestionStatus, 'pending_review');

  // Municipal Corporation supports labeled month-name dates and does not duplicate single date into openingDate
  const corpCfg = {
    sourceKey: 'corp_gcc_chennai',
    districtId: 'chennai',
    departmentId: 'municipal_corporation',
    departmentNameEn: 'Municipal Corporation',
    organization: 'Greater Chennai Corporation (GCC)',
    officialWebsiteUrl: 'https://chennaicorporation.gov.in/',
    recruitmentUrl: 'https://chennaicorporation.gov.in/gcc/recruitment/',
    officialDomainPattern: 'chennaicorporation.gov.in'
  };
  const corpRes = extractMunicipalCorpNotifications(
    `<div class="recruitment-card">
       <h3>Urban Health Nurse Recruitment 20 Posts</h3>
       <p>Notification Date: 05 Dec 2026 | Last Date: 30 Dec 2026</p>
       <a href="/gcc/uploads/uhn_2026.pdf">Download PDF</a>
     </div>
     <div class="recruitment-card">
       <h3>Public Auction for Corporation Parking Complex</h3>
       <p>Last Date: 20 Dec 2026</p>
       <a href="/gcc/uploads/auction.pdf">Download PDF</a>
     </div>`,
    corpCfg,
    { todayIso: '2026-12-10' }
  );
  assert.equal(corpRes.items.length, 1);
  assert.equal(corpRes.items[0].notificationDate, '05-12-2026');
  assert.equal(corpRes.items[0].openingDate, '');
  assert.equal(corpRes.items[0].closingDate, '30-12-2026');
  assert.equal(corpRes.items[0].ingestionStatus, 'pending_review');
});

// ============================================================================
// 4. NOSQL INJECTION RESISTANCE & PENDING REVIEW ISOLATION ON /api/notifications
// ============================================================================
test('4. GET /api/notifications strips NoSQL operator objects, isolates pending_review, and filters upcoming_applications', async () => {
  const capturedFilters = [];
  const storedDocs = [
    {
      id: 'pub-upcoming-1',
      category: 'tnpsc',
      organization: 'TNPSC',
      service: 'TNPSC Future Application 2027',
      openingDate: '20-12-2026',
      closingDate: '20-01-2027',
      examDate: '15-03-2027',
      isVerified: true,
      ingestionStatus: 'published'
    },
    {
      id: 'pending-secret-1',
      category: 'tnpsc',
      organization: 'TNPSC',
      service: 'Unapproved Pending Recruitment',
      openingDate: '01-12-2026',
      closingDate: '30-12-2026',
      isVerified: false,
      ingestionStatus: 'pending_review'
    }
  ];

  const mockNotificationModel = {
    find(filter) {
      capturedFilters.push(filter);
      return {
        sort() { return this; },
        maxTimeMS() { return this; },
        async lean() { return storedDocs; }
      };
    }
  };

  const testApp = express();
  testApp.use(express.json());
  registerNotificationAndIngestionRoutes(testApp, {
    Notification: mockNotificationModel,
    IngestionJob: {},
    IngestionLock: {},
    IngestionSourceHealth: {},
    IngestionRunLog: {},
    mongooseConnection: { readyState: 1 },
    resolveAuthContext: () => ({ isAdmin: false, customerPhone: '', role: 'anonymous' }),
    syncAllVerifiedNotificationsFeed: async () => ({}),
    VERIFIED_ALL_EXAM_NOTIFICATIONS: [],
    env: { NODE_ENV: 'test' }
  });

  await withTestServer(testApp, async (baseUrl) => {
    // 4a. NoSQL injection attempt via bracket query syntax ?category[$ne]=tnpsc
    const resInject = await fetch(`${baseUrl}/api/notifications?category[$ne]=tnpsc&ingestionStatus[$ne]=published`);
    assert.equal(resInject.status, 200);
    const bodyInject = await resInject.json();
    assert.equal(Array.isArray(bodyInject), true);
    // Filter passed to MongoDB MUST NOT contain raw $ne operator from query
    const serializedFilter = JSON.stringify(capturedFilters[0]);
    assert.equal(serializedFilter.includes('$ne'), false, `Filter must never include injected $ne: ${serializedFilter}`);
    // Pending review doc MUST NEVER leak to public caller
    assert.equal(bodyInject.some((n) => n.id === 'pending-secret-1'), false);

    // 4b. Upcoming applications filter via API
    const resUpcoming = await fetch(`${baseUrl}/api/notifications?status=upcoming_applications`);
    assert.equal(resUpcoming.status, 200);
    const bodyUpcoming = await resUpcoming.json();
    assert.equal(bodyUpcoming.every((n) => n.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_UPCOMING || n.isUpcomingApplication === true), true);
    assert.equal(bodyUpcoming.some((n) => n.id === 'pending-secret-1'), false);
  });
});

// ============================================================================
// 5. CUSTOMER SESSION REVOCATION (LOGOUT & PASSWORD ROTATION) + DB FALLBACK
// ============================================================================
test('5. Customer session tokens are strictly revoked on logout, password rotation, and DB-backed verification', async () => {
  clearRevokedCustomerSessionState();
  const phone = '9876543210';

  // 5a. Fresh token is valid
  const tok1 = signCustomerToken(phone, Date.now() - 2000);
  const authBefore = resolveAuthContext({ headers: { 'x-customer-token': tok1 } });
  assert.equal(authBefore.customerPhone, phone);
  assert.equal(authBefore.role, 'customer');

  // 5b. Explicit logout revocation blocks token immediately
  revokeCustomerToken(tok1);
  const authAfterLogout = resolveAuthContext({ headers: { 'x-customer-token': tok1 } });
  assert.equal(authAfterLogout.customerPhone, '');
  assert.equal(authAfterLogout.tokenStatus, 'revoked');
  assert.equal(authAfterLogout.role, 'anonymous');

  // 5c. Password rotation revokes all older tokens while permitting newer token
  const oldTok = signCustomerToken(phone, Date.now() - 5000);
  const rotationTs = Date.now() - 1000;
  const freshTok = signCustomerToken(phone, Date.now());
  recordCustomerPasswordRotation(phone, rotationTs);

  const authOld = resolveAuthContext({ headers: { 'x-customer-token': oldTok } });
  assert.equal(authOld.customerPhone, '');
  assert.equal(authOld.tokenStatus, 'revoked');

  const authFresh = resolveAuthContext({ headers: { 'x-customer-token': freshTok } });
  assert.equal(authFresh.customerPhone, phone);
  assert.equal(authFresh.role, 'customer');

  // 5d. DB-backed revocation survives in-memory restart (empty memory sets)
  clearRevokedCustomerSessionState();
  const persistedRevokedTok = signCustomerToken(phone, Date.now() - 3000);
  const mockCustomerModel = {
    findOne() {
      return {
        async lean() {
          return {
            phone,
            revokedSessionTokens: [persistedRevokedTok],
            passwordChangedAt: null
          };
        }
      };
    }
  };
  const authDbRevoked = await resolveAuthContextAsync(
    { headers: { 'x-customer-token': persistedRevokedTok } },
    null,
    activeAdminTokensSet,
    mockCustomerModel
  );
  assert.equal(authDbRevoked.customerPhone, '');
  assert.equal(authDbRevoked.tokenStatus, 'revoked');
  assert.equal(authDbRevoked.role, 'anonymous');

  clearRevokedCustomerSessionState();
});

// ============================================================================
// 6. URL / ADVERTISEMENT XSS PROTECTION & MOUNTED EXPRESS SECURITY ENDPOINTS
// ============================================================================
test('6. URL validators, mounted Express routes, and OTP resend/E11000 verified-session guard fail closed', async () => {
  // 6a. URL safety validators
  assert.equal(isSafeUrl('https://www.akesevai.com/services'), true);
  assert.equal(isSafeUrl('/notifications'), true);
  assert.equal(isSafeUrl(''), true);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('vbscript:msgbox(1)'), false);
  assert.equal(isSafeUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeUrl('file:///etc/passwd'), false);
  assert.equal(isSafeUrl('//evil.example.com/phish'), false);

  assert.equal(isSafeAdImageUrl('https://www.akesevai.com/banner.webp'), true);
  assert.equal(isSafeAdImageUrl('/banner.jpg'), true);
  assert.equal(isSafeAdImageUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeAdImageUrl('data:image/svg+xml;base64,PHN2Zy8+'), false);
  assert.equal(isSafeAdImageUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isSafeAdImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeAdImageUrl('//evil.example.com/x.png'), false);

  // 6b. Mounted Express endpoint checks (zero live DB writes)
  const testAdminTok = 'admin_sess_final_release_qa_test_token_001';
  activeAdminTokensSet.add(testAdminTok);
  try {
    await withTestServer(mainApp, async (baseUrl) => {
      // Unauthenticated UTR existence check blocked with 401
      const utrRes = await fetch(`${baseUrl}/api/tokens/check-utr/FAKEUTR123456`);
      assert.equal(utrRes.status, 401);

      // Unauthenticated Ad creation blocked with 403
      const adAnonRes = await fetch(`${baseUrl}/api/advertisements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageUrl: 'https://www.akesevai.com/a.png' })
      });
      assert.equal(adAnonRes.status, 403);

      // Admin Ad creation with SVG XSS data URI blocked with 400 before DB write
      const adSvgRes = await fetch(`${baseUrl}/api/advertisements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': testAdminTok },
        body: JSON.stringify({
          title: 'Test Banner',
          imageUrl: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'
        })
      });
      assert.equal(adSvgRes.status, 400);
      const adSvgBody = await adSvgRes.json();
      assert.equal(adSvgBody.error, 'INVALID_IMAGE_URL');

      // Admin Ad creation with data:text/html targetUrl blocked with 400
      const adTargetRes = await fetch(`${baseUrl}/api/advertisements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': testAdminTok },
        body: JSON.stringify({
          title: 'Test Banner',
          imageUrl: 'https://www.akesevai.com/banner.png',
          targetUrl: 'data:text/html,<script>alert(1)</script>'
        })
      });
      assert.equal(adTargetRes.status, 400);
      assert.equal((await adTargetRes.json()).error, 'INVALID_URL_SCHEME');

      // Mounted POST /api/otp/resend fails closed (503) when SMS gateway is unconfigured
      const resendRes = await fetch(`${baseUrl}/api/otp/resend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9876543210', purpose: 'register' })
      });
      assert.equal(resendRes.status, 503);
      const resendBody = await resendRes.json();
      assert.equal(resendBody.success, false);
      assert.equal(resendBody.error, 'SMS_GATEWAY_NOT_CONFIGURED');

      // Malformed JSON returns safe HTTP 400 (not 500 stack trace)
      const badJsonRes = await fetch(`${baseUrl}/api/otp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"phone": "98765'
      });
      assert.equal(badJsonRes.status, 400);
      const badJsonBody = await badJsonRes.json();
      assert.equal(badJsonBody.error, 'INVALID_REQUEST_PAYLOAD');
    });
  } finally {
    activeAdminTokensSet.delete(testAdminTok);
  }

  // 6c. OTP E11000 duplicate-key recovery protects active verifiedTokenHash (429 VERIFICATION_SESSION_ACTIVE, 0 overwrite writes)
  let overwriteRetryCalls = 0;
  const nowMs = Date.now();
  const racingVerifiedDoc = {
    phone: '9876543211',
    purpose: 'register',
    otpConsumed: true,
    verifiedTokenHash: 'a'.repeat(64),
    verifiedConsumed: false,
    verifiedExpiresAt: new Date(nowMs + 5 * 60 * 1000),
    expiresAt: new Date(nowMs + 5 * 60 * 1000),
    lastSentAt: new Date(nowMs - 10 * 1000)
  };
  let findOneCalls = 0;
  const mockOtpModel = {
    async findOne() {
      findOneCalls += 1;
      // 1st read sees no doc (race window); 2nd read after E11000 sees the racing verified session doc
      return findOneCalls === 1 ? null : racingVerifiedDoc;
    },
    async findOneAndUpdate(filter, update, opts) {
      if (opts && opts.upsert === false) {
        overwriteRetryCalls += 1;
        return null;
      }
      const dupErr = new Error('E11000 duplicate key error collection: otpsessions index: phone_1');
      dupErr.code = 11000;
      throw dupErr;
    }
  };
  const otpHandlers = createOtpRouteHandlers({
    OtpSessionModel: mockOtpModel,
    dispatchSms: async () => ({ success: true, provider: 'test_mock' }),
    nowFn: () => nowMs,
    inFlightLocksMap: new Map(),
    recentDispatchesMap: new Map(),
    env: { NODE_ENV: 'test', SMS_PROVIDER: 'test_mock' }
  });
  let statusCode = 200;
  let jsonBody = null;
  const mockRes = {
    status(c) { statusCode = c; return this; },
    json(b) { jsonBody = b; return this; }
  };
  await otpHandlers.sendOtp({ body: { phone: '9876543211', purpose: 'register' } }, mockRes);
  assert.equal(statusCode, 429);
  assert.equal(jsonBody.error, 'VERIFICATION_SESSION_ACTIVE');
  assert.equal(overwriteRetryCalls, 0, 'Must never overwrite an active verifiedTokenHash during E11000 recovery');
});

// ============================================================================
// 7. BILINGUAL QUALITY, ACCESSIBILITY MARKUP & SEO / SITEMAP PARITY
// ============================================================================
test('7. Bilingual translations, accessibility markup, responsive grids, and 78-URL sitemap parity hold', () => {
  // 7a. English translations must not contain untranslated Tamil script in key banners/placeholders
  const hasTamilScript = (str) => /[\u0B80-\u0BFF]/.test(String(str || ''));
  assert.equal(hasTamilScript(translations.en.topAnnouncementText), false);
  assert.equal(hasTamilScript(translations.en.aadhaarMarqueeText), false);
  assert.equal(hasTamilScript(translations.en.adTitle), false);
  assert.equal(hasTamilScript(translations.en.searchPlaceholder), false);

  // Tamil translations must retain Tamil script
  assert.equal(hasTamilScript(translations.ta.topAnnouncementText), true);
  assert.equal(hasTamilScript(translations.ta.aadhaarMarqueeText), true);
  assert.equal(hasTamilScript(translations.ta.notificationsTitle), true);

  // 7b. Exact 100% sitemap parity with PAGE_SEO_MAP + PHOTO_TOOLS_CATALOG
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
  const sitemapXml = fs.readFileSync(path.join(rootDir, 'public', 'sitemap.xml'), 'utf8');
  const sitemapLocs = new Set([...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim()));
  const expectedLocs = new Set([
    ...Object.values(PAGE_SEO_MAP).map((p) => p.canonical),
    ...PHOTO_TOOLS_CATALOG.map((t) => `${BASE_URL}${t.path}`)
  ]);
  const missingFromSitemap = [...expectedLocs].filter((u) => !sitemapLocs.has(u));
  const extraInSitemap = [...sitemapLocs].filter((u) => !expectedLocs.has(u));
  assert.deepEqual(missingFromSitemap, []);
  assert.deepEqual(extraInSitemap, []);
  assert.equal(sitemapLocs.size, 78);

  // SEO resolver returns 200 with canonical + JSON-LD for /notifications and 404/noindex for unknown path
  const notifSeo = resolveRouteSeo('/notifications');
  assert.equal(notifSeo.status, 200);
  assert.equal(notifSeo.noindex, false);
  assert.equal(notifSeo.seo.canonical, 'https://www.akesevai.com/notifications');
  const unknownSeo = resolveRouteSeo('/nonexistent-qa-path-999');
  assert.equal(unknownSeo.status, 404);
  assert.equal(unknownSeo.noindex, true);

  // 7c. UI accessibility & responsive grid static checks
  const appSrc = fs.readFileSync(path.join(rootDir, 'src', 'App.jsx'), 'utf8');
  assert.ok(appSrc.includes('skip-to-content-link'), 'App.jsx must include skip-to-content link');
  assert.ok(appSrc.includes('id="main-content"'), 'App.jsx must label <main id="main-content">');
  assert.ok(appSrc.includes('aria-expanded={menuOpen}'), 'Hamburger button must expose aria-expanded');
  assert.ok(appSrc.includes('aria-controls="site-navigation-drawer"'), 'Hamburger button must expose aria-controls');
  assert.ok(appSrc.includes('rel="noopener noreferrer"'), 'Footer external social links must use rel="noopener noreferrer"');

  const notifCardSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'NotificationCard.jsx'), 'utf8');
  assert.ok(notifCardSrc.includes('formattedNotificationDate'), 'NotificationCard must display publication date');
  assert.ok(notifCardSrc.includes('formattedOpeningDate'), 'NotificationCard must display application opening date');

  const notifTablesSrc = fs.readFileSync(path.join(rootDir, 'src', 'components', 'NotificationTables.jsx'), 'utf8');
  assert.ok(notifTablesSrc.includes('minmax(min(100%, 320px), 1fr)'), 'NotificationTables grid must avoid mobile overflow');
  assert.ok(notifTablesSrc.includes('lifecycle-view-upcoming-applications'), 'NotificationTables must expose Upcoming Applications filter');
});

// ============================================================================
// 8. STAGING QA REGRESSION: CORS WILDCARD/SUFFIX MATCHING & TOKEN UTR INDEX
// ============================================================================
test('8. CORS matcher supports Vercel preview wildcards/suffixes safely and Token utr index avoids MongoDB code 67', () => {
  const commitPreview = 'https://akesevai-w9pv-qpncqmbfx-akesevaipalanis-projects.vercel.app';
  const branchPreview = 'https://akesevai-w9pv-git-integration-s-2940d8-akesevaipalanis-projects.vercel.app';
  const attacker = 'https://evil-attacker.example.com';
  const lookalike = 'https://akesevai-w9pv-abc-akesevaipalanis-projects.vercel.app.attacker.com';

  // Exact match (with or without trailing slash)
  assert.equal(matchesAllowedCorsOrigin(branchPreview, branchPreview), true);
  assert.equal(matchesAllowedCorsOrigin(branchPreview, `${branchPreview}/`), true);

  // Subdomain wildcard https://*.vercel.app (fixes e31ece9 protocol off-by-one bug)
  assert.equal(matchesAllowedCorsOrigin(commitPreview, 'https://*.vercel.app'), true);
  assert.equal(matchesAllowedCorsOrigin('http://akesevai.vercel.app', 'https://*.vercel.app'), false);
  assert.equal(matchesAllowedCorsOrigin(attacker, 'https://*.vercel.app'), false);
  assert.equal(matchesAllowedCorsOrigin(lookalike, 'https://*.vercel.app'), false);

  // Project-scoped single wildcard & bare HTTPS suffix (ALLOWED_ORIGIN_SUFFIXES)
  assert.equal(matchesAllowedCorsOrigin(commitPreview, 'https://akesevai-w9pv-*-akesevaipalanis-projects.vercel.app'), true);
  assert.equal(matchesAllowedCorsOrigin(commitPreview, 'https://*-akesevaipalanis-projects.vercel.app'), true);
  assert.equal(matchesAllowedCorsOrigin(commitPreview, '-akesevaipalanis-projects.vercel.app'), true);
  assert.equal(matchesAllowedCorsOrigin('https://other-project.vercel.app', '-akesevaipalanis-projects.vercel.app'), false);
  assert.equal(matchesAllowedCorsOrigin('http://akesevai-w9pv-abc-akesevaipalanis-projects.vercel.app', '-akesevaipalanis-projects.vercel.app'), false);
  assert.equal(matchesAllowedCorsOrigin(lookalike, '-akesevaipalanis-projects.vercel.app'), false);

  // Token utr_1 index specification must never mix sparse + partialFilterExpression or use unsupported $ne
  const tokenIndexes = tokenSchema.indexes();
  const utrIndex = tokenIndexes.find(([fields]) => fields && fields.utr === 1);
  assert.ok(utrIndex, 'Token schema must define utr index');
  const [, utrOpts] = utrIndex;
  assert.equal(utrOpts.unique, true);
  assert.equal(utrOpts.sparse, undefined, 'sparse must not be mixed with partialFilterExpression (MongoDB code 67)');
  assert.ok(utrOpts.partialFilterExpression, 'partialFilterExpression must be defined');
  assert.equal(JSON.stringify(utrOpts.partialFilterExpression).includes('$ne'), false, 'partialFilterExpression must not use $ne (MongoDB code 67)');
  assert.deepEqual(utrOpts.partialFilterExpression.paymentStatus, { $in: ['PENDING_VERIFICATION', 'VERIFIED'] });
});

// ============================================================================
// 9. PRODUCTION STARTUP INDEX SAFETY (AUTOINDEX FAIL-CLOSED IN PRODUCTION)
// ============================================================================
test('9. Production startup disables Mongoose autoIndex by default to prevent unexpected Production index changes', () => {
  // Production environments MUST default to autoIndex=false
  assert.equal(
    resolveMongooseAutoIndex({
      NODE_ENV: 'production',
      APP_ENV: 'production',
      RENDER: 'true',
      RENDER_SERVICE_NAME: 'akesevai',
      RENDER_EXTERNAL_HOSTNAME: 'akesevai.onrender.com'
    }),
    false
  );
  assert.equal(
    resolveMongooseAutoIndex({
      NODE_ENV: 'production',
      RENDER: 'true',
      RENDER_EXTERNAL_HOSTNAME: 'akesevai.onrender.com'
    }),
    false
  );
  // Ambiguous / misconfigured production-like env must also fail closed to false
  assert.equal(resolveMongooseAutoIndex({ NODE_ENV: 'production' }), false);

  // Explicit opt-out works in every environment
  assert.equal(
    resolveMongooseAutoIndex({
      NODE_ENV: 'production',
      APP_ENV: 'staging',
      RENDER: 'true',
      RENDER_SERVICE_NAME: 'akesevai-staging-api-jqp2',
      RENDER_EXTERNAL_HOSTNAME: 'akesevai-staging-api-jqp2.onrender.com',
      MONGOOSE_AUTO_INDEX: 'false'
    }),
    false
  );

  // Explicit opt-in override works only when explicitly requested
  assert.equal(
    resolveMongooseAutoIndex({
      NODE_ENV: 'production',
      APP_ENV: 'production',
      RENDER: 'true',
      RENDER_EXTERNAL_HOSTNAME: 'akesevai.onrender.com',
      MONGOOSE_AUTO_INDEX: 'true'
    }),
    true
  );

  // Staging, development, and test retain default autoIndex=true unless disabled
  assert.equal(
    resolveMongooseAutoIndex({
      NODE_ENV: 'production',
      APP_ENV: 'staging',
      RENDER: 'true',
      RENDER_SERVICE_NAME: 'akesevai-staging-api-jqp2',
      RENDER_EXTERNAL_HOSTNAME: 'akesevai-staging-api-jqp2.onrender.com'
    }),
    true
  );
  assert.equal(resolveMongooseAutoIndex({ NODE_ENV: 'test' }), true);
  assert.equal(resolveMongooseAutoIndex({ APP_ENV: 'development' }), true);

  // /api/health exposes autoIndexEnabled=false for Production and true for Staging
  const prodHealth = buildHealthStatusPayload({
    env: {
      NODE_ENV: 'production',
      APP_ENV: 'production',
      RENDER: 'true',
      RENDER_SERVICE_NAME: 'akesevai',
      RENDER_EXTERNAL_HOSTNAME: 'akesevai.onrender.com'
    },
    mongooseConnection: { readyState: 1, name: 'akesevai' },
    mongoUri: 'mongodb+srv://u:p@cluster0.example.mongodb.net/akesevai'
  });
  assert.equal(prodHealth.database.autoIndexEnabled, false);
});

// ============================================================================
// 10. PRODUCTION INDEX MIGRATION SPECS EXACTLY MATCH MONGOOSE SCHEMAS
// ============================================================================
test('10. Production 2-index remediation and 5 explicit non-unique indexes match Mongoose models identically', () => {
  assert.equal(CONFLICT_INDEX_MIGRATIONS.length, 2);
  assert.equal(EXPLICIT_NON_UNIQUE_INDEXES.length, 5);
  const check = verifyMigrationSpecsAgainstSchemas({ otpSchema, tokenSchema, notificationSchema });
  assert.equal(check.ok, true, `Schema mismatch detected: ${JSON.stringify(check.mismatches)}`);
  assert.equal(check.verifiedCount, 7);
  assert.deepEqual(check.mismatches, []);
});
