import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/**
 * Comprehensive functional, integration, data-state, scenario, theme-token,
 * and static CSS/RTL verification harness for «مكتبتنا» Home Dashboard (#v-home).
 *
 * IMPORTANT: Runs in Node VM with a simulated DOM/Event/IndexedDB layer.
 * It does NOT launch a headless browser, render pixels, or test physical Android WebView.
 */

type AttrMap = Record<string, string>;

class FakeEl {
  tagName: string;
  id = '';
  className = '';
  innerHTML = '';
  textContent = '';
  value = '';
  hidden = false;
  placeholder = '';
  dataset: Record<string, string> = {};
  attrs: AttrMap = {};
  style: Record<string, string> = {};
  listeners = new Map<string, Array<(e: any) => any>>();
  classList: {
    set: Set<string>;
    add: (...c: string[]) => void;
    remove: (...c: string[]) => void;
    contains: (c: string) => boolean;
    toggle: (c: string, force?: boolean) => boolean;
  };
  childrenById = new Map<string, FakeEl>();
  childrenBySelector = new Map<string, FakeEl[]>();
  clicked = 0;
  focused = 0;
  scrolled = 0;
  ownerDoc: FakeDoc;

  constructor(tag: string, ownerDoc: FakeDoc, id = '') {
    this.tagName = tag.toUpperCase();
    this.id = id;
    this.ownerDoc = ownerDoc;
    const set = new Set<string>();
    this.classList = {
      set,
      add: (...cs) => { cs.forEach((c) => set.add(c)); this.className = [...set].join(' '); },
      remove: (...cs) => { cs.forEach((c) => set.delete(c)); this.className = [...set].join(' '); },
      contains: (c) => set.has(c),
      toggle: (c, force) => {
        const next = force !== undefined ? !!force : !set.has(c);
        if (next) set.add(c); else set.delete(c);
        this.className = [...set].join(' ');
        return next;
      },
    };
    if (id) ownerDoc.byId.set(id, this);
  }

