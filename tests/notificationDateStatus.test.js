import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getKolkataToday,
  calculateApplicationStatus,
  calculateExamStatus,
  enrichNotificationWithDateStatus
} from '../src/utils/notificationDateHelper.js';

const today = getKolkataToday(new Date('2026-12-19T06:30:00.000Z'));

test('application remains open on the official closing date and closes the next day', () => {
  const lastDay = calculateApplicationStatus('01-12-2026', '19-12-2026', today, { lang: 'en' });
  const nextDay = calculateApplicationStatus('01-12-2026', '18-12-2026', today, { lang: 'en' });

  assert.equal(lastDay.status, 'OPEN');
  assert.equal(lastDay.isOpen, true);
  assert.equal(lastDay.daysRemaining, 0);
  assert.equal(nextDay.status, 'CLOSED');
  assert.equal(nextDay.isExpired, true);
});

test('an exam is completed only after its final scheduled date', () => {
  const todayExam = calculateExamStatus('19-12-2026', today, { lang: 'en' });
  const completed = calculateExamStatus('18-12-2026', today, { lang: 'en' });
  const upcoming = calculateExamStatus('20-12-2026', today, { lang: 'en' });

  assert.equal(todayExam.status, 'TODAY');
  assert.equal(todayExam.isCompleted, false);
  assert.equal(completed.status, 'COMPLETED');
  assert.equal(completed.isCompleted, true);
  assert.equal(upcoming.status, 'UPCOMING');
  assert.equal(upcoming.isUpcoming, true);
});

test('a past exam date combined with an open application blocks the Apply CTA for review', () => {
  const result = enrichNotificationWithDateStatus({
    service: 'Synthetic recruitment notice',
    openingDate: '01-12-2026',
    closingDate: '31-12-2026',
    examDate: '18-12-2026',
    applyLink: 'https://example.gov.in/apply'
  }, today, { lang: 'en' });

  assert.equal(result.appStatus.status, 'OPEN');
  assert.equal(result.examStatus.status, 'COMPLETED');
  assert.ok(result.dateConsistency.issues.includes('APPLICATION_OPEN_EXAM_COMPLETED'));
  assert.equal(result.canShowApplyCta, false);
  assert.equal(result.applyCtaState, 'NEEDS_REVIEW_DISABLED');
});

test('missing application deadline never enables Apply CTA', () => {
  const result = enrichNotificationWithDateStatus({
    service: 'Synthetic incomplete notice',
    openingDate: '01-12-2026',
    closingDate: '',
    examDate: '20-02-2027',
    applyLink: 'https://example.gov.in/apply'
  }, today, { lang: 'en' });

  assert.equal(result.appStatus.hasMissingDeadline, true);
  assert.equal(result.canShowApplyCta, false);
});

test('Kolkata date boundary changes at midnight IST, not UTC midnight', () => {
  const beforeMidnightIst = getKolkataToday(new Date('2026-12-18T18:29:59.999Z'));
  const atMidnightIst = getKolkataToday(new Date('2026-12-18T18:30:00.000Z'));

  assert.equal(beforeMidnightIst.isoDate, '2026-12-18');
  assert.equal(atMidnightIst.isoDate, '2026-12-19');
});

test('impossible calendar dates are rejected instead of rolling into another month', () => {
  const impossible = calculateApplicationStatus('01-02-2026', '31-02-2026', today, { lang: 'en' });
  assert.equal(impossible.status, 'INVALID_DATE');
  assert.equal(impossible.isOpen, false);
  assert.equal(impossible.isExpired, false);
});

test('date-only input formats are interpreted consistently in IST calendar dates', () => {
  const iso = calculateExamStatus('2026-12-20', today, { lang: 'en' });
  const dmy = calculateExamStatus('20-12-2026', today, { lang: 'en' });
  const named = calculateExamStatus('20 Dec 2026', today, { lang: 'en' });

  assert.equal(iso.status, 'UPCOMING');
  assert.equal(dmy.status, iso.status);
  assert.equal(named.status, iso.status);
  assert.equal(dmy.displayDate, iso.displayDate);
  assert.equal(named.displayDate, iso.displayDate);
});


test('an unverified deadline extension never keeps an expired application open', () => {
  const result = enrichNotificationWithDateStatus({
    service: 'Synthetic unverified extension',
    openingDate: '01-12-2026',
    closingDate: '10-12-2026',
    extendedClosingDate: '31-12-2026',
    isExtensionVerified: false,
    applyLink: 'https://example.gov.in/apply'
  }, today, { lang: 'en' });

  assert.equal(result.appStatus.status, 'CLOSED');
  assert.equal(result.appStatus.hasUnverifiedExtension, true);
  assert.equal(result.canShowApplyCta, false);
  assert.equal(result.applyCtaState, 'CLOSED');
});

test('a verified official deadline extension is used for application status', () => {
  const result = enrichNotificationWithDateStatus({
    service: 'Synthetic verified extension',
    openingDate: '01-12-2026',
    closingDate: '10-12-2026',
    extendedClosingDate: '31-12-2026',
    isExtensionVerified: true,
    extensionVerified: true,
    corrigendumVerified: true,
    applyLink: 'https://example.gov.in/apply'
  }, today, { lang: 'en' });

  assert.equal(result.appStatus.status, 'OPEN');
  assert.equal(result.appStatus.hasExtendedDeadline, true);
  assert.equal(result.formattedClosingDate, '31-12-2026');
  assert.equal(result.canShowApplyCta, true);
});

test('a multi-date exam schedule remains upcoming until its final listed date passes', () => {
  const beforeFinalDate = calculateExamStatus('10-12-2026 & 22-12-2026', today, { lang: 'en' });
  const afterFinalDate = calculateExamStatus('10-12-2026 & 18-12-2026', today, { lang: 'en' });

  assert.equal(beforeFinalDate.status, 'UPCOMING');
  assert.equal(beforeFinalDate.isCompleted, false);
  assert.equal(afterFinalDate.status, 'COMPLETED');
  assert.equal(afterFinalDate.isCompleted, true);
});


test('an unverified extension pauses Apply even while the original deadline is still active', () => {
  const result = enrichNotificationWithDateStatus({
    service: 'Synthetic unverified future extension',
    openingDate: '01-12-2026',
    closingDate: '31-12-2026',
    extendedClosingDate: '15-01-2027',
    isExtensionVerified: false,
    applyLink: 'https://example.gov.in/apply'
  }, today, { lang: 'en' });

  assert.equal(result.appStatus.status, 'OPEN');
  assert.equal(result.appStatus.hasUnverifiedExtension, true);
  assert.equal(result.dateConsistency.requiresCtaBlock, true);
  assert.equal(result.canShowApplyCta, false);
  assert.equal(result.applyCtaState, 'NEEDS_REVIEW_DISABLED');
});


test('manual date-combination verification cannot bypass an unverified deadline extension', () => {
  const result = enrichNotificationWithDateStatus({
    service: 'Synthetic override bypass attempt',
    openingDate: '01-12-2026',
    closingDate: '31-12-2026',
    extendedClosingDate: '15-01-2027',
    isExtensionVerified: false,
    dateCombinationVerified: true,
    applyLink: 'https://example.gov.in/apply'
  }, today, { lang: 'en' });

  assert.equal(result.dateConsistency.issues.includes('UNVERIFIED_DEADLINE_EXTENSION'), true);
  assert.equal(result.dateConsistency.needsAdminReview, true);
  assert.equal(result.canShowApplyCta, false);
  assert.equal(result.applyCtaState, 'NEEDS_REVIEW_DISABLED');
});
