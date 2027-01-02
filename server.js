import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dns from 'dns';
import { fileURLToPath } from 'url';
import {
  registerNotificationAndIngestionRoutes,
  parseAdminAuthHeaders
} from './server/ingestion/ingestionRoutes.js';
import {
  recoverStaleIngestionJobs
} from './server/ingestion/ingestionLockHelper.js';
import {
  runAllIngestionJobs
} from './server/ingestion/ingestionManager.js';
import {
  resolveSchedulerIntervalHours
} from './server/ingestion/sourcesConfig.js';
import {
  evaluateNotificationVerificationFlags
} from './server/ingestion/trustScoringEngine.js';
import {
  shouldDeleteExpiredExamNotification,
  runExpiredExamCleanupSchedulerTick,
  CleanupScheduleState
} from './server/cleanup/expiredExamCleanupHelper.js';
import {
  PRODUCTION_DB_NAME,
  STAGING_DB_NAME,
  extractMongoDatabaseName,
  maskMongoUri,
  resolveAppEnvironment,
  resolveRenderCloudIdentity,
  validateDatabaseEnvironmentIsolation,
  validateActualConnectedDatabase,
  isCleanupSchedulerAllowedInEnvironment
} from './server/db/databaseIsolation.js';
import { buildReadinessStatus } from './server/health/readiness.js';
import { getKolkataToday } from './src/utils/notificationDateHelper.js';
import {
  escapeHtml,
  safeJsonLdStringify,
  resolveQueryRedirect,
  resolveRouteSeo
} from './src/data/seoRoutesConfig.js';
import {
  ONLINE_PAYMENT_ENABLED,
  ONLINE_PAYMENT_POLICY,
  PAYMENT_DISABLED_NOTICE_EN,
  PAYMENT_DISABLED_NOTICE_TA,
  STAGING_PAYMENT_WARNING_EN,
  STAGING_PAYMENT_WARNING_TA,
  sanitizePublicLiveQueueSettings
} from './src/utils/paymentSafety.js';

if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}

dotenv.config();

// --- PRODUCTION ENVIRONMENT & SECURITY CONFIGURATION VALIDATION ---
const isProd = process.env.NODE_ENV === 'production';

function validateProductionSecurityEnvironment() {
  if (!isProd) {
    return; // Development mode allows explicit local test defaults
  }

  const requiredVariables = [
    'MONGODB_URI',
    'DOCUMENT_ENCRYPTION_SECRET',
    'CUSTOMER_AUTH_SECRET',
    'OTP_SALT'
  ];

  const missingVariables = requiredVariables.filter((varName) => {
    const val = process.env[varName];
    return !val || typeof val !== 'string' || val.trim().length === 0;
  });

  if (missingVariables.length > 0) {
    console.error('\n=============================================================');
    console.error('🚨 [FATAL CONFIGURATION ERROR] REFUSING PRODUCTION SERVER STARTUP');
    console.error('=============================================================');
    console.error('The following REQUIRED security environment variables are MISSING:');
    missingVariables.forEach((name) => console.error(`   ❌ ${name}`));
    console.error('\nProduction security policy strictly prohibits running with missing');
    console.error('or hardcoded fallback secrets. Please configure these variables in');
    console.error('your Render / hosting environment dashboard and restart.');
    console.error('=============================================================\n');
    process.exit(1);
  }
}

validateProductionSecurityEnvironment();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI || (isProd ? '' : 'mongodb://127.0.0.1:27017/akesevai_dev');

// Security: Disable x-powered-by banner
app.disable('x-powered-by');

// Security Headers Middleware (Production Hardened)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self' http: https: data: blob: 'unsafe-inline' 'unsafe-eval'; " +
    "img-src 'self' data: blob: https: http:; " +
    "font-src 'self' data: https://fonts.gstatic.com https:; " +
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https:; " +
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https: blob:; " +
    "connect-src 'self' http: https: ws: wss: data: blob:; " +
    "frame-ancestors 'self';"
  );
  next();
});

// Middleware
const rawAllowedOrigins = String(process.env.ALLOWED_ORIGINS || '').trim();
const rawAllowedOriginsExtra = String(process.env.ALLOWED_ORIGINS_EXTRA || '').trim();
const rawAllowedOriginSuffixes = String(process.env.ALLOWED_ORIGIN_SUFFIXES || '').trim();
const allowedOriginPatterns = [
  ...(rawAllowedOrigins ? rawAllowedOrigins.split(',') : []),
  ...(rawAllowedOriginsExtra ? rawAllowedOriginsExtra.split(',') : []),
  ...(rawAllowedOriginSuffixes ? rawAllowedOriginSuffixes.split(',') : [])
].map((entry) => entry.trim()).filter(Boolean);

const SAFE_CORS_HOST_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

const matchesAllowedCorsOrigin = (origin, rawPattern) => {
  const cleanOrigin = String(origin || '').trim().replace(/\/+$/, '');
  const pattern = String(rawPattern || '').trim().replace(/\/+$/, '');
  if (!cleanOrigin || !pattern) return false;
  if (pattern === '*') return true;
  if (cleanOrigin === pattern) return true;

  let parsedOrigin;
  try {
    parsedOrigin = new URL(cleanOrigin);
  } catch {
    return false;
  }
  if (parsedOrigin.protocol !== 'https:' && parsedOrigin.protocol !== 'http:') return false;
  const host = parsedOrigin.hostname.toLowerCase();
  if (!host || !SAFE_CORS_HOST_RE.test(host)) return false;

  // 1. Scheme + subdomain wildcard: "https://*.example.com" or "http://*.example.com"
  if (pattern.startsWith('https://*.') || pattern.startsWith('http://*.')) {
    const expectedProto = pattern.startsWith('https://') ? 'https:' : 'http:';
    const suffix = pattern.slice(expectedProto.length + 4).toLowerCase(); // strip "https://*."
    if (!suffix || !suffix.includes('.')) return false;
    return parsedOrigin.protocol === expectedProto && (host === suffix || host.endsWith(`.${suffix}`));
  }

  // 2. Scheme + single-wildcard host pattern (e.g. "https://akesevai-w9pv-*-akesevaipalanis-projects.vercel.app")
  if (/^https?:\/\/[^/]*\*[^/]*$/i.test(pattern)) {
    const expectedProto = pattern.toLowerCase().startsWith('https://') ? 'https:' : 'http:';
    const hostPattern = pattern.slice(expectedProto.length + 2).toLowerCase();
    const parts = hostPattern.split('*');
    if (parts.length !== 2) return false;
    const [prefix, suffix] = parts;
    if (!suffix || !suffix.includes('.')) return false;
    return (
      parsedOrigin.protocol === expectedProto &&
      host.startsWith(prefix) &&
      host.endsWith(suffix) &&
      host.length >= prefix.length + suffix.length
    );
  }

  // 3. Bare HTTPS host suffix (for ALLOWED_ORIGIN_SUFFIXES, e.g. "-akesevaipalanis-projects.vercel.app")
  if (!pattern.includes('://') && !pattern.includes('/') && !pattern.includes('*')) {
    const suffix = pattern.toLowerCase();
    if (!suffix.includes('.')) return false;
    if (parsedOrigin.protocol !== 'https:') return false;
    if (suffix.startsWith('-') || suffix.startsWith('.')) {
      return host.endsWith(suffix) && host.length > suffix.length;
    }
    return host === suffix || host.endsWith(`.${suffix}`);
  }

  return false;
};

app.use(
  allowedOriginPatterns.length > 0
    ? cors({
        origin: (origin, callback) => {
          if (!origin) return callback(null, true);
          const ok = allowedOriginPatterns.some((pattern) => matchesAllowedCorsOrigin(origin, pattern));
          if (ok) return callback(null, true);
          const corsErr = new Error('CORS_ORIGIN_NOT_ALLOWED');
          corsErr.status = 403;
          corsErr.code = 'CORS_ORIGIN_NOT_ALLOWED';
          return callback(corsErr);
        }
      })
    : cors()
);
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// --- In-Memory Rate Limiting Helper ---
const rateLimitStore = new Map();
const createRateLimiter = ({ windowMs = 60 * 1000, max = 100, message = 'Too many requests, please try again later.' }) => {
  return (req, res, next) => {
    const ip = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
    const key = `${req.baseUrl || req.path}:${ip}`;
    const now = Date.now();

    const record = rateLimitStore.get(key) || { count: 0, resetAt: now + windowMs };
    if (now > record.resetAt) {
      record.count = 0;
      record.resetAt = now + windowMs;
    }

    record.count += 1;
    rateLimitStore.set(key, record);

    if (record.count > max) {
      const retryAfter = Math.ceil((record.resetAt - now) / 1000);
      res.setHeader('Retry-After', retryAfter);
      return res.status(429).json({
        success: false,
        error: 'RATE_LIMIT_EXCEEDED',
        message,
        retryAfter
      });
    }
    next();
  };
};

// Periodic Rate Limit Cleanup (every 10 minutes)
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateLimitStore.entries()) {
    if (now > v.resetAt) rateLimitStore.delete(k);
  }
}, 10 * 60 * 1000).unref?.();

// Specific Rate Limiters
const otpSendLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 8, message: 'Too many OTP requests. Please wait a few minutes before trying again.' });
const otpVerifyLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 15, message: 'Too many verification attempts. Please request a new OTP.' });
const customerAuthLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 20, message: 'Too many authentication attempts. Please wait a few minutes before trying again.' });
const tokenRequestLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20, message: 'Too many token requests. Please slow down.' });
const publicTrackerLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30, message: 'Too many tracking requests. Please slow down.' });
const apiGeneralLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 400, message: 'Request limit reached. Please try again in a moment.' });

// URL Safety Validators (Strict allowlist against javascript:, vbscript:, data:text/html, SVG XSS, and file: schemes)
const isSafeUrl = (urlStr) => {
  if (!urlStr) return true;
  if (typeof urlStr !== 'string') return false;
  const trimmed = urlStr.trim();
  if (!trimmed) return true;
  if (/[\u0000-\u001F\u007F\\]/.test(trimmed)) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const isSafeAdImageUrl = (urlStr) => {
  if (typeof urlStr !== 'string') return false;
  const trimmed = urlStr.trim();
  if (!trimmed || /[\u0000-\u001F\u007F\\]/.test(trimmed)) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || (!isProd && parsed.protocol === 'http:');
  } catch {
    return false;
  }
};

// Apply General Rate Limiter across /api
app.use('/api', apiGeneralLimiter);

// --- MONGOOSE SCHEMAS & MODELS ---

// 1. Customer Schema
const customerSchema = new mongoose.Schema({
  phone: { type: String, required: true, unique: true, index: true },
  name: { type: String, default: 'Customer' },
  dob: { type: String, default: '' },
  aadhaarNo: { type: String, default: '' },
  passwordHash: { type: String, default: '' },
  passwordSalt: { type: String, default: '' },
  activeSessionTokens: { type: [String], default: [] },
  revokedSessionTokens: { type: [String], default: [] },
  passwordChangedAt: { type: Date, default: null },
  profile: { type: Object, default: {} },
  applications: { type: Array, default: [] },
  documents: { type: Array, default: [] },
  lastToken: { type: Object, default: null },
  updatedAt: { type: Date, default: Date.now }
});

// 2. Application Schema
const applicationSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  phone: { type: String, default: '' },
  applicantName: { type: String, default: 'Applicant' },
  service: { type: String, default: 'e-Sevai Service' },
  currentStage: { type: Number, default: 1 },
  stage: { type: Number, default: 1 },
  statusLabel: { type: String, default: 'Step 1: Application Received' },
  remarks: { type: String, default: '' },
  requirements: { type: Array, default: [] },
  updatedAt: { type: Date, default: Date.now }
});

// 3. Document Schema
const documentSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  applicationId: { type: String, default: '' },
  customerPhone: { type: String, default: '' },
  name: { type: String, default: 'Document' },
  requirement: { type: String, default: '' },
  type: { type: String, default: '' },
  url: { type: String, default: '' },
  data: { type: String, default: '' },
  contentHash: { type: String, default: '', index: true },
  clientRequestId: { type: String, default: '', index: true },
  uploadedAt: { type: Date, default: Date.now }
});

// 4. Token Schema
const tokenSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  tokenNo: { type: String, default: '' },
  customerName: { type: String, default: '' },
  phone: { type: String, default: '' },
  service: { type: String, default: '' },
  date: { type: String, default: '' },
  slot: { type: String, default: '' },
  amount: { type: Number, default: 50 },
  paymentStatus: { type: String, default: 'PENDING_VERIFICATION' }, // 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED'
  utr: { type: String, default: '' },
  status: { type: String, default: 'PAYMENT PENDING' }, // 'PAYMENT PENDING' | 'CHECKED-IN / VERIFIED' | 'REJECTED'
  rejectionReason: { type: String, default: '' },
  verifiedAt: { type: Date },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Database-level unique UTR constraint across active and pending payment records
// Note: MongoDB rejects mixing `sparse` with `partialFilterExpression` AND rejects `$ne` inside partial indexes (code 67).
tokenSchema.index(
  { utr: 1 },
  { unique: true, partialFilterExpression: { utr: { $gt: '' }, paymentStatus: { $in: ['PENDING_VERIFICATION', 'VERIFIED'] } } }
);

// 5. Deleted Customer Schema
const deletedCustomerSchema = new mongoose.Schema({
  phone: { type: String, required: true, unique: true, index: true },
  deletedAt: { type: Date, default: Date.now }
});

// 6. Comprehensive Notification Schema
const notificationSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true, index: true },
  category: { type: String, default: 'banking', index: true }, // 'banking' | 'upsc' | 'ssc' | 'railway' | 'tnpsc' | 'police_defence' | 'teaching' | 'medical' | 'entrance' | 'psu' | 'other'
  organization: { type: String, default: 'Official Government / Exam Authority' },
  service: { type: String, required: true },
  postName: { type: String, default: '' },
  qualification: { type: String, default: 'Refer Official Notification' },
  ageLimit: { type: String, default: 'Refer Official Notification' },
  posts: { type: String, default: 'Not Specified' },
  openingDate: { type: String, default: '' },
  closingDate: { type: String, default: '' },
  extendedClosingDate: { type: String, default: '' },
  revisedClosingDate: { type: String, default: '' },
  originalClosingDate: { type: String, default: '' },
  admitCardDate: { type: String, default: '' },
  admitCardUrl: { type: String, default: '' },
  examDate: { type: String, default: 'To Be Announced' },
  examLifecycleStatus: { type: String, default: '', index: true }, // 'EXAM_UPCOMING' | 'EXAM_COMPLETED' | 'EXAM_POSTPONED' | 'EXAM_CANCELLED' | 'EXAM_DATE_NOT_ANNOUNCED'
  answerKeyDate: { type: String, default: '' },
  answerKeyUrl: { type: String, default: '' },
  resultDate: { type: String, default: '' },
  resultUrl: { type: String, default: '' },
  verifiedResultLink: { type: String, default: '' },
  resultPending: { type: Boolean, default: false, index: true },
  resultPublished: { type: Boolean, default: false },
  resultVerified: { type: Boolean, default: false },
  resultHistory: { type: [Object], default: [] },
  lifecycleStatus: { type: String, default: '', index: true }, // APPLICATION_OPEN | APPLICATION_CLOSED | EXAM_SCHEDULED | EXAM_COMPLETED_RESULT_AWAITED | RESULT_PUBLISHED | CANCELLED | POSTPONED
  isArchived: { type: Boolean, default: false, index: true },
  archivedAt: { type: Date, default: null },
  archivedBy: { type: String, default: '' },
  archiveReason: { type: String, default: '' },
  preArchiveState: { type: Object, default: null },
  restoredAt: { type: Date, default: null },
  restoredBy: { type: String, default: '' },
  postponedReason: { type: String, default: '' },
  cancelledReason: { type: String, default: '' },
  lastVerifiedAt: { type: Date, default: null },
  updateCategory: { type: String, default: '' }, // 'date_correction' | 'deadline_extension' | 'result_announcement' | 'answer_key' | 'admit_card' | 'vacancy_update' | 'postponement' | 'cancellation' | 'corrigendum'
  updateEvidence: { type: Object, default: null },
  applicationFee: { type: String, default: 'Refer Official Notification' },
  notificationDate: { type: String, default: '' },
  importantDetails: { type: String, default: '' },
  detailsLink: { type: String, default: '' },
  applyLink: { type: String, default: '' },
  isVerified: { type: Boolean, default: false },
  sourceIntegrityVerified: { type: Boolean, default: false, index: true },
  applicationDatesVerified: { type: Boolean, default: false, index: true },
  vacanciesVerified: { type: Boolean, default: false },
  hasSourceIntegrityIssue: { type: Boolean, default: false },
  needsOfficialSource: { type: Boolean, default: false },
  evidenceClassification: { type: String, default: '' },
  officialNotificationNumber: { type: String, default: '' },
  officialNotificationUrl: { type: String, default: '' },
  officialPdfUrl: { type: String, default: '' },
  sourcePublishedDate: { type: String, default: '' },
  evidenceVerifiedAt: { type: Date, default: null },
  verifiedBy: { type: String, default: '' },
  isThirdParty: { type: Boolean, default: false },
  sourceType: { type: String, default: '' },
  isOfficialSourceVerified: { type: Boolean, default: false },
  isExpired: { type: Boolean, default: false },
  isLegacy: { type: Boolean, default: false },
  auditNote: { type: String, default: '' },
  source: { type: String, default: 'Official Govt Portal' },
  isNew: { type: Boolean, default: true },
  status: { type: String, default: 'active' }, // 'active' | 'expired' | 'upcoming'

  // Phase 1 Automatic Ingestion Foundation & Safety Metadata
  sourceKey: { type: String, default: '', index: true },
  noticeType: { type: String, default: 'unknown' },
  ingestionStatus: { type: String, default: 'published', index: true }, // 'published' | 'pending_review' | 'quarantined' | 'rejected'
  sourceUrl: { type: String, default: '' },
  notificationNo: { type: String, default: '' },
  sourcePublishedAt: { type: String, default: '' },
  firstDetectedAt: { type: Date, default: null },
  lastScrapedAt: { type: Date, default: null },
  ingestionSource: { type: String, default: 'manual_admin' }, // 'manual_admin' | 'verified_master_feed' | 'scraper_tnpsc' | etc.
  ingestionError: { type: String, default: '' },
  fingerprint: { type: String, default: '', index: true },
  identityFingerprint: { type: String, default: '', index: true },
  contentHash: { type: String, default: '', index: true },

  // Phase 1 Trust Scoring, Verification, Corrigendum & Write-Fencing Metadata
  trustScore: { type: Number, default: 100 },
  trustTier: { type: String, default: 'high' },
  trustBreakdown: { type: Object, default: {} },
  autoPublished: { type: Boolean, default: false },
  docVerificationStatus: { type: String, default: '' },
  docVerificationReason: { type: String, default: '' },
  quarantineReason: { type: String, default: '' },
  quarantineHistory: { type: [Object], default: [] },
  hasCorrigendum: { type: Boolean, default: false },
  corrigendumSummary: { type: String, default: '' },
  corrigendumDetectedAt: { type: Date, default: null },
  corrigendumResolved: { type: Boolean, default: false },
  mergingClaimedAt: { type: Date, default: null },
  mergingClaimToken: { type: String, default: '' },
  approvalQueueState: { type: String, default: '' }, // 'PENDING' | 'UPDATE_REVIEW_PENDING' | 'QUARANTINED' | 'APPROVED' | 'REJECTED'
  parentNotificationId: { type: String, default: '' },
  changedFields: { type: [String], default: [] },
  previousValuesSnapshot: { type: Object, default: null },
  proposedFields: { type: Object, default: null },
  closedAt: { type: Date, default: null },
  autoClosedReason: { type: String, default: '' },
  revisionCount: { type: Number, default: 0 },
  revisionHistory: { type: [Object], default: [] },
  rejectedAt: { type: Date, default: null },
  rejectedReason: { type: String, default: '' },
  rejectedContentHash: { type: String, default: '' },
  manualOverrideLock: { type: Boolean, default: false },
  publishRunId: { type: String, default: '', index: true },
  originJobId: { type: String, default: '' },
  originFencingToken: { type: Number, default: 0 },
  lastWriteFencingToken: { type: Number, default: 0 },
  lastIngestedJobId: { type: String, default: '' },

  updatedAt: { type: Date, default: Date.now }
}, { suppressReservedKeysWarning: true });

notificationSchema.index({ ingestionStatus: 1, updatedAt: -1 });
notificationSchema.index({ sourceKey: 1, notificationNo: 1 });

// 11. Durable Ingestion Job Queue & Checkpoints Schema (No active TTL deletion)
const ingestionJobSchema = new mongoose.Schema({
  jobId: { type: String, required: true, unique: true, index: true },
  triggerType: { type: String, default: 'manual_admin' },
  status: { type: String, default: 'pending', index: true }, // 'pending' | 'running' | 'completed' | 'completed_with_errors' | 'failed'
  dryRun: { type: Boolean, default: false },
  sourceKeyFilter: { type: String, default: '' },
  ownerRunId: { type: String, default: '' },
  fencingToken: { type: Number, default: null },
  attemptCount: { type: Number, default: 0 },
  maxAttempts: { type: Number, default: 3 },
  currentSourceKey: { type: String, default: '' },
  sourceQueue: { type: [Object], default: [] },
  summary: { type: Object, default: {} },
  errors: { type: [String], default: [] },
  startedAt: { type: Date, default: null },
  heartbeatAt: { type: Date, default: null, index: true },
  leaseExpiresAt: { type: Date, default: null, index: true },
  lastResumedAt: { type: Date, default: null },
  lastRecoveredAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now, index: true }
}, { collection: 'ingestion_jobs', suppressReservedKeysWarning: true });

// 12. Distributed Ingestion Lock Schema (STRICTLY NO TTL DELETION — preserves monotonic fencingToken)
const ingestionLockSchema = new mongoose.Schema({
  lockKey: { type: String, required: true, unique: true, default: 'global_notification_ingestion' },
  fencingToken: { type: Number, required: true, default: 0 },
  ownerRunId: { type: String, default: null },
  ownerInstance: { type: String, default: '' },
  acquiredAt: { type: Date, default: null },
  heartbeatAt: { type: Date, default: null },
  leaseExpiresAt: { type: Date, default: null },
  releasedAt: { type: Date, default: null }
}, { collection: 'ingestion_locks' });

// 13. Persistent Per-Source Health & Latency Telemetry Schema
const ingestionSourceHealthSchema = new mongoose.Schema({
  sourceKey: { type: String, required: true, unique: true, index: true },
  sourceName: { type: String, default: '' },
  category: { type: String, default: '' },
  coverageTier: { type: String, default: 'national_state' },
  districtId: { type: String, default: '' },
  url: { type: String, default: '' },
  homepage: { type: String, default: '' },
  enabled: { type: Boolean, default: true },
  lastAttemptAt: { type: Date, default: null },
  lastSuccessAt: { type: Date, default: null, index: true },
  lastFailureAt: { type: Date, default: null },
  lastStatus: { type: String, default: 'never_run' },
  lastError: { type: String, default: '' },
  lastFailureCode: { type: String, default: '' },
  lastHttpStatus: { type: Number, default: null },
  lastDurationMs: { type: Number, default: 0 },
  lastItemsExtracted: { type: Number, default: 0 },
  lastInserted: { type: Number, default: 0 },
  lastUpdated: { type: Number, default: 0 },
  lastDuplicatesSkipped: { type: Number, default: 0 },
  lastQuarantined: { type: Number, default: 0 },
  lastInvalidDateCount: { type: Number, default: 0 },
  lastRunId: { type: String, default: '' },
  lastJobId: { type: String, default: '' },
  lastCountedJobId: { type: String, default: '' },
  lastWriteFencingToken: { type: Number, default: 0 },
  consecutiveFailures: { type: Number, default: 0 },
  totalRuns: { type: Number, default: 0 },
  totalSuccesses: { type: Number, default: 0 },
  totalFailures: { type: Number, default: 0 },
  recentRuns: { type: [Object], default: [] },
  updatedAt: { type: Date, default: Date.now }
}, { collection: 'ingestion_source_health' });

// 14. Ingestion Run History Logs Schema (30-Day Bounded TTL)
const ingestionRunLogSchema = new mongoose.Schema({
  runId: { type: String, required: true, unique: true, index: true },
  jobId: { type: String, default: '' },
  fencingToken: { type: Number, default: 0 },
  triggerType: { type: String, default: 'manual_admin' },
  status: { type: String, default: 'completed' },
  startedAt: { type: Date, default: Date.now, index: true },
  completedAt: { type: Date, default: Date.now },
  durationMs: { type: Number, default: 0 },
  sourcesAttempted: { type: Number, default: 0 },
  sourcesSucceeded: { type: Number, default: 0 },
  sourcesFailed: { type: Number, default: 0 },
  autoPublishedCount: { type: Number, default: 0 },
  pendingReviewCount: { type: Number, default: 0 },
  quarantinedCount: { type: Number, default: 0 },
  corrigendaUpdatedCount: { type: Number, default: 0 },
  duplicatesSkipped: { type: Number, default: 0 },
  rejectedSkipped: { type: Number, default: 0 },
  errors: { type: [String], default: [] },
  createdAt: { type: Date, default: Date.now, index: { expires: 2592000 } } // 30-day TTL on run logs ONLY
}, { collection: 'ingestion_run_logs', suppressReservedKeysWarning: true });

// 7. OTP Authentication Schema with 5-minute TTL auto-expiration & single-use verified token binding
// Note: phone carries unique: true to guarantee at most one active OTP/verification session per phone.
// Hosted DB deployment note: ensure existing otpsessions contain no duplicate phone docs before index sync.
const otpSchema = new mongoose.Schema({
  phone: { type: String, required: true, unique: true, index: true },
  otpHash: { type: String, default: '' },
  otpConsumed: { type: Boolean, default: false },
  purpose: { type: String, default: 'register' }, // 'register' | 'reset_password' | 'track'
  expiresAt: { type: Date, required: true, index: { expires: 0 } }, // MongoDB TTL Index: automatically purged when expired
  attempts: { type: Number, default: 0 },
  maxAttempts: { type: Number, default: 3 },
  lastSentAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
  verifiedToken: { type: String, default: null },
  verifiedTokenHash: { type: String, default: null, index: true },
  verifiedPurpose: { type: String, default: null },
  verifiedAt: { type: Date, default: null },
  verifiedExpiresAt: { type: Date, default: null },
  verifiedConsumed: { type: Boolean, default: false },
  consumedAt: { type: Date, default: null }
});

// 8. Responsive Advertisement Banners Schema
const advertisementSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  imageUrl: { type: String, required: true },
  aspectRatio: { type: String, default: 'auto' }, // '16/9' | '21/9' | '4/3' | '1/1' | 'auto'
  targetUrl: { type: String, default: '' },
  badge: { type: String, default: 'Special Announcement' },
  status: { type: String, default: 'active' }, // 'active' | 'inactive'
  order: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// 9. Live Center Settings Schema (Multi-Device Cloud Sync for Status, Wait Time & UPI ID)
const centerSettingsSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'live_queue_settings' },
  status: { type: String, default: 'open' },
  queueCount: { type: String, default: '3' },
  waitTime: { type: String, default: '5-10' },
  openTime: { type: String, default: 'திங்கள் - சனி காலை 10:00 - இரவு 8:00' },
  statusText: { type: String, default: '🟢 மையம் திறந்துள்ளது (Open Now)' },
  closedNotice: { type: String, default: 'மையம் தற்போது மூடப்பட்டுள்ளது' },
  upiId: { type: String, default: '' },
  updatedAt: { type: Date, default: Date.now }
}, { strict: false });

// 10. Admin Authentication & Credential Schema
const adminAuthSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, default: 'admin' },
  passwordHash: { type: String, required: true },
  passwordSalt: { type: String, required: true },
  activeSessionTokens: { type: [String], default: [] },
  updatedAt: { type: Date, default: Date.now },
  passwordChangedAt: { type: Date, default: Date.now }
});

// Models
const Customer = mongoose.model('Customer', customerSchema);
const Application = mongoose.model('Application', applicationSchema);
const DocumentModel = mongoose.model('Document', documentSchema);
const Token = mongoose.model('Token', tokenSchema);
const DeletedCustomer = mongoose.model('DeletedCustomer', deletedCustomerSchema);
const Notification = mongoose.model('Notification', notificationSchema);
const OtpSession = mongoose.model('OtpSession', otpSchema);
const Advertisement = mongoose.model('Advertisement', advertisementSchema);
const CenterSettings = mongoose.models.CenterSettings || mongoose.model('CenterSettings', centerSettingsSchema);
const AdminAuth = mongoose.models.AdminAuth || mongoose.model('AdminAuth', adminAuthSchema);
const IngestionJob = mongoose.models.IngestionJob || mongoose.model('IngestionJob', ingestionJobSchema);
const IngestionLock = mongoose.models.IngestionLock || mongoose.model('IngestionLock', ingestionLockSchema);
const IngestionSourceHealth = mongoose.models.IngestionSourceHealth || mongoose.model('IngestionSourceHealth', ingestionSourceHealthSchema);
const IngestionRunLog = mongoose.models.IngestionRunLog || mongoose.model('IngestionRunLog', ingestionRunLogSchema);

// Explicit Mongoose index build error visibility (prevents silent Error 85 / 11000 failures during startup)
for (const [modelLabel, modelRef] of [
  ['OtpSession', OtpSession],
  ['Notification', Notification],
  ['Customer', Customer],
  ['Token', Token]
]) {
  if (modelRef && typeof modelRef.on === 'function') {
    modelRef.on('index', (err) => {
      if (err) {
        console.error(`🚨 [MongoDB Index Error] ${modelLabel} index sync failed (code=${err.code ?? 'UNKNOWN'}): ${err.message}`);
      }
    });
  }
}

