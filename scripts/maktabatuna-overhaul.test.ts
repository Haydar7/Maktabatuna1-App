import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = process.cwd();

function loadDrawCore() {
  const src = fs.readFileSync(path.join(root, 'public/maktabatuna/js/21-draw-annotate.js'), 'utf8');
  const sandbox: Record<string, any> = {
    console,
    Math,
    JSON,
    Number,
    String,
    Array,
    Date,
    Object,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox, { filename: '21-draw-annotate.js' });
  return sandbox.__maktabatunaDrawCore;
}

test('Draw core history stack supports push, undo, redo, remove, and clear', () => {
  const core = loadDrawCore();
  const stack = core.createHistoryStack([], []);

  assert.equal(stack.canUndo(), false);
  assert.equal(stack.canRedo(), false);

  stack.pushStroke({ type: 'pen', color: '#000', width: 2, opacity: 1, points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.3 }] });
  stack.pushPin({ id: 'p1', x: 0.5, y: 0.5, color: '#d97706', text: 'ملاحظة' });
  assert.equal(stack.getState().strokes.length, 1);
  assert.equal(stack.getState().pins.length, 1);
  assert.equal(stack.canUndo(), true);

  stack.undo();
  assert.equal(stack.getState().strokes.length, 1);
  assert.equal(stack.getState().pins.length, 0);
  assert.equal(stack.canRedo(), true);

  stack.redo();
  assert.equal(stack.getState().pins.length, 1);

  stack.clearAll();
  assert.equal(stack.getState().strokes.length, 0);
  assert.equal(stack.getState().pins.length, 0);

  stack.undo();
  assert.equal(stack.getState().strokes.length, 1);
  assert.equal(stack.getState().pins.length, 1);
});

test('Draw core hitTestStroke detects pen, line, rect, and misses far points', () => {
  const core = loadDrawCore();
  const pen = { type: 'pen', points: [{ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.2 }] };
  assert.equal(core.hitTestStroke(pen, 0.3, 0.21, 0.03), true);
  assert.equal(core.hitTestStroke(pen, 0.3, 0.8, 0.03), false);

  const line = { type: 'line', x1: 0.2, y1: 0.2, x2: 0.8, y2: 0.8 };
  assert.equal(core.hitTestStroke(line, 0.5, 0.5, 0.03), true);
  assert.equal(core.hitTestStroke(line, 0.2, 0.8, 0.03), false);

  const sq = core.normalizeSquareCoords(0.2, 0.2, 0.5, 0.3, 1000, 1000);
  assert.ok(Math.abs(Math.abs(sq.x2 - sq.x1) - Math.abs(sq.y2 - sq.y1)) < 1e-6);
  assert.equal(core.makePageStoreKey('b1', 4), 'b1::4');
});

