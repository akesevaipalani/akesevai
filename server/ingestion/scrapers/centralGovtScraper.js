// server/ingestion/scrapers/centralGovtScraper.js
import * as cheerio from 'cheerio';
import { safeFetchHtml } from '../fetchHelper.js';
import { EXPLICIT_SOURCE_DOMAIN_MAP, validateExplicitSourceUrl } from '../officialDomainPolicy.js';
import { findRegisteredSourceByKey } from '../sourcesConfig.js';
import { toKolkataIsoDate } from '../../../src/utils/notificationDateHelper.js';
import { isNonRecruitmentNotice } from '../trustScoringEngine.js';

function withSourceKey(sourceConfig, options = {}, fallbackKey = '') {
  const canonicalFallback = String(fallbackKey || '').trim();
  const configKey = String(sourceConfig?.key || '').trim();
  const callerKey = String(options?.sourceKey || '').trim();
  const isRegistered = (key) => Boolean(key && (Object.prototype.hasOwnProperty.call(EXPLICIT_SOURCE_DOMAIN_MAP, key) || (key.startsWith('state_psc_') && findRegisteredSourceByKey(key))));

  let resolvedKey = '';
  if (isRegistered(canonicalFallback)) {
    resolvedKey = canonicalFallback;
  } else if (isRegistered(configKey)) {
    resolvedKey = configKey;
  } else {
    resolvedKey = configKey || canonicalFallback || callerKey || '__INVALID_SOURCE_KEY__';
  }

  return {
    ...options,
    sourceKey: resolvedKey
  };
}

export function resolveUrlSafe(href, baseUrl) {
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
  if (/^(javascript|vbscript|data|file|mailto|tel|blob):/i.test(trimmed)) {
    return '';
  }
  let parsed;
  try {
    parsed = new URL(trimmed, baseUrl);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return '';
  }
  if (!parsed.hostname) {
    return '';
  }
  return parsed.toString();
}

const CENTRAL_RECRUITMENT_KEYWORDS = /\b(recruitment|career|careers|vacanc(?:y|ies)|advertisement|notification|scientist|engineer|technical officer|apprentice|fellowship|project staff)\b/i;
const CENTRAL_EXCLUDE_KEYWORDS = /\b(result|shortlist|selected candidates|admit card|answer key|corrigendum|cancellation|tender|procurement)\b/i;

