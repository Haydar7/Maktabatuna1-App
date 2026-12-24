/*!
 * Maktabatuna Local TTS — Arabic Text Preprocessing, Protection & MSA Phonemizer
 * Faithful JavaScript port of:
 *   - oddadmix/tiny-voca-arabic-v2.1/code/numbers.py
 *   - oddadmix/tiny-voca-arabic-v2.1/code/arabic_frontend.py
 *   - oddadmix/tiny-voca-arabic-v2.1/code/text.py
 * License: Apache-2.0
 *
 * Extended with heritage/religious text protection:
 *   - Detects pre-diacritized text (Quranic verses, vowelled Hadith) and locks original tashkeel.
 *   - Applies local user pronunciation dictionary (lexicon) without ever mutating source book files.
 *   - Expands classic scholarly abbreviations safely for listening.
 *   - Supports excluding passages from automatic processing.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MaktabatunaTTSArabic = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const FRONTEND_VERSION = 'ar-1-maktabatuna';

  /* ---------- Exact symbols from onnx/model.json (append-only!) ---------- */
  const PAD = '<pad>', BOS = '<bos>', EOS = '<eos>', SP = '<sp>', UNK = '<unk>';
  const SPECIALS = [PAD, BOS, EOS, SP, UNK];
  const PUNCTUATION = [',', '.', '?', '!', ';', ':', '…'];
  const PUNCT_MAP = {
    '،': ',', ',': ',',
    '.': '.',
    '؟': '?', '?': '?',
    '!': '!',
    '؛': ';', ';': ';',
    ':': ':',
    '…': '…',
  };

  const FATHA = '\u064E', DAMMA = '\u064F', KASRA = '\u0650';
  const SUKUN = '\u0652', SHADDA = '\u0651';
  const FATHATAN = '\u064B', DAMMATAN = '\u064C', KASRATAN = '\u064D';
  const DAGGER = '\u0670';
  const MARKS = new Set([FATHA, DAMMA, KASRA, SUKUN, SHADDA, FATHATAN, DAMMATAN, KASRATAN, DAGGER]);
  const EXTRA_QURAN_MARKS = /[\u0610-\u061A\u06D6-\u06ED\u0653-\u065F\u08D3-\u08E1\u08E3-\u08FF]/g;
  const SHORT = { [FATHA]: 'a', [DAMMA]: 'u', [KASRA]: 'i' };
  const TANWEEN = { [FATHATAN]: 'a', [DAMMATAN]: 'u', [KASRATAN]: 'i' };

  const CONS = {
    'ء': 'ʔ', 'أ': 'ʔ', 'إ': 'ʔ', 'ؤ': 'ʔ', 'ئ': 'ʔ',
    'ب': 'b', 'ت': 't', 'ث': 'θ', 'ج': 'dʒ', 'ح': 'ħ',
    'خ': 'x', 'د': 'd', 'ذ': 'ð', 'ر': 'r', 'ز': 'z',
    'س': 's', 'ش': 'ʃ', 'ص': 'sˤ', 'ض': 'dˤ', 'ط': 'tˤ',
    'ظ': 'ðˤ', 'ع': 'ʕ', 'غ': 'ɣ', 'ف': 'f', 'ق': 'q',
    'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h',
    'و': 'w', 'ي': 'j', 'ة': 't',
  };
  const SUN = new Set('تثدذرزسشصضطظلن'.split(''));
  const EMPHATIC = new Set(['sˤ', 'dˤ', 'tˤ', 'ðˤ', 'q', 'lˤ']);
  const BACKING_BEFORE = new Set(['x', 'ɣ', 'r']);
  const CONSONANTS = Array.from(new Set(Object.values(CONS).concat(['lˤ']))).sort();
  const VOWELS = ['a', 'i', 'u', 'aː', 'iː', 'uː', 'ɑ', 'ɑː'];
  const VOWEL_SET = new Set(VOWELS);
  const LONG = new Set(['aː', 'iː', 'uː', 'ɑː']);
  const PHONES = CONSONANTS.concat(VOWELS);
  const PHONE_SET = new Set(PHONES);
  const PUNCT_SET = new Set(PUNCTUATION);

  // Must match onnx/model.json "symbols" order identically!
  const SYMBOLS = [
    '<pad>', '<bos>', '<eos>', '<sp>', '<unk>',
    ',', '.', '?', '!', ';', ':', '…',
    'b', 'd', 'dʒ', 'dˤ', 'f', 'h', 'j', 'k', 'l', 'lˤ', 'm', 'n', 'q', 'r',
    's', 'sˤ', 't', 'tˤ', 'w', 'x', 'z', 'ð', 'ðˤ', 'ħ', 'ɣ', 'ʃ', 'ʔ', 'ʕ', 'θ',
    'a', 'i', 'u', 'aː', 'iː', 'uː', 'ɑ', 'ɑː',
  ];
  const SYMBOL_TO_ID = Object.create(null);
  for (let i = 0; i < SYMBOLS.length; i++) SYMBOL_TO_ID[SYMBOLS[i]] = i;

  const PAUSE_PUNCT = '،,.؟?!:;؛…';

  /* ---------- Irregular / hidden-dagger-alif words (exact from arabic_frontend.py) ---------- */
  const BASE_LEXICON = {
    'هذا': 'haːðaː', 'هذه': 'haːðihi', 'هذان': 'haːðaːni', 'هذين': 'haːðajni', 'هؤلاء': 'haːʔulaːʔi',
    'ذلك': 'ðaːlika', 'ذلكم': 'ðaːlikum', 'تلك': 'tilka', 'لكن': 'laːkin', 'لكنه': 'laːkinnahu',
    'لكنها': 'laːkinnahaː', 'لكنني': 'laːkinnaniː', 'لكني': 'laːkinniː', 'أولئك': 'ʔulaːʔika', 'هكذا': 'haːkaðaː',
    'الله': 'ʔallˤaːh', 'والله': 'wallˤaːhi', 'بالله': 'billaːhi', 'لله': 'lillaːhi', 'الرحمن': 'ʔarraħmaːn',
    'إله': 'ʔilaːh', 'طه': 'tˤaːhaː', 'داود': 'daːwuːd', 'عمرو': 'ʕamr', 'مئة': 'miʔa', 'مائة': 'miʔa',
    'المئة': 'ʔalmiʔa', 'المائة': 'ʔalmiʔa', 'مئتان': 'miʔataːn', 'مائتان': 'miʔataːn',
    'ثلاثمائة': 'θalaːθumiʔa', 'أربعمائة': 'ʔarbaʕumiʔa', 'خمسمائة': 'xamsumiʔa',
    'ستمائة': 'sittumiʔa', 'سبعمائة': 'sabʕumiʔa', 'ثمانمائة': 'θamaːnumiʔa', 'تسعمائة': 'tisʕumiʔa',
  };

  /* ---------- Arabic Number Expansion (exact port of numbers.py) ---------- */
  const ONES = ['صفر', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'];
  const TEENS = [
    'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر',
    'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر',
  ];
  const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const HUNDREDS = ['', 'مائة', 'مئتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
  const SCALES = [
    [1e9, 'مليار', 'ملياران', 'مليارات'],
    [1e6, 'مليون', 'مليونان', 'ملايين'],
    [1000, 'ألف', 'ألفان', 'آلاف'],
  ];

  function toWesternDigits(s) {
    return String(s == null ? '' : s).replace(/[٠-٩۰-۹]/g, (ch) => {
      const c = ch.charCodeAt(0);
      return String(c >= 0x6F0 ? c - 0x6F0 : c - 0x660);
    });
  }

  function below1000(n) {
    const parts = [];
    const h = Math.floor(n / 100);
    const rest = n % 100;
    if (h) parts.push(HUNDREDS[h]);
    if (rest) {
      if (rest < 10) parts.push(ONES[rest]);
      else if (rest < 20) parts.push(TEENS[rest - 10]);
      else {
        const t = Math.floor(rest / 10);
        const o = rest % 10;
        parts.push(o ? (ONES[o] + ' و' + TENS[t]) : TENS[t]);
      }
    }
    return parts.join(' و');
  }

  function numberWords(n) {
    n = Math.floor(Math.abs(Number(n)));
    if (!Number.isFinite(n)) return '';
    if (n === 0) return ONES[0];
    if (n >= 1e12) {
      return String(n).split('').map((d) => ONES[+d]).join(' ');
    }
    const parts = [];
    let rem = n;
    for (let i = 0; i < SCALES.length; i++) {
      const [val, one, two, few] = SCALES[i];
      const k = Math.floor(rem / val);
      rem = rem % val;
      if (!k) continue;
      if (k === 1) parts.push(one);
      else if (k === 2) parts.push(two);
      else if (k <= 10) parts.push(below1000(k) + ' ' + few);
      else parts.push(below1000(k) + ' ' + one);
    }
    if (rem) parts.push(below1000(rem));
    return parts.join(' و');
  }

  const NUMBER_RE = /(?:([%٪])\s*)?(?:(?<![\dA-Za-z])(-))?(\d{1,3}(?:[,٬]\d{3})+|\d+)(?:[.٫](\d+))?(\s*[%٪])?/g;
  function expandNumbers(text) {
    const t = toWesternDigits(text);
    return t.replace(NUMBER_RE, (_m, pctPre, sign, whole, frac, pctPost) => {
      const cleanWhole = whole.replace(/[,٬]/g, '');
      let out = numberWords(Number(cleanWhole));
      if (frac) {
        out += ' فاصلة ' + (!frac.startsWith('0')
          ? numberWords(Number(frac))
          : frac.split('').map((d) => ONES[+d]).join(' '));
      }
      if (sign) out = 'سالب ' + out;
      if (pctPre || pctPost) out += ' في المائة';
      return ' ' + out + ' ';
    }).replace(/[ \t]+/g, ' ').trim();
  }

  /* ---------- Scholarly Abbreviations & Honorifics (for spoken rendering only) ---------- */
  // Note: JS \b only recognizes ASCII [A-Za-z0-9_], so use explicit Arabic-safe boundaries!
  const AR_B = '(^|[\\s،,.؛:!؟()\\[\\]«»"\'﴿﴾])';
  const AR_B_OR_DIGIT = '(^|[\\s،,.؛:!؟()\\[\\]«»"\'﴿﴾0-9٠-٩۰-۹])';
  const HIJRI_END = '(?=\\s|[،,.؛:!؟()\\[\\]«»"\'﴿﴾]|$)';
  const HONORIFIC_MAP = [
    [new RegExp('رضي\\s+الله\\s+عنه(?=\\s|[،,.؛:)]|$)', 'g'), ' رَضِيَ اللَّهُ عَنْهُ '],
    [new RegExp(AR_B + 'ص\\.?\\s*(?=\\d|[٠-٩])', 'g'), '$1 صفحة '],
    [new RegExp(AR_B + 'ج\\.?\\s*(?=\\d|[٠-٩])', 'g'), '$1 جزء '],
    [new RegExp(AR_B + 'مج\\.?\\s*(?=\\d|[٠-٩])', 'g'), '$1 مجلد '],
    [new RegExp(AR_B_OR_DIGIT + 'ه[ـ\u200d]+\\.?' + HIJRI_END, 'g'), '$1 هجرية '],
    [new RegExp('([0-9٠-٩۰-۹]{3,4})\\s*م\\.?' + HIJRI_END, 'g'), '$1 ميلادية '],
    [new RegExp(AR_B + 'ت\\s*(?=\\d|[٠-٩])', 'g'), '$1 توفي سنة '],
    [new RegExp(AR_B + 'ق\\.\\s*م\\.?(?=\\s|[،,.؛:)]|$)', 'g'), '$1 قبل الميلاد '],
    [new RegExp(AR_B + 'تحـ(?=\\s|[،,.؛:)]|$)', 'g'), '$1 تحقيق '],
    [new RegExp(AR_B + 'ط\\.?\\s*(?=\\d|[٠-٩])', 'g'), '$1 طبعة '],
    [new RegExp(AR_B + 'اهـ\\.?(?=\\s|[،,.؛:)]|$)', 'g'), '$1 انتهى '],
    [new RegExp(AR_B + 'إلخ(?:\\.)?(?=\\s|[،,.؛:)]|$)', 'g'), '$1 إلى آخره '],
    [new RegExp(AR_B + 'د\\.(?=\\s)', 'g'), '$1 دكتور '],
  ];

  function expandScholarlyTokens(text, opts) {
    let s = String(text || '');
    // Always convert Quranic honorific ligatures cleanly
    s = s.replace(/ﷺ/g, ' صَلَّى اللَّهُ عَلَيْهِ وَسَلَّمَ ').replace(/ﷻ/g, ' جَلَّ جَلَالُهُ ');
    if (opts && opts.expandAbbreviations !== false) {
      for (let i = 0; i < HONORIFIC_MAP.length; i++) {
        const [re, rep] = HONORIFIC_MAP[i];
        s = s.replace(re, rep);
      }
    }
    return s;
  }

  /* ---------- Lightweight Latin/English to Arabic Transliteration ---------- */
  const LATIN_WORD_LEX = {
    pdf: 'بِي دِي إِف',
    ocr: 'أُو سِي آر',
    html: 'إِتْش تِي إِم إِل',
    css: 'سِي إِس إِس',
    js: 'جَافَا سْكْرِبْت',
    json: 'جِيسُون',
    xml: 'إِكْس إِم إِل',
    api: 'إِيه بِي آي',
    url: 'يُو آر إِل',
    http: 'إِتْش تِي تِي بِي',
    https: 'إِتْش تِي تِي بِي إِس',
    sql: 'إِس كْيُو إِل',
    isbn: 'آي إِس بِي إِن',
    issn: 'آي إِس إِس إِن',
    abx: 'إِيه بِي إِكْس',
    tts: 'تِي تِي إِس',
    onnx: 'أُونِكْس',
    wasm: 'وَازِم',
    ai: 'إِيه آي',
    pc: 'بِي سِي',
    cpu: 'سِي بِي يُو',
    ram: 'رَام',
    usb: 'يُو إِس بِي',
    zip: 'زِيب',
    txt: 'تِي إِكْس تِي',
    doc: 'دُوك',
    docx: 'دُوك إِكْس',
    epub: 'إِي بَاب',
    md: 'إِم دِي',
    csv: 'سِي إِس فِي',
    id: 'آي دِي',
    ok: 'أُوكِي',
    ios: 'آي أُو إِس',
    ui: 'يُو آي',
    ux: 'يُو إِكْس',
    www: 'دَبِلْيُو دَبِلْيُو دَبِلْيُو',
    com: 'كُوم',
    org: 'أُورْغ',
    net: 'نِت',
    catt: 'كَات',
    english: 'إِنْغْلِيش',
    arabic: 'أَرَابِيك',
    windows: 'وِينْدُوز',
    android: 'أَنْدْرُوِيد',
    python: 'بَايْثُون',
    chrome: 'كْرُوم',
    google: 'غُوغِل',
  };

  const LATIN_LETTER_NAMES = {
    a: 'إِيه', b: 'بِي', c: 'سِي', d: 'دِي', e: 'إِي', f: 'إِف', g: 'جِي',
    h: 'إِتْش', i: 'آي', j: 'جِيه', k: 'كِي', l: 'إِل', m: 'إِم', n: 'إِن',
    o: 'أُو', p: 'بِي', q: 'كْيُو', r: 'آر', s: 'إِس', t: 'تِي', u: 'يُو',
    v: 'فِي', w: 'دَبِلْيُو', x: 'إِكْس', y: 'وَاي', z: 'زِد',
  };

  const LATIN_PHON_MAP = {
    b: 'ب', d: 'د', f: 'ف', g: 'غ', h: 'ه', j: 'ج', k: 'ك', l: 'ل',
    m: 'م', n: 'ن', p: 'ب', q: 'ك', r: 'ر', s: 'س', t: 'ت', v: 'ف',
    w: 'و', x: 'كْس', z: 'ز',
  };

  function transliterateSingleLatin(word) {
    const raw = String(word || '');
    const lower = raw.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(LATIN_WORD_LEX, lower)) {
      return LATIN_WORD_LEX[lower];
    }
    // Spell out short all-caps acronyms (2-4 letters) unless they contain a vowel cluster like a normal word
    if (raw.length >= 2 && raw.length <= 4 && /^[A-Z]+$/.test(raw)) {
      const hasVowel = /[AEIOU]/.test(raw);
      if (!hasVowel || raw.length <= 3) {
        return raw.toLowerCase().split('').map((ch) => LATIN_LETTER_NAMES[ch] || '').filter(Boolean).join(' ');
      }
    }
    // Single uppercase letter (e.g. "A", "B")
    if (raw.length === 1 && LATIN_LETTER_NAMES[lower]) {
      return LATIN_LETTER_NAMES[lower];
    }

    // Phonetic transliteration for general Latin words (strictly valid Arabic chars in CONS)
    let out = '';
    let i = 0;
    const n = lower.length;
    while (i < n) {
      const rest = lower.slice(i);
      if (rest.startsWith('tion')) { out += 'شِن'; i += 4; continue; }
      if (rest.startsWith('sion')) { out += 'جِن'; i += 4; continue; }
      if (rest.startsWith('tch')) { out += 'تْش'; i += 3; continue; }
      if (rest.startsWith('ough')) { out += 'ُو'; i += 4; continue; }
      if (rest.startsWith('sh')) { out += 'ش'; i += 2; continue; }
      if (rest.startsWith('ch')) { out += 'تْش'; i += 2; continue; }
      if (rest.startsWith('th')) { out += 'ث'; i += 2; continue; }
      if (rest.startsWith('ph')) { out += 'ف'; i += 2; continue; }
      if (rest.startsWith('kh')) { out += 'خ'; i += 2; continue; }
      if (rest.startsWith('gh')) { out += 'غ'; i += 2; continue; }
      if (rest.startsWith('wh')) { out += 'و'; i += 2; continue; }
      if (rest.startsWith('qu')) { out += 'كْو'; i += 2; continue; }
      if (rest.startsWith('ck')) { out += 'ك'; i += 2; continue; }
      if (rest.startsWith('ng')) { out += 'نْغ'; i += 2; continue; }
      if (rest.startsWith('ee') || rest.startsWith('ea')) { out += 'ِي'; i += 2; continue; }
      if (rest.startsWith('oo')) { out += 'ُو'; i += 2; continue; }
      if (rest.startsWith('ai') || rest.startsWith('ay')) { out += 'َاي'; i += 2; continue; }
      if (rest.startsWith('oi') || rest.startsWith('oy')) { out += 'ُوي'; i += 2; continue; }
      if (rest.startsWith('ou') || rest.startsWith('au') || rest.startsWith('aw')) { out += 'ُو'; i += 2; continue; }
      if (rest.startsWith('ow')) { out += 'ُو'; i += 2; continue; }

      const ch = lower[i];
      const nxt = i + 1 < n ? lower[i + 1] : '';
      // Collapse doubled consonants
      if (i > 0 && ch === lower[i - 1] && !'aeiou'.includes(ch)) {
        i += 1;
        continue;
      }
      if (ch === 'c') {
        out += ('eiy'.includes(nxt) ? 'س' : 'ك');
      } else if (ch === 'g') {
        out += ('eiy'.includes(nxt) ? 'ج' : 'غ');
      } else if (ch === 'y') {
        out += (i === 0 ? 'يَ' : 'ي');
      } else if (ch === 'a') {
        out += (i === 0 ? 'أَ' : 'ا');
      } else if (ch === 'e') {
        if (i === 0) out += 'إِ';
        else if (i === n - 1 && n > 2) { /* silent trailing e */ }
        else out += 'ِ';
      } else if (ch === 'i') {
        out += (i === 0 ? 'إِ' : 'ي');
      } else if (ch === 'o') {
        out += (i === 0 ? 'أُو' : 'و');
      } else if (ch === 'u') {
        out += (i === 0 ? 'أُ' : 'و');
      } else if (Object.prototype.hasOwnProperty.call(LATIN_PHON_MAP, ch)) {
        out += LATIN_PHON_MAP[ch];
      }
      i += 1;
    }
    return out;
  }

  function transliterateLatinToArabic(text) {
    return String(text || '').replace(/[A-Za-z]+/g, (word) => {
      const ar = transliterateSingleLatin(word);
      return ar ? (' ' + ar + ' ') : ' ';
    });
  }

  /* ---------- Sacred / Pre-diacritized Text Protection ---------- */
  function countArabicLettersAndMarks(text) {
    let letters = 0, marks = 0;
    const s = String(text || '');
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch >= 'ء' && ch <= 'ي' || ch === 'ٱ') letters++;
      else if (MARKS.has(ch)) marks++;
    }
    return { letters, marks, ratio: letters > 0 ? marks / letters : 0 };
  }

  /**
   * Determines whether a segment must have its original diacritics preserved
   * (never overwritten by CATT).
   */
  function analyzeProtection(text) {
    const raw = String(text || '');
    const stats = countArabicLettersAndMarks(raw);
    const hasQuranBrackets = /[﴿﴾]/.test(raw);
    const hasQuranSymbols = /[\u06D6-\u06ED]/.test(raw);
    const isPreDiacritized = stats.letters >= 4 && stats.ratio >= 0.42;
    const isPartiallyDiacritized = stats.letters >= 4 && stats.ratio >= 0.16 && stats.ratio < 0.42;
    return {
      isQuranic: hasQuranBrackets || hasQuranSymbols,
      isPreDiacritized,
      isPartiallyDiacritized,
      preserveOriginal: hasQuranBrackets || hasQuranSymbols || isPreDiacritized,
      tashkeelRatio: Number(stats.ratio.toFixed(3)),
      lettersCount: stats.letters,
      marksCount: stats.marks,
      reliabilityNote: hasQuranBrackets || hasQuranSymbols
        ? 'quran_preserved'
        : (isPreDiacritized ? 'diacritized_preserved' : (isPartiallyDiacritized ? 'partial_tashkeel' : 'auto_catt')),
    };
  }

  /* ---------- User Local Lexicon Application (non-destructive) ---------- */
  function applyCustomLexicon(text, lexiconEntries) {
    if (!lexiconEntries || !lexiconEntries.length) return { text: String(text || ''), applied: [] };
    let out = String(text || '');
    const applied = [];
    // Sort longest first to avoid partial shadowing
    const sorted = lexiconEntries
      .filter((e) => e && e.enabled !== false && e.term && e.pronunciation)
      .slice()
      .sort((a, b) => String(b.term).length - String(a.term).length);

    for (let i = 0; i < sorted.length; i++) {
      const entry = sorted[i];
      const term = String(entry.term).trim();
      if (!term) continue;
      if (!out.includes(term)) continue;
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp('(^|[\\s،,.؛:!؟()\\[\\]«»"\'﴿﴾])([وفبكل]?)' + '(' + escaped + ')(?=$|[\\s،,.؛:!؟()\\[\\]«»"\'﴿﴾])', 'g');
      let hit = 0;
      out = out.replace(re, (_m, lead, proclitic) => {
        hit++;
        return lead + proclitic + entry.pronunciation;
      });
      if (hit > 0) applied.push({ term, pronunciation: entry.pronunciation, count: hit });
    }
    return { text: out, applied };
  }

  /* ---------- Strip inline footnote markers for smoother listening ---------- */
  function cleanFootnoteRefsForSpeech(text, opts) {
    let s = String(text || '');
    if (opts && opts.stripFootnoteMarkers !== false) {
      // Remove bracketed small footnote numbers like (١), [2], ⁽³⁾, ¹²
      s = s.replace(/\s*(?:\([٠-٩۰-۹0-9]{1,3}\)|\[[٠-٩۰-۹0-9]{1,3}\]|[⁰¹²³⁴⁵⁶⁷⁸⁹]+|\*+|†|‡)/g, ' ');
    }
    return s;
  }

  function prepareForSpeech(text, opts) {
    const o = opts || {};
    const raw = String(text || '');
    const protection = analyzeProtection(raw);
    let s = raw;
    // Strip Quranic stop/ornament glyphs for phonemizer ONLY on working copy (original untouched)
    s = s.replace(EXTRA_QURAN_MARKS, '');
    s = cleanFootnoteRefsForSpeech(s, o);
    // Keep Quranic wording untouched from automatic scholarly abbreviation expansions
    if (!protection.isQuranic) {
      s = expandScholarlyTokens(s, o);
    }
    const lexRes = applyCustomLexicon(s, o.lexicon || []);
    s = lexRes.text;
    // Expand numbers unless inside Quran brackets
    if (!protection.isQuranic && o.expandNumbers !== false) {
      s = expandNumbers(s);
    }
    // Transliterate Latin/English tokens into pronounceable Arabic unless Quranic
    if (!protection.isQuranic && o.transliterateLatin !== false && /[A-Za-z]/.test(s)) {
      s = transliterateLatinToArabic(s);
    }
    return {
      text: normalize(s),
      originalText: raw,
      protection,
      appliedLexicon: lexRes.applied,
    };
  }

  /* ---------- Core normalization & phrase splitting (exact from arabic_frontend.py) ---------- */
  function normalize(text) {
    let s = String(text || '');
    if (typeof s.normalize === 'function') s = s.normalize('NFC');
    s = s.replace(/\u0640/g, ''); // tatweel
    s = s.replace(/["'«»“”()\[\]{}<>*_~`﴿﴾]/g, ' ');
    s = s.replace(/\s*-\s*/g, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  const SPLIT_PHRASE_RE = new RegExp('([' + escapeRegExp(PAUSE_PUNCT) + ']+)');

  function splitPhrases(text) {
    const norm = normalize(text);
    if (!norm) return [];
    const parts = norm.split(SPLIT_PHRASE_RE);
    const out = [];
    for (let i = 0; i < parts.length; i += 2) {
      const ph = (parts[i] || '').trim();
      const pu = (i + 1 < parts.length && parts[i + 1]) ? parts[i + 1][0] : '';
      if (ph) out.push([ph, pu]);
      else if (pu && out.length) {
        if (!out[out.length - 1][1]) out[out.length - 1][1] = pu;
      }
    }
    return out;
  }

  function letters(word) {
    const out = [];
    for (let i = 0; i < word.length; i++) {
      const ch = word[i];
      if (MARKS.has(ch) && out.length) {
        out[out.length - 1][1].add(ch);
      } else if ((ch >= 'ء' && ch <= 'ي') || ch === 'ٱ') {
        out.push([ch, new Set()]);
      }
    }
    return out;
  }

  function stripMarks(s) {
    let out = '';
    for (let i = 0; i < s.length; i++) {
      if (!MARKS.has(s[i])) out += s[i];
    }
    return out;
  }

  function firstInSet(markSet, allowedObj) {
    for (const m of markSet) {
      if (Object.prototype.hasOwnProperty.call(allowedObj, m)) return m;
    }
    return null;
  }

  const LEX_PHONE_RE = /dʒ|sˤ|dˤ|tˤ|ðˤ|lˤ|[a-zʔʕħθðʃɣx]ː?/g;

  function wordPhones(word, firstInPhrase, lastInPhrase) {
    const bare = stripMarks(word);
    if (Object.prototype.hasOwnProperty.call(BASE_LEXICON, bare)) {
      const lexStr = BASE_LEXICON[bare];
      let seq = lexStr.match(LEX_PHONE_RE) || [];
      const startsAl = bare.startsWith('ال');
      if (startsAl && !firstInPhrase) seq = seq.slice(2);
      const lastCh = lexStr[lexStr.length - 1];
      if (lastInPhrase === false && (lastCh === 'a' || lastCh === 'i' || lastCh === 'u') && seq.length > 1) {
        return { phones: seq.map((s, idx) => [s, idx === seq.length - 1]), wasl: startsAl };
      }
      return { phones: seq.map((s) => [s, false]), wasl: startsAl };
    }

    const L = letters(word);
    if (!L.length) return { phones: [], wasl: false };

    // Normalize reversed tanween fath placed on trailing alif / alif maqsura (e.g. كتاباً -> كتابًا, هدىً -> هدًى)
    for (let k = 1; k < L.length; k++) {
      if ((L[k][0] === 'ا' || L[k][0] === 'ى') && L[k][1].has(FATHATAN)) {
        L[k][1].delete(FATHATAN);
        L[k - 1][1].delete(FATHA);
        L[k - 1][1].add(FATHATAN);
      }
    }

    const out = [];
    let wasl = false;
    let afterArticleIdx = -1;
    let i = 0;

    // Proclitics before definite article: و ف ب ك + ال
    const pro = [];
    if (L.length > 2 && 'وفبك'.includes(L[0][0]) && L[1][0] === 'ا' && L[2][0] === 'ل') {
      pro.push(L[0]);
      i = 1;
    }

    let artL = false;
    if (i === 0 && L.length > 2 && L[0][0] === 'ل' && L[1][0] === 'ل' && !L[0][1].has(SUKUN)) {
      out.push(['l', false], ['i', false]);
      i = 1;
      artL = true;
    }

    for (let p = 0; p < pro.length; p++) {
      const [c, m] = pro[p];
      const sm = firstInSet(m, SHORT);
      const v = sm ? SHORT[sm] : (c !== 'ب' ? 'a' : 'i');
      out.push([CONS[c], false], [v, false]);
    }

    if (!artL && i < L.length - 1 && (L[i][0] === 'ا' || L[i][0] === 'ٱ') && L[i + 1][0] === 'ل') {
      const nxt = i + 2 < L.length ? L[i + 2][0] : '';
      if (!pro.length) {
        wasl = true;
        if (firstInPhrase) out.push(['ʔ', false], ['a', false]);
      }
      i += 1; // skip alif
      if (SUN.has(nxt)) {
        i += 1;
        if (i < L.length && L[i][0] !== 'ل' && !L[i][1].has(SHADDA)) {
          L[i][1].add(SHADDA);
        }
      } else {
        out.push(['l', false]);
        i += 1;
      }
      afterArticleIdx = i;
    } else if (artL) {
      i = 1;
      const nxt = L.length > 2 ? L[2][0] : '';
      if (SUN.has(nxt) && nxt !== 'ل') {
        i = 2;
        if (!L[2][1].has(SHADDA)) L[2][1].add(SHADDA);
      } else {
        out.push(['l', false]);
        i = 2;
      }
      afterArticleIdx = i;
    } else if (i === 0 && (L[0][0] === 'ا' || L[0][0] === 'ٱ')) {
      wasl = true;
      const sm = firstInSet(L[0][1], SHORT);
      const v = sm ? SHORT[sm] : 'i';
      if (firstInPhrase) out.push(['ʔ', false], [v, false]);
      i = 1;
    }

    const n = L.length;
    while (i < n) {
      const c = L[i][0];
      let m = L[i][1];
      const last = i === n - 1;
      const nxt = i + 1 < n ? L[i + 1] : null;
      const prevV = out.length ? out[out.length - 1][0] : '';

      if (c === 'ا') {
        if (prevV === 'a' || prevV === 'ɑ') out[out.length - 1] = ['aː', false];
        else if (i === n - 1 && n > 1 && L[i - 1][0] === 'و') { /* silent alif after plural waw */ }
        else if (i > 0 && L[i - 1][1].has(FATHATAN)) { /* silent alif of tanween fath */ }
        else out.push(['aː', false]);
        i += 1;
        continue;
      }
      if (c === 'آ') {
        out.push(['ʔ', false], ['aː', false]);
        i += 1;
        continue;
      }
      if (c === 'ى') {
        if (i > 0 && L[i - 1][1].has(FATHATAN)) { /* silent alif maqsura of tanween fath */ }
        else if (prevV === 'a' || prevV === 'ɑ' || !prevV) {
          if (out.length) out[out.length - 1] = ['aː', false];
          else out.push(['aː', false]);
        } else if (prevV === 'i') {
          out[out.length - 1] = ['iː', false];
        } else {
          out.push(['aː', false]);
        }
        i += 1;
        continue;
      }
      if ((c === 'و' || c === 'ي') && !firstInSet(m, SHORT) && !firstInSet(m, TANWEEN) && !m.has(SHADDA)) {
        const wantPrev = c === 'و' ? 'u' : 'i';
        const longTok = c === 'و' ? 'uː' : 'iː';
        if (prevV === wantPrev) {
          out[out.length - 1] = [longTok, false];
          i += 1;
          continue;
        }
        if ((prevV === 'a' || prevV === 'ɑ') && m.has(SUKUN)) {
          out.push([CONS[c], false]);
          i += 1;
          continue;
        }
        if (i === 0 || i === afterArticleIdx) {
          // Word-initial or post-definite-article و/ي is always a consonant (w/j), never a long vowel uː/iː
          out.push([CONS[c], false]);
          i += 1;
          continue;
        }
        if ((!prevV || !VOWEL_SET.has(prevV)) && m.size === 0) {
          out.push([longTok, false]);
          i += 1;
          continue;
        }
      }
      let cons;
      if (c === 'ة') {
        if (lastInPhrase) { i += 1; continue; }
        cons = 't';
      } else {
        cons = CONS[c];
      }
      if (!cons) { i += 1; continue; }
      out.push([cons, false]);

      if ((c === 'أ' || c === 'إ') && !firstInSet(m, SHORT) && !firstInSet(m, TANWEEN) && !m.has(SUKUN)
        && nxt && !'اوي'.includes(nxt[0])) {
        const nextM = new Set(m);
        nextM.add(c === 'إ' ? KASRA : FATHA);
        m = nextM;
      }
      if (m.has(SHADDA)) out.push([cons, false]);
      if (m.has(DAGGER)) out.push(['aː', false]);

      const tv = firstInSet(m, TANWEEN);
      const sv = firstInSet(m, SHORT);
      if (tv) {
        const v = TANWEEN[tv];
        if (lastInPhrase) {
          if (v === 'a' && c !== 'ة') out.push(['aː', false]);
        } else {
          out.push([v, true], ['n', true]);
        }
      } else if (sv) {
        const v = SHORT[sv];
        if (last && lastInPhrase) { /* pausal drop */ }
        else out.push([v, last]);
      }
      i += 1;
    }
    return { phones: out, wasl };
  }

  function applyEmphasis(seq) {
    const out = seq.slice();
    for (let k = 0; k < out.length; k++) {
      const p = out[k];
      if (p !== 'a' && p !== 'aː') continue;
      const prev = k > 0 ? out[k - 1] : '';
      const nxt = k + 1 < out.length ? out[k + 1] : '';
      if (EMPHATIC.has(prev) || BACKING_BEFORE.has(prev) || EMPHATIC.has(nxt)) {
        out[k] = p === 'a' ? 'ɑ' : 'ɑː';
      }
    }
    return out;
  }

  function syllableStress(phones) {
    const vidx = [];
    for (let k = 0; k < phones.length; k++) {
      if (VOWEL_SET.has(phones[k])) vidx.push(k);
    }
    if (!vidx.length) return -1;
    const syl = [];
    for (let j = 0; j < vidx.length; j++) {
      const k = vidx[j];
      const rawCoda = j + 1 < vidx.length ? (vidx[j + 1] - k - 2) : (phones.length - k - 1);
      const coda = Math.max(0, rawCoda);
      const isLong = LONG.has(phones[k]);
      const w = (!isLong && coda === 0) ? 1 : (((isLong ? 1 : 0) + coda === 1) ? 2 : 3);
      syl.push([k, w]);
    }
    if (syl.length === 1) return syl[0][0];
    if (syl[syl.length - 1][1] === 3) return syl[syl.length - 1][0];
    if (syl[syl.length - 2][1] >= 2 || syl.length === 2) return syl[syl.length - 2][0];
    return syl[syl.length - 3][0];
  }

  const SHORTEN_LONG = { 'aː': 'a', 'iː': 'i', 'uː': 'u', 'ɑː': 'ɑ' };
  const U_HELPERS = new Set(['هم', 'أنتم', 'لكم', 'عليهم', 'بكم', 'منهم']);

  /**
   * Converts phrases + their diacritized forms into model token IDs & stress features.
   * Mirrors text.py `phonemize` faithfully.
   */
  function phonemizeFromDiacritized(parts, diacritizedPhrases) {
    const phones = [{ p: '^', word: -1, stress: 0, optional: false }];
    let wi = 0;

    for (let pi = 0; pi < parts.length; pi++) {
      const punct = parts[pi][1] || '';
      const dphrase = String(diacritizedPhrases[pi] || '').trim();
      const words = dphrase ? dphrase.split(/\s+/).filter(Boolean) : [];
      const pw = [];
      for (let j = 0; j < words.length; j++) {
        pw.push(wordPhones(words[j], j === 0, j === words.length - 1));
      }

      // Liaison / elision across words
      for (let j = 1; j < pw.length; j++) {
        if (pw[j].wasl && pw[j - 1].phones.length) {
          const prev = pw[j - 1].phones;
          const last = prev[prev.length - 1][0];
          if (LONG.has(last)) {
            prev[prev.length - 1] = [SHORTEN_LONG[last], false];
          } else if (!VOWEL_SET.has(last)) {
            const barePrev = stripMarks(words[j - 1]);
            const helper = U_HELPERS.has(barePrev) ? 'u' : (barePrev === 'من' ? 'a' : 'i');
            prev.push([helper, false]);
          } else if (prev[prev.length - 1][1]) {
            prev[prev.length - 1] = [last, false];
          }
        }
      }

      // Light lam in الله after kasra / i
      for (let j = 1; j < pw.length; j++) {
        if (stripMarks(words[j]) === 'الله' && pw[j - 1].phones.length) {
          const prevLast = pw[j - 1].phones[pw[j - 1].phones.length - 1][0];
          if (prevLast === 'i') {
            pw[j].phones = pw[j].phones.map(([p, o]) => [p === 'lˤ' ? 'l' : p, o]);
          }
        }
      }

      for (let j = 0; j < pw.length; j++) {
        const seq = pw[j].phones;
        if (!seq.length) continue;
        const ps = applyEmphasis(seq.map((pair) => pair[0]));
        const st = syllableStress(ps);
        if (j > 0) phones.push({ p: ' ', word: -1, stress: 0, optional: false });
        for (let k = 0; k < ps.length; k++) {
          phones.push({ p: ps[k], word: wi, stress: k === st ? 1 : 0, optional: !!seq[k][1] });
        }
        wi += 1;
      }

      phones.push({ p: punct || ' ', word: -1, stress: 0, optional: false });
    }

    if (phones.length && phones[phones.length - 1].p === ' ') phones.pop();
    phones.push({ p: '$', word: -1, stress: 0, optional: false });

    const symbols = [], ids = [], stress = [], optional = [];
    for (let i = 0; i < phones.length; i++) {
      const x = phones[i];
      let s;
      if (x.p === '^') s = BOS;
      else if (x.p === '$') s = EOS;
      else if (x.p === ' ') s = SP;
      else if (x.word < 0) s = PUNCT_MAP[x.p] || ',';
      else s = x.p;

      if (PUNCT_SET.has(s) && symbols.length && PUNCT_SET.has(symbols[symbols.length - 1])) {
        continue;
      }
      if (PUNCT_SET.has(s) && symbols.length && symbols[symbols.length - 1] === SP) {
        symbols.pop(); stress.pop(); optional.pop();
      }
      const id = Object.prototype.hasOwnProperty.call(SYMBOL_TO_ID, s) ? SYMBOL_TO_ID[s] : SYMBOL_TO_ID[UNK];
      symbols.push(s);
      ids.push(id);
      stress.push(x.stress ? 1 : 0);
      optional.push(x.optional ? 1 : 0);
    }

    const hasPhone = symbols.some((s) => PHONE_SET.has(s));
    return {
      symbols,
      ids,
      stress,
      optional,
      diacritized: diacritizedPhrases,
      hasPhone,
      length: ids.length,
    };
  }

  return {
    FRONTEND_VERSION,
    SYMBOLS,
    SYMBOL_TO_ID,
    PHONE_SET,
    PUNCTUATION,
    VOWEL_SET,
    LONG,
    BASE_LEXICON,
    MARKS,
    toWesternDigits,
    numberWords,
    expandNumbers,
    expandScholarlyTokens,
    transliterateLatinToArabic,
    countArabicLettersAndMarks,
    analyzeProtection,
    applyCustomLexicon,
    cleanFootnoteRefsForSpeech,
    prepareForSpeech,
    normalize,
    splitPhrases,
    letters,
    stripMarks,
    wordPhones,
    applyEmphasis,
    syllableStress,
    phonemizeFromDiacritized,
  };
});
