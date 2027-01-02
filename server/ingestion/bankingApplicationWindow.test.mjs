import test from 'node:test';
import assert from 'node:assert/strict';
import { extractBankApplicationWindow } from './scrapers/bankingScraper.js';

test('banking scraper extracts explicit application windows', () => {
  assert.deepEqual(extractBankApplicationWindow('Apply Online (19.10.2026 TO 09.11.2026)'), { openingDate: '19.10.2026', closingDate: '09.11.2026' });
  assert.deepEqual(extractBankApplicationWindow('Registration: 1/10/2026 – 9/11/2026'), { openingDate: '1/10/2026', closingDate: '9/11/2026' });
});

test('banking scraper never treats a single publication or exam date as an application window', () => {
  assert.deepEqual(extractBankApplicationWindow('Notification released on 19.10.2026'), { openingDate: '', closingDate: '' });
  assert.deepEqual(extractBankApplicationWindow('Exam date: 19.10.2026'), { openingDate: '', closingDate: '' });
  assert.deepEqual(extractBankApplicationWindow(''), { openingDate: '', closingDate: '' });
});