// MASTER VERIFIED ALL-INDIA & TAMIL NADU GOVT EXAM NOTIFICATIONS REGISTRY
const VERIFIED_ALL_EXAM_NOTIFICATIONS = [
  // --- 1. 🏛️ CENTRAL GOVERNMENT & UPSC ---
  {
    id: 'upsc-cse-2026',
    category: 'upsc',
    organization: 'Union Public Service Commission (UPSC)',
    service: 'UPSC Civil Services Examination (IAS / IPS / IFS) 2026',
    postName: 'Indian Administrative Service (IAS), IPS, IFS & Central Group A Services',
    qualification: 'Bachelor’s Degree in any stream from a recognized University',
    ageLimit: '21 - 32 Years (Relaxation for OBC/SC/ST)',
    posts: '1056+ Posts',
    openingDate: '01/08/2026',
    closingDate: '30/11/2026',
    examDate: '25/11/2026 (Prelims) & 19/02/2027 (Mains)',
    applicationFee: '₹100 (Female/SC/ST/PwBD Exempted)',
    notificationDate: '01/08/2026',
    importantDetails: 'Premier All India Civil Services • Prelims, Mains & Personality Test • Central Cadre',
    detailsLink: 'https://upsc.gov.in/examinations/active-exams',
    applyLink: 'https://upsconline.nic.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official UPSC Examination Portal (upsc.gov.in)',
    isNew: true,
    status: 'active'
  },
  {
    id: 'upsc-cds-ii-2026',
    category: 'upsc',
    organization: 'Union Public Service Commission (UPSC)',
    service: 'UPSC Combined Defence Services (CDS Examination II) 2026',
    postName: 'IMA, INA, Air Force Academy & Officers Training Academy (OTA)',
    qualification: 'Degree of a recognized University / B.E for Naval & Air Force',
    ageLimit: '19 - 25 Years',
    posts: '459 Posts',
    openingDate: '01/08/2026',
    closingDate: '15/12/2026',
    examDate: '01/12/2026',
    applicationFee: '₹200 (Female/SC/ST Exempted)',
    notificationDate: '01/08/2026',
    importantDetails: 'Direct Commissioned Officer Recruitment in Indian Armed Forces • Written Exam + SSB',
    detailsLink: 'https://upsc.gov.in/',
    applyLink: 'https://upsconline.nic.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'UPSC Official CDS Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'upsc-nda-na-2026',
    category: 'upsc',
    organization: 'Union Public Service Commission (UPSC)',
    service: 'UPSC NDA & NA (National Defence Academy) Examination 2026',
    postName: 'Army, Navy and Air Force Wings of NDA and 10+2 Cadet Entry Scheme (INAC)',
    qualification: '12th Class Pass of the 10+2 pattern of School Education (Physics & Maths for Navy/Air Force)',
    ageLimit: '16.5 - 19.5 Years (Unmarried Male/Female)',
    posts: '400 Posts',
    openingDate: '10/08/2026',
    closingDate: '20/11/2026',
    examDate: 'December 2026',
    applicationFee: '₹100 (SC/ST/Female Exempted)',
    notificationDate: '10/08/2026',
    importantDetails: 'Prestigious Tri-Services Officer Academy • Khadakwasla Pune Training',
    detailsLink: 'https://upsc.gov.in/',
    applyLink: 'https://upsconline.nic.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official UPSC NDA Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'upsc-capf-ac-2026',
    category: 'upsc',
    organization: 'Union Public Service Commission (UPSC)',
    service: 'UPSC CAPF (Assistant Commandants) Recruitment 2026',
    postName: 'Assistant Commandants (AC) in BSF, CRPF, CISF, ITBP, SSB',
    qualification: 'Bachelor’s degree in any discipline from a recognized university',
    ageLimit: '20 - 25 Years (OBC 28, SC/ST 30)',
    posts: '506 Posts',
    openingDate: '15/08/2026',
    closingDate: '10/12/2026',
    examDate: 'January 2027',
    applicationFee: '₹200 (Female/SC/ST Exempted)',
    notificationDate: '15/08/2026',
    importantDetails: 'Direct Group-A Gazetted Officer in Central Paramilitary Forces • Level 10 Pay Matrix',
    detailsLink: 'https://upsc.gov.in/',
    applyLink: 'https://upsconline.nic.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official UPSC Examination Portal',
    isNew: true,
    status: 'active'
  },

  // --- 2. 📑 STAFF SELECTION COMMISSION (SSC) ---
  {
    id: 'ssc-cgl-2026',
    category: 'ssc',
    organization: 'Staff Selection Commission (SSC)',
    service: 'SSC CGL (Combined Graduate Level) Examination 2026',
    postName: 'Assistant Section Officer (ASO), Income Tax Inspector, GST Inspector, Sub Inspector (CBI)',
    qualification: 'Bachelor’s Degree from a recognized University or equivalent',
    ageLimit: '18 - 30 / 32 Years',
    posts: '17727 Posts',
    openingDate: '10/08/2026',
    closingDate: '25/11/2026',
    examDate: '09/12/2026 to 26/12/2026 (Tier-I)',
    applicationFee: '₹100 (Women, SC, ST, ESM Exempted)',
    notificationDate: '10/08/2026',
    importantDetails: 'Group B & C Central Ministries Postings • Computer Based Exam Tier I & II',
    detailsLink: 'https://ssc.gov.in/',
    applyLink: 'https://ssc.gov.in/login',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official Staff Selection Commission (ssc.gov.in)',
    isNew: true,
    status: 'active'
  },
  {
    id: 'ssc-chsl-2026',
    category: 'ssc',
    organization: 'Staff Selection Commission (SSC)',
    service: 'SSC CHSL (Combined Higher Secondary 10+2 Level) 2026',
    postName: 'Lower Division Clerk (LDC), Junior Secretariat Assistant (JSA), Data Entry Operator (DEO)',
    qualification: '12th Standard or equivalent from a recognized Board/University',
    ageLimit: '18 - 27 Years',
    posts: '3712 Posts',
    openingDate: '15/08/2026',
    closingDate: '10/12/2026',
    examDate: '15/12/2026 to 22/12/2026',
    applicationFee: '₹100 (SC/ST/Women Free)',
    notificationDate: '15/08/2026',
    importantDetails: 'All India Central Govt Offices & Ministries Posting • Tier 1 & 2 Computer Test',
    detailsLink: 'https://ssc.gov.in/',
    applyLink: 'https://ssc.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official SSC Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'ssc-mts-havaldar-2026',
    category: 'ssc',
    organization: 'Staff Selection Commission (SSC)',
    service: 'SSC MTS (Multi-Tasking Staff) & Havaldar Examination 2026',
    postName: 'Multi-Tasking (Non-Technical) Staff & Havaldar in CBIC & CBN',
    qualification: '10th Class (Matriculation) from a recognized Board',
    ageLimit: '18 - 25 / 27 Years',
    posts: '9583 Posts',
    openingDate: '18/08/2026',
    closingDate: '30/11/2026',
    examDate: 'December 2026',
    applicationFee: '₹100 (SC/ST/Women Exempted)',
    notificationDate: '18/08/2026',
    importantDetails: 'Central Govt Group C Non-Gazetted Posts • Simple 10th Standard Syllabus in Tamil/English',
    detailsLink: 'https://ssc.gov.in/',
    applyLink: 'https://ssc.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official SSC MTS Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'ssc-cpo-si-2026',
    category: 'ssc',
    organization: 'Staff Selection Commission (SSC)',
    service: 'SSC CPO Sub-Inspector in Delhi Police & Central Armed Police Forces (CAPFs) 2026',
    postName: 'Sub-Inspector (Executive) in Delhi Police & Sub-Inspector (GD) in BSF, CISF, CRPF, ITBP, SSB',
    qualification: 'Bachelor’s Degree in any discipline + Valid Driving License for Delhi Police',
    ageLimit: '20 - 25 Years (OBC 28, SC/ST 30)',
    posts: '4187 Posts',
    openingDate: '12/08/2026',
    closingDate: '15/12/2026',
    examDate: 'January 2027',
    applicationFee: '₹100 (Women & SC/ST Free)',
    notificationDate: '12/08/2026',
    importantDetails: 'Direct Sub-Inspector Entry in Central Police Forces • Level 6 Pay Matrix (₹35,400 - ₹1,12,400)',
    detailsLink: 'https://ssc.gov.in/',
    applyLink: 'https://ssc.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official SSC CPO Recruitment',
    isNew: true,
    status: 'active'
  },

  // --- 3. 🏦 BANKING & FINANCE ---
  {
    id: 'bank-sbi-po-2026',
    category: 'banking',
    organization: 'State Bank of India (SBI)',
    service: 'SBI Probationary Officers (PO) Recruitment 2026',
    postName: 'Probationary Officers (PO - Scale I)',
    qualification: 'Any Bachelor’s Degree in any discipline',
    ageLimit: '21 - 30 Years',
    posts: '2000+ Posts',
    openingDate: '01/08/2026',
    closingDate: '20/11/2026',
    examDate: 'November / December 2026',
    applicationFee: '₹750 (SC/ST/PwBD Nil)',
    notificationDate: '01/08/2026',
    importantDetails: 'Official Central Recruitment • Preliminary & Mains Online Exam • Direct Scale-I Posting',
    detailsLink: 'https://sbi.co.in/web/careers/current-openings',
    applyLink: 'https://bank.sbi/careers',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official SBI Careers Portal (sbi.co.in)',
    isNew: true,
    status: 'active'
  },
  {
    id: 'bank-ibps-clerk-xiv',
    category: 'banking',
    organization: 'Institute of Banking Personnel Selection (IBPS)',
    service: 'IBPS Clerk XIV Recruitment 2026 (11 Nationalized Banks)',
    postName: 'Customer Service Associate (Clerk)',
    qualification: 'Graduation in any discipline + Computer Literacy',
    ageLimit: '20 - 28 Years',
    posts: '6128+ Posts (Tamil Nadu Vacancies Included)',
    openingDate: '05/08/2026',
    closingDate: '28/11/2026',
    examDate: '15/11/2026 & 16/11/2026',
    applicationFee: '₹850 (SC/ST/PwBD ₹175)',
    notificationDate: '05/08/2026',
    importantDetails: 'Participating: Indian Bank, Canara Bank, PNB, BOB, Union Bank, Central Bank • State Wise Merit',
    detailsLink: 'https://www.ibps.in/',
    applyLink: 'https://ibpsonline.ibps.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official IBPS Portal (ibps.in)',
    isNew: true,
    status: 'active'
  },
  {
    id: 'bank-rbi-grade-b-2026',
    category: 'banking',
    organization: 'Reserve Bank of India (RBI)',
    service: 'RBI Grade B Officers (General / DEPR / DSIM) Recruitment 2026',
    postName: 'Officers in Grade "B" (Direct Recruit)',
    qualification: 'Graduation with minimum 60% marks (50% for SC/ST) / Post Graduation 55%',
    ageLimit: '21 - 30 Years',
    posts: '94 Posts',
    openingDate: '10/08/2026',
    closingDate: '16/12/2026',
    examDate: '08/12/2026 (Phase-I) & 19/01/2027 (Phase-II)',
    applicationFee: '₹850 (SC/ST/PwBD ₹100)',
    notificationDate: '10/08/2026',
    importantDetails: 'Apex Central Bank of India • Prestigious Grade B Career • Monthly Emoluments ~₹1,16,000/-',
    detailsLink: 'https://opportunities.rbi.org.in/',
    applyLink: 'https://opportunities.rbi.org.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Reserve Bank of India (rbi.org.in)',
    isNew: true,
    status: 'active'
  },
  {
    id: 'bank-ibps-rrb-xiii',
    category: 'banking',
    organization: 'IBPS - Regional Rural Banks (Tamil Nadu Grama Bank)',
    service: 'IBPS RRB XIII Office Assistant & Officer Scale I, II, III',
    postName: 'Office Assistant (Multipurpose) & Assistant Manager (Scale-I)',
    qualification: 'Any Degree / Proficiency in Local Language (Tamil)',
    ageLimit: '18 - 28 Years (Clerk) / 18 - 30 Years (Officer Scale-I)',
    posts: '9923 Posts',
    openingDate: '01/08/2026',
    closingDate: '30/11/2026',
    examDate: '10/11/2026 to 25/11/2026',
    applicationFee: '₹850 (SC/ST ₹175)',
    notificationDate: '01/08/2026',
    importantDetails: 'Tamil Nadu Grama Bank & 42 Rural Banks • Direct Local Branch Appointment in TN',
    detailsLink: 'https://www.ibps.in/',
    applyLink: 'https://ibpsonline.ibps.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official IBPS RRB Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'bank-sbi-clerk-2026',
    category: 'banking',
    organization: 'State Bank of India (SBI)',
    service: 'SBI Junior Associates (Customer Support & Sales / Clerk) 2026',
    postName: 'Junior Associate (Clerk)',
    qualification: 'Graduation in any discipline from a recognized University',
    ageLimit: '20 - 28 Years',
    posts: '8773 Posts',
    openingDate: '15/08/2026',
    closingDate: '20/12/2026',
    examDate: 'January 2027',
    applicationFee: '₹750 (SC/ST/PwBD Nil)',
    notificationDate: '15/08/2026',
    importantDetails: 'State Bank of India Largest Public Sector Bank • Posting in Tamil Nadu & Puducherry Circles',
    detailsLink: 'https://bank.sbi/careers',
    applyLink: 'https://bank.sbi/careers',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'SBI Central Recruitment Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'bank-lic-aao-2026',
    category: 'banking',
    organization: 'Life Insurance Corporation of India (LIC)',
    service: 'LIC Assistant Administrative Officers (AAO - Generalist/IT/Chartered Accountant) 2026',
    postName: 'Assistant Administrative Officer (AAO)',
    qualification: 'Bachelor’s Degree in any discipline / B.Tech / CA for Specialists',
    ageLimit: '21 - 30 Years',
    posts: '750 Posts',
    openingDate: '10/08/2026',
    closingDate: '10/12/2026',
    examDate: 'December 2026',
    applicationFee: '₹700 (SC/ST/PwBD ₹85)',
    notificationDate: '10/08/2026',
    importantDetails: 'Premier Insurance Corporation • Basic Pay ₹53,600 + DA/HRA (~₹92,870/month)',
    detailsLink: 'https://licindia.in/careers',
    applyLink: 'https://licindia.in/careers',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official LIC India Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'bank-ibps-po-xiv',
    category: 'banking',
    organization: 'Institute of Banking Personnel Selection (IBPS)',
    service: 'IBPS PO / Management Trainee XIV Recruitment 2026',
    postName: 'Probationary Officer / Management Trainee (Scale-I)',
    qualification: 'A Degree (Graduation) in any discipline from a University recognized by Govt. of India',
    ageLimit: '20 - 30 Years (OBC 33, SC/ST 35)',
    posts: '3955 Posts',
    openingDate: '01/08/2026',
    closingDate: '28/11/2026',
    examDate: 'November 2026 (Prelims) & January 2027 (Mains)',
    applicationFee: '₹850 (SC/ST/PwBD ₹175)',
    notificationDate: '01/08/2026',
    importantDetails: '11 Public Sector Banks (Canara Bank, Indian Bank, PNB, BOB, UBI, etc.)',
    detailsLink: 'https://www.ibps.in/',
    applyLink: 'https://ibpsonline.ibps.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official IBPS PO Portal',
    isNew: true,
    status: 'active'
  },

  // --- 4. 🚆 RAILWAY (RRB / RRC) ---
  {
    id: 'rrb-alp-2026',
    category: 'railway',
    organization: 'Railway Recruitment Boards (RRB / Ministry of Railways)',
    service: 'RRB Assistant Loco Pilot (ALP) Centralized Recruitment 2026 (CEN 01/2024)',
    postName: 'Assistant Loco Pilot (Electrical / Mechanical)',
    qualification: 'Matriculation / SSLC plus ITI / Act Apprenticeship in relevant trades OR 3-Year Diploma/Degree in Engg',
    ageLimit: '18 - 33 Years (3 Years Age Relaxation Included)',
    posts: '18799 Posts (Southern Railway / Chennai Vacancies)',
    openingDate: '01/08/2026',
    closingDate: '20/11/2026',
    examDate: '25/11/2026 to 29/11/2026 (CBT-1)',
    applicationFee: '₹500 (₹400 Refunded upon CBT-1 Attendance) / SC/ST ₹250',
    notificationDate: '01/08/2026',
    importantDetails: 'Train Driver Pilot Recruitment • Level 2 Pay Matrix (Initial Pay ₹19,900/- + Running Allowance)',
    detailsLink: 'https://www.rrbchennai.gov.in/',
    applyLink: 'https://www.rrbapply.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official Railway Recruitment Board (rrbapply.gov.in)',
    isNew: true,
    status: 'active'
  },
  {
    id: 'rrb-technician-2026',
    category: 'railway',
    organization: 'Railway Recruitment Boards (RRB)',
    service: 'RRB Technician Grade I & Grade III Recruitment 2026',
    postName: 'Technician Grade I Signal & Technician Grade III (Various Trades)',
    qualification: 'Matriculation / SSLC plus ITI from recognized NCVT/SCVT or Diploma/Degree in Engg',
    ageLimit: '18 - 33 / 36 Years (3 Years Age Relaxation Included)',
    posts: '14298 Posts',
    openingDate: '01/08/2026',
    closingDate: '08/12/2026',
    examDate: 'December 2026 / January 2027',
    applicationFee: '₹500 (₹400 Refundable after CBT) / SC/ST ₹250',
    notificationDate: '01/08/2026',
    importantDetails: 'Southern Railway & ICF Perambur Openings • Computer Based Test + Trade Test',
    detailsLink: 'https://www.rrbchennai.gov.in/',
    applyLink: 'https://www.rrbapply.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official RRB Recruitment Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'rrb-ntpc-2026',
    category: 'railway',
    organization: 'Railway Recruitment Boards (RRB)',
    service: 'RRB NTPC (Non-Technical Popular Categories - Graduate & Undergraduate) 2026',
    postName: 'Station Master, Goods Train Manager, Senior Commercial cum Ticket Clerk, Junior Clerk',
    qualification: '12th Pass (Undergraduate) / Any Degree (Graduate Posts)',
    ageLimit: '18 - 33 / 36 Years',
    posts: '11558 Posts',
    openingDate: '10/08/2026',
    closingDate: '13/12/2026',
    examDate: 'January / February 2027',
    applicationFee: '₹500 (₹400 Refundable) / SC/ST ₹250',
    notificationDate: '10/08/2026',
    importantDetails: 'Prestigious Railway Station Operations & Commercial Jobs • CBT 1 & 2 Exam',
    detailsLink: 'https://www.rrbchennai.gov.in/',
    applyLink: 'https://www.rrbapply.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'RRB Chennai & Central Railways',
    isNew: true,
    status: 'active'
  },
  {
    id: 'rrb-group-d-2026',
    category: 'railway',
    organization: 'Railway Recruitment Cell (RRC Southern Railway)',
    service: 'RRC Southern Railway Level-1 / Group D Recruitment 2026',
    postName: 'Track Maintainer Grade IV, Pointsman, Assistant Workshop, Electrical/Mechanical Helper',
    qualification: '10th Pass (Matriculation) OR ITI from institutions recognized by NCVT/SCVT',
    ageLimit: '18 - 33 Years (OBC 36, SC/ST 38)',
    posts: '32000+ Posts (Southern Railway / Chennai Division)',
    openingDate: '15/08/2026',
    closingDate: '25/12/2026',
    examDate: 'February 2027',
    applicationFee: '₹500 (₹400 Refundable) / SC/ST ₹250',
    notificationDate: '15/08/2026',
    importantDetails: 'Permanent Central Railway Jobs in Tamil Nadu • Written CBT + Physical Efficiency Test (PET)',
    detailsLink: 'https://www.rrcmas.in/',
    applyLink: 'https://www.rrcmas.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official RRC Southern Railway Chennai',
    isNew: true,
    status: 'active'
  },

  // --- 5. 🌴 TNPSC & TAMIL NADU GOVERNMENT ---
  {
    id: 'tnpsc-group-4-2026',
    category: 'tnpsc',
    organization: 'Tamil Nadu Public Service Commission (TNPSC)',
    service: 'TNPSC Group 4 & VAO (Village Administrative Officer) Recruitment 2026',
    postName: 'VAO, Junior Assistant, Typist, Steno-Typist, Bill Collector (Grade-I), Forest Guard',
    qualification: 'SSLC (10th Standard Pass) with eligibility for higher secondary admission',
    ageLimit: '18 - 37 Years (BC/MBC 34, SC/ST 37, Others 32)',
    posts: '8932+ Posts',
    openingDate: '01/08/2026',
    closingDate: '28/11/2026',
    examDate: '06/12/2026 (Single Paper Objective Exam)',
    applicationFee: 'One Time Registration ₹150 + Exam Fee ₹100 (Exemptions Applicable)',
    notificationDate: '01/08/2026',
    importantDetails: 'Tamil Nadu Most Popular Competitive Exam • Tamil Eligibility + General Studies • Direct State Posting',
    detailsLink: 'https://www.tnpsc.gov.in/English/Notification.aspx',
    applyLink: 'https://www.tnpscexams.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official TNPSC Portal (tnpsc.gov.in)',
    isNew: true,
    status: 'active'
  },
  {
    id: 'tnpsc-group-2-2026',
    category: 'tnpsc',
    organization: 'Tamil Nadu Public Service Commission (TNPSC)',
    service: 'TNPSC Combined Civil Services Examination II (Group 2 & 2A) 2026',
    postName: 'Sub-Registrar (Grade II), Municipal Commissioner, Revenue Assistant, Assistant Section Officer (Secretariat)',
    qualification: 'Any Bachelor’s Degree from any University recognized by UGC',
    ageLimit: '18 - 34 / 42 Years (No maximum age limit for SC/ST/BC/MBC with Degree)',
    posts: '2327 Posts',
    openingDate: '10/08/2026',
    closingDate: '19/12/2026',
    examDate: '14/12/2026 (Prelims) & March 2027 (Mains)',
    applicationFee: '₹100 (Prelims) & ₹150 (Mains)',
    notificationDate: '10/08/2026',
    importantDetails: 'Executive & Non-Executive State Services • Preliminary, Mains & Oral Test/Interview',
    detailsLink: 'https://www.tnpsc.gov.in/',
    applyLink: 'https://www.tnpscexams.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official TNPSC Exam Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'tnpsc-group-1-2026',
    category: 'tnpsc',
    organization: 'Tamil Nadu Public Service Commission (TNPSC)',
    service: 'TNPSC Group 1 Combined Civil Services (Deputy Collector / DSP) 2026',
    postName: 'Deputy Collector, Deputy Superintendent of Police (DSP), Assistant Commissioner (Commercial Taxes), District Registrar',
    qualification: 'Degree of any University recognized by University Grants Commission',
    ageLimit: '21 - 34 / 39 Years (SC/ST/BC/MBC Concession)',
    posts: '90 Posts',
    openingDate: '12/08/2026',
    closingDate: '30/11/2026',
    examDate: 'January 2027',
    applicationFee: '₹100 (Prelims) & ₹200 (Mains)',
    notificationDate: '12/08/2026',
    importantDetails: 'Top State Executive Cadre in Tamil Nadu • Sub-Collector / DSP Direct Entry',
    detailsLink: 'https://www.tnpsc.gov.in/',
    applyLink: 'https://www.tnpscexams.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'TNPSC Official Group 1 Portal',
    isNew: true,
    status: 'active'
  },

  // --- 6. 👮 POLICE & DEFENCE ---
  {
    id: 'tnusrb-si-2026',
    category: 'police_defence',
    organization: 'Tamil Nadu Uniformed Services Recruitment Board (TNUSRB)',
    service: 'TNUSRB Sub-Inspectors of Police (Taluk, AR & TSP) Recruitment 2026',
    postName: 'Sub-Inspector of Police (Men, Women & Transgender)',
    qualification: 'Bachelor’s Degree in any discipline from a recognized University',
    ageLimit: '20 - 30 Years (BC/MBC 32, SC/ST 35, Destitute Widow 37, Ex-Servicemen 47)',
    posts: '920 Posts (Tamil Nadu Police Department)',
    openingDate: '01/08/2026',
    closingDate: '30/11/2026',
    examDate: '15/12/2026 (Written Exam) followed by Physical PMT/ET/PET',
    applicationFee: '₹500 (Online Payment)',
    notificationDate: '01/08/2026',
    importantDetails: 'State Uniformed Police Service • 20% PSTM Quota for Tamil Medium Candidates',
    detailsLink: 'https://www.tnusrb.tn.gov.in/',
    applyLink: 'https://www.tnusrb.tn.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official TNUSRB Recruitment Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'tnusrb-pc-2026',
    category: 'police_defence',
    organization: 'Tamil Nadu Uniformed Services Recruitment Board (TNUSRB)',
    service: 'TNUSRB Common Recruitment for Gr.II Police Constables, Jail Warders & Firemen 2026',
    postName: 'Grade II Police Constable (Armed Reserve & TSP), Jail Warder, Fireman',
    qualification: '10th Standard (SSLC) Pass with Tamil language as a subject',
    ageLimit: '18 - 26 Years (BC/MBC 28, SC/ST 31)',
    posts: '3359 Posts',
    openingDate: '15/08/2026',
    closingDate: '20/12/2026',
    examDate: 'January 2027',
    applicationFee: '₹250 (Online Mode)',
    notificationDate: '15/08/2026',
    importantDetails: 'Direct Tamil Nadu Uniformed Police Service • Written Test + Physical PET (Running, Rope Climbing)',
    detailsLink: 'https://www.tnusrb.tn.gov.in/',
    applyLink: 'https://www.tnusrb.tn.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official TNUSRB Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'army-agniveer-2026',
    category: 'police_defence',
    organization: 'Indian Army (HQ Recruiting Zone Chennai / Tamil Nadu)',
    service: 'Indian Army Agniveer Rally Recruitment 2026 (All Districts of Tamil Nadu)',
    postName: 'Agniveer (General Duty, Technical, Clerk/Store Keeper, Tradesman 10th & 8th Pass)',
    qualification: 'Class 10th / Matric with 45% marks (GD) / 10+2 Intermediate (Technical/Clerk)',
    ageLimit: '17.5 - 21 Years',
    posts: 'All Eligible Candidates (Open Tamil Nadu Rally)',
    openingDate: '01/08/2026',
    closingDate: '15/12/2026',
    examDate: 'Online CEE Exam January 2027 + Physical Rally',
    applicationFee: '₹250 + GST',
    notificationDate: '01/08/2026',
    importantDetails: 'Join Indian Army • 4-Year Service with Seva Nidhi Package of ₹11.71 Lakhs + Regular Absorption',
    detailsLink: 'https://joinindianarmy.nic.in/',
    applyLink: 'https://joinindianarmy.nic.in/Authentication.aspx',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official Indian Army Recruitment Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'ssc-gd-constable-2026',
    category: 'police_defence',
    organization: 'Staff Selection Commission (SSC) & MHA',
    service: 'SSC GD Constable (BSF, CISF, CRPF, SSB, ITBP, AR, SSF) 2026',
    postName: 'Constable (General Duty) & Rifleman (GD)',
    qualification: '10th Class (Matriculation) Pass',
    ageLimit: '18 - 23 Years (OBC +3, SC/ST +5)',
    posts: '39481 Posts',
    openingDate: '05/08/2026',
    closingDate: '14/12/2026',
    examDate: 'January / February 2027',
    applicationFee: '₹100 (Exempted for SC/ST/Female)',
    notificationDate: '05/08/2026',
    importantDetails: 'Central Armed Police Forces (CAPFs) & Assam Rifles • Computer Based Test + Physical PET/PST',
    detailsLink: 'https://ssc.gov.in/',
    applyLink: 'https://ssc.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'SSC Central CAPF Portal',
    isNew: true,
    status: 'active'
  },

  // --- 7. 👨‍🏫 TEACHING & ACADEMIC (TRB / TET) ---
  {
    id: 'trb-pg-assistant-2026',
    category: 'teaching',
    organization: 'Teachers Recruitment Board Tamil Nadu (TRB)',
    service: 'TN TRB Direct Recruitment for Post Graduate Assistants & Physical Directors 2026',
    postName: 'PG Assistant (Tamil, English, Maths, Physics, Chemistry, Biology, Commerce, History)',
    qualification: 'Post Graduate Degree in relevant subject with B.Ed from a recognized University',
    ageLimit: 'Up to 53 Years (58 Years for SC/ST/BC/MBC)',
    posts: '2240 Posts (Tamil Nadu Higher Secondary Schools)',
    openingDate: '10/08/2026',
    closingDate: '18/11/2026',
    examDate: '03/12/2026 & 04/12/2026',
    applicationFee: '₹600 (SC/ST/SCA/PwD ₹300)',
    notificationDate: '10/08/2026',
    importantDetails: 'Tamil Nadu Government Higher Secondary School Teacher Posting • Level 18 Pay Scale',
    detailsLink: 'https://trb.tn.gov.in/',
    applyLink: 'https://trb.tn.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official Teachers Recruitment Board TN',
    isNew: true,
    status: 'active'
  },
  {
    id: 'tntet-2026',
    category: 'teaching',
    organization: 'Teachers Recruitment Board Tamil Nadu (TRB)',
    service: 'Tamil Nadu Teacher Eligibility Test (TNTET Paper I & Paper II) 2026',
    postName: 'Primary & Upper Primary Government School Teachers Eligibility',
    qualification: 'D.T.Ed / D.El.Ed (Paper-I) & B.A/B.Sc with B.Ed (Paper-II)',
    ageLimit: 'Minimum 18 Years (No Upper Age Limit)',
    posts: 'State-Wide Teacher Eligibility Certification',
    openingDate: '15/08/2026',
    closingDate: '25/11/2026',
    examDate: 'December 2026',
    applicationFee: '₹500 per paper (SC/ST/PwD ₹250)',
    notificationDate: '15/08/2026',
    importantDetails: 'Mandatory Lifetime Certificate for Govt & Aided School Teacher Appointments in Tamil Nadu',
    detailsLink: 'https://trb.tn.gov.in/',
    applyLink: 'https://trb.tn.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official TNTET Examination Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'ctet-july-2026',
    category: 'teaching',
    organization: 'Central Board of Secondary Education (CBSE)',
    service: 'CTET (Central Teacher Eligibility Test) 2026',
    postName: 'Primary (Class I-V) & Elementary (Class VI-VIII) Teachers in KVS, NVS, Central Schools',
    qualification: 'Senior Secondary / Graduation with D.El.Ed / B.Ed',
    ageLimit: 'Minimum 18 Years (No Upper Age Limit)',
    posts: 'All India Central School Eligibility',
    openingDate: '01/08/2026',
    closingDate: '05/12/2026',
    examDate: '15/12/2026',
    applicationFee: '₹1000 (One Paper) / ₹1200 (Both Papers) / SC/ST ₹500/₹600',
    notificationDate: '01/08/2026',
    importantDetails: 'Nationally recognized qualification for teaching appointments across Kendriya Vidyalaya (KVS) & CBSE',
    detailsLink: 'https://ctet.nic.in/',
    applyLink: 'https://ctet.nic.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official CTET CBSE Portal (ctet.nic.in)',
    isNew: true,
    status: 'active'
  },

  // --- 8. 🩺 MEDICAL & HEALTHCARE (MRB) ---
  {
    id: 'mrb-asst-surgeon-2026',
    category: 'medical',
    organization: 'Medical Services Recruitment Board Tamil Nadu (MRB)',
    service: 'TN MRB Assistant Surgeon (General / Specialty) Recruitment 2026',
    postName: 'Assistant Surgeon (General) in Tamil Nadu Medical Service',
    qualification: 'MBBS Degree from recognized institution + Registered in Tamil Nadu Medical Council',
    ageLimit: 'Up to 37 Years (SC/ST/SCA/BC/MBC/BCM 59 Years)',
    posts: '2553 Posts (Govt Hospitals & Primary Health Centres in TN)',
    openingDate: '10/08/2026',
    closingDate: '15/12/2026',
    examDate: 'Computer Based Test January 2027',
    applicationFee: '₹1000 (SC/ST/SCA/DAP ₹500)',
    notificationDate: '10/08/2026',
    importantDetails: 'Tamil Nadu Government Doctors Recruitment • Level 22 Pay Matrix (₹56,100 - ₹1,77,500)',
    detailsLink: 'https://www.mrb.tn.gov.in/notifications.html',
    applyLink: 'https://www.mrb.tn.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official Tamil Nadu MRB Portal (mrb.tn.gov.in)',
    isNew: true,
    status: 'active'
  },
  {
    id: 'mrb-staff-nurse-2026',
    category: 'medical',
    organization: 'Medical Services Recruitment Board Tamil Nadu (MRB)',
    service: 'TN MRB Staff Nurse Recruitment 2026 (Govt Medical Colleges & PHCs)',
    postName: 'Staff Nurse (Women & Men)',
    qualification: 'Diploma in General Nursing & Midwifery (GNM) or B.Sc Nursing from recognized institution',
    ageLimit: '18 - 32 Years (SC/ST/BC/MBC 59 Years)',
    posts: '1200+ Posts',
    openingDate: '15/08/2026',
    closingDate: '20/11/2026',
    examDate: 'December 2026',
    applicationFee: '₹600 (SC/ST/DAP ₹300)',
    notificationDate: '15/08/2026',
    importantDetails: 'Direct Tamil Nadu Health Services Appointment • Permanent Govt Hospital Nursing Officer Career',
    detailsLink: 'https://www.mrb.tn.gov.in/',
    applyLink: 'https://www.mrb.tn.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'TN MRB Official Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'aiims-norcet-7-2026',
    category: 'medical',
    organization: 'All India Institute of Medical Sciences (AIIMS New Delhi)',
    service: 'AIIMS NORCET-7 (Nursing Officer Recruitment Common Eligibility Test) [Advt 115/2024 - Completed]',
    postName: 'Nursing Officer (Group B) across AIIMS Institutions in India',
    qualification: 'B.Sc (Hons.) Nursing / B.Sc Nursing or Diploma in GNM with 2 years experience in 50 bedded Hospital',
    ageLimit: '18 - 30 Years (OBC 33, SC/ST 35)',
    posts: '4000+ Posts (AIIMS Madurai & All India AIIMS)',
    openingDate: '01/08/2024',
    closingDate: '21/08/2024',
    examDate: '15/09/2024 & 25/10/2024',
    applicationFee: '₹3000 (SC/ST/EWS ₹2400 / PwBD Exempted)',
    notificationDate: '01/08/2024',
    importantDetails: 'Legacy 2024 Examination (Advt No. 115/2024) • Applications Closed 21/08/2024 • Stage I & Stage II Completed • Archived for Reference',
    detailsLink: 'https://www.aiimsexams.ac.in/',
    applyLink: 'https://www.aiimsexams.ac.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'OLD_RECRUITMENT_CYCLE',
    source: 'Official AIIMS Examination Section',
    isNew: false,
    status: 'closed',
    isExpired: true,
    isLegacy: true,
    auditNote: 'Legacy 2024 recruitment (Advt No. 115/2024). Preserved for audit/reference. Applications closed on 21/08/2024; Stage I on 15/09/2024; Stage II on 25/10/2024.',
    revisionHistory: [
      {
        revisionDate: '18/11/2026',
        reason: 'Audit correction: Restored official 2024 dates and marked completed/closed; prevented false-positive 2026 application window.'
      }
    ]
  },

  // --- 9. 🎓 NATIONAL & STATE ENTRANCE EXAMS ---
  {
    id: 'entrance-jee-main-2026',
    category: 'entrance',
    organization: 'National Testing Agency (NTA)',
    service: 'JEE (Main) 2026 Session 1 & 2 (Joint Entrance Examination)',
    postName: 'Admission to B.E / B.Tech / B.Arch at NITs, IIITs, CFTIs & Qualifying for JEE Advanced (IITs)',
    qualification: 'Passed 10+2 with Physics, Mathematics and Chemistry/Biology/Technical Vocational subject',
    ageLimit: 'No Age Limit for candidates who passed 12th in recent years',
    posts: 'National Level Engineering Admissions',
    openingDate: '10/08/2026',
    closingDate: '04/12/2026',
    examDate: 'January 2027 & April 2027',
    applicationFee: '₹1000 (Male Gen/OBC) / ₹800 (Female) / ₹500 (SC/ST/PwD)',
    notificationDate: '10/08/2026',
    importantDetails: 'Gateway for National Institutes of Technology (NIT Trichy) and IIT Admissions',
    detailsLink: 'https://jeemain.nta.nic.in/',
    applyLink: 'https://jeemain.nta.nic.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official NTA JEE Main Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'entrance-cuet-ug-2026',
    category: 'entrance',
    organization: 'National Testing Agency (NTA)',
    service: 'CUET (UG) 2026 (Common University Entrance Test for Undergraduates)',
    postName: 'Admission to Central Universities, State Universities & Deemed Institutions',
    qualification: 'Passed Class 12th / Equivalent or appearing in current academic year',
    ageLimit: 'No Age Limit',
    posts: 'All India Central Universities UG Degree Seats',
    openingDate: '15/08/2026',
    closingDate: '05/12/2026',
    examDate: 'May / June 2027',
    applicationFee: '₹1000 (Up to 3 subjects) / ₹400 for each additional subject',
    notificationDate: '15/08/2026',
    importantDetails: 'Single window admission test for Central University of Tamil Nadu (Tiruvarur), Delhi University, JNU, BHU',
    detailsLink: 'https://exams.nta.ac.in/CUET-UG/',
    applyLink: 'https://cuetug.ntaonline.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official NTA CUET Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'entrance-gate-2026',
    category: 'entrance',
    organization: 'IIT Roorkee / GATE Committee',
    service: 'GATE 2027 (Graduate Aptitude Test in Engineering)',
    postName: 'Master’s (M.Tech/Ph.D) in IITs/IISc & PSU Direct Recruitment (ONGC, IOCL, NTPC, BHEL)',
    posts: 'All India M.Tech Seats & Direct PSU Executive Jobs',
    qualification: 'Currently in 3rd year or completed Bachelor’s degree in Engineering/Technology/Science',
    ageLimit: 'No Age Limit',
    openingDate: '24/08/2026',
    closingDate: '15/12/2026',
    examDate: '07, 08, 14 & 15 February 2027',
    applicationFee: '₹1800 (Female/SC/ST/PwD ₹900)',
    notificationDate: '24/08/2026',
    importantDetails: '30 Subject Papers • Gateway for IIT Master’s and direct recruitment in Maharatna/Navratna PSUs',
    detailsLink: 'https://gate2026.iitr.ac.in/',
    applyLink: 'https://goaps.iitr.ac.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official GATE 2026 Organising Institute',
    status: 'active'
  },
  {
    id: 'entrance-tancet-2026',
    category: 'entrance',
    organization: 'Anna University Chennai',
    service: 'TANCET & CEETA-PG 2026 (Tamil Nadu Common Entrance Test)',
    postName: 'Admission to MBA, MCA & M.E / M.Tech / M.Arch / M.Plan in Tamil Nadu Colleges',
    qualification: 'Recognized Bachelor’s Degree with at least 50% marks (45% for reserved category)',
    ageLimit: 'No Age Limit',
    posts: 'Tamil Nadu Government & Private Engineering/Management Seats',
    openingDate: '20/08/2026',
    closingDate: '20/12/2026',
    examDate: 'March 2027',
    applicationFee: '₹1000 (SC/SCA/ST of TN ₹500)',
    notificationDate: '20/08/2026',
    importantDetails: 'State Common Entrance Test conducted by Anna University for University Departments, Govt & Aided Colleges',
    detailsLink: 'https://tancet.annauniv.edu/',
    applyLink: 'https://tancet.annauniv.edu/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official Anna University TANCET Portal',
    isNew: true,
    status: 'active'
  },

  // --- 10. 🏭 PSU & PUBLIC UNDERTAKINGS ---
  {
    id: 'psu-iocl-apprentice-2026',
    category: 'psu',
    organization: 'Indian Oil Corporation Limited (IOCL Southern Region)',
    service: 'IOCL Trade & Technician Apprentice Recruitment 2026 (Tamil Nadu & Puducherry)',
    postName: 'Technician Apprentice (Diploma Engg) & Trade Apprentice (ITI Fitter, Electrician, Accountant)',
    qualification: '3-Year Diploma in Engineering or 2-Year ITI NCVT in relevant trade / B.Com / Any Graduate',
    ageLimit: '18 - 24 Years (OBC +3, SC/ST +5)',
    posts: '473 Posts (Tamil Nadu Refineries & Marketing Division)',
    openingDate: '12/08/2026',
    closingDate: '14/11/2026',
    examDate: 'Online Computer Based Test December 2026',
    applicationFee: 'Nil (Free for all candidates)',
    notificationDate: '12/08/2026',
    importantDetails: '1-Year Apprenticeship with Monthly Stipend under Apprentices Act 1961 at IOCL Chennai/Madurai/Coimbatore',
    detailsLink: 'https://iocl.com/apprenticeships',
    applyLink: 'https://www.iocl.com/apprenticeships',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Indian Oil Corporation Limited Careers',
    isNew: true,
    status: 'active'
  },
  {
    id: 'psu-ongc-gt-2026',
    category: 'psu',
    organization: 'Oil and Natural Gas Corporation (ONGC)',
    service: 'ONGC Graduate Trainees in Engineering & Geo-Sciences (E-1 Level) 2026',
    postName: 'AEE (Mechanical, Petroleum, Electrical, Civil, Electronics, Instrumentation, Drilling)',
    qualification: 'Graduate Degree in Engineering with min 60% marks & Valid GATE Score',
    ageLimit: 'Up to 30 Years (OBC 33, SC/ST 35)',
    posts: '263 Posts',
    openingDate: '10/08/2026',
    closingDate: '15/11/2026',
    examDate: 'Interview based on GATE Score',
    importantDetails: 'Maharatna PSU • Basic Pay ₹60,000 - ₹1,80,000/- with high offshore allowances and benefits',
    detailsLink: 'https://www.ongcindia.com/wps/wcm/connect/en/career/recruitment-notice/',
    applyLink: 'https://ongcrecruit.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official ONGC Recruitment Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'psu-bel-probationary-2026',
    category: 'psu',
    organization: 'Bharat Electronics Limited (BEL / Ministry of Defence)',
    service: 'BEL Probationary Engineer & Probationary Officer Recruitment 2026',
    postName: 'Probationary Engineer (Electronics, Mechanical, Computer Science, Civil) & HR/Finance Officers',
    qualification: 'B.E / B.Tech / B.Sc Engg with First Class (Pass Class for SC/ST/PwBD) / MBA / CA',
    ageLimit: '25 Years for General/EWS (OBC 28, SC/ST 30)',
    posts: '230 Posts',
    openingDate: '15/08/2026',
    closingDate: '25/11/2026',
    examDate: 'December 2026',
    applicationFee: '₹1180 (SC/ST/PwBD Exempted)',
    notificationDate: '15/08/2026',
    importantDetails: 'Navratna Defence PSU • Starting CTC ₹11.5 - ₹12 Lakhs per annum with medical and housing allowances',
    detailsLink: 'https://bel-india.in/careers/',
    applyLink: 'https://bel-india.in/careers/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official Bharat Electronics Limited Portal',
    isNew: true,
    status: 'active'
  },
  {
    id: 'psu-tneb-ae-2026',
    category: 'psu',
    organization: 'Tamil Nadu Generation and Distribution Corporation (TANGEDCO / TNEB)',
    service: 'TNEB Assistant Engineer (AE - Electrical, Mechanical, Civil) Recruitment 2026',
    postName: 'Assistant Engineer (Electrical / Mechanical / Civil)',
    qualification: 'Bachelor’s Degree in Electrical & Electronics / Mechanical / Civil Engineering',
    ageLimit: '18 - 32 Years (SC/ST/BC/MBC Concession)',
    posts: '600 Posts across Tamil Nadu Distribution Regions',
    openingDate: '20/08/2026',
    closingDate: '10/12/2026',
    examDate: 'January 2027',
    applicationFee: '₹1000 (SC/ST/Differently Abled ₹500)',
    notificationDate: '20/08/2026',
    importantDetails: 'Tamil Nadu State Electricity Board Direct Officer Recruitment • Level 1 Pay in Class II Service',
    detailsLink: 'https://www.tnebltd.gov.in/',
    applyLink: 'https://www.tnebltd.gov.in/',
    isVerified: false,
    sourceIntegrityVerified: false,
    applicationDatesVerified: false,
    hasSourceIntegrityIssue: true,
    evidenceClassification: 'NEEDS_OFFICIAL_SOURCE',
    source: 'Official TNEB / TANGEDCO Portal',
    isNew: true,
    status: 'active'
  }
];

