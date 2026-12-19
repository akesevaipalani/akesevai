import test from 'node:test';
import assert from 'node:assert/strict';
import { validateExplicitSourceUrl } from '../server/ingestion/officialDomainPolicy.js';

test('registered TNPSC notice host is accepted', () => {
  const result = validateExplicitSourceUrl('https://www.tnpsc.gov.in/notice', 'tnpsc', 'notice');
  assert.equal(result.valid, true);
  assert.equal(result.host, 'www.tnpsc.gov.in');
});

test('unregistered source key is rejected even for a government-looking domain', () => {
  const result = validateExplicitSourceUrl('https://example.gov.in/notice', 'unknown_recruitment_source', 'notice');
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'UNREGISTERED_SOURCE_POLICY');
});

test('untrusted application domain is rejected for a registered source', () => {
  const result = validateExplicitSourceUrl('https://apply.example.gov.in/form', 'tnpsc', 'apply');
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'UNTRUSTED_APPLY_DOMAIN');
});

test('review-only third-party application vendor is not auto-accepted', () => {
  const result = validateExplicitSourceUrl('https://jobapply.in/bel/form', 'bel_psu', 'apply');
  assert.equal(result.valid, false);
  assert.equal(result.reviewOnlyVendor, true);
  assert.equal(result.reason, 'THIRD_PARTY_APPLY_VENDOR_REQUIRES_REVIEW');
  assert.equal(result.severity, 'review');
});

test('registered TNPSC application host is accepted', () => {
  const result = validateExplicitSourceUrl('https://apply.tnpscexams.in/form', 'tnpsc', 'apply');
  assert.equal(result.valid, true);
});

test('every registered official source has an explicit domain policy', async () => {
  const [{ OFFICIAL_EXAM_SOURCES }, { EXPLICIT_SOURCE_DOMAIN_MAP }] = await Promise.all([
    import('../server/ingestion/sourcesConfig.js'),
    import('../server/ingestion/officialDomainPolicy.js')
  ]);

  const registeredKeys = OFFICIAL_EXAM_SOURCES.map((source) => source.key).sort();
  const policyKeys = Object.keys(EXPLICIT_SOURCE_DOMAIN_MAP).sort();

  assert.deepEqual(
    policyKeys,
    registeredKeys,
    'Every registered source must have exactly one explicit domain policy; add policy before enabling a new source.'
  );

  for (const source of OFFICIAL_EXAM_SOURCES) {
    const policy = EXPLICIT_SOURCE_DOMAIN_MAP[source.key];
    assert.ok(policy.allowedNoticeHosts?.length, `Missing notice hosts for ${source.key}`);
    assert.ok(policy.allowedApplyHosts?.length, `Missing apply hosts for ${source.key}`);
  }
});

test('every source homepage and ingestion URL host is covered by its notice policy', async () => {
  const [{ OFFICIAL_EXAM_SOURCES }, { EXPLICIT_SOURCE_DOMAIN_MAP }] = await Promise.all([
    import('../server/ingestion/sourcesConfig.js'),
    import('../server/ingestion/officialDomainPolicy.js')
  ]);

  for (const source of OFFICIAL_EXAM_SOURCES) {
    const policy = EXPLICIT_SOURCE_DOMAIN_MAP[source.key];
    for (const rawUrl of [source.url, source.homepage].filter(Boolean)) {
      const host = new URL(rawUrl).hostname.toLowerCase();
      assert.ok(
        policy.allowedNoticeHosts.map((value) => value.toLowerCase()).includes(host),
        `Notice policy for ${source.key} does not cover configured source host ${host}`
      );
    }
  }
});

test('source domain policies contain no duplicate host entries', async () => {
  const { EXPLICIT_SOURCE_DOMAIN_MAP } = await import('../server/ingestion/officialDomainPolicy.js');

  for (const [sourceKey, policy] of Object.entries(EXPLICIT_SOURCE_DOMAIN_MAP)) {
    for (const field of ['allowedNoticeHosts', 'allowedApplyHosts', 'reviewOnlyApplyHosts']) {
      const hosts = (policy[field] || []).map((host) => host.toLowerCase());
      assert.equal(
        new Set(hosts).size,
        hosts.length,
        `Duplicate host in ${sourceKey}.${field}`
      );
    }
  }
});

test('review-only application hosts cannot also be auto-allowed for the same source', async () => {
  const { EXPLICIT_SOURCE_DOMAIN_MAP } = await import('../server/ingestion/officialDomainPolicy.js');

  for (const [sourceKey, policy] of Object.entries(EXPLICIT_SOURCE_DOMAIN_MAP)) {
    const autoAllowed = new Set((policy.allowedApplyHosts || []).map((host) => host.toLowerCase()));
    for (const host of policy.reviewOnlyApplyHosts || []) {
      assert.equal(
        autoAllowed.has(host.toLowerCase()),
        false,
        `Review-only host ${host} is also auto-allowed for ${sourceKey}`
      );
    }
  }
});

test('unsupported link kinds fail closed instead of using notice policy', () => {
  const result = validateExplicitSourceUrl('https://www.tnpsc.gov.in/notice', 'tnpsc', 'redirect');
  assert.equal(result.valid, false);
  assert.equal(result.reason, 'INVALID_LINK_KIND');
});
