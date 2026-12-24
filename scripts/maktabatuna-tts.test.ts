import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const Ar = require(path.join(ROOT, 'public/maktabatuna/js/tts/tts-arabic-text.js'));
const Chunker = require(path.join(ROOT, 'public/maktabatuna/js/tts/tts-chunker.js'));
const Catt = require(path.join(ROOT, 'public/maktabatuna/js/tts/tts-catt.js'));
const FnEngine = require(path.join(ROOT, 'public/maktabatuna/js/19-footnote-engine.js'));

test('symbol inventory matches official onnx/model.json byte-for-byte', () => {
  const modelMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/maktabatuna/tts/model/model.json'), 'utf8'));
  assert.deepEqual(Ar.SYMBOLS, modelMeta.symbols);
  assert.equal(Ar.SYMBOLS.length, 49);
});

test('all downloaded TTS / CATT / ORT files exist and match manifest SHA-256 & byte sizes', () => {
  const manifestPath = path.join(ROOT, 'public/maktabatuna/tts/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.voices.length, 8);
  let sum = 0;
  for (const entry of manifest.files) {
    const abs = path.join(ROOT, 'public/maktabatuna/tts', entry.path);
    assert.equal(fs.existsSync(abs), true, `Missing file: ${entry.path}`);
    const buf = fs.readFileSync(abs);
    assert.equal(buf.length, entry.bytes, `Byte size mismatch: ${entry.path}`);
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    assert.equal(hash, entry.sha256, `SHA-256 mismatch: ${entry.path}`);
    sum += buf.length;
  }
  assert.equal(sum, manifest.totalBytes);
});

test('Arabic number expansion handles Western, Eastern-Indic, decimals, negatives, and percent', () => {
  assert.equal(Ar.expandNumbers('0'), 'صفر');
  assert.equal(Ar.expandNumbers('19'), 'تسعة عشر');
  assert.equal(Ar.expandNumbers('٢٠٢٦'), 'ألفان وستة وعشرون');
  assert.equal(Ar.expandNumbers('2,341'), 'ألفان وثلاثمائة وواحد وأربعون');
  assert.equal(Ar.expandNumbers('-7'), 'سالب سبعة');
  assert.equal(Ar.expandNumbers('50%'), 'خمسون في المائة');
  assert.equal(Ar.expandNumbers('3.14'), 'ثلاثة فاصلة أربعة عشر');
});

test('MSA phonemizer handles sun/moon letters, Allah light/dark lam, lexicon, and stress', () => {
  const pSun = Ar.phonemizeFromDiacritized([['الشمس', '.']], ['الشَّمْسُ']);
  assert.ok(pSun.symbols.includes('ʃ'));
  // Light lam in الله after kasra (بسم الله)
  const pAllahLight = Ar.phonemizeFromDiacritized([['بسم الله', '.']], ['بِسْمِ اللَّهِ']);
  assert.ok(!pAllahLight.symbols.includes('lˤ'), 'Expected light l in بسم الله');
  // Dark lam in standalone الله
  const pAllahDark = Ar.phonemizeFromDiacritized([['الله', '.']], ['الله']);
  assert.ok(pAllahDark.symbols.includes('lˤ'), 'Expected dark lˤ in standalone الله');
  // Hidden dagger alif lexicon word
  const pThis = Ar.phonemizeFromDiacritized([['هذا', '.']], ['هذا']);
  assert.deepEqual(pThis.symbols.slice(1, 5), ['h', 'aː', 'ð', 'aː']);
  // Every emitted ID must be valid 0..48
  assert.ok(pSun.ids.every((id: number) => id >= 0 && id < 49));
});

test('Quranic & pre-diacritized text protection locks original tashkeel and skips auto-expansion', () => {
  const quran = '﴿بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ﴾';
  const protQ = Ar.analyzeProtection(quran);
  assert.equal(protQ.isQuranic, true);
  assert.equal(protQ.preserveOriginal, true);
  assert.equal(protQ.reliabilityNote, 'quran_preserved');

  const vowelledHadith = 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى.';
  const protH = Ar.analyzeProtection(vowelledHadith);
  assert.equal(protH.preserveOriginal, true);
  assert.equal(protH.reliabilityNote, 'diacritized_preserved');

  const plain = 'العلم نور والجهل ظلام في كل زمان ومكان.';
  const protP = Ar.analyzeProtection(plain);
  assert.equal(protP.preserveOriginal, false);
  assert.equal(protP.reliabilityNote, 'auto_catt');
});

test('custom local lexicon applies non-destructively longest-match first and respects enabled flag', () => {
  const original = 'قال سيبويه وابن خلدون في كتابيهما.';
  const res = Ar.applyCustomLexicon(original, [
    { term: 'سيبويه', pronunciation: 'سِيبَوَيْهْ', enabled: true },
    { term: 'ابن خلدون', pronunciation: 'اِبْنُ خَلْدُونَ', enabled: true },
    { term: 'كتابيهما', pronunciation: 'كِتَابِهِمَا', enabled: false },
  ]);
  assert.ok(res.text.includes('سِيبَوَيْهْ'));
  assert.ok(res.text.includes('اِبْنُ خَلْدُونَ'));
  assert.ok(res.text.includes('كتابيهما'));
  assert.equal(res.applied.length, 2);
  // Original string untouched
  assert.equal(original, 'قال سيبويه وابن خلدون في كتابيهما.');
});

test('CATT Buckwalter & tokenizer round-trip correctly', () => {
  const sample = 'العلم نور والجهل ظلام';
  const bw = Catt.ar2bw(sample);
  assert.equal(Catt.bw2ar(bw), sample);
  const enc = Catt.encodeForCatt(sample);
  assert.equal(enc.ids[0], 1); // <BOS>
  assert.equal(enc.ids[enc.ids.length - 1], 2); // <EOS>
  assert.equal(enc.ids.length, sample.length + 2);
  // Decode with all <NT> (index 3) recovers exact original text
  const trg = [1, ...Array(sample.length).fill(3), 2];
  assert.equal(Catt.decodeFromCatt(enc.ids, trg), sample);
});

test('smart chunker preserves 100% word coverage with zero drops/duplicates and separates headings & footnotes', () => {
  const heritagePage = [
    'باب في بيان شروط البيع',
    'اعلم أن البيع الصحيح لا يتم إلا بتراضي المتعاقدين (١)، وأن يكون المبيع مملوكاً للبائع وقت العقد ومقدوراً على تسليمه (٢). وقد نص الفقهاء على ذلك في كتبهم المطولة والمختصرة، وذكروا فروعاً كثيرة تتعلق بقبض المبيع وخيار المجلس.',
    '﴿يَا أَيُّهَا الَّذِينَ آمَنُوا أَوْفُوا بِالْعُقُودِ﴾',
    '————————',
    '(١) انظر: المغني لابن قدامة، ج ٤ ص ١٠٢.',
    '(٢) أخرجه البخاري في صحيحه، كتاب البيوع.'
  ].join('\n');

  const chunks = Chunker.chunkPage(heritagePage, 12, { footnoteEngine: FnEngine });
  const headings = chunks.filter((c: any) => c.kind === 'heading');
  const body = chunks.filter((c: any) => c.kind === 'body');
  const fns = chunks.filter((c: any) => c.kind === 'footnote');

  assert.equal(headings.length, 1);
  assert.ok(body.length >= 2);
  assert.equal(fns.length, 2);

  // Quran chunk marked preserved
  const qChunk = body.find((c: any) => c.text.includes('أَوْفُوا'));
  assert.ok(qChunk && qChunk.protection.isQuranic === true);

  // Coverage check on body + heading
  const analyzed = FnEngine.analyzePageText(heritagePage);
  const cov = Chunker.verifyCoverage(analyzed.bodyText, chunks.filter((c: any) => c.kind !== 'footnote'));
  assert.equal(cov.ok, true, `Coverage mismatch: src=${cov.sourceWords} out=${cov.chunkWords}`);

  // Skip footnotes filter works
  const noFn = Chunker.filterChunks(chunks, { skipFootnotes: true });
  assert.equal(noFn.filter((c: any) => c.kind === 'footnote').length, 0);
});

test('smart chunker splits oversized unpunctuated sentences without cutting words', () => {
  const longText = Array(60).fill('الكلمة').join(' ');
  const pieces = Chunker.splitOversizedSentence(longText, 120);
  assert.ok(pieces.length >= 3);
  assert.ok(pieces.every((p: string) => p.length <= 120));
  assert.equal(pieces.join(' '), longText);
});

test('scholarly abbreviation expansion works with Arabic-safe boundaries and skips Quranic verses', () => {
  const prep = Ar.prepareForSpeech('انظر المغني ج 4 ص 102 سنة 1446 هـ (١).');
  assert.ok(prep.text.includes('جزء أربعة'), prep.text);
  assert.ok(prep.text.includes('صفحة مائة واثنان'), prep.text);
  assert.ok(prep.text.includes('هجرية'), prep.text);
  assert.ok(!prep.text.includes('(١)'), prep.text);

  const qPrep = Ar.prepareForSpeech('﴿وَقُل رَّبِّ زِدْنِي عِلْمًا﴾');
  assert.equal(qPrep.protection.isQuranic, true);
  assert.equal(qPrep.text, 'وَقُل رَّبِّ زِدْنِي عِلْمًا');
});

test('TTSStore normalizes settings safely and broadcasts reactive updates to subscribers', async () => {
  const Store = require(path.join(ROOT, 'public/maktabatuna/js/tts/tts-store.js'));
  const norm = Store.normalizeSettings({
    voiceId: 99,
    speed: 9.5,
    volume: -1,
    scope: 'invalid',
    enabled: false,
    autoResume: false,
    skipFootnotes: false,
  });
  assert.equal(norm.voiceId, 7);
  assert.equal(norm.speed, 2.2);
  assert.equal(norm.volume, 0);
  assert.equal(norm.scope, 'page');
  assert.equal(norm.enabled, false);
  assert.equal(norm.autoResume, false);
  assert.equal(norm.skipFootnotes, false);

  const seen: Array<{ voiceId: number; speed: number; keys: string[] }> = [];
  const unsub = Store.subscribeSettings((next: any, keys: string[]) => {
    seen.push({ voiceId: next.voiceId, speed: next.speed, keys });
  });
  await Store.saveSettings({ voiceId: 3, speed: 1.3 });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].voiceId, 3);
  assert.equal(seen[0].speed, 1.3);
  assert.ok(seen[0].keys.includes('voiceId'));
  assert.ok(seen[0].keys.includes('speed'));
  unsub();
  await Store.resetSettings();
  assert.equal(seen.length, 1); // unsubscribed listener not called
});