// Master Sync Function for All Exam Categories (Protects manualOverrideLock, corrigenda, rejected, quarantined & past expired exams)
export const isArchivedMasterFeedRecord = (notif) => {
  if (!notif || typeof notif !== 'object') return true;
  const statusVal = String(notif.status || '').trim().toLowerCase();
  const evidenceClass = String(notif.evidenceClassification || '').trim();
  return Boolean(
    notif.isLegacy === true ||
    notif.isExpired === true ||
    notif.isHistoricalCycle === true ||
    statusVal === 'closed' ||
    statusVal === 'archived' ||
    statusVal === 'expired' ||
    evidenceClass === 'OLD_RECRUITMENT_CYCLE' ||
    evidenceClass === 'HISTORICAL_CYCLE'
  );
};

export const buildMasterFeedSyncOps = (
  feedRecords = VERIFIED_ALL_EXAM_NOTIFICATIONS,
  protectedIds = new Set(),
  kolkataToday = getKolkataToday()
) => {
  return (feedRecords || [])
    .filter((notif) => notif && notif.id && !protectedIds.has(notif.id))
    .filter((notif) => !isArchivedMasterFeedRecord(notif))
    .filter((notif) => !shouldDeleteExpiredExamNotification(notif, kolkataToday))
    .map((notif) => {
      // STRICT NO-AUTO-PUBLISH POLICY: Legacy master feed sync NEVER publishes or auto-verifies directly;
      // newly synced items enter Admin Pending Review for explicit Admin approval.
      const targetIngestionStatus = 'pending_review';
      const verification = evaluateNotificationVerificationFlags({
        ...notif,
        ingestionStatus: targetIngestionStatus
      });

      return {
        updateOne: {
          filter: { id: notif.id },
          update: {
            $setOnInsert: {
              ...notif,
              status: 'under_review',
              ingestionStatus: targetIngestionStatus,
              approvalQueueState: 'PENDING',
              ingestionSource: notif.ingestionSource || 'verified_master_feed',
              autoPublished: false,
              isVerified: false,
              sourceIntegrityVerified: false,
              applicationDatesVerified: false,
              hasSourceIntegrityIssue: !verification.sourceIntegrityVerified,
              needsOfficialSource: !verification.hasOfficialEvidence,
              evidenceClassification: !verification.sourceIntegrityVerified
                ? (notif.evidenceClassification || 'NEEDS_OFFICIAL_SOURCE')
                : 'PENDING_ADMIN_REVIEW',
              updatedAt: new Date()
            }
          },
          upsert: true
        }
      };
    });
};

const syncAllVerifiedNotificationsFeed = async () => {
  try {
    const protectedDocs = await Notification.find(
      {
        $or: [
          { manualOverrideLock: true },
          { hasCorrigendum: true },
          { ingestionSource: 'manual_admin' },
          { ingestionStatus: { $in: ['published', 'pending_review', 'update_review_pending', 'merging_corrigendum', 'rejected', 'quarantined', 'merged_corrigendum'] } }
        ]
      },
      { id: 1 }
    ).lean();
    const protectedIds = new Set((protectedDocs || []).map((d) => d.id));
    const kolkataToday = getKolkataToday();

    const ops = buildMasterFeedSyncOps(VERIFIED_ALL_EXAM_NOTIFICATIONS, protectedIds, kolkataToday);
    let newlyQueuedPendingCount = 0;
    if (ops.length > 0) {
      const bulkRes = await Notification.bulkWrite(ops);
      newlyQueuedPendingCount = Number(bulkRes?.upsertedCount ?? bulkRes?.nUpserted ?? 0);
    }
    return {
      newlyQueuedPendingCount,
      attemptedCount: ops.length,
      skippedProtectedCount: protectedIds.size,
      autoPublishedCount: 0
    };
  } catch (err) {
    console.error('Notification bulk sync error:', err.message);
    return {
      newlyQueuedPendingCount: 0,
      attemptedCount: 0,
      skippedProtectedCount: 0,
      autoPublishedCount: 0,
      error: err.message
    };
  }
};

// Fail-closed: Master Feed Auto-Sync is DISABLED by default unless explicitly opted in AND not disabled
const isMasterFeedAutoSyncDisabled = (env = process.env) => {
  const safeEnv = env || process.env;
  if (String(safeEnv.DISABLE_MASTER_FEED_AUTO_SYNC || '').trim().toLowerCase() === 'true') {
    return true;
  }
  return String(safeEnv.ENABLE_MASTER_FEED_AUTO_SYNC || '').trim().toLowerCase() !== 'true';
};

// Fail-closed: In-process scheduler is DISABLED by default until explicitly activated with ENABLE_IN_PROCESS_SCHEDULER=true
const isInProcessSchedulerEnabled = (env = process.env) => {
  const safeEnv = env || process.env;
  return (
    String(safeEnv.ENABLE_IN_PROCESS_SCHEDULER || '').trim().toLowerCase() === 'true' &&
    String(safeEnv.INGESTION_SCHEDULER_DISABLED || '').trim().toLowerCase() !== 'true'
  );
};

const isStartupJobRecoveryDisabled = (env = process.env) =>
  String((env || process.env).DISABLE_STARTUP_JOB_RECOVERY || '').trim().toLowerCase() === 'true';

// Fail-closed in Production: prevent Mongoose startup autoIndex from unexpectedly
// creating or modifying Production indexes before/outside planned migrations.
// Production defaults to autoIndex=false unless explicitly opted in via MONGOOSE_AUTO_INDEX=true.
// Staging/Dev/Test default to autoIndex=true unless explicitly disabled via MONGOOSE_AUTO_INDEX=false.
const resolveMongooseAutoIndex = (env = process.env) => {
  const safeEnv = env && typeof env === 'object' ? env : {};
  const rawOverride = String(safeEnv.MONGOOSE_AUTO_INDEX ?? '').trim().toLowerCase();
  if (rawOverride === 'false' || rawOverride === '0') {
    return false;
  }
  if (rawOverride === 'true' || rawOverride === '1') {
    return true;
  }
  try {
    const appEnv = resolveAppEnvironment(safeEnv);
    if (appEnv === 'production') {
      return false;
    }
  } catch {
    return false;
  }
  const identity = resolveRenderCloudIdentity(safeEnv);
  if (identity.isVerifiedRenderProd || identity.isVerifiedProdHostname || identity.isVerifiedProdServiceName) {
    return false;
  }
  return true;
};

// --- REST API ENDPOINTS ---

const extractSafeShortGitCommit = (env = process.env) => {
  const raw = String((env || process.env).RENDER_GIT_COMMIT || '').trim();
  if (!raw || !/^[0-9a-f]{7,40}$/i.test(raw)) {
    return null;
  }
  return raw.slice(0, 7).toLowerCase();
};

