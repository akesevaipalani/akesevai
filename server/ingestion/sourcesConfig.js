// server/ingestion/sourcesConfig.js
// Master Registry of Official Government, Competitive Exam, Insurance, PSU & Tamil Nadu 38-District Sources
import { TAMIL_NADU_38_DISTRICTS, DISTRICT_OFFICIAL_SOURCES_REGISTRY } from './districtSourcesInventory.js';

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

  // --- TAMIL NADU RURAL DEVELOPMENT & PANCHAYAT RAJ ---
  {
    key: 'tnrd_recruitment',
    category: 'rural_development_panchayat_raj',
    name: 'Tamil Nadu Rural Development and Panchayat Raj Department (TNRD)',
    url: 'https://tnrd.tn.gov.in/',
    homepage: 'https://tnrd.tn.gov.in/',
    enabled: false,
    requiresManualReview: true,
    status: 'NEEDS_LIVE_VALIDATION',
    parserType: 'html_links',
    expectedFields: ['service', 'detailsLink']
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

  {
    key: 'canara_bank_careers', category: 'banking', name: 'Canara Bank Recruitment',
    url: 'https://www.canarabank.bank.in/pages/Recruitment', homepage: 'https://www.canarabank.bank.in/pages/Recruitment', enabled: false,
    requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW',
    parserType: 'html_links', expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'union_bank_careers', category: 'banking', name: 'Union Bank of India Recruitment',
    url: 'https://www.unionbankofindia.bank.in/en/common/recruitment', homepage: 'https://www.unionbankofindia.bank.in/en/common/recruitment', enabled: false,
    requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW',
    parserType: 'html_links', expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'indian_bank_careers', category: 'banking', name: 'Indian Bank Careers',
    url: 'https://indianbank.bank.in/en/career', homepage: 'https://indianbank.bank.in/en/career', enabled: false,
    requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW',
    parserType: 'html_links', expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'central_bank_careers', category: 'banking', name: 'Central Bank of India Recruitment',
    url: 'https://www.centralbankofindia.co.in/en/recruitments', homepage: 'https://www.centralbankofindia.co.in/en/recruitments', enabled: false,
    requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW',
    parserType: 'html_links', expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'bank_of_india_careers', category: 'banking', name: 'Bank of India Careers',
    url: 'https://bankofindia.bank.in/career/recruitment-notice', homepage: 'https://bankofindia.bank.in/career/recruitment-notice', enabled: false,
    requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW',
    parserType: 'html_links', expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'iob_careers', category: 'banking', name: 'Indian Overseas Bank Careers',
    url: 'https://www.iob.in/Careers', homepage: 'https://www.iob.in/Careers', enabled: false,
    requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW',
    parserType: 'html_links', expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'exim_bank_careers', category: 'banking', name: 'Export-Import Bank of India Careers',
    url: 'https://www.eximbankindia.in/careers', homepage: 'https://www.eximbankindia.in/careers', enabled: false,
    requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW',
    parserType: 'html_links', expectedFields: ['service', 'detailsLink']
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

  // --- 7. NATIONAL FINANCIAL & DEVELOPMENT INSTITUTIONS ---
  {
    key: 'nabard_careers', category: 'banking',
    name: 'National Bank for Agriculture and Rural Development (NABARD)',
    url: 'https://www.nabard.org/careers-notices1.aspx', homepage: 'https://www.nabard.org/',
    enabled: false, requiresManualReview: true, status: 'PARSER_TESTED_PENDING_LIVE_RUN',
    parserType: 'html_links', expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'gic_careers', category: 'banking',
    name: 'General Insurance Corporation of India (GIC Re)',
    url: 'https://www.gicre.in/en/career-en', homepage: 'https://www.gicre.in/',
    enabled: false, requiresManualReview: true, status: 'PARSER_TESTED_PENDING_LIVE_RUN',
    parserType: 'html_links', expectedFields: ['service', 'detailsLink']
  },

  // --- 8. INSURANCE CORPORATIONS ---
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
    key: 'icmr_recruitment',
    category: 'medical_research',
    name: 'Indian Council of Medical Research (ICMR) Recruitment',
    url: 'https://recruitment.icmr.org.in/',
    homepage: 'https://www.icmr.gov.in/employment-opportunities',
    enabled: false,
    requiresManualReview: true,
    status: 'PARSER_TESTED_PENDING_LIVE_RUN',
    parserType: 'html_table',
    expectedFields: ['service', 'detailsLink', 'closingDate']
  },
  {
    key: 'isro_careers',
    category: 'central_scientific',
    name: 'Indian Space Research Organisation (ISRO) Careers',
    url: 'https://www.isro.gov.in/CareerOpportunities.html',
    homepage: 'https://www.isro.gov.in/ISRO_EN/Careers.html',
    enabled: false,
    requiresManualReview: true,
    status: 'NEEDS_MANUAL_REVIEW',
    parserType: 'html_links',
    expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'drdo_careers',
    category: 'central_defence_research',
    name: 'Defence Research and Development Organisation (DRDO) Careers',
    url: 'https://drdo.gov.in/drdo/en/how-can-i-join-drdo',
    homepage: 'https://drdo.gov.in/drdo/en',
    enabled: false,
    requiresManualReview: true,
    status: 'NEEDS_MANUAL_REVIEW',
    parserType: 'html_links',
    expectedFields: ['service', 'detailsLink']
  },
  {
    key: 'ncs_govt_jobs',
    category: 'central_employment_portal',
    name: 'National Career Service - Government Job Vacancies Directory',
    url: 'https://www.ncs.gov.in/pages/govt-job-vacancies.aspx',
    homepage: 'https://www.ncs.gov.in/',
    enabled: false,
    requiresManualReview: true,
    status: 'NEEDS_MANUAL_REVIEW',
    parserType: 'html_table',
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
  },
  { key: 'indian_coast_guard', category: 'central_government', name: 'Indian Coast Guard Recruitment', url: 'https://indiancoastguard.gov.in/recruitment', homepage: 'https://indiancoastguard.gov.in/', enabled: false, requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW', parserType: 'html_links', expectedFields: ['service', 'detailsLink'] },
  { key: 'capf_crpf', category: 'central_government', name: 'Central Reserve Police Force Recruitment', url: 'https://rect.crpf.gov.in/', homepage: 'https://rect.crpf.gov.in/', enabled: false, requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW', parserType: 'html_links', expectedFields: ['service', 'detailsLink'] },
  { key: 'csir_careers', category: 'central_government', name: 'Council of Scientific and Industrial Research Careers', url: 'https://recruitment.csir.res.in/', homepage: 'https://www.csir.res.in/', enabled: false, requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW', parserType: 'html_links', expectedFields: ['service', 'detailsLink'] },
  { key: 'icar_asrb', category: 'central_government', name: 'Agricultural Scientists Recruitment Board', url: 'https://www.asrb.org.in/', homepage: 'https://www.asrb.org.in/', enabled: false, requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW', parserType: 'html_links', expectedFields: ['service', 'detailsLink'] },
  { key: 'aiims_exams', category: 'central_government', name: 'AIIMS Recruitment Examinations', url: 'https://www.aiimsexams.ac.in/', homepage: 'https://www.aiimsexams.ac.in/', enabled: false, requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW', parserType: 'html_links', expectedFields: ['service', 'detailsLink'] },
  { key: 'central_univ_cutn', category: 'central_government', name: 'Central University of Tamil Nadu Recruitment', url: 'https://www.cutn.ac.in/', homepage: 'https://www.cutn.ac.in/', enabled: false, requiresManualReview: true, status: 'NEEDS_MANUAL_REVIEW', parserType: 'html_links', expectedFields: ['service', 'detailsLink'] },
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
  enabled: false,
  parserType: 's3waas_recruitment_table',
  sourceType: 's3waas_recruitment_table',
  expectedFields: ['service', 'openingDate', 'closingDate', 'detailsLink']
}));


// State PSC directory cross-checked against the official UPSC State PSC directory.
// These entries are deliberately disabled until each portal's live recruitment page,
// parser, domain policy and sample-notice extraction pass source-specific validation.
export const STATE_PSC_DIRECTORY_SOURCES = [
  ['arunachal_psc', 'Arunachal Pradesh Public Service Commission', 'https://appsc.gov.in/'],
  ['andhra_psc', 'Andhra Pradesh Public Service Commission', 'https://psc.ap.gov.in/'],
  ['apsc_assam', 'Assam Public Service Commission', 'https://apsc.nic.in/'],
  ['bpsc', 'Bihar Public Service Commission', 'https://bpsc.bihar.gov.in/'],
  ['cgpsc', 'Chhattisgarh Public Service Commission', 'https://psc.cg.gov.in/'],
  ['gpsc_goa', 'Goa Public Service Commission', 'https://gpsc.goa.gov.in/'],
  ['gpsc_gujarat', 'Gujarat Public Service Commission', 'https://gpsc.gujarat.gov.in/'],
  ['hpsc', 'Haryana Public Service Commission', 'https://hpsc.gov.in/'],
  ['hppsc', 'Himachal Pradesh Public Service Commission', 'https://hppsc.hp.gov.in/'],
  ['jkpsc', 'Jammu and Kashmir Public Service Commission', 'https://jkpsc.nic.in/'],
  ['jpsc', 'Jharkhand Public Service Commission', 'https://www.jpsc.gov.in/'],
  ['kpsc', 'Karnataka Public Service Commission', 'https://kpsc.kar.nic.in/'],
  ['kerala_psc', 'Kerala Public Service Commission', 'https://www.keralapsc.gov.in/'],
  ['mppsc', 'Madhya Pradesh Public Service Commission', 'https://mppsc.mp.gov.in/'],
  ['mpsc', 'Maharashtra Public Service Commission', 'https://mpsc.gov.in/'],
  ['mpsc_manipur', 'Manipur Public Service Commission', 'https://mpscmanipur.gov.in/'],
  ['mpsc_meghalaya', 'Meghalaya Public Service Commission', 'https://mpsc.meghalaya.gov.in/'],
  ['mpsc_mizoram', 'Mizoram Public Service Commission', 'https://mpsc.mizoram.gov.in/'],
  ['npsc', 'Nagaland Public Service Commission', 'https://npsc.nagaland.gov.in/'],
  ['opsc', 'Odisha Public Service Commission', 'https://www.opsc.gov.in/'],
  ['ppsc', 'Punjab Public Service Commission', 'https://www.ppsc.gov.in/'],
  ['rpsc', 'Rajasthan Public Service Commission', 'https://rpsc.rajasthan.gov.in/'],
  ['spsc_sikkim', 'Sikkim Public Service Commission', 'https://spsc.sikkim.gov.in/'],
  ['tgpsc', 'Telangana Public Service Commission', 'https://www.tgpsc.gov.in/'],
  ['tpsc_tripura', 'Tripura Public Service Commission', 'https://tpsc.tripura.gov.in/'],
  ['uppsc', 'Uttar Pradesh Public Service Commission', 'https://uppsc.up.nic.in/'],
  ['ukpsc', 'Uttarakhand Public Service Commission', 'https://psc.uk.gov.in/'],
  ['wbpsc', 'West Bengal Public Service Commission', 'https://psc.wb.gov.in/']
].map(([key, name, url]) => ({
  key: `state_psc_${key}`,
  category: 'state_psc',
  name,
  url,
  homepage: url,
  enabled: false,
  requiresManualReview: true,
  status: 'NEEDS_MANUAL_REVIEW',
  parserType: 'html_links',
  expectedFields: ['service', 'detailsLink']
}));

export const ALL_INGESTION_SOURCES = [
  ...OFFICIAL_EXAM_SOURCES.map((s) => ({
    ...s,
    coverageTier: s.coverageTier || 'national_state'
  })),
  ...STATE_PSC_DIRECTORY_SOURCES,
  ...TN_38_DISTRICT_SOURCES,
  // Keep every district department / local-body source addressable by the ingestion
  // lifecycle. These remain disabled until source-specific manual validation passes.
  ...DISTRICT_OFFICIAL_SOURCES_REGISTRY.map((source) => ({
    ...source,
    key: source.sourceKey,
    coverageTier: source.coverageTier || 'district_department'
  }))
];

export function getRegisteredIngestionSources({ includeDistricts = true } = {}) {
  return includeDistricts ? ALL_INGESTION_SOURCES : OFFICIAL_EXAM_SOURCES;
}

export function findRegisteredSourceByKey(sourceKey) {
  const cleanKey = String(sourceKey || '').trim();
  if (!cleanKey) return null;

  // Prefer the canonical district registry over the legacy collectorate alias.
  // Both currently share a source key, but only the canonical entry carries
  // per-district parser controls such as scanLatestNews.
  const canonicalDistrictSource = DISTRICT_OFFICIAL_SOURCES_REGISTRY.find(
    (source) => source.sourceKey === cleanKey
  );
  if (canonicalDistrictSource) {
    return {
      ...canonicalDistrictSource,
      key: canonicalDistrictSource.sourceKey,
      coverageTier: canonicalDistrictSource.coverageTier || 'district_department'
    };
  }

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
