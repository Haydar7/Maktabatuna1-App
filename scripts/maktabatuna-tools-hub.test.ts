import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { PDFDocument, degrees } from 'pdf-lib';
import * as fflate from 'fflate';

const ROOT = process.cwd();
const loadScript = (relPath: string, sandbox: Record<string, unknown>) => {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: relPath });
};

function makeSandbox() {
  const store = new Map<string, string>();
  const mockLS = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); }
  };
  const sandbox: Record<string, unknown> = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    JSON,
    Error,
    Uint8Array,
    ArrayBuffer,
    Blob,
    TextEncoder,
    TextDecoder,
    AbortController,
    localStorage: mockLS,
    Promise,
    setTimeout,
    clearTimeout,
    globalThis: undefined as unknown
  };
  sandbox.globalThis = sandbox;
  loadScript('public/maktabatuna/js/tools/tool-registry.js', sandbox);
  loadScript('public/maktabatuna/js/tools/tool-pipeline.js', sandbox);
  loadScript('public/maktabatuna/js/tools/knowledge-engine.js', sandbox);
  return sandbox as {
    MaktabatunaToolRegistry: any;
    MaktabatunaToolPipeline: any;
    MaktabatunaKnowledgeEngine: any;
  };
}

test('tool-registry integrity and 7-source coverage inventory', () => {
  const { MaktabatunaToolRegistry: R } = makeSandbox();
  assert.equal(R.REFERENCE_SOURCES.length, 7, 'Must include all 7 reference sources');
  assert.ok(R.TOOLS.length >= 30, 'Must expose full unified toolset');

  const ids = new Set<string>();
  const catIds = new Set(R.CATEGORIES.map((c: any) => c.id));
  for (const t of R.TOOLS) {
    assert.ok(!ids.has(t.id), `Duplicate tool id: ${t.id}`);
    ids.add(t.id);
    assert.ok(catIds.has(t.category), `Unknown category ${t.category} for ${t.id}`);
    assert.ok(t.title && t.short && t.engine, `Incomplete metadata for ${t.id}`);
  }

  for (const t of R.TOOLS) {
    for (const nxt of t.nextTools || []) {
      assert.ok(ids.has(nxt), `Tool ${t.id} points to missing nextTool: ${nxt}`);
    }
  }

  for (const wf of R.WORKFLOWS) {
    assert.ok(wf.steps.length >= 2, `Workflow ${wf.id} must have >= 2 steps`);
    for (const st of wf.steps) {
      assert.ok(ids.has(st), `Workflow ${wf.id} points to missing tool: ${st}`);
    }
  }

  const validStatuses = new Set(['implemented', 'enhanced', 'pre_existing', 'partial', 'deferred_ai', 'unsupported_offline']);
  for (const it of R.REFERENCE_INVENTORY) {
    assert.ok(validStatuses.has(it.status), `Invalid inventory status: ${it.status}`);
    if (it.target) {
      assert.ok(ids.has(it.target), `Inventory item ${it.src}#${it.num} (${it.name}) points to missing tool: ${it.target}`);
    }
  }

  const cov = R.getCoverageSummary();
  assert.equal(cov.total, R.REFERENCE_INVENTORY.length);
  assert.ok(cov.implemented + cov.enhanced + cov.pre_existing > 40);
  console.log('REGISTRY_SUMMARY', JSON.stringify({
    tools: R.TOOLS.length,
    categories: R.CATEGORIES.length,
    workflows: R.WORKFLOWS.length,
    coverage: cov
  }));
});

