import test from 'node:test';
import assert from 'node:assert/strict';
import { getAllowedHostsForSource, getRegisteredSourceConfig, validateExplicitSourceUrl } from './officialDomainPolicy.js';
import { OFFICIAL_EXAM_SOURCES, STATE_PSC_DIRECTORY_SOURCES } from './sourcesConfig.js';
import { getScraperForSource } from './ingestionManager.js';

test('state PSC source policies trust only the exact registered HTTPS hostname', () => {
  const source = getRegisteredSourceConfig('state_psc_arunachal_psc');
  assert.ok(source, 'PSC source should be discoverable by key');
  assert.equal(source.enabled, false, 'directory-only PSC source must remain disabled pending scraper validation');
  const expectedHost = new URL(source.url).hostname;
  const allowed = getAllowedHostsForSource(source.key);
  assert.equal(allowed.known, true);
  assert.deepEqual([...allowed.noticeHosts], [expectedHost]);
  assert.equal(validateExplicitSourceUrl(source.url, source.key, 'notice').valid, true);
  assert.equal(validateExplicitSourceUrl('https://unregistered.' + expectedHost + '/recruitment', source.key, 'notice').valid, false);
  assert.equal(validateExplicitSourceUrl('http://' + expectedHost + '/', source.key, 'notice').valid, false);
});

test('unknown state PSC keys and unregistered hosts fail closed', () => {
  assert.equal(getAllowedHostsForSource('state_psc_unknown').known, false);
  assert.equal(validateExplicitSourceUrl('https://example.com/jobs', 'state_psc_unknown', 'notice').valid, false);
});

test('all 28 state and UT PSC directory entries have exact-host HTTPS policy and remain disabled pending live scraper validation', () => {
  assert.equal(STATE_PSC_DIRECTORY_SOURCES.length, 28);
  for (const source of STATE_PSC_DIRECTORY_SOURCES) {
    assert.equal(source.enabled, false, source.key + ' must not be auto-enabled before a validated scraper exists');
    const expectedHost = new URL(source.url).hostname.toLowerCase();
    const policy = getAllowedHostsForSource(source.key);
    assert.equal(policy.known, true, source.key + ' must have a known domain policy');
    assert.deepEqual([...policy.noticeHosts], [expectedHost], source.key + ' must trust only its registered exact hostname');
    assert.equal(validateExplicitSourceUrl(source.url, source.key, 'notice').valid, true, source.key + ' official HTTPS homepage should validate');
    assert.equal(validateExplicitSourceUrl('https://untrusted.' + expectedHost + '/recruitment', source.key, 'notice').valid, false, source.key + ' must reject unregistered subdomains');
    assert.equal(validateExplicitSourceUrl('http://' + expectedHost + '/', source.key, 'notice').valid, false, source.key + ' must reject HTTP');
  }
});

test('new central recruitment portals are registered with exact HTTPS domains but remain disabled until scraper validation', () => {
  const expected = [
    ['icmr_recruitment', 'https://recruitment.icmr.org.in/'],
    ['isro_careers', 'https://www.isro.gov.in/CareerOpportunities.html'],
    ['drdo_careers', 'https://drdo.gov.in/drdo/en/how-can-i-join-drdo'],
    ['ncs_govt_jobs', 'https://www.ncs.gov.in/pages/govt-job-vacancies.aspx']
  ];
  for (const [key, url] of expected) {
    const source = OFFICIAL_EXAM_SOURCES.find((item) => item.key === key);
    assert.ok(source, key + ' must be registered');
    assert.equal(source.url, url);
    assert.equal(source.enabled, false, key + ' must not be scheduled before parser/live validation');
    assert.equal(source.requiresManualReview, true);
    const host = new URL(url).hostname;
    const policy = getAllowedHostsForSource(key);
    assert.equal(policy.known, true);
    assert.ok(policy.noticeHosts.has(host), key + ' must allow its official hostname');
    assert.equal(validateExplicitSourceUrl(url, key, 'notice').valid, true);
    assert.equal(validateExplicitSourceUrl('https://fake.' + host + '/jobs', key, 'notice').valid, false);
  }
});

test('all 28 state PSC sources are registered in the generic scraper map and coverage inventory', () => {
  assert.equal(STATE_PSC_DIRECTORY_SOURCES.length, 28);
  for (const source of STATE_PSC_DIRECTORY_SOURCES) {
    assert.equal(typeof getScraperForSource(source.key), 'function', source.key + ' must be routed in the actual scraper map');
  }
});

test('CTET and KVS official notice policies accept only the explicitly approved S3WaaS PDF host', () => {
  for (const sourceKey of ['ctet_cbse', 'kvs_delhi']) {
    assert.equal(
      validateExplicitSourceUrl('https://cdnbbsr.s3waas.gov.in/s3443dec3062d0286986e21dc0631734c9/uploads/2026/09/example.pdf', sourceKey, 'notice').valid,
      true,
      sourceKey + ' must accept the linked Government S3WaaS notice host'
    );
    assert.equal(
      validateExplicitSourceUrl('https://untrusted.s3waas.gov.in/example.pdf', sourceKey, 'notice').valid,
      false,
      sourceKey + ' must reject unregistered S3WaaS hosts'
    );
    assert.equal(
      validateExplicitSourceUrl('https://cdnbbsr.s3waas.gov.in/example.pdf', sourceKey, 'apply').valid,
      false,
      sourceKey + ' must not treat the notice CDN as an approved application host'
    );
  }
});
