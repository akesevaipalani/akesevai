// src/utils/paymentSafety.js
// Option A Server-Authoritative Payment Safety Policy:
// Online payment, UPI QR generation, UPI/GPay deep links, and customer UTR submission are
// explicitly disabled across ALL environments (Production, Staging, Development, Test, Unknown)
// until a genuine, verified payment gateway is integrated and separately approved.

export const ONLINE_PAYMENT_ENABLED = false;
export const ONLINE_PAYMENT_POLICY = 'disabled_pending_verified_gateway';

export const STAGING_PAYMENT_WARNING_EN = 'STAGING / TEST ENVIRONMENT — DO NOT MAKE ANY PAYMENT.';
export const STAGING_PAYMENT_WARNING_TA = 'சோதனை தளம் (STAGING / TEST ENVIRONMENT) — எவ்வித கட்டணமும் செலுத்த வேண்டாம்.';
export const STAGING_PAYMENT_SUBTEXT_TA =
  'இந்த சோதனை தளத்தில் ஆன்லைன் UPI கட்டணம், QR குறியீடு மற்றும் கட்டண இணைப்புகள் பாதுகாப்பிற்காக முடக்கப்பட்டுள்ளன.';
export const STAGING_PAYMENT_SUBTEXT_EN =
  'Online UPI payments, payment QR codes, and payment deep links are disabled in this staging/test environment.';

export const PAYMENT_DISABLED_NOTICE_TA =
  'ஆன்லைன் கட்டண சேவை தற்போது கிடைக்கவில்லை. சரிபார்க்கப்பட்ட கட்டண நுழைவாயில் இணைக்கப்படும் வரை ஆன்லைன் UPI கட்டணம் முடக்கப்பட்டுள்ளது.';
export const PAYMENT_DISABLED_NOTICE_EN =
  'Online payment is currently unavailable. Online UPI payments remain disabled until a verified payment gateway is integrated.';

export const SENSITIVE_PUBLIC_PAYMENT_FIELDS = Object.freeze([
  'upiId',
  'upiPhone',
  'merchantPhone',
  'gpayNumber',
  'merchantUpi',
  'paymentPhone'
]);

const PRODUCTION_HOSTNAMES = new Set(['www.akesevai.com', 'akesevai.com']);
const UPI_VPA_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z0-9]{2,64}$/;

export function isValidUpiVpa(value) {
  if (typeof value !== 'string') return false;
  return UPI_VPA_REGEX.test(value.trim());
}

/**
 * Resolves payment UI safety state under Option A.
 * Always fails closed across every environment regardless of frontend env vars or localStorage tampering.
 */
