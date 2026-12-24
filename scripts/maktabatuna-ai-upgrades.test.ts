import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

const aiCore = require(path.join(ROOT, 'public/maktabatuna/js/ai/ai-core.js'));
const aiStoreMod = require(path.join(ROOT, 'public/maktabatuna/js/ai/ai-store.js'));
const aiBranches = require(path.join(ROOT, 'public/maktabatuna/js/ai/ai-branches.js'));
const aiLearning = require(path.join(ROOT, 'public/maktabatuna/js/ai/ai-learning-store.js'));

test('ai-core: trimMessagesToBudget preserves system prompt, latest user turn, and summarizes older turns', () => {
  const messages = [
    { role: 'system', content: 'أنت مساعد محلي.' },
    { role: 'user', content: 'سؤال قديم أول ' + 'كلمة '.repeat(120) },
    { role: 'assistant', content: 'إجابة قديمة أولى ' + 'تفصيل '.repeat(120) },
    { role: 'user', content: 'سؤال قديم ثانٍ ' + 'عبارة '.repeat(120) },
    { role: 'assistant', content: 'إجابة قديمة ثانية ' + 'شرح '.repeat(120) },
    { role: 'user', content: 'السؤال الأخير المهم' },
  ];
  const res = aiCore.trimMessagesToBudget(messages, 260);
  assert.ok(res.trimmedCount >= 1, 'should trim older turns');
  assert.equal(res.messages[0].role, 'system');
  assert.equal(res.messages[res.messages.length - 1].content, 'السؤال الأخير المهم');
  assert.ok(res.messages.some((m: any) => String(m.content).includes('ملخص') || String(m.content).includes('السابقة')));
});

test('ai-core: assessEvidenceSufficiency keeps string contract and isEvidenceSufficient handles both string and object', () => {
  assert.equal(aiCore.assessEvidenceSufficiency([], null), 'insufficient');
  assert.equal(aiCore.isEvidenceSufficient('insufficient'), false);
  assert.equal(aiCore.isEvidenceSufficient('partial'), true);
  assert.equal(aiCore.isEvidenceSufficient('sufficient'), true);
  assert.equal(aiCore.isEvidenceSufficient([{ id: 'S1', text: 'نص طويل جداً وموثّق عن موضوع الفقه والأصول' }], { grounded: true }), true);
});

test('ai-core: generate forwards branchId, honors caller settings, and executes safe read-only tool loop', async () => {
  const localAi = require(path.join(ROOT, 'public/maktabatuna/js/27-local-ai.js'));
  let capturedReq: any = null;
  let genCall = 0;

  const mockBridge = {
    getStatus: async () => ({
      state: 'ready',
      nativeAvailable: true,
      modelLoaded: true,
      activeModelId: 'm1',
      modelInfo: { loaded: true, supportsToolTemplate: true, supportsMultiTurn: true, hasChatTemplate: true, nCtx: 2048 },
    }),
    generate: async (req: any) => {
      genCall += 1;
      if (genCall === 1) {
        capturedReq = req;
        return { text: '{"tool":"search_library","arguments":{"query":"القياس"}}', finishReason: 'stop' };
      }
      return { text: 'بحسب نتيجة البحث [S1] ورد القياس في كتاب الأصول ص 12.', finishReason: 'stop' };
    },
  };

  const mockToolRuntime = {
    parseToolCallJson: localAi.parseToolCallJson,
    listTools: () => [
      { name: 'search_library', readOnly: true, description: 'البحث في المكتبة' },
      { name: 'read_aloud', readOnly: false, description: 'قراءة صوتية' },
    ],
    executeTool: async (name: string, args: any) => ({
      ok: true,
      name,
      data: { hits: [{ title: 'كتاب الأصول', page: 12, query: args?.query }] },
    }),
  };

  const settings = aiCore.createDefaultSettings();
  settings.engineConfig.enableToolCalling = true;
  const active = settings.profiles.find((p: any) => p.id === settings.activeProfileId);
  active.persona.customInstructions = 'أسلوب-خاص-فريد';
  settings.taskModels.qa = 'm1';

  const res = await aiCore.generate({
    branchId: 'qa',
    settings,
    bridge: mockBridge,
    toolRuntime: mockToolRuntime,
    activeModel: { id: 'm1', metadata: { supportsToolTemplate: true, hasChatTemplate: true, contextLength: 2048 } },
    userPrompt: 'ما ورد عن القياس؟',
    sources: [{ id: 'S1', title: 'كتاب الأصول', page: 12, text: 'القياس دليل شرعي معتبر في أصول الفقه.' }],
  });

  assert.equal(res.ok, true);
  assert.ok(capturedReq, 'should invoke bridge.generate');
  assert.ok(JSON.stringify(capturedReq.messages || '').includes('أسلوب-خاص-فريد'), 'must honor caller settings');
  assert.ok(Array.isArray(res.toolCalls) && res.toolCalls.length === 1, 'should execute bounded read-only tool call');
  assert.equal(res.toolCalls[0].tool, 'search_library');
  assert.ok(res.text.includes('كتاب الأصول'));
});

