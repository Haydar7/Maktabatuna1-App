/* =====================================================================
   محرك الرسم والتعليق والتوضيح على صفحات الكتب — «مكتبتنا»
   - طبقة Canvas2D بدقة DPR مع مكدس أوامر متجهي (Undo / Redo)
   - يدعم: القلم، التظليل، الممحاة، الخط، السهم، المستطيل، المربع، الدائرة،
           دبابيس الملاحظات، مربعات النص الحر، والتنسيقات النصية المحفوظة
           (تسطير / مموج / شطب) حتى عبر أكثر من فقرة
   - حفظ مستقل في localStorage تحت مفتاح: maktabatuna-annotations-v1
   - لا يعدّل مخطط قاعدة البيانات IndexedDB (abl-local-library v2) إطلاقاً
   ===================================================================== */
(function () {
  'use strict';

  const STORE_KEY = 'maktabatuna-annotations-v1';

  /* ---------- نواة منطقية خالصة قابلة للاختبار عبر node:test ---------- */
  function cloneSafe(x) {
    return JSON.parse(JSON.stringify(x));
  }

  function normalizeState(nextState) {
    return {
      strokes: Array.isArray(nextState?.strokes) ? cloneSafe(nextState.strokes) : [],
      pins: Array.isArray(nextState?.pins) ? cloneSafe(nextState.pins) : [],
      texts: Array.isArray(nextState?.texts) ? cloneSafe(nextState.texts) : [],
      textMarks: Array.isArray(nextState?.textMarks) ? cloneSafe(nextState.textMarks) : [],
    };
  }

  function createHistoryStack(initialStrokes, initialPins, initialTexts, initialTextMarks) {
    let past = [];
    let future = [];
    let state = normalizeState({
      strokes: initialStrokes,
      pins: initialPins,
      texts: initialTexts,
      textMarks: initialTextMarks,
    });

    function commitSnapshot() {
      past.push(cloneSafe(state));
      if (past.length > 60) past.shift();
      future = [];
    }

    return {
      getState() { return cloneSafe(state); },
      pushSnapshot() {
        commitSnapshot();
      },
      pushStroke(stroke) {
        commitSnapshot();
        state.strokes.push(cloneSafe(stroke));
        return this.getState();
      },
      removeStrokeAt(idx) {
        if (idx < 0 || idx >= state.strokes.length) return this.getState();
        commitSnapshot();
        state.strokes.splice(idx, 1);
        return this.getState();
      },
      pushPin(pin) {
        commitSnapshot();
        state.pins.push(cloneSafe(pin));
        return this.getState();
      },
      updatePinById(id, patch) {
        const item = state.pins.find((p) => p.id === id);
        if (!item) return this.getState();
        commitSnapshot();
        if (patch && typeof patch.text === 'string') item.text = patch.text;
        if (patch && typeof patch.color === 'string') item.color = patch.color;
        if (patch && Number.isFinite(patch.x)) item.x = patch.x;
        if (patch && Number.isFinite(patch.y)) item.y = patch.y;
        return this.getState();
      },
      movePinById(id, x, y, recordHistory) {
        const item = state.pins.find((p) => p.id === id);
        if (!item) return this.getState();
        if (recordHistory) commitSnapshot();
        item.x = Math.max(0.02, Math.min(0.98, Number(x)));
        item.y = Math.max(0.02, Math.min(0.98, Number(y)));
        return this.getState();
      },
      removePinById(id) {
        const idx = state.pins.findIndex((p) => p.id === id);
        if (idx < 0) return this.getState();
        commitSnapshot();
        state.pins.splice(idx, 1);
        return this.getState();
      },
      pushText(box) {
        commitSnapshot();
        state.texts.push(cloneSafe(box));
        return this.getState();
      },
      updateTextById(id, patch) {
        const item = state.texts.find((t) => t.id === id);
        if (!item) return this.getState();
        commitSnapshot();
        if (patch && typeof patch.text === 'string') item.text = patch.text;
        if (patch && typeof patch.color === 'string') item.color = patch.color;
        if (patch && Number.isFinite(Number(patch.size))) item.size = Math.max(12, Math.min(40, Number(patch.size)));
        if (patch && Number.isFinite(patch.x)) item.x = patch.x;
        if (patch && Number.isFinite(patch.y)) item.y = patch.y;
        return this.getState();
      },
      moveTextById(id, x, y, recordHistory) {
        const item = state.texts.find((t) => t.id === id);
        if (!item) return this.getState();
        if (recordHistory) commitSnapshot();
        item.x = Math.max(0.03, Math.min(0.97, Number(x)));
        item.y = Math.max(0.02, Math.min(0.98, Number(y)));
        return this.getState();
      },
      removeTextById(id) {
        const idx = state.texts.findIndex((t) => t.id === id);
        if (idx < 0) return this.getState();
        commitSnapshot();
        state.texts.splice(idx, 1);
        return this.getState();
      },
      pushTextMark(mark) {
        commitSnapshot();
        state.textMarks.push(cloneSafe(mark));
        return this.getState();
      },
      removeTextMarkById(id) {
        const idx = state.textMarks.findIndex((m) => m.id === id);
        if (idx < 0) return this.getState();
        commitSnapshot();
        state.textMarks.splice(idx, 1);
        return this.getState();
      },
      clearAll() {
        if (!state.strokes.length && !state.pins.length && !state.texts.length && !state.textMarks.length) {
          return this.getState();
        }
        commitSnapshot();
        state = { strokes: [], pins: [], texts: [], textMarks: [] };
        return this.getState();
      },
      undo() {
        if (!past.length) return null;
        future.push(cloneSafe(state));
        state = past.pop();
        return this.getState();
      },
      redo() {
        if (!future.length) return null;
        past.push(cloneSafe(state));
        state = future.pop();
        return this.getState();
      },
      canUndo() { return past.length > 0; },
      canRedo() { return future.length > 0; },
      replace(nextState) {
        past = [];
        future = [];
        state = normalizeState(nextState);
      },
    };
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function hitTestStroke(stroke, nx, ny, tolerance) {
    const tol = Math.max(0.02, Number(tolerance) || 0.035);
    if (!stroke) return false;
    if (stroke.type === 'pen' || stroke.type === 'highlighter') {
      const pts = stroke.points || [];
      if (pts.length === 1) return Math.hypot(nx - pts[0].x, ny - pts[0].y) <= tol;
      for (let i = 1; i < pts.length; i++) {
        if (distToSegment(nx, ny, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= tol) return true;
      }
      return false;
    }
    const { x1, y1, x2, y2 } = stroke;
    if (stroke.type === 'line' || stroke.type === 'arrow') {
      return distToSegment(nx, ny, x1, y1, x2, y2) <= tol;
    }
    if (stroke.type === 'rect' || stroke.type === 'square' || stroke.type === 'circle') {
      const minX = Math.min(x1, x2) - tol;
      const maxX = Math.max(x1, x2) + tol;
      const minY = Math.min(y1, y2) - tol;
      const maxY = Math.max(y1, y2) + tol;
      return nx >= minX && nx <= maxX && ny >= minY && ny <= maxY;
    }
    return false;
  }

  function normalizeSquareCoords(x1, y1, x2, y2, w, h) {
    const dx = (x2 - x1) * w;
    const dy = (y2 - y1) * h;
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    const nx2 = x1 + ((dx >= 0 ? side : -side) / Math.max(1, w));
    const ny2 = y1 + ((dy >= 0 ? side : -side) / Math.max(1, h));
    return { x1, y1, x2: nx2, y2: ny2 };
  }

  function makePageStoreKey(bookKey, pageNum) {
    return `${String(bookKey || 'unknown')}::${String(pageNum || 1)}`;
  }

  function getIntersectingTextSegments(segments, startOffset, endOffset) {
    const s = Math.max(0, Number(startOffset) || 0);
    const e = Math.max(s, Number(endOffset) || 0);
    if (e <= s || !Array.isArray(segments)) return [];
    const out = [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const segStart = Number(seg.start) || 0;
      const segEnd = Number(seg.end) || segStart;
      if (segEnd <= s) continue;
      if (segStart >= e) break;
      const localStart = Math.max(0, s - segStart);
      const localEnd = Math.min(segEnd - segStart, e - segStart);
      if (localEnd > localStart) {
        out.push({ index: i, localStart, localEnd });
      }
    }
    return out;
  }

  function strokeTypeLabel(type) {
    switch (type) {
      case 'pen': return 'رسم قلم';
      case 'highlighter': return 'تظليل شفاف';
      case 'line': return 'خط مستقيم';
      case 'arrow': return 'سهم';
      case 'rect': return 'مستطيل';
      case 'square': return 'مربع';
      case 'circle': return 'دائرة / بيضاوي';
      default: return 'عنصر رسم';
    }
  }

  function textMarkKindLabel(kind) {
    if (kind === 'wavy') return 'تسطير مموج';
    if (kind === 'strike') return 'شطب نص';
    return 'تسطير نص';
  }

  function isPageRecordEmpty(rec) {
    if (!rec) return true;
    return !(rec.strokes?.length || rec.pins?.length || rec.texts?.length || rec.textMarks?.length);
  }

  globalThis.__maktabatunaDrawCore = {
    STORE_KEY,
    createHistoryStack,
    distToSegment,
    hitTestStroke,
    normalizeSquareCoords,
    makePageStoreKey,
    getIntersectingTextSegments,
    strokeTypeLabel,
    textMarkKindLabel,
    isPageRecordEmpty,
  };

  /* ---------- إن كان الملف يُستورد داخل Node.js للاختبار فقط ---------- */
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  /* ---------- التخزين المستقل ---------- */
  function readAllStore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_e) {
      return {};
    }
  }

  function writeAllStore(obj) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(obj));
      return true;
    } catch (_e) {
      return false;
    }
  }

  function getActiveBookPage() {
    const cur = (typeof S !== 'undefined' ? S : globalThis.S)?.cur;
    if (!cur?.key) return null;
    return { bookKey: String(cur.key), pageNum: Number(cur.page || 1), title: cur.m?.title || cur.key };
  }

  /* ---------- حالة المحرر ---------- */
  let drawActive = false;
  let tool = 'pen'; // select | pen | highlighter | eraser | line | arrow | rect | circle | square | text | note
  let color = '#c0392b';
  let strokeWidth = 3;
  let strokeOpacity = 0.92;
  let textFontSize = 18;
  let textFontFamily = 'AmiriLocal';
  let textSizeSel = null;
  let textFontSel = null;
  let loadedPageKey = '';
  let drawing = false;
  let currentStroke = null;
  let pendingPinCoords = null;
  let editingPinId = null;
  let pendingTextCoords = null;
  let editingTextId = null;
  let selectedItem = null; // { kind: 'pin' | 'text', id: string } | null
  let clearArmedTimer = 0;
  let isMutatingTextMarks = false;
  let mgrEditingItem = null; // { pageKey, kind: 'pin'|'text', id } | null

  const history = createHistoryStack([], [], [], []);

  /* ---------- عناصر DOM ---------- */
  let pageLayer = null;
  let canvas = null;
  let ctx = null;
  let pinsHost = null;
  let textsHost = null;
  let toolbar = null;
  let mgrModal = null;
  let pinInputRow = null;
  let pinInput = null;
  let textInputRow = null;
  let textInput = null;
  let selectedBar = null;
  let resizeObs = null;

  const SWATCHES = ['#c0392b', '#1e4e3a', '#1d4ed8', '#d97706', '#1f2937'];

  function notify(msg) {
    const fn = typeof toast === 'function' ? toast : globalThis.toast;
    if (typeof fn === 'function') fn(msg);
  }

  function trySetCapture(el, pointerId) {
    try { el?.setPointerCapture?.(pointerId); } catch (_e) {}
  }

  function tryReleaseCapture(el, pointerId) {
    try { el?.releasePointerCapture?.(pointerId); } catch (_e) {}
  }

  function ensureLayer() {
    const pb = document.getElementById('pageBody');
    if (!pb) return false;
    if (pageLayer && pageLayer.parentElement === pb) return true;
    if (!pageLayer) {
      pageLayer = document.createElement('div');
      pageLayer.id = 'pageDrawLayer';
      pageLayer.setAttribute('aria-hidden', 'true');
      canvas = document.createElement('canvas');
      canvas.id = 'pageDrawCanvas';
      pinsHost = document.createElement('div');
      pinsHost.id = 'pageDrawPins';
      textsHost = document.createElement('div');
      textsHost.id = 'pageDrawTexts';
      pageLayer.append(canvas, pinsHost, textsHost);
      ctx = canvas.getContext('2d');
      bindCanvasEvents(canvas);
    }
    pb.style.position = pb.style.position || 'relative';
    pb.appendChild(pageLayer);
    if (!resizeObs && typeof ResizeObserver !== 'undefined') {
      resizeObs = new ResizeObserver(() => resizeAndRedraw());
      resizeObs.observe(pb);
    }
    resizeAndRedraw();
    return true;
  }

  function resizeAndRedraw() {
    const pb = document.getElementById('pageBody');
    if (!pb || !canvas || !ctx) return;
    const w = Math.max(1, pb.clientWidth || pb.offsetWidth || 1);
    const h = Math.max(1, pb.scrollHeight || pb.clientHeight || 1);
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw(w, h);
  }

  /* ---------- تنسيقات النص المحفوظة (عبر أكثر من فقرة) ---------- */
  function collectPageTextNodes(pb) {
    const nodes = [];
    const walker = document.createTreeWalker(pb, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || (pageLayer && pageLayer.contains(node))) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let offset = 0;
    let cur = walker.nextNode();
    while (cur) {
      const len = cur.nodeValue.length;
      nodes.push({ node: cur, start: offset, end: offset + len });
      offset += len;
      cur = walker.nextNode();
    }
    return nodes;
  }

  function getSelectionOffsetsInPage(pb, range) {
    const segments = collectPageTextNodes(pb);
    let startOffset = null;
    let endOffset = null;

    function posToOffset(container, offsetInNode) {
      if (container.nodeType === Node.TEXT_NODE) {
        const hit = segments.find((s) => s.node === container);
        return hit ? hit.start + Math.max(0, Math.min(container.nodeValue.length, offsetInNode)) : null;
      }
      // Element node: compute offset relative to childNodes
      const refRange = document.createRange();
      refRange.selectNodeContents(pb);
      try {
        refRange.setEnd(container, offsetInNode);
      } catch (_e) {
        return null;
      }
      let total = 0;
      for (const s of segments) {
        try {
          const cmp = refRange.comparePoint(s.node, 0);
          if (cmp > 0) break;
          const cmpEnd = refRange.comparePoint(s.node, s.node.nodeValue.length);
          if (cmpEnd <= 0) {
            total += s.end - s.start;
          } else {
            const sub = document.createRange();
            sub.setStart(s.node, 0);
            sub.setEnd(container, offsetInNode);
            total += sub.toString().length;
            break;
          }
        } catch (_e) {}
      }
      return total;
    }

    startOffset = posToOffset(range.startContainer, range.startOffset);
    endOffset = posToOffset(range.endContainer, range.endOffset);
    if (startOffset === null || endOffset === null) return null;
    if (endOffset < startOffset) {
      const tmp = startOffset;
      startOffset = endOffset;
      endOffset = tmp;
    }
    if (endOffset <= startOffset) return null;
    return { startOffset, endOffset };
  }

  function clearRenderedTextMarks(pb) {
    if (!pb) return;
    const spans = pb.querySelectorAll('span[data-draw-mark-id]');
    if (!spans.length) return;
    const parents = new Set();
    spans.forEach((sp) => {
      const parent = sp.parentNode;
      if (!parent) return;
      parents.add(parent);
      while (sp.firstChild) parent.insertBefore(sp.firstChild, sp);
      parent.removeChild(sp);
    });
    parents.forEach((p) => { try { p.normalize(); } catch (_e) {} });
  }

  function applyOneTextMarkDOM(pb, mark) {
    if (!pb || !mark) return;
    const segments = collectPageTextNodes(pb);
    const hits = getIntersectingTextSegments(segments, mark.startOffset, mark.endOffset);
    if (!hits.length) return;
    // Wrap from last to first so earlier text nodes stay intact
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i];
      const seg = segments[h.index];
      const node = seg?.node;
      if (!node || !node.parentNode) continue;
      let target = node;
      if (h.localEnd < target.nodeValue.length) target.splitText(h.localEnd);
      if (h.localStart > 0) target = target.splitText(h.localStart);
      if (!target.nodeValue) continue;
      const span = document.createElement('span');
      span.dataset.drawMarkId = mark.id;
      span.className = mark.kind === 'wavy' ? 'draw-text-wavy' : mark.kind === 'strike' ? 'draw-text-strike' : 'draw-text-underline';
      if (mark.color) span.style.textDecorationColor = mark.color;
      target.parentNode.insertBefore(span, target);
      span.appendChild(target);
    }
  }

  function renderTextMarks(textMarks) {
    const pb = document.getElementById('pageBody');
    if (!pb) return;
    isMutatingTextMarks = true;
    try {
      clearRenderedTextMarks(pb);
      const list = Array.isArray(textMarks) ? textMarks : [];
      for (let i = 0; i < list.length; i++) {
        applyOneTextMarkDOM(pb, list[i]);
      }
    } finally {
      isMutatingTextMarks = false;
    }
  }

  function applyQuickTextStyle(kind) {
    const bp = getActiveBookPage();
    if (!bp) { notify('افتح كتاباً أولاً لتطبيق التنسيق'); return; }
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      notify('حدّد نصاً داخل الصفحة أولاً لتطبيق التسطير أو الشطب');
      return;
    }
    const pb = document.getElementById('pageBody');
    if (!pb || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (!pb.contains(range.commonAncestorContainer)) return;
    const offsets = getSelectionOffsetsInPage(pb, range);
    if (!offsets) {
      notify('تعذر تحديد موضع النص داخل الصفحة');
      return;
    }
    const quote = sel.toString().trim().replace(/\s+/g, ' ').slice(0, 120);
    const defaultColor = kind === 'wavy' ? '#b78a2e' : kind === 'strike' ? '#b8322a' : color;
    const mark = {
      id: 'tm-' + Date.now() + '-' + Math.floor(Math.random() * 999),
      kind: kind === 'wavy' || kind === 'strike' ? kind : 'underline',
      startOffset: offsets.startOffset,
      endOffset: offsets.endOffset,
      quote,
      color: defaultColor,
    };
    history.pushTextMark(mark);
    sel.removeAllRanges();
    persistCurrentPage();
    renderTextMarks(history.getState().textMarks);
    syncUndoRedoBtns();
    notify('تم تطبيق التنسيق وحفظه على الصفحة');
  }

  /* ---------- رسم العناصر المتجهية على Canvas ---------- */
  function drawOneStroke(c, s, w, h) {
    if (!s) return;
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = s.color || '#c0392b';
    c.fillStyle = s.color || '#c0392b';
    const isHl = s.type === 'highlighter';
    c.globalAlpha = Math.max(0.08, Math.min(1, Number(s.opacity ?? (isHl ? 0.35 : 0.92))));
    c.globalCompositeOperation = isHl ? 'multiply' : 'source-over';
    c.lineWidth = Math.max(1, Number(s.width) || (isHl ? 14 : 3));

    if (s.type === 'pen' || isHl) {
      const pts = s.points || [];
      if (!pts.length) { c.restore(); return; }
      c.beginPath();
      c.moveTo(pts[0].x * w, pts[0].y * h);
      if (pts.length === 1) {
        c.lineTo(pts[0].x * w + 0.01, pts[0].y * h + 0.01);
      } else {
        for (let i = 1; i < pts.length; i++) {
          c.lineTo(pts[i].x * w, pts[i].y * h);
        }
      }
      c.stroke();
    } else if (s.type === 'line') {
      c.beginPath();
      c.moveTo(s.x1 * w, s.y1 * h);
      c.lineTo(s.x2 * w, s.y2 * h);
      c.stroke();
    } else if (s.type === 'arrow') {
      const x1 = s.x1 * w, y1 = s.y1 * h, x2 = s.x2 * w, y2 = s.y2 * h;
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(10, c.lineWidth * 3.2);
      c.beginPath();
      c.moveTo(x2, y2);
      c.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      c.moveTo(x2, y2);
      c.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      c.stroke();
    } else if (s.type === 'rect' || s.type === 'square') {
      const coords = s.type === 'square' ? normalizeSquareCoords(s.x1, s.y1, s.x2, s.y2, w, h) : s;
      const x = Math.min(coords.x1, coords.x2) * w;
      const y = Math.min(coords.y1, coords.y2) * h;
      const rw = Math.abs(coords.x2 - coords.x1) * w;
      const rh = Math.abs(coords.y2 - coords.y1) * h;
      c.strokeRect(x, y, rw, rh);
    } else if (s.type === 'circle') {
      const cx = ((s.x1 + s.x2) / 2) * w;
      const cy = ((s.y1 + s.y2) / 2) * h;
      const rx = Math.abs(s.x2 - s.x1) * w / 2;
      const ry = Math.abs(s.y2 - s.y1) * h / 2;
      c.beginPath();
      c.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();
  }

  function redraw(w, h) {
    if (!ctx || !canvas) return;
    const width = w || Math.max(1, canvas.clientWidth || 1);
    const height = h || Math.max(1, canvas.clientHeight || 1);
    ctx.clearRect(0, 0, width, height);
    const st = history.getState();
    for (let i = 0; i < st.strokes.length; i++) {
      drawOneStroke(ctx, st.strokes[i], width, height);
    }
    if (currentStroke) drawOneStroke(ctx, currentStroke, width, height);
    renderPins(st.pins);
    renderFreeTexts(st.texts);
    syncSelectedBar(st);
    syncUndoRedoBtns();
  }

  function bindOverlayDrag(el, opts) {
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let snapshotTaken = false;

    el.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      moved = false;
      snapshotTaken = false;
      startX = e.clientX;
      startY = e.clientY;
      selectedItem = { kind: opts.kind, id: opts.id };
      trySetCapture(el, e.pointerId);
      syncSelectedHighlight();
      syncSelectedBar(history.getState());
    });

    el.addEventListener('pointermove', (e) => {
      if (!dragging || !canvas) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      const rect = canvas.getBoundingClientRect();
      const nx = Math.max(0.03, Math.min(0.97, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const ny = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / Math.max(1, rect.height)));
      if (!snapshotTaken) {
        opts.onMove(nx, ny, true);
        snapshotTaken = true;
      } else {
        opts.onMove(nx, ny, false);
      }
      el.style.left = (nx * 100) + '%';
      el.style.top = (ny * 100) + '%';
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      tryReleaseCapture(el, e.pointerId);
      if (moved) {
        persistCurrentPage();
        syncUndoRedoBtns();
      } else if (opts.onTap) {
        opts.onTap();
      }
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
  }

  function syncSelectedHighlight() {
    pinsHost?.querySelectorAll('.draw-pin').forEach((el) => {
      el.classList.toggle('is-selected', !!(selectedItem && selectedItem.kind === 'pin' && selectedItem.id === el.dataset.pinId));
    });
    textsHost?.querySelectorAll('.draw-free-text').forEach((el) => {
      el.classList.toggle('is-selected', !!(selectedItem && selectedItem.kind === 'text' && selectedItem.id === el.dataset.textId));
    });
  }

  function renderPins(pins) {
    if (!pinsHost) return;
    pinsHost.replaceChildren();
    (pins || []).forEach((pin) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'draw-pin' + (selectedItem?.kind === 'pin' && selectedItem.id === pin.id ? ' is-selected' : '');
      b.dataset.pinId = pin.id;
      b.style.left = (Math.max(0.03, Math.min(0.97, pin.x)) * 100) + '%';
      b.style.top = (Math.max(0.02, Math.min(0.98, pin.y)) * 100) + '%';
      b.style.setProperty('--pin-color', pin.color || '#d97706');
      b.title = pin.text || 'ملاحظة';
      b.textContent = '📌 ' + (pin.text || '').slice(0, 24);
      bindOverlayDrag(b, {
        kind: 'pin',
        id: pin.id,
        onMove: (nx, ny, rec) => history.movePinById(pin.id, nx, ny, rec),
        onTap: () => {
          if (!drawActive) setDrawActive(true);
          openInlinePinEditor(pin);
        },
      });
      pinsHost.appendChild(b);
    });
  }

  function renderFreeTexts(texts) {
    if (!textsHost) return;
    textsHost.replaceChildren();
    (texts || []).forEach((box) => {
      const d = document.createElement('div');
      d.className = 'draw-free-text' + (selectedItem?.kind === 'text' && selectedItem.id === box.id ? ' is-selected' : '');
      d.dataset.textId = box.id;
      d.style.left = (Math.max(0.03, Math.min(0.97, box.x)) * 100) + '%';
      d.style.top = (Math.max(0.02, Math.min(0.98, box.y)) * 100) + '%';
      d.style.setProperty('--draw-txt-color', box.color || '#1f2937');
      d.style.setProperty('--draw-txt-size', (Number(box.size) || 18) + 'px');
      if (box.font) {
        const fStack = window.MaktabatunaFonts?.resolveCssStack ? window.MaktabatunaFonts.resolveCssStack(box.font, box.font) : box.font;
        d.style.fontFamily = fStack;
        window.MaktabatunaFonts?.ensureFontLoaded?.(box.font);
      }
      d.textContent = box.text || '';
      d.title = 'اسحب للنقل أو انقر للتحديد والتعديل';
      d.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!drawActive) setDrawActive(true);
        openInlineTextEditor(box);
      });
      bindOverlayDrag(d, {
        kind: 'text',
        id: box.id,
        onMove: (nx, ny, rec) => history.moveTextById(box.id, nx, ny, rec),
        onTap: () => {
          if (!drawActive) setDrawActive(true);
          openInlineTextEditor(box);
        },
      });
      textsHost.appendChild(d);
    });
  }

  function openInlinePinEditor(pin) {
    buildToolbar();
    textInputRow?.classList.remove('on');
    editingPinId = pin.id;
    pendingPinCoords = { x: pin.x, y: pin.y };
    if (pinInputRow && pinInput) {
      pinInputRow.classList.add('on');
      pinInputRow.scrollIntoView?.({ block: 'nearest' });
      pinInput.value = pin.text || '';
      pinInput.focus();
    }
  }

  function openInlineTextEditor(box) {
    buildToolbar();
    pinInputRow?.classList.remove('on');
    editingTextId = box.id;
    pendingTextCoords = { x: box.x, y: box.y };
    if (textSizeSel) textSizeSel.value = String(box.size || 18);
    if (textFontSel) textFontSel.value = box.font || textFontFamily || 'AmiriLocal';
    if (textInputRow && textInput) {
      textInputRow.classList.add('on');
      textInputRow.scrollIntoView?.({ block: 'nearest' });
      textInput.value = box.text || '';
      textInput.focus();
    }
  }

  function syncSelectedBar(st) {
    if (!selectedBar) return;
    if (!selectedItem) {
      selectedBar.classList.remove('on');
      selectedBar.replaceChildren();
      return;
    }
    let item = null;
    if (selectedItem.kind === 'pin') item = (st.pins || []).find((p) => p.id === selectedItem.id);
    if (selectedItem.kind === 'text') item = (st.texts || []).find((t) => t.id === selectedItem.id);
    if (!item) {
      selectedItem = null;
      selectedBar.classList.remove('on');
      selectedBar.replaceChildren();
      return;
    }
    const label = document.createElement('span');
    label.className = 'sel-label';
    label.textContent = (selectedItem.kind === 'pin' ? 'دبوس: ' : 'نص حر: ') + (item.text || '').slice(0, 34);
    const editBtn = mkBtn('تعديل', {
      onclick: () => {
        if (selectedItem.kind === 'pin') openInlinePinEditor(item);
        else openInlineTextEditor(item);
      },
    });
    const delBtn = mkBtn('حذف العنصر', {
      cls: 'danger',
      onclick: () => {
        if (selectedItem.kind === 'pin') history.removePinById(item.id);
        else history.removeTextById(item.id);
        selectedItem = null;
        pinInputRow?.classList.remove('on');
        textInputRow?.classList.remove('on');
        persistCurrentPage();
        resizeAndRedraw();
        notify('تم حذف العنصر');
      },
    });
    const doneBtn = mkBtn('إلغاء التحديد', {
      onclick: () => {
        selectedItem = null;
        syncSelectedHighlight();
        syncSelectedBar(history.getState());
      },
    });
    selectedBar.replaceChildren(label, editBtn, delBtn, doneBtn);
    selectedBar.classList.add('on');
  }

  function persistCurrentPage() {
    const bp = getActiveBookPage();
    if (!bp) return;
    const k = makePageStoreKey(bp.bookKey, bp.pageNum);
    const all = readAllStore();
    const st = history.getState();
    if (isPageRecordEmpty(st)) delete all[k];
    else {
      all[k] = {
        strokes: st.strokes,
        pins: st.pins,
        texts: st.texts,
        textMarks: st.textMarks,
        ts: Date.now(),
        title: bp.title,
        page: bp.pageNum,
        bookKey: bp.bookKey,
      };
    }
    writeAllStore(all);
  }

  function loadCurrentPage(force) {
    const bp = getActiveBookPage();
    if (!bp) return;
    const k = makePageStoreKey(bp.bookKey, bp.pageNum);
    if (!force && k === loadedPageKey) {
      ensureLayer();
      return;
    }
    loadedPageKey = k;
    selectedItem = null;
    editingPinId = null;
    editingTextId = null;
    const all = readAllStore();
    const saved = all[k];
    history.replace(saved || { strokes: [], pins: [], texts: [], textMarks: [] });
    ensureLayer();
    renderTextMarks(history.getState().textMarks);
    resizeAndRedraw();
  }

  function getNormPoint(e) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  }

  function eraseAt(nx, ny) {
    const st = history.getState();
    for (let i = st.strokes.length - 1; i >= 0; i--) {
      if (hitTestStroke(st.strokes[i], nx, ny, 0.032)) {
        history.removeStrokeAt(i);
        persistCurrentPage();
        resizeAndRedraw();
        return true;
      }
    }
    return false;
  }

  function bindCanvasEvents(cEl) {
    cEl.addEventListener('pointerdown', (e) => {
      if (!drawActive || tool === 'select') return;
      if (!getActiveBookPage()) { notify('افتح كتاباً أولاً للرسم'); return; }
      e.preventDefault();
      e.stopPropagation();
      const pt = getNormPoint(e);
      if (tool === 'note') {
        editingPinId = null;
        pendingPinCoords = pt;
        textInputRow?.classList.remove('on');
        if (pinInputRow && pinInput) {
          pinInputRow.classList.add('on');
          pinInputRow.scrollIntoView?.({ block: 'nearest' });
          pinInput.value = '';
          pinInput.focus();
        }
        return;
      }
      if (tool === 'text') {
        editingTextId = null;
        pendingTextCoords = pt;
        pinInputRow?.classList.remove('on');
        if (textSizeSel) textSizeSel.value = String(textFontSize);
        if (textFontSel) textFontSel.value = textFontFamily || 'AmiriLocal';
        if (textInputRow && textInput) {
          textInputRow.classList.add('on');
          textInputRow.scrollIntoView?.({ block: 'nearest' });
          textInput.value = '';
          textInput.focus();
        }
        return;
      }
      if (tool === 'eraser') {
        drawing = true;
        eraseAt(pt.x, pt.y);
        trySetCapture(cEl, e.pointerId);
        return;
      }
      drawing = true;
      trySetCapture(cEl, e.pointerId);
      const isHl = tool === 'highlighter';
      if (tool === 'pen' || isHl) {
        currentStroke = {
          type: tool,
          color,
          width: isHl ? Math.max(10, strokeWidth * 2.4) : strokeWidth,
          opacity: isHl ? Math.min(0.45, strokeOpacity * 0.45) : strokeOpacity,
          points: [pt],
        };
      } else {
        currentStroke = {
          type: tool,
          color,
          width: strokeWidth,
          opacity: strokeOpacity,
          x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y,
        };
      }
      redraw();
    });

    cEl.addEventListener('pointermove', (e) => {
      if (!drawing || !drawActive) return;
      e.preventDefault();
      const pt = getNormPoint(e);
      if (tool === 'eraser') {
        eraseAt(pt.x, pt.y);
        return;
      }
      if (!currentStroke) return;
      if (currentStroke.points) {
        const last = currentStroke.points[currentStroke.points.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.0025) {
          currentStroke.points.push(pt);
          redraw();
        }
      } else {
        currentStroke.x2 = pt.x;
        currentStroke.y2 = pt.y;
        redraw();
      }
    });

    const finishPointer = (e) => {
      if (!drawing) return;
      drawing = false;
      tryReleaseCapture(cEl, e.pointerId);
      if (currentStroke) {
        history.pushStroke(currentStroke);
        currentStroke = null;
        persistCurrentPage();
        redraw();
      }
    };
    cEl.addEventListener('pointerup', finishPointer);
    cEl.addEventListener('pointercancel', finishPointer);
  }

  /* ---------- شريط الأدوات العائم ---------- */
  function mkBtn(label, opts) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'draw-tool-btn' + (opts?.cls ? ' ' + opts.cls : '');
    b.textContent = label;
    if (opts?.title) b.title = opts.title;
    if (opts?.tool) b.dataset.drawToolBtn = opts.tool;
    if (opts?.onclick) b.addEventListener('click', opts.onclick);
    return b;
  }

  function setTool(next) {
    tool = next;
    document.body.dataset.drawTool = tool;
    toolbar?.querySelectorAll('[data-draw-tool-btn]').forEach((b) => {
      b.classList.toggle('active', b.dataset.drawToolBtn === tool);
    });
    window.__closeSelectMenu?.();
    if (tool !== 'note' && !editingPinId) pinInputRow?.classList.remove('on');
    if (tool !== 'text' && !editingTextId) textInputRow?.classList.remove('on');
  }

  function syncUndoRedoBtns() {
    const u = document.getElementById('drawUndoBtn');
    const r = document.getElementById('drawRedoBtn');
    if (u) u.disabled = !history.canUndo();
    if (r) r.disabled = !history.canRedo();
  }

  function buildToolbar() {
    if (toolbar) return toolbar;
    toolbar = document.createElement('div');
    toolbar.id = 'drawToolbar';
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'أدوات الرسم والتعليق');

    const head = document.createElement('div');
    head.className = 'draw-tb-head';
    const titleWrap = document.createElement('span');
    titleWrap.style.cssText = 'display:inline-flex;align-items:center;gap:8px';
    const tBold = document.createElement('b');
    tBold.textContent = 'أدوات الرسم والتعليق';
    const badge = document.createElement('span');
    badge.className = 'draw-mode-badge';
    badge.textContent = 'وضع الرسم مفعّل';
    titleWrap.append(tBold, badge);
    const closeBtn = mkBtn('إغلاق ×', { cls: '', onclick: () => setDrawActive(false) });
    head.append(titleWrap, closeBtn);

    const rowTools = document.createElement('div');
    rowTools.className = 'draw-tb-row';
    const TOOLS = [
      ['select', 'تصفّح', 'العودة لتحديد النص ونقل الدبابيس والنصوص الحرة'],
      ['pen', 'قلم', 'رسم حر'],
      ['highlighter', 'تظليل', 'تظليل شفاف'],
      ['eraser', 'ممحاة', 'إزالة الرسوم باللمس'],
      ['line', 'خط', 'خط مستقيم'],
      ['arrow', 'سهم', 'سهم توضيحي'],
      ['rect', 'مستطيل', 'مستطيل'],
      ['square', 'مربع', 'مربع'],
      ['circle', 'دائرة', 'دائرة أو بيضاوي'],
      ['text', 'نص حر', 'إضافة مربع نص قابل للنقل والتعديل فوق الصفحة'],
      ['note', 'ملاحظة', 'وضع دبوس ملاحظة فوق الصفحة'],
    ];
    TOOLS.forEach(([id, label, tip]) => {
      rowTools.appendChild(mkBtn(label, { tool: id, title: tip, onclick: () => setTool(id) }));
    });

    const rowStyle = document.createElement('div');
    rowStyle.className = 'draw-tb-row';
    SWATCHES.forEach((hex) => {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'draw-swatch' + (hex === color ? ' active' : '');
      sw.style.background = hex;
      sw.setAttribute('aria-label', 'لون ' + hex);
      sw.onclick = () => {
        color = hex;
        const ci = document.getElementById('drawColorPicker');
        if (ci) ci.value = hex;
        rowStyle.querySelectorAll('.draw-swatch').forEach((x) => x.classList.toggle('active', x === sw));
      };
      rowStyle.appendChild(sw);
    });
    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.id = 'drawColorPicker';
    colorInput.className = 'draw-color-input';
    colorInput.value = color;
    colorInput.setAttribute('aria-label', 'لون مخصص');
    colorInput.oninput = () => {
      color = colorInput.value;
      rowStyle.querySelectorAll('.draw-swatch').forEach((x) => x.classList.remove('active'));
    };

    const widthLbl = document.createElement('label');
    widthLbl.className = 'draw-rng-lbl';
    widthLbl.textContent = 'السُمك';
    const wRng = document.createElement('input');
    wRng.type = 'range'; wRng.min = '1'; wRng.max = '18'; wRng.step = '1'; wRng.value = String(strokeWidth);
    wRng.oninput = () => { strokeWidth = Number(wRng.value); };
    widthLbl.appendChild(wRng);

    const opLbl = document.createElement('label');
    opLbl.className = 'draw-rng-lbl';
    opLbl.textContent = 'الشفافية';
    const oRng = document.createElement('input');
    oRng.type = 'range'; oRng.min = '0.15'; oRng.max = '1'; oRng.step = '0.05'; oRng.value = String(strokeOpacity);
    oRng.oninput = () => { strokeOpacity = Number(oRng.value); };
    opLbl.appendChild(oRng);
    rowStyle.append(colorInput, widthLbl, opLbl);

    const rowActions = document.createElement('div');
    rowActions.className = 'draw-tb-row';
    const undoBtn = mkBtn('تراجع', {
      onclick: () => {
        if (history.undo()) {
          persistCurrentPage();
          renderTextMarks(history.getState().textMarks);
          resizeAndRedraw();
        }
      },
    });
    undoBtn.id = 'drawUndoBtn';
    const redoBtn = mkBtn('إعادة', {
      onclick: () => {
        if (history.redo()) {
          persistCurrentPage();
          renderTextMarks(history.getState().textMarks);
          resizeAndRedraw();
        }
      },
    });
    redoBtn.id = 'drawRedoBtn';
    const clearBtn = mkBtn('مسح الصفحة', {
      cls: 'danger',
      onclick: () => {
        if (!clearBtn.classList.contains('confirm-armed')) {
          clearBtn.classList.add('confirm-armed');
          clearBtn.textContent = 'اضغط للتأكيد';
          clearTimeout(clearArmedTimer);
          clearArmedTimer = setTimeout(() => {
            clearBtn.classList.remove('confirm-armed');
            clearBtn.textContent = 'مسح الصفحة';
          }, 3000);
          return;
        }
        clearTimeout(clearArmedTimer);
        clearBtn.classList.remove('confirm-armed');
        clearBtn.textContent = 'مسح الصفحة';
        selectedItem = null;
        history.clearAll();
        persistCurrentPage();
        renderTextMarks([]);
        resizeAndRedraw();
        notify('تم مسح رسوم وتعليقات هذه الصفحة');
      },
    });
    const listBtn = mkBtn('إدارة التعليقات', { onclick: openManagerModal });
    const ulBtn = mkBtn('تسطير', { onclick: () => applyQuickTextStyle('underline') });
    const wvBtn = mkBtn('مموج', { onclick: () => applyQuickTextStyle('wavy') });
    const stBtn = mkBtn('شطب', { onclick: () => applyQuickTextStyle('strike') });
    rowActions.append(undoBtn, redoBtn, clearBtn, listBtn, ulBtn, wvBtn, stBtn);

    selectedBar = document.createElement('div');
    selectedBar.id = 'drawSelectedBar';

    pinInputRow = document.createElement('div');
    pinInputRow.id = 'drawPinInputRow';
    pinInput = document.createElement('input');
    pinInput.type = 'text';
    pinInput.placeholder = 'اكتب ملاحظتك لتثبيتها في هذا الموضع…';
    const pinSave = mkBtn('حفظ الدبوس', {
      onclick: () => {
        const txt = (pinInput.value || '').trim();
        if (!txt) return;
        if (editingPinId) {
          history.updatePinById(editingPinId, { text: txt, color });
          editingPinId = null;
          notify('تم تحديث الملاحظة');
        } else {
          if (!pendingPinCoords) return;
          const id = 'pin-' + Date.now() + '-' + Math.floor(Math.random() * 999);
          history.pushPin({ id, x: pendingPinCoords.x, y: pendingPinCoords.y, color, text: txt });
          selectedItem = { kind: 'pin', id };
          notify('تم تثبيت الملاحظة على الصفحة');
        }
        pendingPinCoords = null;
        pinInput.value = '';
        pinInputRow.classList.remove('on');
        persistCurrentPage();
        resizeAndRedraw();
      },
    });
    pinSave.id = 'drawPinSaveBtn';
    const pinCancel = mkBtn('إلغاء', {
      onclick: () => {
        editingPinId = null;
        pendingPinCoords = null;
        pinInputRow.classList.remove('on');
      },
    });
    pinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); pinSave.click(); }
    });
    pinInputRow.append(pinInput, pinSave, pinCancel);

    textInputRow = document.createElement('div');
    textInputRow.id = 'drawTextInputRow';
    textInput = document.createElement('input');
    textInput.type = 'text';
    textInput.placeholder = 'اكتب نصاً حراً لإضافته فوق الصفحة…';
    textSizeSel = document.createElement('select');
    textSizeSel.setAttribute('aria-label', 'حجم النص الحر');
    [14, 18, 22, 28, 34].forEach((sz) => {
      const o = document.createElement('option');
      o.value = String(sz);
      o.textContent = sz + 'px';
      if (sz === textFontSize) o.selected = true;
      textSizeSel.appendChild(o);
    });
    textSizeSel.onchange = () => { textFontSize = Number(textSizeSel.value) || 18; };
    textFontSel = document.createElement('select');
    textFontSel.id = 'drawTextFontSel';
    textFontSel.setAttribute('aria-label', 'خط النص الحر');
    const syncDrawFontOpts = () => {
      if (window.MaktabatunaFonts?.populateSelect) {
        window.MaktabatunaFonts.populateSelect(textFontSel, { currentValue: textFontFamily });
      } else {
        textFontSel.replaceChildren();
        [['AmiriLocal', 'أميري'], ['CairoLocal', 'القاهرة'], ['NaskhLocal', 'نسخ عربي']].forEach(([v, t]) => textFontSel.add(new Option(t, v)));
        textFontSel.value = textFontFamily;
      }
    };
    syncDrawFontOpts();
    document.addEventListener('maktabatuna:fonts-changed', syncDrawFontOpts);
    textFontSel.onchange = async () => {
      textFontFamily = textFontSel.value || 'AmiriLocal';
      await window.MaktabatunaFonts?.ensureFontLoaded?.(textFontFamily);
    };
    const textSave = mkBtn('حفظ النص', {
      onclick: () => {
        const txt = (textInput.value || '').trim();
        if (!txt) return;
        const size = Number(textSizeSel.value) || textFontSize || 18;
        const font = (textFontSel && textFontSel.value) || textFontFamily || 'AmiriLocal';
        if (editingTextId) {
          history.updateTextById(editingTextId, { text: txt, color, size, font });
          editingTextId = null;
          notify('تم تحديث النص الحر');
        } else {
          if (!pendingTextCoords) return;
          const id = 'txt-' + Date.now() + '-' + Math.floor(Math.random() * 999);
          history.pushText({ id, x: pendingTextCoords.x, y: pendingTextCoords.y, color, size, font, text: txt });
          selectedItem = { kind: 'text', id };
          notify('تم إضافة النص الحر على الصفحة');
        }
        pendingTextCoords = null;
        textInput.value = '';
        textInputRow.classList.remove('on');
        window.__closeSelectMenu?.();
        persistCurrentPage();
        resizeAndRedraw();
      },
    });
    textSave.id = 'drawTextSaveBtn';
    const textCancel = mkBtn('إلغاء', {
      onclick: () => {
        editingTextId = null;
        pendingTextCoords = null;
        textInputRow.classList.remove('on');
      },
    });
    textInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); textSave.click(); }
    });
    textInputRow.append(textInput, textFontSel, textSizeSel, textSave, textCancel);

    toolbar.append(head, rowTools, rowStyle, rowActions, selectedBar, pinInputRow, textInputRow);
    document.body.appendChild(toolbar);
    setTool(tool);
    syncUndoRedoBtns();
    return toolbar;
  }

  /* ---------- نافذة إدارة التعليقات والرسوم (بعناصر فردية) ---------- */
  function mutatePageRecord(pageKey, mutator) {
    const all = readAllStore();
    const rec = normalizeState(all[pageKey]);
    mutator(rec);
    if (pageKey === loadedPageKey) {
      history.replace(rec);
      selectedItem = null;
      persistCurrentPage();
      renderTextMarks(rec.textMarks);
      resizeAndRedraw();
    } else if (isPageRecordEmpty(rec)) {
      delete all[pageKey];
      writeAllStore(all);
    } else {
      all[pageKey] = { ...all[pageKey], ...rec, ts: Date.now() };
      writeAllStore(all);
    }
    openManagerModal();
  }

  function buildManagerItemRow(pageKey, opts) {
    const wrap = document.createElement('div');
    const row = document.createElement('div');
    row.className = 'draw-mgr-item';

    const meta = document.createElement('div');
    meta.className = 'meta';
    const dot = document.createElement('span');
    dot.className = 'draw-mgr-dot';
    dot.style.background = opts.color || 'var(--acc)';
    const textWrap = document.createElement('div');
    textWrap.className = 'meta-text';
    const title = document.createElement('span');
    title.textContent = opts.title;
    const sub = document.createElement('small');
    sub.textContent = opts.sub || '';
    textWrap.append(title);
    if (opts.sub) textWrap.append(sub);
    meta.append(dot, textWrap);

    const acts = document.createElement('span');
    acts.style.cssText = 'display:inline-flex;gap:4px;flex:none';
    if (opts.editable) {
      acts.appendChild(mkBtn('تعديل', {
        onclick: () => {
          mgrEditingItem = { pageKey, kind: opts.kind, id: opts.id };
          openManagerModal();
        },
      }));
    }
    acts.appendChild(mkBtn('حذف العنصر', {
      cls: 'danger',
      onclick: () => {
        mgrEditingItem = null;
        opts.onDelete();
      },
    }));
    row.append(meta, acts);
    wrap.appendChild(row);

    if (mgrEditingItem && mgrEditingItem.pageKey === pageKey && mgrEditingItem.kind === opts.kind && mgrEditingItem.id === opts.id) {
      const editRow = document.createElement('div');
      editRow.className = 'draw-mgr-edit-row';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = opts.editValue || '';
      const saveB = mkBtn('حفظ', {
        onclick: () => {
          const val = (inp.value || '').trim();
          if (!val) return;
          mgrEditingItem = null;
          opts.onSave(val);
        },
      });
      const cancelB = mkBtn('إلغاء', {
        onclick: () => {
          mgrEditingItem = null;
          openManagerModal();
        },
      });
      editRow.append(inp, saveB, cancelB);
      wrap.appendChild(editRow);
    }

    return wrap;
  }

  function openManagerModal() {
    if (!mgrModal) {
      mgrModal = document.createElement('div');
      mgrModal.id = 'drawManagerModal';
      mgrModal.setAttribute('role', 'dialog');
      mgrModal.setAttribute('aria-modal', 'true');
      mgrModal.setAttribute('aria-label', 'إدارة الرسوم والتعليقات');
      mgrModal.addEventListener('click', (e) => {
        if (e.target === mgrModal) {
          mgrEditingItem = null;
          mgrModal.classList.remove('on');
        }
      });
      document.body.appendChild(mgrModal);
    }
    const bp = getActiveBookPage();
    const all = readAllStore();
    const entries = Object.entries(all).filter(([, v]) => !bp || v.bookKey === bp.bookKey);
    const card = document.createElement('div');
    card.className = 'draw-mgr-card';
    const head = document.createElement('div');
    head.className = 'draw-tb-head';
    const hTitle = document.createElement('b');
    hTitle.textContent = bp ? `الرسوم والتعليقات (${bp.title})` : 'كل الرسوم والتعليقات';
    const hClose = mkBtn('إغلاق ×', {
      onclick: () => {
        mgrEditingItem = null;
        mgrModal.classList.remove('on');
      },
    });
    head.append(hTitle, hClose);

    const list = document.createElement('div');
    list.className = 'draw-mgr-list';
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'small mute';
      empty.textContent = 'لا توجد رسوم أو نصوص حرة أو ملاحظات محفوظة لهذا الكتاب بعد.';
      list.appendChild(empty);
    } else {
      entries.sort((a, b) => (a[1].page || 0) - (b[1].page || 0)).forEach(([key, val]) => {
        const pageBox = document.createElement('div');
        pageBox.className = 'draw-mgr-page';

        const pHead = document.createElement('div');
        pHead.className = 'draw-mgr-page-head';
        const pMeta = document.createElement('div');
        const stCount = val.strokes?.length || 0;
        const pCount = val.pins?.length || 0;
        const tCount = val.texts?.length || 0;
        const mCount = val.textMarks?.length || 0;
        const pTitle = document.createElement('span');
        pTitle.textContent = `صفحة ${val.page || 1}`;
        const pSub = document.createElement('small');
        pSub.textContent = `${stCount} رسم · ${tCount} نص حر · ${pCount} دبوس · ${mCount} تنسيق نص`;
        pMeta.append(pTitle, pSub);

        const pActs = document.createElement('span');
        pActs.style.cssText = 'display:inline-flex;gap:5px;flex:none';
        pActs.appendChild(mkBtn('انتقال', {
          onclick: () => {
            mgrEditingItem = null;
            mgrModal.classList.remove('on');
            const goFn = typeof goPage === 'function' ? goPage : globalThis.goPage;
            if (typeof goFn === 'function' && val.page) goFn(Number(val.page), { hl: false });
          },
        }));
        pActs.appendChild(mkBtn('حذف الكل', {
          cls: 'danger',
          onclick: () => {
            mgrEditingItem = null;
            const curAll = readAllStore();
            delete curAll[key];
            writeAllStore(curAll);
            if (key === loadedPageKey) {
              selectedItem = null;
              history.replace({ strokes: [], pins: [], texts: [], textMarks: [] });
              renderTextMarks([]);
              resizeAndRedraw();
            }
            openManagerModal();
          },
        }));
        pHead.append(pMeta, pActs);
        pageBox.appendChild(pHead);

        const subList = document.createElement('div');
        subList.className = 'draw-mgr-sublist';
        (val.strokes || []).forEach((s, idx) => {
          subList.appendChild(buildManagerItemRow(key, {
            kind: 'stroke',
            id: String(idx),
            color: s.color || '#c0392b',
            title: strokeTypeLabel(s.type),
            sub: `سُمك ${s.width || 3}px`,
            editable: false,
            onDelete: () => mutatePageRecord(key, (rec) => { rec.strokes.splice(idx, 1); }),
          }));
        });
        (val.texts || []).forEach((t) => {
          subList.appendChild(buildManagerItemRow(key, {
            kind: 'text',
            id: t.id,
            color: t.color || '#1f2937',
            title: t.text || 'نص حر',
            sub: `نص حر · ${t.size || 18}px`,
            editable: true,
            editValue: t.text || '',
            onSave: (next) => mutatePageRecord(key, (rec) => {
              const target = rec.texts.find((x) => x.id === t.id);
              if (target) target.text = next;
            }),
            onDelete: () => mutatePageRecord(key, (rec) => {
              rec.texts = rec.texts.filter((x) => x.id !== t.id);
            }),
          }));
        });
        (val.pins || []).forEach((p) => {
          subList.appendChild(buildManagerItemRow(key, {
            kind: 'pin',
            id: p.id,
            color: p.color || '#d97706',
            title: p.text || 'دبوس ملاحظة',
            sub: 'دبوس ملاحظة',
            editable: true,
            editValue: p.text || '',
            onSave: (next) => mutatePageRecord(key, (rec) => {
              const target = rec.pins.find((x) => x.id === p.id);
              if (target) target.text = next;
            }),
            onDelete: () => mutatePageRecord(key, (rec) => {
              rec.pins = rec.pins.filter((x) => x.id !== p.id);
            }),
          }));
        });
        (val.textMarks || []).forEach((m) => {
          subList.appendChild(buildManagerItemRow(key, {
            kind: 'textMark',
            id: m.id,
            color: m.color || '#1e4e3a',
            title: m.quote || textMarkKindLabel(m.kind),
            sub: textMarkKindLabel(m.kind),
            editable: false,
            onDelete: () => mutatePageRecord(key, (rec) => {
              rec.textMarks = rec.textMarks.filter((x) => x.id !== m.id);
            }),
          }));
        });
        if (subList.childElementCount) pageBox.appendChild(subList);
        list.appendChild(pageBox);
      });
    }
    card.append(head, list);
    mgrModal.replaceChildren(card);
    mgrModal.classList.add('on');
  }

  /* ---------- تبديل وضع الرسم ---------- */
  function setDrawActive(on) {
    drawActive = !!on;
    document.body.classList.toggle('alb-draw-mode', drawActive);
    const btn = document.getElementById('pagerDrawBtn');
    if (btn) {
      btn.classList.toggle('active', drawActive);
      btn.setAttribute('aria-pressed', String(drawActive));
    }
    buildToolbar();
    toolbar.classList.toggle('on', drawActive);
    if (drawActive) {
      document.body.classList.remove('hidebar');
      loadCurrentPage(true);
      setTool(tool);
    } else {
      selectedItem = null;
      editingPinId = null;
      editingTextId = null;
      pinInputRow?.classList.remove('on');
      textInputRow?.classList.remove('on');
      syncSelectedHighlight();
      syncSelectedBar(history.getState());
    }
    const ovFn = typeof syncOverlayState === 'function' ? syncOverlayState : globalThis.syncOverlayState;
    if (typeof ovFn === 'function') ovFn();
  }

  /* ---------- حقن زر الرسم داخل شريط .pager ---------- */
  function injectPagerButton() {
    const pager = document.querySelector('#v-reader .pager');
    if (!pager || document.getElementById('pagerDrawBtn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'pagerDrawBtn';
    btn.className = 'ib';
    btn.title = 'أدوات الرسم والتعليق';
    btn.setAttribute('aria-label', 'أدوات الرسم والتعليق');
    btn.setAttribute('aria-pressed', 'false');
    const penSvg = 'M12 20h9M16.5 3.5a2.1 2.1 0 113 3L7 19l-4 1 1-4L16.5 3.5z';
    btn.style.setProperty(
      '--i',
      `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='#000' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'><path d='${penSvg}'/></svg>`)}")`
    );
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setDrawActive(!drawActive);
    });
    const rsBtn = document.getElementById('openRSBtn');
    if (rsBtn) rsBtn.before(btn);
    else pager.appendChild(btn);
  }

  /* ---------- المراقبة والمزامنة مع تبديل الصفحات ---------- */
  function startObservers() {
    injectPagerButton();
    const pb = document.getElementById('pageBody');
    if (pb && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => {
        if (isMutatingTextMarks) return;
        if (!pb.querySelector('#pageDrawLayer')) {
          ensureLayer();
          loadCurrentPage(true);
        } else {
          loadCurrentPage(false);
        }
      }).observe(pb, { childList: true });
    }
    const readerSec = document.getElementById('v-reader');
    if (readerSec && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => {
        if (!document.body.classList.contains('reading-book') && drawActive) {
          setDrawActive(false);
        }
      }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (mgrModal?.classList.contains('on')) {
          mgrEditingItem = null;
          mgrModal.classList.remove('on');
          return;
        }
        if (pinInputRow?.classList.contains('on')) {
          editingPinId = null;
          pendingPinCoords = null;
          pinInputRow.classList.remove('on');
          return;
        }
        if (textInputRow?.classList.contains('on')) {
          editingTextId = null;
          pendingTextCoords = null;
          textInputRow.classList.remove('on');
          return;
        }
        if (drawActive) { setDrawActive(false); }
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObservers);
  else startObservers();

  globalThis.MaktabatunaDraw = {
    open: () => setDrawActive(true),
    close: () => setDrawActive(false),
    toggle: () => setDrawActive(!drawActive),
    setTool,
    openManager: openManagerModal,
    reloadPage: () => loadCurrentPage(true),
    applyQuickTextStyle,
    getState: () => history.getState(),
    isActive: () => drawActive,
  };
})();
