/* =====================================================================
   مكتبتنا — محرك نموذج فهم الصفحة العربية الموحّد (Document Intelligence v3)
   وحدة نقية 100% (بلا DOM / قابلة للاختبار الأحادي في Node.js وتعمل دون إنترنت).

   المبادئ المعمارية:
   1. فصل صارم بين الطبقات الست:
      - الصورة الأصلية (pageImageRef)
      - المناطق الهندسية والبصرية (regions, rules, figures)
      - النص الخام غير القابل للمحو (rawText)
      - البنية المنطقية (elements, relations, readingOrder, tables, figures)
      - المخرجات المنسّقة (formattedText, markdown, html, json, ttsBodyText)
      - التعديلات اليدوية (userEditedText)
   2. ترتيب قراءة XY-Cut++ (arXiv:2504.10258) المعدّل للعربية RTL:
      - استبعاد الرؤوس/التذييلات/أرقام الصفحات والإطارات أولاً
      - تقنيع العناصر العابرة للأعمدة (Pre-Masking) لحل مشكلة «شكل L»
      - تقطيع XY/YX تكيّفي بالاتجاه يمين → يسار ثم إعادة إدراج العناصر منطقياً
   3. لا يُسَرَّب نص الصور أو المخططات أو الجداول أو أرقام الصفحات إلى المتن أو TTS.
   4. لا ينشئ محرك حواشٍ موازياً: يُصدر إشارات هندسية ويُسلِّم الربط اللغوي
      حصرياً إلى MaktabatunaFootnoteEngine (عند توفره).
   ===================================================================== */
