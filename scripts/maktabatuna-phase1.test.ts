import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

const FnEngine = require(path.join(ROOT, 'public/maktabatuna/js/19-footnote-engine.js'));
(globalThis as any).MaktabatunaFootnoteEngine = FnEngine;
const DocModel = require(path.join(ROOT, 'public/maktabatuna/js/23-ocr-document-model.js'));
(globalThis as any).MaktabatunaDocModel = DocModel;
const Ocr = require(path.join(ROOT, 'public/maktabatuna/js/22-ocr-coordinator.js'));
const Ar = require(path.join(ROOT, 'public/maktabatuna/js/tts/tts-arabic-text.js'));
(globalThis as any).MaktabatunaTTSArabic = Ar;
const Chunker = require(path.join(ROOT, 'public/maktabatuna/js/tts/tts-chunker.js'));
(globalThis as any).MaktabatunaTTSChunker = Chunker;
const Catt = require(path.join(ROOT, 'public/maktabatuna/js/tts/tts-catt.js'));
const Engine = require(path.join(ROOT, 'public/maktabatuna/js/tts/tts-engine.js'));
const Player = require(path.join(ROOT, 'public/maktabatuna/js/tts/tts-player.js'));

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/* ==================== PHASE 1A: FOOTNOTES + OCR + TTS ==================== */

test('Phase 1A: buildPageDocument attaches single-pass fnAnalysis and buildTtsSafeBodyText supports footnotesOnly', () => {
  const doc = DocModel.buildPageDocument(
    {
      bookKey: 'ocr:test',
      pageNo: 3,
      imageWidth: 1000,
      imageHeight: 1400,
      lines: [
        { id: 'h1', text: 'باب البيوع', x0: 250, y0: 100, x1: 750, y1: 146, confidence: 0.96 },
        { id: 'p1', text: 'اعلم أن البيع الصحيح لا يتم إلا بتراضي الطرفين (١).', x0: 100, y0: 230, x1: 900, y1: 262, confidence: 0.95 },
        { id: 'fn1', text: '(١) انظر المغني لابن قدامة، الجزء الرابع.', x0: 100, y0: 1180, x1: 900, y1: 1202, confidence: 0.92 },
        { id: 'fn2', text: 'صفحة مائة واثنين بتحقيق التركي.', x0: 100, y0: 1210, x1: 900, y1: 1232, confidence: 0.91 },
      ],
      rules: [{ x0: 100, y0: 1150, x1: 900, y1: 1153 }],
    },
    { useFootnoteEngine: true, detectMarginalia: false, excludeChrome: true },
  );

  assert.ok(doc.fnAnalysis, 'doc.fnAnalysis must be attached directly by buildPageDocument');
  assert.equal(doc.fnAnalysis.hasFootnotes, true);
  assert.equal(doc.fnAnalysis.items.length, 1, 'Multi-line footnote must be grouped into one item');

  const bodyOnly = DocModel.buildTtsSafeBodyText(doc);
  assert.match(bodyOnly, /تراضي الطرفين/);
  assert.doesNotMatch(bodyOnly, /المغني لابن قدامة/);

  const fnOnly = DocModel.buildTtsSafeBodyText(doc, { footnotesOnly: true });
  assert.doesNotMatch(fnOnly, /باب البيوع/);
  assert.doesNotMatch(fnOnly, /تراضي الطرفين/);
  assert.match(fnOnly, /المغني لابن قدامة/);
  assert.match(fnOnly, /بتحقيق التركي/);
});

test('Phase 1A: chunkPage reuses preAnalyzed and skips analyzePageText when skipFootnoteAnalysis is true', () => {
  const pageText = [
    'هذا نص المتن الرئيسي وفيه إحالة واضحة (١).',
    '──────────',
    '(١) هذه حاشية موثقة ومربوطة بالمتن.',
  ].join('\n');

  let calls = 0;
  const spyEngine = {
    analyzePageText(t: string) {
      calls++;
      return FnEngine.analyzePageText(t);
    },
    applyManualOverride: FnEngine.applyManualOverride,
  };

  // Pre-analyze once outside chunker
  const pre = FnEngine.analyzePageText(pageText);
  const chunks = Chunker.chunkPage(pageText, 5, { footnoteEngine: spyEngine, preAnalyzed: pre });
  assert.equal(calls, 0, 'chunkPage must NOT re-run analyzePageText when preAnalyzed is supplied');
  assert.ok(chunks.some((c: any) => c.kind === 'body'));
  assert.ok(chunks.some((c: any) => c.kind === 'footnote' && c.text.includes('حاشية موثقة')));

  // Footnotes-only with skipFootnoteAnalysis
  const fnChunks = Chunker.chunkPage('(١) حاشية أولى.\n(٢) حاشية ثانية.', 5, {
    footnoteEngine: spyEngine,
    footnotesOnly: true,
    skipFootnoteAnalysis: true,
    defaultKind: 'footnote',
  });
  assert.equal(calls, 0, 'footnotesOnly + skipFootnoteAnalysis must NOT call analyzePageText');
  assert.equal(fnChunks.length, 2);
  assert.ok(fnChunks.every((c: any) => c.kind === 'footnote'));
});

