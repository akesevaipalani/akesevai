import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCentralRecruitmentLinks } from './scrapers/centralGovtScraper.js';
import { STATE_PSC_DIRECTORY_SOURCES } from './sourcesConfig.js';

test('ISRO parser extracts only official recruitment links', () => {
  const html = '<a href="/careers/ScientistEngineerSC2026">Recruitment of Scientist/Engineer SC</a><a href="https://evil.example/jobs">Recruitment Engineer vacancy</a><a href="/results/2026">Result of Recruitment</a>';
  const items = parseCentralRecruitmentLinks(html, { key: 'isro_careers', url: 'https://www.isro.gov.in/CareerOpportunities.html' });
  assert.equal(items.length, 1);
  assert.equal(items[0].sourceKey, 'isro_careers');
  assert.equal(items[0].detailsLink, 'https://www.isro.gov.in/careers/ScientistEngineerSC2026');
});

test('DRDO parser extracts allowed RAC recruitment notices and rejects external hosts', () => {
  const html = '<a href="https://rac.gov.in/career">Recruitment of Scientist B</a><a href="https://evil.example/drdo">DRDO Recruitment Vacancy</a><a href="/tenders">Tender for recruitment office</a>';
  const items = parseCentralRecruitmentLinks(html, { key: 'drdo_careers', url: 'https://drdo.gov.in/drdo/en/how-can-i-join-drdo' });
  assert.equal(items.length, 1);
  assert.equal(items[0].sourceKey, 'drdo_careers');
  assert.equal(items[0].detailsLink, 'https://rac.gov.in/career');
});

test('central recruitment parser rejects unknown source keys', () => {
  assert.deepEqual(parseCentralRecruitmentLinks('<a href="/jobs">Recruitment vacancy notification</a>', { key: 'unknown', url: 'https://example.gov.in' }), []);
});

test('seven additional public-sector bank parsers extract only official recruitment links', () => {
  const sources = [
    ['canara_bank_careers', 'https://www.canarabank.bank.in/pages/Recruitment', 'Canara Bank'],
    ['union_bank_careers', 'https://www.unionbankofindia.bank.in/en/common/recruitment', 'Union Bank of India'],
    ['indian_bank_careers', 'https://indianbank.bank.in/en/career', 'Indian Bank'],
    ['central_bank_careers', 'https://www.centralbankofindia.co.in/en/recruitments', 'Central Bank of India'],
    ['bank_of_india_careers', 'https://bankofindia.bank.in/career/recruitment-notice', 'Bank of India'],
    ['iob_careers', 'https://www.iob.in/Careers', 'Indian Overseas Bank'],
    ['exim_bank_careers', 'https://www.eximbankindia.in/careers', 'Export-Import Bank of India']
  ];
  for (const [key, url, organization] of sources) {
    const host = new URL(url).hostname;
    const html = '<a href="/recruitment-notice-2027">Recruitment Notification for Officers and Clerks</a><a href="https://evil.example/recruitment">Recruitment Vacancy</a><a href="/results">Recruitment Result</a>';
    const items = parseCentralRecruitmentLinks(html, { key, url });
    assert.equal(items.length, 1, key + ' should accept one official notice only');
    assert.equal(items[0].organization, organization);
    assert.equal(items[0].category, 'banking');
    assert.equal(items[0].detailsLink, new URL('/recruitment-notice-2027', url).toString());
    assert.equal(items[0].sourceKey, key);
    assert.equal(items[0].applyLink, '', key + ' must not mislabel the careers listing as an application link');
    assert.equal(items[0].extractionLevel, 'LINK_ONLY');
    assert.equal(items[0].requiresManualReview, true);
    assert.equal(items[0].ingestionStatus, 'pending_review');
  }
});
test('six additional central sources are parser-routed with manual review safeguards', () => {
 const sources = [
  ['indian_coast_guard', 'https://joinindiancoastguard.cdac.in/', 'Indian Coast Guard', 'central_defence'],
  ['capf_crpf', 'https://rect.crpf.gov.in/', 'Central Reserve Police Force (CRPF)', 'central_defence'],
  ['csir_careers', 'https://www.csir.res.in/', 'Council of Scientific and Industrial Research (CSIR)', 'central_scientific'],
  ['icar_asrb', 'https://www.asrb.org.in/', 'Agricultural Scientists Recruitment Board (ASRB)', 'central_scientific'],
  ['aiims_exams', 'https://www.aiimsexams.ac.in/', 'All India Institute of Medical Sciences (AIIMS)', 'medical'],
  ['central_univ_cutn', 'https://www.cutn.ac.in/', 'Central University of Tamil Nadu', 'education'],
 ];
 for (const [key,url,organization,category] of sources) {
  const html = '<a href="/recruitment-notification">Recruitment Notification for eligible candidates</a><a href="https://evil.example/recruitment">Recruitment Vacancy</a><a href="/results">Recruitment Result</a>';
  const items = parseCentralRecruitmentLinks(html,{key,url});
  assert.equal(items.length,1,key);
  assert.equal(items[0].organization,organization);
  assert.equal(items[0].category,category);
  assert.equal(items[0].detailsLink,new URL('/recruitment-notification',url).toString());
  assert.equal(items[0].applyLink,'');
  assert.equal(items[0].requiresManualReview,true);
  assert.equal(items[0].ingestionStatus,'pending_review');
 }
});
test('all 28 state PSC sources route through exact-host parser in manual-review mode', () => {
  for (const source of STATE_PSC_DIRECTORY_SOURCES) {
    const html = '<a href="/recruitment-notification">Recruitment Notification for eligible candidates</a><a href="https://evil.example/recruitment">Recruitment Vacancy</a>';
    const items = parseCentralRecruitmentLinks(html, source);
    assert.equal(items.length, 1, source.key);
    assert.equal(items[0].sourceKey, source.key);
    assert.equal(items[0].organization, source.name);
    assert.equal(items[0].category, 'state_psc');
    assert.equal(items[0].detailsLink, new URL('/recruitment-notification', source.url).toString());
    assert.equal(items[0].applyLink, '');
    assert.equal(items[0].requiresManualReview, true);
    assert.equal(items[0].ingestionStatus, 'pending_review');
  }
});

