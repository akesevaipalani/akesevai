import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getKolkataToday,
  parseDateDetailed,
  parseAllDatesDetailed,
  toKolkataIsoDate
} from '../notificationDateHelper.js';

test('parses supported Indian date formats without changing the calendar day', () => {
  for (const value of ['2027-02-14', '14-02-2027', '14/02/2027', '14 Feb 2027', 'Feb 14, 2027']) {
    const parsed = parseDateDetailed(value);
    assert.equal(parsed.valid, true, value);
    assert.equal(parsed.components.isoDate, '2027-02-14', value);
  }
});

test('rejects impossible calendar dates instead of rolling them into another month', () => {
  const parsed = parseDateDetailed('31-02-2027');
  assert.equal(parsed.valid, false);
  assert.equal(parsed.kind, 'invalid_calendar');
});

test('projects timestamps into the Asia/Kolkata calendar date', () => {
  assert.equal(toKolkataIsoDate('2026-12-31T20:00:00Z'), '2027-01-01');
  assert.equal(getKolkataToday('2026-12-31T20:00:00Z').displayDate, '01-01-2027');
});

test('extracts and chronologically orders multiple exam dates', () => {
  const parsed = parseAllDatesDetailed('Mains: 19/02/2027; Prelims: 25/11/2026');
  assert.equal(parsed.validDates.length, 2);
  assert.equal(parsed.startDate.isoDate, '2026-11-25');
  assert.equal(parsed.endDate.isoDate, '2027-02-19');
  assert.equal(parsed.isRange, true);
});