test('Phase 1A: chunkPage respects FootnoteStore manual overrides (no_footnotes & custom split)', () => {
  const raw = [
    'السطر الأول من المتن الواضح.',
    'السطر الثاني من المتن الواضح.',
    '──────────',
    '(١) حاشية مفصولة تلقائياً.',
  ].join('\n');

  // Override 1: no_footnotes -> keep everything in body, zero footnote chunks
  const fakeStoreNoFn = {
    getOverride: (bk: string, pg: number) => (bk === 'book:1' && pg === 7 ? { action: 'no_footnotes' } : null),
  };
  const chNoFn = Chunker.chunkPage(raw, 7, {
    bookKey: 'book:1',
    footnoteEngine: FnEngine,
    footnoteStore: fakeStoreNoFn,
  });
  assert.equal(chNoFn.filter((c: any) => c.kind === 'footnote').length, 0);
  assert.ok(chNoFn.some((c: any) => c.text.includes('حاشية مفصولة تلقائياً')));

  // Override 2: custom splitLine + custom items -> footnote reflects manual edit
  const customOv = {
    action: 'manual_split',
    splitLine: 2,
    items: [{ label: '١', text: '(١) نص الحاشية المعدل يدوياً من المستخدم.' }],
  };
  const chManual = Chunker.chunkPage(raw, 7, {
    footnoteEngine: FnEngine,
    footnoteOverride: customOv,
  });
  const fnList = chManual.filter((c: any) => c.kind === 'footnote');
  assert.equal(fnList.length, 1);
  assert.match(fnList[0].text, /المعدل يدوياً من المستخدم/);
});

test('Phase 1A: MaktabatunaOcr.getTtsFootnotesText & getTtsBodyText work on OCR pages and honor FootnoteStore overrides', async () => {
  const origBridge = (globalThis as any).MaktabatunaAndroidBridge;
  const origStore = (globalThis as any).MaktabatunaFootnoteStore;
  const pageData = {
    found: true,
    bookKey: 'ocr:book1',
    pageNo: 2,
    isUserEdited: false,
    rawText: 'فقرة المتن (١)\n──────────\n(١) حاشية الصفحة الثانية.',
    effectiveText: 'فقرة المتن (١)\n──────────\n(١) حاشية الصفحة الثانية.',
    imageWidth: 1000,
    imageHeight: 1400,
    blocks: [
      { text: 'فقرة المتن الأولى في كتاب التراث الإسلامي (١).', x0: 100, y0: 200, x1: 900, y1: 232, avgConfidence: 0.94 },
      { text: '(١) حاشية الصفحة الثانية الموثقة.', x0: 100, y0: 1200, x1: 900, y1: 1222, avgConfidence: 0.91 },
    ],
    rules: [{ x0: 100, y0: 1170, x1: 900, y1: 1173 }],
  };
  (globalThis as any).MaktabatunaAndroidBridge = {
    isAndroidNative: () => true,
    ocr: {
      isAvailable: () => true,
      getStatus: async () => ({ ready: true }),
      getPageResult: async () => pageData,
    },
  };
  (globalThis as any).MaktabatunaFootnoteStore = { getOverride: () => null };

  try {
    const bodyTxt = await Ocr.getTtsBodyText('ocr:book1', 2);
    const fnTxt = await Ocr.getTtsFootnotesText('ocr:book1', 2);
    assert.match(bodyTxt || '', /فقرة المتن الأولى/);
    assert.doesNotMatch(bodyTxt || '', /حاشية الصفحة الثانية/);
    assert.match(fnTxt || '', /حاشية الصفحة الثانية الموثقة/);
    assert.doesNotMatch(fnTxt || '', /فقرة المتن الأولى/);

    // Now simulate a manual FootnoteStore override overriding automatic OCR split
    (globalThis as any).MaktabatunaFootnoteStore = {
      getOverride: (bk: string, pg: number) =>
        bk === 'ocr:book1' && pg === 2
          ? { action: 'manual_split', splitLine: 1, items: [{ label: '١', text: '(١) حاشية يدوية مخصصة.' }] }
          : null,
    };
    const fnOverride = await Ocr.getTtsFootnotesText('ocr:book1', 2);
    assert.match(fnOverride || '', /حاشية يدوية مخصصة/);
  } finally {
    if (origBridge === undefined) delete (globalThis as any).MaktabatunaAndroidBridge;
    else (globalThis as any).MaktabatunaAndroidBridge = origBridge;
    if (origStore === undefined) delete (globalThis as any).MaktabatunaFootnoteStore;
    else (globalThis as any).MaktabatunaFootnoteStore = origStore;
  }
});

