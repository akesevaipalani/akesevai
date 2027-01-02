// src/utils/tamilFontConverterHelper.js
// Verified Bidirectional Tamil Unicode <-> Bamini Font Converter
//
// Encoding reference:
// - Standard Bamini TTF / Suratha Bamini / Open-Tamil (bamini2unicode) layout
// - Single-pass longest-match tokenization prevents partial replacements,
//   split-vowel corruption, and glyph collisions across all 305+ Tamil syllables.
//
// Vanavil-Avvaiyar Notice:
// - Vanavil-Avvaiyar uses a distinct legacy glyph table incompatible with Bamini.
// - Vanavil conversion is intentionally disabled until its glyph table is
//   independently verified against a primary Vanavil-Avvaiyar TTF reference.

export const VANAVIL_CONVERSION_SUPPORTED = false;

export const SUPPORTED_TAMIL_CONVERTER_MODES = Object.freeze([
  'unicode-to-bamini',
  'bamini-to-unicode'
]);

export function isConversionModeSupported(mode) {
  return SUPPORTED_TAMIL_CONVERTER_MODES.includes(mode);
}

// ============================================================================
// CANONICAL BAMINI ENCODING TABLES (ZERO-COLLISION VERIFIED)
// ============================================================================

// Standalone Vowels & Aaytham (13)
// Note: In Bamini TTF, ',' represents 'இ' and '/' represents 'ஃ'.
const UNICODE_TO_BAMINI_VOWELS = {
  'அ': 'm',
  'ஆ': 'M',
  'இ': ',',
  'ஈ': '<',
  'உ': 'c',
  'ஊ': 'C',
  'எ': 'v',
  'ஏ': 'V',
  'ஐ': 'I',
  'ஒ': 'x',
  'ஓ': 'X',
  'ஔ': 'xs',
  'ஃ': '/'
};

// Base Consonants (18 Tamil + 4 Grantha + 1 Ksha conjunct = 23)
// Verified standard Bamini TTF keys:
// - ங = 'q', ஞ = 'Q'
// - ஜ = '[', ஷ = '\', ஸ = ']', ஹ = '`', க்ஷ = '~'
const UNICODE_TO_BAMINI_CONSONANTS = {
  'க': 'f',
  'ங': 'q',
  'ச': 'r',
  'ஞ': 'Q',
  'ட': 'l',
  'ண': 'z',
  'த': 'j',
  'ந': 'e',
  'ப': 'g',
  'ம': 'k',
  'ய': 'a',
  'ர': 'u',
  'ல': 'y',
  'வ': 't',
  'ழ': 'o',
  'ள': 's',
  'ற': 'w',
  'ன': 'd',
  'ஜ': '[',
  'ஷ': '\\',
  'ஸ': ']',
  'ஹ': '`',
  'க்ஷ': '~'
};

// Dedicated single-key U-karam glyphs (16 standard Tamil consonants)
const UNICODE_TO_BAMINI_U_SINGLE = {
  'கு': 'F',
  'சு': 'R',
  'டு': 'L',
  'ணு': 'Z',
  'து': 'J',
  'நு': 'E',
  'பு': 'G',
  'மு': 'K',
  'யு': 'A',
  'ரு': 'U',
  'லு': 'Y',
  'வு': 'T',
  'ழு': 'O',
  'ளு': 'S',
  'று': 'W',
  'னு': 'D'
};

// Dedicated single-key UU-karam glyphs (5) + U-glyph + '}' hook (11)
const UNICODE_TO_BAMINI_UU_OVERRIDES = {
  'கூ': '$',
  'சூ': '#',
  'டூ': '^',
  'மூ': '%',
  'ரூ': '&',
  'ணூ': 'Z}',
  'தூ': 'J}',
  'நூ': 'E}',
  'பூ': 'G}',
  'யூ': 'A}',
  'லூ': 'Y}',
  'வூ': 'T}',
  'ழூ': 'O}',
  'ளூ': 'S}',
  'றூ': 'W}',
  'னூ': 'D}'
};

// Special compound glyph
const UNICODE_TO_BAMINI_SPECIAL = {
  'ஸ்ரீ': '='
};

/**
 * Build complete bijective Unicode <-> Bamini dictionaries.
 * Every consonant (including Grantha & க்ஷ) gets all 13 forms cleanly.
 */
