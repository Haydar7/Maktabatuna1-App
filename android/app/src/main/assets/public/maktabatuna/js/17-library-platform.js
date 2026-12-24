/* =====================================================================
   مكتبتنا — منصة المصادر الموحّدة، مدير مهام الفهرسة، وإحصاءات الباحث
   تعمل فوق قاعدة البيانات الحالية abl-local-library v2 دون تغيير تدميري
   للمخطط، ودون نسخ الملفات الشخصية إلى externalPages.
   ===================================================================== */
(function (root) {
  'use strict';

  const JOB_STATES = Object.freeze({
    pending: 'في الانتظار',
    indexing: 'قيد الفهرسة',
    paused: 'متوقف مؤقتاً',
    resumed: 'مستأنف',
    completed: 'مكتمل',
    failed: 'فشل',
    needs_permission: 'يحتاج إلى صلاحية',
    unsupported_format: 'صيغة غير مدعومة',
    corrupt_file: 'ملف معطوب',
    security_blocked: 'تجاوز حدود الأمان',
    skipped: 'تم تخطيه',
    pending_ocr: 'بانتظار OCR'
  });

  const KV_KEYS = Object.freeze({
    sources: 'mp_sourcesRegistry_v1',
    handles: 'mp_sourceHandles_v1',
    catalog: 'mp_personalCatalog_v1',
    stats: 'mp_researchStats_v1',
    jobState: 'mp_indexingJob_v1'
  });

  const MAX_CACHE_BOOKS = 6;
  const MAX_TERM_DOCS_PER_SOURCE = 250000;
  const ACTIVE_IDLE_MS = 90000; // 90s inactivity stops reading timer

  const escHtml = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtNum = n => Number(n || 0).toLocaleString('en-US');
  const nowTs = () => Date.now();
  const makeId = (p = 'id') => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function emptyStats() {
    return {
      v: 1,
      reading: {
        activeSeconds: 0,
        sessions: 0,
        openedBooks: {}, // bookKey -> { count, activeSeconds, lastTs, progress, completed, started }
        lastReadKey: '',
        lastReadTs: 0
      },
      search: {
        total: 0,
        zeroResult: 0,
        totalResultsReturned: 0,
        queries: {}, // normalized -> { raw, count, zero }
        sourcesUsed: { core: 0, personal: 0, archive: 0 },
        topBooks: {} // bookKey -> count
      },
      indexing: {
        runs: 0,
        lastRunMs: 0,
        totalDurationMs: 0,
        discovered: 0,
        indexed: 0,
        skipped: 0,
        errors: 0,
        nestedArchives: 0,
        securityBlocked: 0,
        pendingOcr: 0,
        failed: 0,
        seenFileSigs: {}, // dedupe stats on re-index of identical signature
        byFormat: {} // canonical ext -> { discovered, imported, parsed, indexed, pending, failed, lastError }
      }
    };
  }

  function normFmtKey(extOrName) {
    const REG = root.MaktabatunaFormatRegistry;
    if (REG && typeof REG.normalizeExt === 'function') {
      const n = REG.normalizeExt(extOrName);
      if (n) return n;
    }
    const raw = String(extOrName || '').toLowerCase().trim().replace(/^\./, '');
    return raw || 'unknown';
  }

  function ensureFmtBucket(ext) {
    const k = normFmtKey(ext);
    if (!P.stats.indexing.byFormat || typeof P.stats.indexing.byFormat !== 'object') {
      P.stats.indexing.byFormat = {};
    }
    if (!P.stats.indexing.byFormat[k]) {
      P.stats.indexing.byFormat[k] = { discovered: 0, imported: 0, parsed: 0, indexed: 0, pending: 0, failed: 0, lastError: '' };
    }
    return P.stats.indexing.byFormat[k];
  }

  function bumpFmtStat(ext, field, errMsg) {
    const b = ensureFmtBucket(ext);
    if (typeof b[field] === 'number') b[field]++;
    if (errMsg) b.lastError = String(errMsg).slice(0, 180);
  }

  function detectCapabilities() {
    const hasWin = typeof window !== 'undefined';
    const hasNav = typeof navigator !== 'undefined';
    let inIframe = false;
    try { inIframe = hasWin && window.self !== window.top; } catch (_) { inIframe = true; }
    const memGB = hasNav && Number(navigator.deviceMemory) ? Number(navigator.deviceMemory) : 4;
    const isAndroid = hasNav && /Android/i.test(navigator.userAgent || '');
    const isIOS = hasNav && /iPad|iPhone|iPod/i.test(navigator.userAgent || '');
    const hasCapacitor = !!(hasWin && (window.Capacitor || window.AndroidBridge));
    const profile = memGB <= 2 ? 'low' : memGB <= 4 ? 'balanced' : 'high';
    return {
      showDirectoryPicker: !!(hasWin && typeof window.showDirectoryPicker === 'function'),
      fileSystemHandles: !!(hasWin && typeof window.FileSystemDirectoryHandle === 'function'),
      decompressionStream: typeof DecompressionStream === 'function',
      webWorker: typeof Worker === 'function',
      storagePersist: !!(hasNav && navigator.storage && typeof navigator.storage.persist === 'function'),
      inIframe,
      isAndroid,
      isIOS,
      hasCapacitor,
      deviceMemoryGB: memGB,
      profile
    };
  }

  /** هوية ثابتة للكتاب لا تعتمد على اسم الملف وحده. */
  function makeLogicalBookKey(sourceKind, sourceId, relPath, chain, fingerprint) {
    const A = root.MaktabatunaFormats;
    const normKind = sourceKind === 'archive' ? 'archive' : 'personal';
    const basis = [normKind, sourceId || 'src', relPath || '', Array.isArray(chain) ? chain.join('!/') : '', fingerprint || ''].join('|');
    const hash = A ? A.fnv1a64Hex(basis) : String(basis.length);
    return normKind + ':' + hash;
  }

  /**
   * فهرس مقلوب خفيف للملفات الشخصية والأرشيفات (بدون نسخ نص الكتاب الكامل!).
   * يحفظ فقط: الكلمة المطبّعة -> مصفوفة معرّفات الكتب + قائمة الكتب الخفيفة.
   */
  function createCompactSourceIndex() {
    return { terms: Object.create(null), pairs: 0 };
  }

  function addDocToCompactIndex(idx, docSlot, titleNorm, authorsNorm, textNorm) {
    const seen = new Set();
    const feed = (str) => {
      if (!str) return;
      const parts = str.split(/\s+/);
      for (let i = 0; i < parts.length; i++) {
        const t = parts[i];
        if (t.length < 2 || t.length > 40) continue;
        if (seen.has(t)) continue;
        seen.add(t);
        if (idx.pairs >= MAX_TERM_DOCS_PER_SOURCE) return;
        let arr = idx.terms[t];
        if (!arr) { arr = []; idx.terms[t] = arr; }
        arr.push(docSlot);
        idx.pairs++;
      }
    };
    feed(titleNorm);
    feed(authorsNorm);
    feed(textNorm);
  }

  function queryCompactIndex(idx, terms, smartMatch) {
    if (!idx || !idx.terms || !terms.length) return [];
    let acc = null;
    for (let i = 0; i < terms.length; i++) {
      const q = terms[i];
      let hits = idx.terms[q] ? idx.terms[q].slice() : null;
      if (!hits && smartMatch && q.length >= 3) {
        const set = new Set();
        for (const k in idx.terms) {
          if (k.startsWith(q)) {
            const arr = idx.terms[k];
            for (let j = 0; j < arr.length; j++) set.add(arr[j]);
            if (set.size > 5000) break;
          }
        }
        hits = set.size ? [...set] : null;
      }
      if (!hits || !hits.length) return [];
      const hSet = new Set(hits);
      acc = acc ? acc.filter(x => hSet.has(x)) : hits;
      if (!acc.length) return [];
    }
    return acc || [];
  }

  /** تنسيق زمن القراءة بالعربية */
  function formatDuration(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (s < 60) return s + ' ثانية';
    const m = Math.floor(s / 60);
    if (m < 60) return m + ' دقيقة';
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem ? `${h} س ${rem} د` : `${h} ساعة`;
  }

  // الحالة الداخلية الحية للمنصة (بدون تحميل نصوص الكتب الكاملة في الذاكرة)
  const P = {
    initialized: false,
    caps: detectCapabilities(),
    sources: [], // [{ id, kind:'personal'|'archive', name, mode:'dir'|'files', status, fileCount, bookCount, nestedCount, lastScan, permissionNote }]
    handles: new Map(), // sourceId -> FileSystemDirectoryHandle
    memFiles: new Map(), // sourceId + '::' + relPath -> File
    catalog: new Map(), // bookKey -> lightweight metadata (NO full text!)
    sourceIndexes: new Map(), // sourceId -> { terms, slots: [bookKey...], pairs }
    pageCache: [], // LRU max 6 open books { key, list, by }
    stats: emptyStats(),
    activeSourceFilter: 'all', // 'all' | 'core' | 'personal' | 'archive'
    activeExtFilter: '',
    lockedSources: new Set(),
    job: {
      id: '',
      status: 'pending',
      sourceId: '',
      sourceName: '',
      discovered: 0,
      processed: 0,
      indexed: 0,
      booksExtracted: 0,
      skipped: 0,
      errors: 0,
      securityBlocked: 0,
      nestedArchives: 0,
      startedAt: 0,
      finishedAt: 0,
      paused: false,
      cancelled: false,
      currentItem: '',
      items: [], // recent task items (capped at 120 for UI)
      failedQueue: [] // retryable items
    },
    timer: {
      activeKey: '',
      lastActivityTs: 0,
      handle: 0,
      dirty: false,
      saveTicks: 0
    }
  };

  async function kvRead(key, fallback) {
    if (typeof kvGet !== 'function' || typeof S === 'undefined' || !S.db) return fallback;
    try { return await kvGet(key, fallback); } catch (_) { return fallback; }
  }
  async function kvWrite(key, val) {
    if (typeof kvSet !== 'function' || typeof S === 'undefined' || !S.db) return false;
    try { await kvSet(key, val); return true; } catch (_) { return false; }
  }

  function mergeStatsObj(raw) {
    const base = emptyStats();
    if (!raw || typeof raw !== 'object') return base;
    if (raw.reading && typeof raw.reading === 'object') {
      base.reading.activeSeconds = Number(raw.reading.activeSeconds) || 0;
      base.reading.sessions = Number(raw.reading.sessions) || 0;
      base.reading.openedBooks = (raw.reading.openedBooks && typeof raw.reading.openedBooks === 'object') ? { ...raw.reading.openedBooks } : {};
      base.reading.lastReadKey = String(raw.reading.lastReadKey || '');
      base.reading.lastReadTs = Number(raw.reading.lastReadTs) || 0;
    }
    if (raw.search && typeof raw.search === 'object') {
      base.search.total = Number(raw.search.total) || 0;
      base.search.zeroResult = Number(raw.search.zeroResult) || 0;
      base.search.totalResultsReturned = Number(raw.search.totalResultsReturned) || 0;
      base.search.queries = (raw.search.queries && typeof raw.search.queries === 'object') ? { ...raw.search.queries } : {};
      base.search.sourcesUsed = { ...base.search.sourcesUsed, ...(raw.search.sourcesUsed || {}) };
      base.search.topBooks = (raw.search.topBooks && typeof raw.search.topBooks === 'object') ? { ...raw.search.topBooks } : {};
    }
    if (raw.indexing && typeof raw.indexing === 'object') {
      base.indexing.runs = Number(raw.indexing.runs) || 0;
      base.indexing.lastRunMs = Number(raw.indexing.lastRunMs) || 0;
      base.indexing.totalDurationMs = Number(raw.indexing.totalDurationMs) || 0;
      base.indexing.discovered = Number(raw.indexing.discovered) || 0;
      base.indexing.indexed = Number(raw.indexing.indexed) || 0;
      base.indexing.skipped = Number(raw.indexing.skipped) || 0;
      base.indexing.errors = Number(raw.indexing.errors) || 0;
      base.indexing.nestedArchives = Number(raw.indexing.nestedArchives) || 0;
      base.indexing.securityBlocked = Number(raw.indexing.securityBlocked) || 0;
      base.indexing.seenFileSigs = (raw.indexing.seenFileSigs && typeof raw.indexing.seenFileSigs === 'object') ? { ...raw.indexing.seenFileSigs } : {};
    }
    return base;
  }

  async function saveRegistry() { await kvWrite(KV_KEYS.sources, P.sources); }
  async function saveCatalog() { await kvWrite(KV_KEYS.catalog, [...P.catalog.values()]); }
  async function saveStats() { await kvWrite(KV_KEYS.stats, P.stats); }
  async function saveJobSnapshot() {
    const snap = { ...P.job, items: P.job.items.slice(0, 80), failedQueue: [] };
    await kvWrite(KV_KEYS.jobState, snap);
  }
  async function saveHandles() {
    try {
      const obj = {};
      for (const [id, h] of P.handles) obj[id] = h;
      await kvWrite(KV_KEYS.handles, obj);
    } catch (_) {}
  }

  /* ---------- متابعة زمن القراءة النشط (دون احتساب الوقت في الخلفية) ---------- */
  function isReaderActuallyActive() {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') return false;
    const readerView = document.getElementById('v-reader');
    if (!readerView || !readerView.classList.contains('on')) return false;
    if (!P.timer.activeKey) return false;
    if (nowTs() - P.timer.lastActivityTs > ACTIVE_IDLE_MS) return false;
    return true;
  }

  function startReadingTimer() {
    if (P.timer.handle || typeof setInterval !== 'function') return;
    P.timer.handle = setInterval(() => {
      if (!isReaderActuallyActive()) return;
      const k = P.timer.activeKey;
      P.stats.reading.activeSeconds++;
      const entry = P.stats.reading.openedBooks[k] || (P.stats.reading.openedBooks[k] = { count: 0, activeSeconds: 0, lastTs: nowTs(), progress: 0, started: false, completed: false });
      entry.activeSeconds++;
      entry.lastTs = nowTs();
      if (entry.activeSeconds >= 30) entry.started = true;
      P.timer.dirty = true;
      P.timer.saveTicks++;
      if (P.timer.saveTicks >= 15) {
        P.timer.saveTicks = 0;
        P.timer.dirty = false;
        saveStats();
      }
    }, 1000);
  }

  function markReaderActivity() {
    P.timer.lastActivityTs = nowTs();
  }

  function recordBookOpen(bookKey, page, totalPages) {
    if (!bookKey) return;
    const ts = nowTs();
    const isNewSession = P.timer.activeKey !== bookKey;
    P.timer.activeKey = bookKey;
    P.timer.lastActivityTs = ts;
    const entry = P.stats.reading.openedBooks[bookKey] || (P.stats.reading.openedBooks[bookKey] = { count: 0, activeSeconds: 0, lastTs: ts, progress: 0, started: false, completed: false });
    if (isNewSession) {
      entry.count++;
      P.stats.reading.sessions++;
    }
    entry.lastTs = ts;
    if (totalPages > 0 && page > 0) {
      const pct = Math.min(100, Math.round((page / totalPages) * 100));
      entry.progress = Math.max(entry.progress || 0, pct);
      if (page >= 2) entry.started = true;
      if (totalPages >= 2 && pct >= 95) entry.completed = true;
    }
    P.stats.reading.lastReadKey = bookKey;
    P.stats.reading.lastReadTs = ts;
    saveStats();
    startReadingTimer();
  }

  function recordBookClose() {
    P.timer.activeKey = '';
    if (P.timer.dirty) {
      P.timer.dirty = false;
      P.timer.saveTicks = 0;
      saveStats();
    }
  }

  function recordSearchEvent(query, sourceCounts, resultCount, topBookKeys) {
    const F = root.MaktabatunaFormats;
    const qNorm = F ? F.normalizeArabic(query || '', 'search_smart') : String(query || '').trim().toLowerCase();
    P.stats.search.total++;
    P.stats.search.totalResultsReturned += Math.max(0, Number(resultCount) || 0);
    if (!resultCount) P.stats.search.zeroResult++;
    if (qNorm) {
      const rec = P.stats.search.queries[qNorm] || (P.stats.search.queries[qNorm] = { raw: String(query).trim().slice(0, 80), count: 0, zero: 0 });
      rec.count++;
      if (!resultCount) rec.zero++;
      // Keep top 120 queries bounded
      const keys = Object.keys(P.stats.search.queries);
      if (keys.length > 150) {
        keys.sort((a, b) => P.stats.search.queries[b].count - P.stats.search.queries[a].count);
        const kept = {};
        for (let i = 0; i < 120; i++) kept[keys[i]] = P.stats.search.queries[keys[i]];
        P.stats.search.queries = kept;
      }
    }
    if (sourceCounts) {
      for (const sk of ['core', 'personal', 'archive']) {
        if (sourceCounts[sk] > 0) P.stats.search.sourcesUsed[sk] = (P.stats.search.sourcesUsed[sk] || 0) + 1;
      }
    }
    if (Array.isArray(topBookKeys)) {
      for (let i = 0; i < Math.min(topBookKeys.length, 5); i++) {
        const bk = topBookKeys[i];
        P.stats.search.topBooks[bk] = (P.stats.search.topBooks[bk] || 0) + 1;
      }
    }
    saveStats();
  }

  /* ---------- المسح التكراري للمجلدات دون نقل أو نسخ الملفات ---------- */
  async function scanDirectoryRecursive(dirHandle, sourceId, prefix = '', out = [], depth = 0) {
    if (depth > 8) return out;
    for await (const [name, entry] of dirHandle.entries()) {
      const relPath = prefix ? (prefix + '/' + name) : name;
      if (entry.kind === 'directory') {
        await scanDirectoryRecursive(entry, sourceId, relPath, out, depth + 1);
      } else if (entry.kind === 'file') {
        try {
          const file = await entry.getFile();
          P.memFiles.set(sourceId + '::' + relPath, file);
          out.push({ relPath, file });
        } catch (err) {
          out.push({ relPath, error: err && err.message || 'تعذر قراءة الملف' });
        }
      }
    }
    return out;
  }

  function pushJobLog(state, path, reason) {
    P.job.items.unshift({ state, path, reason: reason || '', ts: nowTs() });
    if (P.job.items.length > 120) P.job.items.length = 120;
  }

  function isArchiveFile(name) {
    const A = root.MaktabatunaArchive;
    const ext = A ? A.extOf(name) : '';
    return ['zip', 'tar', 'gz', 'tgz', 'tar.gz', '7z', 'rar', 'bz2', 'xz', 'tar.bz2', 'tar.xz'].includes(ext);
  }

  function isCorePartZip(fileName) {
    return /\.zip$/i.test(fileName);
  }

  function addCatalogBook(meta) {
    P.catalog.set(meta.key, meta);
    if (typeof S !== 'undefined' && S.books && S.booksArr) {
      const enriched = {
        ...meta,
        _s: root.MaktabatunaFormats
          ? root.MaktabatunaFormats.normalizeArabic([meta.title, (meta.authors || []).map(a => a.name).join(' '), meta.publisher, (meta.categories || []).join(' '), meta.ext].join(' '), 'search_smart')
          : String(meta.title || '').toLowerCase()
      };
      S.books.set(meta.key, enriched);
      const pos = S.booksArr.findIndex(x => x.key === meta.key);
      if (pos >= 0) S.booksArr[pos] = enriched;
      else S.booksArr.push(enriched);
      S.sortOrders = {};
    }
  }

  function removeSourceBooksFromMemory(sourceId) {
    for (const [k, m] of [...P.catalog]) {
      if (m.sourceId === sourceId) {
        P.catalog.delete(k);
        if (typeof S !== 'undefined' && S.books && S.booksArr) {
          S.books.delete(k);
        }
      }
    }
    if (typeof S !== 'undefined' && S.booksArr) {
      S.booksArr = S.booksArr.filter(b => b.sourceId !== sourceId);
      S.sortOrders = {};
    }
    P.sourceIndexes.delete(sourceId);
  }

  function mergeCatalogIntoMemory() {
    if (typeof S === 'undefined' || !S.books || !S.booksArr) return 0;
    const kept = S.booksArr.filter(b => b.sourceKind !== 'personal' && b.sourceKind !== 'archive');
    for (const [k, m] of [...S.books]) {
      if (m.sourceKind === 'personal' || m.sourceKind === 'archive') S.books.delete(k);
    }
    const F = root.MaktabatunaFormats;
    let added = 0;
    for (const m of P.catalog.values()) {
      const enriched = {
        ...m,
        _s: F
          ? F.normalizeArabic([m.title, (m.authors || []).map(a => a.name).join(' '), m.publisher, (m.categories || []).join(' '), m.ext].join(' '), 'search_smart')
          : String(m.title || '').toLowerCase()
      };
      S.books.set(m.key, enriched);
      kept.push(enriched);
      added++;
    }
    S.booksArr = kept;
    S.sortOrders = {};
    return added;
  }

  async function syncCatalogIntoAppState() {
    if (typeof S === 'undefined' || !S.books || !S.booksArr) return;
    mergeCatalogIntoMemory();
    if (typeof renderLibrary === 'function') renderLibrary(true);
    if (typeof renderHome === 'function' && document.getElementById('v-home')?.classList.contains('on')) renderHome();
  }

  async function waitWhilePaused() {
    while (P.job.paused && !P.job.cancelled) {
      await new Promise(r => setTimeout(r, 180));
    }
  }

  async function indexSingleBookBytes(source, relPath, chain, bytes, size, mtime, idxObj, slots, isNested) {
    const F = root.MaktabatunaFormats;
    const A = root.MaktabatunaArchive;
    const displayName = chain.length > 1 ? chain[chain.length - 1] : relPath.split('/').pop();
    const rawExt = A ? A.extOf(displayName) : '';
    const fmtKey = normFmtKey(rawExt);
    const headSlice = bytes.subarray(0, Math.min(bytes.length, 4096));
    const fp = F.fnv1a64Hex([size, mtime, chain.join('!/')].join(':'), headSlice);
    const sourceKind = isNested ? 'archive' : 'personal';
    const key = makeLogicalBookKey(sourceKind, source.id, relPath, chain, fp);

    // Incremental skip check (dedupe unchanged files)
    const prev = P.catalog.get(key);
    if (prev && prev.size === size && prev.mtime === mtime && prev.fingerprint === fp && (prev.indexStatus === 'completed' || prev.indexStatus === 'pending_ocr')) {
      pushJobLog('skipped', chain.join('!/'), 'لم يتغير منذ الفهرسة السابقة');
      P.job.skipped++;
      return { status: 'skipped', key };
    }

    bumpFmtStat(fmtKey, 'discovered');
    const parsed = await F.parseDocument(bytes, displayName, { limits: P.caps.profile });
    if (!parsed.ok) {
      const targetFmt = parsed.ext ? normFmtKey(parsed.ext) : fmtKey;
      const errReason = parsed.message || 'صيغة غير مدعومة أو ملف معطوب';
      bumpFmtStat(targetFmt, 'failed', errReason);
      const isUnsupported = parsed.code === 'FORMAT_REQUIRES_LIBRARY' || parsed.code === 'UNSUPPORTED_FORMAT';
      const isBlocked = parsed.code === 'FILE_ENCRYPTED' || parsed.code === 'DRM_PROTECTED' || parsed.code === 'ZIP_BOMB_SIZE';
      const logState = isBlocked ? 'security_blocked' : (isUnsupported ? 'unsupported_format' : 'failed');
      pushJobLog(logState, chain.join('!/'), errReason);
      if (isBlocked) P.job.securityBlocked++;
      else if (isUnsupported) P.job.skipped++;
      else P.job.errors++;
      return { status: logState, key, code: parsed.code, message: errReason };
    }

    const canonFmt = normFmtKey(parsed.format || fmtKey);
    const pageCount = parsed.pages.length;
    const isImageOnly = canonFmt === 'jpg' || canonFmt === 'png' || canonFmt === 'webp' || canonFmt === 'tiff';
    const hasNativeText = !isImageOnly && parsed.pages.some(pg => (pg.text || '').trim().length > 0);
    const needsOcr = Boolean(parsed.ocrCandidate || isImageOnly || (canonFmt === 'pdf' && !hasNativeText));
    const idxStatus = hasNativeText ? 'completed' : (needsOcr ? 'pending_ocr' : 'completed');

    bumpFmtStat(canonFmt, 'imported');
    if (hasNativeText) bumpFmtStat(canonFmt, 'parsed');
    if (idxStatus === 'pending_ocr') {
      bumpFmtStat(canonFmt, 'pending');
      P.job.pendingOcr = (P.job.pendingOcr || 0) + 1;
    }

    const meta = {
      key,
      source: isNested ? 'ARC' : 'PER',
      sourceKind,
      sourceId: source.id,
      sourceName: source.name,
      relPath,
      archiveChain: chain.length > 1 ? chain.slice() : null,
      archiveUri: chain.length > 1 ? chain.join('!/') : '',
      ext: canonFmt,
      title: parsed.title || displayName,
      authors: parsed.authors || [],
      publisher: parsed.publisher || '',
      print_year: parsed.year || '',
      language: parsed.language || '',
      categories: [isNested ? 'أرشيفات متداخلة' : (isImageOnly ? 'صور ومستندات مصوّرة' : 'مكتبتي الشخصية')],
      pages: pageCount,
      pageCount,
      pages_count: pageCount,
      size,
      mtime,
      fingerprint: fp,
      part: source.name,
      external: false, // STRICT: NEVER copy personal/archive text into externalPages!
      onDemand: true,
      hasNativeText,
      ocrCandidate: needsOcr,
      pageClass: isImageOnly ? 'image_only' : (canonFmt === 'pdf' ? (hasNativeText ? (needsOcr ? 'mixed' : 'native_text') : 'image_only') : 'native_text'),
      indexStatus: idxStatus,
      accessStatus: 'connected',
      tocCount: (parsed.toc || []).length,
      indexedAt: nowTs()
    };

    addCatalogBook(meta);
    const slot = slots.length;
    slots.push(key);
    const titleNorm = F.normalizeArabic(meta.title, 'search_smart');
    const authNorm = F.normalizeArabic((meta.authors || []).map(a => a.name).join(' '), 'search_smart');
    // Sample normalized tokens across pages without storing full raw text in RAM/IDB!
    const textParts = [];
    let budget = 180000;
    for (let i = 0; i < parsed.pages.length && budget > 0; i++) {
      const piece = (parsed.pages[i].text || '').slice(0, budget);
      if (piece) {
        textParts.push(piece);
        budget -= piece.length;
      }
    }
    const textNorm = F.normalizeArabic(textParts.join(' '), 'search_smart');
    if (hasNativeText) {
      addDocToCompactIndex(idxObj, slot, titleNorm, authNorm, textNorm);
      bumpFmtStat(canonFmt, 'indexed');
      P.job.booksExtracted++;
      const note = needsOcr
        ? `${fmtNum(pageCount)} صفحة · ${canonFmt.toUpperCase()} (نص أصلي + صفحات مختلطة بانتظار OCR)`
        : `${fmtNum(pageCount)} صفحة · ${canonFmt.toUpperCase()}`;
      pushJobLog('completed', chain.join('!/'), note);
      return { status: 'completed', key, fp, ext: canonFmt };
    } else {
      // Title-only searchability until OCR runs — DO NOT count as text-indexed!
      addDocToCompactIndex(idxObj, slot, titleNorm, authNorm, canonFmt);
      const note = isImageOnly
        ? `${fmtNum(pageCount)} صفحة · ${canonFmt.toUpperCase()} — مستورد كمرجع وبانتظار OCR محلي`
        : `${fmtNum(pageCount)} صفحة · PDF مصوّر — مستورد وبانتظار OCR محلي`;
      pushJobLog('pending_ocr', chain.join('!/'), note);
      return { status: 'pending_ocr', key, fp, ext: canonFmt };
    }
  }

  /** تشغيل فهرسة مصدر شخصي أو أرشيفات متداخلة عبر مدير المهام المركزي. */
  async function runSourceIndexing(sourceId, fileItems) {
    if (P.lockedSources.has(sourceId)) {
      if (typeof toast === 'function') toast('توجد مهمة فهرسة نشطة بالفعل لهذا المصدر');
      return;
    }
    const source = P.sources.find(s => s.id === sourceId);
    if (!source) return;
    const F = root.MaktabatunaFormats;
    const A = root.MaktabatunaArchive;
    if (!F || !A) {
      if (typeof toast === 'function') toast('وحدات الأرشيفات والمحلّلات غير محمّلة');
      return;
    }

    P.lockedSources.add(sourceId);
    const t0 = nowTs();
    const list = Array.isArray(fileItems) ? fileItems : [];
    P.job = {
      id: makeId('job'),
      status: 'indexing',
      sourceId,
      sourceName: source.name,
      discovered: list.length,
      processed: 0,
      indexed: 0,
      booksExtracted: 0,
      skipped: 0,
      errors: 0,
      securityBlocked: 0,
      nestedArchives: 0,
      startedAt: t0,
      finishedAt: 0,
      paused: false,
      cancelled: false,
      currentItem: '',
      items: [],
      failedQueue: []
    };

    const idxObj = createCompactSourceIndex();
    const slots = [];
    const seenSigsThisRun = new Set();
    let nestedCountThisSource = 0;

    renderPlatformUI();
    try {
      for (let i = 0; i < list.length; i++) {
        await waitWhilePaused();
        if (P.job.cancelled) break;
        const item = list[i];
        P.job.currentItem = item.relPath || (item.file && item.file.name) || '';
        if (item.error) {
          P.job.errors++;
          P.job.processed++;
          P.job.failedQueue.push(item);
          pushJobLog('failed', P.job.currentItem, item.error);
          renderJobProgressOnly();
          continue;
        }
        const f = item.file;
        const relPath = item.relPath || f.name;
        const ext = A.extOf(f.name);
        const fileSig = [sourceId, relPath, f.size, f.lastModified].join('|');
        seenSigsThisRun.add(fileSig);

        try {
          const REG = root.MaktabatunaFormatRegistry;
          if (isArchiveFile(f.name)) {
            bumpFmtStat(ext, 'discovered');
            const tree = await A.inspectArchiveTree(f, relPath, {
              limits: P.caps.profile,
              includeFile: (entryName) => {
                const ee = A.extOf(entryName);
                return REG ? REG.isDocumentExt(ee) : (F.SUPPORTED_EXTS.has(ee) || Boolean(root.MaktabatunaOcr?.isOcrExtension?.(ee)));
              }
            });
            P.job.nestedArchives += tree.nestedArchives;
            nestedCountThisSource += tree.nestedArchives;
            for (const b of tree.blocked) {
              P.job.securityBlocked++;
              bumpFmtStat(ext, 'failed', `${b.code}: ${b.reason}`);
              pushJobLog('security_blocked', b.path, `${b.code}: ${b.reason}`);
            }
            for (const er of tree.errors) {
              const isSkip = ['ARCHIVE_REQUIRES_NATIVE_OR_WASM', 'ARCHIVE_UNSUPPORTED_METHOD', 'RAR_PROPRIETARY_COMPRESSION'].includes(er.code);
              const isSec = ['ARCHIVE_ENCRYPTED', 'FILE_ENCRYPTED', 'DRM_PROTECTED', 'ZIP_ENCRYPTED'].includes(er.code);
              const st = isSec ? 'security_blocked' : isSkip ? 'unsupported_format' : 'corrupt_file';
              if (isSec) P.job.securityBlocked++;
              else if (isSkip) P.job.skipped++;
              else P.job.errors++;
              bumpFmtStat(ext, 'failed', er.message);
              pushJobLog(st, er.path, er.message);
            }
            let archiveExtractedCount = 0;
            for (const entry of tree.files) {
              await waitWhilePaused();
              if (P.job.cancelled) break;
              try {
                const bytes = await A.readNestedEntry(f, entry.chain, { limits: P.caps.profile });
                const r = await indexSingleBookBytes(source, relPath, entry.chain, bytes, entry.size, f.lastModified, idxObj, slots, true);
                if (r.status === 'completed' || r.status === 'pending_ocr') archiveExtractedCount++;
              } catch (err) {
                const code = (err && err.code) || '';
                bumpFmtStat(entry.ext || ext, 'failed', err && err.message || String(err));
                if (['ZIP_BOMB_SIZE', 'ZIP_BOMB_RATIO', 'ZIP_BOMB_TOTAL', 'PATH_TRAVERSAL', 'ZIP_ENCRYPTED', 'ARCHIVE_ENCRYPTED', 'FILE_ENCRYPTED', 'DRM_PROTECTED', 'MAX_DEPTH'].includes(code)) {
                  P.job.securityBlocked++;
                  pushJobLog('security_blocked', entry.uri, err.message);
                } else if (['ARCHIVE_REQUIRES_NATIVE_OR_WASM', 'ARCHIVE_UNSUPPORTED_METHOD', 'RAR_PROPRIETARY_COMPRESSION'].includes(code)) {
                  P.job.skipped++;
                  pushJobLog('unsupported_format', entry.uri, err.message);
                } else {
                  P.job.errors++;
                  pushJobLog('corrupt_file', entry.uri, err.message || String(err));
                }
              }
            }
            if (archiveExtractedCount > 0) {
              bumpFmtStat(ext, 'imported');
              bumpFmtStat(ext, 'indexed');
              P.job.indexed++;
            } else if (!tree.errors.length && !tree.blocked.length) {
              pushJobLog('skipped', relPath, 'الأرشيف لا يحتوي على كتب أو مستندات مدعومة');
              P.job.skipped++;
            }
          } else if (F.SUPPORTED_EXTS.has(ext) || (REG && REG.isDocumentExt(ext))) {
            const isOcrExt = Boolean(REG ? REG.isOcrExt(ext) : root.MaktabatunaOcr?.isOcrExtension?.(ext));
            const srcUri = (item.uri || f.uri || (f.__safUri) || '');
            const isHugeSaf = isOcrExt && srcUri && (f.size || 0) > 36 * 1024 * 1024 && root.MaktabatunaAndroidBridge?.ocr?.isAvailable?.();
            if (isHugeSaf) {
              // Giant SAF PDF/Image on Android: register metadata lazily without loading full file into RAM
              const sType = root.MaktabatunaOcr.sourceTypeForExt(ext);
              const fp = F.fnv1a64Hex(`${sourceId}|${relPath}|${f.size || 0}|${f.lastModified || 0}`);
              const key = makeLogicalBookKey(source.kind, sourceId, relPath, [relPath], fp);
              const cleanTitle = String(relPath.split('/').pop() || f.name || key).replace(/\.[^.]+$/, '');
              const pageClass = root.MaktabatunaOcr.classifyPageContent({ ext, sourceType: sType, nativeTextLength: 0, hasImages: true });
              const canonFmt = normFmtKey(ext);
              const meta = {
                key, title: cleanTitle, authors: [], publisher: '', categories: ['مستندات مصوّرة (OCR)'],
                ext: canonFmt, size: f.size || 0, lastModified: f.lastModified || 0, fingerprint: fp,
                sourceId, sourceKind: source.kind, sourceName: source.name, relPath, sourceUri: srcUri,
                sourceType: sType, pageClass, ocrCandidate: true, hasNativeText: false,
                indexStatus: 'pending_ocr', external: false, onDemand: true, pageCount: 1, pages: 1
              };
              try {
                const info = await root.MaktabatunaAndroidBridge.ocr.inspectSource({ bookKey: key, uri: srcUri, sourceType: sType });
                if (info?.pageCount > 0) { meta.pageCount = info.pageCount; meta.pages = info.pageCount; }
              } catch (_) {}
              bumpFmtStat(canonFmt, 'discovered');
              bumpFmtStat(canonFmt, 'imported');
              bumpFmtStat(canonFmt, 'pending');
              P.job.pendingOcr = (P.job.pendingOcr || 0) + 1;
              addCatalogBook(meta);
              const slotIdx = slots.length;
              slots.push(key);
              addDocToCompactIndex(idxObj, slotIdx, F.normalizeArabic(cleanTitle, 'search_smart'), '', canonFmt);
              pushJobLog('pending_ocr', relPath, sType === 'pdf_renderer' ? 'PDF كبير مسجّل للمعالجة عند الطلب (OCR)' : 'صورة مسجّلة للمعالجة عند الطلب (OCR)');
            } else {
              const bytes = new Uint8Array(await f.arrayBuffer());
              const r = await indexSingleBookBytes(source, relPath, [relPath], bytes, f.size, f.lastModified, idxObj, slots, false);
              if (r.status === 'completed') P.job.indexed++;
            }
          } else {
            const info = F.getFormatInfo(ext);
            bumpFmtStat(ext, 'discovered');
            bumpFmtStat(ext, 'failed', info ? info.limitations : ('صيغة غير مدعومة: .' + (ext || 'unknown')));
            P.job.skipped++;
            pushJobLog('unsupported_format', relPath, info ? info.limitations : ('صيغة غير مدعومة: .' + (ext || 'unknown')));
          }
        } catch (err) {
          bumpFmtStat(ext, 'failed', err && err.message || String(err));
          P.job.errors++;
          P.job.failedQueue.push(item);
          pushJobLog('failed', relPath, err && err.message || String(err));
        }

        P.job.processed++;
        if (i % 2 === 0 || i === list.length - 1) {
          renderJobProgressOnly();
          await new Promise(r => setTimeout(r, 0)); // yield to keep mobile UI responsive
        }
      }

      // Persist compact index for this source ONLY (never full text!)
      P.sourceIndexes.set(sourceId, { terms: idxObj.terms, slots, pairs: idxObj.pairs });
      await kvWrite('mp_pidx_' + sourceId, { terms: idxObj.terms, slots, pairs: idxObj.pairs });

      source.fileCount = list.length;
      source.bookCount = [...P.catalog.values()].filter(b => b.sourceId === sourceId).length;
      source.nestedCount = nestedCountThisSource;
      source.lastScan = nowTs();
      source.status = 'connected';
      source.permissionNote = '';

      const dur = nowTs() - t0;
      P.job.finishedAt = nowTs();
      P.job.status = P.job.cancelled ? 'paused' : (P.job.errors && !P.job.indexed ? 'failed' : 'completed');
      P.job.currentItem = '';

      // Update indexing stats without double-counting unchanged file signatures
      P.stats.indexing.runs++;
      P.stats.indexing.lastRunMs = dur;
      P.stats.indexing.totalDurationMs += dur;
      P.stats.indexing.nestedArchives += P.job.nestedArchives;
      P.stats.indexing.securityBlocked += P.job.securityBlocked;
      for (const sig of seenSigsThisRun) {
        if (!P.stats.indexing.seenFileSigs[sig]) {
          P.stats.indexing.seenFileSigs[sig] = 1;
          P.stats.indexing.discovered++;
        }
      }
      // Recompute unique indexed & pending counts strictly from catalog (prevents inflation on reindex!)
      const catArr = [...P.catalog.values()];
      P.stats.indexing.indexed = catArr.filter(b => b.indexStatus !== 'pending_ocr' && b.hasNativeText !== false).length;
      P.stats.indexing.pendingOcr = catArr.filter(b => b.indexStatus === 'pending_ocr').length;
      P.stats.indexing.skipped = P.job.skipped;
      P.stats.indexing.errors = P.job.errors;
      P.stats.indexing.failed = Object.values(P.stats.indexing.byFormat || {}).reduce((s, b) => s + (b.failed || 0), 0);

      await Promise.all([saveRegistry(), saveCatalog(), saveStats(), saveJobSnapshot()]);
      await syncCatalogIntoAppState();
      if (typeof toast === 'function') {
        toast(P.job.cancelled ? 'أُوقفت المهمة بأمان' : `اكتملت الفهرسة: ${fmtNum(P.job.booksExtracted)} كتاب من «${source.name}»`);
      }
    } finally {
      P.lockedSources.delete(sourceId);
      renderPlatformUI();
    }
  }

  /* ---------- ربط مجلد شخصي أو ملفات/أرشيفات بدون نسخ ---------- */
  async function scanSafTree(treeUri, sourceId) {
    const ab = root.MaktabatunaAndroidBridge;
    const entries = await ab.saf.listTree(treeUri, { maxDepth: 8, maxEntries: 30000 });
    const out = [];
    for (const e of entries) {
      P.memFiles.set(sourceId + '::' + e.relPath, e.file);
      out.push({ relPath: e.relPath, file: e.file });
    }
    return out;
  }

  async function linkPersonalDirectory() {
    const ab = root.MaktabatunaAndroidBridge;
    if (ab && ab.saf && ab.saf.isAvailable()) {
      try {
        const picked = await ab.saf.pickDirectory();
        if (!picked) return;
        const existing = P.sources.find(s => s.kind === 'personal' && s.mode === 'saf_tree' && s.safUri === picked.uri);
        const source = existing || {
          id: makeId('src'),
          kind: 'personal',
          mode: 'saf_tree',
          safUri: picked.uri,
          name: picked.name || 'مجلد خارجي',
          status: 'connected',
          fileCount: 0,
          bookCount: 0,
          nestedCount: 0,
          lastScan: 0,
          permissionNote: picked.persisted
            ? 'مرتبط بصلاحية SAF دائمة من موقع الملفات الأصلي دون نسخ.'
            : 'مرتبط عبر SAF لهذه الجلسة؛ قد يلزم إعادة المنح لاحقاً.'
        };
        if (!existing) P.sources.push(source);
        source.status = 'connected';
        P.handles.set(source.id, { __safTree: true, uri: picked.uri, name: picked.name });
        await saveHandles();
        await saveRegistry();
        const files = await scanSafTree(picked.uri, source.id);
        if (typeof toast === 'function') toast(`تم مسح «${source.name}» (${fmtNum(files.length)} ملف) دون نسخ`);
        await runSourceIndexing(source.id, files);
      } catch (err) {
        if (typeof toast === 'function') toast('تعذر ربط المجلد عبر SAF: ' + (err && err.message || err));
      }
      return;
    }
    if (!P.caps.showDirectoryPicker) {
      if (typeof toast === 'function') toast('هذا المتصفح لا يدعم اختيار مجلد مباشر؛ استخدم زر «ربط ملفات أو أرشيفات».');
      document.getElementById('mpFileInput')?.click();
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'read' });
      const existing = P.sources.find(s => s.kind === 'personal' && s.mode === 'dir' && s.name === handle.name);
      const source = existing || {
        id: makeId('src'),
        kind: 'personal',
        mode: 'dir',
        name: handle.name || 'مجلد شخصي',
        status: 'connected',
        fileCount: 0,
        bookCount: 0,
        nestedCount: 0,
        lastScan: 0,
        permissionNote: 'الصلاحية مؤقتة لجلسة المتصفح؛ قد يلزم تجديدها بعد إعادة التشغيل.'
      };
      if (!existing) P.sources.push(source);
      source.status = 'connected';
      P.handles.set(source.id, handle);
      await saveHandles();
      await saveRegistry();
      const files = await scanDirectoryRecursive(handle, source.id);
      if (typeof toast === 'function') toast(`تم مسح «${source.name}»: ${fmtNum(files.length)} ملف`);
      await runSourceIndexing(source.id, files);
    } catch (err) {
      if (err && err.name !== 'AbortError' && typeof toast === 'function') {
        toast('تعذر ربط المجلد: ' + (err.message || err));
      }
    }
  }

  async function linkPersonalFiles(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    const A = root.MaktabatunaArchive;
    const allArchives = files.every(f => isArchiveFile(f.name));
    const source = {
      id: makeId('src'),
      kind: allArchives ? 'archive' : 'personal',
      mode: 'files',
      name: files.length === 1 ? files[0].name : `${allArchives ? 'أرشيفات' : 'ملفات شخصية'} (${files.length})`,
      status: 'connected',
      fileCount: files.length,
      bookCount: 0,
      nestedCount: 0,
      lastScan: 0,
      permissionNote: 'مربوطة لهذه الجلسة فقط دون نسخها لمساحة التطبيق.'
    };
    P.sources.push(source);
    await saveRegistry();
    const items = files.map(f => {
      const rel = f.webkitRelativePath || f.name;
      P.memFiles.set(source.id + '::' + rel, f);
      return { relPath: rel, file: f, archiveKind: A ? A.detectArchiveKind(f.name) : '' };
    });
    await runSourceIndexing(source.id, items);
  }

  async function reconnectSource(sourceId, askUser) {
    const src = P.sources.find(s => s.id === sourceId);
    if (!src) return false;
    const handle = P.handles.get(sourceId);
    const ab = root.MaktabatunaAndroidBridge;
    if ((src.mode === 'saf_tree' || (handle && handle.__safTree)) && ab && ab.saf && ab.saf.isAvailable()) {
      const uri = src.safUri || (handle && handle.uri);
      if (!uri) {
        src.status = 'needs_permission';
        src.permissionNote = 'مرجع SAF مفقود؛ أعد ربط المجلد من جهازك. علاماتك وملاحظاتك محفوظة.';
        await saveRegistry();
        renderPlatformUI();
        return false;
      }
      const st = await ab.saf.checkPermission(uri);
      if (st.granted && st.exists) {
        src.status = 'connected';
        src.permissionNote = 'مرتبط بصلاحية SAF دائمة دون نسخ.';
        await saveRegistry();
        const files = await scanSafTree(uri, sourceId);
        renderPlatformUI();
        if (askUser) await runSourceIndexing(sourceId, files);
        return true;
      }
      if (askUser) {
        const picked = await ab.saf.pickDirectory();
        if (picked) {
          src.safUri = picked.uri;
          src.name = picked.name || src.name;
          src.status = 'connected';
          src.permissionNote = 'أُعيد ربط المجلد بنجاح دون فقدان الفهرس أو الملاحظات.';
          P.handles.set(sourceId, { __safTree: true, uri: picked.uri, name: src.name });
          await saveHandles();
          await saveRegistry();
          const files = await scanSafTree(picked.uri, sourceId);
          renderPlatformUI();
          await runSourceIndexing(sourceId, files);
          return true;
        }
      }
      src.status = st.exists ? 'needs_permission' : 'disconnected';
      src.permissionNote = st.exists
        ? 'فُقدت صلاحية القراءة للمجلد؛ اضغط «إعادة الربط» لاستعادتها.'
        : 'المجلد غير متاح (نُقل أو حُذف أو نزعت بطاقة الذاكرة)؛ علاماتك وملاحظاتك محفوظة.';
      await saveRegistry();
      renderPlatformUI();
      return false;
    }
    if (!handle) {
      src.status = 'needs_permission';
      src.permissionNote = 'ملفات الجلسة غير محفوظة تلقائياً في المتصفح؛ أعد اختيارها لفتح النصوص.';
      await saveRegistry();
      renderPlatformUI();
      if (askUser && typeof toast === 'function') toast('أعد اختيار المجلد أو الملفات لإعادة الربط');
      return false;
    }
    try {
      let perm = await handle.queryPermission({ mode: 'read' });
      if (perm !== 'granted' && askUser) perm = await handle.requestPermission({ mode: 'read' });
      if (perm === 'granted') {
        src.status = 'connected';
        src.permissionNote = '';
        await saveRegistry();
        const files = await scanDirectoryRecursive(handle, sourceId);
        await saveRegistry();
        renderPlatformUI();
        if (askUser) await runSourceIndexing(sourceId, files);
        return true;
      }
      src.status = 'needs_permission';
      src.permissionNote = 'اضغط «إعادة الربط» لمنح المتصفح صلاحية القراءة لهذا المجلد.';
      await saveRegistry();
      renderPlatformUI();
      return false;
    } catch (err) {
      src.status = 'disconnected';
      src.permissionNote = 'تعذر الوصول للمجلد (ربما نُقل أو حُذف). علاماتك وملاحظاتك محفوظة.';
      await saveRegistry();
      renderPlatformUI();
      return false;
    }
  }

  async function removeSource(sourceId) {
    const src = P.sources.find(s => s.id === sourceId);
    if (!src) return;
    const ok = typeof appConfirm === 'function'
      ? await appConfirm('إلغاء ربط المصدر', `هل تريد إلغاء ربط «${src.name}» من مكتبتنا؟ لن يُحذف أو يُنقل أي ملف أصلي من جهازك، وستبقى علاماتك وملاحظاتك محفوظة.`, { ok: 'إلغاء الربط', danger: true })
      : true;
    if (!ok) return;
    const oldHandle = P.handles.get(sourceId);
    const oldSafUri = src.safUri || (oldHandle && oldHandle.__safTree ? oldHandle.uri : '');
    if (oldSafUri && root.MaktabatunaAndroidBridge?.saf?.isAvailable()) {
      root.MaktabatunaAndroidBridge.saf.releasePermission(oldSafUri).catch(() => {});
    }
    P.sources = P.sources.filter(s => s.id !== sourceId);
    P.handles.delete(sourceId);
    removeSourceBooksFromMemory(sourceId);
    for (const k of [...P.memFiles.keys()]) if (k.startsWith(sourceId + '::')) P.memFiles.delete(k);
    await Promise.all([saveRegistry(), saveHandles(), saveCatalog(), kvWrite('mp_pidx_' + sourceId, null)]);
    await syncCatalogIntoAppState();
    renderPlatformUI();
    if (typeof toast === 'function') toast('أُلغي ربط المصدر دون مساس بالملفات الأصلية');
  }

  /* ---------- قراءة كتاب شخصي/أرشيف متداخل عند الطلب (بلا externalPages) ---------- */
  async function getBookPagesOnDemand(key) {
    const cached = P.pageCache.find(x => x.key === key);
    if (cached) return cached;
    const meta = P.catalog.get(key);
    if (!meta) throw new Error('الكتاب غير مسجل في فهرس المصادر الشخصية');
    if (meta.ocrCandidate && !meta.hasNativeText && root.MaktabatunaAndroidBridge?.ocr?.isAvailable?.() && root.MaktabatunaOcr?.getBookPagesForReader) {
      return root.MaktabatunaOcr.getBookPagesForReader(meta);
    }
    let file = P.memFiles.get(meta.sourceId + '::' + meta.relPath);
    if (!file) {
      const ok = await reconnectSource(meta.sourceId, true);
      if (ok) file = P.memFiles.get(meta.sourceId + '::' + meta.relPath);
    }
    if (!file) {
      if (meta.ocrCandidate && root.MaktabatunaOcr?.getBookPagesForReader) {
        return root.MaktabatunaOcr.getBookPagesForReader(meta);
      }
      throw new Error('FILE_MISSING:' + (meta.sourceName || meta.relPath));
    }
    const A = root.MaktabatunaArchive;
    const F = root.MaktabatunaFormats;
    let bytes;
    if (Array.isArray(meta.archiveChain) && meta.archiveChain.length > 1) {
      bytes = await A.readNestedEntry(file, meta.archiveChain, { limits: P.caps.profile });
    } else {
      bytes = new Uint8Array(await file.arrayBuffer());
    }
    const parsed = await F.parseDocument(bytes, meta.archiveChain ? meta.archiveChain[meta.archiveChain.length - 1] : meta.relPath, { limits: P.caps.profile });
    if (!parsed.ok || !parsed.pages.length) throw new Error(parsed.message || 'تعذر استخراج صفحات الكتاب');
    // Attach read-only image objectURL preview for JPG/PNG/WEBP/TIFF without modifying original file
    const REG = root.MaktabatunaFormatRegistry;
    if (REG && REG.isImageExt(parsed.format || meta.ext) && typeof URL !== 'undefined' && typeof Blob !== 'undefined') {
      const mime = (REG.getByExt(parsed.format || meta.ext)?.mimeTypes?.[0]) || 'application/octet-stream';
      try {
        const previewUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        for (const pg of parsed.pages) pg.previewUrl = previewUrl;
      } catch (_) {}
    }
    const by = new Map();
    for (const pg of parsed.pages) by.set(pg.page, pg);
    const out = { key, list: parsed.pages, by, toc: parsed.toc || [], capabilities: parsed.capabilities || null, previewUrl: '' };
    if (parsed.pages[0]?.previewUrl) out.previewUrl = parsed.pages[0].previewUrl;
    P.pageCache.unshift(out);
    if (P.pageCache.length > MAX_CACHE_BOOKS) {
      const evicted = P.pageCache.pop();
      if (evicted && evicted.previewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try { URL.revokeObjectURL(evicted.previewUrl); } catch (_) {}
      }
    }
    return out;
  }

  /* ---------- البحث في الكتب الشخصية والأرشيفات ---------- */
  function searchPersonalCatalog(query, opts) {
    const F = root.MaktabatunaFormats;
    const qNorm = F ? F.normalizeArabic(query || '', 'search_smart') : String(query || '').trim().toLowerCase();
    const terms = qNorm ? qNorm.split(/\s+/).filter(t => t.length >= 2) : [];
    const wantKind = (opts && opts.sourceKind) || P.activeSourceFilter || 'all';
    const wantExt = String((opts && opts.ext) || P.activeExtFilter || '').toLowerCase();
    const smart = !opts || opts.smart !== false;
    const out = [];
    const seenFp = new Set();

    if (!terms.length) {
      for (const m of P.catalog.values()) {
        if (wantKind !== 'all' && m.sourceKind !== wantKind) continue;
        if (wantExt && m.ext !== wantExt) continue;
        out.push({ key: m.key, meta: m, score: 1 });
      }
      return out;
    }

    for (const [srcId, idxObj] of P.sourceIndexes) {
      const slots = queryCompactIndex(idxObj, terms, smart);
      for (let i = 0; i < slots.length; i++) {
        const bk = idxObj.slots[slots[i]];
        const m = P.catalog.get(bk);
        if (!m) continue;
        if (wantKind !== 'all' && m.sourceKind !== wantKind) continue;
        if (wantExt && m.ext !== wantExt) continue;
        // Deduplicate identical copies by content fingerprint while keeping different files distinct
        const dedupeKey = m.fingerprint + ':' + m.size;
        if (seenFp.has(dedupeKey)) continue;
        seenFp.add(dedupeKey);
        const titleHit = F && F.normalizeArabic(m.title, 'search_smart').includes(terms[0]) ? 5 : 0;
        out.push({ key: bk, meta: m, score: 2 + titleHit });
      }
    }
    return out.sort((a, b) => b.score - a.score);
  }

  /* ---------- تصدير/استيراد بيانات المنصة داخل النسخة الاحتياطية v4 ---------- */
  function getBackupPayload() {
    let design = '', scopeV2 = '', pinned = '';
    try { design = localStorage.getItem('abl-design-v3') || ''; } catch (_) {}
    try { scopeV2 = localStorage.getItem('ab-scope-v2') || ''; } catch (_) {}
    try { pinned = localStorage.getItem('abl-reader-pinned') || ''; } catch (_) {}
    return {
      designSettings: design,
      searchScopeV2: scopeV2,
      readerPinned: pinned,
      sourcesRegistry: P.sources.map(s => ({ ...s })), // metadata ONLY — NO original files!
      personalCatalog: [...P.catalog.values()], // metadata ONLY — NO full text!
      researchStats: P.stats
    };
  }

  async function restoreBackupPayload(payload) {
    const report = { sourcesAdded: 0, catalogAdded: 0, conflicts: 0, designSkipped: false };
    if (!payload || typeof payload !== 'object') return report;
    try {
      if (typeof payload.designSettings === 'string' && payload.designSettings.length > 0) {
        if (payload.designSettings.length < 2000000) {
          localStorage.setItem('abl-design-v3', payload.designSettings);
          root.reloadDesignSettings?.();
        } else {
          report.designSkipped = true;
        }
      }
      if (typeof payload.searchScopeV2 === 'string' && payload.searchScopeV2.length > 0 && payload.searchScopeV2.length < 20000) localStorage.setItem('ab-scope-v2', payload.searchScopeV2);
      if (typeof payload.readerPinned === 'string' && payload.readerPinned.length > 0 && payload.readerPinned.length < 50000) localStorage.setItem('abl-reader-pinned', payload.readerPinned);
    } catch (_) {
      report.designSkipped = true;
    }
    if (Array.isArray(payload.sourcesRegistry)) {
      for (const s of payload.sourcesRegistry) {
        if (!s || typeof s.id !== 'string') continue;
        if (!P.sources.some(x => x.id === s.id)) {
          P.sources.push({ ...s, status: 'needs_permission', permissionNote: 'مستعاد من نسخة احتياطية — أعد ربط المجلد لفتح الملفات.' });
          report.sourcesAdded++;
        } else {
          report.conflicts++;
        }
      }
      await saveRegistry();
    }
    if (Array.isArray(payload.personalCatalog)) {
      for (const m of payload.personalCatalog) {
        if (!m || typeof m.key !== 'string') continue;
        if (!P.catalog.has(m.key)) {
          P.catalog.set(m.key, { ...m, accessStatus: 'needs_permission', external: false });
          report.catalogAdded++;
        } else {
          report.conflicts++;
        }
      }
      await saveCatalog();
      await syncCatalogIntoAppState();
    }
    if (payload.researchStats && typeof payload.researchStats === 'object') {
      P.stats = mergeStatsObj(payload.researchStats);
      await saveStats();
    }
    renderPlatformUI();
    return report;
  }

  /* ---------- رسم الواجهة داخل #v-index (مرتبطة بحالة حقيقية فقط) ---------- */
  function ensurePlatformContainers() {
    const idxView = document.getElementById('v-index');
    if (!idxView) return null;
    let host = document.getElementById('mpHost');
    if (!host) {
      host = document.createElement('div');
      host.id = 'mpHost';
      if (typeof window.insertIndexCard === 'function') window.insertIndexCard(host, 4);
      else idxView.appendChild(host);
    }
    return host;
  }

  function renderJobProgressOnly() {
    const box = document.getElementById('mpJobSummary');
    if (!box) return;
    const j = P.job;
    const pct = j.discovered ? Math.min(100, Math.round((j.processed / j.discovered) * 100)) : 0;
    const stText = j.paused ? JOB_STATES.paused : (JOB_STATES[j.status] || j.status);
    box.innerHTML = `<div class="bar"><i style="width:${pct}%"></i></div>
      <div class="mp-job-stats">
        <span>الحالة: <b>${escHtml(stText)}</b></span>
        <span>المكتشفة: <b>${fmtNum(j.discovered)}</b></span>
        <span>المعالجة: <b>${fmtNum(j.processed)}</b></span>
        <span>الكتب المستخرجة: <b>${fmtNum(j.booksExtracted)}</b></span>
        <span>متخطاة: <b>${fmtNum(j.skipped)}</b></span>
        <span>أخطاء: <b>${fmtNum(j.errors)}</b></span>
        <span>محظورة أمنياً: <b>${fmtNum(j.securityBlocked)}</b></span>
        <span>أرشيفات متداخلة: <b>${fmtNum(j.nestedArchives)}</b></span>
      </div>
      ${j.currentItem ? `<div class="mp-path">جارٍ فحص: ${escHtml(j.currentItem)}</div>` : ''}`;
  }

  async function renderStatsDashboard() {
    const el = document.getElementById('stats');
    if (!el) return;
    const coreCount = (typeof S !== 'undefined' && S.booksArr) ? S.booksArr.filter(b => b.sourceKind !== 'personal' && b.sourceKind !== 'archive').length : 0;
    const catList = [...P.catalog.values()];
    const personalCount = catList.filter(b => b.sourceKind === 'personal').length;
    const archiveCount = catList.filter(b => b.sourceKind === 'archive').length;
    const pendingOcrCount = catList.filter(b => b.indexStatus === 'pending_ocr').length;
    const indexedPersonalCount = catList.filter(b => b.indexStatus !== 'pending_ocr' && b.hasNativeText !== false).length;
    const corePages = (typeof S !== 'undefined' && S.parts) ? S.parts.reduce((a, p) => a + (p.pages || 0), 0) : 0;
    const exts = new Set(catList.map(b => b.ext).filter(Boolean));
    let idbMB = 'غير متاح';
    try { const e = await navigator.storage.estimate(); if (e && e.usage !== undefined) idbMB = (e.usage / 1048576).toFixed(1) + ' MB'; } catch (_) {}

    let extPagesCount = 0;
    try {
      if (typeof S !== 'undefined' && S.db && typeof C !== 'undefined') {
        extPagesCount = await C.reqP(S.db.transaction('externalPages', 'readonly').objectStore('externalPages').count());
      }
    } catch (_) {}

    const rBooks = Object.values(P.stats.reading.openedBooks || {});
    const started = rBooks.filter(b => b.started).length;
    const completed = rBooks.filter(b => b.completed).length;
    const topQ = Object.values(P.stats.search.queries || {}).sort((a, b) => b.count - a.count).slice(0, 3).map(x => `${x.raw} (${x.count})`).join('، ') || '—';

    // Build honest per-format breakdown (combining persistent stats + live catalog + opened/displayed books)
    const fmtMap = P.stats.indexing.byFormat || {};
    const openedKeys = new Set(Object.keys(P.stats.reading.openedBooks || {}));
    const liveFmtCounts = new Map();
    for (const b of catList) {
      const k = normFmtKey(b.ext);
      if (!liveFmtCounts.has(k)) liveFmtCounts.set(k, { imported: 0, displayed: 0, indexed: 0, pending: 0 });
      const lc = liveFmtCounts.get(k);
      lc.imported++;
      if (openedKeys.has(b.key)) lc.displayed++;
      if (b.indexStatus === 'pending_ocr') lc.pending++;
      else if (b.hasNativeText !== false) lc.indexed++;
    }
    const allFmtKeys = [...new Set([...Object.keys(fmtMap), ...liveFmtCounts.keys()])].sort();
    const fmtRows = allFmtKeys.map(k => {
      const st = fmtMap[k] || {};
      const lv = liveFmtCounts.get(k) || { imported: 0, displayed: 0, indexed: 0, pending: 0 };
      const discovered = Math.max(st.discovered || 0, lv.imported);
      const imported = Math.max(st.imported || 0, lv.imported);
      const parsed = st.parsed || lv.indexed;
      const displayed = lv.displayed;
      const indexed = Math.max(lv.indexed, 0);
      const pending = lv.pending;
      const failed = st.failed || 0;
      const reason = st.lastError ? escHtml(st.lastError) : '—';
      return `<tr><td><b>${escHtml(k.toUpperCase())}</b></td><td>${fmtNum(discovered)}</td><td>${fmtNum(imported)}</td><td>${fmtNum(parsed)}</td><td>${fmtNum(displayed)}</td><td>${fmtNum(indexed)}</td><td>${fmtNum(pending)}</td><td>${fmtNum(failed)}</td><td class="mute">${reason}</td></tr>`;
    }).join('');
    const fmtBreakdownHtml = fmtRows
      ? `<div class="mp-stat-group" style="margin-top:10px"><h3>تفصيل الإحصاءات حسب الصيغة</h3><div class="mp-matrix-wrap"><table class="t mp-matrix"><thead><tr><th>الصيغة</th><th>مكتشف</th><th>مستورد</th><th>محلّل</th><th>معروض</th><th>مفهرس</th><th>بانتظار OCR</th><th>فاشل</th><th>آخر سبب</th></tr></thead><tbody>${fmtRows}</tbody></table></div></div>`
      : '';

    el.innerHTML = `<div class="mp-stats-grid">
      <div class="mp-stat-group"><h3>المكتبة والتخزين</h3>
        <div class="mp-kv"><span>كتب المكتبة الأساسية</span><b>${fmtNum(coreCount)}</b></div>
        <div class="mp-kv"><span>كتب المجلدات الشخصية</span><b>${fmtNum(personalCount)}</b></div>
        <div class="mp-kv"><span>كتب داخل الأرشيفات</span><b>${fmtNum(archiveCount)}</b></div>
        <div class="mp-kv"><span>صفحات الفهرس الأساسي</span><b>${fmtNum(corePages)}</b></div>
        <div class="mp-kv"><span>صيغ شخصية مسجّلة</span><b>${fmtNum(exts.size)}</b></div>
        <div class="mp-kv"><span>المصادر المرتبطة</span><b>${fmtNum(P.sources.length + ((typeof S !== 'undefined' && S.parts?.length) ? 1 : 0))}</b></div>
        <div class="mp-kv"><span>مساحة IndexedDB</span><b>${escHtml(idbMB)}</b></div>
        <div class="mp-kv"><span>سجلات externalPages القديمة</span><b>${fmtNum(extPagesCount)}</b></div>
      </div>
      <div class="mp-stat-group"><h3>القراءة النشطة</h3>
        <div class="mp-kv"><span>الكتب التي فُتحت</span><b>${fmtNum(rBooks.length)}</b></div>
        <div class="mp-kv"><span>كتب بدأ الباحث قراءتها</span><b>${fmtNum(started)}</b></div>
        <div class="mp-kv"><span>كتب مكتملة (≥95%)</span><b>${fmtNum(completed)}</b></div>
        <div class="mp-kv"><span>جلسات القراءة</span><b>${fmtNum(P.stats.reading.sessions)}</b></div>
        <div class="mp-kv"><span>الزمن النشط الفعلي</span><b>${escHtml(formatDuration(P.stats.reading.activeSeconds))}</b></div>
        <div class="mp-kv"><span>آخر قراءة</span><b>${P.stats.reading.lastReadTs ? escHtml(new Date(P.stats.reading.lastReadTs).toLocaleDateString('ar')) : '—'}</b></div>
      </div>
      <div class="mp-stat-group"><h3>البحث</h3>
        <div class="mp-kv"><span>إجمالي عمليات البحث</span><b>${fmtNum(P.stats.search.total)}</b></div>
        <div class="mp-kv"><span>نتائج معادة إجمالاً</span><b>${fmtNum(P.stats.search.totalResultsReturned)}</b></div>
        <div class="mp-kv"><span>بحث بلا نتائج</span><b>${fmtNum(P.stats.search.zeroResult)}</b></div>
        <div class="mp-kv"><span>الأكثر بحثاً</span><b style="font-size:.76rem;font-weight:600">${escHtml(topQ)}</b></div>
      </div>
      <div class="mp-stat-group"><h3>الفهرسة</h3>
        <div class="mp-kv"><span>مرات الفهرسة</span><b>${fmtNum(P.stats.indexing.runs)}</b></div>
        <div class="mp-kv"><span>ملفات مكتشفة (فريدة)</span><b>${fmtNum(P.stats.indexing.discovered)}</b></div>
        <div class="mp-kv"><span>مفهرسة نصياً بنجاح</span><b>${fmtNum(indexedPersonalCount)}</b></div>
        <div class="mp-kv"><span>بانتظار التعرف الضوئي (OCR)</span><b>${fmtNum(pendingOcrCount)}</b></div>
        <div class="mp-kv"><span>أرشيفات متداخلة معالجة</span><b>${fmtNum(P.stats.indexing.nestedArchives)}</b></div>
        <div class="mp-kv"><span>محظورة بأمان / أخطاء</span><b>${fmtNum(P.stats.indexing.securityBlocked)} / ${fmtNum(P.stats.indexing.errors)}</b></div>
        <div class="mp-kv"><span>زمن آخر مهمة</span><b>${P.stats.indexing.lastRunMs ? (P.stats.indexing.lastRunMs / 1000).toFixed(2) + ' ث' : '—'}</b></div>
      </div>
    </div>${fmtBreakdownHtml}`;
  }

  function renderSourceFilterBar() {
    const deep = document.getElementById('libDeepWrap');
    const browse = document.getElementById('libBrowseWrap');
    if (!browse) return;
    let bar = document.getElementById('mpSourceFilterBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'mpSourceFilterBar';
      bar.className = 'mp-src-filters';
      bar.setAttribute('aria-label', 'تصفية حسب مصدر الكتاب');
      browse.prepend(bar);
    }
    const items = [
      ['all', 'كل المصادر'],
      ['core', 'المكتبة الأساسية'],
      ['personal', 'مجلداتي الشخصية'],
      ['archive', 'الأرشيفات']
    ];
    bar.innerHTML = items.map(([k, lbl]) =>
      `<button type="button" class="${P.activeSourceFilter === k ? 'active' : ''}" data-mp-src="${k}">${lbl}</button>`
    ).join('');
    bar.style.display = P.catalog.size > 0 ? 'flex' : 'none';
    void deep;
  }

  function renderPlatformUI() {
    const host = ensurePlatformContainers();
    renderSourceFilterBar();
    renderStatsDashboard();
    if (!host) return;

    const F = root.MaktabatunaFormats;
    const A = root.MaktabatunaArchive;
    const caps = P.caps;
    const capMsg = caps.hasCapacitor
      ? 'بيئة هجينة (Android/Capacitor) متاحة: يمكن تفعيل صلاحيات SAF الدائمة وSQLite FTS5 من الطبقة الأصلية.'
      : caps.showDirectoryPicker
        ? `بيئة متصفح سطح مكتب${caps.inIframe ? ' داخل iframe' : ''}: يدعم اختيار المجلدات محلياً دون نقل الملفات، لكن قد يتطلب المتصفح إعادة منح الصلاحية بعد إعادة التشغيل. الصلاحيات الدائمة على Android وتوسّع 100,000–200,000 كتاب فعلياً يتطلبان تغليفاً أصلياً (Capacitor/Kotlin + SAF + SQLite FTS5).`
        : 'هذا المتصفح لا يدعم showDirectoryPicker؛ يمكنك ربط ملفات أو أرشيفات محلية لهذه الجلسة عبر «ربط ملفات أو أرشيفات» دون نسخها إلى التطبيق.';

    const srcCards = P.sources.map(s => {
      const stCls = s.status === 'connected' ? 'ok' : s.status === 'needs_permission' ? 'warn' : 'err';
      const stLbl = s.status === 'connected' ? 'متصل' : s.status === 'needs_permission' ? 'يحتاج صلاحية' : 'غير متصل';
      const kindLbl = s.kind === 'archive' ? 'مصدر أرشيفات' : 'مجلد شخصي';
      return `<div class="mp-src-box">
        <h3><span>${escHtml(s.name)}</span><span class="mp-status ${stCls}">${stLbl}</span></h3>
        <div class="mp-src-meta">${kindLbl} · الملفات: <b>${fmtNum(s.fileCount)}</b> · الكتب: <b>${fmtNum(s.bookCount)}</b>${s.nestedCount ? ` · أرشيفات متداخلة: <b>${fmtNum(s.nestedCount)}</b>` : ''}</div>
        ${s.permissionNote ? `<div class="mp-path">${escHtml(s.permissionNote)}</div>` : ''}
        <div class="mp-actions">
          <button type="button" data-mp-reconnect="${escHtml(s.id)}">إعادة الربط / تحديث</button>
          <button type="button" class="danger" data-mp-remove="${escHtml(s.id)}">إلغاء الربط</button>
        </div>
      </div>`;
    }).join('');

    const coreBooksCount = (typeof S !== 'undefined' && S.booksArr) ? S.booksArr.filter(b => b.sourceKind !== 'personal' && b.sourceKind !== 'archive').length : 0;
    const isRunning = P.lockedSources.size > 0;
    const jobRows = P.job.items.map(it => `<div class="mp-job-row"><span><b>${escHtml(JOB_STATES[it.state] || it.state)}</b> — ${escHtml(it.path)}</span><span class="mute">${escHtml(it.reason)}</span></div>`).join('') || '<div class="mute small">لا مهام فهرسة شخصية مسجّلة بعد.</div>';

    const REG = root.MaktabatunaFormatRegistry;
    const statusBadge = (status) => {
      if (REG && typeof REG.statusMeta === 'function') return REG.statusMeta(status);
      if (status === 'full' || status === 'supported') return { label: 'دعم كامل', cls: 'ok' };
      if (status === 'partial') return { label: 'دعم جزئي', cls: 'warn' };
      if (status === 'conditional') return { label: 'دعم مشروط', cls: 'cond' };
      if (status === 'ocr_required' || status === 'native_ocr_android') return { label: 'يحتاج OCR', cls: 'ocr' };
      return { label: 'غير مدعوم', cls: 'mute' };
    };
    const pickerAccept = REG && typeof REG.getPickerAccept === 'function' ? REG.getPickerAccept() : '';

    const docMatrix = (REG && typeof REG.getDocumentMatrix === 'function') ? REG.getDocumentMatrix() : (F ? F.FORMAT_MATRIX : []);
    const formatRows = docMatrix.map(r => {
      const sm = statusBadge(r.status);
      return `<tr><td><b>${escHtml(r.ext)}</b></td><td><span class="mp-status ${sm.cls}">${escHtml(sm.label)}</span></td><td>${r.extractsText ? 'نعم' : 'لا'}</td><td>${r.preservesStructure ? 'نعم' : 'لا'}</td><td>${escHtml(r.limitations || r.notes || '')}</td></tr>`;
    }).join('');

    const arcMatrix = (REG && typeof REG.getArchiveMatrix === 'function') ? REG.getArchiveMatrix() : (A ? A.ARCHIVE_MATRIX : []);
    const arcRows = arcMatrix.map(r => {
      const sm = statusBadge(r.status);
      return `<tr><td><b>${escHtml(r.ext)}</b></td><td><span class="mp-status ${sm.cls}">${escHtml(sm.label)}</span></td><td>${r.nested ? 'نعم' : 'لا'}</td><td>${escHtml(r.limitations || r.notes || '')}</td></tr>`;
    }).join('');

    host.innerHTML = `
      <div class="card mp-card">
        <div class="mp-head"><h2>٤. مصادر المكتبة الموحّدة (الأساسية · الشخصية · الأرشيفات)</h2><span class="mp-status ok">ملف الذاكرة: ${escHtml(caps.profile)}</span></div>
        <div class="mp-note ${caps.showDirectoryPicker ? '' : 'warn'}">${escHtml(capMsg)}</div>
        <p class="mp-sub">الملفات الشخصية والأرشيفات تبقى في مواقعها الأصلية ولا تُنسخ إلى <code>externalPages</code> ولا تُرفع إلى أي خادم. تُفهرس بياناتها وكلمات البحث محلياً فقط، وتُقرأ الصفحات عند الطلب.</p>
        <div class="mp-actions">
          <button type="button" class="pri" id="mpPickDir">ربط مجلد شخصي (مع المجلدات الفرعية)</button>
          <button type="button" id="mpPickFiles">ربط ملفات أو أرشيفات</button>
          <input type="file" id="mpFileInput" multiple accept="${escHtml(pickerAccept)}" hidden>
        </div>
        <div class="mp-src-grid">
          <div class="mp-src-box">
            <h3><span>المكتبة البحثية الأساسية</span><span class="mp-status ${coreBooksCount ? 'ok' : 'mute'}">${coreBooksCount ? 'جاهزة' : 'بانتظار الأجزاء'}</span></h3>
            <div class="mp-src-meta">الكتب المفهرسة: <b>${fmtNum(coreBooksCount)}</b> · الهدف: 100,000 ← 200,000+ كتاب.<br>تُدار عبر أجزاء ZIP القياسية أعلاه دون تخزينها داخل HTML.</div>
          </div>
          ${srcCards}
        </div>
      </div>

      <div class="card mp-card">
        <div class="mp-head"><h2>٥. مدير مهام الفهرسة المركزي</h2>
          <div class="mp-actions">
            <button type="button" id="mpJobPause" ${isRunning ? '' : 'disabled'}>${P.job.paused ? 'استئناف' : 'إيقاف مؤقت'}</button>
            <button type="button" id="mpJobCancel" class="danger" ${isRunning ? '' : 'disabled'}>إلغاء</button>
            <button type="button" id="mpJobRetry" ${(!isRunning && P.job.failedQueue.length) ? '' : 'disabled'}>إعادة محاولة الفشل (${fmtNum(P.job.failedQueue.length)})</button>
          </div>
        </div>
        <div id="mpJobSummary"></div>
        <details class="mp-details"${P.job.items.length ? ' open' : ''}><summary>سجل الفهرسة والأمان والتخطي (${fmtNum(P.job.items.length)})</summary><div class="mp-job-log">${jobRows}</div></details>
      </div>

      <div class="card mp-card">
        <details class="mp-details"><summary>مصفوفة دعم الصيغ والأرشيفات (شفافية كاملة)</summary>
          <div class="mp-matrix-wrap">
            <h3 style="margin:8px 0 4px;font-size:.9rem">الأرشيفات (العمق الأقصى الحالي: ${A ? A.mergeLimits(caps.profile).maxDepth : 4})</h3>
            <table class="t mp-matrix"><thead><tr><th>الصيغة</th><th>الحالة</th><th>متداخل</th><th>التفاصيل والقيود</th></tr></thead><tbody>${arcRows}</tbody></table>
            <h3 style="margin:12px 0 4px;font-size:.9rem">الكتب والمستندات والجداول والصور</h3>
            <table class="t mp-matrix"><thead><tr><th>الصيغة</th><th>الحالة</th><th>استخراج نص</th><th>حفظ البنية</th><th>الملاحظات والقيود</th></tr></thead><tbody>${formatRows}</tbody></table>
          </div>
        </details>
      </div>
    `;
    renderJobProgressOnly();
  }

  function bindGlobalEvents() {
    if (typeof document === 'undefined') return;
    document.addEventListener('click', e => {
      const t = e.target;
      if (t.closest('#mpPickDir')) { linkPersonalDirectory(); return; }
      if (t.closest('#mpPickFiles')) {
        const ab = root.MaktabatunaAndroidBridge;
        if (ab && ab.saf && ab.saf.isAvailable()) {
          ab.saf.pickFiles({ multiple: true, mimeTypes: ['*/*'] })
            .then(list => { if (list && list.length) linkPersonalFiles(list); })
            .catch(err => {
              if (typeof toast === 'function') toast('تعذر اختيار الملفات عبر SAF: ' + (err && err.message || err));
            });
          return;
        }
        document.getElementById('mpFileInput')?.click();
        return;
      }
      if (t.closest('#mpJobPause')) {
        P.job.paused = !P.job.paused;
        P.job.status = P.job.paused ? 'paused' : 'resumed';
        renderPlatformUI();
        return;
      }
      if (t.closest('#mpJobCancel')) {
        P.job.cancelled = true;
        P.job.paused = false;
        renderPlatformUI();
        return;
      }
      if (t.closest('#mpJobRetry')) {
        if (P.job.sourceId && P.job.failedQueue.length) {
          const retryItems = P.job.failedQueue.slice();
          runSourceIndexing(P.job.sourceId, retryItems);
        }
        return;
      }
      const rec = t.closest('[data-mp-reconnect]');
      if (rec) { reconnectSource(rec.dataset.mpReconnect, true); return; }
      const rem = t.closest('[data-mp-remove]');
      if (rem) { removeSource(rem.dataset.mpRemove); return; }
      const sf = t.closest('[data-mp-src]');
      if (sf) {
        P.activeSourceFilter = sf.dataset.mpSrc || 'all';
        renderSourceFilterBar();
        if (typeof renderLibrary === 'function') renderLibrary(true);
        return;
      }
    });
    document.addEventListener('change', e => {
      if (e.target && e.target.id === 'mpFileInput') {
        linkPersonalFiles(e.target.files);
        e.target.value = '';
      }
    });
    ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(ev => {
      document.addEventListener(ev, () => { if (P.timer.activeKey) markReaderActivity(); }, { passive: true, capture: true });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' && P.timer.dirty) {
        P.timer.dirty = false;
        P.timer.saveTicks = 0;
        saveStats();
      } else if (document.visibilityState === 'visible') {
        markReaderActivity();
      }
    });
  }

  async function init() {
    if (P.initialized) return;
    P.initialized = true;
    P.caps = detectCapabilities();
    bindGlobalEvents();
    const [sources, catalogArr, stats, handlesObj, lastJob] = await Promise.all([
      kvRead(KV_KEYS.sources, []),
      kvRead(KV_KEYS.catalog, []),
      kvRead(KV_KEYS.stats, null),
      kvRead(KV_KEYS.handles, {}),
      kvRead(KV_KEYS.jobState, null)
    ]);
    P.sources = Array.isArray(sources) ? sources : [];
    P.catalog = new Map();
    if (Array.isArray(catalogArr)) {
      for (const m of catalogArr) {
        if (m && typeof m.key === 'string') P.catalog.set(m.key, m);
      }
    }
    P.stats = mergeStatsObj(stats);
    P.handles = new Map();
    if (handlesObj && typeof handlesObj === 'object') {
      for (const [id, h] of Object.entries(handlesObj)) P.handles.set(id, h);
    }
    if (lastJob && typeof lastJob === 'object') {
      P.job = { ...P.job, ...lastJob, paused: false, cancelled: false, failedQueue: [] };
    }
    // Load lightweight per-source inverted indexes
    for (const s of P.sources) {
      const idx = await kvRead('mp_pidx_' + s.id, null);
      if (idx && idx.terms && Array.isArray(idx.slots)) P.sourceIndexes.set(s.id, idx);
      // Verify silent permission without prompting on boot
      if (s.mode === 'saf_tree' && root.MaktabatunaAndroidBridge?.saf?.isAvailable()) {
        const uri = s.safUri || (P.handles.get(s.id) && P.handles.get(s.id).uri);
        if (uri) {
          try {
            const st = await root.MaktabatunaAndroidBridge.saf.checkPermission(uri);
            if (st.granted && st.exists) {
              s.status = 'connected';
              await scanSafTree(uri, s.id);
            } else {
              s.status = st.exists ? 'needs_permission' : 'disconnected';
              s.permissionNote = st.exists
                ? 'اضغط «إعادة الربط» لاستعادة صلاحية SAF لهذا المجلد.'
                : 'المصدر غير متاح حالياً (نُقل أو حُذف أو نزعت بطاقة SD). بياناتك محفوظة.';
            }
          } catch (_) {
            s.status = 'disconnected';
          }
        }
      } else if (s.mode === 'dir' && P.handles.has(s.id)) {
        try {
          const perm = await P.handles.get(s.id).queryPermission({ mode: 'read' });
          if (perm === 'granted') {
            s.status = 'connected';
            await scanDirectoryRecursive(P.handles.get(s.id), s.id);
          } else {
            s.status = 'needs_permission';
            s.permissionNote = 'أعد منح الصلاحية للقراءة بعد إعادة فتح المتصفح.';
          }
        } catch (_) {
          s.status = 'disconnected';
        }
      } else if (s.mode === 'files') {
        s.status = 'needs_permission';
        s.permissionNote = 'أعد اختيار الملفات في هذه الجلسة لفتح نصوصها (دون نسخ دائم).';
      }
    }
    await syncCatalogIntoAppState();
    renderPlatformUI();

    const abExt = root.MaktabatunaAndroidBridge;
    if (abExt && abExt.saf && typeof abExt.saf.consumePendingExternalFile === 'function') {
      const handleExtFile = async (lazyFile) => {
        if (!lazyFile) return;
        try {
          await linkPersonalFiles([lazyFile]);
          if (typeof toast === 'function') toast(`تم استيراد «${lazyFile.name || 'ملف خارجي'}» بنجاح`);
        } catch (err) {
          if (typeof toast === 'function') toast(`تعذر فتح الملف الخارجي: ${(err && err.message) || err}`);
        }
      };
      if (!P._externalFileHooked) {
        P._externalFileHooked = true;
        abExt.saf.onExternalFile(handleExtFile);
      }
      abExt.saf.consumePendingExternalFile().then(handleExtFile).catch(() => {});
    }
  }

  root.MaktabatunaPlatform = {
    JOB_STATES,
    KV_KEYS,
    detectCapabilities,
    makeLogicalBookKey,
    createCompactSourceIndex,
    addDocToCompactIndex,
    queryCompactIndex,
    formatDuration,
    emptyStats,
    mergeStatsObj,
    init,
    linkPersonalDirectory,
    linkPersonalFiles,
    reconnectSource,
    removeSource,
    getBookPagesOnDemand,
    searchPersonalCatalog,
    recordBookOpen,
    recordBookClose,
    recordSearchEvent,
    getBackupPayload,
    restoreBackupPayload,
    mergeCatalogIntoMemory,
    renderPlatformUI,
    renderStatsDashboard,
    trimMemory: () => { P.pageCache.length = 0; },
    getSourceFilter: () => P.activeSourceFilter,
    setSourceFilter: v => { P.activeSourceFilter = v || 'all'; renderSourceFilterBar(); },
    hasCatalogBook: key => P.catalog.has(key),
    getCatalogBook: key => P.catalog.get(key) || null,
    getStats: () => P.stats,
    getSources: () => P.sources.slice(),
    getJob: () => ({
      id: P.job.id,
      status: P.job.status,
      sourceName: P.job.sourceName,
      discovered: P.job.discovered,
      processed: P.job.processed,
      indexed: P.job.indexed,
      booksExtracted: P.job.booksExtracted,
      skipped: P.job.skipped,
      errors: P.job.errors,
      securityBlocked: P.job.securityBlocked,
      paused: P.job.paused,
      failedCount: Array.isArray(P.job.failedQueue) ? P.job.failedQueue.length : 0
    })
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
