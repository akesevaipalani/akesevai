// server/ingestion/sourcesConfig.js
// Master Registry of Official Government, Competitive Exam, Insurance, PSU & Tamil Nadu 38-District Sources
import { TAMIL_NADU_38_DISTRICTS } from './districtSourcesInventory.js';

export const OFFICIAL_EXAM_SOURCES = [
  // --- 1. TAMIL NADU STATE EXAMS ---
  {
    key: 'tnpsc',
    category: 'tnpsc',
    name: 'Tamil Nadu Public Service Commission (TNPSC)',
    url: 'https://www.tnpsc.gov.in/English/Notification1.aspx',
    homepage: 'https://www.tnpsc.gov.in/',
    plannerUrl: 'https://www.tnpsc.gov.in/English/annual_planner.aspx',
    corrigendumUrl: 'https://www.tnpsc.gov.in/English/corrigendum.aspx',
    enabled: true,
    parserType: 'html_table',
    expectedFields: ['notificationNo', 'service', 'openingDate', 'closingDate', 'detailsLink']
  },
  {
    key: 'tnusrb',
    category: 'police_defence',
    name: 'Tamil Nadu Uniformed Services Recruitment Board (TNUSRB)',
    url: 'https://tnusrb.tn.gov.in/',
    homepage: 'https://tnusrb.tn.gov.in/',
    enabled: true,
    parserType: 'html_links',
    expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'trb_tn',
    category: 'teaching',
    name: 'Teachers Recruitment Board Tamil Nadu (TRB)',
    url: 'https://trb.tn.gov.in/notification.php?language=LG-1&status=Active',
    homepage: 'https://trb.tn.gov.in/',
    enabled: true,
    parserType: 'html_table',
    expectedFields: ['notificationNo', 'service', 'openingDate', 'closingDate', 'examDate', 'detailsLink']
  },
  {
    key: 'mrb_tn',
    category: 'medical',
    name: 'Medical Services Recruitment Board Tamil Nadu (MRB)',
    url: 'https://mrb.tn.gov.in/content.php?dept_id=ODAw&lang=MQ%3D%3D&menu_id=MTkw',
    homepage: 'https://mrb.tn.gov.in/',
    enabled: true,
    parserType: 'html_table',
    expectedFields: ['notificationNo', 'service', 'detailsLink']
  },

  // --- 2. BANKING & FINANCIAL INSTITUTIONS ---
  {
    key: 'ibps',
    category: 'banking',
    name: 'Institute of Banking Personnel Selection (IBPS)',
    url: 'https://www.ibps.in/',
    homepage: 'https://www.ibps.in/',
    enabled: true,
    parserType: 'html_feed',
    expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'sbi_careers',
    category: 'banking',
    name: 'State Bank of India (SBI Careers)',
    url: 'https://sbi.bank.in/web/careers/Current-openings',
    homepage: 'https://sbi.bank.in/web/careers',
    enabled: true,
    parserType: 'html_cards',
    expectedFields: ['service', 'closingDate', 'detailsLink']
  },
  {
    key: 'rbi_vacancies',
    category: 'banking',
    name: 'Reserve Bank of India (RBI Opportunities)',
    url: 'https://opportunities.rbi.org.in/scripts/vacancies.aspx',
    homepage: 'https://opportunities.rbi.org.in/',
    enabled: true,
    parserType: 'html_table',
    expectedFields: ['service', 'openingDate', 'detailsLink']
  },

  // --- 3. RAILWAY RECRUITMENT ---
  {
    key: 'rrb_chennai',
    category: 'railway',
    name: 'Railway Recruitment Board Chennai (Indian Railways / CEN)',
    url: 'https://rrbchennai.gov.in/',
    homepage: 'https://rrbchennai.gov.in/',
    enabled: true,
    parserType: 'html_links',
    expectedFields: ['notificationNo', 'service', 'detailsLink']
  },

  // --- 4. CENTRAL GOVERNMENT & UPSC / SSC ---
  {
    key: 'upsc_active',
    category: 'upsc',
    name: 'Union Public Service Commission (UPSC Active Exams)',
    url: 'https://www.upsc.gov.in/active-examinations/',
    homepage: 'https://www.upsc.gov.in/',
    enabled: true,
    parserType: 'html_table',
    expectedFields: ['notificationNo', 'service', 'closingDate', 'examDate', 'detailsLink']
  },
  {
    key: 'ssc_notices',
    category: 'ssc',
    name: 'Staff Selection Commission (SSC Official Portal API)',
    url: 'https://ssc.gov.in/api/general-website/portal/notice-boards?contentType=notice-boards&key=createdAt&order=DESC&isAttachment=true&language=english&attributes=id,headline,examId,contentType,redirectUrl,startDate,endDate,language,createdAt',
    homepage: 'https://ssc.gov.in/',
    enabled: true,
    parserType: 'rest_api_json',
    expectedFields: ['service', 'detailsLink', 'sourcePublishedAt']
  },
  {
    key: 'india_post_gds',
    category: 'psu',
    name: 'India Post (Gramin Dak Sevak / GDS Online)',
    url: 'https://indiapostgdsonline.gov.in/',
    homepage: 'https://indiapostgdsonline.gov.in/',
    enabled: true,
    parserType: 'html_links',
    expectedFields: ['service', 'detailsLink']
  },

  // --- 5. DEFENCE & UNIFORMED ---
  {
    key: 'indian_army',
    category: 'police_defence',
    name: 'Join Indian Army (Govt of India)',
    url: 'https://joinindianarmy.nic.in/',
    homepage: 'https://joinindianarmy.nic.in/',
    enabled: false,
    parserType: 'html_links',
    expectedFields: ['service', 'detailsLink'],
    requiresCaptcha: true
  },
  {
    key: 'indian_navy',
    category: 'police_defence',
    name: 'Join Indian Navy (Nausena Bharti / Current Events)',
    url: 'https://www.joinindiannavy.gov.in/en/page/current-events.html',
    homepage: 'https://www.joinindiannavy.gov.in/',
    enabled: true,
    parserType: 'html_events',
    expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'indian_airforce',
    category: 'police_defence',
    name: 'Indian Air Force (Agnipath Vayu)',
    url: 'https://careerairforce.gov.in/notification',
    homepage: 'https://careerairforce.gov.in/',
    enabled: true,
    parserType: 'html_links',
    expectedFields: ['service', 'detailsLink']
  },

  // --- 6. TEACHING & ELIGIBILITY ---
  {
    key: 'ctet_cbse',
    category: 'teaching',
    name: 'Central Teacher Eligibility Test (CTET / CBSE)',
    url: 'https://ctet.nic.in/',
    homepage: 'https://ctet.nic.in/',
    enabled: true,
    parserType: 'html_links',
    expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'kvs_delhi',
    category: 'teaching',
    name: 'Kendriya Vidyalaya Sangathan (KVS Interview & Recruitment)',
    url: 'https://kvs.gov.in/interview-notice/',
    homepage: 'https://kvs.gov.in/',
    enabled: true,
    parserType: 'html_table',
    expectedFields: ['service', 'openingDate', 'detailsLink']
  },

  // --- 7. INSURANCE CORPORATIONS ---
  {
    key: 'lic_careers',
    category: 'banking',
    name: 'Life Insurance Corporation of India (LIC Careers)',
    url: 'https://licindia.in/web/guest/careers',
    homepage: 'https://licindia.in/',
    enabled: true,
    parserType: 'html_links',
    expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'niacl_careers',
    category: 'banking',
    name: 'New India Assurance Co. Ltd. (NIACL Recruitment)',
    url: 'https://www.newindia.co.in/recruitment/list',
    homepage: 'https://www.newindia.co.in/',
    enabled: true,
    parserType: 'html_links',
    expectedFields: ['service', 'detailsLink']
  },

  // --- 8. PUBLIC SECTOR UNDERTAKINGS (PSU) ---
  {
    key: 'bel_psu',
    category: 'psu',
    name: 'Bharat Electronics Limited (BEL Job Notifications)',
    url: 'https://www.bel-india.in/job-notifications/',
    homepage: 'https://www.bel-india.in/',
    enabled: true,
    parserType: 'html_cards',
    expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'bhel_psu',
    category: 'psu',
    name: 'Bharat Heavy Electricals Limited (BHEL Current Openings)',
    url: 'https://careers.bhel.in/',
    homepage: 'https://www.bhel.com/',
    enabled: true,
    parserType: 'html_links',
    expectedFields: ['service', 'detailsLink']
  }
];

