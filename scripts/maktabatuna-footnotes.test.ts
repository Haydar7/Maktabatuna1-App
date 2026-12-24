import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';

const ROOT = process.cwd();

function loadModule(relPath: string, ctx: Record<string, any> = {}) {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const sandbox: Record<string, any> = {
    console,
    TextDecoder,
    TextEncoder,
    Uint8Array,
    ArrayBuffer,
    Blob,
    Map,
    Set,
    RegExp,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    JSON,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    globalThis: undefined as any,
    ...ctx
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: relPath });
  return sandbox;
}

// Load engine + archive + format parsers in shared Node VM sandbox (matching browser script order)
const env = loadModule('public/maktabatuna/js/19-footnote-engine.js');
const arcEnv = loadModule('public/maktabatuna/js/15-archive-engine.js', {
  MaktabatunaFootnoteEngine: env.MaktabatunaFootnoteEngine
});
const fpEnv = loadModule('public/maktabatuna/js/16-format-parsers.js', {
  MaktabatunaFootnoteEngine: env.MaktabatunaFootnoteEngine,
  MaktabatunaArchive: arcEnv.MaktabatunaArchive
});
const FE = env.MaktabatunaFootnoteEngine;
const FP = fpEnv.MaktabatunaFormats;

// Minimal valid ZIP builder (store method 0, standard CRC32) for real EPUB/DOCX/ODT tests
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let j = 0; j < 8; j++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files: Array<{ name: string; content: string | Buffer }>): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const dataBuf = Buffer.isBuffer(f.content) ? f.content : Buffer.from(f.content, 'utf8');
    const crc = crc32(dataBuf);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    locals.push(local, dataBuf);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);
    offset += local.length + dataBuf.length;
  }
  const cdSize = centrals.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return new Uint8Array(Buffer.concat([...locals, ...centrals, eocd]));
}

// =========================================================================
// 1. مجموعة التقييم المستقلة (Held-out) — لم تُستخدم في ضبط الأوزان
// =========================================================================
interface HeldOutCase {
  id: string;
  genre: string;
  text: string;
  hasFn: boolean;
  expectedSplitLine?: number; // 0-indexed line where divider or first footnote starts
  expectedMarkers?: string[]; // normalized keys
}

