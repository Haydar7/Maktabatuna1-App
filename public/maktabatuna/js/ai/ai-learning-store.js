/*!
 * Maktabatuna Local AI Learning & Artifacts Store (`MaktabatunaAiLearningStore`)
 *
 * Reuses the existing `maktabatuna-ai-v1` IndexedDB `artifacts` store via `MaktabatunaAiStore`.
 * Zero new databases, zero changes to `abl-local-library v2`, `maktabatuna-footnotes-v1`,
 * or `maktabatuna-knowledge-v1`, and zero localStorage usage for heavy items.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.MaktabatunaAiLearningStore = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const KINDS = Object.freeze({
    SRS_CARD: 'srs_card',
    QUIZ: 'quiz',
    QUIZ_ATTEMPT: 'quiz_attempt',
    BOOK_PROFILE: 'book_profile',
    SUMMARY: 'summary',
    AUDIO_SCRIPT: 'audio_script',
    STUDY_PLAN: 'study_plan',
  });

  function getStore() {
    return root.MaktabatunaAiStore || null;
  }

  function getBranches() {
    return root.MaktabatunaAiBranches || null;
  }

  function makeId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  async function saveCard(card, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) throw new Error('AI_STORE_UNAVAILABLE');
    const id = card.id || makeId('card');
    const now = Date.now();
    const rec = {
      id,
      kind: KINDS.SRS_CARD,
      bookKey: String(card.bookKey || ''),
      sourceHash: String(card.sourceHash || ''),
      data: {
        id,
        front: String(card.front || '').trim(),
        back: String(card.back || '').trim(),
        difficulty: ['easy', 'medium', 'hard'].includes(card.difficulty) ? card.difficulty : 'medium',
        kind: String(card.kind || 'qa'),
        bookKey: String(card.bookKey || ''),
        bookTitle: String(card.bookTitle || ''),
        page: Number(card.page) || 1,
        sourceQuote: String(card.sourceQuote || '').slice(0, 320),
        reps: Math.max(0, Number(card.reps) || 0),
        intervalDays: Math.max(0, Number(card.intervalDays) || 0),
        ease: Number.isFinite(Number(card.ease)) ? Number(card.ease) : 2.5,
        dueAtMs: Number(card.dueAtMs) || now,
        lastQuality: card.lastQuality ?? null,
        lastReviewedMs: Number(card.lastReviewedMs) || 0,
        mastery: Math.max(0, Math.min(100, Number(card.mastery) || 0)),
        scheduler: ['sm2', 'fsrs'].includes(card.scheduler) ? card.scheduler : 'sm2',
        stability: Number.isFinite(Number(card.stability)) ? Number(card.stability) : 0,
        difficultyScore: Number.isFinite(Number(card.difficultyScore)) ? Number(card.difficultyScore) : 0,
        lapses: Math.max(0, Number(card.lapses) || 0),
      },
    };
    return store.saveArtifact(rec);
  }

  async function listCards(bookKey, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) return [];
    const rows = await store.listArtifacts(KINDS.SRS_CARD, bookKey || '');
    return rows.map((r) => ({ ...r.data, id: r.id, updatedAtMs: r.updatedAtMs }));
  }

  async function updateCard(cardId, patch, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) throw new Error('AI_STORE_UNAVAILABLE');
    const cards = await listCards('', store);
    const target = cards.find((c) => c.id === cardId);
    if (!target) throw new Error('CARD_NOT_FOUND');
    const p = patch || {};
    const updated = {
      ...target,
      front: p.front !== undefined ? String(p.front).trim() : target.front,
      back: p.back !== undefined ? String(p.back).trim() : target.back,
      difficulty: p.difficulty !== undefined ? p.difficulty : target.difficulty,
      kind: p.kind !== undefined ? String(p.kind) : target.kind,
      bookKey: p.bookKey !== undefined ? String(p.bookKey) : target.bookKey,
      bookTitle: p.bookTitle !== undefined ? String(p.bookTitle) : target.bookTitle,
      page: p.page !== undefined ? (Number(p.page) || 1) : target.page,
      sourceQuote: p.sourceQuote !== undefined ? String(p.sourceQuote).slice(0, 320) : target.sourceQuote,
    };
    await saveCard(updated, store);
    return updated;
  }

  async function deleteCard(cardId, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) throw new Error('AI_STORE_UNAVAILABLE');
    if (typeof store.deleteArtifact === 'function') {
      return store.deleteArtifact(cardId);
    }
    throw new Error('STORE_DELETE_UNSUPPORTED');
  }

  async function searchCards(filter, storeOverride) {
    const f = filter || {};
    const cards = await listCards(f.bookKey || '', storeOverride);
    const qRaw = String(f.query || '').trim();
    const br = getBranches();
    const norm = (s) => (br && typeof br.normalizeAr === 'function' ? br.normalizeAr(s) : String(s || '').toLowerCase());
    const nq = norm(qRaw);
    const now = Date.now();
    return cards.filter((c) => {
      if (f.bookTitle && String(c.bookTitle || '') !== String(f.bookTitle)) return false;
      if (f.kind && String(c.kind || '') !== String(f.kind)) return false;
      if (f.difficulty && String(c.difficulty || '') !== String(f.difficulty)) return false;
      if (f.dueOnly && (Number(c.dueAtMs) || 0) > now) return false;
      if (nq) {
        const hay = norm(`${c.front || ''} ${c.back || ''} ${c.bookTitle || ''} ${c.sourceQuote || ''}`);
        if (!hay.includes(nq)) return false;
      }
      return true;
    });
  }

  async function reviewCard(cardId, quality, optsOrStore) {
    const isOptsObj = Boolean(
      optsOrStore
      && typeof optsOrStore === 'object'
      && typeof optsOrStore.listArtifacts !== 'function'
    );
    const store = (isOptsObj ? optsOrStore.store : optsOrStore) || getStore();
    const reviewStyle = isOptsObj ? (optsOrStore.reviewStyle || 'sm2') : 'sm2';
    const nowMs = isOptsObj && optsOrStore.nowMs ? optsOrStore.nowMs : Date.now();
    const br = getBranches();
    if (!store || !br) throw new Error('AI_LEARNING_UNAVAILABLE');
    const cards = await listCards('', store);
    const target = cards.find((c) => c.id === cardId);
    if (!target) throw new Error('CARD_NOT_FOUND');
    const sched = typeof br.computeNextReviewByStyle === 'function'
      ? br.computeNextReviewByStyle(target, quality, reviewStyle, nowMs)
      : br.computeNextReview(target, quality, nowMs);
    const updated = { ...target, ...sched };
    await saveCard(updated, store);
    return updated;
  }

  async function saveQuiz(quiz, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) throw new Error('AI_STORE_UNAVAILABLE');
    const id = quiz.id || makeId('quiz');
    return store.saveArtifact({
      id,
      kind: KINDS.QUIZ,
      bookKey: String(quiz.bookKey || ''),
      data: { ...quiz, id },
    });
  }

  async function listQuizzes(bookKey, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) return [];
    const rows = await store.listArtifacts(KINDS.QUIZ, bookKey || '');
    return rows.map((r) => ({ ...r.data, id: r.id, updatedAtMs: r.updatedAtMs }));
  }

  async function deleteQuiz(quizId, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) throw new Error('AI_STORE_UNAVAILABLE');
    if (typeof store.deleteArtifact === 'function') {
      return store.deleteArtifact(quizId);
    }
    throw new Error('STORE_DELETE_UNSUPPORTED');
  }

  async function saveQuizAttempt(attempt, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) throw new Error('AI_STORE_UNAVAILABLE');
    const id = attempt.id || makeId('att');
    return store.saveArtifact({
      id,
      kind: KINDS.QUIZ_ATTEMPT,
      bookKey: String(attempt.bookKey || ''),
      data: {
        id,
        quizId: String(attempt.quizId || ''),
        quizTitle: String(attempt.quizTitle || ''),
        total: Number(attempt.total) || 0,
        correct: Number(attempt.correct) || 0,
        scorePct: Number(attempt.scorePct) || 0,
        completedAtMs: Number(attempt.completedAtMs) || Date.now(),
      },
    });
  }

  async function listQuizAttempts(quizIdOrBookKey, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) return [];
    const rows = await store.listArtifacts(KINDS.QUIZ_ATTEMPT, '');
    const items = rows.map((r) => ({ ...r.data, id: r.id, bookKey: r.bookKey || '', updatedAtMs: r.updatedAtMs }));
    const key = String(quizIdOrBookKey || '').trim();
    const filtered = key
      ? items.filter((a) => a.quizId === key || a.bookKey === key)
      : items;
    return filtered.sort((a, b) => (Number(b.completedAtMs) || 0) - (Number(a.completedAtMs) || 0));
  }

  async function deleteQuizAttempt(attemptId, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) throw new Error('AI_STORE_UNAVAILABLE');
    if (typeof store.deleteArtifact === 'function') {
      return store.deleteArtifact(attemptId);
    }
    throw new Error('STORE_DELETE_UNSUPPORTED');
  }

  async function saveBookProfile(bookKey, profileData, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) throw new Error('AI_STORE_UNAVAILABLE');
    const id = `bp_${String(bookKey || 'doc').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}`;
    return store.saveArtifact({
      id,
      kind: KINDS.BOOK_PROFILE,
      bookKey: String(bookKey || ''),
      data: profileData || {},
    });
  }

  async function saveAudioScript(item, storeOverride) {
    const store = storeOverride || getStore();
    if (!store) throw new Error('AI_STORE_UNAVAILABLE');
    const id = item.id || makeId('aud');
    return store.saveArtifact({
      id,
      kind: KINDS.AUDIO_SCRIPT,
      bookKey: String(item.bookKey || ''),
      data: { ...item, id, createdAtMs: Date.now() },
    });
  }

  async function getLearningStats(storeOverride) {
    const store = storeOverride || getStore();
    if (!store) {
      return { totalCards: 0, dueCards: 0, masteredCards: 0, quizzes: 0, attempts: 0, avgScorePct: 0 };
    }
    const [cards, quizzes, attempts] = await Promise.all([
      listCards('', store),
      listQuizzes('', store),
      store.listArtifacts(KINDS.QUIZ_ATTEMPT, ''),
    ]);
    const now = Date.now();
    const dueCards = cards.filter((c) => (Number(c.dueAtMs) || 0) <= now).length;
    const masteredCards = cards.filter((c) => (Number(c.mastery) || 0) >= 80).length;
    const avgScorePct = attempts.length
      ? Math.round(attempts.reduce((s, a) => s + (Number(a.data?.scorePct) || 0), 0) / attempts.length)
      : 0;
    return {
      totalCards: cards.length,
      dueCards,
      masteredCards,
      quizzes: quizzes.length,
      attempts: attempts.length,
      avgScorePct,
    };
  }

  return {
    KINDS,
    saveCard,
    listCards,
    updateCard,
    deleteCard,
    searchCards,
    reviewCard,
    saveQuiz,
    listQuizzes,
    deleteQuiz,
    saveQuizAttempt,
    listQuizAttempts,
    deleteQuizAttempt,
    saveBookProfile,
    saveAudioScript,
    getLearningStats,
  };
});