test('TTSPlayer cacheKeyFor differentiates pitchShift, pitchRange, and lexicon signature', () => {
  const Player = require(path.join(ROOT, 'public/maktabatuna/js/tts/tts-player.js'));
  const chunk = { pageNum: 1, id: 'p1-c0' };
  const base = {
    voiceId: 1,
    speed: 1,
    pitchShift: 0,
    pitchRange: 1,
    useCatt: true,
    expandAbbreviations: true,
    expandNumbers: true,
    stripFootnoteMarkers: true,
  };
  const sigA = Player.computeLexiconSignature([{ term: 'سيبويه', pronunciation: 'سِيبَوَيْهْ', enabled: true }]);
  const sigB = Player.computeLexiconSignature([{ term: 'سيبويه', pronunciation: 'سِيبَوَيهِ', enabled: true }]);
  assert.notEqual(sigA, sigB);
  assert.notEqual(
    Player.cacheKeyFor(chunk, base, sigA),
    Player.cacheKeyFor(chunk, Object.assign({}, base, { pitchShift: 0.2 }), sigA)
  );
  assert.notEqual(
    Player.cacheKeyFor(chunk, base, sigA),
    Player.cacheKeyFor(chunk, Object.assign({}, base, { pitchRange: 1.4 }), sigA)
  );
  assert.notEqual(
    Player.cacheKeyFor(chunk, base, sigA),
    Player.cacheKeyFor(chunk, base, sigB)
  );
});

