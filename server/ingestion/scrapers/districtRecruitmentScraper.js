// server/ingestion/scrapers/districtRecruitmentScraper.js
// AK E-SEVAI 2 — Tamil Nadu 38-District Government Recruitment Scraper Engine
// Supports ALL 38 Tamil Nadu districts & registered municipal corporations (cataloged in districtSourcesInventory.js).
// Strict Official Government Domain Policy, SSRF Protection, Dual HTML/PDF Support, and Zero-Guessing Rule.

import * as cheerio from 'cheerio';
import { safeFetchHtml, classifyPdfBuffer } from '../fetchHelper.js';
import { validateExplicitSourceUrl } from '../officialDomainPolicy.js';
import { isGenericListingOrDirectoryUrl, isNonRecruitmentNotice } from '../trustScoringEngine.js';
import { extractInlineDateFields } from './tnStateScraper.js';
import { TAMIL_NADU_38_DISTRICTS } from '../districtSourcesInventory.js';
import {
  parseDateDetailed,
  isKnownDescriptiveDateText,
  getKolkataToday,
  isGenericRootHomepage
} from '../../../src/utils/notificationDateHelper.js';

/**
 * Full Tamil Nadu 38-District Official Coverage Set (derived directly from TAMIL_NADU_38_DISTRICTS)
 */
export const ALL_TN_38_DISTRICT_IDS = new Set(TAMIL_NADU_38_DISTRICTS.map((d) => d.id));

/**
 * Backward-compatible alias preserved for legacy imports; all 38 districts are supported via ALL_TN_38_DISTRICT_IDS.
 */
export const PILOT_DISTRICT_IDS = new Set([
  'dindigul',
  'chennai',
  'coimbatore',
  'tiruchirappalli',
  'madurai'
]);

/**
 * Polite Jittered Request Interval: 2000ms – 3000ms
 */
export async function applyJitteredDelay(minMs = 2000, maxMs = 3000, skipDelay = false) {
  if (skipDelay) return 0;
  const jitter = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  await new Promise((resolve) => setTimeout(resolve, jitter));
  return jitter;
}

/**
 * Computes deterministic identity fingerprint for duplicate prevention
 */
export function computeIdentityFingerprint(org, post, closingDate) {
  const norm = (str) =>
    String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return `${norm(org)}|${norm(post)}|${norm(closingDate)}`;
}

/**
 * Extracts explicit positive vacancy count without guessing.
 * Rejects zero counts, calendar years (2020-2035) before "Posts", and non-vacancy prefixes
 * such as "Group 4 Posts", "Grade 2 Medical Officers", "Pay Level 10 Assistants", or "Recruitment 2026 Posts".
 */
