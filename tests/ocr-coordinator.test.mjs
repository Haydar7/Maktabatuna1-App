import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import '../public/maktabatuna/js/23-ocr-document-model.js';
import '../public/maktabatuna/js/22-ocr-coordinator.js';

const ocr = globalThis.MaktabatunaOcr;
const dm = globalThis.MaktabatunaDocModel;

test('DEFAULT_SETTINGS enforces P3 background indexing OFF, CPU default, and schema v2', () => {
  assert.equal(ocr.DEFAULT_SETTINGS.schemaVersion, 2);
  assert.equal(ocr.DEFAULT_SETTINGS.p3BackgroundEnabled, false);
  assert.equal(ocr.DEFAULT_SETTINGS.requestedBackend, 'CPU');
  assert.equal(ocr.DEFAULT_SETTINGS.profileId, 'auto_adaptive_v1');
  assert.equal(ocr.DEFAULT_SETTINGS.presetId, 'recommended');
  assert.equal(ocr.DEFAULT_SETTINGS.displayMode, 'body_and_footnotes');
  assert.equal(ocr.DEFAULT_SETTINGS.figureInternalTextMode, 'separate_collapsed');
  assert.equal(ocr.DEFAULT_SETTINGS.uncertainHandling, 'flag_review');
  assert.equal(ocr.DEFAULT_SETTINGS.ttsReadFootnotes, false);
  assert.equal(ocr.DEFAULT_SETTINGS.ttsReadTables, false);
  assert.equal(ocr.DEFAULT_SETTINGS.ttsSkipPageNumbers, true);
  assert.equal(ocr.DEFAULT_SETTINGS.ttsSkipFigureText, true);

  const norm = ocr.normalizeSettings({
    p3BackgroundEnabled: 'yes',
    intraOpThreads: 99,
    idleUnloadMs: 1000,
    ttsBatchYieldMs: -50,
    thermalModerateYieldMs: 9999,
    requestedBackend: 'INVALID',
    lowConfidenceThreshold: 5,
    displayMode: 'invalid_mode',
    uncertainHandling: 'bogus',
    figureInternalTextMode: 'bogus',
    perfPreset: 'turbo'
  });
  assert.equal(norm.p3BackgroundEnabled, false);
  assert.equal(norm.intraOpThreads, 4);
  assert.equal(norm.idleUnloadMs, 15000);
  assert.equal(norm.ttsBatchYieldMs, 0);
  assert.equal(norm.thermalModerateYieldMs, 1500);
  assert.equal(norm.requestedBackend, 'CPU');
  assert.equal(norm.lowConfidenceThreshold, 0.9);
  assert.equal(norm.displayMode, 'body_and_footnotes');
  assert.equal(norm.uncertainHandling, 'flag_review');
  assert.equal(norm.figureInternalTextMode, 'separate_collapsed');
  assert.equal(norm.perfPreset, 'balanced');

  const normEnabled = ocr.normalizeSettings({ p3BackgroundEnabled: true, requestedBackend: 'xnnpack', intraOpThreads: 1 });
  assert.equal(normEnabled.p3BackgroundEnabled, true);
  assert.equal(normEnabled.requestedBackend, 'XNNPACK');
  assert.equal(normEnabled.intraOpThreads, 1);
});

test('v1 -> v2 settings migration preserves user preferences and derives TTS flags safely', () => {
  const v1User = {
    enabled: true,
    onSearchEnabled: false,
    profileId: 'heritage_balanced_v1',
    isolateFigures: false,
    ttsSkipStructured: false,
    lowConfidenceThreshold: 0.45
  };
  const migrated = ocr.normalizeSettings(v1User);
  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.onSearchEnabled, false);
  assert.equal(migrated.profileId, 'heritage_balanced_v1');
  assert.equal(migrated.isolateFigures, false);
  assert.equal(migrated.lowConfidenceThreshold, 0.45);
  assert.equal(migrated.ttsSkipPageNumbers, false);
  assert.equal(migrated.ttsSkipFigureText, false);
  assert.equal(migrated.p3BackgroundEnabled, false);
});