test('Phase 1A: TTSPlayer.loadSession forwards footnotesOnly & skipFootnoteAnalysis cleanly', async () => {
  const total = await Player.loadSession({
    bookKey: 'ocr:book1',
    bookTitle: 'اختبار (الهوامش)',
    pageNum: 2,
    pageNums: [2],
    scope: 'page',
    rawText: '(١) الهامش الأول فقط.\n(٢) الهامش الثاني فقط.',
    footnotesOnly: true,
    skipFootnoteAnalysis: true,
    defaultKind: 'footnote',
    overrides: { skipFootnotes: false, skipHeadings: false },
  });
  assert.equal(total, 2);
  const snap = Player.getSnapshot();
  assert.equal(snap.currentChunk?.kind, 'footnote');
  assert.match(snap.currentChunk?.text || '', /الهامش الأول فقط/);
});

/* ==================== PHASE 1B: MEMORY MANAGEMENT ==================== */

test('Phase 1B: CATT disposeIfIdle respects busy state and minIdleMs, and unloads cleanly when idle', async () => {
  let encReleased = 0;
  let decReleased = 0;
  let releaseGate!: () => void;
  let gateActive = false;

  const mockOrt = {
    Tensor: class {
      type: string;
      data: any;
      dims: number[];
      constructor(type: string, data: any, dims: number[]) {
        this.type = type;
        this.data = data;
        this.dims = dims;
      }
      dispose() {}
    },
    InferenceSession: {
      create: async (url: string) => {
        if (url.includes('encoder')) {
          return {
            outputNames: ['enc'],
            run: async () => {
              if (gateActive) {
                await new Promise<void>((res) => { releaseGate = res; });
              }
              return { enc: new mockOrt.Tensor('float32', new Float32Array(4), [1, 1, 4]) };
            },
            release: async () => { encReleased++; },
          };
        }
        return {
          outputNames: ['logits'],
          run: async () => ({ logits: new mockOrt.Tensor('float32', new Float32Array(19 * 4), [1, 4, 19]) }),
          release: async () => { decReleased++; },
        };
      },
    },
  };

  await Catt.ensureLoaded(mockOrt, './fake');
  assert.equal(Catt.isLoaded(), true);
  assert.equal(Catt.isBusy(), false);

  // Recently used -> should NOT unload if minIdleMs > idleFor
  const recentRes = await Catt.disposeIfIdle({ minIdleMs: 60_000 });
  assert.equal(recentRes.disposed, false);
  assert.equal(recentRes.reason, 'recently_used');
  assert.equal(Catt.isLoaded(), true);

  // Busy during active diacritizePhrases -> MUST NOT unload!
  gateActive = true;
  const runPromise = Catt.diacritizePhrases(mockOrt, ['مرحبا بكم']);
  await sleep(15);
  assert.equal(Catt.isBusy(), true);
  const busyRes = await Catt.disposeIfIdle({ minIdleMs: 0, clearCache: true });
  assert.equal(busyRes.disposed, false);
  assert.equal(busyRes.reason, 'busy');
  assert.equal(Catt.isLoaded(), true);
  assert.equal(encReleased, 0);

  releaseGate();
  await runPromise;
  gateActive = false;
  assert.equal(Catt.isBusy(), false);

  // Now idle -> MUST unload both encoder & decoder cleanly
  const unloadRes = await Catt.disposeIfIdle({ minIdleMs: 0, clearCache: true });
  assert.equal(unloadRes.disposed, true);
  assert.equal(unloadRes.reason, 'unloaded');
  assert.equal(Catt.isLoaded(), false);
  assert.equal(encReleased, 1);
  assert.equal(decReleased, 1);
});

