import { useState, useEffect, useMemo, useRef } from 'react';
import {
  BriefcaseBusiness,
  CalendarDays,
  GraduationCap,
  ExternalLink,
  FileText,
  Search,
  Download,
  Trash2,
  Plus,
  X,
  Check,
  ShieldAlert,
  Landmark,
  RefreshCw,
  Clock,
  Building2,
  Award,
  Sparkles,
  Train,
  Shield,
  Stethoscope,
  BookOpen,
  Cpu,
  Flame,
  CheckCircle2,
  AlertCircle,
  Calendar,
  Hourglass,
  CheckCircle,
  XCircle,
  Info,
  Pencil,
  History,
  Archive,
  RotateCcw
} from 'lucide-react';
import {
  fetchNotificationsCloud,
  fetchNotificationsResultCloud,
  saveNotificationCloud,
  deleteNotificationResultCloud,
  archiveNotificationResultCloud,
  restoreNotificationResultCloud,
  syncBankingNotificationsCloud,
  subscribeNotificationsCloud,
  fetchPendingNotificationsResultCloud,
  fetchQuarantinedNotificationsResultCloud,
  fetchRejectedNotificationsResultCloud,
  resolveQuarantinedEvidenceCloud,
  fetchNotificationRevisionsCloud,
  fetchIngestionStatusResultCloud,
  fetchSourceHealthDetailCloud,
  retrySourceHealthCloud,
  approveNotificationResultCloud,
  rejectNotificationResultCloud,
  triggerIngestionJobCloud
} from '../utils/dataService';
import { INITIAL_NOTIFICATIONS } from '../data/initialNotifications';
import {
  getKolkataToday,
  calculateApplicationStatus,
  calculateExamStatus,
  formatDisplayDate,
  validateNotificationDateForm,
  enrichNotificationWithDateStatus,
  parseDateToComponents,
  getNotificationUiLabels,
  normalizeLanguage,
  isSafeHttpUrl,
  isSafeHttpsUrl,
  isSafePdfPathnameUrl,
  isGenericRootHomepage,
  isGenericNoticeListingUrl,
  evaluateDirectApplyUrlPolicy,
  evaluateOfficialNoticeDetailsUrlPolicy,
  deduplicateNotificationsById,
  formatVerificationReason,
  formatVerificationReasonsList,
  formatAdminMutationError,
  syncLegacyGenericDetailsLink,
  resolveModalNotificationCategory,
  computeAdminDashboardCounts,
  createRequestVersionTracker,
  createInFlightActionLock,
  createAdminSyncSession,
  applyPublishedPollResponse,
  executeAdminPublishedRefresh,
  commitAdminQueuesResult,
  commitApprovedNotification,
  commitRejectedNotification,
  commitDeletedNotification,
  commitSavedNotification,
  commitRemediatedQuarantine,
  executeAdminManualSync,
  executeAdminIngestionRun,
  resolveNotificationDateForSave,
  filterNotificationsForView,
  resolvePublicNotificationsApiStatus,
  applyPublicNotificationsPollResponse,
  executePublicNotificationsRefresh
} from '../utils/notificationDateHelper';

export function normalizeCategory(cat) {
  if (!cat) return 'all';
  const c = String(cat).toLowerCase().replace(/[^a-z]/g, '');
  if (c.includes('bank')) return 'banking';
  if (c.includes('upsc') || c.includes('central') || c.includes('ias')) return 'upsc';
  if (c.includes('ssc') || c.includes('cgl') || c.includes('chsl')) return 'ssc';
  if (c.includes('rail') || c.includes('rrb') || c.includes('rrc')) return 'railway';
  if (c.includes('tnpsc') || c.includes('state') || c.includes('vao')) return 'tnpsc';
  if (c.includes('police') || c.includes('defence') || c.includes('army') || c.includes('tnusrb')) return 'police_defence';
  if (c.includes('teach') || c.includes('trb') || c.includes('tet') || c.includes('school')) return 'teaching';
  if (c.includes('med') || c.includes('nurse') || c.includes('mrb') || c.includes('doctor') || c.includes('health') || c.includes('hospital')) return 'medical';
  if (c.includes('enter') || c.includes('entrance') || c.includes('jee') || c.includes('neet') || c.includes('cuet') || c.includes('gate') || c.includes('tancet')) return 'entrance';
  if (c.includes('psu') || c.includes('iocl') || c.includes('ongc') || c.includes('bhel') || c.includes('tneb') || c.includes('tech')) return 'psu';
  if (c.includes('other')) return 'other';
  return cat;
}

// Category Configuration with Icons & Colors
const CATEGORY_CONFIG = {
  all: { label: 'அனைத்து தேர்வுகள் (All)', icon: Sparkles, color: '#3b82f6', bg: '#eff6ff' },
  banking: { label: 'வங்கி & நிதி (Banking)', icon: Landmark, color: '#0284c7', bg: '#f0f9ff' },
  upsc: { label: 'மத்திய அரசு (UPSC / Central)', icon: Building2, color: '#7c3aed', bg: '#f5f3ff' },
  ssc: { label: 'பணியாளர் தேர்வாணையம் (SSC)', icon: BriefcaseBusiness, color: '#d97706', bg: '#fffbeb' },
  railway: { label: 'ரயில்வே (Railway / RRB)', icon: Train, color: '#dc2626', bg: '#fef2f2' },
  tnpsc: { label: 'தமிழ்நாடு அரசு (TNPSC / State)', icon: Award, color: '#16a34a', bg: '#f0fdf4' },
  police_defence: { label: 'காவல்துறை / ராணுவம் (Police & Defence)', icon: Shield, color: '#0f766e', bg: '#f0fdfa' },
  teaching: { label: 'ஆசிரியர் பணி (Teaching & TET)', icon: BookOpen, color: '#9333ea', bg: '#faf5ff' },
  medical: { label: 'மருத்துவம் & நர்சிங் (Medical & Health)', icon: Stethoscope, color: '#e11d48', bg: '#fff1f2' },
  entrance: { label: 'நுழைவுத் தேர்வுகள் (Entrance Exams)', icon: GraduationCap, color: '#4f46e5', bg: '#eef2ff' },
  psu: { label: 'பொதுத்துறை & தொழில்முறை (PSU & Technical)', icon: Cpu, color: '#0284c7', bg: '#f0f9ff' },
  other: { label: 'பிற தேர்வுகள் (Other Govt Jobs)', icon: Sparkles, color: '#64748b', bg: '#f8fafc' }
};

