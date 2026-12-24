/* =====================================================================
   مكتبتنا — منسق منظومة OCR الموحّد ومركز الإعدادات المتقدم
   (Waraqa v1 INT8 — Apache-2.0)
   المنسق الوحيد في طبقة JS:
   - لا ينشئ محرك OCR ثانٍ ولا يحمّل ONNX داخل المتصفح.
   - يتواصل مع MaktabatunaOCR الأصلي عبر MaktabatunaAndroidBridge.ocr.
   - يحفظ الإعدادات في localStorage دون المساس بـ abl-local-library v2.
   - في المتصفح يوضح بصدق أن الاستدلال الفعلي يتطلب تطبيق Android.
   ===================================================================== */
(function (root) {
  'use strict';

  const SETTINGS_KEY = 'mkt_ocr_settings_v1';
  const SETTINGS_SCHEMA_VERSION = 2;
  const _REG = root.MaktabatunaFormatRegistry || null;
  const OCR_EXTS = _REG ? new Set(_REG.OCR_EXTS) : new Set(['pdf', 'jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff']);
  const IMAGE_EXTS = _REG ? new Set(_REG.IMAGE_EXTS) : new Set(['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff']);

  const PROFILES = Object.freeze([
    { id: 'auto_adaptive_v1', label: 'متوازن ذكي (تكيّفي — موصى به)', desc: 'يطبّق التصحيح فقط عند رصد عيب في الصفحة.' },
    { id: 'clean_print_v1', label: 'سريع / مطبوعات حديثة نظيفة', desc: 'يعطّل الفلاتر الثقيلة للحفاظ على السرعة والنقاط.' },
    { id: 'heritage_balanced_v1', label: 'تراثي متوازن (ورق أصفر)', desc: 'توازن دقيق لتصفير الخلفية والصفحات المائلة.' },
    { id: 'camera_recovery_v1', label: 'دقة عالية / تصوير كاميرا', desc: 'تصحيح الميل والظلال والتباين والضجيج وتكبير الخط الصغير.' }
  ]);

  const PRESETS = Object.freeze([
    {
      id: 'recommended',
      label: 'موصى به',
      desc: 'توازن ذكي بين الدقة والبطارية؛ الخلفية معطّلة.',
      patch: {
        profileId: 'auto_adaptive_v1',
        perfPreset: 'balanced',
        requestedBackend: 'CPU',
        intraOpThreads: 2,
        idleUnloadMs: 90000,
        ttsBatchYieldMs: 120,
        thermalModerateYieldMs: 200,
        p3BackgroundEnabled: false,
        enableAutoInvert: true,
        enableDeskew: true,
        enableShadowRemoval: true,
        enableDenoise: true,
        enableLocalContrast: true,
        enableSmallTextUpscale: true,
        heritageMode: false,
        preserveDiacritics: true,
        lowConfidenceThreshold: 0.55
      }
    },
    {
      id: 'battery_saver',
      label: 'توفير البطارية',
      desc: 'خيط واحد، تحرير ذاكرة سريع، بدون معالجة خلفية.',
      patch: {
        profileId: 'clean_print_v1',
        perfPreset: 'battery',
        requestedBackend: 'CPU',
        intraOpThreads: 1,
        idleUnloadMs: 30000,
        ttsBatchYieldMs: 250,
        thermalModerateYieldMs: 400,
        p3BackgroundEnabled: false,
        enableAutoInvert: true,
        enableDeskew: false,
        enableShadowRemoval: false,
        enableDenoise: false,
        enableLocalContrast: false,
        enableSmallTextUpscale: false,
        heritageMode: false,
        respectTtsPriority: true,
        thermalDefer: true,
        lowMemThrottle: true
      }
    },
    {
      id: 'fastest',
      label: 'الأسرع',
      desc: 'تخطي الفلاتر الثقيلة للكتب الحديثة الواضحة.',
      patch: {
        profileId: 'clean_print_v1',
        perfPreset: 'performance',
        intraOpThreads: 3,
        idleUnloadMs: 180000,
        ttsBatchYieldMs: 80,
        thermalModerateYieldMs: 150,
        enableAutoInvert: true,
        enableDeskew: false,
        enableShadowRemoval: false,
        enableDenoise: false,
        enableLocalContrast: false,
        enableSmallTextUpscale: false,
        heritageMode: false
      }
    },
    {
      id: 'high_accuracy',
      label: 'أعلى دقة',
      desc: 'تفعيل كل مرشحات الترميم وتكبير الخط الصغير.',
      patch: {
        profileId: 'camera_recovery_v1',
        perfPreset: 'balanced',
        intraOpThreads: 2,
        idleUnloadMs: 150000,
        enableAutoInvert: true,
        enableDeskew: true,
        enableShadowRemoval: true,
        enableDenoise: true,
        enableLocalContrast: true,
        enableSmallTextUpscale: true,
        heritageMode: false,
        preserveDiacritics: true,
        lowConfidenceThreshold: 0.65
      }
    },
    {
      id: 'heritage',
      label: 'كتب تراثية ومخطوطات',
      desc: 'إزالة الاصفرار والظلال ورصد الهوامش والشعر.',
      patch: {
        profileId: 'heritage_balanced_v1',
        perfPreset: 'balanced',
        intraOpThreads: 2,
        idleUnloadMs: 120000,
        enableAutoInvert: true,
        enableDeskew: true,
        enableShadowRemoval: true,
        enableDenoise: true,
        enableLocalContrast: true,
        enableSmallTextUpscale: true,
        heritageMode: true,
        preserveDiacritics: true,
        detectMarginalia: true,
        detectPoetry: true,
        detectFootnotes: true,
        useFootnoteEngine: true,
        lowConfidenceThreshold: 0.50
      }
    }
  ]);

  const DEFAULT_SETTINGS = Object.freeze({
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    presetId: 'recommended',
    // 2) أوضاع المعالجة
    enabled: true,
    onDemandEnabled: true,
    onSearchEnabled: true,
    onImportBookPrompt: true,
    autoUnprocessedOnSearch: false,
    p3BackgroundEnabled: false, // ملزم معمارياً: معطّل افتراضياً
    // 3) جودة المعالجة والبروفايلات
    profileId: 'auto_adaptive_v1',
    requestedBackend: 'CPU', // CPU هو المسار الافتراضي الموثّق؛ XNNPACK/NNAPI تجريبيتان قبل Gate 0
    enableAutoInvert: true,
    enableDeskew: true,
    enableShadowRemoval: true,
    enableLocalContrast: true,
    enableDenoise: true,
    enableSmallTextUpscale: true,
    heritageMode: false,
    preserveDiacritics: true,
    // 4) فهم بنية المستند (13 خياراً فعلياً)
    isolateFigures: true,
    isolateTables: true,
    excludeChrome: true,
    detectPoetry: true,
    detectMarginalia: true,
    detectFootnotes: true,
    detectHeadings: true,
    detectQuotes: true,
    detectEquations: true,
    detectCaptions: true,
    detectReadingOrderRtl: true,
    preserveUnknownRegions: true,
    useFootnoteEngine: true,
    // 5) المتن والحواشي (إعدادات العرض)
    displayMode: 'body_and_footnotes', // 'body_and_footnotes' | 'body_only' | 'separate'
    showFootnoteLinks: true,
    // 6) الصور والجداول والمناطق غير المؤكدة (إعدادات العرض)
    showFigurePlaceholders: true,
    showOriginalImagesInReader: true,
    showCaptions: true,
    figureInternalTextMode: 'separate_collapsed', // 'separate_collapsed' | 'hidden' | 'inline_note'
    showTablesStructured: true,
    showUnknownRegions: true,
    showBboxOverlay: true,
    // 7) الدقة والمراجعة
    lowConfidenceThreshold: 0.55,
    uncertainHandling: 'flag_review', // 'flag_review' | 'warn_only' | 'raw_only' | 'hide_from_search'
    // 8) الأداء والموارد
    perfPreset: 'balanced', // 'battery' | 'balanced' | 'performance'
    intraOpThreads: 2,
    idleUnloadMs: 90000,
    ttsBatchYieldMs: 120,
    thermalModerateYieldMs: 200,
    respectTtsPriority: true,
    thermalDefer: true,
    lowMemThrottle: true,
    // 10) البحث والفهرسة
    preferNativeText: true,
    showOcrBadge: true,
    showProcessingStatus: true,
    scheduleUnprocessedOnSearch: false,
    // 11) القراءة الصوتية (TTS)
    ttsSkipStructured: true,
    ttsReadBody: true,
    ttsReadHeadings: true,
    ttsReadFootnotes: false,
    ttsReadTables: false,
    ttsSkipPageNumbers: true,
    ttsSkipFigureText: true,
    ttsReadingOrder: 'logical' // 'logical' | 'body_then_footnotes'
  });

  const STATIC_MODEL_MANIFEST = Object.freeze({
    modelId: 'waraqa-v1-int8',
    modelVersion: 'waraqa-v1-int8-2026',
    license: 'Apache-2.0',
    source: 'نموذج Waraqa v1 (INT8) — مضمّن داخل أصول Android للعمل دون إنترنت',
    totalBytes: 19259007,
    gate0VerifiedOnDevice: false,
    files: {
      detector: {
        file: 'lines.onnx',
        bytes: 4826590,
        sha256: '6e58ad7b36ebe196f8dfabc26bb5a47e2dde247d8aba0c084149a00ef67af85e'
      },
      recognizer: {
        file: 'v1-int8.onnx',
        bytes: 14430201,
        sha256: '37acb6288f5d557b0dbf16cbd864baa7aedd6cd10e630fbf8f4f2b5ce5b9f8a6'
      },
      alphabet: {
        file: 'alphabet.json',
        bytes: 2216,
        sha256: '99f7cd1befabb3ebd2d7f4af493b54bbd48a200ad2fbca0f355dc9cfd2f8fead'
      }
    }
  });

  const PAUSE_LABELS = Object.freeze({
    none: 'جاهز',
    user: 'موقوف يدوياً',
    tts_playing: 'مخفّض أثناء القراءة الصوتية (TTS)',
    low_memory: 'موقوف مؤقتاً لضغط الذاكرة',
    thermal_pressure: 'مخفّض/موقوف لحماية الحرارة',
    cpu_pressure: 'مخفّض لضغط المعالج',
    source_permission_lost: 'فُقدت صلاحية قراءة الملف',
    source_changed: 'تغيّر الملف المصدر',
    model_error: 'خطأ في سلامة/تحميل النموذج'
  });

  const ENGINE_STATE_LABELS = Object.freeze({
    UNINITIALIZED: 'غير مهيّأ بعد (تحميل عند الطلب)',
    LOADING: 'جارٍ تحميل النموذج…',
    READY: 'جاهز للعمل دون إنترنت',
    PAUSED: 'متوقف مؤقتاً',
    ERROR_DISABLED: 'معطّل بسبب خطأ في النموذج'
  });

  const VALID_DISPLAY_MODES = ['body_and_footnotes', 'body_only', 'separate'];
  const VALID_FIG_TEXT_MODES = ['separate_collapsed', 'hidden', 'inline_note'];
  const VALID_UNCERTAIN_MODES = ['flag_review', 'warn_only', 'raw_only', 'hide_from_search'];
  const VALID_PERF_PRESETS = ['battery', 'balanced', 'performance'];
  const VALID_TTS_ORDER = ['logical', 'body_then_footnotes'];

  /* ---------- دوال نقية قابلة للاختبار الأحادي في Node ---------- */

  function isOcrExtension(ext) {
    const clean = String(ext || '').toLowerCase().replace(/^\./, '').trim();
    if (root.MaktabatunaFormatRegistry?.isOcrExt) {
      return root.MaktabatunaFormatRegistry.isOcrExt(clean);
    }
    return OCR_EXTS.has(clean);
  }

  function sourceTypeForExt(ext) {
    const clean = String(ext || '').toLowerCase().replace(/^\./, '').trim();
    if (root.MaktabatunaFormatRegistry?.isImageExt) {
      return root.MaktabatunaFormatRegistry.isImageExt(clean) ? 'single_image' : 'pdf_renderer';
    }
    return IMAGE_EXTS.has(clean) ? 'single_image' : 'pdf_renderer';
  }

  function stripArabicDiacritics(str) {
    return String(str ?? '').replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');
  }

  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const validProfile = PROFILES.some(p => p.id === src.profileId) ? src.profileId : DEFAULT_SETTINGS.profileId;
    const validPreset = PRESETS.some(p => p.id === src.presetId) || src.presetId === 'custom'
      ? src.presetId
      : DEFAULT_SETTINGS.presetId;
    const validBackend = ['CPU', 'XNNPACK', 'NNAPI'].includes(String(src.requestedBackend || '').toUpperCase())
      ? String(src.requestedBackend).toUpperCase()
      : 'CPU';
    const clampNum = (v, min, max, fallback) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    };
    const pick = (val, allowed, fallback) => (allowed.includes(val) ? val : fallback);

    // ترحيل آمن من المخطط v1 إلى v2 دون فقدان تفضيلات المستخدم السابقة
    const v1TtsSkip = src.ttsSkipStructured !== false;

    return {
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      presetId: validPreset,
      enabled: src.enabled !== false,
      onDemandEnabled: src.onDemandEnabled !== false,
      onSearchEnabled: src.onSearchEnabled !== false,
      onImportBookPrompt: src.onImportBookPrompt !== false,
      autoUnprocessedOnSearch: src.autoUnprocessedOnSearch === true,
      p3BackgroundEnabled: src.p3BackgroundEnabled === true, // false إلا إذا فعّلها المستخدم صراحةً

      profileId: validProfile,
      requestedBackend: validBackend,
      enableAutoInvert: src.enableAutoInvert !== false,
      enableDeskew: src.enableDeskew !== false,
      enableShadowRemoval: src.enableShadowRemoval !== false,
      enableLocalContrast: src.enableLocalContrast !== false,
      enableDenoise: src.enableDenoise !== false,
      enableSmallTextUpscale: src.enableSmallTextUpscale !== false,
      heritageMode: src.heritageMode === true,
      preserveDiacritics: src.preserveDiacritics !== false,

      isolateFigures: src.isolateFigures !== false,
      isolateTables: src.isolateTables !== false,
      excludeChrome: src.excludeChrome !== false,
      detectPoetry: src.detectPoetry !== false,
      detectMarginalia: src.detectMarginalia !== false,
      detectFootnotes: src.detectFootnotes !== false,
      detectHeadings: src.detectHeadings !== false,
      detectQuotes: src.detectQuotes !== false,
      detectEquations: src.detectEquations !== false,
      detectCaptions: src.detectCaptions !== false,
      detectReadingOrderRtl: src.detectReadingOrderRtl !== false,
      preserveUnknownRegions: src.preserveUnknownRegions !== false,
      useFootnoteEngine: src.useFootnoteEngine !== false,

      displayMode: pick(src.displayMode, VALID_DISPLAY_MODES, DEFAULT_SETTINGS.displayMode),
      showFootnoteLinks: src.showFootnoteLinks !== false,

      showFigurePlaceholders: src.showFigurePlaceholders !== false,
      showOriginalImagesInReader: src.showOriginalImagesInReader !== false,
      showCaptions: src.showCaptions !== false,
      figureInternalTextMode: pick(src.figureInternalTextMode, VALID_FIG_TEXT_MODES, DEFAULT_SETTINGS.figureInternalTextMode),
      showTablesStructured: src.showTablesStructured !== false,
      showUnknownRegions: src.showUnknownRegions !== false,
      showBboxOverlay: src.showBboxOverlay !== false,

      lowConfidenceThreshold: clampNum(src.lowConfidenceThreshold, 0.2, 0.9, DEFAULT_SETTINGS.lowConfidenceThreshold),
      uncertainHandling: pick(src.uncertainHandling, VALID_UNCERTAIN_MODES, DEFAULT_SETTINGS.uncertainHandling),

      perfPreset: pick(src.perfPreset, VALID_PERF_PRESETS, DEFAULT_SETTINGS.perfPreset),
      intraOpThreads: Math.round(clampNum(src.intraOpThreads, 1, 4, DEFAULT_SETTINGS.intraOpThreads)),
      idleUnloadMs: Math.round(clampNum(src.idleUnloadMs, 15000, 600000, DEFAULT_SETTINGS.idleUnloadMs)),
      ttsBatchYieldMs: Math.round(clampNum(src.ttsBatchYieldMs, 0, 1000, DEFAULT_SETTINGS.ttsBatchYieldMs)),
      thermalModerateYieldMs: Math.round(clampNum(src.thermalModerateYieldMs, 0, 1500, DEFAULT_SETTINGS.thermalModerateYieldMs)),
      respectTtsPriority: src.respectTtsPriority !== false,
      thermalDefer: src.thermalDefer !== false,
      lowMemThrottle: src.lowMemThrottle !== false,

      preferNativeText: src.preferNativeText !== false,
      showOcrBadge: src.showOcrBadge !== false,
      showProcessingStatus: src.showProcessingStatus !== false,
      scheduleUnprocessedOnSearch: src.scheduleUnprocessedOnSearch === true,

      ttsSkipStructured: v1TtsSkip,
      ttsReadBody: src.ttsReadBody !== false,
      ttsReadHeadings: src.ttsReadHeadings !== false,
      ttsReadFootnotes: src.ttsReadFootnotes === true,
      ttsReadTables: src.ttsReadTables === true,
      ttsSkipPageNumbers: typeof src.ttsSkipPageNumbers === 'boolean' ? src.ttsSkipPageNumbers : v1TtsSkip,
      ttsSkipFigureText: typeof src.ttsSkipFigureText === 'boolean' ? src.ttsSkipFigureText : v1TtsSkip,
      ttsReadingOrder: pick(src.ttsReadingOrder, VALID_TTS_ORDER, DEFAULT_SETTINGS.ttsReadingOrder)
    };
  }

  function applyPresetToSettings(current, presetId) {
    const preset = PRESETS.find(p => p.id === presetId);
    if (!preset) return normalizeSettings(current);
    return normalizeSettings({ ...(current || DEFAULT_SETTINGS), ...preset.patch, presetId: preset.id });
  }

  function buildProfileCallArgs(cfg) {
    const s = normalizeSettings(cfg || settings);
    return {
      profileId: s.profileId,
      enableAutoInvert: s.enableAutoInvert,
      enableDeskew: s.enableDeskew,
      enableShadowRemoval: s.enableShadowRemoval,
      enableLocalContrast: s.enableLocalContrast,
      enableDenoise: s.enableDenoise,
      enableSmallTextUpscale: s.enableSmallTextUpscale,
      heritageMode: s.heritageMode,
      lowConfidenceThreshold: s.lowConfidenceThreshold,
      isolateFigures: s.isolateFigures,
      isolateTables: s.isolateTables,
      excludeChrome: s.excludeChrome,
      detectPoetry: s.detectPoetry,
      detectMarginalia: s.detectMarginalia
    };
  }

  /**
   * يصنّف محتوى الصفحة بدقة قبل تقرير استخراج النص أو OCR.
   * الأنواع: 'native_text' | 'image_only' | 'mixed' | 'blank' | 'error'
   */
  function classifyPageContent(info) {
    if (!info || info.error) return 'error';
    const textLen = Number(info.nativeTextLength ?? info.textLength ?? 0);
    const hasImages = Boolean(info.hasImages || Number(info.imageCount || 0) > 0);
    const isPdf = info.sourceType === 'pdf_renderer' || String(info.ext || '').toLowerCase() === 'pdf';
    const extClean = String(info.ext || '').toLowerCase().replace(/^\./, '');
    const isSingleImage = info.sourceType === 'single_image' || (root.MaktabatunaFormatRegistry?.isImageExt ? root.MaktabatunaFormatRegistry.isImageExt(extClean) : IMAGE_EXTS.has(extClean));
    if (isSingleImage) return info.isBlank ? 'blank' : 'image_only';
    if (!isPdf && textLen > 0) return 'native_text';
    if (textLen >= 25 && hasImages) return 'mixed';
    if (textLen >= 25) return 'native_text';
    if (hasImages) return 'image_only';
    if (isPdf && textLen === 0 && info.imageCount === undefined) return 'image_only';
    return 'blank';
  }

  function makeDedupHitKey(bookKey, pageNo) {
    return `${String(bookKey || '')}|${Number(pageNo || 0)}`;
  }

  function mapSearchZoneForBridge(zone) {
    const z = String(zone || 'all').toLowerCase();
    if (z === 'footnotes' || z === 'footnote') return 'footnote';
    if (z === 'body') return 'body';
    if (z === 'table' || z === 'caption' || z === 'heading' || z === 'figure') return z;
    return 'all';
  }

  /**
   * يدمج نتائج البحث الأصلية (أولاً دائماً) مع نتائج OCR مع منع التكرار ومراعاة نطاق المتن/الحاشية/الجدول/الصورة.
   */
  function mergeAndDedupSearchHits(nativeHits, ocrHits, zone, opts) {
    const z = String(zone || 'all');
    const hideLowConf = Boolean(opts?.hideLowConfidence);
    const preferNative = opts?.preferNativeText !== false;
    const seen = new Set();
    const nativeList = Array.isArray(nativeHits) ? nativeHits : [];
    if (preferNative) {
      for (const nh of nativeList) {
        if (!nh) continue;
        seen.add(makeDedupHitKey(nh.bookKey ?? nh.key, nh.pageNo ?? nh.page));
      }
    }
    const appended = [];
    for (const oh of (Array.isArray(ocrHits) ? ocrHits : [])) {
      if (!oh) continue;
      if (hideLowConf && oh.isLowConfidence && !oh.isUserEdited) continue;
      const mz = String(oh.matchedZone || 'body');
      if (z === 'body' && ['footnote_candidate', 'marginal_note'].includes(mz)) continue;
      if ((z === 'footnotes' || z === 'footnote') && !['footnote_candidate', 'marginal_note'].includes(mz)) continue;
      if (z === 'table' && mz !== 'table') continue;
      if (z === 'caption' && mz !== 'caption') continue;
      if (z === 'heading' && mz !== 'heading') continue;
      if (z === 'figure' && mz !== 'figure') continue;
      const k = makeDedupHitKey(oh.bookKey, oh.pageNo);
      if (seen.has(k)) continue;
      seen.add(k);
      appended.push({
        bookKey: oh.bookKey,
        pageNo: Number(oh.pageNo || 1),
        snippet: String(oh.snippet || ''),
        matchedZone: mz,
        avgConfidence: Number(oh.avgConfidence || 0),
        isLowConfidence: Boolean(oh.isLowConfidence),
        isUserEdited: Boolean(oh.isUserEdited),
        status: oh.status || 'succeeded',
        source: 'ocr'
      });
    }
    return { native: nativeList, ocr: appended };
  }

  const ZONE_BADGE_LABELS = Object.freeze({
    body: 'متن',
    footnote_candidate: 'حاشية محتملة',
    marginal_note: 'هامش جانبي',
    table: 'جدول',
    caption: 'تعليق صورة',
    heading: 'عنوان',
    figure: 'نص داخل صورة'
  });

  function buildStructuredPage(pageData, overrideOpts) {
    if (!pageData) return null;
    if (pageData.document && pageData.document.schemaVersion === 3 && !overrideOpts) {
      return pageData.document;
    }
    const dm = root.MaktabatunaDocModel;
    if (!dm || typeof dm.buildPageDocument !== 'function') return null;
    const blocks = Array.isArray(pageData.blocks) ? pageData.blocks : [];
    const lines = blocks.map((b, i) => ({
      id: `ln_${i + 1}`,
      text: b.text || '',
      x0: Number(b.x0 || 0),
      y0: Number(b.y0 || 0),
      x1: Number(b.x1 || 0),
      y1: Number(b.y1 || 0),
      confidence: Number(b.avgConfidence ?? 0.9),
      regionType: b.regionType || 'line',
      regionId: b.regionId || ''
    }));
    const opts = {
      isolateFigures: settings.isolateFigures,
      isolateTables: settings.isolateTables,
      excludeChrome: settings.excludeChrome,
      detectPoetry: settings.detectPoetry,
      detectMarginalia: settings.detectMarginalia,
      detectFootnotes: settings.detectFootnotes,
      useFootnoteEngine: settings.useFootnoteEngine,
      ...(overrideOpts || {})
    };
    return dm.buildPageDocument({
      bookKey: pageData.bookKey || '',
      pageNo: Number(pageData.pageNo || 1),
      imageWidth: Number(pageData.imageWidth || 1000),
      imageHeight: Number(pageData.imageHeight || 1400),
      lines,
      figures: Array.isArray(pageData.figures) ? pageData.figures : [],
      rules: Array.isArray(pageData.rules) ? pageData.rules : []
    }, opts);
  }

  /**
   * يصيغ تصدير نص OCR بـ 5 صيغ:
   * 'formatted_text' | 'md' | 'html' | 'json' | 'raw'
   * مع الحفاظ على فواصل الصفحات والعناصر المنفصلة (صور/مخططات/جداول/حواشٍ) والتعديلات اليدوية والنص الخام.
   */
  function buildOcrExportText(bookTitle, exportData, format) {
    const rawFmt = String(format || 'md').toLowerCase();
    const fmt = rawFmt === 'txt' ? 'formatted_text' : (rawFmt === 'markdown' ? 'md' : rawFmt);
    const pages = Array.isArray(exportData?.pages) ? exportData.pages : [];
    const dm = root.MaktabatunaDocModel;
    const headerTitle = bookTitle || exportData?.bookKey || 'كتاب مصوّر';

    if (fmt === 'json') {
      return JSON.stringify({
        schemaVersion: 3,
        title: headerTitle,
        source: 'Maktabatuna Arabic Document Intelligence v3 (Waraqa v1 INT8 — Apache-2.0)',
        bookKey: exportData?.bookKey || '',
        pageCount: Number(exportData?.pageCount || pages.length),
        processedCount: pages.length,
        exportedAt: exportData?.exportedAt || Date.now(),
        pages: pages.map(p => ({
          pageNo: p.pageNo,
          status: p.status,
          avgConfidence: Number(p.avgConfidence || 0),
          isUserEdited: Boolean(p.isUserEdited),
          rawText: String(p.rawText || ''),
          userEditedText: p.userEditedText ?? null,
          effectiveText: String(p.effectiveText ?? (p.isUserEdited && p.userEditedText ? p.userEditedText : p.rawText || '')),
          document: p.document || buildStructuredPage(p) || null,
          blocks: Array.isArray(p.blocks) ? p.blocks : []
        }))
      }, null, 2);
    }

    if (fmt === 'html') {
      const parts = [
        '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">',
        `<title>${escHtml(headerTitle)} — OCR</title>`,
        '<style>body{font-family:system-ui,sans-serif;max-width:860px;margin:24px auto;padding:0 16px;line-height:1.9;color:#1d2623;background:#faf8f3}article{margin:24px 0;padding:18px;border:1px solid #d6d2c4;border-radius:10px;background:#fff}table{width:100%;border-collapse:collapse;margin:10px 0}th,td{border:1px solid #bbb;padding:6px 8px;text-align:start}figure{border:1px dashed #155f52;padding:10px;border-radius:8px;background:#f4faf8}footer{border-top:2px solid #ccc;margin-top:12px;padding-top:8px;font-size:.92em}</style>',
        '</head><body>',
        `<h1>${escHtml(headerTitle)}</h1>`,
        '<p><small>مستخرج بواسطة منظومة فهم المستندات العربية v3 (Waraqa v1 INT8 — Apache-2.0)</small></p>'
      ];
      for (const p of pages) {
        const doc = !p.isUserEdited ? (p.document || buildStructuredPage(p)) : null;
        if (doc && dm && typeof dm.renderDocumentAs === 'function') {
          parts.push(`<section><h3>صفحة ${Number(p.pageNo || 1)}</h3>${dm.renderDocumentAs(doc, 'html')}</section>`);
        } else {
          const eff = String(p.effectiveText ?? (p.isUserEdited && p.userEditedText ? p.userEditedText : p.rawText || ''));
          parts.push(`<article dir="rtl"><h3>صفحة ${Number(p.pageNo || 1)}${p.isUserEdited ? ' (مُعدّل يدوياً)' : ''}</h3><pre style="white-space:pre-wrap;font-family:inherit">${escHtml(eff)}</pre></article>`);
        }
      }
      parts.push('</body></html>');
      return parts.join('\n');
    }

    if (fmt === 'raw') {
      return pages.map(p => `=== صفحة ${p.pageNo} (خام) ===\n${String(p.rawText || '')}`).join('\n\n').trim() + '\n';
    }

    const lines = [];
    if (fmt === 'md') {
      lines.push(`# ${headerTitle}`);
      lines.push('> مستخرج بواسطة منظومة فهم المستندات العربية v3 (Waraqa v1 INT8 / Apache-2.0). النص الأصلي المصوّر هو المرجع الموثوق.');
      lines.push('');
    } else {
      lines.push(headerTitle);
      lines.push('المصدر: التعرف الضوئي وفهم المستندات العربية v3 (Waraqa v1 INT8)');
      lines.push('');
    }

    for (const p of pages) {
      const confPct = Math.round(Number(p.avgConfidence || 0) * 100);
      const flags = [];
      if (p.isUserEdited) flags.push('مُعدّل يدوياً');
      if (p.status === 'low_confidence' || Number(p.avgConfidence || 0) < 0.55) flags.push('ثقة منخفضة');
      const flagStr = flags.length ? ` — ${flags.join('، ')}` : '';
      lines.push(fmt === 'md'
        ? `## صفحة ${p.pageNo} (ثقة ${confPct}%${flagStr})`
        : `========== صفحة ${p.pageNo} (ثقة ${confPct}%${flagStr}) ==========`);

      const doc = !p.isUserEdited ? (p.document || buildStructuredPage(p)) : null;
      if (doc && dm && typeof dm.renderDocumentAs === 'function') {
        lines.push(dm.renderDocumentAs(doc, fmt === 'md' ? 'markdown' : 'text').trim());
      } else {
        const blocks = Array.isArray(p.blocks) ? p.blocks : [];
        if (!p.isUserEdited && blocks.length) {
          const body = blocks.filter(b => b.regionType !== 'margin_or_footnote_candidate').map(b => b.text).filter(Boolean);
          const fns = blocks.filter(b => b.regionType === 'margin_or_footnote_candidate').map(b => b.text).filter(Boolean);
          if (body.length) lines.push(body.join('\n'));
          if (fns.length) {
            lines.push('');
            lines.push(fmt === 'md' ? '### الحواشي' : '[الحواشي]');
            lines.push(fns.join('\n'));
          }
        } else {
          lines.push(String(p.effectiveText ?? (p.isUserEdited && p.userEditedText ? p.userEditedText : p.rawText || '')));
          if (p.isUserEdited && p.rawText) {
            lines.push('');
            lines.push(fmt === 'md' ? '> النص الخام الأصلي محفوظ في قاعدة البيانات ولم يُحذف.' : '[ملاحظة: النص الخام الأصلي محفوظ في قاعدة البيانات ولم يُحذف]');
          }
        }
      }
      lines.push('');
    }
    return lines.join('\n').trim() + '\n';
  }

  /**
   * مدير اشتراكات البحث: يضمن أن إلغاء queryToken قديم لا يقتل مهمة مشتركة ما زال يطلبها مشترك آخر.
   */
  function createQuerySubscriptionManager() {
    const jobSubs = new Map(); // jobKey -> Set<subscriberId>
    let currentToken = null;
    let seq = 0;
    return {
      nextToken(prefix = 'ocr_q') {
        currentToken = `${prefix}_${++seq}`;
        return currentToken;
      },
      getCurrentToken() {
        return currentToken;
      },
      attach(jobKey, subscriberId) {
        if (!jobKey || !subscriberId) return;
        let set = jobSubs.get(jobKey);
        if (!set) { set = new Set(); jobSubs.set(jobKey, set); }
        set.add(subscriberId);
      },
      detachSubscriber(subscriberId) {
        const orphaned = [];
        for (const [k, set] of jobSubs) {
          if (!set.has(subscriberId)) continue;
          set.delete(subscriberId);
          if (set.size === 0) {
            jobSubs.delete(k);
            orphaned.push(k);
          }
        }
        return orphaned;
      },
      activeSubscriberCount(jobKey) {
        return jobSubs.get(jobKey)?.size || 0;
      }
    };
  }

  function formatBytes(bytes) {
    const b = Math.max(0, Number(bytes || 0));
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function escHtml(s) {
    return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function fmtDisplayText(s) {
    return settings.preserveDiacritics ? String(s ?? '') : stripArabicDiacritics(s);
  }

  /* ---------- حالة المنسق الحية ---------- */

  let settings = loadSettings();
  let lastSeq = 0;
  let unsubscribeBridge = null;
  let nativeStatus = null;
  let nativeModelInfo = null;
  let nativeStats = null;
  let diagnosticsData = null;
  let readerViewMode = 'text'; // 'text' | 'image' | 'side'
  const querySubs = createQuerySubscriptionManager();
  let activeSearchToken = null;
  let activeSearchRunId = 0;
  const uiListeners = new Set();
  const openSectionIds = new Set(['modes', 'quality']);

  function loadSettings() {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(SETTINGS_KEY) : null;
      return normalizeSettings(raw ? JSON.parse(raw) : {});
    } catch (_) {
      return normalizeSettings({});
    }
  }

  function saveSettings() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      }
    } catch (_) {}
  }

  function bridge() {
    return root.MaktabatunaAndroidBridge?.ocr || null;
  }

  function isNativeAvailable() {
    return !!(bridge() && typeof bridge().isAvailable === 'function' && bridge().isAvailable());
  }

  function notifyUi(event, payload) {
    uiListeners.forEach(fn => {
      try { fn(event, payload); } catch (_) {}
    });
  }

  function onEvent(fn) {
    if (typeof fn !== 'function') return () => {};
    uiListeners.add(fn);
    return () => uiListeners.delete(fn);
  }

  async function syncNativeConfig() {
    if (!isNativeAvailable()) return false;
    try {
      await bridge().updateConfig({
        requestedBackend: settings.requestedBackend,
        intraOpThreads: settings.intraOpThreads,
        idleUnloadMs: settings.idleUnloadMs,
        p3BackgroundEnabled: settings.p3BackgroundEnabled,
        ttsBatchYieldMs: settings.respectTtsPriority ? settings.ttsBatchYieldMs : 0,
        thermalModerateYieldMs: settings.thermalDefer ? settings.thermalModerateYieldMs : 0
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  async function refreshStatus() {
    if (!isNativeAvailable()) {
      nativeStatus = {
        initialized: false,
        nativeAvailable: false,
        engineState: 'UNAVAILABLE_WEB',
        p3BackgroundEnabled: settings.p3BackgroundEnabled,
        requestedBackend: settings.requestedBackend,
        actualBackend: null,
        pauseReason: 'none',
        ttsActive: false,
        thermalLabel: 'غير متاح في المتصفح',
        activeQueue: 0,
        queuedCount: 0,
        runningCount: 0,
        pausedCount: 0,
        gate0VerifiedOnDevice: false
      };
      nativeModelInfo = STATIC_MODEL_MANIFEST;
      nativeStats = {
        dbName: 'maktabatuna_ocr.db',
        dbBytes: 0,
        processedPages: 0,
        lowConfidencePages: 0,
        userEditedPages: 0,
        sourceCount: 0,
        queuedJobs: 0,
        runningJobs: 0,
        pausedJobs: 0,
        failedJobs: 0,
        fts5Available: false,
        fts5Tokenizer: 'android_only'
      };
      renderSettingsPanel();
      return nativeStatus;
    }

    try {
      const [st, stats, model] = await Promise.all([
        bridge().getStatus(),
        bridge().getStorageStats().catch(() => null),
        bridge().getModelInfo().catch(() => null)
      ]);
      nativeStatus = { ...st, nativeAvailable: true };
      if (typeof st.lastSeq === 'number') lastSeq = Math.max(lastSeq, st.lastSeq);
      if (stats) nativeStats = stats;
      if (model) nativeModelInfo = model;
    } catch (e) {
      nativeStatus = {
        initialized: false,
        nativeAvailable: true,
        engineState: 'ERROR_DISABLED',
        lastError: e?.message || String(e),
        gate0VerifiedOnDevice: false
      };
    }
    renderSettingsPanel();
    return nativeStatus;
  }

  function ensureBridgeSubscribed() {
    if (!isNativeAvailable() || unsubscribeBridge) return;
    unsubscribeBridge = bridge().subscribe((evName, payload) => {
      if (payload && typeof payload.seq === 'number') lastSeq = Math.max(lastSeq, payload.seq);
      notifyUi(evName, payload);
      if (evName === 'ocrPageReady' || evName === 'ocrStateChanged') {
        handleNativeProgressForActiveViews(evName, payload);
      }
    });
    bridge().drainEvents(lastSeq).then(res => {
      if (!res || !Array.isArray(res.events)) return;
      for (const ev of res.events) {
        if (typeof ev.seq === 'number') lastSeq = Math.max(lastSeq, ev.seq);
        if (ev.status === 'succeeded') handleNativeProgressForActiveViews('ocrPageReady', ev);
      }
      if (typeof res.lastSeq === 'number') lastSeq = Math.max(lastSeq, res.lastSeq);
    }).catch(() => {});
  }

  function handleNativeProgressForActiveViews(evName, payload) {
    if (!payload) return;
    try {
      const cur = root.S?.cur;
      if (evName === 'ocrPageReady' && cur && cur.key === payload.bookKey && Number(cur.page) === Number(payload.pageNo)) {
        root.goPage?.(cur.page, { keepScroll: true, hl: !!root.S?.query });
      }
    } catch (_) {}
    const idxView = typeof document !== 'undefined' ? document.getElementById('v-index') : null;
    if (idxView && idxView.classList.contains('on')) {
      refreshStatus();
    }
  }

  async function updateSettings(patch, opts) {
    const nextPatch = { ...(patch || {}) };
    if (!opts?.keepPreset && !('presetId' in nextPatch)) {
      nextPatch.presetId = 'custom';
    }
    settings = normalizeSettings({ ...settings, ...nextPatch });
    saveSettings();
    if (!opts?.skipRender) renderSettingsPanel();
    notifyUi('settingsChanged', settings);
    await syncNativeConfig();
    return settings;
  }

  async function applyPreset(presetId) {
    settings = applyPresetToSettings(settings, presetId);
    saveSettings();
    renderSettingsPanel();
    notifyUi('settingsChanged', settings);
    await syncNativeConfig();
    return settings;
  }

  async function resetDefaults() {
    settings = normalizeSettings({ ...DEFAULT_SETTINGS });
    saveSettings();
    renderSettingsPanel();
    notifyUi('settingsChanged', settings);
    await syncNativeConfig();
    return settings;
  }

  /* ---------- التكامل مع البحث الموحّد (تدريجي دون إعادة رسم) ---------- */

  function getOcrCandidateBooks(allowed) {
    const books = root.S?.booksArr || [];
    const out = [];
    for (const m of books) {
      if (!m || !m.ocrCandidate) continue;
      if (allowed && !allowed.has(m.key)) continue;
      out.push(m);
    }
    return out;
  }

  function cancelActiveSearchSubscription() {
    if (!activeSearchToken) return;
    const oldToken = activeSearchToken;
    activeSearchToken = null;
    const orphaned = querySubs.detachSubscriber(oldToken);
    if (isNativeAvailable()) {
      bridge().unsubscribe({ subscriberId: oldToken }).catch(() => {});
    }
    return orphaned;
  }

  async function enqueueSearchPages(candidateBooks, token) {
    let enq = 0;
    const profileArgs = buildProfileCallArgs(settings);
    for (const b of candidateBooks.slice(0, 8)) {
      if (!b.sourceUri) continue;
      const summary = await bridge().getBookSummary({ bookKey: b.key }).catch(() => null);
      const doneSet = new Set(summary?.processedPages || []);
      const maxP = Math.max(1, Number(summary?.pageCount || b.pageCount || 1));
      const todo = [];
      for (let p = 1; p <= maxP && todo.length < 10; p++) {
        if (!doneSet.has(p)) todo.push(p);
      }
      if (!todo.length) continue;
      const res = await bridge().enqueuePages({
        bookKey: b.key,
        uri: b.sourceUri,
        sourceType: b.sourceType || sourceTypeForExt(b.ext),
        pageNos: todo,
        priority: 1, // P1_SEARCH
        subscriberId: token,
        ...profileArgs
      });
      enq += Number(res?.enqueued || 0);
      (res?.dedupKeys || []).forEach(k => querySubs.attach(k, token));
    }
    return enq;
  }

  function renderUnprocessedBanner(listEl, candidateBooks, unprocessedTotal) {
    if (!listEl) return;
    const existing = listEl.parentElement?.querySelector('.ocr-search-banner');
    if (existing) existing.remove();
    if (!candidateBooks.length || !settings.enabled || !settings.onSearchEnabled || !settings.showProcessingStatus) return;

    const banner = document.createElement('div');
    banner.className = 'ocr-search-banner';
    const isNat = isNativeAvailable();
    if (isNat) {
      banner.innerHTML = `
        <span>توجد <b>${candidateBooks.length}</b> ملفات مصوّرة / PDF${unprocessedTotal > 0 ? ` (منها نحو <b>${unprocessedTotal}</b> صفحة غير مفهرسة)` : ''}. تظهر نتائج OCR تدريجياً أسفل النتائج الأصلية.</span>
        <button type="button" class="pri" data-ocr-scan-search="1">فحص الصفحات غير المفهرسة (P1)</button>
      `;
    } else {
      banner.innerHTML = `
        <span>توجد <b>${candidateBooks.length}</b> ملفات مصوّرة / PDF مسجّلة. يتطلب فحصها بمحرك <b>Waraqa v1</b> تشغيل تطبيق Android (وضع المتصفح لا يزعم تشغيل OCR محلياً).</span>
      `;
    }
    const btn = banner.querySelector('[data-ocr-scan-search]');
    if (btn) {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'جارٍ الإضافة إلى الطابور (P1)…';
        try {
          const token = activeSearchToken || querySubs.nextToken('ocr_s');
          const enq = await enqueueSearchPages(candidateBooks, token);
          btn.textContent = enq > 0 ? `أُضيفت ${enq} صفحة للفحص التدريجي` : 'لا توجد صفحات جديدة للفحص';
          if (typeof root.toast === 'function' && enq > 0) root.toast(`بدأ فحص ${enq} صفحة مصوّرة (P1) — ستظهر النتائج فور اكتمالها`);
        } catch (e) {
          btn.disabled = false;
          btn.textContent = 'إعادة المحاولة';
          if (typeof root.toast === 'function') root.toast('تعذر جدولة فحص OCR: ' + (e?.message || e));
        }
      });
    }
    listEl.parentElement?.insertBefore(banner, listEl);
  }

  function appendOcrHitElement(listEl, hit) {
    if (!listEl || !hit) return;
    const dedupAttr = `${hit.bookKey}|${hit.pageNo}`;
    if (listEl.querySelector(`.hit[data-ocr-key="${CSS.escape(dedupAttr)}"]`)) return;
    const m = root.S?.books?.get?.(hit.bookKey) || { title: hit.bookKey };
    const title = typeof root.bookTitle === 'function' ? root.bookTitle(m) : (m.title || hit.bookKey);
    const author = typeof root.authorLine === 'function' ? root.authorLine(m) : '';
    const confPct = Math.round(Number(hit.avgConfidence || 0) * 100);
    const mz = String(hit.matchedZone || 'body');
    const zoneLabel = ZONE_BADGE_LABELS[mz] || 'متن';
    const zoneCls = mz !== 'body' ? ` zone-${escHtml(mz.replace('_candidate', ''))}` : '';
    const showBadge = settings.showOcrBadge;
    const art = document.createElement('article');
    art.className = `hit hit-ocr${hit.isLowConfidence && settings.uncertainHandling !== 'raw_only' ? ' is-low-conf' : ''}`;
    art.dataset.open = hit.bookKey;
    art.dataset.page = String(hit.pageNo);
    art.dataset.ocrKey = dedupAttr;
    art.dataset.ocrJump = '1';
    art.innerHTML = `
      <div class="hh">
        <span class="t">${escHtml(title)}${showBadge ? `<span class="hit-ocr-badge${hit.isLowConfidence ? ' low' : ''}${zoneCls}">OCR ${confPct}% · ${zoneLabel}</span>` : ''}${hit.isUserEdited ? '<span class="hit-ocr-badge edited">مُعدّل يدوياً</span>' : ''}</span>
        <span class="pg">ص ${hit.pageNo}</span>
      </div>
      ${author ? `<div class="m">${escHtml(author)}</div>` : ''}
      <p class="snip">${escHtml(fmtDisplayText(hit.snippet || ''))}</p>
    `;
    listEl.appendChild(art);
  }

  /**
   * يُستدعى بعد رسم النتائج الأصلية في `doSearch`؛ يضيف نتائج OCR تدريجياً دون إعادة رسم القائمة أو فقدان موضع التمرير.
   */
  async function attachSearchHits(query, zone, allowed, runId) {
    cancelActiveSearchSubscription();
    activeSearchRunId = runId;
    const listEl = typeof document !== 'undefined' ? document.getElementById('resList') : null;
    if (!listEl) return;
    const oldBanner = listEl.parentElement?.querySelector('.ocr-search-banner');
    if (oldBanner) oldBanner.remove();

    if (!settings.enabled || !settings.onSearchEnabled || !query || query.trim().length < 2) return;

    const candidates = getOcrCandidateBooks(allowed);
    if (!isNativeAvailable()) {
      if (candidates.length) renderUnprocessedBanner(listEl, candidates, 0);
      return;
    }

    const token = querySubs.nextToken('ocr_s');
    activeSearchToken = token;
    ensureBridgeSubscribed();

    try {
      const bridgeZone = mapSearchZoneForBridge(zone);
      const res = await bridge().search({
        query: query.trim(),
        zone: bridgeZone,
        limit: 60
      });
      if (runId !== activeSearchRunId || token !== activeSearchToken) return;

      const existingNative = [];
      listEl.querySelectorAll('.hit[data-open]').forEach(el => {
        existingNative.push({ bookKey: el.dataset.open, pageNo: Number(el.dataset.page || 1) });
      });
      const filteredRaw = (res?.hits || []).filter(h => !allowed || allowed.has(h.bookKey));
      const merged = mergeAndDedupSearchHits(existingNative, filteredRaw, zone, {
        hideLowConfidence: settings.uncertainHandling === 'hide_from_search',
        preferNativeText: settings.preferNativeText
      });
      const scrollBefore = listEl.parentElement?.scrollTop || 0;

      if (merged.ocr.length) {
        const emptyEl = listEl.querySelector('.empty');
        if (emptyEl) emptyEl.remove();
        for (const h of merged.ocr) appendOcrHitElement(listEl, h);
        const sumEl = document.getElementById('resSum');
        if (sumEl) {
          sumEl.insertAdjacentHTML('beforeend', ` · + <b>${merged.ocr.length}</b> نتيجة OCR`);
        }
        if (listEl.parentElement) listEl.parentElement.scrollTop = scrollBefore;
      }

      if (candidates.length) {
        let unprocessed = 0;
        for (const b of candidates.slice(0, 12)) {
          const s = await bridge().getBookSummary({ bookKey: b.key }).catch(() => null);
          if (runId !== activeSearchRunId) return;
          if (s && s.pageCount > s.processedCount) unprocessed += (s.pageCount - s.processedCount);
        }
        if ((settings.scheduleUnprocessedOnSearch || settings.autoUnprocessedOnSearch) && unprocessed > 0) {
          enqueueSearchPages(candidates, token).catch(() => {});
        }
        renderUnprocessedBanner(listEl, candidates, unprocessed);
      }
    } catch (_) {
      // Safe degradation — native search results remain intact
    }
  }

  /* ---------- التكامل مع القارئ والنسخ والتصدير ---------- */

  async function getBookPagesForReader(meta) {
    const ext = String(meta?.ext || '').toLowerCase();
    const sType = meta?.sourceType || sourceTypeForExt(ext);
    let pageCount = Math.max(1, Number(meta?.pageCount || 1));
    const processedMap = new Map();

    if (isNativeAvailable() && meta?.sourceUri) {
      try {
        const info = await bridge().inspectSource({
          bookKey: meta.key,
          uri: meta.sourceUri,
          sourceType: sType
        });
        if (info?.pageCount > 0) pageCount = info.pageCount;
      } catch (_) {}
      try {
        const summary = await bridge().getBookSummary({ bookKey: meta.key });
        if (summary?.processedPages?.length) {
          for (const pno of summary.processedPages) processedMap.set(Number(pno), null);
        }
      } catch (_) {}
    }

    const list = [];
    const by = new Map();
    for (let p = 1; p <= pageCount; p++) {
      const rec = {
        page: p,
        label: String(p),
        text: '',
        ocrPending: true,
        ocrBacked: true
      };
      list.push(rec);
      by.set(p, rec);
    }
    return { key: meta.key, list, by, toc: [], ocrBacked: true, processedMap };
  }

  function renderOcrBlocksHtml(blocks, queryText) {
    const normQ = queryText && root.MaktabatunaFormats
      ? root.MaktabatunaFormats.normalizeArabic(queryText, 'search_smart')
      : String(queryText || '').trim().toLowerCase();
    const firstTok = normQ.split(/\s+/).filter(t => t.length >= 2)[0] || '';
    const sorted = (Array.isArray(blocks) ? blocks.slice() : []).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const showWarn = settings.uncertainHandling !== 'raw_only';
    return sorted.map(b => {
      const low = showWarn && Number(b.avgConfidence || 0) < settings.lowConfidenceThreshold;
      const isFn = b.regionType === 'margin_or_footnote_candidate';
      if (isFn && settings.displayMode === 'body_only') return '';
      const normLine = root.MaktabatunaFormats
        ? root.MaktabatunaFormats.normalizeArabic(b.text || '', 'search_smart')
        : String(b.text || '').toLowerCase();
      const isTarget = firstTok && normLine.includes(firstTok);
      const cls = ['ocr-line'];
      if (low) cls.push('is-low-conf');
      if (isFn) cls.push('is-footnote-candidate');
      if (isTarget) cls.push('is-search-target');
      return `<span class="${cls.join(' ')}" data-region-type="${escHtml(b.regionType || 'line')}" data-x0="${Number(b.x0 || 0).toFixed(4)}" data-y0="${Number(b.y0 || 0).toFixed(4)}" data-x1="${Number(b.x1 || 0).toFixed(4)}" data-y1="${Number(b.y1 || 0).toFixed(4)}" title="ثقة ${Math.round(Number(b.avgConfidence || 0) * 100)}%">${escHtml(fmtDisplayText(b.text || ''))}</span>`;
    }).filter(Boolean).join('\n');
  }

  function renderStructuredDocHtml(doc, queryText, fnAnalysis) {
    const normQ = queryText && root.MaktabatunaFormats
      ? root.MaktabatunaFormats.normalizeArabic(queryText, 'search_smart')
      : String(queryText || '').trim().toLowerCase();
    const firstTok = normQ.split(/\s+/).filter(t => t.length >= 2)[0] || '';
    const els = Array.isArray(doc?.elements) ? doc.elements : [];
    const tblMap = new Map((doc?.tables || []).map(t => [t.tableId, t]));
    const figMap = new Map((doc?.figures || []).map(f => [f.figureId, f]));
    const linkedKeys = settings.showFootnoteLinks
      ? new Set((fnAnalysis?.items || []).filter(it => it.linkStatus === 'linked' && it.hasMarker).map(it => it.key))
      : new Set();
    const markLow = settings.uncertainHandling === 'flag_review' || settings.uncertainHandling === 'warn_only' || settings.uncertainHandling === 'hide_from_search';
    const rawOnly = settings.uncertainHandling === 'raw_only';

    const highlightClass = (txt) => {
      if (!firstTok) return '';
      const norm = root.MaktabatunaFormats
        ? root.MaktabatunaFormats.normalizeArabic(txt || '', 'search_smart')
        : String(txt || '').toLowerCase();
      return norm.includes(firstTok) ? ' is-search-target' : '';
    };

    const decorateBodyAnchors = (txt) => {
      const safe = escHtml(fmtDisplayText(txt || ''));
      if (!linkedKeys.size) return safe;
      return safe.replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹]+|\([٠-٩0-9]{1,3}\)|\[[٠-٩0-9]{1,3}\])/g, (tok) => {
        const fnEng = root.MaktabatunaFootnoteEngine;
        const key = fnEng?.normalizeMarkerKey ? fnEng.normalizeMarkerKey(tok) : '';
        if (key && linkedKeys.has(key)) {
          return `<a class="ocr-fn-ref" data-ocr-jump-fn="${escHtml(key)}" href="#ocr-fn-${escHtml(key)}">${tok}</a>`;
        }
        return tok;
      });
    };

    const parts = ['<article class="ocr-doc-article" dir="rtl">'];
    const headers = els.filter(e => e.type === 'header');
    const pageNums = els.filter(e => e.type === 'page_number');
    if (settings.excludeChrome && (headers.length || pageNums.length)) {
      parts.push('<div class="ocr-doc-chrome" data-fn-ui="1">');
      headers.forEach(h => parts.push(`<span class="ocr-doc-hdr-chip">${escHtml(fmtDisplayText(h.text))}</span>`));
      pageNums.forEach(pn => parts.push(`<span class="ocr-doc-pg-chip">رقم الصفحة: ${escHtml(pn.text)}</span>`));
      parts.push('</div>');
    }

    const orderedEls = settings.detectReadingOrderRtl
      ? els.slice().sort((a, b) => Number(a.readingOrder || 0) - Number(b.readingOrder || 0))
      : els;

    for (const el of orderedEls) {
      const lowCls = markLow && Number(el.confidence ?? 1) < settings.lowConfidenceThreshold ? ' is-low-conf' : '';
      const srchCls = highlightClass(el.text || el.rawText || '');
      switch (el.type) {
        case 'heading':
          if (settings.detectHeadings) {
            parts.push(`<h3 class="ocr-doc-heading${lowCls}${srchCls}" data-el-id="${escHtml(el.id)}">${escHtml(fmtDisplayText(el.text))}</h3>`);
          } else {
            parts.push(`<p class="ocr-doc-p ocr-line${lowCls}${srchCls}" data-el-id="${escHtml(el.id)}">${decorateBodyAnchors(el.text)}</p>`);
          }
          break;
        case 'paragraph':
        case 'main_text':
          parts.push(`<p class="ocr-doc-p ocr-line${lowCls}${srchCls}" data-el-id="${escHtml(el.id)}" title="ثقة ${Math.round(Number(el.confidence || 0) * 100)}%">${decorateBodyAnchors(el.text)}</p>`);
          break;
        case 'quote':
          if (settings.detectQuotes) {
            parts.push(`<blockquote class="ocr-doc-quote${lowCls}${srchCls}" data-el-id="${escHtml(el.id)}">${decorateBodyAnchors(el.text)}</blockquote>`);
          } else {
            parts.push(`<p class="ocr-doc-p ocr-line${lowCls}${srchCls}" data-el-id="${escHtml(el.id)}">${decorateBodyAnchors(el.text)}</p>`);
          }
          break;
        case 'poetry':
          parts.push(`<div class="ocr-doc-poetry${lowCls}${srchCls}" data-el-id="${escHtml(el.id)}">${escHtml(fmtDisplayText(el.text)).replace(/\n/g, '<br>')}</div>`);
          break;
        case 'equation':
          if (settings.detectEquations) {
            parts.push(`<div class="ocr-doc-eq" dir="ltr" data-el-id="${escHtml(el.id)}">${escHtml(el.text)}</div>`);
          } else {
            parts.push(`<p class="ocr-doc-p ocr-line${lowCls}${srchCls}" data-el-id="${escHtml(el.id)}">${escHtml(el.text)}</p>`);
          }
          break;
        case 'table': {
          const tbl = tblMap.get(el.id);
          if (tbl) {
            if (settings.showTablesStructured) {
              parts.push(`<div class="ocr-table-wrap${srchCls}" data-el-id="${escHtml(el.id)}">`);
              parts.push(`<div class="ocr-table-meta" data-fn-ui="1"><span>جدول (${tbl.rowCount}×${tbl.colCount}) · ثقة ${Math.round(Number(tbl.confidence || 0) * 100)}%</span>${tbl.hasExplicitGrid ? '<span class="ocr-chip ok">مُسطّر</span>' : '<span class="ocr-chip">بلا خطوط</span>'}${!rawOnly && tbl.needsReview ? `<span class="ocr-chip warn">يحتاج مراجعة${tbl.issues?.length ? ': ' + escHtml(tbl.issues.join('، ')) : ''}</span>` : ''}</div>`);
              parts.push(tbl.html || `<pre>${escHtml(tbl.markdown || '')}</pre>`);
              parts.push('</div>');
            } else {
              parts.push(`<pre class="ocr-table-fallback${srchCls}" data-el-id="${escHtml(el.id)}">${escHtml(tbl.markdown || el.text || '')}</pre>`);
            }
          }
          break;
        }
        case 'figure':
        case 'image':
        case 'diagram': {
          if (!settings.showFigurePlaceholders) break;
          const fg = figMap.get(el.id);
          const isDiag = el.type === 'diagram';
          const lbl = isDiag ? 'مخطط/رسم بياني' : 'صورة/شكل';
          const subtypeLabel = root.MaktabatunaDocModel?.FIGURE_SUBTYPE_LABELS_AR?.[fg?.subtype] || '';
          parts.push(`<figure class="ocr-doc-figure" data-el-id="${escHtml(el.id)}">`);
          parts.push(`<div class="ocr-doc-figure-head" data-fn-ui="1"><span>[${lbl}: ${escHtml(el.id)}]</span>${subtypeLabel ? `<span class="ocr-chip">${escHtml(subtypeLabel)}</span>` : ''}<span class="mute small">معزول عن المتن والقراءة الصوتية</span></div>`);
          if (settings.showCaptions && settings.detectCaptions && fg?.captionText) {
            parts.push(`<figcaption>${escHtml(fmtDisplayText(fg.captionText))}</figcaption>`);
          }
          if (fg?.internalText && settings.figureInternalTextMode !== 'hidden') {
            if (settings.figureInternalTextMode === 'inline_note') {
              parts.push(`<div class="ocr-doc-fig-inline-note" data-fn-ui="1"><b>نص داخل ${isDiag ? 'المخطط' : 'الصورة'}:</b> ${escHtml(fmtDisplayText(fg.internalText))}</div>`);
            } else {
              parts.push(`<details class="ocr-doc-fig-internal" data-fn-ui="1"><summary>عرض النص المرصود داخل ${isDiag ? 'المخطط' : 'الصورة'} (لا يُدمج بالمتن)</summary><pre>${escHtml(fmtDisplayText(fg.internalText))}</pre></details>`);
            }
          }
          parts.push('</figure>');
          break;
        }
        case 'unknown':
        case 'uncertain':
          if (settings.preserveUnknownRegions && settings.showUnknownRegions) {
            parts.push(`<div class="ocr-doc-unknown${srchCls}" data-el-id="${escHtml(el.id)}"><span class="ocr-doc-sec-label">منطقة غير مؤكدة التصنيف</span>${escHtml(fmtDisplayText(el.text || el.rawText || ''))}</div>`);
          }
          break;
        default:
          break;
      }
    }

    if (settings.displayMode !== 'body_only') {
      const marginals = els.filter(e => e.type === 'marginal_note');
      if (settings.detectMarginalia && marginals.length) {
        parts.push('<aside class="ocr-doc-marginalia"><div class="ocr-doc-sec-label" data-fn-ui="1">الهوامش الجانبية (حاشية)</div>');
        marginals.forEach(m => parts.push(`<div class="ocr-fn-item${highlightClass(m.text)}">${escHtml(fmtDisplayText(m.text))}</div>`));
        parts.push('</aside>');
      }

      const footnotes = els.filter(e => e.type === 'footnote');
      if (settings.detectFootnotes && footnotes.length) {
        const sepCls = settings.displayMode === 'separate' ? ' is-separated' : '';
        parts.push(`<footer class="ocr-doc-footnotes${sepCls}"><div class="ocr-doc-sec-label" data-fn-ui="1">الحواشي</div>`);
        const items = fnAnalysis?.items?.filter(it => !it.isMarginal) || [];
        if (items.length) {
          items.forEach(it => {
            const idAttr = it.hasMarker ? ` id="ocr-fn-${escHtml(it.key)}"` : '';
            const badge = it.isContinuation
              ? '<span class="ocr-chip">تتمة</span>'
              : (settings.showFootnoteLinks && it.linkStatus === 'linked'
                ? `<a class="ocr-fn-back" data-ocr-back-fn="${escHtml(it.key)}">(${escHtml(it.label)})</a>`
                : (it.hasMarker ? `<b>(${escHtml(it.label)})</b>` : ''));
            parts.push(`<div class="ocr-fn-item${highlightClass(it.text)}"${idAttr}>${badge}<span>${escHtml(fmtDisplayText(it.text))}</span></div>`);
          });
        } else {
          footnotes.forEach(fn => parts.push(`<div class="ocr-fn-item${highlightClass(fn.text)}"><span>${escHtml(fmtDisplayText(fn.text))}</span></div>`));
        }
        parts.push('</footer>');
      }
    }

    parts.push('</article>');
    return parts.join('\n');
  }

  function renderBboxOverlayHtml(doc) {
    if (!settings.showBboxOverlay) return '';
    const els = Array.isArray(doc?.elements) ? doc.elements : [];
    const interesting = els.filter(e => e.box && ['table', 'figure', 'diagram', 'image', 'footnote', 'marginal_note'].includes(e.type));
    if (!interesting.length) return '';
    return `<div class="ocr-bbox-overlay" aria-hidden="true">${interesting.map(e => {
      const b = e.box;
      const w = Math.max(0.01, b.x1 - b.x0);
      const h = Math.max(0.01, b.y1 - b.y0);
      const isNorm = b.x1 <= 1.2 && b.y1 <= 1.2;
      if (!isNorm) return '';
      return `<span class="ocr-bbox is-${escHtml(e.type)}" style="left:${(b.x0 * 100).toFixed(2)}%;top:${(b.y0 * 100).toFixed(2)}%;width:${(w * 100).toFixed(2)}%;height:${(h * 100).toFixed(2)}%" title="${escHtml(e.type)}"></span>`;
    }).join('')}</div>`;
  }

  async function renderReaderPage(bodyEl, meta, pageNo, rec, opts) {
    if (!bodyEl || !meta) return false;
    const isNat = isNativeAvailable();
    const sType = meta.sourceType || sourceTypeForExt(meta.ext);

    let pageData = null;
    if (isNat) {
      ensureBridgeSubscribed();
      try {
        const res = await bridge().getPageResult({ bookKey: meta.key, pageNo });
        if (res && res.found) pageData = res;
      } catch (_) {}
    }

    let doc = null;
    let fnAnalysis = null;
    if (pageData && !pageData.isUserEdited) {
      doc = buildStructuredPage(pageData);
      if (doc && doc.fnAnalysis) {
        fnAnalysis = doc.fnAnalysis;
      } else if (doc && settings.useFootnoteEngine && root.MaktabatunaFootnoteEngine?.analyzeStructuredPage) {
        const bodyTxt = (doc.elements || []).filter(e => ['heading', 'paragraph', 'main_text', 'quote', 'poetry'].includes(e.type)).map(e => e.text).join('\n');
        const fnLines = (doc.elements || []).filter(e => e.type === 'footnote').map(e => ({ id: e.id, text: e.text, box: e.box }));
        const mnLines = (doc.elements || []).filter(e => e.type === 'marginal_note').map(e => ({ id: e.id, text: e.text, box: e.box, side: e.metadata?.side }));
        fnAnalysis = root.MaktabatunaFootnoteEngine.analyzeStructuredPage({
          bodyText: bodyTxt,
          footnoteLines: fnLines,
          marginalLines: mnLines,
          hasExplicitDivider: Boolean(doc.hasFootnoteDivider)
        });
        doc.fnAnalysis = fnAnalysis;
      }
    }

    if (rec && pageData) {
      const effectiveTxt = pageData.effectiveText || pageData.rawText || '';
      rec.text = effectiveTxt;
      const ov = root.MaktabatunaFootnoteStore?.getOverride?.(meta.key, pageNo) || null;
      const fe = root.MaktabatunaFootnoteEngine;
      if (ov && fe?.applyManualOverride) {
        const mr = fe.applyManualOverride(effectiveTxt, ov);
        rec.fnAnalysis = mr || null;
        rec.ttsBodyText = mr ? String(mr.bodyText || '') : effectiveTxt;
        rec.ttsFootnotesText = (mr && mr.hasFootnotes && Array.isArray(mr.items))
          ? mr.items.map(it => String(it.rawText || '').trim()).filter(Boolean).join('\n')
          : '';
      } else if (doc && root.MaktabatunaDocModel?.buildTtsSafeBodyText) {
        rec.fnAnalysis = fnAnalysis || null;
        rec.ttsBodyText = root.MaktabatunaDocModel.buildTtsSafeBodyText(doc, getTtsStreamOptions());
        rec.ttsFootnotesText = root.MaktabatunaDocModel.buildTtsSafeBodyText(doc, { footnotesOnly: true });
      } else {
        rec.fnAnalysis = null;
        rec.ttsBodyText = doc?.ttsBodyText || effectiveTxt;
        rec.ttsFootnotesText = '';
      }
      rec.ocrPending = false;
    }

    const effectiveMode = (!settings.showOriginalImagesInReader && readerViewMode !== 'text')
      ? 'text'
      : readerViewMode;

    const toolbar = document.createElement('div');
    toolbar.className = 'ocr-reader-toolbar';
    toolbar.setAttribute('data-fn-ui', '1');

    const confPct = pageData ? Math.round(Number(pageData.avgConfidence || 0) * 100) : null;
    const statusChip = !settings.showProcessingStatus ? '' : (!isNat
      ? '<span class="ocr-chip warn">وضع المتصفح — يتطلب تطبيق Android</span>'
      : (pageData
        ? `<span class="ocr-chip ${pageData.status === 'low_confidence' ? 'warn' : 'ok'}">نص مستخرج بـ OCR (${confPct}%)${pageData.isUserEdited ? ' · مُعدّل يدوياً' : ''}</span>`
        : '<span class="ocr-chip">صفحة مصوّرة غير معالجة بعد</span>'));

    const structChips = doc ? [
      doc.tables?.length ? `<span class="ocr-chip">${doc.tables.length} جدول</span>` : '',
      doc.figures?.length ? `<span class="ocr-chip">${doc.figures.length} شكل/مخطط</span>` : '',
      fnAnalysis?.linkedCount ? `<span class="ocr-chip ok">${fnAnalysis.linkedCount} حاشية مربوطة</span>` : ''
    ].filter(Boolean).join('') : '';

    toolbar.innerHTML = `
      ${statusChip}${structChips}
      <span class="grow"></span>
      ${isNat ? `
        <button type="button" data-ocr-mode="text" class="${effectiveMode === 'text' ? 'is-active' : ''}">النص</button>
        ${settings.showOriginalImagesInReader ? `
          <button type="button" data-ocr-mode="image" class="${effectiveMode === 'image' ? 'is-active' : ''}">الصورة الأصلية</button>
          <button type="button" data-ocr-mode="side" class="${effectiveMode === 'side' ? 'is-active' : ''}">جنباً إلى جنب</button>
        ` : ''}
        <button type="button" data-ocr-run="1">${pageData ? 'إعادة المعالجة' : 'استخراج النص (P0)'}</button>
        ${pageData ? '<button type="button" data-ocr-edit="1">تعديل يدوي</button>' : ''}
        ${pageData ? '<button type="button" data-ocr-export="1">تصدير OCR</button>' : ''}
      ` : ''}
    `;

    const layout = document.createElement('div');
    layout.className = `ocr-reader-layout mode-${effectiveMode}`;

    const textPane = document.createElement('div');
    textPane.className = 'ocr-reader-text-pane';

    const imgPane = document.createElement('div');
    imgPane.className = 'ocr-reader-image-pane';
    imgPane.innerHTML = '<div class="mute small">جارٍ تحميل معاينة الصفحة الأصلية…</div>';

    if (!isNat) {
      textPane.innerHTML = '<div class="ocr-notice">هذا الكتاب مسجّل كملف مصوّر / PDF. يعمل محرك التعرف الضوئي العربي المحلي (<b>Waraqa v1 INT8 — Apache-2.0</b>) داخل تطبيق Android فقط لحماية الذاكرة والخصوصية، ولا يعرض المتصفح أي نص مصطنع.</div>';
    } else if (!pageData) {
      textPane.innerHTML = '<div class="ocr-notice">لم تُستخرج هذه الصفحة بعد. اضغط <b>«استخراج النص (P0)»</b> لمعالجتها الآن محلياً دون إنترنت، مع بقاء الصورة الأصلية هي المرجع الموثوق.</div>';
    } else {
      const qStr = opts?.hl && root.S?.query ? (root.S.query.q || '') : '';
      if (doc) {
        textPane.innerHTML = `<div class="ocr-disclaimer mute small" style="margin-bottom:8px" data-fn-ui="1">تحليل مستند عربي v3 (Waraqa v1 INT8) — تُعزل الصور والجداول والحواشي تلقائياً مع بقاء الصورة الأصلية هي المرجع الموثوق.</div>${renderStructuredDocHtml(doc, qStr, fnAnalysis)}`;
      } else if (!pageData.isUserEdited && Array.isArray(pageData.blocks) && pageData.blocks.length) {
        textPane.innerHTML = `<div class="ocr-disclaimer mute small" style="margin-bottom:8px" data-fn-ui="1">مستخرج آلياً بـ Waraqa v1 — يُرجى مراجعة الصورة الأصلية عند التحقق من النص.</div><div class="pre">${renderOcrBlocksHtml(pageData.blocks, qStr)}</div>`;
      } else {
        textPane.innerHTML = `<div class="ocr-disclaimer mute small" style="margin-bottom:8px" data-fn-ui="1">${pageData.isUserEdited ? 'نسخة مُعدّلة يدوياً (النص الخام الأصلي محفوظ).' : 'مستخرج آلياً بـ Waraqa v1.'}</div><div class="pre">${escHtml(fmtDisplayText(pageData.effectiveText || pageData.rawText || ''))}</div>`;
      }
    }

    if (effectiveMode === 'image') {
      layout.appendChild(imgPane);
    } else if (effectiveMode === 'side') {
      layout.appendChild(imgPane);
      layout.appendChild(textPane);
    } else {
      layout.appendChild(textPane);
    }

    bodyEl.innerHTML = '';
    bodyEl.appendChild(toolbar);
    bodyEl.appendChild(layout);

    if (isNat && settings.showOriginalImagesInReader && (effectiveMode === 'image' || effectiveMode === 'side') && meta.sourceUri) {
      bridge().renderPagePreview({
        bookKey: meta.key,
        uri: meta.sourceUri,
        sourceType: sType,
        pageNo,
        maxSide: 1024
      }).then(prev => {
        if (prev?.dataUrl) {
          imgPane.innerHTML = `<div class="ocr-img-stage"><img src="${prev.dataUrl}" alt="صورة الصفحة ${pageNo}" loading="lazy">${doc ? renderBboxOverlayHtml(doc) : ''}</div>`;
        } else {
          imgPane.innerHTML = '<div class="mute small">تعذر عرض معاينة الصفحة الأصلية.</div>';
        }
      }).catch(e => {
        imgPane.innerHTML = `<div class="mute small">تعذر عرض الصورة: ${escHtml(e?.message || e)}</div>`;
      });
    }

    textPane.querySelectorAll('[data-ocr-jump-fn]').forEach(a => {
      a.addEventListener('click', (ev) => {
        ev.preventDefault();
        const key = a.dataset.ocrJumpFn;
        const target = textPane.querySelector(`#ocr-fn-${CSS.escape(key)}`);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.add('is-flash');
          setTimeout(() => target.classList.remove('is-flash'), 1200);
        }
      });
    });
    textPane.querySelectorAll('[data-ocr-back-fn]').forEach(a => {
      a.addEventListener('click', (ev) => {
        ev.preventDefault();
        const key = a.dataset.ocrBackFn;
        const back = textPane.querySelector(`[data-ocr-jump-fn="${CSS.escape(key)}"]`);
        if (back) back.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    if (opts?.hl) {
      const targetLine = textPane.querySelector('.is-search-target');
      if (targetLine) targetLine.scrollIntoView({ block: 'center' });
    }

    toolbar.querySelectorAll('[data-ocr-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        readerViewMode = btn.dataset.ocrMode;
        renderReaderPage(bodyEl, meta, pageNo, rec, opts);
      });
    });

    toolbar.querySelector('[data-ocr-run]')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = 'جارٍ المعالجة…';
      try {
        await bridge().enqueuePages({
          bookKey: meta.key,
          uri: meta.sourceUri,
          sourceType: sType,
          pageNos: [pageNo],
          priority: 0, // P0_ACTIVE_PAGE
          subscriberId: `reader_${meta.key}_${pageNo}`,
          forceReprocess: !!pageData,
          ...buildProfileCallArgs(settings)
        });
        if (typeof root.toast === 'function') root.toast('بدأت معالجة الصفحة (P0) — ستظهر النتيجة فور اكتمالها');
      } catch (e) {
        btn.disabled = false;
        btn.textContent = 'إعادة المحاولة';
        if (typeof root.toast === 'function') root.toast('تعذر بدء معالجة OCR: ' + (e?.message || e));
      }
    });

    toolbar.querySelector('[data-ocr-edit]')?.addEventListener('click', () => {
      openEditDialog(meta, pageNo, pageData, () => renderReaderPage(bodyEl, meta, pageNo, rec, opts));
    });

    toolbar.querySelector('[data-ocr-export]')?.addEventListener('click', () => {
      openExportDialog(meta);
    });

    return true;
  }

  async function openEditDialog(meta, pageNo, pageData, onSaved) {
    if (!pageData || typeof root.askDialog !== 'function') return;
    const html = `
      <p class="small mute" style="margin:0 0 8px">سيُحفظ تعديلك اليدوي منفصلاً مع إبقاء <b>النص الخام الأصلي</b> محفوظاً داخل <code>maktabatuna_ocr.db</code>.</p>
      <textarea id="ocrEditInput" class="ocr-edit-ta">${escHtml(pageData.effectiveText || pageData.rawText || '')}</textarea>
      <div class="row" style="margin-top:8px">
        <button type="button" id="ocrRestoreRawBtn" class="ghost small">استعادة النص الخام</button>
      </div>
    `;
    setTimeout(() => {
      document.getElementById('ocrRestoreRawBtn')?.addEventListener('click', () => {
        const ta = document.getElementById('ocrEditInput');
        if (ta) ta.value = pageData.rawText || '';
      });
    }, 30);
    const res = await root.askDialog(`تعديل نص الصفحة ${pageNo}`, html, { ok: 'حفظ التعديل' });
    if (!res) return;
    const ta = document.getElementById('ocrEditInput');
    const newText = ta ? ta.value : '';
    try {
      await bridge().saveUserEdit({ bookKey: meta.key, pageNo, editedText: newText });
      if (typeof root.toast === 'function') root.toast('حُفظ التعديل اليدوي وحُدّث فهرس البحث');
      if (typeof onSaved === 'function') onSaved();
    } catch (e) {
      if (typeof root.toast === 'function') root.toast('تعذر حفظ التعديل: ' + (e?.message || e));
    }
  }

  async function openExportDialog(meta) {
    if (!isNativeAvailable() || !meta) return;
    try {
      const data = await bridge().exportBook({ bookKey: meta.key });
      const title = typeof root.bookTitle === 'function' ? root.bookTitle(meta) : (meta.title || meta.key);
      const r = await root.askDialog('تصدير نص OCR للكتاب', `
        <p class="small mute" style="margin:0 0 10px">يُصدّر <b>${data.processedCount || 0}</b> صفحة معالجة مع فصل المتن والحواشي والصور والجداول والتعديلات اليدوية (مع حفظ النص الخام).</p>
        <div class="dl-grid">
          <button type="button" data-ocr-exp="formatted_text">نص منسق (.txt)</button>
          <button type="button" data-ocr-exp="md" class="pri">Markdown (.md)</button>
          <button type="button" data-ocr-exp="html">HTML منظّم (.html)</button>
          <button type="button" data-ocr-exp="json">JSON هيكلي (.json)</button>
          <button type="button" data-ocr-exp="raw">نص خام أصلي (.txt)</button>
        </div>
      `, { ok: 'إغلاق', hideCancel: true });
      void r;
      document.querySelectorAll('[data-ocr-exp]').forEach(btn => {
        btn.addEventListener('click', () => {
          const fmt = btn.dataset.ocrExp;
          const out = buildOcrExportText(title, data, fmt);
          const ext = fmt === 'json' ? 'json' : (fmt === 'md' ? 'md' : (fmt === 'html' ? 'html' : 'txt'));
          const mime = fmt === 'json' ? 'application/json' : (fmt === 'md' ? 'text/markdown' : (fmt === 'html' ? 'text/html' : 'text/plain'));
          const blob = new Blob([out], { type: mime + ';charset=utf-8' });
          const safeName = String(title).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60) || 'ocr_book';
          if (typeof root.downloadBlob === 'function') root.downloadBlob(blob, `${safeName}_ocr_${fmt}.${ext}`);
          if (typeof root.toast === 'function') root.toast(`تم تصدير ${fmt.toUpperCase()} بنجاح`);
        });
      });
    } catch (e) {
      if (typeof root.toast === 'function') root.toast('تعذر تصدير نص OCR: ' + (e?.message || e));
    }
  }

  /* ---------- واجهة قراءة نظيفة لميزات التعلّم / TTS / AI / RAG المستقبلية ---------- */

  function getTtsStreamOptions(overrideCfg) {
    const s = normalizeSettings(overrideCfg || settings);
    return {
      readBody: s.ttsReadBody,
      readHeadings: s.ttsReadHeadings,
      readFootnotes: s.ttsReadFootnotes,
      readTables: s.ttsReadTables,
      skipPageNumbers: s.ttsSkipPageNumbers,
      skipFigureText: s.ttsSkipFigureText,
      readingOrder: s.ttsReadingOrder
    };
  }

  async function getExtractedPage(bookKey, pageNo) {
    if (!isNativeAvailable()) return null;
    try {
      const p = await bridge().getPageResult({ bookKey, pageNo });
      return p && p.found ? p : null;
    } catch (_) {
      return null;
    }
  }

  async function getTtsBodyText(bookKey, pageNo) {
    const p = await getExtractedPage(bookKey, pageNo);
    if (!p) return null;
    const effectiveTxt = String((p.isUserEdited && p.userEditedText) ? p.userEditedText : (p.effectiveText || p.rawText || ''));
    const ov = root.MaktabatunaFootnoteStore?.getOverride?.(bookKey, pageNo) || null;
    const fe = root.MaktabatunaFootnoteEngine;
    if (ov && fe?.applyManualOverride) {
      const mr = fe.applyManualOverride(effectiveTxt, ov);
      if (mr) return String(mr.bodyText || '');
    }
    if (p.isUserEdited && p.userEditedText) return String(p.userEditedText);
    const doc = buildStructuredPage(p);
    const dm = root.MaktabatunaDocModel;
    if (doc && dm && typeof dm.buildTtsSafeBodyText === 'function') {
      const filtered = dm.buildTtsSafeBodyText(doc, getTtsStreamOptions(settings));
      if (typeof filtered === 'string' && filtered.trim()) return filtered;
    }
    if (doc && typeof doc.ttsBodyText === 'string' && doc.ttsBodyText.trim()) {
      return doc.ttsBodyText;
    }
    return effectiveTxt;
  }

  async function getTtsFootnotesText(bookKey, pageNo) {
    const p = await getExtractedPage(bookKey, pageNo);
    if (!p) return null;
    const effectiveTxt = String((p.isUserEdited && p.userEditedText) ? p.userEditedText : (p.effectiveText || p.rawText || ''));
    const ov = root.MaktabatunaFootnoteStore?.getOverride?.(bookKey, pageNo) || null;
    const fe = root.MaktabatunaFootnoteEngine;
    if (ov && fe?.applyManualOverride) {
      const mr = fe.applyManualOverride(effectiveTxt, ov);
      if (!mr || !mr.hasFootnotes || !Array.isArray(mr.items)) return '';
      return mr.items.map(it => String(it.rawText || '').trim()).filter(Boolean).join('\n');
    }
    if (!p.isUserEdited) {
      const doc = buildStructuredPage(p);
      const dm = root.MaktabatunaDocModel;
      if (doc && dm && typeof dm.buildTtsSafeBodyText === 'function') {
        return dm.buildTtsSafeBodyText(doc, { footnotesOnly: true }) || '';
      }
      if (doc && Array.isArray(doc.fnAnalysis?.items)) {
        return doc.fnAnalysis.items
          .filter(it => it && !it.isMarginal && String(it.text || it.rawText || '').trim())
          .map(it => String(it.text || it.rawText || '').trim())
          .join('\n');
      }
    }
    if (fe && typeof fe.analyzePageText === 'function') {
      const res = fe.analyzePageText(effectiveTxt);
      if (res && res.hasFootnotes && Array.isArray(res.items)) {
        return res.items.map(it => String(it.rawText || '').trim()).filter(Boolean).join('\n');
      }
    }
    return '';
  }

  async function getExtractedBookText(bookKey) {
    if (!isNativeAvailable()) return null;
    try {
      return await bridge().exportBook({ bookKey });
    } catch (_) {
      return null;
    }
  }

  /* ---------- مركز الإعدادات المتقدم داخل #v-index ---------- */

  function accSection(id, title, subtitle, innerHtml) {
    const isOpen = openSectionIds.has(id);
    return `
      <details class="ocr-acc" data-ocr-acc="${escHtml(id)}" ${isOpen ? 'open' : ''}>
        <summary class="ocr-acc-sum">
          <span class="ocr-acc-title">${title}</span>
          ${subtitle ? `<span class="ocr-acc-sub">${subtitle}</span>` : ''}
          <svg class="ocr-acc-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
        </summary>
        <div class="ocr-acc-body">${innerHtml}</div>
      </details>
    `;
  }

  function renderCheck(key, title, desc) {
    const checked = settings[key] ? 'checked' : '';
    return `
      <label class="ocr-check">
        <input type="checkbox" data-ocr-set="${escHtml(key)}" ${checked}>
        <span><b>${title}</b>${desc ? `<br><span class="mute small">${desc}</span>` : ''}</span>
      </label>
    `;
  }

  function renderSettingsPanel() {
    if (typeof document === 'undefined') return;
    const host = document.getElementById('ocrSettingsRoot');
    if (!host) return;

    const isNat = isNativeAvailable();
    const st = nativeStatus || {};
    const stats = nativeStats || {};
    const model = nativeModelInfo || STATIC_MODEL_MANIFEST;
    const stateLabel = !isNat
      ? 'وضع المتصفح (يتطلب تطبيق Android)'
      : (ENGINE_STATE_LABELS[st.engineState] || st.engineState || 'غير معروف');
    const pauseLabel = PAUSE_LABELS[st.pauseReason] || st.pauseReason || '—';
    const queueCount = Number(st.activeQueue ?? ((stats.queuedJobs || 0) + (stats.runningJobs || 0)));
    const failedCount = Number(stats.failedJobs || 0);
    const activePresetObj = PRESETS.find(p => p.id === settings.presetId);
    const activePresetLabel = activePresetObj ? activePresetObj.label : 'مخصّص';

    const files = model.files || STATIC_MODEL_MANIFEST.files;
    const fileRows = Object.entries(files).map(([k, f]) => `
      <tr>
        <td><b>${escHtml(k)}</b><br><span class="mute">${escHtml(f.file || '')}</span></td>
        <td><bdi class="ocr-ltr">${escHtml(formatBytes(f.bytes || 0))}</bdi></td>
        <td class="ocr-hash" dir="ltr">${escHtml(f.sha256 || '')}</td>
      </tr>
    `).join('');

    const confPct = Math.round(settings.lowConfidenceThreshold * 100);
    const activeStructureCount = [
      'isolateFigures', 'isolateTables', 'excludeChrome', 'detectPoetry',
      'detectMarginalia', 'detectFootnotes', 'detectHeadings', 'detectQuotes',
      'detectEquations', 'detectCaptions', 'detectReadingOrderRtl',
      'preserveUnknownRegions', 'useFootnoteEngine'
    ].filter(k => settings[k]).length;

    const diagHtml = diagnosticsData
      ? `<pre class="ocr-diag-pre" dir="ltr">${escHtml(JSON.stringify(diagnosticsData, null, 2))}</pre>`
      : '';

    host.innerHTML = `
      <!-- 1) الحالة والتحكم الفوري -->
      <div class="ocr-summary-strip" role="status">
        <span class="ocr-dot ${!isNat ? 'warn' : (st.engineState === 'READY' ? 'ok' : (st.engineState === 'ERROR_DISABLED' ? 'err' : ''))}"></span>
        <span class="ocr-summary-text">
          <b>${escHtml(stateLabel)}</b>
          · النمط: <b>${escHtml(activePresetLabel)}</b>
          · الترخيص: <bdi class="ocr-ltr">${escHtml(model.license || 'Apache-2.0')}</bdi>
          · TTS: ${st.ttsActive ? 'نشط (تخفيض تلقائي)' : 'غير نشط'}
          · الحرارة: ${escHtml(st.thermalLabel || '—')}
          · <span class="${st.gate0VerifiedOnDevice ? 'ocr-txt-ok' : 'ocr-txt-warn'}">${st.gate0VerifiedOnDevice ? 'تم Gate 0 على ARM64' : 'Gate 0 غير منفّذ على ARM64 بعد'}</span>
        </span>
      </div>

      ${!isNat ? `
        <div class="ocr-notice">
          أنت تعرض التطبيق في المتصفح. تُحفظ جميع الإعدادات محلياً في <bdi class="ocr-ltr">localStorage</bdi> وتُطبّق على الواجهة، بينما يعمل محرك <bdi class="ocr-ltr"><b>Waraqa v1 INT8</b></bdi> الأصلي (<bdi class="ocr-ltr">ONNX Runtime · PdfRenderer · SQLite FTS5</bdi>) داخل تطبيق <bdi class="ocr-ltr">Android</bdi> فقط دون إنترنت.
        </div>
      ` : ''}

      <div class="ocr-actions-row">
        <button type="button" id="ocrPauseBtn" ${!isNat ? 'disabled' : ''}>إيقاف مؤقت</button>
        <button type="button" id="ocrResumeBtn" class="pri" ${!isNat ? 'disabled' : ''}>استئناف</button>
        <button type="button" id="ocrCancelLowBtn" ${!isNat ? 'disabled' : ''}>إيقاف منخفضة الأولوية</button>
        <button type="button" id="ocrRetryFailedBtn" ${!isNat ? 'disabled' : ''}>إعادة محاولة الفاشلة${failedCount > 0 ? ` (${failedCount})` : ''}</button>
        <button type="button" id="ocrRefreshBtn">تحديث</button>
        <span class="ocr-actions-meta mute small">السبب: ${escHtml(pauseLabel)} · الطابور: ${queueCount}</span>
      </div>

      <!-- الأنماط الجاهزة (Presets) -->
      <div class="ocr-preset-bar">
        <div class="ocr-preset-head">
          <span class="small"><b>الأنماط الجاهزة:</b> اختر ملفاً سريعاً أو خصّص كل قسم بالأسفل</span>
          <button type="button" id="ocrResetBtn" class="ghost small">إعادة الضبط للوضع الافتراضي</button>
        </div>
        <div class="ocr-preset-grid" role="group" aria-label="أنماط OCR الجاهزة">
          ${PRESETS.map(p => `
            <button type="button" class="ocr-preset-btn${settings.presetId === p.id ? ' is-active' : ''}" data-ocr-preset="${p.id}" aria-pressed="${settings.presetId === p.id ? 'true' : 'false'}">
              <b>${escHtml(p.label)}</b>
              <span>${escHtml(p.desc)}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <!-- 2) أوضاع المعالجة -->
      ${accSection('modes', 'أوضاع المعالجة والجدولة', settings.p3BackgroundEnabled ? 'الخلفية P3 مفعّلة' : 'الخلفية P3 معطّلة (آمن)', `
        <div class="ocr-grid ocr-grid-checks">
          ${renderCheck('enabled', 'تفعيل منظومة OCR', 'دون إنترنت ومستقلة عن <bdi class="ocr-ltr">abl-local-library v2</bdi>')}
          ${renderCheck('onDemandEnabled', 'المعالجة عند الطلب (P0)', 'عند فتح صفحة مصوّرة أو طلب نسخ نصها')}
          ${renderCheck('onSearchEnabled', 'المعالجة التدريجية عند البحث (P1)', 'إضافة نتائج OCR أسفل النتائج الأصلية دون تجميد')}
          ${renderCheck('onImportBookPrompt', 'اقتراح OCR عند استيراد PDF مصوّر', 'يعرض خيار الفحص دون إجبار أو تحميل كامل الكتاب')}
          ${renderCheck('autoUnprocessedOnSearch', 'جدولة غير المفهرَس تلقائياً بالبحث', 'يبدأ فحص دفعة P1 محدودة فور البحث إن وُجدت كتب مصوّرة')}
          ${renderCheck('p3BackgroundEnabled', 'الفهرسة الخلفية الشاملة (P3)', 'معطّلة افتراضياً لحماية البطارية والذاكرة')}
        </div>
        ${settings.p3BackgroundEnabled ? '<div class="ocr-inline-warn">تنبيه: الفهرسة الخلفية (P3) مفعّلة حالياً وقد تزيد استهلاك البطارية عند توفر كتب مصوّرة غير معالجة.</div>' : ''}
      `)}

      <!-- 3) الجودة والمعالجة المسبقة -->
      ${accSection('quality', 'الجودة والبروفايلات والمعالجة المسبقة', `${PROFILES.find(p => p.id === settings.profileId)?.label?.split('(')[0]?.trim() || settings.profileId} · ${settings.requestedBackend}`, `
        <div class="ocr-grid">
          <label class="ocr-field">ملف المعالجة (Profile)
            <select data-ocr-set="profileId">
              ${PROFILES.map(p => `<option value="${p.id}" ${settings.profileId === p.id ? 'selected' : ''}>${escHtml(p.label)}</option>`).join('')}
            </select>
          </label>
          <label class="ocr-field">محرك التنفيذ (Backend)
            <select data-ocr-set="requestedBackend">
              <option value="CPU" ${settings.requestedBackend === 'CPU' ? 'selected' : ''}>CPU (افتراضي موثّق قبل Gate 0)</option>
              <option value="XNNPACK" ${settings.requestedBackend === 'XNNPACK' ? 'selected' : ''}>XNNPACK (تجريبي — قبل Gate 0)</option>
              <option value="NNAPI" ${settings.requestedBackend === 'NNAPI' ? 'selected' : ''}>NNAPI (تجريبي — قبل Gate 0)</option>
            </select>
          </label>
        </div>
        <div class="ocr-grid ocr-grid-4" style="margin-top:10px">
          ${renderCheck('enableAutoInvert', 'عكس الألوان التلقائي', 'للصفحات الداكنة أو المصوّرة بوضع ليلي')}
          ${renderCheck('enableDeskew', 'تعديل ميل الصفحات (Deskew)', 'يقوّم السطور المائلة لتحسين الكشف')}
          ${renderCheck('enableShadowRemoval', 'إزالة الظلال والاصفرار', 'مناسب للتصوير بالكاميرا والورق القديم')}
          ${renderCheck('enableDenoise', 'تنظيف الضجيج مع حفظ النقاط', 'يقلل النقاط الشائبة دون طمس الإعجام')}
          ${renderCheck('enableLocalContrast', 'تحسين التباين المحلي', 'يوضح الحبر الباهت والخطوط الدقيقة')}
          ${renderCheck('enableSmallTextUpscale', 'تكبير الخط الصغير تلقائياً', 'مفيد للحواشي والشروح الدقيقة')}
          ${renderCheck('heritageMode', 'نمط الكتب التراثية', 'تشديد ترميم الصفحات القديمة والمخطوطات')}
          ${renderCheck('preserveDiacritics', 'الاحتفاظ بالتشكيل عند العرض', 'يُخفي التشكيل عرضاً فقط دون مساس بالنص الخام')}
        </div>
      `)}

      <!-- 4) فهم بنية المستند (13 خياراً) -->
      ${accSection('structure', 'فهم بنية المستند العربي (v3)', `${activeStructureCount} / 13 مفعّلاً`, `
        <p class="ocr-toggle-note mute small">تتحكم هذه الخيارات في <b>الكشف والتحليل الهيكلي</b> عند بناء نموذج الصفحة؛ بينما تتحكم الأقسام التالية في طريقة <b>العرض</b> فقط دون حذف أي عنصر.</p>
        <div class="ocr-grid ocr-grid-checks">
          ${renderCheck('isolateFigures', 'عزل الصور والمخططات', 'يمنع تسريب النص داخل الصور للمتن')}
          ${renderCheck('isolateTables', 'بناء الجداول RTL', 'فصل الجداول المسطّرة وبلا خطوط')}
          ${renderCheck('excludeChrome', 'عزل الرؤوس وأرقام الصفحات', 'حفظها منفصلة عن تسلسل القراءة')}
          ${renderCheck('detectPoetry', 'تمييز الأبيات الشعرية', 'يمنع خلط الشطرين مع الجداول')}
          ${renderCheck('detectMarginalia', 'رصد الهوامش الجانبية', 'فصل الحواشي الجانبية في التراث')}
          ${renderCheck('detectFootnotes', 'كشف الحواشي السفلية', 'فصل المتن عن منطقة الحاشية')}
          ${renderCheck('detectHeadings', 'تمييز العناوين', 'بناء هيكل العناوين من خط الأساس النثري')}
          ${renderCheck('detectQuotes', 'تمييز الاقتباسات', 'تنسيق الآيات والنقول الطويلة')}
          ${renderCheck('detectEquations', 'عزل المعادلات', 'عرض الرموز الرياضية باتجاه LTR')}
          ${renderCheck('detectCaptions', 'ربط تعليقات الصور والجداول', 'إلحاق «شكل ١» / «جدول ١» بعنصره')}
          ${renderCheck('detectReadingOrderRtl', 'ترتيب القراءة RTL (XY-Cut++)', 'يدعم الصفحات متعددة الأعمدة')}
          ${renderCheck('preserveUnknownRegions', 'حفظ المناطق غير المؤكدة', 'عدم إسقاط أي نص يصعب تصنيفه')}
          ${renderCheck('useFootnoteEngine', 'ربط الحواشي بمحرك المكتبة', 'يعيد استخدام MaktabatunaFootnoteEngine')}
        </div>
      `)}

      <!-- 5) عرض المتن والحواشي -->
      ${accSection('body_footnotes', 'عرض المتن والحواشي', settings.displayMode === 'body_only' ? 'المتن فقط' : (settings.displayMode === 'separate' ? 'منفصل' : 'متن + حواشٍ'), `
        <div class="ocr-grid">
          <label class="ocr-field">نمط عرض المتن والحواشي في القارئ
            <select data-ocr-set="displayMode">
              <option value="body_and_footnotes" ${settings.displayMode === 'body_and_footnotes' ? 'selected' : ''}>المتن مع الحواشي أسفل الصفحة</option>
              <option value="separate" ${settings.displayMode === 'separate' ? 'selected' : ''}>فصل بصري بارز بين المتن والحواشي</option>
              <option value="body_only" ${settings.displayMode === 'body_only' ? 'selected' : ''}>المتن فقط (إخفاء عرض الحواشي مؤقتاً)</option>
            </select>
          </label>
        </div>
        <div class="ocr-grid ocr-grid-checks" style="margin-top:8px">
          ${renderCheck('showFootnoteLinks', 'روابط تفاعلية بين الإشارة والحاشية', 'قفز ذهاباً وإياباً داخل صفحة OCR')}
        </div>
      `)}

      <!-- 6) الصور والجداول والمناطق غير المؤكدة -->
      ${accSection('figures_tables', 'عرض الصور والجداول والمناطق غير المؤكدة', settings.showTablesStructured ? 'جداول مهيكلة' : 'جداول نصية', `
        <div class="ocr-grid">
          <label class="ocr-field">عرض النص المرصود داخل الصور/المخططات
            <select data-ocr-set="figureInternalTextMode">
              <option value="separate_collapsed" ${settings.figureInternalTextMode === 'separate_collapsed' ? 'selected' : ''}>قسم مطوي منفصل (موصى به)</option>
              <option value="inline_note" ${settings.figureInternalTextMode === 'inline_note' ? 'selected' : ''}>ملاحظة ظاهرة أسفل إطار الصورة</option>
              <option value="hidden" ${settings.figureInternalTextMode === 'hidden' ? 'selected' : ''}>مخفي عرضاً (محفوظ في JSON)</option>
            </select>
          </label>
        </div>
        <div class="ocr-grid ocr-grid-checks" style="margin-top:8px">
          ${renderCheck('showFigurePlaceholders', 'إظهار إطارات الصور والمخططات', 'يبين موضع الشكل المعزول داخل الصفحة')}
          ${renderCheck('showOriginalImagesInReader', 'إتاحة عرض الصورة الأصلية', 'تفعيل وضعي «الصورة» و«جنباً إلى جنب»')}
          ${renderCheck('showCaptions', 'إظهار تعليقات الصور والأشكال', 'يعرض النص المرتبط بأسفل الشكل')}
          ${renderCheck('showTablesStructured', 'عرض الجداول كـ HTML مهيكل', 'عند الإلغاء تُعرض كنص Markdown')}
          ${renderCheck('showUnknownRegions', 'عرض المناطق غير المؤكدة', 'لتسهيل المراجعة البشرية عند الحاجة')}
          ${renderCheck('showBboxOverlay', 'رسم حدود المناطق فوق الصورة', 'يبرز الجداول والصور والحواشي')}
        </div>
      `)}

      <!-- 7) الدقة والمراجعة -->
      ${accSection('review', 'عتبة الثقة والمراجعة البشرية', `${confPct}%`, `
        <div class="ocr-grid">
          <label class="ocr-field">عتبة الثقة المنخفضة (<bdi class="ocr-ltr">${confPct}%</bdi>)
            <div class="ocr-range-row">
              <input type="range" min="0.2" max="0.9" step="0.05" data-ocr-range="lowConfidenceThreshold" value="${settings.lowConfidenceThreshold}">
              <input type="number" min="0.2" max="0.9" step="0.05" data-ocr-set="lowConfidenceThreshold" value="${settings.lowConfidenceThreshold}">
            </div>
          </label>
          <label class="ocr-field">التعامل مع النتائج منخفضة الثقة
            <select data-ocr-set="uncertainHandling">
              <option value="flag_review" ${settings.uncertainHandling === 'flag_review' ? 'selected' : ''}>تمييز للمراجعة مع شارة تنبيه (موصى به)</option>
              <option value="warn_only" ${settings.uncertainHandling === 'warn_only' ? 'selected' : ''}>تحذير بصري خفيف فقط</option>
              <option value="raw_only" ${settings.uncertainHandling === 'raw_only' ? 'selected' : ''}>عرض النص بدون تلوين الثقة</option>
              <option value="hide_from_search" ${settings.uncertainHandling === 'hide_from_search' ? 'selected' : ''}>إخفاء غير المؤكّد من نتائج البحث</option>
            </select>
          </label>
        </div>
      `)}

      <!-- 8) الأداء والموارد -->
      ${accSection('performance', 'الأداء والذاكرة والحرارة', `${settings.intraOpThreads} خيوط · ${Math.round(settings.idleUnloadMs / 1000)}ث`, `
        <div class="ocr-grid">
          <label class="ocr-field">ملف الأداء
            <select data-ocr-set="perfPreset">
              <option value="battery" ${settings.perfPreset === 'battery' ? 'selected' : ''}>توفير البطارية</option>
              <option value="balanced" ${settings.perfPreset === 'balanced' ? 'selected' : ''}>متوازن (موصى به)</option>
              <option value="performance" ${settings.perfPreset === 'performance' ? 'selected' : ''}>أداء أعلى</option>
            </select>
          </label>
          <label class="ocr-field">خيوط المعالجة (1–4)
            <input type="number" min="1" max="4" step="1" data-ocr-set="intraOpThreads" value="${settings.intraOpThreads}">
          </label>
          <label class="ocr-field">مهلة تحرير الذاكرة بالخمول (ثانية)
            <input type="number" min="15" max="600" step="15" data-ocr-set-sec="idleUnloadMs" value="${Math.round(settings.idleUnloadMs / 1000)}">
          </label>
          <label class="ocr-field">إمهال الدفعة أثناء TTS (مللي ثانية)
            <input type="number" min="0" max="1000" step="20" data-ocr-set="ttsBatchYieldMs" value="${settings.ttsBatchYieldMs}">
          </label>
          <label class="ocr-field">إمهال الحرارة المعتدلة (مللي ثانية)
            <input type="number" min="0" max="1500" step="50" data-ocr-set="thermalModerateYieldMs" value="${settings.thermalModerateYieldMs}">
          </label>
        </div>
        <div class="ocr-grid ocr-grid-checks" style="margin-top:8px">
          ${renderCheck('respectTtsPriority', 'أولوية القراءة الصوتية (TTS)', 'يخفض وتيرة OCR تلقائياً أثناء الاستماع')}
          ${renderCheck('thermalDefer', 'تخفيف تلقائي عند ارتفاع الحرارة', 'حماية الجهاز أثناء الفهرسة الطويلة')}
          ${renderCheck('lowMemThrottle', 'إيقاف مؤقت عند ضغط الذاكرة', 'يمنع انهيار التطبيق في الصفحات الكبيرة')}
        </div>
      `)}

      <!-- 9) البحث والفهرسة -->
      ${accSection('search', 'البحث الموحّد والفهرسة', settings.preferNativeText ? 'أولوية النص الأصلي' : 'دمج متكافئ', `
        <div class="ocr-grid ocr-grid-checks">
          ${renderCheck('preferNativeText', 'تفضيل النص الأصلي عند التطابق', 'يمنع تكرار الصفحة بين النص الأصلي وOCR')}
          ${renderCheck('showOcrBadge', 'إظهار شارة OCR ونسبة الثقة', 'تميز نتائج OCR ومنطقة التطابق')}
          ${renderCheck('showProcessingStatus', 'إظهار شريط الصفحات غير المفهرسة', 'يتيح جدولة دفعة P1 من شاشة البحث')}
          ${renderCheck('scheduleUnprocessedOnSearch', 'بدء فحص غير المفهرس عند البحث', 'يعمل فقط على Android عند توفر كتب مصوّرة')}
        </div>
      `)}

      <!-- 10) القراءة الصوتية (TTS) -->
      ${accSection('tts', 'القراءة الصوتية (TTS) لنصوص OCR', settings.ttsReadFootnotes ? 'تشمل الحواشي' : 'متن نقي فقط', `
        <div class="ocr-grid">
          <label class="ocr-field">ترتيب قراءة الصفحة
            <select data-ocr-set="ttsReadingOrder">
              <option value="logical" ${settings.ttsReadingOrder === 'logical' ? 'selected' : ''}>الترتيب المنطقي للصفحة (RTL)</option>
              <option value="body_then_footnotes" ${settings.ttsReadingOrder === 'body_then_footnotes' ? 'selected' : ''}>المتن كاملاً ثم الحواشي</option>
            </select>
          </label>
        </div>
        <div class="ocr-grid ocr-grid-checks" style="margin-top:8px">
          ${renderCheck('ttsSkipStructured', 'الوضع النقي الافتراضي', 'يتخطى الضجيج البنيوي عند تفعيل الفلاتر')}
          ${renderCheck('ttsReadBody', 'قراءة فقرات المتن والشعر', 'الفقرات الرئيسية والاقتباسات والأبيات')}
          ${renderCheck('ttsReadHeadings', 'قراءة العناوين', 'يفصل بين أقسام الصفحة صوتياً')}
          ${renderCheck('ttsReadFootnotes', 'قراءة الحواشي السفلية', 'معطّل افتراضياً لتدفق استماع متصل')}
          ${renderCheck('ttsReadTables', 'قراءة محتوى الجداول', 'يحوّل الصفوف إلى جمل منطوقة')}
          ${renderCheck('ttsSkipPageNumbers', 'تخطي أرقام الصفحات والرؤوس', 'يمنع قراءة الترويسة المتكررة')}
          ${renderCheck('ttsSkipFigureText', 'تخطي النصوص داخل الصور والتعليقات', 'يمنع تشويش المتن بعبارات الأشكال')}
        </div>
      `)}

      <!-- 11) التخزين والنتائج والتشخيص -->
      ${accSection('storage', 'التخزين وإدارة النتائج والتشخيص', `${escHtml(formatBytes(stats.dbBytes || 0))} · ${Number(stats.processedPages || 0)} صفحة`, `
        <div class="ocr-stats-grid">
          <div class="ocr-stat"><span class="k">حجم القاعدة</span><span class="v"><bdi class="ocr-ltr">${escHtml(formatBytes(stats.dbBytes || 0))}</bdi></span></div>
          <div class="ocr-stat"><span class="k">الصفحات المعالجة</span><span class="v">${Number(stats.processedPages || 0)}</span></div>
          <div class="ocr-stat"><span class="k">ثقة منخفضة</span><span class="v">${Number(stats.lowConfidencePages || 0)}</span></div>
          <div class="ocr-stat"><span class="k">معدّلة يدوياً</span><span class="v">${Number(stats.userEditedPages || 0)}</span></div>
          <div class="ocr-stat"><span class="k">مهام بالانتظار/التنفيذ</span><span class="v">${Number((stats.queuedJobs || 0) + (stats.runningJobs || 0))}</span></div>
          <div class="ocr-stat"><span class="k">مهام فاشلة</span><span class="v">${failedCount}</span></div>
          <div class="ocr-stat"><span class="k">فهرس FTS5</span><span class="v">${stats.fts5Available ? escHtml(stats.fts5Tokenizer || 'مفعّل') : (isNat ? 'احتياطي LIKE' : 'Android فقط')}</span></div>
        </div>
        <div class="ocr-actions-row">
          <button type="button" id="ocrDiagBtn" ${!isNat ? 'disabled' : ''}>سجل التشخيص والأخطاء</button>
          <button type="button" id="ocrClearAllBtn" class="danger" ${!isNat ? 'disabled' : ''}>حذف نتائج OCR فقط (دون مساس بالكتب)</button>
        </div>
        ${diagHtml}
      `)}

      <!-- 12) النموذج والبصمات والترخيص -->
      ${accSection('model', 'النموذج وبصمات SHA-256 والترخيص', `${escHtml(model.modelId || 'waraqa-v1-int8')} · ${escHtml(formatBytes(model.totalBytes || STATIC_MODEL_MANIFEST.totalBytes))}`, `
        <p class="small mute" style="margin:0 0 8px">
          الإصدار: <bdi class="ocr-ltr"><b>${escHtml(model.modelVersion || 'waraqa-v1-int8-2026')}</b></bdi> ·
          الترخيص: <bdi class="ocr-ltr"><b>${escHtml(model.license || 'Apache-2.0')}</b></bdi>
          ${st.fallbackReason ? ` · <span style="color:var(--danger)">تنبيه تراجع: ${escHtml(st.fallbackReason)}</span>` : ''}
        </p>
        <div style="overflow:auto">
          <table class="ocr-model-table">
            <thead><tr><th>الملف</th><th>الحجم</th><th>SHA-256</th></tr></thead>
            <tbody>${fileRows}</tbody>
          </table>
        </div>
        <p class="small mute" style="margin:8px 0 0">
          إشعار الطرف الثالث: يتضمن تطبيق مكتبتنا على <bdi class="ocr-ltr">Android</bdi> أوزان نموذج <bdi class="ocr-ltr"><b>Waraqa v1</b></bdi> وكاشف الأسطر ضمن <bdi class="ocr-ltr"><code>assets/ocr/waraqa-v1/</code></bdi> مع ملفي <bdi class="ocr-ltr"><code>LICENSE</code></bdi> و<bdi class="ocr-ltr"><code>NOTICE</code></bdi> بترخيص <bdi class="ocr-ltr">Apache-2.0</bdi>.
        </p>
        <p class="small mute" style="margin:6px 0 0">
          حزم التحليل العصبي الاختيارية (قيد التقييم، <b>غير مضمّنة في الحزمة الأساسية حالياً</b>): <bdi class="ocr-ltr">PP-DocLayout-S (~4.8 MB)</bdi> للتخطيط و<bdi class="ocr-ltr">SLANet+ (~7.8 MB)</bdi> للجداول المعقدة (<bdi class="ocr-ltr">Apache-2.0</bdi>).
        </p>
      `)}
    `;

    bindSettingsEvents(host);
    try { root.__syncSelectLabels?.(); } catch (_) {}
  }

  function bindSettingsEvents(host) {
    host.querySelectorAll('details.ocr-acc').forEach(det => {
      det.addEventListener('toggle', () => {
        const id = det.dataset.ocrAcc;
        if (!id) return;
        if (det.open) openSectionIds.add(id);
        else openSectionIds.delete(id);
      });
    });

    host.querySelectorAll('[data-ocr-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.ocrPreset;
        applyPreset(id);
        const p = PRESETS.find(x => x.id === id);
        if (p && typeof root.toast === 'function') root.toast(`تم تطبيق نمط «${p.label}»`);
      });
    });

    host.querySelectorAll('[data-ocr-range]').forEach(rng => {
      const key = rng.dataset.ocrRange;
      rng.addEventListener('input', () => {
        const numInput = host.querySelector(`[data-ocr-set="${CSS.escape(key)}"]`);
        if (numInput) numInput.value = rng.value;
        const lbl = rng.closest('.ocr-field')?.querySelector('bdi.ocr-ltr');
        if (lbl) lbl.textContent = `${Math.round(Number(rng.value) * 100)}%`;
      });
      rng.addEventListener('change', () => {
        updateSettings({ [key]: Number(rng.value) });
      });
    });

    host.querySelectorAll('[data-ocr-set]').forEach(el => {
      el.addEventListener('change', () => {
        const key = el.dataset.ocrSet;
        const val = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? Number(el.value) : el.value);
        updateSettings({ [key]: val });
      });
    });

    host.querySelectorAll('[data-ocr-set-sec]').forEach(el => {
      el.addEventListener('change', () => {
        const key = el.dataset.ocrSetSec;
        updateSettings({ [key]: Number(el.value) * 1000 });
      });
    });

    host.querySelector('#ocrPauseBtn')?.addEventListener('click', async () => {
      if (!isNativeAvailable()) return;
      await bridge().pause().catch(() => {});
      await refreshStatus();
    });
    host.querySelector('#ocrResumeBtn')?.addEventListener('click', async () => {
      if (!isNativeAvailable()) return;
      await bridge().resume().catch(() => {});
      await refreshStatus();
    });
    host.querySelector('#ocrCancelLowBtn')?.addEventListener('click', async () => {
      if (!isNativeAvailable()) return;
      try {
        const r = await bridge().cancelLowPriority();
        if (typeof root.toast === 'function') root.toast(`تم إيقاف ${Number(r?.cancelled || 0)} مهمة منخفضة الأولوية`);
      } catch (e) {
        if (typeof root.toast === 'function') root.toast('تعذر إيقاف المهام: ' + (e?.message || e));
      }
      await refreshStatus();
    });
    host.querySelector('#ocrRetryFailedBtn')?.addEventListener('click', async () => {
      if (!isNativeAvailable()) return;
      try {
        const r = await bridge().retryFailedJobs();
        if (typeof root.toast === 'function') root.toast(`أُعيدت جدولة ${Number(r?.requeued || 0)} مهمة فاشلة`);
      } catch (e) {
        if (typeof root.toast === 'function') root.toast('تعذر إعادة المحاولة: ' + (e?.message || e));
      }
      await refreshStatus();
    });
    host.querySelector('#ocrRefreshBtn')?.addEventListener('click', () => refreshStatus());

    host.querySelector('#ocrDiagBtn')?.addEventListener('click', async () => {
      if (!isNativeAvailable()) return;
      try {
        diagnosticsData = await bridge().getDiagnostics();
        openSectionIds.add('storage');
        renderSettingsPanel();
      } catch (e) {
        if (typeof root.toast === 'function') root.toast('تعذر جلب سجل التشخيص: ' + (e?.message || e));
      }
    });

    host.querySelector('#ocrResetBtn')?.addEventListener('click', async () => {
      const ok = typeof root.appConfirm === 'function'
        ? await root.appConfirm(
            'إعادة ضبط إعدادات OCR',
            'سيتم إرجاع جميع خيارات OCR وفهم المستندات إلى الوضع الافتراضي الآمن (الفهرسة الخلفية P3 معطّلة). لن تُحذف أي نتائج OCR أو كتب.',
            { ok: 'إعادة الضبط', danger: false }
          )
        : true;
      if (!ok) return;
      await resetDefaults();
      if (typeof root.toast === 'function') root.toast('أُعيدت إعدادات OCR إلى الوضع الافتراضي');
    });

    host.querySelector('#ocrClearAllBtn')?.addEventListener('click', async () => {
      if (!isNativeAvailable()) return;
      const ok = typeof root.appConfirm === 'function'
        ? await root.appConfirm(
            'حذف نتائج OCR فقط',
            'سيتم حذف جميع النصوص المستخرجة وفهرس البحث الخاص بـ OCR فقط من قاعدة maktabatuna_ocr.db. لن تُحذف أي كتب أصلية أو علامات أو ملاحظات أو فهارس abl-local-library.',
            { ok: 'حذف نتائج OCR', danger: true }
          )
        : false;
      if (!ok) return;
      try {
        const r = await bridge().clearAllResults();
        if (typeof root.toast === 'function') root.toast(`تم حذف ${r?.deleted || 0} سجل OCR دون المساس بالكتب`);
        diagnosticsData = null;
        await refreshStatus();
      } catch (e) {
        if (typeof root.toast === 'function') root.toast('تعذر الحذف: ' + (e?.message || e));
      }
    });
  }

  function init() {
    if (typeof document === 'undefined') return;
    ensureBridgeSubscribed();
    const toggle = document.getElementById('ocrSettingsToggle');
    const acc = document.getElementById('ocrSettingsAccordion');
    if (toggle && acc && !toggle.dataset.ocrBound) {
      toggle.dataset.ocrBound = '1';
      toggle.addEventListener('click', () => {
        const open = acc.classList.toggle('is-open');
        toggle.setAttribute('aria-expanded', String(open));
        if (open) refreshStatus();
      });
    }
    renderSettingsPanel();
  }

  const api = {
    SETTINGS_KEY,
    SETTINGS_SCHEMA_VERSION,
    DEFAULT_SETTINGS,
    PROFILES,
    PRESETS,
    OCR_EXTS,
    STATIC_MODEL_MANIFEST,
    // pure helpers (tested in Node)
    isOcrExtension,
    sourceTypeForExt,
    stripArabicDiacritics,
    normalizeSettings,
    applyPresetToSettings,
    buildProfileCallArgs,
    mapSearchZoneForBridge,
    classifyPageContent,
    makeDedupHitKey,
    mergeAndDedupSearchHits,
    buildOcrExportText,
    buildStructuredPage,
    getTtsStreamOptions,
    createQuerySubscriptionManager,
    formatBytes,
    // runtime API
    init,
    isNativeAvailable,
    getSettings: () => ({ ...settings }),
    updateSettings,
    applyPreset,
    resetDefaults,
    refreshStatus,
    onEvent,
    cancelActiveSearchSubscription,
    attachSearchHits,
    getBookPagesForReader,
    renderReaderPage,
    openExportDialog,
    // clean read-only API for future AI/RAG/TTS/learning
    getExtractedPage,
    getTtsBodyText,
    getTtsFootnotesText,
    getExtractedBookText
  };

  root.MaktabatunaOcr = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
      init();
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
