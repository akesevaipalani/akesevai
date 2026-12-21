// server/ingestion/scrapers/insurancePsuScraper.js
import * as cheerio from 'cheerio';
import { safeFetchHtml } from '../fetchHelper.js';


/**
 * Keep LIC links focused on actual recruitment/engagement notices.
 * "Assistant" alone is too broad and can match unrelated site content.
 */
export function isLicRecruitmentTitle(title = '') {
  const lower = String(title).toLowerCase().replace(/\s+/g, ' ').trim();
  if (!lower || /archive|privacy policy|disclaimer|recruitment results/.test(lower)) return false;
  return /\b(recruitment|engagement|apprentice|aao|ado)\b/.test(lower) ||
    /\blic\s+assistant(?:\s+recruitment)?\b/.test(lower);
}

/**
 * NIACL links must identify recruitment/advertisement or a named recruitment
 * role; generic "assistant" or "officer" navigation links are not notices.
 */
export function isNiaclRecruitmentTitle(title = '') {
  const lower = String(title).toLowerCase().replace(/\s+/g, ' ').trim();
  if (!lower || /archive|final result announced|privacy policy|disclaimer/.test(lower)) return false;
  return /\brecruitment\b/.test(lower) ||
    (/\badvertisement\b/.test(lower) && /\b(officer|assistant|aao|ao|recruitment)\b/.test(lower)) ||
    /\b(administrative officer|assistant (?:class iii|grade iii))\b/.test(lower);
}

/**
 * Scrapes LIC India Careers (Life Insurance Corporation)
 */
export async function scrapeLicNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];
  const seenTitles = new Set();

  $('a').each((_, a) => {
    const text = $(a).text().trim().replace(/\s+/g, ' ');
    const href = $(a).attr('href') || '';
    if (!href || href === '#' || href.startsWith('javascript') || text.length < 8) return;

    const isLicRecruit = isLicRecruitmentTitle(text);

    if (isLicRecruit && !seenTitles.has(text)) {
      seenTitles.add(text);
      let absLink = href.startsWith('http') ? href : new URL(href, url).toString();
      items.push({
        sourceKey: 'lic_careers',
        category: 'banking',
        organization: 'Life Insurance Corporation of India (LIC)',
        service: text,
        postName: text,
        notificationNo: '',
        openingDate: '',
        closingDate: '',
        examDate: '',
        qualification: 'As per the official notification',
        ageLimit: 'As per the official notification',
        applicationFee: 'As per the official notification',
        detailsLink: absLink,
        applyLink: '' ,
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
export async function scrapeNiaclNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];
  const seenTitles = new Set();

  $('a').each((_, a) => {
    const text = $(a).text().trim().replace(/\s+/g, ' ');
    const href = $(a).attr('href') || '';
    if (!href || href === '#' || text.length < 10) return;

    const isNiaclJob = isNiaclRecruitmentTitle(text);

    if (isNiaclJob && !seenTitles.has(text)) {
      seenTitles.add(text);
      let absLink = href.startsWith('http') ? href : new URL(href, url).toString();
      items.push({
        sourceKey: 'niacl_careers',
        category: 'banking',
        organization: 'The New India Assurance Co. Ltd. (NIACL)',
        service: text,
        postName: text.replace(/^(Detailed advertisement for|NOTICE -)\s*/i, '').trim(),
        notificationNo: '',
        openingDate: '',
        closingDate: '',
        examDate: '',
        qualification: 'As per the official notification',
        ageLimit: 'As per the official notification',
        applicationFee: 'As per the official notification',
        detailsLink: absLink,
        applyLink: '',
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
export async function scrapeBelNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, error: res.error, items: [] };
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

    let pdfLink = '';
    let applyLink = '';

    $(box).find('a').each((_, a) => {
      const h = $(a).attr('href') || '';
      const t = $(a).text().trim().toLowerCase();
      if (h.endsWith('.pdf') && !pdfLink && !h.toLowerCase().includes('format') && !h.toLowerCase().includes('certificate')) {
        pdfLink = h.startsWith('http') ? h : new URL(h, url).toString();
      }
      if (t.includes('apply') || h.includes('jobapply.in')) {
        applyLink = h.startsWith('http') ? h : new URL(h, url).toString();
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
      examDate: '',
      qualification: 'As per the official notification',
      ageLimit: 'As per the official notification',
      applicationFee: 'As per the official notification',
      detailsLink: pdfLink || applyLink || url,
      applyLink, 
      source: 'Official BEL Careers Portal (bel-india.in)',
      sourceUrl: url
    });
  });

  return { success: true, source: sourceConfig.key, items: items.slice(0, 8) };
}

/**
 * Scrapes Bharat Heavy Electricals Limited (BHEL Careers)
 */
export async function scrapeBhelNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, error: res.error, items: [] };
  }

  const $ = cheerio.load(res.html);
  const items = [];
  let currentGroup = '';
  const seenHeadings = new Set();

  $('a').each((_, a) => {
    const text = $(a).text().trim().replace(/\s+/g, ' ');
    const href = $(a).attr('href') || '';

    if (!href || href === '#' || href.startsWith('javascript')) {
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
      if (seenHeadings.has(title) || text.length < 3) return;
      seenHeadings.add(title);

      let absLink = href.startsWith('http') ? href : new URL(href, 'https://careers.bhel.in/').toString();
      items.push({
        sourceKey: 'bhel_psu',
        category: 'psu',
        organization: 'Bharat Heavy Electricals Limited (BHEL / Maharatna PSU)',
        service: `BHEL ${title}`,
        postName: currentGroup || text,
        notificationNo: '',
        openingDate: '',
        closingDate: '',
        examDate: '',
        qualification: 'As per the official notification',
        ageLimit: 'As per the official notification',
        applicationFee: 'As per the official notification',
        detailsLink: absLink,
        applyLink: href.includes('login.html') ? absLink : 'https://careers.bhel.in/',
        source: 'Official BHEL Careers Portal (careers.bhel.in)',
        sourceUrl: url
      });
    }
  });

  return { success: true, source: sourceConfig.key, items: items.slice(0, 8) };
}
