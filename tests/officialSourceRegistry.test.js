import test from 'node:test';
import assert from 'node:assert/strict';
import { OFFICIAL_EXAM_SOURCES } from '../server/ingestion/sourcesConfig.js';

const supportedParserTypes = new Set([
  'html_table',
  'html_links',
  'html_feed',
  'html_cards',
  'rest_api_json',
  'views_rows',
  'html_events'
]);

test('official source registry has unique non-empty source keys', () => {
  const keys = OFFICIAL_EXAM_SOURCES.map((source) => source.key);
  assert.ok(keys.length > 0, 'at least one official source must be configured');
  assert.ok(keys.every((key) => typeof key === 'string' && key.trim()), 'every source must have a key');
  assert.equal(new Set(keys).size, keys.length, 'source keys must be unique');
});

test('every enabled official source uses HTTPS and has a valid parser contract', () => {
  const enabled = OFFICIAL_EXAM_SOURCES.filter((source) => source.enabled);

  assert.ok(enabled.length > 0, 'at least one source must be enabled');
  for (const source of enabled) {
    assert.equal(new URL(source.url).protocol, 'https:', `${source.key} must use HTTPS`);
    assert.equal(new URL(source.homepage).protocol, 'https:', `${source.key} homepage must use HTTPS`);
    assert.ok(supportedParserTypes.has(source.parserType), `${source.key} has unsupported parserType`);
    assert.ok(Array.isArray(source.expectedFields), `${source.key} expectedFields must be an array`);
    assert.ok(source.expectedFields.includes('service'), `${source.key} must define service field`);
    assert.ok(source.expectedFields.includes('detailsLink'), `${source.key} must define detailsLink field`);
  }
});

test('each official source has a human-readable name and category', () => {
  for (const source of OFFICIAL_EXAM_SOURCES) {
    assert.ok(source.name && source.name.trim(), `${source.key} needs a display name`);
    assert.ok(source.category && source.category.trim(), `${source.key} needs a category`);
  }
});

import {
  EXPLICIT_SOURCE_DOMAIN_MAP,
  validateExplicitSourceUrl
} from '../server/ingestion/officialDomainPolicy.js';

test('every enabled source URL is approved by its explicit source-domain policy', () => {
  for (const source of OFFICIAL_EXAM_SOURCES.filter((item) => item.enabled)) {
    const result = validateExplicitSourceUrl(source.url, source.key, 'notice');
    assert.equal(result.valid, true, `${source.key} source URL rejected: ${result.reason || result.host}`);
  }
});

test('every enabled source has an explicit notice and application domain policy', () => {
  for (const source of OFFICIAL_EXAM_SOURCES.filter((item) => item.enabled)) {
    const policy = EXPLICIT_SOURCE_DOMAIN_MAP[source.key];
    assert.ok(policy, `${source.key} missing explicit domain policy`);
    assert.ok(policy.allowedNoticeHosts?.length, `${source.key} missing notice host allowlist`);
    assert.ok(policy.allowedApplyHosts?.length, `${source.key} missing apply host allowlist`);
  }
});

test('domain policies do not contain source keys absent from the registry', () => {
  const registeredKeys = new Set(OFFICIAL_EXAM_SOURCES.map((source) => source.key));
  for (const key of Object.keys(EXPLICIT_SOURCE_DOMAIN_MAP)) {
    assert.ok(registeredKeys.has(key), `domain policy references unregistered source: ${key}`);
  }
});
