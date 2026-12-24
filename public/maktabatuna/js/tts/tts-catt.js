/*!
 * Maktabatuna Local TTS — CATT Encoder-Decoder ONNX Diacritizer (Browser / WASM)
 * Exact JS port of catt_tashkeel (Apache-2.0) running locally via onnxruntime-web.
 * - Preserves Quranic / pre-diacritized text untouched (never re-diacritizes!).
 * - Bounded in-memory LRU cache to avoid redundant autoregressive runs.
 * - Clean cancellation & memory disposal.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./tts-arabic-text.js'));
  } else {
    root.MaktabatunaTTSCatt = factory(root.MaktabatunaTTSArabic);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Ar) {
  'use strict';

  /* ---------- Exact Buckwalter tables from catt_tashkeel/bw2ar.py ---------- */
  const BUCK2UNI = {
    "'": '\u0621', '|': '\u0622', '>': '\u0623', '&': '\u0624', '<': '\u0625', '}': '\u0626',
    'A': '\u0627', 'b': '\u0628', 'p': '\u0629', 't': '\u062A', 'v': '\u062B', 'j': '\u062C',
    'H': '\u062D', 'x': '\u062E', 'd': '\u062F', '*': '\u0630', 'r': '\u0631', 'z': '\u0632',
    's': '\u0633', '$': '\u0634', 'S': '\u0635', 'D': '\u0636', 'T': '\u0637', 'Z': '\u0638',
    'E': '\u0639', 'g': '\u063A', '_': '\u0640', 'f': '\u0641', 'q': '\u0642', 'k': '\u0643',
    'l': '\u0644', 'm': '\u0645', 'n': '\u0646', 'h': '\u0647', 'w': '\u0648', 'Y': '\u0649',
    'y': '\u064A', 'F': '\u064B', 'N': '\u064C', 'K': '\u064D', 'a': '\u064E', 'u': '\u064F',
    'i': '\u0650', '~': '\u0651', 'o': '\u0652', '`': '\u0670', '{': '\u0671',
  };
  const UNI2BUCK = Object.create(null);
  for (const k in BUCK2UNI) UNI2BUCK[BUCK2UNI[k]] = k;
  UNI2BUCK['\ufefb'] = 'lA';
  UNI2BUCK['\ufef7'] = 'l>';
  UNI2BUCK['\ufef5'] = 'l|';
  UNI2BUCK['\ufef9'] = 'l<';

  /* ---------- Exact TashkeelTokenizer vocab from catt_tashkeel/tokenizer.py ---------- */
  const LETTERS = [
    '<PAD>', '<BOS>', '<EOS>',
    ' ', '$', '&', "'", '*', '<', '>', 'A', 'D', 'E', 'H', 'S', 'T', 'Y', 'Z',
    'b', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'm', 'n', 'p', 'q', 'r', 's', 't',
    'v', 'w', 'x', 'y', 'z', '|', '}',
    '<MASK>',
  ];
  const LETTERS_MAP = Object.create(null);
  for (let i = 0; i < LETTERS.length; i++) LETTERS_MAP[LETTERS[i]] = i;

  const TASHKEEL_LIST = [
    '<PAD>', '<BOS>', '<EOS>',
    '<NT>', '<SD>', '<SDD>', '<SF>', '<SFF>', '<SK>', '<SKK>',
    'F', 'K', 'N', 'a', 'i', 'o', 'u', '~',
  ];
  const TASHKEEL_MAP = Object.create(null);
  for (let i = 0; i < TASHKEEL_LIST.length; i++) TASHKEEL_MAP[TASHKEEL_LIST[i]] = i;
  const TASHKEEL_SET = new Set(TASHKEEL_LIST);

  const TAGS = {
    '<SF>': '~a', '<SD>': '~u', '<SK>': '~i',
    '<SFF>': '~F', '<SDD>': '~N', '<SKK>': '~K',
  };
  const NO_TASHKEEL = '<NT>';
  const SRC_PAD_IDX = LETTERS_MAP['<PAD>'];
  const SRC_BOS_IDX = LETTERS_MAP['<BOS>'];
  const SRC_EOS_IDX = LETTERS_MAP['<EOS>'];
  const SRC_SPACE_IDX = LETTERS_MAP[' '];
  const TRG_PAD_IDX = TASHKEEL_MAP['<PAD>'];
  const TRG_BOS_IDX = TASHKEEL_MAP['<BOS>'];
  const TRG_NT_IDX = TASHKEEL_MAP[NO_TASHKEEL];

  function removeNonArabicForCatt(text) {
    let s = String(text || '');
    s = s.replace(/[\u064B-\u0652\u0671\u0670\u0640]/g, '');
    return s.replace(/[^\u0621-\u063A\u0641-\u064A ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function ar2bw(text) {
    let out = '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      out += Object.prototype.hasOwnProperty.call(UNI2BUCK, ch) ? UNI2BUCK[ch] : ch;
    }
    return out;
  }

  function bw2ar(text) {
    let out = '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      out += Object.prototype.hasOwnProperty.call(BUCK2UNI, ch) ? BUCK2UNI[ch] : ch;
    }
    return out;
  }

  function encodeForCatt(rawText) {
    const clean = removeNonArabicForCatt(String(rawText || '').replace(/ٱ/g, 'ا'));
    if (!clean) return { ids: [], clean: '' };
    const bw = ar2bw(clean).replace(/`/g, '');
    const ids = [SRC_BOS_IDX];
    for (let i = 0; i < bw.length; i++) {
      const ch = bw[i];
      if (TASHKEEL_SET.has(ch)) continue;
      if (Object.prototype.hasOwnProperty.call(LETTERS_MAP, ch)) {
        ids.push(LETTERS_MAP[ch]);
      }
    }
    ids.push(SRC_EOS_IDX);
    return { ids, clean };
  }

  function decodeFromCatt(inputIds, targetIds) {
    const letters = [];
    for (let i = 0; i < inputIds.length; i++) {
      const tok = LETTERS[inputIds[i]];
      if (tok !== '<BOS>' && tok !== '<EOS>' && tok !== '<PAD>') letters.push(tok);
    }
    const tash = [];
    for (let i = 0; i < targetIds.length; i++) {
      let tok = TASHKEEL_LIST[targetIds[i]];
      if (i !== 0 && tok === '<BOS>') tok = NO_TASHKEEL;
      else if (i !== targetIds.length - 1 && tok === '<EOS>') tok = NO_TASHKEEL;
      if (tok !== '<BOS>' && tok !== '<EOS>' && tok !== '<PAD>') tash.push(tok);
    }
    const n = Math.min(letters.length, tash.length);
    let bw = '';
    for (let i = 0; i < n; i++) {
      bw += letters[i];
      const t = tash[i];
      if (Object.prototype.hasOwnProperty.call(TAGS, t)) bw += TAGS[t];
      else if (t !== NO_TASHKEEL) bw += t;
    }
    return bw2ar(bw);
  }

  function makePadMaskBool(qLen, kLen, qArr, kArr, qPadIdx, kPadIdx) {
    const data = new Uint8Array(qLen * kLen);
    for (let r = 0; r < qLen; r++) {
      const qValid = qArr[r] !== qPadIdx ? 1 : 0;
      const rowOff = r * kLen;
      for (let c = 0; c < kLen; c++) {
        data[rowOff + c] = (qValid && kArr[c] !== kPadIdx) ? 1 : 0;
      }
    }
    return data;
  }

  function makeTrgMaskBool(tLen, tArr) {
    const data = new Uint8Array(tLen * tLen);
    for (let r = 0; r < tLen; r++) {
      const qValid = tArr[r] !== TRG_PAD_IDX ? 1 : 0;
      const rowOff = r * tLen;
      for (let c = 0; c <= r; c++) {
        data[rowOff + c] = (qValid && tArr[c] !== TRG_PAD_IDX) ? 1 : 0;
      }
    }
    return data;
  }

  /* ---------- Singleton Session & Bounded Phrase Cache ---------- */
  const MAX_CACHE = 400;
  const MAX_CATT_PHRASE_LEN = 150;
  const DEFAULT_IDLE_UNLOAD_MS = 120000;
  const phraseCache = new Map();
  let encoderSession = null;
  let decoderSession = null;
  let loadPromise = null;
  let disposePromise = null;
  let activeRuns = 0;
  let lastUsedAt = 0;
  let idleTimer = null;
  let loadMs = 0;
  let availability = null; // null = unchecked | true | false
  let availabilityPromise = null;
  let availabilityBase = '';
  let lastError = null;

  function markUsed() {
    lastUsedAt = Date.now();
  }

  function clearIdleTimer() {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  function scheduleIdleUnload(ms) {
    clearIdleTimer();
    if (!isLoaded()) return;
    const delay = Math.max(1000, Number(ms) || DEFAULT_IDLE_UNLOAD_MS);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      disposeIfIdle({ minIdleMs: delay, clearCache: true }).catch(() => {});
    }, delay);
    if (idleTimer && typeof idleTimer.unref === 'function') {
      idleTimer.unref();
    }
  }

  function isBusy() {
    return activeRuns > 0 || !!loadPromise || !!disposePromise;
  }

  function getLastUsedAt() {
    return lastUsedAt;
  }

  function cacheGet(key) {
    if (!phraseCache.has(key)) return null;
    const val = phraseCache.get(key);
    phraseCache.delete(key);
    phraseCache.set(key, val);
    return val;
  }

  function cacheSet(key, val) {
    if (phraseCache.has(key)) phraseCache.delete(key);
    else if (phraseCache.size >= MAX_CACHE) {
      const oldest = phraseCache.keys().next().value;
      phraseCache.delete(oldest);
    }
    phraseCache.set(key, val);
  }

  function isLoaded() {
    return !!(encoderSession && decoderSession);
  }

  function isAvailable() {
    return availability;
  }

  async function checkLocalFileExists(url, expectedBytes) {
    try {
      const res = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
      if (!res || !res.ok) return false;
      const ct = String(res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html') || ct.includes('application/xhtml')) return false;
      const ce = String(res.headers.get('content-encoding') || '').toLowerCase();
      const cl = Number(res.headers.get('content-length') || 0);
      if (cl > 0 && cl < 1024) return false;
      if (expectedBytes > 0 && cl > 0 && (!ce || ce === 'identity') && cl !== expectedBytes) {
        lastError = 'CATT_SIZE_MISMATCH:' + url + ':' + cl + '/' + expectedBytes;
        return false;
      }
      // Double-check against SPA servers that return index.html without a reliable content-length/type.
      if (!ct || ct.includes('octet-stream')) {
        const probe = await fetch(url, { method: 'GET', headers: { Range: 'bytes=0-31' }, cache: 'no-cache' });
        if (!probe || !probe.ok) return false;
        const pct = String(probe.headers.get('content-type') || '').toLowerCase();
        if (pct.includes('text/html') || pct.includes('application/xhtml')) return false;
        const buf = new Uint8Array(await probe.arrayBuffer());
        if (!buf.length) return false;
        const head = String.fromCharCode(...buf.slice(0, 16)).trim().toLowerCase();
        if (head.startsWith('<!doc') || head.startsWith('<html') || head.startsWith('<?xml')) return false;
      }
      return true;
    } catch (_e) {
      return false;
    }
  }

  async function checkAvailability(baseUrl, expectedSizes) {
    const base = baseUrl || './maktabatuna/tts';
    if (availability !== null && availabilityBase === base) return availability;
    if (availabilityPromise && availabilityBase === base) return availabilityPromise;
    availabilityBase = base;
    const expEnc = Number(expectedSizes && expectedSizes.encoder) || 0;
    const expDec = Number(expectedSizes && expectedSizes.decoder) || 0;
    availabilityPromise = (async () => {
      if (typeof fetch !== 'function') {
        availability = false;
        return false;
      }
      lastError = null;
      const [hasEnc, hasDec] = await Promise.all([
        checkLocalFileExists(base + '/catt/encoder.onnx', expEnc),
        checkLocalFileExists(base + '/catt/decoder.onnx', expDec),
      ]);
      availability = !!(hasEnc && hasDec);
      return availability;
    })();
    try {
      return await availabilityPromise;
    } finally {
      availabilityPromise = null;
    }
  }

  async function ensureLoaded(ort, baseUrl, onProgress) {
    if (disposePromise) await disposePromise;
    clearIdleTimer();
    if (encoderSession && decoderSession) {
      markUsed();
      return true;
    }
    if (loadPromise) return loadPromise;

    const base = baseUrl || './maktabatuna/tts';
    loadPromise = (async () => {
      const t0 = performance.now();
      let enc = null;
      try {
        lastError = null;
        if (onProgress) onProgress({ stage: 'catt_encoder', message: 'تحميل مشكّل CATT (المشفّر)…' });
        const encOpt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
        enc = await ort.InferenceSession.create(base + '/catt/encoder.onnx', encOpt);
        if (onProgress) onProgress({ stage: 'catt_decoder', message: 'تحميل مشكّل CATT (مفكّك التشفير)…' });
        const dec = await ort.InferenceSession.create(base + '/catt/decoder.onnx', encOpt);
        encoderSession = enc;
        decoderSession = dec;
        loadMs = Math.round(performance.now() - t0);
        markUsed();
        return true;
      } catch (e) {
        if (enc && typeof enc.release === 'function') {
          try { await enc.release(); } catch (_r) {}
        }
        lastError = String((e && e.message) || e);
        availability = false;
        throw e;
      }
    })();

    try {
      return await loadPromise;
    } finally {
      loadPromise = null;
      if (isLoaded() && activeRuns === 0) scheduleIdleUnload(DEFAULT_IDLE_UNLOAD_MS);
    }
  }

  /**
   * Splits an overly long phrase at word boundaries so CATT decoder stays responsive.
   */
  function splitPhraseForCatt(phrase) {
    const s = String(phrase || '').trim();
    if (s.length <= MAX_CATT_PHRASE_LEN) return [s];
    const words = s.split(/\s+/);
    const parts = [];
    let cur = '';
    for (let i = 0; i < words.length; i++) {
      const next = cur ? (cur + ' ' + words[i]) : words[i];
      if (cur && next.length > MAX_CATT_PHRASE_LEN) {
        parts.push(cur);
        cur = words[i];
      } else {
        cur = next;
      }
    }
    if (cur) parts.push(cur);
    return parts;
  }

  /**
   * Diacritizes a single phrase using CATT Encoder-Decoder ONNX.
   * Respects abort signal (`isCancelled()` callback).
   */
  async function diacritizeSingle(ort, phrase, isCancelled) {
    const raw = String(phrase || '').trim();
    if (!raw) return '';

    const cached = cacheGet(raw);
    if (cached !== null) return cached;

    // Never re-diacritize pre-diacritized / Quranic text
    if (Ar && Ar.analyzeProtection) {
      const prot = Ar.analyzeProtection(raw);
      if (prot.preserveOriginal) {
        return raw;
      }
    }

    const { ids: srcIds } = encodeForCatt(raw);
    if (srcIds.length <= 2) return raw;

    const srcLen = srcIds.length;
    const srcBig = BigInt64Array.from(srcIds, (x) => BigInt(x));
    const srcMaskData = makePadMaskBool(srcLen, srcLen, srcIds, srcIds, SRC_PAD_IDX, SRC_PAD_IDX);

    const encOut = await encoderSession.run({
      src: new ort.Tensor('int64', srcBig, [1, srcLen]),
      src_mask: new ort.Tensor('bool', srcMaskData, [1, 1, srcLen, srcLen]),
    });
    const encSrcName = encoderSession.outputNames[0];
    const encSrc = encOut[encSrcName];

    const targetIds = [TRG_BOS_IDX];
    const steps = srcLen - 1;
    for (let step = 0; step < steps; step++) {
      if (isCancelled && isCancelled()) {
        if (typeof encSrc.dispose === 'function') encSrc.dispose();
        const err = new Error('TTS_CANCELLED');
        err.code = 'TTS_CANCELLED';
        throw err;
      }
      const trgLen = targetIds.length;
      const trgBig = BigInt64Array.from(targetIds, (x) => BigInt(x));
      const trgMaskData = makeTrgMaskBool(trgLen, targetIds);
      const srcTrgMaskData = makePadMaskBool(trgLen, srcLen, targetIds, srcIds, TRG_PAD_IDX, SRC_PAD_IDX);

      const decOut = await decoderSession.run({
        trg: new ort.Tensor('int64', trgBig, [1, trgLen]),
        enc_src: encSrc,
        trg_mask: new ort.Tensor('bool', trgMaskData, [1, 1, trgLen, trgLen]),
        src_trg_mask: new ort.Tensor('bool', srcTrgMaskData, [1, 1, trgLen, srcLen]),
      });
      const logitsTensor = decOut[decoderSession.outputNames[0]];
      const logits = logitsTensor.data;
      const vocab = logitsTensor.dims[2];
      const off = (trgLen - 1) * vocab;
      let bestId = 0;
      let bestVal = -Infinity;
      for (let v = 0; v < vocab; v++) {
        const val = logits[off + v];
        if (val > bestVal) { bestVal = val; bestId = v; }
      }
      if (typeof logitsTensor.dispose === 'function') logitsTensor.dispose();

      // Apply space masking identically to catt_tashkeel/models.py
      if (trgLen < srcLen && srcIds[trgLen] === SRC_SPACE_IDX) {
        bestId = TRG_NT_IDX;
      }
      targetIds.push(bestId);
    }
    if (typeof encSrc.dispose === 'function') encSrc.dispose();

    const result = decodeFromCatt(srcIds, targetIds);
    cacheSet(raw, result);
    return result;
  }

  async function diacritizePhrases(ort, phrases, opts) {
    if (disposePromise) await disposePromise;
    const o = opts || {};
    clearIdleTimer();
    activeRuns++;
    markUsed();
    try {
      const out = [];
      for (let i = 0; i < phrases.length; i++) {
        const p = String(phrases[i] || '').trim();
        if (!p) { out.push(''); continue; }

        // Check Quran/pre-diacritized protection FIRST before loading CATT at all
        if (Ar && Ar.analyzeProtection && Ar.analyzeProtection(p).preserveOriginal) {
          out.push(p);
          continue;
        }

        const cached = cacheGet(p);
        if (cached !== null) {
          out.push(cached);
          continue;
        }

        const subParts = splitPhraseForCatt(p);
        const subOut = [];
        for (let k = 0; k < subParts.length; k++) {
          subOut.push(await diacritizeSingle(ort, subParts[k], o.isCancelled));
        }
        const joined = subOut.join(' ').replace(/\s+/g, ' ').trim();
        cacheSet(p, joined);
        out.push(joined);
      }
      return out;
    } finally {
      activeRuns = Math.max(0, activeRuns - 1);
      markUsed();
      if (activeRuns === 0 && isLoaded()) {
        scheduleIdleUnload(o.idleUnloadMs || DEFAULT_IDLE_UNLOAD_MS);
      }
    }
  }

  function clearCache() {
    phraseCache.clear();
  }

  async function dispose() {
    clearIdleTimer();
    if (disposePromise) return disposePromise;
    phraseCache.clear();
    const enc = encoderSession;
    const dec = decoderSession;
    encoderSession = null;
    decoderSession = null;
    loadPromise = null;
    loadMs = 0;
    disposePromise = (async () => {
      try { if (enc && typeof enc.release === 'function') await enc.release(); } catch (_e) {}
      try { if (dec && typeof dec.release === 'function') await dec.release(); } catch (_e) {}
    })();
    try {
      await disposePromise;
    } finally {
      disposePromise = null;
    }
  }

  async function disposeIfIdle(opts) {
    const o = opts || {};
    if (activeRuns > 0 || loadPromise || disposePromise) {
      return { disposed: false, reason: 'busy' };
    }
    if (!isLoaded()) {
      if (o.clearCache) phraseCache.clear();
      return { disposed: false, reason: 'not_loaded' };
    }
    const minIdleMs = Math.max(0, Number(o.minIdleMs) || 0);
    const idleFor = lastUsedAt > 0 ? (Date.now() - lastUsedAt) : Infinity;
    if (minIdleMs > 0 && idleFor < minIdleMs) {
      scheduleIdleUnload(minIdleMs - idleFor);
      return { disposed: false, reason: 'recently_used', idleForMs: idleFor };
    }
    await dispose();
    return { disposed: true, reason: 'unloaded', idleForMs: idleFor };
  }

  return {
    LETTERS,
    TASHKEEL_LIST,
    DEFAULT_IDLE_UNLOAD_MS,
    ar2bw,
    bw2ar,
    removeNonArabicForCatt,
    encodeForCatt,
    decodeFromCatt,
    isLoaded,
    isBusy,
    isAvailable,
    getLastUsedAt,
    checkAvailability,
    ensureLoaded,
    diacritizePhrases,
    clearCache,
    disposeIfIdle,
    dispose,
    getStats: () => ({
      loaded: isLoaded(),
      busy: isBusy(),
      activeRuns,
      lastUsedAt,
      available: availability,
      loadMs,
      cacheSize: phraseCache.size,
      lastError,
    }),
  };
});