export function parseCentralRecruitmentLinks(html, sourceConfig = {}) {
  const sourceKey = String(sourceConfig.key || '');
  const isStatePsc = sourceKey.startsWith('state_psc_') && Boolean(findRegisteredSourceByKey(sourceKey));
  if (!isStatePsc && !['isro_careers', 'drdo_careers', 'bhel_psu', 'ncs_govt_jobs', 'nabard_careers', 'gic_careers', 'canara_bank_careers', 'union_bank_careers', 'indian_bank_careers', 'central_bank_careers', 'bank_of_india_careers', 'iob_careers', 'exim_bank_careers', 'indian_army', 'indian_navy', 'indian_airforce', 'ctet_cbse', 'kvs_delhi', 'lic_careers', 'niacl_careers', 'bel_psu', 'indian_coast_guard', 'capf_crpf', 'csir_careers', 'icar_asrb', 'aiims_exams', 'central_univ_cutn', 'tnrd_recruitment'].includes(sourceKey)) return [];
  const baseUrl = sourceConfig.url || '';
  const sourceMeta = {
    isro_careers: ['Indian Space Research Organisation (ISRO)', 'central_scientific'],
    drdo_careers: ['Defence Research and Development Organisation (DRDO)', 'central_defence_research'],
    bhel_psu: ['Bharat Heavy Electricals Limited (BHEL)', 'psu'],
    ncs_govt_jobs: ['National Career Service Government Jobs Directory', 'central_employment_portal'],
    nabard_careers: ['National Bank for Agriculture and Rural Development (NABARD)', 'banking'],
    gic_careers: ['General Insurance Corporation of India (GIC Re)', 'insurance'],
    canara_bank_careers: ['Canara Bank', 'banking'],
    union_bank_careers: ['Union Bank of India', 'banking'],
    indian_bank_careers: ['Indian Bank', 'banking'],
    central_bank_careers: ['Central Bank of India', 'banking'],
    bank_of_india_careers: ['Bank of India', 'banking'],
    iob_careers: ['Indian Overseas Bank', 'banking'],
    exim_bank_careers: ['Export-Import Bank of India', 'banking'],
    indian_army: ['Indian Army', 'central_defence'],
    indian_navy: ['Indian Navy', 'central_defence'],
    indian_airforce: ['Indian Air Force', 'central_defence'],
    ctet_cbse: ['Central Teacher Eligibility Test (CTET)', 'education'],
    kvs_delhi: ['Kendriya Vidyalaya Sangathan (KVS)', 'education'],
    lic_careers: ['Life Insurance Corporation of India (LIC)', 'insurance'],
    niacl_careers: ['The New India Assurance Company Limited (NIACL)', 'insurance'],
    bel_psu: ['Bharat Electronics Limited (BEL)', 'psu'],
    indian_coast_guard: ['Indian Coast Guard', 'central_defence'],
    capf_crpf: ['Central Reserve Police Force (CRPF)', 'central_defence'],
    csir_careers: ['Council of Scientific and Industrial Research (CSIR)', 'central_scientific'],
    icar_asrb: ['Agricultural Scientists Recruitment Board (ASRB)', 'central_scientific'],
    aiims_exams: ['All India Institute of Medical Sciences (AIIMS)', 'medical'],
    central_univ_cutn: ['Central University of Tamil Nadu', 'education'],
    tnrd_recruitment: ['Tamil Nadu Rural Development and Panchayat Raj Department (TNRD)', 'rural_development_panchayat_raj']
  }[sourceKey];
  const registeredPsc = isStatePsc ? findRegisteredSourceByKey(sourceKey) : null;
  const resolvedMeta = sourceMeta || (registeredPsc ? [registeredPsc.name, 'state_psc'] : null);
  if (!baseUrl || !resolvedMeta) return [];
  const [organization, category] = resolvedMeta;
  const $ = cheerio.load(String(html || ''));
  const seen = new Set();
  const items = [];
  $('a[href]').each((_, node) => {
    const title = $(node).text().replace(/\s+/g, ' ').trim();
    if (!title || title.length < 8 || !CENTRAL_RECRUITMENT_KEYWORDS.test(title) || CENTRAL_EXCLUDE_KEYWORDS.test(title)) return;
    const resolved = resolveUrlSafe($(node).attr('href'), baseUrl);
    if (!resolved) return;
    const validation = validateExplicitSourceUrl(resolved, sourceKey, 'notice');
    if (!validation.valid) return;
    const key = title.toLowerCase() + '|' + resolved;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      sourceKey, category, organization, service: title, postName: title,
      notificationNo: '', openingDate: '', closingDate: '', examDate: 'To Be Announced',
      qualification: 'Refer Official Notification', ageLimit: 'Refer Official Notification',
      applicationFee: 'Refer Official Notification', vacancies: 'Not Specified',
      detailsLink: resolved, applyLink: '', extractionLevel: 'LINK_ONLY', requiresManualReview: true, ingestionStatus: 'pending_review', source: 'Official Recruitment Website', sourceUrl: baseUrl
    });
  });
  return items.slice(0, 30);
}

