// Read-only coverage report for AK E-Sevai recruitment source registry.
// Counts registered sources separately from enabled/verified ingestion coverage.
import { OFFICIAL_EXAM_SOURCES, STATE_PSC_DIRECTORY_SOURCES, TN_38_DISTRICT_SOURCES } from './sourcesConfig.js';
import { DISTRICT_DEPARTMENT_TYPES, TAMIL_NADU_38_DISTRICTS, DISTRICT_OFFICIAL_SOURCES_REGISTRY } from './districtSourcesInventory.js';

const SCRAPER_WIRED_SOURCE_KEYS = new Set([
  'tnpsc', 'tnusrb', 'trb_tn', 'mrb_tn', 'tnrd_recruitment', 'ibps', 'sbi_careers', 'rbi_vacancies',
  'upsc_active', 'ssc_notices', 'rrb_chennai', 'india_post_gds', 'indian_army',
  'indian_navy', 'indian_airforce', 'ctet_cbse', 'kvs_delhi', 'lic_careers',
  'niacl_careers', 'bel_psu', 'bhel_psu', 'isro_careers', 'drdo_careers', 'ncs_govt_jobs', 'nabard_careers', 'gic_careers', 'canara_bank_careers', 'union_bank_careers', 'indian_bank_careers', 'central_bank_careers', 'bank_of_india_careers', 'iob_careers', 'exim_bank_careers', 'indian_coast_guard', 'capf_crpf', 'csir_careers', 'icar_asrb', 'aiims_exams', 'central_univ_cutn',
  ...STATE_PSC_DIRECTORY_SOURCES.map((source) => source.key)
]);

function isScraperWiredSource(source) {
  const key = String(source?.key || source?.sourceKey || '').trim();
  return SCRAPER_WIRED_SOURCE_KEYS.has(key) || Boolean(source?.districtId) || key.startsWith('dist_') || key.startsWith('corp_');
}

export function buildRecruitmentCoverageReport() {
  const registered = [...OFFICIAL_EXAM_SOURCES, ...STATE_PSC_DIRECTORY_SOURCES, ...TN_38_DISTRICT_SOURCES, ...DISTRICT_OFFICIAL_SOURCES_REGISTRY];
  const byDepartment = DISTRICT_DEPARTMENT_TYPES.map((department) => {
    const sources = DISTRICT_OFFICIAL_SOURCES_REGISTRY.filter((source) => source.departmentId === department.id);
    return {
      departmentId: department.id,
      departmentNameEn: department.nameEn,
      registeredSources: sources.length,
      enabledSources: sources.filter((source) => source.enabled === true && source.requiresManualReview !== true).length,
      needsManualReview: sources.filter((source) => source.requiresManualReview === true || source.status === 'NEEDS_MANUAL_REVIEW').length
    };
  });
  const localBodyIds = new Set(['panchayat_union', 'village_panchayats', 'municipal_corporation', 'municipality', 'town_panchayat']);
  const localBodySources = DISTRICT_OFFICIAL_SOURCES_REGISTRY.filter((source) => localBodyIds.has(source.departmentId));
  const enabledNational = OFFICIAL_EXAM_SOURCES.filter((source) => source.enabled === true);
  const allRegistered = [...OFFICIAL_EXAM_SOURCES, ...STATE_PSC_DIRECTORY_SOURCES, ...TN_38_DISTRICT_SOURCES];
  const scraperWiredSources = allRegistered.filter(isScraperWiredSource);
  const enabledScraperSources = scraperWiredSources.filter((source) => source.enabled === true && source.requiresManualReview !== true);
  const enabledDistrict = TN_38_DISTRICT_SOURCES.filter((source) => source.enabled === true);
  return {
    generatedAt: new Date().toISOString(),
    scope: 'registered-source-inventory-and-code-wiring; not proof of live scraper success',
    india: {
      registeredNationalAndStateSources: OFFICIAL_EXAM_SOURCES.length + STATE_PSC_DIRECTORY_SOURCES.length,
      enabledNationalAndStateSources: enabledNational.length,
      scraperWiredSources: scraperWiredSources.length,
      enabledScraperSources: enabledScraperSources.length,
      registeredWithoutScraper: allRegistered.filter((source) => !isScraperWiredSource(source)).length,
      enabledWithoutScraper: allRegistered.filter((source) => source.enabled === true && !isScraperWiredSource(source)).length,
      manualReviewSources: allRegistered.filter((source) => source.requiresManualReview === true || source.status === 'NEEDS_MANUAL_REVIEW').length,
      registeredStatePscSources: OFFICIAL_EXAM_SOURCES.filter((source) => source.category === 'tnpsc').length + STATE_PSC_DIRECTORY_SOURCES.length,
      enabledStatePscSources: STATE_PSC_DIRECTORY_SOURCES.filter((source) => source.enabled === true).length,
      allStatePscCoverageVerified: false
    },
    tamilNadu: {
      districtsInMasterList: TAMIL_NADU_38_DISTRICTS.length,
      enabledCollectorateScraperSources: enabledDistrict.length,
      departmentTypes: DISTRICT_DEPARTMENT_TYPES.length,
      departmentSourceRecords: DISTRICT_OFFICIAL_SOURCES_REGISTRY.length,
      enabledDepartmentSources: DISTRICT_OFFICIAL_SOURCES_REGISTRY.filter((source) => source.enabled === true && source.requiresManualReview !== true).length,
      localBodySourceRecords: localBodySources.length,
      enabledLocalBodySources: localBodySources.filter((source) => source.enabled === true && source.requiresManualReview !== true).length,
      departments: byDepartment
    },
    totals: {
      registeredSourceRecords: registered.length,
      enabledSourceRecords: registered.filter((source) => source.enabled === true).length,
      disabledSourceRecords: registered.filter((source) => source.enabled !== true).length,
      scraperWiredRecords: registered.filter(isScraperWiredSource).length,
      manualReviewRecords: registered.filter((source) => source.requiresManualReview === true || source.status === 'NEEDS_MANUAL_REVIEW').length
    }
  };
}

/** Summarizes persisted source-health telemetry without treating registry entries as live coverage. */
export function buildRuntimeSourceCoverageSummary(sourceHealthCards = []) {
  const cards = Array.isArray(sourceHealthCards) ? sourceHealthCards : [];
  const enabled = cards.filter((source) => source?.enabled === true);
  const disabled = cards.filter((source) => source?.enabled !== true);
  const liveVerified = enabled.filter((source) => source?.coverageStatus === 'live_verified' && source?.liveVerified === true);
  const reachableZeroItems = enabled.filter((source) => source?.coverageStatus === 'reachable_zero_items');
  const failedOrTimeout = enabled.filter((source) => source?.coverageStatus === 'failed_or_timeout');
  const neverRun = enabled.filter((source) => source?.coverageStatus === 'configured_not_live_verified' || source?.lastStatus === 'never_run');
  return {
    measuredAt: new Date().toISOString(),
    source: 'persisted_ingestion_source_health',
    totalRegistered: cards.length,
    enabled: enabled.length,
    disabled: disabled.length,
    liveVerified: liveVerified.length,
    reachableZeroItems: reachableZeroItems.length,
    failedOrTimeout: failedOrTimeout.length,
    neverRunOrUnverified: neverRun.length,
    liveVerifiedSourceKeys: liveVerified.map((source) => source.sourceKey),
    failedSourceKeys: failedOrTimeout.map((source) => source.sourceKey),
    unverifiedSourceKeys: neverRun.map((source) => source.sourceKey)
  };
}
