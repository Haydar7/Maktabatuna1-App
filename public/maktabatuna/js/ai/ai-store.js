/*!
 * Maktabatuna Local AI Store (`MaktabatunaAiStore`)
 *
 * Dedicated, strictly local IndexedDB store (`maktabatuna-ai-v1`) isolated from all
 * library, footnote, OCR, and knowledge databases (`abl-local-library v2`,
 * `maktabatuna-footnotes-v1`, `maktabatuna-knowledge-v1`).
 *
 * Guarantees:
 * - Zero cloud sync, zero API keys, zero multi-GB model weights stored in IndexedDB.
 * - Never writes conversations, summaries, or heavy AI state to localStorage.
 * - Full JSON export, validated restore (merge | replace), and safe isolated wipe.
 * - Graceful in-memory fallback when IndexedDB is unavailable (e.g. Node unit tests).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.MaktabatunaAiStore = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const DB_NAME = 'maktabatuna-ai-v1';
  const DB_VERSION = 1;
  const BACKUP_SCHEMA = 'maktabatuna-ai-backup';
  const BACKUP_VERSION = 1;
  const LEGACY_PREFS_KEY = 'maktabatuna_local_ai_prefs_v1';

  const STORES = Object.freeze({
    SETTINGS: 'settings',
    CONVERSATIONS: 'conversations',
    MESSAGES: 'messages',
    ARTIFACTS: 'artifacts',
    MODEL_CATALOG: 'model_catalog',
  });

  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  function uid(prefix) {
    const rnd = Math.random().toString(36).slice(2, 10);
    return `${prefix || 'ai'}_${Date.now().toString(36)}_${rnd}`;
  }

  function deepClean(value, depth) {
    const d = depth || 0;
    if (d > 10 || value === null || value === undefined) return value;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.slice(0, 5000).map((item) => deepClean(item, d + 1));
    if (typeof value === 'object') {
      const out = {};
      Object.keys(value).forEach((k) => {
        if (FORBIDDEN_KEYS.has(k)) return;
        out[k] = deepClean(value[k], d + 1);
      });
      return out;
    }
    return undefined;
  }

  function createMemoryBackend() {
    const maps = {
      [STORES.SETTINGS]: new Map(),
      [STORES.CONVERSATIONS]: new Map(),
      [STORES.MESSAGES]: new Map(),
      [STORES.ARTIFACTS]: new Map(),
      [STORES.MODEL_CATALOG]: new Map(),
    };
    const keyOf = (storeName, obj) => (storeName === STORES.SETTINGS ? obj.key : obj.id);
    return {
      backend: 'memory',
      async get(storeName, key) {
        const v = maps[storeName]?.get(key);
        return v ? deepClean(v) : null;
      },
      async getAll(storeName) {
        const m = maps[storeName];
        if (!m) return [];
        return Array.from(m.values()).map((v) => deepClean(v));
      },
      async getByIndex(storeName, indexName, val) {
        const all = await this.getAll(storeName);
        return all.filter((item) => item && item[indexName] === val);
      },
      async put(storeName, obj) {
        const clean = deepClean(obj);
        const k = keyOf(storeName, clean);
        if (!k) throw new Error('STORE_MISSING_KEY');
        maps[storeName].set(k, clean);
        return clean;
      },
      async del(storeName, key) {
        maps[storeName]?.delete(key);
        return true;
      },
      async clear(storeName) {
        maps[storeName]?.clear();
        return true;
      },
    };
  }

  function createIdbBackend() {
    let dbPromise = null;

    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        try {
          const req = root.indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = (ev) => {
            const db = ev.target.result;
            if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
              db.createObjectStore(STORES.SETTINGS, { keyPath: 'key' });
            }
            if (!db.objectStoreNames.contains(STORES.CONVERSATIONS)) {
              const cs = db.createObjectStore(STORES.CONVERSATIONS, { keyPath: 'id' });
              cs.createIndex('updatedAtMs', 'updatedAtMs', { unique: false });
              cs.createIndex('branch', 'branch', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORES.MESSAGES)) {
              const ms = db.createObjectStore(STORES.MESSAGES, { keyPath: 'id' });
              ms.createIndex('conversationId', 'conversationId', { unique: false });
              ms.createIndex('createdAtMs', 'createdAtMs', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORES.ARTIFACTS)) {
              const as = db.createObjectStore(STORES.ARTIFACTS, { keyPath: 'id' });
              as.createIndex('kind', 'kind', { unique: false });
              as.createIndex('bookKey', 'bookKey', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORES.MODEL_CATALOG)) {
              db.createObjectStore(STORES.MODEL_CATALOG, { keyPath: 'id' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => {
            dbPromise = null;
            reject(req.error || new Error('IDB_OPEN_FAILED'));
          };
        } catch (err) {
          dbPromise = null;
          reject(err);
        }
      });
      return dbPromise;
    }

    function runTx(storeName, mode, fn) {
      return openDb().then((db) => new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let req;
        try {
          req = fn(store);
        } catch (err) {
          reject(err);
          return;
        }
        let result;
        if (req && typeof req.onsuccess !== 'undefined') {
          req.onsuccess = () => { result = req.result; };
          req.onerror = () => reject(req.error || new Error('IDB_REQ_FAILED'));
        }
        tx.oncomplete = () => resolve(result === undefined ? null : result);
        tx.onerror = () => reject(tx.error || new Error('IDB_TX_FAILED'));
        tx.onabort = () => reject(tx.error || new Error('IDB_TX_ABORTED'));
      }));
    }

    return {
      backend: 'indexeddb',
      get: (storeName, key) => runTx(storeName, 'readonly', (s) => s.get(key)),
      getAll: (storeName) => runTx(storeName, 'readonly', (s) => s.getAll()).then((r) => Array.isArray(r) ? r : []),
      getByIndex: (storeName, indexName, val) =>
        runTx(storeName, 'readonly', (s) => s.index(indexName).getAll(val)).then((r) => Array.isArray(r) ? r : []),
      put: (storeName, obj) => {
        const clean = deepClean(obj);
        return runTx(storeName, 'readwrite', (s) => s.put(clean)).then(() => clean);
      },
      del: (storeName, key) => runTx(storeName, 'readwrite', (s) => s.delete(key)).then(() => true),
      clear: (storeName) => runTx(storeName, 'readwrite', (s) => s.clear()).then(() => true),
    };
  }

  function createStore(opts) {
    const o = opts || {};
    let driver = o.forceMemory
      ? createMemoryBackend()
      : (typeof root.indexedDB !== 'undefined' ? createIdbBackend() : createMemoryBackend());

    async function safeExec(fn) {
      try {
        return await fn(driver);
      } catch (err) {
        if (driver.backend === 'indexeddb') {
          // Graceful fallback without losing the UI session if IDB is blocked in sandboxed iframe
          driver = createMemoryBackend();
          return await fn(driver);
        }
        throw err;
      }
    }

    async function getSettings() {
      const rec = await safeExec((d) => d.get(STORES.SETTINGS, 'config'));
      return rec && rec.value ? rec.value : null;
    }

    async function saveSettings(value) {
      const clean = deepClean(value) || {};
      const record = {
        key: 'config',
        schemaVersion: DB_VERSION,
        updatedAtMs: Date.now(),
        value: clean,
      };
      await safeExec((d) => d.put(STORES.SETTINGS, record));
      return clean;
    }

    /**
     * One-time safe migration from legacy `localStorage.maktabatuna_local_ai_prefs_v1`.
     * Strips all deprecated cloud fields (`provider: 'cloud_gemini'`, `cloudOptIn`).
     */
    async function migrateLegacyPrefsIfNeeded() {
      try {
        const meta = await safeExec((d) => d.get(STORES.SETTINGS, 'meta'));
        if (meta && meta.migratedLegacyV1) return { migrated: false, engineConfig: null };
        let extracted = null;
        if (typeof root.localStorage !== 'undefined') {
          const raw = root.localStorage.getItem(LEGACY_PREFS_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              const ctx = Number(parsed.contextSize);
              extracted = {
                enabled: parsed.provider !== 'none',
                contextSize: (ctx === 0 || Number.isNaN(ctx)) ? 0 : Math.max(512, Math.min(8192, ctx)),
                kvCacheType: ['auto', 'q4_0', 'q8_0', 'f16'].includes(parsed.kvCacheType) ? parsed.kvCacheType : 'auto',
                threads: Math.max(0, Math.min(8, Number(parsed.threads) || 0)),
                idleUnloadSec: Math.max(30, Math.min(1800, Number(parsed.idleUnloadSec) || 180)),
                yieldOnTtsPlayback: parsed.yieldOnTtsPlayback !== false,
                enableToolCalling: parsed.enableToolCalling !== false,
              };
              // Scrub deprecated cloud keys while keeping only minimal compatibility flags
              root.localStorage.setItem(LEGACY_PREFS_KEY, JSON.stringify({
                provider: extracted.enabled ? 'local_llama' : 'none',
                contextSize: extracted.contextSize,
                kvCacheType: extracted.kvCacheType,
                threads: extracted.threads,
                idleUnloadSec: extracted.idleUnloadSec,
                yieldOnTtsPlayback: extracted.yieldOnTtsPlayback,
                enableToolCalling: extracted.enableToolCalling,
              }));
            }
          }
        }
        await safeExec((d) => d.put(STORES.SETTINGS, {
          key: 'meta',
          schemaVersion: DB_VERSION,
          migratedLegacyV1: true,
          updatedAtMs: Date.now(),
        }));
        return { migrated: Boolean(extracted), engineConfig: extracted };
      } catch (_) {
        return { migrated: false, engineConfig: null };
      }
    }

    async function listConversations(branch) {
      const all = await safeExec((d) => d.getAll(STORES.CONVERSATIONS));
      const filtered = branch ? all.filter((c) => c.branch === branch) : all;
      return filtered.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
    }

    async function saveConversation(conv) {
      const now = Date.now();
      const record = {
        id: conv.id || uid('conv'),
        title: String(conv.title || 'محادثة محلية').slice(0, 160),
        branch: String(conv.branch || 'general').slice(0, 40),
        scopeType: String(conv.scopeType || 'current_page').slice(0, 40),
        scopeIds: Array.isArray(conv.scopeIds) ? conv.scopeIds.slice(0, 64).map(String) : [],
        profileId: String(conv.profileId || ''),
        modelId: String(conv.modelId || ''),
        messageCount: Number(conv.messageCount) || 0,
        createdAtMs: Number(conv.createdAtMs) || now,
        updatedAtMs: now,
      };
      return safeExec((d) => d.put(STORES.CONVERSATIONS, record));
    }

    async function getMessages(conversationId) {
      const rows = await safeExec((d) => d.getByIndex(STORES.MESSAGES, 'conversationId', conversationId));
      return rows.sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));
    }

    async function appendMessage(msg) {
      if (!msg || !msg.conversationId || !msg.role) throw new Error('INVALID_MESSAGE');
      const now = Date.now();
      const record = {
        id: msg.id || uid('msg'),
        conversationId: String(msg.conversationId),
        role: ['system', 'user', 'assistant'].includes(msg.role) ? msg.role : 'user',
        content: String(msg.content || '').slice(0, 64000),
        citations: Array.isArray(msg.citations) ? deepClean(msg.citations.slice(0, 32)) : [],
        verification: msg.verification ? deepClean(msg.verification) : null,
        meta: msg.meta ? deepClean(msg.meta) : null,
        createdAtMs: Number(msg.createdAtMs) || now,
      };
      await safeExec((d) => d.put(STORES.MESSAGES, record));
      const conv = await safeExec((d) => d.get(STORES.CONVERSATIONS, record.conversationId));
      if (conv) {
        const allMsgs = await getMessages(record.conversationId);
        await saveConversation({ ...conv, messageCount: allMsgs.length, updatedAtMs: now });
      }
      return record;
    }

    async function deleteConversation(conversationId) {
      const msgs = await getMessages(conversationId);
      for (const m of msgs) {
        await safeExec((d) => d.del(STORES.MESSAGES, m.id));
      }
      await safeExec((d) => d.del(STORES.CONVERSATIONS, conversationId));
      return true;
    }

    async function saveArtifact(artifact) {
      const now = Date.now();
      const record = {
        id: artifact.id || uid('art'),
        kind: String(artifact.kind || 'note').slice(0, 48), // book_profile | summary | srs_card | ocr_correction
        bookKey: String(artifact.bookKey || '').slice(0, 256),
        sourceHash: String(artifact.sourceHash || '').slice(0, 128),
        data: deepClean(artifact.data || {}),
        createdAtMs: Number(artifact.createdAtMs) || now,
        updatedAtMs: now,
      };
      return safeExec((d) => d.put(STORES.ARTIFACTS, record));
    }

    async function listArtifacts(kind, bookKey) {
      const all = await safeExec((d) => d.getAll(STORES.ARTIFACTS));
      return all.filter((a) => (!kind || a.kind === kind) && (!bookKey || a.bookKey === bookKey))
        .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
    }

    async function deleteArtifact(id) {
      if (!id) return false;
      return safeExec((d) => d.del(STORES.ARTIFACTS, String(id)));
    }

    async function saveModelCatalogEntry(entry) {
      if (!entry || !entry.id) throw new Error('INVALID_MODEL_CATALOG_ENTRY');
      // Explicitly forbid storing raw binary weights in IndexedDB
      const clean = deepClean({
        id: String(entry.id),
        displayName: String(entry.displayName || entry.fileName || 'model.gguf').slice(0, 120),
        fileName: String(entry.fileName || 'model.gguf').slice(0, 120),
        sizeBytes: Math.max(0, Number(entry.sizeBytes) || 0),
        metadata: entry.metadata || {},
        validatedAtMs: Date.now(),
        source: 'web_header_inspection',
      });
      return safeExec((d) => d.put(STORES.MODEL_CATALOG, clean));
    }

    async function listModelCatalog() {
      const rows = await safeExec((d) => d.getAll(STORES.MODEL_CATALOG));
      return rows.sort((a, b) => (b.validatedAtMs || 0) - (a.validatedAtMs || 0));
    }

    async function deleteModelCatalogEntry(id) {
      return safeExec((d) => d.del(STORES.MODEL_CATALOG, id));
    }

    async function getStats() {
      const [conversations, messages, artifacts, catalog, settingsRec] = await Promise.all([
        safeExec((d) => d.getAll(STORES.CONVERSATIONS)),
        safeExec((d) => d.getAll(STORES.MESSAGES)),
        safeExec((d) => d.getAll(STORES.ARTIFACTS)),
        safeExec((d) => d.getAll(STORES.MODEL_CATALOG)),
        getSettings(),
      ]);
      const approxBytes = JSON.stringify({ conversations, messages, artifacts, catalog, settingsRec }).length * 2;
      return {
        dbName: DB_NAME,
        schemaVersion: DB_VERSION,
        backend: driver.backend,
        localOnly: true,
        profileCount: Array.isArray(settingsRec?.profiles) ? settingsRec.profiles.length : 0,
        conversationCount: conversations.length,
        messageCount: messages.length,
        artifactCount: artifacts.length,
        modelCatalogCount: catalog.length,
        approxBytes,
      };
    }

    async function exportAll() {
      const [settings, conversations, messages, artifacts, modelCatalog] = await Promise.all([
        getSettings(),
        safeExec((d) => d.getAll(STORES.CONVERSATIONS)),
        safeExec((d) => d.getAll(STORES.MESSAGES)),
        safeExec((d) => d.getAll(STORES.ARTIFACTS)),
        safeExec((d) => d.getAll(STORES.MODEL_CATALOG)),
      ]);
      return {
        schema: BACKUP_SCHEMA,
        schemaVersion: BACKUP_VERSION,
        localOnly: true,
        exportedAtMs: Date.now(),
        settings,
        conversations,
        messages,
        artifacts,
        modelCatalog,
      };
    }

    function validateBackupPayload(payload) {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { valid: false, reason: 'INVALID_BACKUP_OBJECT' };
      }
      if (payload.schema !== BACKUP_SCHEMA) {
        return { valid: false, reason: 'UNSUPPORTED_BACKUP_SCHEMA' };
      }
      if (payload.schemaVersion !== BACKUP_VERSION) {
        return { valid: false, reason: 'UNSUPPORTED_BACKUP_VERSION' };
      }
      const listKeys = ['conversations', 'messages', 'artifacts', 'modelCatalog'];
      for (const k of listKeys) {
        if (payload[k] !== undefined && !Array.isArray(payload[k])) {
          return { valid: false, reason: `INVALID_FIELD_${k.toUpperCase()}` };
        }
      }
      return { valid: true };
    }

    async function importAll(payload, mode) {
      const check = validateBackupPayload(payload);
      if (!check.valid) return { ok: false, error: check.reason };
      const cleanPayload = deepClean(payload);
      const replace = mode === 'replace';

      if (replace) {
        await wipeAll();
      }
      if (cleanPayload.settings && typeof cleanPayload.settings === 'object') {
        await saveSettings(cleanPayload.settings);
      }
      let imported = { conversations: 0, messages: 0, artifacts: 0, modelCatalog: 0 };
      for (const c of (cleanPayload.conversations || [])) {
        if (c && typeof c.id === 'string') {
          await safeExec((d) => d.put(STORES.CONVERSATIONS, c));
          imported.conversations += 1;
        }
      }
      for (const m of (cleanPayload.messages || [])) {
        if (m && typeof m.id === 'string' && typeof m.conversationId === 'string') {
          await safeExec((d) => d.put(STORES.MESSAGES, m));
          imported.messages += 1;
        }
      }
      for (const a of (cleanPayload.artifacts || [])) {
        if (a && typeof a.id === 'string') {
          await safeExec((d) => d.put(STORES.ARTIFACTS, a));
          imported.artifacts += 1;
        }
      }
      for (const mc of (cleanPayload.modelCatalog || [])) {
        if (mc && typeof mc.id === 'string') {
          await safeExec((d) => d.put(STORES.MODEL_CATALOG, mc));
          imported.modelCatalog += 1;
        }
      }
      return { ok: true, mode: replace ? 'replace' : 'merge', imported };
    }

    async function wipeAll() {
      await Promise.all([
        safeExec((d) => d.clear(STORES.SETTINGS)),
        safeExec((d) => d.clear(STORES.CONVERSATIONS)),
        safeExec((d) => d.clear(STORES.MESSAGES)),
        safeExec((d) => d.clear(STORES.ARTIFACTS)),
        safeExec((d) => d.clear(STORES.MODEL_CATALOG)),
      ]);
      return { ok: true };
    }

    return {
      DB_NAME,
      DB_VERSION,
      BACKUP_SCHEMA,
      BACKUP_VERSION,
      STORES,
      getBackend: () => driver.backend,
      getSettings,
      saveSettings,
      migrateLegacyPrefsIfNeeded,
      listConversations,
      saveConversation,
      getMessages,
      appendMessage,
      deleteConversation,
      saveArtifact,
      listArtifacts,
      deleteArtifact,
      saveModelCatalogEntry,
      listModelCatalog,
      deleteModelCatalogEntry,
      getStats,
      exportAll,
      validateBackupPayload,
      importAll,
      wipeAll,
    };
  }

  const defaultStore = createStore();
  return {
    ...defaultStore,
    createStore,
  };
});
