import test from 'node:test';
import assert from 'node:assert/strict';
import { OFFICIAL_EXAM_SOURCES } from './sourcesConfig.js';
import { getAllowedHostsForSource, validateExplicitSourceUrl } from './officialDomainPolicy.js';

const expected = [
  ['canara_bank_careers', 'https://www.canarabank.bank.in/pages/Recruitment', 'www.canarabank.bank.in'],
  ['union_bank_careers', 'https://www.unionbankofindia.bank.in/en/common/recruitment', 'www.unionbankofindia.bank.in'],
  ['indian_bank_careers', 'https://indianbank.bank.in/en/career', 'indianbank.bank.in'],
  ['central_bank_careers', 'https://www.centralbankofindia.co.in/en/recruitments', 'www.centralbankofindia.co.in'],
  ['bank_of_india_careers', 'https://bankofindia.bank.in/career/recruitment-notice', 'bankofindia.bank.in'],
  ['iob_careers', 'https://www.iob.in/Careers', 'www.iob.in'],
  ['exim_bank_careers', 'https://www.eximbankindia.in/careers', 'www.eximbankindia.in'],
];

test('additional public-sector and specialist banks are inventoried but remain disabled pending scraper validation', () => {
  for (const [key, url, host] of expected) {
    const source = OFFICIAL_EXAM_SOURCES.find((item) => item.key === key);
    assert.ok(source, key + ' must be registered');
    assert.equal(source.url, url);
    assert.equal(source.enabled, false);
    assert.equal(source.requiresManualReview, true);
    const allowed = getAllowedHostsForSource(key);
    assert.equal(allowed.known, true);
    assert.deepEqual([...allowed.noticeHosts], [host]);
    assert.equal(validateExplicitSourceUrl(url, key, 'notice').valid, true);
    assert.equal(validateExplicitSourceUrl('https://untrusted.example/jobs', key, 'notice').valid, false);
  }
});
