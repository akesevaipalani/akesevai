// Read-only coverage report for AK E-Sevai recruitment source registry.
// Counts registered sources separately from enabled/verified ingestion coverage.
import { OFFICIAL_EXAM_SOURCES, STATE_PSC_DIRECTORY_SOURCES, TN_38_DISTRICT_SOURCES } from './sourcesConfig.js';
import { DISTRICT_DEPARTMENT_TYPES, TAMIL_NADU_38_DISTRICTS, DISTRICT_OFFICIAL_SOURCES_REGISTRY } from './districtSourcesInventory.js';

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
  const enabledDistrict = TN_38_DISTRICT_SOURCES.filter((source) => source.enabled === true);
  return {
    generatedAt: new Date().toISOString(),
    scope: 'registered-source-inventory; not proof of live scraper success',
    india: {
      registeredNationalAndStateSources: OFFICIAL_EXAM_SOURCES.length + STATE_PSC_DIRECTORY_SOURCES.length,
      enabledNationalAndStateSources: enabledNational.length,
      registeredStatePscSources: OFFICIAL_EXAM_SOURCES.filter((source) => /psc/i.test(source.key) || source.category === 'tnpsc').length + STATE_PSC_DIRECTORY_SOURCES.length,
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
      disabledSourceRecords: registered.filter((source) => source.enabled !== true).length
    }
  };
}