const buildHealthStatusPayload = ({
  env = process.env,
  mongooseConnection = mongoose.connection,
  mongoUri = MONGODB_URI
} = {}) => {
  const safeEnv = env && typeof env === 'object' ? env : {};
  const isProdEnv = safeEnv.NODE_ENV === 'production';
  const fast2smsKey = (safeEnv.FAST2SMS_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  const provider = (safeEnv.SMS_GATEWAY_PROVIDER || '').trim().replace(/^["']|["']$/g, '') || (fast2smsKey ? 'fast2sms' : 'none');
  const route = (safeEnv.FAST2SMS_ROUTE || 'q').trim().replace(/^["']|["']$/g, '');
  const identity = resolveRenderCloudIdentity(safeEnv);

  let appEnv = 'development';
  try {
    appEnv = resolveAppEnvironment(safeEnv);
  } catch (_) {
    appEnv = 'misconfigured';
  }

  const activeDbName = mongooseConnection?.name || extractMongoDatabaseName(mongoUri) || 'unknown';
  const schedulerGate = isCleanupSchedulerAllowedInEnvironment({
    env: safeEnv,
    activeDbName
  });

  const isIsolated =
    (appEnv === 'staging' && activeDbName === 'akesevai_staging') ||
    (appEnv === 'development' && activeDbName === 'akesevai_dev') ||
    (appEnv === 'production' && activeDbName === 'akesevai' && identity.isVerifiedRenderProd);

  return {
    status: 'ok',
    commitSha: extractSafeShortGitCommit(safeEnv),
    database: {
      connected: mongooseConnection?.readyState === 1,
      provider: 'MongoDB Atlas Cloud',
      name: activeDbName,
      isIsolated,
      autoIndexEnabled: resolveMongooseAutoIndex(safeEnv)
    },
    environment: isProdEnv ? 'production' : 'development',
    environmentDetails: {
      appEnv,
      nodeEnv: safeEnv.NODE_ENV || 'development',
      isRender: identity.isRender,
      serviceName: safeEnv.RENDER_SERVICE_NAME || 'local',
      externalHostname: identity.hostname || null,
      identityVerified:
        appEnv === 'production'
          ? identity.isVerifiedRenderProd
          : (appEnv === 'staging' ? (!identity.isRender || identity.isVerifiedRenderStaging) : appEnv !== 'misconfigured')
    },
    cleanupScheduler: {
      allowed: schedulerGate.allowed,
      reason: schedulerGate.reason || 'ALLOWED',
      purgeEnabled: safeEnv.ENABLE_EXPIRED_EXAM_PURGE === 'true',
      schedulerEnabled: isInProcessSchedulerEnabled(safeEnv)
    },
    masterFeedAutoSyncDisabled: isMasterFeedAutoSyncDisabled(safeEnv),
    startupJobRecoveryDisabled: isStartupJobRecoveryDisabled(safeEnv),
    smsGateway: {
      provider,
      route,
      configured: Boolean(fast2smsKey && fast2smsKey !== 'your_fast2sms_api_key_here'),
      keyLength: fast2smsKey ? fast2smsKey.length : 0
    },
    timestamp: new Date().toISOString()
  };
};

// Liveness: confirms that the Node.js process and HTTP event loop can answer.
app.get('/api/live', (req, res) => {
  res.status(200).json({ status: 'alive', timestamp: new Date().toISOString() });
});

// Readiness: fail closed unless MongoDB is connected to the correct isolated
// database and the runtime environment identity is verified.
app.get('/api/ready', (req, res) => {
  const readiness = buildReadinessStatus({
    env: process.env,
    mongooseConnection: mongoose.connection,
    mongoUri: MONGODB_URI
  });
  res.status(readiness.status === 'ready' ? 200 : 503).json(readiness);
});

// Backward-compatible diagnostics endpoint. Use /api/live and /api/ready
// for orchestrator health checks; this endpoint reports detailed diagnostics.
app.get('/api/health', (req, res) => {
  res.json(buildHealthStatusPayload({
    env: process.env,
    mongooseConnection: mongoose.connection,
    mongoUri: MONGODB_URI
  }));
});

// --- OTP & SMS GATEWAY SECURITY SYSTEM ---
const OTP_SALT = process.env.OTP_SALT || (!isProd ? 'dev_only_local_otp_salt_random' : null);
const MAX_OTP_ATTEMPTS = 3;
const RESEND_COOLDOWN_SECONDS = 30;
const OTP_EXPIRY_MINUTES = 5;
const VERIFIED_TOKEN_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes to complete register / reset_password
const ALLOWED_OTP_PURPOSES = new Set(['register', 'reset_password', 'track']);

function normalizeOtpPurpose(rawPurpose) {
  const normalized = String(rawPurpose || '').trim().toLowerCase();
  if (!normalized) return 'register';
  if (normalized === 'forgot_password' || normalized === 'migrate_password') return 'reset_password';
  return ALLOWED_OTP_PURPOSES.has(normalized) ? normalized : null;
}

// Constant-time hex digest comparison with strict length & hex validation
function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length === 0 || a.length !== b.length || a.length % 2 !== 0) return false;
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Hash OTP with SHA-256 and salt
function hashOtp(phone, otp) {
  if (!OTP_SALT) {
    throw new Error('OTP_SALT is required for cryptographic hashing in production.');
  }
  return crypto.createHash('sha256').update(`${phone}:${otp}:${OTP_SALT}`).digest('hex');
}

// Hash single-use server-issued OTP verification token (never store or log plaintext verification tokens)
function hashVerifiedOtpToken(tokenStr) {
  const secret = OTP_SALT || process.env.CUSTOMER_AUTH_SECRET || (!isProd ? 'dev_only_local_otp_salt_random' : null);
  if (!secret) {
    throw new Error('OTP_SALT is required to hash verification tokens in production.');
  }
  return crypto.createHmac('sha256', secret).update(`otp_verified_v1:${String(tokenStr || '')}`).digest('hex');
}

// Generate a cryptographically secure 6-digit random OTP
function generateSecureOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

// Check if dev test OTP is allowed (STRICTLY DISABLED IN PRODUCTION, STAGING, AND UNKNOWN/CONFLICTING ENVS)
function isTestOtpAllowed(env = process.env) {
  const safeEnv = env && typeof env === 'object' ? env : {};
  if (String(safeEnv.NODE_ENV || '').trim().toLowerCase() === 'production') return false;
  let resolvedEnv = 'unknown';
  try {
    resolvedEnv = resolveAppEnvironment(safeEnv);
  } catch (_) {
    return false;
  }
  if (resolvedEnv !== 'development' && resolvedEnv !== 'test') return false;
  return String(safeEnv.ALLOW_TEST_OTP || '').trim().toLowerCase() === 'true';
}

// --- SERVER-SIDE SMS IN-FLIGHT MUTEX & DUPLICATE DISPATCH PROTECTION ---
const inFlightSmsLocks = new Map(); // cleanPhone -> Promise<responsePayload>
const recentDispatches = new Map(); // cleanPhone -> { timestamp, responsePayload, otpHash }

// Clean up recentDispatches periodically (every 5 minutes)
setInterval(() => {
  const now = Date.now();
  for (const [phone, data] of recentDispatches.entries()) {
    if (now - data.timestamp > 10 * 60 * 1000) {
      recentDispatches.delete(phone);
    }
  }
}, 5 * 60 * 1000).unref?.();

// Real SMS Gateway Dispatcher (Guaranteed Single Execution)
async function dispatchSmsOtp(phone, otp, purpose = 'verification') {
  const isProd = process.env.NODE_ENV === 'production';
  const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
  const smsProvider = (process.env.SMS_GATEWAY_PROVIDER || '').toLowerCase().trim().replace(/^["']|["']$/g, '');
  const apiKey = (process.env.FAST2SMS_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  
  const smsMessage = `Your AkEsevai verification OTP is ${otp}. Valid for ${OTP_EXPIRY_MINUTES} minutes. Do not share this OTP with anyone for security. - AkEsevai Palani`;

  // 1. Fast2SMS Provider (Quick OTP or DLT Route)
  if (smsProvider === 'fast2sms' || apiKey) {
    try {
      if (!apiKey || apiKey === 'your_fast2sms_api_key_here') {
        console.warn('⚠️ [Fast2SMS Warning]: FAST2SMS_API_KEY placeholder or missing in environment.');
        return { success: false, provider: 'fast2sms', error: 'FAST2SMS_API_KEY_NOT_CONFIGURED' };
      }

      const route = (process.env.FAST2SMS_ROUTE || 'q').toLowerCase().trim().replace(/^["']|["']$/g, '');
      let payload;
      if (route === 'otp') {
        payload = {
          route: 'otp',
          variables_values: otp,
          numbers: cleanPhone
        };
      } else if (route === 'dlt') {
        payload = {
          route: 'dlt',
          sender_id: (process.env.FAST2SMS_SENDER_ID || 'TXTIND').trim().replace(/^["']|["']$/g, ''),
          message: (process.env.FAST2SMS_DLT_MESSAGE_ID || process.env.FAST2SMS_DLT_MESSAGE || `Your OTP is ${otp}`).trim().replace(/^["']|["']$/g, ''),
          template_id: (process.env.FAST2SMS_DLT_TE_ID || '').trim().replace(/^["']|["']$/g, ''),
          numbers: cleanPhone
        };
      } else {
        // Quick SMS Route ('q')
        payload = {
          route: 'q',
          message: smsMessage,
          language: 'english',
          flash: 0,
          numbers: cleanPhone
        };
      }

      console.log(`📡 [Fast2SMS Outbound] Initiating single SMS dispatch for +91 ${maskPhoneForLog(cleanPhone)} via route '${route}'...`);
      const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          'authorization': apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!data.return) {
        const errorMsg = Array.isArray(data.message) ? data.message.join(', ') : (data.message || JSON.stringify(data));
        console.warn('❌ [Fast2SMS Gateway Error]:', errorMsg, `(Status Code: ${data.status_code || res.status})`);
        return { success: false, provider: 'fast2sms', error: errorMsg, statusCode: data.status_code || res.status };
      } else {
        const reqId = data.request_id || (data.message && data.message[0]) || 'ACCEPTED';
        console.log(`📱 ✅ Real SMS OTP accepted for +91 ${maskPhoneForLog(cleanPhone)} via Fast2SMS (Req ID: ${reqId})`);
        return { success: true, provider: 'fast2sms', messageId: reqId };
      }
    } catch (err) {
      console.error('❌ Fast2SMS Gateway Error:', err.message);
      return { success: false, provider: 'fast2sms', error: err.message };
    }
  }

  // 2. 2Factor Provider (Indian SMS OTP Service)
  if (smsProvider === '2factor' || process.env.TWOFACTOR_API_KEY) {
    try {
      const apiKey = process.env.TWOFACTOR_API_KEY;
      if (!apiKey || apiKey.includes('your_')) {
        console.warn('⚠️ [2Factor Warning]: TWOFACTOR_API_KEY placeholder detected in .env.');
        return { success: false, provider: '2factor', error: 'INVALID_API_KEY_PLACEHOLDER' };
      }

      const templateParam = process.env.TWOFACTOR_TEMPLATE_NAME ? `/${encodeURIComponent(process.env.TWOFACTOR_TEMPLATE_NAME)}` : '/AkEsevai';
      const url = `https://2factor.in/v1/API/${apiKey}/SMS/+91${cleanPhone}/${otp}${templateParam}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.Status === 'Success') {
        console.log(`📱 ✅ Real SMS OTP accepted for +91 ${maskPhoneForLog(cleanPhone)} via 2Factor (Session: ${data.Details})`);
        return { success: true, provider: '2factor', messageId: data.Details };
      } else {
        console.warn('⚠️ [2Factor Provider Warning]:', data.Details || data);
        return { success: false, provider: '2factor', error: data.Details || '2FACTOR_REJECTED' };
      }
    } catch (err) {
      console.error('❌ 2Factor Gateway Error:', err.message);
      return { success: false, provider: '2factor', error: err.message };
    }
  }

  // 3. MSG91 Provider
  if (smsProvider === 'msg91' || process.env.MSG91_AUTH_KEY) {
    try {
      const authKey = process.env.MSG91_AUTH_KEY;
      const templateId = process.env.MSG91_TEMPLATE_ID;
      const url = `https://control.msg91.com/api/v5/otp?template_id=${templateId}&mobile=91${cleanPhone}&authkey=${authKey}&otp=${otp}`;
      const res = await fetch(url, { method: 'POST' });
      const data = await res.json();
      if (data.type === 'success') {
        console.log(`📱 ✅ Real SMS OTP accepted for +91 ${maskPhoneForLog(cleanPhone)} via MSG91 (Msg ID: ${data.message})`);
        return { success: true, provider: 'msg91', messageId: data.message };
      } else {
        console.warn('⚠️ [MSG91 Provider Warning]:', data.message || data);
        return { success: false, provider: 'msg91', error: data.message || 'MSG91_REJECTED' };
      }
    } catch (err) {
      console.error('❌ MSG91 Gateway Error:', err.message);
      return { success: false, provider: 'msg91', error: err.message };
    }
  }

  // 4. Twilio Provider
  if (smsProvider === 'twilio' || (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN)) {
    try {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
      const from = process.env.TWILIO_FROM_PHONE;
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST',
        headers: {
          'Authorization': `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          To: `+91${cleanPhone}`,
          From: from,
          Body: smsMessage
        })
      });
      const data = await res.json();
      if (data.sid) {
        console.log(`📱 ✅ Real SMS OTP accepted for +91 ${maskPhoneForLog(cleanPhone)} via Twilio (SID: ${data.sid})`);
        return { success: true, provider: 'twilio', messageId: data.sid };
      } else {
        console.warn('⚠️ [Twilio Provider Warning]:', data.message || data);
        return { success: false, provider: 'twilio', error: data.message || 'TWILIO_REJECTED' };
      }
    } catch (err) {
      console.error('❌ Twilio Gateway Error:', err.message);
      return { success: false, provider: 'twilio', error: err.message };
    }
  }

  // 5. Custom SMS Webhook Provider
  if (process.env.SMS_WEBHOOK_URL) {
    try {
      const res = await fetch(process.env.SMS_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanPhone, otp, message: smsMessage, purpose })
      });
      if (!res.ok) {
        console.warn(`⚠️ [SMS Webhook Warning]: Provider returned HTTP ${res.status}`);
        return { success: false, provider: 'webhook', error: 'SMS_DISPATCH_FAILED' };
      }
      const data = await res.json().catch(() => ({}));
      console.log(`📱 ✅ Real SMS OTP dispatched to Webhook for +91 ${maskPhoneForLog(cleanPhone)}`);
      return { success: true, provider: 'webhook', messageId: data.id || 'WEBHOOK_OK' };
    } catch (err) {
      console.error('❌ SMS Webhook Gateway Error:', err.message);
      return { success: false, provider: 'webhook', error: 'SMS_DISPATCH_FAILED' };
    }
  }

  // Development Fallback Logging ONLY (Strictly disabled in Production)
  if (!isProd) {
    console.log(`\n=============================================================`);
    console.log(`📱 [DEV OTP DISPATCH] Phone: +91 ${maskPhoneForLog(cleanPhone)} | Purpose: ${purpose}`);
    console.log(`⚠️ Note: No active SMS gateway in .env; set FAST2SMS_API_KEY / TWOFACTOR_API_KEY for real delivery.`);
    console.log(`=============================================================\n`);
    return { success: false, provider: 'none', error: 'SMS_GATEWAY_NOT_CONFIGURED' };
  }

  // In production if no SMS gateway credentials are provided
  console.warn(`⚠️ [Production SMS Warning]: No SMS Gateway API key configured in .env.`);
  return { success: false, provider: 'none', error: 'SMS_GATEWAY_NOT_CONFIGURED' };
}

// --- SECURITY & AUTHENTICATION HELPERS (SERVER-SIDE AUTHORIZATION ENGINE) ---

const cleanPhoneDigits = (p) => {
  const d = String(p || '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : d;
};

const maskPhoneForLog = (p) => {
  const clean = cleanPhoneDigits(p);
  return clean.length === 10 ? `${clean.slice(0, 3)}****${clean.slice(7)}` : 'UNKNOWN';
};

const sanitizeInput = (str) => {
  if (typeof str !== 'string') return '';
  return str.trim().replace(/[<>]/g, '');
};

// --- ADMIN AUTHENTICATION, CRYPTOGRAPHIC HASHING & SESSION ENGINE ---
const activeAdminTokensSet = new Set();
const HASH_ITERATIONS = 100000;
const HASH_KEYLEN = 64;
const HASH_DIGEST = 'sha512';

function hashAdminPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, HASH_ITERATIONS, HASH_KEYLEN, HASH_DIGEST).toString('hex');
}

function verifyAdminPassword(password, salt, storedHash) {
  try {
    if (!password || !salt || !storedHash) return false;
    const computed = hashAdminPassword(password, salt);
    return crypto.timingSafeEqual(Buffer.from(computed, 'hex'), Buffer.from(storedHash, 'hex'));
  } catch (err) {
    return false;
  }
}

// --- CUSTOMER PASSWORD AUTHENTICATION ENGINE (PBKDF2-SHA512) ---
function hashCustomerPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, HASH_ITERATIONS, HASH_KEYLEN, HASH_DIGEST).toString('hex');
}

function verifyCustomerPassword(password, salt, storedHash) {
  try {
    if (!password || !salt || !storedHash) return false;
    const computed = hashCustomerPassword(password, salt);
    return crypto.timingSafeEqual(Buffer.from(computed, 'hex'), Buffer.from(storedHash, 'hex'));
  } catch (err) {
    return false;
  }
}

async function initializeAdminAuth() {
  try {
    let adminRecord = await AdminAuth.findOne({ username: 'admin' });
    if (!adminRecord) {
      const initialPassword = process.env.ADMIN_PASSWORD;

      if (!initialPassword || initialPassword.trim().length === 0) {
        if (isProd) {
          console.error('\n=============================================================');
          console.error('🚨 [ADMIN AUTH BOOTSTRAP FAILURE] No AdminAuth record found in MongoDB.');
          console.error('🚨 ADMIN_PASSWORD is missing in production environment variables.');
          console.error('🚨 Refusing to bootstrap admin with a default or insecure password in production.');
          console.error('🚨 Please configure a strong ADMIN_PASSWORD in your environment and restart.');
          console.error('=============================================================\n');
          return;
        } else {
          console.warn('⚠️ [DEV Admin Auth Bootstrap] No ADMIN_PASSWORD set in .env for local development. Admin initialization postponed until ADMIN_PASSWORD is provided.');
          return;
        }
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const passwordHash = hashAdminPassword(initialPassword.trim(), salt);
      adminRecord = await AdminAuth.create({
        username: 'admin',
        passwordHash,
        passwordSalt: salt,
        activeSessionTokens: [],
        passwordChangedAt: new Date()
      });
      console.log('🛡️ [Admin Auth] Admin credentials initialized in MongoDB with PBKDF2 hash.');
    }
    // Populate in-memory active tokens
    activeAdminTokensSet.clear();
    (adminRecord.activeSessionTokens || []).forEach((t) => {
      if (t && typeof t === 'string') activeAdminTokensSet.add(t);
    });
  } catch (err) {
    console.error('Admin Auth init error:', err.message);
  }
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

const isAdminAuthorized = (req) => {
  const parsedAdmin = parseAdminAuthHeaders(req?.headers);
  const clean = parsedAdmin.token;
  if (!clean) return false;

  // 1. Dynamic In-Memory / DB Active Session Token check
  if (activeAdminTokensSet.has(clean)) {
    return true;
  }

  // 2. Server Master Token (constant-time comparison for automated server-to-server operations if configured)
  const masterSecret = process.env.ADMIN_MASTER_TOKEN;
  if (masterSecret && timingSafeEqualStr(clean, masterSecret)) {
    return true;
  }

  return false;
};

// --- CUSTOMER AUTHENTICATION, CRYPTOGRAPHIC TOKEN SIGNING & REVOCATION ENGINE ---
const CUSTOMER_AUTH_SECRET = process.env.CUSTOMER_AUTH_SECRET || (!isProd ? 'dev_only_local_customer_auth_signature_key' : null);
const CUSTOMER_TOKEN_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000; // 30 Days
const MAX_REVOKED_CUSTOMER_TOKENS = 5000;
const revokedCustomerTokensSet = new Set();
const customerPasswordRotatedAtMap = new Map();

function revokeCustomerToken(tokenStr) {
  if (typeof tokenStr !== 'string' || !tokenStr.trim()) return;
  const clean = tokenStr.trim();
  if (revokedCustomerTokensSet.size >= MAX_REVOKED_CUSTOMER_TOKENS) {
    const oldest = revokedCustomerTokensSet.values().next().value;
    if (oldest) revokedCustomerTokensSet.delete(oldest);
  }
  revokedCustomerTokensSet.add(clean);
}

function recordCustomerPasswordRotation(phone, timestampMs = Date.now()) {
  const clean = cleanPhoneDigits(phone);
  if (!clean || clean.length !== 10) return;
  const ts = Number(timestampMs);
  if (!Number.isFinite(ts) || ts <= 0) return;
  const prev = customerPasswordRotatedAtMap.get(clean) || 0;
  if (ts > prev) {
    customerPasswordRotatedAtMap.set(clean, ts);
  }
}

function clearRevokedCustomerSessionState() {
  revokedCustomerTokensSet.clear();
  customerPasswordRotatedAtMap.clear();
}

function signCustomerToken(phone, customTimestamp = Date.now()) {
  if (!CUSTOMER_AUTH_SECRET) {
    throw new Error('CUSTOMER_AUTH_SECRET is required to sign customer tokens in production.');
  }
  const cleanPhone = cleanPhoneDigits(phone);
  const timestamp = Number.isFinite(Number(customTimestamp)) ? Math.floor(Number(customTimestamp)) : Date.now();
  const payload = `${cleanPhone}:${timestamp}`;
  const signature = crypto.createHmac('sha256', CUSTOMER_AUTH_SECRET).update(payload).digest('hex');
  return `ctok_${cleanPhone}_${timestamp}_${signature}`;
}

function inspectCustomerToken(tokenStr) {
  if (!tokenStr || typeof tokenStr !== 'string') {
    return { valid: false, phone: '', status: 'missing', issuedAt: 0 };
  }
  if (!tokenStr.startsWith('ctok_') || !CUSTOMER_AUTH_SECRET) {
    return { valid: false, phone: '', status: 'malformed', issuedAt: 0 };
  }
  try {
    const parts = tokenStr.split('_');
    if (parts.length !== 4) {
      return { valid: false, phone: '', status: 'malformed', issuedAt: 0 };
    }
    const phone = parts[1];
    const timestamp = parseInt(parts[2], 10);
    const signature = parts[3];

    if (isNaN(timestamp) || Date.now() - timestamp > CUSTOMER_TOKEN_EXPIRY_MS) {
      return { valid: false, phone: '', status: 'expired', issuedAt: 0 };
    }

    const expectedPayload = `${phone}:${timestamp}`;
    const expectedSignature = crypto.createHmac('sha256', CUSTOMER_AUTH_SECRET).update(expectedPayload).digest('hex');

    const sigBuf = Buffer.from(signature, 'hex');
    const expBuf = Buffer.from(expectedSignature, 'hex');
    if (sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: true, phone: cleanPhoneDigits(phone), status: 'valid', issuedAt: timestamp };
    }
    return { valid: false, phone: '', status: 'invalid_signature', issuedAt: 0 };
  } catch (err) {
    return { valid: false, phone: '', status: 'malformed', issuedAt: 0 };
  }
}

function verifyCustomerToken(tokenStr) {
  const inspected = inspectCustomerToken(tokenStr);
  return inspected.valid ? inspected.phone : null;
}

// --- EPHEMERAL TRACKING-ONLY TOKEN ENGINE (CRYPTOGRAPHICALLY ISOLATED FROM CUSTOMER LOGIN) ---
const TRACKING_TOKEN_EXPIRY_MS = 15 * 60 * 1000; // 15 Minutes TTL

function signTrackingToken(phone) {
  if (!CUSTOMER_AUTH_SECRET) {
    throw new Error('CUSTOMER_AUTH_SECRET is required to sign tracking tokens in production.');
  }
  const cleanPhone = cleanPhoneDigits(phone);
  const timestamp = Date.now();
  const payload = `track:${cleanPhone}:${timestamp}`;
  const signature = crypto.createHmac('sha256', CUSTOMER_AUTH_SECRET).update(payload).digest('hex');
  return `trktok_${cleanPhone}_${timestamp}_${signature}`;
}

function verifyTrackingToken(tokenStr) {
  if (!tokenStr || typeof tokenStr !== 'string' || !tokenStr.startsWith('trktok_') || !CUSTOMER_AUTH_SECRET) {
    return null;
  }
  try {
    const parts = tokenStr.split('_');
    if (parts.length !== 4) return null;
    const phone = parts[1];
    const timestamp = parseInt(parts[2], 10);
    const signature = parts[3];

    if (isNaN(timestamp) || Date.now() - timestamp > TRACKING_TOKEN_EXPIRY_MS) {
      return null; // Expired
    }

    const expectedPayload = `track:${phone}:${timestamp}`;
    const expectedSignature = crypto.createHmac('sha256', CUSTOMER_AUTH_SECRET).update(expectedPayload).digest('hex');

    if (crypto.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expectedSignature, 'hex'))) {
      return cleanPhoneDigits(phone);
    }
    return null;
  } catch (err) {
    return null;
  }
}

// --- APPLICATION-LEVEL DOCUMENT ENCRYPTION ENGINE (AES-256-GCM) ---
const DOC_ENCRYPTION_SECRET = process.env.DOCUMENT_ENCRYPTION_SECRET || (!isProd ? 'dev_only_local_doc_encryption_secret_key' : null);
// Derive 32-byte key using SHA-256
const DOC_ENCRYPTION_KEY = DOC_ENCRYPTION_SECRET
  ? crypto.createHash('sha256').update(DOC_ENCRYPTION_SECRET).digest()
  : null;

function encryptDocumentPayload(plainDataUrl) {
  if (!plainDataUrl || typeof plainDataUrl !== 'string') return plainDataUrl;
  if (!DOC_ENCRYPTION_KEY) {
    if (isProd) {
      throw new Error('DOCUMENT_ENCRYPTION_SECRET is required to encrypt documents in production.');
    }
    return plainDataUrl;
  }
  try {
    const iv = crypto.randomBytes(12); // 12-byte IV for AES-GCM
    const cipher = crypto.createCipheriv('aes-256-gcm', DOC_ENCRYPTION_KEY, iv);

    let encrypted = cipher.update(plainDataUrl, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag(); // 16-byte authentication tag for integrity

    return `enc:v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
  } catch {
    // Fail closed: never persist document content in plaintext when encryption fails.
    throw new Error('DOCUMENT_ENCRYPTION_FAILED');
  }
}

function decryptDocumentPayload(storedData) {
  if (!storedData || typeof storedData !== 'string') return storedData;
  if (!storedData.startsWith('enc:v1:')) {
    // Legacy / unencrypted base64 fallback for backwards compatibility
    return storedData;
  }
  if (!DOC_ENCRYPTION_KEY) {
    console.error('Document decryption error: DOC_ENCRYPTION_KEY is not configured in environment.');
    return null;
  }
  try {
    const parts = storedData.split(':');
    if (parts.length !== 5) return storedData;
    const iv = Buffer.from(parts[2], 'hex');
    const authTag = Buffer.from(parts[3], 'hex');
    const encryptedText = parts[4];

    const decipher = crypto.createDecipheriv('aes-256-gcm', DOC_ENCRYPTION_KEY, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (err) {
    console.error('Document decryption error / integrity violation:', err.message);
    return null;
  }
}

const resolveAuthContext = (req, adminTokensSet = activeAdminTokensSet) => {
  const parsedAdmin = parseAdminAuthHeaders(req?.headers);
  const cleanAdmin = parsedAdmin.token;
  const masterSecret = process.env.ADMIN_MASTER_TOKEN;
  const isAdmin = Boolean(cleanAdmin && (adminTokensSet.has(cleanAdmin) || (masterSecret && timingSafeEqualStr(cleanAdmin, masterSecret))));

  // Verify Customer Token Cryptographically + Revocation / Password-Rotation Checks
  const customerToken = req.headers['x-customer-token'] || req.headers['x-auth-token'];
  let verifiedCustomerPhone = '';
  let tokenStatus = customerToken ? 'invalid' : 'missing';
  let tokenIssuedAt = 0;

  if (customerToken) {
    const inspected = inspectCustomerToken(customerToken);
    tokenStatus = inspected.status;
    if (inspected.valid) {
      const cleanTokenStr = String(customerToken).trim();
      const rotatedAt = customerPasswordRotatedAtMap.get(inspected.phone) || 0;
      if (revokedCustomerTokensSet.has(cleanTokenStr) || (rotatedAt > 0 && inspected.issuedAt <= rotatedAt)) {
        tokenStatus = 'revoked';
      } else {
        verifiedCustomerPhone = inspected.phone;
        tokenIssuedAt = inspected.issuedAt;
      }
    }
  }

  // If a raw x-customer-phone header was also sent, ensure it matches the verified token
  const rawHeaderPhone = cleanPhoneDigits(req.headers['x-customer-phone'] || req.headers['x-auth-phone'] || '');
  if (rawHeaderPhone && verifiedCustomerPhone && rawHeaderPhone !== verifiedCustomerPhone) {
    console.warn(`🚨 [SECURITY SPOOF BLOCKED] Client sent header phone +91 ${maskPhoneForLog(rawHeaderPhone)} but token belongs to +91 ${maskPhoneForLog(verifiedCustomerPhone)}`);
    verifiedCustomerPhone = '';
    tokenStatus = 'phone_mismatch';
  }

  return {
    isAdmin,
    customerPhone: verifiedCustomerPhone,
    tokenStatus,
    tokenIssuedAt,
    role: isAdmin ? 'admin' : (verifiedCustomerPhone ? 'customer' : 'anonymous')
  };
};

async function resolveAuthContextAsync(
  req,
  AdminAuthModel = AdminAuth,
  adminTokensSet = activeAdminTokensSet,
  CustomerModel = Customer
) {
  const auth = resolveAuthContext(req, adminTokensSet);
  if (auth.isAdmin) return auth;

  const parsedAdmin = parseAdminAuthHeaders(req?.headers);
  const cleanAdmin = parsedAdmin.token;
  if (cleanAdmin && AdminAuthModel && typeof AdminAuthModel.findOne === 'function') {
    try {
      const adminRecord = await AdminAuthModel.findOne({ username: 'admin' }).lean();
      if (adminRecord && Array.isArray(adminRecord.activeSessionTokens) && adminRecord.activeSessionTokens.includes(cleanAdmin)) {
        adminTokensSet.add(cleanAdmin);
        return {
          ...auth,
          isAdmin: true,
          role: 'admin'
        };
      }
    } catch (e) {}
  }

  // DB-backed customer token revocation & password-rotation check (survives restarts/multi-instance)
  const rawCustomerToken = String(req?.headers?.['x-customer-token'] || req?.headers?.['x-auth-token'] || '').trim();
  const useCustomCustomerModel = CustomerModel && CustomerModel !== Customer;
  const canQueryCustomerDb = Boolean(
    auth.customerPhone &&
    rawCustomerToken &&
    CustomerModel &&
    typeof CustomerModel.findOne === 'function' &&
    (useCustomCustomerModel || mongoose.connection.readyState === 1)
  );
  if (canQueryCustomerDb) {
    try {
      const query = CustomerModel.findOne(
        {
          $or: [
            { phone: auth.customerPhone },
            { phone: `+91${auth.customerPhone}` },
            { phone: `91${auth.customerPhone}` },
            { phone: `+91 ${auth.customerPhone}` }
          ]
        },
        { revokedSessionTokens: 1, passwordChangedAt: 1 }
      );
      const custRecord = typeof query?.lean === 'function' ? await query.lean() : await query;
      if (custRecord) {
        const isTokenRevoked =
          Array.isArray(custRecord.revokedSessionTokens) &&
          custRecord.revokedSessionTokens.includes(rawCustomerToken);
        const pwdChangedMs = custRecord.passwordChangedAt ? new Date(custRecord.passwordChangedAt).getTime() : 0;
        const isPreRotationToken = Boolean(
          Number.isFinite(pwdChangedMs) &&
          pwdChangedMs > 0 &&
          auth.tokenIssuedAt > 0 &&
          auth.tokenIssuedAt <= pwdChangedMs
        );
        if (isTokenRevoked || isPreRotationToken) {
          if (isTokenRevoked) revokeCustomerToken(rawCustomerToken);
          if (isPreRotationToken) recordCustomerPasswordRotation(auth.customerPhone, pwdChangedMs);
          return {
            ...auth,
            customerPhone: '',
            tokenStatus: 'revoked',
            role: 'anonymous'
          };
        }
      }
    } catch (e) {}
  }

  return auth;
}

// --- OTP & CUSTOMER VERIFICATION ROUTE HANDLERS (FAIL-CLOSED, PURPOSE-BOUND, SINGLE-USE) ---
const SAFE_SMS_PROVIDER_NAMES = new Set(['fast2sms', '2factor', 'msg91', 'twilio', 'webhook', 'test_mock', 'none']);

function sanitizeSmsProviderName(rawProvider) {
  const normalized = String(rawProvider || 'none').trim().toLowerCase();
  return SAFE_SMS_PROVIDER_NAMES.has(normalized) ? normalized : 'provider';
}

function createOtpRouteHandlers({
  OtpSessionModel = OtpSession,
  CustomerModel = Customer,
  dispatchSms = dispatchSmsOtp,
  hashOtpFn = hashOtp,
  hashVerifiedTokenFn = hashVerifiedOtpToken,
  generateOtpFn = generateSecureOtp,
  signCustomerTokenFn = signCustomerToken,
  signTrackingTokenFn = signTrackingToken,
  isTestOtpAllowedFn = isTestOtpAllowed,
  nowFn = () => Date.now(),
  inFlightLocksMap = inFlightSmsLocks,
  recentDispatchesMap = recentDispatches,
  env = process.env
} = {}) {
  const buildPhoneQuery = (cleanPhone) => ({
    $or: [
      { phone: cleanPhone },
      { phone: `+91${cleanPhone}` },
      { phone: `91${cleanPhone}` },
      { phone: `+91 ${cleanPhone}` }
    ]
  });

  const validatePendingVerificationToken = async (cleanPhone, rawVerifiedToken, expectedPurpose) => {
    if (typeof rawVerifiedToken !== 'string' || rawVerifiedToken.trim().length < 16) {
      return { ok: false, error: 'OTP_VERIFICATION_REQUIRED' };
    }
    const tokenHash = hashVerifiedTokenFn(rawVerifiedToken.trim());
    const nowDate = new Date(nowFn());

    const record = await OtpSessionModel.findOne({
      phone: cleanPhone,
      verifiedTokenHash: tokenHash,
      verifiedPurpose: expectedPurpose,
      verifiedConsumed: false,
      verifiedExpiresAt: { $gt: nowDate }
    });

    if (!record) {
      return { ok: false, error: 'INVALID_OR_EXPIRED_VERIFICATION_TOKEN' };
    }
    return { ok: true, tokenHash };
  };

  const consumeVerificationToken = async (cleanPhone, tokenHash, expectedPurpose) => {
    const nowDate = new Date(nowFn());
    const consumed = await OtpSessionModel.findOneAndUpdate(
      {
        phone: cleanPhone,
        verifiedTokenHash: tokenHash,
        verifiedPurpose: expectedPurpose,
        verifiedConsumed: false,
        verifiedExpiresAt: { $gt: nowDate }
      },
      {
        $set: {
          verifiedConsumed: true,
          verifiedTokenHash: null,
          verifiedToken: null,
          consumedAt: nowDate
        }
      },
      { returnDocument: 'after' }
    );
    return Boolean(consumed);
  };

  return {
    // 1. Send / Generate OTP (Explicit failure when unconfigured or dispatch fails; never claims OTP sent)
    async sendOtp(req, res) {
      try {
        const { phone, purpose } = req.body || {};
        const cleanPhone = cleanPhoneDigits(phone);
        if (!cleanPhone || cleanPhone.length !== 10) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_PHONE',
            message: 'தயவுசெய்து சரியான 10-இலக்க மொபைல் எண்ணை உள்ளிடவும். (Please enter a valid 10-digit mobile number)'
          });
        }

        const normalizedPurpose = normalizeOtpPurpose(purpose);
        if (!normalizedPurpose) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_OTP_PURPOSE',
            message: 'தவறான OTP நோக்கம். (Invalid OTP purpose)'
          });
        }

        const now = nowFn();
        // Phone-scoped lock & recent-dispatch key: prevents simultaneous cross-purpose SMS dispatches & duplicate upserts
        const lockKey = cleanPhone;

        // 1. SYNCHRONOUS PHONE-SCOPED LOCK CHECK: Serialize all concurrent OTP requests for the same phone across all purposes
        if (inFlightLocksMap.has(lockKey)) {
          const inFlight = inFlightLocksMap.get(lockKey);
          console.log(`🔒 [SMS In-Flight Mutex] Concurrent request joined active phone lock for +91 ${maskPhoneForLog(cleanPhone)}. Zero additional SMS calls.`);
          try {
            const joined = await inFlight.promise;
            if (inFlight.purpose !== normalizedPurpose && joined.statusCode === 200) {
              return res.status(429).json({
                success: false,
                error: 'RESEND_COOLDOWN',
                message: `தயவுசெய்து ${RESEND_COOLDOWN_SECONDS} வினாடிகள் காத்திருந்து மீண்டும் முயற்சிக்கவும். (An OTP was just requested for this mobile number. Please wait ${RESEND_COOLDOWN_SECONDS}s.)`,
                retryAfter: RESEND_COOLDOWN_SECONDS
              });
            }
            return res.status(joined.statusCode || 200).json(joined.payload);
          } catch (inFlightErr) {
            return res.status(500).json({
              success: false,
              error: 'OTP_DISPATCH_IN_FLIGHT_ERROR',
              message: 'SMS OTP அனுப்புவதில் பிழை ஏற்பட்டது. தயவுசெய்து மீண்டும் முயற்சிக்கவும். (Failed to process OTP request.)'
            });
          }
        }

        // 2. SYNCHRONOUS CROSS-PURPOSE COOLDOWN CHECK (phone-scoped; same-purpose alreadyDispatched is verified against active DB session inside lock)
        const preLockRecent = recentDispatchesMap.get(lockKey);
        if (preLockRecent && preLockRecent.responsePayload?.success === true) {
          const elapsedSec = Math.floor((now - preLockRecent.timestamp) / 1000);
          if (elapsedSec < RESEND_COOLDOWN_SECONDS && preLockRecent.purpose && preLockRecent.purpose !== normalizedPurpose) {
            const retryAfter = RESEND_COOLDOWN_SECONDS - elapsedSec;
            return res.status(429).json({
              success: false,
              error: 'RESEND_COOLDOWN',
              message: `தயவுசெய்து ${retryAfter} வினாடிகள் காத்திருந்து மீண்டும் முயற்சிக்கவும். (Please wait ${retryAfter}s before requesting an OTP for another action.)`,
              retryAfter
            });
          }
        }

        // 3. SYNCHRONOUSLY ACQUIRE PHONE-SCOPED LOCK BEFORE ANY ASYNC OPERATION
        let resolveLock;
        let rejectLock;
        const lockPromise = new Promise((resolve, reject) => {
          resolveLock = resolve;
          rejectLock = reject;
        });
        // Attach no-op rejection handler immediately so a solo DB failure never triggers Node.js UnhandledPromiseRejection (F-2167-3);
        // waiting concurrent callers still await lockPromise directly and catch the rejection cleanly.
        lockPromise.catch(() => {});
        inFlightLocksMap.set(lockKey, { promise: lockPromise, purpose: normalizedPurpose });

        try {
          // Database session & cooldown check (skips buffering hang if default Mongoose model is disconnected so unconfigured SMS fails fast with 503)
          const skipDisconnectedDefaultLookup = OtpSessionModel === OtpSession && mongoose.connection.readyState !== 1;
          const existingQuery = skipDisconnectedDefaultLookup ? null : OtpSessionModel.findOne({ phone: cleanPhone });
          const existing = existingQuery
            ? (typeof existingQuery?.lean === 'function' ? await existingQuery.lean() : await existingQuery)
            : null;

          // Protect active, unconsumed, unexpired post-OTP verification token sessions from unauthenticated overwrite (F-2167-4)
          const hasActiveVerifiedSession = Boolean(
            existing &&
            existing.verifiedTokenHash &&
            existing.verifiedConsumed !== true &&
            existing.verifiedExpiresAt &&
            new Date(existing.verifiedExpiresAt).getTime() > now
          );
          if (hasActiveVerifiedSession) {
            recentDispatchesMap.delete(lockKey);
            const retryAfter = Math.max(1, Math.ceil((new Date(existing.verifiedExpiresAt).getTime() - now) / 1000));
            const activeVerifiedPayload = {
              success: false,
              error: 'VERIFICATION_SESSION_ACTIVE',
              message: 'OTP சரிபார்ப்பு ஏற்கனவே முடிந்து செயலில் உள்ளது. தயவுசெய்து பதிவை முடிக்கவும் அல்லது சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும். (An active OTP verification session already exists for this mobile number.)',
              retryAfter
            };
            resolveLock({ statusCode: 429, payload: activeVerifiedPayload });
            return res.status(429).json(activeVerifiedPayload);
          }

          const hasActiveUnconsumedOtp = Boolean(
            existing &&
            existing.otpHash &&
            !existing.otpConsumed &&
            existing.expiresAt &&
            new Date(existing.expiresAt).getTime() > now
          );

          // Same-purpose dispatch cache check: ONLY return alreadyDispatched=true when a valid, active, unconsumed OTP session exists in DB (F-2167-4)
          const recent = recentDispatchesMap.get(lockKey);
          if (recent && recent.responsePayload?.success === true) {
            const elapsedSec = Math.floor((now - recent.timestamp) / 1000);
            if (!hasActiveUnconsumedOtp || elapsedSec >= RESEND_COOLDOWN_SECONDS) {
              recentDispatchesMap.delete(lockKey);
            } else {
              const retryAfter = RESEND_COOLDOWN_SECONDS - elapsedSec;
              if (recent.purpose && recent.purpose !== normalizedPurpose) {
                const crossPayload = {
                  success: false,
                  error: 'RESEND_COOLDOWN',
                  message: `தயவுசெய்து ${retryAfter} வினாடிகள் காத்திருந்து மீண்டும் முயற்சிக்கவும். (Please wait ${retryAfter}s before requesting an OTP for another action.)`,
                  retryAfter
                };
                resolveLock({ statusCode: 429, payload: crossPayload });
                return res.status(429).json(crossPayload);
              }
              console.log(`⏱️ [SMS Duplicate Guard] Cooldown active for +91 ${maskPhoneForLog(cleanPhone)} (${elapsedSec}s elapsed).`);
              const alreadyPayload = {
                ...recent.responsePayload,
                alreadyDispatched: true,
                resendCooldown: retryAfter,
                message: `OTP ஏற்கனவே உங்கள் மொபைல் எண்ணிற்கு அனுப்பப்பட்டது. (${retryAfter}s காத்திருக்கவும்)`
              };
              resolveLock({ statusCode: 200, payload: alreadyPayload });
              return res.status(200).json(alreadyPayload);
            }
          }

          if (hasActiveUnconsumedOtp && existing.lastSentAt) {
            const elapsedSeconds = Math.floor((now - new Date(existing.lastSentAt).getTime()) / 1000);
            if (elapsedSeconds < RESEND_COOLDOWN_SECONDS) {
              const retryAfter = RESEND_COOLDOWN_SECONDS - elapsedSeconds;
              console.log(`⏱️ [SMS DB Cooldown Guard] DB Cooldown active for +91 ${maskPhoneForLog(cleanPhone)} (${elapsedSeconds}s elapsed).`);
              const cooldownPayload = {
                success: false,
                error: 'RESEND_COOLDOWN',
                message: `தயவுசெய்து ${retryAfter} வினாடிகள் காத்திருந்து மீண்டும் முயற்சிக்கவும். (Please wait ${retryAfter}s before requesting a new OTP)`,
                retryAfter
              };
              resolveLock({ statusCode: 429, payload: cooldownPayload });
              return res.status(429).json(cooldownPayload);
            }
          }

          // Generate Secure 6-Digit OTP (never logged or returned in API responses)
          const otp = generateOtpFn();
          const otpHash = hashOtpFn(cleanPhone, otp);
          const expiresAt = new Date(now + OTP_EXPIRY_MINUTES * 60 * 1000);

          // Dispatch via configured SMS Gateway BEFORE claiming delivery or persisting active OTP cooldown
          let dispatchResult;
          try {
            dispatchResult = await dispatchSms(cleanPhone, otp, normalizedPurpose);
          } catch (dispatchErr) {
            console.error('❌ [OTP Dispatch Exception]:', dispatchErr?.message || 'Unknown error');
            dispatchResult = { success: false, provider: 'provider', error: 'SMS_DISPATCH_FAILED' };
          }

          if (!dispatchResult || dispatchResult.success !== true) {
            const isUnconfigured =
              dispatchResult?.error === 'SMS_GATEWAY_NOT_CONFIGURED' ||
              dispatchResult?.error === 'FAST2SMS_API_KEY_NOT_CONFIGURED' ||
              dispatchResult?.error === 'INVALID_API_KEY_PLACEHOLDER' ||
              dispatchResult?.provider === 'none' ||
              !dispatchResult?.provider;

            const safeProvider = sanitizeSmsProviderName(isUnconfigured ? 'none' : dispatchResult?.provider);
            const errorCode = isUnconfigured ? 'SMS_GATEWAY_NOT_CONFIGURED' : 'SMS_DISPATCH_FAILED';
            const statusCode = isUnconfigured ? 503 : 502;
            const userMessage = isUnconfigured
              ? 'SMS OTP சேவை தற்போது கிடைக்கவில்லை. தயவுசெய்து பின்னர் முயற்சிக்கவும் அல்லது மையத்தைத் தொடர்பு கொள்ளவும். (SMS OTP service is currently unavailable. Please try again later or contact the centre.)'
              : 'SMS OTP அனுப்ப முடியவில்லை. தயவுசெய்து சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும். (Failed to deliver SMS OTP. Please try again later.)';

            const failurePayload = {
              success: false,
              error: errorCode,
              message: userMessage,
              deliveryStatus: {
                dispatched: false,
                provider: safeProvider,
                error: errorCode
              }
            };

            resolveLock({ statusCode, payload: failurePayload });
            return res.status(statusCode).json(failurePayload);
          }

          // Only persist OTP session and cooldown AFTER confirmed SMS dispatch (handle unique index E11000 safely)
          const sessionSetDoc = {
            phone: cleanPhone,
            otpHash,
            otpConsumed: false,
            purpose: normalizedPurpose,
            expiresAt,
            attempts: 0,
            maxAttempts: MAX_OTP_ATTEMPTS,
            lastSentAt: new Date(now),
            verifiedToken: null,
            verifiedTokenHash: null,
            verifiedPurpose: null,
            verifiedAt: null,
            verifiedExpiresAt: null,
            verifiedConsumed: false,
            consumedAt: null
          };

          try {
            await OtpSessionModel.findOneAndUpdate(
              { phone: cleanPhone },
              { $set: sessionSetDoc },
              { upsert: true, returnDocument: 'after' }
            );
          } catch (upsertErr) {
            if (upsertErr && upsertErr.code === 11000) {
              // Safe recovery from cross-instance duplicate-key race on unique phone index;
              // never overwrite an active unconsumed verifiedTokenHash session.
              const racingQuery = OtpSessionModel.findOne({ phone: cleanPhone });
              const racingDoc = racingQuery
                ? (typeof racingQuery?.lean === 'function' ? await racingQuery.lean() : await racingQuery)
                : null;
              if (
                racingDoc &&
                racingDoc.verifiedTokenHash &&
                racingDoc.verifiedConsumed !== true &&
                racingDoc.verifiedExpiresAt &&
                new Date(racingDoc.verifiedExpiresAt).getTime() > now
              ) {
                const retryAfter = Math.max(1, Math.ceil((new Date(racingDoc.verifiedExpiresAt).getTime() - now) / 1000));
                const activePayload = {
                  success: false,
                  error: 'VERIFICATION_SESSION_ACTIVE',
                  message: 'OTP சரிபார்ப்பு ஏற்கனவே முடிந்து செயலில் உள்ளது. தயவுசெய்து பதிவை முடிக்கவும் அல்லது சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும். (An active OTP verification session already exists for this mobile number.)',
                  retryAfter
                };
                resolveLock({ statusCode: 429, payload: activePayload });
                return res.status(429).json(activePayload);
              }

              const retried = await OtpSessionModel.findOneAndUpdate(
                { phone: cleanPhone },
                { $set: sessionSetDoc },
                { upsert: false, returnDocument: 'after' }
              );
              if (!retried) {
                const dupPayload = {
                  success: false,
                  error: 'RESEND_COOLDOWN',
                  message: `தயவுசெய்து ${RESEND_COOLDOWN_SECONDS} வினாடிகள் காத்திருந்து மீண்டும் முயற்சிக்கவும். (Please wait ${RESEND_COOLDOWN_SECONDS}s before requesting a new OTP)`,
                  retryAfter: RESEND_COOLDOWN_SECONDS
                };
                resolveLock({ statusCode: 429, payload: dupPayload });
                return res.status(429).json(dupPayload);
              }
            } else {
              throw upsertErr;
            }
          }

          const maskedPhone = maskPhoneForLog(cleanPhone);
          const safeProvider = sanitizeSmsProviderName(dispatchResult.provider);
          const responsePayload = {
            success: true,
            message: `OTP உங்கள் மொபைல் எண் +91 ${maskedPhone}-க்கு வெற்றிகரமாக அனுப்பப்பட்டது.`,
            expiresIn: OTP_EXPIRY_MINUTES * 60,
            resendCooldown: RESEND_COOLDOWN_SECONDS,
            deliveryStatus: {
              dispatched: true,
              provider: safeProvider
            }
          };

          // Cache ONLY successful dispatches (phone-scoped with purpose metadata)
          recentDispatchesMap.set(lockKey, {
            timestamp: nowFn(),
            purpose: normalizedPurpose,
            responsePayload
          });

          resolveLock({ statusCode: 200, payload: responsePayload });
          return res.status(200).json(responsePayload);
        } catch (err) {
          console.error('OTP Send Execution Error:', err?.message || 'Unknown error');
          rejectLock(err);
          return res.status(500).json({
            success: false,
            error: 'OTP_SEND_FAILED',
            message: 'SMS OTP அனுப்புவதில் பிழை ஏற்பட்டது. தயவுசெய்து மீண்டும் முயற்சிக்கவும். (Failed to process OTP request.)'
          });
        } finally {
          inFlightLocksMap.delete(lockKey);
        }
      } catch (err) {
        console.error('OTP Send Synchronous Error:', err?.message || 'Unknown error');
        return res.status(500).json({
          success: false,
          error: 'OTP_SEND_FAILED',
          message: 'SMS OTP அனுப்புவதில் பிழை ஏற்பட்டது. தயவுசெய்து மீண்டும் முயற்சிக்கவும். (Failed to process OTP request.)'
        });
      }
    },

    // 2. Verify OTP (Strict purpose binding, single-use OTP consumption, server-persisted verifiedTokenHash)
    async verifyOtp(req, res) {
      try {
        const { phone, otp, purpose } = req.body || {};
        const cleanPhone = cleanPhoneDigits(phone);
        if (!cleanPhone || cleanPhone.length !== 10) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_PHONE',
            message: 'சரியான 10-இலக்க மொபைல் எண் தேவை.'
          });
        }

        const normalizedPurpose = normalizeOtpPurpose(purpose);
        if (!normalizedPurpose) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_OTP_PURPOSE',
            message: 'தவறான OTP நோக்கம். (Invalid OTP purpose)'
          });
        }

        const inputOtp = String(otp || '').trim();
        if (!inputOtp || (inputOtp.length !== 4 && inputOtp.length !== 6)) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_OTP_FORMAT',
            message: 'தயவுசெய்து சரியான OTP எண்ணை உள்ளிடவும்.'
          });
        }

        const session = await OtpSessionModel.findOne({ phone: cleanPhone });
        if (!session || session.otpConsumed || !session.otpHash) {
          return res.status(400).json({
            success: false,
            error: 'OTP_NOT_FOUND',
            message: 'OTP கோரப்படவில்லை அல்லது காலாவதியாகிவிட்டது. தயவுசெய்து புதிய OTP பெறவும். (OTP not found or expired)'
          });
        }

        const nowDate = new Date(nowFn());

        // Check Expiration
        if (nowDate > new Date(session.expiresAt)) {
          await OtpSessionModel.deleteOne({ _id: session._id });
          recentDispatchesMap.delete(cleanPhone);
          return res.status(410).json({
            success: false,
            error: 'OTP_EXPIRED',
            message: 'OTP காலாவதியாகிவிட்டது (OTP has expired). தயவுசெய்து புதிய OTP கோரவும்.'
          });
        }

        // Strict Purpose Binding: prevent an OTP requested for one flow (e.g. track) from verifying another (e.g. register)
        const sessionPurpose = normalizeOtpPurpose(session.purpose);
        if (!sessionPurpose || sessionPurpose !== normalizedPurpose) {
          return res.status(400).json({
            success: false,
            error: 'OTP_PURPOSE_MISMATCH',
            message: 'இந்த OTP வேறு சேவைக்காக கோரப்பட்டது. தயவுசெய்து புதிய OTP பெறவும். (OTP purpose mismatch. Please request a new OTP.)'
          });
        }

        const maxAllowed = session.maxAttempts || MAX_OTP_ATTEMPTS;

        // Check Attempts Limit
        if (session.attempts >= maxAllowed) {
          await OtpSessionModel.deleteOne({ _id: session._id });
          recentDispatchesMap.delete(cleanPhone);
          return res.status(429).json({
            success: false,
            error: 'MAX_ATTEMPTS_EXCEEDED',
            message: 'அதிக முறை தவறான OTP உள்ளிடப்பட்டது. பாதுகாப்பு கருதி புதிய OTP பெறவும். (Maximum attempts exceeded)',
            attemptsRemaining: 0
          });
        }

        // Validate OTP with constant-time digest comparison (dev-mode test OTP strictly disabled in production & staging)
        const computedOtpHash = hashOtpFn(cleanPhone, inputOtp);
        const isHashValid = timingSafeEqualHex(computedOtpHash, session.otpHash);
        const isDevTestValid = isTestOtpAllowedFn(env) && timingSafeEqualHex(
          crypto.createHash('sha256').update(inputOtp).digest('hex'),
          crypto.createHash('sha256').update(String(env.TEST_OTP || '998877')).digest('hex')
        );

        if (!isHashValid && !isDevTestValid) {
          // Atomic MongoDB $inc prevents concurrent invalid-attempt races from exceeding maxAttempts
          const incremented = await OtpSessionModel.findOneAndUpdate(
            {
              _id: session._id,
              phone: cleanPhone,
              purpose: normalizedPurpose,
              otpHash: session.otpHash,
              otpConsumed: { $ne: true },
              expiresAt: { $gt: nowDate },
              attempts: { $lt: maxAllowed }
            },
            { $inc: { attempts: 1 } },
            { returnDocument: 'after' }
          );

          if (!incremented) {
            const latest = await OtpSessionModel.findOne({ _id: session._id });
            if (latest && latest.attempts >= (latest.maxAttempts || MAX_OTP_ATTEMPTS)) {
              await OtpSessionModel.deleteOne({ _id: session._id });
              recentDispatchesMap.delete(cleanPhone);
              return res.status(429).json({
                success: false,
                error: 'MAX_ATTEMPTS_EXCEEDED',
                message: 'அதிக முறை தவறான OTP உள்ளிடப்பட்டது. புதிய OTP பெறவும். (Maximum attempts exceeded)',
                attemptsRemaining: 0
              });
            }
            if (latest && nowDate > new Date(latest.expiresAt)) {
              await OtpSessionModel.deleteOne({ _id: session._id });
              recentDispatchesMap.delete(cleanPhone);
              return res.status(410).json({
                success: false,
                error: 'OTP_EXPIRED',
                message: 'OTP காலாவதியாகிவிட்டது (OTP has expired). தயவுசெய்து புதிய OTP கோரவும்.'
              });
            }
            return res.status(400).json({
              success: false,
              error: 'OTP_NOT_FOUND',
              message: 'OTP ஏற்கனவே பயன்படுத்தப்பட்டது அல்லது காலாவதியாகிவிட்டது. (OTP already used or expired)'
            });
          }

          const remainingAttempts = (incremented.maxAttempts || MAX_OTP_ATTEMPTS) - incremented.attempts;
          if (remainingAttempts <= 0) {
            await OtpSessionModel.deleteOne({ _id: incremented._id });
            recentDispatchesMap.delete(cleanPhone);
            return res.status(429).json({
              success: false,
              error: 'MAX_ATTEMPTS_EXCEEDED',
              message: 'அதிக முறை தவறான OTP உள்ளிடப்பட்டது. புதிய OTP பெறவும். (Maximum attempts exceeded)',
              attemptsRemaining: 0
            });
          }

          return res.status(400).json({
            success: false,
            error: 'INVALID_OTP',
            message: `தவறான OTP எண் (Invalid OTP). மீதமுள்ள முயற்சிகள்: ${remainingAttempts}`,
            attemptsRemaining: remainingAttempts
          });
        }

        // Strict atomic OTP consumption filter: binds id, phone, purpose, hash, unconsumed, unexpired, and within attempts
        const atomicConsumeFilter = {
          _id: session._id,
          phone: cleanPhone,
          purpose: normalizedPurpose,
          otpHash: session.otpHash,
          otpConsumed: { $ne: true },
          expiresAt: { $gt: nowDate },
          attempts: { $lt: maxAllowed }
        };

        // Purpose: 'track' -> issue ephemeral trackingToken ONLY (NEVER verifiedToken or customerToken)
        if (normalizedPurpose === 'track') {
          const deleted = await OtpSessionModel.findOneAndDelete(atomicConsumeFilter);
          if (!deleted) {
            return res.status(400).json({
              success: false,
              error: 'OTP_NOT_FOUND',
              message: 'OTP ஏற்கனவே பயன்படுத்தப்பட்டது அல்லது காலாவதியாகிவிட்டது. (OTP already used or expired)'
            });
          }

          // Invalidate dispatch cache immediately after OTP consumption so subsequent resends never return stale alreadyDispatched (F-2167-4)
          recentDispatchesMap.delete(cleanPhone);

          const trackingToken = signTrackingTokenFn(cleanPhone);
          return res.json({
            success: true,
            message: '✅ OTP வெற்றிகரமாக சரிபார்க்கப்பட்டது! (OTP verified successfully)',
            purpose: 'track',
            trackingToken,
            phone: cleanPhone
          });
        }

        // Purpose: 'register' or 'reset_password' -> atomically consume OTP and persist single-use verifiedTokenHash
        const verifiedToken = `ovtok_${crypto.randomBytes(32).toString('hex')}`;
        const verifiedTokenHash = hashVerifiedTokenFn(verifiedToken);
        const verifiedExpiresAt = new Date(nowFn() + VERIFIED_TOKEN_EXPIRY_MS);

        const updatedSession = await OtpSessionModel.findOneAndUpdate(
          atomicConsumeFilter,
          {
            $set: {
              otpHash: '',
              otpConsumed: true,
              verifiedToken: null,
              verifiedTokenHash,
              verifiedPurpose: normalizedPurpose,
              verifiedAt: nowDate,
              verifiedExpiresAt,
              expiresAt: verifiedExpiresAt,
              verifiedConsumed: false,
              consumedAt: null
            }
          },
          { returnDocument: 'after' }
        );

        if (!updatedSession) {
          return res.status(400).json({
            success: false,
            error: 'OTP_NOT_FOUND',
            message: 'OTP ஏற்கனவே பயன்படுத்தப்பட்டது அல்லது காலாவதியாகிவிட்டது. (OTP already used or expired)'
          });
        }

        // Invalidate dispatch cache immediately after OTP consumption (F-2167-4)
        recentDispatchesMap.delete(cleanPhone);

        return res.json({
          success: true,
          message: '✅ OTP வெற்றிகரமாக சரிபார்க்கப்பட்டது! (OTP verified successfully)',
          purpose: normalizedPurpose,
          verifiedToken,
          expiresIn: Math.floor(VERIFIED_TOKEN_EXPIRY_MS / 1000),
          phone: cleanPhone
        });
      } catch (err) {
        console.error('OTP Verify Error:', err?.message || 'Unknown error');
        return res.status(500).json({
          success: false,
          error: 'OTP_VERIFY_FAILED',
          message: 'OTP சரிபார்ப்பில் பிழை ஏற்பட்டது. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.'
        });
      }
    },

    // 3. Customer Registration (Requires valid, unexpired, single-use server-issued 'register' verifiedToken)
    async registerCustomer(req, res) {
      try {
        const { phone, verifiedToken, name, dob, aadhaarNo, password } = req.body || {};
        const cleanPhone = cleanPhoneDigits(phone);
        if (!cleanPhone || cleanPhone.length !== 10) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_PHONE',
            message: '10-இலக்க மொபைல் எண் தேவை.'
          });
        }

        // Strict server-side OTP verification check BEFORE input mutation (never trusts truthy verifiedToken)
        const tokenCheck = await validatePendingVerificationToken(cleanPhone, verifiedToken, 'register');
        if (!tokenCheck.ok) {
          return res.status(401).json({
            success: false,
            error: tokenCheck.error,
            message: 'OTP சரிபார்ப்பு தேவை அல்லது காலாவதியாகிவிட்டது. தயவுசெய்து புதிய OTP பெறவும். (Valid registration OTP verification required.)'
          });
        }

        if (!name || !dob || !aadhaarNo || !password || typeof password !== 'string' || password.length < 8) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_INPUT',
            message: 'அனைத்து விவரங்களையும் சரியாக உள்ளிடவும். கடவுச்சொல் குறைந்தது 8 எழுத்துக்கள் இருக்க வேண்டும்.'
          });
        }

        // Atomic single-use token consumption (defeats replay & concurrent double-use)
        const consumed = await consumeVerificationToken(cleanPhone, tokenCheck.tokenHash, 'register');
        if (!consumed) {
          return res.status(401).json({
            success: false,
            error: 'INVALID_OR_EXPIRED_VERIFICATION_TOKEN',
            message: 'OTP சரிபார்ப்பு ஏற்கனவே பயன்படுத்தப்பட்டது அல்லது காலாவதியாகிவிட்டது. (Verification token already used or expired.)'
          });
        }

        const salt = crypto.randomBytes(16).toString('hex');
        const passwordHash = hashCustomerPassword(password, salt);
        const cleanAadhaar = String(aadhaarNo).replace(/\D/g, '').slice(0, 12);
        const customerToken = signCustomerTokenFn(cleanPhone);

        const customer = await CustomerModel.findOneAndUpdate(
          { phone: cleanPhone },
          {
            $set: {
              phone: cleanPhone,
              name: sanitizeInput(name),
              dob: sanitizeInput(dob),
              aadhaarNo: cleanAadhaar,
              passwordHash,
              passwordSalt: salt,
              activeSessionTokens: [customerToken],
              profile: {
                name: sanitizeInput(name),
                dob: sanitizeInput(dob),
                aadhaarNo: cleanAadhaar,
                complete: true
              },
              updatedAt: new Date(nowFn())
            }
          },
          { upsert: true, returnDocument: 'after' }
        );

        const safeCustomer = typeof customer?.toObject === 'function' ? customer.toObject() : { ...customer };
        delete safeCustomer.passwordHash;
        delete safeCustomer.passwordSalt;
        delete safeCustomer.activeSessionTokens;
        delete safeCustomer.revokedSessionTokens;
        delete safeCustomer.aadhaarNo;
        delete safeCustomer.aadhar;
        if (safeCustomer.profile && typeof safeCustomer.profile === 'object') {
          delete safeCustomer.profile.aadhaarNo;
          delete safeCustomer.profile.aadhar;
        }

        return res.json({
          success: true,
          message: '✅ புதிய கணக்கு வெற்றிகரமாக உருவாக்கப்பட்டது!',
          customerToken,
          phone: cleanPhone,
          customer: safeCustomer
        });
      } catch (err) {
        console.error('Customer register error:', err?.message || 'Unknown error');
        return res.status(500).json({
          success: false,
          error: 'REGISTRATION_FAILED',
          message: 'கணக்கு உருவாக்குவதில் பிழை ஏற்பட்டது.'
        });
      }
    },

    // 4. Customer Set / Reset Password (Requires valid, unexpired, single-use server-issued 'reset_password' verifiedToken)
    async setCustomerPassword(req, res) {
      try {
        const { phone, verifiedToken, newPassword } = req.body || {};
        const cleanPhone = cleanPhoneDigits(phone);
        if (!cleanPhone || cleanPhone.length !== 10) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_PHONE',
            message: '10-இலக்க மொபைல் எண் தேவை.'
          });
        }

        // Strict server-side OTP verification check BEFORE password rotation
        const tokenCheck = await validatePendingVerificationToken(cleanPhone, verifiedToken, 'reset_password');
        if (!tokenCheck.ok) {
          return res.status(401).json({
            success: false,
            error: tokenCheck.error,
            message: 'OTP சரிபார்ப்பு தேவை அல்லது காலாவதியாகிவிட்டது. தயவுசெய்து புதிய OTP பெறவும். (Valid password-reset OTP verification required.)'
          });
        }

        if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 8) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_INPUT',
            message: 'புதிய கடவுச்சொல் குறைந்தது 8 எழுத்துக்கள் இருக்க வேண்டும். (Password must be at least 8 characters)'
          });
        }

        // Atomic single-use token consumption (defeats replay & concurrent double-use)
        const consumed = await consumeVerificationToken(cleanPhone, tokenCheck.tokenHash, 'reset_password');
        if (!consumed) {
          return res.status(401).json({
            success: false,
            error: 'INVALID_OR_EXPIRED_VERIFICATION_TOKEN',
            message: 'OTP சரிபார்ப்பு ஏற்கனவே பயன்படுத்தப்பட்டது அல்லது காலாவதியாகிவிட்டது. (Verification token already used or expired.)'
          });
        }

        const salt = crypto.randomBytes(16).toString('hex');
        const passwordHash = hashCustomerPassword(newPassword, salt);
        const rotationTs = Date.now();
        recordCustomerPasswordRotation(cleanPhone, rotationTs);
        const newCustomerToken = signCustomerTokenFn(cleanPhone, Math.max(Date.now(), rotationTs + 1));

        const customer = await CustomerModel.findOneAndUpdate(
          buildPhoneQuery(cleanPhone),
          {
            $set: {
              passwordHash,
              passwordSalt: salt,
              activeSessionTokens: [newCustomerToken], // Revokes all previous sessions
              passwordChangedAt: new Date(rotationTs),
              updatedAt: new Date(nowFn())
            }
          },
          { returnDocument: 'after' }
        );

        if (!customer) {
          return res.status(404).json({
            success: false,
            error: 'CUSTOMER_NOT_FOUND',
            message: 'வாடிக்கையாளர் கணக்கு கிடைக்கவில்லை.'
          });
        }

        const safeCustomer = typeof customer?.toObject === 'function' ? customer.toObject() : { ...customer };
        delete safeCustomer.passwordHash;
        delete safeCustomer.passwordSalt;
        delete safeCustomer.activeSessionTokens;
        delete safeCustomer.revokedSessionTokens;
        delete safeCustomer.aadhaarNo;
        delete safeCustomer.aadhar;
        if (safeCustomer.profile && typeof safeCustomer.profile === 'object') {
          delete safeCustomer.profile.aadhaarNo;
          delete safeCustomer.profile.aadhar;
        }

        return res.json({
          success: true,
          message: '✅ புதிய கடவுச்சொல் வெற்றிகரமாக அமைக்கப்பட்டது! (Password updated successfully)',
          customerToken: newCustomerToken,
          phone: cleanPhone,
          customer: safeCustomer
        });
      } catch (err) {
        console.error('Customer set password error:', err?.message || 'Unknown error');
        return res.status(500).json({
          success: false,
          error: 'SET_PASSWORD_FAILED',
          message: 'கடவுச்சொல் மாற்றுவதில் பிழை ஏற்பட்டது.'
        });
      }
    }
  };
}