export async function scrapeCentralRecruitmentLinks(sourceConfig, options = {}) {
  const sourceKey = sourceConfig.key;
  if (!(sourceKey.startsWith('state_psc_') && findRegisteredSourceByKey(sourceKey)) && !['isro_careers', 'drdo_careers', 'bhel_psu', 'ncs_govt_jobs', 'nabard_careers', 'gic_careers', 'canara_bank_careers', 'union_bank_careers', 'indian_bank_careers', 'central_bank_careers', 'bank_of_india_careers', 'iob_careers', 'exim_bank_careers', 'indian_army', 'indian_navy', 'indian_airforce', 'ctet_cbse', 'kvs_delhi', 'lic_careers', 'niacl_careers', 'bel_psu', 'indian_coast_guard', 'capf_crpf', 'csir_careers', 'icar_asrb', 'aiims_exams', 'central_univ_cutn', 'tnrd_recruitment'].includes(sourceKey)) return { success: false, source: sourceKey, items: [], error: 'Unsupported central recruitment source' };
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url, withSourceKey(sourceConfig, options, sourceKey));
  if (!res.ok) return { success: false, source: sourceKey, status: res.status, failureCode: res.failureCode, error: res.error, items: [] };
  return { success: true, source: sourceKey, items: parseCentralRecruitmentLinks(res.html, { ...sourceConfig, url }) };
}

/** Parse the current ICMR recruitment portal table into normalized notices. */
export function parseIcmrRecruitmentHtml(html, sourceConfig = {}) {
  const $ = cheerio.load(String(html || ''));
  const items = [];
  const seen = new Set();
  $('table').each((_, table) => {
    const headerCells = $(table).find('tr').first().find('th,td');
    const headers = headerCells.map((__, cell) => $(cell).text().replace(/\s+/g, ' ').trim().toLowerCase()).get();
    const findCol = (patterns, fallback) => {
      const index = headers.findIndex((header) => patterns.some((pattern) => header.includes(pattern)));
      return index >= 0 ? index : fallback;
    };
    const titleIndex = findCol(['post name', 'vacancy', 'name of post'], 1);
    const deadlineIndex = findCol(['last date', 'closing date'], 4);
    const noticeIndex = findCol(['notice', 'advertisement', 'document'], 5);
    const applyIndex = findCol(['action', 'apply'], 6);
    $(table).find('tr').slice(1).each((__, row) => {
      const cells = $(row).find('td');
      if (cells.length <= Math.max(titleIndex, deadlineIndex)) return;
      const title = $(cells[titleIndex]).text().replace(/\s+/g, ' ').trim();
      if (!title || title.length < 5 || isNonRecruitmentNotice(title) || /\b(result|shortlist|selected candidates|admit card|answer key|corrigendum|cancellation)\b/i.test(title) || seen.has(title.toLowerCase())) return;
      const deadlineRaw = $(cells[deadlineIndex]).text().replace(/\s+/g, ' ').trim();
      const noticeAnchor = $(cells[noticeIndex]).find('a[href]').first();
      const applyAnchor = $(cells[applyIndex]).find('a[href]').first();
      const sourceUrl = sourceConfig.url || 'https://recruitment.icmr.org.in/';
      const safeLink = (href, kind) => {
        const resolved = resolveUrlSafe(href || '', sourceUrl);
        if (!resolved) return '';
        const check = validateExplicitSourceUrl(resolved, 'icmr_recruitment', kind);
        return check.valid ? resolved : '';
      };
      const detailsLink = safeLink(noticeAnchor.attr('href'), 'notice') || sourceUrl;
      const applyLink = safeLink(applyAnchor.attr('href'), 'apply') || sourceUrl;
      seen.add(title.toLowerCase());
      items.push({
        sourceKey: 'icmr_recruitment', category: 'medical_research',
        organization: 'Indian Council of Medical Research (ICMR)',
        service: title, postName: title, notificationNo: '', openingDate: '',
        closingDate: deadlineRaw ? (toKolkataIsoDate(deadlineRaw) || deadlineRaw) : '',
        examDate: 'To Be Announced', qualification: 'Refer Official Notification',
        ageLimit: 'Refer Official Notification', applicationFee: 'Refer Official Notification',
        vacancies: 'Not Specified', detailsLink, applyLink,
        source: 'Official ICMR Recruitment Portal', sourceUrl
      });
    });
  });
  return items.slice(0, 20);
}

