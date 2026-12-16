import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getKolkataToday
} from '../../src/utils/notificationDateHelper.js';
import {
  APPLICATION_CLOSED_DELETE_GRACE_DAYS,
  hasPassedApplicationClosingGracePeriod
} from './expiredExamCleanupHelper.js';

const today = getKolkataToday(new Date('2026-12-16T06:00:00.000Z')); // 16-12-2026 IST

test('closed application is retained until the full 10-day IST grace period has elapsed', () => {
  assert.equal(APPLICATION_CLOSED_DELETE_GRACE_DAYS, 10);
  assert.equal(hasPassedApplicationClosingGracePeriod({ closingDate: '07-12-2026' }, today), false);
  assert.equal(hasPassedApplicationClosingGracePeriod({ closingDate: '06-12-2026' }, today), true);
});

test('verified extension resets the 10-day deletion clock', () => {
  const notification = {
    closingDate: '01-12-2026',
    extendedClosingDate: '10-12-2026',
    isExtensionVerified: true
  };
  assert.equal(hasPassedApplicationClosingGracePeriod(notification, today), false);
  assert.equal(
    hasPassedApplicationClosingGracePeriod({ ...notification, extendedClosingDate: '06-12-2026' }, today),
    true
  );
});

test('missing or invalid application deadline fails closed', () => {
  assert.equal(hasPassedApplicationClosingGracePeriod({}, today), false);
  assert.equal(hasPassedApplicationClosingGracePeriod({ closingDate: '31-02-2026' }, today), false);
});