const defaultOtpHandlers = createOtpRouteHandlers();

// --- OTP API ENDPOINTS ---

// 1. Send / Generate OTP
app.post('/api/otp/send', otpSendLimiter, (req, res) => defaultOtpHandlers.sendOtp(req, res));

// 2. Verify OTP
app.post('/api/otp/verify', otpVerifyLimiter, (req, res) => defaultOtpHandlers.verifyOtp(req, res));

// 3. Resend OTP
app.post('/api/otp/resend', otpSendLimiter, (req, res) => defaultOtpHandlers.sendOtp(req, res));

// 4. Issue / Restore Authenticated Customer Session Token (Server-Verified Only)
app.post('/api/customer/session', customerAuthLimiter, async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    const { phone } = req.body || {};
    const cleanPhone = cleanPhoneDigits(phone);
    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_PHONE',
        message: 'Valid 10-digit mobile number required.'
      });
    }

    // Authorization Guard: Only allow session token refresh if already authorized for this phone, or admin
    if (!auth.isAdmin && (!auth.customerPhone || auth.customerPhone !== cleanPhone)) {
      return res.status(401).json({
        success: false,
        error: 'UNAUTHORIZED',
        message: 'OTP authentication required to obtain a customer session token.'
      });
    }

    const customerToken = signCustomerToken(cleanPhone);
    return res.json({
      success: true,
      customerToken,
      phone: cleanPhone
    });
  } catch (err) {
    console.error('Customer session refresh error:', err?.message || 'Unknown error');
    res.status(500).json({ success: false, error: 'SESSION_REFRESH_FAILED', message: 'Failed to issue session token.' });
  }
});

// --- ADMIN AUTHENTICATION API (SECURE SERVER-SIDE AUTH & PASSWORD MANAGEMENT) ---

const customerPasswordLoginLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 10,
  message: 'அதிக முறை வாடிக்கையாளர் உள்நுழைவு முயற்சிக்கப்பட்டது. 5 நிமிடம் கழித்து முயற்சிக்கவும். (Too many customer login attempts)'
});

const adminAuthLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 12,
  message: 'அதிக முறை அட்மின் உள்நுழைவு முயற்சிக்கப்பட்டது. 5 நிமிடம் கழித்து முயற்சிக்கவும். (Too many admin attempts)'
});

// 1. Admin Login (Server-Side PBKDF2 Password Verification & Dynamic Session Token Generation)
app.post('/api/admin/login', adminAuthLimiter, async (req, res) => {
  try {
    const { password } = req.body || {};
    if (!password || typeof password !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'MISSING_PASSWORD',
        message: 'தயவுசெய்து அட்மின் கடவுச்சொல்லை உள்ளிடவும். (Admin password required)'
      });
    }

    let adminRecord = await AdminAuth.findOne({ username: 'admin' });
    if (!adminRecord) {
      await initializeAdminAuth();
      adminRecord = await AdminAuth.findOne({ username: 'admin' });
    }

    if (!adminRecord || !verifyAdminPassword(password, adminRecord.passwordSalt, adminRecord.passwordHash)) {
      console.warn(`🚨 [SECURITY AUDIT] Failed admin login attempt from IP: ${req.ip || 'unknown'}`);
      return res.status(401).json({
        success: false,
        error: 'INVALID_CREDENTIALS',
        message: '❌ தவறான அட்மின் கடவுச்சொல்! (Incorrect admin password)'
      });
    }

    // Generate secure dynamic session token
    const sessionToken = `admin_sess_${crypto.randomBytes(32).toString('hex')}`;

    // Keep up to 5 concurrent active admin sessions
    const updatedTokens = [...(adminRecord.activeSessionTokens || []).slice(-4), sessionToken];
    adminRecord.activeSessionTokens = updatedTokens;
    adminRecord.updatedAt = new Date();
    await adminRecord.save();

    activeAdminTokensSet.add(sessionToken);

    console.log(`📋 [AUDIT] Admin successfully authenticated from IP: ${req.ip || 'unknown'}`);
    return res.json({
      success: true,
      token: sessionToken,
      message: '✅ அட்மின் அங்கீகாரம் வெற்றிகரமாக முடிந்தது! (Admin authenticated successfully)'
    });
  } catch (err) {
    console.error('Admin login exception:', err.message);
    res.status(500).json({ success: false, error: 'AUTH_SERVER_ERROR', message: 'Authentication server error.' });
  }
});

// 2. Admin Password Change (Protected Server-Side PBKDF2 Password Rotation)
app.post('/api/admin/change-password', adminAuthLimiter, async (req, res) => {
  try {
    // 1. Verify caller has active Admin Authorization (including DB-backed active sessions)
    const auth = await resolveAuthContextAsync(req);
    if (!auth.isAdmin) {
      return res.status(403).json({
        success: false,
        error: 'FORBIDDEN',
        message: 'அனுமதி மறுக்கப்பட்டது: கடவுச்சொல் மாற்ற அட்மின் உள்நுழைவு அவசியம். (Admin authorization required)'
      });
    }

    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        error: 'MISSING_FIELDS',
        message: 'தற்போதைய மற்றும் புதிய கடவுச்சொல் இரண்டும் தேவை. (Both current and new password required)'
      });
    }

    if (typeof newPassword !== 'string' || newPassword.length < 4) {
      return res.status(400).json({
        success: false,
        error: 'PASSWORD_TOO_SHORT',
        message: 'புதிய கடவுச்சொல் குறைந்தது 4 எழுத்துக்கள் இருக்க வேண்டும். (Min 4 characters required)'
      });
    }

    let adminRecord = await AdminAuth.findOne({ username: 'admin' });
    if (!adminRecord) {
      await initializeAdminAuth();
      adminRecord = await AdminAuth.findOne({ username: 'admin' });
    }

    // 2. Validate current password against PBKDF2 hash
    const isCurrentValid = verifyAdminPassword(currentPassword, adminRecord.passwordSalt, adminRecord.passwordHash);
    if (!isCurrentValid) {
      console.warn(`🚨 [SECURITY AUDIT] Admin password change rejected: Incorrect current password from IP: ${req.ip || 'unknown'}`);
      return res.status(401).json({
        success: false,
        error: 'INCORRECT_CURRENT_PASSWORD',
        message: '❌ தவறான தற்போதைய கடவுச்சொல்! (Incorrect current password)'
      });
    }

    // 3. Compute fresh salt and new PBKDF2 hash
    const newSalt = crypto.randomBytes(16).toString('hex');
    const newHash = hashAdminPassword(newPassword, newSalt);

    // 4. Invalidate all previous session tokens and issue new session token
    activeAdminTokensSet.clear();
    const newSessionToken = `admin_sess_${crypto.randomBytes(32).toString('hex')}`;
    activeAdminTokensSet.add(newSessionToken);

    adminRecord.passwordSalt = newSalt;
    adminRecord.passwordHash = newHash;
    adminRecord.activeSessionTokens = [newSessionToken];
    adminRecord.passwordChangedAt = new Date();
    adminRecord.updatedAt = new Date();
    await adminRecord.save();

    console.log('📋 [AUDIT] Admin password successfully changed and all old sessions invalidated.');
    return res.json({
      success: true,
      token: newSessionToken,
      message: '✅ அட்மின் கடவுச்சொல் வெற்றிகரமாக மாற்றப்பட்டது! (Admin password changed successfully)'
    });
  } catch (err) {
    console.error('Password change exception:', err.message);
    res.status(500).json({ success: false, error: 'PASSWORD_CHANGE_FAILED', message: 'Failed to update admin password.' });
  }
});

// 3. Admin Logout (Revoke Dynamic Session Token)
app.post('/api/admin/logout', async (req, res) => {
  try {
    const parsedAdmin = parseAdminAuthHeaders(req?.headers);
    if (parsedAdmin.token) {
      const clean = parsedAdmin.token;
      activeAdminTokensSet.delete(clean);
      await AdminAuth.updateOne({ username: 'admin' }, { $pull: { activeSessionTokens: clean } });
    }
    res.json({ success: true, message: 'Admin logged out safely.' });
  } catch (err) {
    res.json({ success: true });
  }
});

// 4. Admin Verify Active Session
app.get('/api/admin/verify-session', async (req, res) => {
  const auth = await resolveAuthContextAsync(req);
  if (auth.isAdmin) {
    return res.json({ authenticated: true, role: 'admin' });
  }
  return res.status(401).json({ authenticated: false, error: 'UNAUTHORIZED' });
});

// --- CUSTOMER AUTHENTICATION & PASSWORD MANAGEMENT API ---

// 1. Customer Password Login (Zero OTP required for normal login)
app.post('/api/customer/login', customerPasswordLoginLimiter, async (req, res) => {
  try {
    const { phone, password } = req.body || {};
    const cleanPhone = cleanPhoneDigits(phone);
    if (!cleanPhone || cleanPhone.length !== 10 || !password) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_INPUT',
        message: 'தயவுசெய்து சரியான 10-இலக்க மொபைல் எண் மற்றும் கடவுச்சொல்லை உள்ளிடவும். (Valid 10-digit mobile number and password required)'
      });
    }

    const customer = await Customer.findOne({
      $or: [
        { phone: cleanPhone },
        { phone: `+91${cleanPhone}` },
        { phone: `91${cleanPhone}` },
        { phone: `+91 ${cleanPhone}` }
      ]
    }).maxTimeMS(5000);

    if (!customer) {
      return res.status(401).json({
        success: false,
        error: 'INVALID_CREDENTIALS',
        message: 'தவறான மொபைல் எண் அல்லது கடவுச்சொல். (Invalid mobile number or password)'
      });
    }

    // Check if existing customer has no password set (legacy OTP migration flow)
    if (!customer.passwordHash || !customer.passwordSalt) {
      return res.status(403).json({
        success: false,
        error: 'PASSWORD_NOT_SET',
        needsPasswordSetup: true,
        message: 'உங்கள் கணக்கிற்கு கடவுச்சொல் இன்னும் அமைக்கப்படவில்லை. SMS OTP மூலம் புதிய கடவுச்சொல்லை உருவாக்கவும்.'
      });
    }

    // Verify PBKDF2 Password Hash
    const isMatch = verifyCustomerPassword(password, customer.passwordSalt, customer.passwordHash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: 'INVALID_CREDENTIALS',
        message: 'தவறான மொபைல் எண் அல்லது கடவுச்சொல். (Invalid mobile number or password)'
      });
    }

    // Issue Cryptographically Signed HMAC Customer Token
    const customerToken = signCustomerToken(cleanPhone);
    customer.activeSessionTokens = [customerToken];
    await customer.save();

    const safeCustomer = customer.toObject();
    delete safeCustomer.passwordHash;
    delete safeCustomer.passwordSalt;
    delete safeCustomer.activeSessionTokens;
    delete safeCustomer.revokedSessionTokens;
    delete safeCustomer.aadhaarNo;
    delete safeCustomer.aadhar;
    if (safeCustomer.profile && typeof safeCustomer.profile === 'object') {
      delete safeCustomer.profile.aadhaarNo;
      delete safeCustomer.profile.aadhar;
    }

    res.json({
      success: true,
      message: '✅ உள்நுழைவு வெற்றிகரமாக முடிந்தது! (Login successful)',
      customerToken,
      phone: cleanPhone,
      customer: safeCustomer
    });
  } catch (err) {
    console.error('Customer login error:', err);
    res.status(500).json({ success: false, error: 'LOGIN_FAILED', message: 'உள்நுழைவில் பிழை ஏற்பட்டது. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.' });
  }
});

// 2. Customer Registration (Post-OTP Verified Only, Strict Server-Issued Single-Use Token)
app.post('/api/customer/register', customerAuthLimiter, (req, res) => defaultOtpHandlers.registerCustomer(req, res));

// 3. Customer Set / Reset Password (Post-OTP Verified Only, Strict Server-Issued Single-Use Token)
app.post('/api/customer/set-password', customerAuthLimiter, (req, res) => defaultOtpHandlers.setCustomerPassword(req, res));

// 4. Customer Logout (Revoke Active Session Token in memory & MongoDB)
app.post('/api/customer/logout', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    const custToken = String(req.headers['x-customer-token'] || req.headers['x-auth-token'] || '').trim();
    if (custToken && custToken.startsWith('ctok_')) {
      revokeCustomerToken(custToken);
    }
    if (auth.customerPhone && custToken) {
      await Customer.updateOne(
        buildPhoneFilter(auth.customerPhone),
        {
          $pull: { activeSessionTokens: custToken },
          $addToSet: { revokedSessionTokens: custToken }
        }
      );
    }
    res.json({ success: true, message: 'வாடிக்கையாளர் பாதுகாப்பாக வெளியேற்றப்பட்டார்.' });
  } catch (err) {
    res.json({ success: true });
  }
});

// --- CUSTOMERS API (SERVER-SIDE AUTHORIZATION & PII PROTECTION) ---

// 1. Get all customers (or filtered by phone)
app.get('/api/customers', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    const { phone } = req.query;
    const cleanPhone = cleanPhoneDigits(phone);

    // ADMIN ACCESS: Full customer directory access
    if (auth.isAdmin) {
      const filter = cleanPhone ? buildPhoneFilter(cleanPhone) : {};
      const customers = await Customer.find(filter, { passwordHash: 0, passwordSalt: 0, activeSessionTokens: 0, revokedSessionTokens: 0, 'documents.data': 0, 'documents.url': 0 }).sort({ updatedAt: -1 }).limit(100).maxTimeMS(5000).lean();
      const records = {};
      customers.forEach((c) => {
        records[c.phone] = c;
      });
      return res.json(records);
    }

    // CUSTOMER ACCESS: Strictly isolated to own profile
    if (auth.customerPhone) {
      if (cleanPhone && cleanPhone !== auth.customerPhone) {
        console.warn(`🚨 [SECURITY] Customer +91 ${maskPhoneForLog(auth.customerPhone)} attempted unauthorized access to customer list for +91 ${maskPhoneForLog(cleanPhone)}`);
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'அனுமதி மறுக்கப்பட்டது: நீங்கள் பிற வாடிக்கையாளர்களின் தகவல்களை அணுக முடியாது.'
        });
      }
      const ownPhone = auth.customerPhone;
      const customer = await Customer.findOne(
        buildPhoneFilter(ownPhone),
        { passwordHash: 0, passwordSalt: 0, activeSessionTokens: 0, revokedSessionTokens: 0, 'documents.data': 0, 'documents.url': 0 }
      ).lean();
      if (!customer) return res.json({});
      return res.json({ [customer.phone]: customer });
    }

    // ANONYMOUS ACCESS: Blocked
    return res.status(401).json({
      success: false,
      error: auth.tokenStatus === 'expired' ? 'SESSION_EXPIRED' : 'UNAUTHORIZED',
      message: 'வாடிக்கையாளர் தகவல்களைப் பார்க்க உள்நுழையவும்.'
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve customer records.' });
  }
});

// 2. Get single customer by phone
app.get('/api/customers/:phone', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    const cleanPhone = cleanPhoneDigits(req.params.phone);
    if (!cleanPhone) return res.status(400).json({ error: 'Phone number is required' });

    // Authorization: Admin or Profile Owner only
    if (!auth.isAdmin && (!auth.customerPhone || auth.customerPhone !== cleanPhone)) {
      if (!auth.customerPhone) {
        return res.status(401).json({ success: false, error: auth.tokenStatus === 'expired' ? 'SESSION_EXPIRED' : 'UNAUTHORIZED', message: 'Authentication required' });
      }
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Access denied: Customer data isolation enforced.' });
    }

    const customer = await Customer.findOne(
      buildPhoneFilter(cleanPhone),
      { passwordHash: 0, passwordSalt: 0, activeSessionTokens: 0, revokedSessionTokens: 0, 'documents.data': 0, 'documents.url': 0 }
    ).maxTimeMS(5000).lean();
    if (!customer) return res.status(404).json({ error: 'Customer not found' });
    res.json({ success: true, ...customer });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve customer profile.' });
  }
});

function isSafeHttpsUrl(val) {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!/^https:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch (e) {
    return false;
  }
}

function isCanonicalDocumentId(id) {
  return typeof id === 'string' && /^DOC-[A-Za-z0-9._-]+$/.test(id.trim());
}

function sanitizeCustomerDocMetadata(item, fallback = {}) {
  if (!item || typeof item !== 'object') return null;
  const canonicalId = isCanonicalDocumentId(item.id)
    ? String(item.id).trim()
    : (isCanonicalDocumentId(fallback?.id)
      ? String(fallback.id).trim()
      : String(item.id || fallback?.id || '').trim());

  const legacyId = (!isCanonicalDocumentId(item.id) && item.id && String(item.id).trim() !== canonicalId)
    ? String(item.id).trim()
    : (item.legacyId || fallback?.legacyId || undefined);

  const safeUrl = isSafeHttpsUrl(item.url)
    ? item.url.trim()
    : (isSafeHttpsUrl(fallback?.url) ? fallback.url.trim() : '');

  const meta = {
    id: canonicalId,
    applicationId: sanitizeInput(String(item.applicationId || fallback?.applicationId || '')),
    name: sanitizeInput(String(item.name || fallback?.name || 'Document')),
    requirement: sanitizeInput(String(item.requirement || fallback?.requirement || '')),
    type: sanitizeInput(String(item.type || fallback?.type || '')),
    url: safeUrl,
    uploadedAt: item.uploadedAt || fallback?.uploadedAt || new Date().toISOString()
  };
  if (legacyId) meta.legacyId = sanitizeInput(String(legacyId));
  return meta;
}

function mergeCustomerDocumentsOnSave(incomingDocs, existingDocs = [], options = {}) {
  const safeExisting = Array.isArray(existingDocs) ? existingDocs.filter(Boolean) : [];
  if (!Array.isArray(incomingDocs)) {
    return safeExisting;
  }
  if (incomingDocs.length === 0 && safeExisting.length > 0 && options.allowClearDocuments !== true) {
    return safeExisting;
  }

  const deletedSet = new Set(Array.isArray(options.deletedDocIds) ? options.deletedDocIds.map(String) : []);
  const existingById = new Map();
  const existingByComposite = new Map();

  safeExisting.forEach((docItem) => {
    const idKey = String(docItem.id || '').trim();
    if (idKey) existingById.set(idKey, docItem);
    const legKey = String(docItem.legacyId || '').trim();
    if (legKey) existingById.set(legKey, docItem);
    const compKey = `${String(docItem.applicationId || '').trim().toLowerCase()}::${String(docItem.requirement || '').trim().toLowerCase()}::${String(docItem.name || '').trim().toLowerCase()}`;
    if (compKey !== '::::' && !existingByComposite.has(compKey)) {
      existingByComposite.set(compKey, docItem);
    }
  });

  const mergedMap = new Map();

  if (options.explicitDocumentsReplace !== true) {
    safeExisting.forEach((docItem) => {
      const sanitized = sanitizeCustomerDocMetadata(docItem);
      if (sanitized && sanitized.id && !deletedSet.has(sanitized.id)) {
        mergedMap.set(sanitized.id, sanitized);
      }
    });
  }

  incomingDocs.forEach((docItem) => {
    if (!docItem || typeof docItem !== 'object') return;
    const rawId = String(docItem.id || '').trim();
    const compKey = `${String(docItem.applicationId || '').trim().toLowerCase()}::${String(docItem.requirement || '').trim().toLowerCase()}::${String(docItem.name || '').trim().toLowerCase()}`;
    const matchedExisting = (rawId && existingById.get(rawId)) || existingByComposite.get(compKey) || null;
    const sanitized = sanitizeCustomerDocMetadata(docItem, matchedExisting || {});
    if (!sanitized) return;
    if (sanitized.id && deletedSet.has(sanitized.id)) return;
    const mapKey = sanitized.id || `legacy:${sanitized.requirement}:${sanitized.name}`;
    mergedMap.set(mapKey, sanitized);
  });

  return Array.from(mergedMap.values());
}

function buildPhoneFilter(cleanPhone) {
  return {
    $or: [
      { phone: cleanPhone },
      { phone: `+91${cleanPhone}` },
      { phone: `91${cleanPhone}` },
      { phone: `+91 ${cleanPhone}` }
    ]
  };
}

function extractOwnerPhoneHint(docId, queryPhone) {
  const cleanQuery = cleanPhoneDigits(queryPhone);
  if (cleanQuery && cleanQuery.length === 10) return cleanQuery;
  const akMatch = String(docId || '').match(/^AK-(\d{10})-/);
  if (akMatch && akMatch[1]) return cleanPhoneDigits(akMatch[1]);
  return '';
}

const CUSTOMER_PROTECTED_TOKEN_FIELDS = new Set([
  'lastToken',
  'paymentStatus',
  'utr',
  'tokenNo',
  'tokenId',
  'tokenStatus',
  'paymentVerified',
  'paymentMode',
  'verifiedAt',
  'verifiedBy',
  'amount',
  'slot'
]);

const CUSTOMER_PROTECTED_APPLICATION_AND_AUTH_FIELDS = new Set([
  'applications',
  'currentStage',
  'stage',
  'status',
  'statusLabel',
  'statusColor',
  'remarks',
  'approvedAt',
  'approvedBy',
  'rejectedAt',
  'rejectedBy',
  'rejectionReason',
  'adminNotes',
  'completedAt',
  'timeline',
  'passwordHash',
  'passwordSalt',
  'activeSessionTokens',
  'role',
  'isAdmin'
]);

const CUSTOMER_EDITABLE_PROFILE_FIELDS = new Set([
  'name',
  'dob',
  'aadhaarNo',
  'aadhar',
  'email',
  'address',
  'district',
  'taluk',
  'pincode',
  'gender',
  'fatherName',
  'guardianName',
  'alternatePhone',
  'complete'
]);