export async function scrapeIcmrRecruitmentNotifications(sourceConfig, options = {}) {
  const url = sourceConfig.url || 'https://recruitment.icmr.org.in/';
  const res = await safeFetchHtml(url, withSourceKey(sourceConfig, options, 'icmr_recruitment'));
  if (!res.ok) return { success: false, source: sourceConfig.key, status: res.status, failureCode: res.failureCode, error: res.error, items: [] };
  const items = parseIcmrRecruitmentHtml(res.html, { ...sourceConfig, url });
  return { success: true, source: sourceConfig.key, items };
}

/**
 * Scrapes UPSC Active Examinations & Notices
 * Supports both structured table layout and Drupal .views-row layout.
 */
export async function scrapeUpscNotifications(sourceConfig, options = {}) {
  const url = sourceConfig.url || 'https://upsc.gov.in/active-examinations';
  const res = await safeFetchHtml(url, withSourceKey(sourceConfig, options, 'upsc_active'));
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, status: res.status, failureCode: res.failureCode, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];
  const seenTitles = new Set();
  const rows = $('table tr');

  rows.each((i, row) => {
    if (i === 0) return; // Skip table header: Examination Name | Notice No | Date of Commencement | Last Date
    const cols = $(row).find('td');
    if (cols.length < 3) return;

    const titleEl = $(cols[0]);
    const a = titleEl.find('a').first();
    const rawTitle = titleEl.text().replace(/\s+/g, ' ').trim();
    if (!rawTitle || rawTitle.toLowerCase().includes('examination name') || isNonRecruitmentNotice(rawTitle)) return;

    const lower = rawTitle.toLowerCase();
    if (lower.startsWith('final result:') || lower.includes('marks of recommended candidates')) {
      return;
    }
    if (seenTitles.has(rawTitle)) return;
    seenTitles.add(rawTitle);

    const notifNo = $(cols[1]).text().replace(/\s+/g, ' ').trim().replace(/^[—\-]+$/, '');
    const examDate = $(cols[2]).text().replace(/\s+/g, ' ').trim();
    const closingDate = cols.length >= 4 ? $(cols[3]).text().replace(/\s+/g, ' ').trim().replace(/^(?:NA|—|-)$/i, '') : '';

    const href = a.attr('href') || '';
    const absLink = resolveUrlSafe(href, url || 'https://upsc.gov.in/') || url;

    items.push({
      sourceKey: 'upsc_active',
      category: 'upsc',
      organization: 'Union Public Service Commission (UPSC)',
      service: rawTitle,
      postName: rawTitle.replace(/^(Notice:|Written Result:|Interview Schedule:)\s*/i, '').trim(),
      notificationNo: notifNo || '',
      openingDate: '',
      closingDate: closingDate || '',
      examDate: examDate || 'To Be Announced',
      qualification: 'Refer Official Notification',
      ageLimit: 'Refer Official Notification',
      applicationFee: 'Refer Official Notification',
      vacancies: 'Not Specified',
      detailsLink: absLink,
      applyLink: 'https://upsconline.nic.in/',
      source: 'Official UPSC Active Examinations Portal (upsc.gov.in)',
      sourceUrl: url
    });
  });

  if (items.length === 0) {
    $('.views-row').each((_, row) => {
      const a = $(row).find('a').first();
      const rawTitle = $(row).text().replace(/\s+/g, ' ').trim();
      const href = a.attr('href') || '';
      if (!rawTitle || !href || isNonRecruitmentNotice(rawTitle)) return;

      const lower = rawTitle.toLowerCase();
      if (lower.startsWith('final result:') || lower.includes('marks of recommended candidates')) {
        return;
      }
      if (seenTitles.has(rawTitle)) return;
      seenTitles.add(rawTitle);

      const absLink = resolveUrlSafe(href, 'https://upsc.gov.in/') || url;
      items.push({
        sourceKey: 'upsc_active',
        category: 'upsc',
        organization: 'Union Public Service Commission (UPSC)',
        service: rawTitle,
        postName: rawTitle.replace(/^(Notice:|Written Result:|Interview Schedule:)\s*/i, '').trim(),
        notificationNo: '',
        openingDate: '',
        closingDate: '',
        examDate: 'To Be Announced',
        qualification: 'Refer Official Notification',
        ageLimit: 'Refer Official Notification',
        applicationFee: 'Refer Official Notification',
        vacancies: 'Not Specified',
        detailsLink: absLink,
        applyLink: 'https://upsconline.nic.in/',
        source: 'Official UPSC Active Examinations Portal (upsc.gov.in)',
        sourceUrl: url
      });
    });
  }

  return { success: true, source: sourceConfig.key, items: items.slice(0, 8) };
}

