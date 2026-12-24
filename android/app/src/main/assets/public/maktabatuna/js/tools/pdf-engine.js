/* =====================================================================
   مكتبتنا — محرّك PDF المحلي الموحّد (pdf-lib MIT + pdf.js Apache-2.0 + fflate MIT)
   - تحميل كسول (Lazy Load) من public/maktabatuna/js/vendor/ دون أي CDN أو أثر على زمن الإقلاع
   - معالجة العربية RTL بتشكيل كامل واتصال حروف حقيقي عبر Canvas2D → PNG مضمّن داخل pdf-lib
   - يدعم: دمج، تقسيم، استخراج، حذف، ترتيب، تدوير، قص، ترقيم عربي/إنجليزي، علامة مائية،
           توقيع/تعليق، تراكب خلفية/ترويسة، ضغط، تدرج رمادي، إصلاح، كُتيّب، ملصق، طمس دائم،
           بيانات وصفية، تسطيح نماذج، صور↔PDF، استخراج صور ونصوص، كتابة PDF، وتعديل ميل المسح.
   ===================================================================== */
(function (root) {
  'use strict';

  const VENDOR_BASE = './maktabatuna/js/vendor';
  let pdfLibPromise = null;
  let fflatePromise = null;
  let pdfjsPromise = null;

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[data-vendor-src="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === '1') { resolve(); return; }
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('LOAD_FAILED: ' + src)), { once: true });
        return;
      }
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.dataset.vendorSrc = src;
      s.onload = () => { s.dataset.loaded = '1'; resolve(); };
      s.onerror = () => reject(new Error('تعذر تحميل المحرك المحلي: ' + src));
      document.head.appendChild(s);
    });
  }

  async function ensurePdfLib() {
    if (root.PDFLib) return root.PDFLib;
    if (!pdfLibPromise) {
      pdfLibPromise = loadScriptOnce(`${VENDOR_BASE}/pdf-lib/pdf-lib.min.js`).then(() => {
        if (!root.PDFLib) throw new Error('لم يتم تهيئة مكتبة pdf-lib');
        return root.PDFLib;
      }).catch(err => { pdfLibPromise = null; throw err; });
    }
    return pdfLibPromise;
  }

  async function ensureFflate() {
    if (root.fflate) return root.fflate;
    if (!fflatePromise) {
      fflatePromise = loadScriptOnce(`${VENDOR_BASE}/fflate/fflate.min.js`).then(() => {
        if (!root.fflate) throw new Error('لم يتم تهيئة مكتبة fflate');
        return root.fflate;
      }).catch(err => { fflatePromise = null; throw err; });
    }
    return fflatePromise;
  }

  function resolveVendorUrl(relPath) {
    const base = (typeof document !== 'undefined' && document.baseURI) ? document.baseURI : location.href;
    return new URL(`${VENDOR_BASE}/${relPath}`, base).href;
  }

  async function ensurePdfJs() {
    if (root.pdfjsLib) return root.pdfjsLib;
    if (!pdfjsPromise) {
      const modUrl = resolveVendorUrl('pdfjs/pdf.min.mjs');
      pdfjsPromise = import(/* @vite-ignore */ modUrl).then((mod) => {
        const lib = mod.default || mod;
        // Configure local worker path relative to the HTML document
        if (lib.GlobalWorkerOptions && !lib.GlobalWorkerOptions.workerSrc) {
          lib.GlobalWorkerOptions.workerSrc = resolveVendorUrl('pdfjs/pdf.worker.min.mjs');
        }
        root.pdfjsLib = lib;
        return lib;
      }).catch(err => { pdfjsPromise = null; throw err; });
    }
    return pdfjsPromise;
  }

  function throwIfAborted(signal) {
    if (signal && signal.aborted) {
      const e = new Error('تم إلغاء العملية من قِبَل المستخدم.');
      e.code = 'ABORTED';
      throw e;
    }
  }

  function toU8(input) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    return new Uint8Array(input || 0);
  }

  function makeZipBytes(fflate, filesObj) {
    return fflate.zipSync(filesObj, { level: 6 });
  }

  function canvasToPngBytes(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(async (blob) => {
        if (!blob) { reject(new Error('تعذر تحويل اللوحة إلى PNG')); return; }
        resolve(new Uint8Array(await blob.arrayBuffer()));
      }, 'image/png');
    });
  }

  function canvasToJpegBytes(canvas, quality = 0.85) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(async (blob) => {
        if (!blob) { reject(new Error('تعذر تحويل اللوحة إلى JPEG')); return; }
        resolve(new Uint8Array(await blob.arrayBuffer()));
      }, 'image/jpeg', Math.max(0.2, Math.min(1, quality)));
    });
  }

  function canvasToFormatBytes(canvas, format, quality) {
    const mime = format === 'png' ? 'image/png' : (format === 'webp' ? 'image/webp' : 'image/jpeg');
    const q = format === 'png' ? undefined : Math.max(0.25, Math.min(0.98, Number(quality) || 0.86));
    return new Promise((resolve, reject) => {
      canvas.toBlob(async (blob) => {
        if (!blob) { reject(new Error('تعذر تصيير الصورة')); return; }
        resolve({ bytes: new Uint8Array(await blob.arrayBuffer()), mime });
      }, mime, q);
    });
  }

  /* ---------- تشكيل ورسم نص عربي RTL حقيقي إلى PNG شفاف ---------- */
  async function renderTextStampPng(text, opts) {
    const o = opts || {};
    const fontFamily = o.fontFamily || 'CairoLocal, AmiriLocal, "Segoe UI", Tahoma, sans-serif';
    const fontSizePx = Math.max(18, Math.min(180, Number(o.fontSizePx) || 44));
    const color = o.color || '#1f2937';
    const fontWeight = o.bold ? '700' : '600';
    const pad = Math.ceil(fontSizePx * 0.45);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    ctx.font = `${fontWeight} ${fontSizePx}px ${fontFamily}`;
    const lines = String(text || '').split(/\r?\n/);
    let maxW = 60;
    for (const ln of lines) {
      const w = ctx.measureText(ln).width;
      if (w > maxW) maxW = w;
    }
    const lineH = Math.ceil(fontSizePx * 1.48);
    canvas.width = Math.ceil(maxW + pad * 2);
    canvas.height = Math.ceil(lines.length * lineH + pad * 2);
    ctx.font = `${fontWeight} ${fontSizePx}px ${fontFamily}`;
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    try { ctx.direction = /[\u0600-\u06FF]/.test(text) ? 'rtl' : 'ltr'; } catch (_) {}
    if (o.bgColor) {
      ctx.fillStyle = o.bgColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = color;
    }
    lines.forEach((ln, i) => {
      ctx.fillText(ln, canvas.width / 2, pad + lineH * i + lineH / 2);
    });
    const png = await canvasToPngBytes(canvas);
    return { png, width: canvas.width, height: canvas.height };
  }

  /* ---------- تحميل أي صورة (JPG/PNG/WebP/GIF/BMP) وتحويلها لبايتات متوافقة مع pdf-lib ---------- */
  async function loadImageElement(bytes, mime) {
    const blob = new Blob([toU8(bytes)], { type: mime || 'image/png' });
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'async';
      await new Promise((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error('تعذر قراءة الصورة'));
        img.src = url;
      });
      return img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
  }

  async function embedAnyImage(pdfDoc, bytes, fileName, opts) {
    const o = opts || {};
    const u8 = toU8(bytes);
    if (!u8 || u8.length < 8) {
      throw new Error('ملف الصورة فارغ أو تالف.');
    }
    const ext = String(fileName || '').toLowerCase().split('.').pop() || '';
    const isPng = u8.length >= 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47;
    const isJpg = u8.length >= 3 && u8[0] === 0xFF && u8[1] === 0xD8 && u8[2] === 0xFF;
    if (isPng) return await pdfDoc.embedPng(u8);
    if (isJpg) return await pdfDoc.embedJpg(u8);
    // Convert WebP / GIF / BMP / etc. via Canvas2D
    const mime = ext === 'webp' ? 'image/webp' : (ext === 'gif' ? 'image/gif' : (ext === 'bmp' ? 'image/bmp' : 'image/png'));
    const img = await loadImageElement(u8, mime);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    if (!c.width || !c.height) throw new Error('أبعاد الصورة غير صالحة.');
    const ctx = c.getContext('2d');
    if (o.preserveAlpha) {
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0);
      const png = await canvasToPngBytes(c);
      return await pdfDoc.embedPng(png);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0);
    const jpg = await canvasToJpegBytes(c, 0.9);
    return await pdfDoc.embedJpg(jpg);
  }

  /* ---------- فتح PDF عبر pdf.js مع خيار قياسي آمن بدون CDN ---------- */
  async function openPdfJsDoc(bytes) {
    const pdfjs = await ensurePdfJs();
    const task = pdfjs.getDocument({
      data: toU8(bytes).slice(),
      useSystemFonts: true,
      isEvalSupported: false,
      standardFontDataUrl: `${VENDOR_BASE}/pdfjs/standard_fonts/`
    });
    return await task.promise;
  }

  /* ---------- معلومات ومصغرات PDF ---------- */
  async function inspectPdf(bytes) {
    const PDFLib = await ensurePdfLib();
    const doc = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    const pages = doc.getPages();
    return {
      pageCount: pages.length,
      title: doc.getTitle() || '',
      author: doc.getAuthor() || '',
      subject: doc.getSubject() || '',
      keywords: doc.getKeywords() || '',
      creator: doc.getCreator() || '',
      producer: doc.getProducer() || '',
      sizes: pages.slice(0, 100).map((p, i) => ({ page: i + 1, w: Math.round(p.getWidth()), h: Math.round(p.getHeight()), rot: p.getRotation().angle }))
    };
  }

  async function renderPageThumbnails(bytes, opts) {
    const o = opts || {};
    const maxPages = Math.min(Number(o.maxPages) || 60, 120);
    const targetWidth = Math.max(80, Math.min(320, Number(o.width) || 140));
    const doc = await openPdfJsDoc(bytes);
    const count = Math.min(doc.numPages, maxPages);
    const thumbs = [];
    for (let p = 1; p <= count; p++) {
      throwIfAborted(o.signal);
      const page = await doc.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = targetWidth / vp1.width;
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      thumbs.push({ page: p, dataUrl: c.toDataURL('image/jpeg', 0.7), width: Math.round(vp1.width), height: Math.round(vp1.height), totalPages: doc.numPages });
      page.cleanup();
      if (o.onProgress) o.onProgress(p, count);
    }
    try { await doc.destroy(); } catch (_) {}
    return thumbs;
  }

  /* ---------- معاينة صفحة PDF واحدة بدقة واضحة (لاستوديو التوقيع والتحقق) ---------- */
  async function renderPdfPagePreview(bytes, pageNo, opts) {
    const o = opts || {};
    const u8 = toU8(bytes);
    if (!u8 || u8.length < 5) throw new Error('ملف PDF فارغ أو غير صالح.');
    const doc = await openPdfJsDoc(u8);
    try {
      const totalPages = doc.numPages;
      const targetPage = Math.max(1, Math.min(totalPages, Math.floor(Number(pageNo) || 1)));
      const page = await doc.getPage(targetPage);
      const vp1 = page.getViewport({ scale: 1 });
      const targetWidth = Math.max(240, Math.min(1100, Number(o.width) || 680));
      const scale = targetWidth / Math.max(1, vp1.width);
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      page.cleanup();
      return {
        page: targetPage,
        totalPages,
        dataUrl: c.toDataURL('image/png'),
        canvasWidth: c.width,
        canvasHeight: c.height,
        pdfWidth: vp1.width,
        pdfHeight: vp1.height,
        rotation: ((vp1.rotation || 0) % 360 + 360) % 360
      };
    } finally {
      try { await doc.destroy(); } catch (_) {}
    }
  }

  /* ---------- تنسيق التاريخ ومطابقة إحداثيات التوقيع (يدعم CropBox والتدوير) ---------- */
  function formatSignDate(dateStr, digitsMode, prefix) {
    const raw = String(dateStr || '').trim() || new Date().toISOString().slice(0, 10);
    const converted = digitsMode === 'arabic'
      ? raw.replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[Number(d)])
      : raw.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    const pfx = String(prefix || '').trim();
    return pfx ? `${pfx} ${converted}` : converted;
  }

  function computePdfPlacementRect(box, rotationAngle, xPct, yPct, drawW, drawH, dateH) {
    const bx = Number(box?.x) || 0;
    const by = Number(box?.y) || 0;
    const bw = Math.max(1, Number(box?.width) || 595.28);
    const bh = Math.max(1, Number(box?.height) || 841.89);
    const rot = ((Math.round(Number(rotationAngle) || 0) % 360) + 360) % 360;
    const visW = (rot === 90 || rot === 270) ? bh : bw;
    const visH = (rot === 90 || rot === 270) ? bw : bh;
    const pad = 8;
    const totalH = Math.max(1, Number(drawH) || 0) + Math.max(0, Number(dateH) || 0);
    const cxPct = Math.max(0.02, Math.min(0.98, Number.isFinite(Number(xPct)) ? Number(xPct) : 0.7));
    const cyPct = Math.max(0.02, Math.min(0.98, Number.isFinite(Number(yPct)) ? Number(yPct) : 0.84));
    const effW = Math.min(Math.max(1, Number(drawW) || 1), visW - pad * 2);
    const effH = Math.min(totalH, visH - pad * 2);

    // Top-left box in visible upright viewer space (Y down)
    const vxLeft = Math.max(pad, Math.min(visW - effW - pad, visW * cxPct - effW / 2));
    const vyTop = Math.max(pad, Math.min(visH - effH - pad, visH * cyPct - effH / 2));

    const sigBoxH = Math.max(1, effH - Math.max(0, Number(dateH) || 0));
    const dBoxH = Math.max(0, Number(dateH) || 0);

    // Map viewer point (vx, vy) to unrotated pdf-lib CropBox user-space
    const mapPt = (vx, vy) => {
      if (rot === 90) return { x: bx + vy, y: by + vx };
      if (rot === 180) return { x: bx + bw - vx, y: by + vy };
      if (rot === 270) return { x: bx + bw - vy, y: by + bh - vx };
      return { x: bx + vx, y: by + bh - vy };
    };

    if (rot === 0) {
      const sigBottomLeft = mapPt(vxLeft, vyTop + sigBoxH);
      const dateBottomLeft = mapPt(vxLeft, vyTop + sigBoxH + dBoxH);
      return {
        rotation: 0,
        visible: { x: vxLeft, y: vyTop, width: effW, height: sigBoxH, dateHeight: dBoxH, visW, visH },
        sig: { x: sigBottomLeft.x, y: sigBottomLeft.y, width: effW, height: sigBoxH, rotate: 0 },
        date: dBoxH > 0 ? { x: dateBottomLeft.x, y: dateBottomLeft.y, height: dBoxH, rotate: 0, centerX: vxLeft + effW / 2 } : null
      };
    }

    // For rotated pages (90/180/270), anchor bottom-left of upright image and pass matching rotation to drawImage
    const anchor = (rot === 90)
      ? mapPt(vxLeft, vyTop + sigBoxH)
      : (rot === 180 ? mapPt(vxLeft, vyTop + sigBoxH) : mapPt(vxLeft, vyTop + sigBoxH));
    const dateAnchor = mapPt(vxLeft, vyTop + sigBoxH + dBoxH);
    const drawRot = rot; // degrees counter-clockwise in pdf-lib to visually stay upright
    return {
      rotation: rot,
      visible: { x: vxLeft, y: vyTop, width: effW, height: sigBoxH, dateHeight: dBoxH, visW, visH },
      sig: { x: anchor.x, y: anchor.y, width: effW, height: sigBoxH, rotate: drawRot },
      date: dBoxH > 0 ? { x: dateAnchor.x, y: dateAnchor.y, height: dBoxH, rotate: drawRot, centerX: vxLeft + effW / 2 } : null
    };
  }

  /* ---------- تصيير نص عربي منسّق (RTL) إلى صفحات PDF حقيقية ---------- */
  async function createRtlTextPdf(text, opts) {
    const o = opts || {};
    const PDFLib = await ensurePdfLib();
    const pdfDoc = await PDFLib.PDFDocument.create();
    const title = String(o.title || '').trim();
    const footer = String(o.footer || '').trim();
    if (title) pdfDoc.setTitle(title);
    if (o.author) pdfDoc.setAuthor(String(o.author));

    const pageWpt = o.pageSize === 'letter' ? 612 : (o.pageSize === 'a5' ? 420 : 595.28);
    const pageHpt = o.pageSize === 'letter' ? 792 : (o.pageSize === 'a5' ? 595 : 841.89);
    const scale = Math.max(1.5, Math.min(2.5, Number(o.renderScale) || 2.0));
    const W = Math.round(pageWpt * scale);
    const H = Math.round(pageHpt * scale);
    const marginX = Math.round(48 * scale);
    const marginTop = Math.round(54 * scale);
    const marginBot = Math.round(54 * scale);
    const usableW = W - marginX * 2;
    const fontFamily = o.fontFamily || 'AmiriLocal, CairoLocal, "Segoe UI", Tahoma, sans-serif';
    const basePx = Math.round((Number(o.fontSize) || 14) * scale);
    const lineH = Math.round(basePx * (Number(o.lineHeight) || 1.75));
    const dir = o.dir === 'ltr' ? 'ltr' : 'rtl';

    function wrapLines(ctx, line, maxWidth) {
      if (!line) return [''];
      const words = line.split(/\s+/);
      const out = [];
      let cur = '';
      for (const word of words) {
        const test = cur ? (cur + ' ' + word) : word;
        if (ctx.measureText(test).width <= maxWidth) {
          cur = test;
        } else {
          if (cur) out.push(cur);
          cur = word;
        }
      }
      if (cur) out.push(cur);
      return out;
    }

    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');

    const blocks = [];
    if (title) {
      blocks.push({ kind: 'title', text: title });
      blocks.push({ kind: 'spacer' });
    }
    for (const rawLine of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
      const t = rawLine.trimEnd();
      if (!t.trim()) { blocks.push({ kind: 'spacer' }); continue; }
      if (/^#{1,4}\s+/.test(t)) {
        blocks.push({ kind: 'heading', level: (t.match(/^#+/)[0].length), text: t.replace(/^#{1,4}\s+/, '').trim() });
      } else if (/^\s*[-*•]\s+/.test(t)) {
        blocks.push({ kind: 'bullet', text: '• ' + t.replace(/^\s*[-*•]\s+/, '').trim() });
      } else if (/^---+$/.test(t.trim()) || /^═+$/.test(t.trim())) {
        blocks.push({ kind: 'hr' });
      } else {
        blocks.push({ kind: 'body', text: t.trim() });
      }
    }

    // Build laid-out lines
    const layoutLines = [];
    for (const b of blocks) {
      if (b.kind === 'spacer') { layoutLines.push({ kind: 'spacer', h: Math.round(lineH * 0.55) }); continue; }
      if (b.kind === 'hr') { layoutLines.push({ kind: 'hr', h: Math.round(lineH * 0.8) }); continue; }
      const fSize = b.kind === 'title' ? Math.round(basePx * 1.55) : (b.kind === 'heading' ? Math.round(basePx * (b.level === 1 ? 1.32 : 1.15)) : basePx);
      const weight = (b.kind === 'title' || b.kind === 'heading') ? '700' : '400';
      const lh = b.kind === 'title' ? Math.round(fSize * 1.45) : (b.kind === 'heading' ? Math.round(fSize * 1.5) : lineH);
      mctx.font = `${weight} ${fSize}px ${fontFamily}`;
      for (const wl of wrapLines(mctx, b.text, usableW)) {
        layoutLines.push({ kind: b.kind, text: wl, fSize, weight, h: lh });
      }
    }

    // Paginate
    const pages = [[]];
    let y = marginTop;
    for (const ln of layoutLines) {
      if (y + ln.h > H - marginBot && pages[pages.length - 1].length > 0) {
        pages.push([]);
        y = marginTop;
      }
      pages[pages.length - 1].push({ ...ln, y });
      y += ln.h;
    }

    const total = pages.length;
    for (let pi = 0; pi < total; pi++) {
      throwIfAborted(o.signal);
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d');
      ctx.fillStyle = o.bgColor || '#ffffff';
      ctx.fillRect(0, 0, W, H);
      try { ctx.direction = dir; } catch (_) {}
      ctx.textBaseline = 'top';
      for (const ln of pages[pi]) {
        if (ln.kind === 'spacer') continue;
        if (ln.kind === 'hr') {
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = Math.max(1, Math.round(1.2 * scale));
          ctx.beginPath();
          ctx.moveTo(marginX, ln.y + ln.h / 2);
          ctx.lineTo(W - marginX, ln.y + ln.h / 2);
          ctx.stroke();
          continue;
        }
        ctx.font = `${ln.weight} ${ln.fSize}px ${fontFamily}`;
        ctx.fillStyle = ln.kind === 'title' ? (o.accentColor || '#0a686e') : (ln.kind === 'heading' ? '#1e293b' : '#111827');
        if (ln.kind === 'title') {
          ctx.textAlign = 'center';
          ctx.fillText(ln.text, W / 2, ln.y);
        } else {
          ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
          ctx.fillText(ln.text, dir === 'rtl' ? (W - marginX) : marginX, ln.y);
        }
      }
      if (footer || o.pageNumbers !== false) {
        const fSize = Math.round(10.5 * scale);
        ctx.font = `400 ${fSize}px ${fontFamily}`;
        ctx.fillStyle = '#64748b';
        ctx.textAlign = 'center';
        const pgTxt = o.pageNumbers !== false ? `${pi + 1} / ${total}` : '';
        const fTxt = [footer, pgTxt].filter(Boolean).join('  ·  ');
        ctx.fillText(fTxt, W / 2, H - Math.round(32 * scale));
      }
      const jpg = await canvasToJpegBytes(c, 0.88);
      const img = await pdfDoc.embedJpg(jpg);
      const page = pdfDoc.addPage([pageWpt, pageHpt]);
      page.drawImage(img, { x: 0, y: 0, width: pageWpt, height: pageHpt });
      if (o.onProgress) o.onProgress(pi + 1, total);
    }
    return await pdfDoc.save({ useObjectStreams: true });
  }

  /* ---------- 1. دمج الملفات (PDF + صور + مستندات نصية) ---------- */
  async function mergeToPdf(items, opts) {
    const o = opts || {};
    const PDFLib = await ensurePdfLib();
    const out = await PDFLib.PDFDocument.create();
    const conv = root.MaktabatunaDocConvert;
    for (let i = 0; i < items.length; i++) {
      throwIfAborted(o.signal);
      const it = items[i];
      const ext = String(it.name || '').toLowerCase().split('.').pop() || '';
      if (ext === 'pdf') {
        const src = await PDFLib.PDFDocument.load(toU8(it.bytes), { ignoreEncryption: false });
        const copied = await out.copyPages(src, src.getPageIndices());
        copied.forEach(p => out.addPage(p));
      } else if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext)) {
        const img = await embedAnyImage(out, it.bytes, it.name);
        const page = out.addPage([img.width, img.height]);
        page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
      } else if (conv && typeof conv.extractDocument === 'function') {
        const doc = await conv.extractDocument(it.bytes, it.name);
        const txt = doc.pages.map(p => p.text).join('\n\n');
        const subBytes = await createRtlTextPdf(txt, { title: doc.title });
        const subDoc = await PDFLib.PDFDocument.load(subBytes);
        const copied = await out.copyPages(subDoc, subDoc.getPageIndices());
        copied.forEach(p => out.addPage(p));
      }
      if (o.onProgress) o.onProgress(i + 1, items.length);
    }
    return await out.save({ useObjectStreams: true });
  }

  /* ---------- 2. تقسيم PDF ---------- */
  async function splitPdf(bytes, mode, value, baseName, opts) {
    const o = opts || {};
    const PDFLib = await ensurePdfLib();
    const src = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    const total = src.getPageCount();
    const groups = root.MaktabatunaToolPipeline.splitGroups(total, mode, value);
    if (!groups.length) throw new Error('لم يُحدَّد نطاق صفحات صالح للتقسيم.');

    if (groups.length === 1) {
      const out = await PDFLib.PDFDocument.create();
      const copied = await out.copyPages(src, groups[0].pages.map(p => p - 1));
      copied.forEach(p => out.addPage(p));
      const outBytes = await out.save({ useObjectStreams: true });
      return { single: true, bytes: outBytes, name: `${baseName}_${groups[0].label}.pdf`, mime: 'application/pdf', count: groups[0].pages.length };
    }
    const fflate = await ensureFflate();
    const zipEntries = {};
    for (let i = 0; i < groups.length; i++) {
      throwIfAborted(o.signal);
      const g = groups[i];
      const out = await PDFLib.PDFDocument.create();
      const copied = await out.copyPages(src, g.pages.map(p => p - 1));
      copied.forEach(p => out.addPage(p));
      zipEntries[`${baseName}_${g.label}.pdf`] = await out.save({ useObjectStreams: true });
      if (o.onProgress) o.onProgress(i + 1, groups.length);
    }
    return { single: false, bytes: makeZipBytes(fflate, zipEntries), name: `${baseName}_split.zip`, mime: 'application/zip', count: groups.length };
  }

  /* ---------- 3. تنظيم الصفحات (إعادة ترتيب / حذف / تدوير / تكرار) ---------- */
  async function organizePdf(bytes, pageOps, opts) {
    const o = opts || {};
    const PDFLib = await ensurePdfLib();
    const src = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    const out = await PDFLib.PDFDocument.create();
    const indices = pageOps.map(op => Math.max(0, Math.min(src.getPageCount() - 1, op.page - 1)));
    const copied = await out.copyPages(src, indices);
    copied.forEach((p, i) => {
      const extraRot = Number(pageOps[i].rotate) || 0;
      if (extraRot) {
        const cur = p.getRotation().angle;
        p.setRotation(PDFLib.degrees((cur + extraRot + 360) % 360));
      }
      out.addPage(p);
    });
    return await out.save({ useObjectStreams: true });
  }

  /* ---------- 4. تدوير الصفحات ---------- */
  async function rotatePdf(bytes, angleDeg, rangeSpec) {
    const PDFLib = await ensurePdfLib();
    const doc = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    const total = doc.getPageCount();
    const targets = new Set(root.MaktabatunaToolPipeline.parsePageRanges(rangeSpec, total));
    const delta = Number(angleDeg) || 90;
    doc.getPages().forEach((p, idx) => {
      if (targets.has(idx + 1)) {
        const cur = p.getRotation().angle;
        p.setRotation(PDFLib.degrees((cur + delta + 360) % 360));
      }
    });
    return await doc.save({ useObjectStreams: true });
  }

  /* ---------- 5. قص الهوامش (CropBox) ---------- */
  async function cropPdf(bytes, marginsPct, rangeSpec) {
    const PDFLib = await ensurePdfLib();
    const doc = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    const total = doc.getPageCount();
    const targets = new Set(root.MaktabatunaToolPipeline.parsePageRanges(rangeSpec, total));
    const top = Math.max(0, Math.min(40, Number(marginsPct.top) || 0)) / 100;
    const bot = Math.max(0, Math.min(40, Number(marginsPct.bottom) || 0)) / 100;
    const left = Math.max(0, Math.min(40, Number(marginsPct.left) || 0)) / 100;
    const right = Math.max(0, Math.min(40, Number(marginsPct.right) || 0)) / 100;
    doc.getPages().forEach((p, idx) => {
      if (!targets.has(idx + 1)) return;
      const mb = p.getMediaBox();
      const nw = mb.width * (1 - left - right);
      const nh = mb.height * (1 - top - bot);
      if (nw > 20 && nh > 20) {
        p.setCropBox(mb.x + mb.width * left, mb.y + mb.height * bot, nw, nh);
      }
    });
    return await doc.save({ useObjectStreams: true });
  }

  /* ---------- 6. ترقيم الصفحات (عربي ١،٢،٣ أو إنجليزي) ---------- */
  async function addPageNumbers(bytes, opts) {
    const o = opts || {};
    const PDFLib = await ensurePdfLib();
    const doc = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    const pages = doc.getPages();
    const total = pages.length;
    const targets = new Set(root.MaktabatunaToolPipeline.parsePageRanges(o.rangeSpec, total));
    const startNum = Math.max(1, Math.floor(Number(o.startNumber) || 1));
    const pos = o.position || 'bottom-center';
    const margin = Math.max(12, Math.min(80, Number(o.marginPt) || 26));
    const sizePt = Math.max(8, Math.min(28, Number(o.fontSizePt) || 11));
    const useArabic = o.digits === 'arabic';
    const formatTpl = String(o.format || '{n} / {total}');
    const color = o.color || '#334155';
    let counter = startNum;

    for (let i = 0; i < total; i++) {
      throwIfAborted(o.signal);
      if (!targets.has(i + 1)) continue;
      let label = formatTpl.replace('{n}', String(counter++)).replace('{total}', String(total));
      if (useArabic) label = root.MaktabatunaToolPipeline.toArabicDigits(label);
      const stamp = await renderTextStampPng(label, { fontSizePx: sizePt * 3, color, bold: true });
      const img = await doc.embedPng(stamp.png);
      const drawH = (stamp.height / 3);
      const drawW = (stamp.width / 3);
      const p = pages[i];
      const pw = p.getWidth(), ph = p.getHeight();
      const x = pos.includes('left') ? margin : (pos.includes('right') ? pw - drawW - margin : (pw - drawW) / 2);
      const y = pos.includes('top') ? ph - drawH - margin : margin;
      p.drawImage(img, { x, y, width: drawW, height: drawH, opacity: 0.92 });
      if (o.onProgress) o.onProgress(i + 1, total);
    }
    return await doc.save({ useObjectStreams: true });
  }

  /* ---------- 7. إضافة علامة مائية (نص عربي متصل أو صورة) ---------- */
  async function addWatermark(bytes, opts) {
    const o = opts || {};
    const PDFLib = await ensurePdfLib();
    const doc = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    const pages = doc.getPages();
    const targets = new Set(root.MaktabatunaToolPipeline.parsePageRanges(o.rangeSpec, pages.length));
    const opacity = Math.max(0.05, Math.min(0.95, Number(o.opacity) || 0.25));
    const angle = Number(o.angle) || 0;
    let img;
    let drawW = 0, drawH = 0;
    if (o.imageBytes) {
      img = await embedAnyImage(doc, o.imageBytes, o.imageName || 'wm.png');
      const targetScale = Math.max(0.1, Math.min(1.0, Number(o.scalePct || 35) / 100));
      drawW = pages[0].getWidth() * targetScale;
      drawH = drawW * (img.height / img.width);
    } else {
      const text = String(o.text || 'نسخة للمطالعة — مكتبتنا').trim();
      const stamp = await renderTextStampPng(text, { fontSizePx: Math.max(36, (Number(o.fontSizePt) || 34) * 2.4), color: o.color || '#0a686e', bold: true });
      img = await doc.embedPng(stamp.png);
      drawW = stamp.width / 2.4;
      drawH = stamp.height / 2.4;
    }

    pages.forEach((p, idx) => {
      if (!targets.has(idx + 1)) return;
      const pw = p.getWidth(), ph = p.getHeight();
      if (o.tile) {
        const stepX = Math.max(drawW + 80, pw / 2.2);
        const stepY = Math.max(drawH + 90, ph / 3.2);
        for (let yy = stepY * 0.35; yy < ph; yy += stepY) {
          for (let xx = stepX * 0.2; xx < pw; xx += stepX) {
            p.drawImage(img, { x: xx, y: yy, width: drawW * 0.72, height: drawH * 0.72, opacity, rotate: PDFLib.degrees(angle) });
          }
        }
      } else {
        const pos = o.position || 'center';
        const x = pos.includes('left') ? 28 : (pos.includes('right') ? pw - drawW - 28 : (pw - drawW) / 2);
        const y = pos.includes('top') ? ph - drawH - 28 : (pos.includes('bottom') ? 28 : (ph - drawH) / 2);
        p.drawImage(img, { x, y, width: drawW, height: drawH, opacity, rotate: PDFLib.degrees(angle) });
      }
    });
    return await doc.save({ useObjectStreams: true });
  }

  /* ---------- 8. توقيع PDF (رسم / صورة شفافة / نص عربي + تاريخ اختياري) ---------- */
  async function signPdf(bytes, opts) {
    const o = opts || {};
    const u8 = toU8(bytes);
    if (!u8 || u8.length < 5) throw new Error('ملف PDF فارغ أو غير صالح.');
    const PDFLib = await ensurePdfLib();
    let doc;
    try {
      doc = await PDFLib.PDFDocument.load(u8, { ignoreEncryption: false });
    } catch (err) {
      const msg = String(err?.message || err);
      if (/encrypt|password/i.test(msg)) throw new Error('هذا الملف محمي بكلمة مرور ولا يمكن توقيعه محلياً قبل فك حمايته.');
      throw new Error('تعذر قراءة ملف PDF — قد يكون الملف تالفاً أو غير مدعوم.');
    }
    const pages = doc.getPages();
    if (!pages.length) throw new Error('ملف PDF لا يحتوي على أي صفحات.');
    const pageNo = Math.max(1, Math.min(pages.length, Math.floor(Number(o.page) || pages.length)));
    const p = pages[pageNo - 1];

    let img;
    if (o.sigImageBytes && (o.sigImageBytes.byteLength || o.sigImageBytes.length)) {
      img = await embedAnyImage(doc, o.sigImageBytes, o.sigImageName || 'sig.png', { preserveAlpha: true });
    } else if (o.sigDataUrl && typeof o.sigDataUrl === 'string' && o.sigDataUrl.includes(',')) {
      const header = o.sigDataUrl.slice(0, o.sigDataUrl.indexOf(',')).toLowerCase();
      const bin = atob(o.sigDataUrl.split(',')[1]);
      const dataBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) dataBytes[i] = bin.charCodeAt(i);
      if (header.includes('image/jpeg') || header.includes('image/jpg')) {
        img = await doc.embedJpg(dataBytes);
      } else if (header.includes('image/png')) {
        img = await doc.embedPng(dataBytes);
      } else {
        img = await embedAnyImage(doc, dataBytes, 'sig.webp', { preserveAlpha: true });
      }
    } else {
      const sigTxt = String(o.text || '').trim();
      if (!sigTxt) throw new Error('أدخل نص التوقيع أو ارسم توقيعاً أو اختر صورة توقيع.');
      const stamp = await renderTextStampPng(sigTxt, { fontSizePx: 72, color: o.color || '#0f172a', bold: true });
      img = await doc.embedPng(stamp.png);
    }

    const box = (typeof p.getCropBox === 'function' ? p.getCropBox() : null) || p.getMediaBox();
    const rot = p.getRotation ? (p.getRotation().angle || 0) : 0;
    const visW = (rot === 90 || rot === 270) ? box.height : box.width;
    const widthPct = Math.max(0.08, Math.min(0.6, Number(o.widthPct || 26) / 100));
    const drawW = visW * widthPct;
    const drawH = drawW * (img.height / Math.max(1, img.width));

    let dateImg = null;
    let dateW = 0;
    let dateH = 0;
    const gapPt = 4;
    if (o.includeDate) {
      const formattedDate = formatSignDate(o.dateText, o.dateDigits || 'western', o.datePrefix || '');
      if (formattedDate.trim()) {
        const dStamp = await renderTextStampPng(formattedDate, {
          fontSizePx: Math.max(24, Math.min(54, Number(o.dateFontSizePx) || 34)),
          color: o.dateColor || '#334155',
          bold: false
        });
        dateImg = await doc.embedPng(dStamp.png);
        const maxDateW = Math.min(visW * 0.45, Math.max(drawW, 130));
        const targetDateH = Math.max(12, Math.min(26, Number(o.dateHeightPt) || Math.round(drawW * 0.14)));
        dateH = targetDateH;
        dateW = Math.min(maxDateW, dateH * (dateImg.width / Math.max(1, dateImg.height)));
        dateH = dateW * (dateImg.height / Math.max(1, dateImg.width));
      }
    }

    const xPct = Math.max(0.02, Math.min(0.98, Number.isFinite(Number(o.xPct)) ? Number(o.xPct) : 0.7));
    const yPct = Math.max(0.02, Math.min(0.98, Number.isFinite(Number(o.yPct)) ? Number(o.yPct) : 0.84));
    const placed = computePdfPlacementRect(box, rot, xPct, yPct, drawW, drawH, dateImg ? (dateH + gapPt) : 0);

    const sigDrawOpts = {
      x: placed.sig.x,
      y: placed.sig.y,
      width: placed.sig.width,
      height: placed.sig.height
    };
    if (placed.sig.rotate) sigDrawOpts.rotate = PDFLib.degrees(placed.sig.rotate);
    p.drawImage(img, sigDrawOpts);

    if (dateImg && placed.date) {
      const dateVxLeft = Math.max(8, Math.min(placed.visible.visW - dateW - 8, placed.date.centerX - dateW / 2));
      const dateVyBottom = placed.visible.y + placed.sig.height + gapPt + dateH;
      let dx, dy;
      if (rot === 90) { dx = box.x + dateVyBottom; dy = box.y + dateVxLeft; }
      else if (rot === 180) { dx = box.x + box.width - dateVxLeft; dy = box.y + dateVyBottom; }
      else if (rot === 270) { dx = box.x + box.width - dateVyBottom; dy = box.y + box.height - dateVxLeft; }
      else { dx = box.x + dateVxLeft; dy = box.y + box.height - dateVyBottom; }
      const dateDrawOpts = { x: dx, y: dy, width: dateW, height: dateH };
      if (placed.date.rotate) dateDrawOpts.rotate = PDFLib.degrees(placed.date.rotate);
      p.drawImage(dateImg, dateDrawOpts);
    }

    return await doc.save({ useObjectStreams: true });
  }

  /* ---------- 9. تراكب PDF (خلفية أو ترويسة فوق المستند) ---------- */
  async function overlayPdf(baseBytes, overlayBytes, mode) {
    const PDFLib = await ensurePdfLib();
    const baseDoc = await PDFLib.PDFDocument.load(toU8(baseBytes), { ignoreEncryption: false });
    const overDoc = await PDFLib.PDFDocument.load(toU8(overlayBytes), { ignoreEncryption: false });
    const out = await PDFLib.PDFDocument.create();
    const baseCount = baseDoc.getPageCount();
    const overCount = overDoc.getPageCount();
    const embBase = await out.embedPages(baseDoc.getPages());
    const embOver = await out.embedPages(overDoc.getPages());
    for (let i = 0; i < baseCount; i++) {
      const bp = embBase[i];
      const op = embOver[Math.min(i, overCount - 1)];
      const page = out.addPage([bp.width, bp.height]);
      if (mode === 'background') {
        page.drawPage(op, { x: 0, y: 0, width: bp.width, height: bp.height });
        page.drawPage(bp, { x: 0, y: 0, width: bp.width, height: bp.height });
      } else {
        page.drawPage(bp, { x: 0, y: 0, width: bp.width, height: bp.height });
        page.drawPage(op, { x: 0, y: 0, width: bp.width, height: bp.height, opacity: 0.9 });
      }
    }
    return await out.save({ useObjectStreams: true });
  }

  /* ---------- 10. تحويل الصور إلى PDF ---------- */
  async function imagesToPdf(items, opts) {
    const o = opts || {};
    const PDFLib = await ensurePdfLib();
    const doc = await PDFLib.PDFDocument.create();
    const margin = Math.max(0, Math.min(72, Number(o.marginPt) || 18));
    const pagePreset = o.pageSize || 'a4';
    const orient = o.orientation || 'auto';
    for (let i = 0; i < items.length; i++) {
      throwIfAborted(o.signal);
      const img = await embedAnyImage(doc, items[i].bytes, items[i].name);
      let pw, ph;
      if (pagePreset === 'fit') {
        pw = img.width + margin * 2;
        ph = img.height + margin * 2;
      } else {
        const baseW = pagePreset === 'letter' ? 612 : (pagePreset === 'a5' ? 420 : 595.28);
        const baseH = pagePreset === 'letter' ? 792 : (pagePreset === 'a5' ? 595 : 841.89);
        const land = orient === 'landscape' || (orient === 'auto' && img.width > img.height);
        pw = land ? baseH : baseW;
        ph = land ? baseW : baseH;
      }
      const maxW = Math.max(10, pw - margin * 2);
      const maxH = Math.max(10, ph - margin * 2);
      const scale = Math.min(maxW / img.width, maxH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const page = doc.addPage([pw, ph]);
      page.drawImage(img, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
      if (o.onProgress) o.onProgress(i + 1, items.length);
    }
    return await doc.save({ useObjectStreams: true });
  }

  /* ---------- 11. تحويل PDF إلى صور (JPG / PNG / WebP) ---------- */
  async function pdfToImages(bytes, opts) {
    const o = opts || {};
    const format = o.format || 'jpg';
    const scale = Math.max(0.8, Math.min(3.0, Number(o.scale) || 1.6));
    const quality = Number(o.quality) || 0.86;
    const grayscale = Boolean(o.grayscale);
    const baseName = o.baseName || 'page';
    const doc = await openPdfJsDoc(bytes);
    const targets = root.MaktabatunaToolPipeline.parsePageRanges(o.rangeSpec, doc.numPages);
    if (!targets.length) { try { await doc.destroy(); } catch (_) {} throw new Error('نطاق الصفحات فارغ.'); }

    const fflate = await ensureFflate();
    const zipEntries = {};
    const previews = [];
    for (let idx = 0; idx < targets.length; idx++) {
      throwIfAborted(o.signal);
      const pNo = targets[idx];
      const page = await doc.getPage(pNo);
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      if (grayscale) {
        const imgData = ctx.getImageData(0, 0, c.width, c.height);
        const d = imgData.data;
        for (let k = 0; k < d.length; k += 4) {
          const g = Math.round(0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]);
          d[k] = g; d[k + 1] = g; d[k + 2] = g;
        }
        ctx.putImageData(imgData, 0, 0);
      }
      const res = await canvasToFormatBytes(c, format, quality);
      const ext = format === 'png' ? 'png' : (format === 'webp' ? 'webp' : 'jpg');
      zipEntries[`${baseName}_p${String(pNo).padStart(3, '0')}.${ext}`] = res.bytes;
      if (idx < 6) previews.push({ page: pNo, dataUrl: c.toDataURL('image/jpeg', 0.55) });
      page.cleanup();
      if (o.onProgress) o.onProgress(idx + 1, targets.length);
    }
    try { await doc.destroy(); } catch (_) {}
    if (targets.length === 1) {
      const onlyKey = Object.keys(zipEntries)[0];
      return { single: true, bytes: zipEntries[onlyKey], name: onlyKey, mime: format === 'png' ? 'image/png' : (format === 'webp' ? 'image/webp' : 'image/jpeg'), previews, count: 1 };
    }
    return { single: false, bytes: makeZipBytes(fflate, zipEntries), name: `${baseName}_images.zip`, mime: 'application/zip', previews, count: targets.length };
  }

  /* ---------- 12. ضغط PDF (بنيوي / متوازن / قوي) ---------- */
  async function compressPdf(bytes, level, opts) {
    const o = opts || {};
    const srcU8 = toU8(bytes);
    const origSize = srcU8.byteLength;
    const PDFLib = await ensurePdfLib();

    if (level === 'basic') {
      // Lossless structural rebuild with object streams
      const src = await PDFLib.PDFDocument.load(srcU8, { ignoreEncryption: false });
      const rebuilt = await PDFLib.PDFDocument.create();
      const copied = await rebuilt.copyPages(src, src.getPageIndices());
      copied.forEach(p => rebuilt.addPage(p));
      const outBytes = await rebuilt.save({ useObjectStreams: true });
      return { bytes: outBytes, origSize, newSize: outBytes.byteLength, mode: 'basic' };
    }

    // Balanced / Strong: rasterize pages to JPEG at controlled DPI & quality
    const scale = level === 'strong' ? 1.05 : 1.45;
    const quality = level === 'strong' ? 0.52 : 0.72;
    const doc = await openPdfJsDoc(srcU8);
    const out = await PDFLib.PDFDocument.create();
    for (let p = 1; p <= doc.numPages; p++) {
      throwIfAborted(o.signal);
      const page = await doc.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const jpg = await canvasToJpegBytes(c, quality);
      const img = await out.embedJpg(jpg);
      const np = out.addPage([vp1.width, vp1.height]);
      np.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
      page.cleanup();
      if (o.onProgress) o.onProgress(p, doc.numPages);
    }
    try { await doc.destroy(); } catch (_) {}
    const outBytes = await out.save({ useObjectStreams: true });
    return { bytes: outBytes, origSize, newSize: outBytes.byteLength, mode: level };
  }

  /* ---------- 13. تحويل PDF إلى تدرج رمادي ---------- */
  async function grayscalePdf(bytes, opts) {
    const o = opts || {};
    const contrast = Math.max(0.7, Math.min(2.0, Number(o.contrast) || 1.1));
    const scale = Math.max(1.0, Math.min(2.2, Number(o.scale) || 1.5));
    const PDFLib = await ensurePdfLib();
    const doc = await openPdfJsDoc(bytes);
    const out = await PDFLib.PDFDocument.create();
    for (let p = 1; p <= doc.numPages; p++) {
      throwIfAborted(o.signal);
      const page = await doc.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const imgData = ctx.getImageData(0, 0, c.width, c.height);
      const d = imgData.data;
      for (let k = 0; k < d.length; k += 4) {
        let g = 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2];
        g = Math.max(0, Math.min(255, (g - 128) * contrast + 128));
        d[k] = g; d[k + 1] = g; d[k + 2] = g;
      }
      ctx.putImageData(imgData, 0, 0);
      const jpg = await canvasToJpegBytes(c, 0.8);
      const img = await out.embedJpg(jpg);
      const np = out.addPage([vp1.width, vp1.height]);
      np.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
      page.cleanup();
      if (o.onProgress) o.onProgress(p, doc.numPages);
    }
    try { await doc.destroy(); } catch (_) {}
    return await out.save({ useObjectStreams: true });
  }

  /* ---------- 14. طمس وحذف دائم للبيانات الحساسة (Irreversible Raster Redact) ---------- */
  async function redactPdfPages(bytes, redactionsByPage, opts) {
    const o = opts || {};
    const PDFLib = await ensurePdfLib();
    const doc = await openPdfJsDoc(bytes);
    const out = await PDFLib.PDFDocument.create();
    const srcCopyDoc = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    const scale = 1.8;
    for (let p = 1; p <= doc.numPages; p++) {
      throwIfAborted(o.signal);
      const rects = redactionsByPage[p] || [];
      if (!rects.length) {
        const [copied] = await out.copyPages(srcCopyDoc, [p - 1]);
        out.addPage(copied);
      } else {
        const page = await doc.getPage(p);
        const vp1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale });
        const c = document.createElement('canvas');
        c.width = Math.ceil(vp.width);
        c.height = Math.ceil(vp.height);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        // Burn permanent black boxes over rasterized pixels (underlying text layer destroyed)
        ctx.fillStyle = o.boxColor || '#000000';
        for (const r of rects) {
          ctx.fillRect(r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height);
        }
        const png = await canvasToPngBytes(c);
        const img = await out.embedPng(png);
        const np = out.addPage([vp1.width, vp1.height]);
        np.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        page.cleanup();
      }
      if (o.onProgress) o.onProgress(p, doc.numPages);
    }
    try { await doc.destroy(); } catch (_) {}
    return await out.save({ useObjectStreams: true });
  }

  /* ---------- 15. إصلاح وإعادة بناء PDF ---------- */
  async function repairPdf(bytes) {
    const PDFLib = await ensurePdfLib();
    const src = await PDFLib.PDFDocument.load(toU8(bytes), {
      ignoreEncryption: true,
      updateMetadata: false,
      throwOnInvalidObject: false
    });
    const out = await PDFLib.PDFDocument.create();
    const copied = await out.copyPages(src, src.getPageIndices());
    copied.forEach(p => out.addPage(p));
    return { bytes: await out.save({ useObjectStreams: true }), pageCount: out.getPageCount() };
  }

  /* ---------- 16. تعديل أو مسح البيانات الوصفية ---------- */
  async function updateMetadata(bytes, meta, stripAll) {
    const PDFLib = await ensurePdfLib();
    const doc = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    if (stripAll) {
      doc.setTitle('');
      doc.setAuthor('');
      doc.setSubject('');
      doc.setKeywords([]);
      doc.setCreator('');
      doc.setProducer('');
    } else {
      if (meta.title !== undefined) doc.setTitle(String(meta.title));
      if (meta.author !== undefined) doc.setAuthor(String(meta.author));
      if (meta.subject !== undefined) doc.setSubject(String(meta.subject));
      if (meta.keywords !== undefined) {
        const kw = String(meta.keywords).split(/[,،;]/).map(s => s.trim()).filter(Boolean);
        doc.setKeywords(kw);
      }
      if (meta.creator !== undefined) doc.setCreator(String(meta.creator));
      if (meta.producer !== undefined) doc.setProducer(String(meta.producer));
    }
    return await doc.save({ useObjectStreams: true });
  }

  /* ---------- 17. تسطيح النماذج (Flatten Forms) ---------- */
  async function flattenPdf(bytes) {
    const PDFLib = await ensurePdfLib();
    const doc = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    let fieldCount = 0;
    try {
      const form = doc.getForm();
      fieldCount = form.getFields().length;
      if (fieldCount > 0) form.flatten();
    } catch (_) {}
    return { bytes: await doc.save({ useObjectStreams: true }), fieldCount };
  }

  /* ---------- 18. تنسيق كُتيّب للطباعة المزدوجة (Booklet) ---------- */
  async function makeBookletPdf(bytes, rtl) {
    const PDFLib = await ensurePdfLib();
    const src = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    const sheets = root.MaktabatunaToolPipeline.computeBookletPairs(src.getPageCount(), Boolean(rtl));
    const out = await PDFLib.PDFDocument.create();
    const emb = await out.embedPages(src.getPages());
    // Landscape A4 spread (841.89 x 595.28 pt)
    const sw = 841.89, sh = 595.28, halfW = sw / 2;
    for (const s of sheets) {
      const page = out.addPage([sw, sh]);
      if (s.left && emb[s.left - 1]) {
        const p = emb[s.left - 1];
        const sc = Math.min(halfW / p.width, sh / p.height);
        page.drawPage(p, { x: (halfW - p.width * sc) / 2, y: (sh - p.height * sc) / 2, width: p.width * sc, height: p.height * sc });
      }
      if (s.right && emb[s.right - 1]) {
        const p = emb[s.right - 1];
        const sc = Math.min(halfW / p.width, sh / p.height);
        page.drawPage(p, { x: halfW + (halfW - p.width * sc) / 2, y: (sh - p.height * sc) / 2, width: p.width * sc, height: p.height * sc });
      }
    }
    return await out.save({ useObjectStreams: true });
  }

  /* ---------- 19. تقسيم صفحة كبيرة كملصق (Posterize) ---------- */
  async function posterizePdf(bytes, pageNo, cols, rows) {
    const PDFLib = await ensurePdfLib();
    const src = await PDFLib.PDFDocument.load(toU8(bytes), { ignoreEncryption: false });
    const idx = Math.max(0, Math.min(src.getPageCount() - 1, (Number(pageNo) || 1) - 1));
    const cCount = Math.max(1, Math.min(5, Math.floor(Number(cols) || 2)));
    const rCount = Math.max(1, Math.min(5, Math.floor(Number(rows) || 2)));
    const out = await PDFLib.PDFDocument.create();
    const [emb] = await out.embedPages([src.getPage(idx)]);
    const tileW = 595.28, tileH = 841.89;
    const totalW = tileW * cCount;
    const totalH = tileH * rCount;
    const sc = Math.min(totalW / emb.width, totalH / emb.height);
    const dw = emb.width * sc, dh = emb.height * sc;
    const offX = (totalW - dw) / 2, offY = (totalH - dh) / 2;
    for (let r = rCount - 1; r >= 0; r--) {
      for (let c = 0; c < cCount; c++) {
        const tp = out.addPage([tileW, tileH]);
        tp.drawPage(emb, {
          x: offX - c * tileW,
          y: offY - r * tileH,
          width: dw,
          height: dh
        });
      }
    }
    return await out.save({ useObjectStreams: true });
  }

  /* ---------- 20. استخراج النصوص عبر pdf.js ---------- */
  async function extractPdfText(bytes, opts) {
    const o = opts || {};
    const doc = await openPdfJsDoc(bytes);
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      throwIfAborted(o.signal);
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      // Preserve line breaks based on vertical Y deltas
      let lastY = null;
      const lines = [];
      let buf = '';
      for (const item of tc.items) {
        if (typeof item.str !== 'string') continue;
        const y = item.transform ? item.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          if (buf.trim()) lines.push(buf.trim());
          buf = item.str;
        } else {
          buf += (buf && !buf.endsWith(' ') && item.str && !item.str.startsWith(' ') ? ' ' : '') + item.str;
        }
        if (y !== null) lastY = y;
      }
      if (buf.trim()) lines.push(buf.trim());
      pages.push({ page: p, label: String(p), text: lines.join('\n') });
      page.cleanup();
      if (o.onProgress) o.onProgress(p, doc.numPages);
    }
    try { await doc.destroy(); } catch (_) {}
    return { numPages: pages.length, pages };
  }

  /* ---------- 21. استخراج الصور المضمّنة داخل PDF ---------- */
  async function extractEmbeddedImages(bytes, opts) {
    const o = opts || {};
    const pdfjs = await ensurePdfJs();
    const fflate = await ensureFflate();
    const doc = await openPdfJsDoc(bytes);
    const imgOps = new Set([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject].filter(Boolean));
    const found = [];
    const zipEntries = {};

    for (let p = 1; p <= doc.numPages; p++) {
      throwIfAborted(o.signal);
      const page = await doc.getPage(p);
      const opList = await page.getOperatorList();
      // Ensure resources are decoded by rendering onto tiny offscreen canvas if needed
      let hasImg = false;
      for (let i = 0; i < opList.fnArray.length; i++) {
        if (imgOps.has(opList.fnArray[i])) { hasImg = true; break; }
      }
      if (hasImg) {
        const vp = page.getViewport({ scale: 0.4 });
        const tc = document.createElement('canvas');
        tc.width = Math.max(1, Math.ceil(vp.width));
        tc.height = Math.max(1, Math.ceil(vp.height));
        await page.render({ canvasContext: tc.getContext('2d'), viewport: vp }).promise;
        const seenNames = new Set();
        for (let i = 0; i < opList.fnArray.length; i++) {
          if (!imgOps.has(opList.fnArray[i])) continue;
          const arg0 = opList.argsArray[i] && opList.argsArray[i][0];
          const obj = (typeof arg0 === 'string') ? (page.objs.has(arg0) ? page.objs.get(arg0) : null) : arg0;
          if (!obj || !obj.width || !obj.height) continue;
          const key = `${p}_${arg0 && typeof arg0 === 'string' ? arg0 : i}`;
          if (seenNames.has(key)) continue;
          seenNames.add(key);
          const c = document.createElement('canvas');
          c.width = obj.width;
          c.height = obj.height;
          const ctx = c.getContext('2d');
          if (obj.bitmap) {
            ctx.drawImage(obj.bitmap, 0, 0);
          } else if (obj.data) {
            const id = ctx.createImageData(obj.width, obj.height);
            const src = obj.data;
            const dst = id.data;
            const px = obj.width * obj.height;
            if (src.length === px * 4) dst.set(src);
            else if (src.length === px * 3) {
              for (let k = 0, s = 0; k < px * 4; k += 4, s += 3) {
                dst[k] = src[s]; dst[k + 1] = src[s + 1]; dst[k + 2] = src[s + 2]; dst[k + 3] = 255;
              }
            } else if (src.length === px) {
              for (let k = 0, s = 0; k < px * 4; k += 4, s++) {
                dst[k] = src[s]; dst[k + 1] = src[s]; dst[k + 2] = src[s]; dst[k + 3] = 255;
              }
            } else { continue; }
            ctx.putImageData(id, 0, 0);
          } else { continue; }
          const png = await canvasToPngBytes(c);
          const fname = `img_p${String(p).padStart(2, '0')}_${found.length + 1}.png`;
          zipEntries[fname] = png;
          if (found.length < 18) found.push({ name: fname, page: p, width: obj.width, height: obj.height, dataUrl: c.toDataURL('image/jpeg', 0.6) });
        }
      }
      page.cleanup();
      if (o.onProgress) o.onProgress(p, doc.numPages);
    }
    try { await doc.destroy(); } catch (_) {}
    return {
      count: Object.keys(zipEntries).length,
      previews: found,
      zipBytes: Object.keys(zipEntries).length ? makeZipBytes(fflate, zipEntries) : null
    };
  }

  /* ---------- 22. تعديل ميل المسح الضوئي (Deskew Projection Profile) ---------- */
  function estimateSkewAngle(canvas) {
    const maxW = 360;
    const sc = Math.min(1, maxW / canvas.width);
    const w = Math.max(40, Math.round(canvas.width * sc));
    const h = Math.max(40, Math.round(canvas.height * sc));
    const tmp = document.createElement('canvas');
    tmp.width = w; tmp.height = h;
    const tctx = tmp.getContext('2d');
    tctx.drawImage(canvas, 0, 0, w, h);
    const d = tctx.getImageData(0, 0, w, h).data;
    const bin = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const lum = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      bin[i] = lum < 175 ? 1 : 0;
    }
    let bestAngle = 0, bestVar = -1;
    for (let deg = -10; deg <= 10; deg += 0.5) {
      const rad = deg * Math.PI / 180;
      const sin = Math.sin(rad), cos = Math.cos(rad);
      const rows = new Float32Array(h);
      const cx = w / 2, cy = h / 2;
      for (let y = 0; y < h; y += 2) {
        for (let x = 0; x < w; x += 2) {
          if (!bin[y * w + x]) continue;
          const ry = Math.round(-(x - cx) * sin + (y - cy) * cos + cy);
          if (ry >= 0 && ry < h) rows[ry]++;
        }
      }
      let sum = 0, sumSq = 0;
      for (let y = 0; y < h; y++) { sum += rows[y]; sumSq += rows[y] * rows[y]; }
      const mean = sum / h;
      const variance = sumSq / h - mean * mean;
      if (variance > bestVar) { bestVar = variance; bestAngle = deg; }
    }
    return bestAngle;
  }

  async function deskewImage(bytes, fileName, opts) {
    const o = opts || {};
    const img = await loadImageElement(bytes, 'image/png');
    const srcC = document.createElement('canvas');
    srcC.width = img.naturalWidth || img.width;
    srcC.height = img.naturalHeight || img.height;
    srcC.getContext('2d').drawImage(img, 0, 0);
    const angle = o.autoAngle !== false ? estimateSkewAngle(srcC) : (Number(o.angle) || 0);
    const rad = angle * Math.PI / 180;
    const outC = document.createElement('canvas');
    outC.width = srcC.width;
    outC.height = srcC.height;
    const ctx = outC.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outC.width, outC.height);
    ctx.translate(outC.width / 2, outC.height / 2);
    ctx.rotate(rad);
    ctx.drawImage(srcC, -srcC.width / 2, -srcC.height / 2);
    if (o.enhanceContrast) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const id = ctx.getImageData(0, 0, outC.width, outC.height);
      const d = id.data;
      for (let k = 0; k < d.length; k += 4) {
        const g = Math.max(0, Math.min(255, ((0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]) - 128) * 1.35 + 138));
        d[k] = g; d[k + 1] = g; d[k + 2] = g;
      }
      ctx.putImageData(id, 0, 0);
    }
    const png = await canvasToPngBytes(outC);
    return { png, angle, previewUrl: outC.toDataURL('image/jpeg', 0.7), width: outC.width, height: outC.height };
  }

  /* ---------- 23. تجميع الصور في لوحة (Photo Collage) ---------- */
  async function createPhotoCollage(items, opts) {
    const o = opts || {};
    const cols = Math.max(1, Math.min(4, Math.floor(Number(o.cols) || 2)));
    const rows = Math.max(1, Math.ceil(items.length / cols));
    const gap = Math.max(0, Math.min(60, Number(o.gap) || 18));
    const title = String(o.title || '').trim();
    const cellW = 600, cellH = 450;
    const headerH = title ? 90 : 0;
    const W = cols * cellW + (cols + 1) * gap;
    const H = rows * cellH + (rows + 1) * gap + headerH;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = o.bgColor || '#f8f5ee';
    ctx.fillRect(0, 0, W, H);
    if (title) {
      ctx.fillStyle = '#0a686e';
      ctx.font = '700 38px CairoLocal, AmiriLocal, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, W / 2, headerH / 2 + gap / 2);
    }
    for (let i = 0; i < items.length; i++) {
      const r = Math.floor(i / cols);
      const col = i % cols;
      const x = gap + col * (cellW + gap);
      const y = headerH + gap + r * (cellH + gap);
      const img = await loadImageElement(items[i].bytes, 'image/png');
      const sc = Math.min(cellW / img.width, cellH / img.height);
      const dw = img.width * sc, dh = img.height * sc;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, cellW, cellH);
      ctx.drawImage(img, x + (cellW - dw) / 2, y + (cellH - dh) / 2, dw, dh);
    }
    const png = await canvasToPngBytes(c);
    if (o.asPdf) {
      const PDFLib = await ensurePdfLib();
      const doc = await PDFLib.PDFDocument.create();
      const emb = await doc.embedPng(png);
      const page = doc.addPage([W * 0.5, H * 0.5]);
      page.drawImage(emb, { x: 0, y: 0, width: W * 0.5, height: H * 0.5 });
      return { bytes: await doc.save({ useObjectStreams: true }), mime: 'application/pdf', ext: 'pdf', previewUrl: c.toDataURL('image/jpeg', 0.72) };
    }
    return { bytes: png, mime: 'image/png', ext: 'png', previewUrl: c.toDataURL('image/jpeg', 0.72) };
  }

  const api = {
    ensurePdfLib,
    ensureFflate,
    ensurePdfJs,
    inspectPdf,
    renderPageThumbnails,
    renderPdfPagePreview,
    formatSignDate,
    computePdfPlacementRect,
    createRtlTextPdf,
    mergeToPdf,
    splitPdf,
    organizePdf,
    rotatePdf,
    cropPdf,
    addPageNumbers,
    addWatermark,
    signPdf,
    overlayPdf,
    imagesToPdf,
    pdfToImages,
    compressPdf,
    grayscalePdf,
    redactPdfPages,
    repairPdf,
    updateMetadata,
    flattenPdf,
    makeBookletPdf,
    posterizePdf,
    extractPdfText,
    extractEmbeddedImages,
    deskewImage,
    estimateSkewAngle,
    createPhotoCollage,
    renderTextStampPng
  };

  root.MaktabatunaPdfEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
