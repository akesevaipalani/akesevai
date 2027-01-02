import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  unicodeToBamini,
  baminiToUnicode,
  unicodeToVanavil,
  vanavilToUnicode,
  convertTamilText,
  isConversionModeSupported,
  VANAVIL_CONVERSION_SUPPORTED,
  SUPPORTED_TAMIL_CONVERTER_MODES
} from './tamilFontConverterHelper.js';
import { printElement } from './printHelper.js';
import { publicPages } from '../data/pageManifest.js';
import { PAGE_SEO_MAP, resolveRouteSeo } from '../data/seoRoutesConfig.js';
import { SEO03_SERVICE_PAGES } from '../data/seo03ServicePagesData.js';
import { CITY_DEDICATED_GUIDES, TAMIL_NADU_16_CITIES } from '../data/regionalCitiesData.js';
import { getToolBySlugOrId } from '../data/photoToolsData.js';
import { injectSeoMetadata } from '../../api/_ssrHandler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const readRepoFile = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

// =========================================================================
// 1. H-2156-1 & L-2156-1: EXHAUSTIVE TAMIL FONT CONVERTER REGRESSION TESTS
// =========================================================================
test('H-2156-1 (Matrix): All 313 Tamil syllables (incl. 305 audited + full Grantha/Ksha) have zero collisions and 100% Unicode -> Bamini -> Unicode round-trip', () => {
  const consonants = [
    'க', 'ங', 'ச', 'ஞ', 'ட', 'ண', 'த', 'ந', 'ப', 'ம', 'ய', 'ர', 'ல', 'வ', 'ழ', 'ள', 'ற', 'ன',
    'ஜ', 'ஷ', 'ஸ', 'ஹ', 'க்ஷ'
  ];
  const vowelModifiers = ['', 'ா', 'ி', 'ீ', 'ு', 'ூ', 'ெ', 'ே', 'ை', 'ொ', 'ோ', 'ௌ', '்'];
  const standalone = ['அ', 'ஆ', 'இ', 'ஈ', 'உ', 'ஊ', 'எ', 'ஏ', 'ஐ', 'ஒ', 'ஓ', 'ஔ', 'ஃ', 'ஸ்ரீ'];

  const allSyllables = [];
  for (const c of consonants) {
    for (const v of vowelModifiers) {
      allSyllables.push(c + v);
    }
  }
  allSyllables.push(...standalone);
  assert.equal(allSyllables.length, 313, 'Matrix must cover all 313 canonical Tamil syllables');

  const seenBamini = new Map();
  const failures = [];

  for (const syl of allSyllables) {
    const bamini = unicodeToBamini(syl);
    const roundTrip = baminiToUnicode(bamini);

    if (!bamini || /[\u0B80-\u0BFF]/.test(bamini)) {
      failures.push(`Unconverted Tamil codepoint left in Bamini for "${syl}": ${JSON.stringify(bamini)}`);
    }
    if (seenBamini.has(bamini)) {
      failures.push(`Glyph collision for ${JSON.stringify(bamini)}: "${seenBamini.get(bamini)}" vs "${syl}"`);
    } else {
      seenBamini.set(bamini, syl);
    }
    if (roundTrip !== syl) {
      failures.push(`Round-trip mismatch: "${syl}" -> ${JSON.stringify(bamini)} -> "${roundTrip}"`);
    }
  }

  assert.equal(failures.length, 0, `Tamil syllable failures:\n${failures.join('\n')}`);
});