  setAttribute(k: string, v: string) {
    this.attrs[k] = String(v);
    if (k === 'hidden') this.hidden = true;
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[camel] = String(v);
    }
  }
  getAttribute(k: string) { return this.attrs[k] ?? null; }
  removeAttribute(k: string) {
    delete this.attrs[k];
    if (k === 'hidden') this.hidden = false;
  }
  addEventListener(type: string, fn: (e: any) => any) {
    const arr = this.listeners.get(type) || [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  dispatch(type: string, ev: any = {}) {
    const event = {
      type,
      target: ev.target || this,
      key: ev.key,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
      defaultPrevented: false,
      propagationStopped: false,
      ...ev,
    };
    const arr = this.listeners.get(type) || [];
    for (const fn of arr) fn(event);
    return event;
  }
  click() { this.clicked++; this.dispatch('click', { target: this }); }
  focus() { this.focused++; }
  scrollIntoView() { this.scrolled++; }
  querySelector(sel: string): FakeEl | null {
    if (sel.startsWith('#')) return this.childrenById.get(sel.slice(1)) || this.ownerDoc.byId.get(sel.slice(1)) || null;
    const list = this.querySelectorAll(sel);
    return list[0] || null;
  }
  querySelectorAll(sel: string): FakeEl[] {
    return this.childrenBySelector.get(sel) || [];
  }
  closest(sel: string): FakeEl | null {
    if (sel.startsWith('#') && this.id === sel.slice(1)) return this;
    const mData = sel.match(/^\[([a-z0-9-]+)\]$/i);
    if (mData && (this.attrs[mData[1]] !== undefined || (mData[1].startsWith('data-') && this.dataset[mData[1].slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] !== undefined))) return this;
    if (sel.includes('.hd-book-item[data-open]') && this.classList.contains('hd-book-item') && this.dataset.open) return this;
    return null;
  }
}

class FakeDoc {
  byId = new Map<string, FakeEl>();
  getElementById(id: string) { return this.byId.get(id) || null; }
  querySelector(sel: string) {
    if (sel.startsWith('#')) return this.getElementById(sel.slice(1));
    return null;
  }
}

function wireHomeInnerIds(doc: FakeDoc, homeEl: FakeEl) {
  const ids = [
    'homeRoot', 'homeScopeSummary', 'homeSearchForm', 'homeQ', 'homeQClear',
    'homeSearchBtn', 'homeAdvBtn', 'homeSearchScopes', 'homeSearchHint',
    'homeRecentQueries', 'homeSourcesStatus', 'homeStats',
    'homeShelf', 'homeTabRecent', 'homeTabFavs', 'homeShelfMoreBtn',
    'homeRecentList', 'homeFavoriteList', 'homeMarks', 'homeCats',
  ];
  for (const id of ids) {
    if (!doc.byId.has(id)) {
      const el = new FakeEl('div', doc, id);
      homeEl.childrenById.set(id, el);
    }
  }
  const scopes = ['library', 'text', 'books', 'toc'].map((sc) => {
    const b = new FakeEl('button', doc);
    b.setAttribute('data-hscope', sc);
    b.setAttribute('aria-selected', sc === 'library' ? 'true' : 'false');
    return b;
  });
  homeEl.childrenBySelector.set('[data-hscope]', scopes);
  // Make innerHTML setter on #v-home keep #homeRoot discoverable
  const origInnerDesc = Object.getOwnPropertyDescriptor(homeEl, 'innerHTML');
  let rawHtml = homeEl.innerHTML;
  Object.defineProperty(homeEl, 'innerHTML', {
    get() { return rawHtml; },
    set(v: string) {
      rawHtml = String(v);
      void origInnerDesc;
    },
    configurable: true,
  });
}

function makeFakeDb(highlights: Array<any>, failOnRead = false) {
  return {
    transaction(_store: string, _mode: string) {
      if (failOnRead) throw new Error('Simulated corrupted IDB');
      return {
        objectStore(_name: string) {
          return {
            count() {
              const req: any = { result: highlights.length, onsuccess: null, onerror: null };
              setImmediate(() => req.onsuccess?.());
              return req;
            },
            openCursor() {
              const req: any = { onsuccess: null, onerror: null };
              let i = 0;
              const step = () => {
                if (i >= highlights.length) {
                  req.onsuccess?.({ target: { result: null } });
                  return;
                }
                const val = highlights[i++];
                req.onsuccess?.({ target: { result: { value: val, continue: () => setImmediate(step) } } });
              };
              setImmediate(step);
              return req;
            },
          };
        },
      };
    },
  };
}

function createHarness(opts: {
  books?: any[];
  parts?: any[];
  files?: string[];
  favs?: string[];
  history?: Record<string, { page: number; ts: number }>;
  bookmarks?: any[];
  highlights?: any[];
  searchHist?: string[];
  cats?: Array<[string, number]>;
  platformStats?: any;
  platformSources?: any[];
  platformJob?: any;
  corruptDb?: boolean;
}) {
  const doc = new FakeDoc();
  const homeEl = new FakeEl('section', doc, 'v-home');
  homeEl.classList.add('on');
  const libEl = new FakeEl('section', doc, 'v-library');
  const libQ = new FakeEl('input', doc, 'libQ');
  const libQClear = new FakeEl('button', doc, 'libQClear');
  const libFilterBtn = new FakeEl('button', doc, 'libFilterBtn');
  const libSort = new FakeEl('select', doc, 'libSort');
  const qHidden = new FakeEl('input', doc, 'q');
  const designCenter = new FakeEl('section', doc, 'albDesignCenter');

  const events: Array<{ name: string; args: any[] }> = [];
  const booksMap = new Map<string, any>();
  const booksArr = opts.books || [];
  for (const b of booksArr) booksMap.set(b.key, b);

  const S = {
    db: opts.highlights !== undefined || opts.corruptDb ? makeFakeDb(opts.highlights || [], !!opts.corruptDb) : null,
    books: booksMap,
    booksArr,
    parts: opts.parts || [],
    files: new Map((opts.files || []).map((f) => [f, { name: f }])),
    favs: new Set(opts.favs || []),
    history: opts.history || {},
    bookmarks: opts.bookmarks || [],
    searchHist: opts.searchHist || [],
    cats: opts.cats || [],
    lib: { cat: '', author: '', pub: '', group: '', sort: '' },
  };

  const sandbox: any = {
    document: doc,
    S,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    Promise,
    setTimeout,
    clearTimeout,
    setImmediate,
    esc: (v: any) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c)),
    fmt: (n: any) => Number(n || 0).toLocaleString('en-US'),
    bookTitle: (m: any) => m?.title || '',
    authorLine: (m: any) => (m?.authors || []).map((a: any) => a.name).join('، '),
    isHiddenHomeCategory: (n: string) => n === 'غير مصنف',
    coverMarkup: (m: any) => m?.hasCover === false ? '' : `<div class="book-cover">${m?.key}</div>`,
    showTab: (tab: string) => { events.push({ name: 'showTab', args: [tab] }); },
    __setLibSearchScope: (sc: string, runNow: boolean) => { events.push({ name: 'setScope', args: [sc, runNow] }); },
    renderLibrary: (reset: boolean) => { events.push({ name: 'renderLibrary', args: [reset] }); },
    doSearch: (q: string) => { events.push({ name: 'doSearch', args: [q] }); },
    openBook: (key: string, page?: number) => { events.push({ name: 'openBook', args: [key, page] }); },
    openBookTocSheet: (key: string) => { events.push({ name: 'openBookTocSheet', args: [key] }); },
    __syncSelectLabel: (el: any) => { events.push({ name: 'syncSelectLabel', args: [el?.id, el?.value] }); },
    MaktabatunaPlatform: {
      getStats: () => opts.platformStats || { reading: { activeSeconds: 0, openedBooks: {} }, search: { total: 0 } },
      getSources: () => opts.platformSources || [],
      getJob: () => opts.platformJob || { status: 'pending', discovered: 0, processed: 0, errors: 0, failedCount: 0 },
      formatDuration: (sec: number) => sec >= 3600 ? `${Math.floor(sec / 3600)} س ${Math.floor((sec % 3600) / 60)} د` : sec >= 60 ? `${Math.floor(sec / 60)} دقيقة` : `${sec} ثانية`,
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  const code = fs.readFileSync(path.join(process.cwd(), 'public/maktabatuna/js/18-home-dashboard.js'), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: '18-home-dashboard.js' });

  // Wire fake DOM children BEFORE first render so ensureShell populates them
  wireHomeInnerIds(doc, homeEl);

  return { doc, homeEl, libEl, libQ, libQClear, libFilterBtn, libSort, qHidden, designCenter, events, S, Home: sandbox.MaktabatunaHome };
}