export const TN_38_DISTRICT_SOURCES = TAMIL_NADU_38_DISTRICTS.map((d) => ({
  key: `dist_${d.id}_collectorate`,
  sourceKey: `dist_${d.id}_collectorate`,
  districtId: d.id,
  districtNameEn: d.nameEn,
  districtNameTa: d.nameTa,
  region: d.region,
  departmentId: 'district_collectorate',
  departmentNameEn: 'District Collector Office',
  departmentNameTa: 'மாவட்ட ஆட்சியர் அலுவலகம்',
  category: 'tnpsc',
  coverageTier: 'tn_district_38',
  name: `${d.nameEn} District Administration (${d.nameTa})`,
  organization: `${d.nameEn} District Collectorate / Administration`,
  url: d.recruitmentUrl,
  recruitmentUrl: d.recruitmentUrl,
  officialWebsiteUrl: d.portalUrl,
  homepage: d.portalUrl,
  officialDomainPattern: d.domain,
  enabled: true,
  parserType: 's3waas_recruitment_table',
  sourceType: 's3waas_recruitment_table',
  expectedFields: ['service', 'openingDate', 'closingDate', 'detailsLink']
}));

export const ALL_INGESTION_SOURCES = [
  ...OFFICIAL_EXAM_SOURCES.map((s) => ({
    ...s,
    coverageTier: s.coverageTier || 'national_state'
  })),
  ...TN_38_DISTRICT_SOURCES
];

export function getRegisteredIngestionSources({ includeDistricts = true } = {}) {
  return includeDistricts ? ALL_INGESTION_SOURCES : OFFICIAL_EXAM_SOURCES;
}

export function findRegisteredSourceByKey(sourceKey) {
  const cleanKey = String(sourceKey || '').trim();
  if (!cleanKey) return null;
  return ALL_INGESTION_SOURCES.find((s) => s.key === cleanKey || s.sourceKey === cleanKey) || null;
}

export const INGESTION_CONFIG = {
  requestTimeoutMs: 25000,
  maxRetries: 1,
  retryBaseDelayMs: 1200,
  schedulerIntervalHours: 4,
  maxConcurrentRequests: 2,
  rateLimitDelayMs: 1500,
  maxRecordsPerSource: 10,
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 AkEsevai-Notification-Engine/2.0'
};

/**
 * Resolves bounded configurable polling interval in hours (1..24, defaults to 4 hours).
 */
export function resolveSchedulerIntervalHours(env = process.env) {
  const raw = env?.INGESTION_POLL_INTERVAL_HOURS;
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    const parsed = Number(String(raw).trim());
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 24) {
      return Math.floor(parsed);
    }
  }
  return INGESTION_CONFIG.schedulerIntervalHours || 4;
}
