// server/ingestion/scrapers/centralGovtScraper.js
import * as cheerio from 'cheerio';
import { safeFetchHtml } from '../fetchHelper.js';
import { toKolkataIsoDate } from '../../../src/utils/notificationDateHelper.js';

/**
 * Parse only UPSC recruitment/examination notices. Result, admit-card and
 * administrative updates are deliberately excluded from the job feed.
 */
export function parseUpscNotificationsHtml(html, url, sourceKey = 'upsc_active') {
  const $ = cheerio.load(html || '');
  const items = [];
  const seenTitles = new Set();
  const recruitmentTerms = /\b(recruitment|vacanc(?:y|ies)|advertisement|notification|application|civil services|nda|cds|capf|engineering services|combined medical services|geologist|forest service|economic service|statistical service|combined defence services|national defence academy)\b/i;
  const nonRecruitmentTerms = /\b(result|marks|score card|admit card|e-?summon|interview schedule|answer key|cut.?off|annual calendar|tender|press release|seniority|promotion|deputation|appointment)\b/i;

  $('.views-row').each((_, row) => {
    const anchor = $(row).find('a').first();
    const rawTitle = $(row).text().replace(/\s+/g, ' ').trim();
    const href = anchor.attr('href') || '';
    if (!rawTitle || !href || !recruitmentTerms.test(rawTitle) || nonRecruitmentTerms.test(rawTitle)) return;
    if (seenTitles.has(rawTitle)) return;
    seenTitles.add(rawTitle);

    let detailsLink;
    try {
      detailsLink = new URL(href, url || 'https://upsc.gov.in/').toString();
    } catch {
      return;
    }

    items.push({
      sourceKey,
      category: 'upsc',
      organization: 'Union Public Service Commission (UPSC)',
      service: rawTitle,
      postName: rawTitle,
      notificationNo: '',
      openingDate: '',
      closingDate: '',
      examDate: '',
      qualification: 'As per the official notification',
      ageLimit: 'As per the official notification',
      applicationFee: 'As per the official notification',
      detailsLink,
      applyLink: '',
      source: 'Official UPSC Examination Portal (upsc.gov.in)',
      sourceUrl: url
    });
  });

  return items.slice(0, 8);
}

/**
 * Scrapes UPSC Active Examinations & Notices
 */
export async function scrapeUpscNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, error: res.error, items: [] };
  }

  return {
    success: true,
    source: sourceConfig.key,
    items: parseUpscNotificationsHtml(res.html, url, sourceConfig.key)
  };
}

/**
 * Scrapes SSC Official Notice Board (Direct REST API)
 */
