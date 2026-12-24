/*!
 * Maktabatuna Local AI Branches Engine (`MaktabatunaAiBranches`)
 *
 * Strictly Local-Only / Offline-First implementation of the 8 specialized branches:
 *  1. reader     — مساعد القارئ
 *  2. book       — فهم الكتاب وتحليله
 *  3. search     — البحث الدلالي والمعرفي
 *  4. qa         — السؤال والجواب على المكتبة
 *  5. knowledge  — الحواشي والملاحظات والمعرفة
 *  6. tools      — مركز الأدوات والمعالجة
 *  7. learning   — التعلم والحفظ والمراجعة (SM-2)
 *  8. audio      — الصوت والملخصات السمعية (TTS integration)
 *
 * Architecture guarantee:
 * - Zero cloud AI, zero API keys, zero network calls, zero fake embeddings.
 * - Honest dual-mode execution:
 *   • When a local GGUF model is loaded on Android ARM64, runs `MaktabatunaAiCore.generate()`
 *     with branch-specific settings, prompt-injection framing, and citation verification.
 *   • In Web / pre-model mode, executes real deterministic local Arabic analysis
 *     (TF-IDF, entity/definition/date extraction, n-gram similarity, SM-2 scheduler,
 *     audio script optimizer, footnote linker, quiz/card drafting) and labels the
 *     output honestly as `local_deterministic` (never pretending to be an LLM).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.MaktabatunaAiBranches = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const BRANCH_IDS = Object.freeze([
    'reader', 'book', 'search', 'qa', 'knowledge', 'tools', 'learning', 'audio',
  ]);

  const BRANCH_LABELS_AR = Object.freeze({
    reader: 'مساعد القارئ',
    book: 'فهم الكتاب وتحليله',
    search: 'البحث الدلالي والمعرفي',
    qa: 'السؤال والجواب على المكتبة',
    knowledge: 'الحواشي والملاحظات والمعرفة',
    tools: 'مركز الأدوات والمعالجة',
    learning: 'التعلم والحفظ والمراجعة',
    audio: 'الصوت والملخصات السمعية',
  });

  const DEFAULT_BRANCH_SETTINGS = Object.freeze({
    reader: Object.freeze({
      explanationLevel: 'medium', // simple | medium | academic
      summaryLength: 'medium',    // brief | medium | detailed
      termStyle: 'glossary',      // inline | glossary | examples
      questionScope: 'page',      // selection | page | book
      outputFormat: 'points',     // points | paragraphs | table
    }),
    book: Object.freeze({
      analysisDepth: 'standard',  // overview | standard | deep
      topicGrouping: 'themes',    // chapters | themes | chronological
      extractKinds: ['terms', 'people', 'dates', 'definitions'],
      summaryFormat: 'structured', // structured | narrative | outline
    }),
    search: Object.freeze({
      searchScope: 'all',         // all | body | footnotes | notes
      maxResults: 20,             // 10 | 20 | 40
      expansionLevel: 'light',    // off | light | full
      similarityView: 'grouped',  // grouped | ranked | pairs
    }),
    qa: Object.freeze({
      answerStyle: 'evidence_first', // evidence_first | concise | academic
      evidenceCount: 5,              // 3 | 5 | 8
      citationFormat: 'inline_refs', // inline_refs | footnotes | cards
      conflictMode: 'highlight_both', // highlight_both | neutral_conservative | chronological
    }),
    knowledge: Object.freeze({
      classifyMode: 'topics',     // topics | types | tags
      linkTypes: ['similar', 'wikilink', 'footnote', 'book'],
      noteOrg: 'outliner',        // outliner | summary | evidence
    }),
    tools: Object.freeze({
      defaultOutput: 'markdown',  // markdown | notes | cards | json
      saveBehavior: 'manual',     // manual | confirm
      includeCitations: true,
    }),
    learning: Object.freeze({
      difficulty: 'mixed',        // easy | medium | hard | mixed
      questionTypes: ['mcq', 'tf', 'essay'],
      questionCount: 5,           // 3 | 5 | 10 | 15
      gradingMode: 'instant',     // instant | review_end
      reviewStyle: 'sm2',         // sm2 | fsrs | shuffle
    }),
    audio: Object.freeze({
      summaryMinutes: 3,          // 2 | 3 | 5 | 10
      scriptStyle: 'narration',   // narration | lesson | qa_recap
      speed: 1.0,                 // 0.85 | 1.0 | 1.15 | 1.3
      preferredVoice: 'auto',
    }),
  });

  const READER_TOOLS = Object.freeze([
    { id: 'reader_summarize_page', label: 'تلخيص الصفحة', group: 'فهم', scope: 'page' },
    { id: 'reader_explain_page', label: 'شرح الصفحة', group: 'فهم', scope: 'page' },
    { id: 'reader_explain_selection', label: 'شرح النص المحدد', group: 'فهم', scope: 'selection' },
    { id: 'reader_explain_terms', label: 'شرح المصطلحات', group: 'فهم', scope: 'page' },
    { id: 'reader_extract_ideas', label: 'الأفكار الرئيسية', group: 'استخراج', scope: 'page' },
    { id: 'reader_extract_entities', label: 'التعريفات والأعلام والتواريخ', group: 'استخراج', scope: 'page' },
    { id: 'reader_extract_quotes', label: 'الاقتباسات والأدلة', group: 'استخراج', scope: 'page' },
    { id: 'reader_study_points', label: 'نقاط دراسية منظّمة', group: 'استخراج', scope: 'page' },
    { id: 'reader_link_footnotes', label: 'ربط المتن بالحواشي', group: 'تحليل', scope: 'page' },
    { id: 'reader_link_paragraphs', label: 'ربط الفقرات والأفكار', group: 'تحليل', scope: 'page' },
    { id: 'reader_concept_map', label: 'خريطة مفاهيم الصفحة', group: 'تحليل', scope: 'page' },
    { id: 'reader_compare_texts', label: 'مقارنة الأقوال والآراء', group: 'تحليل', scope: 'page' },
    { id: 'reader_ask_page', label: 'سؤال حول الصفحة', group: 'بحث وسؤال', scope: 'page', needsQuery: true },
    { id: 'reader_ask_book', label: 'سؤال حول الكتاب', group: 'بحث وسؤال', scope: 'book', needsQuery: true },
    { id: 'reader_search_topic', label: 'البحث في كامل المكتبة', group: 'بحث وسؤال', scope: 'library', needsQuery: true },
    { id: 'reader_find_similar', label: 'اكتشاف المواضع المتشابهة', group: 'بحث وسؤال', scope: 'library' },
    { id: 'reader_quiz_page', label: 'اختبار من الصفحة', group: 'تعلم وصوت', scope: 'page' },
    { id: 'reader_quiz_book', label: 'اختبار من الكتاب', group: 'تعلم وصوت', scope: 'book' },
    { id: 'reader_flashcards', label: 'بطاقات مراجعة', group: 'تعلم وصوت', scope: 'page' },
    { id: 'reader_audio_summary', label: 'ملخص مسموع (TTS)', group: 'تعلم وصوت', scope: 'page' },
  ]);

  /* ---------- Arabic Text & Token Utilities ---------- */

  const AR_STOPWORDS = new Set([
    'في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي',
    'الذين', 'اللاتي', 'اللواتي', 'هو', 'هي', 'هم', 'هن', 'كان', 'كانت', 'يكون', 'تكون',
    'إن', 'ان', 'أن', 'لأن', 'قد', 'لقد', 'لا', 'لم', 'لن', 'ما', 'منذ', 'عند', 'بين', 'بعد',
    'قبل', 'كل', 'بعض', 'غير', 'أو', 'او', 'ثم', 'بل', 'حتى', 'إذا', 'اذا', 'لو', 'كما',
    'فيما', 'حيث', 'أي', 'اي', 'ولم', 'وقد', 'ولا', 'وما', 'ومع', 'وهو', 'وهي', 'فقد',
    'قال', 'يقول', 'أنه', 'انه', 'أنها', 'انها', 'عليها', 'عليه', 'عليهم', 'فيها', 'فيه',
    'فيهم', 'منها', 'منه', 'منهم', 'إليه', 'اليه', 'إليها', 'اليها', 'له', 'لها', 'لهم',
    'بها', 'به', 'بهم', 'ذات', 'نحو', 'مثل', 'ذلكم', 'هؤلاء', 'أكثر', 'اكثر', 'أقل', 'اقل',
    'وإن', 'فإن', 'فان', 'لكن', 'ولكن', 'وكذا', 'ايضا', 'أيضا', 'جدا', 'هنا', 'هناك',
  ]);

  const SCHOLARLY_SYNONYMS = Object.freeze([
    ['تعريف', 'حد', 'معنى', 'مفهوم', 'اصطلاح', 'حقيقة'],
    ['دليل', 'حجة', 'برهان', 'استدلال', 'شاهد', 'مستند'],
    ['خلاف', 'تعارض', 'نزاع', 'اختلاف', 'مقابل', 'رد'],
    ['اتفاق', 'إجماع', 'توافق', 'وفاق', 'موافقة'],
    ['سبب', 'علة', 'موجب', 'داع', 'باعث'],
    ['نتيجة', 'ثمرة', 'أثر', 'مآل', 'خلاصة'],
    ['حكم', 'مسألة', 'قول', 'رأي', 'مذهب', 'فتوى'],
    ['منهج', 'طريقة', 'أسلوب', 'سبيل', 'مسلك'],
    ['شرط', 'ضابط', 'قيد', 'معيار', 'مقياس'],
    ['مصدر', 'مرجع', 'أصل', 'مأخذ', 'إسناد'],
    ['حاشية', 'هامش', 'تعليق', 'تذييل', 'توضيح'],
    ['تاريخ', 'سنة', 'قرن', 'عصر', 'حقبة', 'زمن'],
    ['علم', 'معرفة', 'فهم', 'إدراك', 'فقه', 'تحقيق'],
    ['مقارنة', 'مقابلة', 'موازنة', 'فرق', 'تمييز'],
    ['تلخيص', 'موجز', 'خلاصة', 'اختصار', 'زبدة'],
  ]);

  function coreApi() {
    return root.MaktabatunaAiCore || null;
  }

  function normalizeAr(text) {
    const c = coreApi();
    if (c && typeof c.normalizeArabicForMatch === 'function') {
      return c.normalizeArabicForMatch(text);
    }
    return String(text || '')
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function stripDefinite(word) {
    const w = String(word || '');
    if (w.length > 4 && w.startsWith('وال')) return w.slice(3);
    if (w.length > 4 && w.startsWith('بال')) return w.slice(3);
    if (w.length > 4 && w.startsWith('كال')) return w.slice(3);
    if (w.length > 4 && w.startsWith('فال')) return w.slice(3);
    if (w.length > 3 && w.startsWith('ال')) return w.slice(2);
    if (w.length > 4 && w.startsWith('لل')) return w.slice(2);
    return w;
  }

  function tokenizeArabic(text) {
    return normalizeAr(text)
      .split(/[^\p{L}\p{N}]+/u)
      .map((w) => w.trim())
      .filter((w) => w.length >= 2 && !AR_STOPWORDS.has(w) && !AR_STOPWORDS.has(stripDefinite(w)));
  }

  function splitSentences(text) {
    return String(text || '')
      .replace(/\r\n/g, '\n')
      .split(/(?<=[.؟!؛])\s+|\n{2,}|\n(?=[-•*٠-٩\d]+\s*[\.\-)])/u)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 12);
  }

  function splitParagraphs(text) {
    return String(text || '')
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}|\n(?=\s*[-•*])/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter((p) => p.length >= 20);
  }

  function cloneVal(v) {
    if (Array.isArray(v)) return v.map(cloneVal);
    if (v && typeof v === 'object') {
      const o = {};
      Object.keys(v).forEach((k) => { o[k] = cloneVal(v[k]); });
      return o;
    }
    return v;
  }

  /* ---------- Branch Settings Resolution & Sanitization ---------- */

  function sanitizeBranchSettings(branchId, raw) {
    const def = DEFAULT_BRANCH_SETTINGS[branchId];
    if (!def) return {};
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = cloneVal(def);
    Object.keys(def).forEach((k) => {
      if (src[k] === undefined) return;
      if (Array.isArray(def[k])) {
        out[k] = Array.isArray(src[k]) ? src[k].slice(0, 12).map(String) : out[k];
      } else if (typeof def[k] === 'boolean') {
        out[k] = Boolean(src[k]);
      } else if (typeof def[k] === 'number') {
        const n = Number(src[k]);
        if (Number.isFinite(n)) out[k] = n;
      } else {
        out[k] = String(src[k]).slice(0, 64);
      }
    });
    if (branchId === 'search') {
      out.maxResults = Math.max(5, Math.min(60, Number(out.maxResults) || 20));
    }
    if (branchId === 'qa') {
      out.evidenceCount = Math.max(1, Math.min(12, Number(out.evidenceCount) || 5));
    }
    if (branchId === 'learning') {
      out.questionCount = Math.max(1, Math.min(25, Number(out.questionCount) || 5));
    }
    if (branchId === 'audio') {
      out.summaryMinutes = Math.max(1, Math.min(20, Number(out.summaryMinutes) || 3));
      out.speed = Math.max(0.7, Math.min(1.8, Number(out.speed) || 1.0));
    }
    return out;
  }

  function resolveBranchSettings(settings, branchId, localOverrides) {
    const c = coreApi();
    const profile = c && typeof c.getActiveProfile === 'function'
      ? c.getActiveProfile(settings)
      : null;
    const baseInherited = {};
    if (profile && profile.sources) {
      if (branchId === 'qa') {
        if (profile.sources.citationStyle === 'footnotes' || profile.sources.citationStyle === 'cards' || profile.sources.citationStyle === 'inline_refs') {
          baseInherited.citationFormat = profile.sources.citationStyle;
        }
        if (profile.sources.conflictHandling) {
          baseInherited.conflictMode = profile.sources.conflictHandling;
        }
      }
      if (branchId === 'reader' && profile.sources.defaultScope) {
        baseInherited.questionScope = profile.sources.defaultScope === 'current_book' ? 'book' : 'page';
      }
    }
    const saved = (profile && profile.branchSettings && profile.branchSettings[branchId])
      || (settings && settings.branchSettings && settings.branchSettings[branchId])
      || {};
    const overrideRow = (settings && settings.branchOverrides && settings.branchOverrides[branchId]) || {};
    const merged = { ...baseInherited, ...saved, ...(overrideRow.branchSettings || {}), ...(localOverrides || {}) };
    return sanitizeBranchSettings(branchId, merged);
  }

  /* ---------- Core Extractive NLP Helpers (Real Local Analysis) ---------- */

  function computeTermFrequencies(text) {
    const tokens = tokenizeArabic(text);
    const freq = new Map();
    const originalForm = new Map();
    const rawWords = String(text || '').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
    for (const rw of rawWords) {
      const key = stripDefinite(normalizeAr(rw));
      if (key.length < 3 || AR_STOPWORDS.has(key) || AR_STOPWORDS.has(normalizeAr(rw))) continue;
      freq.set(key, (freq.get(key) || 0) + 1);
      if (!originalForm.has(key)) {
        originalForm.set(key, rw.replace(/^[وفبكل]?ال/, (m) => (m.length > 2 ? 'ال' : m)));
      }
    }
    const items = Array.from(freq.entries())
      .map(([stem, count]) => ({ stem, term: originalForm.get(stem) || stem, count }))
      .sort((a, b) => b.count - a.count || b.term.length - a.term.length);
    return { totalTokens: tokens.length, items };
  }

  function extractKeySentences(text, count) {
    const sentences = splitSentences(text);
    if (!sentences.length) return [];
    const { items } = computeTermFrequencies(text);
    const weightMap = new Map(items.slice(0, 40).map((it) => [it.stem, it.count]));
    const scored = sentences.map((s, idx) => {
      const toks = tokenizeArabic(s).map(stripDefinite);
      let score = 0;
      const seen = new Set();
      for (const t of toks) {
        if (!seen.has(t)) {
          seen.add(t);
          score += (weightMap.get(t) || 0);
        }
      }
      // Favor clarity (avoid tiny fragments and overly dense run-ons)
      if (s.length >= 45 && s.length <= 260) score *= 1.25;
      if (idx === 0) score *= 1.2;
      if (/(تعريف|الخلاصة|المقصود|يدل|النتيجة|أهم|الفرق|القاعدة|الأصل|السبب)/.test(s)) score *= 1.3;
      return { idx, text: s, score: Number((score / Math.sqrt(Math.max(4, toks.length))).toFixed(3)) };
    });
    const k = Math.max(1, Math.min(sentences.length, Number(count) || 5));
    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, k)
      .sort((a, b) => a.idx - b.idx);
  }

  function extractEntities(text) {
    const src = String(text || '');
    const sentences = splitParagraphs(src).flatMap(splitSentences);

    // Definitions
    const definitions = [];
    const defRe = /([^\n.،؛:]{2,42})\s*(?::|هو|هي|يُعرف بـ|يعرف ب|المراد به|معناه|المقصود به|اصطلاحاً|لغةً)\s+([^.\n؟!]{12,220})/gu;
    let m;
    while ((m = defRe.exec(src)) !== null && definitions.length < 18) {
      const term = m[1].trim().replace(/^[-•*\s]+/, '');
      const def = m[2].trim();
      if (term.length >= 2 && term.split(/\s+/).length <= 5 && def.length >= 12) {
        if (!definitions.some((d) => normalizeAr(d.term) === normalizeAr(term))) {
          definitions.push({ term, definition: def });
        }
      }
    }

    // Names / scholars / authorities
    const people = [];
    const seenPeople = new Set();
    const pplRe = /(?:الإمام|الشيخ|العلامة|ابن|أبو|أبي|الدكتور|الأستاذ|المؤلف|الحافظ|القاضي|الشاعر|الفيلسوف)\s+[\p{L}]{2,}(?:\s+[\p{L}]{2,}){0,2}/gu;
    while ((m = pplRe.exec(src)) !== null && people.length < 24) {
      const name = m[0].trim();
      const norm = normalizeAr(name);
      if (!seenPeople.has(norm)) {
        seenPeople.add(norm);
        people.push(name);
      }
    }

    // Dates / centuries / hijri & gregorian years
    const dates = [];
    const seenDates = new Set();
    const dateRe = /(?:\b[1-9]\d{1,3}\s*(?:هـ|هـ\.|ه|م|م\.|ق\.م)\b|القرن\s+[\p{L}\d]+(?:\s+الهجري|\s+الميلادي)?|سنة\s+[\d٠-٩]{2,4})/gu;
    while ((m = dateRe.exec(src)) !== null && dates.length < 24) {
      const d = m[0].trim();
      if (!seenDates.has(d)) {
        seenDates.add(d);
        dates.push(d);
      }
    }

    // Key quotes
    const quotes = [];
    const qRe = /[«"“]([^»"”\n]{20,280})[»"”]/gu;
    while ((m = qRe.exec(src)) !== null && quotes.length < 16) {
      const q = m[1].trim();
      if (!quotes.includes(q)) quotes.push(q);
    }

    // Notable topic phrases (bigrams)
    const terms = computeTermFrequencies(src).items.slice(0, 16);

    return {
      definitions,
      people,
      dates,
      quotes,
      terms,
      sentenceCount: sentences.length,
    };
  }

  /* ---------- Branch 3: Semantic & Knowledge Search (Real Local NLP) ---------- */

  function classifySearchIntent(query) {
    const q = normalizeAr(query);
    if (!q) return { intent: 'empty', labelAr: 'فارغ' };
    if (/^(ما هو|ما هي|تعريف|معني|مفهوم|المراد ب|حد )/.test(q) || q.includes('تعريف')) {
      return { intent: 'definition', labelAr: 'بحث عن تعريف أو مفهوم' };
    }
    if (/(الفرق بين|مقارنه|قارن|مقابل|تعارض|خلاف)/.test(q)) {
      return { intent: 'comparison', labelAr: 'بحث مقارن أو دراسة خلاف' };
    }
    if (/(دليل|حجه|برهان|شاهد|ايه|حديث|مصدر|استدلال)/.test(q)) {
      return { intent: 'evidence', labelAr: 'بحث عن شواهد وأدلة' };
    }
    if (/(متي|تاريخ|سنه|قرن|عصر|وفاه|مولد)/.test(q)) {
      return { intent: 'temporal', labelAr: 'بحث زمني أو تأريخي' };
    }
    if (/(من هو|من هي|ترجمه|ابن |ابو |الامام|الشيخ)/.test(q)) {
      return { intent: 'person', labelAr: 'بحث عن علم أو مؤلف' };
    }
    if (/(لماذا|سبب|عله|حكمه|كيف)/.test(q)) {
      return { intent: 'reasoning', labelAr: 'بحث تحليلي وتعليلي' };
    }
    return { intent: 'topic', labelAr: 'بحث موضوعي عام' };
  }

  function expandArabicQuery(query, level) {
    const raw = String(query || '').trim();
    if (!raw) return { original: '', terms: [], expanded: [], groups: [], ftsQuery: '' };
    const mode = level || 'light';
    const baseTokens = raw.split(/\s+/).filter(Boolean);
    const expanded = new Set(baseTokens);
    const groups = [];

    if (mode !== 'off') {
      for (const tok of baseTokens) {
        const norm = normalizeAr(tok);
        const stem = stripDefinite(norm);
        const syns = [];
        for (const cluster of SCHOLARLY_SYNONYMS) {
          const normCluster = cluster.map(normalizeAr);
          if (normCluster.includes(norm) || normCluster.includes(stem)) {
            const limit = mode === 'full' ? cluster.length : 3;
            for (const c of cluster) {
              if (normalizeAr(c) !== norm && syns.length < limit) {
                syns.push(c);
                expanded.add(c);
              }
            }
          }
        }
        // Lightweight morphological variants for Arabic prefix stripping
        if (stem !== norm && stem.length >= 3) {
          expanded.add(stem);
          if (mode === 'full' && !tok.startsWith('ال')) expanded.add(`ال${stem}`);
        } else if (mode === 'full' && norm.length >= 3 && !norm.startsWith('ال')) {
          expanded.add(`ال${norm}`);
        }
        if (syns.length) {
          groups.push({ base: tok, synonyms: syns });
        }
      }
    }

    const list = Array.from(expanded);
    const ftsQuery = list.length > 1 ? list.slice(0, 6).join(' | ') : raw;
    return {
      original: raw,
      terms: baseTokens,
      expanded: list,
      groups,
      ftsQuery,
    };
  }

  function textSimilarity(textA, textB) {
    const makeGrams = (txt) => {
      const toks = tokenizeArabic(txt).map(stripDefinite);
      const set = new Set(toks);
      for (let i = 0; i < toks.length - 1; i++) {
        set.add(`${toks[i]}_${toks[i + 1]}`);
      }
      return set;
    };
    const a = makeGrams(textA);
    const b = makeGrams(textB);
    if (!a.size || !b.size) return { score: 0, sharedTerms: [] };
    const shared = [];
    a.forEach((item) => { if (b.has(item)) shared.push(item); });
    const union = a.size + b.size - shared.length;
    const score = union > 0 ? Number((shared.length / union).toFixed(3)) : 0;
    return {
      score,
      sharedTerms: shared.filter((x) => !x.includes('_')).slice(0, 8),
    };
  }

  function findSimilarPassages(targetText, candidates, opts) {
    const o = opts || {};
    const limit = Math.max(1, Math.min(20, Number(o.limit) || 8));
    const minScore = Number.isFinite(o.minScore) ? o.minScore : 0.06;
    const hits = [];
    for (const c of (candidates || [])) {
      if (!c || !c.text) continue;
      if (o.excludeId && c.id === o.excludeId) continue;
      const sim = textSimilarity(targetText, c.text);
      if (sim.score >= minScore) {
        hits.push({
          ...c,
          similarity: sim.score,
          percent: Math.min(99, Math.round(sim.score * 100)),
          sharedTerms: sim.sharedTerms,
        });
      }
    }
    return hits.sort((a, b) => b.similarity - a.similarity).slice(0, limit);
  }

  function groupSearchResults(items) {
    const byBook = new Map();
    for (const it of (items || [])) {
      const key = it.bookKey || it.title || it.source || 'عام';
      if (!byBook.has(key)) {
        byBook.set(key, {
          bookKey: it.bookKey || '',
          title: it.title || key,
          author: it.author || '',
          count: 0,
          pages: [],
          topScore: 0,
          items: [],
        });
      }
      const g = byBook.get(key);
      g.count += 1;
      if (it.page && !g.pages.includes(it.page)) g.pages.push(it.page);
      if ((it.score || 0) > g.topScore) g.topScore = it.score || 0;
      g.items.push(it);
    }
    return Array.from(byBook.values()).sort((a, b) => b.count - a.count || b.topScore - a.topScore);
  }

  /* ---------- Branch 4: Conflict Detection & Evidence Analysis ---------- */

  function detectEvidenceConflicts(sources) {
    const list = Array.isArray(sources) ? sources : [];
    const posRe = /(يجوز|صحيح|راجح|ثابت|موافق|اتفق|أباح|واجب|مشروع|يُقبل)/;
    const negRe = /(لا يجوز|ضعيف|مرجوح|باطل|مخالف|اختلف|حرّم|منع|غير مشروع|مرفوض|يُرد)/;
    const positive = [];
    const negative = [];
    list.forEach((s, idx) => {
      const t = String(s.text || '');
      const tag = s.id || `S${idx + 1}`;
      if (negRe.test(t)) negative.push(tag);
      else if (posRe.test(t)) positive.push(tag);
    });
    const hasPotentialConflict = positive.length > 0 && negative.length > 0;
    return {
      hasPotentialConflict,
      positiveSources: positive,
      negativeSources: negative,
      noteAr: hasPotentialConflict
        ? `رُصدت صياغات متباينة أو متعارضة محتملة بين (${positive.join('، ')}) و(${negative.join('، ')}). راجع السياق الأصلي قبل الترجيح.`
        : 'لم يُرصد تعارض لفظي صريح بين الشواهد المتاحة.',
    };
  }

  /* ---------- Branch 5: Footnotes & Knowledge Linking ---------- */

  function linkBodyAndFootnotes(bodyText, footnotes) {
    const bodyParas = splitParagraphs(bodyText);
    const fnList = Array.isArray(footnotes) ? footnotes : [];
    const links = [];
    for (const fn of fnList) {
      const fnLabel = String(fn.label || fn.num || '').trim();
      const fnText = String(fn.text || '').trim();
      if (!fnText) continue;
      let bestIdx = -1;
      let bestScore = -1;
      bodyParas.forEach((p, idx) => {
        const markerHit = fnLabel && (p.includes(`(${fnLabel})`) || p.includes(`[${fnLabel}]`) || p.includes(`«${fnLabel}»`));
        const sim = textSimilarity(p, fnText).score;
        const score = sim + (markerHit ? 0.6 : 0);
        if (score > bestScore) { bestScore = score; bestIdx = idx; }
      });
      links.push({
        label: fnLabel || String(links.length + 1),
        footnoteText: fnText.slice(0, 260),
        paragraphIndex: bestIdx,
        paragraphPreview: bestIdx >= 0 ? bodyParas[bestIdx].slice(0, 180) : '',
        confidence: bestScore >= 0.55 ? 'high' : (bestScore >= 0.1 ? 'medium' : 'low'),
      });
    }
    return links;
  }

  function suggestNoteLinksAndTags(noteText, existingNotes, existingBooks) {
    const ents = extractEntities(noteText);
    const suggestedTags = ents.terms.slice(0, 6).map((t) => t.term.replace(/\s+/g, '_'));
    const suggestedLinks = [];
    const normNote = normalizeAr(noteText);

    for (const n of (existingNotes || [])) {
      const title = String(n.title || '').trim();
      if (!title) continue;
      const sim = textSimilarity(noteText, `${title} ${n.content || ''}`);
      if (sim.score >= 0.08 || (title.length >= 4 && normNote.includes(normalizeAr(title)))) {
        suggestedLinks.push({ kind: 'note', target: title, id: n.id, score: sim.score, wikilink: `[[${title}]]` });
      }
    }
    for (const b of (existingBooks || [])) {
      const title = String(b.title || '').trim();
      if (!title) continue;
      if (title.length >= 4 && normNote.includes(normalizeAr(title))) {
        suggestedLinks.push({ kind: 'book', target: title, bookKey: b.key || b.bookKey, score: 0.5, wikilink: `[[${title}]]` });
      }
    }
    return {
      tags: suggestedTags,
      links: suggestedLinks.sort((a, b) => b.score - a.score).slice(0, 10),
    };
  }

  /* ---------- Branch 7: Learning, Flashcards, Quizzes & SM-2 Scheduler ---------- */

  /**
   * Standard SM-2 spaced repetition algorithm.
   * quality: 0 (blackout) .. 5 (perfect recall)
   */
  function computeNextReview(card, quality, nowMs) {
    const now = Number(nowMs) || Date.now();
    const q = Math.max(0, Math.min(5, Math.round(Number(quality) || 0)));
    let reps = Math.max(0, Number(card?.reps) || 0);
    let intervalDays = Math.max(0, Number(card?.intervalDays) || 0);
    let ease = Number.isFinite(Number(card?.ease)) ? Number(card.ease) : 2.5;

    if (q < 3) {
      reps = 0;
      intervalDays = 1;
    } else {
      if (reps === 0) intervalDays = 1;
      else if (reps === 1) intervalDays = 6;
      else intervalDays = Math.max(1, Math.round(intervalDays * ease));
      reps += 1;
    }
    ease = Number(Math.max(1.3, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(2));
    const dueAtMs = now + intervalDays * 24 * 60 * 60 * 1000;
    const mastery = Math.min(100, Math.round((reps / 5) * 100));
    return {
      scheduler: 'sm2',
      reps,
      intervalDays,
      ease,
      lastQuality: q,
      lastReviewedMs: now,
      dueAtMs,
      mastery,
    };
  }

  /**
   * FSRS-inspired memory stability/difficulty scheduler (local-only, zero external deps).
   * Losslessly migrates existing SM-2 cards using intervalDays & ease when stability is absent.
   * rating/quality: 0..2 = Again (1), 3 = Hard (2), 4 = Good (3), 5 = Easy (4).
   */
  function computeNextReviewFsrs(card, quality, nowMs) {
    const now = Number(nowMs) || Date.now();
    const q = Math.max(0, Math.min(5, Math.round(Number(quality) || 0)));
    const rating = q < 3 ? 1 : (q === 3 ? 2 : (q === 4 ? 3 : 4));
    const prevReps = Math.max(0, Number(card?.reps) || 0);
    const prevInterval = Math.max(0, Number(card?.intervalDays) || 0);
    const prevEase = Number.isFinite(Number(card?.ease)) ? Number(card.ease) : 2.5;
    let lapses = Math.max(0, Number(card?.lapses) || 0);

    // Lossless migration from SM-2 state
    let stability = Number.isFinite(Number(card?.stability)) && Number(card.stability) > 0
      ? Number(card.stability)
      : (prevInterval > 0 ? prevInterval : (prevReps > 0 ? Math.max(1, prevReps * 1.8) : 0));
    let difficulty = Number.isFinite(Number(card?.difficultyScore)) && Number(card.difficultyScore) >= 1
      ? Number(card.difficultyScore)
      : Math.max(1, Math.min(10, 7.2 - (prevEase - 1.3) * 2.2));

    let reps = prevReps;
    const elapsedDays = Number(card?.lastReviewedMs) > 0
      ? Math.max(0.1, (now - Number(card.lastReviewedMs)) / (24 * 60 * 60 * 1000))
      : Math.max(1, prevInterval);

    if (prevReps === 0 && stability <= 0) {
      const initS = [0.5, 1.0, 2.4, 4.5][rating - 1];
      stability = initS;
      difficulty = Math.max(1, Math.min(10, [7.8, 6.4, 5.0, 3.6][rating - 1]));
      reps = rating === 1 ? 0 : 1;
      if (rating === 1) lapses += 1;
    } else {
      const retrievability = Math.pow(1 + elapsedDays / (9 * Math.max(0.5, stability)), -1);
      difficulty = Math.max(1, Math.min(10, difficulty + (rating === 1 ? 0.9 : rating === 2 ? 0.35 : rating === 3 ? -0.1 : -0.55)));
      if (rating === 1) {
        stability = Math.max(0.5, stability * 0.32);
        reps = 0;
        lapses += 1;
      } else {
        const hardPenalty = rating === 2 ? 0.8 : 1.0;
        const easyBonus = rating === 4 ? 1.35 : 1.0;
        const growth = 1 + Math.exp(0.95) * (11 - difficulty) * Math.pow(stability, -0.18) * (Math.exp(0.85 * (1 - retrievability)) - 1) * hardPenalty * easyBonus;
        stability = Math.max(1, Math.min(3650, stability * Math.max(1.15, growth)));
        reps += 1;
      }
    }

    const intervalDays = rating === 1 ? 1 : Math.max(1, Math.round(stability));
    const dueAtMs = now + intervalDays * 24 * 60 * 60 * 1000;
    const mastery = Math.min(100, Math.round(Math.min(1, Math.log10(stability + 1) / Math.log10(45)) * 100));
    return {
      scheduler: 'fsrs',
      reps,
      lapses,
      intervalDays,
      stability: Number(stability.toFixed(2)),
      difficultyScore: Number(difficulty.toFixed(2)),
      ease: Number(Math.max(1.3, Math.min(3.2, 3.1 - (difficulty - 1) * 0.2)).toFixed(2)),
      lastQuality: q,
      lastReviewedMs: now,
      dueAtMs,
      mastery,
    };
  }

  function computeNextReviewByStyle(card, quality, reviewStyle, nowMs) {
    if (reviewStyle === 'fsrs') return computeNextReviewFsrs(card, quality, nowMs);
    return computeNextReview(card, quality, nowMs);
  }

  function generateFlashcardsDeterministic(text, meta) {
    const m = meta || {};
    const ents = extractEntities(text);
    const keySents = extractKeySentences(text, 6);
    const cards = [];

    for (const def of ents.definitions.slice(0, 6)) {
      cards.push({
        front: `ما تعريف أو المقصود بـ «${def.term}»؟`,
        back: def.definition,
        difficulty: def.definition.length > 100 ? 'hard' : 'medium',
        kind: 'definition',
        bookKey: m.bookKey || '',
        bookTitle: m.title || '',
        page: m.page || 1,
        sourceQuote: `${def.term}: ${def.definition}`.slice(0, 220),
      });
    }
    for (const ks of keySents) {
      if (cards.length >= 10) break;
      const words = ks.text.split(/\s+/);
      if (words.length < 7) continue;
      const target = ents.terms.find((t) => normalizeAr(ks.text).includes(t.stem));
      if (target) {
        const prompt = ks.text.replace(new RegExp(target.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '______');
        cards.push({
          front: `أكمل الفكرة التالية: ${prompt}`,
          back: `${target.term}\n(${ks.text})`,
          difficulty: 'easy',
          kind: 'cloze',
          bookKey: m.bookKey || '',
          bookTitle: m.title || '',
          page: m.page || 1,
          sourceQuote: ks.text.slice(0, 220),
        });
      }
    }
    if (!cards.length && keySents.length) {
      cards.push({
        front: `ما الفكرة المحورية في ${m.title ? `«${m.title}»` : 'هذا النص'}${m.page ? ` (ص ${m.page})` : ''}؟`,
        back: keySents[0].text,
        difficulty: 'medium',
        kind: 'summary',
        bookKey: m.bookKey || '',
        bookTitle: m.title || '',
        page: m.page || 1,
        sourceQuote: keySents[0].text.slice(0, 220),
      });
    }
    return cards.map((c, idx) => ({
      ...c,
      id: `draft_card_${Date.now().toString(36)}_${idx}`,
      reps: 0,
      intervalDays: 0,
      ease: 2.5,
      dueAtMs: Date.now(),
      mastery: 0,
    }));
  }

  function generateQuizDeterministic(text, opts, meta) {
    const o = opts || {};
    const m = meta || {};
    const targetCount = Math.max(1, Math.min(20, Number(o.questionCount) || 5));
    const types = Array.isArray(o.questionTypes) && o.questionTypes.length ? o.questionTypes : ['mcq', 'tf', 'essay'];
    const diff = o.difficulty || 'mixed';
    const ents = extractEntities(text);
    const keySents = extractKeySentences(text, Math.max(8, targetCount + 2));
    const termPool = ents.terms.map((t) => t.term);
    const questions = [];

    const pickDiff = (i) => (diff === 'mixed' ? ['easy', 'medium', 'hard'][i % 3] : diff);

    // 1. Definitions -> MCQ
    if (types.includes('mcq')) {
      for (const def of ents.definitions) {
        if (questions.length >= targetCount) break;
        const distractors = termPool.filter((t) => normalizeAr(t) !== normalizeAr(def.term)).slice(0, 3);
        while (distractors.length < 3) {
          distractors.push(`مصطلح آخر ${distractors.length + 1}`);
        }
        const options = [def.term, ...distractors];
        const answerIdx = questions.length % options.length;
        // Deterministic rotation so correct answer isn't always first
        const rotated = options.map((_, i) => options[(i - answerIdx + options.length) % options.length]);
        questions.push({
          id: `q_mcq_${questions.length + 1}`,
          type: 'mcq',
          difficulty: pickDiff(questions.length),
          prompt: `أيّ مصطلح يطابق العبارة التالية: «${def.definition}»؟`,
          options: rotated,
          correctIndex: answerIdx,
          correctAnswer: def.term,
          explanation: `ورد في النص: «${def.term}: ${def.definition}».`,
          bookKey: m.bookKey || '',
          bookTitle: m.title || '',
          page: m.page || 1,
        });
      }
    }

    // 2. Key sentences -> True / False
    if (types.includes('tf')) {
      for (let i = 0; i < keySents.length && questions.length < targetCount; i++) {
        const s = keySents[i].text;
        if (s.length < 25) continue;
        const makeFalse = i % 2 === 1 && termPool.length >= 2;
        let statement = s;
        if (makeFalse) {
          const hit = ents.terms.find((t) => normalizeAr(s).includes(t.stem));
          const other = ents.terms.find((t) => hit && t.stem !== hit.stem);
          if (hit && other) {
            statement = s.replace(hit.term, other.term);
          }
        }
        const isTrue = statement === s;
        questions.push({
          id: `q_tf_${questions.length + 1}`,
          type: 'tf',
          difficulty: pickDiff(questions.length),
          prompt: `صحيح أم خطأ بحسب النص: «${statement}»`,
          options: ['صحيح', 'خطأ'],
          correctIndex: isTrue ? 0 : 1,
          correctAnswer: isTrue ? 'صحيح' : 'خطأ',
          explanation: isTrue
            ? 'العبارة موافقة لما ورد في النص الأصلي.'
            : `العبارة محوّرة للمراجعة؛ الأصل في النص: «${s}».`,
          bookKey: m.bookKey || '',
          bookTitle: m.title || '',
          page: m.page || 1,
        });
      }
    }

    // 3. Key ideas -> Essay / Open Question
    if (types.includes('essay')) {
      for (let i = 0; i < keySents.length && questions.length < targetCount; i++) {
        const s = keySents[i].text;
        questions.push({
          id: `q_es_${questions.length + 1}`,
          type: 'essay',
          difficulty: 'hard',
          prompt: i === 0
            ? `اشرح بأسلوبك الفكرة المحورية في هذا الجزء واستشهد بعبارة دالّة من النص.`
            : `ما العلاقة أو الاستدلال المقصود في قول النص: «${s.slice(0, 120)}${s.length > 120 ? '…' : ''}»؟`,
          rubric: s,
          correctAnswer: s,
          explanation: `نقطة إرشادية من النص: «${s}».`,
          bookKey: m.bookKey || '',
          bookTitle: m.title || '',
          page: m.page || 1,
        });
      }
    }

    return {
      id: `quiz_${Date.now().toString(36)}`,
      title: m.title ? `اختبار: ${m.title}${m.page ? ` (ص ${m.page})` : ''}` : 'اختبار مراجعة محلي',
      bookKey: m.bookKey || '',
      bookTitle: m.title || '',
      page: m.page || 1,
      difficulty: diff,
      mode: 'local_deterministic',
      questions: questions.slice(0, targetCount),
      createdAtMs: Date.now(),
    };
  }

  function buildStudyPlan(cards, dailyGoal) {
    const all = Array.isArray(cards) ? cards : [];
    const now = Date.now();
    const dueNow = all.filter((c) => (Number(c.dueAtMs) || 0) <= now);
    const goal = Math.max(1, Math.min(50, Number(dailyGoal) || 10));
    const days = [];
    const totalDays = Math.max(1, Math.min(14, Math.ceil(Math.max(1, all.length) / goal)));
    for (let d = 0; d < totalDays; d++) {
      const start = d * goal;
      const slice = all.slice(start, start + goal);
      if (!slice.length && d > 0) break;
      days.push({
        day: d + 1,
        label: d === 0 ? 'اليوم' : `اليوم ${d + 1}`,
        cardCount: slice.length,
        cardIds: slice.map((c) => c.id),
      });
    }
    return {
      totalCards: all.length,
      dueNowCount: dueNow.length,
      dailyGoal: goal,
      days,
      estimatedMinutesPerDay: Math.max(2, Math.round(goal * 0.7)),
    };
  }

  /* ---------- Branch 8: Audio Script Optimizer (Feeds Existing MaktabatunaTTS) ---------- */

  function prepareAudioScript(text, opts, meta) {
    const o = opts || {};
    const m = meta || {};
    const minutes = Math.max(1, Math.min(20, Number(o.summaryMinutes) || 3));
    const targetWords = Math.round(minutes * 135);
    const style = o.scriptStyle || 'narration';

    // Strip markdown noise, URLs, bracketed citation tokens that sound unnatural in TTS
    const cleaned = String(text || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\[S\d+\]/g, '')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/[#*_`>|]/g, ' ')
      .replace(/\((\d+)\)/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    const sents = splitSentences(cleaned);
    const selected = [];
    let words = 0;
    const picked = sents.length > 6 ? extractKeySentences(cleaned, Math.max(4, Math.round(targetWords / 18))).map((x) => x.text) : sents;

    for (const s of picked) {
      const wc = s.split(/\s+/).length;
      if (words + wc > targetWords && selected.length >= 2) break;
      selected.push(s);
      words += wc;
    }

    const intro = m.title
      ? `ملخص مسموع من ${m.title}${m.page ? `، الصفحة ${m.page}` : ''}.`
      : 'ملخص مسموع مُعدّ محلياً.';
    let body = '';
    if (style === 'lesson') {
      body = selected.map((s, i) => `النقطة ${i + 1}: ${s}`).join('\n');
    } else if (style === 'qa_recap') {
      body = selected.map((s, i) => `فكرة ${i + 1} للمراجعة: ${s}`).join('\n');
    } else {
      body = selected.join(' ');
    }
    const script = [intro, body, 'انتهى الملخص المسموع.'].filter(Boolean).join('\n\n');
    const finalWords = script.split(/\s+/).filter(Boolean).length;
    return {
      script,
      wordCount: finalWords,
      estimatedMinutes: Number(Math.max(0.5, finalWords / 135).toFixed(1)),
      sentenceCount: selected.length,
      style,
    };
  }

  /* ---------- Branch 2 & 6: Book Comprehension & Thematic Index ---------- */

  function analyzeBookOrDocument(text, meta, branchOpts) {
    const m = meta || {};
    const b = branchOpts || {};
    const depth = b.analysisDepth || 'standard';
    const summaryCount = depth === 'overview' ? 3 : (depth === 'deep' ? 9 : 5);
    const tf = computeTermFrequencies(text);
    const ents = extractEntities(text);
    const keySents = extractKeySentences(text, summaryCount);
    const paras = splitParagraphs(text);

    // Headings / thematic outline
    const headings = String(text || '').split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => (/^#{1,4}\s+/.test(l) || /^(الباب|الفصل|المبحث|المطلب|المسألة|الدرس|أولاً|ثانياً|ثالثاً)\b/.test(l)) && l.length <= 100)
      .slice(0, 30)
      .map((l) => l.replace(/^#{1,4}\s+/, ''));

    // Thematic clusters from top terms + sentences
    const themes = ents.terms.slice(0, depth === 'deep' ? 10 : 6).map((t) => {
      const matchSent = keySents.find((s) => normalizeAr(s.text).includes(t.stem));
      return {
        topic: t.term,
        mentions: t.count,
        sample: matchSent ? matchSent.text : '',
      };
    });

    // Suggested comprehension questions
    const questions = [];
    if (ents.definitions[0]) {
      questions.push(`كيف يعرّف النص مصطلح «${ents.definitions[0].term}»؟`);
    }
    if (themes[0]) {
      questions.push(`ما المحور الجامع الذي يدور حوله موضوع «${themes[0].topic}»؟`);
    }
    if (themes[1] && themes[0]) {
      questions.push(`ما العلاقة بين «${themes[0].topic}» و«${themes[1].topic}» في هذا المحتوى؟`);
    }
    if (ents.people[0]) {
      questions.push(`ما الرأي أو الموضع المرتبط بـ «${ents.people[0]}»؟`);
    }
    questions.push('ما أبرز نتيجة عملية أو علمية يخرج بها القارئ من هذا النص؟');

    const readingMinutes = Math.max(1, Math.round(tf.totalTokens / 190));

    return {
      title: m.title || 'مستند محلي',
      stats: {
        words: tf.totalTokens,
        paragraphs: paras.length,
        sentences: ents.sentenceCount,
        readingMinutes,
      },
      headings,
      summarySentences: keySents.map((s) => s.text),
      themes,
      definitions: ents.definitions,
      people: ents.people,
      dates: ents.dates,
      quotes: ents.quotes,
      topTerms: ents.terms,
      comprehensionQuestions: questions.slice(0, 6),
    };
  }

  function buildThematicIndex(text, meta) {
    const ents = extractEntities(text);
    const paras = splitParagraphs(text);
    const entries = ents.terms.slice(0, 20).map((t) => {
      const locs = [];
      paras.forEach((p, idx) => {
        if (normalizeAr(p).includes(t.stem) && locs.length < 6) {
          locs.push(idx + 1);
        }
      });
      return {
        term: t.term,
        count: t.count,
        paragraphs: locs,
      };
    });
    return {
      title: meta?.title || 'فهرس موضوعي محلي',
      totalEntries: entries.length,
      entries,
    };
  }

  /* ---------- Hybrid RAG Utilities (Chunking, RRF Fusion, Reranking, Optional Local Embeddings) ---------- */

  function chunkTextForRag(text, opts) {
    const o = opts || {};
    const maxChars = Math.max(240, Math.min(2400, Number(o.chunkSizeChars) || 700));
    const overlapChars = Math.max(0, Math.min(Math.floor(maxChars * 0.35), Number(o.overlapChars) || 120));
    const raw = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!raw) return [];
    const paras = raw.split(/\n{2,}/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const chunks = [];
    let buf = '';
    let idx = 0;
    for (const p of paras) {
      if (buf && (buf.length + p.length + 1) > maxChars) {
        chunks.push({ id: `c_${idx++}`, text: buf, charLen: buf.length, page: o.page || 1 });
        const tail = overlapChars > 0 ? buf.slice(-overlapChars) : '';
        buf = tail ? `${tail} ${p}` : p;
      } else {
        buf = buf ? `${buf}\n${p}` : p;
      }
      while (buf.length > maxChars * 1.4) {
        chunks.push({ id: `c_${idx++}`, text: buf.slice(0, maxChars), charLen: maxChars, page: o.page || 1 });
        buf = buf.slice(Math.max(1, maxChars - overlapChars));
      }
    }
    if (buf.trim()) {
      chunks.push({ id: `c_${idx++}`, text: buf.trim(), charLen: buf.trim().length, page: o.page || 1 });
    }
    return chunks;
  }

  function cosineSimilarity(vecA, vecB) {
    if (!Array.isArray(vecA) || !Array.isArray(vecB) || !vecA.length || vecA.length !== vecB.length) return 0;
    let dot = 0;
    let magA = 0;
    let magB = 0;
    for (let i = 0; i < vecA.length; i++) {
      const a = Number(vecA[i]) || 0;
      const b = Number(vecB[i]) || 0;
      dot += a * b;
      magA += a * a;
      magB += b * b;
    }
    if (magA <= 0 || magB <= 0) return 0;
    return dot / (Math.sqrt(magA) * Math.sqrt(magB));
  }

  function reciprocalRankFusion(rankedLists, k) {
    const rrfK = Math.max(1, Number(k) || 60);
    const map = new Map();
    const lists = Array.isArray(rankedLists) ? rankedLists : [];
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      list.forEach((item, rank) => {
        if (!item) return;
        const key = item.dedupeKey || `${item.kind || 'p'}|${item.bookKey || ''}|${item.page || 0}|${String(item.text || item.snippet || '').slice(0, 60)}`;
        const contrib = 1 / (rrfK + rank + 1);
        const existing = map.get(key);
        if (existing) {
          existing.rrfScore += contrib;
          existing.matchSources += 1;
          if ((item.snippet || item.text || '').length > (existing.snippet || existing.text || '').length) {
            existing.snippet = item.snippet || existing.text || existing.snippet;
          }
        } else {
          map.set(key, { ...item, rrfScore: contrib, matchSources: 1 });
        }
      });
    }
    return Array.from(map.values())
      .map((it) => ({ ...it, rrfScore: Number(it.rrfScore.toFixed(5)) }))
      .sort((a, b) => b.rrfScore - a.rrfScore || b.matchSources - a.matchSources);
  }

  function rerankPassages(query, passages, opts) {
    const o = opts || {};
    const qNorm = normalizeAr(query);
    const qToks = tokenizeArabic(query).map(stripDefinite);
    const expanded = o.expansionLevel && o.expansionLevel !== 'off'
      ? expandArabicQuery(query, o.expansionLevel).expanded.map((w) => stripDefinite(normalizeAr(w)))
      : qToks;
    const expSet = new Set(expanded);
    const qEmb = Array.isArray(o.queryEmbedding) ? o.queryEmbedding : null;

    const scored = (Array.isArray(passages) ? passages : []).map((p, idx) => {
      const txt = String(p.text || p.snippet || '');
      const tNorm = normalizeAr(txt);
      const tToks = tokenizeArabic(txt).map(stripDefinite);
      const tSet = new Set(tToks);
      let exactHits = 0;
      for (const tok of qToks) if (tSet.has(tok) || tNorm.includes(tok)) exactHits++;
      let expHits = 0;
      for (const tok of expSet) if (tSet.has(tok)) expHits++;
      const phraseBoost = (qNorm.length >= 6 && tNorm.includes(qNorm)) ? 0.6 : 0;
      const bm25Lite = qToks.length ? (exactHits / qToks.length) : 0;
      const expScore = expSet.size ? (expHits / expSet.size) * 0.35 : 0;
      const baseScore = Number(p.rrfScore || 0) * 18 + (Number(p.score) || 0) * 0.08;
      const verifiedBoost = p.snippetVerified ? 0.15 : 0;
      const embScore = (qEmb && Array.isArray(p.embedding)) ? Math.max(0, cosineSimilarity(qEmb, p.embedding)) * 0.85 : 0;
      const total = bm25Lite + expScore + phraseBoost + baseScore + verifiedBoost + embScore;
      return { ...p, rerankScore: Number(total.toFixed(4)), exactHits, _idx: idx };
    });
    return scored.sort((a, b) => b.rerankScore - a.rerankScore || a._idx - b._idx)
      .map(({ _idx, ...rest }) => rest);
  }

  /* ---------- Branch 2: Whole-Book Map-Reduce Comprehension ---------- */

  function analyzeWholeBook(pages, meta, branchOpts, opts) {
    const list = Array.isArray(pages) ? pages.filter((p) => p && String(p.text || '').trim()) : [];
    const m = meta || {};
    const b = branchOpts || {};
    const o = opts || {};
    const totalBookPages = Math.max(list.length, Number(m.totalPages) || list.length);
    const depth = b.analysisDepth || 'standard';
    const chunkSize = Math.max(1, Math.min(20, Number(o.pagesPerChunk) || (depth === 'deep' ? 4 : 6)));
    const chunks = [];
    for (let i = 0; i < list.length; i += chunkSize) {
      chunks.push(list.slice(i, i + chunkSize));
    }

    const chunkSummaries = [];
    const allTerms = new Map();
    const allDefs = [];
    const allPeople = new Set();
    const allDates = new Set();
    const allHeadings = [];
    let totalWords = 0;

    chunks.forEach((ch, cIdx) => {
      const startP = ch[0].page;
      const endP = ch[ch.length - 1].page;
      const section = ch.find((p) => p.section)?.section || '';
      const combined = ch.map((p) => String(p.text || '')).join('\n\n');
      const local = analyzeBookOrDocument(combined, { title: section || `مقطع ${cIdx + 1}` }, { analysisDepth: 'overview' });
      totalWords += local.stats.words;
      local.headings.forEach((h) => { if (allHeadings.length < 30 && !allHeadings.includes(h)) allHeadings.push(h); });
      local.topTerms.forEach((t) => {
        const prev = allTerms.get(t.stem);
        if (prev) prev.count += t.count;
        else allTerms.set(t.stem, { ...t });
      });
      local.definitions.forEach((d) => {
        if (allDefs.length < 25 && !allDefs.some((x) => normalizeAr(x.term) === normalizeAr(d.term))) {
          allDefs.push({ ...d, page: startP });
        }
      });
      local.people.forEach((pName) => { if (allPeople.size < 30) allPeople.add(pName); });
      local.dates.forEach((dt) => { if (allDates.size < 30) allDates.add(dt); });
      chunkSummaries.push({
        chunkIndex: cIdx + 1,
        startPage: startP,
        endPage: endP,
        section: section || local.headings[0] || `نطاق ص ${startP}–${endP}`,
        summary: local.summarySentences.slice(0, depth === 'deep' ? 3 : 2),
        topTerms: local.topTerms.slice(0, 5).map((t) => t.term),
      });
      if (typeof o.onProgress === 'function') {
        o.onProgress(cIdx + 1, chunks.length);
      }
    });

    const topTerms = Array.from(allTerms.values()).sort((a, b) => b.count - a.count).slice(0, depth === 'deep' ? 16 : 10);
    const themes = topTerms.slice(0, depth === 'deep' ? 10 : 6).map((t) => {
      const hitChunk = chunkSummaries.find((cs) => cs.topTerms.some((tt) => normalizeAr(tt) === t.stem) || cs.summary.some((s) => normalizeAr(s).includes(t.stem)));
      return {
        topic: t.term,
        mentions: t.count,
        sample: hitChunk ? (hitChunk.summary[0] || '') : '',
        pageRange: hitChunk ? `${hitChunk.startPage}–${hitChunk.endPage}` : '',
      };
    });

    const reducedSummary = chunkSummaries
      .map((cs) => cs.summary[0])
      .filter(Boolean)
      .slice(0, depth === 'overview' ? 4 : (depth === 'deep' ? 12 : 7));

    const coveragePct = totalBookPages > 0 ? Math.min(100, Math.round((list.length / totalBookPages) * 100)) : 0;
    return {
      title: m.title || 'كتاب محلي',
      bookKey: m.bookKey || '',
      coverage: {
        processedPages: list.length,
        totalPages: totalBookPages,
        chunksCount: chunks.length,
        coveragePct,
        isComplete: list.length >= totalBookPages && totalBookPages > 0,
      },
      stats: {
        words: totalWords,
        pagesAnalyzed: list.length,
        readingMinutes: Math.max(1, Math.round(totalWords / 190)),
      },
      headings: allHeadings,
      chunkSummaries,
      summarySentences: reducedSummary,
      themes,
      topTerms,
      definitions: allDefs,
      people: Array.from(allPeople),
      dates: Array.from(allDates),
      topicGrouping: b.topicGrouping || 'themes',
      summaryFormat: b.summaryFormat || 'structured',
      extractKinds: Array.isArray(b.extractKinds) ? b.extractKinds : ['terms', 'people', 'dates', 'definitions'],
    };
  }

  function formatWholeBookReport(report, branchOpts) {
    const r = report || {};
    const b = branchOpts || {};
    const extractKinds = Array.isArray(b.extractKinds) && b.extractKinds.length ? b.extractKinds : ['terms', 'people', 'dates', 'definitions'];
    const grouping = b.topicGrouping || r.topicGrouping || 'themes';
    const summaryFmt = b.summaryFormat || r.summaryFormat || 'structured';
    const cov = r.coverage || { processedPages: 0, totalPages: 0, coveragePct: 0, isComplete: false };

    const lines = [
      `**تحليل الكتاب الشامل — ${r.title || 'كتاب محلي'}**`,
      `- التغطية الفعلية: ${cov.processedPages} من ${cov.totalPages} صفحة (${cov.coveragePct}%)${cov.isComplete ? ' — تغطية كاملة' : ' — عيّنة موزعة على امتداد الكتاب'} · الكلمات المحلّلة: ${r.stats?.words || 0} · زمن القراءة: ${r.stats?.readingMinutes || 1} د`,
      '',
    ];

    lines.push('### الخلاصة التركيبية');
    if (summaryFmt === 'narrative') {
      lines.push((r.summarySentences || []).join(' ') || 'لا يتوفر نص كافٍ.');
    } else if (summaryFmt === 'outline') {
      (r.chunkSummaries || []).forEach((cs) => {
        lines.push(`- **${cs.section} (ص ${cs.startPage}–${cs.endPage}):** ${(cs.summary || [])[0] || '—'}`);
      });
    } else {
      (r.summarySentences || []).forEach((s, i) => lines.push(`${i + 1}. ${s}`));
    }

    lines.push('');
    if (grouping === 'chapters' && (r.chunkSummaries || []).length) {
      lines.push('### التوزيع حسب الفصول والمقاطع');
      r.chunkSummaries.forEach((cs) => {
        lines.push(`- **${cs.section}** (ص ${cs.startPage}–${cs.endPage}): ${cs.topTerms.join('، ')}`);
      });
    } else if (grouping === 'chronological' && (r.dates || []).length) {
      lines.push('### التسلسل الزمني والتواريخ المرصودة');
      r.dates.slice(0, 15).forEach((d) => lines.push(`- ${d}`));
    } else if ((r.themes || []).length) {
      lines.push('### المحاور والموضوعات الأساسية');
      r.themes.forEach((th) => {
        lines.push(`- **${th.topic}** (${th.mentions} موضعاً${th.pageRange ? ` · ص ${th.pageRange}` : ''})${th.sample ? ` — «${th.sample.slice(0, 100)}…»` : ''}`);
      });
    }

    if (extractKinds.includes('definitions') && (r.definitions || []).length) {
      lines.push('', '### أبرز التعريفات');
      r.definitions.slice(0, 10).forEach((d) => lines.push(`- **${d.term}** (ص ${d.page || 1}): ${d.definition}`));
    }
    if (extractKinds.includes('terms') && (r.topTerms || []).length) {
      lines.push('', `### المصطلحات المفتاحية\n${r.topTerms.slice(0, 12).map((t) => `${t.term} (${t.count})`).join(' · ')}`);
    }
    if (extractKinds.includes('people') && (r.people || []).length) {
      lines.push('', `### الأعلام المذكورون\n${r.people.slice(0, 15).join(' · ')}`);
    }
    if (extractKinds.includes('dates') && grouping !== 'chronological' && (r.dates || []).length) {
      lines.push('', `### التواريخ والحقب\n${r.dates.slice(0, 15).join(' · ')}`);
    }
    return lines.join('\n');
  }

  /* ---------- Unified Deterministic Output Formatter (Transparent Non-LLM) ---------- */

  function formatDeterministicResult(taskId, payload, branchOpts) {
    const p = payload || {};
    const text = String(p.text || '').trim();
    const meta = p.meta || {};
    const query = String(p.query || '').trim();
    const analysis = analyzeBookOrDocument(text, meta, branchOpts);

    switch (taskId) {
      case 'reader_summarize_page':
      case 'ai-doc-summarize': {
        const len = branchOpts?.summaryLength === 'brief' ? 3 : (branchOpts?.summaryLength === 'detailed' ? 8 : 5);
        const sents = extractKeySentences(text, len).map((s) => s.text);
        const outFmt = branchOpts?.outputFormat || 'points';
        const lines = [
          `**ملخص استخلاصي محلي${meta.title ? ` — ${meta.title}` : ''}${meta.page ? ` (ص ${meta.page})` : ''}**`,
          '',
        ];
        if (!sents.length) {
          lines.push('لا يتوفر نص كافٍ للاستخلاص.');
        } else if (outFmt === 'paragraphs') {
          lines.push(sents.join(' '));
        } else if (outFmt === 'table') {
          lines.push('| # | الفكرة الرئيسية |', '|---|---|');
          sents.forEach((s, i) => lines.push(`| ${i + 1} | ${s.replace(/\|/g, ' ')} |`));
        } else {
          sents.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
        }
        if (analysis.topTerms.length) {
          lines.push('', `**أبرز الكلمات المفتاحية:** ${analysis.topTerms.slice(0, 8).map((t) => t.term).join(' · ')}`);
        }
        return { text: lines.join('\n'), structured: { sentences: sents, topTerms: analysis.topTerms, outputFormat: outFmt } };
      }

      case 'reader_explain_page':
      case 'reader_explain_selection':
      case 'ai-doc-explain': {
        const level = branchOpts?.explanationLevel || 'medium';
        const levelLabel = level === 'simple' ? 'مبسّط' : (level === 'academic' ? 'أكاديمي' : 'متوسط');
        const termStyle = branchOpts?.termStyle || 'glossary';
        const lines = [
          `**تحليل وشرح محلي (${levelLabel})${meta.page ? ` — ص ${meta.page}` : ''}**`,
          '',
          '• **الفكرة الجامعة:** ' + (analysis.summarySentences[0] || text.slice(0, 220)),
        ];
        if (analysis.summarySentences.length > 1) {
          const explainCount = level === 'simple' ? 3 : (level === 'academic' ? 6 : 4);
          lines.push('', '• **النقاط المفسِّرة:**');
          analysis.summarySentences.slice(1, 1 + explainCount).forEach((s) => lines.push(`  - ${s}`));
        }
        if (analysis.definitions.length) {
          lines.push('', termStyle === 'inline' ? '• **معاني المصطلحات في السياق:**' : '• **مصطلحات وتعريفات وردت في النص:**');
          analysis.definitions.slice(0, 5).forEach((d) => {
            if (termStyle === 'examples') {
              lines.push(`  - **${d.term}:** ${d.definition}${analysis.quotes[0] ? ` (شاهد: «${analysis.quotes[0].slice(0, 70)}»)` : ''}`);
            } else {
              lines.push(`  - **${d.term}:** ${d.definition}`);
            }
          });
        } else if (analysis.topTerms.length) {
          lines.push('', `• **المفاهيم المحورية:** ${analysis.topTerms.slice(0, 6).map((t) => t.term).join('، ')}`);
        }
        lines.push('', '_ملاحظة: هذا تفكيك محلي حتمي للنص؛ عند تحميل نموذج GGUF محلي على Android تتاح صياغة تفسيرية توليدية أوسع._');
        return { text: lines.join('\n'), structured: analysis };
      }

      case 'reader_explain_terms':
      case 'ai-topic-terms': {
        const termStyle = branchOpts?.termStyle || 'glossary';
        const lines = ['**المصطلحات والتعريفات والمحاور المستخرجة محلياً:**', ''];
        if (analysis.definitions.length) {
          lines.push('### التعريفات الصريحة');
          if (termStyle === 'inline') {
            lines.push(analysis.definitions.map((d) => `**${d.term}** (${d.definition})`).join('؛ '));
          } else {
            analysis.definitions.forEach((d) => lines.push(`- **${d.term}:** ${d.definition}`));
          }
          lines.push('');
        }
        if (analysis.topTerms.length) {
          lines.push('### أبرز المصطلحات (حسب التكرار والأهمية)');
          analysis.topTerms.slice(0, 12).forEach((t) => lines.push(`- **${t.term}** (${t.count} مرات)`));
        }
        if (analysis.people.length) {
          lines.push('', `### الأعلام المذكورون\n${analysis.people.join(' · ')}`);
        }
        if (analysis.dates.length) {
          lines.push('', `### التواريخ والحقب\n${analysis.dates.join(' · ')}`);
        }
        return { text: lines.join('\n'), structured: analysis };
      }

      case 'reader_extract_ideas':
      case 'reader_study_points': {
        const sents = extractKeySentences(text, 7).map((s) => s.text);
        const lines = [
          `**${taskId === 'reader_study_points' ? 'نقاط دراسية للمراجعة' : 'الأفكار الرئيسية'}:**`,
          '',
          ...sents.map((s, i) => `- (${i + 1}) ${s}`),
        ];
        if (analysis.comprehensionQuestions.length) {
          lines.push('', '### أسئلة تثبيت سريعة');
          analysis.comprehensionQuestions.slice(0, 3).forEach((q) => lines.push(`- ${q}`));
        }
        return { text: lines.join('\n'), structured: { points: sents, questions: analysis.comprehensionQuestions } };
      }

      case 'reader_extract_entities': {
        const lines = [
          '**التعريفات والأعلام والتواريخ المستخرجة:**',
          '',
          `- **التعريفات (${analysis.definitions.length}):** ${analysis.definitions.length ? analysis.definitions.map((d) => `${d.term}`).join('، ') : 'لم يُرصد تعريف صريح'}`,
          `- **الأعلام (${analysis.people.length}):** ${analysis.people.length ? analysis.people.join('، ') : 'لم يُرصد علم بصيغة تعريفية'}`,
          `- **التواريخ (${analysis.dates.length}):** ${analysis.dates.length ? analysis.dates.join('، ') : 'لم تُرصد تواريخ'}`,
        ];
        if (analysis.definitions.length) {
          lines.push('', '### تفاصيل التعريفات');
          analysis.definitions.forEach((d) => lines.push(`- **${d.term}:** ${d.definition}`));
        }
        return { text: lines.join('\n'), structured: analysis };
      }

      case 'reader_extract_quotes': {
        const qs = analysis.quotes.length ? analysis.quotes : extractKeySentences(text, 4).map((s) => s.text);
        const cite = meta.title ? `${meta.title}${meta.page ? `، ص ${meta.page}` : ''}` : 'النص المحلي';
        const lines = [
          `**الاقتباسات والشواهد (${cite}):**`,
          '',
          ...qs.map((q) => `> «${q}» — (${cite})`),
        ];
        return { text: lines.join('\n'), structured: { quotes: qs, cite } };
      }

      case 'reader_link_footnotes': {
        const links = linkBodyAndFootnotes(p.bodyText || text, p.footnotes || []);
        const lines = ['**ربط المتن بالحواشي:**', ''];
        if (!links.length) {
          lines.push('لا توجد حواشٍ منفصلة مرصودة في هذه الصفحة.');
        } else {
          links.forEach((l) => {
            lines.push(`- **حاشية (${l.label})** [ثقة: ${l.confidence === 'high' ? 'عالية' : (l.confidence === 'medium' ? 'متوسطة' : 'منخفضة')}]`);
            lines.push(`  - الحاشية: ${l.footnoteText}`);
            if (l.paragraphPreview) lines.push(`  - أقرب فقرة في المتن: «${l.paragraphPreview}…»`);
          });
        }
        return { text: lines.join('\n'), structured: { links } };
      }

      case 'reader_link_paragraphs':
      case 'reader_concept_map': {
        const paras = splitParagraphs(text);
        const lines = [
          `**${taskId === 'reader_concept_map' ? 'خريطة المفاهيم المحلية' : 'روابط الفقرات والأفكار'}:**`,
          '',
        ];
        if (analysis.themes.length) {
          lines.push('### المحاور الرئيسية وعلاقاتها');
          analysis.themes.forEach((th, i) => {
            const next = analysis.themes[i + 1];
            lines.push(`- **${th.topic}** (${th.mentions})${next ? ` ← يتقاطع مع: ${next.topic}` : ''}`);
          });
          lines.push('');
        }
        if (paras.length >= 2) {
          lines.push('### الروابط بين الفقرات');
          for (let i = 0; i < Math.min(paras.length - 1, 6); i++) {
            const sim = textSimilarity(paras[i], paras[i + 1]);
            lines.push(`- فقرة ${i + 1} ↔ فقرة ${i + 2}: تشابه ${Math.round(sim.score * 100)}%${sim.sharedTerms.length ? ` (${sim.sharedTerms.slice(0, 4).join('، ')})` : ''}`);
          }
        }
        return { text: lines.join('\n'), structured: { themes: analysis.themes, paragraphs: paras.length } };
      }

      case 'reader_compare_texts':
      case 'ai-doc-compare': {
        const a = String(p.textA || text || '');
        const b = String(p.textB || '');
        if (!b) {
          const conflict = detectEvidenceConflicts([{ id: 'S1', text: a }]);
          return {
            text: `**تحليل المقارنة والآراء في النص:**\n\n${conflict.noteAr}\n\nللمقارنة المباشرة بين نصّين مستقلَّين، اختر ملفاً ثانياً أو مقطعاً للمقارنة.`,
            structured: conflict,
          };
        }
        const sim = textSimilarity(a, b);
        const termsA = new Set(computeTermFrequencies(a).items.slice(0, 20).map((x) => x.term));
        const termsB = new Set(computeTermFrequencies(b).items.slice(0, 20).map((x) => x.term));
        const onlyA = Array.from(termsA).filter((t) => !termsB.has(t)).slice(0, 8);
        const onlyB = Array.from(termsB).filter((t) => !termsA.has(t)).slice(0, 8);
        const conflict = detectEvidenceConflicts([{ id: 'النص الأول', text: a }, { id: 'النص الثاني', text: b }]);
        const lines = [
          `**مقارنة تحليلية محلية بين النصّين:**`,
          '',
          `- **نسبة التشابه المعجمي:** ${Math.round(sim.score * 100)}%`,
          `- **المفاهيم المشتركة:** ${sim.sharedTerms.length ? sim.sharedTerms.join('، ') : 'لا توجد مفاهيم بارزة مشتركة'}`,
          `- **مفاهيم مميزة في الأول:** ${onlyA.length ? onlyA.join('، ') : '—'}`,
          `- **مفاهيم مميزة في الثاني:** ${onlyB.length ? onlyB.join('، ') : '—'}`,
          `- **مؤشر التباين/التعارض:** ${conflict.noteAr}`,
        ];
        return { text: lines.join('\n'), structured: { sim, onlyA, onlyB, conflict } };
      }

      case 'ai-book-comprehension': {
        if (Array.isArray(p.pages) && p.pages.length > 1) {
          const report = analyzeWholeBook(p.pages, meta, branchOpts);
          return { text: formatWholeBookReport(report, branchOpts), structured: report };
        }
        const extractKinds = Array.isArray(branchOpts?.extractKinds) && branchOpts.extractKinds.length
          ? branchOpts.extractKinds
          : ['terms', 'people', 'dates', 'definitions'];
        const summaryFmt = branchOpts?.summaryFormat || 'structured';
        const lines = [
          `**تحليل بنية الكتاب ومحاوره — ${analysis.title}**`,
          `- عدد الكلمات: ${analysis.stats.words} | الفقرات: ${analysis.stats.paragraphs} | زمن القراءة التقديري: ${analysis.stats.readingMinutes} د`,
          '',
        ];
        if (analysis.headings.length) {
          lines.push('### البنية والأقسام المرصودة');
          analysis.headings.slice(0, 15).forEach((h) => lines.push(`- ${h}`));
          lines.push('');
        }
        lines.push('### الخلاصة الاستخلاصية');
        if (summaryFmt === 'narrative') {
          lines.push(analysis.summarySentences.join(' '));
        } else {
          analysis.summarySentences.forEach((s, i) => lines.push(`${summaryFmt === 'outline' ? '-' : `${i + 1}.`} ${s}`));
        }
        if (analysis.themes.length) {
          lines.push('', '### المحاور والموضوعات الأساسية');
          analysis.themes.forEach((th) => lines.push(`- **${th.topic}** (${th.mentions} موضعاً)${th.sample ? ` — «${th.sample.slice(0, 110)}…»` : ''}`));
        }
        if (extractKinds.includes('definitions') && analysis.definitions.length) {
          lines.push('', '### التعريفات المرصودة');
          analysis.definitions.slice(0, 8).forEach((d) => lines.push(`- **${d.term}:** ${d.definition}`));
        }
        if (extractKinds.includes('terms') && analysis.topTerms.length) {
          lines.push('', `### المصطلحات المفتاحية\n${analysis.topTerms.slice(0, 10).map((t) => `${t.term} (${t.count})`).join(' · ')}`);
        }
        if (extractKinds.includes('people') && analysis.people.length) {
          lines.push('', `### الأعلام\n${analysis.people.slice(0, 10).join(' · ')}`);
        }
        if (extractKinds.includes('dates') && analysis.dates.length) {
          lines.push('', `### التواريخ\n${analysis.dates.slice(0, 10).join(' · ')}`);
        }
        if (analysis.comprehensionQuestions.length) {
          lines.push('', '### أسئلة مقترحة للفهم والاستيعاب');
          analysis.comprehensionQuestions.forEach((q) => lines.push(`- ${q}`));
        }
        return { text: lines.join('\n'), structured: analysis };
      }

      case 'ai-thematic-index': {
        const idx = buildThematicIndex(text, meta);
        const lines = [`**الفهرس الموضوعي المحلي — ${idx.title}**`, ''];
        idx.entries.forEach((e) => {
          lines.push(`- **${e.term}** (${e.count} تكرار) — الفقرات: ${e.paragraphs.join('، ') || '—'}`);
        });
        return { text: lines.join('\n'), structured: idx };
      }

      case 'reader_ask_page':
      case 'reader_ask_book':
      case 'ai-library-qa': {
        const sources = Array.isArray(p.sources) && p.sources.length
          ? p.sources
          : (text ? [{ id: 'S1', title: meta.title || 'النص الحالي', page: meta.page || 1, text, bookKey: meta.bookKey || '' }] : []);
        const c = coreApi();
        const suffLevel = c && c.assessEvidenceSufficiency
          ? c.assessEvidenceSufficiency(sources)
          : (sources.length > 0 ? 'partial' : 'insufficient');
        const isSufficient = c && c.isEvidenceSufficient
          ? c.isEvidenceSufficient(suffLevel)
          : (typeof suffLevel === 'string' ? suffLevel !== 'insufficient' : Boolean(suffLevel && suffLevel.sufficient));
        const conflict = detectEvidenceConflicts(sources);
        const maxEvidence = Math.max(1, Math.min(12, Number(branchOpts?.evidenceCount) || 5));
        const citeFmt = branchOpts?.citationFormat || 'inline_refs';
        const answerStyle = branchOpts?.answerStyle || 'evidence_first';
        const qTokens = tokenizeArabic(query).map(stripDefinite);

        const matchedSents = [];
        for (const s of sources) {
          const sents = splitSentences(s.text || '');
          for (const st of sents) {
            const normSt = normalizeAr(st);
            const hits = qTokens.filter((t) => normSt.includes(t)).length;
            if (hits > 0) {
              matchedSents.push({
                score: hits,
                text: st,
                sourceId: s.id || 'S1',
                title: s.title || '',
                page: s.page || 1,
              });
            }
          }
        }
        matchedSents.sort((a, b) => b.score - a.score);
        const top = matchedSents.slice(0, maxEvidence);

        const formatCite = (m) => {
          if (citeFmt === 'footnotes') return `[^${m.sourceId}] (${m.title || 'مصدر'}، ص ${m.page})`;
          if (citeFmt === 'cards') return `— المصدر: ${m.title || 'مصدر'} · صفحة ${m.page} [${m.sourceId}]`;
          return `[${m.sourceId}: ${m.title || 'مصدر'}، ص ${m.page}]`;
        };

        const lines = [
          `**الإجابة الاسترجاعية المحلية حول:** «${query}»`,
          '',
        ];
        if (!isSufficient && !top.length) {
          lines.push('الأدلة المحلية المتاحة غير كافية للإجابة بثقة. جرّب توسيع النطاق إلى الكتاب أو المكتبة أو فهرسة المزيد من الكتب.');
        } else if (top.length) {
          if (answerStyle === 'concise') {
            lines.push('### خلاصة مباشرة');
            top.slice(0, 2).forEach((m) => lines.push(`- «${m.text}» ${formatCite(m)}`));
          } else {
            lines.push('### الشواهد والاقتباسات المباشرة');
            top.forEach((m) => lines.push(`> «${m.text}» ${formatCite(m)}`));
            lines.push('', `### الخلاصة الأولية`);
            lines.push(`استُرْجِعَ ${top.length} شاهد مطابق مباشر لكلمات سؤالك من المصادر المحلية دون اختلاق مراجع (درجة الكفاية: ${suffLevel === 'sufficient' ? 'كافية' : 'جزئية'}).`);
          }
        } else {
          lines.push('لم تُرصد عبارة مطابقة مباشرة لكلمات السؤال داخل النطاق المحدد. إليك أقرب جمل محورية في النص:');
          analysis.summarySentences.slice(0, 2).forEach((s) => lines.push(`- ${s}`));
        }
        if (conflict.hasPotentialConflict && branchOpts?.conflictMode !== 'neutral_conservative') {
          lines.push('', `### تنبيه تعارض محتمل\n${conflict.noteAr}`);
        }
        lines.push('', '_عند تحميل نموذج GGUF محلي على Android سيُصاغ جواب تركيبي مستند حصراً إلى هذه الشواهد._');
        return { text: lines.join('\n'), structured: { matches: top, conflict, sufficiency: suffLevel, sufficient: isSufficient } };
      }

      default:
        return { text: analysis.summarySentences.join('\n') || text.slice(0, 400), structured: analysis };
    }
  }

  /* ---------- Prompt Builder for Native Local GGUF Execution ---------- */

  function buildBranchPrompt(branchId, taskId, payload, branchOpts) {
    const p = payload || {};
    const q = String(p.query || '').trim();
    const labelMap = {
      reader_summarize_page: `لخّص النص التالي بدقة وفق الطول (${branchOpts?.summaryLength || 'medium'}) دون إضافة معلومات خارج المصدر.`,
      reader_explain_page: `اشرح الصفحة التالية بمستوى (${branchOpts?.explanationLevel || 'medium'}) ووضّح الأفكار والمصطلحات.`,
      reader_explain_selection: `اشرح المقطع المحدد التالي شرحاً دقيقاً ومرتبطاً بسياق الصفحة بمستوى (${branchOpts?.explanationLevel || 'medium'}).`,
      reader_explain_terms: 'استخرج المصطلحات والعبارات الصعبة واشرحها بدقة مستنداً إلى النص.',
      reader_extract_ideas: 'استخرج الأفكار الرئيسية في نقاط واضحة وموجزة.',
      reader_extract_entities: 'استخرج التعريفات والأعلام والتواريخ الواردة في النص فقط في قوائم منفصلة.',
      reader_extract_quotes: 'استخرج أهم الاقتباسات والأدلة الحرفية مع الإشارة إلى مواضعها.',
      reader_study_points: 'حوّل هذا النص إلى نقاط دراسية مرتّبة قابلة للمراجعة السريعة.',
      reader_link_footnotes: 'وضّح العلاقة بين المتن والحواشي المرفقة دون تحريف النص الأصلي.',
      reader_link_paragraphs: 'بيّن الروابط المنطقية والانتقالات الفكرية بين فقرات النص.',
      reader_concept_map: 'اعرض خريطة مفاهيم نصية توضّح المحاور الرئيسية والروابط بينها.',
      reader_compare_texts: 'قارن بين الآراء أو النصوص المرفقة بحياد مع إبراز مواطن الاتفاق والخلاف.',
      reader_ask_page: `أجب عن السؤال التالي اعتماداً على الصفحة المرفقة فقط مع الاستشهاد [S#]: ${q}`,
      reader_ask_book: `أجب عن السؤال التالي اعتماداً على شواهد الكتاب المسترجعة فقط مع الاستشهاد [S#]: ${q}`,
      ai_library_qa: `أجب عن السؤال التالي مع الفصل بين (الاقتباس المباشر) و(التلخيص) و(الاستنتاج)، وبيّن أي تعارض أو نقص في الأدلة: ${q}`,
      'ai-library-qa': `أجب عن السؤال التالي مع الفصل بين (الاقتباس المباشر) و(التلخيص) و(الاستنتاج)، وبيّن أي تعارض أو نقص في الأدلة: ${q}`,
      'ai-doc-summarize': 'لخّص هذا المستند في خلاصة تنفيذية ثم نقاط رئيسية مرتبطة بالأقسام.',
      'ai-doc-explain': 'اشرح محتوى هذا المستند بأسلوب واضح ومنهجي مع تحديد المصطلحات المفتاحية.',
      'ai-book-comprehension': 'حلّل بنية الكتاب ومحاوره وتعريفاته وأعلامه واقترح أسئلة استيعاب.',
      'ai-topic-terms': 'استخرج الموضوعات والمصطلحات والتعريفات والأعلام من المحتوى المرفق.',
      'ai-doc-compare': 'قارن بين المستندين المرفقين: التشابه، الفروق الجوهرية، وأي تعارض محتمل.',
      'ai-thematic-index': 'أنشئ فهرساً موضوعياً مرتّباً يربط كل موضوع بأرقام مواضعه.',
    };
    const baseInstruction = labelMap[taskId] || (q || `نفّذ مهمة (${BRANCH_LABELS_AR[branchId] || branchId}) على المصادر المرفقة بدقة وأمانة علمية.`);
    const hints = [];
    if (branchOpts?.outputFormat === 'table') hints.push('اعرض النتيجة في جدول Markdown واضح.');
    else if (branchOpts?.outputFormat === 'paragraphs') hints.push('اعرض النتيجة في فقرات مترابطة.');
    if (branchOpts?.termStyle === 'inline') hints.push('وضّح المصطلحات في موضعها داخل الجملة.');
    else if (branchOpts?.termStyle === 'examples') hints.push('أرفق مثالاً تطبيقياً قصيراً من النص لكل مصطلح.');
    if (branchId === 'book' && branchOpts?.summaryFormat === 'outline') hints.push('نظّم الخلاصة كخط عريض هرمي.');
    if (branchId === 'qa' && branchOpts?.citationFormat === 'footnotes') hints.push('ضع الإحالات في حواشٍ مرقمة.');
    if (branchId === 'qa' && branchOpts?.conflictMode === 'highlight_both') hints.push('اعرض كل الآراء المتباينة بحياد تام.');
    if (branchId === 'tools' && branchOpts?.includeCitations === false) hints.push('دون إرفاق رموز الاستشهاد داخل الفقرات.');
    return hints.length ? `${baseInstruction}\n(${hints.join(' ')})` : baseInstruction;
  }

  /* ---------- Unified Branch Runner (GGUF when available, Honest Local Analysis otherwise) ---------- */

  async function runBranchTask(opts) {
    const o = opts || {};
    const branchId = BRANCH_IDS.includes(o.branchId) ? o.branchId : 'reader';
    const taskId = String(o.taskId || 'reader_summarize_page');
    const core = coreApi();
    const settings = o.settings || (core && core.loadSettings ? await core.loadSettings() : null);
    const branchOpts = resolveBranchSettings(settings, branchId, o.branchOverrides);
    const sources = Array.isArray(o.sources) ? o.sources : (o.text ? [{
      id: 'S1',
      title: o.meta?.title || 'النص المحلي',
      page: o.meta?.page || 1,
      bookKey: o.meta?.bookKey || '',
      text: o.text,
    }] : []);

    // Check if real local GGUF engine is available and loaded (Android ARM64 only)
    const bridge = o.bridge || (root.MaktabatunaAndroidBridge && root.MaktabatunaAndroidBridge.llama) || null;
    let canUseNative = false;
    if (bridge && o.forceDeterministic !== true) {
      try {
        const st = typeof bridge.getStatus === 'function' ? await bridge.getStatus() : null;
        canUseNative = Boolean(st && st.nativeAvailable && st.activeModelId);
      } catch (_) {
        canUseNative = false;
      }
    }

    if (canUseNative && core && typeof core.generate === 'function') {
      const prompt = buildBranchPrompt(branchId, taskId, { query: o.query }, branchOpts);
      const genRes = await core.generate({
        branchId,
        userPrompt: prompt,
        sources,
        scopeType: o.scopeType || (sources.length > 1 ? 'full_library' : 'current_page'),
        conversationId: o.conversationId || '',
        onToken: o.onToken,
        bridge,
        settings,
        branchOverrides: { ...(o.branchOverrides || {}), branchSettings: branchOpts },
      });
      if (genRes && genRes.ok) {
        return {
          ...genRes,
          mode: 'local_gguf',
          modeLabelAr: 'نموذج GGUF محلي',
          branchId,
          taskId,
          branchOpts,
          sources,
        };
      }
      // If native generation was cancelled by user, honor it immediately without fallback
      if (genRes && genRes.error && genRes.error.code === 'BUSY_GENERATING') {
        return genRes;
      }
    }

    // Honest deterministic local execution (Web or no loaded GGUF model)
    const det = formatDeterministicResult(taskId, {
      text: o.text || sources.map((s) => s.text).join('\n\n'),
      textA: o.textA,
      textB: o.textB,
      bodyText: o.bodyText,
      footnotes: o.footnotes,
      pages: o.pages,
      meta: o.meta || (sources[0] ? { title: sources[0].title, page: sources[0].page, bookKey: sources[0].bookKey } : {}),
      query: o.query,
      sources,
    }, branchOpts);

    return {
      ok: true,
      mode: 'local_deterministic',
      modeLabelAr: 'تحليل محلي حتمي (بدون نموذج GGUF)',
      branchId,
      taskId,
      branchOpts,
      text: det.text,
      structured: det.structured,
      includedSources: sources.map((s, idx) => ({
        id: s.id || `S${idx + 1}`,
        title: s.title || '',
        page: s.page || 1,
        bookKey: s.bookKey || '',
        text: String(s.text || '').slice(0, 260),
      })),
      verification: null,
      cancelled: false,
    };
  }

  return {
    BRANCH_IDS,
    BRANCH_LABELS_AR,
    DEFAULT_BRANCH_SETTINGS,
    READER_TOOLS,
    normalizeAr,
    tokenizeArabic,
    splitSentences,
    splitParagraphs,
    sanitizeBranchSettings,
    resolveBranchSettings,
    computeTermFrequencies,
    extractKeySentences,
    extractEntities,
    classifySearchIntent,
    expandArabicQuery,
    textSimilarity,
    findSimilarPassages,
    groupSearchResults,
    detectEvidenceConflicts,
    linkBodyAndFootnotes,
    suggestNoteLinksAndTags,
    computeNextReview,
    computeNextReviewFsrs,
    computeNextReviewByStyle,
    generateFlashcardsDeterministic,
    generateQuizDeterministic,
    buildStudyPlan,
    prepareAudioScript,
    analyzeBookOrDocument,
    analyzeWholeBook,
    formatWholeBookReport,
    buildThematicIndex,
    chunkTextForRag,
    cosineSimilarity,
    reciprocalRankFusion,
    rerankPassages,
    formatDeterministicResult,
    buildBranchPrompt,
    runBranchTask,
  };
});