const HELD_OUT: HeldOutCase[] = [
  // --- حالات إيجابية بدون فاصل صريح ---
  {
    id: 'pos-heritage-nosep-1',
    genre: 'heritage',
    hasFn: true,
    expectedSplitLine: 3,
    expectedMarkers: ['1', '2'],
    text: [
      'قال الإمام رحمه الله في بيان أصول المسألة وتفرعاتها(١) إن الاعتماد على الأصل واجب عند التعارض.',
      'وقد ذهب جمهور المتأخرين إلى اعتبار القرائن الموصلة للعلم اليقيني(٢) في هذا الباب.',
      'وينبغي تحرير محل النزاع قبل الشروع في الإلزامات العقلية والنقلية.',
      '(١) انظر: شرح الأصول، ج ٢ ص ١١٤، دار المعرفة.',
      '(٢) في نسخة (ب): إلى اعتبار القرائن الظاهرة.'
    ].join('\n')
  },
  {
    id: 'pos-fiqh-hadith-nosep-2',
    genre: 'fiqh',
    hasFn: true,
    expectedSplitLine: 3,
    expectedMarkers: ['1', '2'],
    text: [
      'وروي في الصحيح أن الأعمال بالنيات[١] وأن لكل امرئ ما نوى من خير أو شر.',
      'ولهذا نص الفقهاء على اشتراط النية في العبادات المقصودة لذاتها[٢] كالصلاة والصوم.',
      'وتظهر ثمرة هذا الخلاف في الوسائل والذرائع عند التفصيل.',
      '[١] أخرجه البخاري في بدء الوحي رقم (١)، ومسلم رقم (١٩٠٧).',
      '[٢] راجع: المغني لابن قدامة، ج ١ ص ١٣٤.'
    ].join('\n')
  },
  {
    id: 'pos-attached-sup-nosep-3',
    genre: 'academic',
    hasFn: true,
    expectedSplitLine: 2,
    expectedMarkers: ['1', '2'],
    text: [
      'شهدت المدينة تحولات عمرانية عميقة في القرن الرابع الهجري¹ انعكست على أسواقها.',
      'واستمر ازدهار الحركة العلمية في المدارس النظامية² حتى أواخر العصر العباسي.',
      '¹ انظر: تاريخ بغداد للخطيب البغدادي، المجلد الأول، ص ٨٥.',
      '² المصدر السابق نفسه، ص ٢١٠.'
    ].join('\n')
  },
  {
    id: 'pos-attached-star-nosep-4',
    genre: 'language',
    hasFn: true,
    expectedSplitLine: 2,
    expectedMarkers: ['*'],
    text: [
      'العرب تستعمل لفظ الكرسي* في كلامها بمعنى الموضع الذي يُجلس عليه.',
      'وقد ورد في أشعار الجاهليين بمعانٍ متقاربة تدل على الرفعة والتمكن.',
      '* لغةً: انظر لسان العرب مادة (كرس)، وتاج العروس، ج ١٦ ص ٤٢٣.'
    ].join('\n')
  },
  {
    id: 'pos-persian-digits-nosep-5',
    genre: 'history',
    hasFn: true,
    expectedSplitLine: 2,
    expectedMarkers: ['1', '2'],
    text: [
      'ذكر المؤرخون في حوادث سنة ٣٢٠ هـ أن الخليفة استقبل الوفد(۱) في دار الخلافة.',
      'وتم توثيق الاتفاق في ديوان الرسائل بحضور كبار القضاة(۲).',
      '(۱) انظر: الكامل في التاريخ لابن الأثير، ج ٧ ص ٨٩.',
      '(۲) يراجع: المنتظم لابن الجوزي، طبعة دار الكتب العلمية، ص ٢٤٠.'
    ].join('\n')
  },
  {
    id: 'pos-letters-nosep-6',
    genre: 'tahqiq',
    hasFn: true,
    expectedSplitLine: 3,
    expectedMarkers: ['أ', 'ب'],
    text: [
      'ومما يدل على أصالة هذا المذهب ما نقله صاحب الكتاب(أ) عن شيوخه.',
      'وهذا المعنى قد أشار إليه المصنف في موضع آخر(ب) من هذا الفصل.',
      'ويعضده النقل الصحيح عن المتقدمين من أهل الصناعة.',
      '(أ) في الأصل: ما نقله صاحب المقال، والمثبت من نسخة (م).',
      '(ب) تعليق المحقق: سبق بيانه في الصفحة ١٧.'
    ].join('\n')
  },
  {
    id: 'pos-continuous-num-nosep-7',
    genre: 'academic',
    hasFn: true,
    expectedSplitLine: 3,
    expectedMarkers: ['14', '15'],
    text: [
      'تناول الباحث أثر الترجمة في تطور المصطلح الفلسفي العربي(14) خلال القرن الثالث.',
      'كما قارن بين مدرستي الكندي والفارابي في صياغة الحدود المنطقية(15).',
      'وتكشف النصوص المقارنة عن دقة استيعاب المفاهيم اليونانية.',
      '(14) انظر: حركة الترجمة في بغداد، دار الشروق، ص 94.',
      '(15) المرجع السابق، ص 118.'
    ].join('\n')
  },
  {
    id: 'pos-western-dot-nosep-8',
    genre: 'modern',
    hasFn: true,
    expectedSplitLine: 2,
    expectedMarkers: ['1', '2'],
    text: [
      'يُعد تحليل الخطاب من أبرز مناهج النقد المعاصر(1) في الدراسات اللغوية.',
      'وتربط هذه المدرسة بين البنية التركيبية والسياق التداولي(2) للملفوظ.',
      '1. راجع: اللسانيات الحديثة، مكتبة النهضة، ص 52.',
      '2. المصدر نفسه، ص 78.'
    ].join('\n')
  },
  // --- حالات إيجابية مع فاصل صريح وترويسة ---
  {
    id: 'pos-explicit-rule-1',
    genre: 'heritage',
    hasFn: true,
    expectedSplitLine: 3,
    expectedMarkers: ['1', '2'],
    text: [
      'فصل في بيان شروط العمل بالقياس الصحيح(١) عند الأصوليين.',
      'ويجب أن يكون الحكم ثابتاً بنص أو إجماع(٢) لا منسوخاً ولا مختصاً.',
      'ولذلك وضع العلماء ضوابط دقيقة للتحقق من العلة.',
      '──────────',
      '(١) انظر: روضة الناظر لابن قدامة، ج ٢ ص ١٩٠.',
      '(٢) في المخطوط: بنصٍ وإجماع، والصواب المثبت.'
    ].join('\n')
  },
  {
    id: 'pos-header-1',
    genre: 'academic',
    hasFn: true,
    expectedSplitLine: 2,
    expectedMarkers: ['1'],
    text: [
      'تنوعت أساليب التوثيق في المصنفات التراثية(١) بتنوع الفنون والمذاهب.',
      'وقد امتازت كتب الحديث بالدقة في نقل الأسانيد وبيان عللها.',
      'الهوامش:',
      '(١) انظر: منهج البحث التراثي، دار الفكر، ط ٣، ص ٦١.'
    ].join('\n')
  },
  {
    id: 'pos-continuation-rule-1',
    genre: 'heritage',
    hasFn: true,
    expectedSplitLine: 3,
    expectedMarkers: [],
    text: [
      'وقد بسطنا الكلام في هذه المسألة بما يغني عن إعادته هنا.',
      'وإنما أردنا التنبيه على أصل الخلاف في تعريف الحقيقة العرفية.',
      'فلتُراجَع فصول التمهيد لمن أراد التوسع والاستزادة.',
      '___________',
      'وتابعه على ذلك جماعة من الشراح المتأخرين، وانظر: البحر المحيط ج ٣ ص ٤٤.'
    ].join('\n')
  },
  {
    id: 'pos-multiline-fn-1',
    genre: 'tahqiq',
    hasFn: true,
    expectedSplitLine: 2,
    expectedMarkers: ['1', '2'],
    text: [
      'وكان شيخنا يقول إذا سئل عن هذه المسألة(١) إن العلم بالعمل يُثمر البركة.',
      'وترك الجدال العقيم من علامات التوفيق والرشاد(٢).',
      '(١) قال المحقق: هذه العبارة سقطت من الطبعة القديمة،',
      'وأثبتناها من النسخة الخطية المحفوظة في دار الكتب برقم ٢١٤،',
      'وهي توافق ما نقله تلميذه في كتاب السير.',
      '(٢) رواه الترمذي وحسّنه، ج ٤ ص ١٠٢.'
    ].join('\n')
  },
  {
    id: 'pos-dual-system-1',
    genre: 'fiqh',
    hasFn: true,
    expectedSplitLine: 2,
    expectedMarkers: ['*', '1'],
    text: [
      'المتن الأصلي*: هذا باب في بيان الألفاظ المطلقة والمقيدة(١).',
      'والحكم يختلف بحسب القرينة الحالية أو المقالية.',
      '________________',
      '* تعليق المؤلف: زدنا هذا الفصل تكميلاً للفائدة في النسخة الثانية.',
      '(١) انظر: الموافقات للشاطبي، ج ٣ ص ٢٢١.'
    ].join('\n')
  },
  {
    id: 'pos-guillemet-1',
    genre: 'heritage',
    hasFn: true,
    expectedSplitLine: 2,
    expectedMarkers: ['1', '2'],
    text: [
      'قال الشارح في تعريف البيان«١» إنه إظهار المعنى للنفس إظهاراً واضحاً.',
      'وشرح ذلك بأمثلة متعددة من كلام العرب«٢».',
      '«١» انظر: إرشاد الفحول للشوكاني، ص ٣٠٤.',
      '«٢» راجع: دلائل الإعجاز للجرجاني، ص ٨٨.'
    ].join('\n')
  },
  // --- حالات سلبية / أفخاخ (يجب ألا تُفصل أبداً!) ---
  {
    id: 'neg-plain-body-1',
    genre: 'prose',
    hasFn: false,
    text: [
      'كان الصباح هادئاً في أزقة المدينة القديمة حين خرج الباعة يرتبون بضاعتهم.',
      'وكانت رائحة القهوة تمتزج بهواء الفجر العليل فتعطي المكان بهجة مألوفة.',
      'جلس العجوز قرب المكتبة يسترجع ذكريات أيام الطلب والقراءة.'
    ].join('\n')
  },
  {
    id: 'neg-natural-list-1',
    genre: 'fiqh',
    hasFn: false,
    text: [
      'أركان الصلاة التي لا تصح إلا بها أربعة وهي:',
      '(١) النية الصالحة بالقلب عند ابتداء الدخول في الصلاة.',
      '(٢) تكبيرة الإحرام بلفظ الله أكبر لمن قدر عليها.',
      '(٣) القيام في الفرض للقادر عليه دون مشقة ظاهرة.'
    ].join('\n')
  },
  {
    id: 'neg-natural-list-2',
    genre: 'academic',
    hasFn: false,
    text: [
      'وتنقسم خطوات التحقيق العلمي للوثائق التاريخية إلى الأمور التالية:',
      '1. جمع النسخ الخطية ومقارنة تواريخ نسخها.',
      '2. توثيق نسبة الكتاب إلى مؤلفه الأصلي.',
      '3. ضبط النص وإثبات الفروق الجوهرية.'
    ].join('\n')
  },
  {
    id: 'neg-quran-ornate-1',
    genre: 'tafsir',
    hasFn: false,
    text: [
      'وفي بيان هذا الأصل العظيم نورد الآيات الكريمة التالية:',
      '﴿إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ﴾',
      '*(وَقُلْ رَبِّ زِدْنِي عِلْمًا)*',
      'قال تعالى: ﴿وَتَعَاوَنُوا عَلَى الْبِرِّ وَالتَّقْوَى﴾.'
    ].join('\n')
  },
  {
    id: 'neg-quran-numbered-1',
    genre: 'tafsir',
    hasFn: false,
    text: [
      'تأمل دلالة قوله تعالى في سورة البقرة:',
      '﴿١﴾ ﴿الم﴾',
      '﴿٢﴾ ﴿ذَٰلِكَ الْكِتَابُ لَا رَيْبَ فِيهِ هُدًى لِلْمُتَّقِينَ﴾'
    ].join('\n')
  },
  {
    id: 'neg-years-1',
    genre: 'history',
    hasFn: false,
    text: [
      'وقعت المعركة الأولى في مطلع القرن الثامن الهجري.',
      '1420 هـ شهدت صدور الطبعة الأولى من الفهرس العام.',
      '(1998) عام إعادة تنظيم المكتبة الوطنية.'
    ].join('\n')
  },
  {
    id: 'neg-chapter-heading-1',
    genre: 'book',
    hasFn: false,
    text: [
      'وهنا نختم الحديث عن التمهيد النظري وندخل في صلب الدراسة.',
      '===============',
      'الفصل الأول: نشأة المدارس النحوية في البصرة والكوفة'
    ].join('\n')
  },
  {
    id: 'neg-poetry-divider-1',
    genre: 'poetry',
    hasFn: false,
    text: [
      'إذا غامرتَ في شرفٍ مرومِ ... فلا تقنعْ بما دونَ النجومِ',
      'فطعمُ الموتِ في أمرٍ حقيرٍ ... كطعمِ الموتِ في أمرٍ عظيمِ',
      '***',
      'يرى الجبناءُ أنَّ العجزَ عقلٌ ... وتلكَ خديعةُ الطبعِ اللئيمِ'
    ].join('\n')
  },
  {
    id: 'neg-unmatched-numbers-1',
    genre: 'essay',
    hasFn: false,
    text: [
      'تتنوع مصادر المعرفة الإنسانية بين التجربة الحسية والتأمل العقلي.',
      'وقد أشار الفلاسفة القدماء إلى أهمية التوازن بينهما.',
      '(1) التجربة توفر البيانات الأولية.',
      '(2) العقل يصوغ القوانين الكلية.'
    ].join('\n')
  },
  {
    id: 'neg-single-short-rule-1',
    genre: 'prose',
    hasFn: false,
    text: [
      'انتهت المحاضرة عند الساعة الثالثة ظهراً.',
      '--',
      'ثم انتقل الحضور إلى قاعة الحوار المفتوح لطرح الأسئلة.'
    ].join('\n')
  },
  {
    id: 'neg-hijri-year-paren-1',
    genre: 'history',
    hasFn: false,
    text: [
      'وُلد العالم الجليل في مدينة بغداد سنة (٤٥٠ هـ) وتلقى العلم عن شيوخها.',
      'وتوفي رحمه الله سنة (٥١٥ هـ) بعد رحلة علمية طويلة بين الشام ومصر.',
      'وقد ترك مصنفات كثيرة في الفقه والأصول والتفسير.'
    ].join('\n')
  },
  {
    id: 'neg-body-list-minha-1',
    genre: 'prose',
    hasFn: false,
    text: [
      'تتميز هذه الطريقة بعدة مزايا مهمة منها:',
      '(1) سهولة الوصول إلى المعلومة المطلوبة دون عناء.',
      '(2) الحفاظ على ترتيب المصادر وتصنيفها الدقيق.'
    ].join('\n')
  },
  // --- حالات شديدة الصعوبة من الكتب العربية الواقعية ---
  {
    id: 'hard-pos-quran-plus-real-fn',
    genre: 'tafsir',
    hasFn: true,
    expectedSplitLine: 3,
    expectedMarkers: ['1'],
    text: [
      'قال تعالى: ﴿وَمَا أُوتِيتُمْ مِنَ الْعِلْمِ إِلَّا قَلِيلًا﴾.',
      'وقد استدل المفسر(١) بهذه الآية على تواضع العالم عند النظر.',
      'وأن العلم الإلهي لا يحيط به بشر مهما بلغ.',
      '(١) انظر: جامع البيان للطبري، ج ١٥ ص ١٥٥، دار هجر.'
    ].join('\n')
  },
  {
    id: 'hard-pos-year-plus-real-fn',
    genre: 'history',
    hasFn: true,
    expectedSplitLine: 3,
    expectedMarkers: ['1'],
    text: [
      'صدرت الطبعة الأولى من الكتاب في القاهرة سنة (1998) م.',
      'وقد أضاف المحقق مقدمة ضافية(١) في بيان منهج المقابلة بين النسخ.',
      'ونُشرت النسخة المنقحة بعد ذلك بخمس سنوات.',
      '(١) يراجع: مقدمة التحقيق، ص ٧، مكتبة الخانجي.'
    ].join('\n')
  },
  {
    id: 'hard-pos-two-dividers-bottom-fn',
    genre: 'heritage',
    hasFn: true,
    expectedSplitLine: 4,
    expectedMarkers: ['1'],
    text: [
      'مقطع أول من الشرح في بيان المراد.',
      '***',
      'ومقطع ثانٍ فيه استشهاد بأصل المسألة(١).',
      'وتمام الكلام يأتي في المبحث القادم.',
      '_____________',
      '(١) أخرجه أبو داود في السنن، ج ٣ ص ٢١٠.'
    ].join('\n')
  },
  {
    id: 'hard-pos-english-citation',
    genre: 'academic',
    hasFn: true,
    expectedSplitLine: 2,
    expectedMarkers: ['1', '2'],
    text: [
      'تناولت الدراسات المعاصرة تطور المخطوط العربي(1) بمنهجية نقدية.',
      'وقد قارنت بين أنظمة الفهرسة الآلية(2) في المكتبات الكبرى.',
      '(1) See: Brockelmann, GAL, vol. 1, p. 42.',
      '(2) انظر: فهرسة المخطوطات العربية، ص ١١٥.'
    ].join('\n')
  },
  {
    id: 'hard-pos-noisy-spaces',
    genre: 'ocr-clean',
    hasFn: true,
    expectedSplitLine: 3,
    expectedMarkers: ['1', '2'],
    text: [
      'ذكر القاضي في كتابه(١) أن العرف معتبر عند عدم النص.',
      'وقد بنى الفقهاء على هذا الأصل كثيراً من الفروع(٢) في المعاملات.',
      'وهو أصل متفق على اعتباره في الجملة.',
      '  (١)   انظر : الأشباه والنظائر لابن نجيم ، ص ٩٣ .  ',
      '  (٢)   المصدر السابق ، ص ١٠٢ .  '
    ].join('\n')
  },
  {
    id: 'hard-pos-single-fn-late-body',
    genre: 'heritage',
    hasFn: true,
    expectedSplitLine: 5,
    expectedMarkers: ['1'],
    text: [
      'اعلم أن العلم بالمقاصد يعين الناظر على فهم النصوص.',
      'ومن تأمل مسالك الأصوليين وجد اتفاقهم على هذا الأصل.',
      'وإنما يقع الخلاف في تطبيق بعض الجزئيات الفرعية.',
      'ولا بد للفقيه من الجمع بين فقه النص وفقه الواقع(١).',
      'وبذلك تنتظم المسائل تحت قواعد كلية جامعة.',
      '(١) انظر: الموافقات للشاطبي، ج ٤ ص ١٠٥.'
    ].join('\n')
  },
  {
    id: 'hard-neg-quran-only-numbers-no-fn',
    genre: 'tafsir',
    hasFn: false,
    text: [
      'يقول سبحانه وتعالى في سورة الإخلاص:',
      '*(قُلْ هُوَ اللَّهُ أَحَدٌ)*',
      '*(اللَّهُ الصَّمَدُ)*',
      '*(لَمْ يَلِدْ وَلَمْ يُولَدْ)*'
    ].join('\n')
  },
  {
    id: 'hard-neg-long-list-wa-hiya',
    genre: 'fiqh',
    hasFn: false,
    text: [
      'وشروط البيع الصحيح سبعة وهي:',
      '(1) التراضي بين المتعاقدين حال العقد.',
      '(2) أن يكون العاقد جائز التصرف.',
      '(3) أن يكون المبيع مالاً منتفعاً به شرعاً.',
      '(4) أن يكون مملوكاً للبائع وقت العقد.'
    ].join('\n')
  }
];

