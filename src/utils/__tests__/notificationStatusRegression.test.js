import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getKolkataToday,
  calculateApplicationStatus,
  calculateExamStatus,
  evaluateNotificationDateConsistency
} from '../notificationDateHelper.js';

const today = getKolkataToday('2026-12-20T06:00:00Z');

test('application is CLOSED after the official closing date', () => {
  const status = calculateApplicationStatus('2026-12-01', '2026-12-19', today);
  assert.equal(status.status, 'CLOSED');
  assert.equal(status.isOpen, false);
  assert.equal(status.isExpired, true);
});

test('application remains OPEN on the closing date itself', () => {
  const status = calculateApplicationStatus('2026-12-01', '2026-12-20', today);
  assert.equal(status.status, 'OPEN');
  assert.equal(status.isOpen, true);
  assert.equal(status.isLastDay, true);
});

test('future application is NOT_STARTED', () => {
  const status = calculateApplicationStatus('2026-12-21', '2026-12-31', today);
  assert.equal(status.status, 'NOT_STARTED');
  assert.equal(status.isOpen, false);
});

test('missing closing date never enables an Apply CTA', () => {
  const status = calculateApplicationStatus('2026-12-01', '', today);
  assert.equal(status.status, 'NOT_ANNOUNCED');
  assert.equal(status.isOpen, false);
  assert.equal(status.hasMissingDeadline, true);
});

test('closing date before opening date is INVALID_DATE', () => {
  const status = calculateApplicationStatus('2026-12-10', '2026-12-09', today);
  assert.equal(status.status, 'INVALID_DATE');
  assert.equal(status.isInvalid, true);
});

test('completed exam while application appears open requires admin review', () => {
  const appStatus = calculateApplicationStatus('2026-12-01', '2026-12-31', today);
  const examStatus = calculateExamStatus('2026-12-15', today);
  const consistency = evaluateNotificationDateConsistency(
    { openingDate: '2026-12-01', closingDate: '2026-12-31', examDate: '2026-12-15' },
    appStatus,
    examStatus,
    { status: 'NOT_PUBLISHED', isPublished: false },
    today
  );
  assert.equal(appStatus.status, 'OPEN');
  assert.equal(examStatus.status, 'COMPLETED');
  assert.ok(consistency.issues.includes('APPLICATION_OPEN_EXAM_COMPLETED'));
  assert.equal(consistency.requiresCtaBlock, true);
});