test('ai-core: non-readOnly tool call (read_aloud) is skipped with APPROVAL_REQUIRED', async () => {
  const localAi = require(path.join(ROOT, 'public/maktabatuna/js/27-local-ai.js'));
  let executed = false;

  const mockBridge = {
    getStatus: async () => ({
      state: 'ready',
      nativeAvailable: true,
      modelLoaded: true,
      activeModelId: 'm1',
      modelInfo: { loaded: true, supportsToolTemplate: true, supportsMultiTurn: true, hasChatTemplate: true, nCtx: 2048 },
    }),
    generate: async () => ({
      text: '{"tool":"read_aloud","arguments":{"text":"مرحبا"}}',
      finishReason: 'stop',
    }),
  };

  const mockToolRuntime = {
    parseToolCallJson: localAi.parseToolCallJson,
    listTools: () => [
      { name: 'read_aloud', readOnly: false, description: 'قراءة صوتية' },
    ],
    executeTool: async () => {
      executed = true;
      return { ok: true };
    },
  };

  const settings = aiCore.createDefaultSettings();
  settings.engineConfig.enableToolCalling = true;
  const res = await aiCore.generate({
    branchId: 'audio',
    settings,
    bridge: mockBridge,
    toolRuntime: mockToolRuntime,
    activeModel: { id: 'm1', metadata: { supportsToolTemplate: true, hasChatTemplate: true, contextLength: 2048 } },
    userPrompt: 'اقرأ النص',
    sources: [{ id: 'S1', title: 'صفحة', page: 1, text: 'نص تجريبي.' }],
  });

  assert.equal(res.ok, true);
  assert.equal(executed, false, 'read_aloud must NOT auto-execute without approval');
  assert.ok(Array.isArray(res.toolCalls) && res.toolCalls[0]?.skipped === 'APPROVAL_REQUIRED');
});

test('ai-branches: FSRS scheduler migrates SM-2 card losslessly and updates stability', () => {
  const sm2Card = { id: 'c1', reps: 2, intervalDays: 6, ease: 2.5, mastery: 55 };
  const now = 1_700_000_000_000;
  const good = aiBranches.computeNextReviewByStyle(sm2Card, 4, 'fsrs', now);
  assert.equal(good.scheduler, 'fsrs');
  assert.ok(good.stability > 0);
  assert.ok(good.intervalDays >= 1);
  assert.ok(good.dueAtMs > now);

  const lapse = aiBranches.computeNextReviewByStyle(good, 1, 'fsrs', now + 1000);
  assert.equal(lapse.lapses, 1);
  assert.ok(lapse.stability <= good.stability);
  assert.equal(lapse.intervalDays, 1);
});

test('ai-branches: chunkTextForRag, reciprocalRankFusion, and rerankPassages work deterministically', () => {
  const longText = Array.from({ length: 12 }, (_, i) => `فقرة رقم ${i + 1} تتحدث عن أصول الفقه والاجتهاد والاستنباط ومباحث الدلالات.`).join('\n\n');
  const chunks = aiBranches.chunkTextForRag(longText, { chunkSizeChars: 260, overlapChars: 40 });
  assert.ok(chunks.length >= 2);

  const fused = aiBranches.reciprocalRankFusion([
    [{ id: 'a', text: 'القياس دليل شرعي مهم' }, { id: 'b', text: 'مقدمة عامة في الأدب' }],
    [{ id: 'c', text: 'حاشية حول القياس في الأصول' }, { id: 'a', text: 'القياس دليل شرعي مهم' }],
  ]);
  assert.equal(fused[0].id, 'a', 'item appearing in both ranked lists should fuse to top');

  const reranked = aiBranches.rerankPassages('القياس في الأصول', [
    { id: 'x', text: 'رحلات بحرية وتاريخ قديم' },
    { id: 'y', text: 'مبحث القياس في أصول الفقه وتعريفه وشروطه' },
  ], { limit: 2 });
  assert.equal(reranked[0].id, 'y');
});

test('ai-branches: analyzeWholeBook produces honest coverage percentage and grounded page citations', () => {
  const pages = [
    { page: 1, text: 'مقدمة في أصول البحث العلمي. المنهج يقوم على التوثيق والمراجعة الدقيقة للمصادر.' },
    { page: 2, text: 'تعريف: التحقيق هو إخراج النص التراثي على الصورة التي أرادها مؤلفه رحمه الله سنة 450 هـ.' },
    { page: 3, text: 'فصل في جمع النسخ الخطية والمقابلة بينها وإثبات الفروق في الحواشي السفلية.' },
  ];
  const report = aiBranches.analyzeWholeBook(pages, { title: 'منهج التحقيق', totalPages: 10 }, { topicGrouping: 'themes', summaryFormat: 'structured' });
  assert.equal(report.coverage.processedPages, 3);
  assert.equal(report.coverage.totalPages, 10);
  assert.equal(report.coverage.coveragePct, 30);
  assert.equal(report.coverage.isComplete, false);
  const formatted = aiBranches.formatWholeBookReport(report, { topicGrouping: 'themes', summaryFormat: 'structured', extractKinds: ['terms', 'dates'] });
  assert.ok(formatted.includes('30%'));
  assert.ok(formatted.includes('منهج التحقيق'));
});

