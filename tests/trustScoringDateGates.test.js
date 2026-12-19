import test from 'node:test';
import assert from 'node:assert/strict';
import { getKolkataToday } from '../src/utils/notificationDateHelper.js';
import { validateNoticeDates } from '../server/ingestion/trustScoringEngine.js';

const now = new Date('2026-12-19T06:30:00.000Z');
const today = getKolkataToday(now);

test('expired recruitment deadline is never date-approved for ingestion', () => {
  const result = validateNoticeDates({
    sourcePublishedAt: '01-12-2026',
    openingDate: '01-12-2026',
    closingDate: '08-12-2026'
  }, 'recruitment', { now, today });

  assert.equal(result.passed, false);
  assert.ok(result.reviewReasons.includes('EXPIRED_APPLICATION_DEADLINE'));
});

test('recruitment closing today remains eligible for date validation', () => {
  const result = validateNoticeDates({
    sourcePublishedAt: '01-12-2026',
    openingDate: '05-12-2026',
    closingDate: '19-12-2026'
  }, 'recruitment', { now, today });

  assert.equal(result.passed, true);
  assert.equal(result.closeIsFutureOrToday, true);
});

test('recruitment without a closing date is held for review', () => {
  const result = validateNoticeDates({
    sourcePublishedAt: '01-12-2026',
    openingDate: '05-12-2026',
    closingDate: ''
  }, 'recruitment', { now, today });

  assert.equal(result.passed, false);
  assert.ok(result.reviewReasons.includes('MISSING_CLOSING_DATE'));
});

test('chronologically conflicting recruitment dates are rejected', () => {
  const result = validateNoticeDates({
    sourcePublishedAt: '01-12-2026',
    openingDate: '20-12-2026',
    closingDate: '19-12-2026'
  }, 'recruitment', { now, today });

  assert.equal(result.passed, false);
  assert.ok(result.quarantineReasons.includes('DATE_CONFLICT_CLOSING_BEFORE_OPENING'));
});
