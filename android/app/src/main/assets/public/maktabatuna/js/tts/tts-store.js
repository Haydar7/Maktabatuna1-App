/*!
 * Maktabatuna Local TTS — Independent IndexedDB Store (`maktabatuna-tts-v1`)
 * Stores: settings, lexicon, positions, exclusions.
 * NEVER modifies `abl-local-library` v2 schema or `externalPages`.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MaktabatunaTTSStore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DB_NAME = 'maktabatuna-tts-v1';
  const DB_VERSION = 1;
  const SETTINGS_KEY = 'global';

  const VALID_SCOPES = new Set(['page', 'chapter', 'book']);

  const DEFAULT_SETTINGS = {
    enabled: true,
    voiceId: 1,                  // am6 (assistant male) — clearest MSA default
    speed: 1.0,
    pitchShift: 0.0,
    pitchRange: 1.0,
    volume: 1.0,
    useCatt: true,
    expandAbbreviations: true,
    expandNumbers: true,
    stripFootnoteMarkers: true,
    skipHeadings: false,
    skipFootnotes: true,
    followHighlight: true,
    autoAdvancePage: true,
    autoResume: true,
    scope: 'page',               // 'page' | 'chapter' | 'book'
    prefetchCount: 1,
  };

  let dbPromise = null;
  let settingsCache = null;
  const settingsListeners = new Set();

  function clampNum(v, min, max, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function normalizeSettings(raw) {
    const src = Object.assign({}, DEFAULT_SETTINGS, raw && typeof raw === 'object' ? raw : {});
    return {
      enabled: src.enabled !== false,
      voiceId: Math.round(clampNum(src.voiceId, 0, 7, DEFAULT_SETTINGS.voiceId)),
      speed: Number(clampNum(src.speed, 0.5, 2.2, DEFAULT_SETTINGS.speed).toFixed(2)),
      pitchShift: Number(clampNum(src.pitchShift, -0.5, 0.5, DEFAULT_SETTINGS.pitchShift).toFixed(2)),
      pitchRange: Number(clampNum(src.pitchRange, 0.4, 1.8, DEFAULT_SETTINGS.pitchRange).toFixed(2)),
      volume: Number(clampNum(src.volume, 0, 1.5, DEFAULT_SETTINGS.volume).toFixed(2)),
      useCatt: src.useCatt !== false,
      expandAbbreviations: src.expandAbbreviations !== false,
      expandNumbers: src.expandNumbers !== false,
      stripFootnoteMarkers: src.stripFootnoteMarkers !== false,
      skipHeadings: !!src.skipHeadings,
      skipFootnotes: src.skipFootnotes !== false,
      followHighlight: src.followHighlight !== false,
      autoAdvancePage: src.autoAdvancePage !== false,
      autoResume: src.autoResume !== false,
      scope: VALID_SCOPES.has(src.scope) ? src.scope : DEFAULT_SETTINGS.scope,
      prefetchCount: Math.round(clampNum(src.prefetchCount, 0, 2, DEFAULT_SETTINGS.prefetchCount)),
    };
  }

  function emitSettings(next, changedKeys) {
    const snap = Object.assign({}, next);
    const keys = Array.isArray(changedKeys) ? changedKeys.slice() : Object.keys(snap);
    settingsListeners.forEach((fn) => {
      try { fn(snap, keys); } catch (_e) {}
    });
  }

  function subscribeSettings(fn) {
    if (typeof fn !== 'function') return () => {};
    settingsListeners.add(fn);
    return () => settingsListeners.delete(fn);
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        return reject(new Error('IndexedDB غير متاحة في هذه البيئة'));
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('lexicon')) {
          const st = db.createObjectStore('lexicon', { keyPath: 'id' });
          st.createIndex('term', 'term', { unique: false });
        }
        if (!db.objectStoreNames.contains('positions')) {
          db.createObjectStore('positions', { keyPath: 'bookKey' });
        }
        if (!db.objectStoreNames.contains('exclusions')) {
          const ex = db.createObjectStore('exclusions', { keyPath: 'id' });
          ex.createIndex('bookKey', 'bookKey', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function idbReq(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function getSettings() {
    if (settingsCache) return Object.assign({}, settingsCache);
    try {
      const db = await openDb();
      const tx = db.transaction('settings', 'readonly');
      const row = await idbReq(tx.objectStore('settings').get(SETTINGS_KEY));
      settingsCache = normalizeSettings(row && row.value ? row.value : {});
    } catch (_e) {
      settingsCache = normalizeSettings({});
    }
    return Object.assign({}, settingsCache);
  }

  async function saveSettings(partial) {
    const cur = await getSettings();
    const patch = partial && typeof partial === 'object' ? partial : {};
    const next = normalizeSettings(Object.assign({}, cur, patch));
    const changedKeys = Object.keys(next).filter((k) => next[k] !== cur[k]);
    settingsCache = next;
    try {
      const db = await openDb();
      const tx = db.transaction('settings', 'readwrite');
      await idbReq(tx.objectStore('settings').put({ id: SETTINGS_KEY, value: next, updatedAt: Date.now() }));
    } catch (_e) {
      // Keep validated in-memory cache so UI stays coherent even if storage quota is blocked.
    }
    emitSettings(next, changedKeys);
    return Object.assign({}, next);
  }

  async function resetSettings() {
    const cur = await getSettings();
    const next = normalizeSettings({});
    const changedKeys = Object.keys(next).filter((k) => next[k] !== cur[k]);
    settingsCache = next;
    try {
      const db = await openDb();
      const tx = db.transaction('settings', 'readwrite');
      await idbReq(tx.objectStore('settings').put({ id: SETTINGS_KEY, value: next, updatedAt: Date.now() }));
    } catch (_e) {}
    emitSettings(next, changedKeys);
    return Object.assign({}, next);
  }

  /* ---------- Custom Local Pronunciation Lexicon ---------- */
  async function getLexicon() {
    try {
      const db = await openDb();
      const tx = db.transaction('lexicon', 'readonly');
      const rows = await idbReq(tx.objectStore('lexicon').getAll());
      return (rows || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    } catch (_e) {
      return [];
    }
  }

  async function saveLexiconEntry(entry) {
    const term = String((entry && entry.term) || '').trim();
    const pronunciation = String((entry && entry.pronunciation) || '').trim();
    if (!term || !pronunciation) throw new Error('يجب إدخال الكلمة والنطق البديل معاً');
    const id = (entry && entry.id) || ('lex_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7));
    const rec = {
      id,
      term,
      pronunciation,
      category: String((entry && entry.category) || 'custom'),
      note: String((entry && entry.note) || ''),
      enabled: !(entry && entry.enabled === false),
      updatedAt: Date.now(),
    };
    const db = await openDb();
    const tx = db.transaction('lexicon', 'readwrite');
    await idbReq(tx.objectStore('lexicon').put(rec));
    return rec;
  }

  async function deleteLexiconEntry(id) {
    const db = await openDb();
    const tx = db.transaction('lexicon', 'readwrite');
    await idbReq(tx.objectStore('lexicon').delete(id));
    return true;
  }

  /* ---------- Excluded Passages (non-destructive) ---------- */
  async function getExclusions(bookKey) {
    try {
      const db = await openDb();
      const tx = db.transaction('exclusions', 'readonly');
      const st = tx.objectStore('exclusions');
      if (bookKey) {
        const idx = st.index('bookKey');
        return (await idbReq(idx.getAll(bookKey))) || [];
      }
      return (await idbReq(st.getAll())) || [];
    } catch (_e) {
      return [];
    }
  }

  async function addExclusion(bookKey, text, note) {
    const clean = String(text || '').trim();
    if (!bookKey || !clean) throw new Error('المقطع المراد استثناؤه فارغ');
    const rec = {
      id: 'ex_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      bookKey: String(bookKey),
      text: clean,
      note: String(note || ''),
      createdAt: Date.now(),
    };
    const db = await openDb();
    const tx = db.transaction('exclusions', 'readwrite');
    await idbReq(tx.objectStore('exclusions').put(rec));
    return rec;
  }

  async function deleteExclusion(id) {
    const db = await openDb();
    const tx = db.transaction('exclusions', 'readwrite');
    await idbReq(tx.objectStore('exclusions').delete(id));
    return true;
  }

  /* ---------- Audio Resume Positions ---------- */
  async function savePosition(pos) {
    if (!pos || !pos.bookKey) return null;
    const rec = {
      bookKey: String(pos.bookKey),
      pageNum: Number(pos.pageNum || 1),
      chunkIdx: Math.max(0, Number(pos.chunkIdx || 0) | 0),
      chunkText: String(pos.chunkText || '').slice(0, 120),
      totalChunks: Number(pos.totalChunks || 0),
      scope: String(pos.scope || 'page'),
      voiceId: Number(pos.voiceId != null ? pos.voiceId : 1),
      updatedAt: Date.now(),
    };
    try {
      const db = await openDb();
      const tx = db.transaction('positions', 'readwrite');
      await idbReq(tx.objectStore('positions').put(rec));
    } catch (_e) {}
    return rec;
  }

  async function getPosition(bookKey) {
    if (!bookKey) return null;
    try {
      const db = await openDb();
      const tx = db.transaction('positions', 'readonly');
      return (await idbReq(tx.objectStore('positions').get(String(bookKey)))) || null;
    } catch (_e) {
      return null;
    }
  }

  async function clearPosition(bookKey) {
    if (!bookKey) return;
    try {
      const db = await openDb();
      const tx = db.transaction('positions', 'readwrite');
      await idbReq(tx.objectStore('positions').delete(String(bookKey)));
    } catch (_e) {}
  }

  async function exportAll() {
    const [settings, lexicon, exclusions] = await Promise.all([
      getSettings(),
      getLexicon(),
      getExclusions(),
    ]);
    let positions = [];
    try {
      const db = await openDb();
      const tx = db.transaction('positions', 'readonly');
      positions = (await idbReq(tx.objectStore('positions').getAll())) || [];
    } catch (_e) {}
    return { schemaVersion: 1, settings, lexicon, exclusions, positions };
  }

  return {
    DB_NAME,
    DB_VERSION,
    DEFAULT_SETTINGS,
    normalizeSettings,
    subscribeSettings,
    getSettings,
    saveSettings,
    resetSettings,
    getLexicon,
    saveLexiconEntry,
    deleteLexiconEntry,
    getExclusions,
    addExclusion,
    deleteExclusion,
    savePosition,
    getPosition,
    clearPosition,
    exportAll,
  };
});
