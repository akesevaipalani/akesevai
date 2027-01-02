// server/ingestion/scrapers/insurancePsuScraper.js
import * as cheerio from 'cheerio';
import { safeFetchHtml } from '../fetchHelper.js';
import { EXPLICIT_SOURCE_DOMAIN_MAP } from '../officialDomainPolicy.js';
import { isNonRecruitmentNotice } from '../trustScoringEngine.js';

function withSourceKey(sourceConfig, options = {}, fallbackKey = '') {
  const canonicalFallback = String(fallbackKey || '').trim();
  const configKey = String(sourceConfig?.key || '').trim();
  const callerKey = String(options?.sourceKey || '').trim();
  const isRegistered = (key) => Boolean(key && Object.prototype.hasOwnProperty.call(EXPLICIT_SOURCE_DOMAIN_MAP, key));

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

function resolveUrlSafe(href, baseUrl) {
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

/**
 * Scrapes LIC India Careers (Life Insurance Corporation)
 */
export async function scrapeLicNotifications(sourceConfig, options = {}) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url, withSourceKey(sourceConfig, options, 'lic_careers'));
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, status: res.status, failureCode: res.failureCode, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];
  const seenTitles = new Set();

  $('a').each((_, a) => {
    const text = $(a).text().trim().replace(/\s+/g, ' ');
    const href = $(a).attr('href') || '';
    const absLink = resolveUrlSafe(href, url);
    if (!absLink || text.length < 8) return;

    const lower = text.toLowerCase();
    const isLicRecruit =
      (lower.includes('recruitment') ||
        lower.includes('engagement') ||
        lower.includes('apprentice') ||
        lower.includes('aao') ||
        lower.includes('ado') ||
        lower.includes('assistant')) &&
      !lower.includes('recruitment results') &&
      !lower.includes('archive') &&
      !lower.includes('privacy policy') &&
      !lower.includes('disclaimer');

    if (isLicRecruit && !isNonRecruitmentNotice(text) && !seenTitles.has(text)) {
      seenTitles.add(text);
      items.push({
        sourceKey: 'lic_careers',
        category: 'banking',
        organization: 'Life Insurance Corporation of India (LIC)',
        service: text,
        postName: text,
        notificationNo: '',
        openingDate: '',
        closingDate: '',
        examDate: 'To Be Announced',
        qualification: 'Refer Official Notification',
        ageLimit: 'Refer Official Notification',
        applicationFee: 'Refer Official Notification',
        vacancies: 'Not Specified',
        detailsLink: absLink,
        applyLink: absLink,
        source: 'Official LIC India Careers Portal (licindia.in)',
        sourceUrl: url
      });
    }
  });

  return { success: true, source: sourceConfig.key, items: items.slice(0, 6) };
}

/**
 * Scrapes NIACL Recruitment (New India Assurance Company Ltd)
 */
export async function scrapeNiaclNotifications(sourceConfig, options = {}) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url, withSourceKey(sourceConfig, options, 'niacl_careers'));
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, status: res.status, failureCode: res.failureCode, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];
  const seenTitles = new Set();

  $('a').each((_, a) => {
    const text = $(a).text().trim().replace(/\s+/g, ' ');
    const href = $(a).attr('href') || '';
    const absLink = resolveUrlSafe(href, url);
    if (!absLink || text.length < 10) return;

    const lower = text.toLowerCase();
    const isNiaclJob =
      lower.includes('recruitment') ||
      lower.includes('advertisement') ||
      lower.includes('administrative officer') ||
      lower.includes('assistant') ||
      lower.includes('officer');

    const isPast = lower.includes('archive') || lower.includes('final result announced');

    if (isNiaclJob && !isPast && !isNonRecruitmentNotice(text) && !seenTitles.has(text)) {
      seenTitles.add(text);
      items.push({
        sourceKey: 'niacl_careers',
        category: 'banking',
        organization: 'The New India Assurance Co. Ltd. (NIACL)',
        service: text,
        postName: text.replace(/^(Detailed advertisement for|NOTICE -)\s*/i, '').trim(),
        notificationNo: '',
        openingDate: '',
        closingDate: '',
        examDate: 'To Be Announced',
        qualification: 'Refer Official Notification',
        ageLimit: 'Refer Official Notification',
        applicationFee: 'Refer Official Notification',
        vacancies: 'Not Specified',
        detailsLink: absLink,
        applyLink: 'https://www.newindia.co.in/recruitment/list',
        source: 'Official NIACL Recruitment Portal (newindia.co.in)',
        sourceUrl: url
      });
    }
  });

  return { success: true, source: sourceConfig.key, items: items.slice(0, 6) };
}