test('tool-pipeline security sanitization and magic bytes checks', () => {
  const { MaktabatunaToolPipeline: P } = makeSandbox();

  // Path Traversal & forbidden chars
  const clean = P.sanitizeFileName('../../../etc/passwd<script>.txt', 'pdf');
  assert.ok(!clean.includes('..') && !clean.includes('/') && !clean.includes('\\') && !clean.includes('<'));
  assert.ok(clean.endsWith('.pdf'));

  assert.equal(P.stripExt('book.v2.pdf'), 'book.v2');
  assert.equal(P.stripExt('noext'), 'noext');

  // Empty file
  assert.equal(P.verifyMagicBytes(new Uint8Array(0), 'a.pdf').ok, false);

  // Disguised PE executable (.exe renamed to .pdf)
  const pe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
  const peRes = P.verifyMagicBytes(pe, 'evil.pdf');
  assert.equal(peRes.ok, false);
  assert.equal(peRes.reason, 'EXECUTABLE_BLOCKED');

  // Disguised ELF executable
  const elf = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01]);
  assert.equal(P.verifyMagicBytes(elf, 'evil.png').reason, 'EXECUTABLE_BLOCKED');

  // Valid PDF header
  const pdf = new TextEncoder().encode('%PDF-1.7\n...');
  assert.equal(P.verifyMagicBytes(pdf, 'book.pdf').ok, true);

  // ZIP container allowed for docx/epub/odt
  const zipHdr = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  assert.equal(P.verifyMagicBytes(zipHdr, 'doc.docx').ok, true);
  assert.equal(P.verifyMagicBytes(zipHdr, 'book.epub').ok, true);
});