test('H-2156-1 (Words & Sample): Everyday Tamil words, previously broken words, legacy aliases, and Load Sample string round-trip cleanly', () => {
  const words = [
    'பதிவு', 'தீர்வு', 'அளவு', 'உதவு', 'முடிவு', 'கூட்டம்',
    'ஆனால்', 'அனாதி', 'அனுமதி', 'அண்ணா', 'நன்றி', 'பணம்',
    'ஹரி', 'டூவீலர்', 'ஹோட்டல்', 'ஹைதராபாத்',
    'லக்ஷ்மி', 'பக்ஷி', 'ரக்ஷா', 'அக்ஷயா', 'க்ஷேமம்', 'க்ஷொ', 'க்ஷோ', 'க்ஷௌ',
    'ஔவையார்', 'ஸ்ரீரங்கம்', 'தமிழ்நாடு', 'அனைவருக்கும்', 'வணக்கம்', 'பழனி',
    'வாரிசு சான்றிதழ்', 'முதல் பட்டதாரி', 'பூர்வீக சான்றிதழ்', 'குடும்ப அட்டை',
    'வருவாய்த்துறை', 'தூத்துக்குடி', 'மூன்று', 'பூங்கா', 'ரூபாய்', 'நூலகம்',
    'ணொ', 'ணோ', 'றொ', 'றோ', 'னொ', 'னோ', 'இ-சேவை மையம்',
    'தமிழ்நாடு அரசு இ-சேவை மையம் - பழனி. அனைவருக்கும் வணக்கம்!'
  ];

  for (const word of words) {
    const bam = convertTamilText(word, 'unicode-to-bamini');
    assert.equal(/[\u0B80-\u0BFF]/.test(bam), false, `Leftover Tamil Unicode in Bamini output for "${word}": ${bam}`);
    const back = convertTamilText(bam, 'bamini-to-unicode');
    assert.equal(back, word, `Round-trip failed for "${word}" -> "${bam}" -> "${back}"`);
  }

  // Verify specific canonical Bamini mappings from verified encoding references
  assert.equal(unicodeToBamini('கூ'), '$');
  assert.equal(unicodeToBamini('வு'), 'T');
  assert.equal(unicodeToBamini('டூ'), '^');
  assert.equal(unicodeToBamini('ஹ'), '`');
  assert.equal(unicodeToBamini('க்ஷ'), '~');
  assert.equal(unicodeToBamini('ஸ்ரீ'), '=');
  assert.equal(unicodeToBamini('னா'), 'dh');
  assert.equal(unicodeToBamini('னு'), 'D');
  assert.equal(unicodeToBamini('ங'), 'q');
  assert.equal(unicodeToBamini('ஞ'), 'Q');
  assert.equal(unicodeToBamini('ணு'), 'Z');
  assert.equal(unicodeToBamini('று'), 'W');

  // Legacy decode aliases for க்ஷ (f;\) still decode cleanly to Unicode
  assert.equal(baminiToUnicode('f;\\'), 'க்ஷ');
  assert.equal(baminiToUnicode('f;\\;'), 'க்ஷ்');

  // Engine Load Sample string matches canonical Bamini output with zero comma self-corruption
  const engineSrc = readRepoFile('src/components/tools/TamilFontConverterEngine.jsx');
  assert.ok(
    engineSrc.includes('தமிழ்நாடு அரசு இ-சேவை மையம் - பழனி. அனைவருக்கும் வணக்கம்!'),
    'Load Sample Unicode string must avoid raw comma'
  );
  assert.equal(
    unicodeToBamini('தமிழ்நாடு அரசு இ-சேவை மையம் - பழனி. அனைவருக்கும் வணக்கம்!'),
    'jkpo;ehL muR ,-Brit ikak; - godp. midtUf;Fk; tzf;fk;!'
  );
});

test('H-2156-1 & L-2156-1: Vanavil-Avvaiyar is explicitly disabled and clipboard fallback handles rejections', () => {
  assert.equal(VANAVIL_CONVERSION_SUPPORTED, false);
  assert.deepEqual(SUPPORTED_TAMIL_CONVERTER_MODES, ['unicode-to-bamini', 'bamini-to-unicode']);
  assert.equal(isConversionModeSupported('unicode-to-vanavil'), false);
  assert.equal(isConversionModeSupported('vanavil-to-unicode'), false);

  assert.throws(() => unicodeToVanavil('தமிழ்'), /VANAVIL_UNSUPPORTED/);
  assert.throws(() => vanavilToUnicode('jkpo;'), /VANAVIL_UNSUPPORTED/);
  assert.throws(() => convertTamilText('தமிழ்', 'unicode-to-vanavil'), /UNSUPPORTED_CONVERSION_MODE/);
  assert.throws(() => convertTamilText('jkpo;', 'vanavil-to-unicode'), /UNSUPPORTED_CONVERSION_MODE/);

  const engineSrc = readRepoFile('src/components/tools/TamilFontConverterEngine.jsx');
  assert.ok(engineSrc.includes('copyTextWithFallback'), 'Engine must use clipboard fallback');
  assert.ok(engineSrc.includes("execCommand('copy')"), 'Clipboard fallback must support execCommand');
  assert.ok(engineSrc.includes('disabled={!tab.supported}'), 'Unsupported Vanavil tab must be disabled');
});