(function (root) {
  'use strict';

  const SCHEMA_VERSION = 3;

  const ELEMENT_TYPES = Object.freeze({
    PAGE: 'page',
    MAIN_TEXT: 'main_text',
    PARAGRAPH: 'paragraph',
    HEADING: 'heading',
    FOOTNOTE: 'footnote',
    MARGINAL_NOTE: 'marginal_note',
    IMAGE: 'image',
    FIGURE: 'figure',
    TABLE: 'table',
    TABLE_CELL: 'table_cell',
    DIAGRAM: 'diagram',
    CAPTION: 'caption',
    HEADER: 'header',
    FOOTER: 'footer',
    PAGE_NUMBER: 'page_number',
    QUOTE: 'quote',
    POETRY: 'poetry',
    EQUATION: 'equation',
    UNKNOWN_REGION: 'unknown_region'
  });

  const ELEMENT_LABELS_AR = Object.freeze({
    page: 'صفحة',
    main_text: 'متن',
    paragraph: 'فقرة',
    heading: 'عنوان',
    footnote: 'حاشية',
    marginal_note: 'هامش جانبي',
    image: 'صورة',
    figure: 'شكل توضيحي',
    table: 'جدول',
    table_cell: 'خلية جدول',
    diagram: 'مخطط',
    caption: 'تعليق توضيحي',
    header: 'رأس صفحة',
    footer: 'تذييل صفحة',
    page_number: 'رقم صفحة',
    quote: 'اقتباس / آية / حديث',
    poetry: 'شعر',
    equation: 'معادلة',
    unknown_region: 'منطقة غير مصنفة'
  });

  const FIGURE_SUBTYPE_LABELS_AR = Object.freeze({
    photo: 'صورة فوتوغرافية',
    illustration: 'رسم توضيحي',
    map: 'خريطة',
    geometric_shape: 'شكل هندسي',
    scientific_diagram: 'رسم علمي',
    chart: 'رسم بياني',
    screenshot: 'لقطة شاشة',
    text_image: 'صورة تحتوي نصاً',
    ornament: 'زخرفة/إطار',
    unknown: 'عنصر بصري'
  });

  const RELATION_TYPES = Object.freeze({
    FOOTNOTE_OF: 'footnote_of',
    CAPTION_OF: 'caption_of',
    MARGIN_OF: 'margin_of',
    INSIDE_FIGURE: 'inside_figure',
    IN_TABLE: 'in_table',
    FOLLOWS: 'follows',
    CHILD_OF: 'child_of',
    CONTINUES_FROM_PREV: 'continues_from_prev'
  });

  /* ---------- أدوات هندسية ونصية مساعدة ---------- */

  const PAGE_NUM_RE = /^[\s\-–—()\[\]﴿﴾•·]*([0-9٠-٩۰-۹]{1,4})[\s\-–—()\[\]﴿﴾•·]*$/;
  const CAPTION_RE = /^\s*(?:شكل|صورة|رسم|مخطط|خريطة|لوحة|جدول|نموذج|Figure|Fig\.?|Table|Chart|Diagram)\s*[:：\-–—(]?\s*[0-9٠-٩۰-۹A-Za-zأ-ي]?/i;
  const EQUATION_RE = /(?:[=≠≤≥±∑∏∫√∞∈∉⊂⊃→↔⇒⇔×÷]|\\[a-zA-Z]+|\b[a-zA-Z]\s*[\^_]\s*[0-9a-zA-Z])/;
  const QURAN_OR_HADITH_RE = /﴿[^﴾]{2,}﴾|قال\s+تعالى|قوله\s+تعالى|قال\s+النبي|قال\s+رسول\s+الله|ﷺ|عليه\s+السلام|رضي\s+الله\s+عن/;
  const HEADING_PREFIX_RE = /^\s*(?:الباب|الفصل|المبحث|المطلب|المسألة|التمهيد|المقدمة|الخاتمة|تقديم|فهرس|ملحق|تتمة|أولاً|ثانياً|ثالثاً)\b/;
  const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

  function boxOf(b) {
    const x0 = Number(b.x0 ?? b.box?.x0 ?? 0);
    const y0 = Number(b.y0 ?? b.box?.y0 ?? 0);
    const x1 = Number(b.x1 ?? b.box?.x1 ?? 0);
    const y1 = Number(b.y1 ?? b.box?.y1 ?? 0);
    return { x0, y0, x1, y1 };
  }

  function bw(b) { return Math.max(0, b.x1 - b.x0); }
  function bh(b) { return Math.max(0, b.y1 - b.y0); }
  function bcx(b) { return (b.x0 + b.x1) * 0.5; }
  function bcy(b) { return (b.y0 + b.y1) * 0.5; }
  function barea(b) { return bw(b) * bh(b); }

  function median(vals) {
    if (!vals.length) return 0;
    const s = vals.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) * 0.5;
  }

  function iou(a, b) {
    const ix0 = Math.max(a.x0, b.x0);
    const iy0 = Math.max(a.y0, b.y0);
    const ix1 = Math.min(a.x1, b.x1);
    const iy1 = Math.min(a.y1, b.y1);
    if (ix1 <= ix0 || iy1 <= iy0) return 0;
    const inter = (ix1 - ix0) * (iy1 - iy0);
    const union = barea(a) + barea(b) - inter;
    return union > 0 ? inter / union : 0;
  }

  function containmentRatio(inner, outer) {
    const a = barea(inner);
    if (a <= 0) return 0;
    const ix0 = Math.max(inner.x0, outer.x0);
    const iy0 = Math.max(inner.y0, outer.y0);
    const ix1 = Math.min(inner.x1, outer.x1);
    const iy1 = Math.min(inner.y1, outer.y1);
    if (ix1 <= ix0 || iy1 <= iy0) return 0;
    return ((ix1 - ix0) * (iy1 - iy0)) / a;
  }

  function unionBox(boxes) {
    if (!boxes.length) return { x0: 0, y0: 0, x1: 0, y1: 0 };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const raw of boxes) {
      const b = boxOf(raw);
      if (b.x0 < x0) x0 = b.x0;
      if (b.y0 < y0) y0 = b.y0;
      if (b.x1 > x1) x1 = b.x1;
      if (b.y1 > y1) y1 = b.y1;
    }
    return { x0, y0, x1, y1 };
  }

  function escHtml(s) {
    return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function stripZeroWidth(s) {
    return String(s ?? '').replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
  }

  function normalizeForMatch(s) {
    return stripZeroWidth(s)
      .replace(/[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/[ىی]/g, 'ي')
      .replace(/ک/g, 'ك')
      .replace(/ة/g, 'ه')
      .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0))
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function normalizeForTokenMatch(s) {
    return normalizeForMatch(s)
      .replace(/[«»“”"„‟()\[\]{}﴿﴾،؛:.!؟?,;'`~@#$%^&*+=<>|\\/–—\-•·…_]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* ---------- 1) كشف الرؤوس والتذييلات وأرقام الصفحات ---------- */

  function classifyMarginChrome(line, medH, pageW, pageH) {
    const b = boxOf(line);
    const txt = String(line.text || '').trim();
    const ny0 = b.y0 / Math.max(1, pageH);
    const ny1 = b.y1 / Math.max(1, pageH);
    const ncx = bcx(b) / Math.max(1, pageW);
    const lh = bh(b);

    if (!txt) return null;
    // رقم الصفحة في الشريط العلوي أو السفلي
    if ((ny1 <= 0.095 || ny0 >= 0.905) && PAGE_NUM_RE.test(txt) && bw(b) / Math.max(1, pageW) <= 0.25) {
      return ELEMENT_TYPES.PAGE_NUMBER;
    }
    // رأس صفحة جارية (سطر قصير نسبياً أعلى الصفحة)
    if (ny1 <= 0.08 && lh <= medH * 1.15 && txt.length <= 90 && !CAPTION_RE.test(txt)) {
      if (ncx > 0.1 && ncx < 0.9) return ELEMENT_TYPES.HEADER;
    }
    // تذييل صفحة
    if (ny0 >= 0.935 && lh <= medH * 1.05 && txt.length <= 90 && !/^\(?[0-9٠-٩]+[)\-–—.]/.test(txt)) {
      return ELEMENT_TYPES.FOOTER;
    }
    return null;
  }

  /* ---------- 2) كشف الحواشي الجانبية والسفلية هندسياً ---------- */

  /**
   * يكتشف منطقة الحاشية السفلية بالجمع بين عدة إشارات هندسية:
   * - خط فاصل أفقي صريح (footnote_divider) حتى إن كانت الفجوة ضيقة!
   * - فجوة عمودية ملحوظة أسفل الصفحة
   * - صغر حجم الخط النسبي (<= 0.86 من وسيط ارتفاع الأسطر) مع بدء ترقيم أو موقع سفلي
   * - إبقاء الربط اللغوي النهائي حصرياً داخل MaktabatunaFootnoteEngine
   */
  function detectGeometricFootnoteZone(lines, rules, medH, pageH, occupiedBoxes) {
    const hRules = (Array.isArray(rules) ? rules : []).filter(r => r && r.isHorizontal);
    let dividerRule = null;
    for (const r of hRules) {
      const ry = (r.y0 + r.y1) * 0.5;
      const rw = Math.abs(r.x1 - r.x0);
      if (r.role === 'footnote_divider' || (ry >= pageH * 0.35 && ry <= pageH * 0.90 && rw >= 0.12 && rw <= 0.92)) {
        if (!dividerRule || ry > ((dividerRule.y0 + dividerRule.y1) * 0.5)) {
          dividerRule = r;
        }
      }
    }
    // ملاحظة: الإحداثيات قد تكون مطبّعة [0..1] أو بالبكسل
    if (dividerRule) {
      const ryRaw = (dividerRule.y0 + dividerRule.y1) * 0.5;
      const ry = ryRaw <= 1.01 ? ryRaw * pageH : ryRaw;
      return { separatorY: ry, hasExplicitDivider: true, reason: 'horizontal_rule' };
    }

    const occ = Array.isArray(occupiedBoxes) ? occupiedBoxes : [];
    const bridgedByOccupied = (yTop, yBot) => occ.some(ob => ob.y1 > yTop && ob.y0 < yBot);

    const sorted = lines.slice().sort((a, b) => boxOf(a).y0 - boxOf(b).y0);
    // مسح الفجوة + صغر حجم الخط
    let bestY = null;
    let bestScore = 0;
    for (let i = 1; i < sorted.length; i++) {
      const prev = boxOf(sorted[i - 1]);
      const cur = boxOf(sorted[i]);
      const curNormY = cur.y0 / Math.max(1, pageH);
      if (curNormY < 0.42) continue;
      const rawGap = cur.y0 - prev.y1;
      // تجاهل الفجوات التي تفصلها صورة/مخطط/تعليق حتى لا يُصنَّف المتن أسفل الشكل كحاشية!
      const gap = bridgedByOccupied(prev.y1, cur.y0) ? 0 : rawGap;
      const belowLines = sorted.slice(i);
      const belowMedH = median(belowLines.map(x => bh(boxOf(x))));
      const smallerRatio = medH > 0 ? (belowMedH / medH) : 1;
      const hasMarkerStart = /^\s*[\(\[﴿]?[0-9٠-٩۰-۹*†‡]{1,3}[\)\]﴾.\-–—:]/.test(String(sorted[i].text || ''));
      const hasContHint = belowLines.length >= 1 && smallerRatio <= 0.86;

      let score = 0;
      if (gap >= medH * 2.0) score += 2.2;
      else if (gap >= medH * 1.15) score += 1.2;
      if (smallerRatio <= 0.86) score += 1.8;
      else if (smallerRatio <= 0.93) score += 0.7;
      if (hasMarkerStart) score += 1.5;
      if (curNormY >= 0.58) score += 0.6;
      if (hasContHint && score >= 2.1 && score > bestScore) {
        bestScore = score;
        bestY = cur.y0;
      } else if (gap >= medH * 2.2 && curNormY >= 0.52 && score > bestScore) {
        bestScore = score;
        bestY = cur.y0;
      }
    }
    if (bestY !== null) {
      return { separatorY: bestY, hasExplicitDivider: false, reason: 'gap_font_marker' };
    }
    return { separatorY: null, hasExplicitDivider: false, reason: 'none' };
  }

  /**
   * يكتشف الحواشي الجانبية (التراثية / الهوامش الخارجية) على الطرف الأيمن أو الأيسر
   * عندما تكون ضيقة (<= 24% من عرض الصفحة) ومنفصلة بفجوة واضحة وأصغر خطاً من المتن الرئيسي.
   */
  function detectMarginalNoteIds(lines, medH, pageW) {
    const out = new Set();
    if (lines.length < 4) return out;
    const wideBody = lines.filter(l => bw(boxOf(l)) / Math.max(1, pageW) >= 0.36);
    if (wideBody.length < 2) return out; // قد تكون صفحة عمودين متوازيين لا متن + هامش جانبي!
    const bodyBox = unionBox(wideBody);

    for (const l of lines) {
      const b = boxOf(l);
      const relW = bw(b) / Math.max(1, pageW);
      if (relW > 0.27) continue;
      const rightMargin = b.x0 >= bodyBox.x1 + Math.max(medH * 0.8, pageW * 0.02);
      const leftMargin = b.x1 <= bodyBox.x0 - Math.max(medH * 0.8, pageW * 0.02);
      if (rightMargin || leftMargin) {
        const lh = bh(b);
        const relY = b.y0 >= bodyBox.y0 - medH && b.y1 <= bodyBox.y1 + medH * 2;
        if (relY && (lh <= medH * 0.96 || String(l.hintType || '') === 'marginal_note')) {
          out.add(l.id);
        }
      }
    }
    return out;
  }

  /* ---------- 3) تمييز أبيات الشعر المشطَّرة عن الجداول ---------- */

  function isLikelyPoetryCoupletGroup(rows, medH) {
    if (!rows.length) return false;
    const twoCellRows = rows.filter(r => r.length === 2);
    if (twoCellRows.length < Math.max(1, Math.floor(rows.length * 0.8))) return false;
    let balanced = 0;
    let numericLike = 0;
    for (const r of twoCellRows) {
      const a = boxOf(r[0]);
      const b = boxOf(r[1]);
      const wRatio = Math.min(bw(a), bw(b)) / Math.max(1, Math.max(bw(a), bw(b)));
      const ta = String(r[0].text || '').trim();
      const tb = String(r[1].text || '').trim();
      if (wRatio >= 0.52 && ARABIC_RE.test(ta) && ARABIC_RE.test(tb) && ta.split(/\s+/).length >= 2 && tb.split(/\s+/).length >= 2) {
        balanced++;
      }
      if (/^[0-9٠-٩.,%/$€£+\-–—]+$/.test(ta) || /^[0-9٠-٩.,%/$€£+\-–—]+$/.test(tb)) {
        numericLike++;
      }
    }
    // أبيات الشعر عادة تكون شطرين متوازنين عربياً بلا خلايا رقمية بحتة
    if (numericLike > 0) return false;
    if (rows.length >= 2 && rows.some(r => r.some(c => /^[\u2022|]|م|الرقم|البيان|العمود|القيمة/.test(String(c.text || '').trim())))) {
      return false;
    }
    const maxCols = Math.max(...rows.map(r => r.length));
    return maxCols === 2 && balanced === twoCellRows.length && medH >= 0;
  }

  /* ---------- 4) بناء الجداول السلكية وغير السلكية (2..N أعمدة، بلا سقف 14 صفاً) ---------- */

  function clusterLineRows(lines, medH) {
    const sorted = lines.slice().sort((a, b) => bcy(boxOf(a)) - bcy(boxOf(b)));
    const rows = [];
    for (const ln of sorted) {
      const b = boxOf(ln);
      if (rows.length) {
        const last = rows[rows.length - 1];
        const lBox = unionBox(last);
        const ov = Math.min(lBox.y1, b.y1) - Math.max(lBox.y0, b.y0);
        if (ov > 0.35 * Math.min(bh(lBox), bh(b)) || Math.abs(bcy(lBox) - bcy(b)) < medH * 0.45) {
          last.push(ln);
          continue;
        }
      }
      rows.push([ln]);
    }
    // ترتيب RTL داخل كل صف (اليمين أولاً)
    return rows.map(r => r.sort((a, b) => boxOf(b).x1 - boxOf(a).x1));
  }

  /**
   * يستخلص أعمدة الجدول عبر إسقاط فترات X (يعمل للجداول من 2 إلى N عمود، سلكية أو غير سلكية!).
   */
  function clusterTableColumnsRtl(rows, vRules) {
    const items = rows.flat();
    if (!items.length) return [];

    // إن توفرت خطوط رأسية صريحة للجدول (wired table)، نعتمدها كحدود أعمدة موثوقة
    const sortedV = (Array.isArray(vRules) ? vRules : [])
      .filter(r => r && !r.isHorizontal)
      .map(r => (r.x0 + r.x1) * 0.5)
      .sort((a, b) => b - a); // RTL: يمين → يسار

    if (sortedV.length >= 3) {
      const cols = [];
      for (let i = 0; i < sortedV.length - 1; i++) {
        cols.push({ x0: sortedV[i + 1], x1: sortedV[i], cx: (sortedV[i] + sortedV[i + 1]) * 0.5 });
      }
      return cols;
    }

    // وإلا: تجميع مراكز/فترات الصناديق عبر كامل الصفوف لاكتشاف حدود الأعمدة
    const intervals = items.map(it => ({ x0: boxOf(it).x0, x1: boxOf(it).x1 })).sort((a, b) => a.x0 - b.x0);
    const merged = [];
    for (const iv of intervals) {
      if (merged.length && iv.x0 <= merged[merged.length - 1].x1 + 2) {
        merged[merged.length - 1].x1 = Math.max(merged[merged.length - 1].x1, iv.x1);
      } else {
        merged.push({ x0: iv.x0, x1: iv.x1 });
      }
    }
    if (merged.length >= 2) {
      return merged
        .map(m => ({ x0: m.x0, x1: m.x1, cx: (m.x0 + m.x1) * 0.5 }))
        .sort((a, b) => b.cx - a.cx); // RTL
    }

    // بديل عند تداخل طفيف للخلايا الطويلة: تجميع بمراكز X للصفوف ذات العدد الأكبر من الخلايا
    const maxCellsRow = rows.slice().sort((a, b) => b.length - a.length)[0] || [];
    if (maxCellsRow.length >= 2) {
      return maxCellsRow
        .map(it => { const b = boxOf(it); return { x0: b.x0, x1: b.x1, cx: bcx(b) }; })
        .sort((a, b) => b.cx - a.cx);
    }
    return [];
  }

  function serializeTableMarkdown(headers, dataRows) {
    if (!headers.length && !dataRows.length) return '';
    const escCell = c => String(c ?? '').replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim();
    const cols = Math.max(headers.length, ...dataRows.map(r => r.length), 1);
    const pad = r => Array.from({ length: cols }, (_, i) => escCell(r[i] ?? ''));
    const hdr = headers.length ? pad(headers) : pad(dataRows[0] || []);
    const body = headers.length ? dataRows : dataRows.slice(1);
    const out = [
      `| ${hdr.join(' | ')} |`,
      `| ${hdr.map(() => '---').join(' | ')} |`
    ];
    for (const row of body) out.push(`| ${pad(row).join(' | ')} |`);
    return out.join('\n');
  }

  function serializeTableHtml(table) {
    const out = [`<table dir="${table.isRtl ? 'rtl' : 'ltr'}" class="ocr-table" data-table-id="${escHtml(table.tableId)}">`];
    const hasHeader = Array.isArray(table.headers) && table.headers.length > 0;
    if (hasHeader) {
      out.push('<thead><tr>' + table.headers.map(h => `<th>${escHtml(h)}</th>`).join('') + '</tr></thead>');
    }
    out.push('<tbody>');
    const bodyRows = hasHeader ? table.rows : table.rows.slice(0);
    for (const r of bodyRows) {
      out.push('<tr>' + r.map(c => `<td>${escHtml(c)}</td>`).join('') + '</tr>');
    }
    out.push('</tbody></table>');
    return out.join('');
  }

  function buildTableModel(tableId, tableLines, rules, medH, isRtl = true) {
    const rows = clusterLineRows(tableLines, medH);
    const tblBox = unionBox(tableLines);
    const localV = (Array.isArray(rules) ? rules : []).filter(r => {
      if (!r || r.isHorizontal) return false;
      const rx = (r.x0 + r.x1) * 0.5;
      return rx >= tblBox.x0 - 8 && rx <= tblBox.x1 + 8 && r.y1 >= tblBox.y0 - 8 && r.y0 <= tblBox.y1 + 8;
    });
    const localH = (Array.isArray(rules) ? rules : []).filter(r => {
      if (!r || !r.isHorizontal) return false;
      const ry = (r.y0 + r.y1) * 0.5;
      return ry >= tblBox.y0 - 8 && ry <= tblBox.y1 + 8 && r.x1 >= tblBox.x0 - 8 && r.x0 <= tblBox.x1 + 8;
    });

    const hasExplicitGrid = localV.length >= 2 && localH.length >= 2;
    const colDefs = clusterTableColumnsRtl(rows, localV);
    const colCount = Math.max(colDefs.length, 1);
    const issues = [];

    const gridRows = [];
    const cells = [];
    let emptyCells = 0;

    rows.forEach((rLines, rIdx) => {
      const rowTexts = Array(colCount).fill('');
      const rowSpanCovered = Array(colCount).fill(null);

      for (const ln of rLines) {
        const b = boxOf(ln);
        // اكتشاف الخلايا المدمجة أفقياً (colSpan) عندما يغطي صندوق الخلية أكثر من عمود
        const matchedCols = [];
        for (let c = 0; c < colCount; c++) {
          const cd = colDefs[c];
          const ov = Math.min(b.x1, cd.x1) - Math.max(b.x0, cd.x0);
          if (ov > 0.25 * Math.min(bw(b), Math.max(1, cd.x1 - cd.x0))) matchedCols.push(c);
        }
        let targetCol = 0;
        let colSpan = 1;
        if (matchedCols.length >= 1) {
          targetCol = matchedCols[0];
          colSpan = matchedCols.length;
        } else if (colDefs.length) {
          // أقرب مركز عمود
          let bestDist = Infinity;
          for (let c = 0; c < colCount; c++) {
            const d = Math.abs(bcx(b) - colDefs[c].cx);
            if (d < bestDist) { bestDist = d; targetCol = c; }
          }
        }
        rowTexts[targetCol] = rowTexts[targetCol] ? `${rowTexts[targetCol]} ${ln.text}`.trim() : String(ln.text || '').trim();
        rowSpanCovered[targetCol] = colSpan;
        cells.push({
          row: rIdx,
          col: targetCol,
          rowSpan: 1,
          colSpan,
          isHeader: rIdx === 0,
          text: String(ln.text || '').trim(),
          box: b,
          confidence: Number(ln.confidence ?? ln.avgConfidence ?? 0.85)
        });
      }

      for (let c = 0; c < colCount; c++) {
        if (!rowTexts[c]) emptyCells++;
      }
      gridRows.push(rowTexts);
    });

    const totalCells = Math.max(1, rows.length * colCount);
    const fillRatio = 1 - (emptyCells / totalCells);
    if (colCount < 2) issues.push('تعذر فصل الأعمدة بدقة');
    if (fillRatio < 0.55) issues.push('نسبة خلايا فارغة مرتفعة — يُنصح بمراجعة الجدول');
    if (!hasExplicitGrid && colCount >= 3 && fillRatio < 0.72) issues.push('جدول بلا خطوط فاصلة واضحة');

    const headers = gridRows.length >= 2 ? gridRows[0] : [];
    const dataRows = gridRows.length >= 2 ? gridRows.slice(1) : gridRows;
    const avgLineConf = tableLines.reduce((s, l) => s + Number(l.confidence ?? l.avgConfidence ?? 0.85), 0) / Math.max(1, tableLines.length);
    const confidence = Math.max(0.1, Math.min(1, Number((avgLineConf * (0.45 + 0.55 * fillRatio) * (hasExplicitGrid ? 1.06 : 0.96)).toFixed(3))));
    const needsReview = issues.length > 0 || confidence < 0.65;

    const tbl = {
      tableId,
      box: tblBox,
      rowCount: gridRows.length,
      colCount,
      isRtl,
      hasExplicitGrid,
      headers,
      rows: dataRows,
      allRows: gridRows,
      cells,
      confidence,
      needsReview,
      issues
    };
    tbl.markdown = serializeTableMarkdown(headers, dataRows);
    tbl.html = serializeTableHtml(tbl);
    return tbl;
  }

  /* ---------- 5) ترتيب القراءة XY-Cut++ RTL (arXiv:2504.10258) ---------- */

  function findWidestVerticalGutter(items, minGap) {
    if (items.length < 2) return null;
    const iv = items.map(it => ({ x0: boxOf(it).x0, x1: boxOf(it).x1 })).sort((a, b) => a.x0 - b.x0);
    let end = iv[0].x1;
    let bestGap = 0;
    let bestCenter = null;
    for (let i = 1; i < iv.length; i++) {
      const gap = iv[i].x0 - end;
      if (gap >= minGap && gap > bestGap) {
        bestGap = gap;
        bestCenter = (end + iv[i].x0) * 0.5;
      }
      if (iv[i].x1 > end) end = iv[i].x1;
    }
    return bestCenter;
  }

  function findHorizontalCutChunks(items) {
    const sorted = items.slice().sort((a, b) => boxOf(a).y0 - boxOf(b).y0);
    const chunks = [];
    let cur = [sorted[0]];
    let bottom = boxOf(sorted[0]).y1;
    for (let i = 1; i < sorted.length; i++) {
      const b = boxOf(sorted[i]);
      if (b.y0 >= bottom - 0.5) {
        chunks.push(cur);
        cur = [sorted[i]];
      } else {
        cur.push(sorted[i]);
      }
      if (b.y1 > bottom) bottom = b.y1;
    }
    chunks.push(cur);
    return chunks;
  }

  /**
   * خوارزمية XY-Cut++ RTL مع Hierarchical Pre-Masking:
   * - تقنّع العناصر العابرة للأعمدة (Cross-Layout: عناوين ممتدة، صور/مخططات/جداول كبيرة)
   * - تقطع الأعمدة تكيّفياً بالاتجاه العربي (يمين → يسار)
   * - تعيد إدراج العناصر المقنّعة في موضعها العمودي المنطقي
   */
  function orderElementsXyCutPlusPlusRtl(items, pageW, medH) {
    if (!Array.isArray(items) || items.length <= 1) return Array.isArray(items) ? items.slice() : [];
    const minColGap = Math.max(medH * 0.9, pageW * 0.024);

    // المرحلة 1: Pre-Masking للعناصر العابرة (Cross-Layout / L-Shape Breakers)
    const masked = [];
    const bodyPool = [];
    const spanThreshold = pageW * 0.56;
    for (const it of items) {
      const b = boxOf(it);
      const isSpanning = bw(b) >= spanThreshold ||
        it.type === ELEMENT_TYPES.HEADING && bw(b) >= pageW * 0.45 ||
        it.isCrossLayout === true;
      if (isSpanning) masked.push(it);
      else bodyPool.push(it);
    }

    // المرحلة 2: إذا لم توجد فجوة عمودية فعلية بين عناصر bodyPool، أبقِ العناصر المقنّعة مع الكل
    const hasColumns = bodyPool.length >= 2 && findWidestVerticalGutter(bodyPool, minColGap) !== null;
    if (!hasColumns) {
      return clusterRowsOrderRtl(items, medH);
    }

    // المرحلة 3: تقسيم الجسم إلى شرائح أفقية تفصلها العناصر المقنّعة (عناوين/صور/جداول عريضة)
    masked.sort((a, b) => boxOf(a).y0 - boxOf(b).y0);
    const ordered = [];
    let bandTop = -Infinity;

    for (const mItem of masked) {
      const mb = boxOf(mItem);
      const bandItems = bodyPool.filter(x => {
        const cy = bcy(boxOf(x));
        return cy >= bandTop && cy < mb.y0;
      });
      if (bandItems.length) ordered.push(...recursiveXyCutRtl(bandItems, minColGap, medH, 0));
      ordered.push(mItem);
      bandTop = mb.y0;
    }
    const tail = bodyPool.filter(x => bcy(boxOf(x)) >= bandTop);
    if (tail.length) ordered.push(...recursiveXyCutRtl(tail, minColGap, medH, 0));
    return ordered;
  }

  function recursiveXyCutRtl(items, minColGap, medH, depth) {
    if (items.length <= 1 || depth > 24) return clusterRowsOrderRtl(items, medH);
    const chunks = findHorizontalCutChunks(items);
    if (chunks.length > 1) {
      // تجميع الشرائح المتجاورة التي تشترك في نفس قناة الأعمدة حتى يُقرأ العمود الأيمن كاملاً ثم الأيسر!
      const out = [];
      let group = [];
      for (const ch of chunks) {
        if (group.length && findWidestVerticalGutter(group, minColGap) !== null && findWidestVerticalGutter(group.concat(ch), minColGap) !== null) {
          group = group.concat(ch);
        } else {
          if (group.length) {
            out.push(...(findWidestVerticalGutter(group, minColGap) !== null
              ? splitByGutterRtl(group, minColGap, medH, depth + 1)
              : clusterRowsOrderRtl(group, medH)));
          }
          group = ch.slice();
        }
      }
      if (group.length) {
        out.push(...(findWidestVerticalGutter(group, minColGap) !== null
          ? splitByGutterRtl(group, minColGap, medH, depth + 1)
          : clusterRowsOrderRtl(group, medH)));
      }
      return out;
    }
    return splitByGutterRtl(items, minColGap, medH, depth);
  }

  function splitByGutterRtl(items, minColGap, medH, depth) {
    const g = findWidestVerticalGutter(items, minColGap);
    if (g === null) return clusterRowsOrderRtl(items, medH);
    const right = items.filter(x => bcx(boxOf(x)) >= g);
    const left = items.filter(x => bcx(boxOf(x)) < g);
    if (!right.length || !left.length) return clusterRowsOrderRtl(items, medH);
    // RTL: العمود الأيمن أولاً بالكامل ثم العمود الأيسر
    return recursiveXyCutRtl(right, minColGap, medH, depth + 1)
      .concat(recursiveXyCutRtl(left, minColGap, medH, depth + 1));
  }

  function clusterRowsOrderRtl(items, medH) {
    return clusterLineRows(items, medH).flat();
  }

  /* ---------- 6) بناء وثيقة الصفحة الموحّدة (OcrPageDocument v3) ---------- */

  /**
   * يحوّل مخرجات OCR الخام + المناطق البصرية + الخطوط الفاصلة إلى بنية صفحة موحّدة كاملة.
   *
   * @param {object} input
   *   - bookKey, pageNo, width, height
   *   - lines: [{ id, text, x0, y0, x1, y1, confidence, regionType, hintType }]
   *   - figures: [{ id, elementType, subtype, x0, y0, x1, y1, confidence, description }]
   *   - rules: [{ x0, y0, x1, y1, isHorizontal, role }]
   *   - options: { isolateFigures, isolateTables, excludeChrome, detectPoetry, useFootnoteEngine, prevPageHadOpenFootnote }
   */
  function buildPageDocument(input, overrideOpts) {
    const opts = Object.assign({
      isolateFigures: true,
      isolateTables: true,
      excludeChrome: true,
      detectPoetry: true,
      detectMarginalia: true,
      detectFootnotes: true,
      useFootnoteEngine: true,
      hasFrameBorder: Boolean(input?.hasFrameBorder),
      prevPageHadOpenFootnote: Boolean(input?.prevPageHadOpenFootnote),
      modelVersion: 'waraqa-v1-int8-2026'
    }, input?.options || {}, overrideOpts || {});

    const pageW = Math.max(1, Number(input?.width || input?.imageWidth || 1000));
    const pageH = Math.max(1, Number(input?.height || input?.imageHeight || 1400));
    const rawLines = (Array.isArray(input?.lines) ? input.lines : []).map((ln, idx) => ({
      id: ln.id || `ln_${idx + 1}`,
      text: String(ln.text ?? ''),
      x0: Number(ln.x0 ?? ln.box?.x0 ?? 0),
      y0: Number(ln.y0 ?? ln.box?.y0 ?? 0),
      x1: Number(ln.x1 ?? ln.box?.x1 ?? 0),
      y1: Number(ln.y1 ?? ln.box?.y1 ?? 0),
      confidence: Number(ln.confidence ?? ln.avgConfidence ?? 0.9),
      regionType: ln.regionType || 'line',
      hintType: ln.hintType || '',
      regionId: ln.regionId || ''
    }));
    const rawFigures = Array.isArray(input?.figures) ? input.figures : [];
    const rules = Array.isArray(input?.rules) ? input.rules : [];

    // الاحتفاظ بالنص الخام الأصلي دون تعديل (طبقة 3 غير هدّامة)
    const rawPageText = rawLines.map(l => l.text).filter(Boolean).join('\n');
    const medH = Math.max(8, median(rawLines.map(l => bh(boxOf(l)))) || 24);

    const elements = [];
    const relations = [];
    const tables = [];
    const figures = [];
    const warnings = [];
    const consumedLineIds = new Set();

    // ---- الخطوة 1: عزل الصور/الأشكال/المخططات ومنع تسريب نصها الداخلي للمتن ----
    const figInternalTextMap = new Map();
    const figObjs = rawFigures.map((f, idx) => {
      const fid = f.id || `fig_${idx + 1}`;
      const fBox = boxOf(f);
      const elemType = [ELEMENT_TYPES.IMAGE, ELEMENT_TYPES.FIGURE, ELEMENT_TYPES.DIAGRAM].includes(f.elementType)
        ? f.elementType
        : ELEMENT_TYPES.FIGURE;
      const obj = {
        figureId: fid,
        elementType: elemType,
        subtype: f.subtype || (elemType === ELEMENT_TYPES.DIAGRAM ? 'scientific_diagram' : 'illustration'),
        box: fBox,
        confidence: Number(f.confidence ?? 0.85),
        description: f.description || null, // لا يُخترع وصف أبداً
        internalLines: [],
        captionLine: null
      };
      figInternalTextMap.set(fid, obj);
      return obj;
    });

    if (opts.isolateFigures && figObjs.length) {
      for (const ln of rawLines) {
        const lb = boxOf(ln);
        for (const fo of figObjs) {
          if (containmentRatio(lb, fo.box) >= 0.65 || iou(lb, fo.box) >= 0.55) {
            fo.internalLines.push(ln);
            consumedLineIds.add(ln.id);
            relations.push({
              fromId: ln.id,
              toId: fo.figureId,
              type: RELATION_TYPES.INSIDE_FIGURE,
              confidence: 0.95
            });
            break;
          }
        }
      }
      // ربط التعليق المكتوب أسفل (أو أعلى) الصورة/المخطط مباشرةً
      for (const fo of figObjs) {
        let bestCap = null;
        let bestDist = Infinity;
        for (const ln of rawLines) {
          if (consumedLineIds.has(ln.id)) continue;
          const lb = boxOf(ln);
          const horizOv = Math.min(lb.x1, fo.box.x1) - Math.max(lb.x0, fo.box.x0);
          if (horizOv < Math.min(bw(lb), bw(fo.box)) * 0.25) continue;
          const belowDist = lb.y0 - fo.box.y1;
          const aboveDist = fo.box.y0 - lb.y1;
          const looksCaption = CAPTION_RE.test(ln.text) || ln.hintType === 'caption' || bh(lb) <= medH * 0.94;
          if (belowDist >= -4 && belowDist <= medH * 2.6 && looksCaption && belowDist < bestDist) {
            bestDist = belowDist;
            bestCap = ln;
          } else if (bestCap === null && aboveDist >= -4 && aboveDist <= medH * 1.8 && CAPTION_RE.test(ln.text)) {
            bestDist = aboveDist;
            bestCap = ln;
          }
        }
        if (bestCap) {
          fo.captionLine = bestCap;
          consumedLineIds.add(bestCap.id);
          relations.push({
            fromId: bestCap.id,
            toId: fo.figureId,
            type: RELATION_TYPES.CAPTION_OF,
            confidence: CAPTION_RE.test(bestCap.text) ? 0.96 : 0.78
          });
        }
      }
    }

    // ---- الخطوة 2: عزل الرؤوس والتذييلات وأرقام الصفحات ----
    const chromeLines = [];
    if (opts.excludeChrome) {
      for (const ln of rawLines) {
        if (consumedLineIds.has(ln.id)) continue;
        const chromeType = ln.regionType === 'header_candidate' ? ELEMENT_TYPES.HEADER
          : ln.regionType === 'footer_candidate' ? ELEMENT_TYPES.FOOTER
          : ln.regionType === 'page_number_candidate' ? ELEMENT_TYPES.PAGE_NUMBER
          : classifyMarginChrome(ln, medH, pageW, pageH);
        if (chromeType) {
          chromeLines.push({ line: ln, type: chromeType });
          consumedLineIds.add(ln.id);
        }
      }
    }

    // ---- الخطوة 3: اكتشاف الحواشي الجانبية (هوامش خارجية) هندسياً ----
    const remainingAfterChrome = rawLines.filter(l => !consumedLineIds.has(l.id));
    const marginalIds = detectMarginalNoteIds(remainingAfterChrome, medH, pageW);
    const marginalLines = remainingAfterChrome.filter(l => marginalIds.has(l.id) || l.regionType === 'marginal_note_candidate');
    marginalLines.forEach(l => consumedLineIds.add(l.id));

    // ---- الخطوة 4: اكتشاف الحواشي السفلية هندسياً (خط فاصل / فجوة / حجم خط / ترقيم) ----
    const poolForFn = rawLines.filter(l => !consumedLineIds.has(l.id));
    const preTaggedFn = poolForFn.filter(l => l.regionType === 'margin_or_footnote_candidate');
    let fnZone = { separatorY: null, hasExplicitDivider: false, reason: 'none' };
    let footnoteLines = [];

    if (preTaggedFn.length) {
      footnoteLines = preTaggedFn.slice();
      fnZone = {
        separatorY: Math.min(...footnoteLines.map(l => boxOf(l).y0)),
        hasExplicitDivider: rules.some(r => r && r.isHorizontal && r.role === 'footnote_divider'),
        reason: 'pre_tagged_geometric'
      };
    } else {
      const occupiedBoxes = [];
      for (const fo of figObjs) {
        occupiedBoxes.push(fo.box);
        if (fo.captionLine) occupiedBoxes.push(boxOf(fo.captionLine));
      }
      fnZone = detectGeometricFootnoteZone(poolForFn, rules, medH, pageH, occupiedBoxes);
      if (fnZone.separatorY !== null) {
        footnoteLines = poolForFn.filter(l => boxOf(l).y0 >= fnZone.separatorY - 2);
      }
    }
    footnoteLines.forEach(l => consumedLineIds.add(l.id));

    // ---- الخطوة 5: اكتشاف الجداول وأبيات الشعر المشطَّرة ----
    const bodyCandidates = rawLines.filter(l => !consumedLineIds.has(l.id));
    const tableGroups = new Map();
    const poetryGroups = new Map();

    // تجميع المجموعات الموسومة مسبقاً (من PageLayoutAnalyzer أو خطوط الجداول)
    for (const ln of bodyCandidates) {
      if (ln.regionType === 'poetry_candidate') {
        const g = ln.regionId || 'poetry_0';
        if (!poetryGroups.has(g)) poetryGroups.set(g, []);
        poetryGroups.get(g).push(ln);
      } else if (ln.regionType === 'table_candidate') {
        const g = ln.regionId || 'tbl_0';
        if (!tableGroups.has(g)) tableGroups.set(g, []);
        tableGroups.get(g).push(ln);
      }
    }

    // كشف تلقائي لصفوف الجداول غير السلكية المتقاربة إن لم تكن موسومة مسبقاً
    if (opts.isolateTables) {
      const untagged = bodyCandidates.filter(l => l.regionType !== 'table_candidate' && l.regionType !== 'poetry_candidate');
      const uRows = clusterLineRows(untagged, medH);
      let curTableRun = [];
      const flushRun = () => {
        if (curTableRun.length >= 2) {
          const runLines = curTableRun.flat();
          if (opts.detectPoetry && isLikelyPoetryCoupletGroup(curTableRun, medH)) {
            poetryGroups.set(`poetry_auto_${poetryGroups.size + 1}`, runLines);
          } else {
            tableGroups.set(`tbl_auto_${tableGroups.size + 1}`, runLines);
          }
        }
        curTableRun = [];
      };
      for (const r of uRows) {
        if (r.length >= 2) {
          // التحقق من وجود جدول حقيقي وليس مجرد عمودين متوازيين من نص نثري طويل
          const maxLineLen = Math.max(...r.map(x => String(x.text || '').trim().length));
          const maxBoxW = Math.max(...r.map(x => bw(boxOf(x)) / pageW));
          const avgWords = r.reduce((s, x) => s + String(x.text || '').trim().split(/\s+/).filter(Boolean).length, 0) / r.length;
          const looksTwoColProse = r.length === 2 &&
            !rules.some(rl => rl && rl.role === 'table_grid') &&
            (avgWords >= 5 || r.some(x => /[.؟!۔]\s*$/.test(String(x.text || '').trim()))) &&
            !r.some(x => /^[0-9٠-٩۰-۹.,/%-]+$/.test(String(x.text || '').trim()));
          if (r.length >= 3 || (!looksTwoColProse && maxLineLen <= 52 && maxBoxW <= 0.48)) {
            curTableRun.push(r);
          } else {
            flushRun();
          }
        } else {
          flushRun();
        }
      }
      flushRun();
    }

    // إعادة فحص أي tableGroup إن كان في حقيقته أبيات شعر مشطَّرة
    if (opts.detectPoetry) {
      for (const [k, lines] of Array.from(tableGroups.entries())) {
        const rows = clusterLineRows(lines, medH);
        if (isLikelyPoetryCoupletGroup(rows, medH)) {
          poetryGroups.set(k.replace('tbl', 'poetry'), lines);
          tableGroups.delete(k);
        }
      }
    }

    const tableObjs = [];
    for (const [gKey, tLines] of tableGroups.entries()) {
      const tbl = buildTableModel(`tbl_${tableObjs.length + 1}`, tLines, rules, medH, true);
      if (tbl.needsReview) warnings.push(`الجدول ${tbl.tableId} يحتاج مراجعة: ${tbl.issues.join('، ')}`);
      // ربط تعليق الجدول إن وجد قبله مباشرة
      for (const ln of bodyCandidates) {
        if (consumedLineIds.has(ln.id) || tLines.some(tl => tl.id === ln.id)) continue;
        const lb = boxOf(ln);
        if (CAPTION_RE.test(ln.text) && /^جدول|Table/i.test(ln.text.trim())) {
          const dist = Math.min(Math.abs(tbl.box.y0 - lb.y1), Math.abs(lb.y0 - tbl.box.y1));
          if (dist <= medH * 3) {
            tbl.captionId = ln.id;
            tbl.captionText = ln.text;
            consumedLineIds.add(ln.id);
            relations.push({ fromId: ln.id, toId: tbl.tableId, type: RELATION_TYPES.CAPTION_OF, confidence: 0.92 });
            break;
          }
        }
      }
      tLines.forEach(l => {
        consumedLineIds.add(l.id);
        relations.push({ fromId: l.id, toId: tbl.tableId, type: RELATION_TYPES.IN_TABLE, confidence: tbl.confidence });
      });
      tables.push(tbl);
      tableObjs.push({ id: tbl.tableId, type: ELEMENT_TYPES.TABLE, box: tbl.box, table: tbl, isCrossLayout: bw(tbl.box) >= pageW * 0.52 });
      void gKey;
    }

    const poetryObjs = [];
    for (const [, pLines] of poetryGroups.entries()) {
      const pRows = clusterLineRows(pLines, medH);
      const pBox = unionBox(pLines);
      const pText = pRows.map(r => r.map(c => c.text.trim()).filter(Boolean).join('   ***   ')).join('\n');
      pLines.forEach(l => consumedLineIds.add(l.id));
      poetryObjs.push({
        id: `poetry_${poetryObjs.length + 1}`,
        type: ELEMENT_TYPES.POETRY,
        box: pBox,
        text: pText,
        rawText: pLines.map(l => l.text).join('\n'),
        confidence: pLines.reduce((s, l) => s + l.confidence, 0) / Math.max(1, pLines.length),
        isCrossLayout: bw(pBox) >= pageW * 0.52
      });
    }

    // ---- الخطوة 6: تجميع عناصر المتن (عنوان / اقتباس / معادلة / فقرة) وتطبيق XY-Cut++ RTL ----
    const proseLines = rawLines.filter(l => !consumedLineIds.has(l.id));
    // نحسب متوسط ارتفاع السطر من أسطر المتن فقط حتى لا تُخفّض الحواشي/الهوامش الصغيرة خط الأساس،
    // وعند وجود سطرين فقط بفارق واضح (عنوان + فقرة) نعتمد الأصغر كخط أساس للفقرة.
    const proseHeights = proseLines.map(l => bh(boxOf(l))).filter(h => h > 0);
    let bodyMedH = proseHeights.length ? Math.max(8, median(proseHeights)) : medH;
    if (proseHeights.length === 2) {
      const lo = Math.min(proseHeights[0], proseHeights[1]);
      const hi = Math.max(proseHeights[0], proseHeights[1]);
      if (lo > 0 && hi / lo >= 1.28) bodyMedH = lo;
    }
    const proseItems = proseLines.map(ln => {
      const lb = boxOf(ln);
      const lh = bh(lb);
      let type = ELEMENT_TYPES.PARAGRAPH;
      if (ln.regionType === 'heading_candidate' || lh >= bodyMedH * 1.24 || (HEADING_PREFIX_RE.test(ln.text) && ln.text.length <= 70 && lh >= bodyMedH * 1.05)) {
        type = ELEMENT_TYPES.HEADING;
      } else if (ln.regionType === 'equation_candidate' || (EQUATION_RE.test(ln.text) && !ARABIC_RE.test(ln.text.replace(/[^a-zA-Z\u0600-\u06FF]/g, '')))) {
        type = ELEMENT_TYPES.EQUATION;
      } else if (ln.regionType === 'quote_candidate' || QURAN_OR_HADITH_RE.test(ln.text)) {
        type = ELEMENT_TYPES.QUOTE;
      }
      return {
        id: ln.id,
        type,
        x0: lb.x0, y0: lb.y0, x1: lb.x1, y1: lb.y1,
        text: ln.text,
        rawText: ln.text,
        confidence: ln.confidence,
        isCrossLayout: bw(lb) >= pageW * 0.56
      };
    });

    // دمج الصور والمخططات والجداول والشعر مع المتن في ترتيب قراءة موحّد عبر XY-Cut++ RTL!
    const flowItems = proseItems
      .concat(figObjs.map(fo => ({
        id: fo.figureId,
        type: fo.elementType,
        x0: fo.box.x0, y0: fo.box.y0, x1: fo.box.x1, y1: fo.box.y1,
        figure: fo,
        text: '',
        confidence: fo.confidence,
        isCrossLayout: bw(fo.box) >= pageW * 0.52
      })))
      .concat(tableObjs.map(to => ({
        id: to.id,
        type: ELEMENT_TYPES.TABLE,
        x0: to.box.x0, y0: to.box.y0, x1: to.box.x1, y1: to.box.y1,
        table: to.table,
        text: '',
        confidence: to.table.confidence,
        isCrossLayout: to.isCrossLayout
      })))
      .concat(poetryObjs.map(po => ({
        id: po.id,
        type: ELEMENT_TYPES.POETRY,
        x0: po.box.x0, y0: po.box.y0, x1: po.box.x1, y1: po.box.y1,
        text: po.text,
        rawText: po.rawText,
        confidence: po.confidence,
        isCrossLayout: po.isCrossLayout
      })));

    const orderedFlow = orderElementsXyCutPlusPlusRtl(flowItems, pageW, medH);

    let orderSeq = 0;
    const orderedChrome = chromeLines.slice().sort((a, b) => boxOf(a.line).y0 - boxOf(b.line).y0);

    // إضافة الرؤوس وأرقام الصفحات العلوية في elements (موسومة ومعزولة عن TTS)
    for (const c of orderedChrome) {
      if (boxOf(c.line).y0 < pageH * 0.5) {
        elements.push({
          id: c.line.id,
          type: c.type,
          pageNo: Number(input?.pageNo || 1),
          box: boxOf(c.line),
          text: c.line.text,
          rawText: c.line.text,
          readingOrder: orderSeq++,
          confidence: c.line.confidence,
          status: 'ok',
          source: 'ocr_waraqa_v1',
          modelVersion: opts.modelVersion
        });
      }
    }

    // العناصر الرئيسية المرتبطة بالمتن
    let prevMainId = null;
    for (const item of orderedFlow) {
      const ord = orderSeq++;
      if (item.figure) {
        const fo = item.figure;
        const internalTxt = fo.internalLines.map(l => l.text).filter(Boolean).join('\n') || null;
        const capTxt = fo.captionLine ? fo.captionLine.text : null;
        const figModel = {
          figureId: fo.figureId,
          elementType: fo.elementType,
          subtype: fo.subtype,
          box: fo.box,
          readingOrder: ord,
          captionId: fo.captionLine ? fo.captionLine.id : null,
          captionText: capTxt,
          internalText: internalTxt,
          description: fo.description,
          confidence: fo.confidence
        };
        figures.push(figModel);
        elements.push({
          id: fo.figureId,
          type: fo.elementType,
          pageNo: Number(input?.pageNo || 1),
          box: fo.box,
          text: capTxt || '', // لا يوضع النص الداخلي في حقل text للمتن!
          rawText: internalTxt || '',
          readingOrder: ord,
          confidence: fo.confidence,
          status: 'ok',
          source: 'visual_layout_v3',
          modelVersion: opts.modelVersion,
          metadata: {
            subtype: fo.subtype,
            hasInternalText: String(Boolean(internalTxt)),
            captionId: fo.captionLine ? fo.captionLine.id : ''
          }
        });
        if (fo.captionLine) {
          elements.push({
            id: fo.captionLine.id,
            type: ELEMENT_TYPES.CAPTION,
            pageNo: Number(input?.pageNo || 1),
            box: boxOf(fo.captionLine),
            text: fo.captionLine.text,
            rawText: fo.captionLine.text,
            readingOrder: orderSeq++,
            confidence: fo.captionLine.confidence,
            status: 'ok',
            source: 'ocr_waraqa_v1',
            modelVersion: opts.modelVersion,
            metadata: { targetId: fo.figureId }
          });
        }
      } else if (item.table) {
        elements.push({
          id: item.table.tableId,
          type: ELEMENT_TYPES.TABLE,
          pageNo: Number(input?.pageNo || 1),
          box: item.table.box,
          text: item.table.markdown,
          rawText: item.table.allRows.map(r => r.join(' | ')).join('\n'),
          readingOrder: ord,
          confidence: item.table.confidence,
          status: item.table.needsReview ? 'needs_review' : 'ok',
          source: 'table_struct_v3',
          modelVersion: opts.modelVersion,
          metadata: {
            rowCount: String(item.table.rowCount),
            colCount: String(item.table.colCount),
            hasExplicitGrid: String(item.table.hasExplicitGrid)
          }
        });
      } else {
        elements.push({
          id: item.id,
          type: item.type,
          pageNo: Number(input?.pageNo || 1),
          box: boxOf(item),
          text: item.text,
          rawText: item.rawText ?? item.text,
          readingOrder: ord,
          confidence: item.confidence,
          status: 'ok',
          source: 'ocr_waraqa_v1',
          modelVersion: opts.modelVersion
        });
      }
      if (prevMainId) {
        relations.push({ fromId: prevMainId, toId: item.id, type: RELATION_TYPES.FOLLOWS, confidence: 0.9 });
      }
      prevMainId = item.id;
    }

    // ---- الخطوة 7: ربط الحواشي السفلية عبر MaktabatunaFootnoteEngine (بلا محرك حواشٍ ثالث!) ----
    const orderedFootnotes = clusterRowsOrderRtl(footnoteLines, medH);
    const fnTexts = orderedFootnotes.map(l => l.text).filter(Boolean);
    const bodyOnlyText = elements
      .filter(e => [ELEMENT_TYPES.PARAGRAPH, ELEMENT_TYPES.HEADING, ELEMENT_TYPES.QUOTE, ELEMENT_TYPES.POETRY, ELEMENT_TYPES.EQUATION].includes(e.type))
      .map(e => e.text)
      .filter(Boolean)
      .join('\n');

    let fnEngineResult = null;
    const FE = opts.useFootnoteEngine ? root.MaktabatunaFootnoteEngine : null;
    if (fnTexts.length && FE && typeof FE.analyzeStructuredPage === 'function') {
      fnEngineResult = FE.analyzeStructuredPage({
        bodyText: bodyOnlyText,
        footnoteLines: orderedFootnotes.map(l => ({ id: l.id, text: l.text, box: boxOf(l) })),
        hasExplicitDivider: fnZone.hasExplicitDivider,
        prevPageHadOpenFootnote: opts.prevPageHadOpenFootnote
      });
    } else if (fnTexts.length && FE && typeof FE.analyzePageText === 'function') {
      const sep = fnZone.hasExplicitDivider ? '\n──────────\n' : '\n\n';
      fnEngineResult = FE.analyzePageText(bodyOnlyText + sep + fnTexts.join('\n'), {
        prevHasFn: Boolean(opts.prevPageHadOpenFootnote)
      });
    }

    const linkedFnItems = Array.isArray(fnEngineResult?.items) ? fnEngineResult.items : [];
    const footnoteElements = [];
    orderedFootnotes.forEach((ln, idx) => {
      const matchItem = linkedFnItems.find(it =>
        it && (it.lineIds?.includes(ln.id) || (it.rawText && ln.text && it.rawText.includes(ln.text.slice(0, 16))))
      ) || linkedFnItems[idx] || null;

      const el = {
        id: ln.id,
        type: ELEMENT_TYPES.FOOTNOTE,
        pageNo: Number(input?.pageNo || 1),
        box: boxOf(ln),
        text: ln.text,
        rawText: ln.text,
        readingOrder: orderSeq++,
        confidence: ln.confidence,
        status: 'ok',
        source: fnEngineResult ? 'geometric+footnote_engine' : 'geometric_candidate',
        modelVersion: opts.modelVersion,
        metadata: {
          markerKey: matchItem?.key || '',
          markerLabel: matchItem?.label || '',
          fnType: matchItem?.type || 'footnote',
          linkStatus: matchItem?.linkStatus || 'unlinked',
          isContinuation: String(Boolean(matchItem?.isContinuation || (idx === 0 && opts.prevPageHadOpenFootnote && !/^\s*[\(\[﴿]?[0-9٠-٩]/.test(ln.text))))
        }
      };
      elements.push(el);
      footnoteElements.push(el);

      if (matchItem?.key) {
        const anchorEl = elements.find(e => {
          if (![ELEMENT_TYPES.PARAGRAPH, ELEMENT_TYPES.QUOTE, ELEMENT_TYPES.POETRY, ELEMENT_TYPES.HEADING].includes(e.type)) return false;
          if (FE && typeof FE.scanBodyRefs === 'function') {
            return FE.scanBodyRefs(e.text).some(r => r.normMark === matchItem.key);
          }
          const normKey = normalizeForMatch(matchItem.key);
          return e.text.includes(`(${matchItem.key})`) || e.text.includes(`[${matchItem.key}]`) ||
            (normKey && normalizeForMatch(e.text).includes(`(${normKey})`));
        });
        if (anchorEl) {
          relations.push({
            fromId: ln.id,
            toId: anchorEl.id,
            type: RELATION_TYPES.FOOTNOTE_OF,
            confidence: matchItem.linkStatus === 'linked' ? 0.96 : 0.72
          });
        }
      }
      if (el.metadata.isContinuation === 'true') {
        relations.push({
          fromId: ln.id,
          toId: `page_${Math.max(1, Number(input?.pageNo || 1) - 1)}`,
          type: RELATION_TYPES.CONTINUES_FROM_PREV,
          confidence: 0.85
        });
      }
    });

    // ---- الخطوة 8: إضافة الهوامش الجانبية (حواشٍ جانبية تراثية) وربطها بأقرب سطر متن ----
    const orderedMarginals = marginalLines.slice().sort((a, b) => boxOf(a).y0 - boxOf(b).y0);
    for (const ml of orderedMarginals) {
      const mb = boxOf(ml);
      const el = {
        id: ml.id,
        type: ELEMENT_TYPES.MARGINAL_NOTE,
        pageNo: Number(input?.pageNo || 1),
        box: mb,
        text: ml.text,
        rawText: ml.text,
        readingOrder: orderSeq++,
        confidence: ml.confidence,
        status: 'ok',
        source: 'geometric_margin_v3',
        modelVersion: opts.modelVersion,
        metadata: {
          side: bcx(mb) > pageW * 0.5 ? 'right' : 'left'
        }
      };
      elements.push(el);
      // ربط الهامش الجانبي بأقرب سطر متن عمودياً
      const nearBody = elements
        .filter(e => e.type === ELEMENT_TYPES.PARAGRAPH || e.type === ELEMENT_TYPES.QUOTE)
        .sort((a, b) => Math.abs(bcy(a.box) - bcy(mb)) - Math.abs(bcy(b.box) - bcy(mb)))[0];
      if (nearBody) {
        relations.push({ fromId: ml.id, toId: nearBody.id, type: RELATION_TYPES.MARGIN_OF, confidence: 0.72 });
      }
    }

    // التذييلات وأرقام الصفحات السفلية
    for (const c of orderedChrome) {
      if (boxOf(c.line).y0 >= pageH * 0.5) {
        elements.push({
          id: c.line.id,
          type: c.type,
          pageNo: Number(input?.pageNo || 1),
          box: boxOf(c.line),
          text: c.line.text,
          rawText: c.line.text,
          readingOrder: orderSeq++,
          confidence: c.line.confidence,
          status: 'ok',
          source: 'ocr_waraqa_v1',
          modelVersion: opts.modelVersion
        });
      }
    }

    const doc = {
      schemaVersion: SCHEMA_VERSION,
      bookKey: String(input?.bookKey || ''),
      pageNo: Number(input?.pageNo || 1),
      imageWidth: pageW,
      imageHeight: pageH,
      readingDirection: 'rtl',
      hasFrameBorder: Boolean(opts.hasFrameBorder),
      hasFootnoteDivider: fnZone.hasExplicitDivider,
      fnAnalysis: fnEngineResult || null,
      elements,
      relations,
      tables,
      figures,
      rules,
      rawText: rawPageText,
      warnings
    };

    // توليد جميع صيغ الإخراج الخمس + تيار TTS النقي
    doc.formattedText = renderDocumentAs(doc, 'text');
    doc.markdown = renderDocumentAs(doc, 'markdown');
    doc.html = renderDocumentAs(doc, 'html');
    doc.ttsBodyText = buildTtsSafeBodyText(doc);
    return doc;
  }

  /* ---------- 7) مخرجات الاستخراج المتعددة (5 صيغ) + تيار TTS النقي ---------- */

  function extractDocFootnotesForTts(doc, ordered, cleanText) {
    const grouped = Array.isArray(doc?.fnAnalysis?.items)
      ? doc.fnAnalysis.items.filter(it => it && !it.isMarginal && String(it.text || it.rawText || '').trim())
      : [];
    if (grouped.length) {
      return grouped
        .map(it => String(it.text || it.rawText || '').replace(/\s*\*\*\*\s*/g, ' — ').trim())
        .filter(Boolean);
    }
    return ordered
      .filter(e => e.type === ELEMENT_TYPES.FOOTNOTE && String(e.text || '').trim())
      .map(cleanText)
      .filter(Boolean);
  }

  function buildTtsSafeBodyText(doc, opts) {
    if (!doc || !Array.isArray(doc.elements)) return '';
    const o = Object.assign({
      readBody: true,
      readHeadings: true,
      readFootnotes: false,
      footnotesOnly: false,
      readTables: false,
      skipPageNumbers: true,
      skipFigureText: true,
      readingOrder: 'logical' // 'logical' | 'body_then_footnotes'
    }, opts || {});

    const ordered = doc.elements.slice().sort((a, b) => a.readingOrder - b.readingOrder);
    const tblMap = new Map((doc.tables || []).map(t => [t.tableId, t]));
    const cleanText = (el) => {
      if (el.type === ELEMENT_TYPES.TABLE && tblMap.has(el.id)) {
        const t = tblMap.get(el.id);
        return (t.allRows || t.rows || []).map(r => r.filter(Boolean).join('، ')).filter(Boolean).join('. ');
      }
      return String(el.text || '').replace(/\s*\*\*\*\s*/g, ' — ').trim();
    };

    if (o.footnotesOnly) {
      return extractDocFootnotesForTts(doc, ordered, cleanText).join('\n');
    }

    const allowed = new Set();
    if (o.readBody) {
      allowed.add(ELEMENT_TYPES.PARAGRAPH);
      allowed.add(ELEMENT_TYPES.MAIN_TEXT);
      allowed.add(ELEMENT_TYPES.QUOTE);
      allowed.add(ELEMENT_TYPES.POETRY);
    }
    if (o.readHeadings) allowed.add(ELEMENT_TYPES.HEADING);
    if (o.readTables) allowed.add(ELEMENT_TYPES.TABLE);
    if (!o.skipPageNumbers) allowed.add(ELEMENT_TYPES.PAGE_NUMBER);
    if (!o.skipFigureText) allowed.add(ELEMENT_TYPES.CAPTION);

    const mainParts = ordered
      .filter(e => allowed.has(e.type) && String(e.text || '').trim())
      .map(cleanText)
      .filter(Boolean);

    if (o.readFootnotes) {
      const fnParts = extractDocFootnotesForTts(doc, ordered, cleanText);
      if (fnParts.length) {
        if (o.readingOrder === 'body_then_footnotes' || o.readingOrder === 'logical') {
          return mainParts.concat(['الحواشي:'], fnParts).join('\n');
        }
        return mainParts.concat(fnParts).join('\n');
      }
    }
    return mainParts.join('\n');
  }

  function renderDocumentAs(doc, format) {
    if (!doc) return '';
    const fmt = String(format || 'text').toLowerCase();
    if (fmt === 'raw') return String(doc.rawText || '');
    if (fmt === 'json') return JSON.stringify(doc, null, 2);

    const ordered = (doc.elements || []).slice().sort((a, b) => a.readingOrder - b.readingOrder);
    const bodyEls = ordered.filter(e => [
      ELEMENT_TYPES.HEADING, ELEMENT_TYPES.PARAGRAPH, ELEMENT_TYPES.MAIN_TEXT,
      ELEMENT_TYPES.QUOTE, ELEMENT_TYPES.POETRY, ELEMENT_TYPES.EQUATION,
      ELEMENT_TYPES.IMAGE, ELEMENT_TYPES.FIGURE, ELEMENT_TYPES.DIAGRAM, ELEMENT_TYPES.TABLE
    ].includes(e.type));
    const fnEls = ordered.filter(e => e.type === ELEMENT_TYPES.FOOTNOTE);
    const marginEls = ordered.filter(e => e.type === ELEMENT_TYPES.MARGINAL_NOTE);
    const headers = ordered.filter(e => e.type === ELEMENT_TYPES.HEADER);
    const tblMap = new Map((doc.tables || []).map(t => [t.tableId, t]));
    const figMap = new Map((doc.figures || []).map(f => [f.figureId, f]));

    if (fmt === 'html') {
      const parts = [`<article class="ocr-doc" dir="rtl" data-page="${doc.pageNo}">`];
      if (headers.length) parts.push(`<header class="ocr-doc-hdr">${headers.map(h => escHtml(h.text)).join(' · ')}</header>`);
      parts.push('<section class="ocr-doc-body">');
      for (const el of bodyEls) {
        if (el.type === ELEMENT_TYPES.HEADING) parts.push(`<h2>${escHtml(el.text)}</h2>`);
        else if (el.type === ELEMENT_TYPES.QUOTE) parts.push(`<blockquote>${escHtml(el.text)}</blockquote>`);
        else if (el.type === ELEMENT_TYPES.POETRY) parts.push(`<div class="ocr-poetry">${escHtml(el.text).replace(/\n/g, '<br>')}</div>`);
        else if (el.type === ELEMENT_TYPES.EQUATION) parts.push(`<div class="ocr-eq" dir="ltr">${escHtml(el.text)}</div>`);
        else if (el.type === ELEMENT_TYPES.TABLE && tblMap.has(el.id)) parts.push(tblMap.get(el.id).html);
        else if (figMap.has(el.id)) {
          const fg = figMap.get(el.id);
          const lbl = fg.elementType === ELEMENT_TYPES.DIAGRAM ? 'مخطط' : 'صورة';
          parts.push(`<figure class="ocr-fig" data-figure-id="${escHtml(fg.figureId)}"><div class="ocr-fig-mark">[${lbl}: ${escHtml(fg.figureId)}]</div>${fg.captionText ? `<figcaption>${escHtml(fg.captionText)}</figcaption>` : ''}</figure>`);
        } else parts.push(`<p>${escHtml(el.text)}</p>`);
      }
      parts.push('</section>');
      if (marginEls.length) {
        parts.push('<aside class="ocr-doc-margins"><h4>الهوامش الجانبية</h4>' + marginEls.map(m => `<p>${escHtml(m.text)}</p>`).join('') + '</aside>');
      }
      if (fnEls.length) {
        parts.push('<footer class="ocr-doc-footnotes"><h4>الحواشي</h4><ol>' + fnEls.map(f => `<li>${escHtml(f.text)}</li>`).join('') + '</ol></footer>');
      }
      parts.push('</article>');
      return parts.join('\n');
    }

    if (fmt === 'markdown' || fmt === 'md') {
      const lines = [];
      if (headers.length) {
        lines.push(`> [عنوان الصفحة] ${headers.map(h => h.text).join(' · ')}`);
        lines.push('');
      }
      for (const el of bodyEls) {
        if (el.type === ELEMENT_TYPES.HEADING) lines.push(`### ${el.text}`, '');
        else if (el.type === ELEMENT_TYPES.QUOTE) lines.push(`> ${el.text}`, '');
        else if (el.type === ELEMENT_TYPES.POETRY) lines.push(`> ${el.text.replace(/\n/g, '\n> ')}`, '');
        else if (el.type === ELEMENT_TYPES.EQUATION) lines.push(`\`${el.text}\``, '');
        else if (el.type === ELEMENT_TYPES.TABLE && tblMap.has(el.id)) {
          const tbl = tblMap.get(el.id);
          lines.push(`[جدول: ${tbl.tableId}]`, tbl.markdown, '');
        } else if (figMap.has(el.id)) {
          const fg = figMap.get(el.id);
          const lbl = fg.elementType === ELEMENT_TYPES.DIAGRAM ? 'مخطط' : 'صورة';
          lines.push(`[${lbl}: ${fg.figureId}]` + (fg.captionText ? ` — ${fg.captionText}` : ''), '');
        } else {
          lines.push(el.text, '');
        }
      }
      if (marginEls.length) {
        lines.push('#### الهوامش الجانبية');
        marginEls.forEach(m => lines.push(`- ${m.text}`));
        lines.push('');
      }
      if (fnEls.length) {
        lines.push('#### الحواشي');
        fnEls.forEach(f => lines.push(f.text));
        lines.push('');
      }
      return lines.join('\n').trim() + '\n';
    }

    // default: 'text' (النص المنسق للقراءة)
    const out = [];
    if (headers.length) out.push(`[عنوان الصفحة] ${headers.map(h => h.text).join(' · ')}`);
    out.push('[المتن]');
    for (const el of bodyEls) {
      if (el.type === ELEMENT_TYPES.TABLE && tblMap.has(el.id)) {
        out.push(`[جدول: ${el.id}]`);
      } else if (figMap.has(el.id)) {
        const fg = figMap.get(el.id);
        const lbl = fg.elementType === ELEMENT_TYPES.DIAGRAM ? 'مخطط' : 'صورة';
        out.push(`[${lbl}: ${fg.figureId}]${fg.captionText ? ` (${fg.captionText})` : ''}`);
      } else {
        out.push(el.text);
      }
    }
    if (marginEls.length) {
      out.push('', '[الهوامش الجانبية]');
      marginEls.forEach(m => out.push(m.text));
    }
    if (fnEls.length) {
      out.push('', '[الحواشي]');
      fnEls.forEach(f => out.push(f.text));
    }
    return out.join('\n').trim();
  }

  /* ---------- 8) مقاييس التقييم البنيوي (Ground Truth vs Prediction) ---------- */

  function tokenizeWords(s) {
    const n = normalizeForTokenMatch(s);
    return n ? n.split(/\s+/).filter(Boolean) : [];
  }

  function pairwiseOrderAccuracy(gtOrderIds, predOrderIds) {
    const pos = new Map();
    predOrderIds.forEach((id, i) => pos.set(id, i));
    let total = 0;
    let concordant = 0;
    for (let i = 0; i < gtOrderIds.length; i++) {
      for (let j = i + 1; j < gtOrderIds.length; j++) {
        const a = pos.get(gtOrderIds[i]);
        const b = pos.get(gtOrderIds[j]);
        if (a === undefined || b === undefined) continue;
        total++;
        if (a < b) concordant++;
      }
    }
    return total ? concordant / total : 1;
  }

  function f1OfSets(gtSet, predSet) {
    let tp = 0;
    for (const x of predSet) if (gtSet.has(x)) tp++;
    const p = predSet.size ? tp / predSet.size : (gtSet.size ? 0 : 1);
    const r = gtSet.size ? tp / gtSet.size : 1;
    const f1 = (p + r) ? (2 * p * r) / (p + r) : 0;
    return { precision: p, recall: r, f1 };
  }

  function evaluateDocumentPrediction(gt, predDoc) {
    const gtTypeMap = new Map(); // id -> type
    for (const [id, t] of Object.entries(gt.elementTypes || {})) gtTypeMap.set(id, t);

    const predTypeMap = new Map();
    for (const el of (predDoc.elements || [])) predTypeMap.set(el.id, el.type);

    // 1. دقة تصنيف التخطيط العام
    let layoutCorrect = 0;
    let layoutTotal = 0;
    for (const [id, gtType] of gtTypeMap.entries()) {
      layoutTotal++;
      if (predTypeMap.get(id) === gtType) layoutCorrect++;
    }
    const layoutPrecision = layoutTotal ? layoutCorrect / layoutTotal : 1;
    const layoutRecall = layoutTotal ? layoutCorrect / layoutTotal : 1;

    // 2. Main vs Footnote (+ marginal_note) F1
    const gtFn = new Set([...gtTypeMap.entries()].filter(([, t]) => t === 'footnote' || t === 'marginal_note').map(([id]) => id));
    const predFn = new Set([...predTypeMap.entries()].filter(([, t]) => t === 'footnote' || t === 'marginal_note').map(([id]) => id));
    const mainVsFootnote = f1OfSets(gtFn, predFn);

    // 3. دقة ربط الحواشي بالإحالات
    const gtLinks = Array.isArray(gt.footnoteLinks) ? gt.footnoteLinks : [];
    let linkHits = 0;
    for (const gl of gtLinks) {
      if ((predDoc.relations || []).some(r => r.type === 'footnote_of' && r.fromId === gl.from && r.toId === gl.to)) linkHits++;
    }
    const footnoteLinkAccuracy = gtLinks.length ? linkHits / gtLinks.length : 1;

    // 4. دقة ترتيب القراءة (Pairwise Kendall-like)
    const predBodyOrder = (predDoc.elements || [])
      .slice()
      .sort((a, b) => a.readingOrder - b.readingOrder)
      .map(e => e.id);
    const readingOrderAccuracy = pairwiseOrderAccuracy(gt.readingOrder || [], predBodyOrder);

    // 5. عزل الصور وعدم تسريب نصها الداخلي إلى المتن أو TTS
    const forbiddenTokens = (gt.figureInternalTokens || []).map(normalizeForMatch).filter(Boolean);
    const bodyAndTts = normalizeForMatch((predDoc.ttsBodyText || '') + ' ' + (predDoc.formattedText || '').split('[الحواشي]')[0]);
    const leaked = forbiddenTokens.filter(tok => tok && bodyAndTts.includes(tok));
    const figureNonLeakageRate = forbiddenTokens.length ? 1 - (leaked.length / forbiddenTokens.length) : 1;

    // 6. ربط التعليقات بالصور/الجداول
    const gtCaps = Array.isArray(gt.captionLinks) ? gt.captionLinks : [];
    let capHits = 0;
    for (const gc of gtCaps) {
      if ((predDoc.relations || []).some(r => r.type === 'caption_of' && r.fromId === gc.from && r.toId === gc.to)) capHits++;
    }
    const captionAssociationAccuracy = gtCaps.length ? capHits / gtCaps.length : 1;

    // 7. دقة بنية الجداول (عدد الصفوف والأعمدة ومحاذاة الخلايا)
    const gtTables = Array.isArray(gt.tables) ? gt.tables : [];
    let tableScoreSum = 0;
    for (const gtT of gtTables) {
      const pT = (predDoc.tables || [])[0];
      if (!pT) continue;
      const rowOk = pT.rowCount === gtT.rowCount ? 1 : Math.max(0, 1 - Math.abs(pT.rowCount - gtT.rowCount) / Math.max(1, gtT.rowCount));
      const colOk = pT.colCount === gtT.colCount ? 1 : Math.max(0, 1 - Math.abs(pT.colCount - gtT.colCount) / Math.max(1, gtT.colCount));
      const flatPred = normalizeForMatch((pT.allRows || []).map(r => r.join(' ')).join(' '));
      const gtCells = (gtT.sampleCells || []).map(normalizeForMatch).filter(Boolean);
      const cellOk = gtCells.length ? gtCells.filter(c => flatPred.includes(c)).length / gtCells.length : 1;
      tableScoreSum += (rowOk * 0.3 + colOk * 0.3 + cellOk * 0.4);
    }
    const tableStructureAccuracy = gtTables.length ? tableScoreSum / gtTables.length : 1;

    // 8. حفظ المحتوى / الفقد / التكرار
    const gtWords = tokenizeWords(gt.expectedPreservedText || '');
    const predWords = tokenizeWords((predDoc.formattedText || '') + ' ' + (predDoc.tables || []).map(t => t.markdown).join(' '));
    const predBag = new Map();
    for (const w of predWords) predBag.set(w, (predBag.get(w) || 0) + 1);
    let kept = 0;
    const missingBag = new Map();
    for (const w of gtWords) {
      const c = predBag.get(w) || 0;
      if (c > 0) { kept++; predBag.set(w, c - 1); }
      else missingBag.set(w, (missingBag.get(w) || 0) + 1);
    }
    const contentPreservation = gtWords.length ? kept / gtWords.length : 1;
    const missingRate = 1 - contentPreservation;
    const rawBodyCounts = new Map();
    let dupes = 0;
    const allMainIds = (predDoc.elements || []).map(e => e.id);
    const seenIds = new Set();
    for (const id of allMainIds) {
      if (seenIds.has(id)) dupes++;
      seenIds.add(id);
    }
    void rawBodyCounts;
    const duplicateRate = allMainIds.length ? dupes / allMainIds.length : 0;

    // 9. نقاء تيار TTS (عدم وجود نص صور/جداول/حواشٍ/أرقام صفحات)
    const ttsNorm = normalizeForMatch(predDoc.ttsBodyText || '');
    const ttsForbidden = (gt.ttsForbiddenTokens || []).map(normalizeForMatch).filter(Boolean);
    const ttsLeaks = ttsForbidden.filter(t => t && ttsNorm.includes(t));
    const ttsPurityRate = ttsForbidden.length ? 1 - (ttsLeaks.length / ttsForbidden.length) : 1;

    const structuralFidelity = (
      layoutPrecision * 0.2 +
      mainVsFootnote.f1 * 0.15 +
      footnoteLinkAccuracy * 0.1 +
      readingOrderAccuracy * 0.15 +
      figureNonLeakageRate * 0.15 +
      tableStructureAccuracy * 0.15 +
      ttsPurityRate * 0.1
    );

    return {
      layoutPrecision,
      layoutRecall,
      mainVsFootnoteF1: mainVsFootnote.f1,
      footnoteLinkAccuracy,
      readingOrderAccuracy,
      tableStructureAccuracy,
      figureNonLeakageRate,
      captionAssociationAccuracy,
      contentPreservation,
      missingRate,
      duplicateRate,
      ttsPurityRate,
      structuralFidelity
    };
  }

  const api = {
    SCHEMA_VERSION,
    ELEMENT_TYPES,
    ELEMENT_LABELS_AR,
    FIGURE_SUBTYPE_LABELS_AR,
    RELATION_TYPES,
    // Pure builders & analyzers
    classifyMarginChrome,
    detectGeometricFootnoteZone,
    detectMarginalNoteIds,
    isLikelyPoetryCoupletGroup,
    clusterTableColumnsRtl,
    buildTableModel,
    serializeTableMarkdown,
    serializeTableHtml,
    orderElementsXyCutPlusPlusRtl,
    buildPageDocument,
    buildTtsSafeBodyText,
    renderDocumentAs,
    evaluateDocumentPrediction
  };

  root.MaktabatunaDocModel = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
