import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);

test('RRB publication date is not misclassified as an application opening date', async () => {
  const source = await readFile(new URL('server/ingestion/scrapers/centralGovtScraper.js', root), 'utf8');
  const start = source.indexOf('export async function scrapeRrbNotifications');
  const end = source.indexOf('Scrapes India Post GDS', start);
  const rrb = source.slice(start, end);
  assert.match(rrb, /sourcePublishedAt/);
  assert.match(rrb, /openingDate:\s*''/);
  assert.doesNotMatch(rrb, /openingDate:\s*notifDate/);
});

test('RBI publication date is stored separately from application dates', async () => {
  const source = await readFile(new URL('server/ingestion/scrapers/bankingScraper.js', root), 'utf8');
  const start = source.indexOf('export async function scrapeRbiNotifications');
  const rbi = source.slice(start);
  assert.match(rbi, /sourcePublishedAt:\s*currentDate/);
  assert.match(rbi, /openingDate:\s*''/);
  assert.doesNotMatch(rbi, /openingDate:\s*currentDate/);
});
test('SSC publication date is not misclassified as an application opening date', async () => {
  const source = await readFile(new URL('server/ingestion/scrapers/centralGovtScraper.js', root), 'utf8');
  const start = source.indexOf('export async function scrapeSscNotifications');
  const end = source.indexOf('Scrapes RRB', start);
  const ssc = source.slice(start, end);
  assert.match(ssc, /sourcePublishedAt:\s*publishedDate/);
  assert.match(ssc, /openingDate:\s*startIso\s*\|\|\s*''/);
  assert.doesNotMatch(ssc, /openingDate:\s*startIso\s*\|\|\s*publishedDate/);
});
test('KVS publication date is not misclassified as an application opening date', async () => {
  const source = await readFile(new URL('server/ingestion/scrapers/defenceTeachingScraper.js', root), 'utf8');
  const start = source.indexOf('export async function scrapeKvsNotifications');
  const end = source.indexOf('export async function', start + 1);
  const kvs = source.slice(start, end < 0 ? undefined : end);
  assert.match(kvs, /sourcePublishedAt:\\s*publishDate/);
  assert.match(kvs, /openingDate:\\s*''/);
  assert.doesNotMatch(kvs, /openingDate:\\s*publishDate/);
});