/**
 * Safely resolves and validates an SSC notice attachment path or URL.
 * Rejects unsafe schemes, control characters, backslashes, protocol-relative URLs,
 * path traversal segments, non-official hosts, and non-PDF attachments.
 *
 * @param {string} rawPath
 * @param {Object} [options={}]
 * @returns {string} Validated official SSC PDF URL, or '' if rejected
 */
export function resolveSafeSscAttachmentUrl(rawPath, options = {}) {
  if (typeof rawPath !== 'string') return '';
  const trimmed = rawPath.trim();
  if (!trimmed) return '';
  if (/[\u0000-\u001F\u007F]/.test(trimmed) || trimmed.includes('\\') || /%5c/i.test(trimmed)) {
    return '';
  }
  if (trimmed.startsWith('//') || trimmed.startsWith('#')) {
    return '';
  }
  if (/^(javascript|vbscript|data|file|mailto|tel|blob|ftp):/i.test(trimmed)) {
    return '';
  }
  // Reject arbitrary non-http(s) URI schemes (e.g. custom:, gopher:, smb:)
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:/i.test(trimmed)) {
    return '';
  }
  // Reject raw, percent-encoded, or double-encoded backslashes, control chars, traversal segments, and malformed encoding (S101-2)
  if (/(^|[\\/])\.\.([\\/]|$)/.test(trimmed) || /(?:%2e|\.)(?:%2e|\.)/i.test(trimmed)) {
    return '';
  }
  let decoded = trimmed;
  for (let pass = 0; pass < 2; pass++) {
    let nextDecoded;
    try {
      nextDecoded = decodeURIComponent(decoded);
    } catch {
      return '';
    }
    if (
      /[\u0000-\u001F\u007F]/.test(nextDecoded) ||
      nextDecoded.includes('\\') ||
      /%5c/i.test(nextDecoded) ||
      /(^|[\\/])\.\.([\\/]|$)/.test(nextDecoded) ||
      /%2e%2e/i.test(nextDecoded)
    ) {
      return '';
    }
    if (nextDecoded === decoded) break;
    decoded = nextDecoded;
  }

  let candidateUrl = '';
  if (/^https?:\/\//i.test(trimmed)) {
    candidateUrl = resolveUrlSafe(trimmed, 'https://ssc.gov.in/');
  } else if (trimmed.startsWith('/api/attachment/')) {
    candidateUrl = resolveUrlSafe(trimmed, 'https://ssc.gov.in/');
  } else {
    const relativePath = trimmed.replace(/^\/+/, '');
    if (!relativePath) return '';
    candidateUrl = resolveUrlSafe(relativePath, 'https://ssc.gov.in/api/attachment/');
  }

  if (!candidateUrl) return '';

  const policyCheck = validateExplicitSourceUrl(candidateUrl, 'ssc_notices', 'notice', {
    allowHttpForLocalMock: Boolean(options.allowHttpForLocalMock)
  });
  if (!policyCheck.valid || !policyCheck.parsedUrl) {
    return '';
  }

  // Strictly accept valid official PDF attachments only (and re-verify decoded pathname)
  const pathname = String(policyCheck.parsedUrl.pathname || '').trim();
  let decodedPathname = '';
  try {
    decodedPathname = decodeURIComponent(pathname);
  } catch {
    return '';
  }
  if (
    /[\u0000-\u001F\u007F]/.test(decodedPathname) ||
    decodedPathname.includes('\\') ||
    /(^|[\\/])\.\.([\\/]|$)/.test(decodedPathname)
  ) {
    return '';
  }
  if (!/\/[^/]+\.pdf$/i.test(pathname)) {
    return '';
  }

  return policyCheck.parsedUrl.toString();
}

