import test from 'node:test';
import assert from 'node:assert/strict';
import { getAllowedHostsForSource, getRegisteredSourceConfig, validateExplicitSourceUrl } from './officialDomainPolicy.js';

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