test('ai-learning-store: full CRUD for cards, search filters, FSRS review, and quiz attempt history', async () => {
  const prevBr = (globalThis as any).MaktabatunaAiBranches;
  (globalThis as any).MaktabatunaAiBranches = aiBranches;
  try {
    const store = aiStoreMod.createStore({ forceMemory: true });
    await aiLearning.saveCard({ id: 'card1', front: 'ما هو القياس؟', back: 'إلحاق فرع بأصل لعلة جامعة.', bookTitle: 'الأصول', difficulty: 'easy', page: 5 }, store);
    await aiLearning.saveCard({ id: 'card2', front: 'ما هو الاستحسان؟', back: 'العدول عن قياس جلي لقياس خفي.', bookTitle: 'القواعد', difficulty: 'hard', page: 9 }, store);

    const found = await aiLearning.searchCards({ query: 'القياس', bookTitle: 'الأصول' }, store);
    assert.equal(found.length, 1);
    assert.equal(found[0].id, 'card1');

    const edited = await aiLearning.updateCard('card1', { back: 'إلحاق أمر بآخر لعلة مشتركة.', difficulty: 'medium' }, store);
    assert.equal(edited.difficulty, 'medium');
    assert.ok(edited.back.includes('مشتركة'));

    const reviewed = await aiLearning.reviewCard('card1', 4, { store, reviewStyle: 'fsrs', nowMs: 1_700_000_000_000 });
    assert.equal(reviewed.scheduler, 'fsrs');
    assert.ok(reviewed.stability > 0);

    await aiLearning.deleteCard('card2', store);
    const remaining = await aiLearning.listCards('', store);
    assert.equal(remaining.length, 1);

    await aiLearning.saveQuiz({ id: 'qz1', title: 'اختبار الأصول', bookKey: 'b1', questions: [{ id: 'q1', type: 'tf', prompt: 'س', options: ['صح', 'خطأ'], correctIndex: 0 }] }, store);
    await aiLearning.saveQuizAttempt({ id: 'att1', quizId: 'qz1', quizTitle: 'اختبار الأصول', total: 4, correct: 3, scorePct: 75, bookKey: 'b1' }, store);
    const attempts = await aiLearning.listQuizAttempts('qz1', store);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].scorePct, 75);

    await aiLearning.deleteQuizAttempt('att1', store);
    assert.equal((await aiLearning.listQuizAttempts('', store)).length, 0);
    await aiLearning.deleteQuiz('qz1', store);
    assert.equal((await aiLearning.listQuizzes('', store)).length, 0);
  } finally {
    if (prevBr === undefined) delete (globalThis as any).MaktabatunaAiBranches;
    else (globalThis as any).MaktabatunaAiBranches = prevBr;
  }
});

test('static checks: native JNI has LCP KV cache reuse, double-BOS guard, and Android assets match web', () => {
  const jni = fs.readFileSync(path.join(ROOT, 'android/app/src/main/cpp/maktabatuna_llama_jni.cpp'), 'utf8');
  assert.ok(jni.includes('last_tokens'), 'JNI must track last_tokens for KV LCP prefix reuse');
  assert.ok(jni.includes('llama_vocab_get_add_bos'), 'JNI must check llama_vocab_get_add_bos to prevent double-BOS');
  assert.ok(jni.includes('init_backend_locked'), 'JNI must share backend init across nativeInit and nativeLoadModel');

  for (const rel of [
    'maktabatuna/js/ai/ai-core.js',
    'maktabatuna/js/ai/ai-branches.js',
    'maktabatuna/js/ai/ai-branch-ui.js',
    'maktabatuna/js/ai/ai-learning-store.js',
    'maktabatuna/js/ai/ai-settings-ui.js',
    'maktabatuna/js/tools/knowledge-engine.js',
    'maktabatuna/js/tools/tool-pipeline.js',
    'maktabatuna/js/tools/tool-registry.js',
    'maktabatuna/css/23-ai-branches.css',
  ]) {
    const web = fs.readFileSync(path.join(ROOT, 'public', rel));
    const andr = fs.readFileSync(path.join(ROOT, 'android/app/src/main/assets/public', rel));
    assert.equal(Buffer.compare(web, andr), 0, `Android asset drifted for ${rel}`);
  }
});
