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
