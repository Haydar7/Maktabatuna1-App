/*!
 * Maktabatuna Local AI Orchestrator (`MaktabatunaLocalAI`) — Strictly Local-Only
 *
 * Backward-compatible facade over `MaktabatunaAiCore`, `MaktabatunaAiStore`,
 * and `MaktabatunaAiSettingsUI`. All cloud AI logic, Gemini opt-in flags, and
 * external API pathways have been permanently eliminated.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.MaktabatunaLocalAI = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const PREFS_KEY = 'maktabatuna_local_ai_prefs_v1';
  const MAX_TOOL_TEXT_ARG = 4000;
  const MAX_TOOL_RESULTS = 12;

  const DEFAULT_PREFS = Object.freeze({
    provider: 'local_llama', // 'local_llama' | 'none' — strictly local-only
    contextSize: 0,          // 0 = auto from adaptive device profile
    kvCacheType: 'auto',     // 'auto' | 'q4_0' | 'q8_0' | 'f16'
    threads: 0,              // 0 = auto from device profile
    idleUnloadSec: 180,
    yieldOnTtsPlayback: true,
    enableToolCalling: true,
  });

  function loadPrefs() {
    try {
      if (typeof localStorage === 'undefined') return { ...DEFAULT_PREFS };
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = JSON.parse(raw);
      const rawCtx = Number(parsed.contextSize);
      const safeCtx = rawCtx === 0 || Number.isNaN(rawCtx)
        ? 0
        : Math.max(512, Math.min(8192, rawCtx));
      return {
        provider: parsed.provider === 'none' ? 'none' : 'local_llama',
        contextSize: safeCtx,
        kvCacheType: ['auto', 'q4_0', 'q8_0', 'f16'].includes(parsed.kvCacheType) ? parsed.kvCacheType : 'auto',
        threads: Math.max(0, Math.min(8, Number(parsed.threads) || 0)),
        idleUnloadSec: Math.max(30, Math.min(1800, Number(parsed.idleUnloadSec) || 180)),
        yieldOnTtsPlayback: parsed.yieldOnTtsPlayback !== false,
        enableToolCalling: parsed.enableToolCalling !== false,
      };
    } catch (_) {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs(next) {
    const merged = { ...loadPrefs(), ...(next || {}) };
    // Never accept any cloud provider value — strictly local_llama or none
    merged.provider = merged.provider === 'none' ? 'none' : 'local_llama';
    delete merged.cloudOptIn;
    const ctxNum = Number(merged.contextSize);
    merged.contextSize = (ctxNum === 0 || Number.isNaN(ctxNum)) ? 0 : Math.max(512, Math.min(8192, ctxNum));
    merged.kvCacheType = ['auto', 'q4_0', 'q8_0', 'f16'].includes(merged.kvCacheType) ? merged.kvCacheType : 'auto';
    merged.threads = Math.max(0, Math.min(8, Number(merged.threads) || 0));
    merged.idleUnloadSec = Math.max(30, Math.min(1800, Number(merged.idleUnloadSec) || 180));
    merged.yieldOnTtsPlayback = merged.yieldOnTtsPlayback !== false;
    merged.enableToolCalling = merged.enableToolCalling !== false;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PREFS_KEY, JSON.stringify(merged));
      }
    } catch (_) {}
    return merged;
  }

  /* ---------- Pure Helpers (delegating to MaktabatunaAiCore when loaded) ---------- */

  function estimateRuntimeRamMb(fileSizeBytes, contextSize, kvType, meta) {
    if (root.MaktabatunaAiCore && typeof root.MaktabatunaAiCore.estimateRuntimeRamMb === 'function') {
      return root.MaktabatunaAiCore.estimateRuntimeRamMb(fileSizeBytes, contextSize, kvType, meta);
    }
    const bytes = Math.max(0, Number(fileSizeBytes) || 0);
    const weightsMb = Math.max(1, Math.floor(bytes / (1024 * 1024)));
    const ctx = Math.max(512, Math.min(8192, Number(contextSize) || 2048));
    const kvPerTok = kvType === 'q4_0' ? 56000 : (kvType === 'f16' ? 196000 : 104000);
    const kvMb = Math.floor((kvPerTok * ctx) / (1024 * 1024));
    return weightsMb + kvMb + 256;
  }

  function formatBytesAr(bytes) {
    if (root.MaktabatunaAiCore && typeof root.MaktabatunaAiCore.formatBytesAr === 'function') {
      return root.MaktabatunaAiCore.formatBytesAr(bytes);
    }
    const n = Number(bytes) || 0;
    if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} جيجابايت`;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} ميجابايت`;
    if (n >= 1024) return `${(n / 1024).toFixed(0)} كيلوبايت`;
    return `${n} بايت`;
  }

  function validateGgufHeader(input) {
    if (root.MaktabatunaAiCore && typeof root.MaktabatunaAiCore.validateGgufHeader === 'function') {
      return root.MaktabatunaAiCore.validateGgufHeader(input);
    }
    const bytes = input instanceof Uint8Array
      ? input
      : (input instanceof ArrayBuffer ? new Uint8Array(input) : null);
    if (!bytes || bytes.byteLength < 24) {
      return { valid: false, reason: 'TOO_SHORT' };
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const magic = view.getUint32(0, true);
    if (magic !== 0x46554747) {
      return { valid: false, reason: 'INVALID_MAGIC', magicHex: `0x${magic.toString(16)}` };
    }
    const version = view.getUint32(4, true);
    if (version !== 2 && version !== 3) {
      return { valid: false, reason: 'UNSUPPORTED_VERSION', version };
    }
    const tensorCountLo = view.getUint32(8, true);
    const tensorCountHi = view.getUint32(12, true);
    const kvCountLo = view.getUint32(16, true);
    const kvCountHi = view.getUint32(20, true);
    if (kvCountHi !== 0 || kvCountLo > 4096 || tensorCountHi !== 0) {
      return { valid: false, reason: 'INVALID_COUNTS', version };
    }
    return { valid: true, version, tensorCount: tensorCountLo, kvCount: kvCountLo };
  }

  /**
   * Local-Only provider resolver. Cloud AI is permanently disabled.
   */
  function resolveProvider(prefs, explicitRequest) {
    const p = prefs || loadPrefs();
    const req = explicitRequest || {};
    if (req.preferCloud === true) {
      return { provider: 'local_llama', offline: true, reason: 'cloud_eliminated_local_only' };
    }
    if (p.provider === 'none') {
      return { provider: 'none', offline: true, reason: 'disabled_by_user' };
    }
    return { provider: 'local_llama', offline: true, reason: 'local_only' };
  }

  /* ---------- Strict Allowlisted Tool Registry (reuses existing engines read-only) ---------- */

  const TOOL_SPECS = Object.freeze({
    search_library: {
      name: 'search_library',
      readOnly: true,
      requiresApproval: false,
      descriptionAr: 'البحث المقيد داخل فهرس كتب المكتبة المحلية (قراءة فقط).',
    },
    get_reader_context: {
      name: 'get_reader_context',
      readOnly: true,
      requiresApproval: false,
      descriptionAr: 'قراءة بيانات الكتاب والصفحة المفتوحة حالياً في القارئ.',
    },
    get_ocr_page: {
      name: 'get_ocr_page',
      readOnly: true,
      requiresApproval: false,
      descriptionAr: 'استرجاع متن صفحة OCR أو حواشيها عبر منسّق OCR القائم.',
    },
    analyze_footnotes: {
      name: 'analyze_footnotes',
      readOnly: true,
      requiresApproval: false,
      descriptionAr: 'تحليل الحواشي والإحالات في مقطع نصي عبر محرك الحواشي القائم.',
    },
    diacritize_arabic: {
      name: 'diacritize_arabic',
      readOnly: true,
      requiresApproval: false,
      descriptionAr: 'تشكيل نص عربي قصير عبر محرك CATT القائم داخل TTS دون إنشاء محرك ثانٍ.',
    },
    read_aloud: {
      name: 'read_aloud',
      readOnly: false,
      requiresApproval: true,
      descriptionAr: 'تشغيل القراءة الصوتية لنص محدد (يتطلب موافقة المستخدم الصريحة).',
    },
    list_formats: {
      name: 'list_formats',
      readOnly: true,
      requiresApproval: false,
      descriptionAr: 'عرض صيغ الكتب والأرشيفات المدعومة في سجل الصيغ القائم.',
    },
  });

  function isValidToolName(name) {
    return typeof name === 'string' && Object.prototype.hasOwnProperty.call(TOOL_SPECS, name);
  }

  function sanitizeTextArg(val, maxLen) {
    if (typeof val !== 'string') return '';
    return val.replace(/\u0000/g, '').trim().slice(0, maxLen || MAX_TOOL_TEXT_ARG);
  }

  async function executeTool(name, rawArgs, opts) {
    const o = opts || {};
    if (!isValidToolName(name)) {
      return { ok: false, error: 'TOOL_NOT_ALLOWED', tool: String(name || '') };
    }
    const spec = TOOL_SPECS[name];
    if (spec.requiresApproval && o.userApproved !== true) {
      return { ok: false, error: 'APPROVAL_REQUIRED', tool: name };
    }
    const args = (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) ? rawArgs : {};

    try {
      if (name === 'list_formats') {
        const reg = root.MaktabatunaFormatRegistry;
        if (!reg) return { ok: false, error: 'FORMAT_REGISTRY_UNAVAILABLE' };
        const toList = (v) => Array.isArray(v)
          ? v.slice(0, 64)
          : (v instanceof Set ? Array.from(v).slice(0, 64) : []);
        const extensions = toList(reg.IMPORTABLE_EXTS);
        const docs = toList(reg.DOC_EXTS);
        const archives = toList(reg.ARCHIVE_EXTS);
        const ocr = toList(reg.OCR_EXTS);
        if (!extensions.length && !docs.length && !archives.length) {
          return { ok: false, error: 'FORMAT_LIST_EMPTY' };
        }
        return {
          ok: true,
          tool: name,
          data: {
            extensions: extensions.length ? extensions : [...new Set([...docs, ...archives])],
            documents: docs,
            archives,
            ocr,
          },
        };
      }

      if (name === 'analyze_footnotes') {
        const text = sanitizeTextArg(args.text, MAX_TOOL_TEXT_ARG);
        if (!text) return { ok: false, error: 'INVALID_ARGS' };
        const fe = root.MaktabatunaFootnoteEngine;
        if (!fe || typeof fe.analyzePageText !== 'function') {
          return { ok: false, error: 'FOOTNOTE_ENGINE_UNAVAILABLE' };
        }
        const res = fe.analyzePageText(text);
        return {
          ok: true,
          tool: name,
          data: {
            hasFootnotes: Boolean(res?.hasFootnotes),
            confidence: res?.confidence || 'none',
            bodyText: String(res?.bodyText || '').slice(0, MAX_TOOL_TEXT_ARG),
            items: (res?.items || []).slice(0, MAX_TOOL_RESULTS).map((it) => ({
              label: String(it.label || ''),
              text: String(it.rawText || it.text || '').slice(0, 400),
            })),
          },
        };
      }

      if (name === 'get_ocr_page') {
        const bookKey = sanitizeTextArg(args.bookKey, 256);
        const pageNo = Math.max(1, Math.min(20000, Math.floor(Number(args.pageNo) || 0)));
        const zone = args.zone === 'footnotes' ? 'footnotes' : 'body';
        if (!bookKey || !pageNo) return { ok: false, error: 'INVALID_ARGS' };
        const ocr = root.MaktabatunaOcr;
        if (!ocr) return { ok: false, error: 'OCR_UNAVAILABLE' };
        const fn = zone === 'footnotes' ? ocr.getTtsFootnotesText : ocr.getTtsBodyText;
        if (typeof fn !== 'function') return { ok: false, error: 'OCR_METHOD_UNAVAILABLE' };
        const text = await fn(bookKey, pageNo);
        if (text === null || text === undefined) {
          return { ok: false, error: 'PAGE_NOT_EXTRACTED', tool: name, data: { bookKey, pageNo, zone } };
        }
        return {
          ok: true,
          tool: name,
          data: { bookKey, pageNo, zone, text: String(text).slice(0, MAX_TOOL_TEXT_ARG) },
        };
      }

      if (name === 'diacritize_arabic') {
        const text = sanitizeTextArg(args.text, 600);
        if (!text) return { ok: false, error: 'INVALID_ARGS' };
        const player = root.MaktabatunaTTSPlayer;
        if (player && typeof player.isActive === 'function' && player.isActive()) {
          return { ok: false, error: 'TTS_ACTIVE_DEFERRED' };
        }
        const catt = root.MaktabatunaTTSCatt;
        if (!catt || typeof catt.diacritizePhrases !== 'function') {
          return { ok: false, error: 'CATT_UNAVAILABLE' };
        }
        if (typeof catt.isLoaded === 'function' && !catt.isLoaded()) {
          return { ok: false, error: 'CATT_NOT_LOADED' };
        }
        let ort = root.ort || null;
        if (!ort && root.MaktabatunaTTSEngine && typeof root.MaktabatunaTTSEngine.ensureOrt === 'function') {
          ort = await root.MaktabatunaTTSEngine.ensureOrt();
        }
        if (!ort) return { ok: false, error: 'ORT_UNAVAILABLE' };
        const out = await catt.diacritizePhrases(ort, [text]);
        return { ok: true, tool: name, data: { text: (Array.isArray(out) && out[0]) ? String(out[0]) : text } };
      }

      if (name === 'get_reader_context') {
        const titleEl = (typeof document !== 'undefined') ? document.getElementById('rTitle') : null;
        const pageEl = (typeof document !== 'undefined') ? document.getElementById('pJump') : null;
        const bodyEl = (typeof document !== 'undefined') ? document.getElementById('pageBody') : null;
        return {
          ok: true,
          tool: name,
          data: {
            title: titleEl ? String(titleEl.textContent || '').trim().slice(0, 200) : '',
            page: pageEl ? Number(pageEl.value || 0) : 0,
            excerpt: bodyEl ? String(bodyEl.textContent || '').trim().slice(0, 1500) : '',
          },
        };
      }

      if (name === 'search_library') {
        const query = sanitizeTextArg(args.query, 200);
        if (!query) return { ok: false, error: 'INVALID_ARGS' };
        const limit = Math.max(1, Math.min(MAX_TOOL_RESULTS, Math.floor(Number(args.limit) || 5)));
        const searchApi = root.MaktabatunaSearchApi;
        if (!searchApi || typeof searchApi.searchHeadless !== 'function') {
          return { ok: false, error: 'SEARCH_API_UNAVAILABLE' };
        }
        const res = await searchApi.searchHeadless(query, {
          limit,
          includeFootnotes: args.includeFootnotes !== false,
          smart: args.smart !== false,
        });
        if (!res || !res.ok) {
          return { ok: false, error: res?.error || 'SEARCH_FAILED', tool: name };
        }
        return { ok: true, tool: name, data: res };
      }

      if (name === 'read_aloud') {
        const text = sanitizeTextArg(args.text, 1200);
        if (!text) return { ok: false, error: 'INVALID_ARGS' };
        const ttsUi = root.MaktabatunaTTS;
        if (!ttsUi || typeof ttsUi.speakSelection !== 'function') {
          return { ok: false, error: 'TTS_UI_UNAVAILABLE' };
        }
        const started = await ttsUi.speakSelection(text);
        return { ok: Boolean(started), tool: name, data: { started: Boolean(started), replacedSession: true } };
      }

      return { ok: false, error: 'UNHANDLED_TOOL' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'TOOL_EXEC_FAILED' };
    }
  }

  function parseToolCallJson(rawText, modelMeta) {
    if (!modelMeta || modelMeta.supportsToolTemplate !== true) {
      return { ok: false, reason: 'MODEL_NO_TOOL_TEMPLATE' };
    }
    const s = String(rawText || '').trim();
    const match = s.match(/<tool_call>\s*(\{[\s\S]{1,4000}\})\s*<\/tool_call>/)
      || s.match(/^(\{\s*"(?:tool|name)"\s*:[\s\S]{1,4000}\})$/);
    if (!match) return { ok: false, reason: 'NO_TOOL_CALL' };
    try {
      const obj = JSON.parse(match[1]);
      const toolName = obj.tool || obj.name;
      if (!isValidToolName(toolName)) {
        return { ok: false, reason: 'TOOL_NOT_ALLOWED', tool: String(toolName || '') };
      }
      const args = obj.arguments || obj.args || {};
      if (typeof args !== 'object' || Array.isArray(args) || args === null) {
        return { ok: false, reason: 'INVALID_TOOL_ARGS' };
      }
      return { ok: true, tool: toolName, arguments: args };
    } catch (_) {
      return { ok: false, reason: 'INVALID_JSON' };
    }
  }

  function listTools() {
    return Object.values(TOOL_SPECS);
  }

  /* ---------- Bridge Lifecycle & Low-Memory Coordination ---------- */

  function getBridge() {
    const b = root.MaktabatunaAndroidBridge?.llama;
    return (b && typeof b.isAvailable === 'function' && b.isAvailable()) ? b : null;
  }

  async function onLowMemory(level) {
    const br = getBridge();
    if (!br) return { handled: false, reason: 'not_native' };
    try {
      const st = await br.getStatus();
      if (st?.state === 'generating' && level !== 'critical') {
        return { handled: false, reason: 'busy_generating' };
      }
      if (st?.activeModelId) {
        await br.unloadModel();
        return { handled: true, unloaded: true };
      }
      return { handled: true, unloaded: false };
    } catch (_) {
      return { handled: false, reason: 'bridge_error' };
    }
  }

  async function renderSettingsPanel() {
    if (root.MaktabatunaAiSettingsUI && typeof root.MaktabatunaAiSettingsUI.renderSettingsPanel === 'function') {
      return root.MaktabatunaAiSettingsUI.renderSettingsPanel();
    }
  }

  async function syncPrefsToNative() {
    const br = getBridge();
    if (!br) return;
    try {
      let ec = loadPrefs();
      if (root.MaktabatunaAiCore && typeof root.MaktabatunaAiCore.loadSettings === 'function') {
        const s = await root.MaktabatunaAiCore.loadSettings();
        if (s && s.engineConfig) ec = s.engineConfig;
      }
      await br.updateConfig({
        contextSize: ec.contextSize,
        kvCacheType: ec.kvCacheType,
        threads: ec.threads,
        idleUnloadMs: (ec.idleUnloadSec || 180) * 1000,
        yieldOnTtsPlayback: ec.yieldOnTtsPlayback !== false,
      });
    } catch (_) {}
  }

  let stateUnsub = null;

  function wireAccordion() {
    if (typeof document === 'undefined') return;
    syncPrefsToNative().catch(() => {});
    const toggle = document.getElementById('localAiSettingsToggle');
    const acc = document.getElementById('localAiSettingsAccordion');
    if (!toggle || !acc || toggle.dataset.bound === '1') return;
    toggle.dataset.bound = '1';
    let rendered = false;
    toggle.addEventListener('click', () => {
      const open = acc.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
      if (open && !rendered) {
        rendered = true;
        renderSettingsPanel().catch(() => {});
      }
    });
    const br = getBridge();
    if (br && typeof br.subscribe === 'function' && !stateUnsub) {
      stateUnsub = br.subscribe((evName) => {
        if (evName === 'llamaStateChanged' && acc.classList.contains('is-open')) {
          renderSettingsPanel().catch(() => {});
        }
      });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', wireAccordion, { once: true });
    } else {
      wireAccordion();
    }
  }

  return {
    LOCAL_ONLY: true,
    DEFAULT_PREFS,
    TOOL_SPECS,
    loadPrefs,
    savePrefs,
    estimateRuntimeRamMb,
    formatBytesAr,
    validateGgufHeader,
    resolveProvider,
    isValidToolName,
    listTools,
    parseToolCallJson,
    executeTool,
    onLowMemory,
    renderSettingsPanel,
    getCore: () => root.MaktabatunaAiCore || null,
    getStore: () => root.MaktabatunaAiStore || null,
    isNativeAvailable: () => Boolean(getBridge()),
  };
});