export async function scrapeSscNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, error: res.error, items: [] };
  }

  const items = [];
  try {
    const payload = JSON.parse(res.html);
    const notices = payload.rows || payload.data || (Array.isArray(payload) ? payload : []);

    for (const notice of notices) {
      const headline = (notice.headline || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!headline || headline.length < 5) continue;

      let detailsLink = 'https://ssc.gov.in/notices';
      if (notice.attachments && notice.attachments.length > 0 && notice.attachments[0].path) {
        const cleanPath = notice.attachments[0].path.replace(/\\/g, '/');
        detailsLink = `https://ssc.gov.in/api/attachment/${cleanPath}`;
      } else if (notice.redirectUrl) {
        detailsLink = notice.redirectUrl;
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
        notificationNo: notice.id || '',
        openingDate: startIso || '',
        closingDate: endIso || '',
        examDate: '',
        qualification: 'As per the official notification',
        ageLimit: 'As per the official notification',
        applicationFee: 'As per the official notification',
        detailsLink,
        applyLink: '',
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
export async function scrapeRrbNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];
  const seenLinks = new Set();

  $('a').each((_, a) => {
    const rawText = $(a).text().trim().replace(/\s+/g, ' ');
    const href = $(a).attr('href') || '';
    if (!href || seenLinks.has(href) || rawText.length < 6) return;

    // Exclude RRB outcomes and administrative notices from the recruitment feed.
    const nonRecruitmentText = /\b(result|panel|answer.?key|admit.?card|e.?call.?letter|cut.?off|score.?card|marks|document verification|medical examination|appointment|tender)\b/i;
    if (nonRecruitmentText.test(rawText)) return;

    const isCenLink = href.includes('cenum=');
    const isRecruitmentCat =
      href.includes('category=Notification') ||
      href.includes('category=Indicative Notice') ||
      href.includes('category=Indicative+Notice') ||
      href.includes('category=Indicative%20Notice') ||
      href.includes('category=Application') ||
      href.includes('category=Special+Notice');

    if (isCenLink && isRecruitmentCat && rawText.length > 5) {
      seenLinks.add(href);

      // Extract CEN Number (e.g., "(09/2025)" -> "CEN 09/2025")
      const cenMatch = rawText.match(/\((\d+\/\d+)\)/);
      const cenNo = cenMatch ? `CEN ${cenMatch[1]}` : '';

      // Extract date if present (e.g. "(21-10-2026)")
      const dateMatch = rawText.match(/\((\d{2}-\d{2}-\d{4})\)/);
      const notifDate = dateMatch ? dateMatch[1] : '';

      let absLink;
      try {
        absLink = new URL(href.trim(), 'https://rrbchennai.gov.in/').toString();
      } catch {
        const trimmedHref = href.trim();
        absLink = trimmedHref.startsWith('http')
          ? trimmedHref.replace(/\s+/g, '%20')
          : `https://rrbchennai.gov.in${trimmedHref.startsWith('/') ? '' : '/'}${trimmedHref}`.replace(/\s+/g, '%20');
      }

      items.push({
        sourceKey: 'rrb_chennai',
        category: 'railway',
        organization: 'Railway Recruitment Board (RRB / Indian Railways)',
        service: `Indian Railways ${cenNo ? cenNo + ' ' : ''}Recruitment Notification: ${rawText}`,
        postName: `${cenNo ? cenNo + ' - ' : ''}Railway Recruitment (NTPC / ALP / Technician / Group D)`,
        notificationNo: cenNo,
        openingDate: '',
        closingDate: '',
        examDate: '',
        qualification: 'As per the official notification',
        ageLimit: 'As per the official notification',
        applicationFee: 'As per the official notification',
        detailsLink: absLink,
        applyLink: '',
        source: 'Official Railway Recruitment Board Portal (rrbchennai.gov.in)',
        sourceUrl: url
      });
    }
  });

  return { success: true, source: sourceConfig.key, items: items.slice(0, 8) };
}

/**
 * India Post recruitment notice filter. Corrigenda that revise an existing
 * GDS engagement notice must remain visible; result/status notices stay out.
 */
/**
 * India Post GDS recruitment notice title filter. Keep corrigenda because
 * they may revise dates or eligibility for an active recruitment.
 */
export function isIndiaPostRecruitmentNotice(title = '') {
  const lower = String(title).toLowerCase().replace(/\s+/g, ' ').trim();
  const recruitmentNotice =
    lower.includes('descriptive notification') ||
    lower.includes('gds online engagement') ||
    lower.includes('gramin dak sevak');
  const nonRecruitmentNotice = /\b(result|merit list|shortlist|selection list|document verification|engagement status|schedule|answer key|admit card|press release|tender|transfer|promotion)\b/i.test(lower);
  return Boolean(recruitmentNotice && !nonRecruitmentNotice);
}

/**
 * Scrapes India Post GDS
 */
export async function scrapeIndiaPostNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];
  const seenHrefs = new Set();

  $('a').each((_, a) => {
    const text = $(a).text().trim().replace(/\s+/g, ' ');
    const href = $(a).attr('href') || '';
    if (!href || href === '#' || href === 'javascript:void(0)' || seenHrefs.has(href)) return;
    if (!isIndiaPostRecruitmentNotice(text)) return;

    let absLink;
    try {
      absLink = new URL(href, url).toString();
    } catch {
      return;
    }
    if (seenHrefs.has(absLink)) return;
    seenHrefs.add(absLink);
    items.push({
      sourceKey: 'india_post_gds',
      category: 'psu',
      organization: 'India Post (Department of Posts)',
      service: text,
      postName: 'Gramin Dak Sevak (BPM / ABPM / Dak Sevak)',
      notificationNo: '',
      openingDate: '',
      closingDate: '',
      examDate: '',
      qualification: 'As per the official notification',
      ageLimit: 'As per the official notification',
      applicationFee: 'As per the official notification',
      detailsLink: absLink,
      applyLink: '',
      source: 'Official India Post GDS Online Portal',
      sourceUrl: url
    });
  });

  return { success: true, source: sourceConfig.key, items: items.slice(0, 4) };
}
