// ============================================================================
// AK E-SEVAI — TIMEZONE-SAFE NOTIFICATION DATE & STATUS ENGINE
// Timezone: Asia/Kolkata (IST = UTC+5:30)
// ============================================================================

export const NOTIFICATION_UI_LABELS = {
  ta: {
    govNotificationBadge: 'அரசு அறிவிப்பு',
    pageTitle: '📢 அனைத்து அரசு & போட்டித் தேர்வு நேரலை அறிவிப்புகள்',
    liveFeedBadge: 'நேரடி நேரலை Feed (Live)',
    pageSubtitle: 'UPSC, SSC, வங்கி, ரயில்வே, TNPSC, காவல்துறை, ஆசிரியர் பணி, மருத்துவம் மற்றும் நுழைவுத் தேர்வுகள் — தேதி & தேர்வு நிலை தானாகப் புதுப்பிக்கப்படுகிறது.',
    syncing: 'புதுப்பிக்கிறது...',
    syncMaster: '🔄 மாஸ்டர் பட்டியலைப் புதுப்பி (Sync Master)',
    refreshFeed: '🔄 அறிவிப்புகளைப் புதுப்பி (Refresh Feed)',
    runIngestion: '⚡ அரசு தளங்களில் தேடு (Run Ingestion)',
    pendingApprovals: '📥 புதிய அறிவிப்புகள் ஒப்புதல்',
    quarantineBtn: 'Quarantine',
    sourceHealthBtn: 'Source Health',
    addNotificationBtn: '➕ புதிய அறிவிப்பு சேர்க்க (Add)',
    syncSuccessAdmin: (count) => `✅ ${count || 'அனைத்து'} அரசு & போட்டித் தேர்வு அறிவிப்புகள் MongoDB Atlas-ல் வெற்றிகரமாக புதுப்பிக்கப்பட்டன!`,
    syncSuccessPublic: '✅ நேரலை அரசு & தேர்வு அறிவிப்புகள் புதுப்பிக்கப்பட்டன!',
    syncError: '⚠️ புதுப்பித்தலில் பிழை ஏற்பட்டது.',
    deleteConfirm: 'இந்த அறிவிப்பை நீக்க வேண்டுமா? (Delete this notification?)',
    searchPlaceholder: '🔍 தேர்வுப் பெயர், அமைப்பு (UPSC, TNPSC, SSC, SBI, RRB...), பதவி, தகுதி தேடவும்...',
    resultsCountSuffix: 'Results',
    hideFinished: '🚫 பழைய / முடிந்தவற்றை மறை (Hide Expired & Completed)',
    filterHeading: 'வடிகட்டிகள் (Filter):',
    filterAll: '📋 அனைத்து நேரலை அறிவிப்புகள் (All Active)',
    filterUpcomingApp: '🟡 விரைவில் தொடங்கும் விண்ணப்பங்கள் (Upcoming)',
    filterActiveApp: '🔥 விண்ணப்பம் நடைபெறுகிறது (Active Applications)',
    filterActiveJobs: '💼 நடப்பு அரசு வேலைகள் (Current Govt Jobs)',
    filterUpcomingExam: '📚 தேர்வு நடைபெற உள்ளது (Upcoming Exams)',
    filterUpcomingInterviews: '🎙️ நேர்காணல் தேர்வுகள் (Upcoming Interviews)',
    filterClosingSoon: '⏰ விரைவில் முடியும் விண்ணப்பங்கள் (Closing Soon)',
    filterLatestVerified: '✅ சமீபத்திய சரிபார்க்கப்பட்டவை (Latest Verified)',
    filterAppClosed: '🔴 விண்ணப்ப காலம் முடிந்தது (Application Closed)',
    filterClosedArchived: '📦 விண்ணப்பம் முடிந்தது / காப்பகம் (Closed / Archived)',
    filterExamCompleted: '🔴 தேர்வு முடிந்தது (Exam Completed)',
    filterResultsAwaited: '⏳ தேர்வு முடிந்தது — முடிவு எதிர்பார்க்கப்படுகிறது (Results Awaited)',
    filterResultsPublished: '🏆 முடிவு வெளியிடப்பட்டது (Results Published)',
    filterPostponed: '⏸️ ஒத்திவைக்கப்பட்ட தேர்வுகள் (Postponed)',
    filterArchived: '📦 பழைய / முடிந்த அறிவிப்புகள் (Archived)',
    filterUpdates: '📢 முடிவுகள் / நுழைவுச் சீட்டு (Results & Updates)',
    admitCardDateLabel: '🎫 நுழைவுச் சீட்டு தேதி (Admit Card):',
    resultDateLabel: '🏆 முடிவு வெளியான தேதி (Result Date):',
    resultUrlLabel: '🏆 அதிகாரப்பூர்வ முடிவு பார்க்க (Official Result) ↗',
    lastVerifiedLabel: 'கடைசியாகச் சரிபார்க்கப்பட்டது:',
    modalAdmitCardDate: 'நுழைவுச் சீட்டு தேதி (Admit Card Date — விருப்பம்):',
    modalResultDate: 'முடிவு வெளியான தேதி (Result Date — விருப்பம்):',
    modalResultUrl: 'அதிகாரப்பூர்வ முடிவு URL (Official Result URL — விருப்பம்):',
    modalLifecycleOverride: 'தேர்வு நிலை (Lifecycle Override):',
    pendingNewTabLabel: '📥 புதிய அறிவிப்புகள் ஒப்புதல் (New Pending)',
    pendingDateCorrectionsTabLabel: '🗓️ தேதி திருத்தம் / புதுப்பிப்பு ஒப்புதல் (Date Corrections & Updates)',
    lifecycleLabels: {
      APPLICATION_UPCOMING: '🟡 விண்ணப்பம் விரைவில் தொடங்கும் (Upcoming)',
      APPLICATION_OPEN: '🟢 விண்ணப்பம் திறந்துள்ளது (Application Open)',
      APPLICATION_CLOSED: '📦 விண்ணப்பம் முடிந்தது / காப்பகம் (Application Closed)',
      EXAM_SCHEDULED: '📅 தேர்வு திட்டமிடப்பட்டுள்ளது (Exam Scheduled)',
      EXAM_COMPLETED_RESULT_AWAITED: '⏳ தேர்வு முடிந்தது — முடிவு எதிர்பார்க்கப்படுகிறது (Result Awaited)',
      RESULT_PUBLISHED: '🏆 முடிவு வெளியிடப்பட்டது (Result Published)',
      CANCELLED: '⛔ தேர்வு ரத்து செய்யப்பட்டது (Cancelled)',
      POSTPONED: '⏸️ தேர்வு ஒத்திவைக்கப்பட்டது (Postponed)'
    },
    interviewDateLabel: 'நேர்காணல் தேதி (Interview Date):',
    dvDateLabel: 'சான்றிதழ் சரிபார்ப்பு (Doc Verification):',
    prelimsLabel: 'முதல்நிலைத் தேர்வு (Prelims):',
    mainsLabel: 'முதன்மைத் தேர்வு (Mains):',
    nextEventPrefix: '⏳ அடுத்த முக்கிய நிகழ்வு:',
    notApplicable: 'பொருந்தாது (Not Applicable)',
    interviewNotApplicable: 'நேர்காணல் பொருந்தாது (Not Applicable)',
    cardPrelimsPrefix: '📝 முதல்நிலை:',
    cardMainsPrefix: '📚 முதன்மை:',
    cardInterviewPrefix: '🎙️ நேர்காணல்:',
    cardDvPrefix: '📄 சான்றிதழ் சரிபார்ப்பு:',
    adminPendingCurrent: 'நடப்பு ஒப்புதல்கள் (Current Pending)',
    adminPendingExpired: 'காலாவதியானவை (Expired Pending)',
    adminMissingDate: 'தேதி சரிபார்ப்பு தேவை (Missing Date)',
    emptyTitle: 'அறிவிப்புகள் எதுவும் கிடைக்கவில்லை / No Notifications Found',
    emptySubtitle: 'தேர்ந்தெடுக்கப்பட்ட வடிகட்டியில் அறிவிப்புகள் இல்லை. புதிய அறிவிப்புகளைப் பெற கீழே உள்ள பொத்தானை அழுத்தவும்.',
    syncAllAction: '🔄 அனைத்துத் தேர்வுகளையும் உடனே புதுப்பிக்க (Sync Master Feed)',
    refreshAction: '🔄 அறிவிப்புகளைப் புதுப்பிக்க (Refresh Feed)',
    publishedPrefix: 'அறிவிப்பு:',
    qualificationLabel: '🎓 கல்வித் தகுதி:',
    ageLimitLabel: '⏳ வயது வரம்பு:',
    feeLabel: '💳 கட்டணம்:',
    openingDateLabel: 'விண்ணப்ப தொடக்கம்:',
    closingDateLabel: 'கடைசி தேதி (Last Date):',
    extendedClosingDateLabel: 'நீட்டிக்கப்பட்ட கடைசி தேதி:',
    originalClosingDateLabel: 'அசல் கடைசி தேதி:',
    examDateLabel: 'தேர்வு தேதி (Exam Date):',
    cardPublishedPrefix: '📢 வெளியீடு:',
    cardOpeningPrefix: '🗓️ தொடக்கம்:',
    cardClosingPrefix: '⏰ கடைசி தேதி:',
    cardExamPrefix: '📝 தேர்வு தேதி:',
    cardResultPrefix: '📊 முடிவு:',
    viewResultLink: 'முடிவு பார்க்க ↗',
    adminReviewPausedNote: 'அதிகாரப்பூர்வ அறிவிப்பு உறுதி செய்யப்படும் வரை Apply பொத்தான் இடைநிறுத்தப்பட்டுள்ளது.',
    pdfDetailsBtn: 'PDF விவரம்',
    applyNowBtn: 'விண்ணப்பிக்க',
    applyNowCardLink: 'விண்ணப்பிக்க / அதிகாரப்பூர்வ இணைப்பு',
    applyPendingReviewBtn: 'Admin சரிபார்ப்பு நிலுவையில்',
    officialNotificationAwaitedBtn: 'அரசு அறிவிப்பு எதிர்பார்க்கப்படுகிறது',
    vacancyAwaited: 'காலிப்பணியிடங்கள்: அரசு அறிவிப்பு எதிர்பார்க்கப்படுகிறது',
    applyClosedBtn: 'விண்ணப்பம் முடிந்தது',
    applyNotStartedBtn: 'விண்ணப்பம் தொடங்கவில்லை',
    applyDateUnverifiedBtn: 'தேதி சரிபார்க்கப்படவில்லை',
    cardClosedRefLink: 'விண்ணப்பம் முடிந்தது (அதிகாரப்பூர்வ குறிப்பு)',
    cardReviewRefLink: 'விவரம் பார்க்க (Admin சரிபார்ப்பு தேவை)',
    cardOfficialRefLink: 'அதிகாரப்பூர்வ இணைப்பு',
    referenceFooterLabel: 'அதிகாரப்பூர்வ தளம் (குறிப்பு மட்டும்):',
    referenceFooterAction: 'தளம் பார்க்க (Reference) ↗',
    modalTitle: '➕ புதிய தேர்வு / வேலைவாய்ப்பு அறிவிப்பு சேர்க்க (Add Notification)',
    modalLivePreview: '🔍 நேரலை நிலை முன்னோட்டம் (Live Status Preview):',
    modalAppPrefix: 'விண்ணப்பம்:',
    modalExamPrefix: 'தேர்வு:',
    modalCategory: 'பிரிவு (Category):',
    modalOrg: 'நிறுவனம் / அமைப்பு (Organization):',
    modalTitleField: 'அறிவிப்பு தலைப்பு (Exam / Recruitment Title):',
    modalPostName: 'பதவிப் பெயர் (Post Name):',
    modalPosts: 'காலிப்பணியிடங்கள் (Posts):',
    modalQualification: 'கல்வித் தகுதி (Qualification):',
    modalAgeLimit: 'வயது வரம்பு (Age Limit):',
    modalOpeningDate: 'தொடங்கும் தேதி (DD-MM-YYYY):',
    modalClosingDate: 'கடைசி தேதி (DD-MM-YYYY):',
    modalExamDate: 'தேர்வு தேதி (Exam Date / DD-MM-YYYY):',
    modalFee: 'விண்ணப்பக் கட்டணம் (Fee):',
    modalDetails: 'முக்கிய விவரங்கள் (Important Details):',
    modalPdfUrl: 'PDF / அறிவிப்பு URL:',
    modalApplyUrl: 'விண்ணப்பிக்கும் URL:',
    modalSaveBtn: '💾 அறிவிப்பை MongoDB Atlas-ல் சேமிக்கவும் (Save Notification)',
    pendingQueueTitle: '📥 அரசு தளங்களில் கண்டறியப்பட்ட புதிய அறிவிப்புகள் (Pending Ingestion Review Queue)',
    pendingQueueCount: 'நிலுவை',
    pendingQueueDesc: 'இவை TNPSC, IBPS, SSC, UPSC, Railway, Defence போன்ற அதிகாரப்பூர்வ தளங்களிலிருந்து தானாக எடுக்கப்பட்டவை. நீங்கள் ஒப்புதல் (Approve) அளித்த பிறகே பொதுத் தளத்தில் நேரலையாகும்.',
    pendingQueueEmpty: '🟢 தற்போது ஒப்புதலுக்காக புதிய அறிவிப்புகள் நிலுவையில் இல்லை. (No pending notifications). மேலே உள்ள "அரசு தளங்களில் தேடு" பட்டனை அழுத்திப் புதிய அறிவிப்புகளை ஸ்கேன் செய்யலாம்.',
    approveBtn: 'ஒப்புதல் அளி (Approve)',
    rejectBtn: 'நிராகரி',
    quarantineQueueTitle: '🛡️ தனிமைப்படுத்தப்பட்ட சந்தேக/முழுமையற்ற அறிவிப்புகள் (Quarantined Queue:',
    quarantineQueueEmpty: 'தனிமைப்படுத்தப்பட்ட அறிவிப்புகள் ஏதுமில்லை.',
    approveOverrideBtn: 'Confirm & Move to Pending Review',
    remediateEvidenceBtn: 'ஆதாரம் திருத்தி சமர்ப்பி (Remediate Evidence)',
    editVerifyBtn: 'திருத்தி சரிபார் (Edit & Verify)',
    rejectOverrideBtn: 'Reject',
    statusLabels: {
      PUBLISHED_VERIFIED: 'வெளியிடப்பட்டு சரிபார்க்கப்பட்டது (Published & Verified)',
      OFFICIAL_SOURCE_MISSING: 'அதிகாரப்பூர்வ மூலம் இல்லை (Official Source Missing)',
      DIRECT_APPLY_LINK_MISSING: 'நேரடி விண்ணப்ப இணைப்பு இல்லை (Direct Apply Link Missing)',
      DATE_CORRECTION_NEEDED: 'தேதி திருத்தம் தேவை (Date Correction Needed)',
      APPLICATION_CLOSED: 'விண்ணப்பம் முடிந்தது (Application Closed)',
      AWAITING_ADMIN_APPROVAL: 'Admin ஒப்புதல் நிலுவை (Awaiting Admin Approval)',
      QUARANTINED_EVIDENCE_REQUIRED: 'தனிமைப்படுத்தப்பட்டது — ஆதாரம் தேவை (Quarantined)',
      REJECTED: 'நிராகரிக்கப்பட்டது (Rejected)'
    },
    adminCounts: {
      pending: 'Pending',
      verified: 'Verified',
      reviewNeeded: 'Review Needed',
      closed: 'Closed',
      quarantine: 'Quarantine',
      rejected: 'Rejected'
    },
    modalEditTitle: '🛡️ அறிவிப்பு ஆதாரம் திருத்தம் & சரிபார்ப்பு (Edit & Verify Evidence)',
    modalRemediateTitle: '🛡️ தனிமைப்படுத்தப்பட்ட அறிவிப்பு ஆதாரம் சரிசெய்தல் (Quarantine Remediation)',
    modalOfficialNoticeNo: 'அதிகாரப்பூர்வ அறிவிப்பு எண் (Notification Number):',
    modalOfficialPdfUrl: 'அதிகாரப்பூர்வ PDF URL (Official PDF URL):',
    modalOfficialNoticeUrl: 'அதிகாரப்பூர்வ அறிவிப்புப் பக்கம் (Official Notification URL):',
    modalAuditNote: 'Admin சரிபார்ப்புக் குறிப்பு (Audit Note):',
    modalConfirmRemediationLabel: 'ஆதாரங்களைச் சரிபார்த்துவிட்டேன்; இதனை Pending Review வரிசைக்கு மட்டும் நகர்த்த உறுதிப்படுத்துகிறேன் (நேரடியாக Publish ஆகாது).',
    modalSubmitRemediationBtn: '🛡️ உறுதிப்படுத்தி Pending Review-க்கு நகர்த்து',
    modalSaveVerifyBtn: '💾 சேமித்து ஆதாரத்தைச் சரிபார் (Save & Re-Verify)',
    verifiedByLabel: 'சரிபார்த்தவர் (Verified By):',
    verifiedAtLabel: 'சரிபார்த்த நேரம்:',
    auditTrailTitle: 'சரிபார்ப்பு & மாற்ற வரலாறு (Audit Trail)',
    categories: {
      all: 'அனைத்து தேர்வுகள் (All)',
      banking: 'வங்கி & நிதி (Banking)',
      upsc: 'மத்திய அரசு (UPSC / Central)',
      ssc: 'பணியாளர் தேர்வாணையம் (SSC)',
      railway: 'ரயில்வே (Railway / RRB)',
      tnpsc: 'தமிழ்நாடு அரசு (TNPSC / State)',
      police_defence: 'காவல்துறை / ராணுவம் (Police & Defence)',
      teaching: 'ஆசிரியர் பணி (Teaching & TET)',
      medical: 'மருத்துவம் & நர்சிங் (Medical & Health)',
      entrance: 'நுழைவுத் தேர்வுகள் (Entrance Exams)',
      psu: 'பொதுத்துறை & தொழில்முறை (PSU & Technical)',
      other: 'பிற தேர்வுகள் (Other Govt Jobs)'
    }
  },
  en: {
    govNotificationBadge: 'Govt Notification',
    pageTitle: '📢 All Government & Competitive Exam Live Notifications',
    liveFeedBadge: 'Live Feed',
    pageSubtitle: 'UPSC, SSC, Banking, Railway, TNPSC, Police, Teaching, Medical & Entrance Exams — dates and exam status updated automatically.',
    syncing: 'Refreshing...',
    syncMaster: '🔄 Sync Master Feed',
    refreshFeed: '🔄 Refresh Feed',
    runIngestion: '⚡ Run Official Ingestion',
    pendingApprovals: '📥 Pending Approvals',
    quarantineBtn: 'Quarantine',
    sourceHealthBtn: 'Source Health',
    addNotificationBtn: '➕ Add Notification',
    syncSuccessAdmin: (count) => `✅ ${count || 'All'} government & competitive exam notifications synced to MongoDB Atlas!`,
    syncSuccessPublic: '✅ Live government & exam notifications refreshed!',
    syncError: '⚠️ Error refreshing notifications.',
    deleteConfirm: 'Are you sure you want to delete this notification?',
    searchPlaceholder: '🔍 Search exam title, agency (UPSC, TNPSC, SSC, SBI, RRB...), post, qualification...',
    resultsCountSuffix: 'Results',
    hideFinished: '🚫 Hide Expired & Finished Exams',
    filterHeading: 'Filter:',
    filterAll: '📋 All Active Notifications',
    filterUpcomingApp: '🟡 Upcoming Applications',
    filterActiveApp: '🔥 Active Applications',
    filterActiveJobs: '💼 Current Government Jobs',
    filterUpcomingExam: '📚 Upcoming Exams',
    filterUpcomingInterviews: '🎙️ Upcoming Interviews',
    filterClosingSoon: '⏰ Applications Closing Soon',
    filterLatestVerified: '✅ Latest Verified Notifications',
    filterAppClosed: '🔴 Application Closed',
    filterClosedArchived: '📦 Application Closed / Archived',
    filterExamCompleted: '🔴 Exam Completed',
    filterResultsAwaited: '⏳ Completed Exams — Results Awaited',
    filterResultsPublished: '🏆 Results Published',
    filterPostponed: '⏸️ Postponed Exams',
    filterArchived: '📦 Archived / Completed',
    filterUpdates: '📢 Results & Updates',
    admitCardDateLabel: '🎫 Admit Card Date:',
    resultDateLabel: '🏆 Result Published Date:',
    resultUrlLabel: '🏆 View Official Result ↗',
    lastVerifiedLabel: 'Last Verified:',
    modalAdmitCardDate: 'Admit Card Date (DD-MM-YYYY, optional):',
    modalResultDate: 'Result Publication Date (DD-MM-YYYY, optional):',
    modalResultUrl: 'Official Result URL (optional):',
    modalLifecycleOverride: 'Lifecycle Status Override:',
    pendingNewTabLabel: '📥 New Notifications Pending Approval',
    pendingDateCorrectionsTabLabel: '🗓️ Date Corrections & Updates Pending Approval',
    lifecycleLabels: {
      APPLICATION_UPCOMING: '🟡 Upcoming Application',
      APPLICATION_OPEN: '🟢 Application Open',
      APPLICATION_CLOSED: '📦 Application Closed',
      EXAM_SCHEDULED: '📅 Exam Scheduled',
      EXAM_COMPLETED_RESULT_AWAITED: '⏳ Exam Completed — Result Awaited',
      RESULT_PUBLISHED: '🏆 Result Published',
      CANCELLED: '⛔ Cancelled',
      POSTPONED: '⏸️ Postponed'
    },
    interviewDateLabel: 'Interview Date:',
    dvDateLabel: 'Doc Verification Date:',
    prelimsLabel: 'Preliminary Exam (Prelims):',
    mainsLabel: 'Main Examination (Mains):',
    nextEventPrefix: '⏳ Next Important Event:',
    notApplicable: 'Not Applicable',
    interviewNotApplicable: 'Interview Not Applicable',
    cardPrelimsPrefix: '📝 Prelims:',
    cardMainsPrefix: '📚 Mains:',
    cardInterviewPrefix: '🎙️ Interview:',
    cardDvPrefix: '📄 Doc Verification:',
    adminPendingCurrent: 'Current Pending Approvals',
    adminPendingExpired: 'Expired Pending Approvals',
    adminMissingDate: 'Missing Date Verification',
    emptyTitle: 'No Notifications Found',
    emptySubtitle: 'No notifications match the selected filter. Click the button below to refresh the live feed.',
    syncAllAction: '🔄 Sync Master Feed Now',
    refreshAction: '🔄 Refresh Notifications',
    publishedPrefix: 'Published:',
    qualificationLabel: '🎓 Qualification:',
    ageLimitLabel: '⏳ Age Limit:',
    feeLabel: '💳 Application Fee:',
    openingDateLabel: 'Application Opens:',
    closingDateLabel: 'Closing Date:',
    extendedClosingDateLabel: 'Extended Closing Date:',
    originalClosingDateLabel: 'Original Closing Date:',
    examDateLabel: 'Exam Date:',
    cardPublishedPrefix: '📢 Published:',
    cardOpeningPrefix: '🗓️ Opens:',
    cardClosingPrefix: '⏰ Closing Date:',
    cardExamPrefix: '📝 Exam Date:',
    cardResultPrefix: '📊 Result:',
    viewResultLink: 'View Result ↗',
    adminReviewPausedNote: 'Apply button paused until official notification dates are verified (Admin Review Required).',
    pdfDetailsBtn: 'Official Notice',
    applyNowBtn: 'Apply Now',
    applyNowCardLink: 'Apply Now / Official Link',
    applyPendingReviewBtn: 'Application Verification Pending',
    officialNotificationAwaitedBtn: 'Official Notification Awaited',
    vacancyAwaited: 'Vacancy details awaiting official notification',
    applyClosedBtn: 'Application Closed',
    applyNotStartedBtn: 'Application Not Started',
    applyDateUnverifiedBtn: 'Date Not Verified',
    cardClosedRefLink: 'Application Closed (Official Reference)',
    cardReviewRefLink: 'View Details (Admin Review Required)',
    cardOfficialRefLink: 'Official Reference',
    referenceFooterLabel: 'Official Portal (Reference Only):',
    referenceFooterAction: 'Official Reference ↗',
    modalTitle: '➕ Add Government Exam / Recruitment Notification',
    modalLivePreview: '🔍 Live Status Preview:',
    modalAppPrefix: 'Application:',
    modalExamPrefix: 'Exam:',
    modalCategory: 'Category:',
    modalOrg: 'Organization / Agency:',
    modalTitleField: 'Exam / Recruitment Title:',
    modalPostName: 'Post Name:',
    modalPosts: 'Vacancies / Posts:',
    modalQualification: 'Qualification:',
    modalAgeLimit: 'Age Limit:',
    modalOpeningDate: 'Opening Date (DD-MM-YYYY):',
    modalClosingDate: 'Closing Date (DD-MM-YYYY):',
    modalExamDate: 'Exam Date (DD-MM-YYYY or Schedule):',
    modalFee: 'Application Fee:',
    modalDetails: 'Important Details:',
    modalPdfUrl: 'Official Notice / PDF URL:',
    modalApplyUrl: 'Apply URL:',
    modalSaveBtn: '💾 Save Notification',
    pendingQueueTitle: '📥 Pending Ingestion Review Queue',
    pendingQueueCount: 'Pending',
    pendingQueueDesc: 'Detected from official sources (TNPSC, IBPS, SSC, UPSC, Railway, Defence). Live publication requires Admin approval.',
    pendingQueueEmpty: '🟢 No pending notifications awaiting approval. Use "Run Official Ingestion" above to scan official sources.',
    approveBtn: 'Approve',
    rejectBtn: 'Reject',
    quarantineQueueTitle: '🛡️ Quarantined / Incomplete Notifications (Count:',
    quarantineQueueEmpty: 'No quarantined notifications.',
    approveOverrideBtn: 'Confirm & Move to Pending Review',
    remediateEvidenceBtn: 'Remediate Evidence',
    editVerifyBtn: 'Edit & Verify',
    rejectOverrideBtn: 'Reject',
    statusLabels: {
      PUBLISHED_VERIFIED: 'Published & Verified',
      OFFICIAL_SOURCE_MISSING: 'Official Source Missing',
      DIRECT_APPLY_LINK_MISSING: 'Direct Apply Link Missing',
      DATE_CORRECTION_NEEDED: 'Date Correction Needed',
      APPLICATION_CLOSED: 'Application Closed',
      AWAITING_ADMIN_APPROVAL: 'Awaiting Admin Approval',
      QUARANTINED_EVIDENCE_REQUIRED: 'Quarantined — Evidence Required',
      REJECTED: 'Rejected'
    },
    adminCounts: {
      pending: 'Pending',
      verified: 'Verified',
      reviewNeeded: 'Review Needed',
      closed: 'Closed',
      quarantine: 'Quarantine',
      rejected: 'Rejected'
    },
    modalEditTitle: '🛡️ Edit & Verify Notification Evidence',
    modalRemediateTitle: '🛡️ Quarantine Evidence Remediation (Moves to Pending Review Only)',
    modalOfficialNoticeNo: 'Official Notification Number:',
    modalOfficialPdfUrl: 'Official Notification PDF URL:',
    modalOfficialNoticeUrl: 'Official Notification Page URL:',
    modalAuditNote: 'Admin Verification / Audit Note:',
    modalConfirmRemediationLabel: 'I confirm official evidence has been reviewed and approve moving this record to Pending Review only (it will NOT auto-publish).',
    modalSubmitRemediationBtn: '🛡️ Confirm & Move to Pending Review',
    modalSaveVerifyBtn: '💾 Save & Re-Verify Evidence',
    verifiedByLabel: 'Verified By:',
    verifiedAtLabel: 'Verified At:',
    auditTrailTitle: 'Verification & Audit Trail',
    categories: {
      all: 'All Exams',
      banking: 'Banking & Finance',
      upsc: 'Central Govt (UPSC)',
      ssc: 'Staff Selection (SSC)',
      railway: 'Railway / RRB',
      tnpsc: 'State PSC (TNPSC)',
      police_defence: 'Police & Defence',
      teaching: 'Teaching & TET',
      medical: 'Medical & Nursing',
      entrance: 'Entrance Exams',
      psu: 'PSU & Technical',
      other: 'Other Govt Jobs'
    }
  }
};

export function normalizeLanguage(lang) {
  const normalized = String(lang || '').trim().toLowerCase();
  if (
    normalized === 'en' ||
    normalized.startsWith('en-') ||
    normalized.startsWith('en_') ||
    normalized === 'english'
  ) {
    return 'en';
  }
  return 'ta';
}

export function getNotificationUiLabels(lang = 'ta') {
  return NOTIFICATION_UI_LABELS[normalizeLanguage(lang)];
}

const MONTH_NAME_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

export const TAMIL_MONTH_MAP = {
  'ஜனவரி': 1, 'பிப்ரவரி': 2, 'மார்ச்': 3, 'ஏப்ரல்': 4,
  'மே': 5, 'ஜூன்': 6, 'ஜூலை': 7, 'ஆகஸ்ட்': 8,
  'செப்டம்பர்': 9, 'செப்': 9, 'அக்டோபர்': 10, 'அக்': 10,
  'நவம்பர்': 11, 'நவம்': 11, 'டிசம்பர்': 12, 'டிசம்': 12,
  'சித்திரை': 4, 'வைகாசி': 5, 'ஆனி': 6, 'ஆடி': 7,
  'ஆவணி': 8, 'புரட்டாசி': 9, 'ஐப்பசி': 10, 'கார்த்திகை': 11,
  'மார்கழி': 12, 'தை': 1, 'மாசி': 2, 'பங்குனி': 3
};

export const ALL_MONTH_MAP = { ...MONTH_NAME_MAP, ...TAMIL_MONTH_MAP };

export const DATE_STATUS = {
  VERIFIED: 'VERIFIED',
  NOT_ANNOUNCED: 'NOT_ANNOUNCED',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
  INVALID: 'INVALID'
};

export const NOTIFICATION_LIFECYCLE_STATUS = Object.freeze({
  APPLICATION_UPCOMING: 'APPLICATION_UPCOMING',
  APPLICATION_OPEN: 'APPLICATION_OPEN',
  APPLICATION_CLOSED: 'APPLICATION_CLOSED',
  EXAM_SCHEDULED: 'EXAM_SCHEDULED',
  EXAM_COMPLETED_RESULT_AWAITED: 'EXAM_COMPLETED_RESULT_AWAITED',
  RESULT_PUBLISHED: 'RESULT_PUBLISHED',
  CANCELLED: 'CANCELLED',
  POSTPONED: 'POSTPONED'
});

export const RECRUITMENT_AUDIT_STATUS = Object.freeze({
  APPLICATION_OPEN: 'APPLICATION_OPEN',
  UPCOMING_EXAM: 'UPCOMING_EXAM',
  EXAM_COMPLETED_RESULT_AWAITED: 'EXAM_COMPLETED_RESULT_AWAITED',
  RESULT_PUBLISHED: 'RESULT_PUBLISHED',
  APPLICATION_CLOSED: 'APPLICATION_CLOSED',
  EXPIRED: 'EXPIRED',
  ARCHIVED: 'ARCHIVED'
});

export const VALID_LIFECYCLE_STATUS_SET = new Set(Object.values(NOTIFICATION_LIFECYCLE_STATUS));

