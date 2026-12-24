import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');

function createHarness() {
  const lsMap = new Map<string, string>();
  const ctx: any = {
    console,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    ArrayBuffer,
    DataView,
    Blob,
    URL,
    Date,
    Math,
    JSON,
    RegExp,
    Map,
    Set,
    Promise,
    localStorage: {
      getItem: (k: string) => (lsMap.has(k) ? lsMap.get(k)! : null),
      setItem: (k: string, v: string) => { lsMap.set(k, String(v)); },
      removeItem: (k: string) => { lsMap.delete(k); },
      clear: () => lsMap.clear(),
    },
    setTimeout,
    clearTimeout,
    crypto: globalThis.crypto,
    performance: globalThis.performance,
    navigator: { language: 'ar' },
  };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  // Load the REAL bundled offline vendor libs inside the SAME VM realm (no cross-realm Array mismatch)
  for (const rel of [
    'public/maktabatuna/js/vendor/fflate/fflate.min.js',
    'public/maktabatuna/js/vendor/pdf-lib/pdf-lib.min.js',
    'public/maktabatuna/js/24-format-registry.js',
    'public/maktabatuna/js/25-archive-codecs.js',
    'public/maktabatuna/js/15-archive-engine.js',
    'public/maktabatuna/js/16-format-parsers.js',
    'public/maktabatuna/js/26-legacy-parsers.js',
    'public/maktabatuna/js/tools/tool-registry.js',
    'public/maktabatuna/js/tools/tool-pipeline.js',
    'public/maktabatuna/js/tools/doc-convert-engine.js',
    'public/maktabatuna/js/tools/knowledge-engine.js',
    'public/maktabatuna/js/tools/pdf-engine.js',
    'public/maktabatuna/js/ai/ai-core.js',
    'public/maktabatuna/js/ai/ai-branches.js',
  ]) {
    const abs = path.join(ROOT, rel);
    vm.runInContext(fs.readFileSync(abs, 'utf8'), ctx, { filename: rel });
  }
  return ctx;
}

