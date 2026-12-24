/* =====================================================================
   مكتبتنا — محرّك تحويل الصيغ والأرشيفات والاستخراج الموحّد
   يعيد استخدام محركات مكتبتنا الحالية دون ازدواجية:
     - MaktabatunaFormatRegistry (سجل الصيغ وكشف البايتات السحرية)
     - MaktabatunaFormats (TXT/MD/HTML/XML/FB2/EPUB/DOCX/RTF/ODT/PPTX/XLSX/ODS/CSV)
     - MaktabatunaLegacyParsers (DOC/XLS/PPT/MOBI/AZW/AZW3/PDF native fallback)
     - MaktabatunaArchive (ZIP/ZIP64/TAR/GZ/BZ2/XZ/7Z/RAR الآمنة)
     - MaktabatunaPdfEngine (pdf.js لاستخراج PDF الدقيق + fflate لإنشاء ZIP)
     - MaktabatunaFootnoteEngine (فصل المتن عن الحواشي)
     - MaktabatunaTTSCatt (التشكيل الاختياري فقط — لا يُعدّل النص الخام تلقائياً)
   ===================================================================== */
(function (root) {
  'use strict';

  function escHtml(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function toU8(bytes) {
    if (bytes instanceof Uint8Array) return bytes;
    if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
    return new Uint8Array(bytes || 0);
  }

  /* ---------- استخراج موحّد لأي مستند مدعوم ---------- */
  async function extractDocument(bytes, fileName, opts) {
    const o = opts || {};
    const u8 = toU8(bytes);
    const reg = root.MaktabatunaFormatRegistry;
    const ext = reg ? reg.normalizeExt(fileName) : String(fileName || '').toLowerCase().split('.').pop() || '';
    const pipe = root.MaktabatunaToolPipeline;

    if (pipe) {
      const check = pipe.verifyMagicBytes(u8, fileName);
      if (!check.ok && check.reason === 'EXECUTABLE_BLOCKED') {
        throw new Error('تم رفض الملف لأسباب أمنية (ملف تنفيذي مقنّع بامتداد مستند).');
      }
      if (!check.ok && check.reason === 'EMPTY_FILE') {
        throw new Error('الملف فارغ.');
      }
    }

    // PDF: prefer pdf.js for full Unicode/layout fidelity, fallback to native parser
    if (ext === 'pdf') {
      if (root.MaktabatunaPdfEngine && typeof root.MaktabatunaPdfEngine.extractPdfText === 'function') {
        try {
          const res = await root.MaktabatunaPdfEngine.extractPdfText(u8, o);
          if (res && Array.isArray(res.pages) && res.pages.some(p => p.text && p.text.trim())) {
            return {
              ok: true, format: 'pdf',
              title: pipe ? pipe.stripExt(fileName) : fileName,
              authors: [], publisher: '', year: '', language: '',
              pages: res.pages, toc: [], meta: { engine: 'pdf.js', pageCount: res.numPages }
            };
          }
        } catch (err) {
          if (err && err.code === 'ABORTED') throw err;
        }
      }
      if (root.MaktabatunaLegacyParsers?.parsePdfNative) {
        const res = await root.MaktabatunaLegacyParsers.parsePdfNative(u8, fileName);
        if (res && res.ok) return res;
      }
      throw new Error('تعذر استخراج نص من هذا PDF (قد يكون مصوّراً بالكامل ويحتاج OCR محلياً على Android أو مشفّراً).');
    }

    const F = root.MaktabatunaFormats;
    const L = root.MaktabatunaLegacyParsers;
    const arc = root.MaktabatunaArchive;
    const blob = new Blob([u8]);

    if (ext === 'txt' && F?.parseTxt) return F.parseTxt(u8, fileName);
    if (ext === 'md' && F?.parseMarkdown) return F.parseMarkdown(u8, fileName);
    if (ext === 'html' && F?.parseHtml) return F.parseHtml(u8, fileName);
    if (ext === 'xml' && F?.parseXml) return F.parseXml(u8, fileName);
    if (ext === 'fb2' && F?.parseFb2) return F.parseFb2(u8, fileName);
    if (ext === 'rtf' && F?.parseRtf) return F.parseRtf(u8, fileName);
    if (ext === 'csv' && F?.parseCsv) return F.parseCsv(u8, fileName);
    if (ext === 'doc' && L?.parseDoc) return await L.parseDoc(u8, fileName);
    if (ext === 'xls' && L?.parseXls) return await L.parseXls(u8, fileName);
    if (ext === 'ppt' && L?.parsePpt) return await L.parsePpt(u8, fileName);
    if ((ext === 'mobi' || ext === 'azw' || ext === 'azw3') && L?.parseMobi) return await L.parseMobi(u8, fileName);

    // ZIP-based Office/Ebook containers via safe archive engine
    if (arc && ['epub', 'docx', 'odt', 'xlsx', 'ods', 'pptx'].includes(ext)) {
      const opened = await arc.openArchive(blob, fileName);
      if (ext === 'epub' && F?.parseEpub) return await F.parseEpub(opened, fileName);
      if (ext === 'docx' && F?.parseDocx) return await F.parseDocx(opened, fileName);
      if (ext === 'odt' && F?.parseOdt) return await F.parseOdt(opened, fileName);
      if (ext === 'xlsx' && F?.parseXlsx) return await F.parseXlsx(opened, fileName);
      if (ext === 'ods' && F?.parseOds) return await F.parseOds(opened, fileName);
      if (ext === 'pptx' && F?.parsePptx) return await F.parsePptx(opened, fileName);
    }

    throw new Error(`الصيغة (.${ext || '?'}) غير مدعومة للاستخراج النصي المباشر.`);
  }

  /* ---------- استخراج كتاب مفتوح أو مختار من المكتبة الحالية ---------- */
  async function extractFromLibraryBook(bookKey) {
    const st = root.S;
    if (!st || !st.books || !st.books.has(bookKey)) {
      throw new Error('لم يُعثر على الكتاب في فهرس المكتبة.');
    }
    const meta = st.books.get(bookKey);
    if (typeof root.getBookPages !== 'function') {
      throw new Error('قارئ صفحات المكتبة غير متاح حالياً.');
    }
    const pages = await root.getBookPages(bookKey);
    if (!Array.isArray(pages) || !pages.length) {
      throw new Error('لا توجد صفحات متاحة لهذا الكتاب (تأكد من ربط جزء المكتبة).');
    }
    const title = (typeof root.bookTitle === 'function' ? root.bookTitle(meta) : meta.title) || bookKey;
    const author = typeof root.authorLine === 'function' ? root.authorLine(meta) : '';
    return {
      ok: true,
      format: 'library',
      title,
      authors: author ? [{ name: author }] : [],
      publisher: meta.publisher || '',
      year: meta.year || '',
      pages: pages.map((p, idx) => ({
        page: Number(p.page) || idx + 1,
        label: String(p.label || p.page || idx + 1),
        text: String(p.text || '')
      })),
      toc: [],
      meta: { bookKey, sourceKind: meta.sourceKind || 'core' }
    };
  }

  /* ---------- تصدير منسّق إلى MD / HTML / TXT / JSON / DOC / RTF / CSV ---------- */
  function convertExtracted(doc, targetFormat) {
    const fmt = String(targetFormat || 'md').toLowerCase();
    const title = doc.title || 'مستند';
    const authorsStr = Array.isArray(doc.authors)
      ? doc.authors.map(a => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean).join('، ')
      : '';
    const pages = Array.isArray(doc.pages) ? doc.pages : [];

    if (fmt === 'json') {
      return {
        text: JSON.stringify({ title, authors: authorsStr, publisher: doc.publisher || '', year: doc.year || '', format: doc.format, pageCount: pages.length, pages }, null, 2),
        ext: 'json', mime: 'application/json'
      };
    }

    if (fmt === 'txt') {
      const head = [title, authorsStr ? `المؤلف: ${authorsStr}` : '', doc.year ? `السنة: ${doc.year}` : ''].filter(Boolean).join('\n');
      const body = pages.map(p => `--- صفحة ${p.label || p.page} ---\n${p.text || ''}`).join('\n\n');
      return { text: (head ? head + '\n\n' : '') + body, ext: 'txt', mime: 'text/plain' };
    }

    if (fmt === 'md') {
      const fm = ['---', `title: "${title.replace(/"/g, '\\"')}"`];
      if (authorsStr) fm.push(`author: "${authorsStr.replace(/"/g, '\\"')}"`);
      if (doc.publisher) fm.push(`publisher: "${String(doc.publisher).replace(/"/g, '\\"')}"`);
      if (doc.year) fm.push(`year: "${doc.year}"`);
      fm.push(`source_format: "${doc.format || 'unknown'}"`, `pages: ${pages.length}`, '---', '');
      const body = pages.map(p => `## صفحة ${p.label || p.page}\n\n${p.text || ''}`).join('\n\n---\n\n');
      return { text: fm.join('\n') + `\n# ${title}\n\n` + body, ext: 'md', mime: 'text/markdown' };
    }

    if (fmt === 'html' || fmt === 'doc') {
      const bodyHtml = pages.map(p => {
        const paras = String(p.text || '').split(/\n{2,}/).map(para => `<p>${escHtml(para).replace(/\n/g, '<br>')}</p>`).join('\n');
        return `<section class="page"><h2>صفحة ${escHtml(p.label || p.page)}</h2>${paras}</section>`;
      }).join('\n<hr>\n');
      const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escHtml(title)}</title>
<style>body{font-family:Amiri,Cairo,Tahoma,sans-serif;max-width:860px;margin:24px auto;padding:0 18px;line-height:1.9;color:#1e293b}h1{color:#0a686e}h2{font-size:1.1em;color:#475569;margin-top:24px}hr{border:0;border-top:1px solid #e2e8f0;margin:20px 0}.meta{color:#64748b;margin-bottom:18px}</style>
</head><body><h1>${escHtml(title)}</h1>${authorsStr ? `<p class="meta">المؤلف: ${escHtml(authorsStr)}</p>` : ''}${bodyHtml}</body></html>`;
      if (fmt === 'doc') {
        const wordDoc = (typeof root.buildWordDocHtml === 'function') ? root.buildWordDocHtml(title, bodyHtml) : html;
        return { text: wordDoc, ext: 'doc', mime: 'application/msword' };
      }
      return { text: html, ext: 'html', mime: 'text/html' };
    }

    if (fmt === 'rtf') {
      const encRtf = (s) => {
        let out = '';
        for (let i = 0; i < s.length; i++) {
          const ch = s.charCodeAt(i);
          if (ch === 92 || ch === 123 || ch === 125) out += '\\' + s[i];
          else if (ch === 10) out += '\\par\n';
          else if (ch < 128) out += s[i];
          else out += `\\u${ch > 32767 ? ch - 65536 : ch}?`;
        }
        return out;
      };
      const rtfBody = pages.map(p => `\\b صفحة ${encRtf(String(p.label || p.page))}\\b0\\par\n${encRtf(String(p.text || ''))}`).join('\\par\\par\n');
      return {
        text: `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\rtlpar\\qr\\fs26 ${encRtf(title)}\\par\\fs22 ${rtfBody}}`,
        ext: 'rtf', mime: 'application/rtf'
      };
    }

    if (fmt === 'csv') {
      const rows = [['page', 'label', 'text']];
      for (const p of pages) {
        const safe = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        rows.push([safe(p.page), safe(p.label || p.page), safe(p.text || '')]);
      }
      return { text: '\uFEFF' + rows.map(r => r.join(',')).join('\n'), ext: 'csv', mime: 'text/csv' };
    }

    throw new Error('صيغة التصدير غير مدعومة: ' + fmt);
  }

  /* ---------- إنشاء حزمة ZIP آمنة عبر fflate ---------- */
  async function createZipBundle(files) {
    const fflate = await root.MaktabatunaPdfEngine.ensureFflate();
    const pipe = root.MaktabatunaToolPipeline;
    const entries = {};
    const usedNames = new Set();
    for (const f of files) {
      let name = pipe ? pipe.sanitizeFileName(f.name) : String(f.name || 'file');
      let counter = 1;
      while (usedNames.has(name)) {
        const dot = name.lastIndexOf('.');
        name = dot > 0 ? `${name.slice(0, dot)}_${counter++}${name.slice(dot)}` : `${name}_${counter++}`;
      }
      usedNames.add(name);
      entries[name] = f.bytes ? toU8(f.bytes) : fflate.strToU8(String(f.text || ''));
    }
    return fflate.zipSync(entries, { level: 6 });
  }

  /* ---------- تشكيل عربي اختياري عبر CATT الموجود مسبقاً (لا يمس النص الخام) ---------- */
  async function optionalDiacritizeArabic(text) {
    const catt = root.MaktabatunaTTSCatt;
    if (!catt || typeof catt.diacritizePhrases !== 'function') {
      return { ok: false, error: 'محرك التشكيل CATT غير محمّل في هذه الجلسة.' };
    }
    let ort = root.ort || null;
    if (!ort && typeof root.MaktabatunaTTSEngine?.ensureOrt === 'function') {
      try { ort = await root.MaktabatunaTTSEngine.ensureOrt(); } catch (_) {}
    }
    if (!ort) {
      return { ok: false, error: 'بيئة ONNX Runtime غير متاحة حالياً في هذا المتصفح.' };
    }
    try {
      const res = await catt.diacritizePhrases(ort, [String(text || '').slice(0, 1200)]);
      const out = Array.isArray(res) && res[0] ? String(res[0]) : '';
      return out ? { ok: true, text: out } : { ok: false, error: 'لم ينتج محرك CATT نصاً مشكولاً.' };
    } catch (e) {
      return { ok: false, error: 'تعذر التشكيل (تحقق من سلامة ملفات نموذج CATT): ' + (e?.message || e) };
    }
  }

  const api = {
    extractDocument,
    extractFromLibraryBook,
    convertExtracted,
    createZipBundle,
    optionalDiacritizeArabic
  };

  root.MaktabatunaDocConvert = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
