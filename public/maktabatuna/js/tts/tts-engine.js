/*!
 * Maktabatuna Local TTS — Core ONNX Runtime Engine (tiny-voca-arabic v2.1)
 * 100% local offline execution via onnxruntime-web (WASM, single-threaded SIMD default).
 * Single shared session, peak loudness normalization, SHA-256 integrity verifier,
 * cancellation, and clean resource disposal.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MaktabatunaTTSEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BASE_URL = './maktabatuna/tts';
  const SAMPLE_RATE = 24000;
  const MAX_MODEL_TOKENS = 500;

  const DEFAULT_IDLE_UNLOAD_MS = 180000;
  let manifest = null;
  let ortInstance = null;
  let ttsSession = null;
  let loadPromise = null;
  let disposePromise = null;
  let activeRuns = 0;
  let lastUsedAt = 0;
  let idleTimer = null;
  let loadMs = 0;
  let lastError = null;
  let ortScriptPromise = null;

  function markUsed() {
    lastUsedAt = Date.now();
  }

  function clearIdleTimer() {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  function isBusy() {
    return activeRuns > 0 || !!loadPromise || !!disposePromise;
  }

  function getLastUsedAt() {
    return lastUsedAt;
  }

  function scheduleIdleUnload(ms) {
    clearIdleTimer();
    if (!ttsSession) return;
    const delay = Math.max(1000, Number(ms) || DEFAULT_IDLE_UNLOAD_MS);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      disposeIfIdle({ minIdleMs: delay, clearCache: true }).catch(() => {});
    }, delay);
    if (idleTimer && typeof idleTimer.unref === 'function') {
      idleTimer.unref();
    }
  }

  const FALLBACK_VOICES = [
    { id: 0, code: 'a000', style: 'assistant', gender: 'female', label: 'مساعدة (a000)' },
    { id: 1, code: 'am6',  style: 'assistant', gender: 'male',   label: 'مساعد (am6)' },
    { id: 2, code: 'nf2',  style: 'news',      gender: 'female', label: 'أخبار — أنثى (nf2)' },
    { id: 3, code: 'nm2',  style: 'news',      gender: 'male',   label: 'أخبار — ذكر (nm2)' },
    { id: 4, code: 'sf1',  style: 'story',     gender: 'female', label: 'سرد قصصي — أنثى (sf1)' },
    { id: 5, code: 'sm3',  style: 'story',     gender: 'male',   label: 'سرد قصصي — ذكر (sm3)' },
    { id: 6, code: 'pf4',  style: 'promo',     gender: 'female', label: 'إلقاء — أنثى (pf4)' },
    { id: 7, code: 'pm2',  style: 'promo',     gender: 'male',   label: 'إلقاء — ذكر (pm2)' },
  ];

  async function loadManifest() {
    if (manifest) return manifest;
    const res = await fetch(BASE_URL + '/manifest.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('تعذر قراءة manifest.json الخاص بمحرك الصوت (' + res.status + ')');
    manifest = await res.json();
    return manifest;
  }

  function loadLocalScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-tts-ort="1"]');
      if (existing && typeof globalThis.ort !== 'undefined') return resolve(globalThis.ort);
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.setAttribute('data-tts-ort', '1');
      s.onload = () => resolve(globalThis.ort);
      s.onerror = () => reject(new Error('تعذر تحميل بيئة ONNX Runtime المحلية: ' + src));
      document.head.appendChild(s);
    });
  }

  async function ensureOrt() {
    if (ortInstance) return ortInstance;
    if (typeof globalThis.ort !== 'undefined') {
      ortInstance = globalThis.ort;
    } else {
      if (!ortScriptPromise) {
        ortScriptPromise = loadLocalScript(BASE_URL + '/runtime/ort.wasm.min.js');
      }
      ortInstance = await ortScriptPromise;
    }
    if (!ortInstance || !ortInstance.InferenceSession) {
      throw new Error('بيئة ONNX Runtime Web غير مهيأة');
    }
    // Strictly local WASM path resolved to absolute URL — ZERO CDN fallback, works on HTTP/HTTPS/subpaths!
    ortInstance.env.wasm.wasmPaths = new URL(BASE_URL + '/runtime/', globalThis.location.href).href;
    // Single-threaded SIMD runs cleanly in every browser, iframe & WebView without COOP/COEP
    ortInstance.env.wasm.numThreads = 1;
    ortInstance.env.wasm.proxy = false;
    return ortInstance;
  }

  async function ensureLoaded(onProgress) {
    if (disposePromise) await disposePromise;
    clearIdleTimer();
    if (ttsSession) {
      markUsed();
      return true;
    }
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
      const t0 = performance.now();
      lastError = null;
      if (onProgress) onProgress({ stage: 'manifest', message: 'التحقق من ملفات المحرك…' });
      const mf = await loadManifest();
      if (onProgress) onProgress({ stage: 'ort', message: 'تهيئة بيئة ONNX المحلية…' });
      const ort = await ensureOrt();
      if (onProgress) onProgress({ stage: 'model', message: 'تحميل نموذج tiny-voca-arabic v2.1 (20.4 م.ب)…' });
      const session = await ort.InferenceSession.create(BASE_URL + '/model/model.onnx', {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      ttsSession = session;
      loadMs = Math.round(performance.now() - t0);
      markUsed();
      if (onProgress) onProgress({ stage: 'ready', message: 'المحرك الصوتي جاهز (' + loadMs + ' م.ث)', manifest: mf });
      return true;
    })();

    try {
      return await loadPromise;
    } catch (err) {
      lastError = err;
      throw err;
    } finally {
      loadPromise = null;
      if (ttsSession && activeRuns === 0) scheduleIdleUnload(DEFAULT_IDLE_UNLOAD_MS);
    }
  }

  /**
   * Peak-normalizes float32 PCM waveform so all 8 voices match in perceived loudness.
   */
  function normalizeAudioPeak(samples, targetPeak) {
    const target = typeof targetPeak === 'number' ? targetPeak : 0.88;
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    if (peak < 1e-5) return samples;
    const scale = target / peak;
    if (scale > 0.96 && scale < 1.04) return samples;
    const out = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) out[i] = samples[i] * scale;
    return out;
  }

  async function sha256Hex(buffer) {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
    return hex;
  }

  /**
   * Verifies every file listed in manifest.json (byte size + SHA-256).
   */
  async function verifyIntegrity(onProgress) {
    const mf = await loadManifest();
    const results = [];
    let okCount = 0;
    for (let i = 0; i < mf.files.length; i++) {
      const entry = mf.files[i];
      if (onProgress) onProgress({ current: i + 1, total: mf.files.length, file: entry.path });
      try {
        const res = await fetch(BASE_URL + '/' + entry.path, { cache: 'no-cache' });
        if (!res.ok) {
          results.push({ path: entry.path, ok: false, error: 'HTTP ' + res.status });
          continue;
        }
        const buf = await res.arrayBuffer();
        const bytesOk = buf.byteLength === entry.bytes;
        const hash = await sha256Hex(buf);
        const hashOk = hash === entry.sha256;
        const ok = bytesOk && hashOk;
        if (ok) okCount++;
        results.push({ path: entry.path, ok, bytes: buf.byteLength, expectedBytes: entry.bytes, hashOk });
      } catch (e) {
        results.push({ path: entry.path, ok: false, error: String(e.message || e) });
      }
    }
    const missingOptional = results.filter((r) => !r.ok && (r.path === 'catt/encoder.onnx' || r.path === 'catt/decoder.onnx'));
    const requiredFailed = results.filter((r) => !r.ok && r.path !== 'catt/encoder.onnx' && r.path !== 'catt/decoder.onnx');
    return {
      ok: okCount === mf.files.length,
      coreOk: requiredFailed.length === 0,
      missingOptional: missingOptional.map((r) => r.path),
      requiredFailed: requiredFailed.map((r) => r.path),
      verified: okCount,
      total: mf.files.length,
      totalBytes: mf.totalBytes,
      results,
    };
  }

  /**
   * Runs full local Arabic TTS synthesis on a single chunk.
   * Pipeline: prepareForSpeech -> splitPhrases -> [CATT if enabled & not protected] -> phonemize -> ONNX model.onnx -> normalize
   */
  async function synthesize(text, opts) {
    if (disposePromise) await disposePromise;
    const o = opts || {};
    const isCancelled = typeof o.isCancelled === 'function' ? o.isCancelled : () => false;
    const Ar = globalThis.MaktabatunaTTSArabic;
    const Catt = globalThis.MaktabatunaTTSCatt;
    if (!Ar) throw new Error('وحدة معالجة النص العربي (MaktabatunaTTSArabic) غير محمّلة');

    clearIdleTimer();
    activeRuns++;
    markUsed();
    try {
      await ensureLoaded(o.onProgress);
      const ort = await ensureOrt();

      if (isCancelled()) {
        const err = new Error('TTS_CANCELLED');
        err.code = 'TTS_CANCELLED';
        throw err;
      }

    const tStart = performance.now();
    const prep = Ar.prepareForSpeech(text, {
      lexicon: o.lexicon || [],
      expandAbbreviations: o.expandAbbreviations !== false,
      stripFootnoteMarkers: o.stripFootnoteMarkers !== false,
      expandNumbers: o.expandNumbers !== false,
    });

    const parts = Ar.splitPhrases(prep.text);
    if (!parts.length) {
      return {
        audio: new Float32Array(0),
        sampleRate: SAMPLE_RATE,
        durationSec: 0,
        diacritizedText: '',
        preservedOriginal: prep.protection.preserveOriginal,
        reliabilityNote: prep.protection.reliabilityNote,
        appliedLexicon: prep.appliedLexicon,
        empty: true,
        diacritizeMs: 0,
        synthMs: 0,
        rtf: 0,
      };
    }

    // Decide diacritization mode safely (check CATT availability before trying to load missing weights)
    let diacritizedPhrases = parts.map((p) => p[0]);
    let diacritizeMs = 0;
    const useCattRequested = o.useCatt !== false && !prep.protection.preserveOriginal && !!Catt;
    let usedCatt = false;
    let cattUnavailable = false;

    if (useCattRequested) {
      const needsCatt = diacritizedPhrases.some((ph) => {
        const prot = Ar.analyzeProtection(ph);
        return !prot.preserveOriginal;
      });
      if (needsCatt) {
        const mfFiles = (manifest && Array.isArray(manifest.files)) ? manifest.files : [];
        const encEntry = mfFiles.find((f) => f && f.path === 'catt/encoder.onnx');
        const decEntry = mfFiles.find((f) => f && f.path === 'catt/decoder.onnx');
        const expectedSizes = (encEntry || decEntry)
          ? { encoder: encEntry ? encEntry.bytes : 0, decoder: decEntry ? decEntry.bytes : 0 }
          : undefined;
        const cattAvailable = typeof Catt.checkAvailability === 'function'
          ? await Catt.checkAvailability(BASE_URL, expectedSizes)
          : true;
        if (!cattAvailable) {
          cattUnavailable = true;
        } else {
          try {
            const td0 = performance.now();
            await Catt.ensureLoaded(ort, BASE_URL, o.onProgress);
            if (isCancelled()) {
              const err = new Error('TTS_CANCELLED');
              err.code = 'TTS_CANCELLED';
              throw err;
            }
            diacritizedPhrases = await Catt.diacritizePhrases(ort, diacritizedPhrases, { isCancelled });
            diacritizeMs = Math.round(performance.now() - td0);
            usedCatt = true;
          } catch (cattErr) {
            if (cattErr && cattErr.code === 'TTS_CANCELLED') throw cattErr;
            lastError = cattErr;
            cattUnavailable = true;
          }
        }
      }
    }

    const ph = Ar.phonemizeFromDiacritized(parts, diacritizedPhrases);
    if (!ph.hasPhone) {
      return {
        audio: new Float32Array(0),
        sampleRate: SAMPLE_RATE,
        durationSec: 0,
        diacritizedText: diacritizedPhrases.join(' '),
        preservedOriginal: prep.protection.preserveOriginal,
        reliabilityNote: 'nothing_to_pronounce',
        appliedLexicon: prep.appliedLexicon,
        empty: true,
        diacritizeMs,
        synthMs: 0,
        rtf: 0,
      };
    }

    // Enforce model token limit safely by trimming only overflow (chunker guarantees < 500 normally)
    const tokenIds = ph.ids.length > MAX_MODEL_TOKENS
      ? ph.ids.slice(0, MAX_MODEL_TOKENS - 1).concat([Ar.SYMBOL_TO_ID['<eos>']])
      : ph.ids;
    const stressIds = ph.stress.length > MAX_MODEL_TOKENS
      ? ph.stress.slice(0, MAX_MODEL_TOKENS - 1).concat([0])
      : ph.stress;

    const voiceId = Math.max(0, Math.min(7, Number(o.voiceId != null ? o.voiceId : 1) | 0));
    const speed = Math.max(0.5, Math.min(2.2, Number(o.speed != null ? o.speed : 1.0)));
    const pitchShift = Math.max(-0.5, Math.min(0.5, Number(o.pitchShift != null ? o.pitchShift : 0.0)));
    const pitchRange = Math.max(0.4, Math.min(1.8, Number(o.pitchRange != null ? o.pitchRange : 1.0)));

    if (isCancelled()) {
      const err = new Error('TTS_CANCELLED');
      err.code = 'TTS_CANCELLED';
      throw err;
    }

    const ts0 = performance.now();
    const out = await ttsSession.run({
      tokens: new ort.Tensor('int64', BigInt64Array.from(tokenIds, (x) => BigInt(x)), [1, tokenIds.length]),
      stress: new ort.Tensor('int64', BigInt64Array.from(stressIds, (x) => BigInt(x)), [1, stressIds.length]),
      voice: new ort.Tensor('int64', BigInt64Array.from([BigInt(voiceId)]), [1]),
      speed: new ort.Tensor('float32', new Float32Array([speed]), [1]),
      pitch_shift: new ort.Tensor('float32', new Float32Array([pitchShift]), [1]),
      pitch_range: new ort.Tensor('float32', new Float32Array([pitchRange]), [1]),
    });

    const audioTensor = out[ttsSession.outputNames[0]];
    const durTensor = out[ttsSession.outputNames[1]];
    const rawSamples = new Float32Array(audioTensor.data);
    if (typeof audioTensor.dispose === 'function') audioTensor.dispose();
    if (durTensor && typeof durTensor.dispose === 'function') durTensor.dispose();

    const normSamples = normalizeAudioPeak(rawSamples, 0.88);
    const synthMs = Math.round(performance.now() - ts0);
    const totalMs = Math.round(performance.now() - tStart);
    const durationSec = normSamples.length / SAMPLE_RATE;
    const rtf = durationSec > 0 ? (synthMs / 1000) / durationSec : 0;

    return {
      audio: normSamples,
      sampleRate: SAMPLE_RATE,
      durationSec,
      diacritizedText: diacritizedPhrases.join(' '),
      usedCatt,
      cattUnavailable,
      preservedOriginal: prep.protection.preserveOriginal,
      reliabilityNote: usedCatt
        ? 'auto_catt'
        : (cattUnavailable ? 'catt_unavailable_fallback' : prep.protection.reliabilityNote),
      appliedLexicon: prep.appliedLexicon,
      symbolsCount: tokenIds.length,
      truncated: ph.ids.length > MAX_MODEL_TOKENS,
      voiceId,
      speed,
      diacritizeMs,
      synthMs,
      totalMs,
      rtf: Number(rtf.toFixed(4)),
      empty: false,
    };
    } finally {
      activeRuns = Math.max(0, activeRuns - 1);
      markUsed();
      if (activeRuns === 0 && ttsSession) {
        scheduleIdleUnload(o.idleUnloadMs || DEFAULT_IDLE_UNLOAD_MS);
      }
    }
  }

  async function releaseTtsOnly() {
    clearIdleTimer();
    if (disposePromise) return disposePromise;
    const s = ttsSession;
    ttsSession = null;
    loadPromise = null;
    loadMs = 0;
    disposePromise = (async () => {
      try { if (s && typeof s.release === 'function') await s.release(); } catch (_e) {}
    })();
    try {
      await disposePromise;
    } finally {
      disposePromise = null;
    }
  }

  async function dispose() {
    await releaseTtsOnly();
    if (globalThis.MaktabatunaTTSCatt && typeof globalThis.MaktabatunaTTSCatt.dispose === 'function') {
      await globalThis.MaktabatunaTTSCatt.dispose();
    }
  }

  async function disposeIfIdle(opts) {
    const o = opts || {};
    const catt = globalThis.MaktabatunaTTSCatt;
    let cattResult = { disposed: false, reason: 'unavailable' };
    if (catt && typeof catt.disposeIfIdle === 'function') {
      cattResult = await catt.disposeIfIdle({
        minIdleMs: o.cattMinIdleMs != null ? o.cattMinIdleMs : o.minIdleMs,
        clearCache: o.clearCache,
      });
    }
    if (o.cattOnly) {
      return { ttsDisposed: false, reason: 'catt_only', catt: cattResult };
    }
    if (activeRuns > 0 || loadPromise || disposePromise) {
      return { ttsDisposed: false, reason: 'busy', catt: cattResult };
    }
    if (!ttsSession) {
      return { ttsDisposed: false, reason: 'not_loaded', catt: cattResult };
    }
    const minIdleMs = Math.max(0, Number(o.minIdleMs) || 0);
    const idleFor = lastUsedAt > 0 ? (Date.now() - lastUsedAt) : Infinity;
    if (minIdleMs > 0 && idleFor < minIdleMs) {
      scheduleIdleUnload(minIdleMs - idleFor);
      return { ttsDisposed: false, reason: 'recently_used', idleForMs: idleFor, catt: cattResult };
    }
    await releaseTtsOnly();
    return { ttsDisposed: true, reason: 'unloaded', idleForMs: idleFor, catt: cattResult };
  }

  function getVoices() {
    return (manifest && Array.isArray(manifest.voices) && manifest.voices.length)
      ? manifest.voices
      : FALLBACK_VOICES;
  }

  function getStatus() {
    const cattStats = globalThis.MaktabatunaTTSCatt?.getStats?.() || { loaded: false, busy: false, available: null, loadMs: 0, cacheSize: 0 };
    return {
      engineId: 'tiny-voca-arabic-v2.1',
      loaded: !!ttsSession,
      busy: isBusy(),
      activeRuns,
      lastUsedAt,
      loadMs,
      catt: cattStats,
      cattAvailable: cattStats.available,
      sampleRate: SAMPLE_RATE,
      voices: getVoices(),
      totalBytes: manifest ? manifest.totalBytes : 129074553,
      lastError: lastError ? String(lastError.message || lastError) : null,
    };
  }

  return {
    BASE_URL,
    SAMPLE_RATE,
    MAX_MODEL_TOKENS,
    DEFAULT_IDLE_UNLOAD_MS,
    loadManifest,
    ensureOrt,
    ensureLoaded,
    normalizeAudioPeak,
    verifyIntegrity,
    synthesize,
    isBusy,
    getLastUsedAt,
    disposeIfIdle,
    dispose,
    getVoices,
    getStatus,
  };
});