test('tool-pipeline page ranges, split groups, and RTL/LTR booklet imposition', () => {
  const { MaktabatunaToolPipeline: P } = makeSandbox();

  const norm = (x: any) => JSON.parse(JSON.stringify(x));
  // Arabic-Indic digits + reversed range + deduplication
  assert.deepEqual(norm(P.parsePageRanges('١-٣, 5, 4-2', 6)), [1, 2, 3, 5, 4]);
  assert.deepEqual(norm(P.parsePageRanges('odd', 6)), [1, 3, 5]);
  assert.deepEqual(norm(P.parsePageRanges('even', 6)), [2, 4, 6]);
  assert.deepEqual(norm(P.parsePageRanges('', 4)), [1, 2, 3, 4]);

  assert.deepEqual(norm(P.splitGroups(5, 'every', '2').map((g: any) => g.pages)), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(norm(P.splitGroups(4, 'parity', '').map((g: any) => g.pages)), [[1, 3], [2, 4]]);
  assert.deepEqual(norm(P.splitGroups(5, 'ranges', '1-2; 3-4').map((g: any) => g.pages)), [[1, 2], [3, 4]]);

  // Booklet (saddle-stitch) for 4 pages: front/back pairs
  const rtl = P.computeBookletPairs(4, true);
  const ltr = P.computeBookletPairs(4, false);
  assert.equal(rtl.length, 2);
  assert.equal(ltr.length, 2);
  // Every page 1..4 must appear exactly once across both sheets
  const seenRtl = norm(rtl.flatMap((s: any) => [s.left, s.right]).sort((a: number, b: number) => a - b));
  assert.deepEqual(seenRtl, [1, 2, 3, 4]);
});

test('tool-pipeline diff, Arabic text transform, citations, and extractive analysis', () => {
  const { MaktabatunaToolPipeline: P } = makeSandbox();

  const eq = P.diffLines('سطر واحد\nسطر ثان', 'سطر واحد\nسطر ثان');
  assert.equal(eq.similarity, 100);
  assert.equal(eq.added, 0);
  assert.equal(eq.removed, 0);

  const changed = P.diffLines('ألف\nباء\nجيم', 'ألف\nدال\nجيم');
  assert.equal(changed.added, 1);
  assert.equal(changed.removed, 1);
  assert.ok(changed.similarity > 0 && changed.similarity < 100);

  const cleaned = P.transformArabicText('الإِسْلامُ\nالعَظِـيمُ ١٢٣', {
    fixOcrBreaks: false,
    stripTatweel: true,
    stripDiacritics: true,
    normalizeAlef: true,
    normalizeYeh: true,
    normalizeTaMarbuta: false,
    digits: 'western',
    collapseSpaces: true
  });
  assert.equal(cleaned, 'الاسلام\nالعظيم 123');

  const meta = { title: 'المقدمة', author: 'ابن خلدون', city: 'بيروت', publisher: 'دار الفكر', year: '2001', page: '45' };
  for (const style of ['arabic', 'apa', 'chicago', 'mla', 'bibtex', 'ris']) {
    const c = P.formatCitation(meta, style);
    assert.ok(c.includes('المقدمة') || c.includes('ابن خلدون'), `Citation style ${style} failed`);
  }
  assert.ok(P.formatCitation(meta, 'bibtex').startsWith('@book{'));
  assert.ok(P.formatCitation(meta, 'ris').startsWith('TY  - BOOK'));

  const analysis = P.analyzeDocumentText(
    'علم أصول الفقه من أعظم العلوم الشرعية في الفهم والاستنباط.\n\nيدرس أصول الفقه الأدلة الإجمالية وكيفية الاستنباط من النصوص الشرعية والأصولية.',
    { maxSentences: 2 }
  );
  assert.ok(analysis.words > 15);
  assert.equal(analysis.paragraphs, 2);
  assert.ok(analysis.keywords.length > 0);
  assert.ok(analysis.summarySentences.length > 0);

  // Artifact handoff bus
  const art = P.putArtifact({ name: 'test.txt', mime: 'text/plain', text: 'مرحبا', sourceTool: 'arabic-text-studio' });
  assert.equal(P.getArtifact(art.id)?.text, 'مرحبا');
});

test('knowledge-engine collections, wikilinks, tags, flashcards, backlinks, and graph', () => {
  const { MaktabatunaKnowledgeEngine: K } = makeSandbox();

  const col = K.createCollection('أصول الفقه', 'بحث جامعي');
  K.addBookToCollection(col.id, 'book:1');
  K.saveNote({
    title: 'الاستصحاب',
    content: '- تعريف الاستصحاب #أصول #فقه\n- مرتبط بـ [[المصالح المرسلة]]\n- ما حكم الاستصحاب عند الشافعية؟ #card',
    collectionId: col.id
  });
  K.saveNote({
    title: 'المصالح المرسلة',
    content: 'تتصل بـ [[الاستصحاب]] #أصول',
    collectionId: col.id
  });

  const data = K.load();
  assert.equal(data.collections.length, 1);
  assert.equal(data.notes.length, 2);

  const istishab = data.notes.find((n: any) => n.title === 'الاستصحاب');
  assert.deepEqual(Array.from(K.extractWikilinks(istishab.content)), ['المصالح المرسلة']);
  assert.ok(K.extractTags(istishab.content).includes('أصول'));
  assert.equal(K.extractFlashcardsFromNotes(data.notes).length, 1);
  assert.equal(K.computeBacklinks(data.notes, 'الاستصحاب').length, 1);

  const booksMap = new Map([['book:1', { title: 'المستصفى', author: 'الغزالي' }]]);
  const graph = K.buildGraphData(null, booksMap);
  assert.ok(graph.nodes.length >= 4);
  assert.ok(graph.edges.length >= 3);

  const md = K.exportKnowledgeMarkdown();
  assert.ok(md.includes('أصول الفقه') && md.includes('الاستصحاب'));
});

test('pdf-lib and fflate vendor bundles work end-to-end offline', async () => {
  // Ensure offline vendor files + LICENSE notices exist
  for (const rel of [
    'public/maktabatuna/js/vendor/fflate/fflate.min.js',
    'public/maktabatuna/js/vendor/fflate/LICENSE',
    'public/maktabatuna/js/vendor/pdf-lib/pdf-lib.min.js',
    'public/maktabatuna/js/vendor/pdf-lib/LICENSE.md',
    'public/maktabatuna/js/vendor/pdfjs/pdf.min.mjs',
    'public/maktabatuna/js/vendor/pdfjs/pdf.worker.min.mjs',
    'public/maktabatuna/js/vendor/pdfjs/LICENSE'
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing vendor file: ${rel}`);
  }

  // Real PDF create, rotate, metadata update/strip, split/merge
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  doc.addPage([595, 842]);
  doc.setTitle('Test Book');
  doc.setAuthor('Author');
  const bytes = await doc.save();
  assert.ok(bytes.byteLength > 200);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');

  const reloaded = await PDFDocument.load(bytes);
  assert.equal(reloaded.getPageCount(), 2);
  reloaded.getPage(0).setRotation(degrees(90));
  reloaded.setTitle('');
  reloaded.setAuthor('');
  const stripped = await reloaded.save();
  const check = await PDFDocument.load(stripped);
  assert.equal(check.getPage(0).getRotation().angle, 90);
  assert.equal(check.getTitle() || '', '');

  // Real fflate ZIP round-trip
  const zipped = fflate.zipSync({ 'hello.txt': fflate.strToU8('maktabatuna'), 'doc.pdf': bytes });
  const unzipped = fflate.unzipSync(zipped);
  assert.equal(fflate.strFromU8(unzipped['hello.txt']), 'maktabatuna');
  assert.equal(unzipped['doc.pdf'].byteLength, bytes.byteLength);
});

test('registry stats single source of truth and truthful statuses', () => {
  const { MaktabatunaToolRegistry: R } = makeSandbox();
  const stats = R.getToolStats();
  assert.equal(stats.totalTools, 54);
  assert.equal(stats.realCategoriesCount, 9);
  assert.equal(stats.byStatus.ready, 50);
  assert.equal(stats.byStatus.partial, 3);
  assert.equal(stats.byStatus.hybrid, 1);
  assert.equal(stats.byCategory.ai_assistant, 11);

  for (const id of ['font-hub', 'footnote-index', 'flashcards-manager', 'reader-draw-launcher']) {
    const t = R.getToolById(id);
    assert.ok(t, `Missing surfaced tool: ${id}`);
    assert.equal(t.status, 'ready');
  }

  for (const id of ['doc-to-pdf', 'doc-to-html-rtf', 'pdf-repair']) {
    assert.equal(R.getToolById(id)?.status, 'partial', `${id} must be partial`);
  }
  assert.equal(R.getToolById('ocr-bridge')?.status, 'hybrid');

  // Verify inventory items targeting doc-to-pdf, pdf-compare, or ocr-bridge are marked partial
  for (const it of R.REFERENCE_INVENTORY) {
    if (['doc-to-pdf', 'pdf-compare', 'ocr-bridge'].includes(it.target)) {
      assert.equal(it.status, 'partial', `Inventory ${it.src}#${it.num} (${it.name}) targeting ${it.target} should be partial`);
    }
  }
});

test('pdf-engine formatSignDate, CropBox/rotation math, and real signPdf PNG test', async () => {
  const pdflib = await import('pdf-lib');
  const sb: Record<string, unknown> = {
    console, Math, Date, Number, String, Boolean, Array, Object, Map, Set, RegExp, JSON, Error,
    Uint8Array, ArrayBuffer, Blob, TextEncoder, TextDecoder, AbortController, Promise, setTimeout, clearTimeout,
    atob: (s: string) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s: string) => Buffer.from(s, 'binary').toString('base64'),
    PDFLib: pdflib,
    globalThis: undefined as unknown
  };
  sb.globalThis = sb;
  loadScript('public/maktabatuna/js/tools/pdf-engine.js', sb);
  const PDF = (sb as any).MaktabatunaPdfEngine;

  assert.equal(PDF.formatSignDate('2026-12-23', 'western', 'Date:'), 'Date: 2026-12-23');
  assert.equal(PDF.formatSignDate('2026-12-23', 'arabic', 'التاريخ:'), 'التاريخ: ٢٠٢٦-١٢-٢٣');

  // Mathematically verify all 4 corners of rotated image land inside CropBox for 0/90/180/270 deg
  const box = { x: 20, y: 30, width: 500, height: 700 };
  for (const rot of [0, 90, 180, 270]) {
    const res = PDF.computePdfPlacementRect(box, rot, 0.7, 0.84, 120, 50, 18);
    assert.equal(res.rotation, rot);
    const rad = (res.sig.rotate * Math.PI) / 180;
    const cos = Math.round(Math.cos(rad));
    const sin = Math.round(Math.sin(rad));
    for (const [u, v] of [[0, 0], [res.sig.width, 0], [0, res.sig.height], [res.sig.width, res.sig.height]]) {
      const X = res.sig.x + u * cos - v * sin;
      const Y = res.sig.y + u * sin + v * cos;
      assert.ok(X >= box.x - 0.01 && X <= box.x + box.width + 0.01, `rot=${rot} corner X=${X} out of [${box.x}, ${box.x + box.width}]`);
      assert.ok(Y >= box.y - 0.01 && Y <= box.y + box.height + 0.01, `rot=${rot} corner Y=${Y} out of [${box.y}, ${box.y + box.height}]`);
    }
  }

  // Real 1x1 transparent PNG
  const pngBytes = new Uint8Array(Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  ));
  const srcDoc = await PDFDocument.create();
  srcDoc.addPage([595, 842]);
  srcDoc.addPage([595, 842]);
  const srcBytes = await srcDoc.save();

  const signedBytes = await PDF.signPdf(srcBytes, {
    sigImageBytes: pngBytes,
    sigImageName: 'sig.png',
    page: 2,
    xPct: 0.7,
    yPct: 0.84,
    widthPct: 24,
    includeDate: false
  });
  assert.equal(new TextDecoder().decode(signedBytes.slice(0, 5)), '%PDF-');
  assert.ok(signedBytes.byteLength > srcBytes.byteLength);
  const outDoc = await PDFDocument.load(signedBytes);
  assert.equal(outDoc.getPageCount(), 2);

  // Error handling: empty & corrupt PDF
  await assert.rejects(() => PDF.signPdf(new Uint8Array(0), { sigImageBytes: pngBytes }), /فارغ/);
  await assert.rejects(() => PDF.signPdf(new TextEncoder().encode('not-a-pdf'), { sigImageBytes: pngBytes }), /تالف/);
});