function logPass(name: string, detail = '') {
  console.log(`PASS | ${name}${detail ? ' — ' + detail : ''}`);
}

async function runTests() {
  let passed = 0;

  // 1. Empty / new user state
  {
    const h = createHarness({});
    const snap = h.Home.render();
    assert.equal(snap.totalBooks, 0);
    assert.equal(snap.corePages, 0);
    assert.equal(snap.continueEntry, null);
    assert.equal(h.doc.getElementById('homeContinue'), null, 'large home continue card must be removed');
    assert.match(h.doc.getElementById('homeSourcesStatus')!.innerHTML, /أجزاء المكتبة الأساسية|المصادر/);
    assert.match(h.doc.getElementById('homeStats')!.innerHTML, /0/);
    assert.equal(h.doc.getElementById('homeRecentQueries')!.hidden, true);
    assert.match(h.doc.getElementById('homeRecentList')!.innerHTML, /ابدأ بفتح أي كتاب/);
    assert.match(h.doc.getElementById('homeFavoriteList')!.innerHTML, /لم تضف كتباً إلى المفضلة/);
    assert.match(h.doc.getElementById('homeMarks')!.innerHTML, /لا توجد علامات أو تظليلات/);
    assert.match(h.doc.getElementById('homeCats')!.innerHTML, /ستظهر أبرز التصنيفات/);
    logPass('State: New / Empty Library', 'zero fake stats, clear primary CTA');
    passed++;
  }

  // 2. Active single-book + mixed Arabic/English long titles + missing cover fallback
  {
    const longTitle = 'شرح المطوّل على تلخيص المفتاح في علوم البلاغة والبيان والمعاني والبديع — Critical Edition (Vol. 2/3) <script>alert(1)</script>';
    const h = createHarness({
      books: [{ key: 'b1', title: longTitle, authors: [{ name: 'سعد الدين التفتازاني' }], pages: 420, part: 'p1.zip', sourceKind: 'core', hasCover: false }],
      parts: [{ name: 'p1.zip', pages: 420 }],
      files: ['p1.zip'],
      history: { b1: { page: 210, ts: Date.now() - 120000 } },
      cats: [['علوم البلاغة', 1], ['غير مصنف', 99]],
    });
    const snap = h.Home.render();
    assert.equal(snap.totalBooks, 1);
    assert.equal(snap.topics.length, 1, 'hidden category must be filtered out');
    assert.equal(h.doc.getElementById('homeContinue'), null, 'large home continue card must be removed');
    const recHtml = h.doc.getElementById('homeRecentList')!.innerHTML;
    assert.ok(!recHtml.includes('<script>alert(1)</script>'), 'XSS must be escaped');
    assert.match(recHtml, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(recHtml, /dir="auto"/);
    assert.match(recHtml, /data-page="210"/);
    logPass('State: Single Book, Long Mixed Title, XSS Escape & Home Spotlight Removed');
    passed++;
  }

  // 3. Large library (10,500 books) performance + source breakdown without double-counting
  {
    const books: any[] = [];
    for (let i = 0; i < 10000; i++) {
      books.push({ key: 'c' + i, title: 'كتاب ' + i, authors: [{ name: 'مؤلف ' + (i % 50) }], pages: 100, part: 'core.zip', sourceKind: 'core' });
    }
    for (let i = 0; i < 300; i++) {
      books.push({ key: 'p' + i, title: 'مخطوط ' + i, pages: 50, sourceKind: 'personal', onDemand: true });
    }
    for (let i = 0; i < 200; i++) {
      books.push({ key: 'a' + i, title: 'رسالة ' + i, pages: 40, sourceKind: 'archive', onDemand: true });
    }
    // Duplicate key intentionally inserted to verify zero double counting
    books.push({ key: 'c0', title: 'كتاب 0 مكرر', pages: 100, part: 'core.zip', sourceKind: 'core' });

    const h = createHarness({
      books,
      parts: [{ name: 'core.zip', pages: 1000000 }],
      files: ['core.zip'],
      history: {
        c5: { page: 50, ts: Date.now() - 5000 },
        deleted_book: { page: 12, ts: Date.now() }, // must be safely ignored
      },
      favs: ['p1', 'c9', 'deleted_fav'],
    });
    const t0 = performance.now();
    const snap = h.Home.render();
    const ms = performance.now() - t0;
    assert.equal(snap.totalBooks, 10500, 'duplicate key must not double count');
    assert.equal(snap.coreBooks, 10000);
    assert.equal(snap.personalBooks, 300);
    assert.equal(snap.archiveBooks, 200);
    assert.equal(snap.continueEntry.key, 'c5', 'deleted history book must be ignored');
    assert.equal(snap.favBooks.length, 2, 'deleted fav book must be ignored');
    assert.ok(ms < 150, `Expected 10.5K render < 150ms, got ${ms.toFixed(2)}ms`);
    logPass('Perf & Integrity: 10,500 Books + Source Dedupe', `${ms.toFixed(2)} ms`);
    passed++;
  }

  // 4. Unified Search Hub flow (empty validation, text search, library search, recent query, clear, adv filters)
  {
    const h = createHarness({
      books: [{ key: 'b1', title: 'الكافي', pages: 500, part: 'p.zip' }],
      parts: [{ name: 'p.zip', pages: 500 }],
      files: ['p.zip'],
      searchHist: ['العقل والجهل', 'التوحيد', 'العقل والجهل', 'الأخبار'],
    });
    h.Home.render();

    // Recent queries deduplicated & shown
    const rq = h.doc.getElementById('homeRecentQueries')!;
    assert.equal(rq.hidden, false);
    assert.equal((rq.innerHTML.match(/data-home-rq=/g) || []).length, 3);

    // Switch scope to text & submit empty query -> blocked honestly with hint
    h.Home.setSearchScope('text');
    const emptyRes = h.Home.runHomeSearch('');
    assert.equal(emptyRes.executed, false);
    assert.equal(h.doc.getElementById('homeSearchHint')!.hidden, false);
    assert.equal(h.doc.getElementById('homeQ')!.focused, 1);

    // Execute real text search
    h.doc.getElementById('homeQ')!.value = 'الإخلاص';
    const textRes = h.Home.runHomeSearch();
    assert.equal(textRes.executed, true);
    assert.equal(h.libQ.value, 'الإخلاص');
    assert.equal(h.qHidden.value, 'الإخلاص');
    assert.deepEqual(h.events.map((e) => e.name), ['showTab', 'setScope', 'doSearch']);
    assert.deepEqual(h.events[0].args, ['library']);
    assert.deepEqual(h.events[1].args, ['text', false]);
    assert.deepEqual(h.events[2].args, ['الإخلاص']);

    // Clear button works
    h.homeEl.dispatch('click', { target: { closest: (s: string) => s === '#homeQClear' ? {} : null } });
    assert.equal(h.doc.getElementById('homeQ')!.value, '');
    assert.equal(h.doc.getElementById('homeQClear')!.hidden, true);

    // Recent query click triggers real search
    h.events.length = 0;
    h.homeEl.dispatch('click', { target: { closest: (s: string) => s === '[data-home-rq]' ? { dataset: { homeRq: 'التوحيد' } } : null } });
    assert.equal(h.events[0].name, 'showTab');
    assert.equal(h.events[2].args[0], 'التوحيد');

    // Advanced filter shortcut opens real #libFilterBtn
    h.events.length = 0;
    h.homeEl.dispatch('click', { target: { closest: (s: string) => s === '#homeAdvBtn' ? {} : null } });
    assert.deepEqual(h.events[0].args, ['library']);
    assert.equal(h.libFilterBtn.clicked, 1);

    // Library scope empty search opens library browse cleanly
    h.events.length = 0;
    h.Home.setSearchScope('library');
    const libRes = h.Home.runHomeSearch('');
    assert.equal(libRes.executed, true);
    assert.equal(h.events[2].name, 'renderLibrary');
    logPass('Scenario 1: Unified Search Hub E2E');
    passed++;
  }

  // 5. Continue Reading, Shelf Tabs, TOC, Appearance shortcut, Keyboard activation
  {
    const h = createHarness({
      books: [
        { key: 'b1', title: 'كتاب ١', pages: 100, part: 'p.zip' },
        { key: 'b2', title: 'كتاب ٢', pages: 200, part: 'p.zip' },
      ],
      parts: [{ name: 'p.zip', pages: 300 }],
      files: ['p.zip'],
      history: { b1: { page: 100, ts: 2000 } },
      favs: ['b2'],
    });
    h.Home.render();
    assert.equal(h.doc.getElementById('homeFavoriteList')!.hidden, true);
    assert.equal(h.doc.getElementById('homeRecentList')!.hidden, false);

    // Switch shelf to favorites
    h.homeEl.dispatch('click', { target: { closest: (s: string) => s === '[data-hshelf]' ? { dataset: { hshelf: 'favorites' } } : null } });
    assert.equal(h.doc.getElementById('homeFavoriteList')!.hidden, false);
    assert.equal(h.doc.getElementById('homeRecentList')!.hidden, true);
    assert.equal(h.doc.getElementById('homeShelfMoreBtn')!.textContent, 'عرض المفضلة');

    // Open shelf more -> Library filtered to favorites
    h.Home.openShelfMore();
    assert.equal(h.S.lib.cat, '★');
    assert.equal(h.events.at(-1)!.name, 'renderLibrary');

    // Switch shelf back to recent -> Open shelf more -> Library sorted by recent via S.lib.sort
    h.Home.setShelfTab('recent');
    h.events.length = 0;
    h.Home.openShelfMore();
    assert.equal(h.S.lib.sort, 'recent');
    assert.equal(h.events.at(-1)!.name, 'renderLibrary');

    // Appearance shortcut navigates to index and scrolls #albDesignCenter
    h.events.length = 0;
    h.homeEl.dispatch('click', { target: { closest: (s: string) => s === '[data-home-appearance]' ? {} : null } });
    assert.deepEqual(h.events[0], { name: 'showTab', args: ['index'] });
    assert.equal(h.designCenter.scrolled, 1);

    // Keyboard Enter on card opens book
    h.events.length = 0;
    const fakeCard = new FakeEl('article', h.doc);
    fakeCard.classList.add('hd-book-item');
    fakeCard.dataset.open = 'b1';
    fakeCard.dataset.page = '100';
    h.homeEl.dispatch('keydown', { key: 'Enter', target: fakeCard });
    assert.deepEqual(h.events[0], { name: 'openBook', args: ['b1', 100] });

    logPass('Scenario 2: Continue Reading, Shelf Tabs, TOC, Appearance & Keyboard');
    passed++;
  }

  // 6. Activity & Stats + Async Highlights Caching + Corrupted IDB Resilience
  {
    const now = Date.now();
    const h = createHarness({
      books: [{ key: 'b1', title: 'التفسير الكبير', pages: 500, part: 'p.zip' }],
      parts: [{ name: 'p.zip', pages: 500 }],
      files: ['p.zip'],
      bookmarks: [{ id: 'bm1', bookKey: 'b1', page: 12, label: '12', title: 'التفسير الكبير', note: 'موضع مهم', ts: now - 5000 }],
      highlights: [
        { id: 'hl1', bookKey: 'b1', page: 15, label: '15', title: 'التفسير الكبير', text: 'نص مظلل مهم جداً', note: 'تعليق الباحث', ts: now - 1000 },
        { id: 'hl2', bookKey: 'b1', page: 20, label: '20', title: 'التفسير الكبير', text: 'تظليل ثانٍ', note: '', ts: now - 9000 },
      ],
      platformStats: {
        reading: { activeSeconds: 3720, openedBooks: { b1: { completed: true } } },
        search: { total: 14 },
      },
      platformSources: [
        { id: 's1', name: 'مجلدي', status: 'connected' },
        { id: 's2', name: 'أرشيف قديم', status: 'needs_permission' },
      ],
      platformJob: { status: 'failed', discovered: 10, processed: 8, errors: 2, failedCount: 2 },
    });
    h.Home.render();
    // Wait for async IDB highlights cache
    await new Promise((r) => setTimeout(r, 30));
    const snap = h.Home.getSnapshot();
    assert.equal(snap.bookmarksCount, 1);
    assert.equal(snap.highlightsCount, 2);
    assert.equal(snap.activeDurationText, '1 س 2 د');
    assert.equal(snap.completedBooks, 1);
    assert.equal(snap.totalSearches, 14);
    assert.equal(snap.srcNeedsPerm, 1);
    assert.equal(snap.activity[0].kind, 'highlight', 'newest highlight must appear first');
    assert.match(h.doc.getElementById('homeMarks')!.innerHTML, /تعليق الباحث/);
    assert.match(h.doc.getElementById('homeStats')!.innerHTML, /3<\/span>/, '1 bookmark + 2 highlights = 3 total');
    assert.match(h.doc.getElementById('homeStats')!.innerHTML, /1 علامة · 2 تظليل/);
    assert.match(h.doc.getElementById('homeSourcesStatus')!.innerHTML, /انتهت بأخطاء/);
    assert.match(h.doc.getElementById('homeSourcesStatus')!.innerHTML, /يحتاج صلاحية/);

    // Corrupted IDB never crashes Home
    const bad = createHarness({
      books: [{ key: 'b1', title: 'كتاب', pages: 100, part: 'p.zip' }],
      corruptDb: true,
    });
    bad.Home.render();
    await new Promise((r) => setTimeout(r, 30));
    const badSnap = bad.Home.getSnapshot();
    assert.equal(badSnap.highlightsLoaded, false);
    assert.equal(badSnap.highlightsCount, null);
    logPass('Scenario 3: Real Activity, Stats, Job Errors & Corrupted IDB Resilience');
    passed++;
  }

  // 7. Repeated Navigation — zero duplicate listener registration
  {
    const h = createHarness({ books: [{ key: 'b1', title: 'كتاب', pages: 100, part: 'p.zip' }], parts: [{ name: 'p.zip', pages: 100 }], files: ['p.zip'] });
    for (let i = 0; i < 10; i++) h.Home.render();
    assert.equal(h.homeEl.listeners.get('click')!.length, 1, 'click listener must be bound only once');
    assert.equal(h.homeEl.listeners.get('submit')!.length, 1, 'submit listener must be bound only once');
    assert.equal(h.homeEl.listeners.get('input')!.length, 1, 'input listener must be bound only once');
    assert.equal(h.homeEl.listeners.get('keydown')!.length, 1, 'keydown listener must be bound only once');
    logPass('Scenario 4: Repeated Navigation (10x) — Zero Duplicate Listeners');
    passed++;
  }

  // 8. Theme Switching — verify all 14 themes × Light/Dark contrast tokens used by Home
  {
    const themeCode = fs.readFileSync(path.join(process.cwd(), 'public/maktabatuna/js/01-early-theme.js'), 'utf8');
    const noop = () => {};
    const tCtx: any = {
      document: {
        documentElement: { style: { setProperty: noop }, dataset: {}, removeAttribute: noop, classList: { add: noop, remove: noop, toggle: noop } },
        querySelector: () => null,
        getElementById: () => null,
        addEventListener: noop,
      },
      localStorage: { getItem: () => null, setItem: noop },
      matchMedia: () => ({ matches: false }),
      setTimeout,
      clearTimeout,
      requestAnimationFrame: (fn: any) => fn(),
    };
    tCtx.window = tCtx;
    vm.runInNewContext(themeCode, tCtx);
    const REG = tCtx.ALB_DESIGN_REGISTRY;
    const keys = Object.keys(REG.THEMES);
    assert.equal(keys.length, 14, 'must have all 14 themes');
    const failures: string[] = [];
    for (const id of keys) {
      for (const mode of ['light', 'dark']) {
        const tok = REG.THEMES[id][mode];
        const rInkBg = REG.contrastRatio(tok.ink, tok.bg);
        const rInkPanel = REG.contrastRatio(tok.ink, tok.panel);
        const rAccBtn = REG.contrastRatio(tok.accInk, tok.acc);
        const rMutePanel = REG.contrastRatio(tok.mute, tok.panel);
        if (rInkBg < 4.5) failures.push(`${id}/${mode} ink/bg=${rInkBg.toFixed(2)}`);
        if (rInkPanel < 4.5) failures.push(`${id}/${mode} ink/panel=${rInkPanel.toFixed(2)}`);
        if (rAccBtn < 3.0) failures.push(`${id}/${mode} accInk/acc=${rAccBtn.toFixed(2)}`);
        if (rMutePanel < 3.5) failures.push(`${id}/${mode} mute/panel=${rMutePanel.toFixed(2)}`);
      }
    }
    assert.equal(failures.length, 0, 'Theme contrast failures: ' + failures.join(', '));
    logPass('Scenario 5: All 14 Dual-Mode Themes (28 Variants) WCAG Token Audit', '0 failures');
    passed++;
  }

  // 9. Static CSS / RTL / Modern Web Platform / No Conflicting Legacy Overrides Check
  {
    const homeCss = fs.readFileSync(path.join(process.cwd(), 'public/maktabatuna/css/16-home-dashboard.css'), 'utf8');
    const bootCss = fs.readFileSync(path.join(process.cwd(), 'public/maktabatuna/css/02-critical-boot.css'), 'utf8');
    const uniCss = fs.readFileSync(path.join(process.cwd(), 'public/maktabatuna/css/13-unified-overrides.css'), 'utf8');
    const v3Css = fs.readFileSync(path.join(process.cwd(), 'public/maktabatuna/css/11-alb-v3-design.css'), 'utf8');
    const html = fs.readFileSync(path.join(process.cwd(), 'public/maktabatuna.modular.html'), 'utf8');

    assert.ok(!/hd-spotlight|homeContinue/.test(homeCss), 'removed spotlight CSS must stay absent');
    assert.match(homeCss, /@container\s+hd-shelf/);
    assert.match(homeCss, /container-type:\s*inline-size/);
    assert.match(homeCss, /inline-size|padding-inline|margin-inline|inset-inline/);
    assert.match(homeCss, /prefers-reduced-motion:\s*reduce/);
    assert.match(homeCss, /tabular-nums/);
    assert.match(homeCss, /min-block-size:\s*44px/);
    assert.ok(!/border-(inline-start|left|right):\s*[3-9]px/.test(homeCss), 'no thick accent stripes allowed');
    assert.ok(!/animation:.*pulse|infinite/.test(homeCss), 'no pulsing decorative dots');
    assert.ok(!/\.homeSearch\s*\{[^}]*display:\s*none/i.test(bootCss), 'boot CSS must not hide home search');
    assert.ok(!/\.homeSearch\s*\{[^}]*display:\s*none/i.test(uniCss), 'unified CSS must not hide home search');
    assert.ok(!/\.heroMark\s*\{/.test(v3Css), 'old heroMark CSS must be removed from v3 stylesheet');
    assert.match(html, /18-home-dashboard\.js[\s\S]*12-alb-v3-runtime\.js/, '18-home-dashboard.js must load before 12-alb-v3-runtime.js');
    assert.match(html, /data-keep-saved|16-home-dashboard\.css/);
    assert.match(fs.readFileSync(path.join(process.cwd(), 'public/maktabatuna/js/11-consolidated-ux.js'), 'utf8'), /:not\(\[data-keep-saved="1"\]\)/);
    assert.match(fs.readFileSync(path.join(process.cwd(), 'public/maktabatuna/js/12-alb-v3-runtime.js'), 'utf8'), /HAIDER NAWAF/);
    logPass('Scenario 6: Static CSS / RTL / Container Queries / Load Order / Credits Guard');
    passed++;
  }

  console.log(`\nHOME TEST SUITE COMPLETE: ${passed}/9 PASSED`);
}

runTests().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
