import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enrichNotificationWithDateStatus,
  getKolkataToday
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