function createVaultRouteHandlers(deps = {}) {
  const CustomerModel = deps.CustomerModel || Customer;
  const DocumentModelRef = deps.DocumentModelRef || DocumentModel;
  const AdminAuthModel = deps.AdminAuthModel || AdminAuth;
  const adminTokensSet = deps.adminTokensSet || activeAdminTokensSet;

  return {
    async postCustomer(req, res) {
      try {
        const auth = await resolveAuthContextAsync(req, AdminAuthModel, adminTokensSet);

        // Strict authentication gate BEFORE reading payload or touching DB
        if (!auth.isAdmin && !auth.customerPhone) {
          const isExpired = auth.tokenStatus === 'expired';
          return res.status(401).json({
            success: false,
            error: isExpired ? 'SESSION_EXPIRED' : 'UNAUTHORIZED',
            message: isExpired
              ? 'உங்கள் அமர்வு காலாவதியாகிவிட்டது. மீண்டும் உள்நுழையவும்.'
              : 'Authentication required to update customer profile.'
          });
        }

        const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
        const { phone, name, profile, applications, documents, lastToken, dob, aadhaarNo, aadhar } = body;
        const rawProfile = profile && typeof profile === 'object' && !Array.isArray(profile) ? profile : null;

        // Derive identity authoritatively from server-side auth context for non-admin customers
        const requestedPhone = cleanPhoneDigits(phone || rawProfile?.phone || '');
        const cleanPhone = auth.isAdmin ? requestedPhone : auth.customerPhone;
        if (!cleanPhone) {
          return res.status(400).json({ success: false, error: 'Phone number is required' });
        }

        if (!auth.isAdmin && requestedPhone && requestedPhone !== auth.customerPhone) {
          return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'You cannot modify another customer profile.' });
        }

        // Strict field authorization for non-admin customers (F-2167-1 & F-2167-2):
        // Customers may NEVER submit/overwrite lastToken, payment/token verification fields,
        // applications[], stage/status/remarks, or auth/admin fields via POST /api/customers.
        if (!auth.isAdmin) {
          const bodyKeys = Object.keys(body);
          const profileKeys = rawProfile ? Object.keys(rawProfile) : [];

          const hasForbiddenTokenField = (keys, sourceObj) =>
            keys.some((k) => CUSTOMER_PROTECTED_TOKEN_FIELDS.has(k) && sourceObj[k] !== undefined);
          const hasForbiddenAppOrAuthField = (keys, sourceObj) =>
            keys.some((k) => CUSTOMER_PROTECTED_APPLICATION_AND_AUTH_FIELDS.has(k) && sourceObj[k] !== undefined);

          if (hasForbiddenTokenField(bodyKeys, body) || (rawProfile && hasForbiddenTokenField(profileKeys, rawProfile))) {
            console.warn(`🚨 [SECURITY] Blocked non-admin customer +91 ${maskPhoneForLog(auth.customerPhone)} from modifying protected token/payment fields via POST /api/customers`);
            return res.status(403).json({
              success: false,
              error: 'FORBIDDEN_TOKEN_FIELD_MODIFICATION',
              message: 'Only authorized Admin operators or verified payment workflows can assign or update token records.'
            });
          }

          if (hasForbiddenAppOrAuthField(bodyKeys, body) || (rawProfile && hasForbiddenAppOrAuthField(profileKeys, rawProfile))) {
            console.warn(`🚨 [SECURITY] Blocked non-admin customer +91 ${maskPhoneForLog(auth.customerPhone)} from modifying protected application/status fields via POST /api/customers`);
            return res.status(403).json({
              success: false,
              error: 'FORBIDDEN_APPLICATION_FIELD_MODIFICATION',
              message: 'Customers cannot directly modify applications, stage, status, or remarks through customer profile updates.'
            });
          }
        }

        const existingQuery = CustomerModel.findOne(buildPhoneFilter(cleanPhone));
        const existingCustomer = typeof existingQuery?.lean === 'function' ? await existingQuery.lean() : await existingQuery;

        const updateData = {
          phone: cleanPhone,
          updatedAt: new Date()
        };

        const resolvedName = name || rawProfile?.name || existingCustomer?.name || existingCustomer?.profile?.name || 'Customer';
        const resolvedDob = dob !== undefined ? dob : (rawProfile?.dob !== undefined ? rawProfile.dob : (existingCustomer?.dob || ''));
        const resolvedAadhaar = (aadhaarNo !== undefined || aadhar !== undefined)
          ? (aadhaarNo || aadhar)
          : (rawProfile?.aadhaarNo !== undefined || rawProfile?.aadhar !== undefined
            ? (rawProfile.aadhaarNo || rawProfile.aadhar)
            : (existingCustomer?.aadhaarNo || ''));

        updateData.name = sanitizeInput(resolvedName);
        updateData.dob = sanitizeInput(resolvedDob);
        updateData.aadhaarNo = sanitizeInput(resolvedAadhaar);

        if (rawProfile) {
          if (auth.isAdmin) {
            const safeAdminProfile = { ...(existingCustomer?.profile || {}) };
            for (const [k, v] of Object.entries(rawProfile)) {
              if (k === 'passwordHash' || k === 'passwordSalt' || k === 'activeSessionTokens' || k === 'revokedSessionTokens' || k.startsWith('$')) continue;
              safeAdminProfile[k] = v;
            }
            updateData.profile = safeAdminProfile;
          } else {
            const safeCustomerProfile = { ...(existingCustomer?.profile || {}) };
            for (const [k, v] of Object.entries(rawProfile)) {
              if (!CUSTOMER_EDITABLE_PROFILE_FIELDS.has(k)) continue;
              safeCustomerProfile[k] = typeof v === 'string' ? sanitizeInput(v) : v;
            }
            safeCustomerProfile.name = updateData.name;
            safeCustomerProfile.dob = updateData.dob;
            safeCustomerProfile.aadhaarNo = updateData.aadhaarNo;
            safeCustomerProfile.aadhar = updateData.aadhaarNo;
            updateData.profile = safeCustomerProfile;
          }
        }

        // Only authorized Admin operators may update embedded applications[] or lastToken.
        // Non-admin writes preserve any existing historical applications[] and lastToken in MongoDB untouched.
        if (auth.isAdmin) {
          if (Array.isArray(applications)) updateData.applications = applications;
          if (lastToken !== undefined) updateData.lastToken = lastToken;
        }

        if (Array.isArray(documents)) {
          updateData.documents = mergeCustomerDocumentsOnSave(documents, existingCustomer?.documents || [], {
            allowClearDocuments: body.allowClearDocuments === true,
            explicitDocumentsReplace: body.explicitDocumentsReplace === true,
            deletedDocIds: body.deletedDocIds
          });
        }

        const result = await CustomerModel.findOneAndUpdate(
          buildPhoneFilter(cleanPhone),
          { $set: updateData },
          { upsert: true, returnDocument: 'after' }
        );
        const obj = result && result.toObject ? result.toObject() : (result || updateData);
        if (obj) {
          delete obj.passwordHash;
          delete obj.passwordSalt;
          delete obj.activeSessionTokens;
          delete obj.revokedSessionTokens;
          // Minimize sensitive PII in write responses; the client already holds its submitted form values.
          delete obj.aadhaarNo;
          if (obj.profile && typeof obj.profile === 'object') {
            delete obj.profile.aadhaarNo;
            delete obj.profile.aadhar;
          }
        }
        return res.json({ success: true, ...obj });
      } catch (err) {
        return res.status(500).json({ success: false, error: 'Failed to save customer profile.' });
      }
    },

    async getDocuments(req, res) {
      try {
        const auth = await resolveAuthContextAsync(req, AdminAuthModel, adminTokensSet);
        const targetPhone = cleanPhoneDigits(req.query?.phone || req.query?.customerPhone);

        if (auth.isAdmin) {
          const filter = targetPhone ? { $or: [{ customerPhone: targetPhone }, { customerPhone: `+91${targetPhone}` }, { customerPhone: `91${targetPhone}` }] } : {};
          const docs = await DocumentModelRef.find(filter, { data: 0 }).sort({ uploadedAt: -1 }).limit(100).maxTimeMS(5000).lean();
          console.log(`📋 [AUDIT] Admin retrieved document list metadata (Count: ${docs.length})`);
          const sanitizedDocs = (docs || []).map((d) => ({
            ...d,
            data: '',
            url: isSafeHttpsUrl(d.url) ? d.url.trim() : ''
          }));
          return res.json(sanitizedDocs);
        }

        if (auth.customerPhone) {
          if (targetPhone && targetPhone !== auth.customerPhone) {
            console.warn(`🚨 [AUDIT SECURITY] Customer +91 ${maskPhoneForLog(auth.customerPhone)} attempted unauthorized access to documents of +91 ${maskPhoneForLog(targetPhone)}`);
            return res.status(403).json({
              success: false,
              error: 'FORBIDDEN',
              message: 'அனுமதி மறுக்கப்பட்டது: நீங்கள் பிற வாடிக்கையாளர்களின் ஆவணங்களை அணுக முடியாது. (Access denied: Customer data isolation enforced).'
            });
          }

          const ownPhone = auth.customerPhone;
          const filter = { $or: [{ customerPhone: ownPhone }, { customerPhone: `+91${ownPhone}` }, { customerPhone: `91${ownPhone}` }] };
          const docs = await DocumentModelRef.find(filter, { data: 0 }).sort({ uploadedAt: -1 }).limit(50).maxTimeMS(5000).lean();
          console.log(`📋 [AUDIT] Customer +91 ${maskPhoneForLog(ownPhone)} retrieved own documents metadata (Count: ${docs.length})`);
          const sanitizedDocs = (docs || []).map((d) => ({
            ...d,
            data: '',
            url: isSafeHttpsUrl(d.url) ? d.url.trim() : ''
          }));
          return res.json(sanitizedDocs);
        }

        const isExpired = auth.tokenStatus === 'expired';
        console.warn(`🚨 [AUDIT SECURITY] Unauthenticated request attempted to access customer document list.`);
        return res.status(401).json({
          success: false,
          error: isExpired ? 'SESSION_EXPIRED' : 'UNAUTHORIZED',
          message: isExpired
            ? 'உங்கள் அமர்வு காலாவதியாகிவிட்டது. மீண்டும் உள்நுழையவும்.'
            : 'ஆவணங்களை அணுக உள்நுழையவும். (Authentication required to access documents).'
        });
      } catch (err) {
        console.error('Document list error:', err);
        return res.status(500).json({ success: false, error: 'Failed to retrieve documents.' });
      }
    },

    async getDocumentById(req, res) {
      try {
        const auth = await resolveAuthContextAsync(req, AdminAuthModel, adminTokensSet);
        const docId = String(req.params?.id || '').trim();
        if (!docId) return res.status(400).json({ success: false, error: 'Document ID required.' });

        if (!auth.isAdmin && !auth.customerPhone) {
          const isExpired = auth.tokenStatus === 'expired';
          console.warn(`🚨 [AUDIT SECURITY] Unauthenticated attempt to access document ${docId}`);
          return res.status(401).json({
            success: false,
            error: isExpired ? 'SESSION_EXPIRED' : 'UNAUTHORIZED',
            message: isExpired
              ? 'உங்கள் அமர்வு காலாவதியாகிவிட்டது. மீண்டும் உள்நுழையவும்.'
              : 'ஆவணத்தைப் பார்க்க உள்நுழையவும். (Authentication required).'
          });
        }

        const doc = await DocumentModelRef.findOne({ $or: [{ id: docId }, { url: docId }] }).maxTimeMS(5000).lean();
        if (doc) {
          const docOwnerPhone = cleanPhoneDigits(doc.customerPhone);

          if (!auth.isAdmin && auth.customerPhone !== docOwnerPhone) {
            console.warn(`🚨 [AUDIT SECURITY] Customer +91 ${maskPhoneForLog(auth.customerPhone)} attempted IDOR access to document ${docId} owned by +91 ${maskPhoneForLog(docOwnerPhone)}`);
            return res.status(403).json({
              success: false,
              error: 'FORBIDDEN',
              message: 'அனுமதி மறுக்கப்பட்டது: இந்த ஆவணத்தை அணுக உங்களுக்கு உரிமை இல்லை. (Access denied: IDOR blocked).'
            });
          }

          let resolvedData = '';
          if (typeof doc.data === 'string' && doc.data.length > 0) {
            const decryptedData = decryptDocumentPayload(doc.data);
            if (doc.data.startsWith('enc:v1:') && decryptedData === null) {
              return res.status(500).json({
                success: false,
                error: 'DOCUMENT_DECRYPTION_FAILED',
                message: 'Stored document decryption failed. Please contact support or Admin.'
              });
            }
            resolvedData = decryptedData || '';
          }

          // Legacy read-only compatibility: if old doc.data was empty but doc.url held a data URL
          if (!resolvedData && typeof doc.url === 'string' && doc.url.startsWith('data:')) {
            resolvedData = doc.url;
          }

          const safeExternalUrl = isSafeHttpsUrl(doc.url) ? doc.url.trim() : '';
          if (!resolvedData && !safeExternalUrl) {
            return res.status(404).json({
              success: false,
              error: 'DOCUMENT_BINARY_EMPTY',
              needsAdminReview: true,
              message: 'Document record has no stored file content.'
            });
          }

          if (auth.isAdmin) {
            console.log(`📋 [AUDIT] Admin retrieved document: ${docId} (Owner: +91 ${maskPhoneForLog(docOwnerPhone)})`);
          } else {
            console.log(`📋 [AUDIT] Customer +91 ${maskPhoneForLog(auth.customerPhone)} accessed own document: ${docId}`);
          }

          return res.json({
            success: true,
            id: doc.id,
            applicationId: doc.applicationId || '',
            customerPhone: docOwnerPhone,
            name: doc.name || 'Document',
            requirement: doc.requirement || '',
            type: doc.type || '',
            uploadedAt: doc.uploadedAt,
            url: safeExternalUrl,
            data: resolvedData
          });
        }

        // Legacy read-only owner-scoped lookup by exact ID / legacyId only (NEVER guess by requirement/name)
        const scopedOwnerPhone = auth.isAdmin
          ? extractOwnerPhoneHint(docId, req.query?.customerPhone)
          : auth.customerPhone;

        if (scopedOwnerPhone) {
          const ownerCust = await CustomerModel.findOne(buildPhoneFilter(scopedOwnerPhone)).lean();
          const legacyMatch = Array.isArray(ownerCust?.documents)
            ? ownerCust.documents.find((item) => item && (String(item.id || '').trim() === docId || String(item.legacyId || '').trim() === docId))
            : null;

          if (legacyMatch) {
            const rawLegacy = typeof legacyMatch.data === 'string' && legacyMatch.data.length > 0
              ? legacyMatch.data
              : (typeof legacyMatch.url === 'string' && legacyMatch.url.startsWith('data:') ? legacyMatch.url : '');
            const resolvedLegacyData = rawLegacy ? decryptDocumentPayload(rawLegacy) : '';
            const safeLegacyHttps = isSafeHttpsUrl(legacyMatch.url) ? legacyMatch.url.trim() : '';

            if (resolvedLegacyData || safeLegacyHttps) {
              return res.json({
                success: true,
                id: legacyMatch.id || docId,
                applicationId: legacyMatch.applicationId || '',
                customerPhone: scopedOwnerPhone,
                name: legacyMatch.name || 'Document',
                requirement: legacyMatch.requirement || '',
                type: legacyMatch.type || '',
                uploadedAt: legacyMatch.uploadedAt || '',
                url: safeLegacyHttps,
                data: resolvedLegacyData || '',
                legacyResolved: true
              });
            }

            return res.status(404).json({
              success: false,
              error: 'LEGACY_DOCUMENT_UNRESOLVED',
              needsAdminReview: true,
              message: 'Legacy document reference cannot be resolved safely and requires Admin review or re-upload.'
            });
          }
        }

        return res.status(404).json({
          success: false,
          error: 'DOCUMENT_NOT_FOUND',
          message: 'ஆவணம் கிடைக்கவில்லை.'
        });
      } catch (err) {
        console.error('Document fetch error:', err);
        return res.status(500).json({ success: false, error: 'Failed to access document.' });
      }
    },

    async postDocument(req, res) {
      try {
        const auth = await resolveAuthContextAsync(req, AdminAuthModel, adminTokensSet);
        if (!auth.isAdmin && !auth.customerPhone) {
          const isExpired = auth.tokenStatus === 'expired';
          return res.status(401).json({
            success: false,
            error: isExpired ? 'SESSION_EXPIRED' : 'UNAUTHORIZED',
            message: isExpired
              ? 'உங்கள் அமர்வு காலாவதியாகிவிட்டது. மீண்டும் உள்நுழையவும்.'
              : 'Authentication required to upload documents.'
          });
        }

        const docData = req.body;
        if (!docData) return res.status(400).json({ success: false, error: 'MISSING_PAYLOAD', message: 'Document data required.' });

        const docOwnerPhone = cleanPhoneDigits(docData.customerPhone || docData.phone || auth.customerPhone);
        if (!docOwnerPhone) {
          return res.status(400).json({ success: false, error: 'MISSING_PHONE', message: 'Customer phone number is required for document ownership.' });
        }

        if (!auth.isAdmin && auth.customerPhone !== docOwnerPhone) {
          return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'You cannot upload documents to another customer profile.' });
        }

        // Multi-Layer Binary & Threat Inspection (Executed BEFORE storage)
        const scanResult = inspectDocumentThreats(docData);
        if (!scanResult.safe) {
          console.warn(`🚨 [SECURITY AUDIT] Malicious file upload blocked: ${scanResult.reason} for Customer: +91 ${maskPhoneForLog(docOwnerPhone)}`);
          return res.status(400).json({
            success: false,
            error: scanResult.reason,
            message: scanResult.message
          });
        }

        const rawPayloadData = (typeof docData.data === 'string' && docData.data.startsWith('data:'))
          ? docData.data
          : (typeof docData.url === 'string' && docData.url.startsWith('data:') ? docData.url : '');
        const safeHttpsUrl = isSafeHttpsUrl(docData.url) ? docData.url.trim() : '';

        if (!rawPayloadData && !safeHttpsUrl) {
          return res.status(400).json({ success: false, error: 'MISSING_PAYLOAD', message: 'Valid encrypted document binary or HTTPS URL required.' });
        }

        const cleanAppId = sanitizeInput(String(docData.applicationId || ''));
        const cleanName = sanitizeInput(String(docData.name || 'Document'));
        const cleanReq = sanitizeInput(String(docData.requirement || ''));
        const cleanType = sanitizeInput(String(docData.type || scanResult.mime || ''));
        const clientRequestId = sanitizeInput(String(docData.clientRequestId || '')).slice(0, 128);
        const contentHash = crypto.createHash('sha256').update(rawPayloadData || safeHttpsUrl).digest('hex');

        let docId = '';
        let deduplicated = false;
        const requestedId = typeof docData.id === 'string' ? docData.id.trim() : '';

        if (isCanonicalDocumentId(requestedId)) {
          const existingById = await DocumentModelRef.findOne({ id: requestedId }).lean();
          if (existingById) {
            const existingOwner = cleanPhoneDigits(existingById.customerPhone);
            // Fail closed for customer uploads when a canonical ID already exists but
            // its owner is missing or cannot be proven to match the authenticated customer.
            // Legacy records with unknown ownership must be reviewed by an Admin, not overwritten.
            if (!auth.isAdmin && (!existingOwner || existingOwner !== docOwnerPhone)) {
              return res.status(403).json({
                success: false,
                error: 'FORBIDDEN',
                message: 'Cannot overwrite a document unless its ownership is verified.'
              });
            }
          }
          docId = requestedId;
        } else {
          let existingDup = null;
          if (clientRequestId) {
            existingDup = await DocumentModelRef.findOne({ customerPhone: docOwnerPhone, clientRequestId }).lean();
          }
          if (!existingDup) {
            existingDup = await DocumentModelRef.findOne({
              customerPhone: docOwnerPhone,
              applicationId: cleanAppId,
              requirement: cleanReq,
              contentHash
            }).lean();
          }
          if (existingDup && existingDup.id) {
            docId = existingDup.id;
            deduplicated = true;
          } else {
            docId = `DOC-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
          }
        }

        const encryptedData = encryptDocumentPayload(rawPayloadData);
        const uploadedAt = new Date();

        await DocumentModelRef.findOneAndUpdate(
          { id: docId },
          {
            $set: {
              id: docId,
              applicationId: cleanAppId,
              customerPhone: docOwnerPhone,
              name: cleanName,
              requirement: cleanReq,
              type: cleanType,
              url: safeHttpsUrl,
              data: encryptedData,
              contentHash,
              clientRequestId,
              uploadedAt
            }
          },
          { upsert: true, returnDocument: 'after' }
        );

        const canonicalCustDoc = {
          id: docId,
          applicationId: cleanAppId,
          name: cleanName,
          requirement: cleanReq,
          type: cleanType,
          url: safeHttpsUrl,
          uploadedAt
        };

        await CustomerModel.findOneAndUpdate(
          buildPhoneFilter(docOwnerPhone),
          { $pull: { documents: { id: docId } } }
        );
        await CustomerModel.findOneAndUpdate(
          buildPhoneFilter(docOwnerPhone),
          { $push: { documents: canonicalCustDoc } }
        );

        console.log(`📋 [AUDIT] Document uploaded & encrypted (AES-256-GCM): ${docId} for Customer: +91 ${maskPhoneForLog(docOwnerPhone)}`);
        return res.json({
          success: true,
          id: docId,
          applicationId: cleanAppId,
          customerPhone: docOwnerPhone,
          name: cleanName,
          requirement: cleanReq,
          type: cleanType,
          url: safeHttpsUrl,
          // Never echo uploaded document bytes in the API response.
          data: '',
          uploadedAt,
          deduplicated
        });
      } catch (err) {
        console.error('Document save error:', err);
        return res.status(500).json({ success: false, error: 'Failed to upload document.' });
      }
    },

    async deleteDocument(req, res) {
      try {
        const auth = await resolveAuthContextAsync(req, AdminAuthModel, adminTokensSet);
        const docId = String(req.params?.id || '').trim();
        if (!docId) return res.status(400).json({ success: false, error: 'Document ID required.' });

        if (!auth.isAdmin && !auth.customerPhone) {
          return res.status(401).json({ success: false, error: 'UNAUTHORIZED', message: 'Authentication required.' });
        }

        const existing = await DocumentModelRef.findOne({ $or: [{ id: docId }, { url: docId }] }).lean();
        if (!existing) {
          return res.json({ success: true, message: 'Document already deleted or not found.' });
        }

        const docOwnerPhone = cleanPhoneDigits(existing.customerPhone);
        if (!auth.isAdmin && auth.customerPhone !== docOwnerPhone) {
          console.warn(`🚨 [AUDIT SECURITY] Unauthorized document delete attempt on ${docId} by ${auth.customerPhone || 'Anonymous'}`);
          return res.status(403).json({
            success: false,
            error: 'FORBIDDEN',
            message: 'அனுமதி மறுக்கப்பட்டது: இந்த ஆவணத்தை நீக்க உங்களுக்கு உரிமை இல்லை.'
          });
        }

        // Customer deletes are owner-scoped at the database operation itself.
        // Re-check ownership in the delete filter to avoid cross-customer ID/URL collisions.
        const documentMatch = { $or: [{ id: docId }, { url: docId }] };
        const documentOwnerFilter = {
          $or: [
            { customerPhone: docOwnerPhone },
            { customerPhone: `+91${docOwnerPhone}` },
            { customerPhone: `91${docOwnerPhone}` },
            { customerPhone: `+91 ${docOwnerPhone}` }
          ]
        };
        const deleteFilter = auth.isAdmin
          ? documentMatch
          : {
              $and: [
                documentMatch,
                documentOwnerFilter
              ]
            };
        await DocumentModelRef.deleteMany(deleteFilter);

        const customerFilter = auth.isAdmin ? {} : buildPhoneFilter(docOwnerPhone);
        await CustomerModel.updateMany(customerFilter, { $pull: { documents: { id: docId } } });
        await CustomerModel.updateMany(customerFilter, { $pull: { documents: { url: docId } } });

        console.log(`📋 [AUDIT] Document permanently deleted: ${docId} (Owner: +91 ${maskPhoneForLog(docOwnerPhone)})`);
        return res.json({ success: true, message: `Document ${docId} permanently deleted.` });
      } catch (err) {
        console.error('Document delete error:', err);
        return res.status(500).json({ success: false, error: 'Failed to delete document.' });
      }
    }
  };
}

const defaultVaultHandlers = createVaultRouteHandlers();

// 3. Save or Update customer
app.post('/api/customers', (req, res) => defaultVaultHandlers.postCustomer(req, res));

// 4. Delete Customer (Admin or Owner Only - Cascade Delete)
app.delete('/api/customers/:phone', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    const cleanPhone = cleanPhoneDigits(req.params.phone);
    if (!cleanPhone) return res.status(400).json({ error: 'Phone number required' });

    if (!auth.isAdmin && (!auth.customerPhone || auth.customerPhone !== cleanPhone)) {
      if (!auth.customerPhone) {
        return res.status(401).json({ success: false, error: 'UNAUTHORIZED', message: 'Authentication required' });
      }
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Access denied.' });
    }

    // 1. Delete customer document
    await Customer.deleteMany({ $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }] });

    // 2. Cascade delete applications, documents, tokens across all phone variations
    const phoneFilter = { $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }] };
    const docPhoneFilter = { $or: [{ customerPhone: cleanPhone }, { customerPhone: `+91${cleanPhone}` }, { customerPhone: `91${cleanPhone}` }, { customerPhone: `+91 ${cleanPhone}` }] };

    await Application.deleteMany(phoneFilter);
    await DocumentModel.deleteMany(docPhoneFilter);
    await Token.deleteMany(phoneFilter);

    // 3. Add to deleted customers collection
    await DeletedCustomer.findOneAndUpdate(
      { phone: cleanPhone },
      { $set: { phone: cleanPhone, deletedAt: new Date() } },
      { upsert: true }
    );

    res.json({ success: true, message: `Customer ${cleanPhone} deleted permanently from MongoDB` });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete customer.' });
  }
});

// --- APPLICATIONS API (SERVER-SIDE AUTHORIZATION & IDOR GUARD) ---

// 1. Fetch Applications (Admin or Authenticated Customer)
app.get('/api/applications', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    const { phone } = req.query;
    const cleanPhone = cleanPhoneDigits(phone);

    if (auth.isAdmin) {
      const filter = cleanPhone ? { $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }] } : {};
      const apps = await Application.find(filter).sort({ updatedAt: -1 }).limit(100).maxTimeMS(5000).lean();
      const records = {};
      apps.forEach((a) => {
        records[a.id] = a;
      });
      return res.json(records);
    }

    if (auth.customerPhone) {
      if (cleanPhone && cleanPhone !== auth.customerPhone) {
        return res.status(403).json({
          success: false,
          error: 'FORBIDDEN',
          message: 'அனுமதி மறுக்கப்பட்டது: பிறரின் விண்ணப்பங்களை அணுக முடியாது.'
        });
      }
      const ownPhone = auth.customerPhone;
      const apps = await Application.find({
        $or: [{ phone: ownPhone }, { phone: `+91${ownPhone}` }, { phone: `91${ownPhone}` }, { phone: `+91 ${ownPhone}` }]
      }).sort({ updatedAt: -1 }).limit(50).maxTimeMS(5000).lean();
      const records = {};
      apps.forEach((a) => {
        records[a.id] = a;
      });
      return res.json(records);
    }

    return res.status(401).json({
      success: false,
      error: 'UNAUTHORIZED',
      message: 'விண்ணப்பங்களைப் பார்க்க உள்நுழையவும்.'
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve applications.' });
  }
});

// 2. Fetch Single Application by ID (with Rate Limit & IDOR Protection)
app.get('/api/applications/:id', publicTrackerLimiter, async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    const targetId = String(req.params.id || '').trim();
    const app = await Application.findOne({ $or: [{ id: targetId }, { ackNo: targetId }] }).maxTimeMS(5000).lean();
    if (!app) return res.status(404).json({ error: 'Application not found' });

    const appPhone = cleanPhoneDigits(app.phone);

    // Full access for Admin or owner
    if (auth.isAdmin || (auth.customerPhone && auth.customerPhone === appPhone)) {
      return res.json({ success: true, ...app });
    }

    // Public status check (non-sensitive status data only, no PII/Aadhaar)
    if (targetId.startsWith('AK-') || targetId === app.ackNo) {
      return res.json({
        success: true,
        id: app.id,
        ackNo: app.ackNo,
        serviceName: app.serviceName || app.service || 'e-Sevai Service',
        status: app.status || 'Submitted',
        statusLabel: app.statusLabel || 'Processing',
        appliedDate: app.appliedDate || app.createdAt,
        updatedAt: app.updatedAt
      });
    }

    return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Access denied.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch application.' });
  }
});

// 3. Create or Update Application (Authenticated Customer Owner OR Authorized Admin ONLY)
// Non-admin customers cannot set/modify stage, status, statusLabel, remarks, or admin approval/completion fields.
const CUSTOMER_ADMIN_ONLY_APPLICATION_FIELDS = new Set([
  'approvedAt',
  'approvedBy',
  'rejectedAt',
  'rejectedBy',
  'rejectionReason',
  'adminNotes',
  'verifiedBy',
  'verifiedAt',
  'completedAt',
  'timeline',
  'statusColor'
]);
const DEFAULT_INITIAL_APPLICATION_STATUS_LABEL = 'Step 1: Application Received (விண்ணப்பம் பெறப்பட்டது)';
const ALLOWED_INITIAL_STATUS_LABELS = new Set([
  '',
  'Step 1: Application Received',
  DEFAULT_INITIAL_APPLICATION_STATUS_LABEL
]);

function createApplicationRouteHandlers({
  ApplicationModel = Application,
  AdminAuthModel = AdminAuth,
  adminTokensSet = activeAdminTokensSet,
  resolveAuthFn = (req) => resolveAuthContextAsync(req, AdminAuthModel, adminTokensSet)
} = {}) {
  return {
    async postApplication(req, res) {
      try {
        const auth = await resolveAuthFn(req);

        // Strict authentication gate BEFORE any input processing or DB writes
        if (!auth.isAdmin && !auth.customerPhone) {
          const isExpired = auth.tokenStatus === 'expired';
          return res.status(401).json({
            success: false,
            error: isExpired ? 'SESSION_EXPIRED' : 'UNAUTHORIZED',
            message: isExpired
              ? 'உங்கள் அமர்வு காலாவதியாகிவிட்டது. மீண்டும் உள்நுழையவும்.'
              : 'Authentication required to create or update an application.'
          });
        }

        const rawBody = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
        const appId = typeof rawBody.id === 'string' ? rawBody.id.trim() : '';
        if (!appId) {
          return res.status(400).json({
            success: false,
            error: 'MISSING_APPLICATION_ID',
            message: 'Application ID is required'
          });
        }

        const phoneCandidates = [rawBody.phone, rawBody.customerPhone, rawBody.applicantPhone]
          .map((p) => cleanPhoneDigits(p))
          .filter(Boolean);
        const requestedPhone = phoneCandidates[0] || '';

        let existing = null;
        if (!auth.isAdmin) {
          // 1. Block submitting/updating for ANY phone number that differs from authenticated customer identity
          if (phoneCandidates.some((candidate) => candidate !== auth.customerPhone)) {
            return res.status(403).json({
              success: false,
              error: 'FORBIDDEN',
              message: 'Cannot create or update an application for another phone number.'
            });
          }

          // 2. Block explicit admin-only approval/completion/notes fields immediately
          for (const field of CUSTOMER_ADMIN_ONLY_APPLICATION_FIELDS) {
            if (rawBody[field] !== undefined && rawBody[field] !== null && String(rawBody[field]).trim() !== '') {
              return res.status(403).json({
                success: false,
                error: 'FORBIDDEN_ADMIN_FIELD_MODIFICATION',
                message: 'Only authorized Admin operators can set approval or review fields.'
              });
            }
          }

          if (rawBody.remarks !== undefined && String(rawBody.remarks).trim() !== '') {
            return res.status(403).json({
              success: false,
              error: 'FORBIDDEN_ADMIN_FIELD_MODIFICATION',
              message: 'Customers cannot set or modify application remarks.'
            });
          }

          // 2b. Unconditionally reject elevated stage, custom status, or custom statusLabel BEFORE DB lookup (0 DB reads/writes)
          if (
            (rawBody.currentStage !== undefined && Number(rawBody.currentStage) !== 1) ||
            (rawBody.stage !== undefined && Number(rawBody.stage) !== 1)
          ) {
            return res.status(403).json({
              success: false,
              error: 'FORBIDDEN_STAGE_MODIFICATION',
              message: 'Customers cannot set application stage above initial submission.'
            });
          }
          if (rawBody.status !== undefined && String(rawBody.status).trim().toLowerCase() !== 'submitted') {
            return res.status(403).json({
              success: false,
              error: 'FORBIDDEN_STATUS_MODIFICATION',
              message: 'Customers cannot set approval or custom application status.'
            });
          }
          if (
            rawBody.statusLabel !== undefined &&
            !ALLOWED_INITIAL_STATUS_LABELS.has(String(rawBody.statusLabel).trim())
          ) {
            return res.status(403).json({
              success: false,
              error: 'FORBIDDEN_STATUS_MODIFICATION',
              message: 'Customers cannot customize application status label.'
            });
          }

          // 3. Block IDOR takeover of an existing application owned by another customer
          const existingQuery = ApplicationModel.findOne({ $or: [{ id: appId }, { ackNo: appId }] });
          existing = typeof existingQuery?.lean === 'function' ? await existingQuery.lean() : await existingQuery;
          if (existing) {
            const existingOwnerPhone = cleanPhoneDigits(existing.phone || existing.customerPhone || existing.applicantPhone);
            if (!existingOwnerPhone || existingOwnerPhone !== auth.customerPhone) {
              console.warn(`🚨 [SECURITY IDOR BLOCKED] Customer +91 ${maskPhoneForLog(auth.customerPhone)} attempted to modify application ${appId}`);
              return res.status(403).json({
                success: false,
                error: 'FORBIDDEN',
                message: 'Access denied: You do not own this application.'
              });
            }

            // On UPDATE of an existing application: customers cannot alter stage, status, statusLabel, or remarks
            if (
              rawBody.currentStage !== undefined ||
              rawBody.stage !== undefined ||
              rawBody.status !== undefined ||
              rawBody.statusLabel !== undefined ||
              rawBody.remarks !== undefined
            ) {
              return res.status(403).json({
                success: false,
                error: 'FORBIDDEN_STAGE_MODIFICATION',
                message: 'Customers cannot modify application stage, status, or remarks.'
              });
            }
          }
        }

        // Strip reserved / Mongo operator keys and enforce server-authoritative fields for non-admin customers
        const sanitizedPayload = {};
        for (const [key, val] of Object.entries(rawBody)) {
          if (key === '_id' || key === '__v' || key.startsWith('$') || key.includes('.')) continue;
          if (!auth.isAdmin) {
            if (
              CUSTOMER_ADMIN_ONLY_APPLICATION_FIELDS.has(key) ||
              key === 'currentStage' ||
              key === 'stage' ||
              key === 'status' ||
              key === 'statusLabel' ||
              key === 'remarks' ||
              key === 'customerPhone' ||
              key === 'applicantPhone'
            ) {
              continue;
            }
          }
          sanitizedPayload[key] = val;
        }
        sanitizedPayload.id = appId;
        sanitizedPayload.updatedAt = new Date();

        if (!auth.isAdmin) {
          sanitizedPayload.phone = auth.customerPhone;
          if (!existing) {
            // Force server-authoritative initial submission state on customer create
            sanitizedPayload.currentStage = 1;
            sanitizedPayload.stage = 1;
            sanitizedPayload.status = 'Submitted';
            sanitizedPayload.statusLabel = DEFAULT_INITIAL_APPLICATION_STATUS_LABEL;
            sanitizedPayload.remarks = '';
          }

          let result;
          try {
            // Scope DB write filter by BOTH application identity AND verified owner phone
            // (preserves compatibility if a legacy customer-owned record stored a non-normalized phone string)
            const ownerWriteFilter = existing
              ? { _id: existing._id, phone: existing.phone }
              : { id: appId, phone: auth.customerPhone };
            result = await ApplicationModel.findOneAndUpdate(
              ownerWriteFilter,
              { $set: sanitizedPayload },
              { upsert: !existing, returnDocument: 'after' }
            );
          } catch (saveErr) {
            if (saveErr && saveErr.code === 11000) {
              return res.status(403).json({
                success: false,
                error: 'FORBIDDEN',
                message: 'Access denied: Application ID belongs to another account.'
              });
            }
            throw saveErr;
          }

          if (!result) {
            return res.status(403).json({
              success: false,
              error: 'FORBIDDEN',
              message: 'Access denied: You do not own this application.'
            });
          }
          const obj = typeof result?.toObject === 'function' ? result.toObject() : result;
          return res.json({ success: true, ...obj });
        }

        // Admin path: preserves legitimate admin stage/status/remarks updates under existing Admin RBAC
        if (requestedPhone) {
          sanitizedPayload.phone = requestedPhone;
        }

        const result = await ApplicationModel.findOneAndUpdate(
          { id: appId },
          { $set: sanitizedPayload },
          { upsert: true, returnDocument: 'after' }
        );
        const obj = typeof result?.toObject === 'function' ? result.toObject() : result;
        return res.json({ success: true, ...obj });
      } catch (err) {
        console.error('Save application error:', err?.message || 'Unknown error');
        return res.status(500).json({ success: false, error: 'Failed to save application.' });
      }
    }
  };
}

const defaultApplicationHandlers = createApplicationRouteHandlers();

app.post('/api/applications', (req, res) => defaultApplicationHandlers.postApplication(req, res));

// 4. Delete Application (Admin or Verified Owner Only)
app.delete('/api/applications/:id', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    const targetId = String(req.params.id || '').trim();
    if (!targetId) {
      return res.status(400).json({ success: false, error: 'Application ID is required' });
    }

    // Must be either Admin or Authenticated Customer
    if (!auth.isAdmin && !auth.customerPhone) {
      return res.status(401).json({ success: false, error: 'UNAUTHORIZED', message: 'Authentication required to delete application.' });
    }

    // 1. Locate application in standalone Application collection
    const existingApp = await Application.findOne({ $or: [{ id: targetId }, { ackNo: targetId }] }).lean();

    // 2. Fallback: Locate in Customer collection if phone is missing on standalone record or record only exists in customer profile
    let existingOwnerCustomer = null;
    const appPhoneFromRecord = existingApp ? cleanPhoneDigits(existingApp.phone || existingApp.customerPhone || existingApp.applicantPhone) : '';
    if (!existingApp || !appPhoneFromRecord) {
      existingOwnerCustomer = await Customer.findOne({
        $or: [
          { 'applications.id': targetId },
          { 'applications.ackNo': targetId }
        ]
      }).lean();
    }

    const authoritativePhone = appPhoneFromRecord || (existingOwnerCustomer ? cleanPhoneDigits(existingOwnerCustomer.phone) : '');

    // 3. Strict Ownership Authorization Check — fail closed when ownership cannot be established.
    if (!auth.isAdmin) {
      if (!authoritativePhone) {
        return res.status(404).json({ success: false, error: 'NOT_FOUND', message: 'Application not found.' });
      }
      if (auth.customerPhone !== authoritativePhone) {
        console.warn(`🚨 [SECURITY] Customer +91 ${maskPhoneForLog(auth.customerPhone)} attempted unauthorized deletion of application ${targetId} owned by +91 ${maskPhoneForLog(authoritativePhone)}`);
        return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Access denied: You do not own this application.' });
      }
    }

    // 4. Delete only the verified record for customers. When its stored phone is absent,
    //    use the exact _id discovered above; never fan out by a colliding public application ID.
    const applicationIdentityFilter = { $or: [{ id: targetId }, { ackNo: targetId }] };
    if (auth.isAdmin) {
      await Application.deleteMany(applicationIdentityFilter);
    } else if (existingApp && appPhoneFromRecord) {
      await Application.deleteMany({
        $and: [applicationIdentityFilter, buildPhoneFilter(authoritativePhone)]
      });
    } else if (existingApp?._id) {
      await Application.deleteMany({ _id: existingApp._id });
    }

    // 5. Authoritative deletion from Customer collection (scoped for Customer, global for Admin)
    if (auth.isAdmin) {
      await Customer.updateMany(
        {},
        {
          $pull: {
            applications: {
              $or: [
                { id: targetId },
                { ackNo: targetId }
              ]
            }
          }
        }
      );
    } else if (auth.customerPhone) {
      const ownPhone = auth.customerPhone;
      await Customer.updateMany(
        { $or: [{ phone: ownPhone }, { phone: `+91${ownPhone}` }, { phone: `91${ownPhone}` }, { phone: `+91 ${ownPhone}` }] },
        {
          $pull: {
            applications: {
              $or: [
                { id: targetId },
                { ackNo: targetId }
              ]
            }
          }
        }
      );
    }

    res.json({ success: true, deletedId: targetId });
  } catch (err) {
    console.error('Delete application error:', err?.message || 'Unknown error');
    res.status(500).json({ success: false, error: 'Failed to delete application.' });
  }
});

// --- PUBLIC STATUS TRACKING APIS (RATE-LIMITED, AGGREGATED & SANITIZED) ---

const sanitizeTrackingTimeline = (stageNum, dateStr) => {
  const num = Number(stageNum || 1);
  return [
    { step: 1, title: 'Registered', tamil: 'விண்ணப்பம் பெறப்பட்டது', date: dateStr || 'Recently', done: num >= 1, active: num === 1 },
    { step: 2, title: 'Document Verified', tamil: 'ஆவணங்கள் சரிபார்க்கப்பட்டது', date: num >= 2 ? 'Completed' : 'Pending', done: num >= 2, active: num === 2 },
    { step: 3, title: 'Fee Confirmed', tamil: 'கட்டணம் பெறப்பட்டது', date: num >= 3 ? 'Completed' : 'Pending', done: num >= 3, active: num === 3 },
    { step: 4, title: 'Submitted to Govt Portal', tamil: 'அரசு தளத்தில் விண்ணப்பிக்கப்பட்டது', date: num >= 4 ? (num === 6 ? 'Completed' : 'Just Now') : 'Pending', done: num >= 4, active: num === 4 },
    { step: 5, title: 'Officer Verification', tamil: 'அதிகாரி பரிசீலனை', date: num >= 5 ? (num === 6 ? 'Completed' : 'In Progress') : 'Pending', done: num >= 5, active: num === 5 },
    { step: 6, title: 'Approved & Completed', tamil: 'சான்றிதழ் வழங்கப்பட்டது', date: num >= 6 ? 'Completed' : 'Pending', done: num >= 6, active: num === 6 }
  ];
};

const getTrackingStageInfo = (stageNum) => {
  const num = Number(stageNum || 1);
  const stageInfoMap = {
    1: { statusLabel: 'Application Submitted (விண்ணப்பம் பெறப்பட்டது)', statusColor: '#3b82f6', remarks: 'AkEsevai மையத்தில் விண்ணப்பம் பதிவு செய்யப்பட்டு பெறப்பட்டுள்ளது.' },
    2: { statusLabel: 'Document Verification (ஆவணங்கள் சரிபார்க்கப்படுகிறது)', statusColor: '#0284c7', remarks: 'வாடிக்கையாளர் பதிவேற்றிய ஆவணங்கள் சரிபார்க்கப்பட்டு வருகின்றன.' },
    3: { statusLabel: 'Document Pending (கூடுதல் ஆவணம் தேவை)', statusColor: '#d97706', remarks: 'விண்ணப்பத்தை தொடர வாடிக்கையாளரிடமிருந்து கூடுதல் ஆவணம் தேவைப்படுகிறது.' },
    4: { statusLabel: 'Under Process / Fee Paid (செயலாக்கத்தில் உள்ளது)', statusColor: '#0052cc', remarks: 'அரசு கட்டணம் செலுத்தப்பட்டு இணையதளத்தில் தாக்கல் செய்யப்பட்டுள்ளது.' },
    5: { statusLabel: 'Officer Review (அதிகாரி பரிசீலனையில் உள்ளது)', statusColor: '#8b5cf6', remarks: 'அரசு அதிகாரி / VAO / RI கள ஆய்வு மற்றும் பரிசீலனையில் உள்ளது.' },
    6: { statusLabel: 'Approved & Completed (சான்றிதழ் தயார் / நிறைவடைந்தது)', statusColor: '#16a34a', remarks: 'விண்ணப்பம் வெற்றிகரமாக ஒப்புதல் பெறப்பட்டு சான்றிதழ் தயாராக உள்ளது.' },
    7: { statusLabel: 'Rejected (விண்ணப்பம் நிராகரிக்கப்பட்டது)', statusColor: '#ef4444', remarks: 'அரசு விதிமுறைகளுக்கு உட்படாததால் விண்ணப்பம் நிராகரிக்கப்பட்டது.' }
  };
  return stageInfoMap[num] || stageInfoMap[1];
};

const maskApplicantName = (name) => {
  if (!name || typeof name !== 'string') return 'வாடிக்கையாளர்';
  const parts = name.trim().split(/\s+/);
  return parts.map(p => {
    if (p.length <= 2) return p[0] + '*';
    return p[0] + '*'.repeat(Math.min(p.length - 2, 6)) + p[p.length - 1];
  }).join(' ');
};

const maskPhoneNumber = (phone) => {
  const d = cleanPhoneDigits(phone);
  if (d.length >= 10) {
    return `******${d.slice(-4)}`;
  }
  return '******';
};

// 1. Public Single Application Tracking (by Application ID)
app.get('/api/public/track/application/:id', publicTrackerLimiter, async (req, res) => {
  try {
    const rawId = String(req.params.id || '').trim();
    const cleanId = rawId.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!cleanId || cleanId.length < 6 || cleanId.length > 50) {
      return res.status(404).json({
        success: false,
        error: 'NOT_FOUND',
        message: 'விண்ணப்ப எண் கண்டறியப்படவில்லை. (Application ID not found)'
      });
    }

    // 1. Search in standalone Application collection
    let foundApp = await Application.findOne({ $or: [{ id: cleanId }, { ackNo: cleanId }] }).maxTimeMS(5000).lean();
    let applicantName = foundApp?.applicantName || '';
    let applicantPhone = foundApp?.phone || '';

    // 2. If not found in standalone collection, search in Customer embedded applications[]
    if (!foundApp) {
      const cust = await Customer.findOne(
        { 'applications.id': cleanId },
        { 'applications.$': 1, name: 1, phone: 1, profile: 1 }
      ).maxTimeMS(5000).lean();

      if (cust && Array.isArray(cust.applications) && cust.applications[0]) {
        foundApp = cust.applications[0];
        applicantName = cust.profile?.name || cust.name || 'Applicant';
        applicantPhone = cust.phone || '';
      }
    }

    if (!foundApp) {
      return res.status(404).json({
        success: false,
        error: 'NOT_FOUND',
        message: 'இந்த விண்ணப்ப எண் கண்டறியப்படவில்லை. தயவுசெய்து சரியான விண்ணப்ப எண்ணை உள்ளிடவும். (Application ID not found)'
      });
    }

    const stageNum = Number(foundApp.currentStage || foundApp.stage || (foundApp.status === 'Completed' ? 6 : 1));
    const stageInfo = getTrackingStageInfo(stageNum);
    const dateStr = foundApp.submittedDate || foundApp.date || foundApp.appliedDate || (foundApp.createdAt ? new Date(foundApp.createdAt).toLocaleDateString('en-IN') : 'Recently');
    const serviceName = foundApp.service || foundApp.serviceName || foundApp.name || 'e-Sevai Service';

    return res.json({
      success: true,
      type: 'APPLICATION',
      id: cleanId,
      service: serviceName,
      currentStage: stageNum,
      stage: stageNum,
      // Public tracking exposes only controlled status text; never raw admin remarks/labels.
      statusLabel: stageInfo.statusLabel,
      statusColor: stageInfo.statusColor,
      remarks: stageInfo.remarks,
      submittedDate: dateStr,
      applicantName: maskApplicantName(applicantName),
      phone: maskPhoneNumber(applicantPhone),
      timeline: sanitizeTrackingTimeline(stageNum, dateStr)
    });
  } catch (err) {
    console.error('Public app tracking error:', err);
    res.status(500).json({ success: false, error: 'Failed to retrieve application status.' });
  }
});

// 2. Verified Mobile Tracking (Requires Tracking Token or Active Customer Session)
app.get('/api/public/track/mobile/:phone', publicTrackerLimiter, async (req, res) => {
  try {
    const rawPhone = req.params.phone;
    const cleanPhone = cleanPhoneDigits(rawPhone);
    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_PHONE',
        message: 'தயவுசெய்து சரியான 10-இலக்க மொபைல் எண்ணை உள்ளிடவும்.'
      });
    }

    // Security Verification: Must present a valid tracking token OR active customer/admin session
    const trackingToken = req.headers['x-tracking-token'];
    let isTrackingAuthorized = false;

    if (trackingToken) {
      const verifiedTokenPhone = verifyTrackingToken(trackingToken);
      if (verifiedTokenPhone && verifiedTokenPhone === cleanPhone) {
        isTrackingAuthorized = true;
      }
    }

    if (!isTrackingAuthorized) {
      const auth = await resolveAuthContextAsync(req);
      if (auth.isAdmin || (auth.customerPhone && auth.customerPhone === cleanPhone)) {
        isTrackingAuthorized = true;
      }
    }

    if (!isTrackingAuthorized) {
      return res.status(401).json({
        success: false,
        error: 'UNAUTHORIZED',
        message: 'பாதுகாப்பு கருதி உங்கள் மொபைல் எண்ணை OTP மூலம் சரிபார்க்கவும். (OTP verification required to view applications for this mobile number)'
      });
    }

    // Fetch from Customer collection (strictly omitting all sensitive PII)
    const phoneFilter = { $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }] };
    const cust = await Customer.findOne(phoneFilter, { passwordHash: 0, passwordSalt: 0, activeSessionTokens: 0, aadhaarNo: 0, aadhar: 0, 'profile.aadhaarNo': 0, 'profile.aadhar': 0, 'documents.data': 0, 'documents.url': 0 }).maxTimeMS(5000).lean();

    // Fetch standalone applications
    const standaloneApps = await Application.find(phoneFilter).sort({ updatedAt: -1 }).maxTimeMS(5000).lean();

    // Fetch active tokens
    const tokens = await Token.find(phoneFilter).sort({ createdAt: -1 }).maxTimeMS(5000).lean();

    const custName = cust?.profile?.name || cust?.name || 'வாடிக்கையாளர்';
    const embeddedApps = Array.isArray(cust?.applications) ? cust.applications : [];

    // Merge & Deduplicate Applications
    const appsMap = new Map();

    // 1. Add standalone applications
    standaloneApps.forEach((app) => {
      if (!app || !app.id) return;
      const targetId = String(app.id).trim().toUpperCase();
      const stageNum = Number(app.currentStage || app.stage || 1);
      const stageInfo = getTrackingStageInfo(stageNum);
      const dateStr = app.submittedDate || app.date || (app.createdAt ? new Date(app.createdAt).toLocaleDateString('en-IN') : 'Recently');
      const serviceName = app.service || app.serviceName || app.name || 'General e-Sevai Service';

      appsMap.set(targetId, {
        id: targetId,
        service: serviceName,
        currentStage: stageNum,
        stage: stageNum,
        // Public tracking exposes only controlled status text; never raw admin remarks/labels.
        statusLabel: stageInfo.statusLabel,
        statusColor: stageInfo.statusColor,
        remarks: stageInfo.remarks,
        submittedDate: dateStr,
        applicantName: app.applicantName || custName,
        phone: cleanPhone,
        timeline: sanitizeTrackingTimeline(stageNum, dateStr)
      });
    });

    // 2. Add embedded applications (merge or fill missing)
    embeddedApps.forEach((app) => {
      if (!app) return;
      const targetId = String(app.id || app.ackNo || '').trim().toUpperCase();
      if (!targetId) return;

      const existing = appsMap.get(targetId);
      const stageNum = Number(existing?.currentStage || existing?.stage || app.currentStage || app.stage || (app.status === 'Completed' ? 6 : 1));
      const stageInfo = getTrackingStageInfo(stageNum);
      const dateStr = existing?.submittedDate || app.submittedDate || app.date || 'Recently';
      const serviceName = existing?.service || app.service || app.name || 'General e-Sevai Service';

      appsMap.set(targetId, {
        id: targetId,
        service: serviceName,
        currentStage: stageNum,
        stage: stageNum,
        // Keep embedded tracking output on the same controlled public status vocabulary.
        statusLabel: stageInfo.statusLabel,
        statusColor: stageInfo.statusColor,
        remarks: stageInfo.remarks,
        submittedDate: dateStr,
        applicantName: existing?.applicantName || custName,
        phone: cleanPhone,
        timeline: sanitizeTrackingTimeline(stageNum, dateStr)
      });
    });

    // Format Tokens (from authoritative Token collection ONLY — never default missing status to VERIFIED)
    const sanitizedTokens = (tokens || []).map((t) => ({
      id: t.id || t.tokenNo || '',
      tokenNo: t.tokenNo || t.tokenId || '',
      customerName: t.customerName || custName,
      phone: cleanPhone,
      service: t.service || 'Counter Visit',
      date: t.date || 'Today',
      slot: t.slot || 'Standard Counter',
      status: t.status || 'PAYMENT PENDING',
      paymentStatus: t.paymentStatus || 'PENDING_VERIFICATION'
    }));

    const finalAppsList = Array.from(appsMap.values());

    return res.json({
      success: true,
      type: 'MOBILE_TRACK',
      phone: cleanPhone,
      applicantName: custName,
      applications: finalAppsList,
      tokens: sanitizedTokens
    });
  } catch (err) {
    console.error('Public mobile tracking error:', err);
    res.status(500).json({ success: false, error: 'Failed to retrieve tracking data.' });
  }
});

// --- MULTI-LAYER BINARY & MALWARE THREAT INSPECTOR ENGINE ---
const inspectDocumentThreats = (docData) => {
  if (!docData) return { safe: false, reason: 'MISSING_PAYLOAD', message: 'Document payload is empty.' };

  const rawData = docData.data || docData.url || '';
  if (typeof rawData !== 'string' || !rawData.startsWith('data:')) {
    // If external URL string is provided, verify it is a valid HTTPS link
    if (typeof rawData === 'string' && rawData.startsWith('http')) {
      if (!isSafeHttpsUrl(rawData)) {
        return { safe: false, reason: 'INSECURE_HTTP_URL', message: 'Only secure HTTPS document URLs are supported.' };
      }
      return { safe: true, mime: 'url', bytesScanned: 0, engine: 'AkEsevai Binary Threat Scanner v2.0' };
    }
    return { safe: false, reason: 'INVALID_DATA_SCHEME', message: 'Document must be a valid base64 data URI.' };
  }

  // 1. Parse Data URI
  const match = rawData.match(/^data:([^;]+);base64,(.*)$/);
  if (!match) {
    return { safe: false, reason: 'MALFORMED_DATA_URI', message: 'Malformed base64 document format.' };
  }

  const declaredMime = match[1].toLowerCase().trim();
  const base64Data = match[2];

  // 2. Enforce Allowed Document MIME Types
  const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];
  if (!allowedMimes.includes(declaredMime)) {
    return { safe: false, reason: 'UNSUPPORTED_MIME_TYPE', message: 'Only JPEG, PNG, WEBP and PDF documents are allowed.' };
  }

  // 3. Size Inspection (Max 15MB)
  if (base64Data.length > 15 * 1024 * 1024 * 1.37) {
    return { safe: false, reason: 'FILE_SIZE_LIMIT_EXCEEDED', message: 'Document exceeds the 15MB file size limit.' };
  }

  let buffer;
  try {
    buffer = Buffer.from(base64Data, 'base64');
  } catch (err) {
    return { safe: false, reason: 'BASE64_DECODE_FAILED', message: 'Corrupted document binary data.' };
  }

  if (!buffer || buffer.length === 0) {
    return { safe: false, reason: 'EMPTY_FILE_BUFFER', message: 'Document buffer is empty.' };
  }

  // 4. Executable & Polyglot Binary Signature Detection
  const first2Bytes = buffer.toString('hex', 0, 2);
  const first4Bytes = buffer.toString('hex', 0, 4);

  // DOS PE / Windows EXE / DLL header ('MZ')
  if (first2Bytes === '4d5a') {
    return { safe: false, reason: 'EXECUTABLE_BINARY_PE_MZ', message: 'Executable PE/DOS binary files are prohibited.' };
  }
  // Linux ELF binary ('\x7fELF')
  if (first4Bytes === '7f454c46') {
    return { safe: false, reason: 'EXECUTABLE_BINARY_ELF', message: 'Linux executable binary files are prohibited.' };
  }
  // macOS Mach-O binary
  if (first4Bytes === 'feedface' || first4Bytes === 'feedfacf' || first4Bytes === 'cefaedfe' || first4Bytes === 'cffaedfe') {
    return { safe: false, reason: 'EXECUTABLE_BINARY_MACHO', message: 'Mach-O binary files are prohibited.' };
  }
  // Java Class / Bytecode
  if (first4Bytes === 'cafebabe') {
    return { safe: false, reason: 'JAVA_BYTECODE_CLASS', message: 'Java class files are prohibited.' };
  }
  // Shell Script Shebang ('#!')
  if (first2Bytes === '2321') {
    return { safe: false, reason: 'SHELL_SCRIPT_DETECTED', message: 'Shell scripts are prohibited.' };
  }

  // 5. EICAR Standard Anti-Virus Test Signature Detection
  const asciiContent = buffer.toString('latin1');
  if (asciiContent.includes('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')) {
    return {
      safe: false,
      reason: 'EICAR_ANTIVIRUS_TEST_SIGNATURE_DETECTED',
      message: 'Anti-virus test malware signature identified and quarantined.'
    };
  }

  // 6. Magic Byte File Signature Verification (Header Anti-Spoofing)
  const isJpeg = (declaredMime.includes('jpeg') || declaredMime.includes('jpg')) &&
    buffer.length >= 3 && buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF;

  const isPng = declaredMime.includes('png') &&
    buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47 &&
    buffer[4] === 0x0D && buffer[5] === 0x0A && buffer[6] === 0x1A && buffer[7] === 0x0A;

  const isWebp = declaredMime.includes('webp') &&
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';

  const isPdf = declaredMime.includes('pdf') &&
    buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-';

  if (!isJpeg && !isPng && !isWebp && !isPdf) {
    return {
      safe: false,
      reason: 'MAGIC_BYTE_MISMATCH',
      message: 'File header magic bytes do not match the declared document format (Possible file extension spoofing).'
    };
  }

  // 7. Embedded WebShell, Script & Command Injection Heuristics
  const lowerContent = asciiContent.toLowerCase();

  const webShellPatterns = [
    '<?php', '<?=', '<script', '<html', '<!doctype html', '<svg', '<iframe',
    'onload=', 'onerror=', 'javascript:', 'vbscript:', 'data:text/html',
    'eval(', 'base64_decode(', 'system(', 'shell_exec(', 'passthru(',
    'exec(', 'popen(', 'proc_open(', 'powershell', 'cmd.exe', '/bin/sh', '/bin/bash'
  ];

  for (const pattern of webShellPatterns) {
    if (lowerContent.includes(pattern)) {
      return {
        safe: false,
        reason: `MALICIOUS_SCRIPT_PATTERN_${pattern.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`,
        message: 'Potentially malicious executable script or command payload detected inside document binary.'
      };
    }
  }

  // 8. PDF Active Script & Launch Exploit Detection (for PDF files)
  if (isPdf) {
    const dangerousPdfTags = [
      '/javascript', '/js', '/launch', '/embeddedfile', '/embeddedfiles',
      '/openaction', '/richmedia', '/gotor', '/submitform', '/importdata'
    ];

    for (const tag of dangerousPdfTags) {
      if (lowerContent.includes(tag)) {
        return {
          safe: false,
          reason: `MALICIOUS_PDF_ACTIVE_TAG_${tag.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`,
          message: 'PDF contains dangerous executable script or launch hooks.'
        };
      }
    }
  }

  return {
    safe: true,
    mime: declaredMime,
    bytesScanned: buffer.length,
    engine: 'AkEsevai Native Multi-Stage Threat & Binary Signature Inspector v2.0'
  };
};

// --- EXPIRY & VAULT DOCUMENTS API (SERVER-SIDE AUTHORIZATION & IDOR GUARD) ---

// 1. Fetch Documents (Admin or Authenticated Customer, Metadata Only)
app.get('/api/documents', (req, res) => defaultVaultHandlers.getDocuments(req, res));

// 2. Fetch Single Document by ID (with IDOR Protection & Ownership Validation)
app.get('/api/documents/:id', (req, res) => defaultVaultHandlers.getDocumentById(req, res));

// 3. Save / Upload Document (Multi-Layer Threat Scanned, Anti-Spoofing & Isolated)
app.post('/api/documents', (req, res) => defaultVaultHandlers.postDocument(req, res));

// 4. Delete Document (Authorized Customer or Admin)
app.delete('/api/documents/:id', (req, res) => defaultVaultHandlers.deleteDocument(req, res));

// --- TOKENS API & PRIORITY PAYMENT VERIFICATION WORKFLOW ---

// Helper: Generate next sequential daily token number (e.g. TOK-001, TOK-002)
async function generateNextDailyTokenNumber(dateStr) {
  try {
    const today = dateStr || new Date().toISOString().split('T')[0];
    const existing = await Token.find({
      date: today,
      tokenNo: { $regex: /^TOK-\d+/ }
    }).lean();

    let maxSeq = 0;
    existing.forEach((t) => {
      const match = String(t.tokenNo).match(/^TOK-(\d+)/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    });

    const nextSeq = maxSeq + 1;
    return `TOK-${String(nextSeq).padStart(3, '0')}`;
  } catch (err) {
    return `TOK-${Math.floor(100 + Math.random() * 900)}`;
  }
}

// 1. Phone-Specific Token Lookup for Customers (Privacy Hardened & Isolated)
app.get('/api/tokens/by-phone/:phone', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    const rawPhone = req.params.phone;
    const cleanPhone = cleanPhoneDigits(rawPhone);
    if (!cleanPhone || cleanPhone.length !== 10) {
      return res.json([]);
    }

    if (!auth.isAdmin && (!auth.customerPhone || auth.customerPhone !== cleanPhone)) {
      if (!auth.customerPhone) {
        return res.status(401).json({ success: false, error: 'UNAUTHORIZED', message: 'Authentication required' });
      }
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Access denied to tokens of another customer.' });
    }

    const query = {
      $or: [
        { phone: cleanPhone },
        { phone: `91${cleanPhone}` },
        { phone: `+91${cleanPhone}` },
        { phone: `+91 ${cleanPhone}` },
        { phone: { $regex: `${cleanPhone}$` } }
      ]
    };

    if (req.query.date) {
      query.date = String(req.query.date).trim();
    }

    const tokens = await Token.find(query).sort({ updatedAt: -1, createdAt: -1 }).lean();
    res.json(tokens);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve tokens.' });
  }
});

// 2. Admin & General Tokens API (With Server-Side Authorization)
app.get('/api/tokens', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);

    if (auth.isAdmin) {
      const query = {};
      if (req.query.phone) {
        const cleanPhone = cleanPhoneDigits(req.query.phone);
        if (cleanPhone.length === 10) {
          query.$or = [
            { phone: cleanPhone },
            { phone: `91${cleanPhone}` },
            { phone: `+91${cleanPhone}` },
            { phone: `+91 ${cleanPhone}` },
            { phone: { $regex: `${cleanPhone}$` } }
          ];
        } else {
          return res.json([]);
        }
      }

      if (req.query.date) {
        query.date = String(req.query.date).trim();
      }

      const tokens = await Token.find(query).sort({ updatedAt: -1, createdAt: -1 }).lean();
      return res.json(tokens);
    }

    if (auth.customerPhone) {
      const ownPhone = auth.customerPhone;
      const query = {
        $or: [
          { phone: ownPhone },
          { phone: `91${ownPhone}` },
          { phone: `+91${ownPhone}` },
          { phone: `+91 ${ownPhone}` },
          { phone: { $regex: `${ownPhone}$` } }
        ]
      };

      if (req.query.date) {
        query.date = String(req.query.date).trim();
      }

      const tokens = await Token.find(query).sort({ updatedAt: -1, createdAt: -1 }).lean();
      return res.json(tokens);
    }

    return res.status(401).json({ success: false, error: 'UNAUTHORIZED', message: 'Authentication required to access token records.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve tokens.' });
  }
});

// Check if a UTR already exists (Authenticated + Rate-Limited anti-duplicate pre-check)
app.get('/api/tokens/check-utr/:utr', publicTrackerLimiter, async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    if (!auth.isAdmin && !auth.customerPhone) {
      return res.status(401).json({ success: false, error: 'UNAUTHORIZED', message: 'Authentication required.' });
    }
    const utr = String(req.params.utr || '').trim().toUpperCase();
    if (!utr) return res.json({ exists: false });

    const existing = await Token.findOne({ utr, paymentStatus: { $ne: 'REJECTED' } }).lean();
    res.json({ exists: !!existing });
  } catch (err) {
    console.error('Check UTR error:', err?.message || 'Unknown error');
    res.status(500).json({ success: false, error: 'Failed to check UTR.' });
  }
});

// Server-Authoritative Fail-Closed Payment Policy (Option A + AUD-04 + F-2167-5)
// Online payment is disabled across EVERY environment (production, staging, development, test, missing, conflicting)
// until a genuine, verified payment gateway is integrated and separately approved.
// Even when future online payment enablement is explicitly supplied, Production cannot be inferred from APP_ENV alone:
// it strictly requires verified Render production identity AND verified production database URI alignment.
function resolveStrictPaymentPolicy(
  env = process.env,
  { providerAdapter = null, onlinePaymentEnabled = ONLINE_PAYMENT_ENABLED } = {}
) {
  const safeEnv = env && typeof env === 'object' ? env : {};
  let appEnv = 'unknown';
  let identityVerified = false;
  try {
    const resolved = resolveAppEnvironment(safeEnv);
    if (resolved === 'production' || resolved === 'staging' || resolved === 'development' || resolved === 'test') {
      appEnv = resolved;
      identityVerified = true;
    }
  } catch (_) {
    appEnv = 'unknown';
    identityVerified = false;
  }

  const renderIdentity = resolveRenderCloudIdentity(safeEnv);
  const hasMongoUri = Boolean(typeof safeEnv.MONGODB_URI === 'string' && safeEnv.MONGODB_URI.trim().length > 0);
  const targetDb = hasMongoUri ? extractMongoDatabaseName(safeEnv.MONGODB_URI) : null;

  // Detect database/environment conflicts fail-closed:
  // - Production must never accept a non-production (e.g. staging) database URI.
  // - Staging must never accept the production database URI (or a non-staging DB URI).
  // - Non-production environments must never accept the production database URI.
  const hasDbEnvConflict = Boolean(
    (appEnv === 'production' && hasMongoUri && targetDb !== PRODUCTION_DB_NAME) ||
    (appEnv === 'staging' && hasMongoUri && targetDb !== STAGING_DB_NAME) ||
    (appEnv !== 'production' && targetDb === PRODUCTION_DB_NAME)
  );

  if (hasDbEnvConflict) {
    identityVerified = false;
  }

  const isStaging = appEnv === 'staging';
  const hasVerifiedGatewayAdapter = Boolean(
    providerAdapter &&
    typeof providerAdapter.verifySignedWebhook === 'function' &&
    providerAdapter.isConfigured === true
  );

  // Under Option A (onlinePaymentEnabled !== true) or when no verified configured gateway adapter exists,
  // online payment, webhooks, and payment config writes fail closed in ALL environments.
  if (onlinePaymentEnabled !== true || !hasVerifiedGatewayAdapter) {
    return {
      appEnv: hasDbEnvConflict ? 'unknown' : appEnv,
      identityVerified,
      hasDbEnvConflict,
      isStaging: !hasDbEnvConflict && isStaging,
      onlinePaymentAllowed: false,
      paymentConfigWritable: false,
      webhookAllowed: false,
      policy: ONLINE_PAYMENT_POLICY,
      errorCode: !hasDbEnvConflict && isStaging ? 'STAGING_PAYMENTS_DISABLED' : 'ONLINE_PAYMENT_DISABLED',
      webhookErrorCode: 'PAYMENT_WEBHOOK_DISABLED',
      configErrorCode: !hasDbEnvConflict && isStaging ? 'STAGING_PAYMENT_CONFIG_LOCKED' : 'ONLINE_PAYMENT_CONFIG_DISABLED',
      message: !hasDbEnvConflict && isStaging
        ? `${STAGING_PAYMENT_WARNING_EN} (${STAGING_PAYMENT_WARNING_TA})`
        : `${PAYMENT_DISABLED_NOTICE_TA} (${PAYMENT_DISABLED_NOTICE_EN})`
    };
  }

  // Future verified-gateway allowlist:
  // - Production requires verified Render production identity AND explicit production DB URI ('akesevai').
  // - Staging requires verified sandbox flag, explicit staging DB URI ('akesevai_staging'), and verified staging identity if on Render.
  const verifiedProdAllowed = Boolean(
    identityVerified &&
    appEnv === 'production' &&
    renderIdentity.isVerifiedRenderProd === true &&
    targetDb === PRODUCTION_DB_NAME
  );

  const verifiedStagingSandboxAllowed = Boolean(
    identityVerified &&
    appEnv === 'staging' &&
    providerAdapter.isVerifiedSandbox === true &&
    targetDb === STAGING_DB_NAME &&
    (!renderIdentity.isRender || renderIdentity.isVerifiedRenderStaging === true)
  );

  if (!verifiedProdAllowed && !verifiedStagingSandboxAllowed) {
    return {
      appEnv: hasDbEnvConflict ? 'unknown' : appEnv,
      identityVerified,
      hasDbEnvConflict,
      isStaging: !hasDbEnvConflict && isStaging,
      onlinePaymentAllowed: false,
      paymentConfigWritable: false,
      webhookAllowed: false,
      policy: ONLINE_PAYMENT_POLICY,
      errorCode: hasDbEnvConflict
        ? 'PAYMENT_ENVIRONMENT_DB_CONFLICT'
        : (isStaging ? 'PAYMENT_WEBHOOK_DISABLED_IN_STAGING' : 'ONLINE_PAYMENT_DISABLED_IN_ENVIRONMENT'),
      webhookErrorCode: hasDbEnvConflict
        ? 'PAYMENT_ENVIRONMENT_DB_CONFLICT'
        : (isStaging ? 'PAYMENT_WEBHOOK_DISABLED_IN_STAGING' : 'PAYMENT_WEBHOOK_DISABLED_IN_ENVIRONMENT'),
      configErrorCode: 'ONLINE_PAYMENT_CONFIG_DISABLED',
      message: isStaging && !hasDbEnvConflict
        ? `${STAGING_PAYMENT_WARNING_EN} Live payment webhooks are disabled in Staging.`
        : `${PAYMENT_DISABLED_NOTICE_TA} (${PAYMENT_DISABLED_NOTICE_EN})`
    };
  }

  return {
    appEnv,
    identityVerified,
    hasDbEnvConflict: false,
    isStaging,
    onlinePaymentAllowed: true,
    paymentConfigWritable: verifiedProdAllowed,
    webhookAllowed: true,
    policy: 'verified_gateway',
    errorCode: null,
    webhookErrorCode: null,
    configErrorCode: null,
    message: ''
  };
}

// 1. Customer Online Payment / Priority Token Request
// Under Option A, online payment & customer UTR submission fail closed with HTTP 503 in ALL environments
// (Production, Staging, Development, Test, Missing APP_ENV, Conflicting metadata) with zero DB writes.
function createTokenRequestHandler({
  TokenModel = Token,
  env = process.env,
  providerAdapter = null,
  onlinePaymentEnabled = ONLINE_PAYMENT_ENABLED
} = {}) {
  return async function postTokenRequest(req, res) {
    try {
      const policy = resolveStrictPaymentPolicy(env, { providerAdapter, onlinePaymentEnabled });
      if (!policy.onlinePaymentAllowed) {
        return res.status(503).json({
          success: false,
          error: policy.errorCode,
          paymentEnabled: false,
          paymentPolicy: policy.policy,
          appEnv: policy.appEnv,
          message: policy.message
        });
      }

      // Reachable ONLY if ONLINE_PAYMENT_ENABLED is explicitly enabled in a future approved gateway deployment
      return res.status(503).json({
        success: false,
        error: 'ONLINE_PAYMENT_DISABLED',
        paymentEnabled: false,
        message: `${PAYMENT_DISABLED_NOTICE_TA} (${PAYMENT_DISABLED_NOTICE_EN})`
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: 'TOKEN_REQUEST_FAILED' });
    }
  };
}

const defaultTokenRequestHandler = createTokenRequestHandler();

app.post('/api/tokens/request', tokenRequestLimiter, (req, res) => defaultTokenRequestHandler(req, res));

// 2. Admin Verifies Payment & Generates Official Token Number
app.post(['/api/tokens/verify', '/api/tokens/:id/verify'], async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    if (!auth.isAdmin) {
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authentication required.' });
    }

    const rawId = req.params.id || req.body?.id;
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id) return res.status(400).json({ error: 'Missing token request id.' });

    const existing = await Token.findOne({ $or: [{ id }, { tokenNo: id }, { utr: id }] });
    if (!existing) {
      return res.status(404).json({ error: 'Token record not found.' });
    }

    // Generate sequential token number if not already assigned with TOK-
    let finalTokenNo = existing.tokenNo;
    if (!finalTokenNo || !String(finalTokenNo).startsWith('TOK-')) {
      finalTokenNo = await generateNextDailyTokenNumber(existing.date);
    }

    existing.tokenNo = finalTokenNo;
    existing.paymentStatus = 'VERIFIED';
    existing.status = 'CHECKED-IN / VERIFIED';
    existing.verifiedAt = new Date();
    existing.updatedAt = new Date();

    const updated = await existing.save();
    res.json({
      success: true,
      message: `Payment verified! Token ${finalTokenNo} generated.`,
      token: updated
    });
  } catch (err) {
    console.error('Token verify error:', err?.message || 'Unknown error');
    res.status(500).json({ success: false, error: 'Failed to verify token.' });
  }
});

// 3. Admin Rejects Invalid or Fraudulent Payment with Mandatory Rejection Reason
app.post(['/api/tokens/reject', '/api/tokens/:id/reject'], async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    if (!auth.isAdmin) {
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authentication required.' });
    }

    const rawId = req.params.id || req.body?.id;
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    const { reason } = req.body || {};
    if (!id) return res.status(400).json({ error: 'Missing token request id.' });

    const trimmedReason = String(reason || '').trim();
    if (!trimmedReason) {
      return res.status(400).json({
        error: 'MISSING_REJECTION_REASON',
        message: 'கட்டணத்தை நிராகரிக்க காரணம் அவசியம் உள்ளிட வேண்டும். (Rejection reason is mandatory).'
      });
    }

    const existing = await Token.findOne({ $or: [{ id }, { tokenNo: id }, { utr: id }] });
    if (!existing) {
      return res.status(404).json({ error: 'Token record not found.' });
    }

    existing.paymentStatus = 'REJECTED';
    existing.status = 'REJECTED / FAILED';
    existing.rejectionReason = trimmedReason;
    existing.tokenNo = ''; // Ensure no token number exists for rejected payment
    existing.updatedAt = new Date();

    const updated = await existing.save();
    res.json({
      success: true,
      message: 'Payment rejected. No token generated.',
      token: updated
    });
  } catch (err) {
    console.error('Token reject error:', err?.message || 'Unknown error');
    res.status(500).json({ success: false, error: 'Failed to reject token.' });
  }
});

// 4. Payment Gateway Webhook Handler (FAIL-CLOSED: Disabled under Option A until a genuine verified payment provider is integrated)
// Never trusts client-supplied verified=true, amount, utr, or status. Never allows unauthenticated token creation/verification.
function createPaymentWebhookHandler({
  TokenModel = Token,
  generateTokenNoFn = generateNextDailyTokenNumber,
  providerAdapter = null,
  env = process.env,
  onlinePaymentEnabled = ONLINE_PAYMENT_ENABLED
} = {}) {
  return async function handlePaymentSuccessWebhook(req, res) {
    try {
      // 1. Independently evaluate strict server-authoritative payment policy (Option A, configured adapter,
      //    verified Render identity, and DB/environment alignment). Presence of providerAdapter alone is NEVER sufficient.
      const policy = resolveStrictPaymentPolicy(env, { providerAdapter, onlinePaymentEnabled });
      if (!policy.webhookAllowed) {
        return res.status(503).json({
          success: false,
          error: policy.webhookErrorCode || 'PAYMENT_WEBHOOK_DISABLED',
          paymentEnabled: false,
          appEnv: policy.appEnv,
          message: policy.message || 'Automated payment webhook processing is disabled because no verified payment gateway provider is configured.'
        });
      }

      // 2. Provider adapter MUST cryptographically verify the raw webhook signature using genuine provider SDK/protocol
      //    and return authoritative server-verified payment fields (never trusting client body directly).
      const verification = await providerAdapter.verifySignedWebhook(req);
      if (!verification || verification.verified !== true) {
        return res.status(401).json({
          success: false,
          error: 'INVALID_WEBHOOK_SIGNATURE',
          message: 'Payment webhook authentication failed.'
        });
      }

      // 3. Strict amount, exact INR currency (NEVER default missing currency to INR), verified merchant identity, and transaction refs
      const verifiedAmount = Number(verification.amountInr);
      const rawCurrency = typeof verification.currency === 'string' ? verification.currency.trim().toUpperCase() : '';
      const cleanUtr = String(verification.providerReferenceId || '').trim().toUpperCase();
      const requestId = String(verification.requestId || '').trim();

      if (rawCurrency !== 'INR') {
        return res.status(400).json({
          success: false,
          error: 'INVALID_PAYMENT_CURRENCY',
          message: 'Verified payment currency must explicitly be INR.'
        });
      }

      if (verification.merchantVerified !== true) {
        return res.status(400).json({
          success: false,
          error: 'UNVERIFIED_MERCHANT_IDENTITY',
          message: 'Verified merchant/provider identity is required.'
        });
      }

      if (!Number.isFinite(verifiedAmount) || verifiedAmount !== 50 || !cleanUtr || (!requestId && !cleanUtr)) {
        return res.status(400).json({
          success: false,
          error: 'INVALID_VERIFIED_PAYMENT_RECORD',
          message: 'Verified payment record does not match expected priority token fee.'
        });
      }

      // 4. Only verify an EXISTING pending token request — never mint arbitrary new tokens from an unlinked webhook
      // Prefer exact requestId lookup first so a conflicting UTR on another record is detected explicitly.
      let existing = null;
      if (requestId) {
        existing = await TokenModel.findOne({ id: requestId });
      }
      if (!existing && cleanUtr) {
        existing = await TokenModel.findOne({ utr: cleanUtr });
      }
      if (!existing) {
        return res.status(404).json({
          success: false,
          error: 'TOKEN_REQUEST_NOT_FOUND',
          message: 'Matching pending token booking request not found.'
        });
      }

      // 5. Reject replayed, duplicate, or already-finalized payment callbacks with HTTP 409 and 0 DB writes
      if (existing.paymentStatus !== 'PENDING_VERIFICATION' || existing.tokenNo) {
        return res.status(409).json({
          success: false,
          error: 'DUPLICATE_OR_REPLAYED_PAYMENT_CALLBACK',
          message: 'Payment callback has already been processed or token is no longer pending verification.'
        });
      }

      // Reject conflicting duplicate provider reference / UTR belonging to another token record
      const conflictingUtr = await TokenModel.findOne({ utr: cleanUtr, _id: { $ne: existing._id } });
      if (conflictingUtr) {
        return res.status(409).json({
          success: false,
          error: 'DUPLICATE_PAYMENT_REFERENCE',
          message: 'Payment reference is already bound to another token record.'
        });
      }

      const todayStr = existing.date || new Date().toISOString().split('T')[0];
      const nextTokenNo = await generateTokenNoFn(todayStr);

      // 6. Atomic conditional claim from PENDING_VERIFICATION prevents duplicate token allocation on concurrent callbacks
      const updated = await TokenModel.findOneAndUpdate(
        { _id: existing._id, paymentStatus: 'PENDING_VERIFICATION' },
        {
          $set: {
            tokenNo: nextTokenNo,
            utr: cleanUtr,
            amount: 50,
            paymentStatus: 'VERIFIED',
            status: 'CHECKED-IN / VERIFIED',
            verifiedAt: new Date(),
            updatedAt: new Date()
          }
        },
        { returnDocument: 'after' }
      );

      if (!updated) {
        return res.status(409).json({
          success: false,
          error: 'DUPLICATE_OR_REPLAYED_PAYMENT_CALLBACK',
          message: 'Payment callback lost atomic claim because the transaction was already processed.'
        });
      }

      return res.json({ success: true, token: updated });
    } catch (err) {
      console.error('Payment webhook error:', err?.message || 'Unknown error');
      return res.status(500).json({
        success: false,
        error: 'PAYMENT_WEBHOOK_ERROR',
        message: 'Failed to process payment webhook.'
      });
    }
  };
}

// No verified payment gateway provider is currently configured — strictly fails closed (HTTP 503).
const defaultPaymentWebhookHandler = createPaymentWebhookHandler({ providerAdapter: null });

app.post('/api/tokens/webhook/payment-success', (req, res) => defaultPaymentWebhookHandler(req, res));

// 5. Standard Token Upsert (Admin Only / Direct Admin Issue)
app.post('/api/tokens', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    if (!auth.isAdmin) {
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authentication required.' });
    }

    const rawBody = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const tokenData = {};
    for (const [k, v] of Object.entries(rawBody)) {
      if (k === '_id' || k === '__v' || k.startsWith('$') || k.includes('.')) continue;
      tokenData[k] = v;
    }
    const key = String(tokenData.id || tokenData.tokenNo || `TOK-${Date.now()}`).trim();
    tokenData.id = key;

    // If direct token creation has a UTR, check duplicates
    if (tokenData.utr) {
      const cleanUtr = String(tokenData.utr).trim().toUpperCase();
      tokenData.utr = cleanUtr;
      const dup = await Token.findOne({ utr: cleanUtr, id: { $ne: key } }).lean();
      if (dup) {
        return res.status(400).json({
          error: 'DUPLICATE_UTR',
          message: `⚠️ இந்த UTR (${cleanUtr}) ஏற்கனவே பயன்படுத்தப்பட்டுள்ளது.`
        });
      }
    }

    const result = await Token.findOneAndUpdate(
      { $or: [{ tokenNo: key }, { id: key }] },
      { $set: { ...tokenData, updatedAt: new Date() } },
      { upsert: true, returnDocument: 'after' }
    );
    const obj = result.toObject ? result.toObject() : result;
    res.json({ success: true, ...obj });
  } catch (err) {
    console.error('Token upsert error:', err?.message || 'Unknown error');
    res.status(500).json({ success: false, error: 'Failed to save token.' });
  }
});

app.delete('/api/tokens/:id', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    if (!auth.isAdmin && !auth.customerPhone) {
      return res.status(401).json({ success: false, error: 'UNAUTHORIZED', message: 'Authentication required to delete token.' });
    }
    const targetId = req.params.id;
    const existing = await Token.findOne({ $or: [{ id: targetId }, { tokenNo: targetId }] }).lean();
    if (!existing) return res.json({ success: true });
    const tokenPhone = cleanPhoneDigits(existing.phone);
    if (!auth.isAdmin && auth.customerPhone !== tokenPhone) {
      return res.status(403).json({ success: false, error: 'FORBIDDEN' });
    }
    const tokenMatch = { $or: [{ id: targetId }, { tokenNo: targetId }] };
    const tokenDeleteFilter = auth.isAdmin
      ? tokenMatch
      : {
          $and: [
            tokenMatch,
            buildPhoneFilter(tokenPhone)
          ]
        };
    await Token.deleteMany(tokenDeleteFilter);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete token.' });
  }
});

// --- DELETED CUSTOMERS API (ADMIN ONLY) ---

app.get('/api/deleted-customers', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    if (!auth.isAdmin) {
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authentication required.' });
    }
    const list = await DeletedCustomer.find().lean();
    const phones = list.map((d) => d.phone);
    res.json(phones);
  } catch (err) {
    console.error('Get deleted customers error:', err?.message || 'Unknown error');
    res.status(500).json({ success: false, error: 'Failed to retrieve deleted customer records.' });
  }
});

app.post('/api/deleted-customers', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    if (!auth.isAdmin) {
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authentication required.' });
    }
    const { phone } = req.body || {};
    const cleanPhone = cleanPhoneDigits(phone);
    if (cleanPhone) {
      await DeletedCustomer.findOneAndUpdate(
        { phone: cleanPhone },
        { $set: { phone: cleanPhone, deletedAt: new Date() } },
        { upsert: true }
      );
    }
    res.json({ success: true });
  } catch (err) {
    console.error('Post deleted customer error:', err?.message || 'Unknown error');
    res.status(500).json({ success: false, error: 'Failed to record deleted customer.' });
  }
});

// --- NOTIFICATIONS & ALL-INDIA EXAM RECRUITMENT API ---
registerNotificationAndIngestionRoutes(app, {
  Notification,
  IngestionJob,
  IngestionLock,
  IngestionSourceHealth,
  IngestionRunLog,
  CleanupScheduleModel: CleanupScheduleState,
  mongooseConnection: mongoose.connection,
  resolveAuthContext,
  syncAllVerifiedNotificationsFeed,
  VERIFIED_ALL_EXAM_NOTIFICATIONS,
  env: process.env
});

// --- ADVERTISEMENTS API ---

// 1. Fetch Advertisements (Active by default; ?all=true restricted to authorized Admin only)
app.get('/api/advertisements', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    const includeAll = req.query?.all === 'true' && auth.isAdmin;
    const filter = includeAll ? {} : { status: 'active' };
    const ads = await Advertisement.find(filter).sort({ order: 1, createdAt: -1 }).maxTimeMS(5000).lean();
    res.json(ads || []);
  } catch (err) {
    console.error('Get advertisements error:', err?.message || 'Unknown error');
    res.status(500).json({ success: false, error: 'Failed to load advertisements.' });
  }
});

// 2. Create or Update Advertisement (Admin Only, Strict Allowlist & Safe URL/Image Validation)
app.post('/api/advertisements', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    if (!auth.isAdmin) {
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
    }
    const rawAd = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (!rawAd.imageUrl || typeof rawAd.imageUrl !== 'string') {
      return res.status(400).json({ error: 'Advertisement image is required' });
    }
    if (!isSafeAdImageUrl(rawAd.imageUrl)) {
      return res.status(400).json({ error: 'INVALID_IMAGE_URL', message: 'Unsupported or unsafe advertisement image URL rejected.' });
    }
    if (rawAd.targetUrl && !isSafeUrl(rawAd.targetUrl)) {
      return res.status(400).json({ error: 'INVALID_URL_SCHEME', message: 'Dangerous or unsupported URL scheme rejected.' });
    }

    const adId = typeof rawAd.id === 'string' && rawAd.id.trim() ? rawAd.id.trim() : `AD-${Date.now()}`;
    const allowedAspectRatios = new Set(['16/9', '21/9', '4/3', '1/1', 'auto']);
    const allowedStatuses = new Set(['active', 'inactive']);
    const parsedOrder = Number(rawAd.order);

    const safeAdPayload = {
      id: adId,
      title: typeof rawAd.title === 'string' ? sanitizeInput(rawAd.title).slice(0, 200) : '',
      subtitle: typeof rawAd.subtitle === 'string' ? sanitizeInput(rawAd.subtitle).slice(0, 300) : '',
      imageUrl: rawAd.imageUrl.trim(),
      aspectRatio: allowedAspectRatios.has(String(rawAd.aspectRatio || '')) ? String(rawAd.aspectRatio) : 'auto',
      targetUrl: typeof rawAd.targetUrl === 'string' ? rawAd.targetUrl.trim() : '',
      badge: typeof rawAd.badge === 'string' ? sanitizeInput(rawAd.badge).slice(0, 80) : 'Special Announcement',
      status: allowedStatuses.has(String(rawAd.status || '')) ? String(rawAd.status) : 'active',
      order: Number.isFinite(parsedOrder) ? parsedOrder : 0,
      updatedAt: new Date()
    };

    const result = await Advertisement.findOneAndUpdate(
      { id: adId },
      { $set: safeAdPayload },
      { upsert: true, returnDocument: 'after' }
    );
    const obj = result.toObject ? result.toObject() : result;
    res.json({ success: true, advertisement: obj });
  } catch (err) {
    console.error('Save advertisement error:', err?.message || 'Unknown error');
    res.status(500).json({ error: 'Failed to save advertisement' });
  }
});

// 3. Delete Advertisement (Admin Only)
app.delete('/api/advertisements/:id', async (req, res) => {
  try {
    const auth = await resolveAuthContextAsync(req);
    if (!auth.isAdmin) {
      return res.status(403).json({ success: false, error: 'FORBIDDEN', message: 'Admin authorization required.' });
    }
    const id = String(req.params.id || '').trim();
    await Advertisement.deleteMany({ id });
    res.json({ success: true, message: `Advertisement ${id} deleted` });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete advertisement' });
  }
});

// --- 9. LIVE QUEUE & CENTER SETTINGS (MULTI-DEVICE CLOUD SYNC WITH OPTION A PAYMENT ISOLATION) ---

function createLiveQueueSettingsHandlers({
  CenterSettingsModel = CenterSettings,
  AdminAuthModel = AdminAuth,
  adminTokensSet = activeAdminTokensSet,
  resolveAuthFn = (req) => resolveAuthContextAsync(req, AdminAuthModel, adminTokensSet),
  env = process.env
} = {}) {
  return {
    // GET live queue settings (Public & Admin read: NEVER exposes real merchant UPI ID or merchant mobile number;
    // preserves all non-payment live queue status fields while reporting Option A payment-disabled policy)
    async getLiveQueue(req, res) {
      try {
        const policy = resolveStrictPaymentPolicy(env);

        const defaultLiveQueueFallback = {
          key: 'live_queue_settings',
          status: 'open',
          queueCount: '3',
          waitTime: '5-10',
          openTime: 'திங்கள் - சனி காலை 10:00 - இரவு 8:00',
          statusText: '🟢 மையம் திறந்துள்ளது (Open Now)',
          closedNotice: 'மையம் தற்போது மூடப்பட்டுள்ளது'
        };

        let settings = null;
        const defaultModelDisconnected = CenterSettingsModel === CenterSettings && mongoose.connection.readyState !== 1;
        if (!defaultModelDisconnected) {
          const existingQuery = CenterSettingsModel.findOne({ key: 'live_queue_settings' });
          settings = typeof existingQuery?.lean === 'function' ? await existingQuery.lean() : await existingQuery;

          if (!settings) {
            const created = await CenterSettingsModel.create({
              ...defaultLiveQueueFallback,
              upiId: ''
            });
            settings = typeof created?.toObject === 'function' ? created.toObject() : created;
          }
        } else {
          settings = defaultLiveQueueFallback;
        }

        const sanitized = sanitizePublicLiveQueueSettings(settings, {
          appEnv: policy.appEnv
        });

        return res.json(sanitized);
      } catch (err) {
        console.error('Get live queue settings error:', err?.message || 'Unknown error');
        return res.status(500).json({ success: false, error: 'LIVE_QUEUE_FETCH_FAILED' });
      }
    },

    // POST live queue settings (Admin protected write; blocks payment UPI config writes in ALL environments under Option A
    // while preserving non-payment queue updates and leaving any historical stored DB fields intact)
    async postLiveQueue(req, res) {
      try {
        const auth = await resolveAuthFn(req);
        if (!auth.isAdmin) {
          return res.status(403).json({
            success: false,
            error: 'UNAUTHORIZED_ADMIN_ACCESS',
            message: 'Admin authentication is required to update center settings.'
          });
        }

        const policy = resolveStrictPaymentPolicy(env);
        const { status, queueCount, waitTime, openTime, statusText, closedNotice, upiId } = req.body || {};

        if (upiId !== undefined && String(upiId).trim().length > 0 && !policy.paymentConfigWritable) {
          return res.status(403).json({
            success: false,
            error: policy.configErrorCode,
            paymentEnabled: false,
            message: policy.isStaging
              ? `${STAGING_PAYMENT_WARNING_EN} Merchant UPI configuration is locked in Staging.`
              : `${PAYMENT_DISABLED_NOTICE_TA} (${PAYMENT_DISABLED_NOTICE_EN})`
          });
        }

        const updateDoc = {
          updatedAt: new Date()
        };
        if (status !== undefined) updateDoc.status = String(status);
        if (queueCount !== undefined) updateDoc.queueCount = String(queueCount);
        if (waitTime !== undefined) updateDoc.waitTime = String(waitTime);
        if (openTime !== undefined) updateDoc.openTime = String(openTime);
        if (statusText !== undefined) updateDoc.statusText = String(statusText);
        if (closedNotice !== undefined) updateDoc.closedNotice = String(closedNotice);

        const updatedQuery = CenterSettingsModel.findOneAndUpdate(
          { key: 'live_queue_settings' },
          { $set: updateDoc },
          { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
        );
        const settings = typeof updatedQuery?.lean === 'function' ? await updatedQuery.lean() : await updatedQuery;

        const sanitized = sanitizePublicLiveQueueSettings(settings, {
          appEnv: policy.appEnv
        });

        return res.json({ success: true, settings: sanitized });
      } catch (err) {
        console.error('Update live queue settings error:', err?.message || 'Unknown error');
        return res.status(500).json({ success: false, error: 'LIVE_QUEUE_UPDATE_FAILED' });
      }
    }
  };
}

const defaultLiveQueueHandlers = createLiveQueueSettingsHandlers();

// GET live queue settings (Public read for customer pages and admin devices)
app.get('/api/settings/live-queue', (req, res) => defaultLiveQueueHandlers.getLiveQueue(req, res));

// POST live queue settings (Admin protected write for multi-device sync)
app.post('/api/settings/live-queue', (req, res) => defaultLiveQueueHandlers.postLiveQueue(req, res));

// --- PRODUCTION STATIC CLIENT SERVING ---
const publicPath = path.join(__dirname, 'public');
if (fs.existsSync(publicPath)) {
  app.use(express.static(publicPath, { index: false }));
}

const distPath = path.join(__dirname, 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath, { index: false }));

  let cachedDistIndexHtml = null;
  let cachedDistMtimeMs = 0;

  const STATIC_EXT_RE = /\.(js|css|map|png|jpg|jpeg|webp|gif|svg|ico|woff|woff2|ttf|eot|json|txt|xml|pdf|mjs)$/i;

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      return next();
    }

    if (req.path.startsWith('/assets/') || STATIC_EXT_RE.test(req.path)) {
      return res.status(404).type('text/plain').send('Not Found');
    }

    // Legacy ?tool= and ?page= query parameter 301 canonicalization
    if (req.path === '/' && req.query && (req.query.tool || req.query.page)) {
      const queryTarget = resolveQueryRedirect(req.query);
      if (queryTarget) {
        return res.redirect(301, queryTarget);
      }
    }

    const indexPath = path.join(distPath, 'index.html');
    if (!fs.existsSync(indexPath)) {
      return res.status(404).send('Not Found');
    }

    const resolved = resolveRouteSeo(req.path);
    if (resolved.status === 301 && resolved.redirectTo) {
      return res.redirect(301, resolved.redirectTo);
    }

    try {
      const stat = fs.statSync(indexPath);
      if (!cachedDistIndexHtml || cachedDistMtimeMs !== stat.mtimeMs) {
        cachedDistIndexHtml = fs.readFileSync(indexPath, 'utf8');
        cachedDistMtimeMs = stat.mtimeMs;
      }

      let html = cachedDistIndexHtml;
      const seo = resolved.seo || {};
      const escapedTitle = escapeHtml(seo.title || 'AK E-SEVAI');
      const escapedDesc = escapeHtml(seo.description || '');
      const escapedKeywords = escapeHtml(seo.keywords || '');
      const escapedCanonical = escapeHtml(seo.canonical || 'https://www.akesevai.com/');
      const robotsValue = resolved.noindex
        ? 'noindex, nofollow'
        : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

      html = html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapedTitle}</title>`);
      html = html.replace(/<meta\s+name="description"[\s\S]*?\/?>/i, () => `<meta name="description" content="${escapedDesc}" />`);
      html = html.replace(/<meta\s+name="keywords"[\s\S]*?\/?>/i, () => `<meta name="keywords" content="${escapedKeywords}" />`);
      html = html.replace(/<meta\s+name="robots"[\s\S]*?\/?>/i, () => `<meta name="robots" content="${robotsValue}" />`);
      html = html.replace(/<link\s+rel="canonical"[\s\S]*?\/?>/i, () => `<link rel="canonical" href="${escapedCanonical}" />`);

      html = html.replace(/<meta\s+property="og:url"[\s\S]*?\/?>/i, () => `<meta property="og:url" content="${escapedCanonical}" />`);
      html = html.replace(/<meta\s+property="og:title"[\s\S]*?\/?>/i, () => `<meta property="og:title" content="${escapedTitle}" />`);
      html = html.replace(/<meta\s+property="og:description"[\s\S]*?\/?>/i, () => `<meta property="og:description" content="${escapedDesc}" />`);

      html = html.replace(/<meta\s+name="twitter:url"[\s\S]*?\/?>/i, () => `<meta name="twitter:url" content="${escapedCanonical}" />`);
      html = html.replace(/<meta\s+name="twitter:title"[\s\S]*?\/?>/i, () => `<meta name="twitter:title" content="${escapedTitle}" />`);
      html = html.replace(/<meta\s+name="twitter:description"[\s\S]*?\/?>/i, () => `<meta name="twitter:description" content="${escapedDesc}" />`);

      html = html.replace(
        /<script\s+id="akesevai-jsonld-schema"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
        () =>
          resolved.jsonLd
            ? `<script id="akesevai-jsonld-schema" type="application/ld+json">${safeJsonLdStringify(resolved.jsonLd)}</script>`
            : ''
      );

      res.setHeader('Content-Type', 'text/html; charset=UTF-8');
      return res.status(resolved.status).send(html);
    } catch (err) {
      return res.status(resolved.status).sendFile(indexPath);
    }
  });
}

