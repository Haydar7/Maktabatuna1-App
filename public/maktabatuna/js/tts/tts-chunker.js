/*!
 * Maktabatuna Local TTS — Smart Long-Text Chunker
 * Splits Arabic books, chapters, pages, and footnotes into safe model-bounded chunks
 * preserving exact word ordering, sentence/paragraph boundaries, and zero drops/duplicates.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./tts-arabic-text.js'));
  } else {
    root.MaktabatunaTTSChunker = factory(root.MaktabatunaTTSArabic);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Ar) {
  'use strict';

  const DEFAULT_MAX_CHARS = 180;      // Keeps CATT ED autoregressive decoder fast & under token limit
  const DEFAULT_HARD_MAX_CHARS = 240; // Safety ceiling
  const SENTENCE_END_RE = /(?<=[.!?؟…])\s+(?=\S)/g;
  const CLAUSE_END_RE = /(?<=[،,;؛:])\s+/g;

  function hasPronounceableArabic(text) {
    return /[\u0621-\u063A\u0641-\u064A\u0671\u0660-\u0669\u06F0-\u06F90-9A-Za-z]/.test(String(text || ''));
  }

  function isLikelyHeading(line) {
    const t = String(line || '').trim();
    if (!t || t.length > 90) return false;
    if (/[.؟!؛،]$/.test(t)) return false;
    if (/^(?:الفصل|الباب|المبحث|المطلب|المسألة|الكتاب|الجزء|المجلد|المقدمة|التمهيد|الخاتمة|تتمة|فصل|باب|تنبيه|فائدة|قاعدة|مسألة)\b/.test(t)) return true;
    // Short standalone line without verb punctuation
    const words = t.split(/\s+/).filter(Boolean);
    return words.length >= 1 && words.length <= 6 && !/[,،؛]/.test(t) && !/^\([٠-٩0-9]+\)/.test(t);
  }

  function splitByWords(text, maxChars) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    const out = [];
    let cur = '';
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const next = cur ? (cur + ' ' + w) : w;
      if (cur && next.length > maxChars) {
        out.push(cur);
        cur = w;
      } else {
        cur = next;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  function splitOversizedSentence(sentence, maxChars) {
    const s = String(sentence || '').trim();
    if (s.length <= maxChars) return [s];

    const clauses = s.split(CLAUSE_END_RE).map((x) => x.trim()).filter(Boolean);
    if (clauses.length <= 1) return splitByWords(s, maxChars);

    const out = [];
    let cur = '';
    for (let i = 0; i < clauses.length; i++) {
      const cl = clauses[i];
      if (cl.length > maxChars) {
        if (cur) { out.push(cur); cur = ''; }
        const sub = splitByWords(cl, maxChars);
        for (let k = 0; k < sub.length; k++) out.push(sub[k]);
        continue;
      }
      const next = cur ? (cur + ' ' + cl) : cl;
      if (cur && next.length > maxChars) {
        out.push(cur);
        cur = cl;
      } else {
        cur = next;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  function ensureEndingPunct(text) {
    const t = String(text || '').trim();
    if (!t) return '';
    return /[.!?؟…:؛،]$/.test(t) ? t : (t + '.');
  }

  /**
   * Splits a single page's text (separating body & footnotes via MaktabatunaFootnoteEngine when available).
   * Returns ordered chunks:
   *   { id, index, pageNum, kind: 'heading'|'body'|'footnote', text, speakText, startOffset, endOffset, fnLabel?, protection }
   */
  function chunkPage(rawText, pageNum, opts) {
    const o = opts || {};
    const maxChars = Math.max(40, Math.min(o.maxChars || DEFAULT_MAX_CHARS, DEFAULT_HARD_MAX_CHARS));
    const text = String(rawText || '');
    if (!text.trim()) return [];

    // Resolve footnotes once: skip analysis if already isolated, reuse preAnalyzed, honor manual overrides first
    let bodyPart = text;
    let fnItems = [];
    const fnEngine = o.footnoteEngine || (typeof globalThis !== 'undefined' && globalThis.MaktabatunaFootnoteEngine);
    const fnStore = o.footnoteStore || (typeof globalThis !== 'undefined' && globalThis.MaktabatunaFootnoteStore);
    const defaultKind = o.defaultKind === 'footnote' || o.defaultKind === 'heading' ? o.defaultKind : 'body';
    const footnotesOnly = Boolean(o.footnotesOnly);

    if (o.skipFootnoteAnalysis) {
      if (footnotesOnly) {
        bodyPart = '';
        fnItems = Array.isArray(o.footnotes) && o.footnotes.length
          ? o.footnotes
          : text.split(/\r?\n/).map((line) => ({ rawText: line })).filter((it) => it.rawText.trim());
      } else {
        bodyPart = text;
        fnItems = Array.isArray(o.footnotes) ? o.footnotes : [];
      }
    } else if (o.preAnalyzed && typeof o.preAnalyzed === 'object') {
      const pre = o.preAnalyzed;
      if (pre.hasFootnotes) {
        bodyPart = footnotesOnly
          ? ''
          : (o.bodyText != null ? String(o.bodyText) : String(pre.bodyText ?? text));
        fnItems = (pre.items || []).filter((it) => it && !it.isMarginal && String(it.rawText || it.text || '').trim());
      } else {
        bodyPart = footnotesOnly ? '' : (o.bodyText != null ? String(o.bodyText) : String(pre.bodyText ?? text));
        fnItems = [];
      }
    } else {
      const manualOv = o.footnoteOverride || (o.bookKey && fnStore && typeof fnStore.getOverride === 'function'
        ? fnStore.getOverride(o.bookKey, pageNum)
        : null);
      if (manualOv && fnEngine && typeof fnEngine.applyManualOverride === 'function') {
        const mr = fnEngine.applyManualOverride(text, manualOv);
        if (mr && mr.hasFootnotes) {
          bodyPart = footnotesOnly ? '' : (mr.bodyText || '');
          fnItems = (mr.items || []).filter((it) => it && String(it.rawText || '').trim());
        } else {
          bodyPart = footnotesOnly ? '' : text;
          fnItems = [];
        }
      } else if (Array.isArray(o.footnotes) && o.footnotes.length) {
        bodyPart = footnotesOnly ? '' : text;
        fnItems = o.footnotes.filter((it) => it && String(typeof it === 'string' ? it : (it.rawText || it.text || '')).trim());
      } else if (fnEngine && typeof fnEngine.analyzePageText === 'function') {
        const analyzed = fnEngine.analyzePageText(text);
        if (analyzed && analyzed.hasFootnotes && analyzed.confidence !== 'low') {
          bodyPart = footnotesOnly ? '' : (analyzed.bodyText || '');
          fnItems = (analyzed.items || []).filter((it) => it && String(it.rawText || '').trim());
        } else if (footnotesOnly) {
          bodyPart = '';
          fnItems = [];
        }
      } else if (footnotesOnly) {
        bodyPart = '';
      }
    }

    const chunks = [];
    let idx = 0;

    function pushSegment(segText, kind, meta) {
      const trimmed = String(segText || '').trim();
      if (!trimmed || !hasPronounceableArabic(trimmed)) return;
      const pieces = splitOversizedSentence(trimmed, maxChars);
      for (let i = 0; i < pieces.length; i++) {
        const piece = pieces[i].trim();
        if (!piece || !hasPronounceableArabic(piece)) continue;
        const pos = meta && typeof meta.searchBase === 'number'
          ? text.indexOf(piece.slice(0, 24), Math.max(0, meta.searchBase))
          : text.indexOf(piece.slice(0, 24));
        const protection = Ar && Ar.analyzeProtection
          ? Ar.analyzeProtection(piece)
          : { preserveOriginal: false, isQuranic: false, reliabilityNote: 'auto_catt' };
        chunks.push({
          id: `p${pageNum}-c${idx}`,
          index: idx,
          pageNum: pageNum,
          kind: kind,
          text: piece,
          speakText: ensureEndingPunct(piece),
          startOffset: pos >= 0 ? pos : -1,
          endOffset: pos >= 0 ? pos + piece.length : -1,
          fnLabel: (meta && meta.fnLabel) || '',
          fnType: (meta && meta.fnType) || '',
          pauseAfterMs: kind === 'heading' ? 380 : (kind === 'footnote' ? 240 : 180),
          protection: protection,
        });
        idx++;
      }
    }

    // Body paragraphs (skipped completely when footnotesOnly / bodyPart is empty)
    const lines = bodyPart ? bodyPart.split(/\r?\n/) : [];
    let paraBuf = [];
    let searchCursor = 0;

    function flushPara() {
      if (!paraBuf.length) return;
      const para = paraBuf.join(' ').replace(/\s+/g, ' ').trim();
      paraBuf = [];
      if (!para) return;

      // Split into sentences preserving order
      const sents = para.split(SENTENCE_END_RE).map((s) => s.trim()).filter(Boolean);
      let acc = '';
      for (let i = 0; i < sents.length; i++) {
        const sent = sents[i];
        // If sentence alone exceeds maxChars, flush accumulator and split sentence
        if (sent.length > maxChars) {
          if (acc) {
            pushSegment(acc, defaultKind, { searchBase: searchCursor });
            searchCursor = Math.max(searchCursor, chunks[chunks.length - 1]?.endOffset || searchCursor);
            acc = '';
          }
          pushSegment(sent, defaultKind, { searchBase: searchCursor });
          searchCursor = Math.max(searchCursor, chunks[chunks.length - 1]?.endOffset || searchCursor);
          continue;
        }
        // Keep short sentences grouped cleanly up to maxChars for natural prosody & fewer CATT calls
        const combined = acc ? (acc + ' ' + sent) : sent;
        if (acc && combined.length > maxChars) {
          pushSegment(acc, defaultKind, { searchBase: searchCursor });
          searchCursor = Math.max(searchCursor, chunks[chunks.length - 1]?.endOffset || searchCursor);
          acc = sent;
        } else {
          acc = combined;
        }
      }
      if (acc) {
        pushSegment(acc, defaultKind, { searchBase: searchCursor });
        searchCursor = Math.max(searchCursor, chunks[chunks.length - 1]?.endOffset || searchCursor);
      }
    }

    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i].trim();
      if (!ln) {
        flushPara();
        continue;
      }
      // Skip ornamental/separator lines with no pronounceable Arabic
      if (!hasPronounceableArabic(ln)) {
        flushPara();
        continue;
      }
      // Keep headings distinct so user can skip them optionally (only for body mode)
      if (defaultKind === 'body' && paraBuf.length === 0 && isLikelyHeading(ln)) {
        pushSegment(ln, 'heading', { searchBase: searchCursor });
        searchCursor = Math.max(searchCursor, chunks[chunks.length - 1]?.endOffset || searchCursor);
        continue;
      }
      // If a Quranic verse line starts with ﴿ and ends with ﴾, keep it as its own unit
      if (/^﴿.+﴾$/.test(ln)) {
        flushPara();
        pushSegment(ln, defaultKind, { searchBase: searchCursor });
        searchCursor = Math.max(searchCursor, chunks[chunks.length - 1]?.endOffset || searchCursor);
        continue;
      }
      paraBuf.push(ln);
    }
    flushPara();

    // Footnotes (kept separately after body, skippable or readable on demand)
    if (fnItems.length) {
      for (let i = 0; i < fnItems.length; i++) {
        const it = fnItems[i];
        const rawFn = typeof it === 'string' ? it : String((it && (it.rawText || it.text)) || '');
        const cleanFn = rawFn
          .replace(/^\s*(?:\([٠-٩۰-۹0-9*†‡]+\)|\[[٠-٩۰-۹0-9*†‡]+\]|﴿[٠-٩۰-۹0-9]+﴾|[٠-٩۰-۹0-9]+[.)\-–—:])\s*/, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!cleanFn || !hasPronounceableArabic(cleanFn)) continue;
        pushSegment(cleanFn, 'footnote', {
          fnLabel: (typeof it === 'object' && it && it.label) || String(i + 1),
          fnType: (typeof it === 'object' && it && it.type) || '',
        });
      }
    }

    return chunks;
  }

  /**
   * Filters chunks according to user preferences (skip headings, skip footnotes, exclusions).
   */
  function filterChunks(chunks, opts) {
    const o = opts || {};
    const exclusions = Array.isArray(o.exclusions) ? o.exclusions : [];
    return (chunks || []).filter((ch) => {
      if (o.skipHeadings && ch.kind === 'heading') return false;
      if (o.skipFootnotes && ch.kind === 'footnote') return false;
      if (exclusions.length) {
        for (let i = 0; i < exclusions.length; i++) {
          const ex = exclusions[i];
          if (ex && ex.text && ch.text.includes(ex.text)) return false;
        }
      }
      return true;
    });
  }

  /**
   * Integrity check: verifies that joining all body chunks preserves all source body words
   * without drops or duplicates.
   */
  function verifyCoverage(sourceBodyText, bodyChunks) {
    const tokenize = (s) => String(s || '')
      .replace(/[^\u0621-\u063A\u0641-\u064A\u0671\u0660-\u0669\u06F0-\u06F90-9a-zA-Z]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const srcTokens = tokenize(sourceBodyText);
    const outTokens = tokenize((bodyChunks || []).map((c) => c.text).join(' '));
    const ok = srcTokens.length === outTokens.length && srcTokens.every((t, i) => t === outTokens[i]);
    return {
      ok,
      sourceWords: srcTokens.length,
      chunkWords: outTokens.length,
      diff: outTokens.length - srcTokens.length,
    };
  }

  return {
    DEFAULT_MAX_CHARS,
    DEFAULT_HARD_MAX_CHARS,
    hasPronounceableArabic,
    isLikelyHeading,
    splitOversizedSentence,
    chunkPage,
    filterChunks,
    verifyCoverage,
  };
});