export function extractExplicitVacancies(rawText) {
  const text = String(rawText ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';

  // 1. Keyword-before-number: "Total Vacancies: 45", "No. of Posts - 12", "Vacancies: 25"
  const kwBefore = text.match(
    /(?:total\s+(?:no\.?\s*of\s*)?(?:vacanc(?:y|ies)|posts?|பணியிடங்கள்)|no\.?\s*of\s*(?:vacanc(?:y|ies)|posts?)|vacanc(?:y|ies)|total\s+posts?)\s*[:\-–=]?\s*(?:approx\.?\s*)?(\d{1,3}(?:,\d{3})+|\d{1,6})\b/i
  );
  if (kwBefore) {
    const n = parseInt(kwBefore[1].replace(/,/g, ''), 10);
    if (Number.isInteger(n) && n >= 1 && n <= 500000) {
      return `${n} Posts`;
    }
    return '';
  }

  // 2. Number-before-keyword with prefix exclusion & bare calendar-year protection
  const numBeforeRe =
    /(?:^|[\s(\[-])(\d{1,3}(?:,\d{3})+|\d{1,6})\s*\+?\s*(posts?|vacanc(?:y|ies)|openings?|பணியிடங்கள்|medical\s+officers?|staff\s+nurses?|assistants?|engineers?)\b/gi;
  let match;
  while ((match = numBeforeRe.exec(text)) !== null) {
    const numToken = match[1];
    const keywordToken = (match[2] || '').toLowerCase();
    const numStart = match.index + match[0].indexOf(numToken);
    const prefix = text.slice(Math.max(0, numStart - 24), numStart).trimEnd().toLowerCase();

    if (
      /(?:^|[\s(\[/,\-–:])(?:rs\.?|₹|inr|pay|level|grade|scale|advt\.?|notif(?:ication)?|no\.?|group|category|stage|tier|phase|class|part|paper|batch|division|recruitment|exam|examination)[\s\-–:.]*$/i.test(prefix)
    ) {
      continue;
    }

    // Reject bare 4-digit calendar years (2020-2035) immediately before "Post/Posts"
    const isBareYearBeforePosts =
      /^(?:202\d|203[0-5])$/.test(numToken) &&
      !match[0].includes('+') &&
      /^posts?$/i.test(keywordToken) &&
      !/(?:^|[\s(\[/,\-–:])(?:total|approx\.?|about)[\s\-–:.]*$/i.test(prefix);
    if (isBareYearBeforePosts) {
      continue;
    }

    const n = parseInt(numToken.replace(/,/g, ''), 10);
    if (Number.isInteger(n) && n >= 1 && n <= 500000) {
      return `${n} Posts`;
    }
  }

  return '';
}

/**
 * Extracts explicit qualification without guessing
 */
function extractExplicitQualification(text) {
  if (!text) return '';
  const match = String(text).match(
    /\b(MBBS|MD|B\.?Sc\.? Nursing|GNM|Diploma|B\.?E\.?|B\.?Tech|10th Pass|12th Pass|SSLC|HSC|Any Degree|Graduation|ITI|Post Graduate|B\.?Ed)\b/i
  );
  return match ? match[0] : '';
}

function normalizeUrlForCompare(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  return rawUrl.trim().split('#')[0].replace(/\/+$/, '').toLowerCase();
}

function isPdfUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return /\.pdf$/i.test(parsed.pathname || '');
  } catch {
    return /\.pdf(?:$|\?|#)/i.test(rawUrl);
  }
}

/**
 * Resolves absolute URL safely against base URL with district eCourts awareness
 * and strict scheme, control-character, protocol-relative, and explicit domain-policy validation.
 */
export function resolveDistrictUrlSafe(href, baseUrl, sourceKey = '', linkKind = 'notice', options = {}) {
  if (typeof href !== 'string') return '';
  const trimmed = href.trim();
  if (!trimmed || trimmed === '#' || trimmed.startsWith('#')) {
    return '';
  }
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return '';
  }
  if (trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '';
  }
  if (/^(javascript|vbscript|data|file|mailto|tel|blob|ftp):/i.test(trimmed)) {
    return '';
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:/i.test(trimmed)) {
    return '';
  }

  let parsed;
  try {
    const base = new URL(baseUrl);
    const isAbsoluteHttp = /^https?:\/\//i.test(trimmed);
    if (!isAbsoluteHttp && base.hostname === 'districts.ecourts.gov.in') {
      const parts = base.pathname.split('/').filter(Boolean);
      const distSlug = parts[0]; // e.g. 'madurai'
      if (distSlug && !trimmed.startsWith(`/${distSlug}/`)) {
        parsed = new URL(`/${distSlug}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`, base.origin);
      } else {
        parsed = new URL(trimmed, baseUrl);
      }
    } else {
      parsed = new URL(trimmed, baseUrl);
    }
  } catch {
    return '';
  }

  const allowHttpForLocalMock = Boolean(options.allowHttpForLocalMock);
  if (parsed.protocol !== 'https:' && !(allowHttpForLocalMock && parsed.protocol === 'http:')) {
    return '';
  }
  if (!parsed.hostname) {
    return '';
  }

  const resolved = parsed.toString();
  if (sourceKey) {
    const check = validateExplicitSourceUrl(resolved, sourceKey, linkKind, {
      allowHttpForLocalMock
    });
    if (!check.valid) {
      return '';
    }
  }

  return resolved;
}

/**
 * Validates that a candidate Apply URL for a district notice is genuinely notification-specific,
 * non-PDF, non-generic, and authorized for the district sourceKey.
 */
export function isValidDistrictApplyUrl(absUrl, sourceConfig = {}, options = {}) {
  if (!absUrl || typeof absUrl !== 'string') return false;
  if (isPdfUrl(absUrl)) return false;
  if (isGenericRootHomepage(absUrl) || isGenericListingOrDirectoryUrl(absUrl)) return false;

  const normAbs = normalizeUrlForCompare(absUrl);
  const normRecruit = normalizeUrlForCompare(sourceConfig?.recruitmentUrl || '');
  const normPortal = normalizeUrlForCompare(sourceConfig?.officialWebsiteUrl || '');
  if ((normRecruit && normAbs === normRecruit) || (normPortal && normAbs === normPortal)) {
    return false;
  }

  const sourceKey = sourceConfig?.sourceKey || sourceConfig?.key || '';
  if (sourceKey) {
    const check = validateExplicitSourceUrl(absUrl, sourceKey, 'apply', {
      allowHttpForLocalMock: Boolean(options.allowHttpForLocalMock)
    });
    if (!check.valid) return false;
  }

  return true;
}

function looksLikeDistrictApplyAnchor(text, titleAttr, absUrl) {
  const combinedLabel = `${text || ''} ${titleAttr || ''}`.toLowerCase();
  if (
    /\b(apply\s*online|apply\s*now|online\s*application|online\s*registration|apply\s*here|click\s*(?:here\s*)?to\s*apply|register\s*online|submit\s*application)\b/i.test(combinedLabel)
  ) {
    return true;
  }
  try {
    const parsed = new URL(absUrl);
    return /\/(apply|apply[-_]?online|apply[-_]?now|online[-_]?application|online[-_]?registration|registration)\b/i.test(
      (parsed.pathname || '').toLowerCase()
    );
  } catch {
    return false;
  }
}

function extractDistrictApplyLink($, $container, baseUrl, sourceConfig, options = {}) {
  let applyLink = '';
  const sourceKey = sourceConfig?.sourceKey || sourceConfig?.key || '';
  $container.find('a').each((_, a) => {
    if (applyLink) return;
    const href = $(a).attr('href') || '';
    const text = $(a).text().replace(/\s+/g, ' ').trim();
    const titleAttr = `${$(a).attr('title') || ''} ${$(a).attr('aria-label') || ''}`.trim();
    const abs = resolveDistrictUrlSafe(href, baseUrl, sourceKey, 'apply', options);
    if (!abs) return;
    if (looksLikeDistrictApplyAnchor(text, titleAttr, abs) && isValidDistrictApplyUrl(abs, sourceConfig, options)) {
      applyLink = abs;
    }
  });
  return applyLink;
}

/**
 * Classifies date and detects expiration against reference today
 */
function analyzeClosingDate(rawDateStr, todayIso = getKolkataToday().isoDate) {
  if (!rawDateStr) {
    return { valid: false, parsedIso: '', isExpired: false, reason: 'MISSING_DATE' };
  }
  const parsed = parseDateDetailed(rawDateStr);
  if (!parsed || parsed.kind === 'empty' || parsed.kind === 'unrecognized' || parsed.kind === 'invalid_calendar') {
    return { valid: false, parsedIso: '', isExpired: false, reason: 'INVALID_CALENDAR_DATE' };
  }
  const iso = parsed.components?.isoDate || parsed.isoDate || '';
  const isExpired = Boolean(iso && iso < todayIso);
  return { valid: true, parsedIso: iso, isExpired, reason: 'VALID_DATE' };
}

function validateDistrictDatePair(rawStart, rawEnd, todayIso = getKolkataToday().isoDate) {
  const startStr = String(rawStart || '').trim();
  const endStr = String(rawEnd || '').trim();
  const startAnalysis = startStr ? analyzeClosingDate(startStr, todayIso) : { valid: true, parsedIso: '', isExpired: false, reason: 'EMPTY' };
  const closingAnalysis = analyzeClosingDate(endStr, todayIso);

  const openingInvalid = Boolean(startStr && !startAnalysis.valid && !isKnownDescriptiveDateText(startStr));
  const closingInvalid = Boolean(endStr && !closingAnalysis.valid && !isKnownDescriptiveDateText(endStr));
  const reversedRange = Boolean(
    startAnalysis.valid &&
    closingAnalysis.valid &&
    startAnalysis.parsedIso &&
    closingAnalysis.parsedIso &&
    closingAnalysis.parsedIso < startAnalysis.parsedIso
  );

  return {
    openingDate: openingInvalid ? '' : startStr,
    closingDate: (closingInvalid || reversedRange) ? '' : endStr,
    closingAnalysis: reversedRange
      ? { valid: false, parsedIso: '', isExpired: false, reason: 'CLOSING_BEFORE_OPENING_DATE' }
      : closingAnalysis,
    openingInvalid,
    closingInvalid,
    reversedRange
  };
}

/**
 * Parses Standard NIC S3WaaS Recruitment Tables
 * Covers Collectorate, DHS, DRDA, DCPU, ATMA notices
 */
/**
 * Conservatively classify notices from the shared district NIC S3WaaS aggregator.
 * Unknown / ambiguous titles stay under the District Collector Office.
 */
export function classifyDistrictAggregatorNotice(text = '') {
  const value = String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (/\b(?:district health society|health society|nhm|medical officer|staff nurse|lab technician|laboratory technician|pharmacist|radiographer|health inspector|auxiliary nurse|anm|nursing officer|hospital attendant)\b/i.test(value)) {
    return { departmentId: 'district_health_society', department: 'District Health Society (DHS / NHM)', category: 'medical' };
  }
  if (/\b(?:district rural development|rural development|drda|panchayat union|block development officer|bdo|road overseer|junior draughting officer|draughtsman|panchayat secretary)\b/i.test(value)) {
    return { departmentId: 'rural_development_panchayat_raj', department: 'District Rural Development Agency (DRDA)', category: 'other' };
  }
  return { departmentId: 'district_collectorate', department: 'District Collector Office', category: 'other' };
}

/**
 * Extract job-specific PDF notices surfaced in the district portal's homepage
 * Latest News feed. These notices may not be listed in the Recruitment category.
 * Missing application dates are deliberately retained as pending_review only.
 */
export function extractDistrictLatestNewsPdfNotifications(html, sourceConfig, options = {}) {
  const items = [];
  const $ = cheerio.load(html);
  const baseUrl = sourceConfig.officialWebsiteUrl || sourceConfig.recruitmentUrl;
  const sourceKey = sourceConfig.sourceKey || sourceConfig.key || '';
  const seen = new Set();
  const todayIso = options.todayIso || getKolkataToday().isoDate;
  const employmentTitlePattern = /\b(?:recruitment|vacanc(?:y|ies)|post\s+of|posts\s+of|position\s+of|technical\s+assistant|office\s+assistant|intern|naturalist|staff\s+nurse|medical\s+officer|data\s+entry\s+operator|support\s+person|case\s+worker|project\s+assistant|field\s+assistant|accountant|driver|typist|stenographer|watchman|attender|worker)\b/i;

  $('a[href]').each((_, anchor) => {
    const rawTitle = $(anchor).text().replace(/\s+/g, ' ').trim();
    if (!rawTitle || !employmentTitlePattern.test(rawTitle)) return;
    const href = $(anchor).attr('href') || '';
    const pdfUrl = resolveDistrictUrlSafe(href, baseUrl, sourceKey, 'notice', options);
    if (!pdfUrl || !isPdfUrl(pdfUrl) || seen.has(pdfUrl)) return;
    seen.add(pdfUrl);

    const departmentClassification = classifyDistrictAggregatorNotice(rawTitle);
    const vacancies = extractExplicitVacancies(rawTitle);
    const qualification = extractExplicitQualification(rawTitle);
    const identityFingerprint = computeIdentityFingerprint(
      sourceConfig.organization,
      rawTitle,
      ''
    );

    items.push({
      sourceKey,
      category: departmentClassification.category,
      department: departmentClassification.department,
      departmentId: departmentClassification.departmentId,
      district: sourceConfig.districtId,
      districtIds: [sourceConfig.districtId],
      organization: sourceConfig.organization,
      service: rawTitle,
      postName: rawTitle,
      qualification: qualification || 'Refer Official Notification',
      posts: vacancies || 'Not Specified',
      vacancies: vacancies || 'Not Specified',
      ageLimit: 'Refer Official Notification',
      applicationFee: 'Refer Official Notification',
      openingDate: '',
      closingDate: '',
      examDate: 'To Be Announced',
      detailsLink: pdfUrl,
      pdfUrl,
      applyLink: '',
      sourceUrl: baseUrl,
      isExpired: false,
      ingestionStatus: 'pending_review',
      quarantineReason: null,
      trustScore: 80,
      identityFingerprint,
      sourceEvidence: {
        sourceKey,
        officialDomain: sourceConfig.officialDomainPattern,
        sourceUrl: baseUrl,
        pdfUrl,
        rawTitleExcerpt: rawTitle.substring(0, 150),
        rawClosingDate: '',
        evidenceClassification: 'OFFICIAL_HOMEPAGE_PDF_DATE_REVIEW_REQUIRED',
        fetchedAt: new Date().toISOString()
      }
    });
  });

  return {
    items,
    note: items.length > 0 ? 'SUCCESS_LATEST_NEWS_PDF_EXTRACT' : 'NO_JOB_PDF_NOTICES_IN_LATEST_NEWS'
  };
}

export function extractS3waasTableNotifications(html, sourceConfig, options = {}) {
  const items = [];
  const $ = cheerio.load(html);
  const baseUrl = sourceConfig.recruitmentUrl;

  const rows = $('table tbody tr, table.views-table tr, .table tr');
  if (rows.length === 0) {
    // Check if dynamic JavaScript container or empty table is present
    const hasDynamicContainer = $('.view-empty, .ajax-view, #block-system-main, .region-content').length > 0;
    return {
      items: [],
      note: hasDynamicContainer ? 'JAVASCRIPT_RENDERED_OR_EMPTY_TABLE' : 'NO_TABLE_FOUND'
    };
  }

  rows.each((i, row) => {
    const $row = $(row);
    const cells = $row.find('td');
    if (cells.length < 3) return; // Skip headers or invalid rows

    // Title / Post name cell: avoid selecting numeric Sl.No column when .views-field-title is absent
    const explicitTitleCell = $row.find('td.views-field-title').first();
    let titleCell = explicitTitleCell;
    let hasLeadingSerialCol = false;
    if (titleCell.length === 0) {
      const firstCellText = $(cells[0]).text().replace(/\s+/g, ' ').trim();
      if (/^\d{1,4}\.?$/.test(firstCellText) && cells.length >= 4) {
        hasLeadingSerialCol = true;
        titleCell = $(cells[1]);
      } else {
        titleCell = $(cells[0]);
      }
    }
    const rawTitle = titleCell.text().replace(/\s+/g, ' ').trim();
    if (!rawTitle || /^(?:sl\.?\s*no\.?|s\.?\s*no\.?|post\s*name|recruitment(?:\s*(?:title|details|notice))?|name\s*of\s*the\s*post|title|\d{1,4}\.?)$/i.test(rawTitle)) return;
    if (isNonRecruitmentNotice(rawTitle)) return;

    // Dates
    const explicitStart = $row.find('td.views-field-field-start-date').first().text().trim();
    const explicitEnd = $row.find('td.views-field-field-end-date').first().text().trim();
    let startCell = explicitStart;
    let endCell = explicitEnd;
    if (!startCell && !endCell) {
      if (hasLeadingSerialCol && cells.length >= 5) {
        const c2 = $(cells[2]).text().trim();
        const c3 = $(cells[3]).text().trim();
        const c4 = $(cells[4]).text().trim();
        if (parseDateDetailed(c2).valid) {
          startCell = c2;
          endCell = c3;
        } else {
          startCell = c3;
          endCell = c4;
        }
      } else {
        startCell = $(cells[2]).text().trim();
        endCell = cells.length >= 4 ? $(cells[3]).text().trim() : '';
      }
    }

    // PDF link (strictly validated against unsafe schemes & explicit district domain policy)
    let pdfUrl = '';
    const sourceKey = sourceConfig?.sourceKey || sourceConfig?.key || '';
    $row.find('a').each((_, a) => {
      const href = $(a).attr('href') || '';
      const text = $(a).text().trim().toLowerCase();
      if (href.toLowerCase().endsWith('.pdf') || text.includes('download') || text.includes('view') || text.includes('pdf')) {
        const abs = resolveDistrictUrlSafe(href, baseUrl, sourceKey, 'notice', options);
        if (abs && !pdfUrl) pdfUrl = abs;
      }
    });
    const applyLink = extractDistrictApplyLink($, $row, baseUrl, sourceConfig, options);

    const todayIso = options.todayIso || getKolkataToday().isoDate;
    const dateCheck = validateDistrictDatePair(startCell, endCell, todayIso);
    const closingAnalysis = dateCheck.closingAnalysis;
    const departmentClassification = classifyDistrictAggregatorNotice(rawTitle + ' ' + $row.text());
    const vacancies = extractExplicitVacancies(rawTitle);
    const qualification = extractExplicitQualification(rawTitle);
    const identityFingerprint = computeIdentityFingerprint(sourceConfig.organization, rawTitle, closingAnalysis.parsedIso || dateCheck.closingDate);

    // Quarantine determination
    let ingestionStatus = 'pending_review';
    let quarantineReason = null;

    if (!pdfUrl) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'MISSING_OFFICIAL_SOURCE_EVIDENCE';
    } else if (dateCheck.reversedRange) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'CLOSING_BEFORE_OPENING_DATE';
    } else if (dateCheck.closingInvalid) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'INVALID_CLOSING_DATE';
    } else if (dateCheck.openingInvalid) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'INVALID_OPENING_DATE';
    }

    items.push({
      sourceKey: sourceConfig.sourceKey,
      category: departmentClassification.category,
      department: departmentClassification.department,
      departmentId: departmentClassification.departmentId,
      district: sourceConfig.districtId,
      districtIds: [sourceConfig.districtId],
      organization: sourceConfig.organization,
      service: rawTitle,
      postName: rawTitle,
      qualification: qualification || 'Refer Official Notification',
      posts: vacancies || 'Not Specified',
      vacancies: vacancies || 'Not Specified',
      ageLimit: 'Refer Official Notification',
      applicationFee: 'Refer Official Notification',
      openingDate: dateCheck.openingDate,
      closingDate: dateCheck.closingDate,
      examDate: 'To Be Announced',
      detailsLink: pdfUrl || '',
      pdfUrl: pdfUrl || '',
      applyLink,
      sourceUrl: baseUrl,
      isExpired: closingAnalysis.isExpired,
      ingestionStatus, // STRICT: NEVER auto-publish
      quarantineReason,
      trustScore: pdfUrl ? 85 : 40,
      identityFingerprint,
      sourceEvidence: {
        sourceKey: sourceConfig.sourceKey,
        officialDomain: sourceConfig.officialDomainPattern,
        sourceUrl: baseUrl,
        pdfUrl: pdfUrl || null,
        rawTitleExcerpt: rawTitle.substring(0, 150),
        rawClosingDate: endCell,
        fetchedAt: new Date().toISOString()
      }
    });
  });

  return { items, note: items.length > 0 ? 'SUCCESS_TABLE_EXTRACT' : 'NO_NOTIFICATIONS_EXTRACTED' };
}

/**
 * Parses eCourts Project Recruitment Tables
 * Covers District Courts
 */
export function extractEcourtTableNotifications(html, sourceConfig, options = {}) {
  const items = [];
  const $ = cheerio.load(html);
  const baseUrl = sourceConfig.recruitmentUrl;

  const rows = $('table tbody tr, table tr');
  rows.each((i, row) => {
    const $row = $(row);
    const cells = $row.find('td');
    if (cells.length < 3) return;

    const titleCell = $(cells[0]).text().replace(/\s+/g, ' ').trim();
    const descriptionCell = $(cells[1]).text().replace(/\s+/g, ' ').trim();
    const rawTitle = titleCell || descriptionCell;
    if (!rawTitle || /^(?:sl\.?\s*no\.?|s\.?\s*no\.?|post\s*name|recruitment(?:\s*(?:title|details|notice))?|name\s*of\s*the\s*post|description|\d{1,4}\.?)$/i.test(rawTitle)) return;
    if (isNonRecruitmentNotice(rawTitle)) return;

    const startCell = $(cells[2]).text().trim();
    const endCell = cells.length >= 4 ? $(cells[3]).text().trim() : '';

    let pdfUrl = '';
    const sourceKey = sourceConfig?.sourceKey || sourceConfig?.key || '';
    $row.find('a').each((_, a) => {
      const href = $(a).attr('href') || '';
      if (href.toLowerCase().endsWith('.pdf') || $(a).text().toLowerCase().includes('pdf')) {
        const abs = resolveDistrictUrlSafe(href, baseUrl, sourceKey, 'notice', options);
        if (abs && !pdfUrl) pdfUrl = abs;
      }
    });
    const applyLink = extractDistrictApplyLink($, $row, baseUrl, sourceConfig, options);

    const todayIso = options.todayIso || getKolkataToday().isoDate;
    const dateCheck = validateDistrictDatePair(startCell, endCell, todayIso);
    const closingAnalysis = dateCheck.closingAnalysis;
    const vacancies = extractExplicitVacancies(rawTitle);
    const qualification = extractExplicitQualification(rawTitle);
    const identityFingerprint = computeIdentityFingerprint(sourceConfig.organization, rawTitle, closingAnalysis.parsedIso || dateCheck.closingDate);

    let ingestionStatus = 'pending_review';
    let quarantineReason = null;

    if (!pdfUrl) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'MISSING_OFFICIAL_SOURCE_EVIDENCE';
    } else if (dateCheck.reversedRange) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'CLOSING_BEFORE_OPENING_DATE';
    } else if (dateCheck.closingInvalid) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'INVALID_CLOSING_DATE';
    } else if (dateCheck.openingInvalid) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'INVALID_OPENING_DATE';
    }

    items.push({
      sourceKey: sourceConfig.sourceKey,
      category: 'other',
      department: sourceConfig.departmentNameEn,
      district: sourceConfig.districtId,
      districtIds: [sourceConfig.districtId],
      organization: sourceConfig.organization,
      service: rawTitle,
      postName: rawTitle,
      qualification: qualification || 'Refer Official Notification',
      posts: vacancies || 'Not Specified',
      vacancies: vacancies || 'Not Specified',
      ageLimit: 'Refer Official Notification',
      applicationFee: 'Refer Official Notification',
      openingDate: dateCheck.openingDate,
      closingDate: dateCheck.closingDate,
      examDate: 'To Be Announced',
      detailsLink: pdfUrl || '',
      pdfUrl: pdfUrl || '',
      applyLink,
      sourceUrl: baseUrl,
      isExpired: closingAnalysis.isExpired,
      ingestionStatus,
      quarantineReason,
      trustScore: pdfUrl ? 85 : 40,
      identityFingerprint,
      sourceEvidence: {
        sourceKey: sourceConfig.sourceKey,
        officialDomain: sourceConfig.officialDomainPattern,
        sourceUrl: baseUrl,
        pdfUrl: pdfUrl || null,
        rawTitleExcerpt: rawTitle.substring(0, 150),
        rawClosingDate: endCell,
        fetchedAt: new Date().toISOString()
      }
    });
  });

  return { items, note: items.length > 0 ? 'SUCCESS_ECOURTS_EXTRACT' : 'NO_NOTIFICATIONS_EXTRACTED' };
}