export function resolvePaymentEnvironmentState(overrides = {}) {
  const hasImportMetaEnv = typeof import.meta !== 'undefined' && Boolean(import.meta.env);
  const runtimeWindow = typeof window !== 'undefined' ? window : undefined;

  const hostname = String(
    overrides.hostname !== undefined
      ? (overrides.hostname ?? '')
      : (runtimeWindow?.location?.hostname ?? '')
  ).trim().toLowerCase();

  const vercelEnv = String(
    overrides.vercelEnv !== undefined
      ? (overrides.vercelEnv ?? '')
      : (hasImportMetaEnv ? (import.meta.env.VITE_VERCEL_ENV ?? '') : '')
  ).trim().toLowerCase();

  const viteAppEnv = String(
    overrides.appEnv !== undefined
      ? (overrides.appEnv ?? '')
      : (hasImportMetaEnv ? (import.meta.env.VITE_APP_ENV ?? '') : '')
  ).trim().toLowerCase();

  const apiBaseUrl = String(
    overrides.apiBaseUrl !== undefined
      ? (overrides.apiBaseUrl ?? '')
      : (hasImportMetaEnv ? (import.meta.env.VITE_API_URL ?? '') : '')
  ).trim().toLowerCase();

  const liveQueue = overrides.liveQueueSettings && typeof overrides.liveQueueSettings === 'object'
    ? overrides.liveQueueSettings
    : null;

  const serverAppEnv = String(liveQueue?.appEnv || '').trim().toLowerCase();
  const isStagingByServer = Boolean(liveQueue?.isStaging === true || serverAppEnv === 'staging');
  const isStagingByHost = Boolean(
    hostname &&
    (hostname.includes('staging') || hostname.endsWith('.vercel.app') || hostname.includes('preview'))
  );
  const isStagingByApi = Boolean(apiBaseUrl && apiBaseUrl.includes('staging'));
  const isStagingByEnv = Boolean(viteAppEnv === 'staging' || vercelEnv === 'preview');

  const isStaging = Boolean(isStagingByServer || isStagingByHost || isStagingByApi || isStagingByEnv);
  const isProductionHost = Boolean(hostname && PRODUCTION_HOSTNAMES.has(hostname));
  const isNonProduction = Boolean(
    isStaging ||
    (hostname && !isProductionHost) ||
    (serverAppEnv && serverAppEnv !== 'production')
  );

  // Option A Policy: Online payment, QR generation, and UPI deep links are unconditionally disabled
  // in BOTH Production and Staging until a genuine, verified payment gateway is integrated.
  // Never trusts localStorage, frontend env flags, or unverified server payload overrides.
  return {
    isStaging,
    isNonProduction,
    paymentEnabled: false,
    onlinePaymentAvailable: false,
    qrGenerationEnabled: false,
    upiDeepLinkEnabled: false,
    activeUpiId: '',
    paymentPolicy: ONLINE_PAYMENT_POLICY,
    warningBannerEn: isStaging ? STAGING_PAYMENT_WARNING_EN : PAYMENT_DISABLED_NOTICE_EN,
    warningBannerTa: isStaging ? STAGING_PAYMENT_WARNING_TA : PAYMENT_DISABLED_NOTICE_TA,
    reason: isStaging ? 'STAGING_PAYMENTS_DISABLED' : 'ONLINE_PAYMENT_DISABLED'
  };
}

/**
 * Strips sensitive merchant UPI and phone details from live-queue API payloads.
 * Applies Option A consistently across Production, Staging, Development, Test, and unknown environments.
 * Never deletes or mutates stored database records; omits payment credentials from responses.
 */
export function sanitizePublicLiveQueueSettings(settings = {}, { appEnv = 'unknown' } = {}) {
  const safe = settings && typeof settings === 'object' ? { ...settings } : {};
  const normalizedEnv = String(appEnv || 'unknown').trim().toLowerCase() || 'unknown';
  const isStaging = normalizedEnv === 'staging';

  for (const field of SENSITIVE_PUBLIC_PAYMENT_FIELDS) {
    delete safe[field];
  }

  safe.appEnv = normalizedEnv;
  safe.isStaging = isStaging;
  safe.paymentEnabled = false;
  safe.onlinePaymentAvailable = false;
  safe.paymentPolicy = ONLINE_PAYMENT_POLICY;
  safe.paymentMode = isStaging ? 'disabled_staging' : ONLINE_PAYMENT_POLICY;
  safe.sandboxVerified = false;
  safe.paymentUnavailableMessage = `${PAYMENT_DISABLED_NOTICE_TA} (${PAYMENT_DISABLED_NOTICE_EN})`;
  if (isStaging) {
    safe.stagingWarning = STAGING_PAYMENT_WARNING_EN;
  }

  return safe;
}

/**
 * Prevents unauthenticated phone-number typing from firing protected GET /api/tokens/by-phone/:phone requests.
 * Preserves authorized admin lookup and matching authenticated customer lookup.
 */
export function canLookupTokensByPhone({ phone, authHeaders = {} } = {}) {
  const digits = String(phone || '').replace(/\D/g, '');
  const cleanPhone = digits.length >= 10 ? digits.slice(-10) : digits;
  if (cleanPhone.length !== 10) return false;

  const headers = authHeaders && typeof authHeaders === 'object' ? authHeaders : {};
  const adminToken = typeof headers['x-admin-token'] === 'string' ? headers['x-admin-token'].trim() : '';
  if (adminToken.length > 0) {
    return true;
  }

  const custToken = typeof headers['x-customer-token'] === 'string' ? headers['x-customer-token'].trim() : '';
  if (custToken.startsWith('ctok_')) {
    const parts = custToken.split('_');
    if (parts.length === 4 && /^\d{10}$/.test(parts[1]) && parts[1] === cleanPhone) {
      return true;
    }
  }

  return false;
}