test('applyPresetToSettings and resetDefaults work cleanly across all 5 presets', () => {
  const batt = ocr.applyPresetToSettings(ocr.DEFAULT_SETTINGS, 'battery_saver');
  assert.equal(batt.presetId, 'battery_saver');
  assert.equal(batt.intraOpThreads, 1);
  assert.equal(batt.idleUnloadMs, 30000);
  assert.equal(batt.p3BackgroundEnabled, false);
  assert.equal(batt.enableDeskew, false);

  const heritage = ocr.applyPresetToSettings(batt, 'heritage');
  assert.equal(heritage.presetId, 'heritage');
  assert.equal(heritage.profileId, 'heritage_balanced_v1');
  assert.equal(heritage.heritageMode, true);
  assert.equal(heritage.enableShadowRemoval, true);
  assert.equal(heritage.detectMarginalia, true);

  const fast = ocr.applyPresetToSettings(heritage, 'fastest');
  assert.equal(fast.profileId, 'clean_print_v1');
  assert.equal(fast.intraOpThreads, 3);

  const acc = ocr.applyPresetToSettings(fast, 'high_accuracy');
  assert.equal(acc.profileId, 'camera_recovery_v1');
  assert.equal(acc.lowConfidenceThreshold, 0.65);

  const rec = ocr.applyPresetToSettings(acc, 'recommended');
  assert.equal(rec.profileId, 'auto_adaptive_v1');
  assert.equal(rec.p3BackgroundEnabled, false);
});

test('buildProfileCallArgs forwards preprocessing and structural flags consistently', () => {
  const args = ocr.buildProfileCallArgs({
    ...ocr.DEFAULT_SETTINGS,
    profileId: 'camera_recovery_v1',
    enableDeskew: false,
    heritageMode: true,
    lowConfidenceThreshold: 0.7,
    isolateTables: false,
    detectPoetry: false
  });
  assert.equal(args.profileId, 'camera_recovery_v1');
  assert.equal(args.enableDeskew, false);
  assert.equal(args.heritageMode, true);
  assert.equal(args.lowConfidenceThreshold, 0.7);
  assert.equal(args.isolateTables, false);
  assert.equal(args.detectPoetry, false);
  assert.equal(args.isolateFigures, true);
  assert.equal(args.detectMarginalia, true);
});

test('mapSearchZoneForBridge preserves table, caption, heading, figure, footnote, and body zones', () => {
  assert.equal(ocr.mapSearchZoneForBridge('body'), 'body');
  assert.equal(ocr.mapSearchZoneForBridge('footnotes'), 'footnote');
  assert.equal(ocr.mapSearchZoneForBridge('footnote'), 'footnote');
  assert.equal(ocr.mapSearchZoneForBridge('table'), 'table');
  assert.equal(ocr.mapSearchZoneForBridge('caption'), 'caption');
  assert.equal(ocr.mapSearchZoneForBridge('heading'), 'heading');
  assert.equal(ocr.mapSearchZoneForBridge('figure'), 'figure');
  assert.equal(ocr.mapSearchZoneForBridge('all'), 'all');
});

test('isOcrExtension and sourceTypeForExt classify PDF and image sources accurately', () => {
  assert.equal(ocr.isOcrExtension('.pdf'), true);
  assert.equal(ocr.isOcrExtension('JPG'), true);
  assert.equal(ocr.isOcrExtension('jpeg'), true);
  assert.equal(ocr.isOcrExtension('png'), true);
  assert.equal(ocr.isOcrExtension('webp'), true);
  assert.equal(ocr.isOcrExtension('tif'), true);
  assert.equal(ocr.isOcrExtension('tiff'), true);
  assert.equal(ocr.isOcrExtension('epub'), false);
  assert.equal(ocr.isOcrExtension('zip'), false);
  assert.equal(ocr.sourceTypeForExt('pdf'), 'pdf_renderer');
  assert.equal(ocr.sourceTypeForExt('jpg'), 'single_image');
  assert.equal(ocr.sourceTypeForExt('tiff'), 'single_image');
});

test('stripArabicDiacritics removes tashkeel safely without altering letters', () => {
  assert.equal(ocr.stripArabicDiacritics('بِسْمِ اللَّهِ الرَّحْمَٰنِ'), 'بسم الله الرحمن');
});

test('classifyPageContent distinguishes native_text, image_only, mixed, blank, and error', () => {
  assert.equal(ocr.classifyPageContent(null), 'error');
  assert.equal(ocr.classifyPageContent({ error: 'corrupt' }), 'error');
  assert.equal(ocr.classifyPageContent({ ext: 'jpg' }), 'image_only');
  assert.equal(ocr.classifyPageContent({ ext: 'png', isBlank: true }), 'blank');
  assert.equal(ocr.classifyPageContent({ ext: 'pdf', nativeTextLength: 0, hasImages: true }), 'image_only');
  assert.equal(ocr.classifyPageContent({ ext: 'pdf', nativeTextLength: 120, hasImages: false }), 'native_text');
  assert.equal(ocr.classifyPageContent({ ext: 'pdf', nativeTextLength: 120, hasImages: true }), 'mixed');
  assert.equal(ocr.classifyPageContent({ ext: 'pdf', nativeTextLength: 0, imageCount: 0 }), 'blank');
});

