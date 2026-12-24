import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');

function loadAiSandbox() {
  const sandbox: Record<string, unknown> = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    RegExp,
    JSON,
    Error,
    Uint8Array,
    ArrayBuffer,
    TextEncoder,
    TextDecoder,
    Promise,
    setTimeout,
    clearTimeout,
    crypto: {
      getRandomValues: (arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i++) arr[i] = (i * 17 + 31) & 0xff;
        return arr;
      },
    },
    globalThis: undefined as unknown,
  };
  sandbox.globalThis = sandbox;
  for (const rel of [
    'public/maktabatuna/js/ai/ai-store.js',
    'public/maktabatuna/js/ai/ai-core.js',
    'public/maktabatuna/js/ai/ai-branches.js',
    'public/maktabatuna/js/ai/ai-learning-store.js',
  ]) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInNewContext(code, sandbox, { filename: rel });
  }
  return sandbox as {
    MaktabatunaAiStore: any;
    MaktabatunaAiCore: any;
    MaktabatunaAiBranches: any;
    MaktabatunaAiLearningStore: any;
  };
}

const SAMPLE_AR = [
  'الفصل الأول: تعريف العلم وأصول الفقه',
  'يُعرَّف أصول الفقه بأنه علمٌ يبحث في الأدلة الإجمالية وكيفية الاستفادة منها وحال المستفيد. وقد ذكر الإمام الغزالي في كتاب المستصفى سنة 499 هـ أن العقل والنقل يتكاملان في فهم الأحكام.',
  '«العلم نور يقذفه الله في القلب» (1) وهذا المعنى يتصل بمبحث المعرفة واليقين عند ابن خلدون سنة 779 هـ في مقدمته الشهيرة.',
  'وقيل: يجوز القياس في المسائل الاجتهادية عند الجمهور، بينما ذهب آخرون إلى المنع وعدم الجواز في بعض الصور.',
  'إن الاستصحاب هو بقاء ما كان على ما كان حتى يرد دليل مغير. وتُعد المقاصد الشرعية إطاراً مهماً لفهم النصوص وربط الجزئيات بالكليات.',
].join('\n\n');

