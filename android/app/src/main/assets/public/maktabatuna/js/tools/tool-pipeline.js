/* =====================================================================
   مكتبتنا — نواة المعالجة المشتركة وتبادل النتائج بين الأدوات (Pure JS + Browser Bus)
   تعمل 100% في Node.js (للاختبار الأحادي) والمتصفح وWebView دون اعتماديات خارجية:
     - تنظيف أسماء الملفات ومنع Path Traversal
     - تحليل نطاقات الصفحات (مثل: 1-3, 5, 8-10)
     - مقارنة النصوص وحساب Diff (LCS) مع نسبة التشابه
     - مولّد الإسناد الببليوغرافي (عربي أكاديمي، APA 7، Chicago، MLA، BibTeX، RIS)
     - محلّل استخلاصي غير معتمد على AI (إحصاءات، زمن قراءة، مصطلحات مفتاحية، ملخص)
     - تنظيف النص العربي وتحويل الأرقام (دون المساس بالنص الخام الأصلي)
     - إدارة المفضلة والأكثر استخداماً وسجل العمليات وتمرير المخرجات بين الأدوات
   ===================================================================== */
(function (root) {
  'use strict';

  const STATE_KEY = 'maktabatuna-tools-state-v1';
  const MAX_HISTORY = 40;
  const MAX_ARTIFACTS = 12;

  /* ---------- 1. أمان الملفات والصيغ ---------- */
  function sanitizeFileName(name, fallbackExt) {
    const raw = String(name || 'output')
      .replace(/[\0-\x1F\x7F]/g, '')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\.{2,}/g, '.')
      .trim()
      .replace(/^[.\s]+|[.\s]+$/g, '');
    const safe = raw.slice(0, 120) || 'output';
    if (!fallbackExt) return safe;
    const ext = String(fallbackExt).replace(/^\./, '').toLowerCase();
    if (!ext) return safe;
    return safe.toLowerCase().endsWith('.' + ext) ? safe : `${safe}.${ext}`;
  }

  function stripExt(name) {
    return String(name || 'document').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') || 'document';
  }

  function verifyMagicBytes(bytes, claimedName) {
    const reg = root.MaktabatunaFormatRegistry;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    const claimed = reg ? reg.normalizeExt(claimedName) : String(claimedName || '').toLowerCase().split('.').pop() || '';
    const sniffed = reg ? reg.sniffFormatFromBytes(u8, claimedName) : claimed;
    if (!u8.length) return { ok: false, reason: 'EMPTY_FILE', claimed, sniffed: 'empty' };
    // Allow zip_container for docx/epub/xlsx/pptx/odt/ods/zip
    if (sniffed === 'zip_container') {
      const zipAllowed = new Set(['zip', 'epub', 'docx', 'xlsx', 'pptx', 'odt', 'ods']);
      return { ok: !claimed || zipAllowed.has(claimed), claimed, sniffed, isContainerMatch: zipAllowed.has(claimed) };
    }
    if (sniffed === 'ole_legacy') {
      const oleAllowed = new Set(['doc', 'xls', 'ppt']);
      return { ok: oleAllowed.has(claimed), claimed, sniffed };
    }
    // Reject obvious executable disguised as doc/pdf
    if (u8.length >= 2 && u8[0] === 0x4D && u8[1] === 0x5A) {
      return { ok: false, reason: 'EXECUTABLE_BLOCKED', claimed, sniffed: 'pe_exe' };
    }
    if (u8.length >= 4 && u8[0] === 0x7F && u8[1] === 0x45 && u8[2] === 0x4C && u8[3] === 0x46) {
      return { ok: false, reason: 'EXECUTABLE_BLOCKED', claimed, sniffed: 'elf_bin' };
    }
    return { ok: true, claimed, sniffed };
  }

  /* ---------- 2. تحليل نطاقات الصفحات (1-based) ---------- */
  function parsePageRanges(spec, totalPages) {
    const total = Math.max(0, Math.floor(Number(totalPages) || 0));
    if (!total) return [];
    const s = String(spec || '').trim();
    if (!s || /^(all|الكل|\*)$/i.test(s)) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    // Convert Arabic-Indic / Persian digits to ASCII
    const ascii = s.replace(/[٠-٩۰-۹]/g, d => {
      const c = d.charCodeAt(0);
      return String(c >= 0x6f0 ? c - 0x6f0 : c - 0x660);
    }).replace(/[–—−]/g, '-');

    const out = [];
    const seen = new Set();
    const parts = ascii.split(/[,،;؛\s]+/).filter(Boolean);
    for (const part of parts) {
      if (/^odd$|^فردي$/i.test(part)) {
        for (let p = 1; p <= total; p += 2) { if (!seen.has(p)) { seen.add(p); out.push(p); } }
        continue;
      }
      if (/^even$|^زوجي$/i.test(part)) {
        for (let p = 2; p <= total; p += 2) { if (!seen.has(p)) { seen.add(p); out.push(p); } }
        continue;
      }
      const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        let a = parseInt(m[1], 10);
        let b = parseInt(m[2], 10);
        const step = a <= b ? 1 : -1;
        for (let p = a; step > 0 ? p <= b : p >= b; p += step) {
          if (p >= 1 && p <= total && !seen.has(p)) { seen.add(p); out.push(p); }
        }
        continue;
      }
      if (/^\d+$/.test(part)) {
        const p = parseInt(part, 10);
        if (p >= 1 && p <= total && !seen.has(p)) { seen.add(p); out.push(p); }
      }
    }
    return out;
  }

  function splitGroups(totalPages, mode, value) {
    const total = Math.max(0, Math.floor(Number(totalPages) || 0));
    if (!total) return [];
    if (mode === 'each') {
      return Array.from({ length: total }, (_, i) => ({ label: `p${i + 1}`, pages: [i + 1] }));
    }
    if (mode === 'every') {
      const n = Math.max(1, Math.min(total, Math.floor(Number(value) || 1)));
      const groups = [];
      for (let i = 1; i <= total; i += n) {
        const end = Math.min(total, i + n - 1);
        const pages = [];
        for (let p = i; p <= end; p++) pages.push(p);
        groups.push({ label: i === end ? `p${i}` : `p${i}-${end}`, pages });
      }
      return groups;
    }
    if (mode === 'parity') {
      const odd = [], even = [];
      for (let p = 1; p <= total; p++) (p % 2 === 1 ? odd : even).push(p);
      const out = [];
      if (odd.length) out.push({ label: 'odd', pages: odd });
      if (even.length) out.push({ label: 'even', pages: even });
      return out;
    }
    // mode === 'ranges' (one group per comma/semicolon-separated range)
    const raw = String(value || '').replace(/[٠-٩۰-۹]/g, d => {
      const c = d.charCodeAt(0);
      return String(c >= 0x6f0 ? c - 0x6f0 : c - 0x660);
    });
    const segments = raw.split(/[;؛\n]+/).map(x => x.trim()).filter(Boolean);
    if (segments.length > 1) {
      return segments.map((seg, idx) => ({
        label: `part${idx + 1}`,
        pages: parsePageRanges(seg, total)
      })).filter(g => g.pages.length > 0);
    }
    const pages = parsePageRanges(raw, total);
    return pages.length ? [{ label: 'extract', pages }] : [];
  }

  /* ---------- 3. حساب أزواج الكُتيّب (Saddle-Stitch Booklet Imposition) ---------- */
  function computeBookletPairs(totalPages, rtl) {
    const total = Math.max(0, Math.floor(Number(totalPages) || 0));
    if (!total) return [];
    const padded = Math.ceil(total / 4) * 4;
    const sheets = [];
    for (let i = 0; i < padded / 2; i++) {
      const high = padded - i;
      const low = i + 1;
      const leftLogical = i % 2 === 0 ? high : low;
      const rightLogical = i % 2 === 0 ? low : high;
      // For RTL Arabic books, sheet order flips horizontally so spine folds on the right
      const left = rtl ? rightLogical : leftLogical;
      const right = rtl ? leftLogical : rightLogical;
      sheets.push({
        spreadIndex: i + 1,
        side: i % 2 === 0 ? 'front' : 'back',
        left: left <= total ? left : null,
        right: right <= total ? right : null
      });
    }
    return sheets;
  }

  /* ---------- 4. مقارنة النصوص (Line Diff + Similarity) ---------- */
  function diffLines(textA, textB, opts) {
    const maxLines = (opts && opts.maxLines) || 800;
    const a = String(textA || '').replace(/\r\n?/g, '\n').split('\n').slice(0, maxLines);
    const b = String(textB || '').replace(/\r\n?/g, '\n').split('\n').slice(0, maxLines);
    const n = a.length, m = b.length;

    // Fast path for identical
    if (n === m && a.every((v, i) => v === b[i])) {
      return {
        ops: a.map(line => ({ type: 'equal', text: line })),
        added: 0, removed: 0, equal: n, similarity: 100
      };
    }

    // Use DP LCS for reasonable sizes; fallback to trimmed-set comparison on huge inputs
    if (n * m > 360000) {
      const setA = new Set(a.map(s => s.trim()).filter(Boolean));
      const setB = new Set(b.map(s => s.trim()).filter(Boolean));
      const ops = [];
      let added = 0, removed = 0, equal = 0;
      for (const line of a) {
        const k = line.trim();
        if (!k || setB.has(k)) { ops.push({ type: 'equal', text: line }); equal++; }
        else { ops.push({ type: 'remove', text: line }); removed++; }
      }
      for (const line of b) {
        const k = line.trim();
        if (k && !setA.has(k)) { ops.push({ type: 'add', text: line }); added++; }
      }
      const denom = Math.max(1, equal + added + removed);
      return { ops, added, removed, equal, similarity: Math.round((equal / denom) * 100) };
    }

    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const ops = [];
    let i = 0, j = 0, added = 0, removed = 0, equal = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { ops.push({ type: 'equal', text: a[i] }); equal++; i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ type: 'remove', text: a[i] }); removed++; i++; }
      else { ops.push({ type: 'add', text: b[j] }); added++; j++; }
    }
    while (i < n) { ops.push({ type: 'remove', text: a[i++] }); removed++; }
    while (j < m) { ops.push({ type: 'add', text: b[j++] }); added++; }
    const denom = Math.max(1, equal + added + removed);
    return { ops, added, removed, equal, similarity: Math.round((equal / denom) * 100) };
  }

  /* ---------- 5. استوديو النص العربي (دون المساس بالأصل) ---------- */
  function toArabicDigits(str) {
    return String(str || '').replace(/[0-9]/g, d => String.fromCharCode(0x0660 + Number(d)));
  }

  function toWesternDigits(str) {
    return String(str || '').replace(/[٠-٩۰-۹]/g, d => {
      const c = d.charCodeAt(0);
      return String(c >= 0x6f0 ? c - 0x6f0 : c - 0x660);
    });
  }

  function transformArabicText(raw, opts) {
    const o = opts || {};
    let s = String(raw || '').replace(/\r\n?/g, '\n');
    if (o.cleanInvisible !== false) {
      s = s.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
    }
    if (o.fixOcrBreaks) {
      // Join hyphenated/broken soft wraps while preserving real paragraph breaks
      s = s.replace(/([^\n.!؟:؛])\n([^\n])/g, '$1 $2').replace(/[ \t]{2,}/g, ' ');
    }
    if (o.stripTatweel) s = s.replace(/\u0640+/g, '');
    if (o.stripDiacritics) s = s.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');
    if (o.normalizeAlef) s = s.replace(/[أإآٱ]/g, 'ا');
    if (o.normalizeYeh) s = s.replace(/[ىیې]/g, 'ي');
    if (o.normalizeTaMarbuta) s = s.replace(/ة/g, 'ه');
    if (o.normalizeKaf) s = s.replace(/ک/g, 'ك');
    if (o.digits === 'arabic') s = toArabicDigits(s);
    else if (o.digits === 'western') s = toWesternDigits(s);
    if (o.collapseSpaces) {
      s = s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    }
    return s;
  }

  /* ---------- 6. الإسناد الببليوغرافي (عربي / APA / Chicago / MLA / BibTeX / RIS) ---------- */
  function safeBibKey(author, year, title) {
    const base = String(author || title || 'ref')
      .replace(/[^\p{L}\p{N}]+/gu, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 20) || 'ref';
    return `${base}_${String(year || 'nd').replace(/[^0-9]/g, '') || 'nd'}`;
  }

  function formatCitation(meta, style) {
    const m = meta || {};
    const title = String(m.title || 'عنوان غير محدد').trim();
    const author = String(m.author || 'مؤلف غير محدد').trim();
    const publisher = String(m.publisher || '').trim();
    const city = String(m.city || '').trim();
    const year = String(m.year || '').trim();
    const page = String(m.page || '').trim();
    const edition = String(m.edition || '').trim();
    const url = String(m.url || '').trim();
    const st = String(style || 'arabic').toLowerCase();

    if (st === 'apa') {
      const yr = year ? `(${year}).` : '(n.d.).';
      const pub = publisher ? ` ${publisher}.` : '';
      const pg = page ? ` (pp. ${page}).` : '';
      return `${author}. ${yr} ${title}.${pub}${pg}${url ? ' ' + url : ''}`.trim();
    }
    if (st === 'chicago') {
      const pub = [city, publisher, year].filter(Boolean).join(': ');
      const pg = page ? `, ${page}` : '';
      return `${author}. ${title}.${pub ? ' ' + pub + '.' : ''}${pg}`.trim();
    }
    if (st === 'mla') {
      const parts = [author + '.', `${title}.`];
      if (publisher) parts.push(`${publisher},`);
      if (year) parts.push(`${year}.`);
      if (page) parts.push(`pp. ${page}.`);
      return parts.join(' ').replace(/,\.$/, '.').trim();
    }
    if (st === 'bibtex') {
      const key = safeBibKey(author, year, title);
      const lines = [`@book{${key},`, `  title = {${title}},`, `  author = {${author}},`];
      if (year) lines.push(`  year = {${year}},`);
      if (publisher) lines.push(`  publisher = {${publisher}},`);
      if (city) lines.push(`  address = {${city}},`);
      if (edition) lines.push(`  edition = {${edition}},`);
      if (page) lines.push(`  pages = {${page}},`);
      if (url) lines.push(`  url = {${url}},`);
      lines.push('}');
      return lines.join('\n');
    }
    if (st === 'ris') {
      const lines = ['TY  - BOOK', `TI  - ${title}`, `AU  - ${author}`];
      if (year) lines.push(`PY  - ${year}`);
      if (publisher) lines.push(`PB  - ${publisher}`);
      if (city) lines.push(`CY  - ${city}`);
      if (edition) lines.push(`ET  - ${edition}`);
      if (page) lines.push(`SP  - ${page}`);
      if (url) lines.push(`UR  - ${url}`);
      lines.push('ER  - ');
      return lines.join('\n');
    }
    // Default: Arabic academic style
    const pubParts = [city, publisher].filter(Boolean).join(': ');
    const bits = [author, title];
    if (edition) bits.push(`ط ${edition}`);
    if (pubParts) bits.push(pubParts);
    if (year) bits.push(year);
    if (page) bits.push(`ص ${page}`);
    return bits.join('، ') + '.';
  }

  /* ---------- 7. التحليل الاستخلاصي غير المعتمد على AI ---------- */
  const STOPWORDS = new Set([
    'في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي',
    'الذين', 'كان', 'كانت', 'يكون', 'أن', 'ان', 'إن', 'او', 'أو', 'ثم', 'بل', 'لا', 'لم', 'لن',
    'قد', 'ما', 'هو', 'هي', 'هم', 'هن', 'نحن', 'انت', 'أنت', 'كل', 'بعض', 'غير', 'بين', 'عند',
    'قبل', 'بعد', 'حول', 'دون', 'حتى', 'مثل', 'كما', 'وهو', 'وهي', 'وفي', 'ومن', 'وعلى', 'فإن',
    'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were', 'have', 'has', 'not', 'but', 'into'
  ]);

  function analyzeDocumentText(rawText, opts) {
    const text = String(rawText || '').trim();
    const maxSentences = Math.max(2, Math.min(12, Number(opts && opts.maxSentences) || 5));
    if (!text) {
      return { words: 0, chars: 0, paragraphs: 0, readingMinutes: 0, headings: [], keywords: [], summarySentences: [] };
    }
    const wordsArr = text.match(/[\p{L}\p{N}]+/gu) || [];
    const words = wordsArr.length;
    const chars = text.length;
    const paragraphs = text.split(/\n{2,}/).map(s => s.trim()).filter(Boolean).length;
    const readingMinutes = Math.max(1, Math.ceil(words / 200));

    // Headings detection (Markdown # or Arabic chapter patterns)
    const headings = [];
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.length > 140) continue;
      if (/^#{1,4}\s+/.test(t)) headings.push(t.replace(/^#{1,4}\s+/, ''));
      else if (/^(?:الباب|الفصل|المبحث|المطلب|المقدمة|الخاتمة|التمهيد|فهرس)\s+\S+/.test(t) && t.length < 90) headings.push(t);
      if (headings.length >= 40) break;
    }

    const aiBr = root.MaktabatunaAiBranches || null;
    const normWord = (w) => {
      if (aiBr && typeof aiBr.normalizeAr === 'function') return aiBr.normalizeAr(w);
      return transformArabicText(w.toLowerCase(), { stripDiacritics: true, stripTatweel: true, normalizeAlef: true, normalizeYeh: true });
    };

    // Frequency-weighted keywords
    const freq = new Map();
    for (const w of wordsArr) {
      const norm = normWord(w);
      if (norm.length < 3 || STOPWORDS.has(norm) || /^\d+$/.test(norm)) continue;
      freq.set(norm, (freq.get(norm) || 0) + 1);
    }
    const keywords = [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([term, count]) => ({ term, count }));

    // Extractive sentence scoring (reuses shared branch engine when available)
    let summarySentences = [];
    if (aiBr && typeof aiBr.extractKeySentences === 'function') {
      summarySentences = aiBr.extractKeySentences(text, maxSentences).map(x => x.text);
    } else {
      const topSet = new Set(keywords.slice(0, 10).map(k => k.term));
      const sentences = text
        .split(/(?<=[.!?؟؛\n])\s+/)
        .map(s => s.replace(/\s+/g, ' ').trim())
        .filter(s => s.length >= 35 && s.length <= 360);
      const scored = sentences.map((sent, idx) => {
        const sw = (sent.match(/[\p{L}\p{N}]+/gu) || []).map(normWord);
        let hits = 0;
        const seen = new Set();
        for (const t of sw) {
          if (topSet.has(t) && !seen.has(t)) { seen.add(t); hits++; }
        }
        const posBoost = idx < 3 ? 1.5 : 0;
        return { sent, idx, score: hits + posBoost };
      });
      summarySentences = scored
        .sort((a, b) => b.score - a.score)
        .slice(0, maxSentences)
        .sort((a, b) => a.idx - b.idx)
        .map(x => x.sent);
    }

    return { words, chars, paragraphs, readingMinutes, headings, keywords, summarySentences };
  }

  /* ---------- 8. إدارة حالة الأدوات وتمرير المخرجات (Artifacts Bus) ---------- */
  const memArtifacts = new Map(); // id -> { id, name, mime, bytes, blob, sourceTool, meta, ts }
  let activeJob = null;

  function loadState() {
    try {
      if (typeof localStorage === 'undefined') return { favorites: [], counts: {}, history: [] };
      const raw = JSON.parse(localStorage.getItem(STATE_KEY) || '{}');
      return {
        favorites: Array.isArray(raw.favorites) ? raw.favorites : [],
        counts: (raw.counts && typeof raw.counts === 'object') ? raw.counts : {},
        history: Array.isArray(raw.history) ? raw.history.slice(0, MAX_HISTORY) : []
      };
    } catch (_) {
      return { favorites: [], counts: {}, history: [] };
    }
  }

  function saveState(st) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STATE_KEY, JSON.stringify({
          favorites: st.favorites,
          counts: st.counts,
          history: st.history.slice(0, MAX_HISTORY)
        }));
      }
    } catch (_) {}
  }

  function toggleFavorite(toolId) {
    const st = loadState();
    const idx = st.favorites.indexOf(toolId);
    if (idx >= 0) st.favorites.splice(idx, 1);
    else st.favorites.push(toolId);
    saveState(st);
    return st.favorites.includes(toolId);
  }

  function recordRun(toolId, info) {
    const st = loadState();
    st.counts[toolId] = (Number(st.counts[toolId]) || 0) + 1;
    st.history.unshift({
      toolId,
      name: String(info && info.name || ''),
      status: String(info && info.status || 'ok'),
      size: Number(info && info.size) || 0,
      summary: String(info && info.summary || '').slice(0, 140),
      ts: Date.now()
    });
    saveState(st);
    return st;
  }

  function putArtifact(data) {
    const id = 'art_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
    const entry = {
      id,
      name: sanitizeFileName(data.name || 'output'),
      mime: String(data.mime || 'application/octet-stream'),
      bytes: data.bytes instanceof Uint8Array ? data.bytes : null,
      text: typeof data.text === 'string' ? data.text : null,
      blob: data.blob || (data.bytes ? new Blob([data.bytes], { type: data.mime || 'application/octet-stream' }) : (typeof data.text === 'string' ? new Blob([data.text], { type: (data.mime || 'text/plain') + ';charset=utf-8' }) : null)),
      size: data.bytes ? data.bytes.byteLength : (typeof data.text === 'string' ? data.text.length : (data.blob ? data.blob.size : 0)),
      sourceTool: String(data.sourceTool || ''),
      meta: data.meta || {},
      ts: Date.now()
    };
    memArtifacts.set(id, entry);
    // Keep memory bounded
    if (memArtifacts.size > MAX_ARTIFACTS) {
      const oldest = [...memArtifacts.keys()][0];
      memArtifacts.delete(oldest);
    }
    return entry;
  }

  function getArtifact(id) {
    return memArtifacts.get(id) || null;
  }

  function removeArtifact(id) {
    return memArtifacts.delete(id);
  }

  function beginJob(toolId) {
    if (activeJob && activeJob.controller) {
      try { activeJob.controller.abort(); } catch (_) {}
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : { signal: { aborted: false }, abort() { this.aborted = true; } };
    activeJob = { toolId, controller, startedAt: Date.now() };
    return controller;
  }

  function cancelActiveJob() {
    if (activeJob && activeJob.controller) {
      try { activeJob.controller.abort(); } catch (_) {}
      activeJob = null;
      return true;
    }
    return false;
  }

  function endJob() {
    activeJob = null;
  }

  function downloadArtifact(art) {
    if (!art || !art.blob || typeof document === 'undefined') return false;
    if (typeof root.downloadBlob === 'function') {
      root.downloadBlob(art.blob, art.name);
      return true;
    }
    const url = URL.createObjectURL(art.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sanitizeFileName(art.name);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    return true;
  }

  const api = {
    STATE_KEY,
    sanitizeFileName,
    stripExt,
    verifyMagicBytes,
    parsePageRanges,
    splitGroups,
    computeBookletPairs,
    diffLines,
    toArabicDigits,
    toWesternDigits,
    transformArabicText,
    formatCitation,
    analyzeDocumentText,
    loadState,
    saveState,
    toggleFavorite,
    recordRun,
    putArtifact,
    getArtifact,
    removeArtifact,
    beginJob,
    cancelActiveJob,
    endJob,
    downloadArtifact
  };

  root.MaktabatunaToolPipeline = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
