#!/usr/bin/env node
/**
 * مجموعة التقييم الواقعية لمنظومة فهم المستندات العربية — Arabic Document Intelligence v3
 *
 * تقيس أداء 18 حالة عربية ممثِّلة للواقع (حديث، تراثي، حواشٍ متعددة، صور/مخططات بنص داخلي،
 * جداول مسطّرة وبلا خطوط، جدول كبير > 14 صفاً، أبيات شعرية، أعمدة L-shape، تشكيل وقرآن،
 * معادلات، رؤوس/أرقام صفحات، امتداد حاشية عبر صفحتين، إطار زخرفي، جدول منخفض الثقة)
 * وتقارن القياس الفعلي قبل التطوير (v2 مسطّح) وبعد التطوير (v3 مهيكل) عبر 13 مقياساً.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { performance } from 'node:perf_hooks';

const rootDir = process.cwd();

function loadClassicScript(relPath) {
  const full = path.join(rootDir, relPath);
  const code = fs.readFileSync(full, 'utf8');
  vm.runInThisContext(code, { filename: full });
}

// تحميل المحركين الحقيقيين (بدون أي محاكاة)
loadClassicScript('public/maktabatuna/js/19-footnote-engine.js');
loadClassicScript('public/maktabatuna/js/23-ocr-document-model.js');
loadClassicScript('public/maktabatuna/js/22-ocr-coordinator.js');

const Fn = globalThis.MaktabatunaFootnoteEngine;
const Doc = globalThis.MaktabatunaDocModel;
const Ocr = globalThis.MaktabatunaOcr;

assert.ok(Fn?.analyzeStructuredPage, 'MaktabatunaFootnoteEngine.analyzeStructuredPage missing');
assert.ok(Doc?.buildPageDocument, 'MaktabatunaDocModel.buildPageDocument missing');
assert.ok(Ocr?.buildOcrExportText, 'MaktabatunaOcr.buildOcrExportText missing');

function buildFlatV2Baseline(page) {
  const lines = (page.lines || []).slice().sort((a, b) => a.y0 - b.y0 || b.x1 - a.x1);
  const elements = lines.map((ln, idx) => ({
    id: ln.id,
    type: 'paragraph',
    pageNo: page.pageNo || 1,
    box: { x0: ln.x0, y0: ln.y0, x1: ln.x1, y1: ln.y1 },
    text: ln.text,
    rawText: ln.text,
    readingOrder: idx,
    confidence: ln.confidence ?? 0.9
  }));
  const flat = lines.map(l => l.text).join('\n');
  return {
    schemaVersion: 2,
    elements,
    relations: [],
    tables: [],
    figures: [],
    formattedText: flat,
    markdown: flat,
    html: `<pre>${flat}</pre>`,
    rawText: flat,
    ttsBodyText: flat
  };
}

// مصفوفة الحالات الـ 18 الواقعية
const CASES = [
  // 1. صفحة مطبوعة حديثة نظيفة مع عنوان وفقرتين ورقم صفحة
  {
    id: '01_modern_clean',
    label: 'مطبوعة حديثة نظيفة + عنوان + رقم صفحة',
    input: {
      pageNo: 12, imageWidth: 1000, imageHeight: 1400,
      lines: [
        { id: 'h1', text: 'فقه المعاملات المعاصرة', x0: 300, y0: 40, x1: 700, y1: 68, confidence: 0.96 },
        { id: 't1', text: 'الباب الأول: مدخل إلى نظرية العقد', x0: 250, y0: 140, x1: 880, y1: 184, confidence: 0.97 },
        { id: 'p1', text: 'يقوم العقد في الفقه الإسلامي على تراضي المتعاقدين ووضوح المعقود عليه.', x0: 120, y0: 220, x1: 880, y1: 248, confidence: 0.95 },
        { id: 'p2', text: 'وتشترط المذاهب الفقهية خلو الصيغة من الغرر والجهالة الفاحشة.', x0: 120, y0: 270, x1: 880, y1: 298, confidence: 0.94 },
        { id: 'pg1', text: '١٢', x0: 470, y0: 1320, x1: 530, y1: 1350, confidence: 0.98 }
      ]
    },
    gt: {
      elementTypes: { h1: 'header', t1: 'heading', p1: 'paragraph', p2: 'paragraph', pg1: 'page_number' },
      readingOrder: ['h1', 't1', 'p1', 'p2', 'pg1'],
      expectedPreservedText: 'الباب الأول مدخل إلى نظرية العقد يقوم العقد في الفقه الإسلامي على تراضي المتعاقدين وتشترط المذاهب',
      ttsForbiddenTokens: ['فقه المعاملات المعاصرة', '١٢']
    }
  },
  // 2. حواشٍ سفلية مع خط فاصل صريح وربط مرجعي
  {
    id: '02_footnotes_divider',
    label: 'حاشية سفلية بفاصل صريح + ربط مرجعي',
    input: {
      pageNo: 15, imageWidth: 1000, imageHeight: 1400,
      rules: [{ x0: 620, y0: 1010, x1: 890, y1: 1014, isHorizontal: true, role: 'footnote_divider' }],
      lines: [
        { id: 'b1', text: 'ذهب الجمهور إلى اشتراط الإيجاب والقبول في مجلس العقد¹.', x0: 120, y0: 200, x1: 880, y1: 230, confidence: 0.95 },
        { id: 'b2', text: 'وخالف بعض الفقهاء في عقود التبرعات².', x0: 120, y0: 260, x1: 880, y1: 290, confidence: 0.94 },
        { id: 'f1', text: '(١) انظر: المغني لابن قدامة، ج٤ ص١٢٠.', x0: 120, y0: 1040, x1: 880, y1: 1062, confidence: 0.92 },
        { id: 'f2', text: '(٢) راجع: المحلى لابن حزم، ج٨ ص٤٥.', x0: 120, y0: 1085, x1: 880, y1: 1107, confidence: 0.91 }
      ]
    },
    gt: {
      elementTypes: { b1: 'paragraph', b2: 'paragraph', f1: 'footnote', f2: 'footnote' },
      footnoteLinks: [{ from: 'f1', to: 'b1' }, { from: 'f2', to: 'b2' }],
      readingOrder: ['b1', 'b2', 'f1', 'f2'],
      expectedPreservedText: 'ذهب الجمهور إلى اشتراط الإيجاب والقبول انظر المغني لابن قدامة راجع المحلى لابن حزم',
      ttsForbiddenTokens: ['المغني لابن قدامة', 'المحلى لابن حزم']
    }
  },
  // 3. حاشية سفلية بلا خط فاصل (فجوة عمودية + خط أصغر + دلالة مرجعية)
  {
    id: '03_footnotes_no_divider',
    label: 'حاشية سفلية بدون خط فاصل',
    input: {
      pageNo: 18, imageWidth: 1000, imageHeight: 1400,
      lines: [
        { id: 'b1', text: 'إن الأصل في الأشياء الإباحة حتى يقوم دليل التحريم(١).', x0: 120, y0: 220, x1: 880, y1: 252, confidence: 0.95 },
        { id: 'b2', text: 'وهذه قاعدة أصولية متفق عليها بين أكثر الأئمة.', x0: 120, y0: 280, x1: 880, y1: 312, confidence: 0.95 },
        { id: 'f1', text: '(١) الأشباه والنظائر للسيوطي، ص٦٠، دار الكتب العلمية.', x0: 120, y0: 1080, x1: 880, y1: 1102, confidence: 0.92 }
      ]
    },
    gt: {
      elementTypes: { b1: 'paragraph', b2: 'paragraph', f1: 'footnote' },
      footnoteLinks: [{ from: 'f1', to: 'b1' }],
      readingOrder: ['b1', 'b2', 'f1'],
      expectedPreservedText: 'الأصل في الأشياء الإباحة قاعدة أصولية الأشباه والنظائر للسيوطي',
      ttsForbiddenTokens: ['الأشباه والنظائر للسيوطي']
    }
  },
  // 4. فجوة ضيقة جداً مع خط فاصل رقيق (خطر الانفصال الكاذب في v2)
  {
    id: '04_footnotes_narrow_gap',
    label: 'حاشية بفجوة ضيقة + خط فاصل رقيق',
    input: {
      pageNo: 21, imageWidth: 1000, imageHeight: 1400,
      rules: [{ x0: 660, y0: 938, x1: 890, y1: 941, isHorizontal: true, role: 'footnote_divider' }],
      lines: [
        { id: 'b1', text: 'ومما يلحق بهذا الباب مسألة خيار المجلس(١).', x0: 120, y0: 880, x1: 880, y1: 912, confidence: 0.94 },
        { id: 'f1', text: '(١) أخرجه البخاري في كتاب البيوع، حديث رقم ٢٠٧٩.', x0: 120, y0: 958, x1: 880, y1: 980, confidence: 0.93 }
      ]
    },
    gt: {
      elementTypes: { b1: 'paragraph', f1: 'footnote' },
      footnoteLinks: [{ from: 'f1', to: 'b1' }],
      readingOrder: ['b1', 'f1'],
      expectedPreservedText: 'خيار المجلس أخرجه البخاري كتاب البيوع',
      ttsForbiddenTokens: ['أخرجه البخاري']
    }
  },
  // 5. كتاب تراثي: متن + حاشية جانبية (يمين) + حاشية سفلية
  {
    id: '05_turath_marginalia',
    label: 'تراثي: متن + حاشية جانبية + حاشية سفلية',
    input: {
      pageNo: 42, imageWidth: 1000, imageHeight: 1400,
      rules: [{ x0: 600, y0: 1050, x1: 820, y1: 1053, isHorizontal: true, role: 'footnote_divider' }],
      lines: [
        { id: 'm1', text: 'النية شرط لصحة الطهارة عند الشافعي.', x0: 250, y0: 200, x1: 790, y1: 232, confidence: 0.93 },
        { id: 'm2', text: 'ولا تجب عند الحنفية في الوضوء.', x0: 250, y0: 260, x1: 790, y1: 292, confidence: 0.92 },
        { id: 'mn1', text: 'حاشية: قوله النية أي القصد المقارن للفعل.', x0: 825, y0: 215, x1: 970, y1: 235, confidence: 0.89 },
        { id: 'mn2', text: 'ونقله في شرح المهذب.', x0: 825, y0: 255, x1: 970, y1: 275, confidence: 0.88 },
        { id: 'f1', text: '(١) المجموع للنووي، ج١ ص٣١٠.', x0: 250, y0: 1080, x1: 790, y1: 1102, confidence: 0.91 }
      ]
    },
    gt: {
      elementTypes: { m1: 'paragraph', m2: 'paragraph', mn1: 'marginal_note', mn2: 'marginal_note', f1: 'footnote' },
      readingOrder: ['m1', 'm2', 'f1', 'mn1', 'mn2'],
      expectedPreservedText: 'النية شرط لصحة الطهارة حاشية قوله النية المجموع للنووي',
      ttsForbiddenTokens: ['شرح المهذب', 'المجموع للنووي']
    }
  },
  // 6. عمودان RTL مع عنوان عريض عابر للعمودين (L-shape XY-Cut++)
  {
    id: '06_two_col_l_shape',
    label: 'عمودان RTL + عنوان عريض (XY-Cut++)',
    input: {
      pageNo: 7, imageWidth: 1000, imageHeight: 1400,
      lines: [
        { id: 'sp', text: 'دراسة مقارنة بين المناهج النقدية', x0: 120, y0: 120, x1: 880, y1: 168, confidence: 0.96 },
        { id: 'r1', text: 'الفقرة الأولى في العمود الأيمن تبدأ هنا.', x0: 530, y0: 220, x1: 890, y1: 248, confidence: 0.94 },
        { id: 'r2', text: 'وتستمر الفقرة الثانية في نفس العمود الأيمن.', x0: 530, y0: 270, x1: 890, y1: 298, confidence: 0.94 },
        { id: 'l1', text: 'الفقرة الثالثة في العمود الأيسر تتلو الأيمن.', x0: 110, y0: 220, x1: 470, y1: 248, confidence: 0.94 },
        { id: 'l2', text: 'وتختم الدراسة في أسفل العمود الأيسر.', x0: 110, y0: 270, x1: 470, y1: 298, confidence: 0.93 }
      ]
    },
    gt: {
      elementTypes: { sp: 'heading', r1: 'paragraph', r2: 'paragraph', l1: 'paragraph', l2: 'paragraph' },
      readingOrder: ['sp', 'r1', 'r2', 'l1', 'l2'],
      expectedPreservedText: 'دراسة مقارنة العمود الأيمن العمود الأيسر'
    }
  },
  // 7. صورة وسط الصفحة مع نص داخلي وتعليق أسفلها (منع تسريب نص الصورة!)
  {
    id: '07_figure_with_internal_text',
    label: 'صورة وسط النص + نص داخلي + تعليق',
    input: {
      pageNo: 30, imageWidth: 1000, imageHeight: 1400,
      figures: [{ id: 'fig_1', elementType: 'figure', subtype: 'photo', x0: 200, y0: 360, x1: 800, y1: 720, confidence: 0.93 }],
      lines: [
        { id: 'p1', text: 'يوضّح الشكل الآتي توزيع المخطوطات في المكتبة الوقفية.', x0: 120, y0: 200, x1: 880, y1: 230, confidence: 0.95 },
        { id: 'in1', text: 'ختم دار الكتب ١٣٤٢', x0: 380, y0: 470, x1: 620, y1: 495, confidence: 0.72 },
        { id: 'in2', text: 'رقم الحفظ ٨٨١٠', x0: 410, y0: 540, x1: 590, y1: 565, confidence: 0.7 },
        { id: 'cap1', text: 'شكل (١): صورة من الصفحة الأولى للمخطوطة المحفوظة.', x0: 200, y0: 740, x1: 800, y1: 764, confidence: 0.94 },
        { id: 'p2', text: 'ويتبين من دراسة النسخة أن الناسخ أتمها في القرن الثامن.', x0: 120, y0: 820, x1: 880, y1: 850, confidence: 0.95 }
      ]
    },
    gt: {
      elementTypes: { p1: 'paragraph', fig_1: 'figure', cap1: 'caption', p2: 'paragraph' },
      captionLinks: [{ from: 'cap1', to: 'fig_1' }],
      figureInternalTokens: ['ختم دار الكتب', 'رقم الحفظ ٨٨١٠'],
      readingOrder: ['p1', 'fig_1', 'cap1', 'p2'],
      expectedPreservedText: 'توزيع المخطوطات صورة من الصفحة الأولى القرن الثامن',
      ttsForbiddenTokens: ['ختم دار الكتب', 'رقم الحفظ']
    }
  },
  // 8. مخطط انسيابي ثنائي اللغة (عربي/إنجليزي) + تعليق
  {
    id: '08_diagram_bilingual',
    label: 'مخطط علمي ثنائي اللغة + تعليق',
    input: {
      pageNo: 55, imageWidth: 1000, imageHeight: 1400,
      figures: [{ id: 'diag_1', elementType: 'diagram', subtype: 'flowchart', x0: 180, y0: 340, x1: 820, y1: 760, confidence: 0.9 }],
      lines: [
        { id: 'p1', text: 'يمر تحليل البيانات بالمراحل المبيّنة في المخطط التالي.', x0: 120, y0: 220, x1: 880, y1: 250, confidence: 0.95 },
        { id: 'di1', text: 'Input Stage المدخلات', x0: 340, y0: 410, x1: 660, y1: 438, confidence: 0.8 },
        { id: 'di2', text: 'ONNX Inference الاستدلال', x0: 340, y0: 540, x1: 660, y1: 568, confidence: 0.81 },
        { id: 'di3', text: 'Output المخرجات', x0: 340, y0: 660, x1: 660, y1: 688, confidence: 0.82 },
        { id: 'cap1', text: 'مخطط (٢): تدفق معالجة الصفحات العربية.', x0: 190, y0: 780, x1: 810, y1: 804, confidence: 0.94 },
        { id: 'p2', text: 'وبعد الانتهاء تُحفظ العناصر في قاعدة البيانات المستقلة.', x0: 120, y0: 850, x1: 880, y1: 880, confidence: 0.95 }
      ]
    },
    gt: {
      elementTypes: { p1: 'paragraph', diag_1: 'diagram', cap1: 'caption', p2: 'paragraph' },
      captionLinks: [{ from: 'cap1', to: 'diag_1' }],
      figureInternalTokens: ['Input Stage', 'ONNX Inference', 'Output المخرجات'],
      readingOrder: ['p1', 'diag_1', 'cap1', 'p2'],
      expectedPreservedText: 'تحليل البيانات تدفق معالجة الصفحات قاعدة البيانات المستقلة',
      ttsForbiddenTokens: ['Input Stage', 'ONNX Inference', 'Output']
    }
  },
  // 9. جدول مسطّر 3 أعمدة RTL (رؤوس + صفوف)
  {
    id: '09_wired_table_rtl',
    label: 'جدول مسطّر 3 أعمدة RTL',
    input: {
      pageNo: 61, imageWidth: 1000, imageHeight: 1400,
      rules: [
        { x0: 150, y0: 360, x1: 850, y1: 364, isHorizontal: true, role: 'table_grid' },
        { x0: 150, y0: 420, x1: 850, y1: 424, isHorizontal: true, role: 'table_grid' },
        { x0: 150, y0: 480, x1: 850, y1: 484, isHorizontal: true, role: 'table_grid' },
        { x0: 150, y0: 540, x1: 850, y1: 544, isHorizontal: true, role: 'table_grid' },
        { x0: 150, y0: 360, x1: 154, y1: 544, isHorizontal: false, role: 'table_grid' },
        { x0: 380, y0: 360, x1: 384, y1: 544, isHorizontal: false, role: 'table_grid' },
        { x0: 620, y0: 360, x1: 624, y1: 544, isHorizontal: false, role: 'table_grid' },
        { x0: 846, y0: 360, x1: 850, y1: 544, isHorizontal: false, role: 'table_grid' }
      ],
      lines: [
        { id: 'p1', text: 'يقارن الجدول الآتي بين ثلاثة نماذج للتعرف الضوئي:', x0: 150, y0: 240, x1: 850, y1: 270, confidence: 0.95 },
        { id: 'c00', text: 'النموذج', x0: 650, y0: 378, x1: 810, y1: 404, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.96 },
        { id: 'c01', text: 'الحجم', x0: 420, y0: 378, x1: 580, y1: 404, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.96 },
        { id: 'c02', text: 'الترخيص', x0: 180, y0: 378, x1: 350, y1: 404, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.96 },
        { id: 'c10', text: 'Waraqa v1', x0: 650, y0: 438, x1: 810, y1: 464, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.95 },
        { id: 'c11', text: '18.4 MB', x0: 420, y0: 438, x1: 580, y1: 464, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.95 },
        { id: 'c12', text: 'Apache-2.0', x0: 180, y0: 438, x1: 350, y1: 464, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.95 },
        { id: 'c20', text: 'SLANet+', x0: 650, y0: 498, x1: 810, y1: 524, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.94 },
        { id: 'c21', text: '7.8 MB', x0: 420, y0: 498, x1: 580, y1: 524, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.94 },
        { id: 'c22', text: 'Apache-2.0', x0: 180, y0: 498, x1: 350, y1: 524, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.94 }
      ]
    },
    gt: {
      elementTypes: { p1: 'paragraph', tbl_1: 'table' },
      tables: [{ rowCount: 3, colCount: 3, sampleCells: ['النموذج', 'الحجم', 'Waraqa', 'SLANet'] }],
      readingOrder: ['p1', 'tbl_1'],
      expectedPreservedText: 'يقارن الجدول النموذج الحجم الترخيص Waraqa SLANet',
      ttsForbiddenTokens: ['18.4 MB', '7.8 MB']
    }
  },
  // 10. جدول بلا خطوط (Wireless Table)
  {
    id: '10_wireless_table',
    label: 'جدول بلا خطوط (محاذاة عمودية)',
    input: {
      pageNo: 64, imageWidth: 1000, imageHeight: 1400,
      lines: [
        { id: 'p1', text: 'إحصاءات المصنفات حسب القرن الهجري:', x0: 150, y0: 240, x1: 850, y1: 270, confidence: 0.95 },
        { id: 'w00', text: 'القرن', x0: 680, y0: 350, x1: 830, y1: 376, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.94 },
        { id: 'w01', text: 'المصنف', x0: 420, y0: 350, x1: 590, y1: 376, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.94 },
        { id: 'w02', text: 'عدد المجلدات', x0: 160, y0: 350, x1: 330, y1: 376, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.94 },
        { id: 'w10', text: 'الثاني', x0: 680, y0: 400, x1: 830, y1: 426, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.92 },
        { id: 'w11', text: 'الرسالة', x0: 420, y0: 400, x1: 590, y1: 426, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.92 },
        { id: 'w12', text: 'مجلد واحد', x0: 160, y0: 400, x1: 330, y1: 426, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.92 },
        { id: 'w20', text: 'السادس', x0: 680, y0: 450, x1: 830, y1: 476, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.92 },
        { id: 'w21', text: 'المغني', x0: 420, y0: 450, x1: 590, y1: 476, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.92 },
        { id: 'w22', text: 'عشرة مجلدات', x0: 160, y0: 450, x1: 330, y1: 476, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.92 }
      ]
    },
    gt: {
      elementTypes: { p1: 'paragraph', tbl_1: 'table' },
      tables: [{ rowCount: 3, colCount: 3, sampleCells: ['القرن', 'المصنف', 'الرسالة', 'المغني'] }],
      readingOrder: ['p1', 'tbl_1'],
      expectedPreservedText: 'إحصاءات المصنفات الرسالة المغني'
    }
  },
  // 11. جدول كبير يتجاوز سقف 14 صفاً القديم (18 صفاً!)
  {
    id: '11_large_table_18rows',
    label: 'جدول كبير (18 صفاً — بدون سقف 14 صفاً)',
    input: {
      pageNo: 70, imageWidth: 1000, imageHeight: 1600,
      lines: Array.from({ length: 18 }).flatMap((_, r) => {
        const y = 160 + r * 62;
        return [
          { id: `lt_${r}_0`, text: r === 0 ? 'الرقم' : `${r}`, x0: 700, y0: y, x1: 840, y1: y + 26, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.95 },
          { id: `lt_${r}_1`, text: r === 0 ? 'المصطلح' : `مصطلح_${r}`, x0: 420, y0: y, x1: 620, y1: y + 26, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.94 },
          { id: `lt_${r}_2`, text: r === 0 ? 'المرجع' : `صفحة ${r * 10}`, x0: 160, y0: y, x1: 350, y1: y + 26, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.93 }
        ];
      })
    },
    gt: {
      elementTypes: { tbl_1: 'table' },
      tables: [{ rowCount: 18, colCount: 3, sampleCells: ['الرقم', 'المصطلح', 'مصطلح_17', 'صفحة 170'] }],
      readingOrder: ['tbl_1'],
      expectedPreservedText: 'الرقم المصطلح مصطلح_17'
    }
  },
  // 12. أبيات شعرية من شطرين (يجب ألا تُخلط مع الجداول!)
  {
    id: '12_poetry_couplets',
    label: 'أبيات شعرية من شطرين (مفصولة عن الجداول)',
    input: {
      pageNo: 88, imageWidth: 1000, imageHeight: 1400,
      lines: [
        { id: 'p1', text: 'وقد أنشد الشاعر قوله المشهور:', x0: 120, y0: 200, x1: 880, y1: 230, confidence: 0.95 },
        { id: 'v1r', text: 'عَلى قَدرِ أَهلِ العَزمِ تَأتي العَزائِمُ', x0: 530, y0: 300, x1: 860, y1: 328, regionType: 'poetry_candidate', regionId: 'poet_1', confidence: 0.93 },
        { id: 'v1l', text: 'وَتَأتي عَلى قَدرِ الكِرامِ المَكارِمُ', x0: 140, y0: 300, x1: 470, y1: 328, regionType: 'poetry_candidate', regionId: 'poet_1', confidence: 0.93 },
        { id: 'v2r', text: 'وَتَعظُمُ في عَينِ الصَغيرِ صِغارُها', x0: 530, y0: 350, x1: 860, y1: 378, regionType: 'poetry_candidate', regionId: 'poet_1', confidence: 0.93 },
        { id: 'v2l', text: 'وَتَصغُرُ في عَينِ العَظيمِ العَظائِمُ', x0: 140, y0: 350, x1: 470, y1: 378, regionType: 'poetry_candidate', regionId: 'poet_1', confidence: 0.93 }
      ]
    },
    gt: {
      elementTypes: { p1: 'paragraph', poetry_1: 'poetry' },
      readingOrder: ['p1', 'poetry_1'],
      expectedPreservedText: 'أنشد الشاعر أهل العزم الكرام المكارم'
    }
  },
  // 13. تشكيل كثيف وأقواس قرآنية ﴿...﴾
  {
    id: '13_diacritics_quran',
    label: 'تشكيل كثيف + آيات قرآنية ﴿...﴾',
    input: {
      pageNo: 91, imageWidth: 1000, imageHeight: 1400,
      lines: [
        { id: 'q1', text: 'قال تعالى: ﴿إِنَّمَا يَخْشَى اللَّهَ مِنْ عِبَادِهِ الْعُلَمَاءُ﴾', x0: 120, y0: 260, x1: 880, y1: 292, confidence: 0.96 },
        { id: 'p1', text: 'وَالْمُرَادُ بِالْعُلَمَاءِ الْعَارِفُونَ بِقَدْرِ اللَّهِ وَجَلَالِهِ.', x0: 120, y0: 320, x1: 880, y1: 352, confidence: 0.95 }
      ]
    },
    gt: {
      elementTypes: { q1: 'quote', p1: 'paragraph' },
      readingOrder: ['q1', 'p1'],
      expectedPreservedText: 'قال تعالى يخشى الله من عباده العلماء العارفون بقدر الله'
    }
  },
  // 14. نص عربي/إنجليزي مختلط + معادلة رياضية
  {
    id: '14_bilingual_equation',
    label: 'عربي/إنجليزي مختلط + معادلة رياضية',
    input: {
      pageNo: 102, imageWidth: 1000, imageHeight: 1400,
      lines: [
        { id: 'p1', text: 'يُعرَّف معامل F1-Score بأنه المتوسط التوافقي للدقة والاستدعاء.', x0: 120, y0: 240, x1: 880, y1: 270, confidence: 0.95 },
        { id: 'eq1', text: 'F1 = 2 * (P * R) / (P + R)', x0: 300, y0: 320, x1: 700, y1: 350, confidence: 0.91 },
        { id: 'p2', text: 'ويُستخدم هذا القياس في تقييم محركات OCR العربية.', x0: 120, y0: 400, x1: 880, y1: 430, confidence: 0.95 }
      ]
    },
    gt: {
      elementTypes: { p1: 'paragraph', eq1: 'equation', p2: 'paragraph' },
      readingOrder: ['p1', 'eq1', 'p2'],
      expectedPreservedText: 'المتوسط التوافقي للدقة والاستدعاء تقييم محركات OCR'
    }
  },
  // 15. رأس وتذييل ورقم صفحة (عزل عن TTS مع حفظها)
  {
    id: '15_chrome_header_footer',
    label: 'رأس + تذييل + رقم صفحة معزولة عن TTS',
    input: {
      pageNo: 108, imageWidth: 1000, imageHeight: 1400,
      lines: [
        { id: 'h1', text: 'الرسالة في أصول الفقه', x0: 300, y0: 35, x1: 700, y1: 62, confidence: 0.97 },
        { id: 'p1', text: 'البيان اسم جامع لمعان مجتمعة الأصول متشعبة الفروع.', x0: 120, y0: 220, x1: 880, y1: 252, confidence: 0.96 },
        { id: 'ft1', text: 'دار التراث العربي — الطبعة المحققة', x0: 280, y0: 1320, x1: 720, y1: 1344, confidence: 0.92 },
        { id: 'pg1', text: '108', x0: 470, y0: 1352, x1: 530, y1: 1378, confidence: 0.98 }
      ]
    },
    gt: {
      elementTypes: { h1: 'header', p1: 'paragraph', ft1: 'footer', pg1: 'page_number' },
      readingOrder: ['h1', 'p1', 'ft1', 'pg1'],
      expectedPreservedText: 'البيان اسم جامع لمعان مجتمعة الأصول',
      ttsForbiddenTokens: ['دار التراث العربي', '108']
    }
  },
  // 16. امتداد حاشية من الصفحة السابقة (Continuation Footnote)
  {
    id: '16_footnote_continuation',
    label: 'تكملة حاشية ممتدة من صفحة سابقة',
    prevPageHadOpenFootnote: true,
    input: {
      pageNo: 112, imageWidth: 1000, imageHeight: 1400,
      rules: [{ x0: 610, y0: 990, x1: 890, y1: 994, isHorizontal: true, role: 'footnote_divider' }],
      lines: [
        { id: 'b1', text: 'ويستفاد من النص السابق عموم القاعدة في المعاملات المالية.', x0: 120, y0: 220, x1: 880, y1: 252, confidence: 0.95 },
        { id: 'fc1', text: 'وذكره أيضاً في كتابه السابق عند بحث شروط العقد الصحيح.', x0: 120, y0: 1020, x1: 880, y1: 1042, confidence: 0.91 },
        { id: 'f2', text: '(٢) انظر: بداية المجتهد لابن رشد، ج٢ ص١٥٠.', x0: 120, y0: 1068, x1: 880, y1: 1090, confidence: 0.92 }
      ]
    },
    gt: {
      elementTypes: { b1: 'paragraph', fc1: 'footnote', f2: 'footnote' },
      readingOrder: ['b1', 'fc1', 'f2'],
      expectedPreservedText: 'عموم القاعدة في المعاملات بداية المجتهد لابن رشد',
      ttsForbiddenTokens: ['بداية المجتهد لابن رشد']
    }
  },
  // 17. صفحة بإطار زخرفي (Frame Border) لا يُفسد التخطيط أو الترتيب
  {
    id: '17_framed_page',
    label: 'صفحة تراثية بإطار خارجي',
    input: {
      pageNo: 120, imageWidth: 1000, imageHeight: 1400, hasFrameBorder: true,
      rules: [
        { x0: 80, y0: 80, x1: 920, y1: 85, isHorizontal: true, role: 'frame_border' },
        { x0: 80, y0: 1315, x1: 920, y1: 1320, isHorizontal: true, role: 'frame_border' },
        { x0: 80, y0: 80, x1: 85, y1: 1320, isHorizontal: false, role: 'frame_border' },
        { x0: 915, y0: 80, x1: 920, y1: 1320, isHorizontal: false, role: 'frame_border' }
      ],
      lines: [
        { id: 't1', text: 'فصل في آداب البحث والمناظرة', x0: 260, y0: 160, x1: 740, y1: 204, confidence: 0.95 },
        { id: 'p1', text: 'ينبغي للباحث أن يتحرى الإنصاف عند عرض أقوال المخالفين.', x0: 150, y0: 250, x1: 850, y1: 280, confidence: 0.94 }
      ]
    },
    gt: {
      elementTypes: { t1: 'heading', p1: 'paragraph' },
      readingOrder: ['t1', 'p1'],
      expectedPreservedText: 'آداب البحث والمناظرة يتحرى الإنصاف'
    }
  },
  // 18. جدول غير مكتمل/منخفض الثقة (يجب وسمه بـ needsReview)
  {
    id: '18_uncertain_table',
    label: 'جدول غير مكتمل منخفض الثقة (يحتاج مراجعة)',
    input: {
      pageNo: 130, imageWidth: 1000, imageHeight: 1400,
      lines: [
        { id: 'u00', text: 'الاسم', x0: 660, y0: 360, x1: 820, y1: 386, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.52 },
        { id: 'u01', text: 'القيمة', x0: 200, y0: 360, x1: 360, y1: 386, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.51 },
        { id: 'u10', text: 'عنصر غامض', x0: 660, y0: 410, x1: 820, y1: 436, regionType: 'table_candidate', regionId: 'tbl_1', confidence: 0.44 }
      ]
    },
    gt: {
      elementTypes: { tbl_1: 'table' },
      tables: [{ rowCount: 2, colCount: 2, sampleCells: ['الاسم', 'القيمة', 'عنصر غامض'] }],
      readingOrder: ['tbl_1'],
      expectedPreservedText: 'الاسم القيمة عنصر غامض',
      expectNeedsReview: true
    }
  }
];

function avgMetric(rows, key) {
  return rows.reduce((s, r) => s + Number(r[key] || 0), 0) / Math.max(1, rows.length);
}

const METRIC_KEYS = [
  ['layoutPrecision', 'Layout Precision'],
  ['layoutRecall', 'Layout Recall'],
  ['mainVsFootnoteF1', 'Main vs Footnote F1'],
  ['footnoteLinkAccuracy', 'Footnote Link Acc'],
  ['readingOrderAccuracy', 'Reading Order (XY-Cut++)'],
  ['tableStructureAccuracy', 'Table Structure Acc'],
  ['figureNonLeakageRate', 'Figure Non-Leakage'],
  ['captionAssociationAccuracy', 'Caption Assoc Acc'],
  ['contentPreservation', 'Content Preservation'],
  ['missingRate', 'Missing Rate (↓)'],
  ['duplicateRate', 'Duplicate Rate (↓)'],
  ['ttsPurityRate', 'TTS Stream Purity'],
  ['structuralFidelity', 'Overall Structural Fidelity']
];

const beforeResults = [];
const afterResults = [];
const memBefore = process.memoryUsage().heapUsed;
const tStartV2 = performance.now();
for (const c of CASES) {
  const pred = buildFlatV2Baseline(c.input);
  beforeResults.push({ id: c.id, ...Doc.evaluateDocumentPrediction(c.gt, pred) });
}
const msV2 = (performance.now() - tStartV2) / CASES.length;

const tStartV3 = performance.now();
const v3Docs = [];
for (const c of CASES) {
  const doc = Doc.buildPageDocument(c.input, {
    isolateFigures: true,
    isolateTables: true,
    excludeChrome: true,
    detectPoetry: true,
    detectMarginalia: true,
    detectFootnotes: true,
    prevPageHadOpenFootnote: Boolean(c.prevPageHadOpenFootnote)
  });

  // التحقق من تكامل MaktabatunaFootnoteEngine.analyzeStructuredPage في الحالة 16 (تكملة الحاشية)
  if (c.id === '16_footnote_continuation') {
    const bodyText = doc.elements.filter(e => ['heading', 'paragraph', 'main_text'].includes(e.type)).map(e => e.text).join('\n');
    const fnLines = doc.elements.filter(e => e.type === 'footnote').map(e => ({ id: e.id, text: e.text, box: e.box }));
    const fnRes = Fn.analyzeStructuredPage({
      bodyText,
      footnoteLines: fnLines,
      hasExplicitDivider: doc.hasFootnoteDivider,
      prevPageHadOpenFootnote: true
    });
    assert.ok(fnRes.items.some(it => it.isContinuation), 'Continuation footnote must be detected by MaktabatunaFootnoteEngine.analyzeStructuredPage');
  }

  // التحقق من needsReview في الحالة 18 (جدول منخفض الثقة)
  if (c.gt.expectNeedsReview) {
    assert.ok(doc.tables.length === 1 && doc.tables[0].needsReview, 'Uncertain table must be flagged needsReview=true');
  }

  v3Docs.push({ c, doc });
  afterResults.push({ id: c.id, ...Doc.evaluateDocumentPrediction(c.gt, doc) });
}
const msV3 = (performance.now() - tStartV3) / CASES.length;
const memDeltaKb = (process.memoryUsage().heapUsed - memBefore) / 1024;

console.log('\n=====================================================================');
console.log('  مكتبتنا — نتائج التقييم الفعلي لمنظومة فهم المستندات العربية v3 (18 حالة)');
console.log('=====================================================================');
console.log('| المقياس                          | قبل (v2 مسطّح) | بعد (v3 مهيكل) | الفرق    |');
console.log('|----------------------------------|---------------|---------------|----------|');
for (const [key, label] of METRIC_KEYS) {
  const b = avgMetric(beforeResults, key) * 100;
  const a = avgMetric(afterResults, key) * 100;
  const diff = a - b;
  const sign = diff >= 0 ? '+' : '';
  console.log(`| ${label.padEnd(32)} | ${b.toFixed(1).padStart(11)}% | ${a.toFixed(1).padStart(11)}% | ${(sign + diff.toFixed(1) + '%').padStart(8)} |`);
}
console.log('---------------------------------------------------------------------');
console.log(`متوسط زمن البناء لكل صفحة: v2 = ${msV2.toFixed(3)} ms | v3 = ${msV3.toFixed(3)} ms`);
console.log(`تغيّر ذاكرة الـ Heap خلال 18 صفحة: ${memDeltaKb.toFixed(1)} KB`);

// تحقق من التصدير بـ 5 صيغ على صفحة مركّبة (صورة + جدول + حاشية)
const exportSample = {
  bookKey: 'eval_book',
  pageCount: 2,
  processedCount: 2,
  pages: [
    { pageNo: 1, status: 'succeeded', avgConfidence: 0.94, rawText: 'raw1', document: v3Docs[6].doc, blocks: [] },
    { pageNo: 2, status: 'succeeded', avgConfidence: 0.95, rawText: 'raw2', document: v3Docs[8].doc, blocks: [] }
  ]
};
for (const fmt of ['formatted_text', 'md', 'html', 'json', 'raw']) {
  const out = Ocr.buildOcrExportText('كتاب التقييم', exportSample, fmt);
  assert.ok(typeof out === 'string' && out.length > 20, `Export format ${fmt} must produce valid output`);
  if (fmt === 'json') {
    const parsed = JSON.parse(out);
    assert.equal(parsed.schemaVersion, 3);
  }
  if (fmt === 'html') assert.ok(out.includes('<table') && out.includes('<figure'));
  if (fmt === 'md') assert.ok(out.includes('| النموذج |') && out.includes('[صورة:'));
}
console.log('التصدير بـ 5 صيغ (formatted_text / md / html / json / raw): PASS ✓');

// طباعة تفاصيل الحالات التي تحتاج انتباهاً (إن وجدت)
const lowCases = afterResults.filter(r => r.structuralFidelity < 0.9);
if (lowCases.length) {
  console.log('\nحالات بأقل من 90% في Structural Fidelity (للتشخيص الدقيق):');
  for (const lc of lowCases) {
    console.log(`  - ${lc.id}: fidelity=${(lc.structuralFidelity * 100).toFixed(1)}% layout=${(lc.layoutPrecision * 100).toFixed(1)}% fnF1=${(lc.mainVsFootnoteF1 * 100).toFixed(1)}% fnLink=${(lc.footnoteLinkAccuracy * 100).toFixed(1)}% tbl=${(lc.tableStructureAccuracy * 100).toFixed(1)}% fig=${(lc.figureNonLeakageRate * 100).toFixed(1)}% order=${(lc.readingOrderAccuracy * 100).toFixed(1)}% tts=${(lc.ttsPurityRate * 100).toFixed(1)}%`);
  }
}

// بوابات جودة إلزامية
const avgFidelityBefore = avgMetric(beforeResults, 'structuralFidelity');
const avgFidelityAfter = avgMetric(afterResults, 'structuralFidelity');
assert.ok(avgFidelityAfter > avgFidelityBefore + 0.25, `v3 must significantly outperform v2 (${avgFidelityAfter.toFixed(3)} vs ${avgFidelityBefore.toFixed(3)})`);
assert.equal(avgMetric(afterResults, 'figureNonLeakageRate'), 1, 'Figure internal text MUST NEVER leak to body/TTS (100% required)');
assert.ok(avgMetric(afterResults, 'ttsPurityRate') >= 0.95, 'TTS purity must be >= 95%');
assert.ok(avgMetric(afterResults, 'readingOrderAccuracy') >= 0.95, 'RTL XY-Cut++ reading order accuracy must be >= 95%');
assert.ok(avgMetric(afterResults, 'tableStructureAccuracy') >= 0.95, 'Table structure accuracy (incl. 18-row table) must be >= 95%');

console.log('\nجميع بوابات التقييم الإلزامية لمنظومة v3: PASS ✓\n');