// =========================================================================
// 2. M-2156-1, M-2156-2 & L-2156-2: PRINT FALLBACK, RACE & MULTIPAGE TESTS
// =========================================================================
function createPrintDomHarness() {
  const listeners = new Map();
  const bodyChildren = [];
  const headChildren = [];
  const bodyClasses = new Set();
  const timers = new Map();
  let nextTimerId = 1;
  let printCount = 0;

  const makeEl = (tag, id = '', cls = '') => {
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: cls,
      children: [],
      style: {},
      textContent: '',
      width: 0,
      height: 0,
      parentNode: null,
      _drawImageCalls: [],
      classList: {
        add: (...c) => c.forEach((x) => bodyClasses.add(x)),
        remove: (...c) => c.forEach((x) => bodyClasses.delete(x)),
        contains: (x) => bodyClasses.has(x)
      },
      getContext(type) {
        if (type !== '2d') return null;
        return {
          drawImage(src, x, y) {
            el._drawImageCalls.push({ src, x, y });
          }
        };
      },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      remove() {
        for (const list of [bodyChildren, headChildren]) {
          const idx = list.indexOf(this);
          if (idx >= 0) list.splice(idx, 1);
        }
        this.parentNode = null;
      },
      cloneNode() {
        return makeEl(tag, id, cls);
      },
      querySelectorAll() { return []; },
      querySelector() { return null; }
    };
    return el;
  };

  const orig = {
    window: globalThis.window,
    document: globalThis.document,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    HTMLElement: globalThis.HTMLElement
  };

  class FakeHTMLElement {}
  globalThis.HTMLElement = FakeHTMLElement;

  const makeDomEl = (tag, id = '', cls = '') => {
    const el = makeEl(tag, id, cls);
    Object.setPrototypeOf(el, FakeHTMLElement.prototype);
    return el;
  };

  const elementsById = new Map();

  globalThis.document = {
    body: {
      classList: {
        add: (...c) => c.forEach((x) => bodyClasses.add(x)),
        remove: (...c) => c.forEach((x) => bodyClasses.delete(x)),
        contains: (x) => bodyClasses.has(x)
      },
      appendChild(el) { el.parentNode = this; bodyChildren.push(el); return el; }
    },
    head: {
      appendChild(el) { el.parentNode = this; headChildren.push(el); return el; }
    },
    getElementById(id) {
      return (
        bodyChildren.find((c) => c.id === id) ||
        headChildren.find((c) => c.id === id) ||
        elementsById.get(id) ||
        null
      );
    },
    querySelector(sel) {
      if (sel.startsWith('#')) return elementsById.get(sel.slice(1)) || null;
      return null;
    },
    querySelectorAll() { return []; },
    createElement(tag) { return makeDomEl(tag); },
    title: 'AK E-SEVAI Portal'
  };

  globalThis.window = {
    addEventListener(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, new Set());
      listeners.get(evt).add(fn);
    },
    removeEventListener(evt, fn) {
      listeners.get(evt)?.delete(fn);
    },
    focus() {},
    print() { printCount++; }
  };

  globalThis.setTimeout = (fn, ms) => {
    const id = nextTimerId++;
    timers.set(id, { fn, ms, cleared: false });
    return id;
  };
  globalThis.clearTimeout = (id) => {
    const entry = timers.get(id);
    if (entry) entry.cleared = true;
  };

  return {
    makeDomEl,
    elementsById,
    bodyChildren,
    headChildren,
    bodyClasses,
    timers,
    listeners,
    getPrintCount: () => printCount,
    triggerAfterPrint() {
      for (const fn of [...(listeners.get('afterprint') || [])]) fn();
    },
    restore() {
      globalThis.window = orig.window;
      globalThis.document = orig.document;
      globalThis.setTimeout = orig.setTimeout;
      globalThis.clearTimeout = orig.clearTimeout;
      globalThis.HTMLElement = orig.HTMLElement;
    }
  };
}

