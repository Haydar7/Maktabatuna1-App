import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(process.cwd());
const coreCode = fs.readFileSync(path.join(root, 'public/maktabatuna/js/03-core.js'), 'utf8');
const readerCode = fs.readFileSync(path.join(root, 'public/maktabatuna/js/09-reader-v2.js'), 'utf8');

function loadMaktabatunaLogic() {
  const sandbox: Record<string, any> = {
    console,
    Math,
    Date,
    RegExp,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    Intl,
    Error,
    Uint8Array,
    TextDecoder,
    TextEncoder,
    Promise,
    setTimeout,
    clearTimeout,
    performance,
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(coreCode, sandbox, { filename: '03-core.js' });
  vm.runInContext(readerCode, sandbox, { filename: '09-reader-v2.js' });
  return {
    core: sandbox.__maktabatunaCore,
    reader: sandbox.__maktabatunaReaderLogic,
  };
}

const { core, reader } = loadMaktabatunaLogic();

const EXACT_23_HIDDEN_CATEGORIES = [
  'مصادر الحديث السنية ـ القسم العام',
  'مصادر الحديث السنية ـ قسم الفقه',
  'فقه المذهب المالكي',
  'مصادر العقائد عند السنيين',
  'الأنساب والتراجم',
  'فقه المذهب الشافعي',
  'مصادر رجال الحديث عند السنة',
  'علوم اللغة العربية',
  'فقه المذهب الحنبلي',
  'مصادر التفسير عند السنة',
  'مصادر التاريخ والجغرافيا',
  'القرآن الكريم وعلومه',
  'الأخلاق والعرفان',
  'دواوين الشعر',
  'فقه المذهب الحنفي',
  'الفرق والمذاهب',
  'أصول الفقه عند المذاهب السنية',
  'مصادر فقهية مستقلة',
  'مجلات ومنوعات',
  'دليل المؤلفات وفهارس المكتبات',
  'قضايا إسلامية ومعاصرة',
  'الطب',
  'مصادر سيرة النبي والأئمة (ع)',
];

test('all 23 specified categories are hidden from home/browse shortcuts while other categories remain visible', () => {
  assert.equal(EXACT_23_HIDDEN_CATEGORIES.length, 23);
  for (const cat of EXACT_23_HIDDEN_CATEGORIES) {
    assert.equal(core.isHiddenHomeCategory(cat), true, `Expected hidden category: ${cat}`);
  }
  // Test dash/space/tatweel normalization equivalence
  assert.equal(core.isHiddenHomeCategory('مصادر الحديث السنية - القسم العام'), true);
  assert.equal(core.isHiddenHomeCategory('دواوين  الشعر'), true);

  // Visible categories stay enabled
  assert.equal(core.isHiddenHomeCategory('الفلسفة الإسلامية'), false);
  assert.equal(core.isHiddenHomeCategory('منطق وفلسفة'), false);
  assert.equal(core.isHiddenHomeCategory('علم أصول الفقه'), false);
});

test('bookMatchesSearchFilters combines multi-select facets accurately (OR within facet, AND across facets)', () => {
  const books = [
    {
      key: 'b1',
      title: 'منطق الطير',
      authors: [{ name: 'العطار', role_slug: 'author', era: 'القرن السابع' }],
      categories: ['الفلسفة الإسلامية'],
      language: 'fa',
      publisher: 'دار المعارف',
      book_type: 'مطبوع',
      source: 'ABX',
    },
    {
      key: 'b2',
      title: 'تهذيب الأخلاق',
      authors: [{ name: 'مسكويه', role_slug: 'author', era: 'القرن الخامس' }],
      categories: ['الفلسفة الإسلامية', 'الأخلاق والعرفان'],
      language: 'ar',
      publisher: 'دار الشروق',
      book_type: 'محقق',
      source: 'OCR',
    },
    {
      key: 'b3',
      title: 'القانون في الطب',
      authors: [{ name: 'ابن سينا', role_slug: 'author', era: 'القرن الخامس' }],
      categories: ['الطب'],
      language: 'ar',
      publisher: 'دار المعارف',
      book_type: 'مخطوط',
      source: 'ABX',
    },
  ];
  const groups = [{ id: 'g1', name: 'مفضلتي البحثية', books: ['b1', 'b2'] }];
  const favs = new Set(['b2']);

  // OR within authors, AND with language
  const f1 = { authors: ['العطار', 'مسكويه'], languages: ['ar'] };
  assert.deepEqual(
    books.filter(b => core.bookMatchesSearchFilters(b, f1, groups, favs)).map(b => b.key),
    ['b2']
  );

  // Hidden category remains filterable via AdvSheet topics
  const fHiddenTopic = { topics: ['الطب'] };
  assert.deepEqual(
    books.filter(b => core.bookMatchesSearchFilters(b, fHiddenTopic, groups, favs)).map(b => b.key),
    ['b3']
  );

  // Personal group + favOnly AND
  const fPersonal = { personal: ['g1'], favOnly: true };
  assert.deepEqual(
    books.filter(b => core.bookMatchesSearchFilters(b, fPersonal, groups, favs)).map(b => b.key),
    ['b2']
  );
});

test('buildFacetsMeta aggregates 200,000 books in a single O(N) pass quickly and accurately', () => {
  const N = 200_000;
  const books = new Array(N);
  for (let i = 0; i < N; i++) {
    books[i] = {
      key: `k${i}`,
      title: `كتاب ${i}`,
      authors: [{ name: `مؤلف ${i % 250}`, role_slug: 'author', era: `القرن ${(i % 14) + 1}` }],
      categories: [i % 2 === 0 ? 'فقه المذهب الشافعي' : 'الفلسفة الإسلامية'],
      language: i % 5 === 0 ? 'fa' : 'ar',
      publisher: `دار ${i % 40}`,
      book_type: i % 3 === 0 ? 'مخطوط' : 'مطبوع',
      source: i % 2 === 0 ? 'ABX' : 'OCR',
    };
  }
  const t0 = performance.now();
  const meta = core.buildFacetsMeta(books, [{ id: 'g1', name: 'قائمة قراءة', books: ['k0', 'k1'] }]);
  const elapsed = performance.now() - t0;

  assert.equal(meta.topics.length, 2);
  assert.equal(meta.topics[0].count + meta.topics[1].count, N);
  assert.equal(meta.authors.length, 250);
  assert.equal(meta.publishers.length, 40);
  assert.equal(meta.personal.length, 1);
  assert.ok(elapsed < 2500, `Expected buildFacetsMeta(200k) < 2500ms, got ${elapsed.toFixed(1)}ms`);
});

test('Arabic query parser & matcher normalize diacritics, handle phrases, proximity, prefix, and negation', () => {
  const text = 'العِلْمُ نورٌ يَقْذِفُه اللَّهُ في قَلْبِ المؤمِنِ الصادِقِ في طَلَبِ الحقِّ';

  const smartPhrase = core.parseQuery('"العلم نور"');
  assert.equal(core.matchPage(text, smartPhrase, 'smart').ok, true);

  const exactMatch = core.parseQuery('العلم');
  assert.equal(core.matchPage(text, exactMatch, 'exact').ok, true);

  const proxOk = core.parseQuery('"العلم قلب"~5');
  assert.equal(core.matchPage(text, proxOk, 'smart').ok, true);

  const proxTight = core.parseQuery('"العلم الحق"~2');
  assert.equal(core.matchPage(text, proxTight, 'smart').ok, false);

  const neg = core.parseQuery('العلم -الخرافة');
  assert.equal(core.matchPage(text, neg, 'smart').ok, true);

  const negHit = core.parseQuery('العلم -المؤمن');
  assert.equal(core.matchPage(text, negHit, 'smart').ok, false);
});

test('parseRawTextFootnotes handles tatweel dividers, continuous numbering (14), compact 1-text, and guards false positives', () => {
  // 1) Tatweel divider + compact 1-نص
  const tatweelPage = [
    'قال الشارح في بيان أصل المسألة الكلامية (١).',
    'وقد أشار المحقق إلى هذا المعنى في موضع آخر (٢).',
    'ــــــــــــــــــــــــ',
    '١-تفسير الطبري ١٢/٣٤.',
    '٢- فتح الباري ٤/١١٢.',
  ].join('\n');
  const p1 = reader.parseRawTextFootnotes(tatweelPage);
  assert.ok(p1, 'Tatweel divider page must parse footnotes');
  assert.equal(p1.items.length, 2);
  assert.equal(p1.items[0].key, '1');
  assert.equal(p1.items[1].key, '2');

  // 2) Continuous chapter numbering without divider starting at (١٤)
  const contPage = [
    'ذكر المصنف هذا الخبر في باب العلم من صحيحه (١٤).',
    'ثم ساق بقية الإسناد إلى شيخه دون انقطاع.',
    'وهو قول جمهور الفقهاء في المسألة (١٥).',
    'وزاد بعضهم قيداً في شروط العمل به.',
    '(١٤) أخرجه البخاري في كتاب العلم، باب فضل من علم وعلم.',
    '(١٥) يُنظر: المجموع للنووي ٣/١٨.',
  ].join('\n');
  const p2 = reader.parseRawTextFootnotes(contPage);
  assert.ok(p2, 'Continuous numbering page starting at (١٤) must parse footnotes');
  assert.equal(p2.items.length, 2);
  assert.equal(p2.items[0].key, '14');
  assert.equal(p2.items[1].key, '15');

  // 3) Historical date range 1440-1445 must NOT trigger footnote splitter
  const plainYearsPage = [
    'وقعت هذه الأحداث التاريخية في بلاد الشام.',
    'وقد أرّخ لها المؤرخون في مصنفاتهم.',
    '١٤٤٠-١٤٤٥ هجرية كانت سنوات تحول علمي كبير.',
  ].join('\n');
  const p3 = reader.parseRawTextFootnotes(plainYearsPage);
  assert.equal(p3, null, 'Year range must not false-trigger footnote extraction');
});

test('parseRawTextFootnotes & normalizeStructuredFootnotes handle all real Arabic book layouts', () => {
  // Short 3-line page
  const shortPage = 'متن (١).\n───\n(١) هامش.';
  const s = reader.parseRawTextFootnotes(shortPage);
  assert.ok(s, 'Short 3-line page must parse');
  assert.equal(s.dividerText, '───');
  assert.equal(s.items[0].hasMarker, true);

  // Heavy commentary page: 2 matn lines + divider + 6 footnote lines
  const heavy = [
    'قال المصنف في المتن (١).',
    'وهذا نص المتن الثاني (٢).',
    '────────',
    '(١) شرح طويل جداً يمتد على أسطر.',
    'السطر الثاني من الشرح.',
    'السطر الثالث من الشرح.',
    'السطر الرابع من الشرح.',
    '(٢) شرح آخر.',
    'تكملة الشرح.',
  ].join('\n');
  const h = reader.parseRawTextFootnotes(heavy);
  assert.ok(h, 'Heavy commentary page must parse');
  assert.equal(h.dividerText, '────────');
  assert.equal(h.items.length, 2);

  // Continuation footnote without marker (more footnote lines than matn)
  const contNoMark = [
    'متن قصير أول.',
    'متن قصير ثانٍ.',
    '________',
    'تتمة حاشية الصفحة السابقة التي بدأت هناك واستمرت هنا.',
    'السطر الثاني من التتمة.',
    'السطر الثالث من التتمة.',
    'السطر الرابع من التتمة.',
  ].join('\n');
  const cm = reader.parseRawTextFootnotes(contNoMark);
  assert.ok(cm, 'Continuation footnote without marker must parse');
  assert.equal(cm.dividerText, '________');

  // Continuous bare numbering without divider (14-)
  const bare14 = [
    'ذكر هذا المعنى (١٤) في باب العلم.',
    'ثم قال بعده كلاماً كثيراً.',
    'وهو مذهب الجمهور في المسألة.',
    '١٤- تفسير الطبري ٥/٢٣.',
  ].join('\n');
  const b14 = reader.parseRawTextFootnotes(bare14);
  assert.ok(b14, 'Continuous bare numbering (14-) with matching ref above must parse');
  assert.equal(b14.items[0].key, '14');

  // Ornate brackets ﴿١﴾, braces {١}, colon ١:, superscript ¹
  const ornate = 'قال الشيخ ﴿١﴾ هذا القول.\nوهو الصحيح.\n────────\n﴿١﴾ الكافي ج ١ ص ٢٢.';
  const o = reader.parseRawTextFootnotes(ornate);
  assert.ok(o && o.items[0].hasMarker && o.items[0].key === '1', 'Ornate brackets ﴿١﴾ must parse with marker');

  const braces = 'قال المصنف {٢} كذا.\nوتابعه غيره.\n────────\n{٢} التهذيب ٣/٤٥.';
  const br = reader.parseRawTextFootnotes(braces);
  assert.ok(br && br.items[0].hasMarker && br.items[0].key === '2', 'Braces {٢} must parse with marker');

  const colon = 'قال المؤلف (١) هذا القول.\nوهو واضح.\n-----\n١: المصدر، ص ١٠.';
  const co = reader.parseRawTextFootnotes(colon);
  assert.ok(co && co.items[0].hasMarker && co.items[0].key === '1', 'Colon marker ١: must parse with marker');

  const sup = 'قال المؤلف ¹ هذا القول.\nوهو واضح.\n¹ المصدر، ص ١٠.';
  const sp = reader.parseRawTextFootnotes(sup);
  assert.ok(sp && sp.items[0].hasMarker && sp.items[0].key === '1', 'Superscript ¹ must parse with marker');

  // Fullwidth underscore & 2-char divider
  const fw = 'قال المؤلف (١) هذا القول.\nوهو واضح.\n＿＿＿＿\n(١) المصدر، ص ١٠.';
  assert.equal(reader.parseRawTextFootnotes(fw)?.dividerText, '＿＿＿＿');
  const two = 'قال المؤلف (١) هذا القول.\nوهو واضح.\n──\n(١) المصدر، ص ١٠.';
  assert.equal(reader.parseRawTextFootnotes(two)?.dividerText, '──');

  // CRLF and U+2028 line breaks
  const crlf = 'قال المؤلف (١).\r\n────\r\n(١) مرجع مهم.';
  assert.equal(reader.parseRawTextFootnotes(crlf)?.items[0].key, '1');
  const lsep = 'قال المؤلف (١).\u2028────\u2028(١) مرجع مهم.';
  assert.equal(reader.parseRawTextFootnotes(lsep)?.items[0].key, '1');

  // Structured footnotes field (string & array of objects)
  const stStr = reader.normalizeStructuredFootnotes('(١) الحاشية الأولى.\n(٢) الحاشية الثانية.');
  assert.equal(stStr?.items.length, 2);
  const stArr = reader.normalizeStructuredFootnotes([{ number: '١', text: 'نص الحاشية' }, { label: '٢', text: 'حاشية ثانية' }]);
  assert.equal(stArr?.items.length, 2);
  assert.equal(stArr?.items[0].key, '1');
});

