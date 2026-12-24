/* =====================================================================
   مكتبتنا — محرك الواجهة الرئيسية الموحّد (Single Owner for #v-home)
   - يجمع كل بياناته من المصادر الحقيقية فقط (S، IndexedDB highlights، MaktabatunaPlatform)
   - يتصل بمحرك البحث الموحّد الحقيقي (doSearch / renderLibrary / __setLibSearchScope)
   - لا يكتب فوق النظام بمنافسين موازين، ولا يولّد أي أرقام أو سجلات وهمية
   - يدعم التخزين المؤقت الآمن للتظليلات لتجنب فحص قاعدة البيانات الكاملة عند كل عرض
   ===================================================================== */
(function (root) {
  'use strict';

  const VERSION = '20261226';
  const MAX_RECENT_BOOKS = 6;
  const MAX_FAV_BOOKS = 6;
  const MAX_ACTIVITY_ITEMS = 5;
  const MAX_TOPICS = 10;
  const MAX_RECENT_QUERIES = 6;
  const HL_CACHE_TTL_MS = 15000;

  const SEARCH_PLACEHOLDERS = {
    library: 'ابحث في عناوين الكتب والمؤلفين والناشرين…',
    text: 'ابحث في نصوص الكتب المفهرسة (أو عبارة بين "...")…',
    books: 'ابحث في أسماء الكتب والمؤلفين…',
    toc: 'ابحث في عناوين فهارس الموضوعات…'
  };

  const state = {
    shelfTab: 'recent', // 'recent' | 'favorites'
    shelfUserPicked: false,
    searchScope: 'library',
    hlCache: { ts: 0, count: 0, items: [], ok: false, inflight: null, dbRef: null },
    boundEl: null
  };

  const escH = (v) => {
    if (typeof root.esc === 'function') return root.esc(String(v ?? ''));
    return String(v ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  };

  const fmtN = (n) => {
    if (typeof root.fmt === 'function') return root.fmt(Number(n) || 0);
    return Number(n || 0).toLocaleString('en-US');
  };

  const getS = () => (typeof S !== 'undefined' ? S : root.S || null);

  const safeTitle = (m) => {
    if (!m) return 'كتاب بلا عنوان';
    if (typeof root.bookTitle === 'function') {
      const t = root.bookTitle(m);
      if (t) return String(t);
    }
    return String(m.title || m.key || 'كتاب بلا عنوان');
  };

  const safeAuthor = (m) => {
    if (!m) return '';
    if (typeof root.authorLine === 'function') return String(root.authorLine(m) || '');
    if (Array.isArray(m.authors)) {
      return m.authors.map((a) => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean).join('، ');
    }
    return '';
  };

  const safeCover = (m, title) => {
    if (m && typeof root.coverMarkup === 'function') {
      try {
        const html = root.coverMarkup(m, true);
        if (html) return html;
      } catch (_) {}
    }
    const ch = (String(title || 'ك').trim().charAt(0) || 'ك');
    return `<div class="hd-book-fallback" aria-hidden="true">${escH(ch)}</div>`;
  };

  const formatRelDate = (ts) => {
    const n = Number(ts) || 0;
    if (!n) return '';
    const diff = Date.now() - n;
    if (diff >= 0 && diff < 60000) return 'الآن';
    if (diff >= 0 && diff < 3600000) return `منذ ${fmtN(Math.floor(diff / 60000))} د`;
    const d = new Date(n);
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (n >= startOfToday) return 'اليوم';
    if (n >= startOfToday - 86400000) return 'أمس';
    try {
      return d.toLocaleDateString('ar-IQ', { year: 'numeric', month: 'short', day: 'numeric' });
    } catch (_) {
      return d.toLocaleDateString('en-CA').replace(/-/g, '/');
    }
  };

  const clampPct = (page, total) => {
    const p = Math.max(0, Number(page) || 0);
    const t = Math.max(0, Number(total) || 0);
    if (!t || !p) return 0;
    return Math.max(0, Math.min(100, Math.round((p / t) * 100)));
  };

  const sourceLabel = (m) => {
    if (!m) return '';
    if (m.sourceKind === 'archive') return 'أرشيف';
    if (m.sourceKind === 'personal') return 'ملف شخصي';
    return '';
  };

  /* ---------- قراءة خفيفة وآمنة للتظليلات من IndexedDB (دون تحميل نصوص الكتب) ---------- */
  function invalidateHighlights() {
    state.hlCache.ts = 0;
  }

  function reqPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IDB_ERROR'));
    });
  }

  async function refreshHighlightsCache(onDone) {
    const st = getS();
    if (!st || !st.db || typeof st.db.transaction !== 'function') return;
    if (state.hlCache.dbRef !== st.db) {
      state.hlCache.dbRef = st.db;
      state.hlCache.ts = 0;
    }
    const fresh = state.hlCache.ts && (Date.now() - state.hlCache.ts < HL_CACHE_TTL_MS);
    if (fresh || state.hlCache.inflight) return;

    state.hlCache.inflight = (async () => {
      try {
        const tx = st.db.transaction('highlights', 'readonly');
        const os = tx.objectStore('highlights');
        const count = Number(await reqPromise(os.count())) || 0;
        let items = [];
        if (count > 0) {
          // For small stores read all & pick top 5; for large stores cap cursor scan to 400 to keep Home instant
          const rows = [];
          await new Promise((resolve) => {
            if (typeof os.openCursor !== 'function') {
              reqPromise(os.getAll()).then((all) => {
                if (Array.isArray(all)) rows.push(...all);
                resolve();
              }).catch(() => resolve());
              return;
            }
            const cur = os.openCursor();
            let seen = 0;
            cur.onsuccess = (ev) => {
              const c = ev.target.result;
              if (!c || seen >= 400) { resolve(); return; }
              const v = c.value;
              if (v && typeof v === 'object') {
                rows.push({
                  id: v.id,
                  bookKey: v.bookKey,
                  page: Number(v.page) || 1,
                  label: v.label != null ? String(v.label) : String(v.page || 1),
                  text: String(v.text || '').slice(0, 140),
                  note: String(v.note || '').slice(0, 140),
                  title: String(v.title || ''),
                  ts: Number(v.ts) || 0
                });
              }
              seen++;
              c.continue();
            };
            cur.onerror = () => resolve();
          });
          rows.sort((a, b) => (b.ts || 0) - (a.ts || 0));
          items = rows.slice(0, MAX_ACTIVITY_ITEMS);
        }
        state.hlCache = { ts: Date.now(), count, items, ok: true, inflight: null, dbRef: st.db };
        if (typeof onDone === 'function') onDone();
      } catch (_) {
        state.hlCache = { ts: Date.now(), count: 0, items: [], ok: false, inflight: null, dbRef: st.db };
      }
    })();
    return state.hlCache.inflight;
  }

  /* ---------- تجميع لقطة البيانات الحقيقية بالكامل ---------- */
  function buildSnapshot() {
    const st = getS();
    const booksMap = st && st.books instanceof Map ? st.books : new Map();
    const booksArr = Array.isArray(st?.booksArr) ? st.booksArr : [];
    const parts = Array.isArray(st?.parts) ? st.parts : [];
    const filesMap = st && st.files instanceof Map ? st.files : new Map();
    const favsSet = st && st.favs instanceof Set ? st.favs : new Set();
    const bookmarks = Array.isArray(st?.bookmarks) ? st.bookmarks : [];
    const historyObj = (st && st.history && typeof st.history === 'object') ? st.history : {};
    const searchHist = Array.isArray(st?.searchHist) ? st.searchHist : [];
    const rawCats = Array.isArray(st?.cats) ? st.cats : [];

    // Count books strictly once per book object by sourceKind
    let coreBooks = 0, personalBooks = 0, archiveBooks = 0;
    const seenKeys = new Set();
    for (let i = 0; i < booksArr.length; i++) {
      const m = booksArr[i];
      if (!m || !m.key || seenKeys.has(m.key)) continue;
      seenKeys.add(m.key);
      if (m.sourceKind === 'archive') archiveBooks++;
      else if (m.sourceKind === 'personal') personalBooks++;
      else coreBooks++;
    }
    const totalBooks = coreBooks + personalBooks + archiveBooks;
    const corePages = parts.reduce((sum, p) => sum + (Number(p?.pages) || 0), 0);
    const needParts = parts.filter((p) => {
      if (!p || !p.name || filesMap.has(p.name)) return false;
      return booksArr.some((b) => b && b.part === p.name && !b.external && !b.onDemand);
    });

    // Valid recent reading entries sorted by newest timestamp
    const recentEntries = Object.entries(historyObj)
      .filter(([k, h]) => booksMap.has(k) && h && typeof h === 'object')
      .map(([k, h]) => ({ key: k, book: booksMap.get(k), page: Math.max(1, Number(h.page) || 1), ts: Number(h.ts) || 0 }))
      .sort((a, b) => b.ts - a.ts);

    const favBooks = [...favsSet]
      .map((k) => booksMap.get(k))
      .filter(Boolean);

    // Non-hidden categories
    const hiddenCheck = typeof root.isHiddenHomeCategory === 'function' ? root.isHiddenHomeCategory : () => false;
    const topics = rawCats
      .filter((pair) => Array.isArray(pair) && pair[0] && !hiddenCheck(pair[0]))
      .slice(0, MAX_TOPICS);

    // Merge real bookmarks + cached highlights into chronological activity stream
    const actBookmarks = bookmarks
      .filter((x) => x && x.bookKey)
      .map((x) => ({
        kind: 'bookmark',
        bookKey: x.bookKey,
        page: Math.max(1, Number(x.page) || 1),
        label: x.label != null ? String(x.label) : String(x.page || 1),
        title: String(x.title || safeTitle(booksMap.get(x.bookKey))),
        excerpt: String(x.note || '').trim(),
        ts: Number(x.ts) || 0
      }));
    const actHighlights = (state.hlCache.items || [])
      .filter((x) => x && x.bookKey)
      .map((x) => ({
        kind: 'highlight',
        bookKey: x.bookKey,
        page: Math.max(1, Number(x.page) || 1),
        label: x.label != null ? String(x.label) : String(x.page || 1),
        title: String(x.title || safeTitle(booksMap.get(x.bookKey))),
        excerpt: String(x.note || x.text || '').trim(),
        ts: Number(x.ts) || 0
      }));
    const activity = [...actBookmarks, ...actHighlights]
      .sort((a, b) => b.ts - a.ts)
      .slice(0, MAX_ACTIVITY_ITEMS);

    // Platform stats & sources (strictly real values when available)
    const plat = root.MaktabatunaPlatform || null;
    const pStats = plat?.getStats?.() || null;
    const pSources = Array.isArray(plat?.getSources?.()) ? plat.getSources() : [];
    const pJob = plat?.getJob?.() || null;
    const activeSeconds = Number(pStats?.reading?.activeSeconds) || 0;
    const totalSearches = Number(pStats?.search?.total) || 0;
    const openedMap = (pStats?.reading?.openedBooks && typeof pStats.reading.openedBooks === 'object') ? pStats.reading.openedBooks : {};
    const completedBooks = Object.values(openedMap).filter((x) => x && x.completed).length;

    const srcConnected = pSources.filter((s) => s && s.status === 'connected').length;
    const srcNeedsPerm = pSources.filter((s) => s && s.status === 'needs_permission').length;
    const srcDisconnected = pSources.filter((s) => s && s.status === 'disconnected').length;

    // Deduplicated recent queries from real S.searchHist
    const recentQueries = [];
    const seenQ = new Set();
    for (let i = 0; i < searchHist.length && recentQueries.length < MAX_RECENT_QUERIES; i++) {
      const q = String(searchHist[i] || '').trim();
      if (!q || seenQ.has(q)) continue;
      seenQ.add(q);
      recentQueries.push(q);
    }

    return {
      totalBooks,
      coreBooks,
      personalBooks,
      archiveBooks,
      corePages,
      partsCount: parts.length,
      linkedPartsCount: Math.max(0, parts.length - needParts.length),
      needPartsCount: needParts.length,
      recentEntries,
      continueEntry: recentEntries[0] || null,
      favBooks,
      bookmarksCount: bookmarks.length,
      highlightsCount: state.hlCache.ok ? state.hlCache.count : null,
      highlightsLoaded: state.hlCache.ok,
      activity,
      topics,
      topicsTotal: rawCats.length,
      recentQueries,
      activeSeconds,
      activeDurationText: activeSeconds > 0 ? (plat?.formatDuration ? plat.formatDuration(activeSeconds) : `${Math.round(activeSeconds / 60)} د`) : '—',
      totalSearches,
      completedBooks,
      pSourcesCount: pSources.length,
      srcConnected,
      srcNeedsPerm,
      srcDisconnected,
      pJob,
      isDbReady: !!(st && st.db)
    };
  }

  /* ---------- بناء هيكل الواجهة الرئيسية (آمن وقابل لإعادة الرسم بدون تسرب) ---------- */
  function ensureShell(homeEl) {
    let shell = homeEl.querySelector('#homeRoot');
    if (shell && shell.querySelector('#homeSearchForm')) return shell;
    homeEl.innerHTML = `
      <div id="homeRoot" class="hd-shell">
        <header class="hd-masthead">
          <div class="hd-brand-group">
            <div class="hd-brand-mark" aria-hidden="true">
              <svg viewBox="0 0 48 48" width="32" height="32" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect x="10" y="10" width="28" height="28" rx="6" transform="rotate(45 24 24)" stroke="currentColor" stroke-opacity="0.34" stroke-width="1.4"/>
                <rect x="12" y="12" width="24" height="24" rx="5" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.1"/>
                <path d="M13 18.5C17.2 16.6 21 17.8 24 20.6C27 17.8 30.8 16.6 35 18.5V32.5C30.8 30.8 27 32 24 34.4C21 32 17.2 30.8 13 32.5V18.5Z" fill="currentColor" fill-opacity="0.96"/>
                <path d="M24 20.6V34.4" stroke="var(--acc, #0a686e)" stroke-width="1.8" stroke-linecap="round"/>
                <circle cx="24" cy="12" r="1.8" fill="currentColor"/>
              </svg>
            </div>
            <div class="hd-brand-copy">
              <h1 class="hd-greeting">مكتبتنا</h1>
              <p class="hd-subline">فضاء محلي للقراءة والبحث والفهرسة · يعمل دون رفع كتبك</p>
            </div>
          </div>
          <div id="homeScopeSummary" class="hd-scope-summary"></div>
        </header>

        <section class="hd-search-section" aria-label="البحث الموحد">
          <form id="homeSearchForm" class="hd-search-form" role="search" novalidate>
            <div class="hd-search-input-wrap">
              <span class="hd-search-ico" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/></svg>
              </span>
              <input id="homeQ" class="hd-search-input" type="search" autocomplete="off" dir="auto"
                placeholder="${escH(SEARCH_PLACEHOLDERS.library)}"
                aria-label="البحث في الكتب أو النصوص أو المؤلفين">
              <button type="button" id="homeQClear" class="hd-search-clear" title="مسح نص البحث" aria-label="مسح نص البحث" hidden>×</button>
            </div>
            <button type="submit" id="homeSearchBtn" class="pri hd-search-submit">بحث</button>
            <button type="button" id="homeAdvBtn" class="hd-search-filter">تصفية متقدمة</button>
          </form>
          <div class="hd-search-meta-row">
            <div id="homeSearchScopes" class="hd-search-scopes" role="tablist" aria-label="نطاق البحث من الرئيسية">
              <button type="button" role="tab" class="hd-scope-btn" data-hscope="library" aria-selected="true">الكتب</button>
              <button type="button" role="tab" class="hd-scope-btn" data-hscope="text" aria-selected="false">نصوص الكتب</button>
              <button type="button" role="tab" class="hd-scope-btn" data-hscope="books" aria-selected="false">العناوين والمؤلفون</button>
              <button type="button" role="tab" class="hd-scope-btn" data-hscope="toc" aria-selected="false">فهارس الموضوعات</button>
            </div>
            <p id="homeSearchHint" class="hd-search-hint" role="alert" hidden></p>
          </div>
          <div id="homeRecentQueries" class="hd-recent-queries" hidden aria-label="عمليات البحث الأخيرة"></div>
        </section>

        <section class="hd-surface hd-workspace-card" aria-label="حالة المصادر والفهرسة">
          <div>
            <div class="hd-section-head">
              <div>
                <h2 class="hd-section-title">المصادر وحالة الفهرسة</h2>
                <p class="hd-section-desc">بيانات حية من الفهرس والمصادر المرتبطة</p>
              </div>
              <button type="button" class="hd-text-action" data-go="index">إدارة</button>
            </div>
            <div id="homeSourcesStatus"></div>
          </div>
        </section>

        <section id="homeStats" class="hd-metrics-strip" aria-label="ملخص المكتبة والقراءة"></section>

        <div class="hd-stage-secondary">
          <section id="homeShelf" class="hd-surface hd-shelf-card" aria-label="الكتب الأخيرة والمفضلة">
            <div class="hd-shelf-head">
              <div class="hd-seg-tabs" role="tablist" aria-label="تصنيف رف الرئيسية">
                <button type="button" role="tab" class="hd-seg-tab" id="homeTabRecent" data-hshelf="recent" aria-selected="true" aria-controls="homeRecentList">قرأت مؤخراً</button>
                <button type="button" role="tab" class="hd-seg-tab" id="homeTabFavs" data-hshelf="favorites" aria-selected="false" aria-controls="homeFavoriteList">المفضلة</button>
              </div>
              <button type="button" class="hd-text-action" id="homeShelfMoreBtn" data-home-shelf-more="1">عرض الكل</button>
            </div>
            <div id="homeRecentList" class="hd-book-grid" role="tabpanel" aria-labelledby="homeTabRecent"></div>
            <div id="homeFavoriteList" class="hd-book-grid" role="tabpanel" aria-labelledby="homeTabFavs" hidden></div>
          </section>

          <div class="hd-side-stack">
            <section class="hd-surface" aria-label="العلامات والتظليلات الأخيرة">
              <div class="hd-section-head">
                <div>
                  <h2 class="hd-section-title">النشاط البحثي والمحفوظات</h2>
                  <p class="hd-section-desc">أحدث العلامات والتظليلات المحفوظة</p>
                </div>
                <button type="button" class="hd-text-action" data-go="saved" data-keep-saved="1">عرض الكل</button>
              </div>
              <div id="homeMarks" class="hd-activity-list"></div>
            </section>

            <section class="hd-surface" aria-label="تصفح حسب الموضوع">
              <div class="hd-section-head">
                <div>
                  <h2 class="hd-section-title">تصفح حسب الموضوع</h2>
                  <p class="hd-section-desc">أكثر التصنيفات حضوراً في فهرسك</p>
                </div>
                <button type="button" class="hd-text-action" data-go="library">كل المكتبة</button>
              </div>
              <div id="homeCats" class="hd-topics-list"></div>
            </section>
          </div>
        </div>
      </div>
    `;
    return homeEl.querySelector('#homeRoot');
  }

  /* ---------- رسم كل قسم مستقل من اللقطة الحقيقية ---------- */
  function renderBookItemHTML(m, histEntry) {
    if (!m) return '';
    const title = safeTitle(m);
    const author = safeAuthor(m) || 'مؤلف غير محدد';
    const src = sourceLabel(m);
    const total = Math.max(0, Number(m.pages || m.pages_count) || 0);
    const pg = histEntry ? Math.max(1, Number(histEntry.page) || 1) : 0;
    const pct = histEntry && total ? clampPct(pg, total) : 0;
    const pageMeta = histEntry
      ? `صفحة ${fmtN(pg)}${total ? ' من ' + fmtN(total) : ''}`
      : `${total ? fmtN(total) + ' صفحة' : 'عدد الصفحات غير محدد'}`;
    const subLine = [author, src].filter(Boolean).join(' · ');
    const openPageAttr = pg ? ` data-page="${pg}"` : '';
    return `
      <article class="hd-book-item" data-open="${escH(m.key)}"${openPageAttr} role="button" tabindex="0" aria-label="فتح ${escH(title)}">
        <div class="hd-book-cover">${safeCover(m, title)}</div>
        <div class="hd-book-meta">
          <div class="hd-book-title" dir="auto" title="${escH(title)}">${escH(title)}</div>
          <div class="hd-book-sub" dir="auto" title="${escH(subLine)}">${escH(subLine)}</div>
          <div class="hd-book-pages">${escH(pageMeta)}${histEntry && total ? ` · ${fmtN(pct)}%` : ''}</div>
          ${histEntry && total ? `<div class="hd-book-prog" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="تقدم القراءة"><i style="width:${pct}%"></i></div>` : ''}
        </div>
        <button type="button" class="hd-book-menu book-menu" data-bookmenu="${escH(m.key)}" aria-label="خيارات ${escH(title)}" aria-haspopup="menu" aria-expanded="false" title="خيارات الكتاب">⋯</button>
      </article>
    `;
  }

  function renderSourcesStatusHTML(snap) {
    const coreTxt = snap.partsCount
      ? (snap.needPartsCount > 0 ? `${fmtN(snap.linkedPartsCount)}/${fmtN(snap.partsCount)} مربوط` : `${fmtN(snap.partsCount)} جاهز`)
      : 'غير مضافة';
    const coreCls = snap.partsCount ? (snap.needPartsCount > 0 ? 'is-warn' : 'is-ok') : '';

    const extCount = snap.pSourcesCount;
    const extTxt = extCount
      ? (snap.srcDisconnected > 0 ? `${fmtN(extCount)} (${fmtN(snap.srcDisconnected)} غير متصل)` : snap.srcNeedsPerm > 0 ? `${fmtN(extCount)} (${fmtN(snap.srcNeedsPerm)} يحتاج صلاحية)` : `${fmtN(extCount)} متصل`)
      : 'لا يوجد';
    const extCls = extCount ? (snap.srcDisconnected > 0 ? 'is-err' : snap.srcNeedsPerm > 0 ? 'is-warn' : 'is-ok') : '';

    let jobNotice = '';
    const j = snap.pJob;
    if (j && (j.status === 'indexing' || j.status === 'paused' || j.status === 'resumed' || j.status === 'failed' || Number(j.failedCount || 0) > 0 || Number(j.errors || 0) > 0)) {
      const lblMap = {
        indexing: 'مهمة فهرسة قيد التنفيذ',
        paused: 'مهمة فهرسة متوقفة مؤقتاً',
        resumed: 'مهمة فهرسة مستأنفة',
        failed: 'آخر مهمة فهرسة انتهت بأخطاء',
        completed: 'اكتملت الفهرسة مع بعض التنبيهات'
      };
      const isErr = j.status === 'failed' || Number(j.failedCount || 0) > 0;
      const cls = isErr ? 'is-err' : 'is-warn';
      const detail = j.discovered ? `${fmtN(j.processed || 0)} من ${fmtN(j.discovered)} ملف` : '';
      const errTxt = Number(j.errors || 0) > 0 ? ` · ${fmtN(j.errors)} خطأ` : '';
      jobNotice = `<div class="hd-job-notice ${cls}" role="status"><span>${escH(lblMap[j.status] || 'حالة الفهرسة')}${detail ? ' — ' + escH(detail) : ''}${escH(errTxt)}</span></div>`;
    } else if (snap.needPartsCount > 0) {
      jobNotice = `<div class="hd-job-notice is-warn" role="status"><span>يوجد ${fmtN(snap.needPartsCount)} جزء من المكتبة يحتاج إعادة ربط الملفات لقراءة النصوص.</span></div>`;
    }

    const searchMeta = snap.totalSearches > 0 ? fmtN(snap.totalSearches) : '—';

    return `
      <div class="hd-status-list">
        <div class="hd-status-row"><span class="hd-status-label">أجزاء المكتبة الأساسية</span><span class="hd-status-val ${coreCls}">${escH(coreTxt)}</span></div>
        <div class="hd-status-row"><span class="hd-status-label">المصادر الشخصية والأرشيفات</span><span class="hd-status-val ${extCls}">${escH(extTxt)}</span></div>
        <div class="hd-status-row"><span class="hd-status-label">عمليات البحث المسجّلة</span><span class="hd-status-val">${escH(searchMeta)}</span></div>
      </div>
      ${jobNotice}
    `;
  }

  function renderMetricsHTML(snap) {
    const breakdown = [];
    if (snap.coreBooks) breakdown.push(`أساسية ${fmtN(snap.coreBooks)}`);
    if (snap.personalBooks) breakdown.push(`شخصية ${fmtN(snap.personalBooks)}`);
    if (snap.archiveBooks) breakdown.push(`أرشيف ${fmtN(snap.archiveBooks)}`);
    const bookDetail = breakdown.length ? breakdown.join(' · ') : 'لا كتب مفهرسة بعد';

    const hlText = snap.highlightsCount !== null ? fmtN(snap.highlightsCount) : '…';
    const marksDetail = `${fmtN(snap.bookmarksCount)} علامة · ${hlText} تظليل`;
    const readingPrimary = snap.activeSeconds > 0 ? snap.activeDurationText : fmtN(snap.recentEntries.length);
    const readingLabel = snap.activeSeconds > 0 ? 'زمن القراءة النشط' : 'كتب في سجل القراءة';
    const readingDetail = snap.completedBooks > 0
      ? `${fmtN(snap.completedBooks)} كتاب مكتمل`
      : (snap.activeSeconds > 0 ? `${fmtN(snap.recentEntries.length)} كتاب في السجل` : 'تُحتسب تلقائياً عند القراءة');

    return `
      <button type="button" class="hd-metric-cell" data-go="library">
        <span class="hd-metric-num">${fmtN(snap.totalBooks)}</span>
        <span class="hd-metric-label">كتاب في الفهرس</span>
        <span class="hd-metric-detail">${escH(bookDetail)}</span>
      </button>
      <button type="button" class="hd-metric-cell" data-go="index">
        <span class="hd-metric-num">${fmtN(snap.corePages)}</span>
        <span class="hd-metric-label">صفحة مفهرسة للبحث</span>
        <span class="hd-metric-detail">${snap.partsCount ? `${fmtN(snap.partsCount)} جزء مفهرس` : 'من أجزاء المكتبة الأساسية'}</span>
      </button>
      <button type="button" class="hd-metric-cell" data-go="saved" data-keep-saved="1">
        <span class="hd-metric-num">${fmtN(snap.bookmarksCount + (snap.highlightsCount || 0))}</span>
        <span class="hd-metric-label">العلامات والتظليلات</span>
        <span class="hd-metric-detail">${escH(marksDetail)}</span>
      </button>
      <button type="button" class="hd-metric-cell" data-go="reader">
        <span class="hd-metric-num">${escH(readingPrimary)}</span>
        <span class="hd-metric-label">${escH(readingLabel)}</span>
        <span class="hd-metric-detail">${escH(readingDetail)}</span>
      </button>
    `;
  }

  function renderActivityHTML(snap) {
    if (!snap.activity.length) {
      return `<div class="hd-empty">لا توجد علامات أو تظليلات محفوظة بعد. احفظ صفحة أو ظلّل فقرة من داخل القارئ للعودة إليها هنا.</div>`;
    }
    return snap.activity.map((it) => {
      const typeLabel = it.kind === 'highlight' ? 'تظليل' : 'علامة';
      const when = formatRelDate(it.ts);
      const meta = [typeLabel, `صفحة ${it.label}`, when].filter(Boolean).join(' · ');
      return `
        <button type="button" class="hd-activity-item" data-open="${escH(it.bookKey)}" data-page="${it.page}">
          <span class="hd-act-title" dir="auto">${escH(it.title)}</span>
          ${it.excerpt ? `<span class="hd-act-excerpt" dir="auto">${escH(it.excerpt)}</span>` : ''}
          <span class="hd-act-meta">${escH(meta)}</span>
        </button>
      `;
    }).join('');
  }

  function renderTopicsHTML(snap) {
    if (!snap.topics.length) {
      return `<div class="hd-empty">ستظهر أبرز التصنيفات تلقائياً عند إضافة كتب إلى الفهرس، مع بقاء جميع التصنيفات متاحة في التصفية والبحث.</div>`;
    }
    return snap.topics.map(([name, count]) => (
      `<button type="button" class="hd-topic-btn" data-homecat="${escH(name)}">${escH(name)}<small>${fmtN(count)}</small></button>`
    )).join('');
  }

  function renderSearchScopeUI(homeEl) {
    const qInput = homeEl.querySelector('#homeQ');
    if (qInput) {
      qInput.placeholder = SEARCH_PLACEHOLDERS[state.searchScope] || SEARCH_PLACEHOLDERS.library;
    }
    homeEl.querySelectorAll('[data-hscope]').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.hscope === state.searchScope));
    });
  }

  function renderShelfTabUI(homeEl, snap) {
    const recBtn = homeEl.querySelector('#homeTabRecent');
    const favBtn = homeEl.querySelector('#homeTabFavs');
    const recList = homeEl.querySelector('#homeRecentList');
    const favList = homeEl.querySelector('#homeFavoriteList');
    const moreBtn = homeEl.querySelector('#homeShelfMoreBtn');

    if (recBtn) {
      recBtn.textContent = snap.recentEntries.length ? `قرأت مؤخراً (${fmtN(snap.recentEntries.length)})` : 'قرأت مؤخراً';
      recBtn.setAttribute('aria-selected', String(state.shelfTab === 'recent'));
    }
    if (favBtn) {
      favBtn.textContent = snap.favBooks.length ? `المفضلة (${fmtN(snap.favBooks.length)})` : 'المفضلة';
      favBtn.setAttribute('aria-selected', String(state.shelfTab === 'favorites'));
    }
    if (recList) recList.hidden = state.shelfTab !== 'recent';
    if (favList) favList.hidden = state.shelfTab !== 'favorites';
    if (moreBtn) {
      moreBtn.textContent = state.shelfTab === 'favorites' ? 'عرض المفضلة' : 'عرض الكل';
    }
  }

  /* ---------- إجراءات المستخدم المربوطة بالمحركات الحقيقية ---------- */
  function setSearchScope(scope) {
    const valid = ['library', 'text', 'books', 'toc'].includes(scope) ? scope : 'library';
    state.searchScope = valid;
    const homeEl = typeof document !== 'undefined' ? document.getElementById('v-home') : null;
    if (homeEl) renderSearchScopeUI(homeEl);
    return valid;
  }

  function setShelfTab(tab) {
    state.shelfTab = tab === 'favorites' ? 'favorites' : 'recent';
    state.shelfUserPicked = true;
    const homeEl = typeof document !== 'undefined' ? document.getElementById('v-home') : null;
    if (!homeEl) return state.shelfTab;
    renderShelfTabUI(homeEl, buildSnapshot());
    return state.shelfTab;
  }

  function runHomeSearch(explicitQuery, explicitScope) {
    const doc = typeof document !== 'undefined' ? document : null;
    const homeQ = doc?.getElementById('homeQ');
    const hint = doc?.getElementById('homeSearchHint');
    const rawQ = explicitQuery !== undefined ? String(explicitQuery) : String(homeQ?.value || '');
    const q = rawQ.trim();
    const scope = explicitScope && ['library', 'text', 'books', 'toc'].includes(explicitScope) ? explicitScope : state.searchScope;

    if (!q && scope !== 'library') {
      if (hint) {
        hint.textContent = 'اكتب كلمة أو عبارة للبحث في النصوص أو الفهارس.';
        hint.hidden = false;
      }
      homeQ?.focus?.();
      return { executed: false, reason: 'empty_query' };
    }
    if (hint) hint.hidden = true;

    const libQ = doc?.getElementById('libQ');
    const qHidden = doc?.getElementById('q');
    if (libQ) libQ.value = q;
    if (qHidden) qHidden.value = q;
    const libClear = doc?.getElementById('libQClear');
    if (libClear) libClear.hidden = !q;

    if (typeof root.showTab === 'function') root.showTab('library');
    if (typeof root.__setLibSearchScope === 'function') {
      root.__setLibSearchScope(scope, false);
    }
    if (scope === 'library') {
      if (typeof root.renderLibrary === 'function') root.renderLibrary(true);
    } else if (typeof root.doSearch === 'function') {
      root.doSearch(q);
    }
    return { executed: true, query: q, scope };
  }

  function openAdvancedFiltersFromHome() {
    if (typeof root.showTab === 'function') root.showTab('library');
    const doc = typeof document !== 'undefined' ? document : null;
    const btn = doc?.getElementById('libFilterBtn');
    const libView = doc?.getElementById('v-library');
    if (btn && libView && !libView.classList.contains('adv')) {
      btn.click();
    }
  }

  function openAppearanceSettingsFromHome() {
    if (typeof root.showTab === 'function') root.showTab('index');
    const doc = typeof document !== 'undefined' ? document : null;
    const center = doc?.getElementById('albDesignCenter');
    if (center && typeof center.scrollIntoView === 'function') {
      center.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function openShelfMore() {
    const st = getS();
    if (typeof root.showTab === 'function') root.showTab('library');
    if (typeof root.__setLibSearchScope === 'function') root.__setLibSearchScope('library', false);
    if (state.shelfTab === 'favorites' && st?.lib) {
      st.lib.cat = '★';
      st.lib.author = '';
      st.lib.pub = '';
      st.lib.group = '';
    } else if (st?.lib) {
      st.lib.sort = 'recent';
      if (typeof root.ABLSearchFilters?.render === 'function') root.ABLSearchFilters.render();
    }
    if (typeof root.renderLibrary === 'function') root.renderLibrary(true);
  }

  /* ---------- ربط الأحداث مرة واحدة فقط داخل #v-home ---------- */
  function bindEvents(homeEl) {
    if (state.boundEl === homeEl) return;
    state.boundEl = homeEl;

    homeEl.addEventListener('submit', (e) => {
      if (e.target && e.target.id === 'homeSearchForm') {
        e.preventDefault();
        runHomeSearch();
      }
    });

    homeEl.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'homeQ') {
        const clearBtn = homeEl.querySelector('#homeQClear');
        const hint = homeEl.querySelector('#homeSearchHint');
        if (clearBtn) clearBtn.hidden = !e.target.value;
        if (hint && !hint.hidden) hint.hidden = true;
      }
    });

    homeEl.addEventListener('click', (e) => {
      const t = e.target;
      if (!t || typeof t.closest !== 'function') return;

      if (t.closest('#homeQClear')) {
        const inp = homeEl.querySelector('#homeQ');
        const clearBtn = homeEl.querySelector('#homeQClear');
        const hint = homeEl.querySelector('#homeSearchHint');
        if (inp) { inp.value = ''; inp.focus?.(); }
        if (clearBtn) clearBtn.hidden = true;
        if (hint) hint.hidden = true;
        return;
      }

      const sc = t.closest('[data-hscope]');
      if (sc) {
        setSearchScope(sc.dataset.hscope);
        homeEl.querySelector('#homeSearchHint')?.setAttribute('hidden', '');
        return;
      }

      if (t.closest('#homeAdvBtn')) {
        openAdvancedFiltersFromHome();
        return;
      }

      const rq = t.closest('[data-home-rq]');
      if (rq) {
        const q = rq.dataset.homeRq || '';
        const inp = homeEl.querySelector('#homeQ');
        if (inp) inp.value = q;
        const clearBtn = homeEl.querySelector('#homeQClear');
        if (clearBtn) clearBtn.hidden = !q;
        runHomeSearch(q, 'text');
        return;
      }

      const stBtn = t.closest('[data-hshelf]');
      if (stBtn) {
        setShelfTab(stBtn.dataset.hshelf);
        return;
      }

      if (t.closest('[data-home-shelf-more]')) {
        openShelfMore();
        return;
      }

      if (t.closest('[data-home-appearance]')) {
        openAppearanceSettingsFromHome();
        return;
      }
    });

    homeEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target?.closest?.('.hd-book-item[data-open]');
      if (card && e.target === card) {
        e.preventDefault();
        if (typeof root.openBook === 'function') {
          root.openBook(card.dataset.open, +card.dataset.page || undefined);
        }
      }
    });
  }

  /* ---------- الدالة الرئيسية لإعادة الرسم ---------- */
  function render() {
    if (typeof document === 'undefined') return null;
    const homeEl = document.getElementById('v-home');
    if (!homeEl) return null;

    ensureShell(homeEl);
    bindEvents(homeEl);

    const snap = buildSnapshot();
    if (!state.shelfUserPicked && !snap.recentEntries.length && snap.favBooks.length > 0) {
      state.shelfTab = 'favorites';
    }

    const summaryEl = homeEl.querySelector('#homeScopeSummary');
    if (summaryEl) {
      if (snap.totalBooks > 0) {
        summaryEl.innerHTML = `<strong>${fmtN(snap.totalBooks)}</strong> كتاب · <strong>${fmtN(snap.corePages)}</strong> صفحة مفهرسة`;
      } else {
        summaryEl.textContent = 'تعمل محلياً على جهازك';
      }
    }

    renderSearchScopeUI(homeEl);

    const rqBox = homeEl.querySelector('#homeRecentQueries');
    if (rqBox) {
      if (snap.recentQueries.length > 0) {
        rqBox.hidden = false;
        rqBox.innerHTML = `<span class="hd-rq-label">أبحاثك الأخيرة:</span>` +
          snap.recentQueries.map((q) => `<button type="button" class="hd-rq-btn" data-home-rq="${escH(q)}" dir="auto">${escH(q)}</button>`).join('');
      } else {
        rqBox.hidden = true;
        rqBox.innerHTML = '';
      }
    }

    const srcBox = homeEl.querySelector('#homeSourcesStatus');
    if (srcBox) srcBox.innerHTML = renderSourcesStatusHTML(snap);

    const statsBox = homeEl.querySelector('#homeStats');
    if (statsBox) statsBox.innerHTML = renderMetricsHTML(snap);

    const recList = homeEl.querySelector('#homeRecentList');
    if (recList) {
      recList.innerHTML = snap.recentEntries.length
        ? snap.recentEntries.slice(0, MAX_RECENT_BOOKS).map((e) => renderBookItemHTML(e.book, e)).join('')
        : `<div class="hd-empty">ابدأ بفتح أي كتاب من مكتبتك، وستجد أحدث قراءاتك مرتبة هنا مع موضع التوقف.</div>`;
    }

    const favList = homeEl.querySelector('#homeFavoriteList');
    if (favList) {
      favList.innerHTML = snap.favBooks.length
        ? snap.favBooks.slice(0, MAX_FAV_BOOKS).map((m) => {
          const st = getS();
          const h = st?.history?.[m.key] || null;
          return renderBookItemHTML(m, h);
        }).join('')
        : `<div class="hd-empty">لم تضف كتباً إلى المفضلة بعد. افتح قائمة خيارات أي كتاب (⋯) واختر «إضافة إلى المفضلة».</div>`;
    }

    renderShelfTabUI(homeEl, snap);

    const marksBox = homeEl.querySelector('#homeMarks');
    if (marksBox) marksBox.innerHTML = renderActivityHTML(snap);

    const catsBox = homeEl.querySelector('#homeCats');
    if (catsBox) catsBox.innerHTML = renderTopicsHTML(snap);

    // Async safe highlights read (only once per TTL/invalidation, never blocks initial render)
    if (snap.isDbReady) {
      refreshHighlightsCache(() => {
        if (homeEl.classList.contains('on')) {
          const fresh = buildSnapshot();
          const mBox = homeEl.querySelector('#homeMarks');
          const sBox = homeEl.querySelector('#homeStats');
          if (mBox) mBox.innerHTML = renderActivityHTML(fresh);
          if (sBox) sBox.innerHTML = renderMetricsHTML(fresh);
        }
      });
    }

    return snap;
  }

  root.MaktabatunaHome = {
    VERSION,
    SEARCH_PLACEHOLDERS,
    render,
    invalidateHighlights,
    getSnapshot: buildSnapshot,
    setShelfTab,
    setSearchScope,
    runHomeSearch,
    openAdvancedFiltersFromHome,
    openAppearanceSettingsFromHome,
    openShelfMore,
    formatRelDate,
    clampPct
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