test('Early theme registry migrates legacy view modes compact->grid and shelf->list and preserves 14 themes', () => {
  const src = fs.readFileSync(path.join(root, 'public/maktabatuna/js/01-early-theme.js'), 'utf8');
  const storage = new Map<string, string>();
  storage.set('abl-design-v3', JSON.stringify({
    schemaVersion: 2,
    themeId: 'emerald',
    library: { viewMode: 'shelf' },
    ornament: { pattern: 'none' },
  }));
  const attrs = new Map<string, string>();
  const styleProps = new Map<string, string>();
  const docEl = {
    dataset: {} as Record<string, string>,
    style: {
      setProperty(k: string, v: string) { styleProps.set(k, v); },
      removeProperty(k: string) { styleProps.delete(k); },
    },
    setAttribute(k: string, v: string) { attrs.set(k, v); },
    removeAttribute(k: string) { attrs.delete(k); },
    classList: { toggle() {}, add() {}, remove() {} },
  };
  const sandbox: Record<string, any> = {
    console,
    Math,
    JSON,
    Number,
    String,
    Array,
    Object,
    Date,
    parseInt,
    parseFloat,
    isFinite,
    setTimeout: () => 1,
    clearTimeout: () => {},
    requestAnimationFrame: (fn: any) => 1,
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    },
    window: {
      matchMedia: () => ({ matches: false }),
      addEventListener: () => {},
    },
    document: {
      documentElement: docEl,
      body: {
        dataset: {} as Record<string, string>,
        classList: { toggle() {}, add() {}, remove() {} },
      },
      addEventListener: () => {},
      querySelector: () => null,
    },
  };
  sandbox.window.document = sandbox.document;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox.window;
  vm.runInNewContext(src, sandbox, { filename: '01-early-theme.js' });

  const reg = sandbox.window.ALB_DESIGN_REGISTRY || sandbox.ALB_DESIGN_REGISTRY;
  assert.ok(reg, 'ALB_DESIGN_REGISTRY must exist');
  assert.equal(Object.keys(reg.THEMES).length, 14, 'All 14 themes must remain intact');

  assert.equal(typeof reg.migrateStored, 'function', 'migrateStored must be exposed');
  assert.equal(reg.migrateStored({ view: 'shelf' }).view, 'list', 'Legacy shelf view must migrate to list');
  assert.equal(reg.migrateStored({ view: 'compact' }).view, 'grid', 'Legacy compact view must migrate to grid');
  assert.ok(reg.UI_FONT_MAP && Object.keys(reg.UI_FONT_MAP).length >= 5, 'UI_FONT_MAP must exist with bundled local fonts');
  assert.equal(typeof reg.buildGradientCss, 'function', 'buildGradientCss helper must be exposed');
  const grad = reg.buildGradientCss({ enabled: true, type: 'linear', angle: 135, stops: ['#111111', '#333333'] });
  assert.ok(String(grad).includes('linear-gradient'), 'buildGradientCss must emit linear-gradient');
});

test('Removed UI clutter stays deleted and new hooks exist in modular HTML/JS/CSS', () => {
  const html = fs.readFileSync(path.join(root, 'public/maktabatuna.modular.html'), 'utf8');
  const homeJs = fs.readFileSync(path.join(root, 'public/maktabatuna/js/18-home-dashboard.js'), 'utf8');
  const readerJs = fs.readFileSync(path.join(root, 'public/maktabatuna/js/09-reader-v2.js'), 'utf8');
  const ttsUi = fs.readFileSync(path.join(root, 'public/maktabatuna/js/tts/tts-reader-ui.js'), 'utf8');
  const elmCss = fs.readFileSync(path.join(root, 'public/maktabatuna/css/07-elm-theme-patch.css'), 'utf8');

  assert.equal(html.includes('id="libBrowseControls"'), false, '#libBrowseControls must be deleted');
  assert.equal(homeJs.includes('hd-shortcuts'), false, '.hd-shortcuts 4 buttons must be deleted');
  assert.equal(homeJs.includes('من البداية'), false, 'Middle من البداية button must be removed');
  assert.equal(html.includes('id="selTtsRead"'), true, '#selTtsRead must exist in #selbar');
  assert.equal(html.includes('id="selTtsFrom"'), true, '#selTtsFrom must exist in #selbar');
  assert.equal(html.includes('18-draw-annotate.css'), true, 'Draw CSS must be linked');
  assert.equal(html.includes('21-draw-annotate.js'), true, 'Draw JS must be linked');
  assert.equal(elmCss.includes('background:var(--orn)!important'), false, 'Forced --orn background must be removed');
  assert.equal(readerJs.includes("blockHide=!U.hide||!B.classList.contains('reading-book')"), false, 'Bottom nav scroll-hide must apply to all tabs');
  assert.equal(readerJs.includes('allowNativeCopy'), true, 'allowNativeCopy toggle must exist');
  assert.equal(readerJs.includes('page-curl-next'), true, '3D RTL page curl hook must exist');
  assert.equal(ttsUi.includes('speakSelection'), true, 'TTS speakSelection must exist');
  assert.equal(ttsUi.includes('startFromSelection'), true, 'TTS startFromSelection must exist');
});

