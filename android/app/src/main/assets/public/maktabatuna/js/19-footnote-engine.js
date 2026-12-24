/* =====================================================================
   مكتبتنا — المحرك الموحّد المحلي لاكتشاف الهوامش العربية وفصلها وربطها
   يعمل محلياً بالكامل (Browser / Web Worker / Node.js) بلا شبكة أو تعديل
   على ملفات الكتب الأصلية. جميع الإزاحات تحافظ حرفياً على النص الأصلي:
     bodyText + dividerText + fnText === originalPageText
   ===================================================================== */
(function (root) {
  'use strict';

  const DETECTOR_VERSION = '1.0.0';

  const SUP_TO_ASCII = {
    '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
    '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9'
  };
  const ASCII_TO_AR = '٠١٢٣٤٥٦٧٨٩';
  const ASCII_TO_SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const AR_LETTERS = ['أ', 'ا', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي'];
  const AR_LETTER_ORDER = new Map([
    ['أ', 1], ['ا', 1], ['إ', 1], ['آ', 1], ['ب', 2], ['ج', 3], ['د', 4],
    ['ه', 5], ['هـ', 5], ['و', 6], ['ز', 7], ['ح', 8], ['ط', 9], ['ي', 10],
    ['ك', 11], ['ل', 12], ['م', 13], ['ن', 14], ['س', 15], ['ع', 16],
    ['ف', 17], ['ص', 18], ['ق', 19], ['ر', 20], ['ش', 21], ['ت', 22],
    ['ث', 23], ['خ', 24], ['ذ', 25], ['ض', 26], ['ظ', 27], ['غ', 28]
  ]);
  const ZW_CLASS = '\\u00A0\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF';
  const RULE_CHARS = '\\-_\\u0640\\u2012-\\u2015\\u2212\\u23AF\\u2500-\\u257F\\u2581-\\u2583\\uFE4D-\\uFE4F\\uFF3F';
  const DIVIDER_RE = new RegExp('^[ \\t' + ZW_CLASS + ']*(?:[' + RULE_CHARS + '=~*·•][ \\t' + ZW_CLASS + ']*){2,}[ \\t' + ZW_CLASS + '\\r]*$');
  const STRICT_RULE_RE = new RegExp('[' + RULE_CHARS + ']');
  const HEADER_RE = new RegExp('^[ \\t' + ZW_CLASS + ']*(?:الهوامش|الحواشي|الحاشية|الهامش|هامش|التعليقات|تعليقات\\s+المحقق)[ \\t]*[:：\\-—]?[ \\t\\r]*$');
  const CHAPTER_RE = new RegExp('^[ \\t' + ZW_CLASS + ']*(?:الفصل|الباب|المبحث|المطلب|المسألة|الكتاب|الجزء|المجلد|المقدمة|التمهيد|الخاتمة|تتمة|فهرس|ملحق)\\s+');

  // علامات البداية للهامش في أول السطر (رقمية، لاتينية، عربية، فارسية، مرتفعة، رموز، حروف)
  const DIG_CORE = '[٠-٩۰-۹0-9]{1,4}';
  const SYM_CORE = '\\*{1,3}|†{1,2}|‡{1,2}|§';
  const LET_CORE = '[أاإآبتثجحخدذرزسشصضطظعغفقكلمنهوي]';
  const MARK_INNER = '(?:' + DIG_CORE + '|' + SYM_CORE + ')';
  const SUP_CORE = '[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,4}';

  const FN_START_RE = new RegExp(
    '^[ \\t' + ZW_CLASS + ']*(?:' +
      '\\([ \\t]*(' + MARK_INNER + '|' + LET_CORE + ')[ \\t]*\\)|' +
      '\\[[ \\t]*(' + MARK_INNER + '|' + LET_CORE + ')[ \\t]*\\]|' +
      '\\{[ \\t]*(' + MARK_INNER + '|' + LET_CORE + ')[ \\t]*\\}|' +
      '«[ \\t]*(' + MARK_INNER + '|' + LET_CORE + ')[ \\t]*»|' +
      '‹[ \\t]*(' + MARK_INNER + ')[ \\t]*›|' +
      '〖[ \\t]*(' + MARK_INNER + ')[ \\t]*〗|' +
      '﴿[ \\t]*(' + DIG_CORE + ')[ \\t]*﴾|' +
      '(' + DIG_CORE + ')[ \\t]*[\\-–—\\.\\)\\/:：](?:[ \\t]+|(?=[^\\s0-9٠-٩۰-۹\\-–—\\.\\)\\/:：]))|' +
      '(' + SUP_CORE + ')(?:[ \\t\\-–—\\.\\):：]+|(?=[^\\s⁰¹²³⁴⁵⁶⁷⁸⁹]))|' +
      '(' + SYM_CORE + ')[ \\t]+(?=[\\S])|' +
      '(' + LET_CORE + ')[ \\t]*[\\)\\-–—](?:[ \\t]+)' +
    ')'
  );

  // علامات الإشارة داخل المتن (مع دعم الالتصاق بالكلمات مثل: المسألة(١) أو الكلمة¹ أو الكلمة*)
  const INLINE_REF_RE = new RegExp(
    '\\([ \\t]*(' + DIG_CORE + '|' + SYM_CORE + ')[ \\t]*\\)|' +
    '\\([ \\t]*(' + LET_CORE + ')[ \\t]*\\)|' +
    '\\[[ \\t]*(' + DIG_CORE + '|' + SYM_CORE + ')[ \\t]*\\]|' +
    '\\{[ \\t]*(' + DIG_CORE + '|' + SYM_CORE + ')[ \\t]*\\}|' +
    '«[ \\t]*(' + DIG_CORE + '|' + SYM_CORE + ')[ \\t]*»|' +
    '‹[ \\t]*(' + DIG_CORE + ')[ \\t]*›|' +
    '〖[ \\t]*(' + DIG_CORE + ')[ \\t]*〗|' +
    '\\^(' + DIG_CORE + '|' + SYM_CORE + ')|' +
    '(' + SUP_CORE + ')|' +
    '(?<=[\\p{L}\\u064B-\\u065F\\u0670،؛.:!؟»”"\'\\)])(\\*\\*?|†|‡)(?=[\\s.,،؛:!?()\\[\\]«»"\'\\n]|$)',
    'gu'
  );

  // مؤشرات لغوية وتوثيقية قوية ومساعدة في العربية
  const LEX_STRONG_RE = /(?:انظر|يُ?نظر|راجع|يُ?راجع|المصدر\s+(?:السابق|نفسه)|المرجع\s+(?:السابق|نفسه)|في\s+(?:الأصل|نسخة|المطبوعة|المخطوط|هامش|ب|أ|ط)|قال\s+المحقق|حاشية|تحقيق|تعليق|أخرجه|رواه|متفق\s+عليه|صحيح\s+البخاري|صحيح\s+مسلم|سنن\s+(?:أبي\s+داود|الترمذي|النسائي|ابن\s+ماجه)|المسند|المستدرك|المعجم|لسان\s+العرب|تاج\s+العروس|القاموس\s+المحيط|مختار\s+الصحاح|المصباح\s+المنير|وفيه\s+سقط|بياض\s+في\s+الأصل|كذا\s+في\s+الأصل|لم\s+يرد\s+في|زيادة\s+من|سقط\s+من|تصحيف|تحريف|تُ?رجم\s+له|المترجم|المؤلف|المحقق|هـ\.?ش|سبق\s+تخريجه|يأتي\s+تخريجه)/;
  const LEX_BIB_RE = /(?:الجزء|الصفحة|الطبعة|المجلد|دار\s+(?:الكتب|الفكر|المعرفة|السلام|إحياء|الحديث|الجيل|الشروق|المعارف|النهضة)|مكتبة|مطبعة|تحقيق:|تأليف:|ترجمة:|رقم\s*\(?[٠-٩۰-۹0-9]|(?<![\p{L}])(?:ج|ص|ط|ق|هـ)\s*[:.]?\s*[٠-٩۰-۹0-9]|(?:\(\d+\s*\/\s*\d+\))|(?:[٠-٩0-9]+\s*\/\s*[٠-٩0-9]+))/u;
  const LEX_TAKRIJ_RE = /(?:أخرجه|رواه|متفق\s+عليه|صحيح\s+(?:البخاري|مسلم|ابن\s+حبان|ابن\s+خزيمة)|سنن|مسند\s+أحمد|المستدرك|البيهقي|الطبراني|الدارقطني|الحديث\s+رقم|إسناده|صححه|ضعفه|حسنه|أبو\s+داود|الترمذي|النسائي|ابن\s+ماجه|سبق\s+تخريجه|ينظر\s+في\s+تخريجه)/;
  const LEX_EDITOR_RE = /(?:في\s+(?:الأصل|نسخة|المطبوعة|المخطوط|الهامش)|سقط\s+من|زيادة\s+من|بياض\s+في|كذا\s+في|تصحيح|تصحيف|تحريف|قال\s+المحقق|تعليق\s+المحقق|\(م\)|\(خ\))/;
  const LEX_LING_RE = /(?:لغةً|معناه|يُقال|المقصود\s+به|جمع(?:ه|ها)|مفرد(?:ه|ها)|بفتح|بكسر|بضم|بتشديد|وزن|مشتق|القاموس|لسان\s+العرب|تاج\s+العروس|الصحاح|المصباح\s+المنير|النهاية\s+لابن\s+الأثير|غريب\s+الحديث|المفردات)/;
  const LEX_CITATION_RE = /(?:انظر|يُ?نظر|راجع|يُ?راجع|المصدر\s+(?:السابق|نفسه)|المرجع\s+(?:السابق|نفسه)|دار\s+|مكتبة\s+|مطبعة\s+|(?<![\p{L}])(?:ج|ص|ط)\s*[:.]?\s*[٠-٩۰-۹0-9]|[٠-٩0-9]+\s*\/\s*[٠-٩0-9]+)/u;
  const LEX_AUTHOR_NOTE_RE = /(?:قال\s+المؤلف|المصنف|نبهنا\s+عليه|كما\s+سبق|سيأتي|أشرت\s+إليه|قلت:)/;

  // مؤشرات مضادة قوية: القوائم، الآيات، السنوات، العناوين، المتن التعدادي
  const LIST_INTRO_RE = /(?:وهي|وهم|وهما|منها|أقسامه|أقسامها|أنواعه|أنواعها|شروطه|شروطها|أركانه|أركانها|واجباته|مسائله|فوائده|ضوابطه|خصائصه|مميزاته|الأمور\s+التالية|النقاط\s+التالية|الخطوات\s+التالية|ما\s+يلي|كالآتي|على\s+النحو\s+التالي|على\s+وجهين|على\s+ثلاثة|على\s+أربعة|أولاً|ثانياً|ثالثاً|الأول|الثاني|الثالث|الرابع|الخامس|أحدها|ثانيها|ثالثها)\s*[:：]?\s*$/;
  const QURAN_LINE_RE = /﴿[^﴾]{2,}﴾|\*\s*\([^)]{3,}\)\s*\*|قال\s+تعالى|قوله\s+تعالى|صدق\s+الله\s+العظيم/;
  const YEAR_ONLY_RE = /^\s*[\(\[]?\s*(?:1\d{3}|20\d{2}|[١٢][٠-٩]{3}|[۱۱۲][۰-۹]{3})\s*(?:هـ|ه|م|مـ|ق\.م)?\s*[\)\]]?\s*$/;
  const VERSE_REF_RE = /^\s*(?:سورة\s+[\p{L}]+|الآية\s*[٠-٩0-9]+|البقرة|آل\s+عمران|النساء|المائدة|الأنعام|الأعراف|الأنفال|التوبة|يونس|هود|يوسف)\s*[:：]\s*[٠-٩0-9]+/u;
  const CONTINUATION_START_RE = /^(?:الـ|وهو|وهي|وقد|كما|وكذلك|بل|أو|أي|يعني|لأن|فإن|إذ|ولهذا|وتابعه|وراجع|وانظر|ص\s*[٠-٩0-9]|ج\s*[٠-٩0-9]|[٠-٩0-9]+\s*\/\s*[٠-٩0-9]+|وذكره|وصححه|وفيه|ولا\s+يخفى)/;

  const TYPE_LABELS = Object.freeze({
    body: 'متن',
    footnote: 'هامش',
    author_note: 'تعليق المؤلف',
    editor_note: 'تعليق المحقق',
    takhrij: 'تخريج',
    citation: 'إحالة مصدرية',
    linguistic: 'هامش لغوي',
    commentary: 'تعليق',
    parallel_text: 'نص موازٍ',
    continuation: 'تكملة هامش',
    list: 'قائمة تعدادية'
  });

  function stripDiac(s) {
    return String(s ?? '').replace(/[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');
  }

  function toWestern(s) {
    return String(s ?? '').replace(/[٠-٩۰-۹⁰¹²³⁴⁵⁶⁷⁸⁹]/g, d => {
      if (SUP_TO_ASCII[d] !== undefined) return SUP_TO_ASCII[d];
      const c = d.charCodeAt(0);
      return String(c >= 0x6F0 ? c - 0x6F0 : c - 0x660);
    });
  }

  function toArabicNum(n) {
    return String(n ?? '').replace(/[0-9]/g, d => ASCII_TO_AR[+d]);
  }

  function toSupNum(n) {
    return String(n ?? '').replace(/[0-9]/g, d => ASCII_TO_SUP[+d]);
  }

  function normalizeMarkerKey(raw) {
    const clean = String(raw ?? '').replace(/[()\[\]﴿﴾{}«»‹›〖〗\s]/g, '');
    if (!clean) return '';
    if (/^[*†‡§]+$/.test(clean)) return clean;
    const w = toWestern(clean);
    if (/^\d+$/.test(w)) return String(parseInt(w, 10));
    const single = stripDiac(clean).replace(/[إآٱ]/g, 'ا');
    if (single === 'أ') return 'أ';
    return single;
  }

  function detectMarkerSystem(rawFull, rawMark) {
    if (!rawMark) return 'none';
    if (/^[*†‡§]+$/.test(rawMark)) return 'symbol';
    if (/[⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(rawMark)) return 'superscript';
    if (/^[أاإآبتثجحخدذرزسشصضطظعغفقكلمنهوي]$/.test(rawMark)) return 'letter';
    const digitKind = /[٠-٩]/.test(rawMark) ? 'ar' : (/[۰-۹]/.test(rawMark) ? 'fa' : 'lat');
    const wrap = rawFull.startsWith('(') ? 'paren'
      : rawFull.startsWith('[') ? 'bracket'
      : rawFull.startsWith('{') ? 'brace'
      : rawFull.startsWith('«') ? 'guillemet'
      : rawFull.startsWith('﴿') ? 'ornate'
      : /[\-–—]/.test(rawFull) ? 'dash'
      : /\./.test(rawFull) ? 'dot'
      : /\)/.test(rawFull) ? 'rparen'
      : 'plain';
    return `${digitKind}:${wrap}`;
  }

  function markerOrdinal(key) {
    if (/^\d+$/.test(key)) return parseInt(key, 10);
    if (AR_LETTER_ORDER.has(key)) return AR_LETTER_ORDER.get(key);
    if (key === '*') return 1;
    if (key === '**') return 2;
    if (key === '***') return 3;
    if (key === '†') return 1;
    if (key === '‡') return 2;
    return -1;
  }

  function matchFnStart(line) {
    const s = String(line ?? '');
    if (!s.trim()) return null;
    const m = s.match(FN_START_RE);
    if (!m) return null;
    const rawMark = m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || m[7] || m[8] || m[9] || m[10] || m[11] || '';
    if (!rawMark) return null;
    const rawPrefix = m[0];
    const normMark = normalizeMarkerKey(rawMark);
    const hasBracket = Boolean(m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || m[7] || m[9] || m[10]);
    const isLetter = Boolean(m[11]) || /^[أاإآبتثجحخدذرزسشصضطظعغفقكلمنهوي]$/.test(rawMark);
    const system = detectMarkerSystem(rawPrefix.trim(), rawMark);
    const trailing = s.slice(rawPrefix.length).trim();
    // تجاهل رقم سنة مثل "(1998)" أو "1420 هـ" في بداية السطر كعلامة هامش
    if (/^\d{4}$/.test(normMark) && (!trailing || /^(?:هـ|ه|م|مـ)\b/.test(trailing))) return null;
    if (YEAR_ONLY_RE.test(s.trim())) return null;
    // تجاهل سطر يبدأ بعلامة قوسية مطابقة لآية قرآنية مثل "* ( ... ) *"
    if (/^\*\s*\([^)]+\)\s*\*$/.test(s.trim())) return null;
    return {
      match: m,
      rawPrefix,
      rawMark,
      normMark,
      hasBracket,
      isLetter,
      isSymbol: /^[*†‡§]+$/.test(rawMark),
      isSup: /[⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(rawMark),
      system,
      ordinal: markerOrdinal(normMark),
      trailing
    };
  }

  function splitLinesWithOffsets(text) {
    const lines = [];
    const offsets = [];
    const re = /\r\n|\r|\n|\u2028|\u2029/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
      offsets.push(last);
      lines.push({ text: text.slice(last, m.index), sep: m[0], endOffset: m.index + m[0].length });
      last = m.index + m[0].length;
    }
    offsets.push(last);
    lines.push({ text: text.slice(last), sep: '', endOffset: text.length });
    return { lines, offsets };
  }

  function scanBodyRefs(bodyText) {
    const refs = [];
    const s = String(bodyText ?? '');
    INLINE_REF_RE.lastIndex = 0;
    let m;
    while ((m = INLINE_REF_RE.exec(s))) {
      const rawMark = m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || m[7] || m[8] || m[9] || m[10] || '';
      if (!rawMark) continue;
      const normMark = normalizeMarkerKey(rawMark);
      if (!normMark) continue;
      // تجاهل الأرقام الكبيرة جداً التي تكون سنوات أو أرقام صفحات مثل (1420) أو (1998)
      if (/^\d+$/.test(normMark)) {
        const n = parseInt(normMark, 10);
        if (n >= 1000 && !/[⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(rawMark)) continue;
        if (n === 0) continue;
      }
      // تحقق من سياق الآية القرآنية: لا تعتبر "*( ... )*" إشارة هامش
      const ctxStart = Math.max(0, m.index - 4);
      const ctxEnd = Math.min(s.length, m.index + m[0].length + 4);
      const around = s.slice(ctxStart, ctxEnd);
      if (m[10] === '*' && (/\*\s*\(/.test(around) || /\)\s*\*/.test(around))) continue;
      // لا تعتبر الحرف العربي داخل قوس "(أ)" إشارة إلا إن كان قصيراً، وتجنّب "(هـ)" الخاصة بالهجري
      if (m[2] && /^[ه]$/.test(m[2]) && /^ـ/.test(s.slice(m.index + m[0].length))) continue;
      refs.push({
        raw: m[0],
        rawMark,
        normMark,
        start: m.index,
        end: m.index + m[0].length,
        ordinal: markerOrdinal(normMark),
        isLetter: Boolean(m[2]),
        isSymbol: /^[*†‡§]+$/.test(normMark),
        isSup: Boolean(m[9]),
        system: detectMarkerSystem(m[0], rawMark)
      });
    }
    return refs;
  }

  function classifyFootnoteType(text, sourceKind) {
    const clean = stripDiac(String(text ?? '')).trim();
    if (!clean) return 'footnote';
    if (sourceKind === 'continuation') return 'continuation';
    if (LEX_TAKRIJ_RE.test(clean)) return 'takhrij';
    if (LEX_EDITOR_RE.test(clean)) return 'editor_note';
    if (LEX_LING_RE.test(clean)) return 'linguistic';
    if (LEX_AUTHOR_NOTE_RE.test(clean)) return 'author_note';
    if (LEX_CITATION_RE.test(clean)) return 'citation';
    if (clean.length > 260) return 'commentary';
    return 'footnote';
  }

  function isLikelyQuranOrVerseLine(line) {
    const t = stripDiac(line).trim();
    if (!t) return false;
    return QURAN_LINE_RE.test(t) || VERSE_REF_RE.test(t);
  }

  function countSequentialPairs(items) {
    let seq = 0, total = 0;
    const bySys = new Map();
    for (const it of items) {
      if (!it.hasMarker || it.ordinal < 0) continue;
      const g = it.system.startsWith('symbol') ? 'sym' : (it.system.startsWith('letter') ? 'let' : 'num');
      let prev = bySys.get(g);
      if (prev !== undefined) {
        total++;
        if (it.ordinal === prev + 1) seq++;
      }
      bySys.set(g, it.ordinal);
    }
    return { seq, total };
  }

  /**
   * تقييم مرشح لموضع فصل واحد باستخدام أدلة مؤيدة ومعارضة.
   * يعتمد المعايرة على سلوك النصوص العربية الواقعية دون اختراع أرقام عشوائية غير مفسّرة.
   */
  function scoreCandidate(params) {
    const {
      lines, offsets, splitLine, hasExplicitDivider, isHeaderLine,
      isStrictRule, isShortRule, isOrnamentalDouble,
      bodyText, items, bodyRefs, prevLineText,
      neighborContext
    } = params;

    const positive = [];
    const negative = [];
    let score = 0;

    const markerItems = items.filter(x => x.hasMarker && x.key);
    const bodyRefByKey = new Map();
    for (const r of bodyRefs) {
      if (!bodyRefByKey.has(r.normMark)) bodyRefByKey.set(r.normMark, []);
      bodyRefByKey.get(r.normMark).push(r);
    }

    // 1. أدلة بنيوية وفاصل صريح
    if (isHeaderLine) {
      score += 0.55;
      positive.push('ترويسة صريحة للهوامش/الحواشي');
    } else if (hasExplicitDivider) {
      if (isStrictRule && !isShortRule && !isOrnamentalDouble) {
        score += 0.44;
        positive.push('خط فاصل صريح بين المتن وأسفل الصفحة');
      } else if (isOrnamentalDouble) {
        score -= 0.16;
        negative.push('فاصل زخرفي مزدوج قد يفصل بين مقاطع المتن أو الأبيات');
      } else if (isShortRule) {
        score -= 0.18;
        negative.push('فاصل قصير غير حاسم');
      } else {
        score += 0.22;
        positive.push('خط فاصل أفقي في أسفل الصفحة');
      }
    }

    // 2. بنود مرقمة في أسفل الصفحة
    const relPos = splitLine / Math.max(1, lines.length);
    if (relPos >= 0.35) {
      score += 0.10;
      positive.push('موضع الكتلة في النصف/الثلث الأخير من الصفحة');
    } else if (relPos < 0.20 && !hasExplicitDivider) {
      score -= 0.22;
      negative.push('موضع الكتلة مبكر جداً في الصفحة دون فاصل صريح');
    }

    if (markerItems.length >= 2) {
      score += 0.18;
      positive.push(`تتابع ${markerItems.length} أسطر تبدأ بعلامات هوامش`);
    } else if (markerItems.length === 1) {
      score += 0.06;
      positive.push('بند واحد يبدأ بعلامة محتملة');
    } else if (!hasExplicitDivider) {
      score -= 0.45;
      negative.push('لا توجد علامات هوامش في الكتلة المرشحة ولا فاصل صريح');
    }

    // 3. مطابقة العلامات مع المتن (أقوى دليل للكتب بلا فاصل!)
    let matchedCount = 0;
    let matchedInOrder = 0;
    let lastRefPos = -1;
    let duplicateCount = 0;
    let sameSystemMatch = 0;
    for (const it of markerItems) {
      const hits = bodyRefByKey.get(it.key);
      if (hits && hits.length) {
        matchedCount++;
        const firstHit = hits[0];
        if (firstHit.start >= lastRefPos) {
          matchedInOrder++;
          lastRefPos = firstHit.start;
        }
        if (hits.length > 1) duplicateCount++;
        if (hits.some(h => h.system === it.system || h.isSup === it.isSup || h.isSymbol === it.isSymbol)) {
          sameSystemMatch++;
        }
      }
    }
    const matchRatio = markerItems.length ? matchedCount / markerItems.length : 0;
    if (matchedCount > 0) {
      const linkBonus = Math.min(0.42, 0.24 * matchRatio + (matchedCount >= 2 ? 0.14 : 0) + (sameSystemMatch === matchedCount ? 0.06 : 0));
      score += linkBonus;
      positive.push(`تطابق ${matchedCount} من ${markerItems.length} علامة مع إشارات داخل المتن`);
      if (markerItems.length >= 2 && matchedInOrder === matchedCount) {
        score += 0.10;
        positive.push('ترتيب العلامات في المتن مطابق لترتيب الهوامش');
      }
    } else if (!hasExplicitDivider && markerItems.length > 0) {
      score -= 0.36;
      negative.push('علامات أسفل الصفحة لا تقابلها أي إشارة داخل المتن');
    }

    // 4. تسلسل الترقيم
    const seqStats = countSequentialPairs(markerItems);
    if (seqStats.total > 0 && seqStats.seq === seqStats.total) {
      score += 0.12;
      positive.push('ترقيم متسلسل متناسق');
    } else if (seqStats.total >= 2 && seqStats.seq === 0) {
      score -= 0.12;
      negative.push('ترقيم غير متسلسل ولا مضطرد');
    }

    // 5. المؤشرات اللغوية والتوثيقية (مساعدة وليست شرطاً أو حكماً نهائياً)
    const fnCombined = stripDiac(items.map(x => x.rawText).join('\n'));
    const hasLexStrong = LEX_STRONG_RE.test(fnCombined);
    const hasLexBib = LEX_BIB_RE.test(fnCombined);
    const hasLexTakrij = LEX_TAKRIJ_RE.test(fnCombined);
    const firstNonEmpty = (items.find(x => x.rawText.trim())?.rawText || '').trim();
    const isContinuationLine = !markerItems.length && hasExplicitDivider && CONTINUATION_START_RE.test(stripDiac(firstNonEmpty));
    if (hasLexStrong) { score += 0.18; positive.push('ألفاظ توثيق وتحقيق مرجعية (مثل: انظر/المصدر/في الأصل/أخرجه)'); }
    if (hasLexBib) { score += 0.12; positive.push('بنية ببليوغرافية (ج/ص/ط/دار/مكتبة/رقم)'); }
    if (hasLexTakrij) { score += 0.08; positive.push('صيغ تخريج وإسناد حديثية'); }
    if (isContinuationLine) { score += 0.18; positive.push('تبدأ بتتمة هامش سابق بعد فاصل صريح'); }

    // 6. استمرار النمط عبر الصفحات المجاورة
    if (neighborContext && (neighborContext.prevHasFn || neighborContext.nextHasFn)) {
      const domSys = neighborContext.dominantSystem;
      if (domSys && markerItems.some(x => x.system === domSys)) {
        score += 0.10;
        positive.push('استمرار نظام العلامات المستخدم في الصفحات المجاورة');
      } else if (neighborContext.prevHasFn && hasExplicitDivider) {
        score += 0.06;
        positive.push('استمرارية وجود الهوامش في الصفحة السابقة');
      }
    }

    // 7. فحص الأدلة المضادة الحرجة (حماية المتن!)
    const prevClean = stripDiac(prevLineText || '').trim();
    const bodyTailClean = stripDiac(bodyText.slice(Math.max(0, bodyText.length - 140))).trim();
    const precededByListIntro = LIST_INTRO_RE.test(prevClean) || LIST_INTRO_RE.test(bodyTailClean);
    let fatalConflict = false;
    if (precededByListIntro && !hasExplicitDivider && !hasLexStrong) {
      score -= 0.55;
      fatalConflict = true;
      negative.push('يسبق الكتلة سياق تعدادي/قائمة طبيعية في المتن (مثل: وهي/منها/أولاً)');
    }
    if (markerItems.length > 0 && markerItems.every(it => isLikelyQuranOrVerseLine(it.rawText))) {
      score -= 0.60;
      fatalConflict = true;
      negative.push('الكتلة تحتوي نصوصاً قرآنية/شواهد آيات وليست هوامش');
    }
    if (CHAPTER_RE.test(firstNonEmpty)) {
      score -= 0.50;
      fatalConflict = true;
      negative.push('السطر الأول بعد المرشح عنوان فصل/باب/مبحث');
    }
    // حماية من فصل المتن الطويل الذي يلي قائمة أرقام بدون إشارة في المتن وبدون توثيق
    const fnRatioLines = items.reduce((n, x) => n + Math.max(1, x.rawText.split(/\n/).filter(l => l.trim()).length), 0) / Math.max(1, lines.filter(l => l.trim()).length);
    if (!hasExplicitDivider && !isHeaderLine && fnRatioLines > 0.72) {
      score -= 0.35;
      negative.push('نسبة الكتلة المرشحة تتجاوز ٧٢٪ من الصفحة دون فاصل صريح');
    }
    // قائمة أرقام عادية تبدأ من 1 في نهاية الصفحة دون مطابقة متن ودون ألفاظ توثيق
    if (!hasExplicitDivider && matchedCount === 0 && !hasLexStrong && !hasLexBib) {
      score -= 0.25;
      negative.push('احتمال قائمة مرقمة في المتن لغياب الإشارة المرجعية والألفاظ التوثيقية');
    }
    if (hasExplicitDivider && !markerItems.length && !hasLexStrong && !hasLexBib && !isContinuationLine && items.length >= 2) {
      // خط فاصل بين فقرتين أدبيتين/شعر دون أي علامة أو مؤشر توثيق
      const avgLen = fnCombined.length / Math.max(1, items.length);
      if (avgLen > 25 && !neighborContext?.prevHasFn) {
        score -= 0.20;
        negative.push('نص غير مرقم بعد فاصل أفقي دون مؤشرات توثيق (قد يكون فاصلاً بين مقاطع المتن)');
      }
    }
    // هامش بحرف واحد (أ) قد يلتبس بـ "أ -"، اشترط وجود مطابقة أو فاصل أو توثيق
    if (!hasExplicitDivider && markerItems.length === 1 && markerItems[0].isLetter && !hasLexStrong && !hasLexBib) {
      score -= 0.24;
      negative.push('حرف واحد بلا فاصل صريح أو توثيق مرجعي');
    }
    if (duplicateCount > 0 && matchedCount === duplicateCount) {
      negative.push(`تكرار ${duplicateCount} علامة داخل المتن (التباس محتمل عند الربط)`);
    }

    const clamped = Math.max(0, Math.min(1, Number(score.toFixed(3))));
    let confidence = 'low';
    if (!fatalConflict && clamped >= 0.72) confidence = 'high';
    else if (!fatalConflict && clamped >= 0.45) confidence = 'medium';

    return {
      score: clamped,
      confidence,
      fatalConflict,
      positive,
      negative,
      matchedCount,
      markerCount: markerItems.length,
      duplicateCount,
      seqStats
    };
  }

  function buildItemsFromRange(lines, lineObjs, offsets, contentStartLine, contentEndLine, bodyRefs, bodyOffsetShift = 0) {
    const items = [];
    let cur = null;
    let localPos = contentStartLine < offsets.length ? offsets[contentStartLine] : (offsets[offsets.length - 1] || 0);
    const endLine = Math.min(lines.length, contentEndLine);

    for (let i = contentStartLine; i < endLine; i++) {
      const line = lines[i];
      const lineWithNl = line + lineObjs[i].sep;
      const trimmed = line.trim();
      const ms = trimmed ? matchFnStart(line) : null;
      if (ms && ms.normMark) {
        cur = {
          key: ms.normMark,
          label: ms.rawMark,
          system: ms.system,
          ordinal: ms.ordinal,
          isLetter: ms.isLetter,
          isSymbol: ms.isSymbol,
          isSup: ms.isSup,
          startOffset: localPos,
          endOffset: localPos + lineWithNl.length,
          rawText: lineWithNl,
          hasMarker: true,
          type: 'footnote',
          linkStatus: 'unmatched_fn',
          refPositions: [],
          confidence: 'medium'
        };
        items.push(cur);
      } else if (cur) {
        cur.rawText += lineWithNl;
        cur.endOffset = localPos + lineWithNl.length;
      } else if (trimmed || items.length === 0) {
        cur = {
          key: 'c' + (items.length + 1),
          label: '',
          system: 'unnumbered',
          ordinal: -1,
          isLetter: false,
          isSymbol: false,
          isSup: false,
          startOffset: localPos,
          endOffset: localPos + lineWithNl.length,
          rawText: lineWithNl,
          hasMarker: false,
          type: 'continuation',
          linkStatus: 'continuation',
          refPositions: [],
          confidence: 'medium'
        };
        items.push(cur);
      }
      localPos += lineWithNl.length;
    }

    // ربط كل هامش بمواضع إشاراته داخل المتن (مع رصد التكرار والالتباس)
    const refMap = new Map();
    for (const r of bodyRefs) {
      let arr = refMap.get(r.normMark);
      if (!arr) refMap.set(r.normMark, arr = []);
      arr.push(r);
    }

    const usedFnKeys = new Set();
    const fnKeyCounts = new Map();
    for (const it of items) {
      if (it.hasMarker) fnKeyCounts.set(it.key, (fnKeyCounts.get(it.key) || 0) + 1);
    }

    for (const it of items) {
      const cleanRaw = it.rawText.trim();
      it.type = classifyFootnoteType(cleanRaw, it.hasMarker ? 'marker' : 'continuation');
      if (!it.hasMarker) {
        it.linkStatus = 'continuation';
        continue;
      }
      usedFnKeys.add(it.key);
      const hits = refMap.get(it.key) || [];
      const dupFn = (fnKeyCounts.get(it.key) || 0) > 1;
      if (hits.length === 1 && !dupFn) {
        it.refPositions = [{ start: hits[0].start + bodyOffsetShift, end: hits[0].end + bodyOffsetShift, raw: hits[0].raw }];
        it.linkStatus = 'linked';
      } else if (hits.length > 1 || dupFn) {
        // عند تعدد الاحتمالات نسجلها دون ادّعاء ربط مؤكد واحد
        it.refPositions = hits.map(h => ({ start: h.start + bodyOffsetShift, end: h.end + bodyOffsetShift, raw: h.raw }));
        it.linkStatus = 'ambiguous_duplicate';
      } else {
        it.linkStatus = 'unmatched_fn';
      }
    }

    const orphanRefs = bodyRefs.filter(r => !usedFnKeys.has(r.normMark) && (r.isSup || r.isSymbol)).map(r => ({
      normMark: r.normMark,
      raw: r.raw,
      start: r.start + bodyOffsetShift,
      end: r.end + bodyOffsetShift
    }));

    return { items, orphanRefs };
  }

  /**
   * التحليل الكامل لنص صفحة واحدة دون أي تعديل على النص الأصلي.
   * يعيد كائن قرار متكامل (bodyEndOffset, dividerEndOffset, items, confidence, audit...).
   */
  function analyzePageText(rawText, neighborContext = null) {
    const text = String(rawText ?? '');
    if (!text.trim()) {
      return {
        hasFootnotes: false,
        status: 'no',
        confidence: 'high',
        score: 0,
        bodyText: text,
        dividerText: '',
        fnText: '',
        bodyEndOffset: text.length,
        dividerEndOffset: text.length,
        contentStartOffset: text.length,
        contentEndOffset: text.length,
        hasExplicitDivider: false,
        items: [],
        orphanRefs: [],
        systems: [],
        reason: 'صفحة فارغة',
        positiveEvidence: [],
        negativeEvidence: []
      };
    }

    const { lines: lineObjs, offsets } = splitLinesWithOffsets(text);
    const lines = lineObjs.map(o => o.text);
    if (lines.length < 2) {
      return {
        hasFootnotes: false,
        status: 'no',
        confidence: 'high',
        score: 0,
        bodyText: text,
        dividerText: '',
        fnText: '',
        bodyEndOffset: text.length,
        dividerEndOffset: text.length,
        contentStartOffset: text.length,
        contentEndOffset: text.length,
        hasExplicitDivider: false,
        items: [],
        orphanRefs: [],
        systems: [],
        reason: 'صفحة من سطر واحد',
        positiveEvidence: [],
        negativeEvidence: []
      };
    }

    // جمع جميع المرشحين: فواصل صريحة / ترويسات / بدايات علامات هوامش بدون فاصل
    const candidates = [];

    for (let i = lines.length - 1; i >= 1; i--) {
      const rawLine = lines[i];
      const isHdr = HEADER_RE.test(rawLine);
      const isDiv = !isHdr && DIVIDER_RE.test(rawLine);
      if (isHdr || isDiv) {
        const below = lines.slice(i + 1).filter(l => l.trim().length > 0);
        const above = lines.slice(0, i).filter(l => l.trim().length > 0);
        if (!below.length || !above.length) continue;
        const strippedRule = rawLine.replace(new RegExp('[ \\t' + ZW_CLASS + '\\r]', 'g'), '');
        candidates.push({
          splitLine: i,
          contentStartLine: i + 1,
          hasExplicitDivider: true,
          isHeaderLine: isHdr,
          isStrictRule: STRICT_RULE_RE.test(rawLine),
          isShortRule: strippedRule.length < 3,
          isOrnamentalDouble: /[═=~*]/.test(rawLine)
        });
      }
    }

    // مرشحون بدون فاصل صريح: نفحص أي سطر يبدأ بعلامة هامش (خاصةً إذا كانت له إشارة مطابقة فوقه)
    const minAutoStart = Math.max(1, Math.floor(lines.length * 0.18));
    for (let i = minAutoStart; i < lines.length; i++) {
      const ms = matchFnStart(lines[i]);
      if (!ms || !ms.normMark || !ms.trailing) continue;
      if (CHAPTER_RE.test(lines[i])) continue;
      // تجنّب تكرار مرشح يلي مباشرة فاصلاً صريحاً
      if (candidates.some(c => c.hasExplicitDivider && c.contentStartLine === i)) continue;
      candidates.push({
        splitLine: i,
        contentStartLine: i,
        hasExplicitDivider: false,
        isHeaderLine: false,
        isStrictRule: false,
        isShortRule: false,
        isOrnamentalDouble: false
      });
    }

    if (!candidates.length) {
      return {
        hasFootnotes: false,
        status: 'no',
        confidence: 'high',
        score: 0,
        bodyText: text,
        dividerText: '',
        fnText: '',
        bodyEndOffset: text.length,
        dividerEndOffset: text.length,
        contentStartOffset: text.length,
        contentEndOffset: text.length,
        hasExplicitDivider: false,
        items: [],
        orphanRefs: [],
        systems: [],
        reason: 'لم تُكتشف فواصل أو بنود هوامش محتملة',
        positiveEvidence: [],
        negativeEvidence: []
      };
    }

    // قيّم كل مرشح واختر الأعلى ثقةً (مع تفضيل الموضع الأسبق عند تقارب الدرجة لاحتواء جميع هوامش الصفحة لا آخرها فقط)
    let best = null;
    for (const cand of candidates) {
      const bodyEndOffset = offsets[cand.splitLine];
      const dividerEndOffset = cand.hasExplicitDivider ? (offsets[cand.splitLine] + lines[cand.splitLine].length) : bodyEndOffset;
      const bodyText = text.slice(0, bodyEndOffset);
      const bodyRefs = scanBodyRefs(bodyText);
      const { items, orphanRefs } = buildItemsFromRange(lines, lineObjs, offsets, cand.contentStartLine, lines.length, bodyRefs, 0);
      const validItems = items.filter(x => x.rawText.trim().length > 0);
      if (!validItems.length) continue;

      let prevLineIdx = cand.splitLine - 1;
      while (prevLineIdx >= 0 && !lines[prevLineIdx].trim()) prevLineIdx--;
      const prevLineText = prevLineIdx >= 0 ? lines[prevLineIdx] : '';

      const ev = scoreCandidate({
        lines, offsets,
        splitLine: cand.splitLine,
        hasExplicitDivider: cand.hasExplicitDivider,
        isHeaderLine: cand.isHeaderLine,
        isStrictRule: cand.isStrictRule,
        isShortRule: cand.isShortRule,
        isOrnamentalDouble: cand.isOrnamentalDouble,
        bodyText,
        items: validItems,
        bodyRefs,
        prevLineText,
        neighborContext
      });

      const entry = { cand, bodyEndOffset, dividerEndOffset, bodyText, items, validItems, orphanRefs, ev };
      if (!best) {
        best = entry;
      } else {
        const diff = entry.ev.score - best.ev.score;
        if (diff > 0.03) {
          best = entry;
        } else if (Math.abs(diff) <= 0.03) {
          // عند تقارب الدرجتين، فضّل الفاصل الصريح، ثم الأسبق (لاقتناص الهامش الأول لا الثاني فقط)
          if (entry.cand.hasExplicitDivider && !best.cand.hasExplicitDivider) best = entry;
          else if (entry.cand.hasExplicitDivider === best.cand.hasExplicitDivider && entry.cand.splitLine < best.cand.splitLine) best = entry;
        }
      }
    }

    if (!best) {
      return {
        hasFootnotes: false,
        status: 'no',
        confidence: 'high',
        score: 0,
        bodyText: text,
        dividerText: '',
        fnText: '',
        bodyEndOffset: text.length,
        dividerEndOffset: text.length,
        contentStartOffset: text.length,
        contentEndOffset: text.length,
        hasExplicitDivider: false,
        items: [],
        orphanRefs: [],
        systems: [],
        reason: 'لم تجتز أي كتلة مرشحة الفحص الأولي',
        positiveEvidence: [],
        negativeEvidence: []
      };
    }

    const { cand, bodyEndOffset, dividerEndOffset, bodyText, items, validItems, orphanRefs, ev } = best;
    const contentStartOffset = cand.contentStartLine < offsets.length ? offsets[cand.contentStartLine] : text.length;
    const dividerText = cand.hasExplicitDivider ? text.slice(bodyEndOffset, contentStartOffset) : '';
    const fnText = text.slice(contentStartOffset);
    const systems = [...new Set(validItems.filter(x => x.hasMarker).map(x => x.system))];

    // تعيين الثقة الفردية لكل بند
    for (const it of items) {
      if (it.linkStatus === 'linked' && ev.confidence === 'high') it.confidence = 'high';
      else if (it.linkStatus === 'ambiguous_duplicate') it.confidence = 'medium';
      else if (cand.hasExplicitDivider && ev.confidence === 'high') it.confidence = 'high';
      else it.confidence = ev.confidence;
    }

    // مبدأ السلامة: عند الثقة المنخفضة لا نَفصل النص، نحتفظ به كاملاً كما هو!
    const shouldSplit = ev.confidence === 'high';
    const status = ev.confidence === 'high' ? 'yes' : (ev.confidence === 'medium' ? 'uncertain' : 'no');
    const reason = ev.confidence === 'high'
      ? `تم قبول الفصل بثقة مرتفعة (${Math.round(ev.score * 100)}%) بناءً على: ${ev.positive.slice(0, 3).join(' · ')}`
      : ev.confidence === 'medium'
        ? `حالة متوسطة الثقة (${Math.round(ev.score * 100)}%) — لم يُفصل آلياً لحماية المتن`
        : `رُفض الفصل (${Math.round(ev.score * 100)}%) — ${ev.negative[0] || 'الأدلة غير كافية'}`;

    return {
      hasFootnotes: shouldSplit,
      status,
      confidence: ev.confidence,
      score: ev.score,
      splitLine: cand.splitLine,
      contentStartLine: cand.contentStartLine,
      bodyText: shouldSplit ? bodyText : text,
      dividerText: shouldSplit ? dividerText : '',
      fnText: shouldSplit ? fnText : '',
      suggestedSplit: shouldSplit ? null : (ev.confidence === 'medium' ? {
        splitLine: cand.splitLine,
        contentStartLine: cand.contentStartLine,
        bodyEndOffset,
        dividerEndOffset,
        contentStartOffset,
        bodyText,
        dividerText,
        fnText,
        items
      } : null),
      bodyEndOffset: shouldSplit ? bodyEndOffset : text.length,
      dividerEndOffset: shouldSplit ? dividerEndOffset : text.length,
      contentStartOffset: shouldSplit ? contentStartOffset : text.length,
      contentEndOffset: text.length,
      hasExplicitDivider: cand.hasExplicitDivider,
      items: shouldSplit ? items : [],
      candidateItems: items,
      orphanRefs,
      systems,
      reason,
      positiveEvidence: ev.positive,
      negativeEvidence: ev.negative
    };
  }

  /**
   * تطبيق تصحيح يدوي محفوظ لمستخدم على نص صفحة (له الأولوية المطلقة فوق الآلي).
   */
  function applyManualOverride(rawText, override) {
    const text = String(rawText ?? '');
    if (!override || typeof override !== 'object') return null;
    if (override.action === 'no_footnotes') {
      return {
        hasFootnotes: false,
        status: 'no',
        confidence: 'high',
        score: 1,
        manualOverride: true,
        bodyText: text,
        dividerText: '',
        fnText: '',
        bodyEndOffset: text.length,
        dividerEndOffset: text.length,
        contentStartOffset: text.length,
        contentEndOffset: text.length,
        hasExplicitDivider: false,
        items: [],
        orphanRefs: [],
        systems: [],
        reason: 'تم إلغاء فصل الهوامش يدوياً من قِبل المستخدم',
        positiveEvidence: ['تصحيح يدوي محفوظ'],
        negativeEvidence: []
      };
    }

    const { lines: lineObjs, offsets } = splitLinesWithOffsets(text);
    const lines = lineObjs.map(o => o.text);
    const startLine = Math.max(0, Math.min(lines.length - 1, Number(override.splitLine) || 0));
    const endLine = override.endLine != null
      ? Math.max(startLine + 1, Math.min(lines.length, Number(override.endLine)))
      : lines.length;

    const firstIsDiv = DIVIDER_RE.test(lines[startLine] || '') || HEADER_RE.test(lines[startLine] || '');
    const contentStartLine = firstIsDiv ? Math.min(endLine, startLine + 1) : startLine;
    const bodyEndOffset = offsets[startLine] ?? 0;
    const contentStartOffset = offsets[contentStartLine] ?? bodyEndOffset;
    const contentEndOffset = endLine < offsets.length ? offsets[endLine] : text.length;
    const bodyText = text.slice(0, bodyEndOffset) + (endLine < lines.length ? text.slice(contentEndOffset) : '');
    const dividerText = firstIsDiv ? text.slice(bodyEndOffset, contentStartOffset) : '';
    const fnText = text.slice(contentStartOffset, contentEndOffset);

    let items;
    if (Array.isArray(override.items) && override.items.length) {
      const bodyRefs = scanBodyRefs(bodyText);
      items = override.items.map((o, idx) => {
        const rawT = String(o.text || '');
        const label = String(o.label || '').trim();
        const key = normalizeMarkerKey(label) || ('m' + (idx + 1));
        const hasMarker = Boolean(label);
        const hits = hasMarker ? bodyRefs.filter(r => r.normMark === key) : [];
        return {
          key,
          label,
          system: hasMarker ? 'manual' : 'unnumbered',
          ordinal: markerOrdinal(key),
          isLetter: /^[أ-ي]$/.test(label),
          isSymbol: /^[*†‡§]+$/.test(label),
          isSup: false,
          startOffset: contentStartOffset + (Number(o.startOffset) || 0),
          endOffset: contentStartOffset + (Number(o.endOffset) || rawT.length),
          rawText: rawT,
          hasMarker,
          type: o.type && TYPE_LABELS[o.type] ? o.type : classifyFootnoteType(rawT, hasMarker ? 'marker' : 'continuation'),
          linkStatus: o.refText ? 'linked' : (hits.length === 1 ? 'linked' : (hits.length > 1 ? 'ambiguous_duplicate' : (hasMarker ? 'unmatched_fn' : 'continuation'))),
          refPositions: hits.map(h => ({ start: h.start, end: h.end, raw: h.raw })),
          confidence: 'high',
          manualRefText: o.refText || ''
        };
      });
    } else {
      const bodyRefs = scanBodyRefs(bodyText);
      const built = buildItemsFromRange(lines, lineObjs, offsets, contentStartLine, endLine, bodyRefs, 0);
      items = built.items;
    }

    if (override.typeOverrides && typeof override.typeOverrides === 'object') {
      items.forEach((it, idx) => {
        const t = override.typeOverrides[idx] || override.typeOverrides[it.key];
        if (t && TYPE_LABELS[t]) it.type = t;
      });
    }

    return {
      hasFootnotes: items.some(x => x.rawText.trim().length > 0),
      status: 'yes',
      confidence: 'high',
      score: 1,
      manualOverride: true,
      splitLine: startLine,
      contentStartLine,
      endLine,
      bodyText,
      dividerText,
      fnText,
      bodyEndOffset,
      dividerEndOffset: contentStartOffset,
      contentStartOffset,
      contentEndOffset,
      hasExplicitDivider: firstIsDiv,
      items,
      orphanRefs: [],
      systems: ['manual'],
      reason: 'فصل وتصحيح يدوي محفوظ من قِبل المستخدم',
      positiveEvidence: ['تصحيح يدوي محفوظ ذو أولوية قصوى'],
      negativeEvidence: []
    };
  }

  /**
   * تحليل الهوامش البنيوية المستخرجة مسبقاً من صيغ EPUB / HTML / DOCX / FB2 / ODT.
   */
  function analyzeStructuredFootnotes(bodyText, structuredNotes) {
    const list = Array.isArray(structuredNotes) ? structuredNotes : [];
    if (!list.length) return null;
    const bodyRefs = scanBodyRefs(bodyText);
    const items = list.map((entry, idx) => {
      const rawText = typeof entry === 'string' ? entry.trim() : String(entry?.text ?? entry?.body ?? entry?.content ?? '').trim();
      if (!rawText) return null;
      const ms = matchFnStart(rawText);
      const rawLabel = typeof entry === 'object' && entry !== null
        ? String(entry.label ?? entry.number ?? entry.marker ?? entry.key ?? (ms ? ms.rawMark : '')).trim()
        : (ms ? ms.rawMark : '');
      const cleanLabel = rawLabel.replace(/[()\[\]﴿﴾{}«»‹›〖〗]/g, '');
      const key = normalizeMarkerKey(cleanLabel) || String(idx + 1);
      const hasMarker = Boolean(cleanLabel);
      const prefix = cleanLabel && !ms ? `(${cleanLabel}) ` : '';
      const hits = hasMarker ? bodyRefs.filter(r => r.normMark === key) : [];
      return {
        key,
        label: cleanLabel || String(idx + 1),
        system: typeof entry === 'object' && entry?.sourceFormat ? `struct:${entry.sourceFormat}` : 'structured',
        ordinal: markerOrdinal(key),
        isLetter: /^[أ-ي]$/.test(cleanLabel),
        isSymbol: /^[*†‡§]+$/.test(cleanLabel),
        isSup: false,
        startOffset: 0,
        endOffset: (prefix + rawText).length,
        rawText: prefix + rawText + '\n',
        hasMarker,
        type: classifyFootnoteType(rawText, 'marker'),
        linkStatus: hits.length === 1 ? 'linked' : (hits.length > 1 ? 'ambiguous_duplicate' : (entry?.id ? 'linked' : 'unmatched_fn')),
        refPositions: hits.map(h => ({ start: h.start, end: h.end, raw: h.raw })),
        confidence: 'high',
        anchorId: (typeof entry === 'object' && entry?.id) ? String(entry.id) : ''
      };
    }).filter(Boolean);

    if (!items.length) return null;
    return {
      hasFootnotes: true,
      status: 'yes',
      confidence: 'high',
      score: 0.98,
      structured: true,
      bodyText: String(bodyText ?? ''),
      dividerText: '',
      fnText: items.map(x => x.rawText).join('').trim(),
      bodyEndOffset: String(bodyText ?? '').length,
      dividerEndOffset: String(bodyText ?? '').length,
      contentStartOffset: 0,
      contentEndOffset: 0,
      hasExplicitDivider: false,
      items,
      orphanRefs: [],
      systems: [...new Set(items.map(x => x.system))],
      reason: 'هوامش بنيوية صريحة مستخرجة من بنية الملف الأصلية',
      positiveEvidence: ['وسوم/ملفات هوامش صريحة من بنية الصيغة الأصلية'],
      negativeEvidence: []
    };
  }

  /**
   * تحليل وربط الهوامش المستخرجة هندسياً من منظومة OCR (Document Intelligence v3)
   * مع المتن دون إنشاء محرك هوامش موازٍ — يعيد استخدام نفس الدوال اللغوية المعتمدة.
   *
   * يدعم:
   * - تجميع الأسطر المتتابعة لنفس الحاشية (multi-line footnotes)
   * - تكملة الحاشية الممتدة من الصفحة السابقة (prevPageHadOpenFootnote)
   * - ربط الإشارات داخل المتن بالحاشية (¹ ↔ (١)) مع رصد التكرار/الغموض واليتامى
   * - تمييز الحاشية الجانبية (marginal_note) عن حاشية أسفل الصفحة
   */
  function analyzeStructuredPage(input) {
    const inp = input && typeof input === 'object' ? input : {};
    const bodyText = String(inp.bodyText ?? '');
    const fnLines = Array.isArray(inp.footnoteLines) ? inp.footnoteLines : [];
    const marginalLines = Array.isArray(inp.marginalLines) ? inp.marginalLines : [];
    const hasExplicitDivider = Boolean(inp.hasExplicitDivider);
    const prevPageHadOpenFootnote = Boolean(inp.prevPageHadOpenFootnote);

    const bodyRefs = scanBodyRefs(bodyText);
    const items = [];
    let current = null;

    const flushCurrent = () => {
      if (!current) return;
      const joined = current.lines.map(l => String(l.text || '').trim()).filter(Boolean).join('\n');
      if (!joined) { current = null; return; }
      const hits = current.hasMarker ? bodyRefs.filter(r => r.normMark === current.key) : [];
      let linkStatus = 'unmatched_fn';
      if (current.isContinuation) linkStatus = 'continuation';
      else if (current.isMarginal) linkStatus = hits.length === 1 ? 'linked' : (hits.length > 1 ? 'ambiguous_duplicate' : 'marginal_note');
      else if (hits.length === 1) linkStatus = 'linked';
      else if (hits.length > 1) linkStatus = 'ambiguous_duplicate';

      const fnType = current.isContinuation
        ? 'continuation'
        : classifyFootnoteType(joined, current.hasMarker ? 'marker' : 'layout');

      items.push({
        key: current.key,
        label: current.label,
        system: current.system,
        ordinal: current.ordinal,
        isLetter: current.isLetter,
        isSymbol: current.isSymbol,
        isSup: current.isSup,
        hasMarker: current.hasMarker,
        isContinuation: current.isContinuation,
        isMarginal: current.isMarginal,
        side: current.side || null,
        lineIds: current.lines.map(l => l.id).filter(Boolean),
        text: joined,
        rawText: joined + '\n',
        type: fnType,
        linkStatus,
        refPositions: hits.map(h => ({ start: h.start, end: h.end, raw: h.raw })),
        confidence: (hasExplicitDivider || hits.length === 1) ? 'high' : (current.hasMarker || current.isContinuation ? 'medium' : 'low')
      });
      current = null;
    };

    for (let i = 0; i < fnLines.length; i++) {
      const ln = typeof fnLines[i] === 'string' ? { id: `fn_${i + 1}`, text: fnLines[i] } : (fnLines[i] || {});
      const txt = String(ln.text || '').trim();
      if (!txt) continue;
      const ms = matchFnStart(txt);
      if (ms && !ms.isLetter) {
        flushCurrent();
        current = {
          key: ms.normMark,
          label: ms.rawMark,
          system: ms.system,
          ordinal: ms.ordinal,
          isLetter: ms.isLetter,
          isSymbol: ms.isSymbol,
          isSup: ms.isSup,
          hasMarker: true,
          isContinuation: false,
          isMarginal: false,
          lines: [ln]
        };
      } else if (ms && ms.isLetter && (ms.hasBracket || !current)) {
        flushCurrent();
        current = {
          key: ms.normMark,
          label: ms.rawMark,
          system: ms.system,
          ordinal: ms.ordinal,
          isLetter: true,
          isSymbol: false,
          isSup: false,
          hasMarker: true,
          isContinuation: false,
          isMarginal: false,
          lines: [ln]
        };
      } else if (current) {
        current.lines.push(ln);
      } else {
        const contHint = prevPageHadOpenFootnote || CONTINUATION_START_RE.test(txt);
        current = {
          key: contHint ? 'cont_prev' : `fn_unmarked_${i + 1}`,
          label: contHint ? 'تتمة' : '',
          system: contHint ? 'continuation' : 'unmarked',
          ordinal: -1,
          isLetter: false,
          isSymbol: false,
          isSup: false,
          hasMarker: false,
          isContinuation: contHint,
          isMarginal: false,
          lines: [ln]
        };
      }
    }
    flushCurrent();

    // Append side marginalia as distinct entries without polluting bottom footnote ordering
    for (let i = 0; i < marginalLines.length; i++) {
      const ml = typeof marginalLines[i] === 'string' ? { id: `mn_${i + 1}`, text: marginalLines[i] } : (marginalLines[i] || {});
      const txt = String(ml.text || '').trim();
      if (!txt) continue;
      const ms = matchFnStart(txt);
      const hits = ms ? bodyRefs.filter(r => r.normMark === ms.normMark) : [];
      items.push({
        key: ms ? ms.normMark : `mn_${i + 1}`,
        label: ms ? ms.rawMark : 'هامش جانبي',
        system: ms ? ms.system : 'marginal',
        ordinal: ms ? ms.ordinal : -1,
        isLetter: Boolean(ms?.isLetter),
        isSymbol: Boolean(ms?.isSymbol),
        isSup: Boolean(ms?.isSup),
        hasMarker: Boolean(ms),
        isContinuation: false,
        isMarginal: true,
        side: ml.side || (ml.box && (ml.box.x0 + ml.box.x1) * 0.5 > 0.5 ? 'right' : 'left'),
        lineIds: ml.id ? [ml.id] : [],
        text: txt,
        rawText: txt + '\n',
        type: classifyFootnoteType(txt, ms ? 'marker' : 'layout'),
        linkStatus: hits.length === 1 ? 'linked' : (hits.length > 1 ? 'ambiguous_duplicate' : 'marginal_note'),
        refPositions: hits.map(h => ({ start: h.start, end: h.end, raw: h.raw })),
        confidence: hits.length === 1 ? 'high' : 'medium'
      });
    }

    const matchedKeys = new Set(items.filter(x => x.hasMarker).map(x => x.key));
    const orphanRefs = bodyRefs.filter(r => !matchedKeys.has(r.normMark) && (r.isSup || r.isSymbol || r.ordinal <= 50));
    const lastBottom = [...items].reverse().find(x => !x.isMarginal);
    const endsWithOpenFootnote = Boolean(lastBottom && !/[.؟!۔»”\]]\s*$/.test(lastBottom.text));
    const hasFootnotes = items.length > 0;
    const linkedCount = items.filter(x => x.linkStatus === 'linked').length;
    const systems = [...new Set(items.map(x => x.system))];
    const score = hasFootnotes
      ? Number(Math.min(0.99, 0.45 + (hasExplicitDivider ? 0.25 : 0) + (linkedCount > 0 ? 0.22 : 0) + (items.some(x => x.isContinuation) ? 0.08 : 0)).toFixed(3))
      : 0;

    return {
      hasFootnotes,
      status: hasFootnotes ? (score >= 0.65 ? 'yes' : 'uncertain') : 'no',
      confidence: score >= 0.78 ? 'high' : (score >= 0.55 ? 'medium' : 'low'),
      score,
      structured: true,
      hasExplicitDivider,
      prevPageHadOpenFootnote,
      endsWithOpenFootnote,
      bodyText,
      bodyRefs,
      items,
      orphanRefs,
      linkedCount,
      systems,
      reason: hasFootnotes
        ? (hasExplicitDivider ? 'ربط لغوي لهوامش مفصولة بفاصل هندسي' : 'ربط لغوي لهوامش مرصودة هندسياً دون فاصل صريح')
        : 'لا توجد حواشٍ أو هوامش جانبية مرصودة في هذه الصفحة'
    };
  }

  /**
   * تحديد نظام الترقيم على مستوى الكتاب كامل.
   */
  function detectBookNumberingScheme(pageResults) {
    const withFn = pageResults.filter(p => p.items && p.items.length > 0);
    if (!withFn.length) return 'none';
    let resetsAtOne = 0;
    let continuesAcrossPages = 0;
    let unnumberedPages = 0;
    const allSystems = new Set();
    let lastOrd = -1;

    for (const p of withFn) {
      const mItems = p.items.filter(x => x.hasMarker && x.ordinal >= 0);
      if (!mItems.length) { unnumberedPages++; continue; }
      for (const it of mItems) allSystems.add(it.system);
      const firstOrd = mItems[0].ordinal;
      if (lastOrd > 0) {
        if (firstOrd === 1) resetsAtOne++;
        else if (firstOrd === lastOrd + 1 || (firstOrd > lastOrd && firstOrd <= lastOrd + 3)) continuesAcrossPages++;
      }
      lastOrd = mItems[mItems.length - 1].ordinal;
    }

    if (unnumberedPages === withFn.length) return 'unnumbered';
    if (allSystems.size >= 2) {
      const groups = new Set([...allSystems].map(s => s.split(':')[0]));
      if (groups.size >= 2) return 'multi_system';
    }
    if (resetsAtOne >= continuesAcrossPages && resetsAtOne > 0) return 'per_page';
    if (continuesAcrossPages > resetsAtOne) return 'continuous';
    return 'irregular';
  }

  /**
   * تحليل كتاب كامل على دفعات مع سياق الصفحات المجاورة وإصدار بصمة ملخصة دون نسخ النص.
   */
  function analyzeBookPages(bookMeta, pages, opts = {}) {
    const list = Array.isArray(pages) ? pages : [];
    const overridesMap = opts.overrides || new Map();
    const systemCounts = new Map();
    const firstPass = [];

    // المرور الأول: مسح سريع لاستنباط النظام السائد والصفحات التي تحتوي هوامش
    for (let i = 0; i < list.length; i++) {
      const pg = list[i];
      const ov = overridesMap.get ? overridesMap.get(pg.page) : overridesMap[pg.page];
      if (ov) {
        const mr = applyManualOverride(pg.text, ov);
        firstPass.push({ pg, res: mr });
        continue;
      }
      if (pg.footnotes && (Array.isArray(pg.footnotes) ? pg.footnotes.length : String(pg.footnotes).trim())) {
        const arr = Array.isArray(pg.footnotes) ? pg.footnotes : [pg.footnotes];
        const sr = analyzeStructuredFootnotes(pg.text, arr);
        if (sr) { firstPass.push({ pg, res: sr }); continue; }
      }
      const r = analyzePageText(pg.text, null);
      if (r.hasFootnotes) {
        for (const s of r.systems) systemCounts.set(s, (systemCounts.get(s) || 0) + 1);
      }
      firstPass.push({ pg, res: r });
    }

    let dominantSystem = '';
    let maxSys = 0;
    for (const [s, c] of systemCounts) {
      if (c > maxSys) { maxSys = c; dominantSystem = s; }
    }

    // المرور الثاني: إعادة تقييم الصفحات متوسطة/غير المؤكدة فقط باستخدام سياق الصفحات المجاورة
    const pageSummaries = [];
    const detectedTypes = new Set();
    const reviewPages = [];
    let pagesWithFn = 0;
    let totalFnCount = 0;
    let scoreSum = 0;
    let scoredCount = 0;
    let linkedCount = 0;
    let ambiguousCount = 0;

    for (let i = 0; i < firstPass.length; i++) {
      let { pg, res } = firstPass[i];
      if (!res.manualOverride && !res.structured && res.status === 'uncertain') {
        const prev = i > 0 ? firstPass[i - 1].res : null;
        const next = i + 1 < firstPass.length ? firstPass[i + 1].res : null;
        if (prev?.hasFootnotes || next?.hasFootnotes || dominantSystem) {
          const r2 = analyzePageText(pg.text, {
            prevHasFn: Boolean(prev?.hasFootnotes),
            nextHasFn: Boolean(next?.hasFootnotes),
            dominantSystem
          });
          if (r2.score >= res.score) res = r2;
        }
      }

      if (res.hasFootnotes) {
        pagesWithFn++;
        totalFnCount += res.items.filter(x => x.rawText.trim()).length;
        scoreSum += res.score;
        scoredCount++;
        for (const it of res.items) {
          detectedTypes.add(it.type);
          if (it.linkStatus === 'linked') linkedCount++;
          else if (it.linkStatus === 'ambiguous_duplicate') ambiguousCount++;
        }
      } else if (res.status === 'uncertain') {
        reviewPages.push(pg.page);
      }

      pageSummaries.push({
        page: pg.page,
        label: pg.label || String(pg.page),
        status: res.status,
        hasFootnotes: res.hasFootnotes,
        confidence: res.confidence,
        score: res.score,
        manualOverride: Boolean(res.manualOverride),
        structured: Boolean(res.structured),
        hasExplicitDivider: Boolean(res.hasExplicitDivider),
        bodyEndOffset: res.bodyEndOffset,
        dividerEndOffset: res.dividerEndOffset,
        contentStartOffset: res.contentStartOffset,
        contentEndOffset: res.contentEndOffset,
        splitLine: res.splitLine ?? -1,
        itemCount: res.items.filter(x => x.rawText.trim()).length,
        items: res.items.map(it => ({
          key: it.key,
          label: it.label,
          type: it.type,
          linkStatus: it.linkStatus,
          startOffset: it.startOffset,
          endOffset: it.endOffset,
          refPositions: it.refPositions || [],
          confidence: it.confidence,
          hasMarker: it.hasMarker
        })),
        reason: res.reason,
        positiveEvidence: res.positiveEvidence,
        negativeEvidence: res.negativeEvidence
      });
    }

    const totalPages = list.length;
    const fnRatio = totalPages ? Number((pagesWithFn / totalPages).toFixed(4)) : 0;
    const numberingScheme = detectBookNumberingScheme(firstPass.map(x => x.res));
    const overallStatus = pagesWithFn > 0 ? 'yes' : (reviewPages.length > 0 ? 'uncertain' : 'no');
    const overallConfidence = pagesWithFn > 0
      ? Number((scoreSum / Math.max(1, scoredCount)).toFixed(3))
      : (reviewPages.length > 0 ? 0.5 : 0.95);

    const summary = {
      bookKey: bookMeta?.key || '',
      sourceKind: bookMeta?.sourceKind || 'core',
      fingerprint: bookMeta?.fingerprint || '',
      detectorVersion: DETECTOR_VERSION,
      status: overallStatus,
      detectedTypes: [...detectedTypes],
      pagesWithFn,
      totalPages,
      fnRatio,
      fnCount: totalFnCount,
      linkedCount,
      ambiguousCount,
      numberingScheme,
      dominantSystem,
      confidence: overallConfidence,
      reviewPages,
      analyzedAt: Date.now()
    };

    return { summary, pages: pageSummaries };
  }

  /**
   * الكشف عن صيغة الملف من المحتوى السحري (magic bytes) عبر السجل المركزي الموحّد عند توفره.
   */
  function sniffFormatFromBytes(bytes, name = '') {
    if (root.MaktabatunaFormatRegistry && typeof root.MaktabatunaFormatRegistry.sniffFormatFromBytes === 'function') {
      return root.MaktabatunaFormatRegistry.sniffFormatFromBytes(bytes, name);
    }
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (u8.length >= 4) {
      if (u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46) return 'pdf';
      if (u8[0] === 0x50 && u8[1] === 0x4B && (u8[2] === 0x03 || u8[2] === 0x05)) return 'zip_container';
      if (u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0) return 'ole_legacy';
      if (u8[0] === 0x7B && u8[1] === 0x5C && u8[2] === 0x72 && u8[3] === 0x74) return 'rtf';
      if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) return 'png';
      if (u8[0] === 0xFF && u8[1] === 0xD8 && u8[2] === 0xFF) return 'jpg';
      if (u8[0] === 0x49 && u8[1] === 0x49 && u8[2] === 0x2A && u8[3] === 0x00) return 'tiff';
      if (u8[0] === 0x4D && u8[1] === 0x4D && u8[2] === 0x00 && u8[3] === 0x2A) return 'tiff';
    }
    const head = new TextDecoder('utf-8', { fatal: false }).decode(u8.subarray(0, Math.min(u8.length, 512))).trimStart();
    if (/^<FictionBook\b/i.test(head) || /<\?xml[\s\S]*?<FictionBook\b/i.test(head)) return 'fb2';
    if (/^<!doctype\s+html|^<html\b|^<head\b|^<body\b/i.test(head)) return 'html';
    if (/^<\?xml\b/i.test(head)) return 'xml';
    const ext = String(name || '').toLowerCase().split('.').pop();
    return ext || 'unknown';
  }

  const api = {
    DETECTOR_VERSION,
    TYPE_LABELS,
    toWestern,
    toArabicNum,
    toSupNum,
    normalizeMarkerKey,
    detectMarkerSystem,
    matchFnStart,
    splitLinesWithOffsets,
    scanBodyRefs,
    classifyFootnoteType,
    analyzePageText,
    analyzeStructuredFootnotes,
    analyzeStructuredPage,
    applyManualOverride,
    detectBookNumberingScheme,
    analyzeBookPages,
    sniffFormatFromBytes
  };

  root.MaktabatunaFootnoteEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