export const NOTIFICATION_LIFECYCLE_STYLE_MAP = Object.freeze({
  APPLICATION_UPCOMING: { color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  APPLICATION_OPEN: { color: '#15803d', bg: '#dcfce7', border: '#86efac' },
  APPLICATION_CLOSED: { color: '#475569', bg: '#f1f5f9', border: '#cbd5e1' },
  EXAM_SCHEDULED: { color: '#0369a1', bg: '#e0f2fe', border: '#7dd3fc' },
  EXAM_COMPLETED_RESULT_AWAITED: { color: '#9a3412', bg: '#ffedd5', border: '#fdba74' },
  RESULT_PUBLISHED: { color: '#166534', bg: '#dcfce7', border: '#4ade80' },
  CANCELLED: { color: '#991b1b', bg: '#fef2f2', border: '#fca5a5' },
  POSTPONED: { color: '#92400e', bg: '#fef3c7', border: '#fcd34d' }
});

export function formatIstTimestamp(instantInput, lang = 'en') {
  if (!instantInput) return '';
  const d = instantInput instanceof Date ? instantInput : new Date(instantInput);
  if (isNaN(d.getTime())) return '';
  try {
    return `${new Intl.DateTimeFormat(lang === 'ta' ? 'en-IN' : 'en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(d)} IST`;
  } catch {
    return getKolkataToday(d).displayDate;
  }
}

export const RECRUITMENT_STAGES = {
  APPLICATION_NOT_STARTED: 'APPLICATION_NOT_STARTED',
  APPLICATION_OPEN: 'APPLICATION_OPEN',
  APPLICATION_CLOSED: 'APPLICATION_CLOSED',
  ADMIT_CARD_RELEASED: 'ADMIT_CARD_RELEASED',
  PRELIMS_UPCOMING: 'PRELIMS_UPCOMING',
  PRELIMS_COMPLETED: 'PRELIMS_COMPLETED',
  MAINS_UPCOMING: 'MAINS_UPCOMING',
  MAINS_COMPLETED: 'MAINS_COMPLETED',
  INTERVIEW_UPCOMING: 'INTERVIEW_UPCOMING',
  INTERVIEW_COMPLETED: 'INTERVIEW_COMPLETED',
  DOCUMENT_VERIFICATION_UPCOMING: 'DOCUMENT_VERIFICATION_UPCOMING',
  RESULT_AWAITED: 'RESULT_AWAITED',
  FINAL_SELECTION_COMPLETED: 'FINAL_SELECTION_COMPLETED',
  RECRUITMENT_CANCELLED: 'RECRUITMENT_CANCELLED'
};

/**
 * Get current date in Asia/Kolkata timezone with zero time component.
 * Guaranteed safe against UTC midnight shift and browser system timezone offset.
 *
 * @param {Date|string|number} [referenceDate=new Date()]
 * @returns {{ year: number, month: number, day: number, epochDays: number, isoDate: string, displayDate: string }}
 */
export function getKolkataToday(referenceDate = new Date()) {
  const d = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const parts = formatter.formatToParts(d);
  const year = parseInt(parts.find((p) => p.type === 'year')?.value || '2026', 10);
  const month = parseInt(parts.find((p) => p.type === 'month')?.value || '1', 10);
  const day = parseInt(parts.find((p) => p.type === 'day')?.value || '1', 10);

  const epochDays = Math.floor(Date.UTC(year, month - 1, day) / 86400000);
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const displayDate = `${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}-${year}`;

  return { year, month, day, epochDays, isoDate, displayDate };
}

/**
 * Converts a Date or ISO-8601 instant into an Asia/Kolkata YYYY-MM-DD calendar date.
 * Never shifts calendar days via UTC .toISOString().split('T')[0].
 *
 * @param {Date|string|number} instantInput
 * @returns {string}
 */
export function toKolkataIsoDate(instantInput) {
  if (!instantInput) return '';
  const d = instantInput instanceof Date ? instantInput : new Date(instantInput);
  if (isNaN(d.getTime())) return '';
  return getKolkataToday(d).isoDate;
}

/**
 * Parses date-only strings (7 approved formats) and ISO timestamps into strict
 * Asia/Kolkata calendar components without UTC/local-timezone day shifts.
 *
 * Supported date-only formats:
 * - YYYY-MM-DD, YYYY/MM/DD
 * - DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY
 * - DD Mon YYYY (e.g. "23 Oct 2026", "23 October 2026", "15th September, 2024")
 * - Mon DD, YYYY / Mon DD YYYY (e.g. "Oct 23, 2026")
 * - Tamil formats (e.g. "15 நவம்பர் 2026", "நவம்பர் 15, 2026")
 *
 * Uses standardized dateStatus:
 * - VERIFIED: Parsed valid calendar date / timestamp
 * - NOT_ANNOUNCED: Missing or unannounced placeholder (NOT_ANNOUNCED, TBA, Announced Soon)
 * - NEEDS_REVIEW: Descriptive text, interview schedule without exact date, or multi-stage
 * - INVALID: Strictly invalid calendar numbers (e.g. 30-02-2026, 31-04-2026, month 13)
 *
 * @param {string|Date|number} dateInput
 * @returns {{ valid: boolean, kind: 'calendar'|'timestamp'|'empty'|'descriptive'|'not_announced'|'invalid_calendar', dateStatus: 'VERIFIED'|'NOT_ANNOUNCED'|'NEEDS_REVIEW'|'INVALID', components: Object|null, instantMs: number|null, reason?: string, scheduleType?: string, isMultiStage?: boolean }}
 */
export function parseDateDetailed(dateInput) {
  const res = _parseDateDetailedInner(dateInput);
  let dateStatus = DATE_STATUS.INVALID;
  if (res.valid) {
    dateStatus = DATE_STATUS.VERIFIED;
  } else if (res.kind === 'empty' || res.kind === 'not_announced') {
    dateStatus = DATE_STATUS.NOT_ANNOUNCED;
  } else if (res.kind === 'descriptive') {
    dateStatus = DATE_STATUS.NEEDS_REVIEW;
  } else if (res.kind === 'invalid_calendar') {
    dateStatus = DATE_STATUS.INVALID;
  }

  const rawStr = typeof dateInput === 'string' ? dateInput.trim() : '';
  const isMultiStage = Boolean(rawStr && /\b(?:stage|tier|phase)\s+(?:[iI1]|[iI]{2}|2)\b|prelim(?:s|inary)?.*main(?:s)?/i.test(rawStr));

  return {
    ...res,
    dateStatus,
    ...(isMultiStage ? { isMultiStage: true } : {})
  };
}

function _parseDateDetailedInner(dateInput) {
  if (dateInput === null || dateInput === undefined) {
    return { valid: false, kind: 'empty', components: null, instantMs: null, reason: 'EMPTY_DATE' };
  }

  if (dateInput instanceof Date) {
    if (isNaN(dateInput.getTime())) {
      return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_DATE_OBJECT' };
    }
    const comp = getKolkataToday(dateInput);
    return { valid: true, kind: 'timestamp', components: { ...comp, originalText: dateInput.toISOString() }, instantMs: dateInput.getTime() };
  }

  const rawStr = String(dateInput).trim();
  if (!rawStr) {
    return { valid: false, kind: 'empty', components: null, instantMs: null, reason: 'EMPTY_DATE' };
  }

  // 0. Timestamp with time + timezone offset (must project into Asia/Kolkata, never strip prefix!)
  const hasIsoTimeWithTz = /\d{4}[-/]\d{1,2}[-/]\d{1,2}[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(rawStr);
  if (hasIsoTimeWithTz) {
    // Normalize space separator to T and YYYY/MM/DD to YYYY-MM-DD for reliable Date parsing
    const normalizedIso = rawStr.replace(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+/, (_, y, m, d) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T`);
    const instant = new Date(normalizedIso);
    if (!isNaN(instant.getTime())) {
      // Also guard against rolled-over calendar inputs like 2026-02-30T10:00:00Z
      const datePartMatch = rawStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      if (datePartMatch) {
        const y = parseInt(datePartMatch[1], 10);
        const m = parseInt(datePartMatch[2], 10);
        const d = parseInt(datePartMatch[3], 10);
        if (!isValidDateComponents(y, m, d)) {
          return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_CALENDAR_DATE' };
        }
      }
      const comp = getKolkataToday(instant);
      return { valid: true, kind: 'timestamp', components: { ...comp, originalText: rawStr }, instantMs: instant.getTime() };
    }
    return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_TIMESTAMP' };
  }

  // Strip optional local/naive time suffix without timezone (e.g. "2026-11-11T10:00:00")
  const naiveTimeMatch = rawStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s]\d{2}:\d{2}(?::\d{2})?$/);
  if (naiveTimeMatch) {
    const year = parseInt(naiveTimeMatch[1], 10);
    const month = parseInt(naiveTimeMatch[2], 10);
    const day = parseInt(naiveTimeMatch[3], 10);
    if (isValidDateComponents(year, month, day)) {
      return { valid: true, kind: 'calendar', components: buildDateComponents(year, month, day, rawStr), instantMs: null };
    }
    return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_CALENDAR_DATE' };
  }

  // 1. YYYY-MM-DD or YYYY/MM/DD (strict date-only token)
  const isoMatch = rawStr.match(/^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[3], 10);
    const day = parseInt(isoMatch[4], 10);
    if (isValidDateComponents(year, month, day)) {
      return { valid: true, kind: 'calendar', components: buildDateComponents(year, month, day, rawStr), instantMs: null };
    }
    return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_CALENDAR_DATE' };
  }

  // 2. DD-MM-YYYY, DD/MM/YYYY, or DD.MM.YYYY (strict date-only token)
  const dmyMatch = rawStr.match(/^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[3], 10);
    const year = parseInt(dmyMatch[4], 10);
    if (isValidDateComponents(year, month, day)) {
      return { valid: true, kind: 'calendar', components: buildDateComponents(year, month, day, rawStr), instantMs: null };
    }
    return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_CALENDAR_DATE' };
  }

  // 3. DD Mon YYYY (e.g. "23 Oct 2026", "15th September, 2024", "15 நவம்பர் 2026")
  const dMonYMatch = rawStr.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z\u0B80-\u0BFF]{3,12}),?\s+(\d{4})$/i);
  if (dMonYMatch) {
    const day = parseInt(dMonYMatch[1], 10);
    const mStr = dMonYMatch[2].toLowerCase();
    const month = ALL_MONTH_MAP[mStr];
    const year = parseInt(dMonYMatch[3], 10);
    if (month && isValidDateComponents(year, month, day)) {
      return { valid: true, kind: 'calendar', components: buildDateComponents(year, month, day, rawStr), instantMs: null };
    }
    return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_CALENDAR_DATE' };
  }

  // 4. Mon DD, YYYY / Mon DD YYYY (e.g. "Oct 23, 2026", "நவம்பர் 15, 2026")
  const monDYMatch = rawStr.match(/^([A-Za-z\u0B80-\u0BFF]{3,12})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i);
  if (monDYMatch) {
    const mStr = monDYMatch[1].toLowerCase();
    const month = ALL_MONTH_MAP[mStr];
    const day = parseInt(monDYMatch[2], 10);
    const year = parseInt(monDYMatch[3], 10);
    if (month && isValidDateComponents(year, month, day)) {
      return { valid: true, kind: 'calendar', components: buildDateComponents(year, month, day, rawStr), instantMs: null };
    }
    return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_CALENDAR_DATE' };
  }

  // 5. Fallback extraction inside descriptive strings like:
  // "Stage I (Preliminary) on 15th September, 2024 & Stage II on 20th October, 2024", "Walk-in Interview on 15/11/2026"
  const isInterview = /(?:^|[\s,;:(])(interview|walk[- ]?in|நேர்காணல்)/i.test(rawStr) || /நேர்காணல்/.test(rawStr);
  const isWalkIn = /(?:^|[\s,;:(])(walk[- ]?in|நேரடி\s*நேர்காணல்)/i.test(rawStr) || /நேரடி\s*நேர்காணல்/.test(rawStr);
  const scheduleType = isWalkIn ? 'walk_in' : (isInterview ? 'interview' : 'scheduled_exam');

  const embeddedIso = rawStr.match(/(?<!\d)(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/);
  if (embeddedIso) {
    const year = parseInt(embeddedIso[1], 10);
    const month = parseInt(embeddedIso[2], 10);
    const day = parseInt(embeddedIso[3], 10);
    if (isValidDateComponents(year, month, day)) {
      return { valid: true, kind: 'calendar', scheduleType, components: buildDateComponents(year, month, day, rawStr), instantMs: null };
    }
    return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_CALENDAR_DATE' };
  }

  const embeddedDmy = rawStr.match(/(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)/);
  if (embeddedDmy) {
    const day = parseInt(embeddedDmy[1], 10);
    const month = parseInt(embeddedDmy[2], 10);
    const year = parseInt(embeddedDmy[3], 10);
    if (isValidDateComponents(year, month, day)) {
      return { valid: true, kind: 'calendar', scheduleType, components: buildDateComponents(year, month, day, rawStr), instantMs: null };
    }
    return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_CALENDAR_DATE' };
  }

  const embeddedDMonY = rawStr.match(/(?<!\d)(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z\u0B80-\u0BFF]{3,12}),?\s+(\d{4})/i);
  if (embeddedDMonY) {
    const day = parseInt(embeddedDMonY[1], 10);
    const mStr = embeddedDMonY[2].toLowerCase();
    const month = ALL_MONTH_MAP[mStr];
    const year = parseInt(embeddedDMonY[3], 10);
    if (month && isValidDateComponents(year, month, day)) {
      return { valid: true, kind: 'calendar', scheduleType, components: buildDateComponents(year, month, day, rawStr), instantMs: null };
    }
    return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_CALENDAR_DATE' };
  }

  const embeddedMonDY = rawStr.match(/([A-Za-z\u0B80-\u0BFF]{3,12})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i);
  if (embeddedMonDY) {
    const mStr = embeddedMonDY[1].toLowerCase();
    const month = ALL_MONTH_MAP[mStr];
    const day = parseInt(embeddedMonDY[2], 10);
    const year = parseInt(embeddedMonDY[3], 10);
    if (month && isValidDateComponents(year, month, day)) {
      return { valid: true, kind: 'calendar', scheduleType, components: buildDateComponents(year, month, day, rawStr), instantMs: null };
    }
    return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'INVALID_CALENDAR_DATE' };
  }

  // 6. Check for unannounced phrases ("NOT_ANNOUNCED", "Announced Soon", "தேதி பின்னர் அறிவிக்கப்படும்")
  if (isUnannouncedDateText(rawStr)) {
    return { valid: false, kind: 'not_announced', scheduleType: 'not_announced', components: null, instantMs: null, reason: 'UNANNOUNCED_SCHEDULE' };
  }

  // 7. Check for descriptive schedule phrases ("Stage I / Stage II", "Prelims / Mains", "CBT", "Written Test", etc.)
  if (isKnownDescriptiveDateText(rawStr)) {
    return { valid: false, kind: 'descriptive', scheduleType, components: null, instantMs: null, reason: 'UNPARSED_DESCRIPTIVE_DATE' };
  }

  // 8. If text has NO date-like digits at all (e.g. purely descriptive words like "Refer Notification PDF"), treat as descriptive
  if (!/\d{1,4}/.test(rawStr)) {
    return { valid: false, kind: 'descriptive', scheduleType, components: null, instantMs: null, reason: 'UNPARSED_DESCRIPTIVE_DATE' };
  }

  return { valid: false, kind: 'invalid_calendar', components: null, instantMs: null, reason: 'UNRECOGNIZED_INVALID_DATE' };
}

export function isUnannouncedDateText(rawStr) {
  const lower = String(rawStr || '').trim().toLowerCase();
  if (!lower) return true;
  return /(not[ _-]?announced|unannounced|tba|tbd|to be announced|to be notified|will be announced|intimated later|announced soon|shortly|தேதி பின்னர் அறிவிக்கப்படும்|விரைவில் அறிவிக்கப்படும்|அறிவிக்கப்படும்|பின்னர் அறிவிக்கப்படும்)/i.test(lower);
}

export function isInterviewOrScheduleText(rawStr) {
  const lower = String(rawStr || '').trim().toLowerCase();
  if (!lower) return false;
  // CBT, CBT-1, CBT-2, Written Test, Written Exam are strictly written examination stages, NOT interview stages.
  const isWrittenExam = /(cbt|computer\s*based\s*test|written\s*test|written\s*exam|cee\s*exam|objective\s*test|tier\s*[iI\d]|stage\s*[iI\d]|எழுத்துத்\s*தேர்வு)/i.test(lower);
  if (isWrittenExam) return false;

  return /(interview|walk[- ]?in|viva[- ]?voce|personality\s*test|counselling|screening|merit|gate\s*score|pet|pst|physical\s*test|physical\s*efficiency|rally|trade\s*test|skill\s*test|document\s*verification|நேர்காணல்|நேரடி\s*நேர்காணல்|கலந்தாய்வு|சான்றிதழ்\s*சரிபார்ப்பு)/i.test(lower);
}

export function isKnownDescriptiveDateText(rawStr) {
  const lower = String(rawStr || '').trim().toLowerCase();
  if (!lower) return true;
  if (isUnannouncedDateText(lower) || isInterviewOrScheduleText(lower)) {
    return true;
  }
  // English recruitment descriptions: stages, prelims/mains, CBT, tests, merit, scores, rallies, etc.
  if (/(stage\s*[iIvVx\d]+|tier\s*[iIvVx\d]+|phase\s*[iIvVx\d]+)/i.test(lower)) {
    return true;
  }
  if (/(prelim|main|cbt|written\s*test|written\s*exam|interview|walk[- ]?in|merit|no\s*written|without\s*(?:written\s*)?exam|no\s*exam|as\s*per|schedule|gate\s*score|gate\s*exam|pet|pst|physical\s*test|physical\s*efficiency|physical\s*endurance|pmt|rally|trade\s*test|skill\s*test|typing\s*test|counselling|document\s*verification|fitness|screening|tentative|refer|notification|rules|pdf|brochure|planner|soon|ongoing|open|quarter|half)/i.test(lower)) {
    return true;
  }
  // Tamil recruitment descriptions
  if (/(நேர்காணல்|நேரடி\s*நேர்காணல்|எழுத்துத்\s*தேர்வு|தேர்வு\s*இல்லை|எழுத்துத்\s*தேர்வு\s*இல்லை|மதிப்பெண்|மதிப்பெண்கள்|தகுதிப்\s*பட்டியல்|அட்டவணை|அட்டவணைப்படி|அறிவிக்கப்படும்|விரைவில்|உடற்தகுதி|உடல்தகுதி|உடல்திறன்|சான்றிதழ்\s*சரிபார்ப்பு|கலந்தாய்வு)/.test(lower)) {
    return true;
  }
  const monthNames = Object.keys(ALL_MONTH_MAP).join('|');
  const monthYearRegex = new RegExp(`\\b(${monthNames})\\b[\\s,/&-]+\\d{4}|\\b(${monthNames})\\b.*\\b(${monthNames})\\b`, 'i');
  return monthYearRegex.test(lower);
}

/**
 * Evaluates whether a raw date/schedule string indicates a verified future month/year stage
 * (e.g. "December 2026", "Online Computer Based Test December 2026", "November / December 2026",
 * "March 2027", "Interview December 2026").
 *
 * L-2143-2: Undated descriptive interview phrases (e.g. "Interview based on GATE Score",
 * "Walk-in Interview") without a verified future date or future month/year are NEVER treated
 * as proof of a future stage.
 *
 * @param {string} rawText
 * @param {Object} [rawTodayObj=getKolkataToday()]
 * @returns {boolean}
 */
export function hasFutureMonthOrPendingStage(rawText, rawTodayObj = getKolkataToday()) {
  if (!rawText) return false;
  const str = String(rawText).trim();
  if (!str) return false;
  const lower = str.toLowerCase();

  const todayObj = resolveTodayObject(rawTodayObj);
  const currentYear = todayObj.year;
  const currentMonth = todayObj.month;

  // 1. Check for 4-digit years
  const yearMatches = [...str.matchAll(/(?<!\d)(20\d\d)(?!\d)/g)];
  if (yearMatches.length > 0) {
    let hasFutureYear = false;
    let hasCurrentYear = false;
    let hasPastOnly = true;

    for (const ym of yearMatches) {
      const y = parseInt(ym[1], 10);
      if (y > currentYear) {
        hasFutureYear = true;
        hasPastOnly = false;
      } else if (y === currentYear) {
        hasCurrentYear = true;
        hasPastOnly = false;
      }
    }

    if (hasFutureYear) return true;

    if (hasCurrentYear) {
      const monthKeys = Object.keys(ALL_MONTH_MAP).sort((a, b) => b.length - a.length);
      const monthTokensFound = [];
      for (const mKey of monthKeys) {
        const regex = new RegExp(`(^|[^a-z\u0B80-\u0BFF])${mKey}([^a-z\u0B80-\u0BFF]|$)`, 'i');
        if (regex.test(lower)) {
          monthTokensFound.push(ALL_MONTH_MAP[mKey]);
        }
      }

      if (monthTokensFound.length > 0) {
        // Any month >= currentMonth indicates an upcoming or current active cycle
        return monthTokensFound.some((m) => m >= currentMonth);
      }

      // L-2143-2: Never treat undated interview descriptions mentioning only the current cycle year
      // (e.g. "Interview based on GATE 2026 Score") as a verified future stage without a future month/date.
      if (!isInterviewOnlySchedule(lower) && !/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct)\b/i.test(lower)) {
        return true;
      }
    }

    if (hasPastOnly) return false;
  }

  // L-2143-2: Do not treat undated interview or descriptive text without a future year/month/date as upcoming
  return false;
}

/**
 * Checks whether a schedule text describes an interview-only or selection process without written exam
 * (e.g. "Interview based on GATE Score", "Walk-in Interview").
 */
export function isInterviewOnlySchedule(rawStr) {
  const lower = String(rawStr || '').trim().toLowerCase();
  if (!lower) return false;
  const hasInterview = /(interview|walk[- ]?in|நேர்காணல்|நேரடி\s*நேர்காணல்)/i.test(lower);
  const hasExam = /(cbt|computer\s*based|written|prelim|main|tier\s*[iI\d]|stage\s*[iI\d]|cee\s*exam|objective|எழுத்துத்\s*தேர்வு)/i.test(lower);
  return hasInterview && !hasExam;
}

/**
 * Extracts all calendar dates in order from a date string or range
 * (e.g. "10/11/2026 to 25/11/2026" or "15/11/2026 & 16/11/2026").
 * Flags any embedded invalid calendar tokens cleanly.
 */
export function parseAllDatesDetailed(dateInput) {
  if (dateInput === null || dateInput === undefined) {
    return {
      validDates: [],
      startDate: null,
      endDate: null,
      isRange: false,
      isContinuousRange: false,
      hasSharedMonthGroup: false,
      hasInvalidCalendarDate: false,
      kind: 'empty'
    };
  }

  if (dateInput instanceof Date || typeof dateInput === 'number') {
    const single = parseDateDetailed(dateInput);
    const validDates = single.valid && single.components ? [single.components] : [];
    return {
      validDates,
      startDate: validDates[0] || null,
      endDate: validDates[validDates.length - 1] || null,
      isRange: false,
      isContinuousRange: false,
      hasSharedMonthGroup: false,
      hasInvalidCalendarDate: single.kind === 'invalid_calendar',
      kind: single.kind
    };
  }

  const rawStr = String(dateInput).trim();
  if (!rawStr) {
    return {
      validDates: [],
      startDate: null,
      endDate: null,
      isRange: false,
      isContinuousRange: false,
      hasSharedMonthGroup: false,
      hasInvalidCalendarDate: false,
      kind: 'empty'
    };
  }

  // Single timestamp/date shortcut when ISO time with timezone is present
  if (/\d{4}[-/]\d{1,2}[-/]\d{1,2}[T\s]\d{2}:\d{2}/i.test(rawStr)) {
    const single = parseDateDetailed(rawStr);
    const validDates = single.valid && single.components ? [single.components] : [];
    return {
      validDates,
      startDate: validDates[0] || null,
      endDate: validDates[validDates.length - 1] || null,
      isRange: false,
      isContinuousRange: false,
      hasSharedMonthGroup: false,
      hasInvalidCalendarDate: single.kind === 'invalid_calendar',
      kind: single.kind
    };
  }

  const monthKeys = Object.keys(ALL_MONTH_MAP).join('|');
  const validDates = [];
  const matchedSpans = [];
  let hasInvalidCalendarDate = false;
  let hasSharedMonthGroup = false;

  const overlapsExistingSpan = (startIdx, endIdx) =>
    matchedSpans.some(([s, e]) => startIdx < e && endIdx > s);

  // 1A. Shared Month/Year Day List: e.g. "07, 08, 14 & 15 February 2027", "07, 08 and 14 February 2027", "07/08/14/15 February 2027"
  const sharedDayMonthPattern = new RegExp(
    `(?<![\\d/.-])((?:\\d{1,2}(?:st|nd|rd|th)?\\s*(?:,|&|\\band\\b|\\/)\\s*)+\\d{1,2}(?:st|nd|rd|th)?)\\s+(${monthKeys}),?\\s+(\\d{4})(?!\\d)`,
    'gi'
  );
  let sharedMatch;
  while ((sharedMatch = sharedDayMonthPattern.exec(rawStr)) !== null) {
    const spanStart = sharedMatch.index;
    const spanEnd = spanStart + sharedMatch[0].length;
    matchedSpans.push([spanStart, spanEnd]);

    const daysPart = sharedMatch[1];
    const monthNum = ALL_MONTH_MAP[sharedMatch[2].toLowerCase()];
    const yearNum = parseInt(sharedMatch[3], 10);
    const dayTokens = daysPart.split(/\s*(?:,|&|\band\b|\/)\s*/i).filter(Boolean);
    const dayNumbers = dayTokens.map((t) => parseInt(t.replace(/(?:st|nd|rd|th)$/i, ''), 10));

    // Reject slash-separated shared-month prefixes if ambiguous (e.g. "07/08 February 2027" without comma/&/and or 3+ days or day > 12)
    const isSlashOnly = daysPart.includes('/') && !/[,&]|\band\b/i.test(daysPart);
    if (isSlashOnly && dayNumbers.length < 3 && !dayNumbers.some((d) => d > 12)) {
      hasInvalidCalendarDate = true;
      continue;
    }

    hasSharedMonthGroup = true;
    for (const dayNum of dayNumbers) {
      if (monthNum && isValidDateComponents(yearNum, monthNum, dayNum)) {
        validDates.push(buildDateComponents(yearNum, monthNum, dayNum, sharedMatch[0]));
      } else {
        hasInvalidCalendarDate = true;
      }
    }
  }

  // 1B. Shared Month-first Day List: e.g. "February 07, 08, 14 & 15, 2027"
  const sharedMonthDayPattern = new RegExp(
    `(?<![A-Za-z\u0B80-\u0BFF])(${monthKeys})\\s+((?:\\d{1,2}(?:st|nd|rd|th)?\\s*(?:,|&|\\band\\b)\\s*)+\\d{1,2}(?:st|nd|rd|th)?),?\\s+(\\d{4})(?!\\d)`,
    'gi'
  );
  while ((sharedMatch = sharedMonthDayPattern.exec(rawStr)) !== null) {
    const spanStart = sharedMatch.index;
    const spanEnd = spanStart + sharedMatch[0].length;
    if (overlapsExistingSpan(spanStart, spanEnd)) continue;
    matchedSpans.push([spanStart, spanEnd]);
    hasSharedMonthGroup = true;

    const monthNum = ALL_MONTH_MAP[sharedMatch[1].toLowerCase()];
    const daysPart = sharedMatch[2];
    const yearNum = parseInt(sharedMatch[3], 10);
    const dayTokens = daysPart.split(/\s*(?:,|&|\band\b)\s*/i).filter(Boolean);

    for (const tok of dayTokens) {
      const dayNum = parseInt(tok.replace(/(?:st|nd|rd|th)$/i, ''), 10);
      if (monthNum && isValidDateComponents(yearNum, monthNum, dayNum)) {
        validDates.push(buildDateComponents(yearNum, monthNum, dayNum, sharedMatch[0]));
      } else {
        hasInvalidCalendarDate = true;
      }
    }
  }

  // 2. Explicit full calendar date tokens (skip spans already parsed by shared month/year groups)
  const tokenPattern = new RegExp(
    `(?<![\\d/.-])(\\d{4}[-/]\\d{1,2}[-/]\\d{1,2})(?![\\d/.-])|(?<![\\d/.-])(\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{4})(?![\\d/.-])|(\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${monthKeys}),?\\s+\\d{4})|((?:${monthKeys})\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4})`,
    'gi'
  );

  let match;
  while ((match = tokenPattern.exec(rawStr)) !== null) {
    const spanStart = match.index;
    const spanEnd = spanStart + match[0].length;
    if (overlapsExistingSpan(spanStart, spanEnd)) continue;

    const normalizedTok = match[0].replace(/(\d{1,2})(?:st|nd|rd|th)\b/gi, '$1');
    const res = parseDateDetailed(normalizedTok);
    if (res.valid && res.components) {
      validDates.push({ ...res.components, originalText: match[0] });
    } else if (res.kind === 'invalid_calendar') {
      hasInvalidCalendarDate = true;
    }
  }

  if (validDates.length === 0) {
    if (hasInvalidCalendarDate) {
      return {
        validDates: [],
        startDate: null,
        endDate: null,
        isRange: false,
        isContinuousRange: false,
        hasSharedMonthGroup,
        hasInvalidCalendarDate: true,
        kind: 'invalid_calendar'
      };
    }
    const single = parseDateDetailed(rawStr);
    return {
      validDates: single.valid && single.components ? [single.components] : [],
      startDate: single.components || null,
      endDate: single.components || null,
      isRange: false,
      isContinuousRange: false,
      hasSharedMonthGroup,
      hasInvalidCalendarDate: single.kind === 'invalid_calendar',
      kind: single.kind
    };
  }

  // Sort chronologically and deduplicate identical calendar days
  const sortedByEpoch = [...validDates].sort((a, b) => a.epochDays - b.epochDays);
  const uniqueDates = [];
  const seenEpochDays = new Set();
  for (const item of sortedByEpoch) {
    if (!seenEpochDays.has(item.epochDays)) {
      seenEpochDays.add(item.epochDays);
      uniqueDates.push(item);
    }
  }

  const startDate = uniqueDates[0];
  const endDate = uniqueDates[uniqueDates.length - 1];
  const isRange = startDate.epochDays !== endDate.epochDays;

  const hasRangeConnector = (
    /\b(to|till|thru|through|until)\b/i.test(rawStr) ||
    /(?:\d{4}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\s*[-–—]\s*\d{1,2}/i.test(rawStr) ||
    new RegExp(`\\d{1,2}\\s+(?:${monthKeys}),?\\s+\\d{4}\\s*[-–—]\\s*\\d{1,2}`, 'i').test(rawStr)
  );
  const isContinuousRange = Boolean(isRange && hasRangeConnector);

  return {
    validDates: uniqueDates,
    startDate,
    endDate,
    isRange,
    isContinuousRange,
    hasSharedMonthGroup,
    hasInvalidCalendarDate,
    kind: hasInvalidCalendarDate ? 'invalid_calendar' : 'calendar'
  };
}

/**
 * Parses any supported date format string into a pure calendar date component object.
 *
 * @param {string|Date|number} dateInput
 * @returns {{ year: number, month: number, day: number, epochDays: number, isoDate: string, displayDate: string, originalText: string } | null}
 */
export function parseDateToComponents(dateInput) {
  const res = parseDateDetailed(dateInput);
  return res.valid ? res.components : null;
}

/**
 * Validates Gregorian year, month, day numbers using UTC calendar round-trip check
 * (prevents non-existent dates like Feb 30 or Apr 31 and avoids local timezone shifts).
 */
function isValidDateComponents(year, month, day) {
  if (isNaN(year) || isNaN(month) || isNaN(day)) return false;
  if (year < 1970 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;

  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && (d.getUTCMonth() + 1) === month && d.getUTCDate() === day;
}

/**
 * Builds standard component object from year, month, day
 */
function buildDateComponents(year, month, day, originalText) {
  const epochDays = Math.floor(Date.UTC(year, month - 1, day) / 86400000);
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const displayDate = `${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}-${year}`;
  return { year, month, day, epochDays, isoDate, displayDate, originalText };
}

export function isSafeHttpUrl(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return false;
  const trimmed = urlStr.trim();
  if (!trimmed || /[\\\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (trimmed.startsWith('//')) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    return Boolean(parsed.hostname && parsed.hostname.trim().length > 0);
  } catch (e) {
    return false;
  }
}

/**
 * M-204: Strict HTTPS-only safe link validator for clickable notification card anchors.
 * Blocks http:, javascript:, data:, file:, vbscript:, protocol-relative //, credentials,
 * control characters, backslashes, and malformed URLs.
 */
export function isSafeHttpsUrl(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return false;
  const trimmed = urlStr.trim();
  if (!trimmed || /[\\\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (trimmed.startsWith('//')) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol.toLowerCase() !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return Boolean(parsed.hostname && parsed.hostname.trim().length > 0);
  } catch (e) {
    return false;
  }
}

/**
 * M-204 / L-221: Safely resolves the clickable link for NotificationCard.jsx.
 * - When enriched.canShowApplyCta === true: ONLY notification.applyLink is eligible, and it
 *   MUST pass BOTH isSafeHttpsUrl() and evaluateDirectApplyUrlPolicy() (HTTPS + official domain,
 *   non-PDF, non-generic).
 * - When enriched.canShowApplyCta !== true: ONLY [notification.detailsLink, notification.href]
 *   are eligible (validated by isSafeHttpsUrl()). NEVER falls back to notification.applyLink.
 * - Unsafe/HTTP/empty/malformed values return { href: '', isClickable: false } so no <a> anchor is rendered.
 */
export function resolveSafeNotificationCardLink(notification = {}, enriched = {}) {
  if (enriched?.canShowApplyCta === true) {
    const rawApply = notification?.applyLink;
    if (
      typeof rawApply === 'string' &&
      isSafeHttpsUrl(rawApply) &&
      evaluateDirectApplyUrlPolicy(rawApply).valid
    ) {
      return { href: rawApply.trim(), isClickable: true };
    }
    return { href: '', isClickable: false };
  }

  const detailCandidates = [notification?.detailsLink, notification?.href];
  for (const raw of detailCandidates) {
    if (typeof raw === 'string' && isSafeHttpsUrl(raw)) {
      return { href: raw.trim(), isClickable: true };
    }
  }
  return { href: '', isClickable: false };
}

export function isGenericRootHomepage(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return false;
  const trimmed = urlStr.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

    // Normalize pathname: remove trailing slashes
    const rawPath = parsed.pathname || '';
    const pathname = rawPath.replace(/\/+$/, '').toLowerCase();

    // Generic root, bare language-root (/English/, /en/, /ta/, /tamil/, /hi/, /hindi/), or default homepage index paths
    const isRoot = !pathname || pathname === '' || pathname === '/';
    const isBareLangRoot = /^\/(english|en|tamil|ta|hindi|hi)$/i.test(pathname);
    const strippedLangPath = pathname.replace(/^\/(english|en|tamil|ta|hindi|hi)(?=\/)/i, '');
    const isIndexOrHome = (
      strippedLangPath === '/index.html' ||
      strippedLangPath === '/index.htm' ||
      strippedLangPath === '/index.php' ||
      strippedLangPath === '/index.aspx' ||
      strippedLangPath === '/index.jsp' ||
      strippedLangPath === '/home' ||
      strippedLangPath === '/home.html' ||
      strippedLangPath === '/home.htm' ||
      strippedLangPath === '/home.aspx' ||
      strippedLangPath === '/home.php' ||
      strippedLangPath === '/home.jsp' ||
      strippedLangPath === '/default.aspx' ||
      strippedLangPath === '/default.html' ||
      strippedLangPath === '/default.htm' ||
      strippedLangPath === '/default.php' ||
      strippedLangPath === '/main.html' ||
      strippedLangPath === '/main.aspx' ||
      strippedLangPath === '/main.php'
    );

    return Boolean(isRoot || isBareLangRoot || isIndexOrHome);
  } catch (e) {
    return false;
  }
}

// ============================================================================
// SHARED BROWSER- & SERVER-SAFE DIRECT APPLY URL & NOTICE POLICY (Zero Node deps)
// ============================================================================
const SHARED_URL_SHORTENER_HOSTS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'rebrand.ly',
  'rb.gy',
  'cutt.ly',
  'shorturl.at',
  'tiny.cc',
  'lnkd.in',
  'v.gd',
  's.id',
  'short.io'
]);

const SHARED_THIRD_PARTY_AGGREGATOR_RE =
  /(^|\.)(sarkariresult|freejobalert|freshersnow|fresherslive|testbook|adda247|oliveboard|byjus|gradeup|jagranjosh|careerpower|govtjobsportal|indgovtjobs|jobsarkari|blogspot|wordpress|github\.io)\./i;

const SHARED_REDIRECT_PATH_SEGMENT_RE = /(^|\/)(redirect|redir|out|away|exit|goto|jump|forward)(\/|$)/i;
const SHARED_REDIRECT_QUERY_KEYS = new Set([
  'redirect', 'redir', 'url', 'next', 'target', 'dest', 'destination', 'return', 'returnurl', 'continue', 'goto', 'out'
]);

// Generic directory/listing paths that are NOT direct application endpoints.
// Note: Legitimate official portal login/apply paths (e.g. /login, /en/account/login, /portal, /apply-now)
// are NOT blindly rejected here; official domain/source allowlist validation remains enforced on the backend.
const GENERIC_APPLY_LISTING_PATH_RE =
  /^\/((english|en|tamil|ta)\/)?((examinations?|web|site|portal)\/)?(notifications?|notices?|recruitments?(\/list)?|recruitment[-_]?notices?|careers?(\/current[-_]?openings?)?|current[-_]?openings?|active[-_]?exams?|latest[-_]?news?|announcements?|vacancies?|jobs?|apprenticeships?|home[-_]?notices?|dashboard|results?|whats[-_]?new|archive[s]?)(\.(aspx?|html?|php|jsp))?\/?$/i;

const GENERIC_NOTICE_LISTING_PATH_RE =
  /^\/((english|en|tamil|ta)\/)?((examinations?|web|site|portal)\/)?(notifications?|notices?|recruitments?(\/list)?|recruitment[-_]?notices?|careers?(\/current[-_]?openings?)?|current[-_]?openings?|active[-_]?exams?|latest[-_]?news?|announcements?|vacancies?|jobs?|apprenticeships?|home[-_]?notices?|portal|login|dashboard|results?|whats[-_]?new|archive[s]?)(\.(aspx?|html?|php|jsp))?\/?$/i;

const SPECIFIC_URL_QUERY_KEYS = [
  'id', 'notice', 'noticeid', 'advt', 'file', 'doc', 'pdf', 'notification', 'notif_id', 'notifid', 'postid', 'examid', 'jobid', 'vacancyid', 'applicationid'
];

function isBrowserSafeShortenerHost(hostname) {
  if (!hostname) return false;
  const host = String(hostname).toLowerCase().trim();
  if (SHARED_URL_SHORTENER_HOSTS.has(host)) return true;
  for (const shortener of SHARED_URL_SHORTENER_HOSTS) {
    if (host.endsWith(`.${shortener}`)) return true;
  }
  return false;
}

function isBrowserSafeIpLiteral(hostname) {
  if (!hostname) return false;
  const clean = String(hostname).trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return false;
  if (clean.includes(':')) return true; // IPv6 / IPv4-mapped IPv6 literal (::1, fe80::, fc00::, ::ffff:...)
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) return true; // IPv4 dotted decimal
  if (/^\d+$/.test(clean) || /^0x[0-9a-f]+$/.test(clean)) return true; // Integer / hex IPv4 literal
  if (/^(0x[0-9a-f]+|\d+)(\.(0x[0-9a-f]+|\d+)){1,3}$/.test(clean)) return true; // Octal/hex/partial IPv4 literal
  return false;
}

// M-205: Shared browser- & server-safe official domain allowlist (exact hosts + strict .gov.in/.nic.in label boundary)
const SHARED_STRICT_INDIAN_GOV_HOST_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.(gov|nic)\.in$/i;

export const SHARED_APPROVED_OFFICIAL_EXACT_HOSTS = new Set([
  // TNPSC Apply Portals
  'apply.tnpscexams.in',
  'www.tnpscexams.in',
  'tnpscexams.in',
  // Banking, RBI, Insurance & Financial Institutions
  'ibps.in',
  'www.ibps.in',
  'ibpsonline.ibps.in',
  'ibpsreg.ibps.in',
  'sbi.co.in',
  'www.sbi.co.in',
  'sbi.bank.in',
  'www.sbi.bank.in',
  'bank.sbi',
  'www.bank.sbi',
  'recruitment.bank.sbi',
  'recruitment.sbi.bank.in',
  'rbi.org.in',
  'www.rbi.org.in',
  'opportunities.rbi.org.in',
  'licindia.in',
  'www.licindia.in',
  'newindia.co.in',
  'www.newindia.co.in',
  'nabard.org',
  'www.nabard.org',
  'gicre.in',
  'www.gicre.in',
  // Defence / CDAC
  'agnipathvayu.cdac.in',
  'joinindiancoastguard.cdac.in',
  'www.joinindiancoastguard.cdac.in',
  // Railway / State / PSU / Research
  'rrcmas.in',
  'www.rrcmas.in',
  'bel-india.in',
  'www.bel-india.in',
  'careers.bhel.in',
  'www.bhel.com',
  'bhel.in',
  'tncoopsrb.in',
  'www.tncoopsrb.in',
  'csir.res.in',
  'www.csir.res.in',
  'asrb.org.in',
  'www.asrb.org.in',
  'iocl.com',
  'www.iocl.com',
  'ongcindia.com',
  'www.ongcindia.com',
  'ongcrecruit.in',
  'www.ongcrecruit.in',
  'maduraicorporation.co.in',
  'www.maduraicorporation.co.in',
  // AIIMS / NTA / Central & State Universities / IIT / IISc
  'aiimsexams.ac.in',
  'www.aiimsexams.ac.in',
  'aiims.edu',
  'www.aiims.edu',
  'nta.ac.in',
  'www.nta.ac.in',
  'exams.nta.ac.in',
  'cuetug.ntaonline.in',
  'cutn.ac.in',
  'www.cutn.ac.in',
  'curec.samarth.ac.in',
  'iitr.ac.in',
  'www.iitr.ac.in',
  'gate2026.iitr.ac.in',
  'goaps.iitr.ac.in',
  'iitm.ac.in',
  'www.iitm.ac.in',
  'gate.iitm.ac.in',
  'iitb.ac.in',
  'www.iitb.ac.in',
  'iitd.ac.in',
  'www.iitd.ac.in',
  'iitk.ac.in',
  'www.iitk.ac.in',
  'gate.iitk.ac.in',
  'iitkgp.ac.in',
  'www.iitkgp.ac.in',
  'iitg.ac.in',
  'www.iitg.ac.in',
  'gate.iitg.ac.in',
  'iisc.ac.in',
  'www.iisc.ac.in',
  'annauniv.edu',
  'www.annauniv.edu',
  'tancet.annauniv.edu',
  'unom.ac.in',
  'www.unom.ac.in',
  'bdu.ac.in',
  'www.bdu.ac.in',
  'b-u.ac.in',
  'www.b-u.ac.in',
  'mkuniversity.ac.in',
  'www.mkuniversity.ac.in'
]);

export function normalizeUrlHostname(rawHost) {
  return String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
}

export function isBlockedLocalOrInternalHost(hostname) {
  const host = normalizeUrlHostname(hostname);
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === 'local' ||
    host.endsWith('.local') ||
    host === 'internal' ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain') ||
    host.endsWith('.home.arpa') ||
    host.endsWith('.lan') ||
    host.includes('xn--') ||
    !host.includes('.')
  ) {
    return true;
  }
  return isBrowserSafeIpLiteral(host);
}

export function isApprovedOfficialHost(hostname) {
  const host = normalizeUrlHostname(hostname);
  if (!host) return false;
  if (isBlockedLocalOrInternalHost(host)) return false;
  if (isBrowserSafeShortenerHost(host) || SHARED_THIRD_PARTY_AGGREGATOR_RE.test(host)) return false;
  if (SHARED_APPROVED_OFFICIAL_EXACT_HOSTS.has(host)) return true;
  return SHARED_STRICT_INDIAN_GOV_HOST_RE.test(host);
}

function hasSuspiciousRedirect(parsed, host) {
  if (SHARED_REDIRECT_PATH_SEGMENT_RE.test(parsed.pathname || '')) {
    return true;
  }
  for (const [k, v] of parsed.searchParams.entries()) {
    const keyLower = String(k || '').trim().toLowerCase();
    const valTrim = String(v || '').trim();
    if (!valTrim) continue;
    if (/^(https?:)?\/\//i.test(valTrim) || SHARED_REDIRECT_QUERY_KEYS.has(keyLower)) {
      if (/^(https?:)?\/\//i.test(valTrim)) {
        try {
          const targetUrl = new URL(valTrim.startsWith('//') ? `https:${valTrim}` : valTrim);
          const targetHost = normalizeUrlHostname(targetUrl.hostname);
          if (!targetHost || targetHost !== host || !isApprovedOfficialHost(targetHost)) return true;
        } catch {
          return true;
        }
      } else if (
        SHARED_REDIRECT_QUERY_KEYS.has(keyLower) &&
        /(%2f%2f|https?%3a|%252f%252f|https?%253a|\/\/)/i.test(valTrim)
      ) {
        return true;
      }
    }
  }
  return false;
}

function hasSpecificQueryIdentifier(parsed) {
  return SPECIFIC_URL_QUERY_KEYS.some((k) => {
    const v = parsed.searchParams.get(k);
    return Boolean(v && String(v).trim().length >= 2);
  });
}

/**
 * Shared direct Apply URL policy used by BOTH frontend (Admin modal / card CTA)
 * and backend (ingestionRoutes). Browser-safe (zero Node-only dependencies).
 *
 * Blocks: missing/malformed URLs, non-HTTPS, credentials, non-standard ports,
 * IP literals/localhost/.localhost/.internal/shorteners/third-party aggregators,
 * unapproved external domains & suffix spoofing, suspicious redirects,
 * PDF document URLs, root homepages, and generic directory/listing paths
 * (/notifications, /notices, /vacancies, /results, /careers/current-openings, etc.).
 *
 * Does NOT blindly reject legitimate official portal login/apply paths (/login, /portal, etc.);
 * backend per-source allowlist validation remains final authority.
 */
export function evaluateDirectApplyUrlPolicy(rawUrl, options = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, reason: 'APPLY_LINK:MISSING_URL', isGeneric: true, isPdf: false, host: '', isHardUnsafe: false };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'APPLY_LINK:MISSING_URL', isGeneric: true, isPdf: false, host: '', isHardUnsafe: false };
  }
  if (trimmed.startsWith('//') || /[\\\u0000-\u001F\u007F]/.test(trimmed)) {
    return { valid: false, reason: 'APPLY_LINK:MALFORMED_URL', isGeneric: true, isPdf: false, host: '', isHardUnsafe: true };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'APPLY_LINK:MALFORMED_URL', isGeneric: true, isPdf: false, host: '', isHardUnsafe: true };
  }

  const protocol = parsed.protocol.toLowerCase();
  const allowHttpForLocalMock = Boolean(options.allowHttpForLocalMock);
  if (protocol !== 'https:' && !(allowHttpForLocalMock && protocol === 'http:')) {
    return { valid: false, reason: 'APPLY_LINK:NON_HTTPS_URL', isGeneric: true, isPdf: false, host: '', isHardUnsafe: true };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'APPLY_LINK:URL_CREDENTIALS_FORBIDDEN', isGeneric: true, isPdf: false, host: '', isHardUnsafe: true };
  }
  if (parsed.port && parsed.port !== '443' && !allowHttpForLocalMock) {
    return { valid: false, reason: 'APPLY_LINK:NON_STANDARD_PORT', isGeneric: true, isPdf: false, host: '', isHardUnsafe: true };
  }

  const host = normalizeUrlHostname(parsed.hostname);
  if (
    !host ||
    isBlockedLocalOrInternalHost(host) ||
    isBrowserSafeShortenerHost(host) ||
    SHARED_THIRD_PARTY_AGGREGATOR_RE.test(host)
  ) {
    return { valid: false, reason: 'APPLY_LINK:UNTRUSTED_OR_THIRD_PARTY_HOST', isGeneric: true, isPdf: false, host, isHardUnsafe: true };
  }

  if (!isApprovedOfficialHost(host)) {
    return { valid: false, reason: 'APPLY_LINK:UNVERIFIED_EXTERNAL_DOMAIN', isGeneric: true, isPdf: false, host, isHardUnsafe: true };
  }

  if (hasSuspiciousRedirect(parsed, host)) {
    return { valid: false, reason: 'APPLY_LINK:SUSPICIOUS_REDIRECT_URL', isGeneric: true, isPdf: false, host, isHardUnsafe: true };
  }

  const pathname = String(parsed.pathname || '/');
  if (/[^/]+\.pdf$/i.test(pathname.trim())) {
    return { valid: false, reason: 'APPLY_LINK:PDF_URL_FORBIDDEN', isGeneric: true, isPdf: true, host, isHardUnsafe: false };
  }

  if (isGenericRootHomepage(trimmed)) {
    return { valid: false, reason: 'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE', isGeneric: true, isPdf: false, host, isHardUnsafe: false };
  }

  if (!hasSpecificQueryIdentifier(parsed)) {
    if (
      GENERIC_APPLY_LISTING_PATH_RE.test(pathname) ||
      /\/wps\/wcm\/connect\/[^/]+\/career\/recruitment-notice\/?$/i.test(pathname)
    ) {
      return { valid: false, reason: 'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE', isGeneric: true, isPdf: false, host, isHardUnsafe: false };
    }
  }

  return { valid: true, reason: '', isGeneric: false, isPdf: false, host, isHardUnsafe: false };
}

export function isGenericOrListingApplyUrl(rawUrl, options = {}) {
  return !evaluateDirectApplyUrlPolicy(rawUrl, options).valid;
}

/**
 * Browser- & server-safe strict PDF pathname detector (L-R2 / L-202).
 * Parses URL and inspects ONLY parsed.pathname — query params (?file=notice.pdf)
 * and hashes (#notice.pdf) never count as PDF, while genuine PDFs with query strings
 * (/notice.pdf?download=1) or fragments (/notice.pdf#page=2) return true.
 */
export function isSafePdfPathnameUrl(rawUrl, options = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('//') || /[\\\u0000-\u001F\u007F]/.test(trimmed)) return false;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  const protocol = parsed.protocol.toLowerCase();
  const allowHttpForLocalMock = Boolean(options.allowHttpForLocalMock);
  if (protocol !== 'https:' && !(allowHttpForLocalMock && protocol === 'http:')) {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  const pathname = String(parsed.pathname || '').trim();
  return pathname.startsWith('/') && /[^/]+\.pdf$/i.test(pathname);
}

/**
 * Shared browser- & server-safe Official Notice / Details URL policy (L-R2 / M-R3 / M-205).
 * Enforces HTTPS, blocks malformed/credentials/non-standard ports/IP/localhost/.internal/
 * shorteners/third-party/unapproved external domains/redirects, and rejects root homepages
 * and generic directory/listing paths (/notifications, /notices, /vacancies, /results,
 * /recruitments/list, /careers/current-openings, etc.) while allowing specific official
 * notice pages and official PDFs (including PDFs with query strings or hashes).
 */
export function evaluateOfficialNoticeDetailsUrlPolicy(rawUrl, options = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, reason: 'DETAILS_LINK:MISSING_URL', isGeneric: true, isPdf: false, host: '', isHardUnsafe: false };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'DETAILS_LINK:MISSING_URL', isGeneric: true, isPdf: false, host: '', isHardUnsafe: false };
  }
  if (trimmed.startsWith('//') || /[\\\u0000-\u001F\u007F]/.test(trimmed)) {
    return { valid: false, reason: 'DETAILS_LINK:MALFORMED_URL', isGeneric: true, isPdf: false, host: '', isHardUnsafe: true };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'DETAILS_LINK:MALFORMED_URL', isGeneric: true, isPdf: false, host: '', isHardUnsafe: true };
  }

  const protocol = parsed.protocol.toLowerCase();
  const allowHttpForLocalMock = Boolean(options.allowHttpForLocalMock);
  if (protocol !== 'https:' && !(allowHttpForLocalMock && protocol === 'http:')) {
    return { valid: false, reason: 'DETAILS_LINK:NON_HTTPS_URL', isGeneric: true, isPdf: false, host: '', isHardUnsafe: true };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'DETAILS_LINK:URL_CREDENTIALS_FORBIDDEN', isGeneric: true, isPdf: false, host: '', isHardUnsafe: true };
  }
  if (parsed.port && parsed.port !== '443' && !allowHttpForLocalMock) {
    return { valid: false, reason: 'DETAILS_LINK:NON_STANDARD_PORT', isGeneric: true, isPdf: false, host: '', isHardUnsafe: true };
  }

  const host = normalizeUrlHostname(parsed.hostname);
  if (
    !host ||
    isBlockedLocalOrInternalHost(host) ||
    isBrowserSafeShortenerHost(host) ||
    SHARED_THIRD_PARTY_AGGREGATOR_RE.test(host)
  ) {
    return { valid: false, reason: 'DETAILS_LINK:UNTRUSTED_OR_THIRD_PARTY_HOST', isGeneric: true, isPdf: false, host, isHardUnsafe: true };
  }

  if (!isApprovedOfficialHost(host)) {
    return { valid: false, reason: 'DETAILS_LINK:UNVERIFIED_EXTERNAL_DOMAIN', isGeneric: true, isPdf: false, host, isHardUnsafe: true };
  }

  if (hasSuspiciousRedirect(parsed, host)) {
    return { valid: false, reason: 'DETAILS_LINK:SUSPICIOUS_REDIRECT_URL', isGeneric: true, isPdf: false, host, isHardUnsafe: true };
  }

  const isPdf = isSafePdfPathnameUrl(trimmed, options);
  if (isPdf) {
    return { valid: true, reason: '', isGeneric: false, isPdf: true, host, isHardUnsafe: false };
  }

  if (isGenericRootHomepage(trimmed)) {
    return { valid: false, reason: 'DETAILS_LINK:GENERIC_ROOT_HOMEPAGE', isGeneric: true, isPdf: false, host, isHardUnsafe: false };
  }

  const pathname = String(parsed.pathname || '/');
  if (!hasSpecificQueryIdentifier(parsed)) {
    if (
      GENERIC_NOTICE_LISTING_PATH_RE.test(pathname) ||
      /\/wps\/wcm\/connect\/[^/]+\/career\/recruitment-notice\/?$/i.test(pathname)
    ) {
      return { valid: false, reason: 'DETAILS_LINK:GENERIC_LISTING_PAGE', isGeneric: true, isPdf: false, host, isHardUnsafe: false };
    }
  }

  return { valid: true, reason: '', isGeneric: false, isPdf: false, host, isHardUnsafe: false };
}

/**
 * Browser-safe notice/details URL check for detecting legacy generic root homepages
 * or bare listing directories (allows specific notice pages and PDFs).
 */
export function isGenericNoticeListingUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return true;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('//') || isGenericRootHomepage(trimmed)) return true;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return true;
  }
  const pathname = String(parsed.pathname || '/');
  if (isSafePdfPathnameUrl(trimmed, { allowHttpForLocalMock: true })) return false;
  if (hasSpecificQueryIdentifier(parsed)) return false;
  if (GENERIC_NOTICE_LISTING_PATH_RE.test(pathname)) return true;
  if (/\/wps\/wcm\/connect\/[^/]+\/career\/recruitment-notice\/?$/i.test(pathname)) return true;
  return false;
}

function parseValidTimestampMs(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function compareMongoIdDesc(candidateId, currentId) {
  const a = candidateId !== null && candidateId !== undefined ? String(candidateId).trim() : '';
  const b = currentId !== null && currentId !== undefined ? String(currentId).trim() : '';
  if (!a && !b) return 0;
  if (a && !b) return 1;
  if (!a && b) return -1;
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

/**
 * L-R4: Deterministically deduplicates notification arrays by stable ID without mutating input.
 * Resolution priority for duplicate stable IDs:
 * 1. Valid updatedAt timestamp beats missing/invalid timestamp.
 * 2. Strictly newer updatedAt timestamp wins.
 * 3. On equal (or both missing/invalid) timestamps: deterministic MongoDB sort order
 *    (_id DESC if distinct _id values exist, otherwise preserve first-seen item matching
 *    MongoDB's pre-sorted { updatedAt: -1, _id: -1 } result order).
 */
export function deduplicateNotificationsById(list = []) {
  if (!Array.isArray(list) || list.length === 0) return [];
  const byId = new Map();
  const order = [];
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    const rawKey = String(item.id || item._id || '').trim();
    const key = rawKey || `__anon_${i}`;
    if (!byId.has(key)) {
      byId.set(key, item);
      order.push(key);
    } else {
      const prev = byId.get(key);
      const prevTime = parseValidTimestampMs(prev?.updatedAt);
      const nextTime = parseValidTimestampMs(item?.updatedAt);
      let shouldReplace = false;
      if (nextTime !== null && prevTime === null) {
        shouldReplace = true;
      } else if (nextTime !== null && prevTime !== null && nextTime !== prevTime) {
        shouldReplace = nextTime > prevTime;
      } else if (nextTime === prevTime) {
        // Equal or both missing/invalid timestamps: follow MongoDB _id DESC; keep first-seen on full tie
        shouldReplace = compareMongoIdDesc(item?._id, prev?._id) > 0;
      }
      if (shouldReplace) {
        byId.set(key, item);
      }
    }
  }
  return order.map((k) => byId.get(k)).filter(Boolean);
}

/**
 * Bilingual Tamil + English explanations for backend evidence validation reason codes.
 * Unknown reason codes are safely sanitized and shown without leaking sensitive data.
 */
export const VERIFICATION_REASON_EXPLANATIONS = Object.freeze({
  MISSING_NOTIFICATION_TITLE: {
    ta: 'அறிவிப்பு தலைப்பு இல்லை (Notification title is required)',
    en: 'Notification title is required (அறிவிப்பு தலைப்பு இல்லை)'
  },
  MISSING_ISSUING_DEPARTMENT: {
    ta: 'வெளியிடும் துறை / அமைப்பு பெயர் இல்லை (Issuing department/organization is required)',
    en: 'Issuing department / organization is required (வெளியிடும் துறை பெயர் இல்லை)'
  },
  MISSING_OFFICIAL_SOURCE_EVIDENCE: {
    ta: 'அதிகாரப்பூர்வ PDF URL மற்றும் செல்லுபடியாகும் அறிவிப்பு எண் தேவை (Official PDF URL and valid notification number required)',
    en: 'Official PDF URL and valid notification number required (அதிகாரப்பூர்வ PDF URL & அறிவிப்பு எண் தேவை)'
  },
  MISSING_OR_INVALID_APPLICATION_DATES: {
    ta: 'விண்ணப்ப தொடக்க தேதி மற்றும் கடைசி தேதி சரியாக இல்லை (Valid application opening and closing dates are required)',
    en: 'Valid application opening and closing dates are required (தொடக்க & கடைசி தேதி சரியாக தேவை)'
  },
  DATE_CONSISTENCY_CONFLICT: {
    ta: 'தேதிகளில் முரண்பாடு உள்ளது — தேர்வு தேதி கடைசி தேதிக்கு முன் அல்லது தவறான தேதி (Date conflict — e.g. exam date earlier than closing date)',
    en: 'Date consistency conflict — e.g. exam date before closing date (தேதிகளில் முரண்பாடு உள்ளது)'
  },
  'APPLY_LINK:MISSING_URL': {
    ta: 'நேரடி விண்ணப்ப URL இல்லை (Direct application URL is missing)',
    en: 'Direct application URL is missing (நேரடி விண்ணப்ப URL இல்லை)'
  },
  'APPLY_LINK:GENERIC_LISTING_OR_HOMEPAGE': {
    ta: 'விண்ணப்ப URL பொதுவான முகப்பு/பட்டியல் பக்கத்தைக் காட்டுகிறது — நேரடி விண்ணப்ப இணைப்பை உள்ளிடவும் (Apply URL points to a generic homepage or listing page; enter the direct application link)',
    en: 'Apply URL points to a generic homepage or listing page — enter the direct application URL (பொதுவான முகப்பு/பட்டியல் பக்கம் அனுமதிக்கப்படாது)'
  },
  'APPLY_LINK:GENERIC_ROOT_HOMEPAGE': {
    ta: 'விண்ணப்ப URL பொதுவான முகப்புப் பக்கம் — நேரடி விண்ணப்ப இணைப்பு தேவை (Apply URL cannot be a generic root homepage)',
    en: 'Apply URL cannot be a generic root homepage (நேரடி விண்ணப்ப இணைப்பு தேவை)'
  },
  'APPLY_LINK:GENERIC_LISTING_PAGE': {
    ta: 'விண்ணப்ப URL பொதுவான அறிவிப்புப் பட்டியல் பக்கம் — நேரடி விண்ணப்ப இணைப்பு தேவை (Apply URL cannot be a generic listing page)',
    en: 'Apply URL cannot be a generic listing page (நேரடி விண்ணப்ப இணைப்பு தேவை)'
  },
  'APPLY_LINK:PDF_URL_FORBIDDEN': {
    ta: 'PDF கோப்பை நேரடி விண்ணப்ப URL ஆகப் பயன்படுத்த முடியாது (A PDF document URL cannot be used as the direct Apply URL)',
    en: 'PDF document URL cannot be used as the direct Apply URL (PDF கோப்பு விண்ணப்ப இணைப்பாகாது)'
  },
  'APPLY_LINK:NON_HTTPS_URL': {
    ta: 'விண்ணப்ப URL பாதுகாப்பான HTTPS இணைப்பாக இருக்க வேண்டும் (Apply URL must use HTTPS)',
    en: 'Apply URL must use HTTPS (பாதுகாப்பான HTTPS இணைப்பு தேவை)'
  },
  'APPLY_LINK:MALFORMED_URL': {
    ta: 'விண்ணப்ப URL வடிவம் தவறானது (Apply URL format is invalid)',
    en: 'Apply URL format is invalid (விண்ணப்ப URL வடிவம் தவறானது)'
  },
  'APPLY_LINK:UNTRUSTED_OR_THIRD_PARTY_HOST': {
    ta: 'மூன்றாம் தரப்பு / நம்பத்தகாத தள இணைப்பு விண்ணப்ப URL ஆக அனுமதிக்கப்படாது (Third-party or untrusted Apply URL host is blocked)',
    en: 'Third-party or untrusted Apply URL host is blocked (மூன்றாம் தரப்பு தளம் அனுமதிக்கப்படாது)'
  },
  'APPLY_LINK:UNVERIFIED_EXTERNAL_DOMAIN': {
    ta: 'விண்ணப்ப URL அங்கீகரிக்கப்பட்ட அரசு/நிறுவன டொமைனில் இல்லை (Apply URL domain is not an approved official domain)',
    en: 'Apply URL domain is not in the approved official domain allowlist (அங்கீகரிக்கப்பட்ட அரசு டொமைன் இல்லை)'
  },
  'APPLY_LINK:SUSPICIOUS_REDIRECT_URL': {
    ta: 'விண்ணப்ப URL-ல் சந்தேகத்திற்குரிய திசைதிருப்பல் உள்ளது (Apply URL contains a suspicious redirect)',
    en: 'Apply URL contains a suspicious redirect (சந்தேகத்திற்குரிய திசைதிருப்பல் தடுக்கப்பட்டது)'
  },
  'APPLY_LINK:URL_CREDENTIALS_FORBIDDEN': {
    ta: 'URL-ல் பயனர்பெயர்/கடவுச்சொல் இருக்கக் கூடாது (Credentials in Apply URL are forbidden)',
    en: 'Credentials in Apply URL are forbidden (URL-ல் கடவுச்சொல் அனுமதிக்கப்படாது)'
  },
  'APPLY_LINK:NON_STANDARD_PORT': {
    ta: 'விண்ணப்ப URL-ல் அனுமதிக்கப்படாத port உள்ளது (Non-standard port in Apply URL is blocked)',
    en: 'Non-standard port in Apply URL is blocked (தவறான port தடுக்கப்பட்டது)'
  },
  'APPLY_LINK:SOURCE_DOMAIN_MISMATCH': {
    ta: 'விண்ணப்ப URL இந்தத் துறையின் அங்கீகரிக்கப்பட்ட தளத்துடன் பொருந்தவில்லை (Apply URL host does not match this source allowlist)',
    en: 'Apply URL host does not match the official allowlist for this source (துறை தளத்துடன் பொருந்தவில்லை)'
  },
  'APPLY_LINK:HOST_NOT_IN_EXPLICIT_ALLOWLIST': {
    ta: 'விண்ணப்ப URL இந்தத் துறையின் அதிகாரப்பூர்வ பட்டியலில் இல்லை (Apply URL host is not in the explicit source allowlist)',
    en: 'Apply URL host is not in the explicit source allowlist (அதிகாரப்பூர்வ தளப் பட்டியலில் இல்லை)'
  },
  'DETAILS_LINK:MISSING_URL': {
    ta: 'அதிகாரப்பூர்வ அறிவிப்பு / PDF URL இல்லை (Official notice/details URL is missing)',
    en: 'Official notice / details URL is missing (அதிகாரப்பூர்வ அறிவிப்பு URL இல்லை)'
  },
  'DETAILS_LINK:GENERIC_ROOT_HOMEPAGE': {
    ta: 'அறிவிப்பு URL பொதுவான முகப்புப் பக்கம் — குறிப்பிட்ட PDF அல்லது அறிவிப்புப் பக்க URL உள்ளிடவும் (Details URL is a generic homepage; provide specific official PDF or notice page URL)',
    en: 'Details URL is a generic homepage — provide a specific official PDF or notice page URL (பொதுவான முகப்புப் பக்கம் அனுமதிக்கப்படாது)'
  },
  'DETAILS_LINK:GENERIC_LISTING_PAGE': {
    ta: 'அறிவிப்பு URL பொதுவான பட்டியல் பக்கம் — குறிப்பிட்ட அறிவிப்பு/PDF URL உள்ளிடவும் (Details URL is a generic listing page; provide specific notice or PDF URL)',
    en: 'Details URL is a generic listing page — provide specific notice or PDF URL (பொதுவான பட்டியல் பக்கம் அனுமதிக்கப்படாது)'
  },
  'DETAILS_LINK:NON_HTTPS_URL': {
    ta: 'அதிகாரப்பூர்வ அறிவிப்பு URL பாதுகாப்பான HTTPS ஆக இருக்க வேண்டும் (Official notice URL must use HTTPS)',
    en: 'Official notice URL must use HTTPS (HTTPS இணைப்பு தேவை)'
  },
  'DETAILS_LINK:MALFORMED_URL': {
    ta: 'அதிகாரப்பூர்வ அறிவிப்பு URL வடிவம் தவறானது (Official notice URL format is invalid)',
    en: 'Official notice URL format is invalid (அறிவிப்பு URL வடிவம் தவறானது)'
  },
  'DETAILS_LINK:UNTRUSTED_OR_THIRD_PARTY_HOST': {
    ta: 'மூன்றாம் தரப்பு தளம் அதிகாரப்பூர்வ ஆதாரமாக ஏற்கப்படாது (Third-party host cannot be used as official notice source)',
    en: 'Third-party host cannot be used as official notice source (மூன்றாம் தரப்பு தளம் ஏற்கப்படாது)'
  },
  'DETAILS_LINK:UNVERIFIED_EXTERNAL_DOMAIN': {
    ta: 'அறிவிப்பு URL அங்கீகரிக்கப்பட்ட அரசு டொமைனில் இல்லை (Official notice URL domain is not verified)',
    en: 'Official notice URL domain is not in the verified official allowlist (அங்கீகரிக்கப்பட்ட அரசு டொமைன் இல்லை)'
  },
  'DETAILS_LINK:SOURCE_DOMAIN_MISMATCH': {
    ta: 'அறிவிப்பு URL இந்தத் துறையின் அங்கீகரிக்கப்பட்ட தளத்துடன் பொருந்தவில்லை (Notice URL host does not match this source allowlist)',
    en: 'Notice URL host does not match this source allowlist (துறை தளத்துடன் பொருந்தவில்லை)'
  },
  'DETAILS_LINK:HOST_NOT_IN_EXPLICIT_ALLOWLIST': {
    ta: 'அறிவிப்பு URL இந்தத் துறையின் அதிகாரப்பூர்வ தளப் பட்டியலில் இல்லை (Notice URL host is not in explicit source allowlist)',
    en: 'Notice URL host is not in explicit source allowlist (அதிகாரப்பூர்வ தளப் பட்டியலில் இல்லை)'
  },
  CROSS_AGENCY_URL_MISMATCH: {
    ta: 'அறிவிப்பு URL மற்றும் விண்ணப்ப URL வெவ்வேறு அமைப்புகளைச் சேர்ந்தவை (Notice URL and Apply URL belong to different agencies)',
    en: 'Notice URL and Apply URL belong to different agencies (வெவ்வேறு அமைப்புகளின் இணைப்புகள்)'
  },
  CROSS_AGENCY_DOC_URL_MISMATCH: {
    ta: 'PDF ஆவண URL மற்றும் அறிவிப்பு URL வெவ்வேறு அமைப்புகளைச் சேர்ந்தவை (Official PDF URL and Details URL belong to different agencies)',
    en: 'Official PDF URL and Details URL belong to different agencies (வெவ்வேறு அமைப்புகளின் ஆவண இணைப்புகள்)'
  },
  THIRD_PARTY_SOURCE: {
    ta: 'மூன்றாம் தரப்பு ஆதாரம் சரிபார்க்கப்பட்டதாக ஏற்கப்படாது (Third-party sources cannot be verified)',
    en: 'Third-party sources cannot be marked verified (மூன்றாம் தரப்பு ஆதாரம் ஏற்கப்படாது)'
  },
  QUARANTINED_RECORD: {
    ta: 'இந்தப் பதிவு Quarantine நிலையில் உள்ளது — Quarantine Remediation வழியாக மட்டும் சரிசெய்யவும் (Record is quarantined; use Quarantine Remediation workflow)',
    en: 'Record is quarantined — use Quarantine Remediation workflow (Quarantine Remediation வழியாக சரிசெய்யவும்)'
  },
  REJECTED_RECORD: {
    ta: 'நிராகரிக்கப்பட்ட பதிவை மாற்ற முடியாது (Rejected records cannot be modified here)',
    en: 'Rejected records cannot be modified here (நிராகரிக்கப்பட்ட பதிவை மாற்ற முடியாது)'
  },
  MALFORMED_DOCUMENT: {
    ta: 'அதிகாரப்பூர்வ ஆவணம் பழுதடைந்துள்ளது (Official document is malformed)',
    en: 'Official document is malformed (ஆவணம் பழுதடைந்துள்ளது)'
  },
  SOURCE_KEY_CHANGE_FORBIDDEN: {
    ta: 'Quarantine சரிசெய்தலின் போது ஏற்கெனவே உள்ள sourceKey-ஐ மாற்ற முடியாது (Existing sourceKey cannot be changed during quarantine remediation)',
    en: 'Existing sourceKey cannot be changed during quarantine remediation (sourceKey மாற்ற அனுமதியில்லை)'
  },
  EVIDENCE_UPDATE_REJECTED: {
    ta: 'வெளியிடப்பட்ட சரிபார்க்கப்பட்ட பதிவை முழுமையற்ற ஆதாரத்தால் தரம் தாழ்த்த முடியாது (Update rejected to protect existing verified published record)',
    en: 'Update rejected to prevent demoting an existing verified published record (சரிபார்க்கப்பட்ட பதிவு பாதுகாக்கப்பட்டது)'
  },
  ADMIN_CONFIRMATION_REQUIRED: {
    ta: 'Pending Review-க்கு நகர்த்த Admin உறுதிப்படுத்தல் தேர்வு தேவை (Explicit Admin confirmation checkbox is required)',
    en: 'Explicit Admin confirmation checkbox is required (Admin உறுதிப்படுத்தல் தேவை)'
  },
  APPROVAL_REQUIRED_FOR_PUBLICATION: {
    ta: 'Pending Review பதிவை Approve பொத்தான் மூலம் மட்டுமே வெளியிட முடியும் (Use explicit Approve button to publish pending_review records)',
    en: 'Use the explicit Approve button to publish pending_review records (Approve மூலம் மட்டுமே வெளியிட முடியும்)'
  },
  UNREGISTERED_SOURCE_POLICY: {
    ta: 'பதிவு செய்யப்படாத sourceKey அனுமதிக்கப்படாது (Unregistered sourceKey is not permitted)',
    en: 'Unregistered sourceKey is not permitted (பதிவு செய்யப்படாத sourceKey அனுமதிக்கப்படாது)'
  },
  UNREGISTERED_SOURCE_KEY: {
    ta: 'பதிவு செய்யப்படாத sourceKey அனுமதிக்கப்படாது (Unregistered sourceKey is not permitted)',
    en: 'Unregistered sourceKey is not permitted (பதிவு செய்யப்படாத sourceKey அனுமதிக்கப்படாது)'
  },
  'DETAILS_LINK:UNTRUSTED_NOTICE_DOMAIN': {
    ta: 'அறிவிப்பு URL இந்த sourceKey-க்கு அங்கீகரிக்கப்பட்ட அரசு தளத்துடன் பொருந்தவில்லை (Notice URL host does not match registered sourceKey allowlist)',
    en: 'Notice URL host does not match registered sourceKey allowlist (sourceKey தளத்துடன் பொருந்தவில்லை)'
  },
  'APPLY_LINK:UNTRUSTED_APPLY_DOMAIN': {
    ta: 'விண்ணப்ப URL இந்த sourceKey-க்கு அங்கீகரிக்கப்பட்ட அரசு தளத்துடன் பொருந்தவில்லை (Apply URL host does not match registered sourceKey allowlist)',
    en: 'Apply URL host does not match registered sourceKey allowlist (sourceKey தளத்துடன் பொருந்தவில்லை)'
  },
  'DETAILS_LINK:UNREGISTERED_SOURCE_POLICY': {
    ta: 'பதிவு செய்யப்படாத sourceKey-க்கு அறிவிப்பு URL ஏற்கப்படாது (Unregistered sourceKey policy rejected)',
    en: 'Unregistered sourceKey policy rejected (பதிவு செய்யப்படாத sourceKey)'
  },
  'APPLY_LINK:UNREGISTERED_SOURCE_POLICY': {
    ta: 'பதிவு செய்யப்படாத sourceKey-க்கு விண்ணப்ப URL ஏற்கப்படாது (Unregistered sourceKey policy rejected)',
    en: 'Unregistered sourceKey policy rejected (பதிவு செய்யப்படாத sourceKey)'
  },
  'DETAILS_LINK:INTERNAL_HOST_FORBIDDEN': {
    ta: 'உள்நெட்வொர்க் / localhost / .internal URL-கள் தடைசெய்யப்பட்டுள்ளன (Internal/localhost hosts are forbidden)',
    en: 'Internal/localhost hosts are forbidden (localhost / .internal தடுக்கப்பட்டது)'
  },
  'APPLY_LINK:INTERNAL_HOST_FORBIDDEN': {
    ta: 'உள்நெட்வொர்க் / localhost / .internal URL-கள் தடைசெய்யப்பட்டுள்ளன (Internal/localhost hosts are forbidden)',
    en: 'Internal/localhost hosts are forbidden (localhost / .internal தடுக்கப்பட்டது)'
  },
  MALFORMED_JSON_RESPONSE: {
    ta: 'சர்வர் தவறான (Malformed JSON) பதிலை அனுப்பியுள்ளது — மீண்டும் முயற்சிக்கவும் (Server returned malformed/non-JSON response)',
    en: 'Server returned malformed or non-JSON response — please retry (தவறான சர்வர் பதில்)'
  },
  DATABASE_UNAVAILABLE: {
    ta: 'தரவுத்தள இணைப்பு தற்காலிகமாக இல்லை — மீண்டும் முயற்சிக்கவும் (Database temporarily unavailable)',
    en: 'Database is temporarily unavailable — please retry (தரவுத்தள இணைப்பு இல்லை)'
  },
  DATABASE_READ_FAILED: {
    ta: 'தரவுத்தளப் படிப்பு தோல்வியடைந்தது — மீண்டும் முயற்சிக்கவும் (Database read failed)',
    en: 'Database read failed — please retry (தரவுத்தளப் படிப்பு தோல்வி)'
  }
});

export function formatVerificationReason(rawCode, lang = 'ta') {
  const safeCode = String(rawCode || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, 80);
  if (!safeCode) return '';
  const resolvedLang = normalizeLanguage(lang);
  const entry = VERIFICATION_REASON_EXPLANATIONS[safeCode];
  if (entry) {
    return resolvedLang === 'en' ? entry.en : entry.ta;
  }
  // Handle prefixed unknown codes safely without revealing sensitive payload strings
  if (safeCode.startsWith('APPLY_LINK:')) {
    const suffix = safeCode.slice('APPLY_LINK:'.length);
    return resolvedLang === 'en'
      ? `Direct Apply URL validation issue (${suffix}) / விண்ணப்ப URL சிக்கல்`
      : `நேரடி விண்ணப்ப URL சிக்கல் (${suffix}) / Apply URL validation issue`;
  }
  if (safeCode.startsWith('DETAILS_LINK:')) {
    const suffix = safeCode.slice('DETAILS_LINK:'.length);
    return resolvedLang === 'en'
      ? `Official Notice URL validation issue (${suffix}) / அறிவிப்பு URL சிக்கல்`
      : `அதிகாரப்பூர்வ அறிவிப்பு URL சிக்கல் (${suffix}) / Notice URL validation issue`;
  }
  if (safeCode.startsWith('OFFICIAL_PDF_URL:')) {
    const suffix = safeCode.slice('OFFICIAL_PDF_URL:'.length);
    return resolvedLang === 'en'
      ? `Official PDF URL domain mismatch (${suffix}) / அதிகாரப்பூர்வ PDF URL சிக்கல்`
      : `அதிகாரப்பூர்வ PDF URL தள முரண்பாடு (${suffix}) / Official PDF URL validation issue`;
  }
  if (safeCode.startsWith('OFFICIAL_NOTIFICATION_URL:')) {
    const suffix = safeCode.slice('OFFICIAL_NOTIFICATION_URL:'.length);
    return resolvedLang === 'en'
      ? `Official Notification Page URL domain mismatch (${suffix}) / அறிவிப்புப் பக்க URL சிக்கல்`
      : `அதிகாரப்பூர்வ அறிவிப்புப் பக்க URL தள முரண்பாடு (${suffix}) / Official Notification URL validation issue`;
  }
  if (safeCode.startsWith('SOURCE_URL:')) {
    const suffix = safeCode.slice('SOURCE_URL:'.length);
    return resolvedLang === 'en'
      ? `Source URL domain mismatch (${suffix}) / மூல URL தள முரண்பாடு`
      : `மூல URL தள முரண்பாடு (${suffix}) / Source URL validation issue`;
  }
  return resolvedLang === 'en'
    ? `Validation issue (${safeCode}) / சரிபார்ப்பு சிக்கல்`
    : `சரிபார்ப்பு சிக்கல் (${safeCode}) / Validation issue`;
}

export function formatVerificationReasonsList(reasons = [], lang = 'ta') {
  if (!Array.isArray(reasons) || reasons.length === 0) return [];
  const seen = new Set();
  const formatted = [];
  for (const r of reasons) {
    if (typeof r !== 'string') continue;
    const key = r.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const msg = formatVerificationReason(key, lang);
    if (msg) formatted.push({ code: key.slice(0, 80), label: msg });
  }
  return formatted;
}

/**
 * H-2: Formats structured mutation failures (HTTP 400 with reasons[], HTTP 401/403
 * expired session, res === null, network error, or thrown Error with err.data)
 * into safe bilingual Tamil + English UI alert messages without leaking sensitive data.
 */
export function formatAdminMutationError(resOrErr, lang = 'ta') {
  const resolvedLang = normalizeLanguage(lang);
  const isEn = resolvedLang === 'en';

  if (resOrErr === null || resOrErr === undefined) {
    return {
      isAuthError: true,
      isNetworkError: false,
      title: isEn
        ? 'Admin session expired or permission denied. Please sign in again (Admin அமர்வு காலாவதியானது / அனுமதி மறுக்கப்பட்டது).'
        : 'Admin அமர்வு காலாவதியானது அல்லது அனுமதி மறுக்கப்பட்டது. மீண்டும் உள்நுழையவும் (Admin session expired or permission denied).',
      reasons: []
    };
  }

  const status = Number(resOrErr.status || resOrErr.data?.status || 0);
  const isAuthError = Boolean(
    resOrErr.authExpired === true ||
    status === 401 ||
    status === 403 ||
    resOrErr.code === 'FORBIDDEN' ||
    resOrErr.code === 'UNAUTHORIZED' ||
    resOrErr.code === 'SESSION_EXPIRED' ||
    resOrErr.code === 'ADMIN_SESSION_EXPIRED' ||
    resOrErr.error === 'FORBIDDEN' ||
    resOrErr.error === 'ADMIN_SESSION_EXPIRED'
  );
  if (isAuthError) {
    return {
      isAuthError: true,
      isNetworkError: false,
      title: isEn
        ? 'Admin session expired or permission denied (HTTP 401/403). Please login again (Admin அமர்வு காலாவதியானது / அனுமதி இல்லை).'
        : 'Admin அமர்வு காலாவதியானது அல்லது அனுமதி மறுக்கப்பட்டது (HTTP 401/403). மீண்டும் உள்நுழையவும் (Admin session expired or permission denied).',
      reasons: []
    };
  }

  const isNetworkError = Boolean(
    resOrErr.networkError === true ||
    resOrErr.timedOut === true ||
    resOrErr.code === 'NETWORK_ERROR' ||
    resOrErr.code === 'TIMEOUT'
  );
  if (isNetworkError) {
    return {
      isAuthError: false,
      isNetworkError: true,
      isMalformedResponse: false,
      title: isEn
        ? 'Network connection error while contacting server. Please retry (சர்வர் இணைப்பு பிழை — மீண்டும் முயற்சிக்கவும்).'
        : 'சர்வர் இணைப்பு பிழை ஏற்பட்டது. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும் (Network connection error).',
      reasons: []
    };
  }

  const isMalformedResponse = Boolean(
    resOrErr.malformedResponse === true ||
    resOrErr.code === 'MALFORMED_JSON_RESPONSE' ||
    resOrErr.code === 'INVALID_TELEMETRY' ||
    resOrErr.code === 'INVALID_RESPONSE'
  );
  if (isMalformedResponse) {
    return {
      isAuthError: false,
      isNetworkError: false,
      isMalformedResponse: true,
      title: isEn
        ? 'Server returned an invalid or non-JSON response. Please retry (சர்வர் தவறான JSON அல்லாத பதிலை அனுப்பியது).'
        : 'சர்வர் தவறான அல்லது JSON அல்லாத பதிலை அனுப்பியது. தயவுசெய்து மீண்டும் முயற்சிக்கவும் (Malformed server response).',
      reasons: []
    };
  }

  const isDbUnavailable = Boolean(
    status === 503 ||
    resOrErr.code === 'DATABASE_UNAVAILABLE' ||
    resOrErr.code === 'DATABASE_READ_FAILED' ||
    resOrErr.error === 'DATABASE_UNAVAILABLE' ||
    resOrErr.error === 'DATABASE_READ_FAILED'
  );
  if (isDbUnavailable) {
    return {
      isAuthError: false,
      isNetworkError: false,
      isMalformedResponse: false,
      isServerUnavailable: true,
      title: isEn
        ? 'Database service is temporarily unavailable (HTTP 503). Please retry (தரவுத்தள சேவை தற்காலிகமாக இல்லை).'
        : 'தரவுத்தள சேவை தற்காலிகமாக கிடைக்கவில்லை (HTTP 503). மீண்டும் முயற்சிக்கவும் (Database temporarily unavailable).',
      reasons: []
    };
  }

  const rawReasons = Array.isArray(resOrErr.reasons)
    ? resOrErr.reasons
    : (Array.isArray(resOrErr.data?.reasons) ? resOrErr.data.reasons : []);
  const formattedReasons = formatVerificationReasonsList(rawReasons, resolvedLang);

  const rawMessage = typeof resOrErr.message === 'string' && resOrErr.message.trim()
    ? resOrErr.message.trim()
    : (typeof resOrErr.data?.message === 'string' && resOrErr.data.message.trim()
      ? resOrErr.data.message.trim()
      : '');
  // Sanitize message to prevent control chars or huge internal stack/secret dumps
  const safeMessage = rawMessage
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);

  const defaultTitle = isEn
    ? 'Validation failed. Please review the issues below (ஆதார சரிபார்ப்பு தோல்வி).'
    : 'ஆதார சரிபார்ப்பு தோல்வியடைந்தது. கீழே உள்ள காரணங்களை சரிசெய்யவும் (Evidence validation failed).';

  return {
    isAuthError: false,
    isNetworkError: false,
    title: safeMessage || defaultTitle,
    reasons: formattedReasons
  };
}

/**
 * H-3 / L-R2: Safely syncs formData.detailsLink when Admin enters a valid specific HTTPS
 * officialPdfUrl or officialNotificationUrl on a record whose detailsLink is empty
 * or a legacy generic homepage/listing URL. Never promotes generic homepages, non-HTTPS,
 * malformed, or third-party URLs.
 */
export function syncLegacyGenericDetailsLink(prevForm = {}, field, newValue) {
  const next = { ...prevForm, [field]: newValue };
  if (field !== 'officialPdfUrl' && field !== 'officialNotificationUrl') {
    return next;
  }
  const trimmedVal = String(newValue || '').trim();
  const currentDetails = String(prevForm?.detailsLink || '').trim();
  const detailsNeedsSync = !currentDetails || isGenericNoticeListingUrl(currentDetails);
  const detailsPolicy = evaluateOfficialNoticeDetailsUrlPolicy(trimmedVal);
  if (detailsNeedsSync && detailsPolicy.valid) {
    next.detailsLink = trimmedVal;
  }
  return next;
}

export const KNOWN_NOTIFICATION_MODAL_CATEGORIES = Object.freeze([
  'banking',
  'upsc',
  'ssc',
  'railway',
  'tnpsc',
  'police_defence',
  'teaching',
  'medical',
  'entrance',
  'psu',
  'other'
]);

const KNOWN_MODAL_CATEGORY_SET = new Set(KNOWN_NOTIFICATION_MODAL_CATEGORIES);

/**
 * L-1: Resolves any raw notification category into a valid modal dropdown option.
 * Preserves all existing categories and maps 'other' or unknown legacy categories to 'other'
 * so editing never silently switches them to 'banking'.
 */
export function resolveModalNotificationCategory(rawCategory, normalizerFn = null) {
  const normalized = typeof normalizerFn === 'function'
    ? String(normalizerFn(rawCategory) || '').trim().toLowerCase()
    : String(rawCategory || '').trim().toLowerCase();
  if (!normalized || normalized === 'all') return 'other';
  if (KNOWN_MODAL_CATEGORY_SET.has(normalized)) return normalized;
  return 'other';
}

/**
 * M-202: Monotonic per-channel request-version tracker to prevent stale API responses
 * from overwriting newer UI state across overlapping refreshes/polls.
 */
export function createRequestVersionTracker() {
  const versions = new Map();
  return {
    next(channel = 'default') {
      const nextVer = (versions.get(channel) || 0) + 1;
      versions.set(channel, nextVer);
      return nextVer;
    },
    current(channel = 'default') {
      return versions.get(channel) || 0;
    },
    isLatest(channel = 'default', version = 0) {
      return version > 0 && versions.get(channel) === version;
    }
  };
}

/**
 * M-202: Synchronous per-item in-flight action lock to block rapid duplicate clicks
 * on Approve / Reject / Delete before React re-renders.
 */
export function createInFlightActionLock() {
  const active = new Map();
  return {
    tryAcquire(id, action = 'action') {
      const key = String(id || '').trim();
      if (!key || active.has(key)) return false;
      active.set(key, action);
      return true;
    },
    release(id) {
      const key = String(id || '').trim();
      if (!key) return;
      active.delete(key);
    },
    isLocked(id) {
      const key = String(id || '').trim();
      return Boolean(key && active.has(key));
    },
    getAction(id) {
      const key = String(id || '').trim();
      return key ? (active.get(key) || null) : null;
    },
    snapshot() {
      return Object.fromEntries(active.entries());
    }
  };
}

/**
 * M-222: Unified request-generation & lifecycle coordinator shared across ALL Admin
 * poll, refresh, Approve, Reject, Delete, Edit/Verify, Manual Sync, and Ingestion
 * refresh paths. Ensures stale in-flight poll/fetch responses NEVER overwrite fresher
 * post-mutation UI state and no async response updates state after component unmount.
 */
export function createAdminSyncSession({
  tracker = createRequestVersionTracker(),
  actionLock = createInFlightActionLock()
} = {}) {
  let disposed = false;
  return {
    tracker,
    actionLock,
    isDisposed() {
      return disposed;
    },
    dispose() {
      disposed = true;
      tracker.next('published');
      tracker.next('queues');
    },
    beginPublishedRequest() {
      return tracker.next('published');
    },
    invalidatePublished() {
      return tracker.next('published');
    },
    canApplyPublished(generation) {
      return !disposed && tracker.isLatest('published', generation);
    },
    beginQueuesRequest() {
      return tracker.next('queues');
    },
    invalidateQueues() {
      return tracker.next('queues');
    },
    canApplyQueues(generation) {
      return !disposed && tracker.isLatest('queues', generation);
    }
  };
}

/**
 * M-2143-4: Maps public UI filter views to the exact backend GET /api/notifications?status=... query.
 * - Default active recruitment feed ('all', 'active_app', 'upcoming_exams', 'postponed') ALWAYS requests 'active_public'
 *   so current open recruitments & upcoming exams are never mixed with RESULT_PUBLISHED or closed/archived notices.
 * - Dedicated Results Published view requests 'results_published'.
 * - Dedicated Results Awaited view requests 'results_awaited'.
 */
export function resolvePublicNotificationsApiStatus(statusFilter = 'all') {
  const norm = String(statusFilter || 'all').trim().toLowerCase();
  if (norm === 'results_published') return 'results_published';
  if (norm === 'results_awaited' || norm === 'results_pending') return 'results_awaited';
  if (norm === 'exam_completed') return 'exam_completed';
  if (norm === 'closed_applications' || norm === 'app_closed') return 'closed_applications';
  if (norm === 'updates') return 'updates';
  return 'active_public';
}

const PUBLIC_DISALLOWED_INGESTION_STATUSES = new Set([
  'pending_review',
  'update_review_pending',
  'merging_corrigendum',
  'merged_corrigendum',
  'quarantined',
  'rejected',
  'archived',
  'draft'
]);

const PUBLIC_DISALLOWED_RECORD_STATUSES = new Set([
  'draft',
  'rejected',
  'quarantined',
  'archived',
  'cancelled'
]);

/**
 * M-2143-4 & M-2147-1: Defense-in-depth public visibility predicate.
 * Pending approval, rejected, quarantined, archived, cancelled (including restored CANCELLED),
 * and unverified records MUST NEVER become public under ANY public status filter.
 * Default active recruitment feed ('all' / 'active_public') MUST ONLY expose active opportunities
 * (open recruitments & upcoming exams) and never mix RESULT_PUBLISHED into the active feed.
 * Dedicated 'updates' view preserves RESULT_PUBLISHED, EXAM_COMPLETED_RESULT_AWAITED, completed exams,
 * admit cards, and answer keys without applying active_public filtering.
 */
export function isNotificationEligibleForPublicView(
  item,
  { statusFilter = 'all', today = getKolkataToday(), lang = 'en' } = {}
) {
  if (!item || typeof item !== 'object') return false;
  if (item.published === false || item.isPublished === false) return false;
  // Missing verification flags are unknown legacy state, not verified evidence.
  if (item.isVerified !== true || item.sourceIntegrityVerified !== true) return false;
  if (item.isQuarantined === true || item.quarantined === true || Boolean(String(item.quarantineReason || '').trim())) return false;
  if (item.isArchived === true) return false;
  if (item.isCancelled === true || item.examCancelled === true) return false;

  const rawLifecycleUpper = String(item.lifecycleStatus || '').trim().toUpperCase();
  if (
    rawLifecycleUpper === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED ||
    rawLifecycleUpper === RECRUITMENT_AUDIT_STATUS.ARCHIVED
  ) {
    return false;
  }

  const ingStatus = String(item.ingestionStatus || '').trim().toLowerCase();
  if (ingStatus && PUBLIC_DISALLOWED_INGESTION_STATUSES.has(ingStatus)) return false;

  const recStatus = String(item.status || '').trim().toLowerCase();
  if (recStatus && PUBLIC_DISALLOWED_RECORD_STATUSES.has(recStatus)) return false;

  const enr = (typeof item.isActivePublicOpportunity === 'boolean' && item.resultStatus && item.appStatus)
    ? item
    : enrichNotificationWithDateStatus(item, today, { lang });
  if (!enr) return false;
  if (
    enr.isArchived === true ||
    enr.isCancelled === true ||
    enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED
  ) {
    return false;
  }

  const normFilter = String(statusFilter || 'all').trim().toLowerCase();
  if (normFilter === 'archived' || normFilter === 'cancelled') return false;
  if (normFilter === 'all' || normFilter === 'active_public') {
    return enr.isActivePublicOpportunity === true && enr.resultStatus?.isPublished !== true;
  }
  if (normFilter === 'results_published') {
    return enr.resultStatus?.isPublished === true;
  }
  if (normFilter === 'results_awaited' || normFilter === 'results_pending') {
    return enr.resultPending === true || enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED;
  }
  if (normFilter === 'updates') {
    const updateText = `${enr.service || ''} ${enr.importantDetails || ''}`.toLowerCase();
    return Boolean(
      enr.resultStatus?.isPublished ||
      enr.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED ||
      enr.examStatus?.isCompleted ||
      enr.admitCardDate ||
      enr.admitCardUrl ||
      enr.answerKeyDate ||
      enr.answerKeyUrl ||
      updateText.includes('result') ||
      updateText.includes('admit') ||
      updateText.includes('hall ticket') ||
      updateText.includes('answer key')
    );
  }
  return true;
}

/**
 * M-2143-4: Applies a public notifications API response under the unified 'published' generation
 * channel. Handles empty arrays and API errors safely without ever falling back to unverified seeds.
 */
export function applyPublicNotificationsPollResponse({
  session,
  res,
  statusFilter = 'all',
  lang = 'ta',
  today = getKolkataToday(),
  setNotifications,
  setNotificationsFetchError,
  setIsLoadingNotifications
}) {
  if (!session || !session.canApplyPublished(res?._generation)) {
    return { applied: false };
  }
  if (res?.ok && Array.isArray(res.notifications)) {
    const deduped = deduplicateNotificationsById(res.notifications);
    const safePublic = deduped.filter((item) =>
      isNotificationEligibleForPublicView(item, { statusFilter, today, lang })
    );
    setNotifications(safePublic);
    if (typeof setNotificationsFetchError === 'function') {
      setNotificationsFetchError(null);
    }
  } else {
    setNotifications([]);
    if (typeof setNotificationsFetchError === 'function') {
      const formatted = formatAdminMutationError(res, lang);
      const fallback = normalizeLanguage(lang) === 'en'
        ? 'Unable to load official notifications right now. Please try again.'
        : 'அதிகாரப்பூர்வ அறிவிப்புகளை இப்போது ஏற்ற முடியவில்லை. மீண்டும் முயற்சிக்கவும்.';
      setNotificationsFetchError(formatted?.title || fallback);
    }
  }
  if (typeof setIsLoadingNotifications === 'function') {
    setIsLoadingNotifications(false);
  }
  return { applied: true, ok: Boolean(res?.ok) };
}

/**
 * M-2143-4: Executes a manual public refresh against the exact public API status ('active_public'
 * for active recruitments, 'results_published' for results view, etc.) with race & error protection.
 */
export async function executePublicNotificationsRefresh({
  session,
  statusFilter = 'all',
  fetchNotificationsResult,
  lang = 'ta',
  today = getKolkataToday(),
  setNotifications,
  setNotificationsFetchError,
  setIsLoadingNotifications,
  setSyncMessage,
  successMessage = '',
  errorMessage = ''
}) {
  if (!session || session.isDisposed()) return { applied: false };
  const apiStatus = resolvePublicNotificationsApiStatus(statusFilter);
  const reqVersion = session.beginPublishedRequest();
  if (typeof setIsLoadingNotifications === 'function') setIsLoadingNotifications(true);
  if (typeof setNotificationsFetchError === 'function') setNotificationsFetchError(null);

  const res = await fetchNotificationsResult(apiStatus);
  const outcome = applyPublicNotificationsPollResponse({
    session,
    res: { ...(res || { ok: false }), _generation: reqVersion },
    statusFilter: apiStatus,
    lang,
    today,
    setNotifications,
    setNotificationsFetchError,
    setIsLoadingNotifications
  });
  if (outcome.applied && typeof setSyncMessage === 'function') {
    if (outcome.ok && successMessage) setSyncMessage(successMessage);
    else if (!outcome.ok && errorMessage) setSyncMessage(errorMessage);
  }
  return { ...outcome, apiStatus, res };
}

/**
 * M-222: Applies a background published poll result ONLY when the session is still mounted
 * and the poll's generation matches the latest published generation. Preserves existing valid
 * notifications on transient/malformed fetch errors (M-201).
 */
export function applyPublishedPollResponse({
  session,
  res,
  lang = 'ta',
  setNotifications,
  setNotificationsFetchError,
  setIsLoadingNotifications
}) {
  if (!session || !session.canApplyPublished(res?._generation)) {
    return { applied: false };
  }
  if (res?.ok) {
    setNotifications(deduplicateNotificationsById(res.notifications));
    setNotificationsFetchError(null);
  } else {
    const formatted = formatAdminMutationError(res, lang);
    setNotificationsFetchError(formatted.title);
  }
  if (typeof setIsLoadingNotifications === 'function') {
    setIsLoadingNotifications(false);
  }
  return { applied: true, ok: Boolean(res?.ok) };
}

/**
 * M-222: Executes an explicit Admin published notifications refresh under the unified
 * 'published' generation channel. Discards stale responses and never updates state after unmount.
 */
export async function executeAdminPublishedRefresh({
  session,
  fetchNotificationsResult,
  lang = 'ta',
  setNotifications,
  setNotificationsFetchError,
  setIsLoadingNotifications,
  setAdminActionError
}) {
  if (!session || session.isDisposed()) return { applied: false };
  const reqVersion = session.beginPublishedRequest();
  if (typeof setIsLoadingNotifications === 'function') setIsLoadingNotifications(true);
  if (typeof setNotificationsFetchError === 'function') setNotificationsFetchError(null);
  if (typeof setAdminActionError === 'function') setAdminActionError('');

  const res = await fetchNotificationsResult();
  if (!session.canApplyPublished(reqVersion)) {
    return { applied: false };
  }
  if (res?.ok) {
    setNotifications(deduplicateNotificationsById(res.notifications));
    setNotificationsFetchError(null);
  } else {
    const formatted = formatAdminMutationError(res, lang);
    setNotificationsFetchError(formatted.title);
  }
  if (typeof setIsLoadingNotifications === 'function') {
    setIsLoadingNotifications(false);
  }
  return { applied: true, ok: Boolean(res?.ok), res };
}

/**
 * M-222: Commits secondary Admin queues (pending, quarantined, rejected, telemetry) ONLY when
 * still mounted and matching the latest 'queues' generation; preserves existing valid arrays on error (M-201).
 */
export function commitAdminQueuesResult({
  session,
  reqVersion,
  pendingRes,
  quarantinedRes,
  rejectedRes,
  telemetryRes,
  lang = 'ta',
  setPendingNotifications,
  setQuarantinedNotifications,
  setRejectedNotifications,
  setIngestionTelemetry,
  setQueueStates
}) {
  if (!session || !session.canApplyQueues(reqVersion)) {
    return { applied: false };
  }
  const toQueueState = (res) => {
    if (res?.ok) {
      return { status: 'ready', authExpired: false, error: '' };
    }
    const formatted = formatAdminMutationError(res, lang);
    return {
      status: formatted.isAuthError || res?.authExpired ? 'auth_error' : 'error',
      authExpired: Boolean(formatted.isAuthError || res?.authExpired),
      error: formatted.title
    };
  };
  if (pendingRes?.ok) {
    setPendingNotifications(deduplicateNotificationsById(pendingRes.notifications));
  }
  if (quarantinedRes?.ok) {
    setQuarantinedNotifications(deduplicateNotificationsById(quarantinedRes.notifications));
  }
  if (rejectedRes?.ok) {
    setRejectedNotifications(deduplicateNotificationsById(rejectedRes.notifications));
  }
  if (telemetryRes?.ok && telemetryRes.telemetry) {
    setIngestionTelemetry(telemetryRes.telemetry);
  }
  setQueueStates({
    pending: toQueueState(pendingRes),
    quarantined: toQueueState(quarantinedRes),
    rejected: toQueueState(rejectedRes),
    telemetry: toQueueState(telemetryRes)
  });
  return { applied: true, pendingRes, quarantinedRes, rejectedRes, telemetryRes };
}

/**
 * M-222: Commits a confirmed Approve mutation: immediately invalidates both 'published' and 'queues'
 * generations so any earlier in-flight poll is discarded, removes the item from pending/quarantined,
 * refreshes published notifications under the new generation, and triggers a guarded queues reload.
 */
export async function commitApprovedNotification({
  session,
  id,
  fetchNotificationsResult,
  reloadQueues,
  setPendingNotifications,
  setQuarantinedNotifications,
  setNotifications,
  setNotificationsFetchError,
  setSyncMessage,
  successMessage
}) {
  if (!session || session.isDisposed()) return { applied: false };
  session.invalidateQueues();
  const pubVersion = session.beginPublishedRequest();
  setPendingNotifications((prev) => prev.filter((p) => p.id !== id));
  setQuarantinedNotifications((prev) => prev.filter((q) => q.id !== id));
  const freshRes = await fetchNotificationsResult();
  if (freshRes?.ok && session.canApplyPublished(pubVersion)) {
    setNotifications(deduplicateNotificationsById(freshRes.notifications));
    setNotificationsFetchError(null);
  }
  if (session.isDisposed()) return { applied: false };
  if (typeof reloadQueues === 'function') reloadQueues();
  if (typeof setSyncMessage === 'function' && successMessage) {
    setSyncMessage(successMessage);
  }
  return { applied: true, pubVersion, freshRes };
}

/**
 * M-222: Commits a confirmed Reject mutation under the unified 'queues' generation guard.
 */
export function commitRejectedNotification({
  session,
  id,
  reloadQueues,
  setPendingNotifications,
  setQuarantinedNotifications,
  setSyncMessage,
  infoMessage
}) {
  if (!session || session.isDisposed()) return { applied: false };
  session.invalidateQueues();
  setPendingNotifications((prev) => prev.filter((p) => p.id !== id));
  setQuarantinedNotifications((prev) => prev.filter((q) => q.id !== id));
  if (typeof reloadQueues === 'function') reloadQueues();
  if (typeof setSyncMessage === 'function' && infoMessage) {
    setSyncMessage(infoMessage);
  }
  return { applied: true };
}

/**
 * M-222: Commits a confirmed Delete mutation: immediately invalidates both 'published' and 'queues'
 * generations so an earlier in-flight poll can NEVER re-insert the deleted notification.
 */
export function commitDeletedNotification({
  session,
  id,
  reloadQueues,
  setNotifications
}) {
  if (!session || session.isDisposed()) return { applied: false };
  session.invalidatePublished();
  session.invalidateQueues();
  setNotifications((prev) => prev.filter((n) => n.id !== id));
  if (typeof reloadQueues === 'function') reloadQueues();
  return { applied: true };
}

/**
 * M-222: Commits a confirmed Edit/Create notification save: invalidates 'published' (for published records)
 * and 'queues' generations so an earlier in-flight poll can NEVER overwrite fresh edited data.
 */
export function commitSavedNotification({
  session,
  savedDoc,
  reloadQueues,
  setNotifications,
  setShowPendingQueue
}) {
  if (!session || session.isDisposed() || !savedDoc) return { applied: false };
  if (savedDoc.ingestionStatus === 'pending_review') {
    session.invalidateQueues();
    if (typeof reloadQueues === 'function') reloadQueues();
    if (typeof setShowPendingQueue === 'function') setShowPendingQueue(true);
    return { applied: true, target: 'pending_review' };
  }
  session.invalidatePublished();
  session.invalidateQueues();
  setNotifications((prev) => {
    const exists = prev.some((n) => n.id === savedDoc.id);
    const updated = exists
      ? prev.map((n) => (n.id === savedDoc.id ? savedDoc : n))
      : [savedDoc, ...prev];
    return deduplicateNotificationsById(updated);
  });
  if (typeof reloadQueues === 'function') reloadQueues();
  return { applied: true, target: 'published' };
}

/**
 * M-222: Commits a confirmed Quarantine Remediation under the unified 'queues' generation guard.
 */
export function commitRemediatedQuarantine({
  session,
  id,
  reloadQueues,
  setQuarantinedNotifications,
  setShowPendingQueue
}) {
  if (!session || session.isDisposed()) return { applied: false };
  session.invalidateQueues();
  setQuarantinedNotifications((prev) => prev.filter((q) => q.id !== id));
  if (typeof reloadQueues === 'function') reloadQueues();
  if (typeof setShowPendingQueue === 'function') setShowPendingQueue(true);
  return { applied: true };
}

/**
 * M-222: Executes Admin Manual Sync under the unified 'published' generation guard so neither
 * an earlier in-flight poll nor a superseded manual sync can overwrite fresher published state.
 */
export async function executeAdminManualSync({
  session,
  syncBankingNotifications,
  fetchNotificationsResult,
  reloadQueues,
  lang = 'ta',
  formatSyncSuccess,
  setSyncMessage,
  setNotifications,
  setNotificationsFetchError
}) {
  if (!session || session.isDisposed()) return { applied: false };
  const res = await syncBankingNotifications();
  if (session.isDisposed()) return { applied: false };
  if (res?.success && typeof setSyncMessage === 'function' && typeof formatSyncSuccess === 'function') {
    setSyncMessage(formatSyncSuccess(res.count));
  }
  const syncVersion = session.beginPublishedRequest();
  const freshRes = await fetchNotificationsResult();
  if (!session.canApplyPublished(syncVersion)) {
    return { applied: false };
  }
  if (freshRes?.ok) {
    setNotifications(deduplicateNotificationsById(freshRes.notifications));
    setNotificationsFetchError(null);
  } else {
    const formatted = formatAdminMutationError(freshRes, lang);
    setNotificationsFetchError(formatted.title);
  }
  if (typeof reloadQueues === 'function') reloadQueues();
  return { applied: true, ok: Boolean(freshRes?.ok), syncVersion, freshRes };
}

/**
 * M-222: Executes Admin Automated Ingestion run and refreshes queues via the single guarded
 * 'queues' generation channel (eliminates unguarded secondary pending fetch overwrite).
 */
export async function executeAdminIngestionRun({
  session,
  triggerIngestionJob,
  reloadQueues,
  lang = 'ta',
  setIngestionReport,
  setSyncMessage,
  setShowPendingQueue,
  setAdminActionError
}) {
  if (!session || session.isDisposed()) return { applied: false };
  const res = await triggerIngestionJob();
  if (session.isDisposed()) return { applied: false };
  if (res?.success) {
    if (typeof setIngestionReport === 'function') setIngestionReport(res.summary);
    if (typeof setSyncMessage === 'function') {
      setSyncMessage(
        lang === 'en'
          ? `✅ Automated scan completed! New: ${res.summary?.newRecordsInserted || 0}, Duplicates skipped: ${res.summary?.duplicatesSkipped || 0}`
          : `✅ தானியங்கி ஸ்கேன் நிறைவடைந்தது! புதியவை: ${res.summary?.newRecordsInserted || 0}, நகல்கள்: ${res.summary?.duplicatesSkipped || 0}`
      );
    }
    const queueResult = typeof reloadQueues === 'function' ? await reloadQueues() : null;
    if (
      !session.isDisposed() &&
      queueResult?.applied &&
      queueResult.pendingRes?.ok &&
      Array.isArray(queueResult.pendingRes.notifications) &&
      queueResult.pendingRes.notifications.length > 0 &&
      typeof setShowPendingQueue === 'function'
    ) {
      setShowPendingQueue(true);
    }
    return { applied: true, ok: true, queueResult };
  }
  const formatted = formatAdminMutationError(res, lang);
  if (typeof setAdminActionError === 'function') setAdminActionError(formatted.title);
  if (typeof setSyncMessage === 'function') {
    setSyncMessage(
      lang === 'en'
        ? '⚠️ Error running automated scan.'
        : '⚠️ தானியங்கி ஸ்கேன் செய்வதில் பிழை ஏற்பட்டது.'
    );
  }
  return { applied: true, ok: false };
}

/**
 * L-203: Resolves notificationDate for Admin modal save without EVER fabricating
 * runtime current date (today.displayDate / new Date()) when dates are missing.
 * Preserves existing notificationDate during metadata-only edits and updates only
 * when Admin explicitly supplies a date.
 */
export function resolveNotificationDateForSave({ modalMode = 'create', formData = {}, editingNotification = null } = {}) {
  const explicitNotifDate = typeof formData?.notificationDate === 'string' ? formData.notificationDate.trim() : '';
  const explicitOpeningDate = typeof formData?.openingDate === 'string' ? formData.openingDate.trim() : '';
  const existingNotifDate = typeof editingNotification?.notificationDate === 'string'
    ? editingNotification.notificationDate.trim()
    : '';

  if (modalMode === 'edit' || modalMode === 'remediate') {
    if (explicitNotifDate) return explicitNotifDate;
    if (existingNotifDate) return existingNotifDate;
    return explicitOpeningDate;
  }

  return explicitNotifDate || explicitOpeningDate;
}

/**
 * M-R1: Single source of truth for classifying published notification records into
 * mutually exclusive buckets (zero double-counting) with explicit legacy diagnostics
 * so verified + reviewNeeded + closed + excludedLegacyCount === totalPublished always holds.
 * Used by BOTH backend GET /api/notifications/ingestion-status AND frontend Admin dashboard.
 */
export function classifyPublishedBreakdown(publishedList = [], today = getKolkataToday(), lang = 'ta') {
  const dedupedPublished = deduplicateNotificationsById(Array.isArray(publishedList) ? publishedList : []);
  const enrichedPublished = dedupedPublished.map((item) => enrichNotificationWithDateStatus(item, today, { lang }));

  let verified = 0;
  let reviewNeeded = 0;
  let closed = 0;
  let legacyRejectedInPublished = 0;
  let legacyQuarantinedInPublished = 0;

  for (const item of enrichedPublished) {
    const st = item.adminVerificationStatus;
    if (st?.isVerifiedPublished) {
      verified += 1;
    } else if (st?.isClosed) {
      closed += 1;
    } else if (st?.needsPublishedReview) {
      reviewNeeded += 1;
    } else if (st?.isRejected) {
      legacyRejectedInPublished += 1;
    } else if (st?.isQuarantined) {
      legacyQuarantinedInPublished += 1;
    } else {
      reviewNeeded += 1;
    }
  }

  const actionablePublishedCount = verified + reviewNeeded + closed;
  const excludedLegacyCount = legacyRejectedInPublished + legacyQuarantinedInPublished;

  return {
    enrichedPublished,
    totalPublished: enrichedPublished.length,
    verified,
    reviewNeeded,
    closed,
    diagnostics: {
      actionablePublishedCount,
      excludedLegacyCount,
      legacyRejectedInPublished,
      legacyQuarantinedInPublished
    }
  };
}

function resolveSecondaryQueueCount(list, queueState, fallbackLoading) {
  const status = queueState?.status;
  if (status === 'loading') return null;
  if (status === 'error' || status === 'auth_error') return null;
  if (!queueState && fallbackLoading) return null;
  // M-R1: Live deduplicated queue list is the single source of truth (never Math.max with stale telemetry)
  return deduplicateNotificationsById(Array.isArray(list) ? list : []).length;
}

/**
 * H-1 / M-R1: Computes Admin dashboard counts & view state strictly from real backend data
 * (never using INITIAL_NOTIFICATIONS as Admin fallback, deduplicating by stable ID,
 * removing sticky Math.max against stale telemetry, and cleanly separating
 * loading / auth_error / fetch error / genuine empty DB states per queue).
 */
export function computeAdminDashboardCounts({
  isAdmin = false,
  isLoading = false,
  fetchError = null,
  publishedList = [],
  pendingList = [],
  quarantinedList = [],
  rejectedList = [],
  queueStates = null,
  ingestionTelemetry = null,
  today = getKolkataToday(),
  lang = 'ta'
} = {}) {
  const breakdown = classifyPublishedBreakdown(publishedList, today, lang);
  const enrichedPublished = breakdown.enrichedPublished;

  const telemetryCounts = ingestionTelemetry?.counts && typeof ingestionTelemetry.counts === 'object'
    ? ingestionTelemetry.counts
    : null;

  const isUnavailable = Boolean(isAdmin && (isLoading || fetchError));
  const pendingCount = resolveSecondaryQueueCount(pendingList, queueStates?.pending, isLoading);
  const quarantineCount = resolveSecondaryQueueCount(quarantinedList, queueStates?.quarantined, isLoading);
  const rejectedCount = resolveSecondaryQueueCount(rejectedList, queueStates?.rejected, isLoading);

  const hasQueueAuthError = Boolean(
    queueStates &&
    Object.values(queueStates).some((qs) => qs?.status === 'auth_error' || qs?.authExpired === true)
  );
  const hasQueueFetchError = Boolean(
    queueStates &&
    Object.values(queueStates).some((qs) => qs?.status === 'error')
  );

  return {
    state: isLoading ? 'loading' : (fetchError ? 'error' : (enrichedPublished.length === 0 ? 'empty' : 'ready')),
    enrichedPublished,
    counts: {
      published: isUnavailable ? null : breakdown.totalPublished,
      verified: isUnavailable ? null : breakdown.verified,
      reviewNeeded: isUnavailable ? null : breakdown.reviewNeeded,
      closed: isUnavailable ? null : breakdown.closed,
      pending: pendingCount,
      quarantine: quarantineCount,
      rejected: rejectedCount
    },
    publishedDiagnostics: isUnavailable ? null : breakdown.diagnostics,
    hasQueueAuthError,
    hasQueueFetchError,
    backendPublishedTotal: typeof telemetryCounts?.published === 'number' ? telemetryCounts.published : null
  };
}

/**
 * Formats any date input (single date or range) into customer-facing DD-MM-YYYY format.
 * Preserves date ranges (e.g. "10/11/2026 to 25/11/2026" -> "10-11-2026 to 25-11-2026")
 * and descriptive text (e.g. "November / December 2026").
 *
 * @param {string|Date} dateInput
 * @param {string} [fallback='📅 தேதி அறிவிக்கப்படவில்லை']
 * @returns {string}
 */
export function formatDisplayDate(dateInput, fallbackOrOptions) {
  const isOptsObj = fallbackOrOptions && typeof fallbackOrOptions === 'object';
  const lang = normalizeLanguage(isOptsObj ? fallbackOrOptions.lang : 'ta');
  const defaultFallback = lang === 'en' ? '📅 Date Not Announced' : '📅 தேதி அறிவிக்கப்படவில்லை';
  const fallback = isOptsObj
    ? (fallbackOrOptions.fallback || defaultFallback)
    : (fallbackOrOptions || defaultFallback);

  if (!dateInput) return fallback;

  if (dateInput instanceof Date || typeof dateInput === 'number') {
    const parsed = parseDateToComponents(dateInput);
    return parsed ? parsed.displayDate : fallback;
  }

  const str = String(dateInput).trim();
  const lower = str.toLowerCase();
  if (
    !str ||
    lower === 'announced soon' ||
    lower === 'soon' ||
    lower === 'to be announced' ||
    lower === 'tba' ||
    lower === 'tbd' ||
    lower === 'not_announced' ||
    lower === 'not announced' ||
    lower === 'date not announced' ||
    lower === 'to be notified' ||
    lower === 'notified soon' ||
    lower.includes('அறிவிக்கப்படவில்லை')
  ) {
    return fallback;
  }

  const allDates = parseAllDatesDetailed(str);
  if (allDates.hasInvalidCalendarDate || allDates.kind === 'invalid_calendar') {
    return `⚠️ ${str} (Invalid Date)`;
  }

  if (allDates.validDates.length === 1 && allDates.validDates[0].originalText === str) {
    return allDates.validDates[0].displayDate;
  }

  // Preserve shared-month human schedule strings cleanly without partial tail replacement
  if (allDates.hasSharedMonthGroup) {
    return str;
  }

  if (allDates.validDates.length >= 1) {
    const monthKeys = Object.keys(MONTH_NAME_MAP).join('|');
    const tokenPattern = new RegExp(
      `(?<![\\d/.-])(\\d{4}[-/]\\d{1,2}[-/]\\d{1,2})(?![\\d/.-])|(?<![\\d/.-])(\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{4})(?![\\d/.-])|(\\d{1,2}\\s+(?:${monthKeys}),?\\s+\\d{4})|((?:${monthKeys})\\s+\\d{1,2},?\\s+\\d{4})`,
      'gi'
    );
    return str.replace(tokenPattern, (tok) => {
      const comp = parseDateToComponents(tok);
      return comp ? comp.displayDate : tok;
    });
  }

  return str;
}

/**
 * Resolves verified extended closing date if present while preserving original deadline.
 */
function resolveEffectiveClosingDate(endDateInput, options = {}) {
  const origDetail = parseDateDetailed(endDateInput);
  const origComp = origDetail.valid ? origDetail.components : null;

  const extInput = options.extendedClosingDate || options.extendedLastDate || options.revisedClosingDate || '';
  if (!extInput || String(extInput).trim() === '') {
    return {
      origDetail,
      origComp,
      effectiveDetail: origDetail,
      effectiveComp: origComp,
      hasExtendedDeadline: false,
      hasUnverifiedExtension: false,
      extendedClosingDate: ''
    };
  }

  const extDetail = parseDateDetailed(extInput);
  const extComp = extDetail.valid ? extDetail.components : null;
  const extensionVerified = (
    options.isExtensionVerified !== false &&
    options.extensionVerified !== false &&
    options.corrigendumVerified !== false
  );

  if (!extComp) {
    return {
      origDetail,
      origComp,
      effectiveDetail: extensionVerified ? extDetail : origDetail,
      effectiveComp: extensionVerified ? null : origComp,
      hasExtendedDeadline: false,
      hasUnverifiedExtension: !extensionVerified,
      hasInvalidExtension: extensionVerified && extDetail.kind === 'invalid_calendar',
      extendedClosingDate: String(extInput).trim()
    };
  }

  if (!extensionVerified) {
    return {
      origDetail,
      origComp,
      effectiveDetail: origDetail,
      effectiveComp: origComp,
      hasExtendedDeadline: false,
      hasUnverifiedExtension: true,
      extendedClosingDate: extComp.displayDate
    };
  }

  // Verified extension applies only if it does not silently shorten an existing deadline
  if (origComp && extComp.epochDays < origComp.epochDays) {
    return {
      origDetail,
      origComp,
      effectiveDetail: origDetail,
      effectiveComp: origComp,
      hasExtendedDeadline: false,
      hasUnverifiedExtension: true,
      extendedClosingDate: extComp.displayDate
    };
  }

  return {
    origDetail,
    origComp,
    effectiveDetail: extDetail,
    effectiveComp: extComp,
    hasExtendedDeadline: Boolean(!origComp || extComp.epochDays > origComp.epochDays),
    hasUnverifiedExtension: false,
    extendedClosingDate: extComp.displayDate
  };
}

/**
 * Calculates dynamic Application Status and countdown based on start date, end date,
 * and optional verified deadline extension.
 *
 * Normalized status (`status`):
 * - NOT_STARTED: today < start
 * - OPEN: today >= start && today <= effectiveEnd
 * - CLOSED: today > effectiveEnd
 * - NOT_ANNOUNCED: missing dates / missing closing deadline
 * - INVALID_DATE: invalid calendar or impossible date range
 *
 * Preserves legacy `code` values (`BEFORE_START`, `OPEN`, `APPLICATION_EXPIRED`, `NOT_ANNOUNCED`)
 * for backward compatibility.
 *
 * @param {string|Date} startDateInput
 * @param {string|Date} endDateInput
 * @param {Object} [todayObj=getKolkataToday()]
 * @param {Object} [options={}]
 * @returns {Object}
 */
function resolveTodayObject(todayOrDate) {
  if (todayOrDate && typeof todayOrDate === 'object' && typeof todayOrDate.epochDays === 'number') {
    return todayOrDate;
  }
  return getKolkataToday(todayOrDate);
}

export function calculateApplicationStatus(startDateInput, endDateInput, rawTodayObj = getKolkataToday(), options = {}) {
  const todayObj = resolveTodayObject(rawTodayObj);
  const lang = normalizeLanguage(options.lang);
  const isEn = lang === 'en';

  const startDetail = parseDateDetailed(startDateInput);
  const start = startDetail.valid ? startDetail.components : null;
  const resolvedEnd = resolveEffectiveClosingDate(endDateInput, options);
  const endDetail = resolvedEnd.effectiveDetail;
  const end = resolvedEnd.effectiveComp;

  // 0. Guard strictly invalid calendar dates
  if (
    startDetail.kind === 'invalid_calendar' ||
    endDetail.kind === 'invalid_calendar' ||
    resolvedEnd.hasInvalidExtension
  ) {
    return {
      code: 'INVALID_DATE',
      status: 'INVALID_DATE',
      label: isEn ? '⚠️ Invalid Date' : '⚠️ தவறான விண்ணப்ப தேதி (Invalid Date)',
      shortLabel: isEn ? 'Invalid Date' : 'தவறான தேதி',
      countdown: isEn ? 'Admin Review Required' : 'தேதி சரிபார்ப்பு தேவை (Admin Review Required)',
      badgeClass: 'status-badge-app-invalid',
      tagColor: '#b91c1c',
      tagBg: '#fef2f2',
      tagBorder: '#fca5a5',
      isOpen: false,
      isExpired: false,
      isUpcoming: false,
      isInvalid: true,
      hasMissingDeadline: false,
      hasExtendedDeadline: false,
      hasUnverifiedExtension: resolvedEnd.hasUnverifiedExtension,
      daysRemaining: null,
      daysToStart: null
    };
  }

  // Both missing
  if (!start && !end) {
    return {
      code: 'NOT_ANNOUNCED',
      status: 'NOT_ANNOUNCED',
      label: isEn ? '📅 Date Not Announced' : '📅 தேதி அறிவிக்கப்படவில்லை',
      shortLabel: isEn ? 'Date Not Announced' : 'தேதி இல்லை',
      countdown: isEn ? 'Details will be announced soon' : 'விவரங்கள் விரைவில் அறிவிக்கப்படும்',
      badgeClass: 'status-badge-app-unannounced',
      tagColor: '#64748b',
      tagBg: '#f1f5f9',
      tagBorder: '#cbd5e1',
      isOpen: false,
      isExpired: false,
      isUpcoming: false,
      isInvalid: false,
      hasMissingDeadline: true,
      hasExtendedDeadline: false,
      hasUnverifiedExtension: resolvedEnd.hasUnverifiedExtension,
      daysRemaining: null,
      daysToStart: null
    };
  }

  // Impossible chronology: Closing < Opening
  if (start && end && end.epochDays < start.epochDays) {
    return {
      code: 'INVALID_DATE_RANGE',
      status: 'INVALID_DATE',
      label: isEn ? '⚠️ Invalid Date (Closing < Opening)' : '⚠️ தேதி முரண்பாடு (Closing < Opening)',
      shortLabel: isEn ? 'Invalid Date' : 'தேதி முரண்பாடு',
      countdown: isEn ? 'Closing date is before opening date' : 'கடைசி தேதி தொடக்க தேதிக்கு முன் உள்ளது',
      badgeClass: 'status-badge-app-invalid',
      tagColor: '#b91c1c',
      tagBg: '#fef2f2',
      tagBorder: '#fca5a5',
      isOpen: false,
      isExpired: false,
      isUpcoming: false,
      isInvalid: true,
      hasInvalidRange: true,
      hasMissingDeadline: false,
      hasExtendedDeadline: false,
      hasUnverifiedExtension: resolvedEnd.hasUnverifiedExtension,
      daysRemaining: 0,
      daysToStart: null
    };
  }

  // 1. Check if application is in the future (today < start)
  if (start && todayObj.epochDays < start.epochDays) {
    const daysToStart = start.epochDays - todayObj.epochDays;
    return {
      code: 'BEFORE_START',
      status: 'NOT_STARTED',
      label: isEn ? '🟡 Application Not Started' : '🟡 விண்ணப்பம் விரைவில் தொடங்கும்',
      shortLabel: isEn ? 'Application Not Started' : 'விரைவில்',
      countdown: isEn
        ? (daysToStart === 1 ? '⏳ Starts Tomorrow' : `⏳ Starts in ${daysToStart} Days`)
        : (daysToStart === 1
          ? '⏳ நாளை விண்ணப்பம் தொடங்குகிறது'
          : `⏳ தொடங்குவதற்கு இன்னும் ${daysToStart} நாட்கள்`),
      badgeClass: 'status-badge-app-upcoming',
      tagColor: '#d97706',
      tagBg: '#fffbeb',
      tagBorder: '#fde68a',
      isOpen: false,
      isExpired: false,
      isUpcoming: true,
      isInvalid: false,
      hasMissingDeadline: !end,
      hasExtendedDeadline: resolvedEnd.hasExtendedDeadline,
      hasUnverifiedExtension: resolvedEnd.hasUnverifiedExtension,
      daysRemaining: null,
      daysToStart
    };
  }

  // 2. Check if application closed (today > effectiveEnd)
  if (end && todayObj.epochDays > end.epochDays) {
    const daysPassed = todayObj.epochDays - end.epochDays;
    return {
      code: 'APPLICATION_EXPIRED',
      status: 'CLOSED',
      label: isEn ? '🔴 Application Closed' : '🔴 விண்ணப்ப காலம் முடிந்தது',
      shortLabel: isEn ? 'Application Closed' : 'விண்ணப்பம் முடிந்தது',
      countdown: isEn ? 'Application Closed' : 'விண்ணப்பிக்க கடைசி தேதி முடிந்தது',
      badgeClass: 'status-badge-app-expired',
      tagColor: '#dc2626',
      tagBg: '#fef2f2',
      tagBorder: '#fecaca',
      isOpen: false,
      isExpired: true,
      isUpcoming: false,
      isInvalid: false,
      hasMissingDeadline: false,
      hasExtendedDeadline: resolvedEnd.hasExtendedDeadline,
      hasUnverifiedExtension: resolvedEnd.hasUnverifiedExtension,
      effectiveClosingDate: end.displayDate,
      originalClosingDate: resolvedEnd.origComp ? resolvedEnd.origComp.displayDate : '',
      daysRemaining: 0,
      daysPassed
    };
  }

  // 3. Application is currently OPEN (today >= start && today <= effectiveEnd)
  if (end) {
    const daysRemaining = end.epochDays - todayObj.epochDays;
    const isLastDay = daysRemaining === 0;
    const countdownText = isEn
      ? (isLastDay
        ? '⚠️ Last Date Today'
        : `⏳ ${daysRemaining} ${daysRemaining === 1 ? 'Day' : 'Days'} Remaining`)
      : (isLastDay
        ? '⚠️ இன்று கடைசி நாள் (Last Day Today)'
        : `⏳ விண்ணப்பிக்க இன்னும் ${daysRemaining} நாட்கள்`);

    return {
      code: 'OPEN',
      status: 'OPEN',
      label: isEn
        ? (resolvedEnd.hasExtendedDeadline
          ? '🟢 Application Open (Extended)'
          : '🟢 Application Open')
        : (resolvedEnd.hasExtendedDeadline
          ? '🟢 விண்ணப்பம் நடைபெறுகிறது (தேதி நீட்டிக்கப்பட்டது)'
          : '🟢 விண்ணப்பம் நடைபெற்று வருகிறது'),
      shortLabel: isEn ? 'Apply Now' : 'தற்போது விண்ணப்பிக்கலாம்',
      countdown: isEn
        ? (resolvedEnd.hasExtendedDeadline
          ? `${countdownText} (Extended: ${end.displayDate})`
          : countdownText)
        : (resolvedEnd.hasExtendedDeadline
          ? `${countdownText} (நீட்டிக்கப்பட்ட தேதி: ${end.displayDate})`
          : countdownText),
      badgeClass: isLastDay ? 'status-badge-app-lastday' : 'status-badge-app-open',
      tagColor: isLastDay ? '#b45309' : '#15803d',
      tagBg: isLastDay ? '#fef3c7' : '#dcfce7',
      tagBorder: isLastDay ? '#fde68a' : '#86efac',
      isOpen: true,
      isExpired: false,
      isUpcoming: false,
      isInvalid: false,
      isLastDay,
      hasMissingDeadline: false,
      hasExtendedDeadline: resolvedEnd.hasExtendedDeadline,
      hasUnverifiedExtension: resolvedEnd.hasUnverifiedExtension,
      effectiveClosingDate: end.displayDate,
      originalClosingDate: resolvedEnd.origComp ? resolvedEnd.origComp.displayDate : '',
      daysRemaining
    };
  }

  // 4. Start date present/reached, but closing deadline is missing -> NEVER assume active Apply CTA
  return {
    code: 'MISSING_DEADLINE',
    status: 'NOT_ANNOUNCED',
    label: isEn ? '📅 Closing Date Not Announced' : '📅 கடைசி தேதி அறிவிக்கப்படவில்லை',
    shortLabel: isEn ? 'Date Not Announced' : 'கடைசி தேதி இல்லை',
    countdown: isEn ? 'Closing date missing (Verify Official Notice)' : 'விண்ணப்ப கடைசி தேதி இல்லை (Verify Official Notice)',
    badgeClass: 'status-badge-app-unannounced',
    tagColor: '#b45309',
    tagBg: '#fffbeb',
    tagBorder: '#fde68a',
    isOpen: false,
    isExpired: false,
    isUpcoming: false,
    isInvalid: false,
    hasMissingDeadline: true,
    hasExtendedDeadline: false,
    hasUnverifiedExtension: resolvedEnd.hasUnverifiedExtension,
    daysRemaining: null
  };
}

/**
 * Calculates dynamic Exam Status and countdown.
 * Handles both single exam dates and multi-day exam ranges (e.g. "10/11/2026 to 25/11/2026").
 *
 * Normalized status (`status`):
 * - UPCOMING: today < examStartDate
 * - TODAY: examStartDate <= today <= examEndDate
 * - COMPLETED: today > examEndDate
 * - NOT_ANNOUNCED: missing or genuine descriptive text
 * - INVALID_DATE: invalid calendar date
 *
 * @param {string|Date} examDateInput
 * @param {Object} [todayObj=getKolkataToday()]
 * @returns {Object}
 */
export function calculateExamStatus(examDateInput, rawTodayObj = getKolkataToday(), options = {}) {
  const result = _calculateExamStatusInner(examDateInput, rawTodayObj, options);
  let dateStatus = DATE_STATUS.VERIFIED;
  if (result.isInvalid || result.status === 'INVALID_DATE') {
    dateStatus = DATE_STATUS.INVALID;
  } else if (result.status === 'NOT_ANNOUNCED') {
    const rawStr = examDateInput ? String(examDateInput).trim().toLowerCase() : '';
    const isDescriptive = rawStr && !rawStr.includes('soon') && !rawStr.includes('அறிவிக்கப்படவில்லை') && !rawStr.includes('not_announced');
    dateStatus = isDescriptive ? DATE_STATUS.NEEDS_REVIEW : DATE_STATUS.NOT_ANNOUNCED;
  } else if (result.isFutureMonth || result.isDatePending) {
    dateStatus = DATE_STATUS.NEEDS_REVIEW;
  } else {
    dateStatus = DATE_STATUS.VERIFIED;
  }
  return { ...result, dateStatus };
}

function _calculateExamStatusInner(examDateInput, rawTodayObj = getKolkataToday(), options = {}) {
  const todayObj = resolveTodayObject(rawTodayObj);
  const lang = normalizeLanguage(options.lang);
  const isEn = lang === 'en';

  const parsedRange = parseAllDatesDetailed(examDateInput);
  const rawStr = examDateInput ? String(examDateInput).trim() : '';
  const lowerStr = rawStr.toLowerCase();

  if (parsedRange.hasInvalidCalendarDate || parsedRange.kind === 'invalid_calendar') {
    return {
      code: 'INVALID_DATE',
      status: 'INVALID_DATE',
      label: isEn ? '⚠️ Invalid Exam Date' : '⚠️ தவறான தேர்வு தேதி (Invalid Date)',
      shortLabel: isEn ? 'Invalid Date' : 'தவறான தேதி',
      displayDate: rawStr ? `⚠️ ${rawStr} (Invalid Date)` : (isEn ? 'Invalid Date' : 'தேதி தவறானது'),
      countdown: isEn ? 'Verify Exam Date (Admin Review Required)' : 'தேர்வு தேதியை சரிபார்க்கவும் (Admin Review Required)',
      badgeClass: 'status-badge-exam-invalid',
      tagColor: '#b91c1c',
      tagBg: '#fef2f2',
      tagBorder: '#fca5a5',
      isUpcoming: false,
      isToday: false,
      isCompleted: false,
      isInvalid: true,
      parsedDates: [],
      scheduleDisplay: rawStr,
      daysRemaining: null
    };
  }

  // Missing or genuine text-only (e.g. "Announced Soon" / "January 2027" / "December 2026")
  if (!parsedRange.startDate) {
    const isDescriptive = rawStr && !lowerStr.includes('soon') && !lowerStr.includes('அறிவிக்கப்படவில்லை');
    const isInterviewOnly = isInterviewOnlySchedule(rawStr);

    if (isInterviewOnly) {
      return {
        code: 'NOT_APPLICABLE',
        status: 'NOT_APPLICABLE',
        label: isEn ? `📅 Exam: Not Applicable (${rawStr})` : `📅 தேர்வு: பொருந்தாது (${rawStr})`,
        shortLabel: isEn ? 'Not Applicable' : 'தேர்வு இல்லை',
        displayDate: rawStr,
        countdown: isEn ? `Selection via ${rawStr}` : `மதிப்பீடு: ${rawStr}`,
        badgeClass: 'status-badge-exam-unannounced',
        tagColor: '#64748b',
        tagBg: '#f8fafc',
        tagBorder: '#cbd5e1',
        isUpcoming: false,
        isToday: false,
        isCompleted: false,
        isInvalid: false,
        isInterviewOnly: true,
        parsedDates: [],
        scheduleDisplay: rawStr,
        daysRemaining: null
      };
    }

    const isFutureSchedule = hasFutureMonthOrPendingStage(rawStr, todayObj);

    if (isFutureSchedule) {
      return {
        code: 'UPCOMING',
        status: 'UPCOMING',
        label: isEn ? `📅 Exam: ${rawStr} (Schedule Pending)` : `📅 தேர்வு: ${rawStr} (அட்டவணை விரைவில்)`,
        shortLabel: rawStr,
        displayDate: rawStr,
        countdown: isEn ? `Exam: ${rawStr} (Schedule Pending)` : `தேர்வு விரைவில் (${rawStr})`,
        badgeClass: 'status-badge-exam-upcoming',
        tagColor: '#0284c7',
        tagBg: '#f0f9ff',
        tagBorder: '#bae6fd',
        isUpcoming: true,
        isToday: false,
        isCompleted: false,
        isInvalid: false,
        isFutureMonth: true,
        isDatePending: true,
        parsedDates: [],
        scheduleDisplay: rawStr,
        daysRemaining: null
      };
    }

    return {
      code: 'NOT_ANNOUNCED',
      status: 'NOT_ANNOUNCED',
      label: isEn
        ? (isDescriptive ? `📅 Exam: ${rawStr}` : '📅 Date Not Announced')
        : (isDescriptive ? `📅 தேர்வு: ${rawStr}` : '📅 தேர்வு தேதி அறிவிக்கப்படவில்லை'),
      shortLabel: isDescriptive ? rawStr : (isEn ? 'Date Not Announced' : 'அறிவிக்கப்படும்'),
      displayDate: isDescriptive ? rawStr : (isEn ? 'Date Not Announced' : 'தேதி அறிவிக்கப்படவில்லை'),
      countdown: isEn
        ? (isDescriptive ? `Exam: ${rawStr}` : 'Exam date will be announced soon')
        : (isDescriptive ? `தேர்வு: ${rawStr}` : 'தேர்வு தேதி விரைவில் அறிவிக்கப்படும்'),
      badgeClass: 'status-badge-exam-unannounced',
      tagColor: '#475569',
      tagBg: '#f8fafc',
      tagBorder: '#e2e8f0',
      isUpcoming: false,
      isToday: false,
      isCompleted: false,
      isInvalid: false,
      parsedDates: [],
      scheduleDisplay: rawStr,
      daysRemaining: null
    };
  }

  const startComp = parsedRange.startDate;
  const endComp = parsedRange.endDate || parsedRange.startDate;
  const parsedDates = parsedRange.validDates.map((d) => d.displayDate);
  const displayFormatted = parsedRange.isRange
    ? formatDisplayDate(rawStr, { lang })
    : startComp.displayDate;

  // Discrete multi-date schedule (e.g. "07, 08, 14 & 15 February 2027" or "25/11/2026 & 19/02/2027"):
  // check exact day match first, then earliest upcoming exam date, then completed once all dates pass.
  if (!parsedRange.isContinuousRange && parsedRange.validDates.length > 1) {
    const todayMatch = parsedRange.validDates.find((d) => d.epochDays === todayObj.epochDays);
    if (todayMatch) {
      return {
        code: 'TODAY',
        status: 'TODAY',
        label: isEn ? '🟠 Exam Today' : '🟠 இன்று தேர்வு',
        shortLabel: isEn ? 'Exam Today' : 'இன்று தேர்வு',
        displayDate: displayFormatted,
        countdown: isEn ? '🟠 Exam Today' : '🟠 இன்று தேர்வு நடைபெறுகிறது (Exam Today)',
        badgeClass: 'status-badge-exam-today',
        tagColor: '#ea580c',
        tagBg: '#fff7ed',
        tagBorder: '#ffedd5',
        isUpcoming: false,
        isToday: true,
        isCompleted: false,
        isInvalid: false,
        isOngoingWindow: false,
        parsedDates,
        scheduleDisplay: displayFormatted,
        earliestEpochDays: startComp.epochDays,
        latestEpochDays: endComp.epochDays,
        daysRemaining: 0
      };
    }

    const nextUpcoming = parsedRange.validDates.find((d) => d.epochDays > todayObj.epochDays);
    if (nextUpcoming) {
      const daysRemaining = nextUpcoming.epochDays - todayObj.epochDays;
      return {
        code: 'UPCOMING',
        status: 'UPCOMING',
        label: isEn ? '🔵 Exam Upcoming' : '🔵 தேர்வு நடைபெற உள்ளது',
        shortLabel: isEn ? 'Exam Upcoming' : 'தேர்வு விரைவில்',
        displayDate: displayFormatted,
        countdown: isEn
          ? `📝 ${daysRemaining} ${daysRemaining === 1 ? 'Day' : 'Days'} Remaining`
          : `📝 தேர்வுக்கு இன்னும் ${daysRemaining} நாட்கள்`,
        badgeClass: 'status-badge-exam-upcoming',
        tagColor: '#0284c7',
        tagBg: '#f0f9ff',
        tagBorder: '#bae6fd',
        isUpcoming: true,
        isToday: false,
        isCompleted: false,
        isInvalid: false,
        parsedDates,
        scheduleDisplay: displayFormatted,
        earliestEpochDays: startComp.epochDays,
        latestEpochDays: endComp.epochDays,
        nextExamDate: nextUpcoming.displayDate,
        daysRemaining
      };
    }

    const daysPassed = todayObj.epochDays - endComp.epochDays;
    return {
      code: 'EXAM_COMPLETED',
      status: 'COMPLETED',
      label: isEn ? '🔴 Exam Completed' : '🔴 தேர்வு தேதி முடிந்தது',
      shortLabel: isEn ? 'Exam Completed' : 'தேர்வு முடிந்தது (Exam Completed)',
      displayDate: displayFormatted,
      countdown: isEn ? '🔴 Exam Completed' : '🔴 தேர்வு முடிந்தது (Exam Completed)',
      badgeClass: 'status-badge-exam-completed',
      tagColor: '#dc2626',
      tagBg: '#fef2f2',
      tagBorder: '#fecaca',
      isUpcoming: false,
      isToday: false,
      isCompleted: true,
      isInvalid: false,
      parsedDates,
      scheduleDisplay: displayFormatted,
      earliestEpochDays: startComp.epochDays,
      latestEpochDays: endComp.epochDays,
      daysRemaining: 0,
      daysPassed
    };
  }

  // 1. Exam Date in the Future (today < earliest exam date)
  if (todayObj.epochDays < startComp.epochDays) {
    const daysRemaining = startComp.epochDays - todayObj.epochDays;
    return {
      code: 'UPCOMING',
      status: 'UPCOMING',
      label: isEn ? '🔵 Exam Upcoming' : '🔵 தேர்வு நடைபெற உள்ளது',
      shortLabel: isEn ? 'Exam Upcoming' : 'தேர்வு விரைவில்',
      displayDate: displayFormatted,
      countdown: isEn
        ? `📝 ${daysRemaining} ${daysRemaining === 1 ? 'Day' : 'Days'} Remaining`
        : `📝 தேர்வுக்கு இன்னும் ${daysRemaining} நாட்கள்`,
      badgeClass: 'status-badge-exam-upcoming',
      tagColor: '#0284c7',
      tagBg: '#f0f9ff',
      tagBorder: '#bae6fd',
      isUpcoming: true,
      isToday: false,
      isCompleted: false,
      isInvalid: false,
      parsedDates,
      scheduleDisplay: displayFormatted,
      earliestEpochDays: startComp.epochDays,
      latestEpochDays: endComp.epochDays,
      daysRemaining
    };
  }

  // 2. Exam is TODAY or currently ongoing across continuous range
  if (todayObj.epochDays >= startComp.epochDays && todayObj.epochDays <= endComp.epochDays) {
    const isOngoingWindow = endComp.epochDays > startComp.epochDays;
    return {
      code: 'TODAY',
      status: 'TODAY',
      label: isEn
        ? (isOngoingWindow ? '🟠 Exam In Progress' : '🟠 Exam Today')
        : (isOngoingWindow ? '🟠 தேர்வு நடைபெறுகிறது (Exam In Progress)' : '🟠 இன்று தேர்வு'),
      shortLabel: isEn
        ? (isOngoingWindow ? 'Exam In Progress' : 'Exam Today')
        : (isOngoingWindow ? 'தேர்வு நடைபெறுகிறது' : 'இன்று தேர்வு'),
      displayDate: displayFormatted,
      countdown: isEn
        ? (isOngoingWindow
          ? `🟠 Exam In Progress (${startComp.displayDate} – ${endComp.displayDate})`
          : '🟠 Exam Today')
        : (isOngoingWindow
          ? `🟠 தேர்வு நடைபெறுகிறது (${startComp.displayDate} – ${endComp.displayDate})`
          : '🟠 இன்று தேர்வு நடைபெறுகிறது (Exam Today)'),
      badgeClass: 'status-badge-exam-today',
      tagColor: '#ea580c',
      tagBg: '#fff7ed',
      tagBorder: '#ffedd5',
      isUpcoming: false,
      isToday: true,
      isCompleted: false,
      isInvalid: false,
      isOngoingWindow,
      parsedDates,
      scheduleDisplay: displayFormatted,
      earliestEpochDays: startComp.epochDays,
      latestEpochDays: endComp.epochDays,
      daysRemaining: 0
    };
  }

  // 3. Exam Completed in the Past (today > latest exam date)
  const daysPassed = todayObj.epochDays - endComp.epochDays;
  return {
    code: 'EXAM_COMPLETED',
    status: 'COMPLETED',
    label: isEn ? '🔴 Exam Completed' : '🔴 தேர்வு தேதி முடிந்தது',
    shortLabel: isEn ? 'Exam Completed' : 'தேர்வு முடிந்தது (Exam Completed)',
    displayDate: displayFormatted,
    countdown: isEn ? '🔴 Exam Completed' : '🔴 தேர்வு முடிந்தது (Exam Completed)',
    badgeClass: 'status-badge-exam-completed',
    tagColor: '#dc2626',
    tagBg: '#fef2f2',
    tagBorder: '#fecaca',
    isUpcoming: false,
    isToday: false,
    isCompleted: true,
    isInvalid: false,
    parsedDates,
    scheduleDisplay: displayFormatted,
    earliestEpochDays: startComp.epochDays,
    latestEpochDays: endComp.epochDays,
    daysRemaining: 0,
    daysPassed
  };
}

/**
 * Calculates dynamic Interview / Walk-in Status and countdown.
 *
 * Normalized status (`status`):
 * - UPCOMING: today < interviewStartDate
 * - TODAY: interviewStartDate <= today <= interviewEndDate
 * - COMPLETED: today > interviewEndDate
 * - NOT_ANNOUNCED: missing or genuine text placeholder
 * - INVALID_DATE: invalid calendar date
 */
export function calculateInterviewStatus(interviewDateInput, rawTodayObj = getKolkataToday(), options = {}) {
  const todayObj = resolveTodayObject(rawTodayObj);
  const lang = normalizeLanguage(options.lang);
  const isEn = lang === 'en';

  const rawStr = interviewDateInput ? String(interviewDateInput).trim() : '';
  if (!rawStr) {
    return {
      code: 'NOT_ANNOUNCED',
      status: 'NOT_ANNOUNCED',
      label: isEn ? '🎙️ Interview: Not Announced' : '🎙️ நேர்காணல்: அறிவிக்கப்படவில்லை',
      shortLabel: isEn ? 'Not Announced' : 'அறிவிக்கப்படவில்லை',
      displayDate: '',
      countdown: '',
      isUpcoming: false,
      isToday: false,
      isCompleted: false,
      isInvalid: false,
      hasDate: false,
      tagColor: '#64748b',
      tagBg: '#f8fafc',
      tagBorder: '#cbd5e1'
    };
  }

  const parsedRange = parseAllDatesDetailed(rawStr);
  if (parsedRange.hasInvalidCalendarDate || parsedRange.kind === 'invalid_calendar') {
    return {
      code: 'INVALID_DATE',
      status: 'INVALID_DATE',
      label: isEn ? '⚠️ Invalid Interview Date' : '⚠️ தவறான நேர்காணல் தேதி (Invalid Date)',
      shortLabel: isEn ? 'Invalid Date' : 'தவறான தேதி',
      displayDate: `⚠️ ${rawStr} (Invalid Date)`,
      countdown: isEn ? 'Verify Interview Date (Admin Review Required)' : 'நேர்காணல் தேதியை சரிபார்க்கவும் (Admin Review Required)',
      isUpcoming: false,
      isToday: false,
      isCompleted: false,
      isInvalid: true,
      hasDate: false,
      tagColor: '#b91c1c',
      tagBg: '#fef2f2',
      tagBorder: '#fca5a5'
    };
  }

  if (!parsedRange.startDate) {
    const isFutureInterview = hasFutureMonthOrPendingStage(rawStr, todayObj);
    if (isFutureInterview) {
      return {
        code: 'UPCOMING',
        status: 'UPCOMING',
        label: isEn ? `🎙️ Interview: ${rawStr}` : `🎙️ நேர்காணல்: ${rawStr}`,
        shortLabel: rawStr,
        displayDate: rawStr,
        countdown: isEn ? `Interview: ${rawStr} (Pending Schedule)` : `நேர்காணல் விரைவில் (${rawStr})`,
        isUpcoming: true,
        isToday: false,
        isCompleted: false,
        isInvalid: false,
        hasDate: true,
        isDatePending: true,
        tagColor: '#7c3aed',
        tagBg: '#f5f3ff',
        tagBorder: '#ddd6fe'
      };
    }

    return {
      code: 'NOT_ANNOUNCED',
      status: 'NOT_ANNOUNCED',
      label: isEn ? `🎙️ Interview: ${rawStr}` : `🎙️ நேர்காணல்: ${rawStr}`,
      shortLabel: rawStr,
      displayDate: rawStr,
      countdown: '',
      isUpcoming: false,
      isToday: false,
      isCompleted: false,
      isInvalid: false,
      hasDate: false,
      tagColor: '#475569',
      tagBg: '#f8fafc',
      tagBorder: '#e2e8f0'
    };
  }

  const startComp = parsedRange.startDate;
  const endComp = parsedRange.endDate || startComp;
  const displayFormatted = parsedRange.isRange
    ? formatDisplayDate(rawStr, { lang })
    : startComp.displayDate;

  if (todayObj.epochDays < startComp.epochDays) {
    const daysRemaining = startComp.epochDays - todayObj.epochDays;
    return {
      code: 'UPCOMING',
      status: 'UPCOMING',
      label: isEn ? '🎙️ Upcoming Interview' : '🎙️ நேர்காணல் நடைபெற உள்ளது',
      shortLabel: isEn ? 'Upcoming Interview' : 'நேர்காணல் விரைவில்',
      displayDate: displayFormatted,
      countdown: isEn
        ? `🎙️ ${daysRemaining} ${daysRemaining === 1 ? 'Day' : 'Days'} Remaining`
        : `🎙️ நேர்காணலுக்கு இன்னும் ${daysRemaining} நாட்கள்`,
      isUpcoming: true,
      isToday: false,
      isCompleted: false,
      isInvalid: false,
      hasDate: true,
      earliestEpochDays: startComp.epochDays,
      latestEpochDays: endComp.epochDays,
      daysRemaining,
      tagColor: '#7c3aed',
      tagBg: '#f5f3ff',
      tagBorder: '#ddd6fe'
    };
  }

  if (todayObj.epochDays >= startComp.epochDays && todayObj.epochDays <= endComp.epochDays) {
    return {
      code: 'TODAY',
      status: 'TODAY',
      label: isEn ? '🟠 Interview Today' : '🟠 இன்று நேர்காணல்',
      shortLabel: isEn ? 'Interview Today' : 'இன்று நேர்காணல்',
      displayDate: displayFormatted,
      countdown: isEn ? '🟠 Interview Today' : '🟠 இன்று நேர்காணல் நடைபெறுகிறது',
      isUpcoming: false,
      isToday: true,
      isCompleted: false,
      isInvalid: false,
      hasDate: true,
      earliestEpochDays: startComp.epochDays,
      latestEpochDays: endComp.epochDays,
      daysRemaining: 0,
      tagColor: '#ea580c',
      tagBg: '#fff7ed',
      tagBorder: '#ffedd5'
    };
  }

  const daysPassed = todayObj.epochDays - endComp.epochDays;
  return {
    code: 'INTERVIEW_COMPLETED',
    status: 'COMPLETED',
    label: isEn ? '🔴 Interview Completed' : '🔴 நேர்காணல் முடிந்தது',
    shortLabel: isEn ? 'Interview Completed' : 'நேர்காணல் முடிந்தது',
    displayDate: displayFormatted,
    countdown: isEn ? '🔴 Interview Completed' : '🔴 நேர்காணல் முடிந்தது',
    isUpcoming: false,
    isToday: false,
    isCompleted: true,
    isInvalid: false,
    hasDate: true,
    earliestEpochDays: startComp.epochDays,
    latestEpochDays: endComp.epochDays,
    daysRemaining: 0,
    daysPassed,
    tagColor: '#dc2626',
    tagBg: '#fef2f2',
    tagBorder: '#fecaca'
  };
}

/**
 * Calculates dynamic Document Verification / Selection / Counselling status.
 */
export function calculateSelectionStatus(dateInput, rawTodayObj = getKolkataToday(), options = {}) {
  const todayObj = resolveTodayObject(rawTodayObj);
  const lang = normalizeLanguage(options.lang);

  const rawStr = dateInput ? String(dateInput).trim() : '';
  if (!rawStr) {
    return {
      status: 'NOT_ANNOUNCED',
      isUpcoming: false,
      isToday: false,
      isCompleted: false,
      isInvalid: false,
      hasDate: false,
      displayDate: ''
    };
  }

  const parsedRange = parseAllDatesDetailed(rawStr);
  if (parsedRange.hasInvalidCalendarDate || parsedRange.kind === 'invalid_calendar') {
    return {
      status: 'INVALID_DATE',
      isUpcoming: false,
      isToday: false,
      isCompleted: false,
      isInvalid: true,
      hasDate: false,
      displayDate: `⚠️ ${rawStr} (Invalid Date)`
    };
  }

  if (!parsedRange.startDate) {
    return {
      status: 'NOT_ANNOUNCED',
      isUpcoming: false,
      isToday: false,
      isCompleted: false,
      isInvalid: false,
      hasDate: false,
      displayDate: rawStr
    };
  }

  const startComp = parsedRange.startDate;
  const endComp = parsedRange.endDate || startComp;
  const displayFormatted = parsedRange.isRange
    ? formatDisplayDate(rawStr, { lang })
    : startComp.displayDate;

  if (todayObj.epochDays < startComp.epochDays) {
    return {
      status: 'UPCOMING',
      isUpcoming: true,
      isToday: false,
      isCompleted: false,
      isInvalid: false,
      hasDate: true,
      displayDate: displayFormatted,
      daysRemaining: startComp.epochDays - todayObj.epochDays
    };
  }

  if (todayObj.epochDays >= startComp.epochDays && todayObj.epochDays <= endComp.epochDays) {
    return {
      status: 'TODAY',
      isUpcoming: false,
      isToday: true,
      isCompleted: false,
      isInvalid: false,
      hasDate: true,
      displayDate: displayFormatted,
      daysRemaining: 0
    };
  }

  return {
    status: 'COMPLETED',
    isUpcoming: false,
    isToday: false,
    isCompleted: true,
    isInvalid: false,
    hasDate: true,
    displayDate: displayFormatted,
    daysRemaining: 0,
    daysPassed: todayObj.epochDays - endComp.epochDays
  };
}

/**
 * Extracts distinct Prelims and Mains (or Single) exam stage dates from raw exam schedule strings
 * or dedicated notification fields.
 *
 * @param {string} rawExamStr
 * @param {Object} [notif={}]
 * @returns {{ prelimsRaw: string, mainsRaw: string, isMultiStage: boolean, source: string }}
 */
export function extractExamStages(rawExamStr, notif = {}) {
  const prelimsField = notif.prelimsExamDate || notif.prelimsDate || notif.tier1ExamDate || notif.tier1Date || notif.stage1ExamDate || notif.stage1Date || '';
  const mainsField = notif.mainsExamDate || notif.mainsDate || notif.tier2ExamDate || notif.tier2Date || notif.stage2ExamDate || notif.stage2Date || '';

  if (prelimsField || mainsField) {
    return {
      prelimsRaw: String(prelimsField).trim(),
      mainsRaw: String(mainsField).trim(),
      isMultiStage: Boolean(mainsField),
      source: 'fields'
    };
  }

  const str = String(rawExamStr || '').trim();
  if (!str) {
    return {
      prelimsRaw: '',
      mainsRaw: '',
      isMultiStage: false,
      source: 'none'
    };
  }

  const hasStageIndicators = /(?:prelim|stage\s*[iI1]|tier\s*[iI1]).*(?:main|stage\s*[iI]{2}|tier\s*[iI]{2}|stage\s*2|tier\s*2)/i.test(str) ||
    /(?:main|stage\s*[iI]{2}|tier\s*[iI]{2}|stage\s*2|tier\s*2).*(?:prelim|stage\s*[iI1]|tier\s*[iI1])/i.test(str);

  if (hasStageIndicators) {
    // Pattern A: <date text> (Prelims / Stage I) ... <date text> (Mains / Stage II)
    const patternA = /(.*?)\s*\((?:prelims?|stage\s*[iI1]|tier\s*[iI1])\)[^&,\w]*(?:&|and|,)?\s*(.*?)\s*\((?:mains?|stage\s*[iI]{2}|stage\s*2|tier\s*[iI]{2}|tier\s*2)\)/i;
    const matchA = str.match(patternA);
    if (matchA) {
      return {
        prelimsRaw: matchA[1].trim(),
        mainsRaw: matchA[2].trim(),
        isMultiStage: true,
        source: 'pattern_suffix'
      };
    }

    // Pattern B: Prelims: <date text> [;&,] Mains: <date text>
    const patternB = /(?:prelims?|stage\s*[iI1]|tier\s*[iI1])[:\s-]+(.*?)(?:[;&,]|and)\s*(?:mains?|stage\s*[iI]{2}|stage\s*2|tier\s*[iI]{2}|tier\s*2)[:\s-]+(.*)/i;
    const matchB = str.match(patternB);
    if (matchB) {
      return {
        prelimsRaw: matchB[1].trim(),
        mainsRaw: matchB[2].trim(),
        isMultiStage: true,
        source: 'pattern_prefix'
      };
    }

    // Pattern C: Stage I (Preliminary) on <date text> & Stage II on <date text>
    const patternC = /(?:stage\s*[iI1]|tier\s*[iI1]).*?(?:on|dated|:)\s*(.*?)(?:&|and|,)\s*(?:stage\s*[iI]{2}|stage\s*2|tier\s*[iI]{2}|tier\s*2).*?(?:on|dated|:)\s*(.*)/i;
    const matchC = str.match(patternC);
    if (matchC) {
      return {
        prelimsRaw: matchC[1].trim(),
        mainsRaw: matchC[2].trim(),
        isMultiStage: true,
        source: 'pattern_inline'
      };
    }
  }

  return {
    prelimsRaw: str,
    mainsRaw: '',
    isMultiStage: false,
    source: 'single'
  };
}

/**
 * Evaluates whether a recruitment notification is CURRENT/ACTIVE.
 *
 * A notification is active if it meets AT LEAST ONE of the following 4 rules:
 * 1. Application is currently open (start <= today <= closing deadline).
 * 2. Confirmed upcoming/today Exam date (examDate >= today or upcoming Prelims/Mains).
 * 3. Confirmed upcoming/today Interview or Walk-in date (interviewDate >= today).
 * 4. Confirmed upcoming/today Document Verification, Selection, or Counselling date.
 *
 * If none of the 4 conditions are met, the notification is EXPIRED/INACTIVE.
 *
 * @param {Object} notif
 * @param {Object} [todayObj=getKolkataToday()]
 * @param {Object} [options={}]
 * @returns {boolean}
 */
export function isNotificationActive(notif, rawTodayObj = getKolkataToday(), options = {}) {
  if (!notif) return false;
  const todayObj = resolveTodayObject(rawTodayObj);

  const rawLifecycle = String(notif.lifecycleStatus || '').trim().toUpperCase();
  const rawStatus = String(notif.status || '').trim().toLowerCase();

  // Cancelled or explicitly archived closed notices are never active public opportunities
  if (
    notif.isArchived === true ||
    rawLifecycle === 'ARCHIVED' ||
    rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED ||
    rawStatus === 'cancelled' ||
    notif.isCancelled === true ||
    notif.examCancelled === true
  ) {
    return false;
  }

  // Postponed examinations remain visible to applicants until rescheduled or cancelled
  if (rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.POSTPONED || rawStatus === 'postponed' || notif.examPostponed === true) {
    return true;
  }

  const openInput = notif.openingDate || notif.applicationStartDate || '';
  const closeInput = notif.closingDate || notif.applicationEndDate || notif.applicationLastDate || '';
  const appStatus = calculateApplicationStatus(openInput, closeInput, todayObj, {
    extendedClosingDate: notif.extendedClosingDate || notif.extendedLastDate || notif.revisedClosingDate || '',
    isExtensionVerified: notif.isExtensionVerified,
    extensionVerified: notif.extensionVerified,
    corrigendumVerified: notif.corrigendumVerified
  });

  // Rule 1: Application currently open
  if (appStatus.isOpen && !appStatus.isExpired) {
    return true;
  }

  // Rule 1B: Upcoming application (announced with valid future openingDate, not closed or invalid)
  if (appStatus.status === 'NOT_STARTED' && appStatus.isUpcoming && !appStatus.isInvalid && !appStatus.isExpired) {
    return true;
  }

  // Rule 2: Future / today exam (supports multi-stage: prelims or mains) or upcoming admit card
  const examStages = extractExamStages(notif.examDate, notif);
  if (examStages.prelimsRaw) {
    const prelimsStatus = calculateExamStatus(examStages.prelimsRaw, todayObj);
    if (prelimsStatus.isUpcoming || prelimsStatus.isToday) return true;
  }
  if (examStages.mainsRaw) {
    const mainsStatus = calculateExamStatus(examStages.mainsRaw, todayObj);
    if (mainsStatus.isUpcoming || mainsStatus.isToday) return true;
  }
  const examDateInput = notif.examDate || '';
  let mainExamStatus = null;
  if (examDateInput) {
    mainExamStatus = calculateExamStatus(examDateInput, todayObj);
    if (mainExamStatus.isUpcoming || mainExamStatus.isToday) {
      return true;
    }
  }
  const admitCardParsed = parseDateDetailed(notif.admitCardDate || '');
  if (admitCardParsed.valid && admitCardParsed.components && admitCardParsed.components.epochDays >= todayObj.epochDays) {
    return true;
  }

  // Rule 3: Future / today interview or walk-in (only if applicable)
  const isInterviewApplicable = notif.interviewApplicable !== false && notif.interviewNotApplicable !== true;
  const interviewDateInput = notif.interviewDate || notif.walkInDate || '';
  if (isInterviewApplicable && interviewDateInput) {
    const interviewStatus = calculateInterviewStatus(interviewDateInput, todayObj);
    if (interviewStatus.isUpcoming || interviewStatus.isToday) {
      return true;
    }
  }

  // Also check if examDate text itself has interview schedule
  if (isInterviewApplicable && examDateInput && isInterviewOrScheduleText(examDateInput)) {
    const interviewStatus = calculateInterviewStatus(examDateInput, todayObj);
    if (interviewStatus.isUpcoming || interviewStatus.isToday) {
      return true;
    }
  }

  // Rule 4: Future / today selection / document verification / counselling
  const selectionDateInput = notif.documentVerificationDate || notif.dvDate || notif.selectionDate || notif.counsellingDate || '';
  if (selectionDateInput) {
    const selStatus = calculateSelectionStatus(selectionDateInput, todayObj);
    if (selStatus.isUpcoming || selStatus.isToday) {
      return true;
    }
  }

  // Rule 5: Completed examination with NO officially verified result yet remains active & visible
  // as EXAM_COMPLETED_RESULT_AWAITED (never removed merely because exam date passed), while still
  // preventing unflagged legacy multi-year-old records (>180 days past exam) from leaking into the active feed.
  const resultStatus = calculateResultStatus(notif, todayObj);
  if (resultStatus.isPublished && notif.isArchived !== true) {
    return true;
  }
  const RESULT_AWAITED_PUBLIC_WINDOW_DAYS = 180;
  const isWithinResultAwaitedWindow = (rawDateStr, examSt) => {
    if (!examSt?.isCompleted) return false;
    if (rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED) return true;
    const parsedRange = parseAllDatesDetailed(rawDateStr || '');
    const completedComp = parsedRange?.endDate || parsedRange?.startDate || null;
    if (completedComp && typeof completedComp.epochDays === 'number') {
      const daysPast = todayObj.epochDays - completedComp.epochDays;
      return daysPast >= 0 && daysPast <= RESULT_AWAITED_PUBLIC_WINDOW_DAYS;
    }
    return false;
  };
  const hasActiveCompletedExamAwaitingResult = Boolean(
    isWithinResultAwaitedWindow(examDateInput, mainExamStatus) ||
    (examStages.prelimsRaw && isWithinResultAwaitedWindow(examStages.prelimsRaw, calculateExamStatus(examStages.prelimsRaw, todayObj))) ||
    (examStages.mainsRaw && isWithinResultAwaitedWindow(examStages.mainsRaw, calculateExamStatus(examStages.mainsRaw, todayObj)))
  );
  if (hasActiveCompletedExamAwaitingResult && !resultStatus.isPublished && notif.isArchived !== true) {
    return true;
  }

  return false;
}

/**
 * Classifies a notification into public and admin lifecycle queues.
 *
 * @param {Object} notif
 * @param {Object} [todayObj=getKolkataToday()]
 * @returns {Object}
 */
export function classifyNotificationQueues(notif, rawTodayObj = getKolkataToday()) {
  const todayObj = resolveTodayObject(rawTodayObj);
  const active = isNotificationActive(notif, todayObj);

  const openInput = notif.openingDate || notif.applicationStartDate || '';
  const closeInput = notif.closingDate || notif.applicationEndDate || notif.applicationLastDate || '';
  const appStatus = calculateApplicationStatus(openInput, closeInput, todayObj, {
    extendedClosingDate: notif.extendedClosingDate || notif.extendedLastDate || notif.revisedClosingDate || ''
  });
  const examStatus = calculateExamStatus(notif.examDate, todayObj);
  const interviewStatus = calculateInterviewStatus(notif.interviewDate || notif.walkInDate, todayObj);

  const hasInvalidDates = Boolean(appStatus.isInvalid || examStatus.isInvalid || interviewStatus.isInvalid);
  const hasMissingDeadline = Boolean(appStatus.hasMissingDeadline && !examStatus.isUpcoming && !interviewStatus.isUpcoming);
  const hasPendingDateVerification = Boolean(examStatus.isFutureMonth || examStatus.isDatePending || interviewStatus.isDatePending);
  const needsDateVerification = hasInvalidDates || hasMissingDeadline || hasPendingDateVerification || !openInput || !closeInput;

  const isQuarantined = Boolean(
    notif.isQuarantined ||
    notif.quarantined ||
    notif.status === 'quarantined' ||
    notif.ingestionStatus === 'quarantined'
  );

  const isPendingReview = notif.ingestionStatus === 'pending_review';
  const isApproved = notif.ingestionStatus === 'published' || notif.isVerified === true || (!notif.ingestionStatus && notif.status !== 'quarantined' && notif.status !== 'rejected');

  let adminQueue = 'current_pending';
  if (isQuarantined) {
    adminQueue = 'quarantined';
  } else if (isPendingReview) {
    if (!active) {
      adminQueue = 'expired_pending_review';
    } else if (needsDateVerification) {
      adminQueue = 'missing_date_verification';
    } else {
      adminQueue = 'current_pending';
    }
  } else {
    adminQueue = active ? 'published_active' : 'archived_expired';
  }

  const isClosingSoon = Boolean(
    appStatus.isOpen &&
    !appStatus.isExpired &&
    appStatus.daysRemaining !== null &&
    appStatus.daysRemaining <= 5 &&
    appStatus.daysRemaining >= 0
  );

  return {
    isNotificationActive: active,
    isExpired: !active,
    needsDateVerification,
    adminQueue,
    isClosingSoon,
    isPublicActive: Boolean(active && isApproved && !isQuarantined && !isPendingReview),
    appStatus,
    examStatus,
    interviewStatus
  };
}

/**
 * Calculates dynamic multi-stage recruitment timeline, next important event,
 * and overall recruitment stage code based on Asia/Kolkata date calculations.
 *
 * @param {Object} notif
 * @param {Object} [rawTodayObj=getKolkataToday()]
 * @param {Object} [options={}]
 * @returns {Object}
 */
export function calculateRecruitmentStageTimeline(notif, rawTodayObj = getKolkataToday(), options = {}) {
  const todayObj = resolveTodayObject(rawTodayObj);
  const lang = normalizeLanguage(options.lang ?? notif?.lang);
  const isEn = lang === 'en';

  if (!notif) {
    return {
      examStages: { prelimsRaw: '', mainsRaw: '', isMultiStage: false, source: 'none' },
      prelimsStatus: { status: 'NOT_ANNOUNCED', isUpcoming: false, isToday: false, isCompleted: false, isInvalid: false, hasDate: false, displayDate: '' },
      mainsStatus: { status: 'NOT_APPLICABLE', isUpcoming: false, isToday: false, isCompleted: false, isInvalid: false, hasDate: false, displayDate: '' },
      interviewStatus: { status: 'NOT_APPLICABLE', isUpcoming: false, isToday: false, isCompleted: false, isInvalid: false, hasDate: false, displayDate: '' },
      selectionStatus: { status: 'NOT_ANNOUNCED', isUpcoming: false, isToday: false, isCompleted: false, isInvalid: false, hasDate: false, displayDate: '' },
      resultStatus: { status: 'NOT_PUBLISHED', isPublished: false, displayDate: '' },
      timeline: [],
      nextImportantEvent: null,
      overallStageCode: RECRUITMENT_STAGES.APPLICATION_NOT_STARTED,
      overallStageLabel: isEn ? 'Not Started' : 'தொடங்கவில்லை',
      isInterviewApplicable: true
    };
  }

  const openInput = notif.openingDate || notif.applicationStartDate || '';
  const closeInput = notif.closingDate || notif.applicationEndDate || '';
  const appStatus = calculateApplicationStatus(openInput, closeInput, todayObj, {
    extendedClosingDate: notif.extendedClosingDate || notif.extendedLastDate || notif.revisedClosingDate || '',
    isExtensionVerified: notif.isExtensionVerified,
    extensionVerified: notif.extensionVerified,
    corrigendumVerified: notif.corrigendumVerified,
    lang
  });

  const examStages = extractExamStages(notif.examDate, notif);
  const prelimsStatus = examStages.prelimsRaw
    ? calculateExamStatus(examStages.prelimsRaw, todayObj, { lang })
    : { status: 'NOT_ANNOUNCED', isUpcoming: false, isToday: false, isCompleted: false, isInvalid: false, hasDate: false, displayDate: '' };

  let mainsStatus = null;
  if (examStages.mainsRaw) {
    mainsStatus = calculateExamStatus(examStages.mainsRaw, todayObj, { lang });
  } else if (examStages.isMultiStage) {
    mainsStatus = { status: 'NOT_ANNOUNCED', isUpcoming: false, isToday: false, isCompleted: false, isInvalid: false, hasDate: false, displayDate: '' };
  } else {
    mainsStatus = { status: 'NOT_APPLICABLE', isUpcoming: false, isToday: false, isCompleted: false, isInvalid: false, hasDate: false, displayDate: '' };
  }

  const isInterviewApplicable = notif.interviewApplicable !== false && notif.interviewNotApplicable !== true;
  let interviewStatus = null;
  if (!isInterviewApplicable) {
    interviewStatus = {
      code: 'NOT_APPLICABLE',
      status: 'NOT_APPLICABLE',
      isApplicable: false,
      label: isEn ? '⚪ Interview: Not Applicable' : '⚪ நேர்காணல்: பொருந்தாது (Not Applicable)',
      shortLabel: isEn ? 'Not Applicable' : 'பொருந்தாது',
      displayDate: isEn ? 'Not Applicable' : 'பொருந்தாது',
      countdown: '',
      isUpcoming: false,
      isToday: false,
      isCompleted: false,
      isInvalid: false,
      hasDate: false,
      tagColor: '#64748b',
      tagBg: '#f8fafc',
      tagBorder: '#e2e8f0'
    };
  } else {
    const interviewCandidate = notif.interviewDate || notif.walkInDate || (isInterviewOrScheduleText(notif.examDate) ? notif.examDate : '');
    interviewStatus = calculateInterviewStatus(interviewCandidate, todayObj, { lang });
  }

  const selectionDateInput = notif.documentVerificationDate || notif.dvDate || notif.selectionDate || notif.counsellingDate || '';
  const selectionStatus = calculateSelectionStatus(selectionDateInput, todayObj, { lang });
  const resultStatus = calculateResultStatus(notif, todayObj, { lang });

  // Build Chronological Timeline Milestones
  const timeline = [];

  // 1. Application Open
  const openComp = parseDateToComponents(openInput);
  if (openComp) {
    timeline.push({
      stageKey: 'APPLICATION_START',
      title: isEn ? 'Application Opens' : 'விண்ணப்பத் தொடக்கம்',
      displayDate: openComp.displayDate,
      epochDays: openComp.epochDays,
      status: todayObj.epochDays < openComp.epochDays ? 'UPCOMING' : (todayObj.epochDays === openComp.epochDays ? 'TODAY' : 'COMPLETED'),
      daysRemaining: Math.max(0, openComp.epochDays - todayObj.epochDays)
    });
  }

  // 2. Application Close
  const closeRaw = appStatus.hasExtendedDeadline && appStatus.effectiveClosingDate ? appStatus.effectiveClosingDate : closeInput;
  const closeComp = parseDateToComponents(closeRaw);
  if (closeComp) {
    timeline.push({
      stageKey: 'APPLICATION_DEADLINE',
      title: isEn ? 'Application Deadline' : 'விண்ணப்பிக்க கடைசி தேதி',
      displayDate: closeComp.displayDate,
      epochDays: closeComp.epochDays,
      status: appStatus.isOpen ? (appStatus.isToday ? 'TODAY' : 'UPCOMING') : 'COMPLETED',
      daysRemaining: Math.max(0, closeComp.epochDays - todayObj.epochDays)
    });
  }

  // 3. Prelims / Single Exam
  if (prelimsStatus && prelimsStatus.earliestEpochDays && !prelimsStatus.isInvalid) {
    timeline.push({
      stageKey: examStages.isMultiStage ? 'PRELIMS_EXAM' : 'EXAM',
      title: examStages.isMultiStage ? (isEn ? 'Preliminary Exam (Prelims)' : 'முதல்நிலைத் தேர்வு (Prelims)') : (isEn ? 'Written Examination' : 'எழுத்துத் தேர்வு'),
      displayDate: prelimsStatus.displayDate,
      epochDays: prelimsStatus.earliestEpochDays,
      status: prelimsStatus.status,
      daysRemaining: prelimsStatus.isUpcoming ? prelimsStatus.daysRemaining : 0
    });
  }

  // 4. Mains Exam
  if (mainsStatus && mainsStatus.earliestEpochDays && !mainsStatus.isInvalid) {
    timeline.push({
      stageKey: 'MAINS_EXAM',
      title: isEn ? 'Main Examination (Mains)' : 'முதன்மைத் தேர்வு (Mains)',
      displayDate: mainsStatus.displayDate,
      epochDays: mainsStatus.earliestEpochDays,
      status: mainsStatus.status,
      daysRemaining: mainsStatus.isUpcoming ? mainsStatus.daysRemaining : 0
    });
  }

  // 5. Interview
  if (interviewStatus && interviewStatus.hasDate && interviewStatus.earliestEpochDays && isInterviewApplicable) {
    timeline.push({
      stageKey: 'INTERVIEW',
      title: isEn ? 'Interview / Personality Test' : 'நேர்காணல் தேர்வு',
      displayDate: interviewStatus.displayDate,
      epochDays: interviewStatus.earliestEpochDays,
      status: interviewStatus.status,
      daysRemaining: interviewStatus.isUpcoming ? interviewStatus.daysRemaining : 0
    });
  }

  // 6. DV / Selection
  if (selectionStatus && selectionStatus.hasDate) {
    const selComp = parseDateToComponents(selectionDateInput);
    if (selComp) {
      timeline.push({
        stageKey: 'DOCUMENT_VERIFICATION',
        title: isEn ? 'Document Verification' : 'சான்றிதழ் சரிபார்ப்பு',
        displayDate: selectionStatus.displayDate,
        epochDays: selComp.epochDays,
        status: selectionStatus.status,
        daysRemaining: selectionStatus.isUpcoming ? selectionStatus.daysRemaining : 0
      });
    }
  }

  // Sort timeline chronologically
  timeline.sort((a, b) => a.epochDays - b.epochDays);

  // Determine nextImportantEvent: earliest milestone where epochDays >= todayObj.epochDays
  let nextImportantEvent = null;
  const upcomingMilestones = timeline.filter(m => m.epochDays >= todayObj.epochDays && m.status !== 'COMPLETED');
  if (upcomingMilestones.length > 0) {
    const next = upcomingMilestones[0];
    const daysRemaining = next.epochDays - todayObj.epochDays;
    const isToday = daysRemaining === 0;
    const badgeText = isToday
      ? (isEn ? `🔔 Today's Event: ${next.title} (${next.displayDate})` : `🔔 இன்றைய நிகழ்வு: ${next.title} (${next.displayDate})`)
      : (isEn
        ? `⏳ Next Event: ${next.title} in ${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'} (${next.displayDate})`
        : `⏳ அடுத்த முக்கிய நிகழ்வு: ${next.title} — ${next.displayDate} (இன்னும் ${daysRemaining} நாட்கள்)`);

    nextImportantEvent = {
      stageKey: next.stageKey,
      title: next.title,
      displayDate: next.displayDate,
      epochDays: next.epochDays,
      daysRemaining,
      isToday,
      badgeText
    };
  }

  // Determine overallStageCode
  let overallStageCode = RECRUITMENT_STAGES.APPLICATION_NOT_STARTED;
  let overallStageLabel = isEn ? 'Application Not Started' : 'விண்ணப்பம் தொடங்கவில்லை';

  if (notif.isCancelled || notif.status === 'cancelled') {
    overallStageCode = RECRUITMENT_STAGES.RECRUITMENT_CANCELLED;
    overallStageLabel = isEn ? 'Recruitment Cancelled' : 'அறிவிப்பு ரத்து செய்யப்பட்டது';
  } else if (appStatus.isOpen && !appStatus.isExpired) {
    overallStageCode = RECRUITMENT_STAGES.APPLICATION_OPEN;
    overallStageLabel = isEn ? 'Application Open' : 'விண்ணப்பம் நடைபெறுகிறது';
  } else if (appStatus.status === 'NOT_STARTED') {
    overallStageCode = RECRUITMENT_STAGES.APPLICATION_NOT_STARTED;
    overallStageLabel = isEn ? 'Application Not Started' : 'விண்ணப்பம் தொடங்கவில்லை';
  } else if (appStatus.isExpired) {
    // Application is closed. Where are we in the examination/interview cycle?
    if (examStages.isMultiStage) {
      if (prelimsStatus.isUpcoming || prelimsStatus.isToday) {
        overallStageCode = RECRUITMENT_STAGES.PRELIMS_UPCOMING;
        overallStageLabel = isEn ? 'Prelims Upcoming' : 'முதல்நிலைத் தேர்வு நடைபெற உள்ளது';
      } else if (prelimsStatus.isCompleted && (mainsStatus.isUpcoming || mainsStatus.isToday)) {
        overallStageCode = RECRUITMENT_STAGES.MAINS_UPCOMING;
        overallStageLabel = isEn ? 'Mains Upcoming' : 'முதன்மைத் தேர்வு நடைபெற உள்ளது';
      } else if (prelimsStatus.isCompleted && mainsStatus.isCompleted) {
        if (isInterviewApplicable && (interviewStatus.isUpcoming || interviewStatus.isToday)) {
          overallStageCode = RECRUITMENT_STAGES.INTERVIEW_UPCOMING;
          overallStageLabel = isEn ? 'Interview Upcoming' : 'நேர்காணல் நடைபெற உள்ளது';
        } else if (isInterviewApplicable && interviewStatus.isCompleted) {
          overallStageCode = resultStatus.isPublished ? RECRUITMENT_STAGES.FINAL_SELECTION_COMPLETED : RECRUITMENT_STAGES.RESULT_AWAITED;
          overallStageLabel = resultStatus.isPublished ? (isEn ? 'Final Selection Completed' : 'இறுதித் தேர்வு முடிந்தது') : (isEn ? 'Result Awaited' : 'முடிவுகள் எதிர்பார்க்கப்படுகிறது');
        } else if (!isInterviewApplicable) {
          overallStageCode = resultStatus.isPublished ? RECRUITMENT_STAGES.FINAL_SELECTION_COMPLETED : RECRUITMENT_STAGES.RESULT_AWAITED;
          overallStageLabel = resultStatus.isPublished ? (isEn ? 'Final Selection Completed' : 'இறுதித் தேர்வு முடிந்தது') : (isEn ? 'Result Awaited' : 'முடிவுகள் எதிர்பார்க்கப்படுகிறது');
        } else {
          overallStageCode = RECRUITMENT_STAGES.MAINS_COMPLETED;
          overallStageLabel = isEn ? 'Mains Completed' : 'முதன்மைத் தேர்வு முடிந்தது';
        }
      } else {
        overallStageCode = RECRUITMENT_STAGES.APPLICATION_CLOSED;
        overallStageLabel = isEn ? 'Application Closed' : 'விண்ணப்ப காலம் முடிந்தது';
      }
    } else {
      // Single exam or no exam
      if (prelimsStatus.isUpcoming || prelimsStatus.isToday) {
        overallStageCode = RECRUITMENT_STAGES.PRELIMS_UPCOMING;
        overallStageLabel = isEn ? 'Exam Upcoming' : 'தேர்வு நடைபெற உள்ளது';
      } else if (isInterviewApplicable && (interviewStatus.isUpcoming || interviewStatus.isToday)) {
        overallStageCode = RECRUITMENT_STAGES.INTERVIEW_UPCOMING;
        overallStageLabel = isEn ? 'Interview Upcoming' : 'நேர்காணல் நடைபெற உள்ளது';
      } else if (prelimsStatus.isCompleted) {
        if (isInterviewApplicable && (interviewStatus.isUpcoming || interviewStatus.isToday)) {
          overallStageCode = RECRUITMENT_STAGES.INTERVIEW_UPCOMING;
          overallStageLabel = isEn ? 'Interview Upcoming' : 'நேர்காணல் நடைபெற உள்ளது';
        } else if (selectionStatus.isUpcoming || selectionStatus.isToday) {
          overallStageCode = RECRUITMENT_STAGES.DOCUMENT_VERIFICATION_UPCOMING;
          overallStageLabel = isEn ? 'Doc Verification Upcoming' : 'சான்றிதழ் சரிபார்ப்பு நடைபெற உள்ளது';
        } else if (resultStatus.isPublished) {
          overallStageCode = RECRUITMENT_STAGES.FINAL_SELECTION_COMPLETED;
          overallStageLabel = isEn ? 'Selection Completed' : 'தேர்வு முடிந்தது';
        } else {
          overallStageCode = RECRUITMENT_STAGES.RESULT_AWAITED;
          overallStageLabel = isEn ? 'Result Awaited' : 'முடிவுகள் எதிர்பார்க்கப்படுகிறது';
        }
      } else {
        overallStageCode = RECRUITMENT_STAGES.APPLICATION_CLOSED;
        overallStageLabel = isEn ? 'Application Closed' : 'விண்ணப்ப காலம் முடிந்தது';
      }
    }
  }

  return {
    examStages,
    prelimsStatus,
    mainsStatus,
    interviewStatus,
    selectionStatus,
    resultStatus,
    timeline,
    nextImportantEvent,
    overallStageCode,
    overallStageLabel,
    isInterviewApplicable
  };
}

/**
 * Calculates independent verified Result Status.
 *
 * Status values:
 * - NOT_PUBLISHED: Before verified result publication
 * - PUBLISHED: After verified official result publication
 *
 * @param {Object} notif
 * @param {Object} [todayObj=getKolkataToday()]
 * @returns {Object}
 */
export function calculateResultStatus(notif = {}, rawTodayObj = getKolkataToday(), options = {}) {
  const todayObj = resolveTodayObject(rawTodayObj);
  const lang = normalizeLanguage(options.lang ?? notif.lang);
  const isEn = lang === 'en';

  const resultDateInput = notif.resultDate || notif.resultPublishedAt || '';
  const resDateDetail = parseDateDetailed(resultDateInput);
  const resDateComp = resDateDetail.valid ? resDateDetail.components : null;
  const resultLinkCandidate = String(notif.verifiedResultLink || notif.resultUrl || notif.resultLink || '').trim();
  // M-2143-3: Enforce HTTPS-only verified non-generic result URLs (strictly reject cleartext http:// URLs)
  const hasUnsafeOrNonHttpsResultLink = Boolean(
    resultLinkCandidate && (
      !isSafeHttpsUrl(resultLinkCandidate) ||
      isGenericRootHomepage(resultLinkCandidate) ||
      isGenericNoticeListingUrl(resultLinkCandidate)
    )
  );
  const hasSafeResultLink = Boolean(resultLinkCandidate && !hasUnsafeOrNonHttpsResultLink);
  const examRangeForResult = parseAllDatesDetailed(notif.examDate || '');
  const isResultBeforeExam = Boolean(
    resDateComp &&
    examRangeForResult.startDate &&
    resDateComp.epochDays < examRangeForResult.startDate.epochDays
  );

  if (hasUnsafeOrNonHttpsResultLink) {
    return {
      code: 'NOT_PUBLISHED',
      status: 'NOT_PUBLISHED',
      label: isEn ? '⏳ Result Not Published' : '⏳ முடிவு வெளியிடப்படவில்லை (Result Not Published)',
      shortLabel: isEn ? 'Result Not Published' : 'வெளியிடப்படவில்லை',
      displayDate: resDateComp ? resDateComp.displayDate : '',
      resultLink: '',
      isPublished: false,
      isInvalidDate: false,
      isInvalidUrl: true,
      tagColor: '#64748b',
      tagBg: '#f8fafc',
      tagBorder: '#e2e8f0'
    };
  }

  if (resDateDetail.kind === 'invalid_calendar' || isResultBeforeExam) {
    return {
      code: 'NOT_PUBLISHED',
      status: 'NOT_PUBLISHED',
      label: isEn ? '⚠️ Invalid Result Date' : '⚠️ தவறான முடிவு தேதி (Result Invalid)',
      shortLabel: isEn ? 'Invalid Date' : 'முடிவு தேதி தவறு',
      displayDate: '',
      resultLink: '',
      isPublished: false,
      isInvalidDate: true,
      tagColor: '#b91c1c',
      tagBg: '#fef2f2',
      tagBorder: '#fca5a5'
    };
  }

  // Future result date cannot mark result as already published
  if (resDateComp && resDateComp.epochDays > todayObj.epochDays) {
    return {
      code: 'NOT_PUBLISHED',
      status: 'NOT_PUBLISHED',
      label: isEn
        ? `⏳ Result Not Published (${resDateComp.displayDate})`
        : `⏳ முடிவு வெளியிடப்படவில்லை (${resDateComp.displayDate})`,
      shortLabel: isEn ? 'Result Not Published' : 'வெளியிடப்படவில்லை',
      displayDate: resDateComp.displayDate,
      resultLink: '',
      isPublished: false,
      isInvalidDate: false,
      tagColor: '#475569',
      tagBg: '#f8fafc',
      tagBorder: '#e2e8f0'
    };
  }

  // L-2145-1: Fail closed unless a non-empty, verified HTTPS non-generic result URL is present.
  // Legacy/corrupted records with resultPublished: true or lifecycleStatus: 'RESULT_PUBLISHED' and
  // empty/null/missing/HTTP/invalid resultUrl MUST NOT be treated as verified published results.
  const nonPublishedIngestionStatuses = [
    'quarantined',
    'rejected',
    'pending_review',
    'update_review_pending',
    'merging_corrigendum',
    'merged_corrigendum',
    'archived',
    'draft'
  ];
  const isPublishedIngestionState = !nonPublishedIngestionStatuses.includes(notif.ingestionStatus);

  const isExplicitPublished = Boolean(
    hasSafeResultLink &&
    (
      notif.resultStatus === 'PUBLISHED' ||
      notif.resultStatus?.status === 'PUBLISHED' ||
      notif.resultStatusCode === 'PUBLISHED' ||
      notif.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED ||
      notif.resultPublished === true ||
      notif.isResultPublished === true
    ) &&
    notif.resultVerified !== false &&
    notif.isVerified !== false &&
    isPublishedIngestionState
  );
  const isVerifiedResultNotice = Boolean(
    hasSafeResultLink &&
    notif.noticeType === 'result_key' &&
    notif.isVerified === true &&
    notif.resultVerified !== false &&
    isPublishedIngestionState
  );
  const isVerifiedLinkPublished = Boolean(
    hasSafeResultLink &&
    notif.resultVerified === true &&
    notif.isVerified !== false &&
    isPublishedIngestionState
  );

  const isPublished = Boolean(isExplicitPublished || isVerifiedResultNotice || isVerifiedLinkPublished);

  if (isPublished) {
    return {
      code: 'PUBLISHED',
      status: 'PUBLISHED',
      label: isEn ? '🟢 Result Published' : '🟢 முடிவு வெளியிடப்பட்டது (Result Published)',
      shortLabel: isEn ? 'Result Published' : 'முடிவு வெளியானது',
      displayDate: resDateComp ? resDateComp.displayDate : '',
      resultLink: hasSafeResultLink ? String(resultLinkCandidate).trim() : '',
      isPublished: true,
      isInvalidDate: false,
      tagColor: '#15803d',
      tagBg: '#dcfce7',
      tagBorder: '#86efac'
    };
  }

  return {
    code: 'NOT_PUBLISHED',
    status: 'NOT_PUBLISHED',
    label: isEn ? '⏳ Result Not Published' : '⏳ முடிவு வெளியிடப்படவில்லை (Result Not Published)',
    shortLabel: isEn ? 'Result Not Published' : 'வெளியிடப்படவில்லை',
    displayDate: resDateComp ? resDateComp.displayDate : '',
    resultLink: '',
    isPublished: false,
    isInvalidDate: false,
    tagColor: '#64748b',
    tagBg: '#f8fafc',
    tagBorder: '#e2e8f0'
  };
}

/**
 * Evaluates cross-field date consistency and determines whether Admin Review is required
 * and whether the active Apply CTA must be suppressed.
 *
 * @param {Object} notif
 * @param {Object} appStatus
 * @param {Object} examStatus
 * @param {Object} resultStatus
 * @param {Object} [todayObj=getKolkataToday()]
 * @param {Object} [options={}]
 * @returns {Object}
 */
export function evaluateNotificationDateConsistency(notif = {}, appStatus = {}, examStatus = {}, resultStatus = {}, rawTodayObj = getKolkataToday(), options = {}) {
  const todayObj = resolveTodayObject(rawTodayObj);
  const lang = normalizeLanguage(options.lang ?? notif.lang);
  const isEn = lang === 'en';

  const issues = [];
  const warnings = [];
  let requiresCtaBlock = false;

  const openInput = notif.openingDate || notif.applicationStartDate;
  const closeInput = notif.closingDate || notif.applicationEndDate;
  const openComp = parseDateToComponents(openInput);
  const resolvedEnd = resolveEffectiveClosingDate(closeInput, notif);
  const effectiveCloseComp = resolvedEnd.effectiveComp;
  const examRange = parseAllDatesDetailed(notif.examDate);

  if (appStatus.isInvalid || examStatus.isInvalid || resultStatus.isInvalidDate) {
    issues.push('INVALID_DATE_VALUE');
    warnings.push(
      isEn
        ? '⚠️ Invalid Date detected — Admin Review Required.'
        : '⚠️ தவறான தேதி வடிவம் கண்டறியப்பட்டது. Admin சரிபார்ப்பு தேவை.'
    );
    requiresCtaBlock = true;
  }

  if (appStatus.hasMissingDeadline) {
    issues.push('MISSING_APPLICATION_LAST_DATE');
    warnings.push(
      isEn
        ? '⚠️ Application closing date missing — Admin Review Required.'
        : '⚠️ விண்ணப்ப கடைசி தேதி இல்லை. அதிகாரப்பூர்வ அறிவிப்பை சரிபார்க்கவும்.'
    );
    requiresCtaBlock = true;
  }

  if (appStatus.hasUnverifiedExtension) {
    issues.push('UNVERIFIED_DEADLINE_EXTENSION');
    warnings.push(
      isEn
        ? '⚠️ Unverified deadline extension detected — Admin Review Required.'
        : '⚠️ சரிபார்க்கப்படாத விண்ணப்ப நீட்டிப்பு தேதி உள்ளது — Admin சரிபார்ப்பு தேவை.'
    );
  }

  if (appStatus.hasInvalidRange) {
    issues.push('CLOSING_BEFORE_OPENING');
    warnings.push(
      isEn
        ? '⚠️ Application closing date is before opening date — Admin Review Required.'
        : '⚠️ விண்ணப்ப கடைசி தேதி தொடக்க தேதிக்கு முன் உள்ளது.'
    );
    requiresCtaBlock = true;
  }

  // Multi-stage conflict: Mains exam date before Prelims exam date
  const examStages = extractExamStages(notif.examDate, notif);
  if (examStages.prelimsRaw && examStages.mainsRaw) {
    const prelimsRange = parseAllDatesDetailed(examStages.prelimsRaw);
    const mainsRange = parseAllDatesDetailed(examStages.mainsRaw);
    if (prelimsRange.startDate && mainsRange.startDate && mainsRange.startDate.epochDays < prelimsRange.startDate.epochDays) {
      issues.push('MAINS_BEFORE_PRELIMS');
      warnings.push(
        isEn
          ? `⚠️ Admin Review Required: Main exam date (${mainsRange.startDate.displayDate}) is before Preliminary exam date (${prelimsRange.startDate.displayDate}).`
          : `⚠️ Admin சரிபார்ப்பு தேவை: முதன்மைத் தேர்வு தேதி (${mainsRange.startDate.displayDate}) முதல்நிலைத் தேர்வுக்கு (${prelimsRange.startDate.displayDate}) முன் உள்ளது.`
      );
      requiresCtaBlock = true;
    }
  }

  // Core requirement: Application is OPEN while Exam is COMPLETED
  let isAnyExamCompleted = examStatus.status === 'COMPLETED';
  if (examStages.prelimsRaw) {
    const pRange = parseAllDatesDetailed(examStages.prelimsRaw);
    if (pRange.endDate && pRange.endDate.epochDays < todayObj.epochDays) {
      isAnyExamCompleted = true;
    }
  }

  if (appStatus.status === 'OPEN' && isAnyExamCompleted) {
    if (!issues.includes('APPLICATION_OPEN_EXAM_COMPLETED')) {
      issues.push('APPLICATION_OPEN_EXAM_COMPLETED');
      warnings.push(
        isEn
          ? '⚠️ Admin Review Required: Application appears open while exam is marked completed.'
          : '⚠️ Admin சரிபார்ப்பு தேவை: விண்ணப்பம் திறந்த நிலையில் இருந்தாலும் தேர்வு முடிந்ததாகக் காட்டுகிறது. தேதி முரண்பாடு இருக்கலாம்.'
      );
      requiresCtaBlock = true;
    }
  }

  // Third-party source date vs official source conflict
  if ((notif.sourceType === 'third_party' || notif.isThirdParty === true) && (notif.isOfficialSourceVerified === false || notif.isVerified === false)) {
    issues.push('THIRD_PARTY_DATE_UNVERIFIED');
    warnings.push(
      isEn
        ? '⚠️ Third-party date source unverified by official notification — Admin Review Required.'
        : '⚠️ அதிகாரப்பூர்வ அறிவிப்பு இல்லாமல் மூன்றாம் தரப்பு தேதி உள்ளிடப்பட்டுள்ளது. Admin சரிபார்ப்பு தேவை.'
    );
    requiresCtaBlock = true;
  }

  // Chronological conflict: Exam starts before or earlier than application closing deadline
  if (effectiveCloseComp && examRange.startDate && examRange.startDate.epochDays < effectiveCloseComp.epochDays) {
    if (!issues.includes('APPLICATION_OPEN_EXAM_COMPLETED')) {
      issues.push('EXAM_BEFORE_APPLICATION_CLOSE');
      warnings.push(
        isEn
          ? `⚠️ Admin Review Required: Exam date (${examRange.startDate.displayDate}) is before application closing date (${effectiveCloseComp.displayDate}).`
          : `⚠️ Admin சரிபார்ப்பு தேவை: தேர்வு தேதி (${examRange.startDate.displayDate}) விண்ணப்ப கடைசி தேதிக்கு (${effectiveCloseComp.displayDate}) முன் உள்ளது.`
      );
    } else {
      issues.push('EXAM_BEFORE_APPLICATION_CLOSE');
    }
    requiresCtaBlock = true;
  }

  if (openComp && examRange.startDate && examRange.startDate.epochDays < openComp.epochDays) {
    issues.push('EXAM_BEFORE_APPLICATION_OPEN');
    warnings.push(
      isEn
        ? `⚠️ Admin Review Required: Exam date (${examRange.startDate.displayDate}) is before application opening date (${openComp.displayDate}).`
        : `⚠️ தேர்வு தேதி (${examRange.startDate.displayDate}) விண்ணப்ப தொடக்க தேதிக்கு (${openComp.displayDate}) முன் உள்ளது.`
    );
    requiresCtaBlock = true;
  }

  // Admit card date validation (IST): invalid calendar, before opening, or after exam date
  const admitCardDetail = parseDateDetailed(notif.admitCardDate || '');
  if (admitCardDetail.kind === 'invalid_calendar') {
    issues.push('INVALID_ADMIT_CARD_DATE');
    warnings.push(
      isEn
        ? '⚠️ Invalid admit card date format detected — Admin Review Required.'
        : '⚠️ தவறான நுழைவுச் சீட்டு தேதி கண்டறியப்பட்டது — Admin சரிபார்ப்பு தேவை.'
    );
  } else if (admitCardDetail.valid && admitCardDetail.components) {
    if (openComp && admitCardDetail.components.epochDays < openComp.epochDays) {
      issues.push('ADMIT_CARD_BEFORE_OPENING');
      warnings.push(
        isEn
          ? `⚠️ Admit card date (${admitCardDetail.components.displayDate}) is before application opening date (${openComp.displayDate}).`
          : `⚠️ நுழைவுச் சீட்டு தேதி (${admitCardDetail.components.displayDate}) விண்ணப்ப தொடக்க தேதிக்கு முன் உள்ளது.`
      );
    }
    if (examRange.startDate && admitCardDetail.components.epochDays > examRange.startDate.epochDays) {
      issues.push('ADMIT_CARD_AFTER_EXAM');
      warnings.push(
        isEn
          ? `⚠️ Admit card date (${admitCardDetail.components.displayDate}) is after exam date (${examRange.startDate.displayDate}).`
          : `⚠️ நுழைவுச் சீட்டு தேதி (${admitCardDetail.components.displayDate}) தேர்வு தேதிக்குப் பிறகு உள்ளது.`
      );
    }
  }

  // L-2143-1: Answer key date validation (IST): invalid calendar, future date, or before exam/opening date
  const answerKeyRaw = String(notif.answerKeyDate || '').trim();
  const answerKeyDetail = parseDateDetailed(answerKeyRaw);
  if (answerKeyRaw && (answerKeyDetail.kind === 'invalid_calendar' || (!answerKeyDetail.valid && answerKeyDetail.kind !== 'not_announced'))) {
    issues.push('INVALID_ANSWER_KEY_DATE');
    warnings.push(
      isEn
        ? '⚠️ Invalid answer key date format detected — Admin Review Required.'
        : '⚠️ தவறான விடைக்குறிப்பு தேதி கண்டறியப்பட்டது — Admin சரிபார்ப்பு தேவை.'
    );
  } else if (answerKeyDetail.valid && answerKeyDetail.components) {
    if (answerKeyDetail.components.epochDays > todayObj.epochDays) {
      issues.push('FUTURE_ANSWER_KEY_DATE');
      warnings.push(
        isEn
          ? `⚠️ Answer key date (${answerKeyDetail.components.displayDate}) cannot be in the future (IST).`
          : `⚠️ விடைக்குறிப்பு தேதி (${answerKeyDetail.components.displayDate}) எதிர்காலத்தில் இருக்க முடியாது.`
      );
    }
    if (examRange.startDate && answerKeyDetail.components.epochDays < examRange.startDate.epochDays) {
      issues.push('ANSWER_KEY_BEFORE_EXAM');
      warnings.push(
        isEn
          ? `⚠️ Answer key date (${answerKeyDetail.components.displayDate}) cannot be earlier than exam date (${examRange.startDate.displayDate}).`
          : `⚠️ விடைக்குறிப்பு தேதி (${answerKeyDetail.components.displayDate}) தேர்வு தேதிக்கு (${examRange.startDate.displayDate}) முன் இருக்க முடியாது.`
      );
    }
    if (openComp && answerKeyDetail.components.epochDays < openComp.epochDays) {
      issues.push('ANSWER_KEY_BEFORE_OPENING');
      warnings.push(
        isEn
          ? `⚠️ Answer key date (${answerKeyDetail.components.displayDate}) cannot be earlier than opening date (${openComp.displayDate}).`
          : `⚠️ விடைக்குறிப்பு தேதி (${answerKeyDetail.components.displayDate}) தொடக்க தேதிக்கு முன் இருக்க முடியாது.`
      );
    }
  }

  // Result publication date validation (IST): invalid calendar, future result date, or before exam/opening date
  const resultDateDetail = parseDateDetailed(notif.resultDate || notif.resultPublishedAt || '');
  if (resultDateDetail.kind === 'invalid_calendar') {
    if (!issues.includes('INVALID_DATE_VALUE')) issues.push('INVALID_RESULT_DATE');
  } else if (resultDateDetail.valid && resultDateDetail.components) {
    if (resultDateDetail.components.epochDays > todayObj.epochDays && (notif.resultPublished === true || notif.lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED)) {
      issues.push('FUTURE_RESULT_DATE');
      warnings.push(
        isEn
          ? `⚠️ Result publication date (${resultDateDetail.components.displayDate}) is in the future (IST).`
          : `⚠️ முடிவு வெளியான தேதி (${resultDateDetail.components.displayDate}) எதிர்காலத்தில் உள்ளது.`
      );
    }
    if (examRange.startDate && resultDateDetail.components.epochDays < examRange.startDate.epochDays) {
      issues.push('RESULT_BEFORE_EXAM');
      warnings.push(
        isEn
          ? `⚠️ Result date (${resultDateDetail.components.displayDate}) cannot be earlier than exam date (${examRange.startDate.displayDate}).`
          : `⚠️ முடிவு தேதி (${resultDateDetail.components.displayDate}) தேர்வு தேதிக்கு (${examRange.startDate.displayDate}) முன் இருக்க முடியாது.`
      );
    }
    if (openComp && resultDateDetail.components.epochDays < openComp.epochDays) {
      issues.push('RESULT_BEFORE_OPENING');
      warnings.push(
        isEn
          ? `⚠️ Result date (${resultDateDetail.components.displayDate}) cannot be earlier than opening date (${openComp.displayDate}).`
          : `⚠️ முடிவு தேதி (${resultDateDetail.components.displayDate}) தொடக்க தேதிக்கு முன் இருக்க முடியாது.`
      );
    }
  }

  const hasVerifiedCombinationOverride = notif.dateCombinationVerified === true && !appStatus.isInvalid && !appStatus.hasMissingDeadline && !appStatus.hasInvalidRange;
  const finalCtaBlock = requiresCtaBlock && !hasVerifiedCombinationOverride;
  const needsAdminReview = issues.length > 0 && !hasVerifiedCombinationOverride;

  return {
    isConsistent: issues.length === 0,
    issues,
    warnings,
    needsAdminReview,
    requiresCtaBlock: finalCtaBlock,
    checkedAtIst: todayObj.isoDate
  };
}

/**
 * Validates date ranges for Admin entry:
 * - Detects closingDate < openingDate (ERROR)
 * - Detects examDate < openingDate or examDate < closingDate (WARNING)
 * - Returns structured errors, warnings, and live computed statuses
 *
 * @param {string} openingDateStr
 * @param {string} closingDateStr
 * @param {string} examDateStr
 * @param {Object} [options={}]
 * @returns {{ isValid: boolean, errors: string[], warnings: string[], appStatus: Object, examStatus: Object }}
 */
export function validateNotificationDateForm(openingDateStr, closingDateStr, examDateStr, options = {}) {
  const lang = normalizeLanguage(options.lang);
  const isEn = lang === 'en';
  const errors = [];
  const warnings = [];

  const start = parseDateToComponents(openingDateStr);
  const end = parseDateToComponents(closingDateStr);
  const examRange = parseAllDatesDetailed(examDateStr);
  const exam = examRange.startDate;

  if (start && end && end.epochDays < start.epochDays) {
    errors.push(
      isEn
        ? `❌ Application closing date (${end.displayDate}) cannot be before opening date (${start.displayDate}).`
        : `❌ விண்ணப்ப கடைசி தேதி (${end.displayDate}) தொடக்க தேதிக்கு (${start.displayDate}) முன் இருக்க முடியாது.`
    );
  }

  if (start && exam && exam.epochDays < start.epochDays) {
    warnings.push(
      isEn
        ? `⚠️ Exam date (${exam.displayDate}) is before opening date (${start.displayDate}). Please verify.`
        : `⚠️ தேர்வு தேதி (${exam.displayDate}) விண்ணப்ப தொடக்க தேதிக்கு (${start.displayDate}) முன் உள்ளது. தயவுசெய்து சரிபார்க்கவும்.`
    );
  }

  if (end && exam && exam.epochDays < end.epochDays) {
    warnings.push(
      isEn
        ? `⚠️ Exam date (${exam.displayDate}) is before closing date (${end.displayDate}). Please verify official notice.`
        : `⚠️ தேர்வு தேதி (${exam.displayDate}) விண்ணப்ப கடைசி தேதிக்கு (${end.displayDate}) முன் உள்ளது. அதிகாரப்பூர்வ அறிவிப்பை சரிபார்க்கவும்.`
    );
  }

  const today = getKolkataToday();
  const appStatus = calculateApplicationStatus(openingDateStr, closingDateStr, today, { lang });
  const examStatus = calculateExamStatus(examDateStr, today, { lang });

  if (appStatus.isInvalid) {
    errors.push(
      isEn
        ? '❌ Invalid application date format. Please enter a valid date.'
        : '❌ விண்ணப்ப தேதி வடிவம் தவறானது. சரியான தேதியை உள்ளிடவும்.'
    );
  }
  if (examStatus.isInvalid) {
    errors.push(
      isEn
        ? '❌ Invalid exam date format. Please enter a valid date.'
        : '❌ தேர்வு தேதி வடிவம் தவறானது. சரியான தேதியை உள்ளிடவும்.'
    );
  }

  // Validate optional admitCardDate & resultDate in IST when provided in Admin form
  if (options.admitCardDate) {
    const admitDetail = parseDateDetailed(options.admitCardDate);
    if (admitDetail.kind === 'invalid_calendar') {
      errors.push(
        isEn
          ? '❌ Invalid admit card date format. Please enter a valid date.'
          : '❌ நுழைவுச் சீட்டு தேதி வடிவம் தவறானது.'
      );
    } else if (admitDetail.valid && admitDetail.components) {
      if (start && admitDetail.components.epochDays < start.epochDays) {
        errors.push(
          isEn
            ? `❌ Admit card date (${admitDetail.components.displayDate}) cannot be before opening date (${start.displayDate}).`
            : `❌ நுழைவுச் சீட்டு தேதி (${admitDetail.components.displayDate}) தொடக்க தேதிக்கு முன் இருக்க முடியாது.`
        );
      }
      if (exam && admitDetail.components.epochDays > exam.epochDays) {
        errors.push(
          isEn
            ? `❌ Admit card date (${admitDetail.components.displayDate}) cannot be after exam date (${exam.displayDate}).`
            : `❌ நுழைவுச் சீட்டு தேதி (${admitDetail.components.displayDate}) தேர்வு தேதிக்குப் பிறகு இருக்க முடியாது.`
        );
      }
    }
  }

  if (options.answerKeyDate) {
    const akDetail = parseDateDetailed(options.answerKeyDate);
    if (akDetail.kind === 'invalid_calendar' || (!akDetail.valid && akDetail.kind !== 'not_announced')) {
      errors.push(
        isEn
          ? '❌ Invalid answer key date format. Please enter a valid date.'
          : '❌ விடைக்குறிப்பு தேதி வடிவம் தவறானது.'
      );
    } else if (akDetail.valid && akDetail.components) {
      if (akDetail.components.epochDays > today.epochDays) {
        errors.push(
          isEn
            ? `❌ Answer key date (${akDetail.components.displayDate}) cannot be in the future (IST).`
            : `❌ விடைக்குறிப்பு தேதி (${akDetail.components.displayDate}) எதிர்காலத்தில் இருக்க முடியாது.`
        );
      }
      if (exam && akDetail.components.epochDays < exam.epochDays) {
        errors.push(
          isEn
            ? `❌ Answer key date (${akDetail.components.displayDate}) cannot be before exam date (${exam.displayDate}).`
            : `❌ விடைக்குறிப்பு தேதி (${akDetail.components.displayDate}) தேர்வு தேதிக்கு (${exam.displayDate}) முன் இருக்க முடியாது.`
        );
      }
      if (start && akDetail.components.epochDays < start.epochDays) {
        errors.push(
          isEn
            ? `❌ Answer key date (${akDetail.components.displayDate}) cannot be before opening date (${start.displayDate}).`
            : `❌ விடைக்குறிப்பு தேதி (${akDetail.components.displayDate}) தொடக்க தேதிக்கு முன் இருக்க முடியாது.`
        );
      }
    }
  }

  if (options.resultDate) {
    const resDetail = parseDateDetailed(options.resultDate);
    if (resDetail.kind === 'invalid_calendar') {
      errors.push(
        isEn
          ? '❌ Invalid result publication date format. Please enter a valid date.'
          : '❌ முடிவு வெளியான தேதி வடிவம் தவறானது.'
      );
    } else if (resDetail.valid && resDetail.components) {
      if (resDetail.components.epochDays > today.epochDays) {
        errors.push(
          isEn
            ? `❌ Result publication date (${resDetail.components.displayDate}) cannot be in the future (IST).`
            : `❌ முடிவு வெளியான தேதி (${resDetail.components.displayDate}) எதிர்காலத்தில் இருக்க முடியாது.`
        );
      }
      if (exam && resDetail.components.epochDays < exam.epochDays) {
        errors.push(
          isEn
            ? `❌ Result date (${resDetail.components.displayDate}) cannot be before exam date (${exam.displayDate}).`
            : `❌ முடிவு தேதி (${resDetail.components.displayDate}) தேர்வு தேதிக்கு (${exam.displayDate}) முன் இருக்க முடியாது.`
        );
      }
      if (start && resDetail.components.epochDays < start.epochDays) {
        errors.push(
          isEn
            ? `❌ Result date (${resDetail.components.displayDate}) cannot be before opening date (${start.displayDate}).`
            : `❌ முடிவு தேதி (${resDetail.components.displayDate}) தொடக்க தேதிக்கு முன் இருக்க முடியாது.`
        );
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    appStatus,
    examStatus
  };
}

/**
 * Deterministic canonical 7-status notification lifecycle resolver (IST).
 * Statuses: APPLICATION_OPEN | APPLICATION_CLOSED | EXAM_SCHEDULED |
 *           EXAM_COMPLETED_RESULT_AWAITED | RESULT_PUBLISHED | CANCELLED | POSTPONED
 *
 * Strictly preserves finished examinations without verified results as
 * EXAM_COMPLETED_RESULT_AWAITED (never removes or invents results).
 */
export function resolveNotificationLifecycleStatus(
  notif = {},
  appStatus = {},
  examStatus = {},
  resultStatus = {},
  rawTodayObj = getKolkataToday(),
  options = {}
) {
  const todayObj = resolveTodayObject(rawTodayObj);
  const lang = normalizeLanguage(options.lang ?? notif?.lang);
  const ui = getNotificationUiLabels(lang);
  const labels = ui.lifecycleLabels || NOTIFICATION_UI_LABELS.en.lifecycleLabels;

  const rawLifecycle = String(notif?.lifecycleStatus || '').trim().toUpperCase();
  const rawStatus = String(notif?.status || '').trim().toLowerCase();

  let status = NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED;

  // 1. Explicit verified Cancellation takes top precedence (L-2149-1: recognize raw isCancelled:true consistently)
  if (
    rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED ||
    rawStatus === 'cancelled' ||
    notif?.isCancelled === true ||
    notif?.examCancelled === true
  ) {
    status = NOTIFICATION_LIFECYCLE_STATUS.CANCELLED;
  } else if (resultStatus?.isPublished === true) {
    // 2. Verified official result published (never invented)
    status = NOTIFICATION_LIFECYCLE_STATUS.RESULT_PUBLISHED;
  } else if (rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.POSTPONED || rawStatus === 'postponed' || notif?.examPostponed === true) {
    // 3. Official exam postponement
    status = NOTIFICATION_LIFECYCLE_STATUS.POSTPONED;
  } else if (appStatus?.status === 'NOT_STARTED' && appStatus?.isUpcoming && !appStatus?.isInvalid && !appStatus?.isExpired) {
    // 3B. Upcoming application window (announced before opening date)
    status = NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_UPCOMING;
  } else if (appStatus?.isOpen === true && !appStatus?.isExpired && !examStatus?.isCompleted) {
    // 4. Active application window (including verified deadline extensions; never Open if exam already completed)
    status = NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_OPEN;
  } else {
    const examStages = extractExamStages(notif?.examDate, notif);
    const prelimsSt = examStages.prelimsRaw ? calculateExamStatus(examStages.prelimsRaw, todayObj, { lang }) : null;
    const mainsSt = examStages.mainsRaw ? calculateExamStatus(examStages.mainsRaw, todayObj, { lang }) : null;
    const admitCardParsed = parseDateDetailed(notif?.admitCardDate || '');
    const hasUpcomingAdmitCard = Boolean(
      admitCardParsed.valid && admitCardParsed.components && admitCardParsed.components.epochDays >= todayObj.epochDays
    );
    const hasUpcomingExam = Boolean(
      examStatus?.isUpcoming ||
      examStatus?.isToday ||
      prelimsSt?.isUpcoming ||
      prelimsSt?.isToday ||
      mainsSt?.isUpcoming ||
      mainsSt?.isToday ||
      hasUpcomingAdmitCard
    );
    const hasCompletedExam = Boolean(
      examStatus?.isCompleted ||
      prelimsSt?.isCompleted ||
      mainsSt?.isCompleted
    );

    if (hasUpcomingExam) {
      status = NOTIFICATION_LIFECYCLE_STATUS.EXAM_SCHEDULED;
    } else if (hasCompletedExam) {
      // Finished exam without officially verified result MUST stay EXAM_COMPLETED_RESULT_AWAITED
      status = NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED;
    } else if (appStatus?.isExpired || appStatus?.status === 'CLOSED' || rawStatus === 'closed' || rawStatus === 'expired' || notif?.isArchived === true) {
      status = NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED;
    } else if (appStatus?.status === 'NOT_STARTED') {
      status = NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_UPCOMING;
    } else {
      status = NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED;
    }
  }

  const style = NOTIFICATION_LIFECYCLE_STYLE_MAP[status] || NOTIFICATION_LIFECYCLE_STYLE_MAP.APPLICATION_CLOSED;
  return {
    status,
    code: status,
    label: labels[status] || status,
    color: style.color,
    bg: style.bg,
    border: style.border
  };
}

/**
 * Classifies any notification into the 7 canonical Step 2.142 recruitment audit categories (IST):
 * APPLICATION_OPEN | UPCOMING_EXAM | EXAM_COMPLETED_RESULT_AWAITED | RESULT_PUBLISHED |
 * APPLICATION_CLOSED | EXPIRED | ARCHIVED
 */
export function classifyRecruitmentAuditStatus(notif = {}, rawTodayObj = getKolkataToday(), options = {}) {
  const todayObj = resolveTodayObject(rawTodayObj);
  const lang = normalizeLanguage(options.lang ?? notif?.lang);
  const rawLifecycle = String(notif?.lifecycleStatus || '').trim().toUpperCase();
  const rawStatus = String(notif?.status || '').trim().toLowerCase();

  if (notif?.isArchived === true || rawLifecycle === RECRUITMENT_AUDIT_STATUS.ARCHIVED) {
    return RECRUITMENT_AUDIT_STATUS.ARCHIVED;
  }

  const openInput = notif?.openingDate || notif?.applicationStartDate || '';
  const closeInput = notif?.closingDate || notif?.applicationEndDate || notif?.applicationLastDate || '';
  const appStatus = options.appStatus || calculateApplicationStatus(openInput, closeInput, todayObj, {
    extendedClosingDate: notif?.extendedClosingDate || notif?.extendedLastDate || notif?.revisedClosingDate || '',
    isExtensionVerified: notif?.isExtensionVerified,
    extensionVerified: notif?.extensionVerified,
    corrigendumVerified: notif?.corrigendumVerified,
    lang
  });
  const examStatus = options.examStatus || calculateExamStatus(notif?.examDate, todayObj, { lang });
  const resultStatus = options.resultStatus || calculateResultStatus(notif, todayObj, { lang });

  if (
    rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED ||
    rawStatus === 'cancelled' ||
    notif?.isCancelled === true ||
    notif?.examCancelled === true
  ) {
    return RECRUITMENT_AUDIT_STATUS.EXPIRED;
  }

  // L-2145-1: Only classify as RESULT_PUBLISHED when calculateResultStatus() confirms a verified HTTPS result URL.
  if (resultStatus?.isPublished === true) {
    return RECRUITMENT_AUDIT_STATUS.RESULT_PUBLISHED;
  }

  const examStages = extractExamStages(notif?.examDate, notif);
  const prelimsSt = examStages.prelimsRaw ? calculateExamStatus(examStages.prelimsRaw, todayObj, { lang }) : null;
  const mainsSt = examStages.mainsRaw ? calculateExamStatus(examStages.mainsRaw, todayObj, { lang }) : null;
  const admitParsed = parseDateDetailed(notif?.admitCardDate || '');
  const hasUpcomingAdmitCard = Boolean(
    admitParsed.valid && admitParsed.components && admitParsed.components.epochDays >= todayObj.epochDays
  );
  const hasUpcomingExam = Boolean(
    examStatus?.isUpcoming ||
    examStatus?.isToday ||
    prelimsSt?.isUpcoming ||
    prelimsSt?.isToday ||
    mainsSt?.isUpcoming ||
    mainsSt?.isToday ||
    hasUpcomingAdmitCard ||
    rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.POSTPONED
  );
  const hasCompletedExam = Boolean(
    examStatus?.isCompleted ||
    prelimsSt?.isCompleted ||
    mainsSt?.isCompleted
  );

  // If the exam itself is already completed (and no later stage is upcoming), classify as RESULT_AWAITED or EXPIRED
  // even when legacy/corrupted closingDate still appears open.
  if (hasCompletedExam && !hasUpcomingExam) {
    const RESULT_AWAITED_WINDOW_DAYS = 180;
    const examParsed = parseAllDatesDetailed(notif?.examDate || '');
    const completedComp = examParsed?.endDate || examParsed?.startDate || null;
    const daysPastExam = completedComp && typeof completedComp.epochDays === 'number'
      ? (todayObj.epochDays - completedComp.epochDays)
      : 0;
    if (
      rawLifecycle === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED ||
      (daysPastExam >= 0 && daysPastExam <= RESULT_AWAITED_WINDOW_DAYS)
    ) {
      return RECRUITMENT_AUDIT_STATUS.EXAM_COMPLETED_RESULT_AWAITED;
    }
    return RECRUITMENT_AUDIT_STATUS.EXPIRED;
  }

  if (appStatus?.isOpen === true && !appStatus?.isExpired) {
    return RECRUITMENT_AUDIT_STATUS.APPLICATION_OPEN;
  }

  if (appStatus?.status === 'NOT_STARTED' && appStatus?.isUpcoming && !appStatus?.isInvalid && !appStatus?.isExpired) {
    return RECRUITMENT_AUDIT_STATUS.UPCOMING_EXAM;
  }

  if (hasUpcomingExam) {
    return RECRUITMENT_AUDIT_STATUS.UPCOMING_EXAM;
  }

  if (rawStatus === 'expired' || notif?.isExpired === true) {
    const closeParsed = parseDateDetailed(
      notif?.extendedClosingDate || notif?.revisedClosingDate || closeInput
    );
    const daysPastClose = closeParsed.valid && closeParsed.components
      ? (todayObj.epochDays - closeParsed.components.epochDays)
      : 0;
    if (daysPastClose > 180) {
      return RECRUITMENT_AUDIT_STATUS.EXPIRED;
    }
    return RECRUITMENT_AUDIT_STATUS.APPLICATION_CLOSED;
  }

  if (appStatus?.isExpired || appStatus?.status === 'CLOSED' || rawStatus === 'closed') {
    if (typeof appStatus?.daysPassed === 'number' && appStatus.daysPassed > 180) {
      return RECRUITMENT_AUDIT_STATUS.EXPIRED;
    }
    return RECRUITMENT_AUDIT_STATUS.APPLICATION_CLOSED;
  }

  return RECRUITMENT_AUDIT_STATUS.EXPIRED;
}

/**
 * Performs a strictly read-only lifecycle audit over a collection of notifications,
 * returning exact counts across all 7 RECRUITMENT_AUDIT_STATUS categories, date anomalies,
 * and active RESULT_AWAITED records requiring continued official-source monitoring.
 */
export function auditNotificationsLifecycle(list = [], rawTodayObj = getKolkataToday(), options = {}) {
  const todayObj = resolveTodayObject(rawTodayObj);
  const lang = normalizeLanguage(options.lang || 'en');
  const auditCategories = Object.values(RECRUITMENT_AUDIT_STATUS);
  const records = [];
  const dateAnomalies = [];
  const resultAwaitedTargets = [];

  for (const item of (Array.isArray(list) ? list : [])) {
    if (!item) continue;
    const enriched = enrichNotificationWithDateStatus(item, todayObj, { lang });
    const auditStatus = enriched.auditClassification || classifyRecruitmentAuditStatus(item, todayObj, { lang });
    // Counts are derived from the final record rows below so the report has one source of truth.
    const summaryRow = {
      id: item.id || '',
      service: item.service || '',
      organization: item.organization || '',
      sourceKey: item.sourceKey || '',
      ingestionStatus: item.ingestionStatus || 'published',
      auditStatus,
      lifecycleStatus: enriched.lifecycleStatus,
      examLifecycleStatus: enriched.examLifecycleStatus,
      resultPending: enriched.resultPending,
      isArchived: Boolean(item.isArchived),
      openingDate: item.openingDate || '',
      closingDate: item.extendedClosingDate || item.closingDate || '',
      examDate: item.examDate || '',
      resultDate: item.resultDate || ''
    };
    records.push(summaryRow);

    if (Array.isArray(enriched.dateConsistency?.issues) && enriched.dateConsistency.issues.length > 0) {
      dateAnomalies.push({
        id: item.id || '',
        service: item.service || '',
        issues: enriched.dateConsistency.issues
      });
    }
    if (auditStatus === RECRUITMENT_AUDIT_STATUS.EXAM_COMPLETED_RESULT_AWAITED) {
      resultAwaitedTargets.push({
        id: item.id || '',
        service: item.service || '',
        organization: item.organization || '',
        sourceKey: item.sourceKey || '',
        examDate: item.examDate || '',
        officialUrl: item.officialNotificationUrl || item.detailsLink || item.sourceUrl || '',
        resultAwaitedStatus: 'RESULT_AWAITED'
      });
    }
  }

  const counts = Object.fromEntries(auditCategories.map((category) => [category, 0]));
  for (const record of records) {
    if (Object.prototype.hasOwnProperty.call(counts, record.auditStatus)) {
      counts[record.auditStatus] += 1;
    }
  }

  return {
    auditedAtIst: todayObj.displayDate,
    totalAudited: records.length,
    counts,
    dateAnomaliesCount: dateAnomalies.length,
    dateAnomalies,
    resultAwaitedCount: resultAwaitedTargets.length,
    resultAwaitedTargets,
    records
  };
}

/**
 * Enriches a notification object with independent applicationStatus, examStatus,
 * resultStatus, formatted date strings, Admin review consistency flags,
 * CTA visibility controls, and preserved original source dates.
 *
 * @param {Object} notif
 * @param {Object} [todayObj=getKolkataToday()]
 * @param {Object} [options={}]
 * @returns {Object}
 */
export function enrichNotificationWithDateStatus(notif, todayObj = getKolkataToday(), options = {}) {
  if (!notif) return null;

  const lang = normalizeLanguage(options.lang ?? notif.lang);
  const openInput = notif.openingDate || notif.applicationStartDate || '';
  const closeInput = notif.closingDate || notif.applicationEndDate || '';

  const appStatus = calculateApplicationStatus(openInput, closeInput, todayObj, {
    extendedClosingDate: notif.extendedClosingDate || notif.extendedLastDate || notif.revisedClosingDate || '',
    isExtensionVerified: notif.isExtensionVerified,
    extensionVerified: notif.extensionVerified,
    corrigendumVerified: notif.corrigendumVerified,
    lang
  });
  const examStatus = calculateExamStatus(notif.examDate, todayObj, { lang });
  const interviewCandidate = notif.interviewDate || notif.walkInDate || (isInterviewOrScheduleText(notif.examDate) ? notif.examDate : '');
  const interviewStatus = calculateInterviewStatus(interviewCandidate, todayObj, { lang });
  const selectionStatus = calculateSelectionStatus(notif.documentVerificationDate || notif.dvDate || notif.selectionDate || notif.counsellingDate, todayObj, { lang });
  const resultStatus = calculateResultStatus(notif, todayObj, { lang });
  const dateConsistency = evaluateNotificationDateConsistency(notif, appStatus, examStatus, resultStatus, todayObj, { lang });

  const active = isNotificationActive(notif, todayObj);
  const isExpired = !active;

  const formattedOpeningDate = formatDisplayDate(openInput, { lang });
  const effectiveClosingRaw = appStatus.hasExtendedDeadline && appStatus.effectiveClosingDate
    ? appStatus.effectiveClosingDate
    : closeInput;
  const formattedClosingDate = formatDisplayDate(effectiveClosingRaw, { lang });
  const formattedOriginalClosingDate = formatDisplayDate(notif.originalClosingDate || closeInput, { lang });
  const formattedExamDate = formatDisplayDate(notif.examDate, { lang });
  const formattedAdmitCardDate = formatDisplayDate(notif.admitCardDate, { lang });
  const formattedResultDate = formatDisplayDate(notif.resultDate || notif.resultPublishedAt, { lang });
  const lastVerifiedAt = notif.lastVerifiedAt || notif.evidenceVerifiedAt || notif.updatedAt || null;
  const formattedLastVerifiedAt = formatIstTimestamp(lastVerifiedAt, lang);
  const formattedInterviewDate = formatDisplayDate(notif.interviewDate || notif.walkInDate, { lang });
  const formattedDvDate = formatDisplayDate(notif.documentVerificationDate || notif.dvDate || notif.selectionDate || notif.counsellingDate, { lang });
  const formattedNotificationDate = formatDisplayDate(notif.notificationDate || notif.sourcePublishedAt || openInput, { lang });

  const hasValidApplyUrl = isSafeHttpUrl(notif.applyLink);
  const applyUrlPolicy = notif.applyLink
    ? evaluateDirectApplyUrlPolicy(notif.applyLink)
    : { valid: false, reason: 'APPLY_LINK:MISSING_URL', isGeneric: false };
  const isQuarantined = Boolean(
    notif.isQuarantined ||
    notif.quarantined ||
    notif.status === 'quarantined' ||
    notif.ingestionStatus === 'quarantined' ||
    notif.trustStatus === 'quarantined'
  );
  const isPublished = Boolean(
    notif.published !== false &&
    notif.isPublished !== false &&
    notif.status !== 'draft' &&
    notif.status !== 'rejected' &&
    notif.status !== 'archived' &&
    notif.ingestionStatus !== 'pending_review' &&
    notif.ingestionStatus !== 'update_review_pending' &&
    notif.ingestionStatus !== 'merging_corrigendum' &&
    notif.ingestionStatus !== 'merged_corrigendum' &&
    notif.ingestionStatus !== 'archived' &&
    notif.ingestionStatus !== 'draft' &&
    notif.ingestionStatus !== 'rejected'
  );
  const isGenericNoticeUrl = Boolean(notif.detailsLink && isGenericNoticeListingUrl(notif.detailsLink));
  const isGenericApplyUrl = Boolean(notif.applyLink && !applyUrlPolicy.valid);

  const hasSourceIntegrityIssue = Boolean(
    notif.hasSourceIntegrityIssue === true ||
    notif.sourceIntegrityVerified !== true ||
    notif.needsOfficialSource === true ||
    notif.isThirdParty === true ||
    notif.sourceType === 'third_party' ||
    notif.isHistoricalCycle === true ||
    notif.status === 'under_review' ||
    notif.evidenceClassification === 'NEEDS_OFFICIAL_SOURCE' ||
    notif.evidenceClassification === 'NEEDS_REVIEW_DISABLED' ||
    notif.evidenceClassification === 'OFFICIAL_CALENDAR_ONLY' ||
    notif.evidenceClassification === 'OLD_RECRUITMENT_CYCLE' ||
    notif.evidenceClassification === 'HISTORICAL_CYCLE' ||
    isGenericNoticeUrl ||
    isGenericApplyUrl
  );

  const hasOpeningDate = Boolean(openInput && String(openInput).trim().length > 0);
  const hasClosingDate = Boolean(closeInput && String(closeInput).trim().length > 0);
  const hasValidApplicationDates = Boolean(
    appStatus.status !== 'INVALID' &&
    !appStatus.isInvalid &&
    hasOpeningDate &&
    hasClosingDate &&
    !dateConsistency.issues.includes('MISSING_OPENING_DATE') &&
    !dateConsistency.issues.includes('INVALID_OPENING_DATE') &&
    !dateConsistency.issues.includes('MISSING_CLOSING_DATE') &&
    !dateConsistency.issues.includes('INVALID_CLOSING_DATE') &&
    !dateConsistency.issues.includes('CLOSING_BEFORE_OPENING')
  );

  const resolvedLifecycleMeta = resolveNotificationLifecycleStatus(notif, appStatus, examStatus, resultStatus, todayObj, { lang });
  // Display-only safety override: never label an application "Open" when its exam date
  // is already completed. Keep the underlying lifecycle and dates unchanged for audit;
  // dateConsistency.requiresCtaBlock already disables Apply until an admin verifies it.
  const hasOpenExamDateConflict = dateConsistency.issues.includes('APPLICATION_OPEN_EXAM_COMPLETED');
  const lifecycleMeta = hasOpenExamDateConflict
    ? {
        ...resolvedLifecycleMeta,
        label: lang === 'en' ? '⚠️ Date Verification Required' : '⚠️ தேதி சரிபார்ப்பு தேவை',
        color: '#92400e',
        bg: '#fffbeb',
        border: '#f59e0b'
      }
    : resolvedLifecycleMeta;
  const lifecycleStatus = lifecycleMeta.status;
  const isCancelled = Boolean(
    lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.CANCELLED ||
    notif?.isCancelled === true ||
    notif?.examCancelled === true
  );
  const isPostponed = lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.POSTPONED;
  const isExamResultAwaited = lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.EXAM_COMPLETED_RESULT_AWAITED;
  const examLifecycleStatus = isCancelled
    ? 'EXAM_CANCELLED'
    : (isPostponed
      ? 'EXAM_POSTPONED'
      : (examStatus.isCompleted || isExamResultAwaited || resultStatus.isPublished
        ? 'EXAM_COMPLETED'
        : (examStatus.isUpcoming || examStatus.isToday
          ? 'EXAM_UPCOMING'
          : 'EXAM_DATE_NOT_ANNOUNCED')));
  const resultPending = Boolean(
    !isCancelled &&
    (examLifecycleStatus === 'EXAM_COMPLETED' || isExamResultAwaited) &&
    !resultStatus.isPublished
  );
  const auditClassification = classifyRecruitmentAuditStatus(notif, todayObj, {
    lang,
    appStatus,
    examStatus,
    resultStatus
  });
  const isActivePublicOpportunity = Boolean(
    !isCancelled &&
    notif.isArchived !== true &&
    !isQuarantined &&
    isPublished &&
    notif.isVerified !== false &&
    resultStatus.isPublished !== true &&
    (
      auditClassification === RECRUITMENT_AUDIT_STATUS.APPLICATION_OPEN ||
      auditClassification === RECRUITMENT_AUDIT_STATUS.UPCOMING_EXAM ||
      lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_UPCOMING ||
      lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.POSTPONED
    )
  );
  const isApplicationArchived = Boolean(
    notif.isArchived === true ||
    (notif.isArchived !== false && (lifecycleStatus === NOTIFICATION_LIFECYCLE_STATUS.APPLICATION_CLOSED || isCancelled))
  );

  // Unified Active Application & Apply CTA eligibility predicate (single source of truth)
  const isActiveApplication = Boolean(
    appStatus.isOpen === true &&
    appStatus.isExpired !== true &&
    !isCancelled &&
    !isPostponed &&
    notif.isArchived !== true &&
    !isQuarantined &&
    isPublished &&
    notif.isVerified !== false &&
    notif.isThirdParty !== true &&
    notif.sourceType !== 'third_party' &&
    notif.sourceIntegrityVerified === true &&
    notif.applicationDatesVerified === true &&
    notif.hasSourceIntegrityIssue !== true &&
    !hasSourceIntegrityIssue &&
    hasValidApplyUrl &&
    !isGenericApplyUrl &&
    !dateConsistency.requiresCtaBlock &&
    notif.evidenceClassification !== 'NEEDS_OFFICIAL_SOURCE' &&
    notif.evidenceClassification !== 'NEEDS_REVIEW_DISABLED' &&
    notif.evidenceClassification !== 'OFFICIAL_CALENDAR_ONLY' &&
    notif.evidenceClassification !== 'OLD_RECRUITMENT_CYCLE' &&
    notif.evidenceClassification !== 'HISTORICAL_CYCLE' &&
    hasValidApplicationDates
  );
  const canShowApplyCta = isActiveApplication;

  let applyCtaState = 'UNAVAILABLE';
  if (isQuarantined) {
    applyCtaState = 'QUARANTINED_DISABLED';
  } else if (canShowApplyCta) {
    applyCtaState = 'ACTIVE';
  } else if (appStatus.isExpired || appStatus.status === 'CLOSED') {
    applyCtaState = 'CLOSED';
  } else if (
    dateConsistency.requiresCtaBlock ||
    appStatus.isInvalid ||
    hasSourceIntegrityIssue ||
    !hasValidApplicationDates ||
    notif.applicationDatesVerified !== true ||
    notif.isVerified === false
  ) {
    applyCtaState = 'NEEDS_REVIEW_DISABLED';
  } else if (appStatus.status === 'NOT_STARTED') {
    applyCtaState = 'NOT_STARTED';
  }

  const isClosingSoon = Boolean(
    appStatus.isOpen &&
    !appStatus.isExpired &&
    appStatus.daysRemaining !== null &&
    appStatus.daysRemaining <= 5 &&
    appStatus.daysRemaining >= 0
  );
  const needsDateVerification = Boolean(
    dateConsistency.needsAdminReview ||
    appStatus.isInvalid ||
    examStatus.isInvalid ||
    interviewStatus.isInvalid ||
    examStatus.isFutureMonth ||
    examStatus.isDatePending ||
    interviewStatus.isDatePending ||
    (appStatus.hasMissingDeadline && !active)
  );

  // Preserve original source dates & audit history without mutating source inputs
  const firstPrevClosing = Array.isArray(notif.revisionHistory) && notif.revisionHistory.length > 0
    ? (notif.revisionHistory[0]?.previousValues?.closingDate || '')
    : '';
  const originalDates = {
    openingDate: notif.originalOpeningDate || openInput || '',
    closingDate: notif.originalClosingDate || firstPrevClosing || closeInput || '',
    examDate: notif.originalExamDate || notif.examDate || '',
    interviewDate: notif.originalInterviewDate || notif.interviewDate || notif.walkInDate || ''
  };

  const stageTimeline = calculateRecruitmentStageTimeline(notif, todayObj, { lang });
  if (hasOpenExamDateConflict) {
    stageTimeline.overallStageLabel = lang === 'en'
      ? 'Date Verification Required'
      : 'தேதி சரிபார்ப்பு தேவை';
  }

  const adminVerificationStatus = resolveNotificationAdminStatus({
    ...notif,
    appStatus,
    examStatus,
    dateConsistency,
    isQuarantined,
    isPublished,
    hasValidApplyUrl,
    hasValidApplicationDates,
    isGenericNoticeUrl,
    isGenericApplyUrl,
    hasSourceIntegrityIssue,
    canShowApplyCta,
    applyCtaState
  }, { lang });

  return {
    ...notif,
    lang,
    applicationStatus: appStatus.status,
    examStatusCode: examStatus.status,
    interviewStatusCode: interviewStatus.status,
    resultStatusCode: resultStatus.status,
    appStatus,
    examStatus,
    interviewStatus: stageTimeline.interviewStatus,
    selectionStatus,
    resultStatus,
    dateConsistency,
    needsAdminReview: dateConsistency.needsAdminReview,
    needsDateVerification,
    hasSourceIntegrityIssue,
    isGenericNoticeUrl,
    isGenericApplyUrl,
    canShowApplyCta,
    applyCtaState,
    adminVerificationStatus,
    hasVerifiedReferenceApplyUrl: hasValidApplyUrl && appStatus.status === 'CLOSED',
    originalDates,
    revisionHistory: Array.isArray(notif.revisionHistory) ? notif.revisionHistory : [],
    formattedOpeningDate,
    formattedClosingDate,
    formattedOriginalClosingDate,
    formattedExamDate,
    formattedAdmitCardDate,
    formattedResultDate,
    lastVerifiedAt,
    formattedLastVerifiedAt,
    formattedInterviewDate,
    formattedDvDate,
    formattedNotificationDate,
    // Canonical 7-Status Notification Lifecycle, 7-Category Audit Classification & Explicit Exam Lifecycle
    lifecycleStatus,
    lifecycleMeta,
    auditClassification,
    examLifecycleStatus,
    resultPending,
    resultAwaitedStatus: resultPending ? 'RESULT_AWAITED' : '',
    isActivePublicOpportunity,
    isExamResultAwaited,
    isApplicationArchived,
    isPostponed,
    isCancelled,
    verifiedResultUrl: resultStatus.isPublished ? resultStatus.resultLink : '',
    // Stage-based Timeline and Milestones
    stageTimeline,
    stages: stageTimeline.examStages,
    timeline: stageTimeline.timeline,
    nextImportantEvent: stageTimeline.nextImportantEvent,
    overallStageCode: stageTimeline.overallStageCode,
    overallStageLabel: stageTimeline.overallStageLabel,
    prelimsStatus: stageTimeline.prelimsStatus,
    mainsStatus: stageTimeline.mainsStatus,
    isMultiStage: stageTimeline.examStages.isMultiStage,
    isInterviewApplicable: stageTimeline.isInterviewApplicable,
    // Unified Lifecycle and Classification flags
    isNotificationActive: active,
    isExpired,
    isClosingSoon: Boolean(
      isClosingSoon &&
      isActiveApplication
    ),
    isActiveApplication,
    isUpcomingApplication: Boolean(
      appStatus.status === 'NOT_STARTED' &&
      appStatus.isUpcoming &&
      !appStatus.isInvalid &&
      !appStatus.isExpired &&
      !isCancelled &&
      !isQuarantined &&
      isPublished
    ),
    isUpcomingExam: examStatus.isUpcoming || examStatus.isToday || Boolean(stageTimeline.mainsStatus && (stageTimeline.mainsStatus.isUpcoming || stageTimeline.mainsStatus.isToday)),
    isUpcomingInterview: Boolean((stageTimeline.interviewStatus?.isUpcoming || stageTimeline.interviewStatus?.isToday) && stageTimeline.isInterviewApplicable),
    isApplicationClosed: appStatus.isExpired,
    isExamCompleted: examStatus.isCompleted,
    isInterviewCompleted: Boolean(stageTimeline.interviewStatus?.isCompleted),
    isResultPublished: resultStatus.isPublished
  };
}

const ADMIN_STATUS_STYLE_MAP = Object.freeze({
  PUBLISHED_VERIFIED: { bg: '#dcfce7', color: '#15803d', border: '#86efac' },
  OFFICIAL_SOURCE_MISSING: { bg: '#fef3c7', color: '#92400e', border: '#f59e0b' },
  DIRECT_APPLY_LINK_MISSING: { bg: '#ffedd5', color: '#9a3412', border: '#fb923c' },
  DATE_CORRECTION_NEEDED: { bg: '#fee2e2', color: '#b91c1c', border: '#f87171' },
  APPLICATION_CLOSED: { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  AWAITING_ADMIN_APPROVAL: { bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' },
  QUARANTINED_EVIDENCE_REQUIRED: { bg: '#fef2f2', color: '#991b1b', border: '#fca5a5' },
  REJECTED: { bg: '#f8fafc', color: '#64748b', border: '#cbd5e1' }
});

/**
 * Deterministic single-source-of-truth status classifier separating:
 * - Lifecycle queue state (pending_review, quarantined, rejected, published)
 * - Published verification & remediation state (Published & Verified vs
 *   Official Source Missing / Direct Apply Link Missing / Date Correction Needed / Application Closed)
 *
 * Strictly read-only and never weakens public canShowApplyCta security predicates.
 */
export function resolveNotificationAdminStatus(notif = {}, options = {}) {
  const lang = normalizeLanguage(options.lang || notif.lang);
  const ui = getNotificationUiLabels(lang);
  const labels = ui.statusLabels || NOTIFICATION_UI_LABELS.en.statusLabels;

  // Allow direct calls with either raw or already-enriched notifications
  const n = notif.appStatus && notif.dateConsistency
    ? notif
    : enrichNotificationWithDateStatus(notif, options.today || getKolkataToday(), { lang });

  const ingestionStatus = String(n.ingestionStatus || 'published').trim().toLowerCase();
  const statusVal = String(n.status || '').trim().toLowerCase();
  const noticeType = String(n.noticeType || '').trim().toLowerCase();
  const isResultNotice = noticeType === 'result_key';
  const isQuarantined = Boolean(
    n.isQuarantined ||
    n.quarantined ||
    statusVal === 'quarantined' ||
    ingestionStatus === 'quarantined' ||
    String(n.quarantineReason || '').trim().length > 0
  );
  const isRejected = Boolean(ingestionStatus === 'rejected' || statusVal === 'rejected');
  const isPendingReview = Boolean(ingestionStatus === 'pending_review');
  const isClosed = Boolean(
    n.appStatus?.isExpired ||
    n.appStatus?.status === 'CLOSED' ||
    statusVal === 'closed' ||
    statusVal === 'expired'
  );

  const detailsUrl = String(n.detailsLink || '').trim();
  const applyUrl = String(n.applyLink || '').trim();
  const applyUrlPolicy = applyUrl
    ? evaluateDirectApplyUrlPolicy(applyUrl)
    : { valid: false, reason: 'APPLY_LINK:MISSING_URL', isGeneric: false };
  const isGenericNoticeUrl = typeof n.isGenericNoticeUrl === 'boolean'
    ? n.isGenericNoticeUrl
    : Boolean(detailsUrl && isGenericNoticeListingUrl(detailsUrl));
  const isGenericApplyUrl = typeof n.isGenericApplyUrl === 'boolean'
    ? n.isGenericApplyUrl
    : Boolean(applyUrl && !applyUrlPolicy.valid);
  const hasValidDetailsUrl = isSafeHttpUrl(detailsUrl);
  const hasValidApplyUrl = typeof n.hasValidApplyUrl === 'boolean'
    ? n.hasValidApplyUrl
    : Boolean(applyUrlPolicy.valid);

  const dateIssues = Array.isArray(n.dateConsistency?.issues) ? n.dateConsistency.issues : [];
  const hasHardDateAnomaly = Boolean(
    !isResultNotice && (
      n.dateConsistency?.requiresCtaBlock ||
      n.appStatus?.isInvalid ||
      dateIssues.includes('EXAM_BEFORE_APPLICATION_CLOSE') ||
      dateIssues.includes('APPLICATION_OPEN_EXAM_COMPLETED') ||
      dateIssues.includes('CLOSING_BEFORE_OPENING') ||
      dateIssues.includes('MISSING_APPLICATION_LAST_DATE') ||
      dateIssues.includes('MISSING_OPENING_DATE') ||
      dateIssues.includes('INVALID_OPENING_DATE') ||
      dateIssues.includes('MISSING_CLOSING_DATE') ||
      dateIssues.includes('INVALID_CLOSING_DATE') ||
      dateIssues.includes('INVALID_EXAM_DATE') ||
      !String(n.openingDate || n.applicationStartDate || '').trim() ||
      !String(n.closingDate || n.applicationEndDate || '').trim()
    )
  );

  const evidenceClass = String(n.evidenceClassification || '').trim();
  const blockedEvidenceClass = [
    'NEEDS_OFFICIAL_SOURCE',
    'NEEDS_REVIEW_DISABLED',
    'OFFICIAL_CALENDAR_ONLY',
    'OLD_RECRUITMENT_CYCLE',
    'HISTORICAL_CYCLE'
  ].includes(evidenceClass);

  const hasOfficialSourceGap = Boolean(
    n.sourceIntegrityVerified !== true ||
    n.needsOfficialSource === true ||
    n.isThirdParty === true ||
    n.sourceType === 'third_party' ||
    n.isHistoricalCycle === true ||
    blockedEvidenceClass ||
    !hasValidDetailsUrl ||
    isGenericNoticeUrl
  );

  const hasDirectApplyGap = Boolean(
    !isResultNotice && (!hasValidApplyUrl || isGenericApplyUrl)
  );

  const hasUnverifiedDatesFlag = Boolean(!isResultNotice && n.applicationDatesVerified !== true);

  // Build explicit secondary diagnostic chips (never conflated into a single opaque label)
  const blockingReasons = [];
  if (hasHardDateAnomaly || (hasUnverifiedDatesFlag && !hasOfficialSourceGap && !hasDirectApplyGap)) {
    blockingReasons.push({
      code: 'DATE_CORRECTION_NEEDED',
      label: labels.DATE_CORRECTION_NEEDED
    });
  }
  if (hasOfficialSourceGap) {
    blockingReasons.push({
      code: 'OFFICIAL_SOURCE_MISSING',
      label: labels.OFFICIAL_SOURCE_MISSING
    });
  }
  if (hasDirectApplyGap) {
    blockingReasons.push({
      code: 'DIRECT_APPLY_LINK_MISSING',
      label: labels.DIRECT_APPLY_LINK_MISSING
    });
  }

  let code = 'OFFICIAL_SOURCE_MISSING';
  const hasFullVerifiedEvidence = Boolean(
    !isQuarantined &&
    !isRejected &&
    !isPendingReview &&
    !isClosed &&
    !hasHardDateAnomaly &&
    !hasOfficialSourceGap &&
    !hasDirectApplyGap &&
    !hasUnverifiedDatesFlag &&
    n.sourceIntegrityVerified === true &&
    n.isVerified !== false &&
    (isResultNotice || n.applicationDatesVerified === true)
  );
  if (isRejected) {
    code = 'REJECTED';
  } else if (isQuarantined) {
    code = 'QUARANTINED_EVIDENCE_REQUIRED';
  } else if (isPendingReview) {
    code = 'AWAITING_ADMIN_APPROVAL';
  } else if (isClosed) {
    code = 'APPLICATION_CLOSED';
  } else if (
    n.canShowApplyCta === true ||
    hasFullVerifiedEvidence ||
    (isResultNotice && !isQuarantined && n.sourceIntegrityVerified === true && !hasOfficialSourceGap)
  ) {
    code = 'PUBLISHED_VERIFIED';
  } else if (hasHardDateAnomaly) {
    code = 'DATE_CORRECTION_NEEDED';
  } else if (hasOfficialSourceGap) {
    code = 'OFFICIAL_SOURCE_MISSING';
  } else if (hasDirectApplyGap) {
    code = 'DIRECT_APPLY_LINK_MISSING';
  } else if (hasUnverifiedDatesFlag) {
    code = 'DATE_CORRECTION_NEEDED';
  }

  const style = ADMIN_STATUS_STYLE_MAP[code] || ADMIN_STATUS_STYLE_MAP.OFFICIAL_SOURCE_MISSING;
  return {
    code,
    label: labels[code] || code,
    bg: style.bg,
    color: style.color,
    border: style.border,
    isVerifiedPublished: code === 'PUBLISHED_VERIFIED',
    needsPublishedReview: ['OFFICIAL_SOURCE_MISSING', 'DIRECT_APPLY_LINK_MISSING', 'DATE_CORRECTION_NEEDED'].includes(code),
    isClosed: code === 'APPLICATION_CLOSED',
    isPendingQueue: code === 'AWAITING_ADMIN_APPROVAL',
    isQuarantined: code === 'QUARANTINED_EVIDENCE_REQUIRED',
    isRejected: code === 'REJECTED',
    blockingReasons,
    verifiedBy: String(n.verifiedBy || '').trim() || null,
    verifiedAt: n.evidenceVerifiedAt || null
  };
}

/**
 * M-2143-2: Pure shared filter & smart-sort engine used by NotificationTables.jsx.
 * - ALWAYS hides explicitly archived records from the default 'all' listing (both autoHideExpired true/false).
 * - Preserves every explicitly selected Admin lifecycle/status filter even when it returns 0 items.
 * - Never resurrects explicitly archived items during the default-view autoHideExpired fallback.
 */
export function filterNotificationsForView(
  enrichedList = [],
  {
    activeCategory = 'all',
    statusFilter = 'all',
    autoHideExpired = false,
    query = '',
    isPublic = false,
    normalizeCategory = (cat) => String(cat || 'all').trim().toLowerCase()
  } = {}
) {
  const safeList = Array.isArray(enrichedList) ? enrichedList : [];
  const trimmedQuery = String(query || '').trim();
  const lowerQuery = trimmedQuery.toLowerCase();

  const isExplicitlyArchivedItem = (item) => Boolean(
    item?.isArchived === true ||
    String(item?.lifecycleStatus || '').trim().toUpperCase() === RECRUITMENT_AUDIT_STATUS.ARCHIVED ||
    String(item?.status || '').trim().toLowerCase() === 'archived'
  );

  const isArchivedFilterMatch = (item) => Boolean(
    isExplicitlyArchivedItem(item) ||
    (
      item?.isArchived !== false &&
      (
        item?.isApplicationArchived ||
        item?.lifecycleStatus === 'APPLICATION_CLOSED' ||
        item?.lifecycleStatus === 'CANCELLED'
      )
    )
  );

  let list = safeList.filter((item) => {
    if (!item) return false;

    // M-2143-4: Strict public view isolation (excludes pending, rejected, quarantined, archived, unverified;
    // keeps active recruitment feed free of RESULT_PUBLISHED while keeping Results Published accessible via results_published).
    if (isPublic && !isNotificationEligibleForPublicView(item, { statusFilter })) {
      return false;
    }

    // Category filter
    if (activeCategory !== 'all') {
      const itemNorm = normalizeCategory(item.category);
      if (itemNorm !== activeCategory) return false;
    }

    // M-2143-2: Default 'all' listing ALWAYS hides explicitly archived records;
    // when autoHideExpired is active, also hide APPLICATION_CLOSED & CANCELLED items
    // while keeping EXAM_COMPLETED_RESULT_AWAITED, RESULT_PUBLISHED, and POSTPONED visible.
    if (statusFilter === 'all') {
      if (isExplicitlyArchivedItem(item)) return false;
      if (
        autoHideExpired &&
        (item.lifecycleStatus === 'APPLICATION_CLOSED' || item.lifecycleStatus === 'CANCELLED')
      ) {
        return false;
      }
    }

    // Status filter (preserves all Admin lifecycle filters & verification buckets strictly)
    if ((statusFilter === 'active_app' || statusFilter === 'active_jobs') && !item.isActiveApplication) return false;
    if (statusFilter === 'upcoming_applications' && !item.isUpcomingApplication && item.lifecycleStatus !== 'APPLICATION_UPCOMING' && item.appStatus?.status !== 'NOT_STARTED') return false;
    if (statusFilter === 'closed_applications' && !item.appStatus?.isExpired && item.lifecycleStatus !== 'APPLICATION_CLOSED') return false;
    if (statusFilter === 'verified_only' && !item.adminVerificationStatus?.isVerifiedPublished) return false;
    if (statusFilter === 'review_needed' && !item.adminVerificationStatus?.needsPublishedReview) return false;
    if (statusFilter === 'upcoming_exams' && item.lifecycleStatus !== 'EXAM_SCHEDULED' && !item.examStatus?.isUpcoming && !item.examStatus?.isToday) return false;
    if (statusFilter === 'exam_completed' && item.examLifecycleStatus !== 'EXAM_COMPLETED' && !item.examStatus?.isCompleted) return false;
    if ((statusFilter === 'results_awaited' || statusFilter === 'results_pending') && item.resultPending !== true && item.lifecycleStatus !== 'EXAM_COMPLETED_RESULT_AWAITED') return false;
    if (statusFilter === 'results_published' && item.lifecycleStatus !== 'RESULT_PUBLISHED' && !item.isResultPublished) return false;
    if (statusFilter === 'postponed' && item.lifecycleStatus !== 'POSTPONED') return false;
    if (statusFilter === 'archived' && !isArchivedFilterMatch(item)) return false;
    if (
      statusFilter === 'app_closed' &&
      item.lifecycleStatus !== 'APPLICATION_CLOSED' &&
      item.lifecycleStatus !== 'CANCELLED' &&
      !item.isApplicationArchived &&
      !item.adminVerificationStatus?.isClosed &&
      !item.appStatus?.isExpired
    ) {
      return false;
    }
    if (statusFilter === 'updates') {
      const hasUpdateKeywords = `${item.service || ''} ${item.importantDetails || ''}`.toLowerCase();
      const isUpdate = Boolean(
        item.resultStatus?.isPublished ||
        item.lifecycleStatus === 'EXAM_COMPLETED_RESULT_AWAITED' ||
        (!isPublic && item.lifecycleStatus === 'RESULT_PUBLISHED') ||
        item.admitCardDate ||
        item.admitCardUrl ||
        item.answerKeyDate ||
        item.answerKeyUrl ||
        hasUpdateKeywords.includes('result') ||
        hasUpdateKeywords.includes('admit') ||
        hasUpdateKeywords.includes('hall ticket') ||
        hasUpdateKeywords.includes('answer key') ||
        item.examStatus?.isCompleted
      );
      if (!isUpdate) return false;
    }

    // Search query filter
    if (trimmedQuery) {
      const matchText = `${item.service || ''} ${item.organization || ''} ${item.postName || ''} ${item.qualification || ''} ${item.importantDetails || ''} ${item.category || ''} ${item.formattedExamDate || ''} ${item.formattedClosingDate || ''}`.toLowerCase();
      if (!matchText.includes(lowerQuery)) return false;
    }

    return true;
  });

  // M-2143-2: Fallback ONLY applies to the default 'all' view when autoHideExpired hid all non-archived items.
  // NEVER override an explicitly selected lifecycle/status filter and NEVER resurface explicitly archived or disallowed public records!
  if (list.length === 0 && !trimmedQuery && autoHideExpired && statusFilter === 'all') {
    list = safeList.filter((item) => {
      if (!item || isExplicitlyArchivedItem(item)) return false;
      if (isPublic && !isNotificationEligibleForPublicView(item, { statusFilter })) return false;
      if (activeCategory !== 'all') {
        return normalizeCategory(item.category) === activeCategory;
      }
      return true;
    });
  }

  return [...list].sort((a, b) => {
    if (Boolean(a.appStatus?.isOpen) && Boolean(b.appStatus?.isOpen)) {
      return (a.appStatus?.daysRemaining || 999) - (b.appStatus?.daysRemaining || 999);
    }
    if (Boolean(a.appStatus?.isOpen) !== Boolean(b.appStatus?.isOpen)) {
      return a.appStatus?.isOpen ? -1 : 1;
    }
    if (Boolean(a.examStatus?.isUpcoming) && Boolean(b.examStatus?.isUpcoming)) {
      return (a.examStatus?.daysRemaining || 999) - (b.examStatus?.daysRemaining || 999);
    }
    if (Boolean(a.examStatus?.isUpcoming) !== Boolean(b.examStatus?.isUpcoming)) {
      return a.examStatus?.isUpcoming ? -1 : 1;
    }
    return (b.updatedAt ? new Date(b.updatedAt) : 0) - (a.updatedAt ? new Date(a.updatedAt) : 0);
  });
}