test('DocModel v3 preserves rawText verbatim and exports 5 formats', () => {
  const sb: Record<string, unknown> = {
    console, Math, Date, Number, String, Boolean, Array, Object, Map, Set, RegExp, JSON, Error,
    globalThis: undefined as unknown
  };
  sb.globalThis = sb;
  loadScript('public/maktabatuna/js/19-footnote-engine.js', sb);
  loadScript('public/maktabatuna/js/23-ocr-document-model.js', sb);
  const DM = (sb as any).MaktabatunaDocModel;

  const rawLines = [
    'فصل في أصول الفقه',
    'هذا نص تجريبي يحفظ كما هو (1) مع علامة التوثيق.',
    'المصطلح | التعريف',
    'الاستصحاب | بقاء ما كان على ما كان',
    '(1) انظر المستصفى للغزالي.'
  ];
  const expectedRaw = rawLines.join('\n');
  const lines = rawLines.map((text, i) => ({
    id: `ln_${i + 1}`, text, x0: 80, y0: 96 + i * 40, x1: 920, y1: 124 + i * 40, confidence: 0.95, regionType: 'line'
  }));
  const doc = DM.buildPageDocument({ width: 1000, height: 1400, lines, pageNo: 3, bookKey: 'test_book' }, { useFootnoteEngine: true });
  assert.equal(doc.rawText, expectedRaw, 'rawText must never be overwritten');
  assert.equal(DM.renderDocumentAs(doc, 'raw'), expectedRaw);
  assert.ok(DM.renderDocumentAs(doc, 'html').includes('<article'));
  assert.ok(DM.renderDocumentAs(doc, 'markdown').length > 10);
  assert.ok(DM.renderDocumentAs(doc, 'text').length > 10);
  const parsed = JSON.parse(DM.renderDocumentAs(doc, 'json'));
  assert.equal(parsed.rawText, expectedRaw);
});