test('armed forces, national education, insurance and BEL sources are accepted by the central parser', () => {
 const sources = [
  ['indian_army','https://joinindianarmy.nic.in/','Indian Army','central_defence'],
  ['indian_navy','https://www.joinindiannavy.gov.in/','Indian Navy','central_defence'],
  ['indian_airforce','https://careerairforce.gov.in/','Indian Air Force','central_defence'],
  ['ctet_cbse','https://ctet.nic.in/','Central Teacher Eligibility Test (CTET)','education'],
  ['kvs_delhi','https://kvs.gov.in/','Kendriya Vidyalaya Sangathan (KVS)','education'],
  ['lic_careers','https://licindia.in/','Life Insurance Corporation of India (LIC)','insurance'],
  ['niacl_careers','https://www.newindia.co.in/','The New India Assurance Company Limited (NIACL)','insurance'],
  ['bel_psu','https://bel-india.in/','Bharat Electronics Limited (BEL)','psu']
 ];
 for (const [key,url,organization,category] of sources) {
  const html='<a href="/recruitment-notification">Recruitment Notification for eligible candidates</a><a href="https://evil.example/recruitment">Recruitment Vacancy</a>';
  const items=parseCentralRecruitmentLinks(html,{key,url});
  assert.equal(items.length,1,key);
  assert.equal(items[0].sourceKey,key);
  assert.equal(items[0].organization,organization);
  assert.equal(items[0].category,category);
  assert.equal(items[0].detailsLink,new URL('/recruitment-notification',url).toString());
  assert.equal(items[0].applyLink,'');
  assert.equal(items[0].requiresManualReview,true);
  assert.equal(items[0].ingestionStatus,'pending_review');
 }
});

test('TNRD state-level recruitment source is registered and emits only manual-review notice links', () => {
  const source = {
    key: 'tnrd_recruitment',
    name: 'Tamil Nadu Rural Development and Panchayat Raj Department (TNRD)',
    url: 'https://tnrd.tn.gov.in/'
  };
  const html = '<a href="/announcements/recruitment">Recruitment Notification for Village Panchayat Secretary</a><a href="https://evil.example/recruitment">Recruitment Vacancy</a>';
  const items = parseCentralRecruitmentLinks(html, source);
  assert.equal(items.length, 1);
  assert.equal(items[0].sourceKey, source.key);
  assert.equal(items[0].category, 'rural_development_panchayat_raj');
  assert.equal(items[0].detailsLink, 'https://tnrd.tn.gov.in/announcements/recruitment');
  assert.equal(items[0].applyLink, '');
  assert.equal(items[0].requiresManualReview, true);
  assert.equal(items[0].ingestionStatus, 'pending_review');
});
