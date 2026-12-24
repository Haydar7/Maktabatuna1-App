/*!
 * Maktabatuna Local TTS — Unified Reader Integration, Floating Playback Bar,
 * Listen Mode, Local Pronunciation Lexicon, Reader Page Settings ('الصوت' tab),
 * and General Settings Accordion ('القارئ الصوتي العربي المحلي').
 *
 * Single Source of Truth: ALL preferences live exclusively in `MaktabatunaTTSStore`
 * (`maktabatuna-tts-v1` -> `settings`) and sync reactively across every surface.
 * NEVER modifies `abl-local-library` v2 schema or book source files.
 */
(function () {
  'use strict';

  const Engine = () => globalThis.MaktabatunaTTSEngine;
  const Store = () => globalThis.MaktabatunaTTSStore;
  const Player = () => globalThis.MaktabatunaTTSPlayer;
  const Catt = () => globalThis.MaktabatunaTTSCatt;

  const SPEED_OPTIONS = [0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.8];
  const SCOPE_OPTIONS = [
    ['page', 'الصفحة'],
    ['chapter', 'الفصل'],
    ['book', 'الكتاب'],
  ];

  let settings = null;
  let barVisible = false;
  let listenModeOpen = false;
  let activeHighlightEl = null;
  let settingsUnsub = null;
  let initialized = false;
  let cattProbeStarted = false;
  let lastDashboardStatusMsg = 'الحالة: لم يُحمَّل النموذج بعد (يُحمَّل عند الحاجة لتوفير الذاكرة).';

  // Live reactive sync callbacks registered by mounted UI surfaces (Settings, Reader #rs, Bar)
  const syncCallbacks = new Set();

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function safeToast(msg) {
    try { if (typeof toast === 'function') toast(msg); } catch (_e) {}
  }

  function mk(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'className') el.className = v;
        else if (k === 'textContent') el.textContent = v;
        else if (k === 'dataset' && typeof v === 'object') {
          Object.entries(v).forEach(([dk, dv]) => { el.dataset[dk] = String(dv); });
        } else if (k.startsWith('on') && typeof v === 'function') {
          el.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v === true) {
          el.setAttribute(k, '');
        } else {
          el.setAttribute(k, String(v));
        }
      }
    }
    children.flat().forEach((ch) => {
      if (ch == null || ch === false) return;
      el.append(ch.nodeType ? ch : document.createTextNode(String(ch)));
    });
    return el;
  }

  function getActiveBookContext() {
    try {
      if (typeof S !== 'undefined' && S && S.cur && S.cur.key) return S.cur;
    } catch (_e) {}
    return null;
  }

  function getVoiceLabel(voiceId) {
    const voices = Engine()?.getVoices?.() || [];
    const v = voices.find((item) => Number(item.id) === Number(voiceId));
    return v ? v.label : ('صوت ' + voiceId);
  }

  function reliabilityArabic(code) {
    switch (code) {
      case 'quran_preserved': return 'نص قرآني محفوظ بتشكيله الأصلي (لم يُشكّل آلياً)';
      case 'diacritized_preserved': return 'نص مضبوط — حُفظ تشكيله الأصلي';
      case 'partial_tashkeel': return 'تشكيل جزئي — يُنصح بالمراجعة';
      case 'auto_catt': return 'تشكيل آلي (CATT) — قد يحتوي أخطاء إعرابية';
      case 'catt_unavailable_fallback': return 'نطق مباشر دون تشكيل آلي (ملفات CATT غير موجودة محلياً)';
      default: return 'معالجة محلية';
    }
  }

  function cattAvailabilityText() {
    const avail = Catt()?.isAvailable?.();
    if (avail === true) return 'مشكّل CATT المحلي متاح وجاهز عند الطلب.';
    if (avail === false) return 'ملفات CATT (encoder/decoder) غير متوفرة محلياً حالياً — يعمل النطق المباشر وحفظ تشكيل الآيات والنصوص المضبوطة دون تعطل.';
    return 'سيُفحص توفر ملفات CATT المحلية عند الاستخدام.';
  }

  function probeCattOnce() {
    if (cattProbeStarted || !Catt() || typeof Catt().checkAvailability !== 'function') return;
    cattProbeStarted = true;
    Catt().checkAvailability(Engine()?.BASE_URL).then(() => {
      syncAllUI();
    }).catch(() => {});
  }

  async function updateSetting(patch) {
    if (!Store()) return null;
    settings = await Store().saveSettings(patch);
    return settings;
  }

  async function readPageForTts(ctx, pageNum, opts) {
    const o = opts || {};
    const footnotesOnly = Boolean(o.footnotesOnly);
    if (!ctx || !ctx.pages || !ctx.pages.by) {
      return { text: '', footnoteOverride: null, preAnalyzed: null, footnotes: [], skipFootnoteAnalysis: false, footnotesOnly };
    }
    const rec = ctx.pages.by.get(pageNum);
    const fs = globalThis.MaktabatunaFootnoteStore;
    const fe = globalThis.MaktabatunaFootnoteEngine;
    const ov = (ctx.key && fs?.getOverride) ? fs.getOverride(ctx.key, pageNum) : null;

    if (ctx.pages.ocrBacked && globalThis.MaktabatunaOcr) {
      const ocrSettings = globalThis.MaktabatunaOcr.getSettings?.() || {};
      const ocr = globalThis.MaktabatunaOcr;
      if (footnotesOnly) {
        let fnText = '';
        if (ov && fe?.applyManualOverride && rec?.text != null) {
          const mr = fe.applyManualOverride(String(rec.text || ''), ov);
          if (mr && mr.hasFootnotes && Array.isArray(mr.items)) {
            fnText = mr.items.map((it) => String(it.rawText || '').trim()).filter(Boolean).join('\n');
          }
          return {
            text: fnText,
            footnoteOverride: ov,
            preAnalyzed: mr || null,
            footnotes: (mr && mr.hasFootnotes) ? mr.items : [],
            skipFootnoteAnalysis: true,
            footnotesOnly: true,
            defaultKind: 'footnote',
          };
        }
        if (typeof rec?.ttsFootnotesText === 'string' && rec.ttsFootnotesText.trim()) {
          fnText = rec.ttsFootnotesText;
        } else if (Array.isArray(rec?.fnAnalysis?.items) && rec.fnAnalysis.items.length) {
          fnText = rec.fnAnalysis.items
            .filter((it) => it && !it.isMarginal && String(it.text || it.rawText || '').trim())
            .map((it) => String(it.text || it.rawText || '').trim())
            .join('\n');
        } else if (typeof ocr.getTtsFootnotesText === 'function') {
          try {
            const fetched = await ocr.getTtsFootnotesText(ctx.key, pageNum);
            if (fetched) fnText = String(fetched);
          } catch (_) {}
        }
        return {
          text: fnText,
          footnoteOverride: ov,
          preAnalyzed: null,
          footnotes: fnText ? fnText.split(/\r?\n/).map((line) => ({ rawText: line })).filter((it) => it.rawText.trim()) : [],
          skipFootnoteAnalysis: true,
          footnotesOnly: true,
          defaultKind: 'footnote',
        };
      }

      if (ov && fe?.applyManualOverride && rec?.text != null) {
        const mr = fe.applyManualOverride(String(rec.text || ''), ov);
        return {
          text: String(rec.text || ''),
          footnoteOverride: ov,
          preAnalyzed: mr || null,
          footnotes: [],
          skipFootnoteAnalysis: false,
          footnotesOnly: false,
        };
      }

      if (ocrSettings.ttsSkipStructured !== false) {
        let bodyTxt = '';
        if (rec?.ttsBodyText) {
          bodyTxt = String(rec.ttsBodyText);
        } else if (typeof ocr.getTtsBodyText === 'function') {
          try {
            const safe = await ocr.getTtsBodyText(ctx.key, pageNum);
            if (safe) bodyTxt = String(safe);
          } catch (_) {}
        }
        if (bodyTxt) {
          return {
            text: bodyTxt,
            footnoteOverride: null,
            preAnalyzed: rec?.fnAnalysis || null,
            bodyText: bodyTxt,
            footnotes: [],
            skipFootnoteAnalysis: !rec?.fnAnalysis,
            footnotesOnly: false,
          };
        }
      }
    }

    const raw = rec ? String(rec.text || '') : '';
    let preAnalyzed = null;
    if (ov && fe?.applyManualOverride) {
      preAnalyzed = fe.applyManualOverride(raw, ov);
    } else if (rec?.footnotes && fe?.analyzeStructuredFootnotes) {
      const arr = Array.isArray(rec.footnotes) ? rec.footnotes : [rec.footnotes];
      preAnalyzed = fe.analyzeStructuredFootnotes(raw, arr);
    } else if (fe?.analyzePageText && raw.trim()) {
      preAnalyzed = fe.analyzePageText(raw);
    }

    if (footnotesOnly) {
      const items = (preAnalyzed && preAnalyzed.hasFootnotes && Array.isArray(preAnalyzed.items))
        ? preAnalyzed.items.filter((it) => it && String(it.rawText || it.text || '').trim())
        : [];
      const fnText = items.map((it) => String(it.rawText || it.text || '').trim()).join('\n');
      return {
        text: fnText,
        footnoteOverride: ov,
        preAnalyzed,
        footnotes: items,
        skipFootnoteAnalysis: true,
        footnotesOnly: true,
        defaultKind: 'footnote',
      };
    }

    return {
      text: raw,
      footnoteOverride: ov,
      preAnalyzed,
      footnotes: [],
      skipFootnoteAnalysis: false,
      footnotesOnly: false,
    };
  }

  async function readPageRawText(ctx, pageNum) {
    const res = await readPageForTts(ctx, pageNum, { footnotesOnly: false });
    return res ? String(res.text || '') : '';
  }

  function getChapterPagesForCurrent(ctx) {
    const curPage = ctx.page;
    const nums = ctx.nums || [curPage];
    const toc = Array.isArray(ctx.toc) ? ctx.toc : [];
    if (!toc.length) return [curPage];
    let start = curPage;
    let end = nums[nums.length - 1];
    const sorted = toc.slice().sort((a, b) => Number(a[2] || 0) - Number(b[2] || 0));
    for (let i = 0; i < sorted.length; i++) {
      const tp = Number(sorted[i][2] || 0);
      if (tp <= curPage) start = tp;
      else if (tp > curPage) { end = tp - 1; break; }
    }
    const out = nums.filter((n) => n >= start && n <= end);
    return out.length ? out : [curPage];
  }

  async function buildAndStartSession(opts) {
    const o = opts || {};
    settings = await Store().getSettings();
    if (settings.enabled === false) {
      safeToast('القارئ الصوتي معطّل حالياً — فعّله من إعدادات الصوت');
      return;
    }

    const ctx = getActiveBookContext();
    if (!ctx) return safeToast('افتح كتاباً في القارئ أولاً لتشغيل القراءة الصوتية');

    const scope = o.scope || settings.scope || 'page';
    const title = (typeof bookTitle === 'function' ? bookTitle(ctx.m) : (ctx.m?.title || ctx.key)) || 'كتاب';

    // Read ONLY footnotes on demand WITHOUT mutating persistent user settings or re-running footnote analysis!
    if (o.footnotesOnly) {
      const fnPage = await readPageForTts(ctx, ctx.page, { footnotesOnly: true });
      const hasFn = Boolean((fnPage.footnotes && fnPage.footnotes.length) || (fnPage.text && fnPage.text.trim()));
      if (!hasFn) {
        return safeToast('لا توجد هوامش مكتشفة في هذه الصفحة');
      }
      const totalFn = await Player().loadSession({
        bookKey: ctx.key,
        bookTitle: title + ' (الهوامش)',
        pageNum: ctx.page,
        pageNums: [ctx.page],
        scope: 'page',
        rawText: fnPage.text,
        footnotes: fnPage.footnotes,
        footnotesOnly: true,
        skipFootnoteAnalysis: true,
        defaultKind: 'footnote',
        footnoteOverride: fnPage.footnoteOverride,
        overrides: { skipFootnotes: false, skipHeadings: false },
        pageLoader: (p) => readPageForTts(ctx, p, { footnotesOnly: true }),
        pageNavigator: (p) => (typeof goPage === 'function' ? goPage(p) : Promise.resolve()),
      });
      if (!totalFn) return safeToast('لا يوجد نص قابل للنطق في هوامش هذه الصفحة');
      showBar();
      return Player().play(0);
    }

    let pagesText = null;
    if (scope === 'chapter') {
      const chPages = getChapterPagesForCurrent(ctx);
      pagesText = [];
      for (let i = 0; i < chPages.length; i++) {
        const pd = await readPageForTts(ctx, chPages[i], { footnotesOnly: false });
        pagesText.push(Object.assign({ pageNum: chPages[i] }, pd));
      }
    } else if (scope === 'book') {
      const startIdx = Math.max(0, (ctx.nums || []).indexOf(ctx.page));
      const slice = (ctx.nums || [ctx.page]).slice(startIdx, startIdx + 12);
      pagesText = [];
      for (let i = 0; i < slice.length; i++) {
        const pd = await readPageForTts(ctx, slice[i], { footnotesOnly: false });
        pagesText.push(Object.assign({ pageNum: slice[i] }, pd));
      }
    }

    const total = await Player().loadSession({
      bookKey: ctx.key,
      bookTitle: title,
      pageNum: ctx.page,
      pageNums: ctx.nums || [ctx.page],
      scope,
      pagesText,
      startIdx: o.startIdx || 0,
      pageLoader: (p) => readPageForTts(ctx, p, { footnotesOnly: false }),
      pageNavigator: (p) => (typeof goPage === 'function' ? goPage(p) : Promise.resolve()),
    });

    if (!total) return safeToast('لا يوجد نص عربي قابل للقراءة في النطاق المختار');

    showBar();

    // Auto-resume saved position ONLY when user enabled autoResume and didn't request fresh start
    if (!o.fresh && o.startIdx == null && settings.autoResume !== false) {
      const saved = await Store().getPosition(ctx.key);
      if (saved && saved.pageNum === ctx.page && saved.chunkIdx > 0 && saved.chunkIdx < total) {
        return Player().play(saved.chunkIdx);
      }
    }

    return Player().play(o.startIdx || 0);
  }

  /* ---------- Synchronized Sentence Highlight inside #pageBody ---------- */
  function clearHighlight() {
    if (activeHighlightEl) {
      activeHighlightEl.classList.remove('tts-active-chunk');
      activeHighlightEl = null;
    }
    const prevMarks = document.querySelectorAll('#pageBody .tts-active-chunk');
    prevMarks.forEach((el) => el.classList.remove('tts-active-chunk'));
  }

  function highlightActiveChunk(snap) {
    if (!settings || !settings.followHighlight || !snap || !snap.currentChunk) {
      clearHighlight();
      return;
    }
    if (snap.status !== 'playing' && snap.status !== 'synthesizing' && snap.status !== 'paused') {
      clearHighlight();
      return;
    }
    const body = document.getElementById('pageBody');
    if (!body) return;
    const probe = snap.currentChunk.text.replace(/\s+/g, ' ').trim().slice(0, 26);
    if (probe.length < 4) return;

    clearHighlight();
    const candidates = body.querySelectorAll('p, div.pre, .fn-item, h1, h2, h3, h4, li');
    let best = null;
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (el.children.length > 6 && el.classList.contains('pre')) continue;
      const txt = (el.textContent || '').replace(/\s+/g, ' ');
      if (txt.includes(probe)) {
        best = el;
        break;
      }
    }
    if (best) {
      best.classList.add('tts-active-chunk');
      activeHighlightEl = best;
      try { best.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_e) {}
    }
  }

  /* ---------- Reader Toolbar Button & Floating Audio Bar ---------- */
  function syncEnabledChrome() {
    const enabled = !settings || settings.enabled !== false;
    const btn = document.getElementById('rTtsBtn');
    if (btn) {
      btn.hidden = !enabled;
      btn.setAttribute('aria-hidden', String(!enabled));
    }
    if (!enabled && barVisible) hideBar();
  }

  function ensureReaderBar() {
    const pager = document.querySelector('#v-reader .pager');
    const existingBtn = document.getElementById('rTtsBtn');
    if (pager && (!existingBtn || !pager.contains(existingBtn))) {
      if (existingBtn) existingBtn.remove();
      const btn = mk('button', {
        type: 'button',
        id: 'rTtsBtn',
        className: 'ib tts-rbar-btn',
        title: 'استماع — القارئ الصوتي العربي المحلي (tiny-voca-arabic v2.1)',
        'aria-label': 'تشغيل القارئ الصوتي',
        'aria-pressed': String(barVisible),
        onclick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (settings && settings.enabled === false) {
            openSettingsSection();
            return;
          }
          if (!barVisible) {
            showBar();
            const st = Player().getSnapshot();
            if (st.status === 'idle') buildAndStartSession({});
          } else {
            hideBar();
          }
        },
      });
      const speakerSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
      btn.style.setProperty('--i', `url("data:image/svg+xml,${encodeURIComponent(speakerSvg)}")`);
      const anchor = document.getElementById('openRSBtn') || pager.lastElementChild;
      if (anchor && anchor.parentNode === pager) pager.insertBefore(btn, anchor);
      else pager.appendChild(btn);
    }

    if (document.getElementById('ttsBar')) {
      syncEnabledChrome();
      return;
    }

    const bar = document.createElement('div');
    bar.id = 'ttsBar';
    bar.className = 'tts-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'شريط القارئ الصوتي المحلي');
    bar.innerHTML = `
      <div class="tts-bar-main">
        <div class="tts-bar-controls">
          <button type="button" id="ttsPrevBtn" title="الجملة السابقة" aria-label="الجملة السابقة">‹</button>
          <button type="button" id="ttsPlayBtn" class="pri" title="تشغيل أو إيقاف مؤقت" aria-label="تشغيل أو إيقاف مؤقت">تشغيل</button>
          <button type="button" id="ttsNextBtn" title="الجملة التالية" aria-label="الجملة التالية">›</button>
          <button type="button" id="ttsStopBtn" title="إيقاف" aria-label="إيقاف">■</button>
        </div>
        <div class="tts-bar-info">
          <div id="ttsStatusTxt" class="tts-status-txt">جاهز للاستماع المحلي (tiny-voca-arabic v2.1)</div>
          <div id="ttsSubTxt" class="tts-sub-txt mute small">يعمل محلياً دون إنترنت بعد التهيئة</div>
        </div>
        <div class="tts-bar-opts">
          <select id="ttsVoiceSel" aria-label="الصوت العربي" title="اختيار الصوت"></select>
          <select id="ttsSpeedSel" aria-label="سرعة القراءة" title="سرعة القراءة">
            ${SPEED_OPTIONS.map((v) => `<option value="${v}">\u2066${v}×\u2069</option>`).join('')}
          </select>
          <select id="ttsScopeSel" aria-label="نطاق القراءة" title="نطاق القراءة">
            <option value="page">الصفحة الحالية</option>
            <option value="chapter">الفصل الحالي</option>
            <option value="book">الكتاب من موضعي</option>
          </select>
          <button type="button" id="ttsListenModeBtn" title="وضع الاستماع المستقل" aria-label="وضع الاستماع المستقل">استماع مركز</button>
          <button type="button" id="ttsOpenRsBtn" title="إعدادات الصوت داخل إعدادات الصفحة" aria-label="إعدادات الصوت">إعدادات</button>
          <button type="button" id="ttsMoreBtn" title="خيارات الصوت والقاموس" aria-expanded="false">خيارات</button>
          <button type="button" id="ttsCloseBtn" title="إخفاء الشريط" aria-label="إخفاء شريط الصوت">×</button>
        </div>
      </div>
      <div id="ttsBarDrawer" class="tts-bar-drawer" hidden>
        <label class="tts-opt-row">مستوى الصوت <input id="ttsVolRange" type="range" min="0" max="1.5" step="0.05" value="1"></label>
        <label class="tts-chk"><input type="checkbox" id="ttsSkipHeadings"> تجاوز العناوين</label>
        <label class="tts-chk"><input type="checkbox" id="ttsSkipFootnotes" checked> تجاوز الهوامش تلقائياً</label>
        <label class="tts-chk"><input type="checkbox" id="ttsFollowHl" checked> تظليل المقطع المقروء</label>
        <label class="tts-chk"><input type="checkbox" id="ttsUseCatt" checked> التشكيل التلقائي (CATT)</label>
        <button type="button" id="ttsReadFnBtn">قراءة هوامش الصفحة</button>
        <button type="button" id="ttsExcludeSelBtn">استثناء التحديد</button>
        <button type="button" id="ttsLexBtn">قاموس النطق المحلي</button>
        <button type="button" id="ttsShowDiaBtn">معاينة التشكيل الفعلي</button>
      </div>
    `;
    document.body.appendChild(bar);

    const voiceSel = document.getElementById('ttsVoiceSel');
    voiceSel.innerHTML = Engine().getVoices().map((v) => `<option value="${v.id}">${esc(v.label)}</option>`).join('');

    document.getElementById('ttsPlayBtn').onclick = () => {
      const snap = Player().getSnapshot();
      if (snap.status === 'playing' || snap.status === 'synthesizing' || snap.status === 'loading') {
        Player().pause();
      } else if (snap.status === 'paused') {
        Player().resume();
      } else {
        buildAndStartSession({});
      }
    };
    document.getElementById('ttsStopBtn').onclick = () => Player().stop();
    document.getElementById('ttsPrevBtn').onclick = () => Player().prev();
    document.getElementById('ttsNextBtn').onclick = () => Player().next();
    document.getElementById('ttsCloseBtn').onclick = () => hideBar();
    document.getElementById('ttsListenModeBtn').onclick = () => toggleListenMode(true);
    document.getElementById('ttsOpenRsBtn').onclick = () => {
      if (typeof window.openRS === 'function') window.openRS(1, 'الصوت');
      else openSettingsSection();
    };
    document.getElementById('ttsReadFnBtn').onclick = () => buildAndStartSession({ footnotesOnly: true });
    document.getElementById('ttsLexBtn').onclick = () => openLexiconModal();
    document.getElementById('ttsShowDiaBtn').onclick = () => {
      const snap = Player().getSnapshot();
      const info = snap.lastDiacritized
        ? ('النطق المرسل:\n' + snap.lastDiacritized + '\n\nالحالة: ' + reliabilityArabic(snap.lastReliability))
        : 'شغّل مقطعاً صوتياً أولاً لمعاينة التشكيل الفعلي المُرسل إلى النموذج.';
      if (typeof showSimpleDialog === 'function') showSimpleDialog('معاينة التشكيل', info);
      else safeToast(info.slice(0, 140));
    };
    document.getElementById('ttsExcludeSelBtn').onclick = async () => {
      const ctx = getActiveBookContext();
      const sel = String(window.getSelection ? window.getSelection().toString() : '').trim();
      if (!ctx || !sel) return safeToast('حدّد نصاً داخل الصفحة أولاً لاستثنائه من القراءة الصوتية');
      await Store().addExclusion(ctx.key, sel, 'استثناء يدوي');
      await Player().refreshConfigFromStore();
      safeToast('تم استثناء المقطع المحدد من القراءة الصوتية (النص الأصلي محفوظ)');
    };

    const moreBtn = document.getElementById('ttsMoreBtn');
    const drawer = document.getElementById('ttsBarDrawer');
    moreBtn.onclick = () => {
      const open = drawer.hidden;
      drawer.hidden = !open;
      moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };

    voiceSel.onchange = async () => {
      await updateSetting({ voiceId: Number(voiceSel.value) });
      safeToast('تم اختيار الصوت: ' + getVoiceLabel(voiceSel.value));
    };
    document.getElementById('ttsSpeedSel').onchange = async (e) => {
      await updateSetting({ speed: Number(e.target.value) });
    };
    document.getElementById('ttsScopeSel').onchange = async (e) => {
      await updateSetting({ scope: e.target.value });
      if (Player().getSnapshot().status === 'playing') buildAndStartSession({ fresh: true });
    };
    document.getElementById('ttsVolRange').oninput = async (e) => {
      const v = Number(e.target.value);
      Player().setVolume(v);
      await updateSetting({ volume: v });
    };
    const bindChk = (id, key) => {
      document.getElementById(id).onchange = async (e) => {
        const patch = {};
        patch[key] = !!e.target.checked;
        await updateSetting(patch);
      };
    };
    bindChk('ttsSkipHeadings', 'skipHeadings');
    bindChk('ttsSkipFootnotes', 'skipFootnotes');
    bindChk('ttsFollowHl', 'followHighlight');
    bindChk('ttsUseCatt', 'useCatt');

    syncBarFromSettings();
    syncEnabledChrome();
  }

  function syncBarFromSettings() {
    if (!settings || !document.getElementById('ttsBar')) return;
    document.getElementById('ttsVoiceSel').value = String(settings.voiceId);
    const speedSel = document.getElementById('ttsSpeedSel');
    const targetSpeed = String(settings.speed);
    if ([...speedSel.options].some((o) => Number(o.value) === Number(settings.speed))) {
      speedSel.value = [...speedSel.options].find((o) => Number(o.value) === Number(settings.speed)).value;
    } else {
      const opt = document.createElement('option');
      opt.value = targetSpeed;
      opt.textContent = targetSpeed + '×';
      speedSel.appendChild(opt);
      speedSel.value = targetSpeed;
    }
    document.getElementById('ttsScopeSel').value = String(settings.scope || 'page');
    document.getElementById('ttsVolRange').value = String(settings.volume ?? 1);
    document.getElementById('ttsSkipHeadings').checked = !!settings.skipHeadings;
    document.getElementById('ttsSkipFootnotes').checked = !!settings.skipFootnotes;
    document.getElementById('ttsFollowHl').checked = !!settings.followHighlight;
    document.getElementById('ttsUseCatt').checked = !!settings.useCatt;
  }

  function showBar() {
    if (settings && settings.enabled === false) return;
    ensureReaderBar();
    barVisible = true;
    const bar = document.getElementById('ttsBar');
    if (bar) bar.classList.add('on');
    const btn = document.getElementById('rTtsBtn');
    if (btn) {
      btn.classList.add('is-open');
      btn.setAttribute('aria-pressed', 'true');
    }
    syncBarFromSettings();
  }

  function hideBar() {
    barVisible = false;
    const bar = document.getElementById('ttsBar');
    if (bar) bar.classList.remove('on');
    const btn = document.getElementById('rTtsBtn');
    if (btn) {
      btn.classList.remove('is-open');
      btn.setAttribute('aria-pressed', 'false');
    }
    clearHighlight();
  }

  /* ---------- Standalone Listen Mode Overlay ---------- */
  function ensureListenOverlay() {
    if (document.getElementById('ttsListenOv')) return;
    const ov = document.createElement('div');
    ov.id = 'ttsListenOv';
    ov.className = 'tts-listen-ov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', 'وضع الاستماع المستقل');
    ov.innerHTML = `
      <div class="tts-listen-card">
        <div class="tts-listen-head">
          <div id="ttsListenBook" class="tts-listen-book">وضع الاستماع</div>
          <button type="button" id="ttsListenClose" aria-label="إغلاق وضع الاستماع">×</button>
        </div>
        <div id="ttsListenText" class="tts-listen-text">اضغط تشغيل لبدء الاستماع المحلي.</div>
        <div id="ttsListenMeta" class="tts-listen-meta mute small"></div>
        <div class="tts-listen-controls">
          <button type="button" id="ttsLPrev">‹ السابق</button>
          <button type="button" id="ttsLPlay" class="pri">تشغيل</button>
          <button type="button" id="ttsLNext">التالي ›</button>
        </div>
      </div>
    `;
    document.body.appendChild(ov);
    document.getElementById('ttsListenClose').onclick = () => toggleListenMode(false);
    document.getElementById('ttsLPrev').onclick = () => Player().prev();
    document.getElementById('ttsLNext').onclick = () => Player().next();
    document.getElementById('ttsLPlay').onclick = () => {
      const snap = Player().getSnapshot();
      if (snap.status === 'playing' || snap.status === 'synthesizing' || snap.status === 'loading') Player().pause();
      else if (snap.status === 'paused') Player().resume();
      else buildAndStartSession({});
    };
  }

  async function toggleListenMode(open) {
    ensureListenOverlay();
    listenModeOpen = !!open;
    const ov = document.getElementById('ttsListenOv');
    if (ov) ov.classList.toggle('on', listenModeOpen);
    if (listenModeOpen) {
      const snap = Player().getSnapshot();
      const ctx = getActiveBookContext();
      if (ctx && (!snap.totalChunks || snap.bookKey !== ctx.key)) {
        const title = (typeof bookTitle === 'function' ? bookTitle(ctx.m) : (ctx.m?.title || ctx.key)) || 'كتاب';
        await Player().loadSession({
          bookKey: ctx.key,
          bookTitle: title,
          pageNum: ctx.page,
          pageNums: ctx.nums || [ctx.page],
          scope: settings?.scope || 'page',
          rawText: await readPageRawText(ctx, ctx.page),
          pageLoader: (p) => readPageRawText(ctx, p),
          pageNavigator: (p) => (typeof goPage === 'function' ? goPage(p) : Promise.resolve()),
        });
      }
    }
    updateListenOverlay(Player().getSnapshot());
  }

  function updateListenOverlay(snap) {
    if (!listenModeOpen || !document.getElementById('ttsListenOv')) return;
    document.getElementById('ttsListenBook').textContent = (snap.bookTitle || 'مكتبتنا') + ' · صفحة ' + snap.pageNum;
    document.getElementById('ttsListenText').textContent = snap.currentChunk ? snap.currentChunk.text : 'لا يوجد مقطع محدد.';
    document.getElementById('ttsListenMeta').textContent = snap.totalChunks
      ? ('مقطع ' + (snap.currentIndex + 1) + ' من ' + snap.totalChunks + ' · ' + reliabilityArabic(snap.lastReliability))
      : '';
    document.getElementById('ttsLPlay').textContent =
      (snap.status === 'playing' || snap.status === 'synthesizing' || snap.status === 'loading') ? 'إيقاف مؤقت' : 'تشغيل';
  }

  /* ---------- Custom Local Pronunciation Lexicon Modal ---------- */
  async function openLexiconModal() {
    let modal = document.getElementById('ttsLexModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'ttsLexModal';
      modal.className = 'tts-lex-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'قاموس النطق المحلي');
      modal.innerHTML = `
        <div class="tts-lex-card">
          <div class="tts-lex-head">
            <h3>قاموس النطق المحلي (دون تغيير نص الكتاب)</h3>
            <button type="button" id="ttsLexClose" aria-label="إغلاق">×</button>
          </div>
          <p class="mute small">أضف الكلمات والأعلام والمصطلحات التي يخطئ المحرك في نطقها، مع كتابة النطق المشكول الصحيح. لا يمس القاموس ملفات الكتب الأصلية.</p>
          <div class="tts-lex-form">
            <input id="ttsLexTerm" placeholder="الكلمة أو المصطلح (مثال: سيبويه)">
            <input id="ttsLexPron" placeholder="النطق البديل المشكول (مثال: سِيبَوَيْهْ)">
            <button type="button" id="ttsLexAdd" class="pri">إضافة</button>
          </div>
          <div id="ttsLexList" class="tts-lex-list"></div>
        </div>
      `;
      document.body.appendChild(modal);
      document.getElementById('ttsLexClose').onclick = () => modal.classList.remove('on');
      document.getElementById('ttsLexAdd').onclick = async () => {
        const term = document.getElementById('ttsLexTerm').value.trim();
        const pron = document.getElementById('ttsLexPron').value.trim();
        if (!term || !pron) return safeToast('أدخل الكلمة والنطق البديل معاً');
        await Store().saveLexiconEntry({ term, pronunciation: pron });
        document.getElementById('ttsLexTerm').value = '';
        document.getElementById('ttsLexPron').value = '';
        await Player().refreshConfigFromStore();
        await renderLexiconList();
        safeToast('تمت إضافة المصطلح إلى قاموس النطق المحلي');
      };
    }
    await renderLexiconList();
    modal.classList.add('on');
  }

  async function renderLexiconList() {
    const listEl = document.getElementById('ttsLexList');
    if (!listEl) return;
    const rows = await Store().getLexicon();
    if (!rows.length) {
      listEl.innerHTML = '<div class="mute small">لا توجد إدخالات مخصصة بعد.</div>';
      return;
    }
    listEl.innerHTML = rows.map((r) => `
      <div class="tts-lex-row" data-lex-id="${esc(r.id)}">
        <span><b>${esc(r.term)}</b> ← ${esc(r.pronunciation)}</span>
        <button type="button" class="danger tts-lex-del" data-del-id="${esc(r.id)}">حذف</button>
      </div>
    `).join('');
    listEl.querySelectorAll('.tts-lex-del').forEach((btn) => {
      btn.onclick = async () => {
        await Store().deleteLexiconEntry(btn.getAttribute('data-del-id'));
        await Player().refreshConfigFromStore();
        await renderLexiconList();
      };
    });
  }

  /* ---------- Shared Single-Source-of-Truth Preference Builders ---------- */
  function buildControlBuilders(syncList) {
    const row = (label, ctrl) => mk('div', { className: 'ct tts-ct' }, mk('span', { className: 'tts-ct-lbl', textContent: label }), ctrl);

    const toggle = (label, key, opts) => {
      const invert = !!(opts && opts.invert);
      const getVal = () => {
        const cur = settings ? !!settings[key] : !!Store().DEFAULT_SETTINGS[key];
        return invert ? !cur : cur;
      };
      const btn = mk('button', {
        type: 'button',
        className: 'sw' + (getVal() ? ' on' : ''),
        role: 'switch',
        'aria-label': label,
        'aria-checked': String(getVal()),
        onclick: async () => {
          const nextUi = !getVal();
          const patch = {};
          patch[key] = invert ? !nextUi : nextUi;
          await updateSetting(patch);
        },
      });
      syncList.push(() => {
        const v = getVal();
        btn.classList.toggle('on', v);
        btn.setAttribute('aria-checked', String(v));
      });
      return row(label, btn);
    };

    const select = (label, key, options, isNum) => {
      const sel = mk('select', { className: 'tts-ctrl-sel', 'aria-label': label });
      options.forEach(([val, text]) => {
        const opt = document.createElement('option');
        opt.value = String(val);
        opt.textContent = text;
        sel.appendChild(opt);
      });
      sel.onchange = async () => {
        const patch = {};
        patch[key] = isNum ? Number(sel.value) : sel.value;
        await updateSetting(patch);
        if (key === 'scope' && Player().getSnapshot().status === 'playing') {
          buildAndStartSession({ fresh: true });
        }
      };
      syncList.push(() => {
        const cur = settings ? settings[key] : Store().DEFAULT_SETTINGS[key];
        sel.value = String(cur);
      });
      return row(label, sel);
    };

    const range = (label, key, min, max, step, fmtVal) => {
      const getVal = () => Number(settings ? settings[key] : Store().DEFAULT_SETTINGS[key]);
      const input = mk('input', {
        type: 'range',
        min,
        max,
        step,
        value: getVal(),
        'aria-label': label,
        oninput: async () => {
          const v = Number(input.value);
          valEl.textContent = fmtVal(v);
          if (key === 'volume') Player().setVolume(v);
          const patch = {};
          patch[key] = v;
          await updateSetting(patch);
        },
      });
      const valEl = mk('span', { className: 'ct-val', textContent: fmtVal(getVal()) });
      syncList.push(() => {
        const v = getVal();
        input.value = String(v);
        valEl.textContent = fmtVal(v);
      });
      return row(label, mk('span', { className: 'ct-rng' }, input, valEl));
    };

    const seg = (label, key, options) => {
      const group = mk('div', { className: 'sg', role: 'group', 'aria-label': label });
      const btns = options.map(([val, text]) => {
        const b = mk('button', {
          type: 'button',
          textContent: text,
          onclick: async () => {
            const patch = {};
            patch[key] = val;
            await updateSetting(patch);
            if (key === 'scope' && Player().getSnapshot().status === 'playing') {
              buildAndStartSession({ fresh: true });
            }
          },
        });
        group.append(b);
        return [val, b];
      });
      syncList.push(() => {
        const cur = settings ? settings[key] : Store().DEFAULT_SETTINGS[key];
        btns.forEach(([val, b]) => {
          const active = cur === val;
          b.classList.toggle('on', active);
          b.setAttribute('aria-pressed', String(active));
        });
      });
      return row(label, group);
    };

    return { toggle, select, range, seg };
  }

  function buildSharedPreferencesGroup(syncList, opts) {
    const isReader = opts && opts.context === 'reader';
    const ui = buildControlBuilders(syncList);
    const voiceOpts = Engine().getVoices().map((v) => [v.id, v.label]);

    const mainSection = mk('div', { className: 'tts-pref-group' },
      ui.toggle('تفعيل القارئ الصوتي المحلي', 'enabled'),
      ui.select('الصوت', 'voiceId', voiceOpts, true),
      ui.range('سرعة القراءة', 'speed', 0.75, 1.8, 0.05, (v) => v.toFixed(2).replace(/\.?0+$/, '') + '×'),
      ui.range('مستوى الصوت', 'volume', 0, 1.5, 0.05, (v) => Math.round(v * 100) + '%'),
      ui.seg('نطاق القراءة', 'scope', SCOPE_OPTIONS)
    );

    const textSection = mk('div', { className: 'tts-pref-group' },
      mk('div', { className: 'tts-pref-title', textContent: 'الهوامش والمعالجة النصية' }),
      ui.toggle('تضمين الهوامش تلقائياً', 'skipFootnotes', { invert: true }),
      ui.toggle('تجاوز العناوين', 'skipHeadings'),
      ui.toggle('التشكيل التلقائي (CATT)', 'useCatt'),
      ui.toggle('توسيع الاختصارات التراثية', 'expandAbbreviations'),
      ui.toggle('نطق الأرقام بالحروف', 'expandNumbers'),
      ui.toggle('تجاوز أرقام الإحالات أثناء النطق', 'stripFootnoteMarkers')
    );

    const cattNote = mk('p', { className: 'tts-catt-note mute small', textContent: cattAvailabilityText() });
    syncList.push(() => {
      cattNote.textContent = cattAvailabilityText();
      const avail = Catt()?.isAvailable?.();
      cattNote.classList.toggle('is-warn', avail === false);
    });
    textSection.append(cattNote);

    const flowSection = mk('div', { className: 'tts-pref-group' },
      mk('div', { className: 'tts-pref-title', textContent: 'القراءة والاستئناف' }),
      ui.toggle('الانتقال التلقائي للصفحة التالية', 'autoAdvancePage'),
      ui.toggle('الاستئناف من آخر موضع محفوظ', 'autoResume'),
      ui.toggle('تظليل المقطع المقروء', 'followHighlight')
    );

    const disabledHint = mk('p', {
      className: 'tts-disabled-hint small',
      textContent: isReader
        ? 'القارئ الصوتي معطّل حالياً؛ فعّله لإظهار زر «استماع» في شريط القارئ.'
        : 'القارئ الصوتي معطّل حالياً ولن يظهر زر «استماع» داخل القارئ حتى تفعيله.',
      hidden: !settings || settings.enabled !== false,
    });
    syncList.push(() => {
      const dis = !!settings && settings.enabled === false;
      disabledHint.hidden = !dis;
      textSection.classList.toggle('is-muted', dis);
      flowSection.classList.toggle('is-muted', dis);
    });

    return [disabledHint, mainSection, textSection, flowSection];
  }

  /* ---------- Reader Page Settings Tab ('الصوت' inside #rs next to 'النص') ---------- */
  function mountReaderSettings(hostEl) {
    const target = hostEl || document.getElementById('rsTtsHost') || window.getReaderTtsHost?.();
    if (!target || target.dataset.ttsMounted === '1') return;
    target.dataset.ttsMounted = '1';
    target.replaceChildren();
    probeCattOnce();

    const localSync = [];
    const prefBlocks = buildSharedPreferencesGroup(localSync, { context: 'reader' });

    const statusLine = mk('div', { className: 'tts-rs-status small mute' });
    localSync.push(() => {
      const st = Engine()?.getStatus?.();
      statusLine.textContent = st && st.loaded
        ? `المحرك جاهز محلياً (${st.sampleRate} Hz · ${st.voices.length} أصوات)`
        : 'النموذج الصوتي يُحمّل محلياً عند بدء الاستماع فقط.';
    });

    const actionsRow = mk('div', { className: 'tts-rs-actions' },
      mk('button', {
        type: 'button',
        className: 'small pri',
        textContent: 'استماع للصفحة الآن',
        onclick: () => {
          if (settings && settings.enabled === false) {
            safeToast('فعّل القارئ الصوتي أولاً من الأعلى');
            return;
          }
          if (typeof window.openRS === 'function') window.openRS(0);
          buildAndStartSession({});
        },
      }),
      mk('button', {
        type: 'button',
        className: 'small',
        textContent: 'قراءة هوامش الصفحة',
        onclick: () => {
          if (typeof window.openRS === 'function') window.openRS(0);
          buildAndStartSession({ footnotesOnly: true });
        },
      }),
      mk('button', {
        type: 'button',
        className: 'small',
        textContent: 'قاموس النطق المحلي',
        onclick: () => openLexiconModal(),
      }),
      mk('button', {
        type: 'button',
        className: 'small',
        textContent: 'إعدادات المحرك والملفات',
        onclick: () => {
          if (typeof window.openRS === 'function') window.openRS(0);
          openSettingsSection();
        },
      })
    );

    target.append(...prefBlocks, actionsRow, statusLine);

    const runSync = () => localSync.forEach((fn) => fn());
    syncCallbacks.add(runSync);
    runSync();
  }

  /* ---------- General Settings Panel (inside #albAccordion 'tts' section) ---------- */
  function mountSettingsDashboard(containerEl) {
    const parent = containerEl || window.ALB_TTS_SETTINGS?.getBody?.();
    if (!parent) return;

    let host = document.getElementById('mpTtsHost');
    if (host && host.parentElement === parent && host.dataset.ttsMounted === '1') {
      syncAllUI();
      return;
    }

    if (!host) {
      host = mk('div', { id: 'mpTtsHost', className: 'tts-settings-panel' });
    }
    host.dataset.ttsMounted = '1';
    host.replaceChildren();
    parent.replaceChildren(host);
    window.ALB_TTS_SETTINGS?.markRendered?.();
    probeCattOnce();

    const localSync = [];
    const intro = mk('p', { className: 'mute small tts-dash-intro' });
    intro.innerHTML = 'يعمل بالكامل محلياً عبر <code>onnxruntime-web</code> (WASM) دون إنترنت أو إرسال نصوص الكتب لأي خادم. النموذج الأساسي: <code>tiny-voca-arabic v2.1</code> (Apache-2.0، 20.4 م.ب). تُحفظ الإعدادات والقاموس في <code>maktabatuna-tts-v1</code> بشكل مستقل دون المساس بقاعدة المكتبة.';

    const prefBlocks = buildSharedPreferencesGroup(localSync, { context: 'settings' });

    const sampleInput = mk('input', {
      id: 'ttsDashSample',
      className: 'grow',
      value: 'بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ. الْعِلْمُ نُورٌ وَالْجَهْلُ ظَلَامٌ.',
      'aria-label': 'نص اختبار الصوت',
    });

    const statusEl = mk('div', {
      id: 'ttsDashStatus',
      className: 'tts-dash-status small',
      textContent: lastDashboardStatusMsg,
    });
    const setDashStatus = (msg) => {
      lastDashboardStatusMsg = msg;
      statusEl.textContent = msg;
    };

    const toolsBox = mk('div', { className: 'tts-dash-tools' },
      mk('div', { className: 'tts-pref-title', textContent: 'المحرك والاختبار والملفات المحلية' }),
      mk('div', { className: 'tts-dash-btns' },
        mk('button', {
          type: 'button',
          id: 'ttsDashLoadBtn',
          className: 'pri',
          textContent: 'تحميل وتهيئة المحرك الآن',
          onclick: async () => {
            try {
              await Engine().ensureLoaded((p) => setDashStatus(p.message));
              const st = Engine().getStatus();
              setDashStatus(`جاهز — زمن تحميل النموذج: ${st.loadMs} م.ث | معدل العينة: ${st.sampleRate} Hz | عدد الأصوات: ${st.voices.length}`);
              syncAllUI();
            } catch (e) {
              setDashStatus('تعذر تحميل المحرك: ' + (e.message || e));
            }
          },
        }),
        mk('button', {
          type: 'button',
          id: 'ttsDashVerifyBtn',
          textContent: 'فحص سلامة الملفات (SHA-256)',
          onclick: async () => {
            setDashStatus('جارٍ فحص بصمات SHA-256 للملفات المحلية…');
            try {
              const res = await Engine().verifyIntegrity((p) => {
                setDashStatus(`فحص ${p.current}/${p.total}: ${p.file}`);
              });
              if (res.ok) {
                setDashStatus(`تم التحقق بنجاح: ${res.verified}/${res.total} ملفات سليمة (${(res.totalBytes / 1048576).toFixed(2)} م.ب)`);
              } else if (res.coreOk && res.missingOptional?.length) {
                setDashStatus(`ملفات المحرك الأساسي سليمة (${res.verified}/${res.total}). ملفات CATT الاختيارية غير موجودة: ${res.missingOptional.join('، ')}`);
              } else {
                setDashStatus(`تعذر التحقق لبعض الملفات: ${res.verified}/${res.total}`);
              }
              await Catt()?.checkAvailability?.(Engine()?.BASE_URL);
              syncAllUI();
            } catch (e) {
              setDashStatus('تعذر التحقق: ' + (e.message || e));
            }
          },
        }),
        mk('button', {
          type: 'button',
          id: 'ttsDashTestBtn',
          textContent: 'تجربة الصوت المختار',
          onclick: async () => {
            const txt = sampleInput.value.trim();
            if (!txt) return;
            const cur = await Store().getSettings();
            setDashStatus('جارٍ توليد الصوت محلياً…');
            try {
              const lexicon = await Store().getLexicon();
              const out = await Engine().synthesize(txt, {
                voiceId: cur.voiceId,
                speed: cur.speed,
                pitchShift: cur.pitchShift,
                pitchRange: cur.pitchRange,
                useCatt: cur.useCatt,
                expandAbbreviations: cur.expandAbbreviations,
                expandNumbers: cur.expandNumbers,
                stripFootnoteMarkers: cur.stripFootnoteMarkers,
                lexicon,
                onProgress: (p) => setDashStatus(p.message),
              });
              if (out.empty) { setDashStatus('النص لا يحتوي مقاطع قابلة للنطق.'); return; }
              const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
              const ctx = new AC();
              const buf = ctx.createBuffer(1, out.audio.length, out.sampleRate);
              buf.getChannelData(0).set(out.audio);
              const src = ctx.createBufferSource();
              src.buffer = buf;
              const g = ctx.createGain();
              g.gain.value = cur.volume ?? 1;
              src.connect(g);
              g.connect(ctx.destination);
              src.onended = () => ctx.close().catch(() => {});
              src.start(0);
              const diaLabel = out.usedCatt
                ? ('CATT ' + out.diacritizeMs + ' م.ث')
                : (out.cattUnavailable ? 'نطق مباشر (CATT غير متوفر محلياً)' : 'محفوظ من الأصل');
              setDashStatus(`نجح التوليد: المدة ${out.durationSec.toFixed(2)}ث | التوليد ${out.synthMs} م.ث (RTF=${out.rtf}) | التشكيل: ${diaLabel}`);
              syncAllUI();
            } catch (e) {
              setDashStatus('فشل التوليد: ' + (e.message || e));
            }
          },
        }),
        mk('button', {
          type: 'button',
          id: 'ttsDashLexBtn',
          textContent: 'قاموس النطق المحلي',
          onclick: () => openLexiconModal(),
        }),
        mk('button', {
          type: 'button',
          id: 'ttsDashFreeBtn',
          className: 'danger',
          textContent: 'تحرير الذاكرة',
          onclick: async () => {
            await Player().releaseAll();
            setDashStatus('تم تحرير الذاكرة وإغلاق جلسات ONNX وملفات الصوت المؤقتة.');
            syncAllUI();
          },
        }),
        mk('button', {
          type: 'button',
          id: 'ttsDashResetBtn',
          textContent: 'استعادة إعدادات الصوت',
          onclick: async () => {
            await Store().resetSettings();
            setDashStatus('تمت استعادة إعدادات الصوت الافتراضية دون المساس بالقاموس أو مواضع القراءة.');
            safeToast('تمت استعادة إعدادات الصوت الافتراضية');
          },
        }),
        (() => {
          const dl = mk('a', {
            id: 'ttsDashDlZip',
            href: './maktabatuna-complete.zip',
            download: 'maktabatuna-complete.zip',
            className: 'tts-dl-btn',
            textContent: 'تحميل النسخة الكاملة (ZIP)',
          });
          dl.hidden = true;
          fetch('./maktabatuna-complete.zip', { method: 'HEAD', cache: 'no-cache' })
            .then((res) => {
              const ct = String(res.headers.get('content-type') || '').toLowerCase();
              const cl = Number(res.headers.get('content-length') || 0);
              if (res.ok && ct.includes('zip') && cl > 1024 * 1024) {
                const mb = (cl / (1024 * 1024)).toFixed(1);
                dl.textContent = `تحميل النسخة الكاملة (ZIP · ${mb} MB)`;
                dl.hidden = false;
              }
            })
            .catch(() => {});
          return dl;
        })()
      ),
      mk('div', { className: 'tts-sample-row' },
        mk('label', { className: 'small mute', htmlFor: 'ttsDashSample', textContent: 'نص التجربة:' }),
        sampleInput
      ),
      statusEl
    );

    const bgNote = mk('p', { className: 'mute small tts-bg-note' });
    bgNote.innerHTML = '<strong>ملاحظة التشغيل في الخلفية:</strong> المتصفح/WebView يدعم أزرار <code>Media Session</code> أثناء إبقاء التبويب نشطاً، بينما التشغيل المستمر بعد قفل شاشة الهاتف يتطلب تغليف Android أصلي (Foreground Service).';

    host.append(intro, ...prefBlocks, toolsBox, bgNote);

    const runSync = () => localSync.forEach((fn) => fn());
    syncCallbacks.add(runSync);
    runSync();
  }

  function updateAccordionSubtitle() {
    if (!window.ALB_TTS_SETTINGS?.setSubtitle || !settings) return;
    if (settings.enabled === false) {
      window.ALB_TTS_SETTINGS.setSubtitle('معطّل — فعّل القارئ الصوتي المحلي من هنا');
      return;
    }
    const loaded = !!Engine()?.getStatus?.()?.loaded;
    const speedStr = Number(settings.speed || 1).toFixed(2).replace(/\.?0+$/, '');
    window.ALB_TTS_SETTINGS.setSubtitle(
      `مفعّل · ${getVoiceLabel(settings.voiceId)} · \u2066${speedStr}×\u2069 · ${loaded ? 'جاهز بالذاكرة' : 'يُحمَّل عند الحاجة'}`
    );
  }

  function syncAllUI() {
    syncBarFromSettings();
    syncEnabledChrome();
    updateAccordionSubtitle();
    syncCallbacks.forEach((fn) => {
      try { fn(); } catch (_e) {}
    });
  }

  function openSettingsSection() {
    if (window.ALB_TTS_SETTINGS && typeof window.ALB_TTS_SETTINGS.open === 'function') {
      window.ALB_TTS_SETTINGS.open();
      return;
    }
    if (typeof showTab === 'function') showTab('index');
    document.getElementById('mpTtsHost')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function updateBarFromSnapshot(snap) {
    const playBtn = document.getElementById('ttsPlayBtn');
    const statusTxt = document.getElementById('ttsStatusTxt');
    const subTxt = document.getElementById('ttsSubTxt');
    if (playBtn) {
      playBtn.textContent = (snap.status === 'playing' || snap.status === 'synthesizing' || snap.status === 'loading')
        ? 'إيقاف مؤقت'
        : (snap.status === 'paused' ? 'استئناف' : 'تشغيل');
    }
    if (statusTxt) {
      const labelMap = {
        idle: 'جاهز للاستماع المحلي',
        loading: 'جارٍ تحميل نموذج tiny-voca-arabic v2.1…',
        synthesizing: 'جارٍ توليد المقطع الصوتي محلياً…',
        playing: 'جارٍ التشغيل — مقطع ' + (snap.currentIndex + 1) + ' من ' + snap.totalChunks,
        paused: 'متوقف مؤقتاً — مقطع ' + (snap.currentIndex + 1) + ' من ' + snap.totalChunks,
        error: 'خطأ: ' + snap.lastError,
      };
      statusTxt.textContent = labelMap[snap.status] || snap.status;
    }
    if (subTxt) {
      const parts = [];
      if (snap.pageNum) parts.push('ص ' + snap.pageNum);
      if (snap.currentChunk?.kind === 'heading') parts.push('عنوان');
      if (snap.currentChunk?.kind === 'footnote') parts.push('هامش');
      if (snap.lastReliability) parts.push(reliabilityArabic(snap.lastReliability));
      if (snap.lastMetrics?.rtf != null && snap.status === 'playing') parts.push('RTF ' + snap.lastMetrics.rtf);
      subTxt.textContent = parts.join(' · ') || 'يعمل محلياً دون إنترنت';
    }
    highlightActiveChunk(snap);
    updateListenOverlay(snap);
    updateAccordionSubtitle();
  }

  function getSelectedReaderText(explicitText) {
    if (typeof explicitText === 'string' && explicitText.trim()) return explicitText.trim();
    try {
      if (typeof activeSelection === 'function') {
        const si = activeSelection();
        if (si && typeof si.text === 'string' && si.text.trim()) return si.text.trim();
      }
    } catch (_e) {}
    try {
      const sel = window.getSelection?.();
      const txt = sel ? sel.toString().trim() : '';
      if (txt) return txt;
    } catch (_e) {}
    return '';
  }

  function normForProbe(s) {
    return String(s || '')
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function speakSelection(explicitText) {
    settings = await Store().getSettings();
    if (settings.enabled === false) {
      safeToast('القارئ الصوتي معطّل حالياً — فعّله من إعدادات الصوت');
      return false;
    }
    const text = getSelectedReaderText(explicitText);
    if (!text) {
      safeToast('حدّد نصاً أولاً للاستماع إليه');
      return false;
    }
    const ctx = getActiveBookContext();
    const title = ctx
      ? ((typeof bookTitle === 'function' ? bookTitle(ctx.m) : (ctx.m?.title || ctx.key)) || 'كتاب') + ' (مقطع محدد)'
      : 'مقطع محدد';
    const total = await Player().loadSession({
      bookKey: ctx ? ctx.key : 'selection',
      bookTitle: title,
      pageNum: ctx ? ctx.page : 1,
      pageNums: ctx ? [ctx.page] : [1],
      scope: 'page',
      rawText: text,
      skipFootnoteAnalysis: true,
      overrides: { skipFootnotes: false, skipHeadings: false },
    });
    if (!total) {
      safeToast('النص المحدد لا يحتوي كلمات قابلة للنطق');
      return false;
    }
    window.MaktabatunaSelection?.hide?.(false);
    showBar();
    await Player().play(0);
    return true;
  }

  async function startFromSelection(explicitText) {
    settings = await Store().getSettings();
    if (settings.enabled === false) {
      safeToast('القارئ الصوتي معطّل حالياً — فعّله من إعدادات الصوت');
      return false;
    }
    const text = getSelectedReaderText(explicitText);
    if (!text) {
      safeToast('حدّد نصاً أولاً لبدء الاستماع من موضعه');
      return false;
    }
    const ctx = getActiveBookContext();
    if (!ctx) return speakSelection(text);

    const scope = settings.scope || 'page';
    const title = (typeof bookTitle === 'function' ? bookTitle(ctx.m) : (ctx.m?.title || ctx.key)) || 'كتاب';
    const pageRaw = await readPageRawText(ctx, ctx.page);
    const rawStr = String(pageRaw || '');

    // Locate selection offset in raw page text (exact first, then diacritic-insensitive probe)
    let hitIdx = -1;
    const shortRaw = text.slice(0, Math.min(text.length, 48)).trim();
    if (shortRaw) hitIdx = rawStr.indexOf(shortRaw);
    if (hitIdx < 0) {
      const probe = normForProbe(text).slice(0, 32);
      if (probe.length >= 4) {
        const probeWords = probe.split(' ').slice(0, 4).filter(Boolean);
        if (probeWords.length) {
          const lines = rawStr.split('\n');
          let offset = 0;
          for (let i = 0; i < lines.length; i++) {
            const normLine = normForProbe(lines[i]);
            if (normLine.includes(probeWords.slice(0, Math.min(2, probeWords.length)).join(' '))) {
              hitIdx = offset;
              break;
            }
            offset += lines[i].length + 1;
          }
        }
      }
    }

    const slicedText = hitIdx >= 0 ? rawStr.slice(hitIdx) : text;
    let pagesText = null;
    if (scope === 'book' || scope === 'chapter') {
      const baseList = scope === 'chapter'
        ? getChapterPagesForCurrent(ctx)
        : (ctx.nums || [ctx.page]).slice(Math.max(0, (ctx.nums || []).indexOf(ctx.page)), Math.max(0, (ctx.nums || []).indexOf(ctx.page)) + 12);
      pagesText = [{ pageNum: ctx.page, text: slicedText }];
      for (let i = 0; i < baseList.length; i++) {
        if (baseList[i] <= ctx.page) continue;
        const pd = await readPageForTts(ctx, baseList[i], { footnotesOnly: false });
        pagesText.push(Object.assign({ pageNum: baseList[i] }, pd));
      }
    }

    const total = await Player().loadSession({
      bookKey: ctx.key,
      bookTitle: title,
      pageNum: ctx.page,
      pageNums: ctx.nums || [ctx.page],
      scope: pagesText ? scope : 'page',
      rawText: pagesText ? undefined : slicedText,
      pagesText,
      startIdx: 0,
      overrides: { skipFootnotes: false },
      pageLoader: (p) => readPageForTts(ctx, p, { footnotesOnly: false }),
      pageNavigator: (p) => (typeof goPage === 'function' ? goPage(p) : Promise.resolve()),
    });
    if (!total) {
      safeToast('تعذر بدء الاستماع من هذا الموضع');
      return false;
    }
    window.MaktabatunaSelection?.hide?.(false);
    showBar();
    await Player().play(0);
    return true;
  }

  function wireSelectionBarButtons() {
    const readBtn = document.getElementById('selTtsRead');
    if (readBtn && !readBtn.dataset.ttsWired) {
      readBtn.dataset.ttsWired = '1';
      readBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        speakSelection();
      });
    }
    const fromBtn = document.getElementById('selTtsFrom');
    if (fromBtn && !fromBtn.dataset.ttsWired) {
      fromBtn.dataset.ttsWired = '1';
      fromBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        startFromSelection();
      });
    }
  }

  async function init() {
    if (initialized) return;
    if (!Store() || !Engine() || !Player()) return;
    initialized = true;

    settings = await Store().getSettings();
    if (!settingsUnsub && typeof Store().subscribeSettings === 'function') {
      settingsUnsub = Store().subscribeSettings((next) => {
        settings = next;
        syncAllUI();
      });
    }

    ensureReaderBar();
    wireSelectionBarButtons();
    mountSettingsDashboard(window.ALB_TTS_SETTINGS?.getBody?.());
    mountReaderSettings(document.getElementById('rsTtsHost') || window.getReaderTtsHost?.());
    syncAllUI();
    Player().subscribe(updateBarFromSnapshot);

    // Hide idle TTS bar when leaving Reader tab so it doesn't overlap Settings/Home
    const readerSec = document.getElementById('v-reader');
    if (readerSec && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => {
        const bar = document.getElementById('ttsBar');
        if (!bar || !barVisible) return;
        const onReader = readerSec.classList.contains('on');
        const snap = Player().getSnapshot();
        const active = snap.status === 'playing' || snap.status === 'synthesizing' || snap.status === 'loading';
        bar.classList.toggle('on', onReader || active);
      }).observe(readerSec, { attributes: true, attributeFilter: ['class'] });
    }

    // Keyboard Escape closes listen overlay / lexicon modal safely
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const lex = document.getElementById('ttsLexModal');
        if (lex && lex.classList.contains('on')) { lex.classList.remove('on'); return; }
        const ov = document.getElementById('ttsListenOv');
        if (ov && ov.classList.contains('on')) { toggleListenMode(false); return; }
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  globalThis.MaktabatunaTTS = {
    openBar: showBar,
    hideBar,
    start: buildAndStartSession,
    speakSelection,
    startFromSelection,
    openLexicon: openLexiconModal,
    openListenMode: () => toggleListenMode(true),
    openSettings: openSettingsSection,
    mountSettingsDashboard,
    mountReaderSettings,
    syncAllUI,
    getSettings: () => (settings ? Object.assign({}, settings) : null),
    getSnapshot: () => Player()?.getSnapshot?.() || null,
    getEngineStatus: () => Engine()?.getStatus?.() || null,
  };
})();
