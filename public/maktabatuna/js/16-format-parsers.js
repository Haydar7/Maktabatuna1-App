/* =====================================================================
   مكتبتنا — محلّلات الصيغ الحقيقية، والتطبيع العربي الدقيق، ومصفوفة الدعم
   تفصل بين النص الأصلي (للقارئ) والنص المطبّع (للبحث) دون فقدان المرجع.
   ===================================================================== */
(function (root) {
  'use strict';

  const REG = root.MaktabatunaFormatRegistry || null;
  const FORMAT_MATRIX = REG ? Object.freeze(REG.getDocumentMatrix().slice()) : Object.freeze([
    { ext: 'EPUB', category: 'كتب ومستندات', status: 'supported', parser: 'MaktabatunaFormats.parseEpub', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'يدعم EPUB2/EPUB3 النصية؛ يتجاهل DRM والصور/الخطوط.' },
    { ext: 'FB2', category: 'كتب ومستندات', status: 'supported', parser: 'MaktabatunaFormats.parseFb2', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'يدعم XML/FB2 غير المضغوط (أو داخل ZIP).' },
    { ext: 'TXT', category: 'كتب ومستندات', status: 'supported', parser: 'MaktabatunaFormats.parseTxt', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'يدعم UTF-8 / UTF-16 / Windows-1256 مع تقسيم صفحات منطقية.' },
    { ext: 'MD', category: 'كتب ومستندات', status: 'supported', parser: 'MaktabatunaFormats.parseMarkdown', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'يستخرج YAML frontmatter وعناوين الفصول.' },
    { ext: 'HTML / HTM', category: 'كتب ومستندات', status: 'supported', parser: 'MaktabatunaFormats.parseHtml', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'يزيل script/style ولا ينفّذ أي كود HTML.' },
    { ext: 'XML', category: 'كتب ومستندات', status: 'supported', parser: 'MaktabatunaFormats.parseXml', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'استخراج نصي آمن مع فك كيانات XML.' },
    { ext: 'DOCX', category: 'كتب ومستندات', status: 'supported', parser: 'MaktabatunaFormats.parseDocx', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'يستخرج العنوان والمؤلف والفقرات والعناوين والجداول من word/document.xml.' },
    { ext: 'DOC', category: 'كتب ومستندات', status: 'partial', parser: 'MaktabatunaLegacyParsers.parseDoc', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'محلّل OLE2/CFBF محلي.' },
    { ext: 'RTF', category: 'كتب ومستندات', status: 'supported', parser: 'MaktabatunaFormats.parseRtf', extractsText: true, preservesStructure: false, needsExtraLib: false, runsLocally: true, limitations: 'يدعم \\uN وترميز \\\'XX العربي (Windows-1256).' },
    { ext: 'ODT', category: 'كتب ومستندات', status: 'supported', parser: 'MaktabatunaFormats.parseOdt', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'يستخرج العناوين والفقرات والجداول من content.xml.' },
    { ext: 'MOBI / AZW / AZW3', category: 'كتب ومستندات', status: 'partial', parser: 'MaktabatunaLegacyParsers.parseMobi', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'محلّل PalmDB/PalmDOC/MOBI/KF8 محلي؛ يرفض DRM بصدق.' },
    { ext: 'PDF', category: 'كتب ومستندات', status: 'partial', parser: 'MaktabatunaLegacyParsers.parsePdfNative + Waraqa v1 (Android)', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'استخراج طبقة النص الأصلية محلياً + Waraqa v1 على Android للصفحات المصوّرة.' },
    { ext: 'PPTX', category: 'مكتبية وجداول', status: 'supported', parser: 'MaktabatunaFormats.parsePptx', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'يستخرج نصوص الشرائح بالترتيب الرقمي.' },
    { ext: 'PPT', category: 'مكتبية وجداول', status: 'partial', parser: 'MaktabatunaLegacyParsers.parsePpt', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'محلّل OLE2/MS-PPT محلي.' },
    { ext: 'XLSX', category: 'مكتبية وجداول', status: 'supported', parser: 'MaktabatunaFormats.parseXlsx', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'يستخرج أسماء الأوراق والقيم النصية والرقمية.' },
    { ext: 'XLS', category: 'مكتبية وجداول', status: 'partial', parser: 'MaktabatunaLegacyParsers.parseXls', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'محلّل OLE2/BIFF8 محلي.' },
    { ext: 'ODS', category: 'مكتبية وجداول', status: 'supported', parser: 'MaktabatunaFormats.parseOds', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'يستخرج أوراق الجداول من content.xml.' },
    { ext: 'CSV', category: 'مكتبية وجداول', status: 'supported', parser: 'MaktabatunaFormats.parseCsv', extractsText: true, preservesStructure: true, needsExtraLib: false, runsLocally: true, limitations: 'محلل RFC 4180.' },
    { ext: 'JPG / JPEG / PNG / WEBP / TIFF', category: 'صور ومستندات مصورة', status: 'native_ocr_android', parser: 'inspectImageMedia + Waraqa v1 INT8 (Android)', extractsText: true, preservesStructure: false, needsExtraLib: false, runsLocally: true, limitations: 'مدعوم محلياً داخل تطبيق Android عبر Waraqa v1.' }
  ]);

  const SUPPORTED_EXTS = new Set(
    REG
      ? [...REG.DOC_EXTS]
      : ['txt', 'md', 'markdown', 'html', 'htm', 'xml', 'fb2', 'csv', 'epub', 'docx', 'doc', 'xlsx', 'xls', 'pptx', 'ppt', 'rtf', 'odt', 'ods', 'mobi', 'azw', 'azw3', 'pdf', 'jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff']
  );

  const DIAC_RE = /[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g;
  const INVIS_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
  const SMART_MAP = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ئ': 'ي', 'ؤ': 'و', 'ة': 'ه', 'ی': 'ي', 'ې': 'ي', 'ک': 'ك', 'ھ': 'ه', 'ہ': 'ه', 'ۀ': 'ه' };
  const SMART_RE = /[أإآٱىئؤةیېکھہۀ]/g;
  const DIG_RE = /[٠-٩۰-۹]/g;

  function toArabicDigitsAscii(s) {
    return s.replace(DIG_RE, d => {
      const c = d.charCodeAt(0);
      return String(c >= 0x6f0 ? c - 0x6f0 : c - 0x660);
    });
  }

  /**
   * تطبيع عربي متدرّج يحافظ دائماً على النص الأصلي منفصلاً:
   * - preserve_display: تنظيف المحارف الخفية فقط دون تغيير الرسم أو التشكيل.
   * - search_strict: يحذف التشكيل والتطويل مع إبقاء (ة/ه) والهمزات مميّزة للباحث المدقق.
   * - search_smart: يوحّد الألفات والياء/الألف المقصورة والتاء المربوطة/الهاء والأرقام.
   */
  function normalizeArabic(text, mode = 'search_smart') {
    const raw = String(text ?? '');
    if (mode === 'preserve_display') {
      return raw.replace(/\r\n?/g, '\n').replace(/\uFEFF/g, '').replace(/\x00/g, '');
    }
    let s = raw.normalize('NFC').replace(INVIS_RE, '').replace(DIAC_RE, '');
    s = toArabicDigitsAscii(s);
    if (mode === 'search_smart') {
      s = s.replace(SMART_RE, ch => SMART_MAP[ch] || ch);
    } else if (mode === 'search_strict') {
      // Keep ة vs ه and hamzas distinct; unify Persian yeh/kaf only
      s = s.replace(/ی|ې/g, 'ي').replace(/ک/g, 'ك').replace(/ٱ/g, 'ا');
    }
    return s.replace(/[،؛؟!:.,;()[\]{}«»"'`~@#$%^&*_+=|\\/<>–—-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  /** جدول Windows-1256 للعربية (0x80..0xFF) كبديل إذا لم يتوفر TextDecoder('windows-1256'). */
  const CP1256_HIGH = [
    0x20AC,0x067E,0x201A,0x0192,0x201E,0x2026,0x2020,0x2021,0x02C6,0x2030,0x0679,0x2039,0x0152,0x0686,0x0698,0x0688,
    0x06AF,0x2018,0x2019,0x201C,0x201D,0x2022,0x2013,0x2014,0x06A9,0x2122,0x0691,0x203A,0x0153,0x200C,0x200D,0x06BA,
    0x00A0,0x060C,0x00A2,0x00A3,0x00A4,0x00A5,0x00A6,0x00A7,0x00A8,0x00A9,0x06BE,0x00AB,0x00AC,0x00AD,0x00AE,0x00AF,
    0x00B0,0x00B1,0x00B2,0x00B3,0x00B4,0x00B5,0x00B6,0x00B7,0x00B8,0x00B9,0x061B,0x00BB,0x00BC,0x00BD,0x00BE,0x061F,
    0x06C1,0x0621,0x0622,0x0623,0x0624,0x0625,0x0626,0x0627,0x0628,0x0629,0x062A,0x062B,0x062C,0x062D,0x062E,0x062F,
    0x0630,0x0631,0x0632,0x0633,0x0634,0x0635,0x0636,0x0637,0x0638,0x0639,0x063A,0x0640,0x0641,0x0642,0x0643,0x00E0,
    0x0644,0x00E2,0x0645,0x0646,0x0647,0x0648,0x00E7,0x00E8,0x00E9,0x00EA,0x00EB,0x0649,0x064A,0x00EE,0x00EF,0x064B,
    0x064C,0x064D,0x064E,0x00F4,0x064F,0x0650,0x00F7,0x0651,0x00F9,0x0652,0x00FB,0x00FC,0x200E,0x200F,0x06D2
  ];

  function decodeWin1256(bytes) {
    try {
      return new TextDecoder('windows-1256').decode(bytes);
    } catch (_) {
      let out = '';
      for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i];
        out += b < 0x80 ? String.fromCharCode(b) : String.fromCharCode(CP1256_HIGH[b - 0x80] || 0x20);
      }
      return out;
    }
  }

  function decodeTextBytes(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u8.length >= 3 && u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) {
      return { text: new TextDecoder('utf-8').decode(u8.subarray(3)), encoding: 'utf-8-bom' };
    }
    if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) {
      return { text: new TextDecoder('utf-16le').decode(u8.subarray(2)), encoding: 'utf-16le' };
    }
    if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
      return { text: new TextDecoder('utf-16be').decode(u8.subarray(2)), encoding: 'utf-16be' };
    }
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(u8), encoding: 'utf-8' };
    } catch (_) {
      return { text: decodeWin1256(u8), encoding: 'windows-1256' };
    }
  }

  function decodeXmlEntities(s) {
    return String(s ?? '').replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos|nbsp);/g, (m, ent) => {
      if (ent === 'amp') return '&';
      if (ent === 'lt') return '<';
      if (ent === 'gt') return '>';
      if (ent === 'quot') return '"';
      if (ent === 'apos') return "'";
      if (ent === 'nbsp') return ' ';
      if (ent.startsWith('#x')) { const cp = parseInt(ent.slice(2), 16); return (cp >= 0 && cp <= 0x10ffff) ? String.fromCodePoint(cp) : ''; }
      if (ent.startsWith('#')) { const cp = parseInt(ent.slice(1), 10); return (cp >= 0 && cp <= 0x10ffff) ? String.fromCodePoint(cp) : ''; }
      return m;
    });
  }

  function stripMarkupSafe(markup, opts) {
    let s = String(markup ?? '');
    s = s.replace(/<!--[\s\S]*?-->/g, ' ');
    if (opts && opts.isHtml) {
      s = s.replace(/<(script|style|noscript|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
    }
    s = s.replace(/<br\s*\/?>/gi, '\n');
    s = s.replace(/<hr\b[^>]*\/?>/gi, '\n────────\n');
    s = s.replace(/<\/(p|div|li|tr|h[1-6]|section|article|blockquote|header|footer|aside|dt|dd|title|w:p|text:p|text:h|row)>/gi, '\n');
    s = s.replace(/<\/(td|th|w:tc|table:table-cell)>/gi, ' | ');
    s = s.replace(/<[^>]+>/g, '');
    s = decodeXmlEntities(s);
    return s.replace(/\r\n?/g, '\n').replace(/[ \t\f\v]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  function splitLogicalPages(rawText, charsPerPage = 3200) {
    const clean = normalizeArabic(rawText, 'preserve_display').trim();
    if (!clean) return [];
    if (clean.includes('\f')) {
      return clean.split('\f').map((t, i) => ({ page: i + 1, label: String(i + 1), text: t.trim() })).filter(p => p.text);
    }
    if (clean.length <= charsPerPage) {
      return [{ page: 1, label: '1', text: clean }];
    }
    const paras = clean.split(/\n{2,}/);
    const pages = [];
    let buf = '';
    for (let i = 0; i < paras.length; i++) {
      const p = paras[i].trim();
      if (!p) continue;
      if (buf && (buf.length + p.length + 2) > charsPerPage) {
        pages.push({ page: pages.length + 1, label: String(pages.length + 1), text: buf });
        buf = p;
      } else {
        buf = buf ? (buf + '\n\n' + p) : p;
      }
    }
    if (buf) pages.push({ page: pages.length + 1, label: String(pages.length + 1), text: buf });
    return pages;
  }

  function baseTitleFromName(name) {
    const base = String(name || 'بلا عنوان').split(/[/\\]/).pop() || 'بلا عنوان';
    return base.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'بلا عنوان';
  }

  function fnv1a64Hex(str, extraBytes) {
    let h1 = 0x811c9dc5 >>> 0;
    let h2 = 0x01000193 >>> 0;
    const s = String(str ?? '');
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c; h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (c + i) & 0xff; h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    if (extraBytes && extraBytes.length) {
      const sample = extraBytes.length > 4096 ? 4096 : extraBytes.length;
      for (let i = 0; i < sample; i++) {
        h1 ^= extraBytes[i]; h1 = Math.imul(h1, 0x01000193) >>> 0;
      }
      if (extraBytes.length > 4096) {
        for (let i = extraBytes.length - 1024; i < extraBytes.length; i++) {
          h2 ^= extraBytes[i]; h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
        }
      }
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }

  function parseTxt(bytes, name) {
    const dec = decodeTextBytes(bytes);
    const pages = splitLogicalPages(dec.text);
    return {
      ok: true, format: 'txt', title: baseTitleFromName(name), authors: [], publisher: '', year: '', language: '',
      pages, toc: [], meta: { encoding: dec.encoding }
    };
  }

  function parseMarkdown(bytes, name) {
    const dec = decodeTextBytes(bytes);
    let body = dec.text;
    let title = baseTitleFromName(name);
    const authors = [];
    let publisher = '', year = '', language = '';
    const fm = body.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
    if (fm) {
      body = body.slice(fm[0].length);
      fm[1].split(/\r?\n/).forEach(line => {
        const m = line.match(/^([a-zA-Z_]+)\s*:\s*(.+)$/);
        if (!m) return;
        const k = m[1].toLowerCase(), v = m[2].replace(/^["']|["']$/g, '').trim();
        if (k === 'title' && v) title = v;
        else if (k === 'author' && v) authors.push({ name: v, role_slug: 'author' });
        else if (k === 'publisher' && v) publisher = v;
        else if ((k === 'year' || k === 'date') && v) year = v.slice(0, 4);
        else if ((k === 'lang' || k === 'language') && v) language = v;
      });
    }
    const pages = splitLogicalPages(body);
    const toc = [];
    for (const pg of pages) {
      pg.text.split(/\n/).forEach(line => {
        const hm = line.match(/^(#{1,4})\s+(.+)$/);
        if (hm) toc.push([hm[1].length, hm[2].trim(), pg.page, pg.label, '']);
      });
    }
    return { ok: true, format: 'md', title, authors, publisher, year, language, pages, toc, meta: { encoding: dec.encoding } };
  }

  function extractStructuredFootnotesFromHtml(markup, sourceFormat = 'html') {
    const html = String(markup ?? '');
    const out = [];
    const seen = new Set();
    const pushNote = (id, rawInner, labelHint) => {
      const txt = stripMarkupSafe(rawInner, { isHtml: true }).replace(/↩|↑/g, '').trim();
      if (!txt || txt.length < 2) return;
      const key = (id || '') + '|' + txt.slice(0, 80);
      if (seen.has(key)) return;
      seen.add(key);
      let label = String(labelHint || '').trim();
      if (!label) {
        const m = txt.match(/^\s*[\(\[﴿{«]?([٠-٩۰-۹0-9*†‡§]{1,4}|[أ-ي])[\)\]﴾}».\-–—:]\s*/);
        if (m) label = m[1];
      }
      out.push({ id: id || '', label, text: txt, sourceFormat });
    };
    // 1. عناصر <aside> / <div/p/li> الموسومة بـ epub:type="footnote" أو role="doc-footnote" أو أصناف الحواشي
    const asideRe = /<(aside|div|p|li|footer)\b([^>]*?(?:epub:type\s*=\s*["'][^"']*(?:footnote|endnote|note)[^"']*["']|role\s*=\s*["']doc-footnote["']|class\s*=\s*["'][^"']*(?:footnote|footnote-text|hamesh|hashia|margin-note)[^"']*["'])[^>]*)>([\s\S]*?)<\/\1>/gi;
    let m;
    while ((m = asideRe.exec(html))) {
      const attrs = m[2] || '';
      const idM = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
      const clsM = attrs.match(/\bclass\s*=\s*["']([^"']+)["']/i);
      if (clsM && /^(?:footnotes?|endnotes?|fn-block|fns|margin-notes?)$/i.test(clsM[1].trim())) continue;
      pushNote(idM ? idM[1] : '', m[3], '');
    }
    // 2. قوائم الحواشي <section/div/ol/ul class="footnotes|endnotes|hamesh|hashia"> -> عناصر <li> أو <p>
    const blkRe = /<(section|div|ol|ul|footer)\b([^>]*?(?:class\s*=\s*["'][^"']*\b(?:footnotes?|endnotes?|fn-block|hamesh|hashia|margin-notes?)\b[^"']*["']|role\s*=\s*["']doc-(?:footnotes|endnotes)["']|epub:type\s*=\s*["'][^"']*(?:footnotes|endnotes)[^"']*["'])[^>]*)>([\s\S]*?)<\/\1>/gi;
    while ((m = blkRe.exec(html))) {
      const inner = m[3] || '';
      const itemRe = /<(li|p|div|aside)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
      let im, foundChild = false;
      while ((im = itemRe.exec(inner))) {
        const ia = im[2] || '';
        const idM = ia.match(/\bid\s*=\s*["']([^"']+)["']/i);
        const childTxt = stripMarkupSafe(im[3], { isHtml: true });
        if (childTxt.trim().length > 1) {
          pushNote(idM ? idM[1] : '', im[3], '');
          foundChild = true;
        }
      }
      if (!foundChild) pushNote('', inner, '');
    }
    // 3. استخلاص روابط الإحالة الداخلية #fn / #_ftn / #note عند وجود وجهة بالمعرّف نفسه
    if (!out.length) {
      const refIds = new Set();
      const refRe = /<a\b[^>]*href\s*=\s*["']#([^"']+)["'][^>]*>/gi;
      let rm;
      while ((rm = refRe.exec(html))) {
        if (/^(?:_?ftn|fn|note|endnote|footnote|hamesh|hashia|n\d+)/i.test(rm[1])) refIds.add(rm[1]);
      }
      if (refIds.size) {
        for (const id of refIds) {
          const escId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const tgtRe = new RegExp('<(p|li|div|aside|span)\\b[^>]*\\bid\\s*=\\s*["\']' + escId + '["\'][^>]*>([\\s\\S]*?)<\\/\\1>', 'i');
          const tm = html.match(tgtRe);
          if (tm) pushNote(id, tm[2], '');
        }
      }
    }
    return out;
  }

  function stripExtractedFootnoteBlocks(html) {
    return String(html || '')
      .replace(/<(section|div|ol|ul|footer)\b[^>]*?(?:class\s*=\s*["'][^"']*\b(?:footnotes?|endnotes?|fn-block|hamesh|hashia|margin-notes?)\b[^"']*["']|role\s*=\s*["']doc-(?:footnotes|endnotes)["']|epub:type\s*=\s*["'][^"']*(?:footnotes|endnotes)[^"']*["'])[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<(aside|div|p|li|footer)\b[^>]*?(?:epub:type\s*=\s*["'][^"']*(?:footnote|endnote|note)[^"']*["']|role\s*=\s*["']doc-footnote["']|class\s*=\s*["'][^"']*(?:footnote|footnote-text|hamesh|hashia|margin-note)[^"']*["'])[^>]*>[\s\S]*?<\/\1>/gi, '');
  }

  function parseHtml(bytes, name) {
    const dec = decodeTextBytes(bytes);
    const html = dec.text;
    const tm = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = tm ? stripMarkupSafe(tm[1], { isHtml: false }) || baseTitleFromName(name) : baseTitleFromName(name);
    const authors = [];
    const am = html.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']author["']/i);
    if (am && am[1].trim()) authors.push({ name: decodeXmlEntities(am[1].trim()), role_slug: 'author' });
    const lm = html.match(/<html[^>]+lang=["']([^"']+)["']/i);
    const tocRaw = [];
    const hRe = /<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi;
    let hm;
    while ((hm = hRe.exec(html)) && tocRaw.length < 300) {
      const t = stripMarkupSafe(hm[2], { isHtml: false }).slice(0, 160);
      if (t) tocRaw.push([Number(hm[1]), t]);
    }
    const structFns = extractStructuredFootnotesFromHtml(html, 'html');
    const bodyHtml = structFns.length ? stripExtractedFootnoteBlocks(html) : html;
    const text = stripMarkupSafe(bodyHtml, { isHtml: true });
    const pages = splitLogicalPages(text);
    if (structFns.length && pages.length) {
      pages[pages.length - 1].footnotes = structFns;
    }
    const toc = [];
    for (const [lvl, hTitle] of tocRaw) {
      const found = pages.find(p => p.text.includes(hTitle.slice(0, 32)));
      toc.push([lvl, hTitle, found ? found.page : 1, found ? found.label : '1', '']);
    }
    return { ok: true, format: 'html', title, authors, publisher: '', year: '', language: lm ? lm[1].trim() : '', pages, toc, meta: { encoding: dec.encoding, structuralFootnotes: structFns.length } };
  }

  function parseXml(bytes, name) {
    const dec = decodeTextBytes(bytes);
    const text = stripMarkupSafe(dec.text, { isHtml: false });
    return { ok: true, format: 'xml', title: baseTitleFromName(name), authors: [], publisher: '', year: '', language: '', pages: splitLogicalPages(text), toc: [], meta: { encoding: dec.encoding } };
  }

  function parseFb2(bytes, name) {
    const dec = decodeTextBytes(bytes);
    const xml = dec.text;
    const pick = re => { const m = xml.match(re); return m ? stripMarkupSafe(m[1], { isHtml: false }) : ''; };
    const title = pick(/<book-title[^>]*>([\s\S]*?)<\/book-title>/i) || baseTitleFromName(name);
    const authors = [];
    const aRe = /<author[^>]*>([\s\S]*?)<\/author>/gi;
    let am;
    while ((am = aRe.exec(xml))) {
      const fn = (am[1].match(/<first-name[^>]*>([\s\S]*?)<\/first-name>/i) || [])[1] || '';
      const ln = (am[1].match(/<last-name[^>]*>([\s\S]*?)<\/last-name>/i) || [])[1] || '';
      const full = stripMarkupSafe(fn + ' ' + ln, { isHtml: false }).trim();
      if (full) authors.push({ name: full, role_slug: 'author' });
    }
    const language = pick(/<lang[^>]*>([\s\S]*?)<\/lang>/i);
    const publisher = pick(/<publisher[^>]*>([\s\S]*?)<\/publisher>/i);
    const year = pick(/<year[^>]*>([\s\S]*?)<\/year>/i);
    // استخراج حواشي FB2 من <body name="notes">
    const fb2Notes = new Map();
    const notesBodyRe = /<body\b[^>]*name=["']notes["'][^>]*>([\s\S]*?)<\/body>/gi;
    let nbm;
    while ((nbm = notesBodyRe.exec(xml))) {
      const nsRe = /<section\b([^>]*)>([\s\S]*?)<\/section>/gi;
      let nsm;
      while ((nsm = nsRe.exec(nbm[1]))) {
        const idM = (nsm[1] || '').match(/\bid=["']([^"']+)["']/i);
        if (!idM) continue;
        const nTxt = stripMarkupSafe(nsm[2], { isHtml: false }).trim();
        if (nTxt) fb2Notes.set(idM[1], nTxt);
      }
    }
    const bodyMatch = xml.match(/<body(?![^>]*name=["']notes["'])[^>]*>([\s\S]*?)<\/body>/i) || xml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const bodyXml = bodyMatch ? bodyMatch[1] : xml;
    const pages = [];
    const toc = [];
    const secRe = /<section[^>]*>([\s\S]*?)<\/section>/gi;
    let sm, idx = 0, totalStructFn = 0;
    while ((sm = secRe.exec(bodyXml))) {
      idx++;
      const tMatch = sm[1].match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const sTitle = tMatch ? stripMarkupSafe(tMatch[1], { isHtml: false }) : '';
      const sText = stripMarkupSafe(sm[1], { isHtml: false });
      const secFns = [];
      if (fb2Notes.size) {
        const linkRe = /<a\b[^>]*href=["']#([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
        let lm;
        while ((lm = linkRe.exec(sm[1]))) {
          const nt = fb2Notes.get(lm[1]);
          if (nt) {
            const lbl = stripMarkupSafe(lm[2], { isHtml: false }).replace(/[()\[\]\s]/g, '');
            secFns.push({ id: lm[1], label: lbl, text: nt, sourceFormat: 'fb2' });
          }
        }
      }
      if (sText) {
        const pgObj = { page: pages.length + 1, label: sTitle ? sTitle.slice(0, 32) : String(pages.length + 1), text: sText };
        if (secFns.length) { pgObj.footnotes = secFns; totalStructFn += secFns.length; }
        pages.push(pgObj);
        if (sTitle) toc.push([1, sTitle.slice(0, 140), pages.length, String(pages.length), '']);
      }
    }
    if (!pages.length) pages.push(...splitLogicalPages(stripMarkupSafe(bodyXml, { isHtml: false })));
    return { ok: true, format: 'fb2', title, authors, publisher, year, language, pages, toc, meta: { encoding: dec.encoding, structuralFootnotes: totalStructFn } };
  }

  function parseCsv(bytes, name) {
    const dec = decodeTextBytes(bytes);
    const text = dec.text.replace(/\r\n?/g, '\n');
    const rawRows = [];
    const rows = [];
    let row = [], cell = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cell += ch;
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ',') { row.push(cell.trim()); cell = ''; }
        else if (ch === '\n') { row.push(cell.trim()); if (row.some(Boolean)) { rawRows.push(row.slice()); rows.push(row.join(' | ')); } row = []; cell = ''; }
        else cell += ch;
      }
    }
    if (cell.trim() || row.length) { row.push(cell.trim()); if (row.some(Boolean)) { rawRows.push(row.slice()); rows.push(row.join(' | ')); } }
    const pages = splitLogicalPages(rows.join('\n'), 3200);
    if (pages.length && rawRows.length && rawRows.length <= 500) {
      pages[0].tables = [{ title: baseTitleFromName(name), headers: rawRows[0], rows: rawRows.slice(1) }];
    }
    return { ok: true, format: 'csv', title: baseTitleFromName(name), authors: [], publisher: '', year: '', language: '', pages, toc: [], meta: { encoding: dec.encoding, rows: rows.length } };
  }

  function parseRtf(bytes, name) {
    const raw = new TextDecoder('latin1').decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    const skipDest = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'xmlnstbl', 'generator']);
    const out = [];
    const stack = [{ skip: false }];
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '{') { stack.push({ skip: stack[stack.length - 1].skip }); continue; }
      if (ch === '}') { if (stack.length > 1) stack.pop(); continue; }
      const cur = stack[stack.length - 1];
      if (ch === '\\') {
        const next = raw[i + 1];
        if (next === '*' ) { cur.skip = true; i++; continue; }
        if (next === '\\' || next === '{' || next === '}') { if (!cur.skip) out.push(next); i++; continue; }
        if (next === "'") {
          const hex = raw.slice(i + 2, i + 4);
          if (/^[0-9a-fA-F]{2}$/.test(hex)) {
            if (!cur.skip) {
              const b = parseInt(hex, 16);
              out.push(b < 0x80 ? String.fromCharCode(b) : String.fromCharCode(CP1256_HIGH[b - 0x80] || 0x20));
            }
            i += 3;
            continue;
          }
        }
        const m = raw.slice(i + 1).match(/^([a-zA-Z]+)(-?\d+)? ?/);
        if (m) {
          const word = m[1], param = m[2] !== undefined ? parseInt(m[2], 10) : null;
          i += m[0].length;
          if (skipDest.has(word)) { cur.skip = true; continue; }
          if (cur.skip) continue;
          if (word === 'par' || word === 'line') out.push('\n');
          else if (word === 'tab') out.push('\t');
          else if (word === 'u' && param !== null) {
            const code = param < 0 ? param + 65536 : param;
            out.push(String.fromCharCode(code));
            if (raw[i + 1] === '?') i++;
          }
          continue;
        }
      } else if (!cur.skip && ch !== '\r' && ch !== '\n') {
        out.push(ch);
      }
    }
    const text = out.join('').replace(/\n{3,}/g, '\n\n').trim();
    return { ok: true, format: 'rtf', title: baseTitleFromName(name), authors: [], publisher: '', year: '', language: '', pages: splitLogicalPages(text), toc: [], meta: {} };
  }

  function resolveRelativeZipPath(baseFile, href) {
    const cleanHref = String(href || '').split('#')[0];
    if (!cleanHref) return '';
    const dir = baseFile.includes('/') ? baseFile.slice(0, baseFile.lastIndexOf('/') + 1) : '';
    const combined = (cleanHref.startsWith('/') ? cleanHref.slice(1) : dir + cleanHref).split('/');
    const stack = [];
    for (const part of combined) {
      if (!part || part === '.') continue;
      if (part === '..') stack.pop();
      else stack.push(part);
    }
    return stack.join('/');
  }

  async function openZipHelper(bytes, name, opts) {
    const A = root.MaktabatunaArchive;
    if (!A) throw new Error('MaktabatunaArchive غير محمّل');
    return A.openArchive(new Blob([bytes]), name, opts);
  }

  async function parseEpub(bytes, name, opts) {
    const arc = await openZipHelper(bytes, name, opts);
    let title = baseTitleFromName(name), publisher = '', year = '', language = '';
    const authors = [];
    let opfPath = '';
    if (arc.entries.has('META-INF/container.xml')) {
      const cXml = decodeTextBytes(await arc.readEntry('META-INF/container.xml')).text;
      const rm = cXml.match(/full-path=["']([^"']+)["']/i);
      if (rm) opfPath = rm[1];
    }
    if (!opfPath) {
      for (const k of arc.entries.keys()) if (/\.opf$/i.test(k)) { opfPath = k; break; }
    }
    const spineFiles = [];
    if (opfPath && arc.entries.has(opfPath)) {
      const opf = decodeTextBytes(await arc.readEntry(opfPath)).text;
      const pickDc = tag => { const m = opf.match(new RegExp('<(?:dc:)?' + tag + '[^>]*>([\\s\\S]*?)<\\/(?:dc:)?' + tag + '>', 'i')); return m ? stripMarkupSafe(m[1], { isHtml: false }) : ''; };
      title = pickDc('title') || title;
      publisher = pickDc('publisher');
      const d = pickDc('date'); if (d) year = d.slice(0, 4);
      language = pickDc('language');
      const cRe = /<(?:dc:)?creator[^>]*>([\s\S]*?)<\/(?:dc:)?creator>/gi; let cm;
      while ((cm = cRe.exec(opf))) {
        const a = stripMarkupSafe(cm[1], { isHtml: false });
        if (a) authors.push({ name: a, role_slug: 'author' });
      }
      const manifest = new Map();
      const iRe = /<item\b([^>]+)\/?>/gi; let im;
      while ((im = iRe.exec(opf))) {
        const id = (im[1].match(/\bid=["']([^"']+)["']/i) || [])[1];
        const href = (im[1].match(/\bhref=["']([^"']+)["']/i) || [])[1];
        const mt = (im[1].match(/\bmedia-type=["']([^"']+)["']/i) || [])[1] || '';
        if (id && href) manifest.set(id, { path: resolveRelativeZipPath(opfPath, href), mt });
      }
      const sRe = /<itemref\b[^>]*idref=["']([^"']+)["']/gi; let sm;
      while ((sm = sRe.exec(opf))) {
        const it = manifest.get(sm[1]);
        if (it && arc.entries.has(it.path)) spineFiles.push(it.path);
      }
    }
    if (!spineFiles.length) {
      for (const k of arc.entries.keys()) if (/\.(xhtml|html|htm)$/i.test(k)) spineFiles.push(k);
      spineFiles.sort();
    }
    const pages = [], toc = [];
    let totalStructFn = 0;
    for (let i = 0; i < spineFiles.length; i++) {
      const path = spineFiles[i];
      const html = decodeTextBytes(await arc.readEntry(path)).text;
      const tM = html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i) || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const chTitle = tM ? stripMarkupSafe(tM[1], { isHtml: false }).slice(0, 140) : '';
      const structFns = extractStructuredFootnotesFromHtml(html, 'epub');
      const bodyHtml = structFns.length ? stripExtractedFootnoteBlocks(html) : html;
      const chText = stripMarkupSafe(bodyHtml, { isHtml: true });
      if (!chText) continue;
      const pageNum = pages.length + 1;
      const pgObj = { page: pageNum, label: String(pageNum), text: chText };
      if (structFns.length) {
        pgObj.footnotes = structFns;
        totalStructFn += structFns.length;
      }
      pages.push(pgObj);
      if (chTitle) toc.push([1, chTitle, pageNum, String(pageNum), '']);
    }
    return { ok: true, format: 'epub', title, authors, publisher, year, language, pages, toc, meta: { spineCount: spineFiles.length, structuralFootnotes: totalStructFn } };
  }

  function extractCoreXml(xml) {
    const pick = tag => { const m = xml.match(new RegExp('<(?:dc:|cp:)?' + tag + '[^>]*>([\\s\\S]*?)<\\/(?:dc:|cp:)?' + tag + '>', 'i')); return m ? stripMarkupSafe(m[1], { isHtml: false }) : ''; };
    return {
      title: pick('title'),
      creator: pick('creator'),
      language: pick('language'),
      created: pick('created')
    };
  }

  async function parseDocx(bytes, name, opts) {
    const arc = await openZipHelper(bytes, name, opts);
    if (!arc.entries.has('word/document.xml')) throw new Error('ملف DOCX لا يحتوي على word/document.xml');
    let title = baseTitleFromName(name), language = '', year = '';
    const authors = [];
    if (arc.entries.has('docProps/core.xml')) {
      const core = extractCoreXml(decodeTextBytes(await arc.readEntry('docProps/core.xml')).text);
      if (core.title) title = core.title;
      if (core.creator) authors.push({ name: core.creator, role_slug: 'author' });
      if (core.language) language = core.language;
      if (core.created) year = core.created.slice(0, 4);
    }
    // استخراج الحواشي السفلية والختامية من DOCX (word/footnotes.xml وword/endnotes.xml)
    const parseDocxNotesXml = (xml, tagName) => {
      const map = new Map();
      const re = new RegExp('<w:' + tagName + '\\b([^>]*)>([\\s\\S]*?)<\\/w:' + tagName + '>', 'g');
      let nm;
      while ((nm = re.exec(xml))) {
        const idM = (nm[1] || '').match(/\bw:id=["'](-?\d+)["']/);
        const typeM = (nm[1] || '').match(/\bw:type=["']([^"']+)["']/);
        if (!idM) continue;
        if (typeM && /^(?:separator|continuationSeparator|continuationNotice)$/i.test(typeM[1])) continue;
        const pXml = nm[2].replace(/<w:br\b[^>]*\/>/g, '<w:t>\n</w:t>').replace(/<w:tab\b[^>]*\/>/g, '<w:t>\t</w:t>');
        const tRe = /<w:t[^>]*>([\s\S]*?)<\/w:t>/g; let tm, txt = '';
        while ((tm = tRe.exec(pXml))) txt += decodeXmlEntities(tm[1]);
        txt = txt.trim();
        if (txt) map.set(idM[1], { id: tagName + '-' + idM[1], label: idM[1], text: txt, sourceFormat: 'docx' });
      }
      return map;
    };
    const docxFootnotes = arc.entries.has('word/footnotes.xml')
      ? parseDocxNotesXml(decodeTextBytes(await arc.readEntry('word/footnotes.xml')).text, 'footnote')
      : new Map();
    const docxEndnotes = arc.entries.has('word/endnotes.xml')
      ? parseDocxNotesXml(decodeTextBytes(await arc.readEntry('word/endnotes.xml')).text, 'endnote')
      : new Map();

    const docXml = decodeTextBytes(await arc.readEntry('word/document.xml')).text;
    const paras = [];
    const pRefs = [];
    const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g; let pm;
    while ((pm = pRe.exec(docXml))) {
      const refsInPara = [];
      const frRe = /<w:(footnote|endnote)Reference\b[^>]*w:id=["'](\d+)["'][^>]*\/?>/g;
      let frm;
      while ((frm = frRe.exec(pm[1]))) {
        refsInPara.push({ kind: frm[1], id: frm[2] });
      }
      const pXml = pm[1]
        .replace(/<w:footnoteReference\b[^>]*w:id=["'](\d+)["'][^>]*\/?>/g, (_, id) => `<w:t>(${id})</w:t>`)
        .replace(/<w:endnoteReference\b[^>]*w:id=["'](\d+)["'][^>]*\/?>/g, (_, id) => `<w:t>(${id})</w:t>`)
        .replace(/<w:br\b[^>]*\/>/g, '<w:t>\n</w:t>')
        .replace(/<w:tab\b[^>]*\/>/g, '<w:t>\t</w:t>');
      const tRe = /<w:t[^>]*>([\s\S]*?)<\/w:t>/g; let tm, line = '';
      while ((tm = tRe.exec(pXml))) line += decodeXmlEntities(tm[1]);
      if (line.trim()) {
        paras.push(line.trim());
        pRefs.push(refsInPara);
      }
    }
    const pages = splitLogicalPages(paras.join('\n\n'));
    let totalStructFn = 0;
    if (docxFootnotes.size || docxEndnotes.size) {
      // توزيع الحواشي على الصفحات المنطقية التي تحتوي مراجعها (أو الصفحة الأخيرة للحواشي غير المربوطة)
      const assigned = new Set();
      for (const pg of pages) {
        const pgFns = [];
        for (const [id, note] of docxFootnotes) {
          if (assigned.has('f:' + id)) continue;
          if (pg.text.includes('(' + id + ')')) {
            pgFns.push(note);
            assigned.add('f:' + id);
          }
        }
        for (const [id, note] of docxEndnotes) {
          if (assigned.has('e:' + id)) continue;
          if (pg.text.includes('(' + id + ')')) {
            pgFns.push(note);
            assigned.add('e:' + id);
          }
        }
        if (pgFns.length) {
          pg.footnotes = pgFns;
          totalStructFn += pgFns.length;
        }
      }
      const leftover = [];
      for (const [id, note] of docxFootnotes) if (!assigned.has('f:' + id)) leftover.push(note);
      for (const [id, note] of docxEndnotes) if (!assigned.has('e:' + id)) leftover.push(note);
      if (leftover.length && pages.length) {
        const last = pages[pages.length - 1];
        last.footnotes = (last.footnotes || []).concat(leftover);
        totalStructFn += leftover.length;
      }
    }
    return { ok: true, format: 'docx', title, authors, publisher: '', year, language, pages, toc: [], meta: { paragraphs: paras.length, structuralFootnotes: totalStructFn } };
  }

  async function parsePptx(bytes, name, opts) {
    const arc = await openZipHelper(bytes, name, opts);
    let title = baseTitleFromName(name);
    const authors = [];
    if (arc.entries.has('docProps/core.xml')) {
      const core = extractCoreXml(decodeTextBytes(await arc.readEntry('docProps/core.xml')).text);
      if (core.title) title = core.title;
      if (core.creator) authors.push({ name: core.creator, role_slug: 'author' });
    }
    const slides = [...arc.entries.keys()]
      .filter(k => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => Number((a.match(/(\d+)\.xml$/) || [])[1] || 0) - Number((b.match(/(\d+)\.xml$/) || [])[1] || 0));
    const pages = [], toc = [];
    for (let i = 0; i < slides.length; i++) {
      const xml = decodeTextBytes(await arc.readEntry(slides[i])).text;
      const lines = [];
      const tRe = /<a:t[^>]*>([\s\S]*?)<\/a:t>/g; let tm;
      while ((tm = tRe.exec(xml))) { const t = decodeXmlEntities(tm[1]).trim(); if (t) lines.push(t); }
      const text = lines.join('\n');
      if (text) {
        const pn = pages.length + 1;
        pages.push({
          page: pn,
          label: 'شريحة ' + (i + 1),
          text,
          slides: [{ index: i + 1, title: lines[0].slice(0, 120), items: lines.slice(1) }]
        });
        toc.push([1, lines[0].slice(0, 120), pn, 'شريحة ' + (i + 1), '']);
      }
    }
    return { ok: true, format: 'pptx', title, authors, publisher: '', year: '', language: '', pages, toc, meta: { slides: slides.length } };
  }

  async function parseXlsx(bytes, name, opts) {
    const arc = await openZipHelper(bytes, name, opts);
    const shared = [];
    if (arc.entries.has('xl/sharedStrings.xml')) {
      const ssXml = decodeTextBytes(await arc.readEntry('xl/sharedStrings.xml')).text;
      const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g; let sim;
      while ((sim = siRe.exec(ssXml))) {
        const tRe = /<t[^>]*>([\s\S]*?)<\/t>/g; let tm, s = '';
        while ((tm = tRe.exec(sim[1]))) s += decodeXmlEntities(tm[1]);
        shared.push(s);
      }
    }
    const sheetNames = [];
    if (arc.entries.has('xl/workbook.xml')) {
      const wb = decodeTextBytes(await arc.readEntry('xl/workbook.xml')).text;
      const shRe = /<sheet\b[^>]*name=["']([^"']+)["']/gi; let shm;
      while ((shm = shRe.exec(wb))) sheetNames.push(decodeXmlEntities(shm[1]));
    }
    const sheets = [...arc.entries.keys()]
      .filter(k => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort((a, b) => Number((a.match(/(\d+)\.xml$/) || [])[1] || 0) - Number((b.match(/(\d+)\.xml$/) || [])[1] || 0));
    const pages = [], toc = [];
    for (let i = 0; i < sheets.length; i++) {
      const xml = decodeTextBytes(await arc.readEntry(sheets[i])).text;
      const rawRows = [];
      const rows = [];
      const rRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g; let rm;
      while ((rm = rRe.exec(xml))) {
        const vals = [];
        const cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let cm;
        while ((cm = cRe.exec(rm[1]))) {
          const inner = cm[2] || '';
          if (!inner) continue;
          const isShared = /\bt=["']s["']/.test(cm[1]);
          const isInline = /\bt=["']inlineStr["']/.test(cm[1]);
          if (isInline) {
            const tm = inner.match(/<t[^>]*>([\s\S]*?)<\/t>/);
            if (tm) vals.push(decodeXmlEntities(tm[1]).trim());
          } else {
            const vm = inner.match(/<v[^>]*>([\s\S]*?)<\/v>/);
            if (!vm) continue;
            const v = vm[1].trim();
            vals.push(isShared ? (shared[Number(v)] || '') : v);
          }
        }
        if (vals.some(Boolean)) {
          rawRows.push(vals);
          rows.push(vals.join(' | '));
        }
      }
      if (rows.length) {
        const sn = sheetNames[i] || ('ورقة ' + (i + 1));
        const pn = pages.length + 1;
        pages.push({
          page: pn,
          label: sn,
          text: rows.join('\n'),
          tables: [{ title: sn, headers: rawRows[0], rows: rawRows.slice(1) }]
        });
        toc.push([1, sn, pn, sn, '']);
      }
    }
    return { ok: true, format: 'xlsx', title: baseTitleFromName(name), authors: [], publisher: '', year: '', language: '', pages, toc, meta: { sheets: sheets.length } };
  }

  async function parseOdtOrOds(bytes, name, fmt, opts) {
    const arc = await openZipHelper(bytes, name, opts);
    if (!arc.entries.has('content.xml')) throw new Error('الملف لا يحتوي على content.xml');
    let title = baseTitleFromName(name), language = '';
    const authors = [];
    if (arc.entries.has('meta.xml')) {
      const mx = decodeTextBytes(await arc.readEntry('meta.xml')).text;
      const pick = t => { const m = mx.match(new RegExp('<(?:dc:|meta:)?' + t + '[^>]*>([\\s\\S]*?)<\\/(?:dc:|meta:)?' + t + '>', 'i')); return m ? stripMarkupSafe(m[1], { isHtml: false }) : ''; };
      if (pick('title')) title = pick('title');
      if (pick('creator') || pick('initial-creator')) authors.push({ name: pick('creator') || pick('initial-creator'), role_slug: 'author' });
      language = pick('language');
    }
    const content = decodeTextBytes(await arc.readEntry('content.xml')).text;
    // استخراج حواشي ODT (<text:note text:note-class="footnote">) دون المساس بنص المتن
    const odtNotes = [];
    if (fmt === 'odt') {
      const noteRe = /<text:note\b([^>]*)>([\s\S]*?)<\/text:note>/gi;
      let nm;
      while ((nm = noteRe.exec(content))) {
        const idM = (nm[1] || '').match(/\btext:id=["']([^"']+)["']/i);
        const citM = nm[2].match(/<text:note-citation[^>]*>([\s\S]*?)<\/text:note-citation>/i);
        const bodyM = nm[2].match(/<text:note-body[^>]*>([\s\S]*?)<\/text:note-body>/i);
        if (!bodyM) continue;
        const nTxt = stripMarkupSafe(bodyM[1], { isHtml: false }).trim();
        const lbl = citM ? stripMarkupSafe(citM[1], { isHtml: false }).trim() : String(odtNotes.length + 1);
        if (nTxt) odtNotes.push({ id: idM ? idM[1] : ('odt-' + odtNotes.length), label: lbl, text: nTxt, sourceFormat: 'odt' });
      }
    }
    const cleanContent = fmt === 'odt'
      ? content.replace(/<text:note\b[^>]*>[\s\S]*?<text:note-citation[^>]*>([\s\S]*?)<\/text:note-citation>[\s\S]*?<\/text:note>/gi, '($1)')
      : content;
    const text = stripMarkupSafe(cleanContent, { isHtml: false });
    const pages = splitLogicalPages(text);
    if (odtNotes.length && pages.length) {
      pages[pages.length - 1].footnotes = odtNotes;
    }
    return { ok: true, format: fmt, title, authors, publisher: '', year: '', language, pages, toc: [], meta: { structuralFootnotes: odtNotes.length } };
  }

  function getFormatInfo(ext) {
    if (REG && typeof REG.getByExt === 'function') return REG.getByExt(ext);
    const e = String(ext || '').toLowerCase().replace(/^\./, '');
    return FORMAT_MATRIX.find(f => f.ext.toLowerCase().split(/\s*\/\s*/).includes(e)) || null;
  }

  /**
   * طبقة التوحيد المعمارية لجميع المحلّلات:
   * تحوّل ناتج أي محلّل (TXT/EPUB/DOCX/DOC/XLSX/XLS/PPTX/PPT/MOBI/PDF/صور)
   * إلى نموذج مستند موحّد (schemaVersion: 1) دون إسقاط النص الأصلي أو خلط الحواشي بالمتن.
   */
  function normalizeParsedDocument(raw, ext, name) {
    if (!raw || !raw.ok) return raw;
    const canonExt = (REG && typeof REG.normalizeExt === 'function')
      ? REG.normalizeExt(raw.format || ext)
      : String(raw.format || ext || '').toLowerCase().replace(/^\./, '');
    const caps = (REG && typeof REG.getCapabilities === 'function')
      ? REG.getCapabilities(canonExt)
      : {
          canRead: true, canRender: true, canIndex: true, canSearch: true,
          canCopy: true, canExport: true, canTts: true, canBookmark: true,
          needsOcr: Boolean(raw.ocrCandidate), isArchive: false, isImage: false, status: 'full'
        };
    const rawPages = Array.isArray(raw.pages) ? raw.pages : [];
    const pages = rawPages.map((p, idx) => {
      const pageNo = Number(p?.page) > 0 ? Number(p.page) : (idx + 1);
      const text = typeof p?.text === 'string' ? p.text : '';
      const hasImages = Boolean(p?.hasImages || p?.imageMeta);
      const pageClass = p?.pageClass || (p?.imageMeta ? 'image_only' : (text.trim().length > 0 ? (hasImages ? 'mixed' : 'native_text') : (hasImages ? 'image_only' : 'blank')));
      const outPage = {
        ...p,
        page: pageNo,
        label: p?.label != null && String(p.label).length ? String(p.label) : String(pageNo),
        text,
        pageClass,
        hasImages,
        ocrPending: Boolean(p?.ocrPending || (p?.imageMeta && !text.trim())),
        readingOrder: Number(p?.readingOrder) > 0 ? Number(p.readingOrder) : pageNo
      };
      if (Array.isArray(p?.footnotes) && p.footnotes.length) outPage.footnotes = p.footnotes;
      if (Array.isArray(p?.tables) && p.tables.length) outPage.tables = p.tables;
      if (Array.isArray(p?.slides) && p.slides.length) outPage.slides = p.slides;
      if (Array.isArray(p?.headings) && p.headings.length) outPage.headings = p.headings;
      if (Array.isArray(p?.blocks) && p.blocks.length) outPage.blocks = p.blocks;
      return outPage;
    });
    const hasNativeText = raw.hasNativeText !== undefined
      ? Boolean(raw.hasNativeText)
      : pages.some(p => (p.text || '').trim().length > 0);
    const ocrCandidate = raw.ocrCandidate !== undefined
      ? Boolean(raw.ocrCandidate)
      : (Boolean(caps.needsOcr) || pages.some(p => p.ocrPending));
    return {
      ...raw,
      schemaVersion: 1,
      format: raw.format || canonExt,
      title: (typeof raw.title === 'string' && raw.title.trim()) ? raw.title.trim() : baseTitleFromName(name),
      authors: Array.isArray(raw.authors) ? raw.authors : [],
      publisher: raw.publisher || '',
      year: raw.year || '',
      language: raw.language || '',
      pages,
      toc: Array.isArray(raw.toc) ? raw.toc : [],
      meta: (raw.meta && typeof raw.meta === 'object') ? raw.meta : {},
      capabilities: caps,
      hasNativeText,
      ocrCandidate
    };
  }

  async function parseDocument(bytes, name, opts) {
    let ext = (REG && typeof REG.extOf === 'function')
      ? REG.extOf(name)
      : (() => {
          const lower = String(name || '').toLowerCase();
          const dot = lower.lastIndexOf('.');
          return dot >= 0 ? lower.slice(dot + 1) : '';
        })();
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const LP = root.MaktabatunaLegacyParsers || null;

    // التحقق من الصيغة من المحتوى الفعلي (magic bytes) لمنع الامتدادات المضللة أو المموّهة
    const sniffed = (REG?.sniffFormatFromBytes?.(u8, name))
      || (root.MaktabatunaFootnoteEngine?.sniffFormatFromBytes?.(u8, name))
      || '';

    if (!ext || ext === 'bin' || ext === 'dat') {
      if (sniffed && sniffed !== 'zip_container' && sniffed !== 'ole_legacy') ext = sniffed;
    } else if (sniffed === 'pdf' && ext !== 'pdf') {
      return {
        ok: false,
        code: 'FORMAT_MISMATCH',
        ext: 'pdf',
        message: 'ملف PDF مموّه بامتداد آخر (.' + ext + ') — أعد تسميته إلى .pdf لفتحه بشكل صحيح.',
        info: getFormatInfo('pdf')
      };
    } else if (sniffed === 'ole_legacy' && (ext === 'docx' || ext === 'xlsx' || ext === 'pptx')) {
      let realOleKind = 'doc';
      if (LP?.parseCfbf) {
        try { realOleKind = LP.parseCfbf(u8).detectKind(); } catch (_) {}
      }
      return {
        ok: false,
        code: 'FORMAT_MISMATCH',
        ext: realOleKind.startsWith('ole_') ? 'doc' : realOleKind,
        message: 'ملف OLE ثنائي قديم مموّه بامتداد .' + ext + ' — الصيغة الحقيقية .' + (realOleKind.startsWith('ole_') ? 'OLE' : realOleKind.toUpperCase()) + '.',
        info: getFormatInfo(realOleKind.startsWith('ole_') ? 'doc' : realOleKind)
      };
    } else if (sniffed === 'zip_container' && (ext === 'doc' || ext === 'xls' || ext === 'ppt')) {
      return {
        ok: false,
        code: 'FORMAT_MISMATCH',
        ext: ext + 'x',
        message: 'ملف OOXML حديث (.' + ext + 'x) مموّه بامتداد قديم (.' + ext + ') — أعد تسميته لفتحه بالمحلل المناسب.',
        info: getFormatInfo(ext + 'x')
      };
    }

    if (!SUPPORTED_EXTS.has(ext)) {
      const info = getFormatInfo(ext);
      return {
        ok: false,
        code: 'FORMAT_REQUIRES_LIBRARY',
        ext,
        message: info ? info.limitations : ('الصيغة غير مدعومة حالياً: .' + (ext || 'unknown')),
        info
      };
    }

    try {
      let res = null;
      if (ext === 'txt') res = parseTxt(u8, name);
      else if (ext === 'md' || ext === 'markdown') res = parseMarkdown(u8, name);
      else if (ext === 'html' || ext === 'htm') res = parseHtml(u8, name);
      else if (ext === 'xml') res = parseXml(u8, name);
      else if (ext === 'fb2') res = parseFb2(u8, name);
      else if (ext === 'csv') res = parseCsv(u8, name);
      else if (ext === 'rtf') res = parseRtf(u8, name);
      else if (ext === 'epub') res = await parseEpub(u8, name, opts);
      else if (ext === 'docx') res = await parseDocx(u8, name, opts);
      else if (ext === 'pptx') res = await parsePptx(u8, name, opts);
      else if (ext === 'xlsx') res = await parseXlsx(u8, name, opts);
      else if (ext === 'odt' || ext === 'ods') res = await parseOdtOrOds(u8, name, ext, opts);
      else if (ext === 'doc') {
        if (!LP?.parseDoc) return { ok: false, code: 'FORMAT_REQUIRES_LIBRARY', ext, message: 'محلّل DOC غير محمّل.', info: getFormatInfo('doc') };
        if (sniffed && sniffed !== 'ole_legacy' && sniffed !== 'doc') {
          return { ok: false, code: 'FORMAT_MISMATCH', ext: sniffed, message: 'توقيع الملف لا يطابق صيغة DOC الثنائية.', info: getFormatInfo('doc') };
        }
        res = LP.parseDoc(u8, name, opts);
      } else if (ext === 'xls') {
        if (!LP?.parseXls) return { ok: false, code: 'FORMAT_REQUIRES_LIBRARY', ext, message: 'محلّل XLS غير محمّل.', info: getFormatInfo('xls') };
        if (sniffed && sniffed !== 'ole_legacy' && sniffed !== 'xls') {
          return { ok: false, code: 'FORMAT_MISMATCH', ext: sniffed, message: 'توقيع الملف لا يطابق صيغة XLS الثنائية.', info: getFormatInfo('xls') };
        }
        res = LP.parseXls(u8, name, opts);
      } else if (ext === 'ppt') {
        if (!LP?.parsePpt) return { ok: false, code: 'FORMAT_REQUIRES_LIBRARY', ext, message: 'محلّل PPT غير محمّل.', info: getFormatInfo('ppt') };
        if (sniffed && sniffed !== 'ole_legacy' && sniffed !== 'ppt') {
          return { ok: false, code: 'FORMAT_MISMATCH', ext: sniffed, message: 'توقيع الملف لا يطابق صيغة PPT الثنائية.', info: getFormatInfo('ppt') };
        }
        res = LP.parsePpt(u8, name, opts);
      } else if (ext === 'mobi' || ext === 'azw' || ext === 'azw3') {
        if (!LP?.parseMobi) return { ok: false, code: 'FORMAT_REQUIRES_LIBRARY', ext, message: 'محلّل MOBI/KF8 غير محمّل.', info: getFormatInfo(ext) };
        res = LP.parseMobi(u8, name, opts);
      } else if (ext === 'pdf') {
        if (!LP?.parsePdfNative) return { ok: false, code: 'FORMAT_REQUIRES_LIBRARY', ext, message: 'محلّل PDF المحلي غير محمّل.', info: getFormatInfo('pdf') };
        res = await LP.parsePdfNative(u8, name, opts);
      } else if (ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'webp' || ext === 'tif' || ext === 'tiff') {
        if (!LP?.parseImageDocument) return { ok: false, code: 'FORMAT_REQUIRES_LIBRARY', ext, message: 'محلّل بيانات الصور غير محمّل.', info: getFormatInfo(ext) };
        res = LP.parseImageDocument(u8, name);
      }
      if (res) return normalizeParsedDocument(res, ext, name);
    } catch (err) {
      return {
        ok: false,
        code: (err && err.code) || 'PARSE_FAILED',
        ext,
        message: (err && err.message) || String(err),
        info: getFormatInfo(ext)
      };
    }

    return { ok: false, code: 'UNSUPPORTED_FORMAT', ext, message: 'صيغة غير مدعومة' };
  }

  function classifyPageContent(info) {
    if (root.MaktabatunaOcr && typeof root.MaktabatunaOcr.classifyPageContent === 'function') {
      return root.MaktabatunaOcr.classifyPageContent(info);
    }
    if (!info || info.error) return 'error';
    const textLen = Number(info.nativeTextLength ?? info.textLength ?? 0);
    const hasImages = Boolean(info.hasImages || Number(info.imageCount || 0) > 0);
    if (textLen >= 25 && hasImages) return 'mixed';
    if (textLen >= 25) return 'native_text';
    if (hasImages) return 'image_only';
    return 'blank';
  }

  root.MaktabatunaFormats = {
    FORMAT_MATRIX,
    SUPPORTED_EXTS,
    normalizeArabic,
    decodeTextBytes,
    decodeXmlEntities,
    stripMarkupSafe,
    splitLogicalPages,
    fnv1a64Hex,
    getFormatInfo,
    classifyPageContent,
    normalizeParsedDocument,
    parseDocument,
    parseTxt,
    parseMarkdown,
    parseHtml,
    parseXml,
    parseFb2,
    parseCsv,
    parseRtf,
    parseEpub,
    parseDocx,
    parsePptx,
    parseXlsx,
    parseOdtOrOds
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