// Global Safe Error Handler Middleware (prevents stack trace leakage & returns clean 403 for CORS denials)
app.use((err, req, res, next) => {
  if (err?.code === 'CORS_ORIGIN_NOT_ALLOWED' || err?.message === 'CORS_ORIGIN_NOT_ALLOWED') {
    // Log only the browser Origin value to diagnose staging allowlist mismatches; never log cookies or auth headers.
    console.warn('[CORS] Rejected request origin:', String(req.headers.origin || '(missing)').slice(0, 300));
  }
  console.error('Unhandled Server Error:', err?.message || 'Unknown error');
  if (res.headersSent) {
    return next(err);
  }
  if (err?.code === 'CORS_ORIGIN_NOT_ALLOWED' || err?.message === 'CORS_ORIGIN_NOT_ALLOWED') {
    return res.status(403).json({
      success: false,
      error: 'CORS_ORIGIN_NOT_ALLOWED',
      message: 'Origin is not allowed by CORS policy.'
    });
  }
  if (err?.type === 'entity.parse.failed' || err?.status === 400) {
    return res.status(400).json({
      success: false,
      error: 'INVALID_REQUEST_PAYLOAD',
      message: 'Invalid or malformed request payload.'
    });
  }
  const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  res.status(status).json({
    success: false,
    error: status === 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR',
    message: status === 500 ? 'An unexpected error occurred. Please try again.' : 'Request could not be processed.'
  });
});