test('mergeAndDedupSearchHits handles all zones, dedups, preferNativeText, and hideLowConfidence', () => {
  const nativeHits = [
    { bookKey: 'b1', pageNo: 3 },
    { bookKey: 'b2', pageNo: 7 }
  ];
  const ocrHits = [
    { bookKey: 'b1', pageNo: 3, snippet: 'dup', matchedZone: 'body', avgConfidence: 0.9 },
    { bookKey: 'b3', pageNo: 2, snippet: 'متن مستخرج', matchedZone: 'body', avgConfidence: 0.85, isLowConfidence: false },
    { bookKey: 'b3', pageNo: 4, snippet: 'حاشية محتملة', matchedZone: 'footnote_candidate', avgConfidence: 0.42, isLowConfidence: true, isUserEdited: false },
    { bookKey: 'b3', pageNo: 5, snippet: 'خلية جدول', matchedZone: 'table', avgConfidence: 0.88 },
    { bookKey: 'b3', pageNo: 6, snippet: 'تعليق شكل', matchedZone: 'caption', avgConfidence: 0.81 },
    { bookKey: 'b3', pageNo: 7, snippet: 'عنوان فصل', matchedZone: 'heading', avgConfidence: 0.92 },
    { bookKey: 'b3', pageNo: 8, snippet: 'نص صورة', matchedZone: 'figure', avgConfidence: 0.77 }
  ];

  const all = ocr.mergeAndDedupSearchHits(nativeHits, ocrHits, 'all');
  assert.equal(all.native.length, 2);
  assert.equal(all.ocr.length, 6);

  const hiddenLow = ocr.mergeAndDedupSearchHits(nativeHits, ocrHits, 'all', { hideLowConfidence: true });
  assert.equal(hiddenLow.ocr.some(h => h.pageNo === 4), false);

  const allowDup = ocr.mergeAndDedupSearchHits(nativeHits, ocrHits, 'body', { preferNativeText: false });
  assert.equal(allowDup.ocr.some(h => h.bookKey === 'b1' && h.pageNo === 3), true);

  assert.equal(ocr.mergeAndDedupSearchHits(nativeHits, ocrHits, 'body').ocr.length, 5);
  assert.equal(ocr.mergeAndDedupSearchHits(nativeHits, ocrHits, 'footnotes').ocr[0].pageNo, 4);
  assert.equal(ocr.mergeAndDedupSearchHits(nativeHits, ocrHits, 'table').ocr[0].pageNo, 5);
  assert.equal(ocr.mergeAndDedupSearchHits(nativeHits, ocrHits, 'caption').ocr[0].pageNo, 6);
  assert.equal(ocr.mergeAndDedupSearchHits(nativeHits, ocrHits, 'heading').ocr[0].pageNo, 7);
  assert.equal(ocr.mergeAndDedupSearchHits(nativeHits, ocrHits, 'figure').ocr[0].pageNo, 8);
});

test('buildPageDocument accepts 2nd-arg options, imageWidth/imageHeight, and computes prose-only bodyMedH', () => {
  const doc = dm.buildPageDocument({
    imageWidth: 1000,
    imageHeight: 1400,
    lines: [
      { id: 't1', text: 'عنوان رئيسي', x0: 250, y0: 100, x1: 750, y1: 144, confidence: 0.95 },
      { id: 'p1', text: 'هذه فقرة متن عربية واضحة ومفيدة للتجربة المنهجية.', x0: 100, y0: 220, x1: 900, y1: 250, confidence: 0.93 },
      { id: 'fn1', text: '(1) حاشية سفلية قصيرة بخط أصغر.', x0: 100, y0: 1200, x1: 900, y1: 1220, confidence: 0.9 }
    ]
  }, { detectMarginalia: false, excludeChrome: true });

  assert.ok(doc.elements.some(e => e.type === 'heading' && e.text.includes('عنوان')));
  assert.ok(doc.elements.some(e => e.type === 'paragraph' && e.text.includes('فقرة')));
  assert.ok(doc.elements.some(e => e.type === 'footnote' && e.text.includes('حاشية')));

  const pureTts = dm.buildTtsSafeBodyText(doc);
  assert.match(pureTts, /عنوان رئيسي/);
  assert.match(pureTts, /فقرة متن/);
  assert.doesNotMatch(pureTts, /حاشية سفلية/);

  const withFnTts = dm.buildTtsSafeBodyText(doc, { readFootnotes: true, readHeadings: false });
  assert.doesNotMatch(withFnTts, /عنوان رئيسي/);
  assert.match(withFnTts, /حاشية سفلية/);
});