test('Phase 1B: TTSEngine disposeIfIdle guards active synthesize and allows cattOnly eviction', async () => {
  const origOrt = (globalThis as any).ort;
  const origFetch = (globalThis as any).fetch;
  const origCatt = (globalThis as any).MaktabatunaTTSCatt;

  let ttsReleased = 0;
  let cattUnloadCalls = 0;
  let gateRelease!: () => void;
  let holdRun = false;

  const mockOrt: any = {
    env: { wasm: { wasmPaths: '', numThreads: 1, proxy: false } },
    Tensor: class {
      type: string;
      data: any;
      dims: number[];
      constructor(type: string, data: any, dims: number[]) {
        this.type = type;
        this.data = data;
        this.dims = dims;
      }
      dispose() {}
    },
    InferenceSession: {
      create: async () => ({
        outputNames: ['audio', 'dur'],
        run: async () => {
          if (holdRun) {
            await new Promise<void>((res) => { gateRelease = res; });
          }
          return {
            audio: new mockOrt.Tensor('float32', new Float32Array(240), [1, 240]),
            dur: new mockOrt.Tensor('float32', new Float32Array(4), [1, 4]),
          };
        },
        release: async () => { ttsReleased++; },
      }),
    },
  };

  (globalThis as any).ort = mockOrt;
  (globalThis as any).location = { href: 'http://localhost:3000/maktabatuna.modular.html' };
  (globalThis as any).fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ voices: [], files: [], totalBytes: 129074553 }),
  });
  (globalThis as any).MaktabatunaTTSCatt = {
    checkAvailability: async () => false,
    disposeIfIdle: async () => {
      cattUnloadCalls++;
      return { disposed: true, reason: 'unloaded' };
    },
    dispose: async () => {},
    getStats: () => ({ loaded: false, busy: false, available: false, loadMs: 0, cacheSize: 0 }),
  };

  try {
    await Engine.ensureLoaded();
    assert.equal(Engine.getStatus().loaded, true);

    // cattOnly evicts CATT without touching warm TTS session
    const cattOnlyRes = await Engine.disposeIfIdle({ cattOnly: true, minIdleMs: 0 });
    assert.equal(cattOnlyRes.ttsDisposed, false);
    assert.equal(cattOnlyRes.reason, 'catt_only');
    assert.equal(cattUnloadCalls, 1);
    assert.equal(Engine.getStatus().loaded, true);

    // Busy synthesize -> TTS MUST NOT be released
    holdRun = true;
    const synthP = Engine.synthesize('مرحبا بالعالم', { useCatt: false });
    await sleep(15);
    assert.equal(Engine.isBusy(), true);
    const busyRes = await Engine.disposeIfIdle({ minIdleMs: 0 });
    assert.equal(busyRes.ttsDisposed, false);
    assert.equal(busyRes.reason, 'busy');
    assert.equal(ttsReleased, 0);

    gateRelease();
    await synthP;
    holdRun = false;
    assert.equal(Engine.isBusy(), false);

    // Idle -> releases TTS cleanly
    const idleRes = await Engine.disposeIfIdle({ minIdleMs: 0 });
    assert.equal(idleRes.ttsDisposed, true);
    assert.equal(Engine.getStatus().loaded, false);
    assert.equal(ttsReleased, 1);
  } finally {
    (globalThis as any).ort = origOrt;
    (globalThis as any).fetch = origFetch;
    if (origCatt === undefined) delete (globalThis as any).MaktabatunaTTSCatt;
    else (globalThis as any).MaktabatunaTTSCatt = origCatt;
  }
});

test('Phase 1B: TTSPlayer.trimMemory coordinates PCM eviction and idle engine unloading safely', async () => {
  const origEng = (globalThis as any).MaktabatunaTTSEngine;
  const calls: any[] = [];
  (globalThis as any).MaktabatunaTTSEngine = {
    disposeIfIdle: async (opts: any) => {
      calls.push(opts);
      return { ttsDisposed: !opts.cattOnly, catt: { disposed: true, reason: 'unloaded' } };
    },
    dispose: async () => {},
  };

  try {
    assert.equal(Player.isActive(), false);
    const res = await Player.trimMemory({ aggressive: true });
    assert.equal(res.active, false);
    assert.equal(res.ttsDisposed, true);
    assert.equal(res.cattDisposed, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cattOnly, false);
  } finally {
    if (origEng === undefined) delete (globalThis as any).MaktabatunaTTSEngine;
    else (globalThis as any).MaktabatunaTTSEngine = origEng;
  }
});