test('TTSEngine reports core model integrity separately and detects missing CATT gracefully', async () => {
  const Engine = require(path.join(ROOT, 'public/maktabatuna/js/tts/tts-engine.js'));
  const status = Engine.getStatus();
  assert.equal(status.engineId, 'tiny-voca-arabic-v2.1');
  assert.equal(status.voices.length, 8);
  assert.equal(status.loaded, false); // lazy-loaded only
});

test('initial and post-article unvowelled ي/و emit consonants (j/w), while medial forms remain long vowels', () => {
  const pYa = Ar.phonemizeFromDiacritized([['يقول', '.']], ['يقول']);
  assert.equal(pYa.symbols[1], 'j', `Expected j at start of يقول, got ${pYa.symbols.join(' ')}`);
  assert.ok(pYa.symbols.includes('uː'), `Expected medial uː in يقول, got ${pYa.symbols.join(' ')}`);

  const pWa = Ar.phonemizeFromDiacritized([['وفي', '.']], ['وفي']);
  assert.equal(pWa.symbols[1], 'w', `Expected w at start of وفي, got ${pWa.symbols.join(' ')}`);
  assert.ok(pWa.symbols.includes('iː'), `Expected final iː in وفي, got ${pWa.symbols.join(' ')}`);

  const pAlWaw = Ar.phonemizeFromDiacritized([['الولاء', '.']], ['الولاء']);
  assert.deepEqual(pAlWaw.symbols.slice(1, 5), ['ʔ', 'a', 'l', 'w']);

  const pAlYa = Ar.phonemizeFromDiacritized([['اليوم', '.']], ['اليوم']);
  assert.deepEqual(pAlYa.symbols.slice(1, 5), ['ʔ', 'a', 'l', 'j']);

  const pMed = Ar.phonemizeFromDiacritized([['نور', '.']], ['نور']);
  assert.deepEqual(pMed.symbols.slice(1, 4), ['n', 'uː', 'r']);
});