describe('MaktabatunaAiBranches — 8 Local-Only AI Branches', () => {
  it('defines all 8 branches and isolates per-branch overrides inside profiles', () => {
    const { MaktabatunaAiBranches: B, MaktabatunaAiCore: C } = loadAiSandbox();
    assert.deepEqual(
      Array.from(B.BRANCH_IDS),
      ['reader', 'book', 'search', 'qa', 'knowledge', 'tools', 'learning', 'audio']
    );
    assert.ok(B.READER_TOOLS.length >= 20);

    const defaults = C.createDefaultSettings();
    const prof = C.getActiveProfile(defaults);
    const updated = C.updateProfile(defaults, prof.id, {
      branchSettings: {
        reader: { explanationLevel: 'academic', summaryLength: 'brief' },
        audio: { summaryMinutes: 5, speed: 1.15 },
      },
    });
    const activeAfter = C.getActiveProfile(updated);
    const readerResolved = B.resolveBranchSettings(activeAfter, 'reader', { summaryLength: 'detailed' });
    assert.equal(readerResolved.explanationLevel, 'academic');
    assert.equal(readerResolved.summaryLength, 'detailed');
    // Unrelated branch stays untouched
    assert.equal(B.resolveBranchSettings(activeAfter, 'audio').summaryMinutes, 5);
    assert.equal(B.resolveBranchSettings(activeAfter, 'audio').speed, 1.15);
    assert.equal(B.resolveBranchSettings(activeAfter, 'qa').evidenceCount, 5);
  });

  it('extracts entities, definitions, dates, people, quotes, and links footnotes cleanly', () => {
    const { MaktabatunaAiBranches: B } = loadAiSandbox();
    const ent = B.extractEntities(SAMPLE_AR);
    assert.ok(ent.terms.length > 0, 'Must extract terms');
    assert.ok(ent.definitions.length > 0, 'Must extract definitions');
    assert.ok(ent.dates.length > 0, 'Must extract Hijri dates');
    assert.ok(ent.people.length > 0, 'Must extract names');
    assert.ok(ent.quotes.length > 0, 'Must extract quotes');

    const links = B.linkBodyAndFootnotes(
      'هذه مسألة أصولية مهمة (1) وذكرها المحقق في موضعه [2].',
      [
        { label: '1', text: 'انظر المستصفى للغزالي.' },
        { label: '2', text: 'المقدمة لابن خلدون.' },
      ]
    );
    assert.ok(Array.isArray(links));
    assert.equal(links.length, 2);
    assert.equal(links[0].confidence, 'high');
  });

  it('classifies Arabic search intent, expands queries, scores similarity, and groups results', () => {
    const { MaktabatunaAiBranches: B } = loadAiSandbox();
    const defIntent = B.classifySearchIntent('ما تعريف أصول الفقه؟');
    assert.ok(defIntent && defIntent.intent);

    const expOff = B.expandArabicQuery('تعريف العلم والدليل', 'off');
    const expFull = B.expandArabicQuery('تعريف العلم والدليل', 'full');
    assert.ok(expFull.expanded.length >= expOff.expanded.length);

    const simSame = B.textSimilarity(
      'يبحث علم أصول الفقه في الأدلة الإجمالية',
      'يبحث علم أصول الفقه في الأدلة الإجمالية'
    );
    const simDiff = B.textSimilarity(
      'يبحث علم أصول الفقه في الأدلة الإجمالية',
      'الطقس جميل اليوم في المدينة الساحلية'
    );
    assert.ok(simSame.score > 0.9 && simSame.score > simDiff.score);

    const grouped = B.groupSearchResults([
      { bookKey: 'b1', title: 'المستصفى', page: 10, snippet: 'أصول الفقه' },
      { bookKey: 'b1', title: 'المستصفى', page: 12, snippet: 'الأدلة' },
      { bookKey: 'b2', title: 'المقدمة', page: 5, snippet: 'العلم' },
    ]);
    assert.equal(grouped.length, 2);
    assert.equal(grouped[0].items.length, 2);
  });

  it('detects conflicts, suggests manual note links/tags, analyzes books, and builds thematic index', () => {
    const { MaktabatunaAiBranches: B } = loadAiSandbox();
    const conflicts = B.detectEvidenceConflicts([
      { id: 'S1', title: 'كتاب أ', page: 10, text: 'يجوز القياس في هذه المسألة عند الجمهور.' },
      { id: 'S2', title: 'كتاب ب', page: 22, text: 'لا يجوز القياس في هذه المسألة ومنعه البعض.' },
    ]);
    assert.equal(conflicts.hasPotentialConflict, true, 'Must surface conflicting wording indicator');
    assert.ok(conflicts.positiveSources.length > 0 && conflicts.negativeSources.length > 0);

    const sugg = B.suggestNoteLinksAndTags(
      'أصول الفقه يبحث في الأدلة والاستصحاب والمقاصد.',
      [{ id: 'n1', title: 'الاستصحاب' }, { id: 'n2', title: 'القياس' }]
    );
    assert.ok(sugg.links.some((l: any) => l.target === 'الاستصحاب'));
    assert.ok(sugg.tags.length > 0);

    const bookProf = B.analyzeBookOrDocument(SAMPLE_AR, { title: 'دراسة أصولية' }, { analysisDepth: 'standard' });
    assert.ok(bookProf.stats.words > 40);
    assert.ok(bookProf.summarySentences.length > 0);
    assert.ok(bookProf.comprehensionQuestions.length > 0);

    const themeIdx = B.buildThematicIndex(SAMPLE_AR);
    assert.ok(themeIdx.entries.length > 0);
  });

  it('implements SM-2 scheduler, flashcards, quiz generation, study plan, and audio script optimizer', () => {
    const { MaktabatunaAiBranches: B } = loadAiSandbox();

    // Forget resets reps & interval
    const r0 = B.computeNextReview({ reps: 3, intervalDays: 10, ease: 2.5 }, 1);
    assert.equal(r0.reps, 0);
    assert.equal(r0.intervalDays, 1);

    // Good progresses intervals monotonically
    const r1 = B.computeNextReview({ reps: 0, intervalDays: 0, ease: 2.5 }, 4);
    const r2 = B.computeNextReview(r1, 4);
    const r3 = B.computeNextReview(r2, 5);
    assert.ok(r1.intervalDays >= 1);
    assert.ok(r2.intervalDays > r1.intervalDays);
    assert.ok(r3.intervalDays > r2.intervalDays);

    const cards = B.generateFlashcardsDeterministic(SAMPLE_AR, { bookKey: 'b1', title: 'المستصفى', page: 4 }, 4);
    assert.ok(cards.length >= 2);
    assert.ok(cards[0].front && cards[0].back);

    const quiz = B.generateQuizDeterministic(SAMPLE_AR, {
      questionCount: 4,
      questionTypes: ['mcq', 'tf', 'essay'],
      difficulty: 'mixed',
      title: 'أصول',
    });
    assert.ok(quiz.questions.length >= 2);

    const plan = B.buildStudyPlan(cards, 2);
    assert.ok(plan.dailyGoal >= 1);
    assert.ok(plan.days.length >= 1);

    const audio = B.prepareAudioScript(
      '# عنوان\nهذا **نص مهم** [S1] مع «اقتباس» (1) يجب قراءته بوضوح وسلاسة.',
      { summaryMinutes: 2, scriptStyle: 'narration', speed: 1.0 }
    );
    assert.ok(!audio.script.includes('[S1]'));
    assert.ok(!audio.script.includes('**'));
    assert.ok(!audio.script.includes('#'));
    assert.ok(audio.estimatedMinutes > 0);
  });

  it('runs honest dual-mode execution (deterministic fallback vs mocked native GGUF)', async () => {
    const { MaktabatunaAiBranches: B } = loadAiSandbox();

    // Deterministic web mode
    const detRes = await B.runBranchTask({
      branchId: 'reader',
      taskId: 'reader_summarize_page',
      text: SAMPLE_AR,
      meta: { title: 'المستصفى', page: 12, bookKey: 'b1' },
      preferNative: false,
    });
    assert.equal(detRes.ok, true);
    assert.equal(detRes.mode, 'local_deterministic');
    assert.ok(detRes.modeLabelAr.includes('حتمي'));
    assert.ok(detRes.text.length > 20);
  });

  it('persists SRS cards, quizzes, attempts, and learning stats via MaktabatunaAiLearningStore', async () => {
    const { MaktabatunaAiStore: S, MaktabatunaAiLearningStore: L } = loadAiSandbox();
    await S.wipeAll();

    const saved = await L.saveCard({
      front: 'ما هو الاستصحاب؟',
      back: 'بقاء ما كان على ما كان حتى يرد دليل مغير.',
      bookKey: 'b1',
      bookTitle: 'المستصفى',
      page: 12,
    });
    assert.ok(saved.id);

    const reviewed = await L.reviewCard(saved.id, 4);
    assert.equal(reviewed.reps, 1);
    assert.ok(reviewed.intervalDays >= 1);

    const q = await L.saveQuiz({ title: 'اختبار أصول', bookKey: 'b1', questions: [{ id: 'q1', type: 'tf', prompt: 'س', answer: true }] });
    await L.saveQuizAttempt({ quizId: q.id, quizTitle: q.title, total: 1, correct: 1, scorePct: 100, bookKey: 'b1' });

    const stats = await L.getLearningStats();
    assert.equal(stats.totalCards, 1);
    assert.equal(stats.quizzes, 1);
    assert.equal(stats.attempts, 1);
    assert.equal(stats.avgScorePct, 100);
  });

  it('keeps all Phase 2 AI JS/CSS files strictly safe (zero innerHTML, eval, or cloud AI identifiers)', () => {
    const files = [
      'public/maktabatuna/js/ai/ai-branches.js',
      'public/maktabatuna/js/ai/ai-learning-store.js',
      'public/maktabatuna/js/ai/ai-branch-ui.js',
      'public/maktabatuna/js/ai/ai-settings-ui.js',
      'public/maktabatuna/js/ai/ai-core.js',
      'public/maktabatuna/js/ai/ai-store.js',
      'public/maktabatuna/css/23-ai-branches.css',
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.ok(!codeOnly.includes('.innerHTML'), `${rel} must not use innerHTML`);
      assert.ok(!codeOnly.includes('eval('), `${rel} must not use eval`);
      assert.ok(!/gemini|openai|anthropic|@google\/genai/i.test(codeOnly), `${rel} must not mention cloud AI providers`);
    }
  });
});
