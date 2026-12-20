// server/ingestion/scrapers/tnStateScraper.js
import * as cheerio from 'cheerio';
import { safeFetchHtml } from '../fetchHelper.js';

/**
 * Pure TNPSC HTML parser, exported for deterministic fixture tests.
 * Application opening date is not the official publication date.
 */
export function parseTnpscNotificationsHtml(html, url, sourceKey = 'tnpsc') {
  const $ = cheerio.load(html);
  const items = [];

  $('table tr').each((i, row) => {
    if (i === 0) return;
    const cols = $(row).find('td');
    if (cols.length < 5) return;

    const notifNo = $(cols[1]).text().trim();
    const serviceEl = $(cols[2]);
    const rawService = serviceEl.clone().children().remove().end().text().trim() || serviceEl.text().trim();
    const cleanService = rawService.replace(/APPLY ONLINE|Download Hall Ticket|ADDENDUM_[0-9A-Z]+/gi, '').replace(/\s+/g, ' ').trim();
    const openingDate = $(cols[3]).text().trim();
    const closingDate = $(cols[4]).text().trim();

    let link = serviceEl.find('a').attr('href') || $(cols[1]).find('a').attr('href') || $(cols[cols.length - 1]).find('a').attr('href') || '';
    if (link && !link.startsWith('http')) link = new URL(link, url).toString();

    if (cleanService && cleanService.length > 3) {
      items.push({
        sourceKey,
        category: 'tnpsc',
        organization: 'Tamil Nadu Public Service Commission (TNPSC)',
        service: cleanService,
        postName: cleanService,
        notificationNo: notifNo || '',
        openingDate: openingDate || '',
        closingDate: closingDate || '',
        examDate: 'Announced Soon',
        qualification: 'SSLC / HSC / Degree as per official rules',
        ageLimit: '18 - 32 Years (Relaxations Applicable)',
        applicationFee: '₹100 (One Time Registration ₹150)',
        detailsLink: link || url,
        applyLink: 'https://apply.tnpscexams.in/',
        source: 'Official TNPSC Portal (tnpsc.gov.in)',
        sourceUrl: url
      });
    }
  });

  return items.slice(0, 8);
}

export async function scrapeTnpscNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) return { success: false, source: sourceConfig.key, error: res.error, items: [] };

  return {
    success: true,
    source: sourceConfig.key,
    items: parseTnpscNotificationsHtml(res.html, url, sourceConfig.key)
  };
}

/**
 * Pure TNUSRB recruitment-link parser. It intentionally does not invent
 * application dates, eligibility, fees, or an application URL from a notice PDF.
 */
export function parseTnusrbNotificationsHtml(html, url) {
  const $ = cheerio.load(html);
  const items = [];
  const seen = new Set();
  const positive = /\b(recruitment|joint recruitment|common recruitment|sub[- ]?inspector|constable|police|grade[- ]?ii|fireman|jail warder|band|technical staff)\b/i;
  const excluded = /\b(result|rank list|selection list|provisional selection|answer key|hall ticket|admit card|certificate verification|cut.?off|tender|quotation|seniority|promotion|departmental test|press release|news)\b/i;

  $('a').each((_, a) => {
    const label = $(a).text().replace(/\s+/g, ' ').trim();
    const href = ($(a).attr('href') || '').trim();
    if (!label || !href || href === '#' || /^(javascript:|mailto:|tel:)/i.test(href)) return;
    if (!positive.test(label) || excluded.test(label)) return;

    let detailsLink;
    try {
      detailsLink = new URL(href, url).toString();
    } catch {
      return;
    }
    if (!/^https?:$/i.test(new URL(detailsLink).protocol) || seen.has(detailsLink)) return;
    seen.add(detailsLink);

    items.push({
      sourceKey: 'tnusrb',
      category: 'police_defence',
      organization: 'Tamil Nadu Uniformed Services Recruitment Board (TNUSRB)',
      service: label,
      postName: label,
      notificationNo: '',
      openingDate: '',
      closingDate: '',
      examDate: '',
      qualification: 'As per the official notification',
      ageLimit: 'As per the official notification',
      applicationFee: 'As per the official notification',
      detailsLink,
      applyLink: '',
      source: 'Official TNUSRB Portal',
      sourceUrl: url
    });
  });

  return items.slice(0, 10);
}