test('M-2156-1: Root <canvas> print fallback copies bitmap pixels and emits valid CSS @page size (never "auto landscape")', async () => {
  const h = createPrintDomHarness();
  try {
    const canvas = h.makeDomEl('canvas', 'passport-sheet-canvas');
    canvas.width = 1800;
    canvas.height = 1200;

    const ok = await printElement(canvas, {
      title: 'AkEsevai_Passport_Sheet_4x6',
      pageSize: 'auto',
      orientation: 'landscape',
      singlePage: true
    });
    assert.equal(ok, true);
    assert.equal(h.getPrintCount(), 1);

    const container = h.bodyChildren.find((c) => c.id === 'ake-print-isolated-container');
    assert.ok(container, 'Print container must be mounted');
    assert.equal(container.className, 'ake-single-page-print');
    const clonedCanvas = container.children[0];
    assert.equal(clonedCanvas.width, 1800);
    assert.equal(clonedCanvas.height, 1200);
    assert.equal(clonedCanvas._drawImageCalls.length, 1, 'Root canvas bitmap MUST be drawn onto clone');
    assert.equal(clonedCanvas._drawImageCalls[0].src, canvas);

    const styleEl = h.headChildren.find((c) => c.id === 'ake-print-dynamic-style');
    assert.ok(styleEl, 'Dynamic print stylesheet must be injected');
    assert.equal(styleEl.textContent.includes('auto landscape'), false, 'Invalid CSS "auto landscape" must never be emitted');
    assert.equal(styleEl.textContent.includes('auto portrait'), false, 'Invalid CSS "auto portrait" must never be emitted');
    assert.ok(styleEl.textContent.includes('size: landscape;'), 'auto + landscape must emit valid "size: landscape;"');

    h.triggerAfterPrint();
  } finally {
    h.restore();
  }
});

test('M-2156-2 & L-2156-2: Multipage reports allow natural page breaks, rapid repeat prints cancel prior timer without race, and hygiene checks pass', async () => {
  const h = createPrintDomHarness();
  try {
    const reportEl = h.makeDomEl('div', 'admin-revenue-report-print-area', 'printable-card');
    h.elementsById.set('admin-revenue-report-print-area', reportEl);

    // First print (multipage default: singlePage=false)
    await printElement('admin-revenue-report-print-area', { title: 'Report_1', pageSize: 'a4' });
    const style1 = h.headChildren.find((c) => c.id === 'ake-print-dynamic-style');
    assert.ok(style1.textContent.includes('break-inside: auto !important;'), 'Multipage print must NOT force break-inside: avoid');
    assert.equal(globalThis.document.title, 'Report_1');
    const firstTimerEntry = [...h.timers.values()].find((t) => t.ms === 60000);
    assert.ok(firstTimerEntry && !firstTimerEntry.cleared, 'First 60s cleanup timer should be active');

    // Second rapid print before first afterprint fires -> cancels first timer cleanly
    await printElement('admin-revenue-report-print-area', { title: 'Report_2', pageSize: 'a4' });
    assert.equal(firstTimerEntry.cleared, true, 'First timer MUST be canceled when a second print starts');
    assert.equal(globalThis.document.title, 'Report_2');
    assert.equal(h.bodyClasses.has('ake-printing-active'), true);

    // afterprint cleans up second print and cancels second timer
    const secondTimerEntry = [...h.timers.values()].filter((t) => t.ms === 60000)[1];
    h.triggerAfterPrint();
    assert.equal(secondTimerEntry.cleared, true, 'afterprint MUST cancel active fallback timer');
    assert.equal(h.bodyClasses.has('ake-printing-active'), false);
    assert.equal(globalThis.document.title, 'AK E-SEVAI Portal');
  } finally {
    h.restore();
  }

  // Static hygiene checks (L-2156-2 & M-2156-2)
  const tokenPassSrc = readRepoFile('src/components/TokenPass.jsx');
  assert.equal(tokenPassSrc.includes('setTimeout(restoreState, 10000)'), false, 'TokenPass must not use uncanceled 10s timeout');
  assert.ok(tokenPassSrc.includes("printElement('token-print-area'"), 'TokenPass must delegate pass printing to printElement');
  assert.ok(tokenPassSrc.includes("printElement('token-pending-card'"), 'TokenPass must delegate pending receipt printing to printElement');

  const photoMakerSrc = readRepoFile('src/pages/PhotoMakerPage.jsx');
  assert.ok(photoMakerSrc.includes('URL.revokeObjectURL('), 'PhotoMakerPage must revoke blob URLs');

  const mainJsx = readRepoFile('src/main.jsx');
  assert.equal(mainJsx.includes("import './styles/print.css'"), false, 'main.jsx must not duplicate print.css already imported by index.css');
  const indexCss = readRepoFile('src/styles/index.css');
  assert.ok(indexCss.includes("@import './print.css'"), 'index.css must still import print.css');
});