/**
 * Parses Municipal Corporation Portals (GCC, CCMC, Madurai, Trichy, Dindigul)
 */
export function extractMunicipalCorpNotifications(html, sourceConfig, options = {}) {
  const items = [];
  const $ = cheerio.load(html);
  const baseUrl = sourceConfig.recruitmentUrl;

  // Try table or card structures
  const cards = $('.recruitment-card, .views-row, .notice-item, table tbody tr, .card');
  if (cards.length === 0) {
    return { items: [], note: 'JAVASCRIPT_RENDERED_OR_EMPTY_TABLE' };
  }

  cards.each((i, el) => {
    const $el = $(el);
    const titleEl = $el.find('h3, h4, .title, .views-field-title, td:nth-child(2)').first();
    const rawTitle = (titleEl.text() || $el.find('a').first().text()).replace(/\s+/g, ' ').trim();
    if (!rawTitle || /^(?:sl\.?\s*no\.?|s\.?\s*no\.?|post\s*name|recruitment(?:\s*(?:title|details|notice))?|name\s*of\s*the\s*post|\d{1,4}\.?)$/i.test(rawTitle)) return;
    if (isNonRecruitmentNotice(rawTitle)) return;

    let pdfUrl = '';
    const sourceKey = sourceConfig?.sourceKey || sourceConfig?.key || '';
    $el.find('a').each((_, a) => {
      const href = $(a).attr('href') || '';
      if (href.toLowerCase().endsWith('.pdf') || $(a).text().toLowerCase().includes('pdf') || $(a).text().toLowerCase().includes('download')) {
        const abs = resolveDistrictUrlSafe(href, baseUrl, sourceKey, 'notice', options);
        if (abs && !pdfUrl) pdfUrl = abs;
      }
    });
    const applyLink = extractDistrictApplyLink($, $el, baseUrl, sourceConfig, options);

    const cardText = $el.text().replace(/\s+/g, ' ').trim();
    const inlineDates = extractInlineDateFields(cardText);
    const dateMatch = cardText.match(/(\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4})/g);

    let startCell = inlineDates.openingDate || '';
    let endCell = inlineDates.closingDate || '';
    let publishedCell = inlineDates.sourcePublishedAt || '';

    if (!startCell && !endCell && dateMatch) {
      if (dateMatch.length >= 2) {
        startCell = dateMatch[0];
        endCell = dateMatch[1];
      } else if (dateMatch.length === 1) {
        if (/\b(last\s+date|closing|closes?\s+on|deadline|apply\s+before|submit\s+before)\b/i.test(cardText)) {
          endCell = dateMatch[0];
        } else if (/\b(published|dated|issued|notification\s+date)\b/i.test(cardText)) {
          publishedCell = dateMatch[0];
        } else {
          // Do not fabricate openingDate = closingDate from a single unlabeled date
          endCell = dateMatch[0];
        }
      }
    }

    const todayIso = options.todayIso || getKolkataToday().isoDate;
    const dateCheck = validateDistrictDatePair(startCell, endCell, todayIso);
    const closingAnalysis = dateCheck.closingAnalysis;
    const vacancies = extractExplicitVacancies(rawTitle + ' ' + cardText);
    const qualification = extractExplicitQualification(rawTitle + ' ' + cardText);
    const identityFingerprint = computeIdentityFingerprint(sourceConfig.organization, rawTitle, closingAnalysis.parsedIso || dateCheck.closingDate);

    let ingestionStatus = 'pending_review';
    let quarantineReason = null;

    if (!pdfUrl) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'MISSING_OFFICIAL_SOURCE_EVIDENCE';
    } else if (dateCheck.reversedRange) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'CLOSING_BEFORE_OPENING_DATE';
    } else if (dateCheck.closingInvalid || inlineDates.invalidDateFields.includes('closingDate')) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'INVALID_CLOSING_DATE';
    } else if (dateCheck.openingInvalid || inlineDates.invalidDateFields.includes('openingDate')) {
      ingestionStatus = 'quarantined';
      quarantineReason = 'INVALID_OPENING_DATE';
    }

    items.push({
      sourceKey: sourceConfig.sourceKey,
      category: 'other',
      department: sourceConfig.departmentNameEn,
      district: sourceConfig.districtId,
      districtIds: [sourceConfig.districtId],
      organization: sourceConfig.organization,
      service: rawTitle,
      postName: rawTitle,
      qualification: qualification || 'Refer Official Notification',
      posts: vacancies || 'Not Specified',
      vacancies: vacancies || 'Not Specified',
      ageLimit: 'Refer Official Notification',
      applicationFee: 'Refer Official Notification',
      notificationDate: publishedCell,
      sourcePublishedAt: publishedCell,
      openingDate: dateCheck.openingDate,
      closingDate: dateCheck.closingDate,
      examDate: inlineDates.examDate || 'To Be Announced',
      detailsLink: pdfUrl || '',
      pdfUrl: pdfUrl || '',
      applyLink,
      sourceUrl: baseUrl,
      isExpired: closingAnalysis.isExpired,
      ingestionStatus,
      quarantineReason,
      trustScore: pdfUrl ? 85 : 40,
      identityFingerprint,
      sourceEvidence: {
        sourceKey: sourceConfig.sourceKey,
        officialDomain: sourceConfig.officialDomainPattern,
        sourceUrl: baseUrl,
        pdfUrl: pdfUrl || null,
        rawTitleExcerpt: rawTitle.substring(0, 150),
        rawClosingDate: endCell,
        fetchedAt: new Date().toISOString()
      }
    });
  });

  return { items, note: items.length > 0 ? 'SUCCESS_CORP_EXTRACT' : 'NO_NOTIFICATIONS_EXTRACTED' };
}