/**
 * Scrapes Bharat Electronics Limited (BEL Job Notifications)
 */
export async function scrapeBelNotifications(sourceConfig, options = {}) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url, withSourceKey(sourceConfig, options, 'bel_psu'));
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, status: res.status, failureCode: res.failureCode, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];

  $('.career-result-box').each((_, box) => {
    const rawText = $(box).text().replace(/\s+/g, ' ').trim();
    if (!rawText || rawText.length < 15) return;

    // Clean title: extract title before "Advertisements" word
    let title = rawText.split('Advertisements')[0].trim();
    if (!title) {
      title = $(box).find('h2, h3, h4, h5, strong, b').first().text().trim() || rawText.slice(0, 100);
    }
    if (isNonRecruitmentNotice(title)) return;

    let pdfLink = '';
    let applyLink = '';

    $(box).find('a').each((_, a) => {
      const h = $(a).attr('href') || '';
      const t = $(a).text().trim().toLowerCase();
      if (h.endsWith('.pdf') && !pdfLink && !h.toLowerCase().includes('format') && !h.toLowerCase().includes('certificate')) {
        pdfLink = resolveUrlSafe(h, url);
      }
      if (t.includes('apply') || h.includes('jobapply.in')) {
        applyLink = resolveUrlSafe(h, url);
      }
    });

    if (!pdfLink && !applyLink) return;

    items.push({
      sourceKey: 'bel_psu',
      category: 'psu',
      organization: 'Bharat Electronics Limited (BEL / Navratna PSU)',
      service: `BEL Recruitment: ${title}`,
      postName: title,
      notificationNo: '',
      openingDate: '',
      closingDate: '',
      examDate: 'To Be Announced',
      qualification: 'Refer Official Notification',
      ageLimit: 'Refer Official Notification',
      applicationFee: 'Refer Official Notification',
      vacancies: 'Not Specified',
      detailsLink: pdfLink || applyLink || url,
      applyLink: applyLink || pdfLink || url,
      source: 'Official BEL Careers Portal (bel-india.in)',
      sourceUrl: url
    });
  });

  return { success: true, source: sourceConfig.key, items: items.slice(0, 8) };
}

/**
 * Scrapes Bharat Heavy Electricals Limited (BHEL Careers)
 */
export async function scrapeBhelNotifications(sourceConfig, options = {}) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url, withSourceKey(sourceConfig, options, 'bhel_psu'));
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, status: res.status, failureCode: res.failureCode, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];
  let currentGroup = '';
  const seenHeadings = new Set();

  $('a').each((_, a) => {
    const text = $(a).text().trim().replace(/\s+/g, ' ');
    const href = $(a).attr('href') || '';

    const absLink = resolveUrlSafe(href, url);
    if (!absLink) {
      if (
        (text.includes('Recruitment') || text.includes('Engagement') || text.includes('Artisan') || text.includes('Openings')) &&
        !text.includes('Archives') &&
        !text.includes('Formats')
      ) {
        currentGroup = text;
      }
      return;
    }

    if (
      href.endsWith('.pdf') ||
      href.includes('login.html') ||
      href.includes('career') ||
      href.includes('lateral') ||
      href.includes('FTARecruitment')
    ) {
      if (href.includes('archives/') || href.includes('format') || href.includes('taclaim')) return;

      const title = currentGroup ? `${currentGroup} - ${text}` : text;
      if (seenHeadings.has(title) || text.length < 3 || isNonRecruitmentNotice(title)) return;
      seenHeadings.add(title);

      items.push({
        sourceKey: 'bhel_psu',
        category: 'psu',
        organization: 'Bharat Heavy Electricals Limited (BHEL / Maharatna PSU)',
        service: `BHEL ${title}`,
        postName: currentGroup || text,
        notificationNo: '',
        openingDate: '',
        closingDate: '',
        examDate: 'To Be Announced',
        qualification: 'Refer Official Notification',
        ageLimit: 'Refer Official Notification',
        applicationFee: 'Refer Official Notification',
        vacancies: 'Not Specified',
        detailsLink: absLink,
        applyLink: href.includes('login.html') ? absLink : 'https://careers.bhel.in/',
        source: 'Official BHEL Careers Portal (careers.bhel.in)',
        sourceUrl: url
      });
    }
  });

  return { success: true, source: sourceConfig.key, items: items.slice(0, 8) };
}