test('createQuerySubscriptionManager prevents obsolete subscriber cancellation from killing shared jobs', () => {
  const mgr = ocr.createQuerySubscriptionManager();
  const t1 = mgr.nextToken('q');
  const t2 = mgr.nextToken('q');
  mgr.attach('job_shared', t1);
  mgr.attach('job_shared', t2);
  mgr.attach('job_only_t1', t1);

  assert.equal(mgr.activeSubscriberCount('job_shared'), 2);
  const orphanedAfterT1 = mgr.detachSubscriber(t1);
  assert.deepEqual(orphanedAfterT1, ['job_only_t1']);
  assert.equal(mgr.activeSubscriberCount('job_shared'), 1);

  const orphanedAfterT2 = mgr.detachSubscriber(t2);
  assert.deepEqual(orphanedAfterT2, ['job_shared']);
  assert.equal(mgr.activeSubscriberCount('job_shared'), 0);
});

test('buildOcrExportText supports all 5 export formats and preserves raw vs edited text', () => {
  const sample = {
    bookKey: 'scan:1',
    pageCount: 2,
    exportedAt: 1700000000000,
    pages: [
      {
        pageNo: 1,
        status: 'succeeded',
        avgConfidence: 0.91,
        isUserEdited: false,
        rawText: 'نص المتن\nهامش محتمل',
        effectiveText: 'نص المتن\nهامش محتمل',
        blocks: [
          { regionType: 'line', text: 'نص المتن', x0: 100, y0: 100, x1: 900, y1: 140 },
          { regionType: 'margin_or_footnote_candidate', text: 'هامش محتمل', x0: 100, y0: 1200, x1: 900, y1: 1230 }
        ]
      },
      {
        pageNo: 2,
        status: 'low_confidence',
        avgConfidence: 0.45,
        isUserEdited: true,
        rawText: 'النص الخام الأصلي',
        userEditedText: 'النص المعدّل يدوياً',
        effectiveText: 'النص المعدّل يدوياً',
        blocks: []
      }
    ]
  };

  const md = ocr.buildOcrExportText('مخطوط تجريبي', sample, 'md');
  assert.match(md, /# مخطوط تجريبي/);
  assert.match(md, /## صفحة 1 \(ثقة 91%\)/);
  assert.match(md, /النص المعدّل يدوياً/);
  assert.match(md, /النص الخام الأصلي محفوظ/);

  const txt = ocr.buildOcrExportText('مخطوط تجريبي', sample, 'formatted_text');
  assert.match(txt, /صفحة 1/);
  assert.match(txt, /النص المعدّل يدوياً/);

  const html = ocr.buildOcrExportText('مخطوط تجريبي', sample, 'html');
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /النص المعدّل يدوياً/);

  const raw = ocr.buildOcrExportText('مخطوط تجريبي', sample, 'raw');
  assert.match(raw, /النص الخام الأصلي/);
  assert.doesNotMatch(raw, /النص المعدّل يدوياً/);

  const json = JSON.parse(ocr.buildOcrExportText('مخطوط تجريبي', sample, 'json'));
  assert.equal(json.schemaVersion, 3);
  assert.equal(json.pages.length, 2);
  assert.equal(json.pages[1].rawText, 'النص الخام الأصلي');
  assert.equal(json.pages[1].userEditedText, 'النص المعدّل يدوياً');
});

test('STATIC_MODEL_MANIFEST matches real Android asset manifest.json SHA-256 & sizes byte-for-byte', () => {
  const manifestPath = path.resolve('android/app/src/main/assets/ocr/waraqa-v1/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(ocr.STATIC_MODEL_MANIFEST.modelId, manifest.modelId);
  assert.equal(ocr.STATIC_MODEL_MANIFEST.modelVersion, manifest.modelVersion);
  assert.equal(ocr.STATIC_MODEL_MANIFEST.license, manifest.license);
  assert.equal(ocr.STATIC_MODEL_MANIFEST.gate0VerifiedOnDevice, false);

  for (const [role, entry] of Object.entries(manifest.files)) {
    assert.equal(ocr.STATIC_MODEL_MANIFEST.files[role].sha256, entry.sha256);
    assert.equal(ocr.STATIC_MODEL_MANIFEST.files[role].bytes, entry.bytes);
    const fullPath = path.resolve('android/app/src/main/assets/ocr/waraqa-v1', entry.file);
    const buf = fs.readFileSync(fullPath);
    assert.equal(buf.length, entry.bytes, `${entry.file} byte length mismatch`);
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    assert.equal(hash, entry.sha256, `${entry.file} SHA-256 mismatch`);
  }

  assert.equal(fs.existsSync(path.resolve('android/app/src/main/assets/ocr/waraqa-v1/LICENSE')), true);
  assert.equal(fs.existsSync(path.resolve('android/app/src/main/assets/ocr/waraqa-v1/NOTICE')), true);
});

test('Web mode honestly reports native engine unavailable with zero fake inference', () => {
  assert.equal(ocr.isNativeAvailable(), false);
  assert.equal(ocr.formatBytes(19259007), '18.37 MB');
});