function buildBaminiTables() {
  const u2b = new Map();
  const b2u = new Map();

  const register = (uni, bam) => {
    if (u2b.has(uni)) {
      throw new Error(`Duplicate Unicode mapping for ${uni}`);
    }
    if (b2u.has(bam)) {
      throw new Error(`Bamini glyph collision for "${bam}" (${b2u.get(bam)} vs ${uni})`);
    }
    u2b.set(uni, bam);
    b2u.set(bam, uni);
  };

  // 1. Special compound (ஸ்ரீ)
  for (const [uni, bam] of Object.entries(UNICODE_TO_BAMINI_SPECIAL)) {
    register(uni, bam);
  }

  // 2. All 23 consonants × 13 syllable forms
  for (const [uCons, bCons] of Object.entries(UNICODE_TO_BAMINI_CONSONANTS)) {
    // Virama (Mei Ezhuthu)
    register(`${uCons}்`, `${bCons};`);

    // Split vowels: ொ (e + aa), ோ (ee + aa), ௌ (e + au-length)
    register(`${uCons}ொ`, `b${bCons}h`);
    register(`${uCons}ோ`, `B${bCons}h`);
    register(`${uCons}ௌ`, `b${bCons}s`);

    // Pre-base vowels: ெ, ே, ை
    register(`${uCons}ெ`, `b${bCons}`);
    register(`${uCons}ே`, `B${bCons}`);
    register(`${uCons}ை`, `i${bCons}`);

    // Post-base vowels: ா, ி, ீ
    register(`${uCons}ா`, `${bCons}h`);
    register(`${uCons}ி`, `${bCons}p`);
    register(`${uCons}ீ`, `${bCons}P`);

    // U-karam (ு): dedicated single key or consonant + '+'
    const uForm = `${uCons}ு`;
    const uBam = UNICODE_TO_BAMINI_U_SINGLE[uForm] || `${bCons}+`;
    register(uForm, uBam);

    // UU-karam (ூ): dedicated single key / U + '}' or consonant + '}'
    const uuForm = `${uCons}ூ`;
    const uuBam = UNICODE_TO_BAMINI_UU_OVERRIDES[uuForm] || `${bCons}}`;
    register(uuForm, uuBam);

    // Bare consonant (Uyirmei 'a' series)
    register(uCons, bCons);
  }

  // 3. Standalone vowels & Aaytham
  for (const [uni, bam] of Object.entries(UNICODE_TO_BAMINI_VOWELS)) {
    register(uni, bam);
  }

  // 4. Decode-only legacy input aliases (accepted when decoding Bamini -> Unicode)
  // Does not override canonical encode mappings.
  const b2uDecodeAliases = [
    ['bf;\\h', 'க்ஷொ'],
    ['Bf;\\h', 'க்ஷோ'],
    ['bf;\\s', 'க்ஷௌ'],
    ['bf;\\', 'க்ஷெ'],
    ['Bf;\\', 'க்ஷே'],
    ['if;\\', 'க்ஷை'],
    ['f;\\h', 'க்ஷா'],
    ['f;\\p', 'க்ஷி'],
    ['f;\\P', 'க்ஷீ'],
    ['f;\\+', 'க்ஷு'],
    ['f;\\}', 'க்ஷூ'],
    ['f;\\;', 'க்ஷ்'],
    ['f;\\', 'க்ஷ']
  ];
  for (const [bamAlias, uniTarget] of b2uDecodeAliases) {
    if (!b2u.has(bamAlias)) {
      b2u.set(bamAlias, uniTarget);
    }
  }

  return { u2b, b2u };
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildLongestMatchRegex(map) {
  const keys = Array.from(map.keys()).sort((a, b) => b.length - a.length);
  return new RegExp(keys.map(escapeRegex).join('|'), 'g');
}

const { u2b: UNICODE_TO_BAMINI_MAP, b2u: BAMINI_TO_UNICODE_MAP } = buildBaminiTables();
const UNICODE_TO_BAMINI_REGEX = buildLongestMatchRegex(UNICODE_TO_BAMINI_MAP);
const BAMINI_TO_UNICODE_REGEX = buildLongestMatchRegex(BAMINI_TO_UNICODE_MAP);

/**
 * Convert standard Unicode Tamil text to verified Bamini font layout.
 * Normalizes NFC and performs a single-pass longest-match tokenization.
 */
export function unicodeToBamini(src = '') {
  if (!src) return '';
  const normalized = String(src).normalize('NFC');
  return normalized.replace(UNICODE_TO_BAMINI_REGEX, (match) => UNICODE_TO_BAMINI_MAP.get(match) ?? match);
}

/**
 * Convert Bamini font text to standard Unicode Tamil.
 * Performs a single-pass longest-match tokenization (collision-free).
 */
export function baminiToUnicode(src = '') {
  if (!src) return '';
  return String(src).replace(BAMINI_TO_UNICODE_REGEX, (match) => BAMINI_TO_UNICODE_MAP.get(match) ?? match);
}

/**
 * Vanavil-Avvaiyar conversion is explicitly disabled pending verified primary TTF tables.
 */
export function unicodeToVanavil() {
  throw new Error(
    'VANAVIL_UNSUPPORTED: Vanavil-Avvaiyar encoding conversion is disabled pending verified font mapping tables. Please use Bamini conversion.'
  );
}

/**
 * Vanavil-Avvaiyar decoding is explicitly disabled pending verified primary TTF tables.
 */
export function vanavilToUnicode() {
  throw new Error(
    'VANAVIL_UNSUPPORTED: Vanavil-Avvaiyar encoding conversion is disabled pending verified font mapping tables. Please use Bamini conversion.'
  );
}

/**
 * Master dispatcher supporting verified Tamil font conversion modes.
 */
export function convertTamilText(text = '', mode = 'unicode-to-bamini') {
  if (!isConversionModeSupported(mode)) {
    throw new Error(
      `UNSUPPORTED_CONVERSION_MODE: Conversion mode "${mode}" is disabled or unsupported. Supported modes: ${SUPPORTED_TAMIL_CONVERTER_MODES.join(', ')}.`
    );
  }
  if (!text) return '';
  switch (mode) {
    case 'unicode-to-bamini':
      return unicodeToBamini(text);
    case 'bamini-to-unicode':
      return baminiToUnicode(text);
    default:
      return text;
  }
}