/**
 * Scrapes SSC Official Notice Board (Direct REST API)
 */
export async function scrapeSscNotifications(sourceConfig, options = {}) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url, withSourceKey(sourceConfig, options, 'ssc_notices'));
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, status: res.status, failureCode: res.failureCode, error: res.error, items: [] };
  }

  const items = [];
  try {
    const payload = JSON.parse(res.html);
    const notices = payload.rows || payload.data || (Array.isArray(payload) ? payload : []);

    for (const notice of notices) {
      const headline = (notice.headline || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!headline || headline.length < 5 || isNonRecruitmentNotice(headline)) continue;

      let detailsLink = 'https://ssc.gov.in/notices';
      if (Array.isArray(notice.attachments) && notice.attachments.length > 0) {
        for (const attachment of notice.attachments) {
          const validPdfUrl = resolveSafeSscAttachmentUrl(attachment?.path, options);
          if (validPdfUrl) {
            detailsLink = validPdfUrl;
            break;
          }
        }
      }
      if (detailsLink === 'https://ssc.gov.in/notices' && notice.redirectUrl) {
        const resolvedRedirect = resolveUrlSafe(notice.redirectUrl, 'https://ssc.gov.in/');
        if (resolvedRedirect) {
          const redirectCheck = validateExplicitSourceUrl(resolvedRedirect, 'ssc_notices', 'notice', {
            allowHttpForLocalMock: Boolean(options.allowHttpForLocalMock)
          });
          if (redirectCheck.valid) {
            detailsLink = resolvedRedirect;
          }
        }
      }

      // Project UTC/offset timestamp cleanly into Asia/Kolkata calendar date
      let publishedDate = '';
      if (notice.createdAt) {
        publishedDate = toKolkataIsoDate(notice.createdAt);
      }

      const startIso = notice.startDate ? (toKolkataIsoDate(notice.startDate) || notice.startDate) : '';
      const endIso = notice.endDate ? (toKolkataIsoDate(notice.endDate) || notice.endDate) : '';

      items.push({
        sourceKey: 'ssc_notices',
        category: 'ssc',
        organization: 'Staff Selection Commission (SSC Central)',
        service: headline,
        postName: headline,
        notificationNo: notice.id !== undefined && notice.id !== null ? String(notice.id).trim() : '',
        openingDate: startIso || publishedDate || '',
        closingDate: endIso || '',
        examDate: 'To Be Announced',
        qualification: 'Refer Official Notification',
        ageLimit: 'Refer Official Notification',
        applicationFee: 'Refer Official Notification',
        vacancies: 'Not Specified',
        detailsLink,
        applyLink: 'https://ssc.gov.in/',
        source: 'Official Staff Selection Commission Portal (ssc.gov.in)',
        sourceUrl: 'https://ssc.gov.in/',
        sourcePublishedAt: publishedDate
      });

      if (items.length >= 8) break;
    }
  } catch (err) {
    return { success: false, source: sourceConfig.key, error: `JSON Parse error: ${err.message}`, items: [] };
  }

  return { success: true, source: sourceConfig.key, items };
}

/**
 * Scrapes RRB (Railway Recruitment Board Chennai / CEN Notices)
 */
