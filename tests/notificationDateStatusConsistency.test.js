import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enrichNotificationWithDateStatus,
  calculateApplicationStatus,
  calculateExamStatus,
  getKolkataToday,
  toKolkataIsoDate
} from '../src/utils/notificationDateHelper.js';

const today = getKolkataToday(new Date('2026-12-19T06:30:00.000Z'));

test('application open while exam is completed requires admin review and blocks Apply CTA', () => {
  const notification = enrichNotificationWithDateStatus({
    id: 'status-conflict-1',
    openingDate: '2026-11-01',
    closingDate: '2027-01-15',
    examDate: '2026-12-01',
    applyLink: 'https://apply.example.gov.in/form'
  }, today, { lang: 'en' });

  assert.equal(notification.appStatus.status, 'OPEN');
  assert.equal(notification.examStatus.status, 'COMPLETED');
  assert.ok(notification.dateConsistency.issues.includes('APPLICATION_OPEN_EXAM_COMPLETED'));
  assert.equal(notification.needsAdminReview, true);
  assert.equal(notification.canShowApplyCta, false);
  assert.equal(notification.applyCtaState, 'NEEDS_REVIEW_DISABLED');
});

test('application closed with completed exam is not flagged as an open-application conflict', () => {
  const notification = enrichNotificationWithDateStatus({
    id: 'status-coherent-1',
    openingDate: '2026-10-01',
    closingDate: '2026-11-15',
    examDate: '2026-12-01',
    applyLink: 'https://apply.example.gov.in/form'
  }, today, { lang: 'en' });

  assert.equal(notification.appStatus.status, 'CLOSED');
  assert.equal(notification.examStatus.status, 'COMPLETED');
  assert.equal(notification.dateConsistency.issues.includes('APPLICATION_OPEN_EXAM_COMPLETED'), false);
  assert.equal(notification.canShowApplyCta, false);
});

test('exam scheduled before application deadline is flagged for review and blocks Apply CTA', () => {
  const notification = enrichNotificationWithDateStatus({
    id: 'status-chronology-conflict',
    openingDate: '2026-11-01',
    closingDate: '2027-01-15',
    examDate: '2026-12-01',
    applyLink: 'https://apply.example.gov.in/form'
  }, today, { lang: 'en' });

  assert.ok(notification.dateConsistency.issues.includes('EXAM_BEFORE_APPLICATION_CLOSE'));
  assert.equal(notification.needsAdminReview, true);
  assert.equal(notification.canShowApplyCta, false);
  assert.equal(notification.applyCtaState, 'NEEDS_REVIEW_DISABLED');
});

test('Tamil locale shows Tamil date-conflict warnings and status labels', () => {
  const notification = enrichNotificationWithDateStatus({
    id: 'status-tamil-conflict',
    openingDate: '2026-11-01',
    closingDate: '2027-01-15',
    examDate: '2026-12-01',
    applyLink: 'https://apply.example.gov.in/form'
  }, today, { lang: 'ta' });

  assert.equal(notification.appStatus.status, 'OPEN');
  assert.match(notification.appStatus.label, /விண்ணப்பம்/);
  assert.ok(notification.dateConsistency.issues.includes('EXAM_BEFORE_APPLICATION_CLOSE'));
  assert.ok(notification.dateConsistency.warnings.some((warning) => warning.includes('நிர்வாக') || warning.includes('தேதி')));
  assert.equal(notification.needsAdminReview, true);
  assert.equal(notification.canShowApplyCta, false);
  assert.equal(notification.applyCtaState, 'NEEDS_REVIEW_DISABLED');
});


test('application opening and closing dates are inclusive in IST', () => {
  const openingDay = getKolkataToday(new Date('2026-12-19T06:30:00.000Z'));
  const closingDay = getKolkataToday(new Date('2026-12-20T06:30:00.000Z'));
  const afterClosingDay = getKolkataToday(new Date('2026-12-21T06:30:00.000Z'));

  assert.equal(calculateApplicationStatus('2026-12-19', '2026-12-20', openingDay).status, 'OPEN');
  assert.equal(calculateApplicationStatus('2026-12-19', '2026-12-20', closingDay).status, 'OPEN');
  assert.equal(calculateApplicationStatus('2026-12-19', '2026-12-20', afterClosingDay).status, 'CLOSED');
});

test('exam date is TODAY on the scheduled IST calendar date and COMPLETED only afterwards', () => {
  const examDay = getKolkataToday(new Date('2026-12-19T06:30:00.000Z'));
  const followingDay = getKolkataToday(new Date('2026-12-20T06:30:00.000Z'));

  assert.equal(calculateExamStatus('19-12-2026', examDay).status, 'TODAY');
  assert.equal(calculateExamStatus('19-12-2026', followingDay).status, 'COMPLETED');
});

test('ISO timestamps are projected to the Asia/Kolkata calendar date', () => {
  assert.equal(toKolkataIsoDate('2026-12-18T20:00:00.000Z'), '2026-12-19');
});


test('active Apply CTA requires an open application and a safe HTTPS URL', () => {
  const valid = enrichNotificationWithDateStatus({
    id: 'apply-safe-open',
    openingDate: '2026-12-01',
    closingDate: '2026-12-31',
    applyLink: 'https://apply.example.gov.in/form'
  }, today, { lang: 'en' });

  assert.equal(valid.appStatus.status, 'OPEN');
  assert.equal(valid.canShowApplyCta, true);
  assert.equal(valid.applyCtaState, 'ACTIVE');
});

test('missing or non-HTTPS application URL never exposes an active Apply CTA', () => {
  const missing = enrichNotificationWithDateStatus({
    id: 'apply-missing-url',
    openingDate: '2026-12-01',
    closingDate: '2026-12-31'
  }, today, { lang: 'en' });
  const insecure = enrichNotificationWithDateStatus({
    id: 'apply-http-url',
    openingDate: '2026-12-01',
    closingDate: '2026-12-31',
    applyLink: 'http://apply.example.gov.in/form'
  }, today, { lang: 'en' });

  assert.equal(missing.canShowApplyCta, false);
  assert.equal(missing.applyCtaState, 'UNAVAILABLE');
  assert.equal(insecure.canShowApplyCta, false);
  assert.equal(insecure.applyCtaState, 'UNAVAILABLE');
});

test('not-started and closed applications cannot expose an active Apply CTA', () => {
  const notStarted = enrichNotificationWithDateStatus({
    id: 'apply-not-started',
    openingDate: '2026-12-20',
    closingDate: '2026-12-31',
    applyLink: 'https://apply.example.gov.in/form'
  }, today, { lang: 'en' });
  const closed = enrichNotificationWithDateStatus({
    id: 'apply-closed',
    openingDate: '2026-12-01',
    closingDate: '2026-12-18',
    applyLink: 'https://apply.example.gov.in/form'
  }, today, { lang: 'en' });

  assert.equal(notStarted.appStatus.status, 'NOT_STARTED');
  assert.equal(notStarted.canShowApplyCta, false);
  assert.equal(notStarted.applyCtaState, 'NOT_STARTED');
  assert.equal(closed.appStatus.status, 'CLOSED');
  assert.equal(closed.canShowApplyCta, false);
  assert.equal(closed.applyCtaState, 'CLOSED');
});
