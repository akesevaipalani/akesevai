import { ExternalLink, ShieldAlert } from 'lucide-react';
import {
  enrichNotificationWithDateStatus,
  getKolkataToday,
  getNotificationUiLabels,
  isSafeHttpsUrl,
  normalizeLanguage,
  resolveSafeNotificationCardLink
} from '../utils/notificationDateHelper';

export default function NotificationCard({ notification, lang }) {
  if (!notification) return null;

  const resolvedLang = normalizeLanguage(lang ?? notification.lang);
  const ui = getNotificationUiLabels(resolvedLang);
  const Icon = notification.icon;
  const today = getKolkataToday();
  const enriched = enrichNotificationWithDateStatus(notification, today, { lang: resolvedLang });
  const { appStatus, examStatus, resultStatus, dateConsistency } = enriched;

  // Hide closed applications from the public feed immediately; database deletion
  // happens separately after the 10-day grace period and strict safety checks.
  if (appStatus.isExpired) return null;

  const formattedClosingDate = enriched.formattedClosingDate;
  const formattedExamDate = enriched.formattedExamDate;

  const title = notification.service || notification.title || 'Official Notification';
  const org = notification.organization || notification.english || 'Government of India / Tamil Nadu';
  // M-204 / L-221: Strictly separate Apply CTA resolution from Official Details link resolution;
  // only valid HTTPS URLs become clickable and unverified applyLink NEVER falls back as detailsLink.
  const applyLinkResolution = enriched.canShowApplyCta
    ? resolveSafeNotificationCardLink(notification, enriched)
    : { href: '', isClickable: false };
  const detailsLinkResolution = resolveSafeNotificationCardLink(notification, { ...enriched, canShowApplyCta: false });
  const canRenderApplyAnchor = Boolean(enriched.canShowApplyCta && applyLinkResolution.isClickable);
  const safeLinkHref = canRenderApplyAnchor ? applyLinkResolution.href : detailsLinkResolution.href;
  const hasSafeLink = canRenderApplyAnchor ? applyLinkResolution.isClickable : detailsLinkResolution.isClickable;
  const nonApplyLabel = appStatus.isExpired
    ? ui.cardClosedRefLink
    : (enriched.applyCtaState === 'NEEDS_REVIEW_DISABLED' && enriched.adminVerificationStatus?.label
      ? enriched.adminVerificationStatus.label
      : (enriched.needsAdminReview ? ui.cardReviewRefLink : ui.cardOfficialRefLink));

  return (
    <article
      className="notification-card govt-notification-card"
      data-lang={resolvedLang}
      data-app-status={enriched.applicationStatus}
      data-exam-status={enriched.examStatusCode}
      data-result-status={enriched.resultStatusCode}
      data-lifecycle-status={enriched.lifecycleStatus}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
        {Icon ? (
          <span className="notification-icon"><Icon size={20} /></span>
        ) : (
          <span className="notification-label" style={{ background: '#dbeafe', color: '#1d4ed8' }}>{ui.govNotificationBadge}</span>
        )}
        <span
          style={{
            fontSize: '11px',
            fontWeight: 800,
            padding: '3px 8px',
            borderRadius: '12px',
            background: enriched.lifecycleMeta?.bg || appStatus.tagBg,
            color: enriched.lifecycleMeta?.color || appStatus.tagColor,
            border: `1px solid ${enriched.lifecycleMeta?.border || appStatus.tagBorder}`
          }}
        >
          {enriched.lifecycleMeta?.label || appStatus.label}
        </span>
      </div>

      <h3 style={{ fontSize: '15px', fontWeight: 800, margin: '4px 0 6px', color: '#0f172a' }}>{title}</h3>
      <p style={{ fontSize: '12px', color: '#64748b', margin: '0 0 10px' }}>{org}</p>

      {/* Date Tiles */}
      {(notification.notificationDate || notification.sourcePublishedAt || notification.openingDate || notification.closingDate || notification.extendedClosingDate || notification.examDate) && (
        <div style={{ display: 'grid', gap: '4px', fontSize: '11.5px', background: '#f8fafc', padding: '8px 10px', borderRadius: '8px', margin: '8px 0' }}>
          {(notification.notificationDate || notification.sourcePublishedAt) && enriched.formattedNotificationDate && (
            <div style={{ color: '#475569', fontWeight: 600 }}>
              {ui.cardPublishedPrefix || ui.publishedPrefix} {enriched.formattedNotificationDate}
            </div>
          )}
          {notification.openingDate && enriched.formattedOpeningDate && (
            <div style={{ color: '#0369a1', fontWeight: 700 }}>
              {ui.cardOpeningPrefix || '🟢 Opening:'} {enriched.formattedOpeningDate}
            </div>
          )}
          {(notification.closingDate || notification.extendedClosingDate) && (
            <div style={{ color: appStatus.tagColor, fontWeight: 700 }}>
              {ui.cardClosingPrefix} {formattedClosingDate} ({appStatus.countdown})
            </div>
          )}
          {notification.admitCardDate && (
            <div style={{ color: '#0369a1', fontWeight: 700 }}>
              {ui.admitCardDateLabel} {enriched.formattedAdmitCardDate || notification.admitCardDate}
            </div>
          )}
          {notification.examDate && (
            <div style={{ color: examStatus.tagColor, fontWeight: 700 }}>
              {ui.cardExamPrefix} {formattedExamDate} ({examStatus.countdown})
            </div>
          )}
          <div style={{ color: resultStatus.tagColor, fontWeight: 700, display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <span>{ui.cardResultPrefix} {resultStatus.label}{enriched.isResultPublished && enriched.formattedResultDate ? ` (${enriched.formattedResultDate})` : ''}</span>
            {enriched.isResultPublished && enriched.verifiedResultUrl && isSafeHttpsUrl(enriched.verifiedResultUrl) && (
              <a href={enriched.verifiedResultUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#15803d', textDecoration: 'underline' }}>
                {ui.viewResultLink}
              </a>
            )}
          </div>
          {enriched.formattedLastVerifiedAt && (
            <div style={{ color: '#64748b', fontSize: '10.5px', fontWeight: 600 }}>
              {ui.lastVerifiedLabel} {enriched.formattedLastVerifiedAt}
            </div>
          )}
        </div>
      )}

      {enriched.needsAdminReview && dateConsistency?.warnings?.length > 0 && (
        <div
          role="alert"
          style={{
            background: '#fffbeb',
            border: '1px solid #f59e0b',
            color: '#92400e',
            padding: '6px 8px',
            borderRadius: '8px',
            fontSize: '11px',
            fontWeight: 700,
            margin: '6px 0',
            display: 'flex',
            gap: '6px',
            alignItems: 'flex-start'
          }}
        >
          <ShieldAlert size={14} color="#d97706" style={{ flexShrink: 0, marginTop: '1px' }} />
          <span>{dateConsistency.warnings[0]}</span>
        </div>
      )}

      {notification.text && <small style={{ display: 'block', color: '#64748b', margin: '6px 0' }}>{notification.text}</small>}

      {canRenderApplyAnchor ? (
        <a className="card-link" href={safeLinkHref} target="_blank" rel="noopener noreferrer" style={{ marginTop: '8px' }}>
          {ui.applyNowCardLink} <ExternalLink size={14} />
        </a>
      ) : hasSafeLink ? (
        <a
          className="card-link"
          href={safeLinkHref}
          target="_blank"
          rel="noopener noreferrer"
          style={{ marginTop: '8px', color: '#475569' }}
        >
          {nonApplyLabel}{' '}
          <ExternalLink size={14} />
        </a>
      ) : (
        <span
          className="card-link"
          aria-disabled="true"
          data-unsafe-link-blocked="true"
          style={{ marginTop: '8px', color: '#64748b', cursor: 'not-allowed', opacity: 0.85, textDecoration: 'none' }}
        >
          {nonApplyLabel}
        </span>
      )}
    </article>
  );
}
