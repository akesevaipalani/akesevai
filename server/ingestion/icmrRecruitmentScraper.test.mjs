import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIcmrRecruitmentHtml } from './scrapers/centralGovtScraper.js';

test('ICMR parser extracts vacancy title, closing date and validates official notice/apply links', () => {
  const html = `<table><tr><th>Sr. No.</th><th>Post Name</th><th>Administrative enquiry</th><th>Technical enquiry</th><th>Last date</th><th>Notice/Advertisement</th><th>Action</th></tr><tr><td>1</td><td>Scientist-C (Medical)</td><td>Contact</td><td>Help</td><td>04-01-2027 5:30 PM</td><td><a href="/recruitadmin/uploads/advertisement/notice.pdf">Advertisement</a></td><td><a href="https://recruitment.icmr.org.in/apply/123">Click here to Apply</a></td></tr><tr><td>2</td><td>Result of previous examination</td><td></td><td></td><td></td><td></td><td></td></tr></table>`;
  const items = parseIcmrRecruitmentHtml(html, { url: 'https://recruitment.icmr.org.in/' });
  assert.equal(items.length, 1);
  assert.equal(items[0].service, 'Scientist-C (Medical)');
  assert.equal(items[0].closingDate, '04-01-2027 5:30 PM');
  assert.equal(items[0].detailsLink, 'https://recruitment.icmr.org.in/recruitadmin/uploads/advertisement/notice.pdf');
  assert.equal(items[0].applyLink, 'https://recruitment.icmr.org.in/apply/123');
  assert.equal(items[0].sourceKey, 'icmr_recruitment');
});

test('ICMR parser rejects untrusted external notice and application URLs', () => {
  const html = `<table><tr><th>Sr. No.</th><th>Post Name</th><th>Administrative enquiry</th><th>Technical enquiry</th><th>Last date</th><th>Notice/Advertisement</th><th>Action</th></tr><tr><td>1</td><td>Scientist-D (Non-Medical)</td><td></td><td></td><td>31-12-2026</td><td><a href="https://evil.example/notice.pdf">Advertisement</a></td><td><a href="https://evil.example/apply">Apply</a></td></tr></table>`;
  const items = parseIcmrRecruitmentHtml(html, { url: 'https://recruitment.icmr.org.in/' });
  assert.equal(items.length, 1);
  assert.equal(items[0].detailsLink, 'https://recruitment.icmr.org.in/');
  assert.equal(items[0].applyLink, 'https://recruitment.icmr.org.in/');
});