/**
 * Validates PDF Content-Type and Magic Bytes (%PDF-1.x)
 */
export function verifyPdfDocument(buffer, contentType = '') {
  return classifyPdfBuffer(buffer, {
    httpStatus: 200,
    contentType,
    truncated: false,
    receivedBytes: buffer ? buffer.length : 0
  });
}

/**
 * Master Pilot District Scraper Entry Point
 * Strictly enforces pilot boundaries, SSRF validation, polite delays, and retry logic.
 */
export async function scrapePilotDistrictSource(sourceConfig, options = {}) {
  const sourceKey = sourceConfig.sourceKey || sourceConfig.key;
  const recruitmentUrl = sourceConfig.recruitmentUrl || sourceConfig.url;
  const districtId = sourceConfig.districtId;
  const departmentId = String(sourceConfig.departmentId || '').trim();
  const recruitmentPath = String(recruitmentUrl || '').replace(/\/+$/, '').toLowerCase();
  const isSharedDistrictAggregator = /\/notice_category\/recruitment$/.test(recruitmentPath);
  if (isSharedDistrictAggregator && departmentId !== 'district_collectorate') {
    return {
      success: false,
      source: sourceKey,
      status: 409,
      failureCode: 'SHARED_AGGREGATOR_REQUIRES_SINGLE_SOURCE',
      error: 'SHARED_AGGREGATOR_REQUIRES_SINGLE_SOURCE: classify DHS / DRDA notices from the single Collectorate aggregator until independent official recruitment pages are validated',
      items: [],
      health: { sourceKey, districtId, departmentId, status: 'shared_aggregator_blocked', itemsExtracted: 0, timestamp: new Date().toISOString() }
    };
  }

  // 1. Validate districtId against the official 38-district Tamil Nadu registry (no artificial 15-district pilot cap)
  if (!districtId || !ALL_TN_38_DISTRICT_IDS.has(districtId)) {
    return {
      success: false,
      source: sourceKey,
      status: 400,
      failureCode: 'UNKNOWN_DISTRICT_ID',
      error: `UNKNOWN_TN_DISTRICT_ID: District '${districtId || ''}' is not in the official 38 Tamil Nadu districts registry`,
      items: [],
      health: {
        sourceKey,
        districtId,
        departmentId: sourceConfig.departmentId,
        status: 'invalid_district_config',
        itemsExtracted: 0,
        timestamp: new Date().toISOString()
      }
    };
  }

  // 2. Enforce the agreed five-district pilot boundary before any outbound request.
  if (!PILOT_DISTRICT_IDS.has(districtId)) {
    return {
      success: false,
      source: sourceKey,
      status: 403,
      failureCode: 'OUTSIDE_PILOT_SCOPE',
      error: `OUTSIDE_PILOT_SCOPE: District '${districtId}' is registered but not enabled for the five-district pilot`,
      items: [],
      health: {
        sourceKey,
        districtId,
        departmentId: sourceConfig.departmentId,
        status: 'outside_pilot_scope',
        itemsExtracted: 0,
        timestamp: new Date().toISOString()
      }
    };
  }

  // 3. Pre-flight outbound domain & URL validation
  const preCheck = validateExplicitSourceUrl(recruitmentUrl, sourceKey, 'notice', {
    allowHttpForLocalMock: Boolean(options.allowHttpForLocalMock)
  });

  if (!preCheck.valid) {
    return {
      success: false,
      source: sourceKey,
      status: 400,
      failureCode: preCheck.reason || 'SECURITY_BLOCKED_URL',
      error: `SECURITY_BLOCKED_URL: ${preCheck.reason}`,
      items: [],
      health: {
        sourceKey,
        districtId,
        departmentId: sourceConfig.departmentId,
        status: 'quarantined_domain_policy',
        itemsExtracted: 0,
        timestamp: new Date().toISOString()
      }
    };
  }

  // 4. Polite Rate Limiting & Jitter
  await applyJitteredDelay(2000, 3000, Boolean(options.skipDelay || options.skipRateLimit));

  // 5. Safe Fetch with controlled retry & exponential backoff
  const maxRetries = typeof options.maxRetries === 'number' ? options.maxRetries : 1;
  const fetchRes = await safeFetchHtml(recruitmentUrl, {
    sourceKey,
    timeoutMs: options.timeoutMs || 15000,
    maxRetries,
    retryDelayMs: typeof options.retryDelayMs === 'number' ? options.retryDelayMs : 1500,
    allowHttpForLocalMock: Boolean(options.allowHttpForLocalMock),
    dnsLookup: options.dnsLookup,
    skipRateLimit: Boolean(options.skipRateLimit)
  });

  if (!fetchRes.ok) {
    return {
      success: false,
      source: sourceKey,
      status: fetchRes.status,
      failureCode: fetchRes.failureCode,
      error: fetchRes.error,
      items: [],
      health: {
        sourceKey,
        districtId,
        departmentId: sourceConfig.departmentId,
        status: 'failed',
        error: fetchRes.error,
        itemsExtracted: 0,
        timestamp: new Date().toISOString()
      }
    };
  }

  // 6. Structure Dispatcher
  let extractionResult;
  if (sourceConfig.sourceType === 'ecourts_recruitment_table') {
    extractionResult = extractEcourtTableNotifications(fetchRes.html, sourceConfig, options);
  } else if (sourceConfig.sourceType === 'municipal_corp_portal') {
    extractionResult = extractMunicipalCorpNotifications(fetchRes.html, sourceConfig, options);
  } else {
    extractionResult = extractS3waasTableNotifications(fetchRes.html, sourceConfig, options);
  }

  // Some NIC district portals publish recruitment PDFs in the homepage Latest
  // News feed rather than the Recruitment category. Enable only per verified source.
  if (
    sourceConfig.scanLatestNews === true &&
    sourceConfig.departmentId === 'district_collectorate' &&
    sourceConfig.sourceType === 'html_s3waas_table'
  ) {
    const homepageUrl = sourceConfig.officialWebsiteUrl;
    const homepageCheck = validateExplicitSourceUrl(homepageUrl, sourceKey, 'notice', {
      allowHttpForLocalMock: Boolean(options.allowHttpForLocalMock)
    });
    if (homepageCheck.valid) {
      await applyJitteredDelay(2000, 3000, Boolean(options.skipDelay || options.skipRateLimit));
      const homepageRes = await safeFetchHtml(homepageUrl, {
        sourceKey,
        timeoutMs: options.timeoutMs || 15000,
        maxRetries,
        retryDelayMs: typeof options.retryDelayMs === 'number' ? options.retryDelayMs : 1500,
        allowHttpForLocalMock: Boolean(options.allowHttpForLocalMock),
        dnsLookup: options.dnsLookup,
        skipRateLimit: Boolean(options.skipRateLimit)
      });
      if (homepageRes.ok) {
        const latestNews = extractDistrictLatestNewsPdfNotifications(homepageRes.html, sourceConfig, options);
        const existingPdfs = new Set(extractionResult.items.map(item => item.pdfUrl).filter(Boolean));
        const additionalItems = latestNews.items.filter(item => !existingPdfs.has(item.pdfUrl));
        extractionResult = {
          ...extractionResult,
          items: [...extractionResult.items, ...additionalItems],
          note: additionalItems.length
            ? 'SUCCESS_RECRUITMENT_AND_LATEST_NEWS_EXTRACT'
            : extractionResult.note
        };
      }
    }
  }

  return {
    success: true,
    source: sourceKey,
    note: extractionResult.note,
    items: extractionResult.items,
    health: {
      sourceKey,
      districtId,
      departmentId: sourceConfig.departmentId,
      status: extractionResult.items.length > 0 ? 'success' : 'empty_or_dynamic_js',
      itemsExtracted: extractionResult.items.length,
      timestamp: new Date().toISOString()
    }
  };
}

export const scrapeDistrictRecruitmentSource = scrapePilotDistrictSource;
