/* =====================================================================
   مكتبتنا — السجل المركزي الموحّد لصيغ الكتب والمستندات والصور والأرشيفات
   المصدر الوحيد للحقيقة لـ:
     - قائمة الامتدادات في منتقي الملفات (accept)
     - كشف الصيغة من المحتوى السحري (magic bytes)
     - توزيع الملفات بين المحلّلات ومحرك الأرشيف وOCR
     - إحصائيات الفهرسة المفصّلة لكل صيغة
     - مصفوفة دعم الصيغ والأرشيفات في الواجهة
   يعمل محلياً بالكامل (Browser / WebView / Capacitor / Node.js).
   ===================================================================== */
(function (root) {
  'use strict';

  const ALIASES = Object.freeze({
    htm: 'html',
    markdown: 'md',
    jpeg: 'jpg',
    tif: 'tiff',
    tgz: 'tar.gz',
    tbz: 'tar.bz2',
    tbz2: 'tar.bz2',
    txz: 'tar.xz'
  });

  /**
   * حالة الدعم الصادقة الموحّدة لكل صيغة (5 مستويات واضحة):
   * - full: دعم كامل محلياً بكافة الخصائص المعلنة
   * - partial: دعم جزئي محلياً للاستخراج والعرض والبحث مع قيود موثقة بصدق
   * - conditional: دعم مشروط (يعتمد على خوارزمية الضغط/التشفير داخل الملف أو الحاوية)
   * - ocr_required: مسجّل وقابل للمعاينة محلياً؛ استخراج النص يتطلب OCR محلياً (Waraqa v1 INT8 على Android)
   * - unsupported: غير مدعوم محلياً
   */
  const FORMATS = Object.freeze([
    /* ---------- كتب ومستندات نصية ---------- */
    {
      id: 'epub', ext: 'EPUB', exts: ['epub'], category: 'كتب ومستندات', kind: 'ebook',
      status: 'full', parser: 'MaktabatunaFormats.parseEpub',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/epub+zip'],
      limitations: 'يدعم EPUB2/EPUB3 النصية مع استخراج الفصول والهوامش البنيوية؛ يكتشف DRM ويرفض تجاوزه بصدق.'
    },
    {
      id: 'fb2', ext: 'FB2', exts: ['fb2'], category: 'كتب ومستندات', kind: 'ebook',
      status: 'full', parser: 'MaktabatunaFormats.parseFb2',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/x-fictionbook+xml', 'text/xml'],
      limitations: 'يدعم XML/FB2 غير المضغوط أو داخل أرشيف مدعوم.'
    },
    {
      id: 'txt', ext: 'TXT', exts: ['txt'], category: 'كتب ومستندات', kind: 'text',
      status: 'full', parser: 'MaktabatunaFormats.parseTxt',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['text/plain'],
      limitations: 'يدعم UTF-8 / UTF-8 BOM / UTF-16 / Windows-1256 مع تقسيم صفحات منطقية.'
    },
    {
      id: 'md', ext: 'MD', exts: ['md', 'markdown'], category: 'كتب ومستندات', kind: 'text',
      status: 'full', parser: 'MaktabatunaFormats.parseMarkdown',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['text/markdown'],
      limitations: 'يستخرج YAML frontmatter وعناوين الفصول.'
    },
    {
      id: 'html', ext: 'HTML / HTM', exts: ['html', 'htm'], category: 'كتب ومستندات', kind: 'text',
      status: 'full', parser: 'MaktabatunaFormats.parseHtml',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['text/html'],
      limitations: 'يزيل script/style ولا ينفّذ أي كود HTML؛ يستخرج الهوامش البنيوية.'
    },
    {
      id: 'xml', ext: 'XML', exts: ['xml'], category: 'كتب ومستندات', kind: 'text',
      status: 'full', parser: 'MaktabatunaFormats.parseXml',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/xml', 'text/xml'],
      limitations: 'استخراج نصي آمن مع فك كيانات XML.'
    },
    {
      id: 'docx', ext: 'DOCX', exts: ['docx'], category: 'كتب ومستندات', kind: 'office',
      status: 'full', parser: 'MaktabatunaFormats.parseDocx',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      limitations: 'يستخرج العنوان والمؤلف والفقرات والعناوين والجداول والحواشي من OOXML.'
    },
    {
      id: 'doc', ext: 'DOC', exts: ['doc'], category: 'كتب ومستندات', kind: 'office',
      status: 'partial', parser: 'MaktabatunaLegacyParsers.parseDoc',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/msword'],
      limitations: 'محلّل OLE2/CFBF محلي يقرأ WordDocument وجدول القطع (UTF-16LE وWindows-1256) والفقرات والجداول البسيطة؛ يرفض الملفات المحمية بكلمة مرور، وقد تفقد مستندات Word 6 القديمة أو التنسيقات المعقدة بعض البنية.'
    },
    {
      id: 'rtf', ext: 'RTF', exts: ['rtf'], category: 'كتب ومستندات', kind: 'text',
      status: 'full', parser: 'MaktabatunaFormats.parseRtf',
      extractsText: true, preservesStructure: false, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/rtf', 'text/rtf'],
      limitations: 'يدعم \\uN وترميز \\\'XX العربي (Windows-1256)؛ الجداول المعقدة نص مسطّح.'
    },
    {
      id: 'odt', ext: 'ODT', exts: ['odt'], category: 'كتب ومستندات', kind: 'office',
      status: 'full', parser: 'MaktabatunaFormats.parseOdt',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/vnd.oasis.opendocument.text'],
      limitations: 'يستخرج العناوين والفقرات والجداول والحواشي من content.xml.'
    },
    {
      id: 'mobi', ext: 'MOBI / AZW / AZW3', exts: ['mobi', 'azw', 'azw3'], category: 'كتب ومستندات', kind: 'ebook',
      status: 'partial', parser: 'MaktabatunaLegacyParsers.parseMobi',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/x-mobipocket-ebook', 'application/vnd.amazon.ebook', 'application/vnd.amazon.mobi8-ebook'],
      limitations: 'محلّل PalmDB/PalmDOC/MOBI/EXTH/KF8 محلي يستخرج النص والفصول والبيانات الوصفية (غير المضغوط وLZ77 بترميز UTF-8/Win-1256/Win-1252). يكتشف الملفات المحمية بـ DRM ويرفض تجاوز الحماية؛ ضغط HUFF/CDIC غير مدعوم بعد.'
    },
    {
      id: 'pdf', ext: 'PDF', exts: ['pdf'], category: 'كتب ومستندات', kind: 'pdf',
      status: 'partial', parser: 'MaktabatunaLegacyParsers.parsePdfNative + Waraqa v1 (Android)',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: true,
      mimeTypes: ['application/pdf'],
      limitations: 'يتحقق من صحة PDF ويستخرج طبقة النص الأصلية محلياً (بما فيها FlateDecode وجداول ToUnicode/CMap وUTF-16BE) ويصنّف كل صفحة (نص أصلي / مختلطة / صورة / فارغة). الصفحات المصوّرة والمختلطة تُوجَّه إلى Waraqa v1 INT8 على Android فقط. الملفات المشفّرة أو الخطوط المخصصة بدون ToUnicode تُرصد بصدق.'
    },

    /* ---------- مكتبية وعروض وجداول ---------- */
    {
      id: 'pptx', ext: 'PPTX', exts: ['pptx'], category: 'مكتبية وجداول', kind: 'office',
      status: 'full', parser: 'MaktabatunaFormats.parsePptx',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
      limitations: 'يستخرج الشرائح بالترتيب الرقمي (شريحة = صفحة) مع تمييز العنوان والمحتوى.'
    },
    {
      id: 'ppt', ext: 'PPT', exts: ['ppt'], category: 'مكتبية وجداول', kind: 'office',
      status: 'partial', parser: 'MaktabatunaLegacyParsers.parsePpt',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/vnd.ms-powerpoint'],
      limitations: 'محلّل OLE2/MS-PPT محلي يقرأ شجرة السجلات (SlideListWithText وTextCharsAtom/TextBytesAtom) مع الحفاظ على ترتيب الشرائح وعناوينها؛ لا يعرض الرسوم أو الحركات.'
    },
    {
      id: 'xlsx', ext: 'XLSX', exts: ['xlsx'], category: 'مكتبية وجداول', kind: 'office',
      status: 'full', parser: 'MaktabatunaFormats.parseXlsx',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
      limitations: 'يستخرج أسماء الأوراق وترتيبها والقيم النصية والرقمية كجداول منظمة.'
    },
    {
      id: 'xls', ext: 'XLS', exts: ['xls'], category: 'مكتبية وجداول', kind: 'office',
      status: 'partial', parser: 'MaktabatunaLegacyParsers.parseXls',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/vnd.ms-excel'],
      limitations: 'محلّل OLE2/BIFF8 محلي يقرأ أسماء الأوراق وترتيبها وSST والنصوص العربية والأرقام وRK والتواريخ والقيم المخزنة للصيغ كجداول منظمة؛ يرفض المصنفات المشفّرة ولا يعيد حساب الصيغ الديناميكية.'
    },
    {
      id: 'ods', ext: 'ODS', exts: ['ods'], category: 'مكتبية وجداول', kind: 'office',
      status: 'full', parser: 'MaktabatunaFormats.parseOds',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/vnd.oasis.opendocument.spreadsheet'],
      limitations: 'يستخرج أوراق الجداول من content.xml كجداول منظمة.'
    },
    {
      id: 'csv', ext: 'CSV', exts: ['csv'], category: 'مكتبية وجداول', kind: 'office',
      status: 'full', parser: 'MaktabatunaFormats.parseCsv',
      extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['text/csv'],
      limitations: 'محلل RFC 4180 يراعي علامات الاقتباس وUTF-8/Win-1256 ويعرض جدولاً منظماً.'
    },

    /* ---------- صور ومستندات مصورة ---------- */
    {
      id: 'images', ext: 'JPG / JPEG / PNG / WEBP', exts: ['jpg', 'jpeg', 'png', 'webp'], category: 'صور ومستندات مصورة', kind: 'image',
      status: 'ocr_required', parser: 'inspectImageMedia + Waraqa v1 INT8 (Android)',
      extractsText: true, preservesStructure: false, needsExtraLib: false, runsLocally: true, ocrCandidate: true,
      mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
      limitations: 'يُقرأ مقاس الصورة واتجاه EXIF محلياً بلا تحميل الصورة كاملة في الذاكرة، وتُعرض كمرجع للقراءة دون تعديل الأصل. التعرف الضوئي العربي (Waraqa v1 INT8 — Apache-2.0) يعمل محلياً داخل Android فقط.'
    },
    {
      id: 'tiff', ext: 'TIFF / TIF', exts: ['tiff', 'tif'], category: 'صور ومستندات مصورة', kind: 'image',
      status: 'ocr_required', parser: 'inspectImageMedia (IFD) + Waraqa v1 INT8 (Android)',
      extractsText: true, preservesStructure: false, needsExtraLib: false, runsLocally: true, ocrCandidate: true,
      mimeTypes: ['image/tiff'],
      limitations: 'يُحصي صفحات TIFF المتعددة وأبعاد واتجاه كل صفحة عبر تحليل IFDs محلياً (Little/Big-Endian). في Android تُعالَج الصفحات المدعومة عبر Waraqa v1 INT8؛ بعض ضغوط TIFF المتقدمة (مثل CCITT G4/JPEG-in-TIFF) تتطلب محرك فك أصلي مخصص.'
    },

    /* ---------- الأرشيفات والحاويات ---------- */
    {
      id: 'zip', ext: 'ZIP / ZIP64', exts: ['zip'], category: 'الأرشيفات', kind: 'archive',
      status: 'full', engine: 'MaktabatunaArchive (ZIP32/ZIP64)', parser: 'MaktabatunaArchive.openArchive',
      nested: true, permanentExtract: false, extractsText: false, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/zip'],
      limitations: 'يدعم STORE (0) وDEFLATE (8) وZIP64 وأسماء UTF-8 العربية مع فحص Zip Bomb وPath Traversal والتشفير.'
    },
    {
      id: 'tar', ext: 'TAR', exts: ['tar'], category: 'الأرشيفات', kind: 'archive',
      status: 'full', engine: 'MaktabatunaArchive (USTAR/GNU)', parser: 'MaktabatunaArchive.openArchive',
      nested: true, permanentExtract: false, extractsText: false, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/x-tar'],
      limitations: 'قراءة متدفقة دون استخراج دائم؛ يدعم LongLink والأسماء العربية بترميز UTF-8.'
    },
    {
      id: 'gz', ext: 'GZ / TAR.GZ / TGZ', exts: ['gz', 'tgz', 'tar.gz'], category: 'الأرشيفات', kind: 'archive',
      status: 'full', engine: 'MaktabatunaArchive (DecompressionStream)', parser: 'MaktabatunaArchive.openArchive',
      nested: true, permanentExtract: false, extractsText: false, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/gzip'],
      limitations: 'يفك GZ/TAR.GZ محلياً بحدود حجم ونسبة ضغط صارمة لحماية الذاكرة.'
    },
    {
      id: 'bz2', ext: 'BZ2 / TAR.BZ2', exts: ['bz2', 'tbz', 'tbz2', 'tar.bz2'], category: 'الأرشيفات', kind: 'archive',
      status: 'full', engine: 'MaktabatunaArchiveCodecs (Pure JS BZip2)', parser: 'MaktabatunaArchive.openArchive',
      nested: true, permanentExtract: false, extractsText: false, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/x-bzip2'],
      limitations: 'مفكّك BZip2 نقي محلياً (BWT + MTF + Huffman + CRC32) دون WASM أو اعتماديات خارجية، ويدعم TAR.BZ2.'
    },
    {
      id: 'xz', ext: 'XZ / TAR.XZ', exts: ['xz', 'txz', 'tar.xz'], category: 'الأرشيفات', kind: 'archive',
      status: 'full', engine: 'MaktabatunaArchiveCodecs (Pure JS XZ/LZMA2)', parser: 'MaktabatunaArchive.openArchive',
      nested: true, permanentExtract: false, extractsText: false, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/x-xz'],
      limitations: 'مفكّك XZ/LZMA2 نقي محلياً (مع فحص CRC32/CRC64 وحدود Zip Bomb) ويدعم TAR.XZ؛ مرشحات BCJ المعقدة ترصد بصدق.'
    },
    {
      id: '7z', ext: '7Z', exts: ['7z'], category: 'الأرشيفات', kind: 'archive',
      status: 'conditional', engine: 'MaktabatunaArchiveCodecs (Pure JS 7Z)', parser: 'MaktabatunaArchive.openArchive',
      nested: true, permanentExtract: false, extractsText: false, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/x-7z-compressed'],
      limitations: 'مشروط بطريقة الضغط: محلّل 7Z محلي نقي (صفر قيود LGPL/UnRAR) يدعم Copy وDeflate وLZMA وLZMA2 وBZip2 وترويسات الملفات العربية UTF-16LE. يكتشف التشفير (AES-256) وطرق PPMd/BCJ ويرفضها بصدق.'
    },
    {
      id: 'rar', ext: 'RAR', exts: ['rar'], category: 'الأرشيفات', kind: 'archive',
      status: 'conditional', engine: 'MaktabatunaArchiveCodecs (RAR4/RAR5 Store Reader)', parser: 'MaktabatunaArchive.openArchive',
      nested: true, permanentExtract: false, extractsText: false, preservesStructure: true, needsExtraLib: false, runsLocally: true, ocrCandidate: false,
      mimeTypes: ['application/vnd.rar', 'application/x-rar-compressed'],
      limitations: 'مشروط بوضع التخزين: قارئ ترويسات RAR4/RAR5 محلي آمن تجارياً (دون إدراج كود UnRAR المقيّد ترخيصاً): يستعرض قائمة الملفات العربية UTF-8 والأحجام والتشفير، ويستخرج ملفات STORE غير المضغوطة فقط. يرفض التشفير والضغط المملوك لـ RAR بصدق مع التوصية بـ ZIP أو 7Z أو TAR.'
    }
  ]);

  const STATUS_LABELS = Object.freeze({
    full: { label: 'دعم كامل', cls: 'ok' },
    partial: { label: 'دعم جزئي', cls: 'warn' },
    conditional: { label: 'دعم مشروط', cls: 'cond' },
    ocr_required: { label: 'يحتاج OCR', cls: 'ocr' },
    unsupported: { label: 'غير مدعوم', cls: 'mute' },
    // Backwards-compatible aliases
    supported: { label: 'دعم كامل', cls: 'ok' },
    native_ocr_android: { label: 'يحتاج OCR', cls: 'ocr' },
    requires_library: { label: 'غير مدعوم', cls: 'mute' }
  });

  const DOC_EXTS = new Set();
  const ARCHIVE_EXTS = new Set();
  const RECURSIVE_ARCHIVE_EXTS = new Set();
  const OCR_EXTS = new Set();
  const IMAGE_EXTS = new Set();
  const IMPORTABLE_EXTS = new Set();
  const BY_EXT = new Map();

  for (const def of FORMATS) {
    for (const e of def.exts) {
      BY_EXT.set(e, def);
      IMPORTABLE_EXTS.add(e);
      if (def.kind === 'archive') {
        ARCHIVE_EXTS.add(e);
        if (def.nested) RECURSIVE_ARCHIVE_EXTS.add(e);
      } else {
        DOC_EXTS.add(e);
      }
      if (def.ocrCandidate) OCR_EXTS.add(e);
      if (def.kind === 'image') IMAGE_EXTS.add(e);
    }
  }
  // OOXML / ODT / ODS / EPUB are ZIP containers internally but treated as documents at user level
  const ZIP_CONTAINER_DOCS = new Set(['epub', 'docx', 'xlsx', 'pptx', 'odt', 'ods']);

  function extOf(name) {
    const s = String(name || '').toLowerCase().trim();
    if (s.endsWith('.tar.gz')) return 'tar.gz';
    if (s.endsWith('.tar.bz2')) return 'tar.bz2';
    if (s.endsWith('.tar.xz')) return 'tar.xz';
    const dot = s.lastIndexOf('.');
    return dot >= 0 ? s.slice(dot + 1) : '';
  }

  function normalizeExt(extOrName) {
    const raw = String(extOrName || '').toLowerCase().trim().replace(/^\./, '');
    const e = raw.includes('.') && !raw.startsWith('tar.') ? extOf(raw) : raw;
    if (!e) return '';
    return ALIASES[e] || e;
  }

  function getByExt(ext) {
    const e = String(ext || '').toLowerCase().trim().replace(/^\./, '');
    if (!e) return null;
    if (BY_EXT.has(e)) return BY_EXT.get(e);
    const norm = ALIASES[e];
    if (norm && BY_EXT.has(norm)) return BY_EXT.get(norm);
    return null;
  }

  function isArchiveExt(ext) {
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    return ARCHIVE_EXTS.has(e) || ARCHIVE_EXTS.has(ALIASES[e] || '');
  }

  function isRecursiveArchiveExt(ext) {
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    return RECURSIVE_ARCHIVE_EXTS.has(e) || RECURSIVE_ARCHIVE_EXTS.has(ALIASES[e] || '');
  }

  function isDocumentExt(ext) {
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    return DOC_EXTS.has(e) || DOC_EXTS.has(ALIASES[e] || '');
  }

  function isOcrExt(ext) {
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    return OCR_EXTS.has(e) || OCR_EXTS.has(ALIASES[e] || '');
  }

  function isImageExt(ext) {
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    return IMAGE_EXTS.has(e) || IMAGE_EXTS.has(ALIASES[e] || '');
  }

  function isImportableExt(ext) {
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    return IMPORTABLE_EXTS.has(e) || IMPORTABLE_EXTS.has(ALIASES[e] || '');
  }

  function getPickerAccept() {
    const out = [];
    const seen = new Set();
    for (const def of FORMATS) {
      if (def.status === 'unsupported' || def.status === 'requires_library') continue;
      for (const e of def.exts) {
        const dot = '.' + e;
        if (!seen.has(dot)) {
          seen.add(dot);
          out.push(dot);
        }
      }
    }
    return out.join(',');
  }

  function getCapabilities(ext) {
    const def = getByExt(ext);
    if (!def) {
      return {
        canRead: false, canRender: false, canIndex: false, canSearch: false,
        canCopy: false, canExport: false, canTts: false, canBookmark: false,
        needsOcr: false, isArchive: false, isImage: false, status: 'unsupported'
      };
    }
    const isArchive = def.kind === 'archive';
    const isImage = def.kind === 'image';
    const canText = Boolean(def.extractsText) && !isImage;
    return {
      canRead: !isArchive,
      canRender: !isArchive,
      canIndex: !isArchive && Boolean(def.extractsText),
      canSearch: canText || Boolean(def.ocrCandidate),
      canCopy: canText,
      canExport: canText,
      canTts: canText,
      canBookmark: !isArchive,
      needsOcr: Boolean(def.ocrCandidate),
      isArchive,
      isImage,
      status: def.status
    };
  }

  /**
   * كشف الصيغة من البايتات السحرية (magic bytes) لمنع تمرير ملفات مموّهة أو ذات امتداد خاطئ.
   */
  function sniffFormatFromBytes(bytes, name) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    const n = u8.length;
    if (n >= 5 && u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46 && u8[4] === 0x2D) return 'pdf';
    if (n >= 6 && u8[0] === 0x37 && u8[1] === 0x7A && u8[2] === 0xBC && u8[3] === 0xAF && u8[4] === 0x27 && u8[5] === 0x1C) return '7z';
    if (n >= 7 && u8[0] === 0x52 && u8[1] === 0x61 && u8[2] === 0x72 && u8[3] === 0x21 && u8[4] === 0x1A && u8[5] === 0x07) return 'rar';
    if (n >= 6 && u8[0] === 0xFD && u8[1] === 0x37 && u8[2] === 0x7A && u8[3] === 0x58 && u8[4] === 0x5A && u8[5] === 0x00) return 'xz';
    if (n >= 3 && u8[0] === 0x42 && u8[1] === 0x5A && u8[2] === 0x68 && n >= 4 && u8[3] >= 0x31 && u8[3] <= 0x39) return 'bz2';
    if (n >= 2 && u8[0] === 0x1F && u8[1] === 0x8B) return 'gz';
    if (n >= 4 && u8[0] === 0x50 && u8[1] === 0x4B && (u8[2] === 0x03 || u8[2] === 0x05 || u8[2] === 0x07)) return 'zip_container';
    if (n >= 8 && u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0 && u8[4] === 0xA1 && u8[5] === 0xB1 && u8[6] === 0x1A && u8[7] === 0xE1) return 'ole_legacy';
    if (n >= 4 && u8[0] === 0x7B && u8[1] === 0x5C && u8[2] === 0x72 && u8[3] === 0x74) return 'rtf';
    if (n >= 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47 && u8[4] === 0x0D && u8[5] === 0x0A && u8[6] === 0x1A && u8[7] === 0x0A) return 'png';
    if (n >= 3 && u8[0] === 0xFF && u8[1] === 0xD8 && u8[2] === 0xFF) return 'jpg';
    if (n >= 12 && u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46 && u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) return 'webp';
    if (n >= 4 && ((u8[0] === 0x49 && u8[1] === 0x49 && u8[2] === 0x2A && u8[3] === 0x00) || (u8[0] === 0x4D && u8[1] === 0x4D && u8[2] === 0x00 && u8[3] === 0x2A))) return 'tiff';
    // PalmDB / MOBI / AZW (bytes 60..67 = "BOOKMOBI" or "TEXtREAd")
    if (n >= 68) {
      let sig = '';
      for (let i = 60; i < 68; i++) sig += String.fromCharCode(u8[i]);
      if (sig === 'BOOKMOBI' || sig === 'TEXtREAd') return 'mobi';
    }
    // TAR ustar magic at offset 257
    if (n >= 263 && u8[257] === 0x75 && u8[258] === 0x73 && u8[259] === 0x74 && u8[260] === 0x61 && u8[261] === 0x72) return 'tar';
    if (n >= 4) {
      const head = new TextDecoder('utf-8', { fatal: false }).decode(u8.subarray(0, Math.min(n, 512))).trimStart();
      if (/^<FictionBook\b/i.test(head) || /<\?xml[\s\S]*?<FictionBook\b/i.test(head)) return 'fb2';
      if (/^<!doctype\s+html|^<html\b|^<head\b|^<body\b/i.test(head)) return 'html';
      if (/^<\?xml\b/i.test(head)) return 'xml';
    }
    const ext = extOf(name);
    return ext || 'unknown';
  }

  function statusMeta(status) {
    return STATUS_LABELS[status] || STATUS_LABELS.unsupported;
  }

  function createEmptyFormatStatBucket() {
    return {
      discovered: 0,
      imported: 0,
      parsed: 0,
      indexed: 0,
      pending: 0,
      failed: 0,
      lastError: ''
    };
  }

  function getDocumentMatrix() {
    return FORMATS.filter(f => f.kind !== 'archive');
  }

  function getArchiveMatrix() {
    return FORMATS.filter(f => f.kind === 'archive');
  }

  const api = {
    FORMATS,
    ALIASES,
    STATUS_LABELS,
    DOC_EXTS,
    ARCHIVE_EXTS,
    RECURSIVE_ARCHIVE_EXTS,
    OCR_EXTS,
    IMAGE_EXTS,
    IMPORTABLE_EXTS,
    ZIP_CONTAINER_DOCS,
    extOf,
    normalizeExt,
    getByExt,
    getCapabilities,
    isArchiveExt,
    isRecursiveArchiveExt,
    isDocumentExt,
    isOcrExt,
    isImageExt,
    isImportableExt,
    getPickerAccept,
    sniffFormatFromBytes,
    statusMeta,
    createEmptyFormatStatBucket,
    getDocumentMatrix,
    getArchiveMatrix
  };

  root.MaktabatunaFormatRegistry = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