export default function NotificationTables({ forceAdmin, lang = 'ta' }) {
  const isAdmin = forceAdmin === true;
  const resolvedLang = normalizeLanguage(lang);
  const ui = getNotificationUiLabels(resolvedLang);
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active_app' | 'upcoming_exams' | 'app_closed' | 'exam_completed' | 'updates'
  const [autoHideExpired, setAutoHideExpired] = useState(false);
  // H-1: Never seed Admin mode with static INITIAL_NOTIFICATIONS — load real backend DB records instead
  const [notifications, setNotifications] = useState(() => (isAdmin ? [] : INITIAL_NOTIFICATIONS));
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(true);
  const [notificationsFetchError, setNotificationsFetchError] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');

  const EMPTY_FORM = {
    id: '',
    category: 'banking',
    organization: '',
    service: '',
    postName: '',
    qualification: '',
    ageLimit: '18 - 30 Years',
    posts: '',
    openingDate: '',
    closingDate: '',
    admitCardDate: '',
    examDate: '',
    resultDate: '',
    resultUrl: '',
    lifecycleStatus: '',
    notificationDate: '',
    applicationFee: '₹100',
    officialNotificationNumber: '',
    officialPdfUrl: '',
    officialNotificationUrl: '',
    detailsLink: '',
    applyLink: '',
    importantDetails: '',
    auditNote: '',
    ingestionStatus: 'published'
  };

  // Admin Create / Edit & Verify / Quarantine Remediation Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [modalMode, setModalMode] = useState('create'); // 'create' | 'edit' | 'remediate'
  const [editingNotification, setEditingNotification] = useState(null);
  const [confirmRemediation, setConfirmRemediation] = useState(false);
  const [modalSubmitError, setModalSubmitError] = useState('');
  const [modalSubmitReasons, setModalSubmitReasons] = useState([]);
  const [isSavingModal, setIsSavingModal] = useState(false);
  const [formData, setFormData] = useState(EMPTY_FORM);

  const today = useMemo(() => getKolkataToday(), []);

  // Admin Ingestion, Quarantine, Rejected & Telemetry States (H-R1 / M-R1)
  const [pendingNotifications, setPendingNotifications] = useState([]);
  const [quarantinedNotifications, setQuarantinedNotifications] = useState([]);
  const [rejectedNotifications, setRejectedNotifications] = useState([]);
  const [queueStates, setQueueStates] = useState(() => ({
    pending: { status: isAdmin ? 'loading' : 'idle', authExpired: false, error: '' },
    quarantined: { status: isAdmin ? 'loading' : 'idle', authExpired: false, error: '' },
    rejected: { status: isAdmin ? 'loading' : 'idle', authExpired: false, error: '' },
    telemetry: { status: isAdmin ? 'loading' : 'idle', authExpired: false, error: '' }
  }));
  const [adminActionError, setAdminActionError] = useState('');
  const [showPendingQueue, setShowPendingQueue] = useState(false);
  const [pendingQueueTab, setPendingQueueTab] = useState('all'); // 'all' | 'new_pending' | 'date_corrections'
  const [showQuarantineQueue, setShowQuarantineQueue] = useState(false);
  const [showRejectedQueue, setShowRejectedQueue] = useState(false);
  const [showTelemetryPanel, setShowTelemetryPanel] = useState(false);
  const [ingestionTelemetry, setIngestionTelemetry] = useState(null);
  const [ingestionReport, setIngestionReport] = useState(null);
  const [expandedAuditId, setExpandedAuditId] = useState(null);
  const [auditDetailsById, setAuditDetailsById] = useState({});
  // Interactive Source Health Dashboard & Clickable Source Detail State
  const [sourceHealthFilter, setSourceHealthFilter] = useState('all'); // 'all' | 'failed' | 'ok' | 'disabled' | 'national_state' | 'tn_district_38'
  const [sourceHealthQuery, setSourceHealthQuery] = useState('');
  const [selectedSourceKey, setSelectedSourceKey] = useState('');
  const selectedSourceKeyRef = useRef('');
  const [sourceDetailState, setSourceDetailState] = useState({ loading: false, error: '', data: null });
  const [sourceRetryFeedback, setSourceRetryFeedback] = useState(null); // { sourceKey, ok, message }
  const sourceDetailReqSeqRef = useRef(0);
  // M-202 / M-222: Unified generation-based sync session (published + queues) & per-item in-flight action lock
  const requestTrackerRef = useRef(null);
  if (!requestTrackerRef.current) {
    requestTrackerRef.current = createRequestVersionTracker();
  }
  const actionLockRef = useRef(null);
  if (!actionLockRef.current) {
    actionLockRef.current = createInFlightActionLock();
  }
  const syncSessionRef = useRef(null);
  if (!syncSessionRef.current) {
    syncSessionRef.current = createAdminSyncSession({
      tracker: requestTrackerRef.current,
      actionLock: actionLockRef.current
    });
  }
  const [inFlightActions, setInFlightActions] = useState({});

  // M-222: Ensure clean mount/unmount lifecycle so no async response updates state after unmount
  useEffect(() => {
    syncSessionRef.current = createAdminSyncSession({
      tracker: requestTrackerRef.current,
      actionLock: actionLockRef.current
    });
    return () => {
      syncSessionRef.current.dispose();
    };
  }, []);

  const loadAdminIngestionQueues = async () => {
    if (!isAdmin || syncSessionRef.current.isDisposed()) return { applied: false };
    const reqVersion = syncSessionRef.current.beginQueuesRequest();
    setQueueStates({
      pending: { status: 'loading', authExpired: false, error: '' },
      quarantined: { status: 'loading', authExpired: false, error: '' },
      rejected: { status: 'loading', authExpired: false, error: '' },
      telemetry: { status: 'loading', authExpired: false, error: '' }
    });

    const [pendingRes, quarantinedRes, rejectedRes, telemetryRes] = await Promise.all([
      fetchPendingNotificationsResultCloud().catch((err) => ({ ok: false, networkError: true, message: err?.message })),
      fetchQuarantinedNotificationsResultCloud().catch((err) => ({ ok: false, networkError: true, message: err?.message })),
      fetchRejectedNotificationsResultCloud().catch((err) => ({ ok: false, networkError: true, message: err?.message })),
      fetchIngestionStatusResultCloud().catch((err) => ({ ok: false, networkError: true, message: err?.message }))
    ]);

    // M-202 / M-222: Ignore stale or post-unmount queue responses if a newer refresh or mutation invalidated this generation
    if (syncSessionRef.current.isDisposed() || !requestTrackerRef.current.isLatest('queues', reqVersion)) {
      return { applied: false };
    }

    return commitAdminQueuesResult({
      session: syncSessionRef.current,
      reqVersion,
      pendingRes,
      quarantinedRes,
      rejectedRes,
      telemetryRes,
      lang: resolvedLang,
      setPendingNotifications,
      setQuarantinedNotifications,
      setRejectedNotifications,
      setIngestionTelemetry,
      setQueueStates
    });
  };

  // Load pending, quarantined, and source health telemetry when in Admin Mode
  useEffect(() => {
    loadAdminIngestionQueues();
  }, [isAdmin]);

  const refreshAdminNotifications = async () => {
    if (!isAdmin) return;
    await executeAdminPublishedRefresh({
      session: syncSessionRef.current,
      fetchNotificationsResult: () => fetchNotificationsResultCloud('all', 'all', { includeExpired: true, adminView: true }),
      lang: resolvedLang,
      setNotifications,
      setNotificationsFetchError,
      setIsLoadingNotifications,
      setAdminActionError
    });
  };

  const refreshAllAdminData = async () => {
    await Promise.all([refreshAdminNotifications(), loadAdminIngestionQueues()]);
  };

  const formatTelemetryTimestamp = (isoValue) => {
    if (!isoValue) return resolvedLang === 'en' ? 'Never checked' : 'இன்னும் சரிபார்க்கப்படவில்லை';
    const d = new Date(isoValue);
    if (Number.isNaN(d.getTime())) return String(isoValue);
    try {
      return d.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      }) + ' IST';
    } catch {
      return d.toLocaleString();
    }
  };

  const closeSourceDetailPanel = () => {
    sourceDetailReqSeqRef.current += 1;
    selectedSourceKeyRef.current = '';
    setSelectedSourceKey('');
    setSourceDetailState({ loading: false, error: '', data: null });
  };

  const handleOpenSourceDetail = async (sourceKey) => {
    const cleanKey = String(sourceKey || '').trim();
    if (!isAdmin || !cleanKey || syncSessionRef.current.isDisposed()) return;
    selectedSourceKeyRef.current = cleanKey;
    setSelectedSourceKey(cleanKey);
    const reqSeq = ++sourceDetailReqSeqRef.current;
    setSourceDetailState({ loading: true, error: '', data: null });
    try {
      const res = await fetchSourceHealthDetailCloud(cleanKey);
      if (
        syncSessionRef.current.isDisposed() ||
        sourceDetailReqSeqRef.current !== reqSeq ||
        selectedSourceKeyRef.current !== cleanKey
      ) {
        return;
      }
      if (res?.ok && res?.detail) {
        setSourceDetailState({ loading: false, error: '', data: res.detail });
      } else {
        setSourceDetailState({
          loading: false,
          error: res?.message || (resolvedLang === 'en' ? 'Unable to load source health details.' : 'ஆதார ஆரோக்கிய விவரங்களை ஏற்ற முடியவில்லை.'),
          data: null
        });
      }
    } catch (err) {
      if (
        syncSessionRef.current.isDisposed() ||
        sourceDetailReqSeqRef.current !== reqSeq ||
        selectedSourceKeyRef.current !== cleanKey
      ) {
        return;
      }
      setSourceDetailState({
        loading: false,
        error: err?.message || (resolvedLang === 'en' ? 'Failed to fetch source health details.' : 'ஆதார விவரங்களைப் பெற முடியவில்லை.'),
        data: null
      });
    }
  };

  const handleRetrySource = async (sourceKey) => {
    const cleanKey = String(sourceKey || '').trim();
    if (!isAdmin || !cleanKey || syncSessionRef.current.isDisposed()) return;
    const lockKey = `retry_source:${cleanKey}`;
    if (!actionLockRef.current.tryAcquire(lockKey, 'retry_source')) return;
    setInFlightActions(actionLockRef.current.snapshot());
    setAdminActionError('');
    setSourceRetryFeedback(null);
    try {
      const res = await retrySourceHealthCloud(cleanKey);
      if (syncSessionRef.current.isDisposed()) return;
      if (res?.success) {
        const succeeded = (res?.summary?.sourcesSucceeded || 0) > 0;
        const msg = res.message || (succeeded
          ? `✅ Source '${cleanKey}' retried successfully.`
          : `⚠️ Source '${cleanKey}' retry completed with failure.`);
        setSourceRetryFeedback({ sourceKey: cleanKey, ok: succeeded, message: msg });
        setSyncMessage(msg);
        await loadAdminIngestionQueues();
        // M-226-2: Read live ref so async completion never hijacks a different open source detail panel
        if (!syncSessionRef.current.isDisposed() && selectedSourceKeyRef.current === cleanKey) {
          await handleOpenSourceDetail(cleanKey);
        }
      } else {
        const formatted = formatAdminMutationError(res, resolvedLang);
        setSourceRetryFeedback({ sourceKey: cleanKey, ok: false, message: formatted.title });
        setAdminActionError(formatted.title);
      }
    } catch (err) {
      if (!syncSessionRef.current.isDisposed()) {
        const formatted = formatAdminMutationError(err, resolvedLang);
        setSourceRetryFeedback({ sourceKey: cleanKey, ok: false, message: formatted.title });
        setAdminActionError(formatted.title);
      }
    } finally {
      actionLockRef.current.release(lockKey);
      if (!syncSessionRef.current.isDisposed()) {
        setInFlightActions(actionLockRef.current.snapshot());
      }
    }
  };

  const sourceHealthDerivedCounts = useMemo(() => {
    const list = Array.isArray(ingestionTelemetry?.sourceHealth) ? ingestionTelemetry.sourceHealth : [];
    const enabled = list.filter((s) => s.enabled !== false);
    const disabled = list.filter((s) => s.enabled === false);
    const natState = list.filter((s) => s.coverageTier !== 'tn_district_38');
    const dist38 = list.filter((s) => s.coverageTier === 'tn_district_38');
    return {
      total: list.length,
      monitored: enabled.length,
      disabled: disabled.length,
      nationalStateTotal: natState.length,
      nationalStateEnabled: natState.filter((s) => s.enabled !== false).length,
      district38Total: dist38.length,
      district38Verified: dist38.filter((s) => s.lastStatus === 'ok').length,
      failed: enabled.filter((s) => s.lastStatus !== 'ok' && s.lastStatus !== 'never_run').length,
      ok: enabled.filter((s) => s.lastStatus === 'ok').length,
      neverRun: enabled.filter((s) => s.lastStatus === 'never_run').length
    };
  }, [ingestionTelemetry]);

  const filteredSourceHealth = useMemo(() => {
    const list = Array.isArray(ingestionTelemetry?.sourceHealth) ? ingestionTelemetry.sourceHealth : [];
    const q = sourceHealthQuery.trim().toLowerCase();
    return list.filter((sh) => {
      // M-226-3: Match backend dashboardSummary.failedOrTimeoutSources by excluding disabled sources from 'failed'
      if (sourceHealthFilter === 'failed' && (sh.enabled === false || sh.lastStatus === 'ok' || sh.lastStatus === 'never_run')) return false;
      if (sourceHealthFilter === 'ok' && (sh.enabled === false || sh.lastStatus !== 'ok')) return false;
      if (sourceHealthFilter === 'disabled' && sh.enabled !== false) return false;
      if (sourceHealthFilter === 'never_run' && (sh.enabled === false || sh.lastStatus !== 'never_run')) return false;
      if (sourceHealthFilter === 'national_state' && sh.coverageTier === 'tn_district_38') return false;
      if (sourceHealthFilter === 'tn_district_38' && sh.coverageTier !== 'tn_district_38') return false;
      if (!q) return true;
      return (
        String(sh.sourceKey || '').toLowerCase().includes(q) ||
        String(sh.sourceName || '').toLowerCase().includes(q) ||
        String(sh.category || '').toLowerCase().includes(q) ||
        String(sh.lastStatus || '').toLowerCase().includes(q)
      );
    });
  }, [ingestionTelemetry, sourceHealthFilter, sourceHealthQuery]);

  const handleApprovePending = async (id) => {
    // M-202: Synchronous per-item in-flight lock blocks rapid duplicate Approve clicks
    if (!actionLockRef.current.tryAcquire(id, 'approve')) return;
    setInFlightActions(actionLockRef.current.snapshot());
    setAdminActionError('');
    try {
      const res = await approveNotificationResultCloud(id);
      if (syncSessionRef.current.isDisposed()) return;
      if (res?.success === true) {
        const isMergedProposal = res?.mergedIntoParent === true;
        await commitApprovedNotification({
          session: syncSessionRef.current,
          id,
          fetchNotificationsResult: () => fetchNotificationsResultCloud('all', 'all', { includeExpired: true, adminView: true }),
          reloadQueues: loadAdminIngestionQueues,
          setPendingNotifications,
          setQuarantinedNotifications,
          setNotifications,
          setNotificationsFetchError,
          setSyncMessage,
          successMessage: isMergedProposal
            ? (resolvedLang === 'en'
              ? `✅ Corrigendum update approved and merged into published record (${res.parentId || 'parent'}). Previous values preserved in Audit History.`
              : `✅ திருத்த/புதுப்பிப்பு முன்மொழிவு அங்கீகரிக்கப்பட்டு நேரலை அறிவிப்பில் இணைக்கப்பட்டது (${res.parentId || 'parent'}). பழைய விவரங்கள் Audit History-ல் பாதுகாக்கப்பட்டன.`)
            : (resolvedLang === 'en'
              ? '✅ Notification approved and published to the live board.'
              : '✅ புதிய அறிவிப்பு வெற்றிகரமாக அங்கீகரிக்கப்பட்டு நேரலை தளத்தில் வெளியிடப்பட்டது!')
        });
        if (!syncSessionRef.current.isDisposed() && selectedSourceKeyRef.current) {
          handleOpenSourceDetail(selectedSourceKeyRef.current);
        }
      } else {
        const formatted = formatAdminMutationError(res, resolvedLang);
        setAdminActionError(formatted.title);
        alert(formatted.title);
      }
    } catch (e) {
      if (!syncSessionRef.current.isDisposed()) {
        const formatted = formatAdminMutationError(e, resolvedLang);
        setAdminActionError(formatted.title);
        alert(formatted.title);
      }
    } finally {
      actionLockRef.current.release(id);
      if (!syncSessionRef.current.isDisposed()) {
        setInFlightActions(actionLockRef.current.snapshot());
      }
    }
  };

  const handleRejectPending = async (id) => {
    if (actionLockRef.current.isLocked(id)) return;
    if (
      window.confirm(
        resolvedLang === 'en'
          ? 'Reject this notification and store it in rejection suppression memory?'
          : 'இந்த அறிவிப்பை நிராகரிக்க விரும்புகிறீர்களா? (Reject and store in suppression memory?)'
      )
    ) {
      // M-202: Synchronous per-item in-flight lock blocks rapid duplicate Reject clicks
      if (!actionLockRef.current.tryAcquire(id, 'reject')) return;
      setInFlightActions(actionLockRef.current.snapshot());
      setAdminActionError('');
      try {
        // H-R1 Part C / M-202 / M-222: Confirm backend success BEFORE mutating local queue state
        const res = await rejectNotificationResultCloud(id);
        if (syncSessionRef.current.isDisposed()) return;
        if (!res || !res.success) {
          const formatted = formatAdminMutationError(res, resolvedLang);
          setAdminActionError(formatted.title);
          alert(formatted.title);
          return;
        }
        commitRejectedNotification({
          session: syncSessionRef.current,
          id,
          reloadQueues: loadAdminIngestionQueues,
          setPendingNotifications,
          setQuarantinedNotifications,
          setSyncMessage,
          infoMessage: resolvedLang === 'en'
            ? 'ℹ️ Notification rejected and saved to Rejection Memory.'
            : 'ℹ️ அறிவிப்பு நிராகரிக்கப்பட்டு தற்காலிக நினைவகத்தில் (Rejection Memory) சேமிக்கப்பட்டது.'
        });
      } catch (e) {
        if (!syncSessionRef.current.isDisposed()) {
          const formatted = formatAdminMutationError(e, resolvedLang);
          setAdminActionError(formatted.title);
          alert(formatted.title);
        }
      } finally {
        actionLockRef.current.release(id);
        if (!syncSessionRef.current.isDisposed()) {
          setInFlightActions(actionLockRef.current.snapshot());
        }
      }
    }
  };

  const handleRunIngestion = async () => {
    setIsSyncing(true);
    setAdminActionError('');
    setSyncMessage(
      resolvedLang === 'en'
        ? '⏳ Scanning official portals for new notifications...'
        : '⏳ அனைத்து அரசு தளங்களிலும் புதிய அறிவிப்புகள் தானாகத் தேடப்படுகின்றன (Scanning official sources)...'
    );
    try {
      await executeAdminIngestionRun({
        session: syncSessionRef.current,
        triggerIngestionJob: () => triggerIngestionJobCloud(),
        reloadQueues: loadAdminIngestionQueues,
        lang: resolvedLang,
        setIngestionReport,
        setSyncMessage,
        setShowPendingQueue,
        setAdminActionError
      });
    } catch (err) {
      if (!syncSessionRef.current.isDisposed()) {
        const formatted = formatAdminMutationError(err, resolvedLang);
        setAdminActionError(formatted.title);
        setSyncMessage((resolvedLang === 'en' ? '⚠️ Scan error: ' : '⚠️ ஸ்கேன் பிழை: ') + err.message);
      }
    } finally {
      if (!syncSessionRef.current.isDisposed()) {
        setIsSyncing(false);
        setTimeout(() => {
          if (!syncSessionRef.current.isDisposed()) setSyncMessage('');
        }, 6000);
      }
    }
  };

  // M-2143-4: Resolve exact public backend API filter ('active_public' for active recruitments, 'results_published' for results, etc.)
  const publicApiStatus = useMemo(
    () => resolvePublicNotificationsApiStatus(statusFilter),
    [statusFilter]
  );
  const effectiveSubscriptionKey = isAdmin ? 'admin_all' : publicApiStatus;

  // Real-time MongoDB notifications subscription & safe read-only fetch on mount / view change
  useEffect(() => {
    let isMounted = true;

    if (isAdmin) {
      // H-1 / H-R1 / M-222: Admin fetches ALL published DB records under the unified 'published'
      // generation channel without seed fallback or auto-sync on mount; invalid token fails closed with 401.
      setIsLoadingNotifications(true);
      setNotificationsFetchError(null);

      const unsub = subscribeNotificationsCloud((res) => {
        if (!isMounted) return;
        applyPublishedPollResponse({
          session: syncSessionRef.current,
          res,
          lang: resolvedLang,
          setNotifications,
          setNotificationsFetchError,
          setIsLoadingNotifications
        });
      }, 300000, {
        includeExpired: true,
        adminView: true,
        detailed: true,
        onPollStart: () => syncSessionRef.current.beginPublishedRequest()
      });

      return () => {
        isMounted = false;
        syncSessionRef.current.invalidatePublished();
        unsub();
      };
    }

    // M-2143-4: Public users fetch strictly scoped backend views (default: status=active_public;
    // Results view: status=results_published) with race protection, safe error handling, and zero unverified seed fallback.
    setIsLoadingNotifications(true);
    setNotificationsFetchError(null);

    const unsub = subscribeNotificationsCloud((res) => {
      if (!isMounted) return;
      applyPublicNotificationsPollResponse({
        session: syncSessionRef.current,
        res,
        statusFilter: publicApiStatus,
        lang: resolvedLang,
        today,
        setNotifications,
        setNotificationsFetchError,
        setIsLoadingNotifications
      });
    }, 300000, {
      status: publicApiStatus,
      detailed: true,
      onPollStart: () => syncSessionRef.current.beginPublishedRequest()
    });

    return () => {
      isMounted = false;
      syncSessionRef.current.invalidatePublished();
      unsub();
    };
  }, [isAdmin, effectiveSubscriptionKey]);

  const handleManualSync = async () => {
    setIsSyncing(true);
    setSyncMessage('');
    setAdminActionError('');
    try {
      if (isAdmin) {
        await executeAdminManualSync({
          session: syncSessionRef.current,
          syncBankingNotifications: () => syncBankingNotificationsCloud(),
          fetchNotificationsResult: () => fetchNotificationsResultCloud('all', 'all', { includeExpired: true, adminView: true }),
          reloadQueues: loadAdminIngestionQueues,
          lang: resolvedLang,
          formatSyncSuccess: ui.syncSuccessAdmin,
          setSyncMessage,
          setNotifications,
          setNotificationsFetchError
        });
      } else {
        // M-2143-4: Public users strictly use read-only GET /api/notifications?status=<publicApiStatus> (default: active_public)
        await executePublicNotificationsRefresh({
          session: syncSessionRef.current,
          statusFilter,
          fetchNotificationsResult: (apiStatus) => fetchNotificationsResultCloud('all', apiStatus),
          lang: resolvedLang,
          today,
          setNotifications,
          setNotificationsFetchError,
          setIsLoadingNotifications,
          setSyncMessage,
          successMessage: ui.syncSuccessPublic,
          errorMessage: ui.syncError
        });
      }
    } catch (err) {
      if (!syncSessionRef.current.isDisposed()) {
        setSyncMessage(ui.syncError);
      }
    } finally {
      if (!syncSessionRef.current.isDisposed()) {
        setIsSyncing(false);
        setTimeout(() => {
          if (!syncSessionRef.current.isDisposed()) setSyncMessage('');
        }, 4500);
      }
    }
  };

  const handleDeleteNotification = async (id) => {
    if (actionLockRef.current.isLocked(id)) return;
    if (window.confirm(ui.deleteConfirm)) {
      // M-202: Synchronous per-item in-flight lock blocks rapid duplicate Delete clicks
      if (!actionLockRef.current.tryAcquire(id, 'delete')) return;
      setInFlightActions(actionLockRef.current.snapshot());
      setAdminActionError('');
      try {
        // H-R1 Part C / M-202 / M-222: Confirm backend success BEFORE removing from local list
        const res = await deleteNotificationResultCloud(id);
        if (syncSessionRef.current.isDisposed()) return;
        if (!res || !res.success) {
          const formatted = formatAdminMutationError(res, resolvedLang);
          setAdminActionError(formatted.title);
          alert(formatted.title);
          return;
        }
        commitDeletedNotification({
          session: syncSessionRef.current,
          id,
          reloadQueues: loadAdminIngestionQueues,
          setNotifications
        });
      } catch (err) {
        if (!syncSessionRef.current.isDisposed()) {
          const formatted = formatAdminMutationError(err, resolvedLang);
          setAdminActionError(formatted.title);
          alert(formatted.title);
        }
      } finally {
        actionLockRef.current.release(id);
        if (!syncSessionRef.current.isDisposed()) {
          setInFlightActions(actionLockRef.current.snapshot());
        }
      }
    }
  };

  const handleArchiveNotification = async (notif) => {
    const id = notif?.id;
    if (!id || actionLockRef.current.isLocked(id)) return;
    if (
      window.confirm(
        resolvedLang === 'en'
          ? 'Archive this notification non-destructively? Audit history and official URLs will be preserved.'
          : 'இந்த அறிவிப்பை காப்பகப்படுத்த (Archive) விரும்புகிறீர்களா? வரலாறு மற்றும் அதிகாரப்பூர்வ இணைப்புகள் பாதுகாக்கப்படும்.'
      )
    ) {
      if (!actionLockRef.current.tryAcquire(id, 'archive')) return;
      setInFlightActions(actionLockRef.current.snapshot());
      setAdminActionError('');
      try {
        const res = await archiveNotificationResultCloud(id, { reason: 'ADMIN_ARCHIVED' });
        if (syncSessionRef.current.isDisposed()) return;
        if (!res || !res.success) {
          const formatted = formatAdminMutationError(res, resolvedLang);
          setAdminActionError(formatted.title);
          alert(formatted.title);
          return;
        }
        const archivedItem = res.data?.notification || { ...notif, isArchived: true };
        setNotifications((prev) =>
          (Array.isArray(prev) ? prev : []).map((n) => (n.id === id ? { ...n, ...archivedItem, isArchived: true } : n))
        );
        setSyncMessage(
          resolvedLang === 'en'
            ? '📦 Notification archived non-destructively (history preserved).'
            : '📦 அறிவிப்பு பாதுகாப்பாக காப்பகப்படுத்தப்பட்டது (Audit history preserved).'
        );
        loadAdminIngestionQueues();
      } catch (err) {
        if (!syncSessionRef.current.isDisposed()) {
          const formatted = formatAdminMutationError(err, resolvedLang);
          setAdminActionError(formatted.title);
          alert(formatted.title);
        }
      } finally {
        actionLockRef.current.release(id);
        if (!syncSessionRef.current.isDisposed()) {
          setInFlightActions(actionLockRef.current.snapshot());
        }
      }
    }
  };

  const handleRestoreNotification = async (notif) => {
    const id = notif?.id;
    if (!id || actionLockRef.current.isLocked(id)) return;
    if (
      window.confirm(
        resolvedLang === 'en'
          ? 'Restore this archived notification? All audit history and official links will remain preserved.'
          : 'காப்பகத்தில் உள்ள இந்த அறிவிப்பை மீண்டும் மீட்டெடுக்க (Restore) விரும்புகிறீர்களா?'
      )
    ) {
      if (!actionLockRef.current.tryAcquire(id, 'restore')) return;
      setInFlightActions(actionLockRef.current.snapshot());
      setAdminActionError('');
      try {
        const res = await restoreNotificationResultCloud(id, { reason: 'ADMIN_RESTORED_FROM_ARCHIVE' });
        if (syncSessionRef.current.isDisposed()) return;
        if (!res || !res.success) {
          const formatted = formatAdminMutationError(res, resolvedLang);
          setAdminActionError(formatted.title);
          alert(formatted.title);
          return;
        }
        const restoredItem = res.data?.notification || { ...notif, isArchived: false };
        setNotifications((prev) =>
          (Array.isArray(prev) ? prev : []).map((n) => (n.id === id ? { ...n, ...restoredItem, isArchived: false } : n))
        );
        setSyncMessage(
          resolvedLang === 'en'
            ? '♻️ Notification restored from archive (audit history preserved).'
            : '♻️ அறிவிப்பு காப்பகத்திலிருந்து மீட்டெடுக்கப்பட்டது.'
        );
        loadAdminIngestionQueues();
      } catch (err) {
        if (!syncSessionRef.current.isDisposed()) {
          const formatted = formatAdminMutationError(err, resolvedLang);
          setAdminActionError(formatted.title);
          alert(formatted.title);
        }
      } finally {
        actionLockRef.current.release(id);
        if (!syncSessionRef.current.isDisposed()) {
          setInFlightActions(actionLockRef.current.snapshot());
        }
      }
    }
  };

  const openCreateModal = () => {
    setModalMode('create');
    setEditingNotification(null);
    setConfirmRemediation(false);
    setModalSubmitError('');
    setModalSubmitReasons([]);
    setFormData(EMPTY_FORM);
    setShowAddModal(true);
  };

  const populateModalFromItem = (item, mode) => {
    setModalMode(mode);
    setEditingNotification(item);
    setConfirmRemediation(false);
    setModalSubmitError('');
    setModalSubmitReasons([]);
    setFormData({
      id: item.id || '',
      // L-1: Map 'other' and unknown legacy categories explicitly to 'other' (never silently snapping to 'banking')
      category: resolveModalNotificationCategory(item.category, normalizeCategory),
      organization: item.organization || '',
      service: item.service || '',
      postName: item.postName || '',
      qualification: item.qualification || '',
      ageLimit: item.ageLimit || '18 - 30 Years',
      posts: item.posts || '',
      openingDate: item.openingDate || '',
      closingDate: item.closingDate || '',
      admitCardDate: item.admitCardDate || '',
      examDate: item.examDate || '',
      resultDate: item.resultDate || '',
      resultUrl: item.resultUrl || item.verifiedResultLink || '',
      lifecycleStatus: item.lifecycleStatus || '',
      notificationDate: item.notificationDate || '',
      applicationFee: item.applicationFee || '',
      officialNotificationNumber: item.officialNotificationNumber || item.notificationNo || '',
      // L-202: Strict URL pathname PDF detection (never match query-string ?file=notice.pdf)
      officialPdfUrl: item.officialPdfUrl || (isSafePdfPathnameUrl(item.detailsLink) ? item.detailsLink : ''),
      officialNotificationUrl: item.officialNotificationUrl || '',
      detailsLink: item.detailsLink || '',
      applyLink: item.applyLink || '',
      importantDetails: item.importantDetails || '',
      auditNote: item.auditNote || '',
      ingestionStatus: item.ingestionStatus || 'published'
    });
    setShowAddModal(true);
  };

  const openEditVerifyModal = (notif) => populateModalFromItem(notif, 'edit');
  const openRemediateModal = (qItem) => populateModalFromItem(qItem, 'remediate');

  const toggleAuditTrail = async (notif) => {
    if (expandedAuditId === notif.id) {
      setExpandedAuditId(null);
      return;
    }
    setExpandedAuditId(notif.id);
    if (!auditDetailsById[notif.id]) {
      try {
        const res = await fetchNotificationRevisionsCloud(notif.id);
        if (!syncSessionRef.current.isDisposed() && res?.success) {
          setAuditDetailsById((prev) => ({ ...prev, [notif.id]: res }));
        }
      } catch (_) {}
    }
  };

  // Form Validation Preview for Admin (5 dates in IST + shared Apply URL policy + legacy generic detailsLink check)
  const adminValidation = useMemo(() => {
    return validateNotificationDateForm(formData.openingDate, formData.closingDate, formData.examDate, {
      lang: resolvedLang,
      admitCardDate: formData.admitCardDate,
      resultDate: formData.resultDate
    });
  }, [formData.openingDate, formData.closingDate, formData.examDate, formData.admitCardDate, formData.resultDate, resolvedLang]);

  const isLegacyGenericDetailsLink = useMemo(() => {
    const details = String(formData.detailsLink || '').trim();
    return Boolean(modalMode === 'edit' && details && isGenericNoticeListingUrl(details));
  }, [modalMode, formData.detailsLink]);

  const modalEvidenceWarnings = useMemo(() => {
    const warnings = [];
    const details = String(formData.detailsLink || '').trim();
    const apply = String(formData.applyLink || '').trim();
    const pdf = String(formData.officialPdfUrl || '').trim();
    const noticeNo = String(formData.officialNotificationNumber || '').trim();
    if (!String(formData.organization || '').trim()) {
      warnings.push(formatVerificationReason('MISSING_ISSUING_DEPARTMENT', resolvedLang));
    }
    // L-R2: Use shared detailsLink policy aligned with backend validation
    const detailsPolicy = evaluateOfficialNoticeDetailsUrlPolicy(details);
    if (!detailsPolicy.valid) {
      warnings.push(formatVerificationReason(detailsPolicy.reason, resolvedLang));
    }
    // M-1: Use the exact shared Apply URL policy aligned with backend validation
    const applyPolicy = evaluateDirectApplyUrlPolicy(apply);
    if (!applyPolicy.valid) {
      warnings.push(formatVerificationReason(applyPolicy.reason, resolvedLang));
    }
    // L-R2: Strict pathname-only PDF detection (query string ?x=fake.pdf never counts as PDF)
    if (!isSafePdfPathnameUrl(pdf) && !isSafePdfPathnameUrl(details)) {
      warnings.push(formatVerificationReason('MISSING_OFFICIAL_SOURCE_EVIDENCE', resolvedLang));
    }
    if (!noticeNo || noticeNo.length < 3 || !/\d/.test(noticeNo)) {
      warnings.push(
        resolvedLang === 'en'
          ? 'Valid Official Notification Number containing digits (e.g. Advt. 08/2026) is required.'
          : 'எண்கள் கொண்ட அதிகாரப்பூர்வ அறிவிப்பு எண் தேவை (உதா: Advt. 08/2026).'
      );
    }
    return warnings;
  }, [formData.organization, formData.detailsLink, formData.applyLink, formData.officialPdfUrl, formData.officialNotificationNumber, resolvedLang]);

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    if (!formData.service.trim()) return;
    setModalSubmitError('');
    setModalSubmitReasons([]);

    if (!adminValidation.isValid) {
      setModalSubmitError(adminValidation.errors.join(' | '));
      return;
    }

    if (modalMode === 'remediate' && !confirmRemediation) {
      setModalSubmitError(formatVerificationReason('ADMIN_CONFIRMATION_REQUIRED', resolvedLang));
      return;
    }

    const basePayload = {
      category: formData.category,
      organization: formData.organization.trim(),
      service: formData.service.trim(),
      postName: (formData.postName || formData.service).trim(),
      qualification: (formData.qualification || 'Refer Official Notification').trim(),
      ageLimit: (formData.ageLimit || 'Refer Official Notification').trim(),
      posts: (formData.posts || 'Refer Official Notification').trim(),
      openingDate: (formData.openingDate || '').trim(),
      closingDate: (formData.closingDate || '').trim(),
      admitCardDate: (formData.admitCardDate || '').trim(),
      examDate: (formData.examDate || '').trim(),
      resultDate: (formData.resultDate || '').trim(),
      resultUrl: (formData.resultUrl || '').trim(),
      lifecycleStatus: (formData.lifecycleStatus || '').trim(),
      applicationFee: (formData.applicationFee || 'Refer Official Notification').trim(),
      // L-203: Never fabricate notificationDate from runtime today when dates are missing
      notificationDate: resolveNotificationDateForSave({ modalMode, formData, editingNotification }),
      importantDetails: (formData.importantDetails || '').trim(),
      officialNotificationNumber: (formData.officialNotificationNumber || '').trim(),
      notificationNo: (formData.officialNotificationNumber || '').trim(),
      officialPdfUrl: (formData.officialPdfUrl || '').trim(),
      officialNotificationUrl: (formData.officialNotificationUrl || '').trim(),
      detailsLink: (formData.detailsLink || '').trim(),
      applyLink: (formData.applyLink || '').trim(),
      auditNote: (formData.auditNote || '').trim()
    };

    setIsSavingModal(true);
    try {
      if (modalMode === 'remediate' && editingNotification?.id) {
        const res = await resolveQuarantinedEvidenceCloud(editingNotification.id, {
          ...basePayload,
          confirmRemediation: true
        });
        if (syncSessionRef.current.isDisposed()) return;
        if (!res || !res.success) {
          const formattedErr = formatAdminMutationError(res, resolvedLang);
          setModalSubmitError(formattedErr.title);
          setModalSubmitReasons(formattedErr.reasons);
          return;
        }
        commitRemediatedQuarantine({
          session: syncSessionRef.current,
          id: editingNotification.id,
          reloadQueues: loadAdminIngestionQueues,
          setQuarantinedNotifications,
          setShowPendingQueue
        });
        setSyncMessage(res.message || '✅ Quarantined record remediated and moved to Pending Review (not published).');
        setShowAddModal(false);
        setFormData(EMPTY_FORM);
        setEditingNotification(null);
        setConfirmRemediation(false);
        return;
      }

      const notifPayload = {
        ...basePayload,
        id: modalMode === 'edit' && editingNotification?.id ? editingNotification.id : `notif-${Date.now()}`,
        // Never silently auto-publish pending_review records during evidence verification edits
        ingestionStatus: modalMode === 'edit'
          ? (editingNotification?.ingestionStatus || 'published')
          : 'pending_review',
        source: modalMode === 'edit' ? (editingNotification?.source || 'Official Govt Portal') : 'Verified Admin Entry',
        isNew: modalMode === 'edit' ? Boolean(editingNotification?.isNew) : true
      };

      const res = await saveNotificationCloud(notifPayload);
      if (syncSessionRef.current.isDisposed()) return;
      if (!res || !res.success) {
        const formattedErr = formatAdminMutationError(res, resolvedLang);
        setModalSubmitError(formattedErr.title);
        setModalSubmitReasons(formattedErr.reasons);
        return;
      }

      const savedDoc = res.notification || res;
      commitSavedNotification({
        session: syncSessionRef.current,
        savedDoc,
        reloadQueues: loadAdminIngestionQueues,
        setNotifications,
        setShowPendingQueue
      });

      const vInfo = res.verification;
      if (vInfo?.isVerified) {
        setSyncMessage(`✅ Saved & Verified by ${vInfo.verifiedBy || 'admin'} (${savedDoc.ingestionStatus}).`);
      } else if (vInfo?.evidenceReady && savedDoc.ingestionStatus === 'pending_review') {
        setSyncMessage('✅ Evidence verified and saved to Pending Review. Use Approve in Pending Queue for final publication.');
      } else {
        const formattedGaps = formatVerificationReasonsList(vInfo?.reasons || [], resolvedLang).map((r) => r.label);
        const gaps = formattedGaps.length > 0 ? formattedGaps.join('; ') : 'Verification evidence incomplete';
        setSyncMessage(`ℹ️ Saved (${savedDoc.ingestionStatus}), still requires evidence before Apply CTA activates: ${gaps}`);
      }

      setShowAddModal(false);
      setFormData(EMPTY_FORM);
      setEditingNotification(null);
    } catch (err) {
      if (!syncSessionRef.current.isDisposed()) {
        const formattedErr = formatAdminMutationError(err, resolvedLang);
        setModalSubmitError(formattedErr.title);
        setModalSubmitReasons(formattedErr.reasons);
      }
    } finally {
      if (!syncSessionRef.current.isDisposed()) {
        setIsSavingModal(false);
      }
    }
  };

  // H-1 / M-R1 / M-2143-4: Compute deduplicated published notifications & live Admin queue counts (zero unverified seed fallback)
  const adminDashboard = useMemo(() => {
    const sourceList = Array.isArray(notifications) ? notifications : [];
    return computeAdminDashboardCounts({
      isAdmin,
      isLoading: isAdmin && isLoadingNotifications,
      fetchError: isAdmin ? notificationsFetchError : null,
      publishedList: sourceList,
      pendingList: pendingNotifications,
      quarantinedList: quarantinedNotifications,
      rejectedList: rejectedNotifications,
      queueStates: isAdmin ? queueStates : null,
      ingestionTelemetry,
      today,
      lang: resolvedLang
    });
  }, [
    isAdmin,
    isLoadingNotifications,
    notificationsFetchError,
    notifications,
    pendingNotifications,
    quarantinedNotifications,
    rejectedNotifications,
    queueStates,
    ingestionTelemetry,
    today,
    resolvedLang
  ]);

  const enrichedPublishedNotifications = adminDashboard.enrichedPublished;
  const adminSummaryCounts = adminDashboard.counts;

  const adminQueueAuthError = useMemo(() => {
    if (!isAdmin) return '';
    const authEntry = Object.values(queueStates).find((qs) => qs?.status === 'auth_error' || qs?.authExpired);
    return authEntry?.error || '';
  }, [isAdmin, queueStates]);

  const adminQueueFetchError = useMemo(() => {
    if (!isAdmin || adminQueueAuthError) return '';
    const errEntry = Object.values(queueStates).find((qs) => qs?.status === 'error');
    return errEntry?.error || '';
  }, [isAdmin, adminQueueAuthError, queueStates]);

  // Category counts with normalization (uses deduplicated real list)
  const counts = useMemo(() => {
    const res = { all: enrichedPublishedNotifications.length };
    Object.keys(CATEGORY_CONFIG).forEach((k) => {
      if (k !== 'all') {
        res[k] = enrichedPublishedNotifications.filter((n) => normalizeCategory(n.category) === k).length;
      }
    });
    return res;
  }, [enrichedPublishedNotifications]);

  // Lifecycle view counts (all 7 Admin lifecycle filter views + pending sub-views)
  const lifecycleViewCounts = useMemo(() => {
    const list = enrichedPublishedNotifications;
    const archivedCount = list.filter((n) => (
      n.isArchived === true ||
      (n.isArchived !== false && (n.isApplicationArchived || n.lifecycleStatus === 'APPLICATION_CLOSED' || n.lifecycleStatus === 'CANCELLED'))
    )).length;
    return {
      openApplications: list.filter((n) => n.isActiveApplication).length,
      upcomingApplications: list.filter((n) => n.lifecycleStatus === 'APPLICATION_UPCOMING' || n.isUpcomingApplication === true).length,
      closedApplications: list.filter((n) => n.appStatus.isExpired || n.lifecycleStatus === 'APPLICATION_CLOSED').length,
      upcomingExams: list.filter((n) => n.lifecycleStatus === 'EXAM_SCHEDULED' || n.examStatus.isUpcoming || n.examStatus.isToday).length,
      completedExams: list.filter((n) => n.examLifecycleStatus === 'EXAM_COMPLETED' || n.examStatus.isCompleted).length,
      resultsAwaited: list.filter((n) => n.resultPending === true || n.lifecycleStatus === 'EXAM_COMPLETED_RESULT_AWAITED').length,
      resultsPublished: list.filter((n) => n.lifecycleStatus === 'RESULT_PUBLISHED' || n.isResultPublished).length,
      archived: archivedCount,
      closedArchived: archivedCount,
      postponed: list.filter((n) => n.lifecycleStatus === 'POSTPONED').length
    };
  }, [enrichedPublishedNotifications]);

  const pendingSubViewData = useMemo(() => {
    const list = Array.isArray(pendingNotifications) ? pendingNotifications : [];
    const newItems = list.filter((c) => !c.parentNotificationId);
    const dateCorrectionItems = list.filter((c) => Boolean(
      c.parentNotificationId ||
      c.isDateCorrectionPending ||
      c.needsDateVerification ||
      ['date_correction', 'deadline_extension', 'result_announcement', 'answer_key', 'admit_card', 'vacancy_update', 'postponement', 'cancellation'].includes(String(c.updateCategory || '').toLowerCase())
    ));
    const displayed = pendingQueueTab === 'new_pending'
      ? newItems
      : (pendingQueueTab === 'date_corrections' ? dateCorrectionItems : list);
    return {
      total: list.length,
      newCount: newItems.length,
      dateCorrectionCount: dateCorrectionItems.length,
      displayed
    };
  }, [pendingNotifications, pendingQueueTab]);

  // Enriched & Filtered Notifications (M-2143-2 & M-2143-4: preserves Admin filters & enforces strict public active_public isolation)
  const filteredNotifications = useMemo(() => {
    return filterNotificationsForView(enrichedPublishedNotifications, {
      activeCategory,
      statusFilter,
      autoHideExpired,
      query,
      isPublic: !isAdmin,
      normalizeCategory
    });
  }, [enrichedPublishedNotifications, activeCategory, statusFilter, autoHideExpired, query, isAdmin]);

  return (
    <div className="notification-tables-wrapper" data-lang={resolvedLang} style={{ marginTop: '16px', maxWidth: '1440px', marginInline: 'auto' }}>
      
      {/* 1. TOP HEADER & CONTROLS */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '20px',
          padding: '22px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 4px 20px rgba(0,0,0,0.03)',
          display: 'grid',
          gap: '16px'
        }}
      >
        {/* Title & Live Feed Badge */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ font: '800 20px/1.3 Manrope, sans-serif', color: '#0f172a', margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>{ui.pageTitle}</span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  background: '#dcfce7',
                  color: '#15803d',
                  border: '1px solid #86efac',
                  padding: '3px 10px',
                  borderRadius: '20px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <span>🟢</span> <span>{ui.liveFeedBadge}</span>
              </span>
            </h2>
            <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
              {ui.pageSubtitle}
            </p>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              onClick={handleManualSync}
              disabled={isSyncing}
              style={{
                background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                color: '#ffffff',
                border: 'none',
                padding: '10px 18px',
                borderRadius: '12px',
                fontWeight: 800,
                fontSize: '13px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: '0 4px 12px rgba(2, 132, 199, 0.25)',
                transition: 'all 0.2s ease'
              }}
            >
              <RefreshCw size={16} className={isSyncing ? 'animate-spin' : ''} />
              <span>{isSyncing ? ui.syncing : (isAdmin ? ui.syncMaster : ui.refreshFeed)}</span>
            </button>

            {isAdmin && (
              <>
                <button
                  onClick={handleRunIngestion}
                  disabled={isSyncing}
                  style={{
                    background: 'linear-gradient(135deg, #7c3aed 0%, #6d28d9 100%)',
                    color: '#ffffff',
                    border: 'none',
                    padding: '10px 18px',
                    borderRadius: '12px',
                    fontWeight: 800,
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    boxShadow: '0 4px 12px rgba(124, 58, 237, 0.25)'
                  }}
                >
                  <Sparkles size={16} /> <span>{ui.runIngestion}</span>
                </button>

                <button
                  onClick={() => setShowPendingQueue(!showPendingQueue)}
                  style={{
                    background: (adminSummaryCounts.pending || 0) > 0 ? '#fef3c7' : '#f8fafc',
                    color: (adminSummaryCounts.pending || 0) > 0 ? '#b45309' : '#475569',
                    border: (adminSummaryCounts.pending || 0) > 0 ? '1px solid #fde68a' : '1px solid #cbd5e1',
                    padding: '10px 16px',
                    borderRadius: '12px',
                    fontWeight: 800,
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <span>{ui.pendingApprovals}</span>
                  <span
                    style={{
                      background: (adminSummaryCounts.pending || 0) > 0 ? '#ea580c' : '#64748b',
                      color: '#ffffff',
                      borderRadius: '20px',
                      padding: '2px 8px',
                      fontSize: '11px',
                      fontWeight: 900
                    }}
                  >
                    {adminSummaryCounts.pending === null
                      ? (queueStates.pending?.status === 'loading' ? '…' : '—')
                      : adminSummaryCounts.pending}
                  </span>
                </button>

                <button
                  onClick={() => setShowQuarantineQueue(!showQuarantineQueue)}
                  style={{
                    background: (adminSummaryCounts.quarantine || 0) > 0 ? '#fee2e2' : '#f8fafc',
                    color: (adminSummaryCounts.quarantine || 0) > 0 ? '#b91c1c' : '#475569',
                    border: (adminSummaryCounts.quarantine || 0) > 0 ? '1px solid #fca5a5' : '1px solid #cbd5e1',
                    padding: '10px 14px',
                    borderRadius: '12px',
                    fontWeight: 800,
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <ShieldAlert size={15} />
                  <span>
                    {ui.quarantineBtn} (
                    {adminSummaryCounts.quarantine === null
                      ? (queueStates.quarantined?.status === 'loading' ? '…' : '—')
                      : adminSummaryCounts.quarantine}
                    )
                  </span>
                </button>

                <button
                  onClick={() => setShowTelemetryPanel(!showTelemetryPanel)}
                  style={{
                    background: showTelemetryPanel ? '#e0f2fe' : '#f8fafc',
                    color: '#0369a1',
                    border: '1px solid #bae6fd',
                    padding: '10px 14px',
                    borderRadius: '12px',
                    fontWeight: 800,
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <Info size={15} />
                  <span>
                    {ui.sourceHealthBtn}
                    {ingestionTelemetry?.dashboardSummary
                      ? ` (${ingestionTelemetry.dashboardSummary.successfulSources ?? 0} OK / ${ingestionTelemetry.dashboardSummary.failedOrTimeoutSources ?? 0} Fail)`
                      : ''}
                  </span>
                </button>

                <button
                  onClick={openCreateModal}
                  style={{
                    background: 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)',
                    color: '#ffffff',
                    border: 'none',
                    padding: '10px 18px',
                    borderRadius: '12px',
                    fontWeight: 800,
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: '0 4px 12px rgba(22, 163, 74, 0.25)'
                  }}
                >
                  <Plus size={16} /> <span>{ui.addNotificationBtn}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Admin Separate Verification & Lifecycle Status Counters Bar */}
        {isAdmin && (
          <div
            data-testid="admin-status-counts-bar"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: '10px',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '14px',
              padding: '12px'
            }}
          >
            <button
              type="button"
              onClick={() => setShowPendingQueue((v) => !v)}
              style={{
                background: '#e0f2fe',
                color: '#0369a1',
                border: '1px solid #7dd3fc',
                borderRadius: '10px',
                padding: '8px 12px',
                cursor: 'pointer',
                textAlign: 'left',
                fontWeight: 800,
                fontSize: '12px'
              }}
            >
              <div>📥 {ui.adminCounts?.pending || 'Pending'}</div>
              <div style={{ fontSize: '18px', fontWeight: 900 }}>
                {adminSummaryCounts.pending === null ? (queueStates.pending?.status === 'loading' ? '…' : '—') : adminSummaryCounts.pending}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'verified_only' ? 'all' : 'verified_only')}
              style={{
                background: statusFilter === 'verified_only' ? '#15803d' : '#dcfce7',
                color: statusFilter === 'verified_only' ? '#ffffff' : '#15803d',
                border: '1px solid #86efac',
                borderRadius: '10px',
                padding: '8px 12px',
                cursor: 'pointer',
                textAlign: 'left',
                fontWeight: 800,
                fontSize: '12px'
              }}
            >
              <div>✅ {ui.adminCounts?.verified || 'Verified'}</div>
              <div style={{ fontSize: '18px', fontWeight: 900 }}>
                {adminSummaryCounts.verified === null ? (isLoadingNotifications ? '…' : '—') : adminSummaryCounts.verified}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'review_needed' ? 'all' : 'review_needed')}
              style={{
                background: statusFilter === 'review_needed' ? '#d97706' : '#fef3c7',
                color: statusFilter === 'review_needed' ? '#ffffff' : '#92400e',
                border: '1px solid #f59e0b',
                borderRadius: '10px',
                padding: '8px 12px',
                cursor: 'pointer',
                textAlign: 'left',
                fontWeight: 800,
                fontSize: '12px'
              }}
            >
              <div>🛠️ {ui.adminCounts?.reviewNeeded || 'Review Needed'}</div>
              <div style={{ fontSize: '18px', fontWeight: 900 }}>
                {adminSummaryCounts.reviewNeeded === null ? (isLoadingNotifications ? '…' : '—') : adminSummaryCounts.reviewNeeded}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'app_closed' ? 'all' : 'app_closed')}
              style={{
                background: statusFilter === 'app_closed' ? '#475569' : '#f1f5f9',
                color: statusFilter === 'app_closed' ? '#ffffff' : '#475569',
                border: '1px solid #cbd5e1',
                borderRadius: '10px',
                padding: '8px 12px',
                cursor: 'pointer',
                textAlign: 'left',
                fontWeight: 800,
                fontSize: '12px'
              }}
            >
              <div>🔒 {ui.adminCounts?.closed || 'Closed'}</div>
              <div style={{ fontSize: '18px', fontWeight: 900 }}>
                {adminSummaryCounts.closed === null ? (isLoadingNotifications ? '…' : '—') : adminSummaryCounts.closed}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setShowQuarantineQueue((v) => !v)}
              style={{
                background: '#fef2f2',
                color: '#991b1b',
                border: '1px solid #fca5a5',
                borderRadius: '10px',
                padding: '8px 12px',
                cursor: 'pointer',
                textAlign: 'left',
                fontWeight: 800,
                fontSize: '12px'
              }}
            >
              <div>🛡️ {ui.adminCounts?.quarantine || 'Quarantine'}</div>
              <div style={{ fontSize: '18px', fontWeight: 900 }}>
                {adminSummaryCounts.quarantine === null ? (queueStates.quarantined?.status === 'loading' ? '…' : '—') : adminSummaryCounts.quarantine}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setShowRejectedQueue((v) => !v)}
              style={{
                background: '#f8fafc',
                color: '#64748b',
                border: '1px solid #cbd5e1',
                borderRadius: '10px',
                padding: '8px 12px',
                cursor: 'pointer',
                textAlign: 'left',
                fontWeight: 800,
                fontSize: '12px'
              }}
            >
              <div>⛔ {ui.adminCounts?.rejected || 'Rejected'}</div>
              <div style={{ fontSize: '18px', fontWeight: 900 }}>
                {adminSummaryCounts.rejected === null ? (queueStates.rejected?.status === 'loading' ? '…' : '—') : adminSummaryCounts.rejected}
              </div>
            </button>
          </div>
        )}

        {/* H-R1: Explicit Bilingual Admin Session Expired / Queue Fetch Error / Action Error Banners */}
        {isAdmin && (adminQueueAuthError || adminQueueFetchError || adminActionError) && (
          <div
            role="alert"
            data-testid={adminQueueAuthError ? 'admin-session-expired-banner' : 'admin-queue-error-banner'}
            style={{
              background: '#fef2f2',
              color: '#991b1b',
              border: '1.5px solid #ef4444',
              padding: '10px 16px',
              borderRadius: '12px',
              fontSize: '12.5px',
              fontWeight: 700,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ShieldAlert size={18} color="#dc2626" />
              <span>{adminQueueAuthError || adminQueueFetchError || adminActionError}</span>
            </div>
            <button
              type="button"
              onClick={refreshAllAdminData}
              style={{
                background: '#dc2626',
                color: '#ffffff',
                border: 'none',
                padding: '6px 12px',
                borderRadius: '8px',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              {resolvedLang === 'en' ? '🔄 Retry Queues' : '🔄 மீண்டும் முயற்சிக்கவும் (Retry)'}
            </button>
          </div>
        )}

        {/* M-R1: Explicit diagnostic notice if legacy published docs have rejected/quarantined markers */}
        {isAdmin && adminDashboard.publishedDiagnostics?.excludedLegacyCount > 0 && (
          <div
            data-testid="admin-published-legacy-diagnostics"
            style={{
              background: '#fffbeb',
              color: '#92400e',
              border: '1px solid #f59e0b',
              padding: '8px 14px',
              borderRadius: '10px',
              fontSize: '12px',
              fontWeight: 700
            }}
          >
            ℹ️ Legacy Published Diagnostics: {adminDashboard.publishedDiagnostics.excludedLegacyCount} published record(s) carry legacy rejected/quarantined flags (Rejected: {adminDashboard.publishedDiagnostics.legacyRejectedInPublished}, Quarantined: {adminDashboard.publishedDiagnostics.legacyQuarantinedInPublished}).
          </div>
        )}

        {syncMessage && (
          <div
            style={{
              background: '#f0fdf4',
              color: '#166534',
              border: '1px solid #bbf7d0',
              padding: '10px 16px',
              borderRadius: '10px',
              fontSize: '13px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}
          >
            <CheckCircle2 size={18} color="#16a34a" />
            <span>{syncMessage}</span>
          </div>
        )}

        {/* Admin Ingestion Quarantine Queue Panel */}
        {isAdmin && showQuarantineQueue && (
          <div style={{ background: '#fef2f2', border: '2px solid #fca5a5', borderRadius: '16px', padding: '18px', display: 'grid', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#991b1b' }}>
                {ui.quarantineQueueTitle} {adminSummaryCounts.quarantine === null ? (queueStates.quarantined?.status === 'loading' ? '…' : '—') : adminSummaryCounts.quarantine})
              </h3>
              <button onClick={() => setShowQuarantineQueue(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#991b1b' }}>
                <X size={18} />
              </button>
            </div>
            {queueStates.quarantined?.status === 'loading' ? (
              <div style={{ background: '#ffffff', padding: '12px', borderRadius: '10px', textAlign: 'center', color: '#0369a1', fontWeight: 700, fontSize: '12.5px' }}>
                {resolvedLang === 'en' ? 'Loading quarantined notifications...' : 'தனிமைப்படுத்தப்பட்ட அறிவிப்புகள் ஏற்றப்படுகின்றன...'}
              </div>
            ) : (queueStates.quarantined?.status === 'auth_error' || queueStates.quarantined?.status === 'error') ? (
              <div role="alert" style={{ background: '#ffffff', padding: '12px', borderRadius: '10px', textAlign: 'center', color: '#991b1b', fontWeight: 700, fontSize: '12.5px' }}>
                {queueStates.quarantined.error}
              </div>
            ) : quarantinedNotifications.length === 0 ? (
              <div style={{ background: '#ffffff', padding: '12px', borderRadius: '10px', textAlign: 'center', color: '#15803d', fontWeight: 700, fontSize: '12.5px' }}>
                {ui.quarantineQueueEmpty}
              </div>
            ) : (
              <div style={{ display: 'grid', gap: '10px', maxHeight: '300px', overflowY: 'auto' }}>
                {quarantinedNotifications.map((qItem) => (
                  <div key={qItem.id} style={{ background: '#ffffff', border: '1px solid #fecaca', borderRadius: '10px', padding: '12px', display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '4px' }}>
                        <span style={{ fontSize: '11px', fontWeight: 800, background: '#fef2f2', color: '#991b1b', border: '1px solid #fca5a5', padding: '2px 8px', borderRadius: '6px' }}>
                          {ui.statusLabels?.QUARANTINED_EVIDENCE_REQUIRED || 'Quarantined — Evidence Required'}
                        </span>
                        {Array.isArray(qItem.quarantineHistory) && qItem.quarantineHistory.length > 0 && (
                          <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>
                            History: {qItem.quarantineHistory.length}
                          </span>
                        )}
                      </div>
                      <div style={{ fontWeight: 800, fontSize: '13.5px', color: '#0f172a' }}>{qItem.service}</div>
                      <div style={{ fontSize: '11.5px', color: '#b91c1c', fontWeight: 700, marginTop: '4px' }}>
                        Reason: {qItem.quarantineReason || 'LOW_TRUST_OR_SUSPICIOUS'} • Score: {qItem.trustScore ?? 0}/100
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => openRemediateModal(qItem)}
                        style={{ background: '#0284c7', color: '#fff', border: 'none', padding: '7px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                      >
                        <Pencil size={13} /> <span>{ui.remediateEvidenceBtn || 'Remediate Evidence'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRejectPending(qItem.id)}
                        disabled={Boolean(inFlightActions[qItem.id])}
                        style={{
                          background: '#fee2e2',
                          color: '#b91c1c',
                          border: '1px solid #fca5a5',
                          padding: '7px 12px',
                          borderRadius: '8px',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: inFlightActions[qItem.id] ? 'not-allowed' : 'pointer',
                          opacity: inFlightActions[qItem.id] ? 0.6 : 1
                        }}
                      >
                        {inFlightActions[qItem.id] === 'reject' ? '…' : ui.rejectOverrideBtn}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Admin Rejected Notifications Panel (Preserves Rejection & Quarantine History) */}
        {isAdmin && showRejectedQueue && (
          <div style={{ background: '#f8fafc', border: '2px solid #cbd5e1', borderRadius: '16px', padding: '18px', display: 'grid', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#334155' }}>
                ⛔ {ui.statusLabels?.REJECTED || 'Rejected'} ({adminSummaryCounts.rejected === null ? (queueStates.rejected?.status === 'loading' ? '…' : '—') : adminSummaryCounts.rejected})
              </h3>
              <button onClick={() => setShowRejectedQueue(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#475569' }}>
                <X size={18} />
              </button>
            </div>
            {queueStates.rejected?.status === 'loading' ? (
              <div style={{ background: '#ffffff', padding: '12px', borderRadius: '10px', textAlign: 'center', color: '#0369a1', fontWeight: 700, fontSize: '12.5px' }}>
                {resolvedLang === 'en' ? 'Loading rejected notifications...' : 'நிராகரிக்கப்பட்ட அறிவிப்புகள் ஏற்றப்படுகின்றன...'}
              </div>
            ) : (queueStates.rejected?.status === 'auth_error' || queueStates.rejected?.status === 'error') ? (
              <div role="alert" style={{ background: '#ffffff', padding: '12px', borderRadius: '10px', textAlign: 'center', color: '#991b1b', fontWeight: 700, fontSize: '12.5px' }}>
                {queueStates.rejected.error}
              </div>
            ) : rejectedNotifications.length === 0 ? (
              <div style={{ background: '#ffffff', padding: '12px', borderRadius: '10px', textAlign: 'center', color: '#64748b', fontWeight: 700, fontSize: '12.5px' }}>
                No rejected notifications recorded.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: '8px', maxHeight: '260px', overflowY: 'auto' }}>
                {rejectedNotifications.map((rItem) => (
                  <div key={rItem.id} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px 12px' }}>
                    <div style={{ fontWeight: 800, fontSize: '13px', color: '#0f172a' }}>{rItem.service}</div>
                    <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '3px' }}>
                      Reason: {rItem.rejectedReason || 'Rejected by Admin'} {rItem.rejectedAt ? `• ${new Date(rItem.rejectedAt).toLocaleString()}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Admin Ingestion Source Health & Automated Update Dashboard Panel (L-204 + Interactive Source Detail) */}
        {isAdmin && showTelemetryPanel && (
          <div
            data-testid="admin-source-health-panel"
            style={{ background: '#f0f9ff', border: '2px solid #bae6fd', borderRadius: '16px', padding: '18px', display: 'grid', gap: '14px', fontSize: '12.5px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <strong style={{ color: '#0369a1', fontSize: '15px' }}>
                  📡 Automatic Notification Update &amp; Source Health Monitor
                </strong>
                {ingestionTelemetry?.safetyFlags && (
                  <div style={{ fontSize: '11.5px', color: '#0c4a6e', fontWeight: 700, marginTop: '3px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <span>Auto-Publish: {ingestionTelemetry.safetyFlags.autoPublishEnabled ? 'ON' : 'OFF (Safe Mode — Admin Approval Required)'}</span>
                    <span>• Master Feed Auto-Sync: {ingestionTelemetry.safetyFlags.masterFeedAutoSyncDisabled ? 'OFF (Safe)' : 'ON'}</span>
                    <span>• Fencing Token: #{ingestionTelemetry.lockState?.fencingToken ?? 0}</span>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  onClick={loadAdminIngestionQueues}
                  style={{ background: '#ffffff', color: '#0369a1', border: '1px solid #7dd3fc', padding: '5px 10px', borderRadius: '8px', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  <RefreshCw size={13} /> <span>{resolvedLang === 'en' ? 'Refresh Health' : 'புதுப்பி'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setShowTelemetryPanel(false); closeSourceDetailPanel(); }}
                  style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#0369a1' }}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {queueStates.telemetry?.status === 'loading' ? (
              <div style={{ background: '#ffffff', padding: '12px', borderRadius: '10px', textAlign: 'center', color: '#0369a1', fontWeight: 700 }}>
                {resolvedLang === 'en' ? 'Loading telemetry status...' : 'தரவுத்தள நிலை ஏற்றப்படுகிறது...'}
              </div>
            ) : (queueStates.telemetry?.status === 'auth_error' || queueStates.telemetry?.status === 'error' || !ingestionTelemetry) ? (
              <div
                role="alert"
                data-testid="admin-telemetry-error"
                style={{ background: '#fef2f2', border: '1px solid #fca5a5', padding: '12px', borderRadius: '10px', color: '#991b1b', fontWeight: 700, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}
              >
                <span>{queueStates.telemetry?.error || (resolvedLang === 'en' ? 'Unable to retrieve database telemetry (HTTP 503 / Error).' : 'தரவுத்தள நிலையைப் பெற முடியவில்லை (Telemetry unavailable).')}</span>
                <button
                  type="button"
                  onClick={refreshAllAdminData}
                  style={{ background: '#dc2626', color: '#ffffff', border: 'none', padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
                >
                  {resolvedLang === 'en' ? '🔄 Retry Telemetry' : '🔄 மீண்டும் முயற்சிக்கவும்'}
                </button>
              </div>
            ) : (
              <>
                {/* Scheduler Schedule Strip */}
                <div
                  data-testid="admin-scheduler-summary"
                  style={{ background: '#ffffff', border: '1px solid #bae6fd', borderRadius: '12px', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}
                >
                  <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '12px', color: '#0f172a' }}>
                    <span>
                      🕒 <strong>Last Automatic Update:</strong>{' '}
                      {formatTelemetryTimestamp(ingestionTelemetry.scheduler?.lastAutomaticUpdateAt)}
                    </span>
                    <span>
                      📅 <strong>Next Scheduled Update:</strong>{' '}
                      {ingestionTelemetry.scheduler?.enabled && ingestionTelemetry.scheduler?.nextScheduledUpdateAt
                        ? formatTelemetryTimestamp(ingestionTelemetry.scheduler.nextScheduledUpdateAt)
                        : `Paused in Safe Mode (Configured interval: every ${ingestionTelemetry.scheduler?.intervalHours || 4}h)`}
                    </span>
                  </div>
                  <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', background: ingestionTelemetry.scheduler?.enabled ? '#dcfce7' : '#fef3c7', color: ingestionTelemetry.scheduler?.enabled ? '#15803d' : '#92400e' }}>
                    {ingestionTelemetry.scheduler?.enabled ? `Scheduler Active (${ingestionTelemetry.scheduler?.intervalHours || 4}h)` : 'Manual Trigger Only (Safe Mode)'}
                  </span>
                </div>

                {/* Dashboard KPI Grid (Section 5 & Section 7 metrics — dynamically derived fallbacks) */}
                {(() => {
                  const ds = ingestionTelemetry.dashboardSummary || {};
                  const natEnabled = ds.nationalStateEnabledCount ?? sourceHealthDerivedCounts.nationalStateEnabled;
                  const distTotal = ds.district38SourcesCount ?? sourceHealthDerivedCounts.district38Total;
                  const distVerified = ds.district38VerifiedHealthyCount ?? sourceHealthDerivedCounts.district38Verified;
                  const kpis = [
                    {
                      label: 'Total Sources Monitored',
                      value: ds.totalSourcesMonitored ?? sourceHealthDerivedCounts.monitored,
                      sub: `${natEnabled} Nat/State + ${distTotal} TN Districts (${ds.district38LiveVerifiedCount ?? distVerified}/${distTotal} live-verified)`,
                      bg: '#ffffff',
                      color: '#0369a1',
                      border: '#bae6fd'
                    },
                    {
                      label: 'Live-Verified Sources',
                      value: ds.liveVerifiedSources ?? 0,
                      sub: `Last check OK: ${ds.successfulSources ?? sourceHealthDerivedCounts.ok} • Never run: ${ds.neverRunSources ?? sourceHealthDerivedCounts.neverRun}`,
                      bg: '#f0fdf4',
                      color: '#15803d',
                      border: '#bbf7d0'
                    },
                    {
                      label: 'Failed / Timed-Out',
                      value: ds.failedOrTimeoutSources ?? sourceHealthDerivedCounts.failed,
                      sub: 'Click any card below to inspect & retry',
                      bg: ((ds.failedOrTimeoutSources ?? sourceHealthDerivedCounts.failed) > 0) ? '#fef2f2' : '#ffffff',
                      color: ((ds.failedOrTimeoutSources ?? sourceHealthDerivedCounts.failed) > 0) ? '#b91c1c' : '#475569',
                      border: ((ds.failedOrTimeoutSources ?? sourceHealthDerivedCounts.failed) > 0) ? '#fca5a5' : '#e2e8f0'
                    },
                    {
                      label: 'Newly Detected',
                      value: ds.newlyDetectedNotifications ?? 0,
                      sub: 'PENDING — Awaiting Admin review',
                      bg: '#eff6ff',
                      color: '#1d4ed8',
                      border: '#bfdbfe'
                    },
                    {
                      label: 'Updated Awaiting Review',
                      value: ds.updatedNotificationsAwaitingApproval ?? 0,
                      sub: 'UPDATE_REVIEW_PENDING (Old vs New)',
                      bg: '#faf5ff',
                      color: '#7e22ce',
                      border: '#e9d5ff'
                    },
                    {
                      label: 'Pending Admin Approvals',
                      value: ds.pendingAdminApprovals ?? ingestionTelemetry.counts?.pending ?? 0,
                      sub: `Published: ${ingestionTelemetry.counts?.published ?? 0}`,
                      bg: '#fffbeb',
                      color: '#b45309',
                      border: '#fde68a'
                    },
                    {
                      label: 'Duplicates Detected',
                      value: ds.duplicateRecordsDetected ?? 0,
                      sub: `Rejected memory: ${ingestionTelemetry.counts?.rejected ?? 0}`,
                      bg: '#f8fafc',
                      color: '#334155',
                      border: '#cbd5e1'
                    },
                    {
                      label: 'Missing Evidence',
                      value: ds.missingEvidenceCount ?? ((ingestionTelemetry.counts?.reviewNeeded ?? 0) + (ingestionTelemetry.counts?.quarantined ?? 0)),
                      sub: `Quarantined: ${ingestionTelemetry.counts?.quarantined ?? 0}`,
                      bg: '#fff1f2',
                      color: '#be123c',
                      border: '#fecdd3'
                    }
                  ];
                  return (
                    <div
                      data-testid="admin-dashboard-kpi-grid"
                      style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '8px' }}
                    >
                      {kpis.map((k) => (
                        <div key={k.label} style={{ background: k.bg, border: `1px solid ${k.border}`, borderRadius: '10px', padding: '10px 12px' }}>
                          <div style={{ fontSize: '11px', fontWeight: 700, color: '#475569' }}>{k.label}</div>
                          <div style={{ fontSize: '20px', fontWeight: 900, color: k.color, lineHeight: 1.25 }}>{k.value}</div>
                          <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '2px' }}>{k.sub}</div>
                        </div>
                      ))}
                    </div>
                  );
                })()}

                {/* Source Retry Feedback Banner */}
                {sourceRetryFeedback && (
                  <div
                    role="status"
                    style={{
                      background: sourceRetryFeedback.ok ? '#f0fdf4' : '#fef2f2',
                      border: `1px solid ${sourceRetryFeedback.ok ? '#86efac' : '#fca5a5'}`,
                      color: sourceRetryFeedback.ok ? '#166534' : '#991b1b',
                      padding: '8px 12px',
                      borderRadius: '10px',
                      fontWeight: 700,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px'
                    }}
                  >
                    <span>{sourceRetryFeedback.message}</span>
                    <button
                      type="button"
                      onClick={() => setSourceRetryFeedback(null)}
                      style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit' }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}

                {/* Filter & Search Controls for Source Health Cards */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {[
                      ['all', `All (${sourceHealthDerivedCounts.total})`],
                      ['failed', `Failed / Timeout (${ingestionTelemetry.dashboardSummary?.failedOrTimeoutSources ?? sourceHealthDerivedCounts.failed})`],
                      ['ok', `Healthy (${ingestionTelemetry.dashboardSummary?.successfulSources ?? sourceHealthDerivedCounts.ok})`],
                      ['disabled', `Disabled (${ingestionTelemetry.dashboardSummary?.disabledSourcesCount ?? sourceHealthDerivedCounts.disabled})`],
                      ['national_state', `National / State (${ingestionTelemetry.dashboardSummary?.nationalStateSourcesCount ?? sourceHealthDerivedCounts.nationalStateTotal})`],
                      ['tn_district_38', `TN Districts (${ingestionTelemetry.dashboardSummary?.district38SourcesCount ?? sourceHealthDerivedCounts.district38Total})`]
                    ].map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSourceHealthFilter(key)}
                        style={{
                          background: sourceHealthFilter === key ? '#0369a1' : '#ffffff',
                          color: sourceHealthFilter === key ? '#ffffff' : '#0369a1',
                          border: '1px solid #7dd3fc',
                          borderRadius: '8px',
                          padding: '5px 10px',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer'
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={sourceHealthQuery}
                    onChange={(e) => setSourceHealthQuery(e.target.value)}
                    placeholder="Filter sources (e.g. bhel_psu, ibps, tnpsc, chennai)..."
                    style={{
                      padding: '6px 10px',
                      borderRadius: '8px',
                      border: '1px solid #7dd3fc',
                      fontSize: '12px',
                      minWidth: '230px',
                      background: '#ffffff'
                    }}
                  />
                </div>

                {/* Clickable Source Health Cards (Section 6 — every card opens real detail view) */}
                {filteredSourceHealth.length === 0 ? (
                  <div style={{ background: '#ffffff', padding: '14px', borderRadius: '10px', textAlign: 'center', color: '#64748b', fontWeight: 700 }}>
                    No sources match the current filter.
                  </div>
                ) : (
                  <div
                    data-testid="source-health-cards-grid"
                    style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(245px, 1fr))', gap: '8px', maxHeight: '280px', overflowY: 'auto', paddingRight: '4px' }}
                  >
                    {filteredSourceHealth.map((sh) => {
                      const isSelected = selectedSourceKey === sh.sourceKey;
                      const isOk = sh.lastStatus === 'ok';
                      const isNeverRun = sh.lastStatus === 'never_run';
                      const isDisabled = sh.enabled === false;
                      const isRetrying = Boolean(inFlightActions[`retry_source:${sh.sourceKey}`]);
                      const statusColor = isDisabled
                        ? '#64748b'
                        : isOk
                          ? '#15803d'
                          : isNeverRun
                            ? '#0369a1'
                            : '#b91c1c';
                      const statusBg = isDisabled
                        ? '#f1f5f9'
                        : isOk
                          ? '#dcfce7'
                          : isNeverRun
                            ? '#e0f2fe'
                            : '#fee2e2';
                      return (
                        <div
                          key={sh.sourceKey}
                          style={{
                            background: isSelected ? '#eff6ff' : '#ffffff',
                            border: isSelected ? '2px solid #0284c7' : '1px solid #bae6fd',
                            borderRadius: '10px',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            overflow: 'hidden'
                          }}
                        >
                          <button
                            type="button"
                            data-testid={`source-health-card-${sh.sourceKey}`}
                            aria-expanded={isSelected}
                            onClick={() => handleOpenSourceDetail(sh.sourceKey)}
                            style={{
                              width: '100%',
                              textAlign: 'left',
                              background: 'transparent',
                              border: 'none',
                              padding: '10px 11px 8px',
                              cursor: 'pointer',
                              display: 'grid',
                              gap: '4px'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontWeight: 800, color: '#0f172a', fontSize: '12.5px' }}>{sh.sourceKey}</span>
                              <span
                                data-testid={`source-coverage-badge-${sh.sourceKey}`}
                                style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: statusBg, color: statusColor }}
                              >
                                {isDisabled
                                  ? 'Disabled (CAPTCHA)'
                                  : sh.liveVerified === true
                                    ? `Live Verified (${sh.lastItemsExtracted || 0})`
                                    : (isOk
                                      ? 'Reachable (0 items)'
                                      : (isNeverRun ? 'Configured (Not Live Verified)' : sh.lastStatus))}
                              </span>
                            </div>
                            <div style={{ fontSize: '11px', color: '#475569', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {sh.sourceName || sh.sourceKey}
                            </div>
                            <div style={{ fontSize: '10.5px', color: '#64748b', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <span>Failures: <strong>{sh.consecutiveFailures || 0}</strong></span>
                              {sh.lastInvalidDateCount > 0 && (
                                <span style={{ color: '#b45309', fontWeight: 700 }}>Invalid Dates: {sh.lastInvalidDateCount}</span>
                              )}
                            </div>
                            <div style={{ fontSize: '10px', color: '#64748b' }}>
                              Checked: {formatTelemetryTimestamp(sh.lastAttemptAt)}
                            </div>
                            <div style={{ fontSize: '10px', color: '#64748b' }}>
                              Last OK: {formatTelemetryTimestamp(sh.lastSuccessAt)}
                            </div>
                          </button>

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 10px', borderTop: '1px solid #e0f2fe', background: '#f8fafc', gap: '6px' }}>
                            <button
                              type="button"
                              onClick={() => handleOpenSourceDetail(sh.sourceKey)}
                              style={{ background: 'transparent', border: 'none', color: '#0284c7', fontWeight: 800, fontSize: '11px', cursor: 'pointer', padding: 0 }}
                            >
                              {isSelected ? 'Viewing Details' : 'Inspect Details →'}
                            </button>
                            {!isDisabled && (
                              <button
                                type="button"
                                disabled={isRetrying}
                                onClick={() => handleRetrySource(sh.sourceKey)}
                                style={{
                                  background: isOk ? '#e0f2fe' : '#fee2e2',
                                  color: isOk ? '#0369a1' : '#b91c1c',
                                  border: `1px solid ${isOk ? '#7dd3fc' : '#fca5a5'}`,
                                  borderRadius: '6px',
                                  padding: '3px 8px',
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  cursor: isRetrying ? 'not-allowed' : 'pointer',
                                  opacity: isRetrying ? 0.6 : 1
                                }}
                              >
                                {isRetrying ? 'Retrying…' : 'Retry'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Interactive Source Health Detail Panel (Section 6) */}
                {selectedSourceKey && (
                  <div
                    data-testid="source-health-detail-panel"
                    style={{
                      background: '#ffffff',
                      border: '2px solid #0284c7',
                      borderRadius: '14px',
                      padding: '16px',
                      display: 'grid',
                      gap: '12px',
                      boxShadow: '0 6px 20px rgba(2, 132, 199, 0.12)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 900, color: '#0f172a' }}>
                            {sourceDetailState.data?.source?.sourceName || selectedSourceKey}
                          </h4>
                          <span style={{ fontSize: '11px', fontWeight: 800, background: '#e0f2fe', color: '#0369a1', padding: '2px 8px', borderRadius: '6px' }}>
                            {selectedSourceKey}
                          </span>
                          {sourceDetailState.data?.source?.coverageTier === 'tn_district_38' && (
                            <span style={{ fontSize: '11px', fontWeight: 800, background: '#dcfce7', color: '#15803d', padding: '2px 8px', borderRadius: '6px' }}>
                              TN 38-District Registry
                            </span>
                          )}
                        </div>
                        {sourceDetailState.data?.source?.url && isSafeHttpUrl(sourceDetailState.data.source.url) && (
                          <a
                            href={sourceDetailState.data.source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ fontSize: '12px', color: '#0284c7', fontWeight: 700, textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}
                          >
                            <span>{sourceDetailState.data.source.url}</span>
                            <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          data-testid="source-health-retry-btn"
                          disabled={
                            sourceDetailState.loading ||
                            sourceDetailState.data?.source?.enabled === false ||
                            Boolean(inFlightActions[`retry_source:${selectedSourceKey}`])
                          }
                          onClick={() => handleRetrySource(selectedSourceKey)}
                          style={{
                            background: sourceDetailState.data?.source?.enabled === false ? '#e2e8f0' : 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                            color: sourceDetailState.data?.source?.enabled === false ? '#64748b' : '#ffffff',
                            border: 'none',
                            padding: '7px 14px',
                            borderRadius: '8px',
                            fontSize: '12px',
                            fontWeight: 800,
                            cursor: (sourceDetailState.loading || sourceDetailState.data?.source?.enabled === false || Boolean(inFlightActions[`retry_source:${selectedSourceKey}`])) ? 'not-allowed' : 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px'
                          }}
                        >
                          <RefreshCw size={13} />
                          <span>
                            {sourceDetailState.data?.source?.enabled === false
                              ? 'Disabled (CAPTCHA Portal)'
                              : inFlightActions[`retry_source:${selectedSourceKey}`]
                                ? 'Retrying Source…'
                                : 'Retry Source'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={closeSourceDetailPanel}
                          style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '6px 10px', cursor: 'pointer', color: '#334155', fontWeight: 700, fontSize: '12px' }}
                        >
                          Close
                        </button>
                      </div>
                    </div>

                    {sourceDetailState.loading ? (
                      <div style={{ padding: '14px', textAlign: 'center', color: '#0369a1', fontWeight: 700 }}>
                        Loading source health details &amp; discovered notifications…
                      </div>
                    ) : sourceDetailState.error ? (
                      <div role="alert" style={{ background: '#fef2f2', border: '1px solid #fca5a5', color: '#991b1b', padding: '10px 12px', borderRadius: '8px', fontWeight: 700 }}>
                        {sourceDetailState.error}
                      </div>
                    ) : sourceDetailState.data?.source && (
                      <>
                        {/* Core Health Metadata Grid */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '8px' }}>
                          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px' }}>
                            <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 700 }}>Current Status / Verification</div>
                            <div style={{ fontSize: '13px', fontWeight: 900, color: sourceDetailState.data.source.liveVerified ? '#15803d' : (sourceDetailState.data.source.lastStatus === 'never_run' ? '#0369a1' : '#b91c1c') }}>
                              {sourceDetailState.data.source.liveVerified
                                ? `Live Verified (${sourceDetailState.data.source.lastItemsExtracted || 0} items)`
                                : (sourceDetailState.data.source.lastStatus === 'never_run'
                                  ? 'Configured (Not Live Verified)'
                                  : `${sourceDetailState.data.source.lastStatus}${sourceDetailState.data.source.lastHttpStatus ? ` (HTTP ${sourceDetailState.data.source.lastHttpStatus})` : ''}`)}
                            </div>
                          </div>
                          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px' }}>
                            <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 700 }}>Last Checked</div>
                            <div style={{ fontSize: '12px', fontWeight: 800, color: '#0f172a' }}>
                              {formatTelemetryTimestamp(sourceDetailState.data.source.lastAttemptAt)}
                            </div>
                          </div>
                          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px' }}>
                            <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 700 }}>Last Successful Check</div>
                            <div style={{ fontSize: '12px', fontWeight: 800, color: '#15803d' }}>
                              {formatTelemetryTimestamp(sourceDetailState.data.source.lastSuccessAt)}
                            </div>
                          </div>
                          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px' }}>
                            <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 700 }}>Runs / Failures</div>
                            <div style={{ fontSize: '12px', fontWeight: 800, color: '#0f172a' }}>
                              {sourceDetailState.data.source.totalRuns || 0} runs • {sourceDetailState.data.source.consecutiveFailures || 0} consecutive fails ({sourceDetailState.data.source.totalFailures || 0} total)
                            </div>
                          </div>
                        </div>

                        {/* Latest Error Message */}
                        {sourceDetailState.data.source.lastError && (
                          <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: '8px', padding: '9px 12px', color: '#991b1b', fontSize: '12px', fontWeight: 700 }}>
                            <strong>Latest Error{sourceDetailState.data.source.lastFailureCode ? ` [${sourceDetailState.data.source.lastFailureCode}]` : ''}:</strong>{' '}
                            {sourceDetailState.data.source.lastError}
                          </div>
                        )}

                        {/* Failure & Run History */}
                        <div>
                          <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
                            Recent Run &amp; Failure History ({sourceDetailState.data.source.recentRuns?.length || 0})
                          </div>
                          {Array.isArray(sourceDetailState.data.source.recentRuns) && sourceDetailState.data.source.recentRuns.length > 0 ? (
                            <div style={{ display: 'grid', gap: '5px', maxHeight: '140px', overflowY: 'auto' }}>
                              {sourceDetailState.data.source.recentRuns.map((run, idx) => (
                                <div key={`${run.at || idx}-${idx}`} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '6px 10px', fontSize: '11.5px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                                  <span>
                                    <strong style={{ color: run.status === 'ok' ? '#15803d' : '#b91c1c' }}>{run.status}</strong>
                                    {' • '}{formatTelemetryTimestamp(run.at)}
                                    {run.durationMs ? ` • ${run.durationMs}ms` : ''}
                                    {typeof run.itemsExtracted === 'number' ? ` • ${run.itemsExtracted} extracted` : ''}
                                  </span>
                                  {run.error && <span style={{ color: '#b91c1c', fontWeight: 700 }}>{run.error}</span>}
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div style={{ fontSize: '11.5px', color: '#64748b' }}>No recorded runs for this source yet. Click &ldquo;Retry Source&rdquo; to check it manually.</div>
                          )}
                        </div>

                        {/* Pending & Discovered Notifications from this Source */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
                          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '10px', padding: '10px' }}>
                            <div style={{ fontWeight: 800, color: '#92400e', marginBottom: '6px' }}>
                              Pending Approvals from {selectedSourceKey} ({sourceDetailState.data.pendingNotifications?.length || 0})
                            </div>
                            {Array.isArray(sourceDetailState.data.pendingNotifications) && sourceDetailState.data.pendingNotifications.length > 0 ? (
                              <div style={{ display: 'grid', gap: '6px', maxHeight: '160px', overflowY: 'auto' }}>
                                {sourceDetailState.data.pendingNotifications.map((pn) => (
                                  <div key={pn.id} style={{ background: '#ffffff', border: '1px solid #fed7aa', borderRadius: '8px', padding: '7px 9px', fontSize: '11.5px' }}>
                                    <div style={{ fontWeight: 800, color: '#0f172a' }}>{pn.service}</div>
                                    <div style={{ color: '#64748b', fontSize: '10.5px', marginTop: '2px' }}>
                                      {pn.parentNotificationId ? `Update Proposal → ${pn.parentNotificationId}` : 'New Notification'} • Closing: {pn.closingDate || 'Date Not Announced'}
                                    </div>
                                    <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
                                      <button type="button" onClick={() => openEditVerifyModal(pn)} style={{ background: '#eff6ff', color: '#1d4ed8', border: '1px solid #93c5fd', borderRadius: '6px', padding: '3px 8px', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}>
                                        Edit &amp; Verify
                                      </button>
                                      <button
                                        type="button"
                                        disabled={Boolean(inFlightActions[pn.id])}
                                        onClick={() => handleApprovePending(pn.id)}
                                        style={{ background: '#16a34a', color: '#ffffff', border: 'none', borderRadius: '6px', padding: '3px 8px', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer' }}
                                      >
                                        Approve
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div style={{ fontSize: '11.5px', color: '#78716c' }}>No pending notifications from this source.</div>
                            )}
                          </div>

                          <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '10px' }}>
                            <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
                              Discovered Notifications ({sourceDetailState.data.counts?.totalDiscovered ?? sourceDetailState.data.discoveredNotifications?.length ?? 0})
                            </div>
                            {Array.isArray(sourceDetailState.data.discoveredNotifications) && sourceDetailState.data.discoveredNotifications.length > 0 ? (
                              <div style={{ display: 'grid', gap: '6px', maxHeight: '160px', overflowY: 'auto' }}>
                                {sourceDetailState.data.discoveredNotifications.map((dn) => (
                                  <div key={dn.id} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '7px 9px', fontSize: '11.5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                    <div style={{ minWidth: 0 }}>
                                      <div style={{ fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{dn.service}</div>
                                      <div style={{ fontSize: '10.5px', color: '#64748b' }}>
                                        Status: <strong>{dn.ingestionStatus || 'published'}</strong> • Closing: {dn.closingDate || 'Date Not Announced'}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => (dn.ingestionStatus === 'quarantined' ? openRemediateModal(dn) : openEditVerifyModal(dn))}
                                      style={{ background: '#eff6ff', color: '#1d4ed8', border: '1px solid #93c5fd', borderRadius: '6px', padding: '3px 7px', fontSize: '10.5px', fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
                                    >
                                      {dn.ingestionStatus === 'quarantined' ? 'Remediate' : 'Inspect'}
                                    </button>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div style={{ fontSize: '11.5px', color: '#64748b' }}>No notifications stored from this source yet.</div>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Section 7: Duplicate Detection Report & Admin Approval History */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '10px' }}>
                  <div
                    data-testid="admin-duplicate-detection-report"
                    style={{ background: '#ffffff', border: '1px solid #bae6fd', borderRadius: '12px', padding: '12px' }}
                  >
                    <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
                      🔁 Duplicate Detection Report
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#475569', display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '6px' }}>
                      <span>Duplicates Prevented: <strong>{ingestionTelemetry.duplicateReport?.totalDuplicatesPrevented ?? ingestionTelemetry.dashboardSummary?.duplicateRecordsDetected ?? 0}</strong></span>
                      <span>Rejected Memory Suppressions: <strong>{ingestionTelemetry.duplicateReport?.rejectedMemoryCount ?? ingestionTelemetry.counts?.rejected ?? 0}</strong></span>
                    </div>
                    {Array.isArray(ingestionTelemetry.duplicateReport?.bySource) && ingestionTelemetry.duplicateReport.bySource.length > 0 ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {ingestionTelemetry.duplicateReport.bySource.map((dsItem) => (
                          <span key={dsItem.sourceKey} style={{ fontSize: '11px', background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '2px 7px', fontWeight: 700, color: '#334155' }}>
                            {dsItem.sourceKey}: {dsItem.duplicatesSkipped} skipped
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div style={{ fontSize: '11.5px', color: '#64748b' }}>No duplicate skips recorded in the latest source runs.</div>
                    )}
                  </div>

                  <div
                    data-testid="admin-approval-history"
                    style={{ background: '#ffffff', border: '1px solid #bae6fd', borderRadius: '12px', padding: '12px' }}
                  >
                    <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
                      📜 Admin Approval &amp; Audit History ({ingestionTelemetry.recentApprovalHistory?.length || 0})
                    </div>
                    {Array.isArray(ingestionTelemetry.recentApprovalHistory) && ingestionTelemetry.recentApprovalHistory.length > 0 ? (
                      <div style={{ display: 'grid', gap: '5px', maxHeight: '140px', overflowY: 'auto' }}>
                        {ingestionTelemetry.recentApprovalHistory.map((hItem, idx) => (
                          <div key={`${hItem.notificationId || idx}-${hItem.at || idx}-${idx}`} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '6px 8px', fontSize: '11px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                              <strong style={{ color: hItem.changeType === 'manual_reject' ? '#b91c1c' : '#15803d' }}>
                                {hItem.changeType}
                              </strong>
                              <span style={{ color: '#64748b' }}>{formatTelemetryTimestamp(hItem.at)}</span>
                            </div>
                            <div style={{ color: '#0f172a', fontWeight: 700 }}>{hItem.service}</div>
                            <div style={{ color: '#475569' }}>
                              By: <strong>{hItem.actor}</strong>
                              {hItem.summary ? ` • ${hItem.summary}` : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={{ fontSize: '11.5px', color: '#64748b' }}>No Admin approval or rejection audit records logged yet.</div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Admin Ingestion Pending Review Approval Queue Panel */}
        {isAdmin && showPendingQueue && (
          <div
            style={{
              background: '#fffbeb',
              border: '2px solid #fde68a',
              borderRadius: '16px',
              padding: '20px',
              display: 'grid',
              gap: '14px',
              boxShadow: '0 4px 16px rgba(217, 119, 6, 0.08)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#92400e', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>{ui.pendingQueueTitle}</span>
                  <span style={{ background: '#ea580c', color: 'white', padding: '2px 8px', borderRadius: '12px', fontSize: '12px' }}>
                    {adminSummaryCounts.pending === null ? (queueStates.pending?.status === 'loading' ? '…' : '—') : adminSummaryCounts.pending} {ui.pendingQueueCount}
                  </span>
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#b45309' }}>
                  {ui.pendingQueueDesc}
                </p>
              </div>
              <button
                onClick={() => setShowPendingQueue(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#b45309' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Separate Pending Sub-Views: New Notifications vs Date Corrections & Updates */}
            <div data-testid="admin-pending-subtabs" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setPendingQueueTab('all')}
                style={{
                  background: pendingQueueTab === 'all' ? '#92400e' : '#ffffff',
                  color: pendingQueueTab === 'all' ? '#ffffff' : '#92400e',
                  border: '1px solid #f59e0b',
                  padding: '6px 12px',
                  borderRadius: '10px',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                All Pending ({pendingSubViewData.total})
              </button>
              <button
                type="button"
                data-testid="pending-tab-new"
                onClick={() => setPendingQueueTab('new_pending')}
                style={{
                  background: pendingQueueTab === 'new_pending' ? '#0369a1' : '#ffffff',
                  color: pendingQueueTab === 'new_pending' ? '#ffffff' : '#0369a1',
                  border: '1px solid #38bdf8',
                  padding: '6px 12px',
                  borderRadius: '10px',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                {ui.pendingNewTabLabel || 'New Notifications Pending Approval'} ({pendingSubViewData.newCount})
              </button>
              <button
                type="button"
                data-testid="pending-tab-date-corrections"
                onClick={() => setPendingQueueTab('date_corrections')}
                style={{
                  background: pendingQueueTab === 'date_corrections' ? '#7e22ce' : '#ffffff',
                  color: pendingQueueTab === 'date_corrections' ? '#ffffff' : '#7e22ce',
                  border: '1px solid #c084fc',
                  padding: '6px 12px',
                  borderRadius: '10px',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                {ui.pendingDateCorrectionsTabLabel || 'Date Corrections & Updates Pending Approval'} ({pendingSubViewData.dateCorrectionCount})
              </button>
            </div>

            {queueStates.pending?.status === 'loading' ? (
              <div style={{ background: '#ffffff', padding: '16px', borderRadius: '10px', textAlign: 'center', color: '#0369a1', fontWeight: 700, fontSize: '13px' }}>
                {resolvedLang === 'en' ? 'Loading pending review queue...' : 'ஒப்புதல் நிலுவை வரிசை ஏற்றப்படுகிறது...'}
              </div>
            ) : (queueStates.pending?.status === 'auth_error' || queueStates.pending?.status === 'error') ? (
              <div role="alert" style={{ background: '#ffffff', padding: '16px', borderRadius: '10px', textAlign: 'center', color: '#991b1b', fontWeight: 700, fontSize: '13px' }}>
                {queueStates.pending.error}
              </div>
            ) : pendingSubViewData.displayed.length === 0 ? (
              <div style={{ background: '#ffffff', padding: '16px', borderRadius: '10px', textAlign: 'center', color: '#15803d', fontWeight: 700, fontSize: '13px' }}>
                {ui.pendingQueueEmpty}
              </div>
            ) : (
              <div style={{ display: 'grid', gap: '12px', maxHeight: '420px', overflowY: 'auto' }}>
                {pendingSubViewData.displayed.map((cand) => (
                  <div
                    key={cand.id}
                    style={{
                      background: '#ffffff',
                      border: '1px solid #fed7aa',
                      borderRadius: '12px',
                      padding: '16px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '12px'
                    }}
                  >
                    <div style={{ flex: 1, minWidth: '280px' }}>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '6px' }}>
                        <span style={{ fontSize: '11px', fontWeight: 800, background: cand.parentNotificationId ? '#f3e8ff' : '#e0f2fe', color: cand.parentNotificationId ? '#7e22ce' : '#0369a1', border: `1px solid ${cand.parentNotificationId ? '#d8b4fe' : '#7dd3fc'}`, padding: '2px 8px', borderRadius: '6px' }}>
                          {cand.parentNotificationId
                            ? 'UPDATE_REVIEW_PENDING'
                            : (ui.statusLabels?.AWAITING_ADMIN_APPROVAL || 'PENDING — Awaiting Admin Approval')}
                        </span>
                        {cand.sourceKey && (
                          <span style={{ fontSize: '10.5px', fontWeight: 700, background: '#f1f5f9', color: '#334155', padding: '2px 7px', borderRadius: '6px' }}>
                            Source: {cand.sourceKey}
                          </span>
                        )}
                        <span style={{ fontSize: '11px', fontWeight: 800, background: '#fef3c7', color: '#b45309', padding: '2px 8px', borderRadius: '6px' }}>
                          {cand.category?.toUpperCase() || 'EXAM'}
                        </span>
                        <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>{cand.organization}</span>
                        {(cand.officialNotificationNumber || cand.notificationNo) && (
                          <span style={{ fontSize: '11px', color: '#0369a1', fontWeight: 700 }}>#{cand.officialNotificationNumber || cand.notificationNo}</span>
                        )}
                        {cand.verifiedBy && (
                          <span style={{ fontSize: '11px', fontWeight: 700, background: '#dcfce7', color: '#15803d', padding: '2px 8px', borderRadius: '6px' }}>
                            Evidence Checked: {cand.verifiedBy}
                          </span>
                        )}
                        {typeof cand.trustScore === 'number' && (
                          <span style={{ fontSize: '11px', fontWeight: 800, background: cand.trustScore >= 85 ? '#dcfce7' : '#e0f2fe', color: cand.trustScore >= 85 ? '#15803d' : '#0369a1', padding: '2px 8px', borderRadius: '6px' }}>
                            Trust: {cand.trustScore}/100 ({cand.docVerificationStatus || 'unverified'})
                          </span>
                        )}
                        {(cand.hasCorrigendum || cand.parentNotificationId) && (
                          <span style={{ fontSize: '11px', fontWeight: 800, background: '#f3e8ff', color: '#7e22ce', border: '1px solid #d8b4fe', padding: '2px 8px', borderRadius: '6px' }}>
                            {cand.parentNotificationId
                              ? `Update Proposal → Merges into ${cand.parentNotificationId}`
                              : 'Corrigendum Proposal'}
                          </span>
                        )}
                        {cand.updateCategory && cand.updateCategory !== 'new_notification' && (
                          <span style={{ fontSize: '10.5px', fontWeight: 800, background: '#ede9fe', color: '#5b21b6', border: '1px solid #c4b5fd', padding: '2px 7px', borderRadius: '6px' }}>
                            {cand.updateCategory}
                          </span>
                        )}
                        {Array.isArray(cand.changedFields) && cand.changedFields.length > 0 && (
                          <span style={{ fontSize: '10.5px', fontWeight: 700, background: '#faf5ff', color: '#6b21a8', padding: '2px 7px', borderRadius: '6px' }}>
                            Changed: {cand.changedFields.join(', ')}
                          </span>
                        )}
                      </div>
                      {cand.corrigendumSummary && (
                        <div style={{ fontSize: '11.5px', color: '#7e22ce', fontWeight: 700, marginBottom: '4px' }}>
                          {cand.corrigendumSummary}
                        </div>
                      )}
                      <div style={{ fontWeight: 800, fontSize: '15px', color: '#0f172a', marginBottom: '6px' }}>
                        {cand.service}
                      </div>
                      {/* Section 7: Old Value vs New Value comparison for update proposals */}
                      {(() => {
                        const diffs = Array.isArray(cand.fieldDiffs) && cand.fieldDiffs.length > 0
                          ? cand.fieldDiffs
                          : (cand.previousValuesSnapshot && Array.isArray(cand.changedFields)
                            ? cand.changedFields
                                .filter((f) => f && f !== 'contentHash')
                                .map((field) => ({
                                  field,
                                  oldValue: String(cand.previousValuesSnapshot[field] ?? '').trim() || '—',
                                  newValue: String((cand.proposedFields?.[field] ?? cand[field]) ?? '').trim() || '—'
                                }))
                            : []);
                        if (!diffs.length) return null;
                        return (
                          <div
                            data-testid="pending-update-diff-table"
                            style={{ background: '#faf5ff', border: '1px solid #e9d5ff', borderRadius: '8px', padding: '8px 10px', marginBottom: '8px', fontSize: '11.5px' }}
                          >
                            <div style={{ fontWeight: 800, color: '#6b21a8', marginBottom: '4px' }}>
                              Proposed Changes (Old Value → New Value)
                            </div>
                            <div style={{ display: 'grid', gap: '4px' }}>
                              {diffs.map((d) => (
                                <div key={d.field} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                                  <strong style={{ color: '#334155', minWidth: '105px' }}>{d.field}:</strong>
                                  <span style={{ color: '#991b1b', textDecoration: 'line-through', background: '#fee2e2', padding: '1px 6px', borderRadius: '4px' }}>{d.oldValue}</span>
                                  <span style={{ color: '#64748b' }}>→</span>
                                  <span style={{ color: '#166534', fontWeight: 800, background: '#dcfce7', padding: '1px 6px', borderRadius: '4px' }}>{d.newValue}</span>
                                </div>
                              ))}
                            </div>
                            {cand.updateEvidence && (
                              <div
                                data-testid="pending-update-evidence"
                                style={{ marginTop: '6px', paddingTop: '6px', borderTop: '1px dashed #d8b4fe', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', fontSize: '11px', color: '#475569' }}
                              >
                                <strong style={{ color: '#4c1d95' }}>Supporting Evidence:</strong>
                                {cand.updateEvidence.publicationDate && (
                                  <span>Published: <strong>{cand.updateEvidence.publicationDate}</strong></span>
                                )}
                                {cand.updateEvidence.docVerificationStatus && (
                                  <span>Doc Check: <strong>{cand.updateEvidence.docVerificationStatus}</strong></span>
                                )}
                                {isSafeHttpUrl(cand.updateEvidence.officialSourceUrl) && (
                                  <a
                                    href={cand.updateEvidence.officialSourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{ color: '#0284c7', textDecoration: 'underline', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                                  >
                                    <span>Official Source Evidence</span> <ExternalLink size={11} />
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '11.5px', color: '#475569', marginBottom: '4px' }}>
                        <span>📅 {ui.openingDateLabel} <strong>{cand.openingDate || (resolvedLang === 'en' ? 'Date Not Announced' : 'தேதி அறிவிக்கப்படவில்லை')}</strong></span>
                        <span>⏳ {ui.closingDateLabel} <strong>{cand.closingDate || (resolvedLang === 'en' ? 'Date Not Announced' : 'தேதி அறிவிக்கப்படவில்லை')}</strong></span>
                        <span>📝 Exam: <strong>{cand.examDate || (resolvedLang === 'en' ? 'Date Not Announced' : 'தேதி அறிவிக்கப்படவில்லை')}</strong></span>
                        {cand.admitCardDate && <span>🎫 Admit Card: <strong>{cand.admitCardDate}</strong></span>}
                        {cand.answerKeyDate && <span>🗝️ Answer Key: <strong>{cand.answerKeyDate}</strong></span>}
                        {cand.resultDate && <span>🏆 Result: <strong>{cand.resultDate}</strong></span>}
                        {cand.posts && <span>👥 Vacancies: <strong>{cand.posts}</strong></span>}
                        {cand.qualification && <span>🎓 Qual: <strong>{cand.qualification}</strong></span>}
                        {cand.applicationFee && <span>💳 Fee: <strong>{cand.applicationFee}</strong></span>}
                      </div>
                      <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', fontSize: '12px', color: '#475569' }}>
                        {isSafeHttpUrl(cand.detailsLink) && (
                          <a href={cand.detailsLink} target="_blank" rel="noopener noreferrer" style={{ color: '#0284c7', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
                            <span>{ui.pdfDetailsBtn}</span> <ExternalLink size={12} />
                          </a>
                        )}
                        {isSafeHttpUrl(cand.officialPdfUrl) && cand.officialPdfUrl !== cand.detailsLink && (
                          <a href={cand.officialPdfUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#0284c7', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
                            <span>Official PDF</span> <ExternalLink size={12} />
                          </a>
                        )}
                        {isSafeHttpUrl(cand.applyLink) && (
                          <a href={cand.applyLink} target="_blank" rel="noopener noreferrer" style={{ color: '#15803d', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
                            <span>Direct Apply URL</span> <ExternalLink size={12} />
                          </a>
                        )}
                        {isSafeHttpUrl(cand.admitCardUrl) && (
                          <a href={cand.admitCardUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#0369a1', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
                            <span>Hall Ticket / Admit Card</span> <ExternalLink size={12} />
                          </a>
                        )}
                        {isSafeHttpUrl(cand.answerKeyUrl) && (
                          <a href={cand.answerKeyUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#7e22ce', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
                            <span>Official Answer Key</span> <ExternalLink size={12} />
                          </a>
                        )}
                        {isSafeHttpsUrl(cand.resultUrl || cand.verifiedResultLink) && (
                          <a href={cand.resultUrl || cand.verifiedResultLink} target="_blank" rel="noopener noreferrer" style={{ color: '#166534', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
                            <span>Official Result URL</span> <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => openEditVerifyModal(cand)}
                        style={{
                          background: '#eff6ff',
                          color: '#1d4ed8',
                          border: '1px solid #93c5fd',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          fontWeight: 700,
                          fontSize: '12px',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px'
                        }}
                      >
                        <Pencil size={13} /> <span>{ui.editVerifyBtn || 'Edit & Verify'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleApprovePending(cand.id)}
                        disabled={Boolean(inFlightActions[cand.id])}
                        style={{
                          background: 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)',
                          color: '#ffffff',
                          border: 'none',
                          padding: '8px 14px',
                          borderRadius: '8px',
                          fontWeight: 800,
                          fontSize: '12px',
                          cursor: inFlightActions[cand.id] ? 'not-allowed' : 'pointer',
                          opacity: inFlightActions[cand.id] ? 0.6 : 1,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          boxShadow: '0 2px 8px rgba(22, 163, 74, 0.25)'
                        }}
                      >
                        <Check size={14} /> <span>{inFlightActions[cand.id] === 'approve' ? '…' : ui.approveBtn}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRejectPending(cand.id)}
                        disabled={Boolean(inFlightActions[cand.id])}
                        style={{
                          background: '#fee2e2',
                          color: '#b91c1c',
                          border: '1px solid #fca5a5',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          fontWeight: 700,
                          fontSize: '12px',
                          cursor: inFlightActions[cand.id] ? 'not-allowed' : 'pointer',
                          opacity: inFlightActions[cand.id] ? 0.6 : 1,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        <Trash2 size={14} /> <span>{inFlightActions[cand.id] === 'reject' ? '…' : ui.rejectBtn}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Search Bar & Auto-Hide Option */}
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="service-search search-in-tables" style={{ flex: 1, margin: 0, minWidth: '280px' }}>
            <Search size={18} />
            <input
              id="notifications-search-input"
              name="notifications_search"
              type="text"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ui.searchPlaceholder}
            />
            {query && <span className="search-count-pill">{filteredNotifications.length} {ui.resultsCountSuffix}</span>}
          </div>

          <label
            htmlFor="notifications-autohide-expired"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              background: '#fffbeb',
              border: '1px solid #fde68a',
              padding: '9px 16px',
              borderRadius: '12px',
              fontSize: '12px',
              fontWeight: 800,
              color: '#b45309',
              cursor: 'pointer'
            }}
          >
            <input
              id="notifications-autohide-expired"
              name="autohide_expired"
              type="checkbox"
              checked={autoHideExpired}
              onChange={(e) => setAutoHideExpired(e.target.checked)}
              style={{ accentColor: '#d97706', width: '16px', height: '16px', cursor: 'pointer' }}
            />
            <span>{ui.hideFinished}</span>
          </label>
        </div>

        {/* 2. CATEGORY SELECTOR CHIPS */}
        <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px', scrollbarWidth: 'thin' }}>
          {Object.entries(CATEGORY_CONFIG).map(([key, cfg]) => {
            const Icon = cfg.icon;
            const isSelected = activeCategory === key;
            const count = counts[key] || 0;
            const catLabel = ui.categories?.[key] || cfg.label;

            return (
              <button
                key={key}
                data-category={key}
                className={`category-chip tab-btn ${isSelected ? 'category-active' : ''}`}
                onClick={() => setActiveCategory(key)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '9px 14px',
                  borderRadius: '12px',
                  border: isSelected ? `2px solid ${cfg.color}` : '1px solid #e2e8f0',
                  background: isSelected ? cfg.color : '#ffffff',
                  color: isSelected ? '#ffffff' : '#334155',
                  fontWeight: 800,
                  fontSize: '12px',
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  boxShadow: isSelected ? `0 4px 12px ${cfg.color}33` : 'none'
                }}
              >
                <Icon size={14} />
                <span>{catLabel}</span>
                <span
                  style={{
                    background: isSelected ? 'rgba(255,255,255,0.25)' : '#f1f5f9',
                    color: isSelected ? '#ffffff' : '#475569',
                    padding: '2px 7px',
                    borderRadius: '10px',
                    fontSize: '11px',
                    fontWeight: 800
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* 3. DUAL-STATUS SMART FILTER PILLS */}
        <div
          style={{
            display: 'flex',
            gap: '8px',
            flexWrap: 'wrap',
            alignItems: 'center',
            paddingTop: '6px',
            borderTop: '1px solid #f1f5f9'
          }}
        >
          <span style={{ fontSize: '12px', fontWeight: 800, color: '#64748b' }}>{ui.filterHeading}</span>

          <button
            className={`status-pill-btn ${statusFilter === 'all' ? 'pill-active' : ''}`}
            onClick={() => setStatusFilter('all')}
          >
            {ui.filterAll}
          </button>

          <button
            data-testid="lifecycle-view-open"
            className={`status-pill-btn ${statusFilter === 'active_app' ? 'pill-active' : ''}`}
            onClick={() => setStatusFilter('active_app')}
            style={statusFilter === 'active_app' ? { background: '#15803d', color: '#ffffff', borderColor: '#15803d' } : {}}
          >
            {ui.filterActiveApp} ({lifecycleViewCounts.openApplications})
          </button>

          <button
            data-testid="lifecycle-view-upcoming-applications"
            className={`status-pill-btn ${statusFilter === 'upcoming_applications' ? 'pill-active' : ''}`}
            onClick={() => setStatusFilter('upcoming_applications')}
            style={statusFilter === 'upcoming_applications' ? { background: '#b45309', color: '#ffffff', borderColor: '#b45309' } : {}}
          >
            {ui.filterUpcomingApp || (resolvedLang === 'en' ? '⏳ Upcoming Applications' : '⏳ விரைவில் தொடங்கும் விண்ணப்பங்கள்')} ({lifecycleViewCounts.upcomingApplications})
          </button>

          <button
            data-testid="lifecycle-view-closed-applications"
            className={`status-pill-btn ${statusFilter === 'closed_applications' ? 'pill-active' : ''}`}
            onClick={() => setStatusFilter('closed_applications')}
            style={statusFilter === 'closed_applications' ? { background: '#64748b', color: '#ffffff', borderColor: '#64748b' } : {}}
          >
            {ui.filterAppClosed || 'Closed Applications'}{(isAdmin || statusFilter === 'closed_applications') ? ` (${lifecycleViewCounts.closedApplications})` : ''}
          </button>

          <button
            data-testid="lifecycle-view-upcoming-exams"
            className={`status-pill-btn ${statusFilter === 'upcoming_exams' ? 'pill-active' : ''}`}
            onClick={() => setStatusFilter('upcoming_exams')}
            style={statusFilter === 'upcoming_exams' ? { background: '#0284c7', color: '#ffffff', borderColor: '#0284c7' } : {}}
          >
            {ui.filterUpcomingExam} ({lifecycleViewCounts.upcomingExams})
          </button>

          <button
            data-testid="lifecycle-view-completed-exams"
            className={`status-pill-btn ${statusFilter === 'exam_completed' ? 'pill-active' : ''}`}
            onClick={() => setStatusFilter('exam_completed')}
            style={statusFilter === 'exam_completed' ? { background: '#9a3412', color: '#ffffff', borderColor: '#9a3412' } : {}}
          >
            {ui.filterExamCompleted || 'Completed Exams'}{(isAdmin || statusFilter === 'exam_completed') ? ` (${lifecycleViewCounts.completedExams})` : ''}
          </button>

          <button
            data-testid="lifecycle-view-results-awaited"
            className={`status-pill-btn ${statusFilter === 'results_awaited' ? 'pill-active' : ''}`}
            onClick={() => setStatusFilter('results_awaited')}
            style={statusFilter === 'results_awaited' ? { background: '#c2410c', color: '#ffffff', borderColor: '#c2410c' } : {}}
          >
            {ui.filterResultsAwaited}{(isAdmin || statusFilter === 'results_awaited') ? ` (${lifecycleViewCounts.resultsAwaited})` : ''}
          </button>

          <button
            data-testid="lifecycle-view-results-published"
            className={`status-pill-btn ${statusFilter === 'results_published' ? 'pill-active' : ''}`}
            onClick={() => setStatusFilter('results_published')}
            style={statusFilter === 'results_published' ? { background: '#166534', color: '#ffffff', borderColor: '#166534' } : {}}
          >
            {ui.filterResultsPublished}{(isAdmin || statusFilter === 'results_published') ? ` (${lifecycleViewCounts.resultsPublished})` : ''}
          </button>

          {isAdmin && (
            <button
              data-testid="lifecycle-view-closed-archived"
              className={`status-pill-btn ${statusFilter === 'archived' ? 'pill-active' : ''}`}
              onClick={() => setStatusFilter('archived')}
              style={statusFilter === 'archived' ? { background: '#475569', color: '#ffffff', borderColor: '#475569' } : {}}
            >
              {ui.filterArchived || ui.filterClosedArchived} ({lifecycleViewCounts.archived})
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              data-testid="lifecycle-view-pending-approval"
              className={`status-pill-btn ${showPendingQueue ? 'pill-active' : ''}`}
              onClick={() => setShowPendingQueue((v) => !v)}
              style={showPendingQueue ? { background: '#b45309', color: '#ffffff', borderColor: '#b45309' } : { borderColor: '#f59e0b', color: '#92400e', background: '#fffbeb' }}
            >
              📥 {resolvedLang === 'en' ? 'Pending Approval' : 'ஒப்புதல் நிலுவை (Pending Approval)'} ({adminSummaryCounts.pending === null ? '…' : adminSummaryCounts.pending})
            </button>
          )}

          {lifecycleViewCounts.postponed > 0 && (
            <button
              data-testid="lifecycle-view-postponed"
              className={`status-pill-btn ${statusFilter === 'postponed' ? 'pill-active' : ''}`}
              onClick={() => setStatusFilter('postponed')}
              style={statusFilter === 'postponed' ? { background: '#b45309', color: '#ffffff', borderColor: '#b45309' } : {}}
            >
              {ui.filterPostponed} ({lifecycleViewCounts.postponed})
            </button>
          )}

          <button
            className={`status-pill-btn ${statusFilter === 'updates' ? 'pill-active' : ''}`}
            onClick={() => setStatusFilter('updates')}
          >
            {ui.filterUpdates}
          </button>
        </div>
      </div>

      {/* 4. NOTIFICATION CARDS GRID */}
      <div style={{ marginTop: '20px' }}>
        {isLoadingNotifications ? (
          <div
            data-testid={isAdmin ? 'admin-notifications-loading' : 'public-notifications-loading'}
            style={{
              textAlign: 'center',
              background: '#ffffff',
              border: '1.5px solid #bae6fd',
              borderRadius: '20px',
              padding: '44px 20px',
              color: '#0369a1'
            }}
          >
            <RefreshCw size={36} className="animate-spin" style={{ marginBottom: '12px' }} />
            <h3 style={{ fontSize: '17px', fontWeight: 800, color: '#0f172a', margin: '0 0 6px' }}>
              {isAdmin
                ? (resolvedLang === 'en'
                  ? 'Loading database notifications...'
                  : 'தரவுத்தள அறிவிப்புகள் ஏற்றப்படுகின்றன (Loading database notifications)...')
                : (resolvedLang === 'en'
                  ? 'Loading verified official notifications...'
                  : 'சரிபார்க்கப்பட்ட அதிகாரப்பூர்வ அறிவிப்புகள் ஏற்றப்படுகின்றன...')}
            </h3>
            <p style={{ fontSize: '13px', color: '#475569', margin: 0 }}>
              {isAdmin
                ? (resolvedLang === 'en'
                  ? 'Fetching live records directly from MongoDB (static seed data is never used for Admin counts).'
                  : 'நேரடி தரவுத்தளப் பதிவுகள் பெறப்படுகின்றன (தற்காலிக seed பதிவுகள் காட்டப்படாது).')
                : (resolvedLang === 'en'
                  ? 'Fetching verified live opportunities and official updates.'
                  : 'தற்போதைய அதிகாரப்பூர்வ வேலைவாய்ப்பு மற்றும் தேர்வு அறிவிப்புகள் பெறப்படுகின்றன.')}
            </p>
          </div>
        ) : notificationsFetchError ? (
          <div
            role="alert"
            data-testid={isAdmin ? 'admin-notifications-fetch-error' : 'public-notifications-fetch-error'}
            style={{
              textAlign: 'center',
              background: '#fef2f2',
              border: '1.5px solid #fca5a5',
              borderRadius: '20px',
              padding: '40px 20px',
              color: '#991b1b'
            }}
          >
            <ShieldAlert size={42} color="#dc2626" style={{ marginBottom: '12px' }} />
            <h3 style={{ fontSize: '17px', fontWeight: 800, color: '#991b1b', margin: '0 0 8px' }}>
              {isAdmin
                ? (resolvedLang === 'en'
                  ? 'Unable to load notifications from backend database'
                  : 'தரவுத்தள அறிவிப்புகளைப் பெற முடியவில்லை (Database Fetch Error)')
                : (resolvedLang === 'en'
                  ? 'Unable to load official notifications'
                  : 'அதிகாரப்பூர்வ அறிவிப்புகளைப் பெற முடியவில்லை')}
            </h3>
            <p style={{ fontSize: '13px', margin: '0 0 18px', maxWidth: '540px', marginInline: 'auto', fontWeight: 600 }}>
              {notificationsFetchError}
            </p>
            <button
              type="button"
              onClick={isAdmin ? refreshAllAdminData : handleManualSync}
              style={{
                background: '#dc2626',
                color: '#ffffff',
                border: 'none',
                padding: '10px 20px',
                borderRadius: '12px',
                fontWeight: 800,
                fontSize: '13px',
                cursor: 'pointer'
              }}
            >
              {isAdmin
                ? (resolvedLang === 'en' ? '🔄 Retry Database Fetch' : '🔄 மீண்டும் முயற்சிக்கவும் (Retry)')
                : (resolvedLang === 'en' ? '🔄 Retry Loading Notifications' : '🔄 மீண்டும் முயற்சிக்கவும் (Retry)')}
            </button>
          </div>
        ) : filteredNotifications.length === 0 ? (
          <div
            data-testid={isAdmin && notifications.length === 0 ? 'admin-notifications-empty-db' : 'notifications-empty-filter'}
            style={{
              textAlign: 'center',
              background: '#ffffff',
              border: '1.5px dashed #cbd5e1',
              borderRadius: '20px',
              padding: '50px 20px',
              color: '#64748b'
            }}
          >
            <Building2 size={48} color="#94a3b8" style={{ marginBottom: '14px' }} />
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#334155', margin: '0 0 8px' }}>
              {isAdmin && notifications.length === 0
                ? (resolvedLang === 'en' ? 'No Published Notifications in Database (0)' : 'தரவுத்தளத்தில் வெளியிடப்பட்ட அறிவிப்புகள் இல்லை (0)')
                : ui.emptyTitle}
            </h3>
            <p style={{ fontSize: '13px', margin: '0 0 20px', maxWidth: '500px', marginInline: 'auto' }}>
              {isAdmin && notifications.length === 0
                ? (resolvedLang === 'en'
                  ? 'The database currently contains 0 published notifications. Use Add Notification, Pending Approvals, or explicit Master Feed Sync if needed.'
                  : 'தற்போது தரவுத்தளத்தில் 0 வெளியிடப்பட்ட அறிவிப்புகள் உள்ளன. புதிய அறிவிப்பு சேர்க்கவும் அல்லது Pending Approvals சரிபார்க்கவும்.')
                : ui.emptySubtitle}
            </p>
            <button
              onClick={handleManualSync}
              style={{
                background: '#0284c7',
                color: '#ffffff',
                border: 'none',
                padding: '11px 22px',
                borderRadius: '12px',
                fontWeight: 800,
                fontSize: '13px',
                cursor: 'pointer'
              }}
            >
              {isAdmin ? ui.syncAllAction : ui.refreshAction}
            </button>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: '20px' }}>
            {filteredNotifications.map((notif) => {
              const catCfg = CATEGORY_CONFIG[notif.category] || CATEGORY_CONFIG.all;
              const Icon = catCfg.icon || Building2;
              const isNew = notif.isNew === true;
              const rawAppSt = notif.appStatus;
              const hasOpenExamConflict = notif.dateConsistency?.issues?.includes('APPLICATION_OPEN_EXAM_COMPLETED') === true;
              // Keep raw app status for filtering/audit, but show a clear review state to viewers.
              const appSt = hasOpenExamConflict
                ? {
                    ...rawAppSt,
                    label: resolvedLang === 'ta' ? '⚠️ தேதி சரிபார்ப்பு தேவை' : '⚠️ Date Verification Required',
                    countdown: resolvedLang === 'ta' ? 'அதிகாரப்பூர்வ தேதி சரிபார்ப்பு வரை விண்ணப்பம் நிறுத்தப்பட்டுள்ளது' : 'Apply paused pending official date check',
                    tagBg: '#fffbeb',
                    tagColor: '#92400e',
                    tagBorder: '#f59e0b'
                  }
                : rawAppSt;
              const examSt = notif.examStatus;
              const resSt = notif.resultStatus;
              const needsReview = notif.needsAdminReview === true;
              const adminSt = notif.adminVerificationStatus;
              const auditInfo = auditDetailsById[notif.id] || null;
              const auditTrailItems = auditInfo?.revisionHistory || notif.revisionHistory || [];
              const quarantineHistoryItems = auditInfo?.quarantineHistory || notif.quarantineHistory || [];

              return (
                <div
                  key={notif.id}
                  className="notification-card govt-job-card notification-row-card"
                  data-category={notif.category}
                  data-id={notif.id}
                  data-app-status={notif.applicationStatus}
                  data-exam-status={notif.examStatusCode}
                  data-result-status={notif.resultStatusCode}
                  data-lifecycle-status={notif.lifecycleStatus}
                  data-admin-status={adminSt?.code || ''}
                  style={{
                    background: '#ffffff',
                    border: needsReview
                      ? '1.5px solid #f59e0b'
                      : (notif.canShowApplyCta ? '1.5px solid #86efac' : (examSt.isUpcoming ? '1.5px solid #bae6fd' : '1.5px solid #e2e8f0')),
                    borderRadius: '20px',
                    padding: '22px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    boxShadow: notif.canShowApplyCta ? '0 8px 24px rgba(22, 163, 74, 0.08)' : '0 4px 16px rgba(0, 0, 0, 0.03)',
                    position: 'relative',
                    transition: 'transform 0.15s ease, box-shadow 0.15s ease'
                  }}
                >
                  <div>
                    {/* Top Organization Badge & Tags */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', marginBottom: '12px' }}>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            background: catCfg.bg,
                            color: catCfg.color,
                            border: `1px solid ${catCfg.color}33`,
                            padding: '4px 10px',
                            borderRadius: '20px',
                            fontSize: '11px',
                            fontWeight: 800
                          }}
                        >
                          <Icon size={12} />
                          <span>{notif.organization || 'Official Agency'}</span>
                        </span>

                        {isNew && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                              background: '#ef4444',
                              color: '#ffffff',
                              padding: '3px 8px',
                              borderRadius: '20px',
                              fontSize: '10px',
                              fontWeight: 900,
                              letterSpacing: '0.5px'
                            }}
                          >
                            <Flame size={11} /> NEW
                          </span>
                        )}
                        {notif.lifecycleMeta && (
                          <span
                            data-testid="card-lifecycle-badge"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              background: notif.lifecycleMeta.bg,
                              color: notif.lifecycleMeta.color,
                              border: `1px solid ${notif.lifecycleMeta.border}`,
                              padding: '3px 9px',
                              borderRadius: '20px',
                              fontSize: '10.5px',
                              fontWeight: 800
                            }}
                          >
                            {notif.lifecycleMeta.label}
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                        {(notif.notificationDate || notif.sourcePublishedAt) && notif.formattedNotificationDate && (
                          <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 700 }}>
                            {ui.publishedPrefix} {notif.formattedNotificationDate}
                          </span>
                        )}
                        {notif.formattedLastVerifiedAt && (
                          <span style={{ fontSize: '10px', color: '#475569', fontWeight: 600 }}>
                            {ui.lastVerifiedLabel} {notif.formattedLastVerifiedAt}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Notification Title */}
                    <h3 style={{ font: '800 16px/1.35 Manrope, sans-serif', color: '#0f172a', margin: '0 0 8px' }}>
                      {notif.service}
                    </h3>

                    {/* Post Name & Posts Count */}
                    {notif.postName && (
                      <div
                        style={{
                          fontSize: '12px',
                          color: '#0284c7',
                          fontWeight: 800,
                          marginBottom: '10px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          flexWrap: 'wrap'
                        }}
                      >
                        <span>🎯 {notif.postName}</span>
                        {notif.posts && (
                          <span style={{ color: '#047857', background: '#d1fae5', padding: '2px 8px', borderRadius: '8px', fontSize: '11px' }}>
                            {notif.posts}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Key Details Box */}
                    <div
                      style={{
                        background: '#f8fafc',
                        padding: '12px 14px',
                        borderRadius: '12px',
                        border: '1px solid #e2e8f0',
                        margin: '10px 0',
                        fontSize: '12px',
                        color: '#334155',
                        display: 'grid',
                        gap: '5px'
                      }}
                    >
                      <div>
                        <strong>🎓 {ui.qualificationLabel}</strong> {notif.qualification || 'Any Graduation'}
                      </div>
                      {notif.ageLimit && (
                        <div style={{ color: '#475569' }}>
                          <strong>⏳ {ui.ageLimitLabel}</strong> {notif.ageLimit}
                        </div>
                      )}
                      {notif.applicationFee && (
                        <div style={{ color: '#64748b', fontSize: '11.5px' }}>
                          <strong>💳 {ui.feeLabel}</strong> {notif.applicationFee}
                        </div>
                      )}
                      {(notif.admitCardDate || (notif.admitCardUrl && isSafeHttpsUrl(notif.admitCardUrl))) && (
                        <div style={{ color: '#0369a1', fontSize: '11.5px', fontWeight: 700, display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                          {notif.admitCardDate && <span><strong>{ui.admitCardDateLabel}</strong> {notif.formattedAdmitCardDate || notif.admitCardDate}</span>}
                          {notif.admitCardUrl && isSafeHttpsUrl(notif.admitCardUrl) && (
                            <a href={notif.admitCardUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#0284c7', textDecoration: 'underline' }}>
                              🎫 Hall Ticket / Admit Card ↗
                            </a>
                          )}
                        </div>
                      )}
                      {(notif.answerKeyDate || (notif.answerKeyUrl && isSafeHttpsUrl(notif.answerKeyUrl))) && (
                        <div style={{ color: '#6b21a8', fontSize: '11.5px', fontWeight: 700, display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                          {notif.answerKeyDate && <span><strong>🗝️ Answer Key:</strong> {notif.answerKeyDate}</span>}
                          {notif.answerKeyUrl && isSafeHttpsUrl(notif.answerKeyUrl) && (
                            <a href={notif.answerKeyUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#7e22ce', textDecoration: 'underline' }}>
                              🗝️ Official Answer Key ↗
                            </a>
                          )}
                        </div>
                      )}
                      {notif.isResultPublished && (
                        <div style={{ color: '#166534', fontSize: '11.5px', fontWeight: 800, display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                          {notif.resultDate && <span><strong>{ui.resultDateLabel}</strong> {notif.formattedResultDate || notif.resultDate}</span>}
                          {notif.verifiedResultUrl && isSafeHttpsUrl(notif.verifiedResultUrl) && (
                            <a href={notif.verifiedResultUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#15803d', textDecoration: 'underline' }}>
                              {ui.resultUrlLabel}
                            </a>
                          )}
                        </div>
                      )}
                      {notif.importantDetails && (
                        <div style={{ color: '#475569', fontSize: '11.5px', marginTop: '2px', lineHeight: 1.4, borderTop: '1px dashed #e2e8f0', paddingTop: '6px' }}>
                          ℹ️ {notif.importantDetails}
                        </div>
                      )}
                    </div>

                    {/* 3-TILE CLEAR DATE GRID */}
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: '8px',
                        fontSize: '11.5px',
                        margin: '14px 0 10px'
                      }}
                    >
                      {/* Tile 1: Application Start Date */}
                      <div
                        style={{
                          background: '#ffffff',
                          border: '1px solid #e2e8f0',
                          padding: '8px 10px',
                          borderRadius: '10px'
                        }}
                      >
                        <span style={{ color: '#64748b', fontSize: '10.5px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <Calendar size={11} color="#0284c7" /> {ui.openingDateLabel}
                        </span>
                        <strong style={{ color: '#0f172a', fontSize: '12.5px', marginTop: '2px', display: 'block' }}>
                          {notif.formattedOpeningDate}
                        </strong>
                      </div>

                      {/* Tile 2: Application Closing Date */}
                      <div
                        style={{
                          background: appSt.isExpired ? '#fef2f2' : (appSt.isLastDay ? '#fffbeb' : (appSt.isInvalid || appSt.hasMissingDeadline ? '#fff7ed' : '#f0fdf4')),
                          border: `1px solid ${appSt.isExpired ? '#fecaca' : (appSt.isLastDay ? '#fde68a' : (appSt.isInvalid || appSt.hasMissingDeadline ? '#fed7aa' : '#bbf7d0'))}`,
                          padding: '8px 10px',
                          borderRadius: '10px'
                        }}
                      >
                        <span
                          style={{
                            color: appSt.tagColor || '#15803d',
                            fontSize: '10.5px',
                            fontWeight: 800,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          <Clock size={11} /> {appSt.hasExtendedDeadline ? ui.extendedClosingDateLabel : ui.closingDateLabel}
                        </span>
                        <strong
                          style={{
                            color: appSt.tagColor || '#15803d',
                            fontSize: '12.5px',
                            marginTop: '2px',
                            display: 'block'
                          }}
                        >
                          {notif.formattedClosingDate}
                        </strong>
                        {appSt.hasExtendedDeadline && notif.formattedOriginalClosingDate && (
                          <span style={{ display: 'block', fontSize: '10px', color: '#64748b', marginTop: '2px' }}>
                            {ui.originalClosingDateLabel} {notif.formattedOriginalClosingDate}
                          </span>
                        )}
                      </div>

                      {/* Tile 3: Exam Date (Spans Full Width) */}
                      <div
                        style={{
                          gridColumn: '1 / -1',
                          background: examSt.isToday ? '#fff7ed' : (examSt.isUpcoming ? '#f0f9ff' : (examSt.isCompleted || examSt.isInvalid ? '#fef2f2' : '#f8fafc')),
                          border: `1px solid ${examSt.isToday ? '#ffedd5' : (examSt.isUpcoming ? '#bae6fd' : (examSt.isCompleted || examSt.isInvalid ? '#fecaca' : '#e2e8f0'))}`,
                          padding: '9px 12px',
                          borderRadius: '10px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '6px'
                        }}
                      >
                        <div>
                          <span
                            style={{
                              color: examSt.isToday ? '#ea580c' : (examSt.isUpcoming ? '#0369a1' : '#64748b'),
                              fontSize: '11px',
                              fontWeight: 800,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            <CalendarDays size={13} /> {ui.examDateLabel}
                          </span>
                          <strong
                            style={{
                              color: examSt.isToday ? '#c2410c' : (examSt.isUpcoming ? '#0c4a6e' : '#334155'),
                              fontSize: '13px',
                              marginTop: '2px',
                              display: 'block'
                            }}
                          >
                            {notif.formattedExamDate}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {/* INDEPENDENT TRIPLE-STATUS LIVE BADGES & COUNTDOWN CONTAINER */}
                    <div
                      style={{
                        display: 'grid',
                        gap: '6px',
                        background: '#fafafa',
                        padding: '10px 12px',
                        borderRadius: '12px',
                        border: '1px solid #f1f5f9',
                        margin: '10px 0'
                      }}
                    >
                      {/* 1. Application Status Pill & Countdown */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '3px 8px',
                            borderRadius: '12px',
                            background: appSt.tagBg,
                            color: appSt.tagColor,
                            border: `1px solid ${appSt.tagBorder}`,
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {appSt.label}
                        </span>

                        <span style={{ fontSize: '11px', fontWeight: 800, color: appSt.tagColor }}>
                          {appSt.countdown}
                        </span>
                      </div>

                      {/* 2. Exam Status Pill & Countdown */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', borderTop: '1px dashed #e2e8f0', paddingTop: '6px' }}>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '3px 8px',
                            borderRadius: '12px',
                            background: examSt.tagBg,
                            color: examSt.tagColor,
                            border: `1px solid ${examSt.tagBorder}`,
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {examSt.label}
                        </span>

                        <span style={{ fontSize: '11px', fontWeight: 800, color: examSt.tagColor }}>
                          {examSt.countdown}
                        </span>
                      </div>

                      {/* 3. Independent Verified Result Status Row */}
                      {resSt && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', borderTop: '1px dashed #e2e8f0', paddingTop: '6px' }}>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 800,
                              padding: '3px 8px',
                              borderRadius: '12px',
                              background: resSt.tagBg,
                              color: resSt.tagColor,
                              border: `1px solid ${resSt.tagBorder}`,
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {resSt.label}
                          </span>
                          {resSt.isPublished && resSt.resultLink && isSafeHttpsUrl(resSt.resultLink) && (
                            <a
                              href={resSt.resultLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ fontSize: '11px', fontWeight: 800, color: '#15803d', textDecoration: 'underline' }}
                            >
                              {ui.viewResultLink}
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    {/* ADMIN VERIFICATION STATUS, BLOCKING REASONS & AUDIT TRAIL */}
                    {isAdmin && adminSt && (
                      <div
                        data-testid="admin-verification-status-panel"
                        style={{
                          marginTop: '8px',
                          background: '#f8fafc',
                          border: `1px solid ${adminSt.border}`,
                          borderRadius: '10px',
                          padding: '8px 10px',
                          display: 'grid',
                          gap: '6px',
                          fontSize: '11.5px'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                          <span
                            style={{
                              background: adminSt.bg,
                              color: adminSt.color,
                              border: `1px solid ${adminSt.border}`,
                              padding: '2px 8px',
                              borderRadius: '8px',
                              fontWeight: 800,
                              fontSize: '11px'
                            }}
                          >
                            {adminSt.label}
                          </span>

                          <button
                            type="button"
                            onClick={() => toggleAuditTrail(notif)}
                            style={{
                              background: 'transparent',
                              color: '#0369a1',
                              border: 'none',
                              cursor: 'pointer',
                              fontSize: '11px',
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: 0
                            }}
                          >
                            <History size={12} /> <span>{ui.auditTrailTitle || 'Audit Trail'} ({auditTrailItems.length})</span>
                          </button>
                        </div>

                        {adminSt.blockingReasons?.length > 0 && !adminSt.isVerifiedPublished && !adminSt.isClosed && (
                          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                            {adminSt.blockingReasons.map((br) => (
                              <span
                                key={br.code}
                                style={{
                                  fontSize: '10.5px',
                                  fontWeight: 700,
                                  background: '#fffbeb',
                                  color: '#92400e',
                                  border: '1px solid #fde68a',
                                  padding: '1px 7px',
                                  borderRadius: '6px'
                                }}
                              >
                                • {br.label}
                              </span>
                            ))}
                          </div>
                        )}

                        {(adminSt.verifiedBy || adminSt.verifiedAt) && (
                          <div style={{ fontSize: '10.5px', color: '#475569' }}>
                            <strong>{ui.verifiedByLabel || 'Verified By:'}</strong> {adminSt.verifiedBy || 'admin'}
                            {adminSt.verifiedAt && (
                              <span> • <strong>{ui.verifiedAtLabel || 'Verified At:'}</strong> {new Date(adminSt.verifiedAt).toLocaleString()}</span>
                            )}
                          </div>
                        )}

                        {expandedAuditId === notif.id && (
                          <div style={{ borderTop: '1px dashed #cbd5e1', paddingTop: '6px', display: 'grid', gap: '4px', maxHeight: '140px', overflowY: 'auto', fontSize: '10.5px', color: '#334155' }}>
                            {quarantineHistoryItems.length > 0 && (
                              <div style={{ color: '#991b1b', fontWeight: 700 }}>
                                Quarantine History ({quarantineHistoryItems.length}): {quarantineHistoryItems.map((qh) => `${qh.previousQuarantineReason} → ${qh.movedToStatus} (${qh.remediatedBy || 'admin'})`).join(' | ')}
                              </div>
                            )}
                            {auditTrailItems.length === 0 ? (
                              <div style={{ color: '#64748b' }}>No recorded admin audit entries yet.</div>
                            ) : (
                              auditTrailItems.slice().reverse().map((entry, idx) => (
                                <div key={idx} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '4px 6px' }}>
                                  <strong>{entry.changeType || 'update'}</strong> by <strong>{entry.actor || entry.verifiedBy || 'admin'}</strong>
                                  {entry.revisedAt ? ` (${new Date(entry.revisedAt).toLocaleString()})` : ''}
                                  {entry.summary ? ` — ${entry.summary}` : ''}
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* DATE INCONSISTENCY / ADMIN REVIEW WARNING BANNER */}
                    {needsReview && notif.dateConsistency?.warnings?.length > 0 && (
                      <div
                        role="alert"
                        data-testid="admin-date-review-warning"
                        style={{
                          background: '#fffbeb',
                          border: '1px solid #f59e0b',
                          color: '#92400e',
                          padding: '9px 12px',
                          borderRadius: '10px',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          lineHeight: 1.45,
                          marginTop: '8px',
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '8px'
                        }}
                      >
                        <ShieldAlert size={16} color="#d97706" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <div>
                          <div>{notif.dateConsistency.warnings[0]}</div>
                          {appSt.isOpen && !notif.canShowApplyCta && (
                            <div style={{ fontSize: '10.5px', color: '#b45309', marginTop: '3px' }}>
                              {ui.adminReviewPausedNote}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* ACTION BUTTONS & OFFICIAL LINKS */}
                  <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid #f1f5f9', display: 'grid', gap: '8px' }}>
                    <div
                      style={{
                        display: 'flex',
                        gap: '8px',
                        alignItems: 'center'
                      }}
                    >
                      {/* Official PDF / Details Button — M-R3: strictly gated by safe HTTP/HTTPS scheme check */}
                      {isSafeHttpUrl(notif.detailsLink) && (
                        <a
                          href={notif.detailsLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            flex: 1,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            background: '#f8fafc',
                            color: '#334155',
                            border: '1px solid #cbd5e1',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            fontSize: '12px',
                            fontWeight: 700,
                            textDecoration: 'none'
                          }}
                        >
                          <FileText size={14} /> <span>{ui.pdfDetailsBtn}</span>
                        </a>
                      )}

                      {/* Official Apply CTA — strictly gated by application OPEN + safe HTTPS official URL + date consistency */}
                      {notif.applyCtaState === 'ACTIVE' && isSafeHttpsUrl(notif.applyLink) ? (
                        <a
                          href={notif.applyLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            flex: 1.3,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            background: 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)',
                            color: '#ffffff',
                            border: 'none',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            fontSize: '12px',
                            fontWeight: 800,
                            textDecoration: 'none',
                            boxShadow: '0 2px 8px rgba(22, 163, 74, 0.25)'
                          }}
                        >
                          <span>{ui.applyNowBtn}</span> <ExternalLink size={14} />
                        </a>
                      ) : (
                        <button
                          disabled
                          style={{
                            flex: 1.3,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            background: notif.applyCtaState === 'NEEDS_REVIEW_DISABLED' ? (adminSt?.bg || '#fef3c7') : '#f1f5f9',
                            color: notif.applyCtaState === 'NEEDS_REVIEW_DISABLED' ? (adminSt?.color || '#92400e') : '#94a3b8',
                            border: notif.applyCtaState === 'NEEDS_REVIEW_DISABLED' ? `1px solid ${adminSt?.border || '#f59e0b'}` : '1px solid #e2e8f0',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'not-allowed'
                          }}
                        >
                          <span>
                            {notif.applyCtaState === 'NEEDS_REVIEW_DISABLED'
                              ? (adminSt?.label || ui.applyPendingReviewBtn)
                              : (appSt.isExpired
                                ? ui.applyClosedBtn
                                : (appSt.status === 'NOT_STARTED' ? ui.applyNotStartedBtn : ui.applyDateUnverifiedBtn))}
                          </span>
                        </button>
                      )}

                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditVerifyModal(notif)}
                            title={ui.editVerifyBtn || 'Edit & Verify Evidence'}
                            style={{
                              background: '#eff6ff',
                              color: '#1d4ed8',
                              border: '1px solid #93c5fd',
                              padding: '9px 10px',
                              borderRadius: '10px',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '11.5px',
                              fontWeight: 800
                            }}
                          >
                            <Pencil size={14} />
                          </button>

                          {!notif.isArchived ? (
                            <button
                              type="button"
                              data-testid="admin-archive-btn"
                              onClick={() => handleArchiveNotification(notif)}
                              disabled={Boolean(inFlightActions[notif.id]) || notif.resultPending === true}
                              title={
                                notif.resultPending === true
                                  ? 'Protected: Result pending examinations cannot be archived until official result is published'
                                  : 'Archive notification non-destructively (preserves audit trail)'
                              }
                              style={{
                                background: notif.resultPending === true ? '#f1f5f9' : '#f8fafc',
                                color: notif.resultPending === true ? '#94a3b8' : '#475569',
                                border: '1px solid #cbd5e1',
                                padding: '9px',
                                borderRadius: '10px',
                                cursor: (Boolean(inFlightActions[notif.id]) || notif.resultPending === true) ? 'not-allowed' : 'pointer',
                                opacity: (Boolean(inFlightActions[notif.id]) || notif.resultPending === true) ? 0.55 : 1
                              }}
                            >
                              <Archive size={15} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-testid="admin-restore-btn"
                              onClick={() => handleRestoreNotification(notif)}
                              disabled={Boolean(inFlightActions[notif.id])}
                              title="Restore archived notification reversibly (preserves audit trail)"
                              style={{
                                background: '#ecfdf5',
                                color: '#047857',
                                border: '1px solid #6ee7b7',
                                padding: '9px',
                                borderRadius: '10px',
                                cursor: Boolean(inFlightActions[notif.id]) ? 'not-allowed' : 'pointer',
                                opacity: Boolean(inFlightActions[notif.id]) ? 0.6 : 1
                              }}
                            >
                              <RotateCcw size={15} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleDeleteNotification(notif.id)}
                            disabled={Boolean(inFlightActions[notif.id])}
                            title="Delete notification"
                            style={{
                              background: '#fee2e2',
                              color: '#dc2626',
                              border: '1px solid #fca5a5',
                              padding: '9px',
                              borderRadius: '10px',
                              cursor: inFlightActions[notif.id] ? 'not-allowed' : 'pointer',
                              opacity: inFlightActions[notif.id] ? 0.6 : 1
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </>
                      )}
                    </div>

                    {/* Reference-only official URL when application is CLOSED (never an active Apply CTA) */}
                    {appSt.isExpired && notif.hasVerifiedReferenceApplyUrl && isSafeHttpsUrl(notif.applyLink) && (
                      <div style={{ fontSize: '11px', color: '#64748b', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc', padding: '6px 10px', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
                        <span>{ui.referenceFooterLabel}</span>
                        <a
                          href={notif.applyLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: '#475569', fontWeight: 700, textDecoration: 'underline' }}
                        >
                          {ui.referenceFooterAction}
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 5. ADMIN ADD NOTIFICATION MODAL (WITH LIVE DATE VALIDATION & PREVIEW) */}
      {showAddModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.7)',
            backdropFilter: 'blur(6px)',
            zIndex: 99999,
            display: 'grid',
            placeItems: 'center',
            padding: '20px'
          }}
        >
          <div
            style={{
              background: 'white',
              borderRadius: '20px',
              padding: '24px 28px',
              width: 'min(620px, 94vw)',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 25px 60px rgba(0,0,0,0.4)',
              position: 'relative'
            }}
          >
            <button
              onClick={() => setShowAddModal(false)}
              style={{
                position: 'absolute',
                right: '16px',
                top: '16px',
                background: '#f1f5f9',
                border: 'none',
                borderRadius: '50%',
                width: '32px',
                height: '32px',
                cursor: 'pointer',
                display: 'grid',
                placeItems: 'center'
              }}
            >
              <X size={18} />
            </button>

            <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a', margin: '0 0 16px' }}>
              {modalMode === 'remediate'
                ? (ui.modalRemediateTitle || '🛡️ Quarantine Evidence Remediation')
                : (modalMode === 'edit' ? (ui.modalEditTitle || '🛡️ Edit & Verify Notification Evidence') : ui.modalTitle)}
            </h2>

            {modalMode === 'remediate' && editingNotification?.quarantineReason && (
              <div
                style={{
                  background: '#fef2f2',
                  border: '1px solid #fca5a5',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  marginBottom: '12px',
                  color: '#991b1b',
                  fontSize: '12px',
                  fontWeight: 700
                }}
              >
                Quarantine Reason: {editingNotification.quarantineReason} • Remediating moves this record to <strong>Pending Review</strong> only (never auto-published).
              </div>
            )}

            {isLegacyGenericDetailsLink && (
              <div
                data-testid="legacy-generic-details-warning"
                style={{
                  background: '#eff6ff',
                  border: '1px solid #93c5fd',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  marginBottom: '12px',
                  color: '#1e3a8a',
                  fontSize: '12px',
                  fontWeight: 700
                }}
              >
                {resolvedLang === 'en'
                  ? 'ℹ️ Legacy Generic Details URL detected: Entering a valid Official Notification PDF URL or Official Notification Page URL below will automatically sync Details URL so this record is not accidentally unverified.'
                  : 'ℹ️ பழைய பொதுவான அறிவிப்பு URL (Legacy Generic Details URL) கண்டறியப்பட்டது: கீழே செல்லுபடியாகும் அதிகாரப்பூர்வ PDF URL அல்லது அறிவிப்புப் பக்க URL-ஐ உள்ளிடும்போது Details URL தானாகப் புதுப்பிக்கப்படும்.'}
              </div>
            )}

            {(modalSubmitError || modalSubmitReasons.length > 0) && (
              <div
                role="alert"
                data-testid="modal-submit-error"
                style={{
                  background: '#fef2f2',
                  border: '1.5px solid #ef4444',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  marginBottom: '12px',
                  color: '#991b1b',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  display: 'grid',
                  gap: '6px'
                }}
              >
                {modalSubmitError && <div>{modalSubmitError}</div>}
                {modalSubmitReasons.length > 0 && (
                  <ul style={{ margin: '2px 0 0', paddingLeft: '18px', display: 'grid', gap: '4px', fontSize: '12px' }}>
                    {modalSubmitReasons.map((reason) => (
                      <li key={reason.code}>
                        <span>{reason.label}</span>
                        <span style={{ color: '#b91c1c', opacity: 0.8, marginLeft: '6px', fontSize: '11px' }}>
                          [{reason.code}]
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {modalEvidenceWarnings.length > 0 && (
              <div
                style={{
                  background: '#fffbeb',
                  border: '1px solid #f59e0b',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  marginBottom: '12px',
                  color: '#92400e',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'grid',
                  gap: '3px'
                }}
              >
                <div>Verification Readiness Checklist:</div>
                {modalEvidenceWarnings.map((w, i) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            )}

            {/* Live Admin Date Validation Warnings / Errors */}
            {adminValidation.errors.length > 0 && (
              <div
                style={{
                  background: '#fef2f2',
                  border: '1px solid #fca5a5',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  marginBottom: '12px',
                  color: '#991b1b',
                  fontSize: '12.5px',
                  fontWeight: 700
                }}
              >
                {adminValidation.errors.map((err, i) => (
                  <div key={i}>{err}</div>
                ))}
              </div>
            )}

            {adminValidation.warnings.length > 0 && (
              <div
                style={{
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  marginBottom: '12px',
                  color: '#92400e',
                  fontSize: '12.5px',
                  fontWeight: 700
                }}
              >
                {adminValidation.warnings.map((warn, i) => (
                  <div key={i}>{warn}</div>
                ))}
              </div>
            )}

            {/* Live Status Calculation Preview */}
            <div
              style={{
                background: '#f0f9ff',
                border: '1px solid #bae6fd',
                padding: '10px 14px',
                borderRadius: '10px',
                marginBottom: '14px',
                fontSize: '12px',
                display: 'grid',
                gap: '4px'
              }}
            >
              <div style={{ fontWeight: 800, color: '#0369a1' }}>
                {ui.modalLivePreview}
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, color: '#334155' }}>{ui.modalAppPrefix}</span>
                <span style={{ fontWeight: 800, color: adminValidation.appStatus.tagColor }}>
                  {adminValidation.appStatus.label} ({adminValidation.appStatus.countdown})
                </span>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, color: '#334155' }}>{ui.modalExamPrefix}</span>
                <span style={{ fontWeight: 800, color: adminValidation.examStatus.tagColor }}>
                  {adminValidation.examStatus.label} ({adminValidation.examStatus.countdown})
                </span>
              </div>
            </div>

            <form onSubmit={handleAddSubmit} style={{ display: 'grid', gap: '12px' }}>
              <label htmlFor="modal-notif-category" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                {ui.modalCategory}
                <select
                  id="modal-notif-category"
                  name="notification_category"
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px', fontWeight: 700 }}
                >
                  <option value="banking">🏦 {ui.categories?.banking || 'Banking & Finance'}</option>
                  <option value="upsc">🏛️ {ui.categories?.upsc || 'UPSC / Central Govt'}</option>
                  <option value="ssc">📑 {ui.categories?.ssc || 'SSC'}</option>
                  <option value="railway">🚆 {ui.categories?.railway || 'Railway / RRB'}</option>
                  <option value="tnpsc">🏢 {ui.categories?.tnpsc || 'TNPSC / State Govt'}</option>
                  <option value="police_defence">👮 {ui.categories?.police_defence || 'Police & Defence'}</option>
                  <option value="teaching">👨‍🏫 {ui.categories?.teaching || 'Teaching & TET'}</option>
                  <option value="medical">🏥 {ui.categories?.medical || 'Medical & Health'}</option>
                  <option value="entrance">🎓 {ui.categories?.entrance || 'Entrance Exams'}</option>
                  <option value="psu">🏭 {ui.categories?.psu || 'PSU & Technical'}</option>
                  <option value="other">📌 {ui.categories?.other || 'பிற தேர்வுகள் (Other Govt Jobs)'}</option>
                </select>
              </label>

              <label htmlFor="modal-notif-organization" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                {ui.modalOrg}
                <input
                  id="modal-notif-organization"
                  name="notification_organization"
                  type="text"
                  required
                  value={formData.organization}
                  onChange={(e) => setFormData({ ...formData, organization: e.target.value })}
                  placeholder="e.g. UPSC / SSC / TNPSC / SBI / Railway"
                  style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                />
              </label>

              <label htmlFor="modal-notif-service" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                {ui.modalTitleField}
                <input
                  id="modal-notif-service"
                  name="notification_title"
                  type="text"
                  required
                  value={formData.service}
                  onChange={(e) => setFormData({ ...formData, service: e.target.value })}
                  placeholder="e.g. TNPSC Group 4 & VAO Services Examination 2026"
                  style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                />
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label htmlFor="modal-notif-post" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalPostName}
                  <input
                    id="modal-notif-post"
                    name="notification_post"
                    type="text"
                    value={formData.postName}
                    onChange={(e) => setFormData({ ...formData, postName: e.target.value })}
                    placeholder="e.g. VAO / Junior Assistant"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
                <label htmlFor="modal-notif-posts" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalPosts}
                  <input
                    id="modal-notif-posts"
                    name="notification_posts_count"
                    type="text"
                    value={formData.posts}
                    onChange={(e) => setFormData({ ...formData, posts: e.target.value })}
                    placeholder="e.g. 8932+ Posts"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label htmlFor="modal-notif-qualification" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalQualification}
                  <input
                    id="modal-notif-qualification"
                    name="notification_qualification"
                    type="text"
                    value={formData.qualification}
                    onChange={(e) => setFormData({ ...formData, qualification: e.target.value })}
                    placeholder="e.g. 10th Pass / Degree"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
                <label htmlFor="modal-notif-age" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalAgeLimit}
                  <input
                    id="modal-notif-age"
                    name="notification_age_limit"
                    type="text"
                    value={formData.ageLimit}
                    onChange={(e) => setFormData({ ...formData, ageLimit: e.target.value })}
                    placeholder="e.g. 18 - 32 Years"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
              </div>

              {/* DATES SECTION (DD-MM-YYYY OR YYYY-MM-DD) */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label htmlFor="modal-notif-opening-date" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalOpeningDate}
                  <input
                    id="modal-notif-opening-date"
                    name="notification_opening_date"
                    type="text"
                    value={formData.openingDate}
                    onChange={(e) => setFormData({ ...formData, openingDate: e.target.value })}
                    placeholder="01-08-2026"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
                <label htmlFor="modal-notif-closing-date" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalClosingDate}
                  <input
                    id="modal-notif-closing-date"
                    name="notification_closing_date"
                    type="text"
                    value={formData.closingDate}
                    onChange={(e) => setFormData({ ...formData, closingDate: e.target.value })}
                    placeholder="30-09-2026"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label htmlFor="modal-notif-exam-date" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalExamDate}
                  <input
                    id="modal-notif-exam-date"
                    name="notification_exam_date"
                    type="text"
                    value={formData.examDate}
                    onChange={(e) => setFormData({ ...formData, examDate: e.target.value })}
                    placeholder={resolvedLang === 'en' ? '15-11-2026 or November 2026' : '15-11-2026 அல்லது November 2026'}
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
                <label htmlFor="modal-notif-fee" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalFee}
                  <input
                    id="modal-notif-fee"
                    name="notification_fee"
                    type="text"
                    value={formData.applicationFee}
                    onChange={(e) => setFormData({ ...formData, applicationFee: e.target.value })}
                    placeholder="e.g. ₹100 (SC/ST Nil)"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
              </div>

              <label htmlFor="modal-notif-details" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                {ui.modalDetails}
                <input
                  id="modal-notif-details"
                  name="notification_details"
                  type="text"
                  value={formData.importantDetails}
                  onChange={(e) => setFormData({ ...formData, importantDetails: e.target.value })}
                  placeholder="e.g. Tamil Eligibility Test + Single Paper OMR Test"
                  style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                />
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label htmlFor="modal-notif-number" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalOfficialNoticeNo || 'Official Notification Number:'}
                  <input
                    id="modal-notif-number"
                    name="notification_official_number"
                    type="text"
                    value={formData.officialNotificationNumber}
                    onChange={(e) => setFormData({ ...formData, officialNotificationNumber: e.target.value })}
                    placeholder="e.g. Advt. No. 08/2026"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
                <label htmlFor="modal-notif-official-pdf" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalOfficialPdfUrl || 'Official Notification PDF URL:'}
                  <input
                    id="modal-notif-official-pdf"
                    name="notification_official_pdf_url"
                    type="url"
                    value={formData.officialPdfUrl}
                    onChange={(e) => setFormData((prev) => syncLegacyGenericDetailsLink(prev, 'officialPdfUrl', e.target.value))}
                    placeholder="https://official-agency.gov.in/.../notice.pdf"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
              </div>

              <label htmlFor="modal-notif-official-page" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                {ui.modalOfficialNoticeUrl || 'Official Notification Page URL:'}
                <input
                  id="modal-notif-official-page"
                  name="notification_official_page_url"
                  type="url"
                  value={formData.officialNotificationUrl}
                  onChange={(e) => setFormData((prev) => syncLegacyGenericDetailsLink(prev, 'officialNotificationUrl', e.target.value))}
                  placeholder="https://official-agency.gov.in/recruitment/notice-2026"
                  style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                />
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label htmlFor="modal-notif-pdf-url" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalPdfUrl}
                  <input
                    id="modal-notif-pdf-url"
                    name="notification_pdf_url"
                    type="url"
                    value={formData.detailsLink}
                    onChange={(e) => setFormData({ ...formData, detailsLink: e.target.value })}
                    placeholder="https://..."
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
                <label htmlFor="modal-notif-apply-url" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalApplyUrl}
                  <input
                    id="modal-notif-apply-url"
                    name="notification_apply_url"
                    type="url"
                    value={formData.applyLink}
                    onChange={(e) => setFormData({ ...formData, applyLink: e.target.value })}
                    placeholder="https://..."
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
              </div>

              {/* LIFECYCLE DATES: ADMIT CARD, RESULT DATE, OFFICIAL RESULT URL & LIFECYCLE OVERRIDE */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label htmlFor="modal-notif-admit-card-date" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalAdmitCardDate || 'Admit Card Date (DD-MM-YYYY, optional):'}
                  <input
                    id="modal-notif-admit-card-date"
                    name="notification_admit_card_date"
                    type="text"
                    value={formData.admitCardDate}
                    onChange={(e) => setFormData({ ...formData, admitCardDate: e.target.value })}
                    placeholder="e.g. 05-11-2026"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
                <label htmlFor="modal-notif-result-date" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalResultDate || 'Result Publication Date (DD-MM-YYYY, optional):'}
                  <input
                    id="modal-notif-result-date"
                    name="notification_result_date"
                    type="text"
                    value={formData.resultDate}
                    onChange={(e) => setFormData({ ...formData, resultDate: e.target.value })}
                    placeholder="e.g. 20-12-2026"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label htmlFor="modal-notif-result-url" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalResultUrl || 'Official Result URL (optional):'}
                  <input
                    id="modal-notif-result-url"
                    name="notification_result_url"
                    type="url"
                    value={formData.resultUrl}
                    onChange={(e) => setFormData({ ...formData, resultUrl: e.target.value })}
                    placeholder="https://official-board.gov.in/.../result.pdf"
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                  />
                </label>
                <label htmlFor="modal-notif-lifecycle-status" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                  {ui.modalLifecycleOverride || 'Lifecycle Status Override:'}
                  <select
                    id="modal-notif-lifecycle-status"
                    name="notification_lifecycle_status"
                    value={formData.lifecycleStatus}
                    onChange={(e) => setFormData({ ...formData, lifecycleStatus: e.target.value })}
                    style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px', fontWeight: 700 }}
                  >
                    <option value="">Auto-Compute from IST Dates</option>
                    <option value="APPLICATION_OPEN">APPLICATION_OPEN</option>
                    <option value="APPLICATION_CLOSED">APPLICATION_CLOSED</option>
                    <option value="EXAM_SCHEDULED">EXAM_SCHEDULED</option>
                    <option value="EXAM_COMPLETED_RESULT_AWAITED">EXAM_COMPLETED_RESULT_AWAITED</option>
                    <option value="RESULT_PUBLISHED">RESULT_PUBLISHED (Verified URL Required)</option>
                    <option value="POSTPONED">POSTPONED</option>
                    <option value="CANCELLED">CANCELLED</option>
                  </select>
                </label>
              </div>

              <label htmlFor="modal-notif-audit-note" style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                {ui.modalAuditNote || 'Admin Verification / Audit Note:'}
                <input
                  id="modal-notif-audit-note"
                  name="notification_audit_note"
                  type="text"
                  value={formData.auditNote}
                  onChange={(e) => setFormData({ ...formData, auditNote: e.target.value })}
                  placeholder="e.g. Verified PDF Advt. 08/2026 & direct apply portal"
                  style={{ width: '100%', padding: '9px', borderRadius: '8px', border: '1px solid #cbd5e1', marginTop: '4px', fontSize: '13px' }}
                />
              </label>

              {modalMode === 'remediate' && (
                <label
                  htmlFor="modal-confirm-remediation"
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '8px',
                    background: '#eff6ff',
                    border: '1px solid #93c5fd',
                    borderRadius: '10px',
                    padding: '10px 12px',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#1e3a8a',
                    cursor: 'pointer'
                  }}
                >
                  <input
                    id="modal-confirm-remediation"
                    type="checkbox"
                    checked={confirmRemediation}
                    onChange={(e) => setConfirmRemediation(e.target.checked)}
                    style={{ marginTop: '2px' }}
                  />
                  <span>{ui.modalConfirmRemediationLabel || 'I confirm official evidence has been reviewed and approve moving this record to Pending Review only (it will NOT auto-publish).'}</span>
                </label>
              )}

              <button
                type="submit"
                disabled={!adminValidation.isValid || isSavingModal || (modalMode === 'remediate' && !confirmRemediation)}
                style={{
                  background: (adminValidation.isValid && !isSavingModal && (modalMode !== 'remediate' || confirmRemediation))
                    ? (modalMode === 'remediate' ? 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)' : 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)')
                    : '#94a3b8',
                  color: 'white',
                  border: 'none',
                  padding: '12px',
                  borderRadius: '10px',
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: (adminValidation.isValid && !isSavingModal && (modalMode !== 'remediate' || confirmRemediation)) ? 'pointer' : 'not-allowed',
                  marginTop: '8px'
                }}
              >
                {modalMode === 'remediate'
                  ? (ui.modalSubmitRemediationBtn || '🛡️ Confirm & Move to Pending Review')
                  : (modalMode === 'edit' ? (ui.modalSaveVerifyBtn || '💾 Save & Re-Verify Evidence') : ui.modalSaveBtn)}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