describe('مكتبتنا — محرك اكتشاف وفصل الهوامش العربية', () => {
  it('يحافظ حرفياً على النص الأصلي (bodyText + dividerText + fnText === originalPageText)', () => {
    for (const c of HELD_OUT) {
      const r = FE.analyzePageText(c.text, null);
      assert.equal(r.bodyText + r.dividerText + r.fnText, c.text, `Invariant broken on ${c.id}`);
    }
    // أيضاً مع نهايات الأسطر CRLF وCR
    const crlf = 'متن عربي(١) فيه فائدة.\r\n(١) انظر: الكتاب، ص ١٠.\r\n';
    const rCrlf = FE.analyzePageText(crlf, null);
    assert.equal(rCrlf.bodyText + rCrlf.dividerText + rCrlf.fnText, crlf);
  });

  it('يقيس الدقة الحقيقية على مجموعة التقييم المستقلة (Held-out)', () => {
    let tp = 0, fp = 0, tn = 0, fn = 0;
    let exactSplitPos = 0;
    let totalPos = 0;
    let uncertainCount = 0;
    let markerTotal = 0, markerFound = 0;
    const failures: string[] = [];

    for (const c of HELD_OUT) {
      const r = FE.analyzePageText(c.text, null);
      if (r.status === 'uncertain') uncertainCount++;
      if (c.hasFn) {
        totalPos++;
        if (r.hasFootnotes) {
          tp++;
          if (c.expectedSplitLine !== undefined && r.splitLine === c.expectedSplitLine) {
            exactSplitPos++;
          } else {
            failures.push(`SPLIT_OFFSET ${c.id}: got ${r.splitLine} expected ${c.expectedSplitLine}`);
          }
          if (c.expectedMarkers && c.expectedMarkers.length) {
            const foundKeys = new Set(r.items.filter((x: any) => x.hasMarker).map((x: any) => x.key));
            for (const mk of c.expectedMarkers) {
              markerTotal++;
              if (foundKeys.has(mk)) markerFound++;
            }
          }
        } else {
          fn++;
          failures.push(`MISS ${c.id}: status=${r.status} score=${r.score} neg=${r.negativeEvidence.join('; ')}`);
        }
      } else {
        if (r.hasFootnotes) {
          fp++;
          failures.push(`FALSE_POS ${c.id}: score=${r.score} splitLine=${r.splitLine} pos=${r.positiveEvidence.join('; ')}`);
        } else {
          tn++;
        }
      }
    }

    const precision = tp + fp ? tp / (tp + fp) : 1;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    const splitAcc = tp ? exactSplitPos / tp : 0;
    const fpRate = fp + tn ? fp / (fp + tn) : 0;
    const markerRecall = markerTotal ? markerFound / markerTotal : 1;

    console.log('\n=== مقاييس الدقة الحقيقية (Held-Out Set: ' + HELD_OUT.length + ' صفحة) ===');
    console.log(`TP=${tp} FP=${fp} TN=${tn} FN=${fn} | Uncertain=${uncertainCount}`);
    console.log(`Precision: ${(precision * 100).toFixed(1)}%`);
    console.log(`Recall: ${(recall * 100).toFixed(1)}%`);
    console.log(`F1: ${(f1 * 100).toFixed(1)}%`);
    console.log(`Split-point accuracy (on detected): ${(splitAcc * 100).toFixed(1)}% (${exactSplitPos}/${tp})`);
    console.log(`Marker accuracy: ${(markerRecall * 100).toFixed(1)}% (${markerFound}/${markerTotal})`);
    console.log(`False-positive rate: ${(fpRate * 100).toFixed(1)}%`);
    if (failures.length) console.log('Details:\n  ' + failures.join('\n  '));

    // قيود صارمة: صفر إيجابيات كاذبة على صفحات الأفخاخ (حماية المتن أولوية قصوى!)
    assert.equal(fp, 0, `Unexpected false positives: ${failures.join(' | ')}`);
    assert.ok(recall >= 0.85, `Recall too low: ${(recall * 100).toFixed(1)}%`);
    assert.ok(splitAcc >= 0.95, `Split-point accuracy too low: ${(splitAcc * 100).toFixed(1)}%`);
  });

  it('يرصد التكرار والالتباس في العلامات دون ربط عشوائي صامت', () => {
    const text = [
      'قال المؤلف(١) في الفصل الأول إن المسألة واضحة(١).',
      'وتابع الشارح ذلك بقوله المختصر.',
      '(١) انظر: الكتاب الأول، ص ١٢.'
    ].join('\n');
    const r = FE.analyzePageText(text, null);
    assert.equal(r.hasFootnotes, true);
    assert.equal(r.items[0].linkStatus, 'ambiguous_duplicate');
  });

  it('يطبّق التصحيح اليدوي بأولوية قصوى فوق الاكتشاف الآلي ويصمد عند إعادة التحليل', () => {
    const pages = [
      {
        page: 1,
        label: '1',
        text: 'قال المصنف(١) قولا مفصلا.\nوهذا تمام المقصود.\n(١) انظر: المرجع السابق، ص 5.'
      },
      {
        page: 2,
        label: '2',
        text: 'نص عادي لا يحتوي علامات.\nالسطر الثاني من المتن.\nالسطر الثالث: انظر في ذلك.'
      }
    ];
    const overrides = new Map<number, any>();
    overrides.set(1, { action: 'no_footnotes' });
    overrides.set(2, { action: 'split', splitLine: 2, typeOverrides: { 0: 'citation' } });

    const { summary, pages: ps } = FE.analyzeBookPages({ key: 'b1', sourceKind: 'personal' }, pages, { overrides });
    assert.equal(ps[0].hasFootnotes, false);
    assert.equal(ps[0].manualOverride, true);
    assert.equal(ps[1].hasFootnotes, true);
    assert.equal(ps[1].manualOverride, true);
    assert.equal(ps[1].items[0].type, 'citation');
    assert.equal(summary.pagesWithFn, 1);
  });

  it('يكتشف أنظمة الترقيم على مستوى الكتاب (per_page / continuous / multi_system)', () => {
    const mkPages = (nums: number[]) => nums.map((n, i) => ({
      page: i + 1,
      text: `نص تمهيدي(${n}) في الصفحة رقم ${i + 1}.\nسطر ثانٍ يوضح المقصود من المسألة.\n(${n}) انظر: المصدر السابق، ص ${10 + i}.`
    }));
    const perPage = FE.analyzeBookPages({ key: 'pp' }, mkPages([1, 1, 1]));
    assert.equal(perPage.summary.numberingScheme, 'per_page');
    const cont = FE.analyzeBookPages({ key: 'ct' }, mkPages([1, 2, 3]));
    assert.equal(cont.summary.numberingScheme, 'continuous');
  });

  it('يستخرج الهوامش البنيوية من HTML وFB2 وEPUB وDOCX وODT دون تكرارها في المتن', async () => {
    // 1. HTML
    const html = `<!doctype html><html lang="ar"><head><title>كتاب تجريبي</title></head><body>
      <p>قال المصنف إن الإسناد من الدين<a class="fnref" href="#fn1">(1)</a>.</p>
      <section class="footnotes"><ol><li id="fn1">أخرجه مسلم في مقدمة الصحيح ص 14.</li></ol></section>
    </body></html>`;
    const rHtml = await FP.parseDocument(new TextEncoder().encode(html), 'test.html');
    assert.equal(rHtml.ok, true);
    assert.equal(rHtml.pages[0].footnotes.length, 1);
    assert.equal(rHtml.pages[0].text.includes('أخرجه مسلم'), false, 'HTML footnote should not duplicate in body text');

    // 2. FB2
    const fb2 = `<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns:l="http://www.w3.org/1999/xlink">
      <description><title-info><book-title>كتاب FB2</book-title></title-info></description>
      <body><section><title><p>الباب الأول</p></title><p>متن الكتاب<a href="#n1">(1)</a>.</p></section></body>
      <body name="notes"><section id="n1"><p>انظر: لسان العرب، ص 88.</p></section></body>
    </FictionBook>`;
    const rFb2 = await FP.parseDocument(new TextEncoder().encode(fb2), 'test.fb2');
    assert.equal(rFb2.ok, true);
    assert.equal(rFb2.pages[0].footnotes.length, 1);
    assert.match(rFb2.pages[0].footnotes[0].text, /لسان العرب/);

    // 3. EPUB
    const epubBytes = buildZip([
      { name: 'mimetype', content: 'application/epub+zip' },
      { name: 'META-INF/container.xml', content: '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>' },
      { name: 'OEBPS/content.opf', content: '<package><metadata><dc:title>كتاب EPUB</dc:title></metadata><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>' },
      { name: 'OEBPS/ch1.xhtml', content: '<html xmlns:epub="http://www.idpf.org/2007/ops"><body><h1>الفصل الأول</h1><p>كلام في الفقه<a epub:type="noteref" href="#f1">1</a>.</p><aside epub:type="footnote" id="f1">قال المحقق: هذا صحيح.</aside></body></html>' }
    ]);
    const rEpub = await FP.parseDocument(epubBytes, 'book.epub');
    assert.equal(rEpub.ok, true);
    assert.equal(rEpub.pages[0].footnotes.length, 1);
    assert.equal(rEpub.pages[0].text.includes('قال المحقق'), false, 'EPUB footnote should not duplicate in body text');

    // 4. DOCX with word/footnotes.xml
    const docxBytes = buildZip([
      { name: 'word/document.xml', content: '<w:document><w:body><w:p><w:r><w:t>نص المستند</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p></w:body></w:document>' },
      { name: 'word/footnotes.xml', content: '<w:footnotes><w:footnote w:id="-1" w:type="separator"><w:p/></w:footnote><w:footnote w:id="1"><w:p><w:r><w:t>تخريج الحديث في الصحيحين.</w:t></w:r></w:p></w:footnote></w:footnotes>' }
    ]);
    const rDocx = await FP.parseDocument(docxBytes, 'book.docx');
    assert.equal(rDocx.ok, true);
    assert.equal(rDocx.pages[0].footnotes.length, 1);
    assert.match(rDocx.pages[0].footnotes[0].text, /تخريج الحديث/);

    // 5. ODT with text:note
    const odtBytes = buildZip([
      { name: 'content.xml', content: '<office:document-content><office:body><office:text><text:p>نص أوبن ديكيومنت<text:note text:id="ftn1"><text:note-citation>1</text:note-citation><text:note-body><text:p>مرجع مهم في التاريخ.</text:p></text:note-body></text:note>.</text:p></office:text></office:body></office:document-content>' }
    ]);
    const rOdt = await FP.parseDocument(odtBytes, 'book.odt');
    assert.equal(rOdt.ok, true);
    assert.equal(rOdt.pages[0].footnotes.length, 1);
    assert.match(rOdt.pages[0].footnotes[0].text, /مرجع مهم/);
  });

  it('يرفض ملف PDF المتنكّر بامتداد .txt ويميز الصيغ غير المدعومة بصدق', async () => {
    const fakePdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj << >> endobj');
    assert.equal(FE.sniffFormatFromBytes(fakePdf, 'disguised.txt'), 'pdf');
    const r = await FP.parseDocument(fakePdf, 'disguised.txt');
    assert.equal(r.ok, false);
    assert.equal(r.code, 'FORMAT_MISMATCH');
    assert.equal(r.ext, 'pdf');
    assert.equal(r.info?.status, 'partial');
  });

  it('يقيس الأداء والذاكرة على 1000 صفحة عربية متتابعة', () => {
    const pages = Array.from({ length: 1000 }, (_, i) => ({
      page: i + 1,
      label: String(i + 1),
      text: i % 3 === 0
        ? [
            `في المسألة رقم ${i + 1} قرر المؤلف أصل الدليل(١) بناء على الاستقراء التام.`,
            'وقد خالفه جمع من المتأخرين في بعض الفروع(٢) دون الأصل.',
            'والتحقيق يقتضي تحرير محل النزاع قبل الإيراد والرد.',
            '(١) انظر: شرح الكتاب، ج ٣ ص ٧٧، دار الفكر.',
            '(٢) في نسخة (ب): في جميع الفروع.'
          ].join('\n')
        : 'نص نثري متواصل لا يحتوي على هوامش في هذه الصفحة، ويتناول وصف الرحلة العلمية بين حاضرتي العلم والمعرفة في ذلك العصر.'
    }));
    const memBefore = process.memoryUsage().heapUsed;
    const t0 = performance.now();
    const res = FE.analyzeBookPages({ key: 'bench-1000' }, pages);
    const ms = performance.now() - t0;
    const memMb = (process.memoryUsage().heapUsed - memBefore) / (1024 * 1024);
    console.log(`\n=== قياس الأداء (1000 صفحة) ===`);
    console.log(`الزمن: ${ms.toFixed(1)} ms (${(1000 / (ms / 1000)).toFixed(0)} صفحة/ث) | فرق الذاكرة: ${memMb.toFixed(2)} MB | صفحات بهوامش: ${res.summary.pagesWithFn}`);
    assert.equal(res.summary.totalPages, 1000);
    assert.ok(res.summary.pagesWithFn >= 330);
    assert.ok(ms < 5000, `Analysis too slow: ${ms.toFixed(1)}ms`);
  });
});
