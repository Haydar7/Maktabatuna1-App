/*!
 * Maktabatuna Local TTS — Web Audio Player, Prefetch Queue & Bounded LRU Cache
 * - Uses Web Audio API (AudioContext + GainNode + AudioBufferSourceNode).
 * - Bounded LRU cache (max 12 decoded chunks / ~24 MB PCM RAM) — never grows unbounded.
 * - Prefetches upcoming chunk(s) during playback for smooth transitions.
 * - Immediate cancellation of in-flight synthesis on stop/seek.
 * - Persists resume position into MaktabatunaTTSStore without re-reading prior chunks.
 * - Media Session API metadata/actions where browser supports it.
 *   NOTE: True Android locked-screen background playback requires a native Foreground Service.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MaktabatunaTTSPlayer = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_CACHE_ITEMS = 12;
  const MAX_CACHE_BYTES = 24 * 1024 * 1024; // ~24 MB float32 PCM (~4+ minutes @ 24 kHz)

  let audioCtx = null;
  let gainNode = null;
  let activeSource = null;

  const cache = new Map(); // cacheKey -> { audio: Float32Array, sampleRate, bytes, meta }
  let cacheBytes = 0;

  let state = {
    status: 'idle',        // 'idle' | 'loading' | 'synthesizing' | 'playing' | 'paused' | 'error'
    bookKey: '',
    bookTitle: '',
    pageNum: 1,
    scope: 'page',         // 'page' | 'chapter' | 'book'
    chunks: [],
    currentIndex: 0,
    totalPages: 0,
    pageNums: [],
    lastError: '',
    lastDiacritized: '',
    lastReliability: '',
    lastMetrics: null,
  };

  let runGen = 0;          // Incremented on stop/seek/load to cancel stale tasks immediately
  let prefetchTimer = null;
  let pauseGapTimer = null;
  let currentSettings = null;
  let currentLexicon = [];
  let currentLexiconSig = '0';
  let currentExclusions = [];
  let sessionOverrides = null;
  let settingsUnsub = null;
  let listeners = new Set();
  let pageLoader = null;   // async (pageNum) => rawPageText
  let pageNavigator = null; // async (pageNum) => void
  let isPausedFlag = false;

  function computeLexiconSignature(lex) {
    if (!Array.isArray(lex) || !lex.length) return '0';
    let h = 2166136261;
    for (let i = 0; i < lex.length; i++) {
      const e = lex[i];
      if (!e || e.enabled === false) continue;
      const s = String(e.term || '') + '=' + String(e.pronunciation || '') + ';';
      for (let k = 0; k < s.length; k++) {
        h ^= s.charCodeAt(k);
        h = Math.imul(h, 16777619);
      }
    }
    return (h >>> 0).toString(36);
  }

  function effectiveSettings() {
    const base = currentSettings || {};
    return sessionOverrides ? Object.assign({}, base, sessionOverrides) : base;
  }

  function ensureSettingsSubscription() {
    if (settingsUnsub) return;
    const Store = globalThis.MaktabatunaTTSStore;
    if (!Store || typeof Store.subscribeSettings !== 'function') return;
    settingsUnsub = Store.subscribeSettings((next, changedKeys) => {
      currentSettings = Object.assign({}, next);
      if (gainNode && audioCtx) {
        gainNode.gain.setValueAtTime(Number(currentSettings.volume ?? 1), audioCtx.currentTime);
      }
      if (changedKeys && changedKeys.includes('enabled') && currentSettings.enabled === false) {
        stop();
        return;
      }
      emit();
    });
  }

  function emit() {
    const snap = getSnapshot();
    listeners.forEach((fn) => {
      try { fn(snap); } catch (_e) {}
    });
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function getSnapshot() {
    const cur = state.chunks[state.currentIndex] || null;
    return {
      status: state.status,
      bookKey: state.bookKey,
      bookTitle: state.bookTitle,
      pageNum: cur ? cur.pageNum : state.pageNum,
      scope: state.scope,
      currentIndex: state.currentIndex,
      totalChunks: state.chunks.length,
      currentChunk: cur,
      lastError: state.lastError,
      lastDiacritized: state.lastDiacritized,
      lastReliability: state.lastReliability,
      lastMetrics: state.lastMetrics,
      cacheItems: cache.size,
      cacheMB: Number((cacheBytes / (1024 * 1024)).toFixed(2)),
    };
  }

  function ensureAudioContext() {
    if (!audioCtx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) throw new Error('واجهة Web Audio API غير مدعومة في هذا المتصفح');
      audioCtx = new AC();
      gainNode = audioCtx.createGain();
      gainNode.gain.value = currentSettings ? Number(currentSettings.volume ?? 1) : 1;
      gainNode.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function setVolume(v) {
    const vol = Math.max(0, Math.min(1.5, Number(v)));
    if (gainNode && audioCtx) {
      gainNode.gain.setValueAtTime(vol, audioCtx.currentTime);
    }
    if (currentSettings) currentSettings.volume = vol;
  }

  /* ---------- Bounded LRU Audio Cache ---------- */
  function cacheKeyFor(chunk, settings, lexSig) {
    const s = settings || {};
    return [
      state.bookKey,
      chunk.pageNum,
      chunk.id,
      s.voiceId,
      Number(s.speed || 1).toFixed(2),
      Number(s.pitchShift || 0).toFixed(2),
      Number(s.pitchRange || 1).toFixed(2),
      s.useCatt ? 1 : 0,
      s.expandAbbreviations ? 1 : 0,
      s.expandNumbers ? 1 : 0,
      s.stripFootnoteMarkers ? 1 : 0,
      lexSig != null ? lexSig : currentLexiconSig,
    ].join('|');
  }

  function cacheGet(key) {
    if (!cache.has(key)) return null;
    const item = cache.get(key);
    cache.delete(key);
    cache.set(key, item);
    return item;
  }

  function cachePut(key, entry) {
    if (cache.has(key)) {
      cacheBytes -= cache.get(key).bytes;
      cache.delete(key);
    }
    const bytes = entry.audio ? entry.audio.byteLength : 0;
    while ((cache.size >= MAX_CACHE_ITEMS || cacheBytes + bytes > MAX_CACHE_BYTES) && cache.size > 0) {
      const oldestKey = cache.keys().next().value;
      const oldest = cache.get(oldestKey);
      cacheBytes -= oldest ? oldest.bytes : 0;
      cache.delete(oldestKey);
    }
    cache.set(key, { audio: entry.audio, sampleRate: entry.sampleRate, bytes, meta: entry.meta });
    cacheBytes += bytes;
  }

  function clearAudioCache() {
    cache.clear();
    cacheBytes = 0;
    emit();
  }

  function stopSourceNode() {
    if (pauseGapTimer) { clearTimeout(pauseGapTimer); pauseGapTimer = null; }
    if (prefetchTimer) { clearTimeout(prefetchTimer); prefetchTimer = null; }
    if (activeSource) {
      try {
        activeSource.onended = null;
        activeSource.stop();
        activeSource.disconnect();
      } catch (_e) {}
      activeSource = null;
    }
  }

  function updateMediaSession() {
    const cur = state.chunks[state.currentIndex];
    const title = state.bookTitle || 'مكتبتنا — قارئ صوتي';
    const subtitle = cur ? ('صفحة ' + cur.pageNum + ' · مقطع ' + (state.currentIndex + 1) + '/' + state.chunks.length) : '';
    try {
      const ab = globalThis.MaktabatunaAndroidBridge;
      if (ab && ab.tts && typeof ab.tts.syncMediaState === 'function') {
        if (state.status === 'idle' || state.status === 'stopped' || state.status === 'error') {
          ab.tts.stopService?.();
        } else {
          ab.tts.syncMediaState({
            playing: state.status === 'playing' || state.status === 'loading' || state.status === 'synthesizing',
            paused: isPausedFlag,
            title,
            subtitle,
            index: state.currentIndex,
            total: state.chunks.length,
          });
        }
      }
    } catch (_e) {}
    if (typeof navigator === 'undefined' || !navigator.mediaSession) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist: subtitle,
        album: 'مكتبتنا (tiny-voca-arabic v2.1)',
      });
      navigator.mediaSession.setActionHandler('play', () => { if (isPausedFlag) resume(); else play(); });
      navigator.mediaSession.setActionHandler('pause', () => pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => prev());
      navigator.mediaSession.setActionHandler('nexttrack', () => next());
      navigator.mediaSession.setActionHandler('stop', () => stop());
    } catch (_e) {}
  }

  async function refreshConfigFromStore() {
    const Store = globalThis.MaktabatunaTTSStore;
    if (!Store) return;
    ensureSettingsSubscription();
    currentSettings = await Store.getSettings();
    currentLexicon = await Store.getLexicon();
    currentLexiconSig = computeLexiconSignature(currentLexicon);
    currentExclusions = state.bookKey ? await Store.getExclusions(state.bookKey) : [];
    if (gainNode && audioCtx) {
      gainNode.gain.setValueAtTime(Number(currentSettings.volume ?? 1), audioCtx.currentTime);
    }
  }

  async function synthesizeChunkCached(chunk, myGen) {
    const Engine = globalThis.MaktabatunaTTSEngine;
    if (!Engine) throw new Error('محرك MaktabatunaTTSEngine غير متاح');
    const eff = effectiveSettings();
    const key = cacheKeyFor(chunk, eff, currentLexiconSig);
    const hit = cacheGet(key);
    if (hit) return hit;

    const res = await Engine.synthesize(chunk.speakText || chunk.text, {
      voiceId: eff.voiceId,
      speed: eff.speed,
      pitchShift: eff.pitchShift,
      pitchRange: eff.pitchRange,
      useCatt: eff.useCatt,
      expandAbbreviations: eff.expandAbbreviations,
      expandNumbers: eff.expandNumbers,
      stripFootnoteMarkers: eff.stripFootnoteMarkers,
      lexicon: currentLexicon,
      isCancelled: () => myGen !== runGen,
      onProgress: (p) => {
        if (myGen === runGen) {
          state.status = 'loading';
          state.lastError = '';
          emit();
        }
      },
    });

    if (myGen !== runGen) {
      const err = new Error('TTS_CANCELLED');
      err.code = 'TTS_CANCELLED';
      throw err;
    }

    const entry = {
      audio: res.audio,
      sampleRate: res.sampleRate,
      meta: {
        diacritizedText: res.diacritizedText,
        reliabilityNote: res.reliabilityNote,
        preservedOriginal: res.preservedOriginal,
        durationSec: res.durationSec,
        diacritizeMs: res.diacritizeMs,
        synthMs: res.synthMs,
        rtf: res.rtf,
        empty: res.empty,
      },
    };
    cachePut(key, entry);
    return entry;
  }

  function schedulePrefetch(fromIdx, myGen) {
    const count = Math.max(0, Math.min(2, Number(currentSettings?.prefetchCount ?? 1) | 0));
    if (!count) return;
    if (prefetchTimer) clearTimeout(prefetchTimer);
    prefetchTimer = setTimeout(async () => {
      for (let off = 1; off <= count; off++) {
        if (myGen !== runGen || isPausedFlag) return;
        const target = state.chunks[fromIdx + off];
        if (!target) return;
        try {
          await synthesizeChunkCached(target, myGen);
        } catch (e) {
          if (e && e.code === 'TTS_CANCELLED') return;
        }
      }
    }, 60);
  }

  function persistCurrentPos() {
    const Store = globalThis.MaktabatunaTTSStore;
    const cur = state.chunks[state.currentIndex];
    if (!Store || !state.bookKey || !cur) return;
    Store.savePosition({
      bookKey: state.bookKey,
      pageNum: cur.pageNum,
      chunkIdx: state.currentIndex,
      chunkText: cur.text,
      totalChunks: state.chunks.length,
      scope: state.scope,
      voiceId: currentSettings ? currentSettings.voiceId : 1,
    });
  }

  async function playChunkAt(index, myGen) {
    if (myGen !== runGen) return;

    if (index < 0) index = 0;
    if (index >= state.chunks.length) {
      // Auto-advance to next page if enabled in page/book mode
      if (state.scope !== 'chapter' && currentSettings?.autoAdvancePage && pageLoader && state.pageNums.length) {
        const curPagePos = state.pageNums.indexOf(state.pageNum);
        if (curPagePos >= 0 && curPagePos + 1 < state.pageNums.length) {
          const nextPage = state.pageNums[curPagePos + 1];
          const loaded = await loadPageChunks(nextPage, { preserveScope: true, startIdx: 0 });
          if (loaded && state.chunks.length && myGen === runGen) {
            if (pageNavigator) pageNavigator(nextPage).catch(() => {});
            return playChunkAt(0, myGen);
          }
        }
      }
      state.status = 'idle';
      updateMediaSession();
      emit();
      return;
    }

    state.currentIndex = index;
    const chunk = state.chunks[index];
    if (chunk.pageNum !== state.pageNum) {
      state.pageNum = chunk.pageNum;
      if (pageNavigator) pageNavigator(chunk.pageNum).catch(() => {});
    }
    state.status = 'synthesizing';
    state.lastError = '';
    persistCurrentPos();
    updateMediaSession();
    emit();

    let synthesized;
    try {
      synthesized = await synthesizeChunkCached(chunk, myGen);
    } catch (e) {
      if (e && e.code === 'TTS_CANCELLED') return;
      if (myGen !== runGen) return;
      state.status = 'error';
      state.lastError = String(e && e.message ? e.message : e);
      updateMediaSession();
      emit();
      return;
    }

    if (myGen !== runGen || isPausedFlag) return;

    state.lastDiacritized = synthesized.meta.diacritizedText || '';
    state.lastReliability = synthesized.meta.reliabilityNote || '';
    state.lastMetrics = synthesized.meta;

    if (synthesized.meta.empty || !synthesized.audio || !synthesized.audio.length) {
      // Skip silent/symbol-only chunk immediately
      return playChunkAt(index + 1, myGen);
    }

    const ctx = ensureAudioContext();
    const buf = ctx.createBuffer(1, synthesized.audio.length, synthesized.sampleRate || 24000);
    buf.getChannelData(0).set(synthesized.audio);

    stopSourceNode();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(gainNode);
    activeSource = src;

    state.status = 'playing';
    emit();
    schedulePrefetch(index, myGen);

    src.onended = () => {
      if (myGen !== runGen || isPausedFlag) return;
      activeSource = null;
      const gap = chunk.pauseAfterMs || 180;
      pauseGapTimer = setTimeout(() => {
        if (myGen === runGen && !isPausedFlag) {
          playChunkAt(index + 1, myGen);
        }
      }, gap);
    };

    try {
      src.start(0);
    } catch (e) {
      state.status = 'error';
      state.lastError = String(e.message || e);
      updateMediaSession();
      emit();
    }
  }

  function buildChunkOpts(pageInput, fallbackBookKey, extra) {
    const obj = (pageInput && typeof pageInput === 'object') ? pageInput : null;
    const o = extra || {};
    return {
      bookKey: fallbackBookKey || '',
      footnoteOverride: obj ? obj.footnoteOverride : o.footnoteOverride,
      preAnalyzed: obj ? obj.preAnalyzed : o.preAnalyzed,
      bodyText: obj ? obj.bodyText : o.bodyText,
      footnotes: obj ? obj.footnotes : o.footnotes,
      footnotesOnly: Boolean(obj && obj.footnotesOnly != null ? obj.footnotesOnly : o.footnotesOnly),
      skipFootnoteAnalysis: Boolean(obj && obj.skipFootnoteAnalysis != null ? obj.skipFootnoteAnalysis : o.skipFootnoteAnalysis),
      defaultKind: (obj && obj.defaultKind) || o.defaultKind,
    };
  }

  async function loadPageChunks(pageNum, opts) {
    const o = opts || {};
    const Chunker = globalThis.MaktabatunaTTSChunker;
    if (!Chunker || !pageLoader) return false;
    await refreshConfigFromStore();
    const eff = effectiveSettings();
    const raw = await pageLoader(pageNum);
    const rawText = (raw && typeof raw === 'object') ? String(raw.text || '') : String(raw || '');
    const allChunks = Chunker.chunkPage(rawText, pageNum, buildChunkOpts(raw, state.bookKey, o));
    const filtered = Chunker.filterChunks(allChunks, {
      skipHeadings: !!eff.skipHeadings,
      skipFootnotes: !!eff.skipFootnotes,
      exclusions: currentExclusions,
    });
    state.pageNum = pageNum;
    state.chunks = filtered;
    state.currentIndex = Math.max(0, Math.min(o.startIdx || 0, Math.max(0, filtered.length - 1)));
    emit();
    return filtered.length > 0;
  }

  async function loadSession(config) {
    runGen++;
    isPausedFlag = false;
    stopSourceNode();

    sessionOverrides = config.overrides && typeof config.overrides === 'object'
      ? Object.assign({}, config.overrides)
      : null;
    pageLoader = config.pageLoader || pageLoader;
    pageNavigator = config.pageNavigator || pageNavigator;
    state.bookKey = String(config.bookKey || '');
    state.bookTitle = String(config.bookTitle || '');
    state.pageNum = Number(config.pageNum || 1);
    state.scope = String(config.scope || 'page');
    state.pageNums = Array.isArray(config.pageNums) ? config.pageNums.slice() : [state.pageNum];
    state.totalPages = state.pageNums.length;
    state.lastError = '';

    await refreshConfigFromStore();
    const eff = effectiveSettings();
    const Chunker = globalThis.MaktabatunaTTSChunker;
    let combined = [];

    if (Array.isArray(config.pagesText) && config.pagesText.length) {
      for (let i = 0; i < config.pagesText.length; i++) {
        const p = config.pagesText[i];
        const chs = Chunker.chunkPage(p.text || '', p.pageNum, buildChunkOpts(p, state.bookKey, config));
        const flt = Chunker.filterChunks(chs, {
          skipHeadings: !!eff.skipHeadings,
          skipFootnotes: !!eff.skipFootnotes,
          exclusions: currentExclusions,
        });
        for (let k = 0; k < flt.length; k++) combined.push(flt[k]);
      }
    } else if (config.rawText != null) {
      const chs = Chunker.chunkPage(config.rawText, state.pageNum, buildChunkOpts(null, state.bookKey, config));
      combined = Chunker.filterChunks(chs, {
        skipHeadings: !!eff.skipHeadings,
        skipFootnotes: !!eff.skipFootnotes,
        exclusions: currentExclusions,
      });
    } else if (pageLoader) {
      const raw = await pageLoader(state.pageNum);
      const rawText = (raw && typeof raw === 'object') ? String(raw.text || '') : String(raw || '');
      const chs = Chunker.chunkPage(rawText, state.pageNum, buildChunkOpts(raw, state.bookKey, config));
      combined = Chunker.filterChunks(chs, {
        skipHeadings: !!eff.skipHeadings,
        skipFootnotes: !!eff.skipFootnotes,
        exclusions: currentExclusions,
      });
    }

    state.chunks = combined;
    state.currentIndex = Math.max(0, Math.min(config.startIdx || 0, Math.max(0, combined.length - 1)));
    state.status = 'idle';
    emit();
    return combined.length;
  }

  async function play(startIndex) {
    if (!state.chunks.length) return;
    await refreshConfigFromStore();
    if (currentSettings && currentSettings.enabled === false) return;
    ensureAudioContext();
    isPausedFlag = false;
    const myGen = ++runGen;
    stopSourceNode();
    const idx = typeof startIndex === 'number' ? startIndex : state.currentIndex;
    await playChunkAt(idx, myGen);
  }

  function pause() {
    if (state.status !== 'playing' && state.status !== 'synthesizing' && state.status !== 'loading') return;
    isPausedFlag = true;
    runGen++;
    stopSourceNode();
    state.status = 'paused';
    persistCurrentPos();
    updateMediaSession();
    emit();
  }

  async function resume() {
    if (!state.chunks.length) return;
    isPausedFlag = false;
    ensureAudioContext();
    const myGen = ++runGen;
    await playChunkAt(state.currentIndex, myGen);
  }

  function stop() {
    isPausedFlag = false;
    runGen++;
    stopSourceNode();
    persistCurrentPos();
    state.status = 'idle';
    updateMediaSession();
    emit();
  }

  async function next() {
    if (!state.chunks.length) return;
    const target = Math.min(state.chunks.length - 1, state.currentIndex + 1);
    if (target === state.currentIndex && state.currentIndex === state.chunks.length - 1) return;
    isPausedFlag = false;
    const myGen = ++runGen;
    stopSourceNode();
    await playChunkAt(target, myGen);
  }

  async function prev() {
    if (!state.chunks.length) return;
    const target = Math.max(0, state.currentIndex - 1);
    isPausedFlag = false;
    const myGen = ++runGen;
    stopSourceNode();
    await playChunkAt(target, myGen);
  }

  function isActive() {
    return state.status === 'playing' || state.status === 'loading' || state.status === 'synthesizing' || !!activeSource;
  }

  async function trimMemory(opts) {
    const o = opts || {};
    const aggressive = Boolean(o.aggressive);
    const active = isActive();
    const Engine = globalThis.MaktabatunaTTSEngine;
    let evictedChunks = 0;

    if (active) {
      const cur = state.chunks[state.currentIndex];
      const keepKey = cur ? cacheKeyFor(cur, effectiveSettings(), currentLexiconSig) : '';
      for (const [k, v] of Array.from(cache.entries())) {
        if (k === keepKey) continue;
        cacheBytes -= v ? v.bytes : 0;
        cache.delete(k);
        evictedChunks++;
      }
      if (cacheBytes < 0) cacheBytes = 0;
      let engineRes = { ttsDisposed: false, reason: 'active_player', catt: { disposed: false, reason: 'skipped' } };
      if (aggressive && Engine && typeof Engine.disposeIfIdle === 'function') {
        engineRes = await Engine.disposeIfIdle({ cattOnly: true, minIdleMs: 0, clearCache: true });
      }
      emit();
      return { active: true, evictedChunks, ttsDisposed: false, cattDisposed: Boolean(engineRes?.catt?.disposed), engine: engineRes };
    }

    evictedChunks = cache.size;
    clearAudioCache();

    let engineRes = { ttsDisposed: false, reason: 'unavailable', catt: { disposed: false, reason: 'unavailable' } };
    if (Engine && typeof Engine.disposeIfIdle === 'function') {
      const keepTtsWarm = state.status === 'paused' && !aggressive;
      engineRes = await Engine.disposeIfIdle({
        cattOnly: keepTtsWarm,
        minIdleMs: 0,
        clearCache: true,
      });
    }

    if (aggressive && state.status !== 'paused' && audioCtx && typeof audioCtx.close === 'function') {
      try { await audioCtx.close(); } catch (_e) {}
      audioCtx = null;
      gainNode = null;
    }

    emit();
    return {
      active: false,
      evictedChunks,
      ttsDisposed: Boolean(engineRes?.ttsDisposed),
      cattDisposed: Boolean(engineRes?.catt?.disposed),
      engine: engineRes,
    };
  }

  async function releaseAll() {
    stop();
    clearAudioCache();
    if (audioCtx && typeof audioCtx.close === 'function') {
      try { await audioCtx.close(); } catch (_e) {}
    }
    audioCtx = null;
    gainNode = null;
    if (globalThis.MaktabatunaTTSEngine?.dispose) {
      await globalThis.MaktabatunaTTSEngine.dispose();
    }
    emit();
  }

  return {
    subscribe,
    getSnapshot,
    loadSession,
    play,
    pause,
    resume,
    stop,
    next,
    prev,
    isActive,
    setVolume,
    cacheKeyFor,
    computeLexiconSignature,
    clearAudioCache,
    trimMemory,
    refreshConfigFromStore,
    releaseAll,
  };
});