export async function scrapeTnusrbNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) {
    return { success: false, source: sourceConfig.key, error: res.error, items: [] };
  }
  return {
    success: true,
    source: sourceConfig.key,
    items: parseTnusrbNotificationsHtml(res.html, url)
  };
}

/**
 * Pure TRB table parser for deterministic regression tests.
 */
export function parseTrbNotificationsHtml(html, url) {
  const $ = cheerio.load(html);
  const items = [];
  $('table tr').each((_, row) => {
    const cols = $(row).find('td');
    if (cols.length < 5) return;
    const notifNo = $(cols[1]).text().trim();
    const service = $(cols[2]).text().trim().replace(/\s+/g, ' ');
    const openingDate = $(cols[3]).text().trim();
    const closingDate = $(cols[4]).text().trim();
    const examDate = cols.length >= 6 ? $(cols[5]).text().trim().replace(/\s+/g, ' ') : '';
    let link = $(cols[cols.length - 1]).find('a').attr('href') || '';
    if (link && !link.startsWith('http')) link = new URL(link, url).toString();
    if (service && service.length > 5 && !service.toLowerCase().includes('name of the post')) {
      items.push({
        sourceKey: 'trb_tn', category: 'teaching',
        organization: 'Teachers Recruitment Board (TRB Tamil Nadu)',
        service, postName: service, notificationNo: notifNo || '',
        openingDate: openingDate || '', closingDate: closingDate || '',
        examDate: examDate || 'Announced Soon',
        qualification: 'B.Ed / D.T.Ed / Post Graduation / NET / SLET',
        ageLimit: 'Up to 50 Years', applicationFee: '₹500 (SC/ST ₹250)',
        detailsLink: link || url, applyLink: link || url,
        source: 'Official TRB Portal', sourceUrl: url
      });
    }
  });
  return items.slice(0, 8);
}

export async function scrapeTrbNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) return { success: false, source: sourceConfig.key, error: res.error, items: [] };
  return { success: true, source: sourceConfig.key, items: parseTrbNotificationsHtml(res.html, url) };
}

/**
 * Pure MRB table parser for deterministic regression tests.
 */
export function parseMrbNotificationsHtml(html, url) {
  const $ = cheerio.load(html);
  const items = [];
  $('table tr').each((i, row) => {
    if (i === 0) return;
    const cols = $(row).find('td');
    if (cols.length < 3) return;
    const notifNo = $(cols[1]).text().trim().replace(/\s+/g, ' ');
    const descText = $(cols[2]).text().trim().replace(/\s+/g, ' ');
    let link = '';
    $(cols[2]).find('a').each((_, a) => {
      const t = $(a).text().trim().toLowerCase();
      const h = $(a).attr('href') || '';
      if (t.includes('notification for') || (!link && h.toLowerCase().endsWith('.pdf'))) link = h;
    });
    if (!link) link = $(row).find('a').first().attr('href') || '';
    if (link && !link.startsWith('http')) link = new URL(link, url).toString();
    const postMatch = descText.match(/for the post of ([^\(\)\.]+)/i) ||
      descText.match(/Notification for ([^\(\)\.]+)/i);
    const postName = postMatch ? postMatch[1].trim() : descText.split('(')[0].trim().slice(0, 80);
    if (notifNo && postName && !notifNo.toLowerCase().includes('notification no')) {
      items.push({
        sourceKey: 'mrb_tn', category: 'medical',
        organization: 'Medical Services Recruitment Board (MRB Tamil Nadu)',
        service: `MRB ${notifNo}: ${postName}`, postName: `MRB ${postName}`,
        notificationNo: notifNo, openingDate: '', closingDate: '',
        examDate: 'Announced Soon',
        qualification: 'MBBS / BDS / Diploma in Pharmacy / B.Sc Nursing (as per post)',
        ageLimit: '18 - 35 Years (Relaxations as per Rules)',
        applicationFee: '₹1000 (SC/ST/SCA/DAP ₹500)',
        detailsLink: link || url, applyLink: url,
        source: 'Official MRB Portal (mrb.tn.gov.in)', sourceUrl: url
      });
    }
  });
  return items.slice(0, 8);
}

export async function scrapeMrbNotifications(sourceConfig) {
  const url = sourceConfig.url;
  const res = await safeFetchHtml(url);
  if (!res.ok) return { success: false, source: sourceConfig.key, error: res.error, items: [] };
  return { success: true, source: sourceConfig.key, items: parseMrbNotificationsHtml(res.html, url) };
}