export async function scrapeRrbNotifications(sourceConfig, options = {}) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url, withSourceKey(sourceConfig, options, 'rrb_chennai'));
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, status: res.status, failureCode: res.failureCode, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];
  const seenLinks = new Set();

  $('a').each((_, a) => {
    const rawText = $(a).text().trim().replace(/\s+/g, ' ');
    const href = $(a).attr('href') || '';
    if (!href || seenLinks.has(href)) return;

    // Filter for CEN Notifications, Indicative Notices, or Application announcements
    const isCenLink = href.includes('cenum=');
    const isRecruitmentCat =
      href.includes('category=Notification') ||
      href.includes('category=Indicative Notice') ||
      href.includes('category=Indicative+Notice') ||
      href.includes('category=Indicative%20Notice') ||
      href.includes('category=Application') ||
      href.includes('category=Special+Notice');

    if (isCenLink && isRecruitmentCat && rawText.length > 5 && !isNonRecruitmentNotice(rawText)) {
      seenLinks.add(href);

      // Extract CEN Number (e.g., "(09/2025)" -> "CEN 09/2025")
      const cenMatch = rawText.match(/\((\d+\/\d+)\)/);
      const cenNo = cenMatch ? `CEN ${cenMatch[1]}` : '';

      // Extract date if present (e.g. "(21-10-2026)")
      const dateMatch = rawText.match(/\((\d{2}-\d{2}-\d{4})\)/);
      const sourcePublishedAt = dateMatch ? dateMatch[1] : '';

      const absLink = resolveUrlSafe(href, 'https://rrbchennai.gov.in/');
      if (!absLink) return;

      items.push({
        sourceKey: 'rrb_chennai',
        category: 'railway',
        organization: 'Railway Recruitment Board (RRB / Indian Railways)',
        service: `Indian Railways ${cenNo ? cenNo + ' ' : ''}Recruitment Notification: ${rawText}`,
        postName: `${cenNo ? cenNo + ' - ' : ''}Railway Recruitment (NTPC / ALP / Technician / Group D)`,
        notificationNo: cenNo,
        openingDate: '',
        closingDate: '',
        sourcePublishedAt,
        examDate: 'To Be Announced',
        qualification: 'Refer Official Notification',
        ageLimit: 'Refer Official Notification',
        applicationFee: 'Refer Official Notification',
        vacancies: 'Not Specified',
        detailsLink: absLink,
        applyLink: 'https://rrbchennai.gov.in/',
        source: 'Official Railway Recruitment Board Portal (rrbchennai.gov.in)',
        sourceUrl: url
      });
    }
  });

  return { success: true, source: sourceConfig.key, items: items.slice(0, 8) };
}

/**
 * Scrapes India Post GDS
 */
export async function scrapeIndiaPostNotifications(sourceConfig, options = {}) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url, withSourceKey(sourceConfig, options, 'india_post_gds'));
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, status: res.status, failureCode: res.failureCode, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];
  const seenHrefs = new Set();

  $('a').each((_, a) => {
    const text = $(a).text().trim().replace(/\s+/g, ' ');
    const href = $(a).attr('href') || '';
    const absLink = resolveUrlSafe(href, url);
    if (!absLink || seenHrefs.has(href)) return;

    const lower = text.toLowerCase();
    if (
      !isNonRecruitmentNotice(text) &&
      (lower.includes('descriptive notification') ||
      lower.includes('gds online engagement') ||
      lower.includes('gramin dak sevak') ||
      lower.includes('special drive'))
    ) {
      seenHrefs.add(href);
      items.push({
        sourceKey: 'india_post_gds',
        category: 'psu',
        organization: 'India Post (Department of Posts)',
        service: text,
        postName: 'Gramin Dak Sevak (BPM / ABPM / Dak Sevak)',
        notificationNo: '',
        openingDate: '',
        closingDate: '',
        examDate: 'Merit-Based (No Written Exam)',
        qualification: 'Refer Official Notification',
        ageLimit: 'Refer Official Notification',
        applicationFee: 'Refer Official Notification',
        vacancies: 'Not Specified',
        detailsLink: absLink,
        applyLink: 'https://indiapostgdsonline.gov.in/',
        source: 'Official India Post GDS Online Portal',
        sourceUrl: url
      });
    }
  });

  return { success: true, source: sourceConfig.key, items: items.slice(0, 4) };
}