// =========================================================================
// 3. SEO ROUTES, SITEMAP & SSR VALIDATION (L-2156-5)
// =========================================================================
test('SEO & Sitemap: All 15 new routes resolve HTTP 200, inject SSR metadata, and sitemap counts & lastmod are accurate', () => {
  const newCore = ['legal-heir-certificate', 'first-graduate-certificate', 'nativity-certificate', 'palani-esevai-services'];
  const newCities = [
    'dindigul', 'tirunelveli', 'erode', 'thanjavur', 'vellore',
    'tiruppur', 'kanyakumari', 'thoothukudi', 'karur', 'namakkal'
  ].map((c) => `${c}-online-esevai-assistance`);

  const manifestIds = new Set(publicPages.map((p) => p.id));
  const sitemap = readRepoFile('public/sitemap.xml');
  const templateHtml = readRepoFile('index.html');

  assert.ok(sitemap.includes('(46 Canonical Pages)'), 'Sitemap core/city comment count must match 46');
  assert.ok(sitemap.includes('(32 Canonical Tool URLs)'), 'Sitemap tool comment count must match 32');
  const locMatches = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(locMatches.length, 78, 'Sitemap must have exactly 78 canonical URLs');
  assert.equal(new Set(locMatches).size, locMatches.length, 'Sitemap must have zero duplicate URLs');
  assert.equal(sitemap.includes('<lastmod>2026-11-17</lastmod>'), false, 'Stale 2026-11-17 lastmod should be updated');

  for (const route of [...newCore, ...newCities]) {
    assert.ok(manifestIds.has(route), `pageManifest missing ${route}`);
    assert.ok(PAGE_SEO_MAP[route], `PAGE_SEO_MAP missing ${route}`);
    assert.ok(sitemap.includes(`<loc>https://www.akesevai.com/${route}</loc>`), `sitemap missing /${route}`);

    const resolved = resolveRouteSeo(`/${route}`);
    assert.equal(resolved.status, 200, `SSR /${route} must return 200`);
    assert.equal(resolved.noindex, false, `SSR /${route} must be indexable`);
    const html = injectSeoMetadata(templateHtml, resolved);
    assert.ok(html.includes(resolved.seo.canonical), `SSR HTML missing canonical for /${route}`);
  }

  for (const cityRoute of newCities) {
    assert.ok(CITY_DEDICATED_GUIDES[cityRoute], `CITY_DEDICATED_GUIDES missing ${cityRoute}`);
    assert.ok(
      TAMIL_NADU_16_CITIES.some((c) => c.dedicatedSlug === `/${cityRoute}`),
      `TAMIL_NADU_16_CITIES missing dedicatedSlug /${cityRoute}`
    );
  }

  assert.ok(getToolBySlugOrId('tamil-font-converter'));
  assert.equal(resolveRouteSeo('/tools/tamil-font-converter').status, 200);
  assert.ok(sitemap.includes('<loc>https://www.akesevai.com/tools/tamil-font-converter</loc>'));
});

