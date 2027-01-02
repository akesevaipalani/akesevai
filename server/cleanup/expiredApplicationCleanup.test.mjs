import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getKolkataToday
} from '../../src/utils/notificationDateHelper.js';
import {
  APPLICATION_CLOSED_DELETE_GRACE_DAYS,
  calculateNextTenDayRunDate,
  hasPassedApplicationClosingGracePeriod,
  findExpiredExamCandidates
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


test('candidate discovery includes expired applications when examDate is missing or empty', async () => {
  const docs = [
    { id: 'missing-exam', title: 'Notice without exam date', closingDate: '06-12-2026' },
    { id: 'empty-exam', title: 'Notice with empty exam date', closingDate: '06-12-2026', examDate: '' },
    { id: 'grace-period', title: 'Still in grace period', closingDate: '15-12-2026' },
    { id: 'future-dv', title: 'Future verification protected', closingDate: '06-12-2026', documentVerificationDate: '25-12-2026' }
  ];
  let capturedQuery;
  const model = {
    find(query) {
      capturedQuery = query;
      return { lean: async () => docs };
    }
  };

  const candidates = await findExpiredExamCandidates(model, today);
  assert.ok(Array.isArray(capturedQuery.$or), 'query should select by application closing-date fields');
  assert.ok(capturedQuery.$or.some((condition) => condition.closingDate));
  assert.deepEqual(candidates.map((candidate) => candidate.id), ['missing-exam', 'empty-exam']);
  assert.equal(candidates[0].latestEpochDays, null);
  assert.equal(candidates[0].daysExpired, 0);
});


test('cleanup scheduler scans daily at 02:00 IST while the deletion grace remains 10 days', () => {
  const nextRun = calculateNextTenDayRunDate(new Date('2026-12-16T06:00:00.000Z'));
  assert.equal(nextRun.toISOString(), '2026-12-16T20:30:00.000Z'); // 17-12-2026 02:00 IST
  assert.equal(APPLICATION_CLOSED_DELETE_GRACE_DAYS, 10);
});