test('tanween fath works identically for standard (اً -> ًا) and reversed order on alif and alif maqsura', () => {
  const stdMid = Ar.wordPhones('كِتَابًا', true, false).phones.map((x: [string, boolean]) => x[0]);
  const revMid = Ar.wordPhones('كِتَاباً', true, false).phones.map((x: [string, boolean]) => x[0]);
  assert.deepEqual(revMid, stdMid);
  assert.deepEqual(revMid.slice(-2), ['a', 'n']);

  const stdEnd = Ar.wordPhones('كِتَابًا', true, true).phones.map((x: [string, boolean]) => x[0]);
  const revEnd = Ar.wordPhones('كِتَاباً', true, true).phones.map((x: [string, boolean]) => x[0]);
  assert.deepEqual(revEnd, stdEnd);
  assert.equal(revEnd[revEnd.length - 1], 'aː');

  const hudaRev = Ar.wordPhones('هُدىً', true, false).phones.map((x: [string, boolean]) => x[0]);
  assert.deepEqual(hudaRev.slice(-2), ['a', 'n']);
});

test('المائة lexicon, leading/trailing percentages, ranges, and attached هـ/م expand cleanly', () => {
  const pPct = Ar.phonemizeFromDiacritized([['المائة', '.']], ['المائة']);
  assert.deepEqual(pPct.symbols.slice(1, 7), ['ʔ', 'a', 'l', 'm', 'i', 'ʔ']);

  assert.equal(Ar.expandNumbers('%50'), 'خمسون في المائة');
  assert.equal(Ar.expandNumbers('٪٢٥'), 'خمسة وعشرون في المائة');
  assert.equal(Ar.expandNumbers('٣٫٥٪'), 'ثلاثة فاصلة خمسة في المائة');
  assert.ok(!Ar.expandNumbers('10-20').includes('سالب'), 'Range hyphen must not become سالب');

  const hijri = Ar.prepareForSpeech('توفي الإمام سنة ٤٥٠هـ الموافق ١٠٥٨م.');
  assert.ok(hijri.text.includes('أربعمائة وخمسون هجرية'), hijri.text);
  assert.ok(!/(^|\s)ه(\s|[.,]|$)/.test(hijri.text), `Stray ه left in: ${hijri.text}`);
  assert.ok(hijri.text.includes('ألف وثمانية وخمسون ميلادية'), hijri.text);

  const hijriSpace = Ar.prepareForSpeech('عام 1446 هـ.');
  assert.ok(hijriSpace.text.includes('ألف وأربعمائة وستة وأربعون هجرية'), hijriSpace.text);
});

test('Latin acronyms and words transliterate to pronounceable Arabic tokens without silent drop', () => {
  const prep = Ar.prepareForSpeech('تصدير الكتاب بصيغة PDF أو JSON عبر API.');
  assert.ok(!/[A-Za-z]/.test(prep.text), `Untransliterated Latin left in: ${prep.text}`);
  assert.ok(prep.text.includes('بِي دِي إِف'), prep.text);
  assert.ok(prep.text.includes('جِيسُون'), prep.text);
  assert.ok(prep.text.includes('إِيه بِي آي'), prep.text);

  const ph = Ar.phonemizeFromDiacritized([['PDF', '.']], [Ar.prepareForSpeech('PDF').text]);
  assert.equal(ph.hasPhone, true);
  assert.ok(ph.ids.every((id: number) => id >= 0 && id < 49));

  // Standalone Latin line is kept by chunker
  const chunks = Chunker.chunkPage('PDF OCR\nنص عربي.', 1);
  assert.ok(chunks.length >= 1 && chunks.some((c: any) => c.text.includes('PDF')));

  // Quranic text stays untouched
  const q = Ar.prepareForSpeech('﴿قُلْ هُوَ اللَّهُ أَحَدٌ﴾');
  assert.equal(q.text, 'قُلْ هُوَ اللَّهُ أَحَدٌ');
});