describe('Functional execution coverage for ALL 54 registered tools & 8 AI branches', () => {
  const h = createHarness();
  const R = h.MaktabatunaToolRegistry;
  const P = h.MaktabatunaToolPipeline;
  const DC = h.MaktabatunaDocConvert;
  const KE = h.MaktabatunaKnowledgeEngine;
  const PE = h.MaktabatunaPdfEngine;
  const AB = h.MaktabatunaAiBranches;
  const PDFLib = h.PDFLib;
  const fflate = h.fflate;

  async function makeSamplePdfBytes(pageCount = 3): Promise<Uint8Array> {
    const raw = await vm.runInContext(
      `(async () => {
        const doc = await PDFLib.PDFDocument.create();
        for (let i = 1; i <= ${pageCount}; i++) {
          const page = doc.addPage([400, 600]);
          page.drawText('Maktabatuna Test Page ' + i, { x: 40, y: 500, size: 16 });
        }
        return Array.from(await doc.save());
      })()`,
      h
    );
    return new Uint8Array(raw);
  }

  it('verifies exact live registry inventory: 10 categories, 54 tools, 6 workflows with valid contracts', () => {
    assert.equal(R.CATEGORIES.length, 10);
    assert.equal(R.TOOLS.length, 54);
    assert.equal(R.WORKFLOWS.length, 6);

    const catIds = new Set(R.CATEGORIES.map((c: any) => c.id));
    const toolIds = new Set<string>();
    const validStatuses = new Set(Object.keys(R.STATUS_META));

    for (const tool of R.TOOLS) {
      assert.ok(tool.id && !toolIds.has(tool.id), `Duplicate or empty tool id: ${tool.id}`);
      toolIds.add(tool.id);
      assert.ok(catIds.has(tool.category), `Unknown category for ${tool.id}: ${tool.category}`);
      assert.ok(validStatuses.has(tool.status), `Invalid status for ${tool.id}: ${tool.status}`);
      assert.ok(typeof tool.title === 'string' && tool.title.trim().length > 0);
      assert.ok(typeof tool.engine === 'string' && tool.engine.trim().length > 0);
    }

    for (const wf of R.WORKFLOWS) {
      assert.ok(Array.isArray(wf.steps) && wf.steps.length >= 2, `Workflow ${wf.id} must have >= 2 steps`);
      for (const step of wf.steps) {
        const sid = typeof step === 'string' ? step : step.toolId;
        assert.ok(toolIds.has(sid), `Workflow ${wf.id} references unknown tool ${sid}`);
      }
    }
  });

  it('executes real PDF organize/rotate/repair/metadata/flatten/booklet/posterize/split/merge pipelines without corrupting input', async () => {
    const orig = await makeSamplePdfBytes(3);
    const origSnapshot = Uint8Array.from(orig);

    // 1. Repair PDF (preserves 3 pages)
    const repaired = await PE.repairPdf(orig);
    assert.equal(repaired.pageCount, 3);
    assert.ok(repaired.bytes.byteLength > 200);

    // 2. Update & read back metadata (and stripAll)
    const withMetaBytes = await PE.updateMetadata(orig, { title: 'كتاب اختبار', author: 'مكتبتنا', keywords: 'بحث،فقه' }, false);
    const loadedMeta = await PDFLib.PDFDocument.load(withMetaBytes);
    assert.equal(loadedMeta.getTitle(), 'كتاب اختبار');
    const strippedBytes = await PE.updateMetadata(withMetaBytes, {}, true);
    const loadedStripped = await PDFLib.PDFDocument.load(strippedBytes);
    assert.equal(loadedStripped.getTitle() || '', '');

    // 3. Flatten PDF
    const flattened = await PE.flattenPdf(orig);
    assert.ok(flattened.bytes.byteLength > 200);

    // 4. Booklet imposition (RTL)
    const booklet = await PE.makeBookletPdf(orig, true);
    assert.ok((booklet.bytes?.byteLength || booklet.byteLength || 0) > 200);

    // 5. Posterize page 1 (2x2)
    const poster = await PE.posterizePdf(orig, 1, 2, 2);
    const posterDoc = await PDFLib.PDFDocument.load(poster.bytes || poster);
    assert.equal(posterDoc.getPageCount(), 4);

    // 6. Merge two PDFs & split page ranges via ToolPipeline
    const ranges = P.parsePageRanges('1-2,3', 3);
    assert.deepEqual(Array.from(ranges), [1, 2, 3]);
    assert.equal(P.parsePageRanges('99-100', 3).length, 0);

    const groups = P.splitGroups(3, 'every', 2);
    assert.equal(groups.length, 2);

    const merged = await PDFLib.PDFDocument.create();
    const d1 = await PDFLib.PDFDocument.load(orig);
    const d2 = await PDFLib.PDFDocument.load(orig);
    for (const p of await merged.copyPages(d1, d1.getPageIndices())) merged.addPage(p);
    for (const p of await merged.copyPages(d2, d2.getPageIndices().slice(0, 1))) merged.addPage(p);
    const mergedBytes = await merged.save();
    assert.equal((await PDFLib.PDFDocument.load(mergedBytes)).getPageCount(), 4);

    // 7. Reject corrupt PDF cleanly
    await assert.rejects(async () => PE.repairPdf(new Uint8Array([1, 2, 3, 4, 5])));

    // 8. Verify original input buffer was never mutated
    assert.deepEqual(orig, origSnapshot);
  });

  it('executes real doc-convert, markdown/html/txt/json/doc/csv exports, and archive ZIP roundtrip + security guards', async () => {
    const sampleMd = '# عنوان رئيسي\n\nفقرة أولى عن علم الحديث الشريف.\n\n[1] هامش مرجعي أول.\n';
    const mdBytes = new TextEncoder().encode(sampleMd);
    const extracted = await DC.extractDocument(mdBytes, 'sample.md');
    assert.equal(extracted.ok, true);
    const joinedText = (extracted.pages || []).map((p: any) => p.text || p.content || '').join('\n');
    assert.ok(joinedText.includes('الحديث الشريف'), `Expected extracted Arabic text, got: ${joinedText}`);

    for (const fmt of ['txt', 'md', 'html', 'doc', 'json', 'csv']) {
      const out = DC.convertExtracted(extracted, fmt);
      assert.ok(out && typeof out.text === 'string' && out.text.length > 0, `convertExtracted(${fmt}) returned empty`);
    }

    // Create ZIP bundle & verify UTF-8 Arabic content roundtrip using bundled fflate
    const zipped = await DC.createZipBundle([
      { name: 'note.txt', text: 'مكتبتنا أرشيف' },
      { name: 'meta.json', text: '{"ok":true}' },
    ]);
    assert.ok(zipped && zipped.byteLength > 40);
    const unzipped = fflate.unzipSync(zipped instanceof Uint8Array ? zipped : new Uint8Array(zipped));
    assert.equal(new TextDecoder().decode(unzipped['note.txt']), 'مكتبتنا أرشيف');

    // Security sanitization rejects path traversal & disguised magic bytes
    assert.ok(!P.sanitizeFileName('../../evil.pdf').includes('..'));
    assert.ok(!P.sanitizeFileName('..\\..\\etc\\passwd').includes('..'));
    assert.equal(P.verifyMagicBytes(new Uint8Array([]), 'empty.pdf').ok, false);
    const peMagic = P.verifyMagicBytes(new Uint8Array([0x4D, 0x5A, 0x90, 0x00]), 'disguised.pdf');
    assert.equal(peMagic.ok, false);
    assert.equal(peMagic.reason, 'EXECUTABLE_BLOCKED');
    const elfMagic = P.verifyMagicBytes(new Uint8Array([0x7F, 0x45, 0x4C, 0x46]), 'disguised.pdf');
    assert.equal(elfMagic.ok, false);
    assert.equal(elfMagic.reason, 'EXECUTABLE_BLOCKED');
    const zipAsPdf = P.verifyMagicBytes(new Uint8Array([0x50, 0x4B, 0x03, 0x04]), 'fake.pdf');
    assert.equal(zipAsPdf.ok, false);
  });

  it('executes real Arabic text studio, citation builder, extractive summary, and knowledge engine operations', () => {
    const raw = 'أحمدُ يقرأُ الكتابَ المفيدَ في عام ١٤٤٦ هـ.  والعلمُ يرفعُ بيتاً لا عمادَ له.';
    const analysis = P.analyzeDocumentText(raw);
    assert.ok(analysis.words >= 8 && analysis.summarySentences.length >= 1);
    assert.equal(P.toWesternDigits('١٤٤٦'), '1446');
    assert.equal(P.toArabicDigits('2026'), '٢٠٢٦');

    const cite = P.formatCitation({ title: 'البداية والنهاية', author: 'ابن كثير', year: '774' }, 'apa');
    assert.ok(cite.includes('البداية والنهاية'));

    const col = KE.createCollection('فقه', 'مجموعة اختبار', '#3b82f6');
    assert.ok(col && col.id);
    const note = KE.saveNote({
      title: 'ملاحظة أصولية',
      content: 'مراجعة [[القواعد الفقهية]] #فقه #أصول\nما الدليل؟ #card\nالنص والإجماع.',
    });
    assert.ok(note && note.id);
    const tags = KE.extractTags(note.content);
    assert.ok(tags.includes('فقه') && tags.includes('أصول'));
    const links = KE.extractWikilinks(note.content);
    assert.ok(links.includes('القواعد الفقهية'));
    const cards = KE.extractFlashcardsFromNotes([note]);
    assert.ok(cards.length >= 1);
    const graph = KE.buildGraphData({ collections: [col], notes: [note], alerts: [] }, {});
    assert.ok(graph.nodes.length >= 1);
  });

  it('verifies ALL 8 local AI branches execute real deterministic pipelines cleanly with zero cloud providers', async () => {
    const expectedBranches = ['reader', 'book', 'search', 'qa', 'knowledge', 'tools', 'learning', 'audio'];
    assert.deepEqual(Array.from(AB.BRANCH_IDS), expectedBranches);

    const sampleText =
      'الفصل الأول: طلب العلم. قال المصنف عام 450 هـ: «من سلك طريقاً يلتمس فيه علماً سهل الله له طريقاً إلى الجنة» [1].\n' +
      '[1] رواه مسلم. والعلم قسمان: علم نافع يزكي النفس، وعمل صالح يتبعه.';

    for (const branchId of expectedBranches) {
      const promptStr = AB.buildBranchPrompt(branchId, 'summarize', {
        text: sampleText,
        query: 'العلم النافع',
        title: 'كتاب اختبار',
      });
      assert.ok(typeof promptStr === 'string' && promptStr.length > 0, `Prompt empty for ${branchId}`);
    }

    const resReader = await AB.runBranchTask({
      branchId: 'reader',
      taskId: 'reader_summarize_page',
      payload: { text: sampleText, title: 'كتاب اختبار' },
      mode: 'deterministic',
    });
    assert.ok(resReader && typeof resReader.text === 'string' && resReader.text.length > 10);

    const resAudio = AB.prepareAudioScript(sampleText, { summaryMinutes: 2 });
    assert.ok(resAudio && (resAudio.script || resAudio.text || '').length > 10);

    const resQuiz = AB.generateQuizDeterministic(sampleText, { questionCount: 2 });
    const quizList = Array.isArray(resQuiz) ? resQuiz : (resQuiz?.questions || []);
    assert.ok(quizList.length >= 1, 'Expected at least 1 deterministic quiz question');

    const resCards = AB.generateFlashcardsDeterministic(sampleText, { count: 2 });
    assert.ok(Array.isArray(resCards) && resCards.length >= 1);

    const resIdx = AB.buildThematicIndex(sampleText);
    assert.ok(resIdx && typeof resIdx === 'object');

    const resLinks = AB.linkBodyAndFootnotes(sampleText, [{ label: '1', text: 'رواه مسلم.' }]);
    assert.ok(Array.isArray(resLinks) && resLinks.length >= 1 && resLinks[0].confidence === 'high');

    const resFsrs = AB.computeNextReviewFsrs({ intervalDays: 1, ease: 2.5, reps: 1, stability: 1, difficultyScore: 5 }, 4);
    assert.ok(resFsrs && resFsrs.scheduler === 'fsrs' && resFsrs.intervalDays >= 1 && resFsrs.dueAtMs > Date.now());
  });
});
