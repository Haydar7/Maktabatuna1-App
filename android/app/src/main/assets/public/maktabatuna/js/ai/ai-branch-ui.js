/*!
 * Maktabatuna Local AI Branches UI (`MaktabatunaAiBranchUI`)
 *
 * Distributes the 8 Local-Only AI branches naturally across the app:
 * - Reader: dedicated «أدوات الذكاء الاصطناعي» drawer + `#selbar` context buttons + Book actions
 * - Search/Library: Search Intelligence strip (intent, expansion, thematic search, ask library)
 * - Knowledge/Footnotes: linking, tagging & note saving via `MaktabatunaKnowledgeEngine`
 * - Saved/Learning: SM-2 flashcards, interactive quiz runner, study plan & mastery stats
 * - Audio: cleaned spoken summary script studio routed straight into existing `MaktabatunaTTS`
 * - Tools Hub: mounts interactive workspaces for all `ai-*` tools registered in `tool-registry.js`
 *
 * Strictly safe DOM APIs only — zero `innerHTML`, zero `eval`, zero `alert`/`confirm`.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.MaktabatunaAiBranchUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const B = () => root.MaktabatunaAiBranches;
  const C = () => root.MaktabatunaAiCore;
  const LS = () => root.MaktabatunaAiLearningStore;
  const KN = () => root.MaktabatunaKnowledgeEngine;
  const TTS = () => root.MaktabatunaTTS;

  let currentScope = 'page'; // selection | page | book | library
  let activeConversationId = '';
  let lastResultCtx = null;
  let cachedSettings = null;
  let wholeBookRange = { startPage: 1, endPage: 0, maxPages: 40 };

  async function refreshSettingsCache() {
    try {
      const core = C();
      if (core && typeof core.loadSettings === 'function') {
        cachedSettings = await core.loadSettings();
      }
    } catch (_) {}
    return cachedSettings;
  }

  function getBranchSettingsSync(branchId) {
    const b = B();
    if (!b) return {};
    if (typeof b.resolveBranchSettings === 'function') {
      return b.resolveBranchSettings(cachedSettings, branchId);
    }
    return (b.DEFAULT_BRANCH_SETTINGS && b.DEFAULT_BRANCH_SETTINGS[branchId]) || {};
  }

  async function getBranchSettingsAsync(branchId) {
    await refreshSettingsCache();
    return getBranchSettingsSync(branchId);
  }

  async function loadBookPagesForAnalysis(bookKey, rangeOpts) {
    const searchApi = root.MaktabatunaSearchApi;
    if (!bookKey || !searchApi || typeof searchApi.readBookPagesSlice !== 'function') return null;
    try {
      const ro = rangeOpts || {};
      const res = await searchApi.readBookPagesSlice(bookKey, {
        startPage: Number(ro.startPage) || 1,
        endPage: Number(ro.endPage) || 0,
        maxPages: Number(ro.maxPages) || 40,
      });
      return res && res.ok && Array.isArray(res.pages) && res.pages.length ? res : null;
    } catch (_) {
      return null;
    }
  }

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((k) => {
        const v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') node.className = String(v);
        else if (k === 'hidden') node.hidden = Boolean(v);
        else if (k === 'disabled') node.disabled = Boolean(v);
        else if (k === 'checked') node.checked = Boolean(v);
        else if (k === 'value') node.value = String(v);
        else node.setAttribute(k, String(v));
      });
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function notify(msg) {
    if (typeof root.toast === 'function') {
      root.toast(msg);
      return;
    }
    const t = document.getElementById('toast');
    if (t) {
      t.textContent = msg;
      t.classList.add('on');
      setTimeout(() => t.classList.remove('on'), 2600);
    }
  }

  function downloadText(filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 100);
  }

  /* ---------- Reader Context Extraction ---------- */

  function getReaderContext() {
    const S = root.S;
    const cur = S && S.cur ? S.cur : null;
    const pb = document.getElementById('pageBody');
    const selObj = root.getSelection ? root.getSelection() : null;
    const selectedText = selObj && selObj.toString ? selObj.toString().trim() : '';
    const pageText = pb ? (pb.innerText || pb.textContent || '').trim() : '';
    const titleEl = document.getElementById('rTitle');
    const title = cur && cur.m
      ? (cur.m.title || cur.m.name || titleEl?.textContent || 'كتاب محلي')
      : (titleEl?.textContent || 'كتاب محلي');
    const bookKey = cur ? String(cur.key || '') : '';
    const page = cur ? Number(cur.page) || 1 : 1;

    // Pull footnotes cleanly from existing reader footnotes API if available
    let footnotes = [];
    try {
      const fnApi = root.MaktabatunaFootnotes;
      if (fnApi && typeof fnApi.getCurrentPageFnList === 'function') {
        const list = fnApi.getCurrentPageFnList() || [];
        footnotes = list.map((f, i) => ({
          label: f.label || f.num || String(i + 1),
          text: f.text || f.html || '',
        }));
      }
    } catch (_) {}

    return {
      hasBook: Boolean(cur || pageText),
      bookKey,
      title,
      page,
      selectedText,
      pageText,
      footnotes,
    };
  }

  async function retrieveLibrarySources(query, optsOrLimit) {
    const o = typeof optsOrLimit === 'object' && optsOrLimit !== null
      ? optsOrLimit
      : { limit: Number(optsOrLimit) || 8 };
    const searchCfg = await getBranchSettingsAsync('search');
    const scope = o.searchScope || searchCfg.searchScope || 'all';
    const maxLimit = Math.max(1, Math.min(40, Number(o.limit) || Number(searchCfg.maxResults) || 8));
    const expansionLevel = o.expansionLevel || searchCfg.expansionLevel || 'light';
    const b = B();
    const expandedObj = (b && typeof b.expandArabicQuery === 'function' && query && expansionLevel !== 'off')
      ? b.expandArabicQuery(query, expansionLevel)
      : { ftsQuery: query, expanded: query ? [query] : [] };
    const effectiveQuery = expandedObj.ftsQuery || query;

    const searchApi = root.MaktabatunaSearchApi;
    const bodyList = [];
    const fnList = [];
    const noteList = [];
    const excerptList = [];

    if (searchApi && typeof searchApi.searchHeadless === 'function' && query && scope !== 'notes') {
      try {
        const res = await searchApi.searchHeadless(effectiveQuery, {
          limit: Math.min(40, Math.max(maxLimit, 12)),
          includeFootnotes: scope === 'all' || scope === 'footnotes',
          includeSnippets: true,
          zone: scope === 'body' ? 'body' : (scope === 'footnotes' ? 'footnotes' : 'all'),
        });
        if (res && res.ok) {
          if (scope !== 'footnotes') {
            for (const it of (res.results || [])) {
              const realSnippet = String(it.snippet || '').trim();
              const isVerified = Boolean(it.snippetVerified && realSnippet);
              bodyList.push({
                id: `page:${it.bookKey}:${it.page}`,
                title: it.title || it.bookKey || 'كتاب',
                author: it.author || '',
                bookKey: it.bookKey || '',
                page: it.page || 1,
                kind: 'page',
                snippetVerified: isVerified,
                sectionPath: it.sectionPath || '',
                text: isVerified
                  ? realSnippet
                  : `مقتطف النص غير محمّل بعد — ${it.title || it.bookKey || 'كتاب'}، ص ${it.page || 1}.`,
              });
            }
          }
          if (scope === 'all' || scope === 'footnotes') {
            for (const fh of (res.footnoteHits || res.footnotes || [])) {
              const fnText = String(fh.snippet || '').trim();
              fnList.push({
                id: `fn:${fh.bookKey}:${fh.page}:${fh.label || ''}`,
                title: fh.title || fh.bookKey || 'حاشية',
                bookKey: fh.bookKey || '',
                page: fh.page || 1,
                kind: 'footnote',
                snippetVerified: Boolean(fh.snippetVerified !== false && fnText),
                text: fnText || `حاشية (${fh.label || ''})`,
              });
            }
          }
        }
      } catch (_) {}
    }

    // Search local knowledge notes/excerpts
    const kn = KN();
    if (kn && typeof kn.load === 'function' && query && (scope === 'all' || scope === 'notes')) {
      const data = kn.load();
      const normQ = b.normalizeAr(query);
      const qToks = b.tokenizeArabic(query);
      for (const n of (data.notes || [])) {
        const hay = b.normalizeAr(`${n.title} ${n.content}`);
        if (qToks.some((t) => hay.includes(t)) || hay.includes(normQ)) {
          noteList.push({
            id: `note:${n.id}`,
            title: `ملاحظة: ${n.title}`,
            bookKey: '',
            page: 1,
            kind: 'note',
            snippetVerified: true,
            text: String(n.content || '').slice(0, 500),
          });
        }
      }
      for (const col of (data.collections || [])) {
        for (const ex of (col.excerpts || [])) {
          const hay = b.normalizeAr(`${ex.title} ${ex.text}`);
          if (qToks.some((t) => hay.includes(t))) {
            excerptList.push({
              id: `exc:${ex.id}`,
              title: `${ex.title || col.name}`,
              bookKey: ex.bookKey || '',
              page: ex.page || 1,
              kind: 'excerpt',
              snippetVerified: true,
              text: String(ex.text || '').slice(0, 500),
            });
          }
        }
      }
    }

    let combined = [];
    if (b && typeof b.reciprocalRankFusion === 'function') {
      const fused = b.reciprocalRankFusion([bodyList, fnList, noteList, excerptList]);
      combined = typeof b.rerankPassages === 'function'
        ? b.rerankPassages(query, fused, { limit: maxLimit })
        : fused.slice(0, maxLimit);
    } else {
      combined = [...bodyList, ...fnList, ...noteList, ...excerptList].slice(0, maxLimit);
    }

    return combined.map((s, idx) => ({
      ...s,
      id: `S${idx + 1}`,
    }));
  }

  /* ---------- Unified Result Dialog (with Manual Actions & Follow-up) ---------- */

  function ensureResultDialog() {
    let dlg = document.getElementById('aiResultDialog');
    if (dlg) return dlg;
    dlg = el('dialog', { id: 'aiResultDialog', class: 'aib-dialog', 'aria-label': 'نتيجة أداة الذكاء الاصطناعي المحلي' });
    document.body.appendChild(dlg);
    return dlg;
  }

  function showResultDialog(opts) {
    const o = opts || {};
    const dlg = ensureResultDialog();
    dlg.textContent = '';

    const inner = el('div', { class: 'aib-dlg-inner' });
    const head = el('div', { class: 'aib-dlg-head' });
    const titleWrap = el('div');
    titleWrap.appendChild(el('h2', { class: 'aib-dlg-title' }, o.title || 'نتيجة التحليل المحلي'));
    const modeLine = el('div', {
      class: o.mode === 'local_gguf' ? 'aib-mode-line' : 'aib-mode-line is-det',
    }, o.modeLabelAr || 'تحليل محلي حتمي (بدون نموذج GGUF)');
    titleWrap.appendChild(modeLine);

    const closeBtn = el('button', { type: 'button', class: 'ghost', 'aria-label': 'إغلاق' }, '×');
    closeBtn.addEventListener('click', () => {
      if (C()?.isGenerating?.()) C().cancelActive();
      dlg.close();
    });
    head.append(titleWrap, closeBtn);
    inner.appendChild(head);

    const body = el('div', { class: 'aib-dlg-body' });

    const renderFormattedText = (container, text) => {
      container.textContent = '';
      const raw = String(text || '');
      const parts = raw.split(/(\*\*[^*\n]+\*\*)/g);
      parts.forEach((p) => {
        if (p.startsWith('**') && p.endsWith('**') && p.length > 4) {
          container.appendChild(el('strong', null, p.slice(2, -2)));
        } else {
          container.appendChild(document.createTextNode(p));
        }
      });
    };

    let rawMarkdown = String(o.text || '');
    const outBox = el('div', { class: 'aib-output-box', 'data-testid': 'aib-result-output' });
    renderFormattedText(outBox, rawMarkdown);
    body.appendChild(outBox);

    if (Array.isArray(o.includedSources) && o.includedSources.length) {
      const srcBox = el('div', { class: 'aib-sources-box' });
      srcBox.appendChild(el('strong', null, 'المصادر المحلية المسترجعة (مفصولة عن مخرج التحليل):'));
      o.includedSources.forEach((s, idx) => {
        const row = el('div', { class: 'aib-source-item' });
        const lbl = `[${s.id || `S${idx + 1}`}] ${s.title || 'مصدر'}${s.page ? ` — ص ${s.page}` : ''}`;
        row.appendChild(el('span', null, lbl));
        if (s.bookKey && typeof root.openBook === 'function') {
          const jumpBtn = el('button', { type: 'button', class: 'ghost' }, 'فتح الموضع');
          jumpBtn.addEventListener('click', () => {
            dlg.close();
            root.openBook(s.bookKey, s.page || 1);
          });
          row.appendChild(jumpBtn);
        }
        srcBox.appendChild(row);
      });
      body.appendChild(srcBox);
    }

    inner.appendChild(body);

    const meta = o.meta || {};
    lastResultCtx = { ...o, meta, outBox };
    const toolsCfg = getBranchSettingsSync('tools');
    const audioCfg = getBranchSettingsSync('audio');

    if (o.coverage && typeof o.coverage.coveragePct === 'number') {
      body.insertBefore(
        el('div', { class: 'aib-coverage-note' },
          `نطاق التحليل الفعلي: ${o.coverage.processedPages} من ${o.coverage.totalPages} صفحة (${o.coverage.coveragePct}%)${o.coverage.isComplete ? ' · مكتمل' : ' · تحليل جزئي/موزّع على عينات'}.`
        ),
        body.firstChild
      );
    }

    // Action Bar (strictly manual user actions — never auto-saves!)
    const bar = el('div', { class: 'aib-action-bar' });

    const saveNoteBtn = el('button', { type: 'button' }, 'حفظ في الملاحظات');
    saveNoteBtn.addEventListener('click', () => {
      const kn = KN();
      if (!kn) { notify('محرك الملاحظات غير متاح حالياً.'); return; }
      const cite = (toolsCfg.includeCitations !== false && meta.title)
        ? `\n\n— المصدر: [[${meta.title}]]${meta.page ? ` (ص ${meta.page})` : ''}`
        : '';
      kn.saveNote({
        title: `${o.title || 'نتيجة ذكية'}${meta.title ? ` — ${meta.title}` : ''}`.slice(0, 100),
        content: `${outBox.textContent}${cite}\n#ذكاء_محلي`,
      });
      notify('تم حفظ النتيجة في الملاحظات المترابطة.');
    });

    const cardBtn = el('button', { type: 'button' }, 'إنشاء بطاقة تعليمية');
    cardBtn.addEventListener('click', async () => {
      const ls = LS();
      if (!ls) return;
      const cards = B().generateFlashcardsDeterministic(o.sourceText || outBox.textContent, meta);
      const picked = cards[0] || {
        front: o.title || 'سؤال مراجعة',
        back: outBox.textContent.slice(0, 420),
        bookKey: meta.bookKey || '',
        bookTitle: meta.title || '',
        page: meta.page || 1,
      };
      await ls.saveCard(picked);
      const learnCfg = getBranchSettingsSync('learning');
      const schedLabel = learnCfg.reviewStyle === 'fsrs' ? 'FSRS' : 'SM-2';
      notify(`أُنشئت بطاقة مراجعة (${schedLabel}) وربطت بالمصدر.`);
    });

    const quizBtn = el('button', { type: 'button' }, 'تحويل إلى اختبار');
    quizBtn.addEventListener('click', () => {
      dlg.close();
      openQuizStudio(o.sourceText || outBox.textContent, meta);
    });

    const audioBtn = el('button', { type: 'button' }, 'استماع صوتي (TTS)');
    audioBtn.addEventListener('click', () => {
      const script = B().prepareAudioScript(outBox.textContent, {
        summaryMinutes: audioCfg.summaryMinutes || 3,
        scriptStyle: audioCfg.scriptStyle || 'narration',
      }, meta);
      const tts = TTS();
      if (tts && typeof tts.speakSelection === 'function') {
        tts.speakSelection(script.script);
        notify('أُرسل الملخص المنقّى إلى القارئ الصوتي.');
      } else {
        openAudioStudio(outBox.textContent, meta);
      }
    });

    const isJsonDefault = toolsCfg.defaultOutput === 'json';
    const expBtn = el('button', { type: 'button' }, isJsonDefault ? 'تصدير JSON' : 'تصدير Markdown');
    expBtn.addEventListener('click', () => {
      if (isJsonDefault) {
        const payload = {
          title: o.title || 'نتيجة محلية',
          branchId: o.branchId || '',
          mode: o.mode || '',
          text: rawMarkdown,
          meta: toolsCfg.includeCitations !== false ? meta : {},
          sources: toolsCfg.includeCitations !== false ? (o.includedSources || []) : [],
          coverage: o.coverage || null,
          exportedAtMs: Date.now(),
        };
        downloadText(`maktabatuna-ai-${Date.now()}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
        notify('تم تجهيز ملف JSON.');
      } else {
        const cite = (toolsCfg.includeCitations !== false && meta.title)
          ? `\n\n> المصدر: ${meta.title}${meta.page ? ` (ص ${meta.page})` : ''}\n`
          : '';
        const md = `# ${o.title || 'نتيجة محلية'}\n\n${rawMarkdown}${cite}\n`;
        downloadText(`maktabatuna-ai-${Date.now()}.md`, md, 'text/markdown;charset=utf-8');
        notify('تم تجهيز ملف Markdown.');
      }
    });

    const copyBtn = el('button', { type: 'button' }, 'نسخ');
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(outBox.textContent);
        notify('نُسخت النتيجة.');
      } catch (_) {
        notify('تعذّر النسخ التلقائي.');
      }
    });

    bar.append(saveNoteBtn, cardBtn, quizBtn, audioBtn, copyBtn, expBtn);
    inner.appendChild(bar);

    // Follow-up Conversation Row
    const fuRow = el('div', { class: 'aib-followup-row' });
    const fuInp = el('input', { type: 'text', placeholder: 'متابعة سؤال حول هذه النتيجة…', 'aria-label': 'سؤال متابعة' });
    const fuBtn = el('button', { type: 'button', class: 'pri' }, 'متابعة');
    const cancelBtn = el('button', { type: 'button', class: 'danger', hidden: true }, 'إيقاف');

    const runFollowUp = async () => {
      const q = fuInp.value.trim();
      if (!q) return;
      fuBtn.disabled = true;
      cancelBtn.hidden = false;
      const store = root.MaktabatunaAiStore;
      if (!activeConversationId && store) {
        const conv = await store.saveConversation({
          title: o.title || q.slice(0, 40),
          branch: o.branchId || 'reader',
          scopeType: meta.bookKey ? 'current_page' : 'full_library',
        });
        activeConversationId = conv.id;
      }
      const res = await B().runBranchTask({
        branchId: o.branchId || 'qa',
        taskId: 'ai-library-qa',
        query: q,
        text: `${o.sourceText || ''}\n\n${outBox.textContent}`.slice(0, 5000),
        meta,
        conversationId: activeConversationId,
        onToken: (_tok, full) => { rawMarkdown = full; renderFormattedText(outBox, full); },
      });
      cancelBtn.hidden = true;
      fuBtn.disabled = false;
      if (res && res.ok) {
        rawMarkdown = `${rawMarkdown}\n\n────────\n**سؤال متابعة:** ${q}\n\n${res.text}`;
        renderFormattedText(outBox, rawMarkdown);
        modeLine.textContent = res.modeLabelAr;
        modeLine.className = res.mode === 'local_gguf' ? 'aib-mode-line' : 'aib-mode-line is-det';
        fuInp.value = '';
      } else {
        notify(res?.error?.messageAr || 'تعذّر تنفيذ المتابعة.');
      }
    };
    fuBtn.addEventListener('click', runFollowUp);
    fuInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') runFollowUp(); });
    cancelBtn.addEventListener('click', () => C()?.cancelActive?.());
    fuRow.append(fuInp, fuBtn, cancelBtn);
    inner.appendChild(fuRow);

    dlg.appendChild(inner);
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', 'open');
  }

  /* ---------- Interactive Quiz Studio (Branch 7) ---------- */

  function openQuizStudio(sourceText, meta, existingQuiz) {
    const b = B();
    const learnCfg = getBranchSettingsSync('learning');
    const savedDiff = learnCfg.difficulty || 'mixed';
    const savedCnt = Number(learnCfg.questionCount) || 5;
    const savedTypes = Array.isArray(learnCfg.questionTypes) && learnCfg.questionTypes.length ? learnCfg.questionTypes : ['mcq', 'tf', 'essay'];
    const gradingMode = learnCfg.gradingMode || 'instant';

    const dlg = ensureResultDialog();
    dlg.textContent = '';
    const inner = el('div', { class: 'aib-dlg-inner' });

    const head = el('div', { class: 'aib-dlg-head' });
    const tw = el('div');
    tw.appendChild(el('h2', { class: 'aib-dlg-title' }, existingQuiz ? existingQuiz.title : `إنشاء اختبار — ${meta?.title || 'المحتوى المحلي'}`));
    tw.appendChild(el('div', { class: 'aib-mode-line is-det' }, `مولّد اختبارات محلي حتمي · التصحيح: ${gradingMode === 'review_end' ? 'عند الإنهاء' : 'فوري'}`));
    const closeBtn = el('button', { type: 'button', class: 'ghost' }, '×');
    closeBtn.addEventListener('click', () => dlg.close());
    head.append(tw, closeBtn);
    inner.appendChild(head);

    const body = el('div', { class: 'aib-dlg-body' });

    const controls = el('div', { class: 'aib-strip-row' });
    const diffSel = el('select', { 'aria-label': 'مستوى الصعوبة' });
    [['mixed', 'متنوع الصعوبة'], ['easy', 'سهل'], ['medium', 'متوسط'], ['hard', 'متقدم']].forEach(([v, l]) => {
      const opt = el('option', { value: v }, l);
      if (v === savedDiff) opt.selected = true;
      diffSel.appendChild(opt);
    });
    const cntSel = el('select', { 'aria-label': 'عدد الأسئلة' });
    const cntValues = ['3', '5', '8', '10', '12', '15'];
    cntValues.forEach((v) => {
      const opt = el('option', { value: v }, `${v} أسئلة`);
      if (Number(v) === savedCnt) opt.selected = true;
      cntSel.appendChild(opt);
    });
    const regenBtn = el('button', { type: 'button', class: 'pri' }, 'توليد اختبار جديد');
    const saveQuizBtn = el('button', { type: 'button' }, 'حفظ الاختبار');
    const finishBtn = el('button', { type: 'button', class: 'pri', hidden: gradingMode !== 'review_end' }, 'إنهاء وتصحيح الاختبار');
    controls.append(diffSel, cntSel, regenBtn, saveQuizBtn, finishBtn);
    body.appendChild(controls);

    const qHost = el('div', { class: 'aib-dlg-body', style: 'padding:0' });
    const scoreBox = el('div', { class: 'aib-mode-line', hidden: true });
    body.append(scoreBox, qHost);

    let quiz = existingQuiz || b.generateQuizDeterministic(sourceText, {
      difficulty: savedDiff,
      questionCount: savedCnt,
      questionTypes: savedTypes,
    }, meta);
    const answers = new Map();
    let revealed = gradingMode !== 'review_end';

    const renderQuestions = () => {
      qHost.textContent = '';
      scoreBox.hidden = true;
      quiz.questions.forEach((q, idx) => {
        const box = el('div', { class: 'aib-quiz-q' });
        const diffLbl = q.difficulty === 'easy' ? 'سهل' : (q.difficulty === 'hard' ? 'متقدم' : 'متوسط');
        const typeLbl = q.type === 'mcq' ? 'اختيار من متعدد' : (q.type === 'tf' ? 'صح / خطأ' : 'مقالي');
        box.appendChild(el('div', { class: 'lai-status-sub' }, `س${idx + 1} · ${typeLbl} · ${diffLbl}${q.page ? ` · ص ${q.page}` : ''}`));
        box.appendChild(el('strong', null, q.prompt));

        const expLbl = el('div', { class: 'lai-status-sub', hidden: !revealed || !answers.has(q.id) }, `التفسير: ${q.explanation}`);

        if (q.type === 'essay') {
          const ta = el('textarea', { rows: 2, placeholder: 'اكتب إجابتك هنا للمقارنة مع النقطة الإرشادية…' });
          const showKey = el('button', { type: 'button', class: 'ghost' }, 'عرض الإجابة الإرشادية');
          showKey.addEventListener('click', () => { expLbl.hidden = !expLbl.hidden; });
          box.append(ta, showKey, expLbl);
        } else {
          const optBtns = [];
          (q.options || []).forEach((optText, oi) => {
            const cls = ['aib-quiz-opt'];
            if (answers.get(q.id) === oi) {
              cls.push(revealed ? (oi === q.correctIndex ? 'is-right' : 'is-wrong') : 'is-picked');
            } else if (revealed && answers.has(q.id) && oi === q.correctIndex) {
              cls.push('is-right');
            }
            const ob = el('button', { type: 'button', class: cls.join(' ') }, optText);
            ob.addEventListener('click', () => {
              answers.set(q.id, oi);
              optBtns.forEach((x) => x.classList.remove('is-picked', 'is-right', 'is-wrong'));
              if (revealed) {
                if (oi === q.correctIndex) ob.classList.add('is-right');
                else {
                  ob.classList.add('is-wrong');
                  if (optBtns[q.correctIndex]) optBtns[q.correctIndex].classList.add('is-right');
                }
                expLbl.hidden = false;
                updateScore(false);
              } else {
                ob.classList.add('is-picked');
              }
            });
            optBtns.push(ob);
            box.appendChild(ob);
          });
          box.appendChild(expLbl);
        }
        qHost.appendChild(box);
      });
    };

    const updateScore = async (forceSave) => {
      const gradable = quiz.questions.filter((q) => q.type !== 'essay');
      if (!gradable.length) return;
      let correct = 0;
      gradable.forEach((q) => {
        if (answers.get(q.id) === q.correctIndex) correct += 1;
      });
      const pct = Math.round((correct / gradable.length) * 100);
      scoreBox.textContent = `النتيجة الحالية: ${correct} / ${gradable.length} (${pct}%)`;
      scoreBox.hidden = false;
      if ((forceSave || answers.size === gradable.length) && LS()) {
        await LS().saveQuizAttempt({
          quizId: quiz.id,
          quizTitle: quiz.title,
          total: gradable.length,
          correct,
          scorePct: pct,
          bookKey: meta?.bookKey || quiz.bookKey || '',
        });
      }
    };

    finishBtn.addEventListener('click', async () => {
      revealed = true;
      renderQuestions();
      await updateScore(true);
    });

    regenBtn.addEventListener('click', () => {
      answers.clear();
      revealed = gradingMode !== 'review_end';
      quiz = b.generateQuizDeterministic(sourceText, {
        difficulty: diffSel.value,
        questionCount: Number(cntSel.value),
        questionTypes: savedTypes,
      }, meta);
      renderQuestions();
    });

    saveQuizBtn.addEventListener('click', async () => {
      if (!LS()) return;
      await LS().saveQuiz(quiz);
      notify('حُفظ الاختبار في مخزن التعلم المحلي.');
    });

    renderQuestions();
    inner.appendChild(body);
    dlg.appendChild(inner);
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', 'open');
  }

  /* ---------- Interactive Flashcards, Card CRUD & Quiz History Studio (Branch 7) ---------- */

  async function openLearningStudio(initialText, meta) {
    const learnCfg = await getBranchSettingsAsync('learning');
    const reviewStyle = learnCfg.reviewStyle || 'sm2';
    const schedName = reviewStyle === 'fsrs' ? 'FSRS' : (reviewStyle === 'shuffle' ? 'عشوائي' : 'SM-2');

    const dlg = ensureResultDialog();
    dlg.textContent = '';
    const inner = el('div', { class: 'aib-dlg-inner' });

    const head = el('div', { class: 'aib-dlg-head' });
    const tw = el('div');
    tw.appendChild(el('h2', { class: 'aib-dlg-title' }, `استوديو التعلم والحفظ والمراجعة (${schedName})`));
    const sub = el('div', { class: 'aib-mode-line' });
    sub.appendChild(document.createTextNode('تكرار متباعد محلي بالكامل · محفوظ داخل '));
    sub.appendChild(el('bdi', { dir: 'ltr' }, 'maktabatuna-ai-v1'));
    tw.appendChild(sub);
    const closeBtn = el('button', { type: 'button', class: 'ghost' }, '×');
    closeBtn.addEventListener('click', () => dlg.close());
    head.append(tw, closeBtn);
    inner.appendChild(head);

    const body = el('div', { class: 'aib-dlg-body' });
    const statsRow = el('div', { class: 'aib-stats-row' });
    const tabsRow = el('div', { class: 'aib-studio-tabs', role: 'tablist', 'aria-label': 'أقسام استوديو التعلم' });
    const deckHost = el('div', { class: 'aib-dlg-body', style: 'padding:0' });
    body.append(statsRow, tabsRow, deckHost);

    let studioTab = 'review'; // review | cards | quizzes
    let filterQuery = '';
    let filterBook = '';
    let filterDiff = '';
    let editingCardId = null;
    let pendingDeleteId = null;

    const refresh = async () => {
      const ls = LS();
      if (!ls) return;
      const stats = await ls.getLearningStats();
      statsRow.textContent = '';
      [
        ['إجمالي البطاقات', stats.totalCards],
        ['مستحقة الآن', stats.dueCards],
        ['متقَنة', stats.masteredCards],
        ['الاختبارات', stats.quizzes],
        ['متوسط النتائج', `${stats.avgScorePct}%`],
      ].forEach(([l, v]) => {
        const box = el('div', { class: 'aib-stat-box' });
        box.appendChild(el('div', { class: 'aib-stat-lbl' }, l));
        box.appendChild(el('div', { class: 'aib-stat-val' }, String(v)));
        statsRow.appendChild(box);
      });

      tabsRow.textContent = '';
      [
        ['review', 'المراجعة'],
        ['cards', `إدارة البطاقات (${stats.totalCards})`],
        ['quizzes', `الاختبارات والسجل (${stats.quizzes})`],
      ].forEach(([id, lbl]) => {
        const tb = el('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': studioTab === id ? 'true' : 'false',
          class: studioTab === id ? 'aib-studio-tab is-active' : 'aib-studio-tab',
          'data-studio-tab': id,
        }, lbl);
        tb.addEventListener('click', () => {
          studioTab = id;
          editingCardId = null;
          pendingDeleteId = null;
          refresh();
        });
        tabsRow.appendChild(tb);
      });

      deckHost.textContent = '';
      const allCards = await ls.listCards('');

      if (studioTab === 'review') {
        const genRow = el('div', { class: 'aib-strip-row' });
        if (initialText && initialText.length >= 25) {
          const genBtn = el('button', { type: 'button', class: 'pri' }, 'توليد بطاقات من النص الحالي');
          genBtn.addEventListener('click', async () => {
            const drafts = B().generateFlashcardsDeterministic(initialText, meta);
            for (const d of drafts) await ls.saveCard(d);
            notify(`أُضيفت ${drafts.length} بطاقة مراجعة جديدة.`);
            refresh();
          });
          genRow.appendChild(genBtn);
        }
        const planBtn = el('button', { type: 'button' }, 'خطة مراجعة يومية');
        const planBox = el('div', { class: 'lai-note', hidden: true });
        planBtn.addEventListener('click', () => {
          const plan = B().buildStudyPlan(allCards, 10);
          planBox.textContent = `خطة ${plan.days.length} يوم (${plan.dailyGoal} بطاقة/يوم · ~${plan.estimatedMinutesPerDay} د): مستحق الآن ${plan.dueNowCount} من أصل ${plan.totalCards} بطاقة.`;
          planBox.hidden = false;
        });
        genRow.appendChild(planBtn);
        deckHost.append(genRow, planBox);

        if (!allCards.length) {
          deckHost.appendChild(el('div', { class: 'lai-note' }, 'لا توجد بطاقات بعد. يمكنك توليد بطاقات من أي صفحة في القارئ أو من أداة «البطاقات التعليمية» في مركز الأدوات.'));
          return;
        }

        const due = allCards.filter((c) => (Number(c.dueAtMs) || 0) <= Date.now());
        const pool = due.length ? due : allCards;
        const active = reviewStyle === 'shuffle'
          ? pool[Math.floor(Math.random() * pool.length)]
          : pool[0];
        let flipped = false;
        const face = el('div', { class: 'aib-card-face' });
        const drawFace = () => {
          face.textContent = '';
          face.className = flipped ? 'aib-card-face is-back' : 'aib-card-face';
          const sName = active.scheduler === 'fsrs' ? 'FSRS' : 'SM-2';
          face.appendChild(el('div', { class: 'lai-status-sub' }, `${flipped ? 'الجواب' : 'السؤال'} · الإتقان: ${active.mastery || 0}% · ${sName}${active.bookTitle ? ` · ${active.bookTitle} (ص ${active.page || 1})` : ''}`));
          face.appendChild(el('div', null, flipped ? active.back : active.front));
        };
        drawFace();

        const flipBtn = el('button', { type: 'button', class: 'pri' }, 'إظهار الجواب');
        flipBtn.addEventListener('click', () => {
          flipped = !flipped;
          flipBtn.textContent = flipped ? 'إظهار السؤال' : 'إظهار الجواب';
          drawFace();
        });

        const srsRow = el('div', { class: 'aib-srs-btns' });
        [
          [1, 'إعادة (غداً)', 'danger'],
          [3, 'صعب', ''],
          [4, 'جيد', ''],
          [5, 'سهل جداً', 'pri'],
        ].forEach(([q, lbl, cls]) => {
          const rb = el('button', { type: 'button', class: cls }, lbl);
          rb.addEventListener('click', async () => {
            await ls.reviewCard(active.id, q, { reviewStyle });
            notify(`تم تحديث موعد المراجعة حسب ${schedName}.`);
            refresh();
          });
          srsRow.appendChild(rb);
        });

        deckHost.append(face, flipBtn, srsRow);
        return;
      }

      if (studioTab === 'cards') {
        const filterBar = el('div', { class: 'aib-filter-bar' });
        const searchInp = el('input', { type: 'text', placeholder: 'بحث في نص البطاقات أو المصدر…', value: filterQuery, 'aria-label': 'بحث البطاقات' });
        const books = Array.from(new Set(allCards.map((c) => String(c.bookTitle || '').trim()).filter(Boolean)));
        const bookSel = el('select', { 'aria-label': 'تصفية حسب الكتاب' });
        bookSel.appendChild(el('option', { value: '' }, 'كل الكتب'));
        books.forEach((bk) => {
          const opt = el('option', { value: bk }, bk);
          if (bk === filterBook) opt.selected = true;
          bookSel.appendChild(opt);
        });
        const diffSel = el('select', { 'aria-label': 'تصفية حسب الصعوبة' });
        [['', 'كل المستويات'], ['easy', 'سهل'], ['medium', 'متوسط'], ['hard', 'متقدم']].forEach(([v, l]) => {
          const opt = el('option', { value: v }, l);
          if (v === filterDiff) opt.selected = true;
          diffSel.appendChild(opt);
        });
        const applyBtn = el('button', { type: 'button' }, 'تصفية');
        const applyFilters = () => {
          filterQuery = searchInp.value.trim();
          filterBook = bookSel.value;
          filterDiff = diffSel.value;
          refresh();
        };
        applyBtn.addEventListener('click', applyFilters);
        searchInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') applyFilters(); });
        bookSel.addEventListener('change', applyFilters);
        diffSel.addEventListener('change', applyFilters);
        filterBar.append(searchInp, bookSel, diffSel, applyBtn);
        deckHost.appendChild(filterBar);

        const filtered = typeof ls.searchCards === 'function'
          ? await ls.searchCards({ query: filterQuery, bookTitle: filterBook, difficulty: filterDiff })
          : allCards;

        if (!filtered.length) {
          deckHost.appendChild(el('div', { class: 'lai-note' }, 'لا توجد بطاقات مطابقة للتصفية الحالية.'));
          return;
        }

        const listEl = el('div', { class: 'aib-list' });
        filtered.forEach((c) => {
          const cardEl = el('div', { class: 'aib-item-card', 'data-card-id': c.id });
          if (editingCardId === c.id) {
            const ef = el('div', { class: 'aib-edit-form' });
            const fTa = el('textarea', { rows: 2, 'aria-label': 'السؤال' });
            fTa.value = c.front || '';
            const bTa = el('textarea', { rows: 3, 'aria-label': 'الجواب' });
            bTa.value = c.back || '';
            const dSel = el('select', { 'aria-label': 'الصعوبة' });
            [['easy', 'سهل'], ['medium', 'متوسط'], ['hard', 'متقدم']].forEach(([v, l]) => {
              const o = el('option', { value: v }, l);
              if (v === (c.difficulty || 'medium')) o.selected = true;
              dSel.appendChild(o);
            });
            const actRow = el('div', { class: 'aib-item-actions' });
            const saveEdit = el('button', { type: 'button', class: 'pri' }, 'حفظ التعديل');
            saveEdit.addEventListener('click', async () => {
              if (!fTa.value.trim() || !bTa.value.trim()) { notify('السؤال والجواب مطلوبان.'); return; }
              await ls.updateCard(c.id, { front: fTa.value, back: bTa.value, difficulty: dSel.value });
              editingCardId = null;
              notify('تم تحديث البطاقة.');
              refresh();
            });
            const cancelEdit = el('button', { type: 'button', class: 'ghost' }, 'إلغاء');
            cancelEdit.addEventListener('click', () => { editingCardId = null; refresh(); });
            actRow.append(saveEdit, cancelEdit);
            ef.append(fTa, bTa, dSel, actRow);
            cardEl.appendChild(ef);
          } else {
            const h = el('div', { class: 'aib-item-head' });
            h.appendChild(el('span', { class: 'aib-item-title' }, c.front || '—'));
            h.appendChild(el('span', { class: 'lai-status-sub' }, `${c.bookTitle || 'عام'}${c.page ? ` · ص ${c.page}` : ''} · إتقان ${c.mastery || 0}%`));
            cardEl.appendChild(h);
            cardEl.appendChild(el('div', { class: 'lai-status-sub' }, c.back || ''));

            const act = el('div', { class: 'aib-item-actions' });
            const editBtn = el('button', { type: 'button' }, 'تعديل');
            editBtn.addEventListener('click', () => { editingCardId = c.id; refresh(); });
            act.appendChild(editBtn);

            if (pendingDeleteId === c.id) {
              const yesBtn = el('button', { type: 'button', class: 'danger' }, 'تأكيد الحذف');
              yesBtn.addEventListener('click', async () => {
                await ls.deleteCard(c.id);
                pendingDeleteId = null;
                notify('حُذفت البطاقة.');
                refresh();
              });
              const noBtn = el('button', { type: 'button', class: 'ghost' }, 'تراجع');
              noBtn.addEventListener('click', () => { pendingDeleteId = null; refresh(); });
              act.append(yesBtn, noBtn);
            } else {
              const delBtn = el('button', { type: 'button', class: 'danger' }, 'حذف');
              delBtn.addEventListener('click', () => { pendingDeleteId = c.id; refresh(); });
              act.appendChild(delBtn);
            }
            cardEl.appendChild(act);
          }
          listEl.appendChild(cardEl);
        });
        deckHost.appendChild(listEl);
        return;
      }

      if (studioTab === 'quizzes') {
        const [quizzes, attempts] = await Promise.all([
          ls.listQuizzes(''),
          typeof ls.listQuizAttempts === 'function' ? ls.listQuizAttempts('') : Promise.resolve([]),
        ]);

        deckHost.appendChild(el('div', { class: 'aib-group-title' }, `الاختبارات المحفوظة (${quizzes.length})`));
        if (!quizzes.length) {
          deckHost.appendChild(el('div', { class: 'lai-note' }, 'لم تحفظ أي اختبار بعد. افتح أداة «الاختبارات التفاعلية» لحفظ اختبار.'));
        } else {
          const qList = el('div', { class: 'aib-list' });
          quizzes.forEach((qz) => {
            const box = el('div', { class: 'aib-item-card' });
            const h = el('div', { class: 'aib-item-head' });
            h.appendChild(el('span', { class: 'aib-item-title' }, qz.title || 'اختبار محفوظ'));
            h.appendChild(el('span', { class: 'lai-status-sub' }, `${(qz.questions || []).length} سؤال`));
            const act = el('div', { class: 'aib-item-actions' });
            const runBtn = el('button', { type: 'button', class: 'pri' }, 'بدء الاختبار');
            runBtn.addEventListener('click', () => {
              dlg.close();
              openQuizStudio('', { title: qz.title, bookKey: qz.bookKey || '' }, qz);
            });
            act.appendChild(runBtn);
            if (typeof ls.deleteQuiz === 'function') {
              if (pendingDeleteId === qz.id) {
                const yes = el('button', { type: 'button', class: 'danger' }, 'تأكيد');
                yes.addEventListener('click', async () => {
                  await ls.deleteQuiz(qz.id);
                  pendingDeleteId = null;
                  notify('حُذف الاختبار.');
                  refresh();
                });
                const no = el('button', { type: 'button', class: 'ghost' }, 'إلغاء');
                no.addEventListener('click', () => { pendingDeleteId = null; refresh(); });
                act.append(yes, no);
              } else {
                const del = el('button', { type: 'button', class: 'danger' }, 'حذف');
                del.addEventListener('click', () => { pendingDeleteId = qz.id; refresh(); });
                act.appendChild(del);
              }
            }
            box.append(h, act);
            qList.appendChild(box);
          });
          deckHost.appendChild(qList);
        }

        deckHost.appendChild(el('div', { class: 'aib-group-title' }, `سجل المحاولات السابقة (${attempts.length})`));
        if (!attempts.length) {
          deckHost.appendChild(el('div', { class: 'lai-status-sub' }, 'لا توجد محاولات مسجّلة بعد.'));
        } else {
          const aList = el('div', { class: 'aib-list' });
          attempts.forEach((at) => {
            const box = el('div', { class: 'aib-item-card' });
            const h = el('div', { class: 'aib-item-head' });
            h.appendChild(el('span', { class: 'aib-item-title' }, at.quizTitle || 'محاولة اختبار'));
            const dateStr = at.completedAtMs ? new Date(at.completedAtMs).toLocaleDateString('ar') : '';
            h.appendChild(el('span', { class: 'lai-status-sub' }, `${at.correct}/${at.total} (${at.scorePct}%)${dateStr ? ` · ${dateStr}` : ''}`));
            box.appendChild(h);
            if (typeof ls.deleteQuizAttempt === 'function') {
              const act = el('div', { class: 'aib-item-actions' });
              const del = el('button', { type: 'button', class: 'ghost' }, 'حذف السجل');
              del.addEventListener('click', async () => {
                await ls.deleteQuizAttempt(at.id);
                notify('حُذف سجل المحاولة.');
                refresh();
              });
              act.appendChild(del);
              box.appendChild(act);
            }
            aList.appendChild(box);
          });
          deckHost.appendChild(aList);
        }
      }
    };

    await refresh();
    inner.appendChild(body);
    dlg.appendChild(inner);
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', 'open');
  }

  /* ---------- Audio Summary Studio (Branch 8 — Feeds Existing TTS) ---------- */

  function openAudioStudio(sourceText, meta) {
    const audioCfg = getBranchSettingsSync('audio');
    const savedMin = String(audioCfg.summaryMinutes || 3);
    const savedStyle = audioCfg.scriptStyle || 'narration';
    const savedSpeed = Number(audioCfg.speed) || 1.0;

    const dlg = ensureResultDialog();
    dlg.textContent = '';
    const inner = el('div', { class: 'aib-dlg-inner' });

    const head = el('div', { class: 'aib-dlg-head' });
    const tw = el('div');
    tw.appendChild(el('h2', { class: 'aib-dlg-title' }, 'استوديو الملخصات المسموعة (TTS المحلي)'));
    tw.appendChild(el('div', { class: 'aib-mode-line' }, `يرتبط مباشرة بمنظومة الصوت المحلية الحالية دون تعديل CATT · السرعة المفضلة: ${savedSpeed}×`));
    const closeBtn = el('button', { type: 'button', class: 'ghost' }, '×');
    closeBtn.addEventListener('click', () => dlg.close());
    head.append(tw, closeBtn);
    inner.appendChild(head);

    const body = el('div', { class: 'aib-dlg-body' });
    const row = el('div', { class: 'aib-strip-row' });
    const minSel = el('select', { 'aria-label': 'مدة الملخص' });
    [['2', 'دقيقتان'], ['3', '3 دقائق'], ['5', '5 دقائق'], ['10', '10 دقائق']].forEach(([v, l]) => {
      const o = el('option', { value: v }, l);
      if (v === savedMin) o.selected = true;
      minSel.appendChild(o);
    });
    const styleSel = el('select', { 'aria-label': 'أسلوب الإلقاء' });
    [['narration', 'سرد متصل'], ['lesson', 'نقاط درس'], ['qa_recap', 'مراجعة مركزة']].forEach(([v, l]) => {
      const o = el('option', { value: v }, l);
      if (v === savedStyle) o.selected = true;
      styleSel.appendChild(o);
    });
    const buildBtn = el('button', { type: 'button' }, 'إعادة تنظيم النص');
    row.append(minSel, styleSel, buildBtn);

    const infoLbl = el('div', { class: 'lai-status-sub' }, '');
    const ta = el('textarea', { class: 'aib-audio-script', 'aria-label': 'نص الملخص الصوتي' });

    const regenerate = () => {
      const res = B().prepareAudioScript(sourceText, {
        summaryMinutes: Number(minSel.value),
        scriptStyle: styleSel.value,
      }, meta);
      ta.value = res.script;
      infoLbl.textContent = `عدد الكلمات: ${res.wordCount} · المدة المقدّرة: ${res.estimatedMinutes} دقيقة · عدد الجمل: ${res.sentenceCount} · سرعة مقترحة: ${savedSpeed}×`;
    };
    buildBtn.addEventListener('click', regenerate);
    regenerate();

    const actRow = el('div', { class: 'aib-strip-row' });
    const playBtn = el('button', { type: 'button', class: 'pri' }, 'تشغيل عبر القارئ الصوتي الحالي');
    playBtn.addEventListener('click', () => {
      const tts = TTS();
      if (tts && typeof tts.speakSelection === 'function') {
        tts.speakSelection(ta.value);
        notify('بدأ تجهيز الصوت بالمحرك المحلي الحالي.');
      } else {
        notify('واجهة TTS غير جاهزة حالياً؛ يمكنك نسخ النص أو حفظه.');
      }
    });
    const saveBtn = el('button', { type: 'button' }, 'حفظ النص الصوتي');
    saveBtn.addEventListener('click', async () => {
      if (LS()) {
        await LS().saveAudioScript({ title: meta?.title || 'ملخص مسموع', bookKey: meta?.bookKey || '', page: meta?.page || 1, script: ta.value, speed: savedSpeed });
        notify('تم حفظ نص الملخص الصوتي محلياً.');
      }
    });
    actRow.append(playBtn, saveBtn);

    body.append(row, infoLbl, ta, actRow);
    inner.appendChild(body);
    dlg.appendChild(inner);
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', 'open');
  }

  /* ---------- Execute a Reader Tool ---------- */

  async function runReaderTool(toolId, customQuery) {
    const ctx = getReaderContext();
    const q = String(customQuery || '').trim();
    const useSel = (currentScope === 'selection' || toolId === 'reader_explain_selection') && ctx.selectedText;
    const text = useSel ? ctx.selectedText : ctx.pageText;

    if (!text && toolId !== 'reader_search_topic' && toolId !== 'reader_ask_book') {
      notify('افتح كتاباً وصفحة نصية أولاً لتشغيل هذه الأداة.');
      return;
    }

    await refreshSettingsCache();
    const qaCfg = getBranchSettingsSync('qa');
    const searchCfg = getBranchSettingsSync('search');

    if (toolId === 'reader_quiz_page' || toolId === 'reader_quiz_book') {
      let quizSrc = text;
      if (toolId === 'reader_quiz_book' && ctx.bookKey) {
        const sliced = await loadBookPagesForAnalysis(ctx.bookKey, wholeBookRange);
        if (sliced) {
          quizSrc = sliced.pages.map((p) => `[ص ${p.page}] ${p.text}`).join('\n\n').slice(0, 18000);
        }
      }
      openQuizStudio(quizSrc, { title: ctx.title, bookKey: ctx.bookKey, page: ctx.page });
      return;
    }
    if (toolId === 'reader_flashcards') {
      openLearningStudio(text, { title: ctx.title, bookKey: ctx.bookKey, page: ctx.page });
      return;
    }
    if (toolId === 'reader_audio_summary') {
      openAudioStudio(text, { title: ctx.title, bookKey: ctx.bookKey, page: ctx.page });
      return;
    }
    if (toolId === 'reader_search_topic') {
      const targetQ = q || ctx.selectedText || (B().computeTermFrequencies(text).items[0]?.term || '');
      if (!targetQ) { notify('اكتب موضوعاً أو حدّد عبارة للبحث.'); return; }
      const expLevel = searchCfg.expansionLevel || 'light';
      const exp = expLevel === 'off' ? { ftsQuery: targetQ, expanded: [targetQ] } : B().expandArabicQuery(targetQ, expLevel);
      const sources = await retrieveLibrarySources(targetQ, {
        limit: Number(searchCfg.maxResults) || 10,
        searchScope: searchCfg.searchScope || 'all',
        expansionLevel: expLevel,
      });
      const simView = searchCfg.similarityView || 'grouped';
      const grouped = B().groupSearchResults(sources);
      const bodyLines = !sources.length
        ? ['لم تُرصد نتائج في الفهرس المحلي الحالي. اربط أجزاء المكتبة أو أضف ملاحظات للبحث فيها.']
        : (simView === 'ranked'
          ? sources.map((s) => `- **${s.title}** (ص ${s.page || 1}): ${String(s.text || '').slice(0, 140)}`)
          : grouped.map((g) => `- **${g.title}** (${g.count} موضع · ص ${g.pages.join('، ') || '—'})`));
      const lines = [
        `**بحث موضوعي في المكتبة حول:** «${targetQ}»`,
        `قصد البحث: ${B().classifySearchIntent(targetQ).labelAr}`,
        exp.expanded.length > 1 ? `توسيع الاستعلام: ${exp.expanded.slice(0, 8).join(' · ')}` : '',
        '',
        ...bodyLines,
      ].filter(Boolean);
      showResultDialog({
        title: `بحث موضوعي: ${targetQ}`,
        branchId: 'search',
        mode: 'local_deterministic',
        modeLabelAr: 'تحليل محلي حتمي (RRF + إعادة ترتيب + توسعة عربية)',
        text: lines.join('\n'),
        includedSources: sources,
        meta: { title: ctx.title, bookKey: ctx.bookKey, page: ctx.page },
      });
      return;
    }
    if (toolId === 'reader_find_similar') {
      const seed = ctx.selectedText || text.slice(0, 600);
      const kn = KN();
      const candidates = [];
      if (kn && typeof kn.load === 'function') {
        const kd = kn.load();
        (kd.notes || []).forEach((n) => candidates.push({ id: n.id, title: `ملاحظة: ${n.title}`, text: n.content }));
        (kd.collections || []).forEach((c) => (c.excerpts || []).forEach((e) => candidates.push({ id: e.id, title: e.title || c.name, bookKey: e.bookKey, page: e.page, text: e.text })));
      }
      const hits = B().findSimilarPassages(seed, candidates, { limit: Number(searchCfg.maxResults) || 8, minScore: 0.04 });
      const lines = [
        '**اكتشاف المواضع المتشابهة محلياً (مقارنة n-gram معجمية):**',
        '',
        hits.length
          ? hits.map((h) => `- **${h.title}** — تشابه ${h.percent}%${h.sharedTerms.length ? ` (مشترك: ${h.sharedTerms.slice(0, 4).join('، ')})` : ''}`).join('\n')
          : 'لم تُرصد ملاحظات أو اقتباسات محفوظة مشابهة بعد. احفظ شواهد وملاحظات لتفعيل مقارنة المتشابهات بين الكتب.',
      ];
      showResultDialog({
        title: 'المواضع المتشابهة',
        branchId: 'search',
        mode: 'local_deterministic',
        text: lines.join('\n'),
        includedSources: hits.map((h, i) => ({ id: `S${i + 1}`, title: h.title, bookKey: h.bookKey || '', page: h.page || 1 })),
        meta: { title: ctx.title, bookKey: ctx.bookKey, page: ctx.page },
      });
      return;
    }

    let sources = [{
      id: 'S1',
      title: ctx.title,
      bookKey: ctx.bookKey,
      page: ctx.page,
      text,
    }];
    let wholeBookPages = null;
    if (toolId === 'reader_ask_book' && ctx.bookKey) {
      const sliced = await loadBookPagesForAnalysis(ctx.bookKey, wholeBookRange);
      if (sliced) {
        wholeBookPages = sliced.pages;
        const rankedPages = typeof B().rerankPassages === 'function'
          ? B().rerankPassages(q || ctx.title, sliced.pages.map((p) => ({
            id: `P${p.page}`,
            title: sliced.title || ctx.title,
            bookKey: ctx.bookKey,
            page: p.page,
            text: p.text,
          })), { limit: Number(qaCfg.evidenceCount) || 5 })
          : sliced.pages.slice(0, Number(qaCfg.evidenceCount) || 5).map((p) => ({
            id: `P${p.page}`,
            title: sliced.title || ctx.title,
            bookKey: ctx.bookKey,
            page: p.page,
            text: p.text,
          }));
        sources = rankedPages;
      } else {
        const extra = await retrieveLibrarySources(q || ctx.title, { limit: Number(qaCfg.evidenceCount) || 5 });
        sources = sources.concat(extra);
      }
    } else if (currentScope === 'library') {
      const extra = await retrieveLibrarySources(q || ctx.title, { limit: Number(qaCfg.evidenceCount) || 5 });
      sources = sources.concat(extra);
    }

    const res = await B().runBranchTask({
      branchId: (toolId === 'reader_ask_page' || toolId === 'reader_ask_book') ? 'qa' : 'reader',
      taskId: toolId,
      text,
      bodyText: ctx.pageText,
      footnotes: ctx.footnotes,
      sources,
      pages: wholeBookPages || undefined,
      query: q,
      meta: { title: ctx.title, bookKey: ctx.bookKey, page: ctx.page },
    });

    const toolMeta = B().READER_TOOLS.find((t) => t.id === toolId);
    showResultDialog({
      title: toolMeta ? toolMeta.label : 'نتيجة أداة القارئ',
      branchId: res.branchId,
      mode: res.mode,
      modeLabelAr: res.modeLabelAr,
      text: res.text,
      includedSources: res.includedSources,
      sourceText: text,
      coverage: res.coverage || null,
      meta: { title: ctx.title, bookKey: ctx.bookKey, page: ctx.page },
    });
  }

  /* ---------- Reader Drawer («أدوات الذكاء الاصطناعي») ---------- */

  function closeReaderPanel() {
    document.getElementById('readerAiPanel')?.setAttribute('hidden', '');
    document.getElementById('readerAiBackdrop')?.setAttribute('hidden', '');
  }

  function openReaderPanel() {
    let backdrop = document.getElementById('readerAiBackdrop');
    let panel = document.getElementById('readerAiPanel');
    if (!backdrop) {
      backdrop = el('div', { id: 'readerAiBackdrop', class: 'aib-backdrop', hidden: true });
      backdrop.addEventListener('click', closeReaderPanel);
      document.body.appendChild(backdrop);
    }
    if (!panel) {
      panel = el('aside', { id: 'readerAiPanel', class: 'aib-panel', 'aria-label': 'أدوات الذكاء الاصطناعي', hidden: true });
      document.body.appendChild(panel);
    }

    const ctx = getReaderContext();
    panel.textContent = '';

    const head = el('div', { class: 'aib-panel-head' });
    const tw = el('div');
    tw.appendChild(el('h2', { class: 'aib-panel-title' }, 'أدوات الذكاء الاصطناعي'));
    tw.appendChild(el('div', { class: 'aib-panel-sub' }, ctx.hasBook ? `${ctx.title} · ص ${ctx.page}` : 'محلي بالكامل · افتح كتاباً أو اختر أداة'));
    const closeBtn = el('button', { type: 'button', class: 'ghost', 'aria-label': 'إغلاق' }, '×');
    closeBtn.addEventListener('click', closeReaderPanel);
    head.append(tw, closeBtn);
    panel.appendChild(head);

    const body = el('div', { class: 'aib-panel-body' });

    // Scope Picker
    const scopeRow = el('div', { class: 'aib-scope-row', role: 'group', 'aria-label': 'نطاق التحليل' });
    [['selection', 'النص المحدد'], ['page', 'الصفحة الحالية'], ['book', 'الكتاب الحالي'], ['library', 'كامل المكتبة']].forEach(([id, lbl]) => {
      const sb = el('button', {
        type: 'button',
        class: currentScope === id ? 'aib-scope-btn is-active' : 'aib-scope-btn',
      }, lbl);
      sb.addEventListener('click', () => {
        currentScope = id;
        openReaderPanel();
      });
      scopeRow.appendChild(sb);
    });
    body.appendChild(scopeRow);

    // Quick Q&A Input
    const askBox = el('div', { class: 'aib-ask-box' });
    askBox.appendChild(el('div', { class: 'aib-group-title' }, 'سؤال مباشر حول السياق الحالي'));
    const askRow = el('div', { class: 'aib-ask-row' });
    const qInp = el('input', { type: 'text', placeholder: 'اسأل عن الصفحة أو الكتاب أو المكتبة…', 'aria-label': 'سؤال سريع' });
    const qBtn = el('button', { type: 'button', class: 'pri' }, 'اسأل');
    const fireAsk = () => {
      const q = qInp.value.trim();
      if (!q) return;
      closeReaderPanel();
      const targetTool = currentScope === 'library' ? 'reader_search_topic' : (currentScope === 'book' ? 'reader_ask_book' : 'reader_ask_page');
      runReaderTool(targetTool, q);
    };
    qBtn.addEventListener('click', fireAsk);
    qInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') fireAsk(); });
    askRow.append(qInp, qBtn);
    askBox.appendChild(askRow);
    body.appendChild(askBox);

    // Grouped Tools
    const groups = new Map();
    B().READER_TOOLS.forEach((t) => {
      if (!groups.has(t.group)) groups.set(t.group, []);
      groups.get(t.group).push(t);
    });
    groups.forEach((tools, gName) => {
      const gWrap = el('div', { class: 'aib-group' });
      gWrap.appendChild(el('div', { class: 'aib-group-title' }, gName));
      const gGrid = el('div', { class: 'aib-tool-grid' });
      tools.forEach((t) => {
        const tb = el('button', { type: 'button', class: 'aib-tool-btn', 'data-ai-reader-tool': t.id }, t.label);
        tb.addEventListener('click', () => {
          const typed = qInp.value.trim();
          closeReaderPanel();
          runReaderTool(t.id, typed);
        });
        gGrid.appendChild(tb);
      });
      gWrap.appendChild(gGrid);
      body.appendChild(gWrap);
    });

    // Book Comprehension & Settings link
    const footRow = el('div', { class: 'aib-strip-row' });
    const bookBtn = el('button', { type: 'button' }, 'تحليل بنية الكتاب');
    bookBtn.addEventListener('click', async () => {
      closeReaderPanel();
      const c = getReaderContext();
      const sliced = c.bookKey ? await loadBookPagesForAnalysis(c.bookKey, wholeBookRange) : null;
      const res = await B().runBranchTask({
        branchId: 'book',
        taskId: 'ai-book-comprehension',
        text: c.pageText,
        pages: sliced ? sliced.pages : undefined,
        meta: {
          title: (sliced && sliced.title) || c.title,
          bookKey: c.bookKey,
          page: c.page,
          totalPages: sliced ? sliced.totalPages : undefined,
        },
      });
      showResultDialog({
        title: `فهم الكتاب: ${c.title}`,
        branchId: 'book',
        mode: res.mode,
        modeLabelAr: res.modeLabelAr,
        text: res.text,
        sourceText: c.pageText,
        coverage: res.coverage || (sliced ? {
          processedPages: sliced.sampledCount,
          totalPages: sliced.totalPages,
          coveragePct: Math.round((sliced.sampledCount / Math.max(1, sliced.totalPages)) * 100),
          isComplete: sliced.sampledCount >= sliced.totalPages,
        } : null),
        meta: { title: c.title, bookKey: c.bookKey, page: c.page },
      });
    });
    const setBtn = el('button', { type: 'button', class: 'ghost' }, 'إعدادات الفروع');
    setBtn.addEventListener('click', () => {
      closeReaderPanel();
      if (root.MaktabatunaAiSettingsUI) root.MaktabatunaAiSettingsUI.setActiveTab('branches');
      if (typeof root.showTab === 'function') root.showTab('index');
      setTimeout(() => {
        const t = document.getElementById('localAiSettingsToggle');
        const acc = document.getElementById('localAiSettingsAccordion');
        if (acc && !acc.classList.contains('is-open')) t?.click();
        t?.scrollIntoView({ block: 'start' });
      }, 150);
    });
    footRow.append(bookBtn, setBtn);
    body.appendChild(footRow);

    panel.appendChild(body);
    backdrop.hidden = false;
    panel.hidden = false;
  }

  /* ---------- Mount Integration Points Across the App ---------- */

  function mountReaderIntegrations() {
    const rbar = document.querySelector('#rwrap .rbar');
    if (rbar && !document.getElementById('rAiToolsBtn')) {
      const btn = el('button', { type: 'button', id: 'rAiToolsBtn', class: 'aib-reader-btn', title: 'أدوات الذكاء الاصطناعي المحلي' }, 'أدوات الذكاء الاصطناعي');
      btn.addEventListener('click', openReaderPanel);
      const infoBtn = document.getElementById('rInfo');
      if (infoBtn && infoBtn.parentNode === rbar) rbar.insertBefore(btn, infoBtn);
      else rbar.appendChild(btn);
    }

    const selbar = document.getElementById('selbar');
    if (selbar && !document.getElementById('selAiExplain')) {
      const bExp = el('button', { type: 'button', id: 'selAiExplain', title: 'شرح النص المحدد محلياً' }, 'شرح المحدد');
      bExp.addEventListener('click', () => { currentScope = 'selection'; runReaderTool('reader_explain_selection'); });
      const bSum = el('button', { type: 'button', id: 'selAiSum', title: 'تلخيص النص المحدد محلياً' }, 'تلخيص المحدد');
      bSum.addEventListener('click', () => { currentScope = 'selection'; runReaderTool('reader_summarize_page'); });
      const bCard = el('button', { type: 'button', id: 'selAiCard', title: 'إنشاء بطاقة تعليمية SM-2' }, 'بطاقة ذكية');
      bCard.addEventListener('click', async () => {
        const ctx = getReaderContext();
        if (!ctx.selectedText) { notify('حدّد نصاً أولاً.'); return; }
        const drafts = B().generateFlashcardsDeterministic(ctx.selectedText, { title: ctx.title, bookKey: ctx.bookKey, page: ctx.page });
        if (LS() && drafts[0]) {
          await LS().saveCard(drafts[0]);
          notify('أُنشئت بطاقة SM-2 من النص المحدد.');
        }
      });
      const bMore = el('button', { type: 'button', id: 'selAiMore', title: 'جميع أدوات الذكاء الاصطناعي' }, 'أدوات AI');
      bMore.addEventListener('click', () => { currentScope = 'selection'; openReaderPanel(); });
      selbar.append(bExp, bSum, bCard, bMore);
    }
  }

  function mountSearchIntelligenceStrip() {
    const deepWrap = document.getElementById('libDeepWrap');
    if (!deepWrap || document.getElementById('libAiSearchStrip')) return;

    const strip = el('div', { id: 'libAiSearchStrip', class: 'aib-strip', 'aria-label': 'أدوات البحث الدلالي والمعرفي' });
    const row = el('div', { class: 'aib-strip-row' });
    row.appendChild(el('span', { class: 'aib-strip-lbl' }, 'البحث المعرفي المحلي:'));

    const out = el('div', { class: 'aib-strip-out', hidden: true });
    const getQuery = () => (document.getElementById('libQ')?.value || document.getElementById('q')?.value || '').trim();

    const expandBtn = el('button', { type: 'button', id: 'libAiExpandBtn' }, 'توسيع الاستعلام وتحليل المقصد');
    expandBtn.addEventListener('click', async () => {
      const q = getQuery();
      if (!q) { notify('اكتب كلمة أو عبارة في مربع البحث أولاً.'); return; }
      const sCfg = await getBranchSettingsAsync('search');
      const intent = B().classifySearchIntent(q);
      const level = sCfg.expansionLevel === 'off' ? 'light' : (sCfg.expansionLevel || 'full');
      const exp = B().expandArabicQuery(q, level);
      out.textContent = `مقصد البحث: ${intent.labelAr} · مصطلحات موسّعة: ${exp.expanded.join(' · ')} — استخدم زر البحث لتطبيق «${exp.ftsQuery}».`;
      out.hidden = false;
    });

    const askLibBtn = el('button', { type: 'button', id: 'libAiAskBtn', class: 'pri' }, 'اسأل المكتبة بالأدلة');
    askLibBtn.addEventListener('click', async () => {
      const q = getQuery();
      if (!q) { notify('اكتب سؤالك في مربع البحث أولاً.'); return; }
      await refreshSettingsCache();
      const qaCfg = getBranchSettingsSync('qa');
      const sources = await retrieveLibrarySources(q, { limit: Number(qaCfg.evidenceCount) || 5 });
      const res = await B().runBranchTask({
        branchId: 'qa',
        taskId: 'ai-library-qa',
        query: q,
        sources,
        meta: { title: 'نتائج المكتبة المحلية' },
      });
      showResultDialog({
        title: `سؤال للمكتبة: ${q}`,
        branchId: 'qa',
        mode: res.mode,
        modeLabelAr: res.modeLabelAr,
        text: res.text,
        includedSources: res.includedSources,
      });
    });

    const simBtn = el('button', { type: 'button', id: 'libAiSimBtn' }, 'اكتشاف المتشابهات في ملاحظاتي');
    simBtn.addEventListener('click', async () => {
      const q = getQuery();
      if (!q) { notify('اكتب عبارة للبحث عن المتشابهات.'); return; }
      const kn = KN();
      const cands = [];
      if (kn && kn.load) {
        const d = kn.load();
        (d.notes || []).forEach((n) => cands.push({ id: n.id, title: n.title, text: n.content }));
        (d.collections || []).forEach((c) => (c.excerpts || []).forEach((e) => cands.push({ id: e.id, title: e.title || c.name, bookKey: e.bookKey, page: e.page, text: e.text })));
      }
      const hits = B().findSimilarPassages(q, cands, { limit: 6, minScore: 0.03 });
      out.textContent = hits.length
        ? `المتشابهات (${hits.length}): ` + hits.map((h) => `${h.title} (${h.percent}%)`).join(' · ')
        : 'لا توجد ملاحظات أو شواهد مشابهة محفوظة بعد.';
      out.hidden = false;
    });

    row.append(expandBtn, simBtn, askLibBtn);
    strip.append(row, out);
    deepWrap.insertBefore(strip, deepWrap.firstChild);
  }

  function mountSavedLearningEntry() {
    const revBtn = document.getElementById('revBtn');
    if (revBtn && !document.getElementById('aiSrsStudioBtn')) {
      const srsBtn = el('button', { type: 'button', id: 'aiSrsStudioBtn', class: 'pri' }, 'المراجعة الذكية (SM-2)');
      srsBtn.addEventListener('click', () => openLearningStudio('', { title: 'مراجعة المكتبة' }));
      revBtn.parentNode?.insertBefore(srsBtn, revBtn.nextSibling);
    }
  }

  /* ---------- Tools Hub Interactive Workspace Renderer for `ai-*` Tools ---------- */

  function mountAiToolWorkspace(tool, container, files) {
    if (!container || !tool) return false;
    if (!String(tool.id).startsWith('ai-')) return false;

    container.textContent = '';
    const ws = el('div', { class: 'aib-tools-ws', 'data-testid': `ai-tool-ws-${tool.id}` });

    const getInputText = () => {
      const direct = ta.value.trim();
      if (direct) return direct;
      if (Array.isArray(files) && files.length) {
        return files.map((f) => f.text || '').filter(Boolean).join('\n\n---\n\n');
      }
      return '';
    };

    const metaFromFiles = () => {
      const f = Array.isArray(files) && files[0] ? files[0] : null;
      return {
        title: f ? f.name : tool.title,
        bookKey: f ? (f.fromLibrary || '') : '',
        page: 1,
      };
    };

    // Special direct studios (no raw text required)
    if (tool.id === 'ai-srs-study') {
      const taNote = el('textarea', { rows: 4, placeholder: 'الصق نصاً اختيارياً لتوليد بطاقات مراجعة جديدة، أو افتح الاستوديو مباشرة لمراجعة بطاقاتك…' });
      const row = el('div', { class: 'aib-strip-row' });
      const openBtn = el('button', { type: 'button', class: 'pri' }, 'فتح استوديو البطاقات والمراجعة (SM-2)');
      openBtn.addEventListener('click', () => {
        const txt = taNote.value.trim() || (files || []).map((f) => f.text || '').join('\n\n');
        openLearningStudio(txt, metaFromFiles());
      });
      row.appendChild(openBtn);
      ws.append(taNote, row);
      container.appendChild(ws);
      return true;
    }

    if (tool.id === 'ai-notes-knowledge') {
      const noteTa = el('textarea', { rows: 5, placeholder: 'الصق ملاحظة أو نصاً لاقتراح الوسوم والروابط [[...]] والتصنيف وربطه بخزنة المعرفة…' });
      const btn = el('button', { type: 'button', class: 'pri' }, 'تحليل واقتراح الروابط والوسوم');
      const resBox = el('div', { class: 'aib-output-box', hidden: true });
      const applyBtn = el('button', { type: 'button', hidden: true }, 'حفظ كملاحظة مترابطة');
      let lastSug = null;
      btn.addEventListener('click', async () => {
        const txt = noteTa.value.trim() || (files || []).map((f) => f.text || '').join('\n\n');
        if (!txt) { notify('أدخل نصاً أو اختر ملفاً أولاً.'); return; }
        const knCfg = await getBranchSettingsAsync('knowledge');
        const kn = KN();
        const existingNotes = kn?.load?.().notes || [];
        const allowedLinks = Array.isArray(knCfg.linkTypes) ? knCfg.linkTypes : ['similar', 'wikilink', 'footnote', 'book'];
        lastSug = B().suggestNoteLinksAndTags(txt, allowedLinks.includes('wikilink') ? existingNotes : [], []);
        const summarySentences = B().extractKeySentences(txt, 3).map((s) => s.text);
        const formattedSummary = knCfg.noteOrg === 'summary'
          ? summarySentences.join(' ')
          : (knCfg.noteOrg === 'evidence'
            ? summarySentences.map((s) => `> ${s}`).join('\n')
            : summarySentences.map((s) => `- ${s}`).join('\n'));
        resBox.textContent = [
          `**تنظيم الملاحظة (${knCfg.classifyMode || 'topics'}):**`,
          formattedSummary || txt.slice(0, 200),
          '',
          `**الوسوم المقترحة:** ${lastSug.tags.map((t) => `#${t}`).join(' ') || '—'}`,
          allowedLinks.includes('wikilink')
            ? `**الروابط المقترحة:** ${lastSug.links.map((l) => `${l.wikilink} (${Math.round((l.score || 0) * 100)}%)`).join(' · ') || 'لا توجد ملاحظات مشابهة بعد'}`
            : '**الروابط:** معطّلة في إعدادات فرع المعرفة.',
        ].join('\n');
        resBox.hidden = false;
        applyBtn.hidden = false;
      });
      applyBtn.addEventListener('click', () => {
        const kn = KN();
        if (!kn || !lastSug) return;
        const raw = noteTa.value.trim() || (files || []).map((f) => f.text || '').join('\n\n');
        const tagsLine = lastSug.tags.map((t) => `#${t}`).join(' ');
        const linksLine = lastSug.links.slice(0, 4).map((l) => l.wikilink).join(' ');
        kn.saveNote({ title: raw.slice(0, 50), content: `${raw}\n\n${linksLine}\n${tagsLine}`.trim() });
        notify('تم حفظ الملاحظة مع الوسوم والروابط المقترحة.');
      });
      const actRow = el('div', { class: 'aib-strip-row' });
      actRow.append(btn, applyBtn);
      ws.append(noteTa, actRow, resBox);
      container.appendChild(ws);
      return true;
    }

    const qInp = (tool.id === 'ai-library-qa')
      ? el('input', { type: 'text', placeholder: 'اكتب سؤالك حول الملف أو كامل المكتبة…', 'aria-label': 'سؤال البحث' })
      : null;

    let startInp = null;
    let endInp = null;
    if (tool.id === 'ai-book-comprehension') {
      const rangeBar = el('div', { class: 'aib-range-bar' });
      rangeBar.appendChild(el('span', null, 'نطاق الصفحات (عند اختيار كتاب من المكتبة):'));
      startInp = el('input', { type: 'number', min: 1, value: '1', 'aria-label': 'من صفحة' });
      endInp = el('input', { type: 'number', min: 0, value: '0', placeholder: 'النهاية', 'aria-label': 'إلى صفحة (0 = حتى النهاية)' });
      rangeBar.append(el('span', null, 'من'), startInp, el('span', null, 'إلى'), endInp, el('span', { class: 'lai-status-sub' }, '(0 = الكتاب كامل بعينات متوازنة)'));
      ws.appendChild(rangeBar);
    }

    const ta = el('textarea', {
      rows: 5,
      placeholder: files && files.length
        ? `تم تحميل ${files.length} ملف/كتاب. يمكنك الضغط على تشغيل مباشرة أو لصق نص إضافي هنا…`
        : 'الصق النص العربي هنا أو اختر ملفاً/كتاباً من الأعلى…',
    });
    if (qInp) ws.appendChild(qInp);
    ws.appendChild(ta);

    const runBtn = el('button', { type: 'button', class: 'pri' }, tool.title);
    runBtn.addEventListener('click', async () => {
      const txt = getInputText();
      const meta = metaFromFiles();
      await refreshSettingsCache();

      if (tool.id === 'ai-quiz-builder') {
        if (!txt) { notify('أدخل نصاً أو اختر ملفاً لتوليد الاختبار.'); return; }
        openQuizStudio(txt, meta);
        return;
      }
      if (tool.id === 'ai-audio-summary') {
        if (!txt) { notify('أدخل نصاً أو اختر ملفاً لإعداد الملخص المسموع.'); return; }
        openAudioStudio(txt, meta);
        return;
      }
      if (tool.id === 'ai-doc-compare') {
        const parts = (files && files.length >= 2)
          ? [files[0].text || '', files[1].text || '']
          : txt.split(/\n\s*---+\s*\n/);
        const res = await B().runBranchTask({
          branchId: 'tools',
          taskId: 'ai-doc-compare',
          textA: parts[0] || txt,
          textB: parts[1] || '',
          meta,
        });
        showResultDialog({ title: tool.title, branchId: 'tools', mode: res.mode, modeLabelAr: res.modeLabelAr, text: res.text, sourceText: txt, meta });
        return;
      }

      if (tool.id === 'ai-library-qa') {
        const q = qInp?.value.trim() || '';
        if (!q) { notify('اكتب سؤالك أولاً.'); return; }
        const qaCfg = getBranchSettingsSync('qa');
        const sources = txt ? [{ id: 'S1', title: meta.title, bookKey: meta.bookKey, page: 1, text: txt }] : [];
        const libSources = await retrieveLibrarySources(q, { limit: Number(qaCfg.evidenceCount) || 5 });
        const res = await B().runBranchTask({
          branchId: 'qa',
          taskId: 'ai-library-qa',
          query: q,
          sources: sources.concat(libSources),
          meta,
        });
        showResultDialog({ title: `إجابة: ${q}`, branchId: 'qa', mode: res.mode, modeLabelAr: res.modeLabelAr, text: res.text, includedSources: res.includedSources, sourceText: txt, meta });
        return;
      }

      let slicedBook = null;
      if (tool.id === 'ai-book-comprehension' && meta.bookKey) {
        slicedBook = await loadBookPagesForAnalysis(meta.bookKey, {
          startPage: Number(startInp?.value) || 1,
          endPage: Number(endInp?.value) || 0,
          maxPages: 60,
        });
      }

      if (!txt && !slicedBook) { notify('أدخل نصاً أو اختر ملفاً/كتاباً من الأعلى أولاً.'); return; }
      const branchId = tool.id === 'ai-book-comprehension' ? 'book' : 'tools';
      const res = await B().runBranchTask({
        branchId,
        taskId: tool.id,
        text: txt,
        pages: slicedBook ? slicedBook.pages : undefined,
        meta: slicedBook ? { ...meta, title: slicedBook.title || meta.title, totalPages: slicedBook.totalPages } : meta,
      });
      showResultDialog({
        title: tool.title,
        branchId,
        mode: res.mode,
        modeLabelAr: res.modeLabelAr,
        text: res.text,
        sourceText: txt || (slicedBook ? slicedBook.pages.map((p) => p.text).join('\n\n').slice(0, 6000) : ''),
        includedSources: res.includedSources,
        coverage: res.coverage || (slicedBook ? {
          processedPages: slicedBook.sampledCount,
          totalPages: slicedBook.totalPages,
          coveragePct: Math.round((slicedBook.sampledCount / Math.max(1, slicedBook.totalPages)) * 100),
          isComplete: slicedBook.sampledCount >= slicedBook.totalPages,
        } : null),
        meta,
      });
    });

    const row = el('div', { class: 'aib-strip-row' });
    row.appendChild(runBtn);
    ws.appendChild(row);
    container.appendChild(ws);
    return true;
  }

  function boot() {
    refreshSettingsCache().catch(() => {});
    mountReaderIntegrations();
    mountSearchIntelligenceStrip();
    mountSavedLearningEntry();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
    else setTimeout(boot, 0);
  }

  return {
    boot,
    openReaderPanel,
    closeReaderPanel,
    runReaderTool,
    openQuizStudio,
    openLearningStudio,
    openAudioStudio,
    showResultDialog,
    mountAiToolWorkspace,
    mountReaderIntegrations,
    mountSearchIntelligenceStrip,
    mountSavedLearningEntry,
    retrieveLibrarySources,
  };
});
