/* =====================================================================
   مكتبتنا — طبقة التخزين المستقلة وفهرسة الهوامش والتصحيحات اليدوية
   تستخدم قاعدة IndexedDB مستقلة (maktabatuna-footnotes-v1) دون المساس
   بقاعدة abl-local-library الإصدار 2 أو مخزن externalPages نهائياً.
   لا تخزّن نصوص الكتب الكاملة مرة أخرى — تحفظ المراجع والإزاحات والقرارات فقط.
   ===================================================================== */
(function (root) {
  'use strict';

  const DB_NAME = 'maktabatuna-footnotes-v1';
  const DB_VERSION = 1;
  const MAX_SEARCH_TERMS = 120000;
  const MAX_HITS_PER_TERM = 600;

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtN = n => Number(n || 0).toLocaleString('en-US');

  const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const txDone = t => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('abort')); });

  const state = {
    db: null,
    ready: false,
    books: new Map(),      // bookKey -> summary
    overrides: new Map(),  // `${bookKey}|${page}` -> override object
    fnIndex: new Map(),    // token -> Array<{ bookKey, page, label, type, snippet }>
    job: {
      status: 'idle',      // idle | running | paused | completed | stopped
      totalBooks: 0,
      scannedBooks: 0,
      skippedBooks: 0,
      booksWithFn: 0,
      booksUncertain: 0,
      pagesAnalyzed: 0,
      fnFound: 0,
      uncertainPages: 0,
      errors: 0,
      startedAt: 0,
      finishedAt: 0,
      currentBook: '',
      paused: false,
      cancelled: false,
      errorLog: []
    },
    memFallback: false
  };

  function ovId(bookKey, page) {
    return `${bookKey}|${page}`;
  }

  function openFnDB() {
    if (typeof indexedDB === 'undefined') {
      state.memFallback = true;
      return Promise.resolve(null);
    }
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, DB_VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('books')) {
          d.createObjectStore('books', { keyPath: 'bookKey' });
        }
        if (!d.objectStoreNames.contains('pages')) {
          const ps = d.createObjectStore('pages', { keyPath: 'id' });
          ps.createIndex('bookKey', 'bookKey');
        }
        if (!d.objectStoreNames.contains('overrides')) {
          const os = d.createObjectStore('overrides', { keyPath: 'id' });
          os.createIndex('bookKey', 'bookKey');
        }
        if (!d.objectStoreNames.contains('search_idx')) {
          d.createObjectStore('search_idx', { keyPath: 'bookKey' });
        }
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }

  function normTokens(text) {
    const F = root.MaktabatunaFormats;
    const norm = F
      ? F.normalizeArabic(text, 'search_smart')
      : String(text ?? '')
          .replace(/[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
          .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
          .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
    if (!norm) return [];
    const seen = new Set();
    const out = [];
    for (const t of norm.split(/\s+/)) {
      if (t.length < 2 || t.length > 36 || seen.has(t)) continue;
      seen.add(t);
      out.push(t);
    }
    return out;
  }

  function indexPageFootnotes(bookKey, page, label, pageRes, rawText) {
    const entries = [];
    if (!pageRes || !pageRes.hasFootnotes || !Array.isArray(pageRes.items)) return entries;
    const fnTextBase = pageRes.fnText || '';
    for (let i = 0; i < pageRes.items.length; i++) {
      const it = pageRes.items[i];
      const txt = (it.rawText || (fnTextBase ? fnTextBase.slice(it.startOffset || 0, it.endOffset || 0) : '')).trim();
      if (!txt || txt.length < 2) continue;
      const snip = txt.slice(0, 180);
      const toks = normTokens(txt);
      if (!toks.length) continue;
      entries.push({
        page,
        label: String(label || page),
        fnIndex: i,
        fnLabel: String(it.label || (i + 1)),
        type: it.type || 'footnote',
        snip,
        toks
      });
    }
    return entries;
  }

  function mergeBookFnIndexIntoMemory(bookKey, entries) {
    // احذف المدخلات القديمة لهذا الكتاب لتفادي التكرار عند إعادة الفهرسة
    for (const [tok, list] of state.fnIndex) {
      const filtered = list.filter(x => x.bookKey !== bookKey);
      if (filtered.length) state.fnIndex.set(tok, filtered);
      else state.fnIndex.delete(tok);
    }
    if (!Array.isArray(entries) || !entries.length) return;
    for (const en of entries) {
      for (const tok of en.toks) {
        let arr = state.fnIndex.get(tok);
        if (!arr) {
          if (state.fnIndex.size >= MAX_SEARCH_TERMS) continue;
          arr = [];
          state.fnIndex.set(tok, arr);
        }
        if (arr.length < MAX_HITS_PER_TERM) {
          arr.push({
            bookKey,
            page: en.page,
            label: en.label,
            fnIndex: en.fnIndex,
            fnLabel: en.fnLabel,
            type: en.type,
            snip: en.snip
          });
        }
      }
    }
  }

  async function init() {
    if (state.ready) return;
    try {
      state.db = await openFnDB();
      if (state.db) {
        const tx = state.db.transaction(['books', 'overrides', 'search_idx'], 'readonly');
        const [books, ovs, sidxs] = await Promise.all([
          reqP(tx.objectStore('books').getAll()),
          reqP(tx.objectStore('overrides').getAll()),
          reqP(tx.objectStore('search_idx').getAll())
        ]);
        for (const b of (books || [])) state.books.set(b.bookKey, b);
        for (const o of (ovs || [])) state.overrides.set(o.id, o);
        for (const si of (sidxs || [])) mergeBookFnIndexIntoMemory(si.bookKey, si.entries || []);
      }
    } catch (err) {
      console.warn('footnote-store init fallback', err);
      state.memFallback = true;
    }
    state.ready = true;
    renderDashboard();
  }

  function getOverride(bookKey, page) {
    return state.overrides.get(ovId(bookKey, page)) || null;
  }

  function getBookOverrides(bookKey) {
    const out = new Map();
    const prefix = bookKey + '|';
    for (const [k, v] of state.overrides) {
      if (k.startsWith(prefix)) out.set(Number(v.page), v);
    }
    return out;
  }

  async function saveOverride(bookKey, page, overrideData) {
    if (!bookKey || !Number.isFinite(Number(page))) return null;
    const p = Number(page);
    const id = ovId(bookKey, p);
    const rec = {
      id,
      bookKey,
      page: p,
      ...overrideData,
      updatedAt: Date.now()
    };
    state.overrides.set(id, rec);
    if (state.db) {
      const tx = state.db.transaction('overrides', 'readwrite');
      tx.objectStore('overrides').put(rec);
      await txDone(tx);
    }
    return rec;
  }

  async function deleteOverride(bookKey, page) {
    const id = ovId(bookKey, Number(page));
    state.overrides.delete(id);
    if (state.db) {
      const tx = state.db.transaction('overrides', 'readwrite');
      tx.objectStore('overrides').delete(id);
      await txDone(tx);
    }
  }

  async function getPageAnalysis(bookKey, page) {
    if (!state.db) return null;
    try {
      const tx = state.db.transaction('pages', 'readonly');
      return await reqP(tx.objectStore('pages').get(ovId(bookKey, Number(page)))) || null;
    } catch (_) {
      return null;
    }
  }

  async function saveBookAnalysis(summary, pageSummaries, searchEntries) {
    state.books.set(summary.bookKey, summary);
    mergeBookFnIndexIntoMemory(summary.bookKey, searchEntries);
    if (!state.db) return;
    const tx = state.db.transaction(['books', 'pages', 'search_idx'], 'readwrite');
    tx.objectStore('books').put(summary);
    const ps = tx.objectStore('pages');
    for (const pg of pageSummaries) {
      ps.put({ ...pg, id: ovId(summary.bookKey, pg.page), bookKey: summary.bookKey });
    }
    tx.objectStore('search_idx').put({ bookKey: summary.bookKey, entries: searchEntries });
    await txDone(tx);
  }

  function buildSearchEntriesFromPages(bookKey, pages, pageSummaries) {
    const entries = [];
    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i];
      const ps = pageSummaries[i];
      if (!ps || !ps.hasFootnotes || !Array.isArray(ps.items) || !ps.items.length) continue;
      const text = String(pg.text || '');
      const structNotes = Array.isArray(pg.footnotes) ? pg.footnotes : null;
      for (let j = 0; j < ps.items.length; j++) {
        const it = ps.items[j];
        let raw = '';
        if (structNotes && structNotes[j]) {
          raw = typeof structNotes[j] === 'string' ? structNotes[j] : String(structNotes[j].text || '');
        } else if (it.endOffset > it.startOffset && it.endOffset <= text.length) {
          raw = text.slice(it.startOffset, it.endOffset);
        }
        raw = raw.trim();
        if (!raw || raw.length < 2) continue;
        const toks = normTokens(raw);
        if (!toks.length) continue;
        entries.push({
          page: pg.page,
          label: String(pg.label || pg.page),
          fnIndex: j,
          fnLabel: String(it.label || (j + 1)),
          type: it.type || 'footnote',
          snip: raw.slice(0, 180),
          toks
        });
      }
    }
    return entries;
  }

  /**
   * تحليل وحفظ كتاب واحد (متاح عند فتح الكتاب أو ضمن دفعات الفهرسة).
   */
  async function analyzeSingleBook(meta, pages, opts = {}) {
    const E = root.MaktabatunaFootnoteEngine;
    if (!E || !meta || !Array.isArray(pages) || !pages.length) return null;
    const overrides = getBookOverrides(meta.key);
    const { summary, pages: pageSummaries } = E.analyzeBookPages(meta, pages, { overrides });
    const searchEntries = buildSearchEntriesFromPages(meta.key, pages, pageSummaries);
    await saveBookAnalysis(summary, pageSummaries, searchEntries);
    return { summary, pages: pageSummaries, searchEntries };
  }

  /**
   * البحث في فهرس الهوامش المستقل (لا يكرر النص ولا يضاعف نتائج الصفحة الواحدة).
   */
  function searchFootnotes(query, opts = {}) {
    const terms = normTokens(query);
    if (!terms.length) return [];
    const allowed = opts.allowed || null;
    const wantTypes = Array.isArray(opts.types) && opts.types.length ? new Set(opts.types) : null;
    const first = state.fnIndex.get(terms[0]) || [];
    if (!first.length) return [];
    const termSets = terms.slice(1).map(t => {
      const arr = state.fnIndex.get(t) || [];
      return new Set(arr.map(x => `${x.bookKey}|${x.page}|${x.fnIndex}`));
    });
    const out = [];
    const seenPageFn = new Set();
    for (const hit of first) {
      if (allowed && !allowed.has(hit.bookKey)) continue;
      if (wantTypes && !wantTypes.has(hit.type)) continue;
      const key = `${hit.bookKey}|${hit.page}|${hit.fnIndex}`;
      if (seenPageFn.has(key)) continue;
      if (termSets.every(s => s.has(key))) {
        seenPageFn.add(key);
        out.push(hit);
      }
      if (out.length >= (opts.limit || 200)) break;
    }
    return out;
  }

  async function waitWhilePaused() {
    while (state.job.paused && !state.job.cancelled) {
      await new Promise(r => setTimeout(r, 160));
    }
  }

  /**
   * فهرسة تدريجية قابلة للإيقاف والاستئناف عبر جميع كتب المكتبة (دون تحميلها معاً في الذاكرة!).
   */
  async function runBatchAnalysis(opts = {}) {
    if (state.job.status === 'running') return;
    await init();
    const E = root.MaktabatunaFootnoteEngine;
    if (!E) return;
    const books = (typeof S !== 'undefined' && Array.isArray(S.booksArr)) ? S.booksArr.slice() : [];
    const force = Boolean(opts.force);
    const j = state.job;
    j.status = 'running';
    j.totalBooks = books.length;
    j.scannedBooks = 0;
    j.skippedBooks = 0;
    j.booksWithFn = 0;
    j.booksUncertain = 0;
    j.pagesAnalyzed = 0;
    j.fnFound = 0;
    j.uncertainPages = 0;
    j.errors = 0;
    j.startedAt = Date.now();
    j.finishedAt = 0;
    j.currentBook = '';
    j.paused = false;
    j.cancelled = false;
    j.errorLog = [];
    renderDashboard();

    for (let i = 0; i < books.length; i++) {
      await waitWhilePaused();
      if (j.cancelled) break;
      const m = books[i];
      j.currentBook = m.title || m.key;
      const existing = state.books.get(m.key);
      if (!force && existing && existing.detectorVersion === E.DETECTOR_VERSION && existing.fingerprint === (m.fingerprint || '') && existing.totalPages > 0) {
        j.skippedBooks++;
        j.scannedBooks++;
        if (existing.status === 'yes') j.booksWithFn++;
        else if (existing.status === 'uncertain') j.booksUncertain++;
        j.pagesAnalyzed += existing.totalPages || 0;
        j.fnFound += existing.fnCount || 0;
        j.uncertainPages += (existing.reviewPages || []).length;
        renderDashboard();
        continue;
      }

      try {
        if (typeof getBookPages !== 'function') throw new Error('دالة قراءة الصفحات غير متاحة');
        const bp = await getBookPages(m.key);
        const pages = bp && Array.isArray(bp.list) ? bp.list : [];
        if (pages.length) {
          const res = await analyzeSingleBook(m, pages);
          if (res?.summary) {
            const sm = res.summary;
            if (sm.status === 'yes') j.booksWithFn++;
            else if (sm.status === 'uncertain') j.booksUncertain++;
            j.pagesAnalyzed += sm.totalPages || 0;
            j.fnFound += sm.fnCount || 0;
            j.uncertainPages += (sm.reviewPages || []).length;
          }
        }
      } catch (err) {
        j.errors++;
        if (j.errorLog.length < 30) j.errorLog.push({ key: m.key, title: m.title || m.key, msg: err?.message || String(err) });
      }
      j.scannedBooks++;
      renderDashboard();
      await new Promise(r => setTimeout(r, 0)); // تحرير الخيط الرئيسي للحفاظ على سلاسة القارئ
    }

    j.finishedAt = Date.now();
    j.currentBook = '';
    j.status = j.cancelled ? 'stopped' : 'completed';
    renderDashboard();
    if (typeof toast === 'function') {
      toast(j.cancelled ? 'أُوقف تحليل الهوامش مؤقتاً' : `اكتمل تحليل الهوامش: ${fmtN(j.booksWithFn)} كتاب يحتوي هوامش (${fmtN(j.fnFound)} حاشية)`);
    }
  }

  function getAggregateStats() {
    let booksCount = state.books.size;
    let withFn = 0, uncertain = 0, noFn = 0, pages = 0, fnTotal = 0, reviewPages = 0;
    for (const sm of state.books.values()) {
      if (sm.status === 'yes') withFn++;
      else if (sm.status === 'uncertain') uncertain++;
      else noFn++;
      pages += sm.totalPages || 0;
      fnTotal += sm.fnCount || 0;
      reviewPages += (sm.reviewPages || []).length;
    }
    return { booksCount, withFn, uncertain, noFn, pages, fnTotal, reviewPages, overridesCount: state.overrides.size };
  }

  function ensureDashboardHost() {
    const idxView = document.getElementById('v-index');
    if (!idxView) return null;
    let host = document.getElementById('mpFootnotesHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'mpFootnotesHost';
      host.className = 'card';
      host.style.marginTop = '12px';
      if (typeof window.insertIndexCard === 'function') window.insertIndexCard(host, 5);
      else idxView.appendChild(host);
    }
    return host;
  }

  function renderDashboard() {
    const host = ensureDashboardHost();
    if (!host) return;
    const agg = getAggregateStats();
    const j = state.job;
    const elapsedSec = j.startedAt ? Math.max(0.1, ((j.finishedAt || Date.now()) - j.startedAt) / 1000) : 0;
    const speed = (j.status === 'running' || j.finishedAt) && elapsedSec > 0 ? (j.pagesAnalyzed / elapsedSec).toFixed(1) : '0';
    const pct = j.totalBooks ? Math.min(100, Math.round((j.scannedBooks / j.totalBooks) * 100)) : (agg.booksCount ? 100 : 0);
    const eta = j.status === 'running' && j.scannedBooks > 0 && j.totalBooks > j.scannedBooks
      ? Math.round((elapsedSec / j.scannedBooks) * (j.totalBooks - j.scannedBooks)) + ' ث'
      : '—';

    const statusTxt = j.status === 'running'
      ? (j.paused ? 'متوقف مؤقتاً' : `جارٍ التحليل: ${esc(j.currentBook)}`)
      : j.status === 'completed' ? 'اكتمل التحليل'
      : j.status === 'stopped' ? 'أُوقف قبل الإكمال'
      : 'جاهز للتحليل المحلي';

    host.innerHTML = `
      <h2>٥. محرك اكتشاف الهوامش العربية (محلي)</h2>
      <p class="mute small">يفحص الكتب تدريجياً في طبقة فهرسة مستقلة (<code>maktabatuna-footnotes-v1</code>) دون تعديل ملفات الكتب الأصلية أو مخطط قاعدة البيانات الأساسية <code>abl-local-library</code> v2.</p>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin:10px 0">
        <button type="button" id="fnRunScan" class="pri"${j.status === 'running' ? ' disabled' : ''}>تحليل الكتب الجديدة</button>
        <button type="button" id="fnForceScan"${j.status === 'running' ? ' disabled' : ''}>إعادة تحليل الكل</button>
        <button type="button" id="fnPauseScan"${j.status !== 'running' ? ' disabled' : ''}>${j.paused ? 'استئناف' : 'إيقاف مؤقت'}</button>
        <button type="button" id="fnStopScan" class="danger"${j.status !== 'running' ? ' disabled' : ''}>إيقاف</button>
      </div>
      <div class="bar" style="margin:6px 0"><i style="width:${pct}%"></i></div>
      <div class="small mute" style="margin-bottom:10px">الحالة: <b>${statusTxt}</b> · السرعة: <b>${speed}</b> صفحة/ث · الوقت المتبقي: <b>${eta}</b></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px">
        <div class="statbox"><b>${fmtN(agg.booksCount)}</b><span>كتاب مصنّف</span></div>
        <div class="statbox"><b>${fmtN(agg.withFn)}</b><span>كتاب به هوامش</span></div>
        <div class="statbox"><b>${fmtN(agg.pages)}</b><span>صفحة محلّلة</span></div>
        <div class="statbox"><b>${fmtN(agg.fnTotal)}</b><span>حاشية مكتشفة</span></div>
        <div class="statbox"><b>${fmtN(agg.reviewPages)}</b><span>صفحة غير مؤكدة</span></div>
        <div class="statbox"><b>${fmtN(agg.overridesCount)}</b><span>تصحيح يدوي محفوظ</span></div>
        <div class="statbox"><b>${fmtN(j.errors)}</b><span>أخطاء القراءة</span></div>
      </div>
    `;

    host.querySelector('#fnRunScan')?.addEventListener('click', () => runBatchAnalysis({ force: false }));
    host.querySelector('#fnForceScan')?.addEventListener('click', () => runBatchAnalysis({ force: true }));
    host.querySelector('#fnPauseScan')?.addEventListener('click', () => { state.job.paused = !state.job.paused; renderDashboard(); });
    host.querySelector('#fnStopScan')?.addEventListener('click', () => { state.job.cancelled = true; state.job.paused = false; });
  }

  function getBackupPayload() {
    return {
      detectorVersion: root.MaktabatunaFootnoteEngine?.DETECTOR_VERSION || '1.0.0',
      books: [...state.books.values()],
      overrides: [...state.overrides.values()]
    };
  }

  async function restoreBackupPayload(payload) {
    const rep = { fnBooksRestored: 0, fnOverridesRestored: 0 };
    if (!payload || typeof payload !== 'object') return rep;
    await init();
    if (Array.isArray(payload.books)) {
      for (const b of payload.books) {
        if (!b || typeof b.bookKey !== 'string') continue;
        state.books.set(b.bookKey, b);
        if (state.db) {
          const tx = state.db.transaction('books', 'readwrite');
          tx.objectStore('books').put(b);
          await txDone(tx);
        }
        rep.fnBooksRestored++;
      }
    }
    if (Array.isArray(payload.overrides)) {
      for (const o of payload.overrides) {
        if (!o || typeof o.bookKey !== 'string' || !Number.isFinite(Number(o.page))) continue;
        const id = ovId(o.bookKey, Number(o.page));
        const rec = { ...o, id, page: Number(o.page) };
        state.overrides.set(id, rec);
        if (state.db) {
          const tx = state.db.transaction('overrides', 'readwrite');
          tx.objectStore('overrides').put(rec);
          await txDone(tx);
        }
        rep.fnOverridesRestored++;
      }
    }
    renderDashboard();
    return rep;
  }

  root.MaktabatunaFootnoteStore = {
    DB_NAME,
    init,
    getOverride,
    getBookOverrides,
    saveOverride,
    deleteOverride,
    getPageAnalysis,
    analyzeSingleBook,
    runBatchAnalysis,
    searchFootnotes,
    getAggregateStats,
    getBookSummary: key => state.books.get(key) || null,
    getJob: () => ({ ...state.job }),
    getBackupPayload,
    restoreBackupPayload,
    renderDashboard
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { init(); });
    else init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