// =========================================================================
// 4. M-2156-3 TO M-2156-6 & L-2156-3/L-2156-4: GOVT INFO & PRIVATE DESK
// =========================================================================
test('M-2156-3..6 & L-2156-3..4: Verified government codes/citations preserved, unverified claims & official-sounding private labels removed', () => {
  const citiesSrc = readRepoFile('src/data/regionalCitiesData.js');
  assert.equal(citiesSrc.includes('REV-107'), false, 'Incorrect REV-107 code must not appear for Small/Marginal Farmer');
  assert.ok(citiesSrc.includes('REV-117'), 'Verified REV-117 code must be used for Small/Marginal Farmer');

  const seo03Src = readRepoFile('src/data/seo03ServicePagesData.js');
  // Unverified items must be gone
  assert.equal(seo03Src.includes('21052026022251051.pdf'), false, 'Unverified/broken prospectus PDF link must be removed');
  assert.equal(seo03Src.includes('22894/J2/2011'), false, 'Unverified circular 22894/J2/2011 must be removed');
  assert.equal(seo03Src.includes('18237 of 2013'), false, 'Unverified W.P. 18237 of 2013 must be removed');
  assert.equal(seo03Src.includes('Clause 8(b)'), false, 'Unverified Prospectus sub-clause letter 8(b) must be removed');
  assert.equal(seo03Src.includes('Clause 8(g)'), false, 'Unverified Prospectus sub-clause letter 8(g) must be removed');

  // Verified official references must remain intact
  assert.ok(seo03Src.includes('REV-114') && seo03Src.includes('REV-104') && seo03Src.includes('REV-102'));
  assert.ok(seo03Src.includes('478') && seo03Src.includes('110') && seo03Src.includes('Clause 2(E)'));
  assert.ok(seo03Src.includes('G.O. (Ms) No. 85') && seo03Src.includes('16.04.2010'));
  assert.ok(seo03Src.includes('60 Rupees'));

  // L-2156-3: Nativity Tamil terminology clearly distinguishes Nativity vs Residence
  const nativity = SEO03_SERVICE_PAGES['nativity-certificate'];
  assert.ok(nativity.h1Ta.includes('பூர்வீக') && nativity.h1Ta.includes('பிறப்பிடச் சான்றிதழ்'));

  // M-2156-6: Private service desk wording (no misleading government authority wording)
  const palaniSrc = readRepoFile('src/pages/PalaniEsevaiServicesPage.jsx');
  assert.equal(palaniSrc.includes('அங்கீகரிக்கப்பட்ட வழிகாட்டல்'), false, 'Palani page must not claim government authorization');
  assert.ok(palaniSrc.includes('வெளிப்படையான தனியார் உதவி மையம்'));

  const smartDeskSrc = readRepoFile('src/components/AdminSevaiSmartDesk.jsx');
  assert.equal(smartDeskSrc.includes('OFFICIAL ACKNOWLEDGEMENT RECEIPT'), false, 'Private desk receipt must not say OFFICIAL ACKNOWLEDGEMENT RECEIPT');
  assert.equal(smartDeskSrc.includes('E-SEVAI VERIFIED'), false, 'Private desk receipt must not display E-SEVAI VERIFIED seal');
  assert.equal(smartDeskSrc.includes('GOVT ASSISTANCE DESK'), false, 'Private desk receipt must not say GOVT ASSISTANCE DESK');
  assert.ok(smartDeskSrc.includes('PRIVATE SERVICE CENTRE'));

  const apptSrc = readRepoFile('src/components/AppointmentSlotBooking.jsx');
  assert.equal(apptSrc.includes('OFFICIAL WALK-IN APPOINTMENT PASS'), false);
  assert.ok(apptSrc.includes('PRIVATE SERVICE CENTRE'));
});