const runStartupPostConnectHooks = async ({
  initializeAdmin = initializeAdminAuth,
  syncMasterFeed = syncAllVerifiedNotificationsFeed,
  recoverJobs = recoverStaleIngestionJobs,
  ingestionJobModel = IngestionJob,
  env = process.env
} = {}) => {
  // Initialize & bootstrap Admin Authentication record in MongoDB
  await initializeAdmin();

  const masterFeedAutoSyncDisabled = isMasterFeedAutoSyncDisabled(env);
  let masterFeedSyncRan = false;
  if (masterFeedAutoSyncDisabled) {
    console.log('ℹ️ [Startup Sync]: Skipped automatic Master Exam Notifications Feed Sync (DISABLE_MASTER_FEED_AUTO_SYNC=true).');
  } else {
    // Auto-sync official exam notifications on startup (preserving locked/edited records)
    await syncMasterFeed();
    masterFeedSyncRan = true;
    console.log(`📢 ✅ Master Exam Notifications Feed Synced to MongoDB Atlas!`);
  }

  const startupJobRecoveryDisabled = isStartupJobRecoveryDisabled(env);
  let startupJobRecoveryRan = false;
  let recoveryResult = { recoveredCount: 0, failedCount: 0, recoveredJobIds: [], skipped: false };
  if (startupJobRecoveryDisabled) {
    recoveryResult.skipped = true;
    console.log('ℹ️ [Recovery]: Skipped automatic startup stale ingestion job recovery (DISABLE_STARTUP_JOB_RECOVERY=true).');
  } else {
    // Recover any stale durable ingestion jobs interrupted by process crash/restart
    recoveryResult = await recoverJobs(ingestionJobModel);
    startupJobRecoveryRan = true;
    if (recoveryResult.recoveredCount > 0 || recoveryResult.failedCount > 0) {
      console.log(`🔄 [Recovery]: Recovered ${recoveryResult.recoveredCount} stale ingestion job(s) to pending, marked ${recoveryResult.failedCount} exhausted.`);
    }
  }

  return {
    masterFeedSyncRan,
    masterFeedAutoSyncDisabled,
    startupJobRecoveryRan,
    startupJobRecoveryDisabled,
    recoveryResult
  };
};

const registerMasterFeedAutoSyncInterval = ({
  syncMasterFeed = syncAllVerifiedNotificationsFeed,
  getConnectionReadyState = () => mongoose.connection.readyState,
  setIntervalFn = setInterval,
  intervalMs = 30 * 60 * 1000,
  env = process.env
} = {}) => {
  if (isMasterFeedAutoSyncDisabled(env)) {
    console.log('ℹ️ [Auto-Sync]: Skipped registering 30-minute Master Exam Notifications Feed Sync interval (DISABLE_MASTER_FEED_AUTO_SYNC=true).');
    return null;
  }

  return setIntervalFn(async () => {
    try {
      if (isMasterFeedAutoSyncDisabled(env)) {
        return;
      }
      if (getConnectionReadyState() === 1) {
        await syncMasterFeed();
        console.log(`⏰ [Auto-Sync] Exam notifications auto-refreshed from official registry at ${new Date().toLocaleTimeString()}`);
      }
    } catch (e) {
      console.warn(`⚠️ [Auto-Sync Warning]:`, e.message);
    }
  }, intervalMs);
};

let isServerShuttingDown = false;
let activeConnectRetryTimer = null;

const connectWithRetry = async () => {
  if (isServerShuttingDown) return;
  try {
    // 1. Mandatory Pre-Connection Database & Environment Isolation Validation
    validateDatabaseEnvironmentIsolation({
      uri: MONGODB_URI,
      env: process.env,
      exitOnError: true
    });

    const autoIndexEnabled = resolveMongooseAutoIndex(process.env);

    await mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 15000,
      socketTimeoutMS: 45000,
      autoIndex: autoIndexEnabled
    });

    if (isServerShuttingDown) return;

    const actualConnectedDb = mongoose.connection.db?.databaseName || mongoose.connection.name;
    const resolvedAppEnv = resolveAppEnvironment(process.env);

    // 2. Mandatory Post-Connection Runtime Verification of Actual Connected Database
    validateActualConnectedDatabase({
      connectedDbName: actualConnectedDb,
      appEnv: resolvedAppEnv,
      exitOnError: true
    });

    console.log(`🌐 ✅ Connected Successfully to MongoDB Atlas Cloud Database!`);
    console.log(`📡 Database Target: ${maskMongoUri(MONGODB_URI)}`);
    console.log(`🔒 [Database Isolation Verified]: Target Database = ${actualConnectedDb}`);
    console.log(`📑 [MongoDB AutoIndex Policy]: autoIndex=${autoIndexEnabled} (env=${resolvedAppEnv})`);

    await runStartupPostConnectHooks();
  } catch (err) {
    if (isServerShuttingDown) return;
    console.warn(`⚠️ MongoDB Atlas Cloud Connection Warning: ${err.message}`);
    console.warn(`🔄 Retrying MongoDB Atlas connection in 3 seconds...`);
    activeConnectRetryTimer = setTimeout(() => {
      activeConnectRetryTimer = null;
      connectWithRetry();
    }, 3000);
  }
};

const createDurableSchedulerTick = (deps = {}) => {
  const {
    NotificationModel = Notification,
    IngestionJobModel = IngestionJob,
    IngestionLockModel = IngestionLock,
    IngestionSourceHealthModel = IngestionSourceHealth,
    IngestionRunLogModel = IngestionRunLog,
    getMongooseConnection = () => mongoose.connection,
    ingestionRunner = runAllIngestionJobs,
    recoverJobs = recoverStaleIngestionJobs,
    isShuttingDown = () => false,
    env = process.env,
    defaultMaxSources = 3
  } = deps;

  return async (triggerType = 'in_process_interval', tickOptions = {}) => {
    if (typeof isShuttingDown === 'function' && isShuttingDown()) {
      return { ran: false, reason: 'SERVER_SHUTTING_DOWN' };
    }
    if (!isInProcessSchedulerEnabled(env) && tickOptions?.forceRun !== true) {
      return { ran: false, reason: 'SCHEDULER_DISABLED' };
    }
    const conn = typeof getMongooseConnection === 'function' ? getMongooseConnection() : getMongooseConnection;
    if (!conn || conn.readyState !== 1) {
      return { ran: false, reason: 'DB_NOT_CONNECTED' };
    }
    try {
      const isDryRunTick = tickOptions?.dryRun === true || String(tickOptions?.dryRun ?? '').trim().toLowerCase() === 'true';

      // Recover any stale running jobs whose leases expired before evaluating queue state (skipped in dryRun)
      if (!isDryRunTick) {
        await recoverJobs(IngestionJobModel, { maxAttempts: 3 }).catch(() => ({ recoveredCount: 0 }));
      }

      // Prevent duplicate execution if an active running job or live distributed lock lease exists
      const activeRunningJob = await IngestionJobModel.findOne({ status: 'running' }).lean();
      if (activeRunningJob) {
        return {
          ran: false,
          reason: 'JOB_ALREADY_RUNNING',
          activeJobId: activeRunningJob.jobId || null
        };
      }
      if (IngestionLockModel) {
        const activeLock = await IngestionLockModel.findOne({
          ownerRunId: { $nin: [null, ''] },
          leaseExpiresAt: { $gt: new Date() }
        }).lean();
        if (activeLock) {
          return {
            ran: false,
            reason: 'LOCK_HELD',
            ownerRunId: activeLock.ownerRunId
          };
        }
      }

      const [pendingCount, retryPendingCount] = await Promise.all([
        IngestionJobModel.countDocuments({ status: 'pending' }),
        IngestionJobModel.countDocuments({ status: 'retry_pending' })
      ]);
      const pendingRecoveries = pendingCount + retryPendingCount;
      const latestRun = IngestionRunLogModel
        ? await IngestionRunLogModel.findOne({}, { completedAt: 1 }).sort({ completedAt: -1 }).lean()
        : null;
      const intervalHours = resolveSchedulerIntervalHours(env);
      const pollIntervalMs = intervalHours * 60 * 60 * 1000;
      const isStale = !latestRun?.completedAt || (Date.now() - new Date(latestRun.completedAt).getTime()) >= pollIntervalMs;

      if (pendingRecoveries === 0 && !isStale) {
        return {
          ran: false,
          reason: 'EMPTY_QUEUE_NOT_STALE',
          pendingCount: 0,
          retryPendingCount: 0,
          pendingRecoveries: 0,
          isStale: false,
          intervalHours
        }; // Skip unnecessary catch-up if queue is empty and recent run completed cleanly within interval
      }

      const parsedBatch = parseInt(String(tickOptions.maxSources || env.INGESTION_SCHEDULER_MAX_SOURCES || defaultMaxSources), 10);
      const batchLimit = Number.isFinite(parsedBatch) && parsedBatch > 0 ? Math.min(parsedBatch, 10) : 3;
      const maxBatches = Number.isFinite(Number(tickOptions.maxBatches)) && Number(tickOptions.maxBatches) > 0
        ? Math.min(Math.floor(Number(tickOptions.maxBatches)), 25)
        : 20;
      const includeDistricts = tickOptions.includeDistricts !== undefined
        ? Boolean(tickOptions.includeDistricts)
        : String(env.ENABLE_DISTRICT_38_INGESTION || '').trim().toLowerCase() === 'true';

      // STRICT NO-AUTO-PUBLISH POLICY: Scheduler NEVER allows auto-publishing
      const safeSchedulerEnv = {
        ...env,
        AUTO_PUBLISH_ENABLED: 'false',
        AUTO_PUBLISH_RESULTS: 'false'
      };

      console.log(`🤖 [Scheduler]: Running durable ingestion cycle (interval=${intervalHours}h, pending=${pendingCount}, retry_pending=${retryPendingCount}, stale=${isStale}, batch=${batchLimit}, includeDistricts=${includeDistricts}, dryRun=${isDryRunTick})...`);

      let summary = null;
      let batchesExecuted = 0;
      let nextOffset = 0;
      let stoppedForShutdown = false;
      while (batchesExecuted < maxBatches) {
        if (typeof isShuttingDown === 'function' && isShuttingDown()) {
          stoppedForShutdown = true;
          break;
        }
        batchesExecuted += 1;
        summary = await ingestionRunner(NotificationModel, {
          triggerType: pendingRecoveries > 0 && batchesExecuted === 1 ? 'startup_recovery' : triggerType,
          dryRun: isDryRunTick,
          includeDistricts,
          sourceOffset: isDryRunTick ? nextOffset : undefined,
          maxSources: batchLimit,
          env: safeSchedulerEnv,
          models: {
            IngestionJob: IngestionJobModel,
            IngestionLock: IngestionLockModel,
            IngestionSourceHealth: IngestionSourceHealthModel,
            IngestionRunLog: IngestionRunLogModel,
            mongooseConnection: conn
          }
        });
        if (!summary?.hasMoreSources) break;
        if (isDryRunTick) {
          if (typeof summary.nextOffset !== 'number' || summary.nextOffset <= nextOffset) break;
          nextOffset = summary.nextOffset;
        }
      }

      console.log(`🤖 [Scheduler]: Cycle finished in ${batchesExecuted} batch(es): ${summary?.newRecordsInserted || 0} new inserted, ${summary?.duplicatesSkipped || 0} duplicates skipped.`);
      return {
        ran: batchesExecuted > 0,
        ...(stoppedForShutdown ? { stoppedForShutdown: true } : {}),
        intervalHours,
        batchesExecuted,
        includeDistricts,
        pendingCount,
        retryPendingCount,
        pendingRecoveries,
        isStale,
        maxSources: batchLimit,
        summary
      };
    } catch (err) {
      if (err.code !== 'CONCURRENT_INGESTION_LOCKED') {
        console.warn(`⚠️ [Scheduler Warning]: Ingestion run failed:`, err.message);
      }
      return {
        ran: false,
        reason: err.code === 'CONCURRENT_INGESTION_LOCKED' ? 'CONCURRENT_INGESTION_LOCKED' : 'SCHEDULER_ERROR',
        error: err.message
      };
    }
  };
};

/**
 * L-227-1: Graceful shutdown controller for SIGTERM / SIGINT.
 * Stops all scheduled timers, blocks new scheduler ticks/batches, and closes HTTP & DB
 * resources safely WITHOUT force-releasing active distributed locks or weakening fencing.
 */
const createGracefulShutdownController = ({
  server = null,
  timers = new Set(),
  setShuttingDown = () => {},
  clearTimeoutFn = clearTimeout,
  clearIntervalFn = clearInterval,
  closeMongoose = async () => {
    if (mongoose.connection && mongoose.connection.readyState !== 0) {
      await mongoose.connection.close(false);
    }
  },
  onExit = null,
  forceExitTimeoutMs = 10000,
  logger = console
} = {}) => {
  let shutdownPromise = null;

  const registerTimer = (handle, kind = 'timeout') => {
    if (!handle) return handle;
    timers.add({ handle, kind });
    return handle;
  };

  const clearAllTimers = () => {
    let clearedCount = 0;
    for (const entry of Array.from(timers)) {
      try {
        if (entry && typeof entry === 'object' && 'handle' in entry) {
          if (entry.kind === 'interval') clearIntervalFn(entry.handle);
          else clearTimeoutFn(entry.handle);
        } else {
          clearTimeoutFn(entry);
          clearIntervalFn(entry);
        }
        clearedCount += 1;
      } catch {
        // ignore timer cleanup errors
      }
      timers.delete(entry);
    }
    return clearedCount;
  };

  const shutdown = (signal = 'SIGTERM') => {
    if (shutdownPromise) return shutdownPromise;
    setShuttingDown(true);

    shutdownPromise = (async () => {
      logger?.log?.(`🛑 [Shutdown]: Received ${signal}. Stopping scheduler timers and closing server gracefully...`);
      const timersCleared = clearAllTimers();

      // L-229-2: Keep forceTimer ref'd so timeout fallback always executes even if server/DB close hangs without other handles.
      // Normal clean shutdown explicitly clears forceTimer below so healthy exits never linger.
      let forceTimer = null;
      const timeoutPromise = forceExitTimeoutMs > 0
        ? new Promise((resolve) => {
            forceTimer = setTimeout(() => resolve({ timedOut: true }), forceExitTimeoutMs);
          })
        : null;

      const closeResources = async () => {
        let serverClosed = false;
        let dbClosed = false;

        if (server && typeof server.close === 'function') {
          await new Promise((resolve) => {
            try {
              server.close(() => {
                serverClosed = true;
                resolve();
              });
            } catch {
              resolve();
            }
          });
        }

        if (typeof closeMongoose === 'function') {
          try {
            await closeMongoose();
            dbClosed = true;
          } catch (err) {
            logger?.warn?.(`⚠️ [Shutdown Warning]: Error closing MongoDB connection:`, err?.message || err);
          }
        }

        return { timedOut: false, serverClosed, dbClosed };
      };

      const closeResult = timeoutPromise
        ? await Promise.race([closeResources(), timeoutPromise])
        : await closeResources();

      if (forceTimer) {
        clearTimeout(forceTimer);
      }

      const result = {
        signal,
        shuttingDown: true,
        timersCleared,
        serverClosed: Boolean(closeResult?.serverClosed),
        dbClosed: Boolean(closeResult?.dbClosed),
        timedOut: Boolean(closeResult?.timedOut),
        distributedLockBypassed: false
      };

      if (typeof onExit === 'function') {
        onExit(result.timedOut ? 1 : 0, result);
      }
      return result;
    })();

    return shutdownPromise;
  };

  return {
    registerTimer,
    clearAllTimers,
    shutdown,
    isShuttingDown: () => Boolean(shutdownPromise)
  };
};

const runDurableSchedulerTick = createDurableSchedulerTick({
  isShuttingDown: () => isServerShuttingDown
});

const startServer = async () => {
  isServerShuttingDown = false;
  const activeTimers = new Set();
  const trackTimer = (handle, kind = 'timeout') => {
    if (!handle) return handle;
    activeTimers.add({ handle, kind });
    return handle;
  };

  connectWithRetry();

  // Automated background periodic sync (Every 30 minutes, protecting manual/corrigendum docs; disabled when DISABLE_MASTER_FEED_AUTO_SYNC=true)
  const masterSyncInterval = registerMasterFeedAutoSyncInterval();
  if (masterSyncInterval) {
    trackTimer(masterSyncInterval, 'interval');
  }

  // Staleness-aware Scheduler + Crash Recovery Resume (FAIL-CLOSED OPT-IN: requires ENABLE_IN_PROCESS_SCHEDULER=true)
  if (isInProcessSchedulerEnabled(process.env)) {
    const schedulerPollMs = resolveSchedulerIntervalHours(process.env) * 60 * 60 * 1000;
    const schedulerStartupTimer = setTimeout(() => {
      if (isServerShuttingDown) return;
      runDurableSchedulerTick('startup_recovery');
      const schedulerInterval = setInterval(() => {
        if (isServerShuttingDown) return;
        runDurableSchedulerTick('in_process_interval');
      }, schedulerPollMs);
      trackTimer(schedulerInterval, 'interval');
    }, 2 * 60 * 1000);
    trackTimer(schedulerStartupTimer, 'timeout');
  }

  // 10-Day Expired Exam Cleanup Scheduler (02:00 AM Asia/Kolkata, Singleton Locked, Dry-Run by Default, Opt-In)
  if (isInProcessSchedulerEnabled(process.env)) {
    const schedulerGate = isCleanupSchedulerAllowedInEnvironment({
      env: process.env,
      activeDbName: mongoose.connection.name || extractMongoDatabaseName(MONGODB_URI)
    });

    if (!schedulerGate.allowed) {
      console.log(`ℹ️ [Cleanup Scheduler]: Skipped starting in-process cleanup interval: ${schedulerGate.reason} (Target DB: ${schedulerGate.dbName || 'unknown'})`);
    } else {
      const cleanupStartupTimer = setTimeout(() => {
        if (isServerShuttingDown) return;
        runExpiredExamCleanupSchedulerTick({
          NotificationModel: Notification,
          CleanupScheduleModel: CleanupScheduleState
        }).catch((err) => {
          console.warn('⚠️ [Cleanup Scheduler Warning]:', err.message);
        });

        // Periodic evaluation every 15 minutes to trigger precisely when 02:00 AM IST is reached
        const cleanupInterval = setInterval(() => {
          if (isServerShuttingDown) return;
          runExpiredExamCleanupSchedulerTick({
            NotificationModel: Notification,
            CleanupScheduleModel: CleanupScheduleState
          }).catch((err) => {
            console.warn('⚠️ [Cleanup Scheduler Warning]:', err.message);
          });
        }, 15 * 60 * 1000);
        trackTimer(cleanupInterval, 'interval');
      }, 60 * 1000);
      trackTimer(cleanupStartupTimer, 'timeout');
    }
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 AkEsevai MongoDB Express Backend API Server running on port ${PORT} (0.0.0.0)`);
    console.log(`🌐 API Base Endpoint: http://localhost:${PORT}/api`);
  }).on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`ℹ️ Port ${PORT} is already running an active server instance.`);
    } else {
      console.error('Server error:', err);
    }
  });

  // L-227-1: Register graceful SIGTERM & SIGINT handlers to halt scheduler timers and drain server safely
  const shutdownController = createGracefulShutdownController({
    server,
    timers: activeTimers,
    setShuttingDown: (val) => {
      isServerShuttingDown = Boolean(val);
      if (isServerShuttingDown && activeConnectRetryTimer) {
        clearTimeout(activeConnectRetryTimer);
        activeConnectRetryTimer = null;
      }
    },
    onExit: (code) => process.exit(code)
  });

  process.on('SIGTERM', () => {
    shutdownController.shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdownController.shutdown('SIGINT');
  });

  return { server, shutdownController };
};

const isMainModule =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule && process.env.DISABLE_AUTO_START !== 'true') {
  startServer();
}

export {
  app,
  notificationSchema,
  tokenSchema,
  otpSchema,
  matchesAllowedCorsOrigin,
  extractSafeShortGitCommit,
  buildHealthStatusPayload,
  createVaultRouteHandlers,
  createOtpRouteHandlers,
  createApplicationRouteHandlers,
  createTokenRequestHandler,
  createPaymentWebhookHandler,
  createLiveQueueSettingsHandlers,
  resolveStrictPaymentPolicy,
  isTestOtpAllowed,
  timingSafeEqualHex,
  hashOtp,
  hashVerifiedOtpToken,
  normalizeOtpPurpose,
  signTrackingToken,
  verifyTrackingToken,
  createDurableSchedulerTick,
  createGracefulShutdownController,
  runDurableSchedulerTick,
  isInProcessSchedulerEnabled,
  isMasterFeedAutoSyncDisabled,
  isStartupJobRecoveryDisabled,
  resolveMongooseAutoIndex,
  runStartupPostConnectHooks,
  registerMasterFeedAutoSyncInterval,
  inspectCustomerToken,
  verifyCustomerToken,
  signCustomerToken,
  isAdminAuthorized,
  resolveAuthContext,
  resolveAuthContextAsync,
  encryptDocumentPayload,
  decryptDocumentPayload,
  inspectDocumentThreats,
  sanitizeCustomerDocMetadata,
  mergeCustomerDocumentsOnSave,
  isCanonicalDocumentId,
  isSafeHttpsUrl,
  isSafeUrl,
  isSafeAdImageUrl,
  revokeCustomerToken,
  recordCustomerPasswordRotation,
  clearRevokedCustomerSessionState,
  activeAdminTokensSet
};