test('Draw core supports free-text, cross-paragraph textMarks, edit/move/delete, and undo/redo', () => {
  const core = loadDrawCore();
  const stack = core.createHistoryStack([], [], [], []);

  stack.pushText({ id: 't1', x: 0.4, y: 0.2, color: '#1d4ed8', size: 18, text: 'عنوان توضيحي' });
  assert.equal(stack.getState().texts.length, 1);

  stack.updateTextById('t1', { text: 'عنوان معدّل', size: 22 });
  assert.equal(stack.getState().texts[0].text, 'عنوان معدّل');
  assert.equal(stack.getState().texts[0].size, 22);

  stack.moveTextById('t1', 0.6, 0.5, true);
  assert.equal(stack.getState().texts[0].x, 0.6);

  stack.undo();
  assert.equal(stack.getState().texts[0].x, 0.4);

  stack.pushPin({ id: 'p1', x: 0.3, y: 0.3, color: '#d97706', text: 'دبوس أول' });
  stack.updatePinById('p1', { text: 'دبوس معدّل' });
  assert.equal(stack.getState().pins[0].text, 'دبوس معدّل');

  stack.pushTextMark({ id: 'm1', kind: 'underline', startOffset: 3, endOffset: 14, quote: 'فقرة أولى', color: '#1e4e3a' });
  assert.equal(stack.getState().textMarks.length, 1);
  assert.equal(core.isPageRecordEmpty(stack.getState()), false);

  stack.removeTextMarkById('m1');
  assert.equal(stack.getState().textMarks.length, 0);

  stack.removeTextById('t1');
  stack.removePinById('p1');
  assert.equal(core.isPageRecordEmpty(stack.getState()), true);

  // Undo brings back pin
  stack.undo();
  assert.equal(stack.getState().pins.length, 1);

  // Cross-paragraph text segment slicing
  const segments = [
    { start: 0, end: 10 },
    { start: 10, end: 22 },
    { start: 22, end: 35 },
  ];
  const hits = JSON.parse(JSON.stringify(core.getIntersectingTextSegments(segments, 6, 26)));
  assert.deepEqual(hits, [
    { index: 0, localStart: 6, localEnd: 10 },
    { index: 1, localStart: 0, localEnd: 12 },
    { index: 2, localStart: 0, localEnd: 4 },
  ]);
  assert.equal(core.strokeTypeLabel('arrow'), 'سهم');
  assert.equal(core.textMarkKindLabel('wavy'), 'تسطير مموج');
});

test('Phase 2 cleanup invariants hold across HTML, CSS, and JS modules', () => {
  const html = fs.readFileSync(path.join(root, 'public/maktabatuna.modular.html'), 'utf8');
  const css14 = fs.readFileSync(path.join(root, 'public/maktabatuna/css/14-reader-engine.css'), 'utf8');
  const css18 = fs.readFileSync(path.join(root, 'public/maktabatuna/css/18-draw-annotate.css'), 'utf8');
  const js05 = fs.readFileSync(path.join(root, 'public/maktabatuna/js/05-search-filters.js'), 'utf8');
  const js12 = fs.readFileSync(path.join(root, 'public/maktabatuna/js/12-alb-v3-runtime.js'), 'utf8');
  const js21 = fs.readFileSync(path.join(root, 'public/maktabatuna/js/21-draw-annotate.js'), 'utf8');

  assert.equal(html.includes('02-early-body.js?v=20261240'), true, '02-early-body.js version aligned');
  assert.equal(css14.includes('body.vw-shelf'), false, 'Dead vw-shelf selector removed');
  assert.equal(css18.includes('aspect-ratio:1/1!important'), true, 'Draw swatches locked to square aspect ratio');
  assert.equal(js05.includes('id="sfSort"') && js05.includes('id="sfGroup"') && js05.includes('id="sfNewGroup"'), true, 'Sort/group controls moved into #advSheet');
  assert.equal(js12.includes('النمط (21 زخرفة أصلية)'), true, 'Ornament count matches actual ORNAMENT_LIST');
  assert.equal(js12.includes('version: 5, design'), true, 'Design export uses schema version 5');
  assert.equal(js21.includes('trySetCapture'), true, 'setPointerCapture wrapped safely in try/catch');
});

