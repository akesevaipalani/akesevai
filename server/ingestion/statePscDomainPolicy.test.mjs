import test from 'node:test';
import assert from 'node:assert/strict';
import { getAllowedHostsForSource, getRegisteredSourceConfig, validateExplicitSourceUrl } from './officialDomainPolicy.js';
import { STATE_PSC_DIRECTORY_SOURCES } from './sourcesConfig.js';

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
