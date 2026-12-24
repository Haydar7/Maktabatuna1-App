/* =====================================================================
   مكتبتنا — واجهة مركز الأدوات والمعالجة والمعرفة الموحّد (#v-tools)
   - تتكامل بسلاسة مع #v-home وتصميم مكتبتنا الأصلي والوضعين الفاتح والداكن
   - توفر واجهات حقيقية وتفاعلية لجميع الأدوات الموحّدة مع تمرير النتائج بين الأدوات
   - تشمل منتقي كتب مباشر من المكتبة، سجل عمليات، مفضلة، وجرد المصادر السبعة
   ===================================================================== */
(function (root) {
  'use strict';

  const ICONS = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 12l9 5 9-5"/><path d="M3 16l9 5 9-5"/>',
    repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 014-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 01-4 4H3"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z"/>',
    sliders: '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
    shield: '<path d="M12 3l8 4v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z"/>',
    scan: '<path d="M3 7V5a2 2 0 012-2h2M17 3h2a2 2 0 012 2v2M21 17v2a2 2 0 01-2 2h-2M7 21H5a2 2 0 01-2-2v-2"/><line x1="3" y1="12" x2="21" y2="12"/>',
    type: '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>',
    network: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M12 7.5V12M12 12L6.5 17M12 12l5.5 5"/>',
    merge: '<path d="M6 3v6a4 4 0 004 4h8"/><path d="M18 3v18"/><polyline points="15 10 18 13 21 10"/>',
    split: '<path d="M12 3v6M12 9L5 19M12 9l7 10"/><polyline points="5 15 5 19 9 19"/><polyline points="15 19 19 19 19 15"/>',
    organize: '<rect x="3" y="4" width="7" height="7" rx="1"/><rect x="14" y="4" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 17.5h7M17.5 14v7"/>',
    rotate: '<path d="M21 12a9 9 0 11-3-6.7L21 8"/><polyline points="21 3 21 8 16 8"/>',
    'image-plus': '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
    images: '<rect x="3" y="7" width="14" height="14" rx="2"/><path d="M7 7V5a2 2 0 012-2h10a2 2 0 012 2v10a2 2 0 01-2 2h-2"/>',
    'file-pdf': '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M8 15h8M8 11h5"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    'file-text': '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
    archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a2 2 0 002 2h10a2 2 0 002-2V8"/><line x1="10" y1="13" x2="14" y2="13"/>',
    hash: '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
    droplet: '<path d="M12 2.7l5.6 5.6a8 8 0 11-11.3 0L12 2.7z"/>',
    crop: '<path d="M6 2v14a2 2 0 002 2h14"/><path d="M18 22V8a2 2 0 00-2-2H2"/>',
    'pen-tool': '<path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/>',
    'file-plus': '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/>',
    layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="12" y1="10" x2="12" y2="21"/>',
    minimize: '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>',
    contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 010 18z" fill="currentColor" opacity="0.3"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 00-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 005.4-5.4l-2.5 2.5-2.5-2.5 2-3z"/>',
    'book-open': '<path d="M2 4h7a3 3 0 013 3v13a2 2 0 00-2-2H2z"/><path d="M22 4h-7a3 3 0 00-3 3v13a2 2 0 012-2h8z"/>',
    maximize: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
    'eye-off': '<path d="M17.9 17.9A10 10 0 0112 20c-7 0-11-8-11-8a18 18 0 015.1-5.9M9.9 4.2A9 9 0 0112 4c7 0 11 8 11 8a18 18 0 01-2.2 3.2"/><line x1="1" y1="1" x2="23" y2="23"/>',
    info: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
    'git-compare': '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 012 2v7M11 18H8a2 2 0 01-2-2V9"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
    'split-text': '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="10" x2="15" y2="10"/><line x1="4" y1="15" x2="20" y2="15" stroke-dasharray="2 2"/><line x1="4" y1="19" x2="18" y2="19"/>',
    quote: '<path d="M9 11H5a2 2 0 01-2-2V6a2 2 0 012-2h4v7zm12 0h-4a2 2 0 01-2-2V6a2 2 0 012-2h4v7z"/>',
    'align-left': '<line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="14" y2="12"/><line x1="4" y1="18" x2="18" y2="18"/>',
    folder: '<path d="M3 7a2 2 0 012-2h5l2 2h7a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
    search: '<circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/>',
    'list-tree': '<path d="M21 12h-8M21 6H8M21 18h-8M3 6v12M3 12h5"/>',
    bell: '<path d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 01-3.4 0"/>',
    sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M19 3l.8 2.2L22 6l-2.2.8L19 9l-.8-2.2L16 6l2.2-.8L19 3z"/>'
  };

  const iconSvg = (name, size = 20) =>
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.grid}</svg>`;

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtBytes = (n) => {
    const b = Number(n) || 0;
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  };
  const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');

  const R = () => root.MaktabatunaToolRegistry;
  const P = () => root.MaktabatunaToolPipeline;
  const PDF = () => root.MaktabatunaPdfEngine;
  const CONV = () => root.MaktabatunaDocConvert;
  const KN = () => root.MaktabatunaKnowledgeEngine;

  const ui = {
    view: 'hub', // 'hub' | 'tool' | 'inventory' | 'history'
    activeCat: 'all',
    query: '',
    activeToolId: null,
    files: [], // [{ name, bytes, size, mime, fromLibrary? }]
    incomingArtifact: null,
    lastArtifact: null,
    organizeItems: [], // [{ page, rotate, removed, dataUrl }]
    redactRects: {}, // page -> [{x,y,w,h}]
    redactPage: 1,
    redactTotalPages: 1,
    sigDataUrl: '',
    sig: {
      mode: 'draw', // 'draw' | 'upload' | 'text'
      text: 'توقيع معتمد',
      color: '#0f172a',
      page: 1,
      totalPages: 1,
      xPct: 70,
      yPct: 84,
      widthPct: 26,
      includeDate: false,
      dateText: '',
      dateDigits: 'western',
      datePrefix: '',
      uploadedBytes: null,
      uploadedName: '',
      uploadedSize: 0,
      uploadedMime: '',
      uploadedPreviewUrl: '',
      uploadedWidth: 0,
      uploadedHeight: 0,
      uploadedError: '',
      drawDataUrl: '',
      hasDraw: false,
      preview: null, // { page, totalPages, dataUrl, canvasWidth, canvasHeight, pdfWidth, pdfHeight, rotation }
      previewError: '',
      previewLoading: false,
      lastSignedPreviewUrl: ''
    },
    ocr: {
      tab: 'structured', // 'structured' | 'tables' | 'elements' | 'raw' | 'export'
      rawInput: '',
      preservedRaw: '',
      importedPayload: null,
      sourceName: 'page_ocr',
      pageNo: 1,
      doc: null,
      infoMsg: '',
      nativeLog: '',
      nativeBookKey: ''
    },
    fc: {
      view: 'card', // 'card' | 'list'
      index: 0,
      flipped: false
    },
    fnSearchQuery: '',
    activeNoteId: null,
    selectedColId: '',
    invSourceFilter: 'all',
    busy: false,
    progressPct: 0,
    progressText: '',
    errorMsg: '',
    resultHtml: ''
  };

  /* ---------- فتح مركز الأدوات أو أداة محددة ---------- */
  function openHub(catId) {
    if (catId) ui.activeCat = catId;
    ui.view = 'hub';
    ui.errorMsg = '';
    if (typeof root.showTab === 'function') root.showTab('tools');
    render();
  }

  function openTool(toolId, artifact) {
    const tool = R()?.getToolById(toolId);
    if (!tool) return;
    ui.view = 'tool';
    ui.activeToolId = toolId;
    ui.files = [];
    ui.organizeItems = [];
    ui.redactRects = {};
    ui.redactPage = 1;
    ui.sigDataUrl = '';
    if (ui.sig.uploadedPreviewUrl) { try { URL.revokeObjectURL(ui.sig.uploadedPreviewUrl); } catch (_) {} }
    ui.sig = {
      mode: 'draw',
      text: 'توقيع معتمد',
      color: '#0f172a',
      page: 1,
      totalPages: 1,
      xPct: 70,
      yPct: 84,
      widthPct: 26,
      includeDate: false,
      dateText: new Date().toISOString().slice(0, 10),
      dateDigits: 'western',
      datePrefix: '',
      uploadedBytes: null,
      uploadedName: '',
      uploadedSize: 0,
      uploadedMime: '',
      uploadedPreviewUrl: '',
      uploadedWidth: 0,
      uploadedHeight: 0,
      uploadedError: '',
      drawDataUrl: '',
      hasDraw: false,
      preview: null,
      previewError: '',
      previewLoading: false,
      lastSignedPreviewUrl: ''
    };
    ui.ocr = { tab: 'structured', rawInput: '', preservedRaw: '', importedPayload: null, sourceName: 'page_ocr', pageNo: 1, doc: null, infoMsg: '', nativeLog: '', nativeBookKey: '' };
    ui.fc = { view: 'card', index: 0, flipped: false };
    ui.fnSearchQuery = '';
    ui.errorMsg = '';
    ui.resultHtml = '';
    ui.lastArtifact = null;
    ui.busy = false;
    ui.incomingArtifact = artifact || null;

    if (artifact) {
      if (artifact.bytes) {
        ui.files.push({ name: artifact.name, bytes: artifact.bytes, size: artifact.bytes.byteLength, mime: artifact.mime });
      } else if (typeof artifact.text === 'string') {
        const enc = new TextEncoder().encode(artifact.text);
        ui.files.push({ name: artifact.name, bytes: enc, size: enc.byteLength, mime: artifact.mime, text: artifact.text });
      }
    }
    if (typeof root.showTab === 'function') root.showTab('tools');
    render();
  }

  /* ---------- إضافة شريط أيقونات أنيق ومتوازن في الصفحة الرئيسية ---------- */
  function mountHomeEntry() {
    const homeRoot = document.getElementById('homeRoot');
    if (!homeRoot || homeRoot.querySelector('#homeToolsEntry')) return;
    const sec = document.createElement('section');
    sec.id = 'homeToolsEntry';
    sec.className = 'hd-surface hd-tools-entry';
    sec.setAttribute('aria-label', 'مدخل مركز الأدوات والمعالجة');
    const quickItems = [
      { label: 'كل الأدوات', ico: 'grid', action: () => openHub('all') },
      { label: 'دمج وتنظيم PDF', ico: 'merge', action: () => openTool('pdf-merge') },
      { label: 'تحويل الصيغ', ico: 'repeat', action: () => openHub('convert') },
      { label: 'ضغط وتحسين', ico: 'minimize', action: () => openTool('pdf-compress') },
      { label: 'الاستخراج و OCR', ico: 'scan', action: () => openHub('extract') },
      { label: 'المعرفة والملاحظات', ico: 'network', action: () => openHub('knowledge') }
    ];
    sec.innerHTML = `
      <div class="hd-section-head">
        <div>
          <h2 class="hd-section-title">مركز الأدوات والمعالجة</h2>
          <p class="hd-section-desc">${fmtNum(R()?.TOOLS?.length || 0)} أداة محلية للمستندات و PDF وتحويل الصيغ وإدارة المعرفة — تعمل دون رفع ملفاتك</p>
        </div>
        <button type="button" class="hd-text-action" data-th-open-hub="all">فتح المركز</button>
      </div>
      <div class="hd-tools-strip">
        ${quickItems.map((q, i) => `
          <button type="button" class="hd-tool-tile" data-home-tool-idx="${i}">
            <span class="hd-tool-tile-ico">${iconSvg(q.ico, 20)}</span>
            <span class="hd-tool-tile-lbl">${esc(q.label)}</span>
          </button>
        `).join('')}
      </div>
    `;
    sec.addEventListener('click', (e) => {
      if (e.target.closest('[data-th-open-hub]')) { openHub('all'); return; }
      const tile = e.target.closest('[data-home-tool-idx]');
      if (tile) {
        const idx = Number(tile.dataset.homeToolIdx);
        quickItems[idx]?.action?.();
      }
    });
    const statsEl = homeRoot.querySelector('#homeStats');
    if (statsEl && statsEl.parentElement === homeRoot) {
      homeRoot.insertBefore(sec, statsEl);
    } else {
      homeRoot.appendChild(sec);
    }
  }

  /* ---------- التأكد من وجود <section id="v-tools"> في main ---------- */
  function ensureViewSection() {
    let sec = document.getElementById('v-tools');
    if (sec) return sec;
    const main = document.querySelector('main') || document.body;
    sec = document.createElement('section');
    sec.id = 'v-tools';
    sec.className = 'view';
    sec.setAttribute('aria-label', 'مركز الأدوات والمعالجة والمعرفة');
    sec.innerHTML = '<div id="toolsHubRoot" class="th-shell"></div>';
    main.appendChild(sec);
    return sec;
  }

  /* ---------- تحديث شريط التقدم والإلغاء بدون إعادة بناء النموذج ---------- */
  function setProgress(pct, text) {
    ui.progressPct = Math.max(0, Math.min(100, Math.round(pct || 0)));
    ui.progressText = text || '';
    const box = document.getElementById('thProgBox');
    if (box) {
      box.hidden = !ui.busy;
      const bar = box.querySelector('i');
      const lbl = box.querySelector('.th-prog-lbl');
      if (bar) bar.style.width = ui.progressPct + '%';
      if (lbl) lbl.textContent = ui.progressText;
    }
  }

  function showResult(html, artifact) {
    ui.resultHtml = html;
    ui.lastArtifact = artifact || null;
    ui.errorMsg = '';
    const host = document.getElementById('thResultHost');
    if (host) {
      host.innerHTML = buildResultSection();
      bindResultButtons(host);
    }
  }

  function showError(msg) {
    ui.errorMsg = String(msg || 'حدث خطأ غير متوقع.');
    const host = document.getElementById('thResultHost');
    if (host) host.innerHTML = `<div class="th-result-err" role="alert">${esc(ui.errorMsg)}</div>`;
  }

  function buildResultSection() {
    if (ui.errorMsg) return `<div class="th-result-err" role="alert">${esc(ui.errorMsg)}</div>`;
    if (!ui.resultHtml && !ui.lastArtifact) return '';
    const tool = R()?.getToolById(ui.activeToolId);
    const art = ui.lastArtifact;
    const handoffs = (tool?.nextTools || []).map(id => R()?.getToolById(id)).filter(Boolean);
    return `
      <div class="th-result">
        ${ui.resultHtml}
        ${art ? `
          <div class="th-actions">
            <button type="button" class="pri" id="thDownloadArt">تنزيل الناتج (${esc(art.name)} · ${fmtBytes(art.size)})</button>
            ${art.text != null ? `<button type="button" id="thCopyArt">نسخ النص</button>` : ''}
          </div>
          ${handoffs.length ? `
            <div class="small mute">إرسال الناتج مباشرة إلى أداة أخرى:</div>
            <div class="th-handoff-row">
              ${handoffs.map(h => `<button type="button" class="ghost" data-th-handoff="${esc(h.id)}">← ${esc(h.title)}</button>`).join('')}
            </div>
          ` : ''}
        ` : ''}
      </div>
    `;
  }

  function bindResultButtons(host) {
    const dl = host.querySelector('#thDownloadArt');
    if (dl && ui.lastArtifact) {
      dl.onclick = () => P().downloadArtifact(ui.lastArtifact);
    }
    const cp = host.querySelector('#thCopyArt');
    if (cp && ui.lastArtifact && ui.lastArtifact.text != null) {
      cp.onclick = async () => {
        try { await navigator.clipboard.writeText(ui.lastArtifact.text); root.toast?.('تم النسخ إلى الحافظة'); }
        catch (_) { root.toast?.('تعذر النسخ التلقائي'); }
      };
    }
    host.querySelectorAll('[data-th-handoff]').forEach(btn => {
      btn.onclick = () => {
        if (!ui.lastArtifact) return;
        openTool(btn.dataset.thHandoff, ui.lastArtifact);
      };
    });
  }

  /* ---------- منتقي الكتب من المكتبة مباشرة ---------- */
  function openLibraryPickerModal(onPick) {
    const books = Array.isArray(root.S?.booksArr) ? root.S.booksArr : [];
    const wrap = document.createElement('div');
    wrap.className = 'th-modal-backdrop';
    wrap.innerHTML = `
      <div class="th-modal" role="dialog" aria-modal="true" aria-label="اختر كتاباً من مكتبتك">
        <div class="th-ws-head" style="padding-bottom:8px">
          <strong>اختر كتاباً من المكتبة (${fmtNum(books.length)})</strong>
          <button type="button" class="ghost" id="thLibClose">إغلاق ×</button>
        </div>
        <input type="search" id="thLibSearch" class="th-search-input" placeholder="ابحث باسم الكتاب أو المؤلف…">
        <div class="th-modal-scroll" id="thLibList"></div>
      </div>
    `;
    document.body.appendChild(wrap);
    const listEl = wrap.querySelector('#thLibList');
    const draw = (q) => {
      const needle = String(q || '').trim().toLowerCase();
      const filtered = books.filter(m => {
        const title = (typeof root.bookTitle === 'function' ? root.bookTitle(m) : m.title || '').toLowerCase();
        const author = (typeof root.authorLine === 'function' ? root.authorLine(m) : '').toLowerCase();
        return !needle || title.includes(needle) || author.includes(needle);
      }).slice(0, 80);
      if (!filtered.length) {
        listEl.innerHTML = '<div class="empty">لا توجد كتب مطابقة أو لم تُفهرس المكتبة بعد.</div>';
        return;
      }
      listEl.innerHTML = filtered.map(m => {
        const t = typeof root.bookTitle === 'function' ? root.bookTitle(m) : (m.title || m.key);
        const a = typeof root.authorLine === 'function' ? root.authorLine(m) : '';
        return `<button type="button" class="th-item-row" data-pick-key="${esc(m.key)}" style="width:100%;text-align:start;cursor:pointer">
          <span><strong>${esc(t)}</strong><br><small class="mute">${esc(a || '—')} · ${fmtNum(m.pages || 0)} صفحة</small></span>
        </button>`;
      }).join('');
    };
    draw('');
    wrap.querySelector('#thLibSearch').addEventListener('input', e => draw(e.target.value));
    wrap.querySelector('#thLibClose').onclick = () => wrap.remove();
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap) wrap.remove();
      const btn = e.target.closest('[data-pick-key]');
      if (btn) {
        const key = btn.dataset.pickKey;
        const meta = root.S?.books?.get(key) || { key, title: key };
        wrap.remove();
        onPick(key, meta);
      }
    });
  }

  /* ---------- قراءة الملفات المختارة بأمان ---------- */
  async function ingestBrowserFiles(fileList, tool) {
    const arr = Array.from(fileList || []);
    if (!tool.allowMultiple && arr.length > 1) arr.length = 1;
    if (!tool.allowMultiple) ui.files = [];
    for (const f of arr) {
      const u8 = new Uint8Array(await f.arrayBuffer());
      const chk = P().verifyMagicBytes(u8, f.name);
      if (!chk.ok && chk.reason === 'EXECUTABLE_BLOCKED') {
        root.toast?.(`تم رفض ملف تنفيذي مموّه: ${f.name}`);
        continue;
      }
      ui.files.push({ name: P().sanitizeFileName(f.name), bytes: u8, size: u8.byteLength, mime: f.type || '' });
    }
    if (ui.activeToolId === 'pdf-organize' && ui.files[0]) {
      await loadOrganizeThumbnails();
    } else if (ui.activeToolId === 'pdf-redact' && ui.files[0]) {
      ui.redactPage = 1;
      ui.redactRects = {};
      render();
    } else if (ui.activeToolId === 'pdf-sign' && ui.files[0]) {
      ui.sig.page = 1;
      ui.sig.totalPages = 1;
      ui.sig.preview = null;
      ui.sig.previewError = '';
      render();
    } else {
      render();
    }
  }

  async function loadOrganizeThumbnails() {
    if (!ui.files[0]) return;
    ui.busy = true;
    render();
    setProgress(10, 'جارٍ إنشاء معاينات الصفحات…');
    try {
      const thumbs = await PDF().renderPageThumbnails(ui.files[0].bytes, {
        maxPages: 80, width: 130,
        onProgress: (cur, tot) => setProgress((cur / tot) * 100, `تصيير صفحة ${cur} من ${tot}…`)
      });
      ui.organizeItems = thumbs.map(t => ({ page: t.page, rotate: 0, removed: false, dataUrl: t.dataUrl }));
    } catch (e) {
      ui.errorMsg = 'تعذر معاينة PDF: ' + (e?.message || e);
    } finally {
      ui.busy = false;
      render();
    }
  }

  /* ---------- رسم المركز الرئيسي (Hub) ---------- */
  function renderHubView(rootEl) {
    const reg = R();
    const pipe = P();
    const st = pipe.loadState();
    const q = ui.query.trim().toLowerCase();
    const tools = reg.getToolsByCategory(ui.activeCat).filter(t => {
      if (!q) return true;
      return t.title.toLowerCase().includes(q) || t.short.toLowerCase().includes(q) || t.acceptExts.some(e => e.includes(q));
    });
    const stats = typeof reg.getToolStats === 'function' ? reg.getToolStats() : null;
    const cov = stats ? stats.coverage : reg.getCoverageSummary();
    const favTools = st.favorites.map(id => reg.getToolById(id)).filter(Boolean);
    const mostUsed = Object.entries(st.counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([id, cnt]) => ({ tool: reg.getToolById(id), cnt }))
      .filter(x => x.tool);

    const readyCount = stats ? (stats.byStatus.ready || 0) : reg.TOOLS.filter(t => t.status === 'ready').length;
    const hybridCount = stats ? (stats.byStatus.hybrid || 0) : reg.TOOLS.filter(t => t.status === 'hybrid').length;
    const partialCount = stats ? (stats.byStatus.partial || 0) : reg.TOOLS.filter(t => t.status === 'partial').length;
    const totalTools = stats ? stats.totalTools : reg.TOOLS.length;
    const realCats = stats ? stats.realCategoriesCount : reg.CATEGORIES.filter(c => c.id !== 'all').length;

    rootEl.innerHTML = `
      <header class="th-header">
        <div>
          <h1 class="th-title">مركز الأدوات والمعالجة والمعرفة</h1>
          <p class="th-subtitle">${fmtNum(totalTools)} أداة في ${fmtNum(realCats)} تصنيفات (${fmtNum(readyCount)} جاهزة محلياً · ${fmtNum(hybridCount)} هجينة <bdi dir="ltr">Android/Web</bdi> · ${fmtNum(partialCount)} مشروطة/جزئية) · جرد ${fmtNum(cov.total)} بنداً مرجعياً (${fmtNum(cov.implemented + cov.enhanced + cov.pre_existing)} متاحة بالكامل، ${fmtNum(cov.partial)} مشروطة/جزئية، ${fmtNum(cov.deferred_ai)} مؤجلة للـ AI)</p>
        </div>
        <div class="th-head-actions">
          <button type="button" class="ghost" id="thGoInventory">جرد المصادر الـ ٧</button>
          <button type="button" class="ghost" id="thGoHistory">سجل العمليات (${fmtNum(st.history.length)})</button>
          <button type="button" class="ghost" data-go="home">← الرئيسية</button>
        </div>
      </header>

      <div class="th-search-row">
        <input type="search" id="thSearch" class="th-search-input" value="${esc(ui.query)}" placeholder="ابحث عن أداة أو صيغة (مثل: دمج، markdown، PDF، حاشية، خريطة)…" aria-label="البحث عن أداة">
      </div>

      <div class="th-cats" role="tablist" aria-label="تصنيفات الأدوات">
        ${reg.CATEGORIES.map(c => `
          <button type="button" role="tab" class="th-cat-btn" data-th-cat="${esc(c.id)}" aria-selected="${c.id === ui.activeCat}">${esc(c.title)}</button>
        `).join('')}
      </div>

      ${!q && ui.activeCat === 'all' ? `
        <section class="th-quick-section">
          <h2 class="th-sec-title">مسارات عمل مترابطة</h2>
          <div class="th-workflows">
            ${reg.WORKFLOWS.map(wf => `
              <button type="button" class="th-wf-card" data-th-wf="${esc(wf.id)}">
                <strong>${esc(wf.title)}</strong>
                <span>${esc(wf.desc)}</span>
              </button>
            `).join('')}
          </div>
        </section>
      ` : ''}

      ${!q && ui.activeCat === 'all' && favTools.length ? `
        <section class="th-quick-section">
          <h2 class="th-sec-title">المفضلة (${fmtNum(favTools.length)})</h2>
          <div class="th-grid">${favTools.map(t => renderToolCard(t, st)).join('')}</div>
        </section>
      ` : ''}

      ${!q && ui.activeCat === 'all' && mostUsed.length ? `
        <section class="th-quick-section">
          <h2 class="th-sec-title">الأكثر استخداماً</h2>
          <div class="th-grid">${mostUsed.map(x => renderToolCard(x.tool, st)).join('')}</div>
        </section>
      ` : ''}

      <section class="th-quick-section">
        <h2 class="th-sec-title">${esc(reg.CATEGORIES.find(c => c.id === ui.activeCat)?.title || 'الأدوات')} (${fmtNum(tools.length)})</h2>
        <div class="th-grid">
          ${tools.length ? tools.map(t => renderToolCard(t, st)).join('') : '<div class="empty">لا توجد أدوات مطابقة لبحثك.</div>'}
        </div>
      </section>
    `;

    rootEl.querySelector('#thGoInventory')?.addEventListener('click', () => { ui.view = 'inventory'; render(); });
    rootEl.querySelector('#thGoHistory')?.addEventListener('click', () => { ui.view = 'history'; render(); });
    rootEl.querySelector('#thSearch')?.addEventListener('input', (e) => {
      ui.query = e.target.value;
      const pos = e.target.selectionStart;
      renderHubView(rootEl);
      const inp = rootEl.querySelector('#thSearch');
      if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_) {} }
    });
    rootEl.querySelectorAll('[data-th-cat]').forEach(b => b.onclick = () => { ui.activeCat = b.dataset.thCat; render(); });
    rootEl.querySelectorAll('[data-th-wf]').forEach(b => b.onclick = () => {
      const wf = reg.WORKFLOWS.find(w => w.id === b.dataset.thWf);
      if (wf && wf.steps[0]) openTool(wf.steps[0]);
    });
    rootEl.querySelectorAll('[data-th-open]').forEach(b => b.onclick = () => openTool(b.dataset.thOpen));
    rootEl.querySelectorAll('[data-th-fav]').forEach(b => b.onclick = (e) => {
      e.stopPropagation();
      pipe.toggleFavorite(b.dataset.thFav);
      render();
    });
  }

  function renderToolCard(t, st) {
    const sm = R().STATUS_META[t.status] || R().STATUS_META.ready;
    const isFav = st.favorites.includes(t.id);
    const fmtLabel = t.acceptExts.length ? t.acceptExts.slice(0, 5).map(e => e.toUpperCase()).join(' · ') + (t.acceptExts.length > 5 ? ' …' : '') : 'مكتبة / داخلي';
    return `
      <article class="th-card">
        <div class="th-card-head">
          <span class="th-card-ico">${iconSvg(t.icon, 20)}</span>
          <button type="button" class="th-fav-btn ${isFav ? 'on' : ''}" data-th-fav="${esc(t.id)}" aria-label="${isFav ? 'إزالة من المفضلة' : 'إضافة للمفضلة'} — ${esc(t.title)}">${isFav ? '★' : '☆'}</button>
        </div>
        <button type="button" class="th-card-open" data-th-open="${esc(t.id)}">
          <div class="th-card-title">${esc(t.title)}</div>
          <div class="th-card-desc">${esc(t.short)}</div>
        </button>
        <div class="th-card-foot">
          <span class="th-status-txt ${sm.cls}">${esc(sm.label)}</span>
          <span class="th-fmt-ltr" ${t.acceptExts.length ? 'dir="ltr"' : ''}>${esc(fmtLabel)}</span>
        </div>
      </article>
    `;
  }

  /* ---------- عرض جرد المصادر السبعة ---------- */
  function renderInventoryView(rootEl) {
    const reg = R();
    const cov = reg.getCoverageSummary();
    const labels = {
      implemented: 'نُفّذت',
      enhanced: 'مُطوَّرة وموسَّعة',
      pre_existing: 'موجودة مسبقاً',
      partial: 'دعم مشروط/جزئي',
      deferred_ai: 'مؤجلة (AI)',
      unsupported_offline: 'غير متاحة محلياً'
    };
    const rows = reg.REFERENCE_INVENTORY.filter(it => ui.invSourceFilter === 'all' || String(it.src) === String(ui.invSourceFilter));
    rootEl.innerHTML = `
      <header class="th-header">
        <div>
          <h1 class="th-title">جرد المصادر المرجعية السبعة (${fmtNum(cov.total)} بنداً)</h1>
          <p class="th-subtitle">نُفّذت: ${fmtNum(cov.implemented)} · مطوَّرة: ${fmtNum(cov.enhanced)} · مسبقة: ${fmtNum(cov.pre_existing)} · جزئية/مشروطة: ${fmtNum(cov.partial)} · مؤجلة (AI): ${fmtNum(cov.deferred_ai)} · غير متاحة محلياً: ${fmtNum(cov.unsupported_offline)}</p>
        </div>
        <div class="th-head-actions">
          <button type="button" class="ghost" id="thBackHub">← العودة إلى المركز</button>
        </div>
      </header>
      <div class="th-cats">
        <button type="button" class="th-cat-btn" data-inv-src="all" aria-selected="${ui.invSourceFilter === 'all'}">الكل</button>
        ${reg.REFERENCE_SOURCES.map(s => `<button type="button" class="th-cat-btn" data-inv-src="${s.id}" aria-selected="${String(ui.invSourceFilter) === String(s.id)}">${esc(s.name)}</button>`).join('')}
      </div>
      <div class="th-table-wrap">
        <table class="th-table">
          <thead><tr><th>المصدر</th><th>#</th><th>الأداة / الميزة</th><th>الأداة الموحّدة في مكتبتنا</th><th>الحالة</th><th>ملاحظة</th></tr></thead>
          <tbody>
            ${rows.map(r => {
              const srcObj = reg.REFERENCE_SOURCES.find(s => s.id === r.src);
              const tObj = r.target ? reg.getToolById(r.target) : null;
              return `<tr>
                <td>${esc(srcObj?.name || r.src)}</td>
                <td>${r.num}</td>
                <td>${esc(r.name)}</td>
                <td>${tObj ? `<button type="button" class="ghost" data-th-open="${esc(tObj.id)}" style="padding:3px 8px;font-size:12px">${esc(tObj.title)}</button>` : '—'}</td>
                <td>${esc(labels[r.status] || r.status)}</td>
                <td>${esc(r.note || '')}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
    rootEl.querySelector('#thBackHub').onclick = () => { ui.view = 'hub'; render(); };
    rootEl.querySelectorAll('[data-inv-src]').forEach(b => b.onclick = () => { ui.invSourceFilter = b.dataset.invSrc; render(); });
    rootEl.querySelectorAll('[data-th-open]').forEach(b => b.onclick = () => openTool(b.dataset.thOpen));
  }

  /* ---------- عرض سجل العمليات ---------- */
  function renderHistoryView(rootEl) {
    const st = P().loadState();
    const reg = R();
    rootEl.innerHTML = `
      <header class="th-header">
        <div>
          <h1 class="th-title">سجل العمليات المحلية</h1>
          <p class="th-subtitle">آخر ${fmtNum(st.history.length)} عملية أُجريت محلياً في المتصفح (لا تُحفظ محتويات الكتب في السجل).</p>
        </div>
        <div class="th-head-actions">
          <button type="button" class="ghost" id="thClearHist">مسح السجل</button>
          <button type="button" class="ghost" id="thBackHub">← العودة إلى المركز</button>
        </div>
      </header>
      <div class="th-list-stack">
        ${st.history.length ? st.history.map(h => {
          const t = reg.getToolById(h.toolId);
          return `<div class="th-item-row">
            <div>
              <strong>${esc(t?.title || h.toolId)}</strong>
              <div class="small mute">${esc(h.name)} ${h.size ? '· ' + fmtBytes(h.size) : ''} · ${new Date(h.ts).toLocaleString('ar-IQ')}</div>
              ${h.summary ? `<div class="small">${esc(h.summary)}</div>` : ''}
            </div>
            ${t ? `<button type="button" class="ghost" data-th-open="${esc(t.id)}">فتح الأداة</button>` : ''}
          </div>`;
        }).join('') : '<div class="empty">لا توجد عمليات مسجلة بعد.</div>'}
      </div>
    `;
    rootEl.querySelector('#thBackHub').onclick = () => { ui.view = 'hub'; render(); };
    rootEl.querySelector('#thClearHist').onclick = () => {
      const next = P().loadState(); next.history = []; P().saveState(next); render();
    };
    rootEl.querySelectorAll('[data-th-open]').forEach(b => b.onclick = () => openTool(b.dataset.thOpen));
  }

  /* ---------- بناء واجهة مساحة الأداة النشطة ---------- */
  function renderToolWorkspace(rootEl) {
    const tool = R()?.getToolById(ui.activeToolId);
    if (!tool) { ui.view = 'hub'; render(); return; }
    const sm = R().STATUS_META[tool.status] || R().STATUS_META.ready;

    // Tools with dedicated custom workspaces that do not use the generic file dropzone
    const isCustomNoFile = [
      'knowledge-collections', 'evidence-search', 'knowledge-outliner', 'knowledge-graph',
      'research-alerts', 'citation-builder', 'ocr-bridge',
      'font-hub', 'footnote-index', 'flashcards-manager', 'reader-draw-launcher',
      'ai-library-qa', 'ai-notes-knowledge', 'ai-srs-study'
    ].includes(tool.id);

    const toMetaList = (v) => Array.isArray(v) ? v.filter(Boolean) : (typeof v === 'string' && v.trim() ? [v.trim()] : []);
    const envMeta = R()?.ENV_META?.[tool.env] || null;
    const envLabel = typeof envMeta === 'string' ? envMeta : (envMeta?.label || '');
    const reqList = toMetaList(tool.requirements);
    const limList = toMetaList(tool.limitations);
    const hasNotes = Boolean(envLabel || reqList.length || limList.length);

    rootEl.innerHTML = `
      <div class="th-ws">
        <div class="th-ws-head">
          <div>
            <h1 class="th-ws-title">${esc(tool.title)}</h1>
            <div class="th-ws-meta">${esc(tool.short)} · <span class="th-status-txt ${sm.cls}">${esc(sm.label)}</span> · المحرك: ${esc(tool.engine)}</div>
            ${hasNotes ? `
              <div class="th-meta-notes">
                ${envLabel ? `<div><strong>البيئة:</strong> ${esc(envLabel)}</div>` : ''}
                ${reqList.length ? `<div><strong>المتطلبات:</strong> ${esc(reqList.join(' · '))}</div>` : ''}
                ${limList.length ? `<div class="th-meta-warn"><strong>حدود التنفيذ الحالي:</strong> ${esc(limList.join(' · '))}</div>` : ''}
              </div>
            ` : ''}
          </div>
          <div class="th-actions">
            <button type="button" class="ghost" id="thBackHub">← كل الأدوات</button>
          </div>
        </div>

        ${!isCustomNoFile ? `
          <div class="th-dropzone" id="thDrop">
            <div>اسحب الملفات إلى هنا أو اخترها من جهازك ${tool.acceptExts.length ? `(${esc(tool.acceptExts.slice(0, 8).map(e => e.toUpperCase()).join('، '))}${tool.acceptExts.length > 8 ? '…' : ''})` : ''}</div>
            <div class="th-actions" style="justify-content:center">
              ${tool.accept ? `<button type="button" class="pri" id="thPickFiles">اختيار ملف${tool.allowMultiple ? 'ات' : ''}</button><input type="file" id="thFileInput" accept="${esc(tool.accept)}" ${tool.allowMultiple ? 'multiple' : ''} hidden>` : ''}
              ${tool.allowLibraryPick ? `<button type="button" id="thPickLib">اختر من المكتبة</button>` : ''}
              ${ui.files.length ? `<button type="button" class="ghost" id="thClearFiles">مسح القائمة</button>` : ''}
            </div>
            ${ui.files.length ? `<div class="th-file-list">${ui.files.map((f, idx) => `
              <div class="th-file-item">
                <span class="th-file-item-name">${idx + 1}. ${esc(f.name)} (${fmtBytes(f.size)})</span>
                <div class="th-actions" style="gap:4px">
                  ${idx > 0 ? `<button type="button" class="ghost" data-fmove="${idx}:-1" style="min-block-size:28px;padding:2px 8px">↑</button>` : ''}
                  ${idx < ui.files.length - 1 ? `<button type="button" class="ghost" data-fmove="${idx}:1" style="min-block-size:28px;padding:2px 8px">↓</button>` : ''}
                  <button type="button" class="ghost" data-fdel="${idx}" style="min-block-size:28px;padding:2px 8px">×</button>
                </div>
              </div>`).join('')}</div>` : ''}
          </div>
        ` : ''}

        <div id="thToolBody"></div>

        <div id="thProgBox" class="th-progress" ${ui.busy ? '' : 'hidden'}>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span class="th-prog-lbl small">${esc(ui.progressText || 'جارٍ المعالجة…')}</span>
            <button type="button" class="danger" id="thCancelJob" style="min-block-size:32px;padding:4px 10px;font-size:12px">إلغاء</button>
          </div>
          <div class="th-progress-track"><i style="width:${ui.progressPct}%"></i></div>
        </div>

        <div id="thResultHost">${buildResultSection()}</div>
      </div>
    `;

    rootEl.querySelector('#thBackHub').onclick = () => { P().cancelActiveJob(); ui.view = 'hub'; render(); };
    rootEl.querySelector('#thCancelJob')?.addEventListener('click', () => { P().cancelActiveJob(); ui.busy = false; setProgress(0, ''); });

    const drop = rootEl.querySelector('#thDrop');
    if (drop) {
      const inp = rootEl.querySelector('#thFileInput');
      rootEl.querySelector('#thPickFiles')?.addEventListener('click', () => inp?.click());
      inp?.addEventListener('change', (e) => ingestBrowserFiles(e.target.files, tool));
      rootEl.querySelector('#thClearFiles')?.addEventListener('click', () => { ui.files = []; ui.organizeItems = []; render(); });
      rootEl.querySelector('#thPickLib')?.addEventListener('click', () => {
        openLibraryPickerModal(async (bookKey, meta) => {
          try {
            const doc = await CONV().extractFromLibraryBook(bookKey);
            const md = CONV().convertExtracted(doc, 'md');
            const u8 = new TextEncoder().encode(md.text);
            const name = P().sanitizeFileName(doc.title, 'md');
            if (!tool.allowMultiple) ui.files = [];
            ui.files.push({ name, bytes: u8, size: u8.byteLength, mime: 'text/markdown', text: md.text, fromLibrary: bookKey, libraryMeta: meta });
            root.toast?.(`تم استيراد: ${doc.title}`);
            render();
          } catch (e) { showError(e?.message || e); }
        });
      });
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); ingestBrowserFiles(e.dataTransfer?.files, tool); });
      drop.querySelectorAll('[data-fdel]').forEach(b => b.onclick = () => { ui.files.splice(Number(b.dataset.fdel), 1); render(); });
      drop.querySelectorAll('[data-fmove]').forEach(b => b.onclick = () => {
        const [i, d] = b.dataset.fmove.split(':').map(Number);
        const j = i + d;
        if (j >= 0 && j < ui.files.length) { [ui.files[i], ui.files[j]] = [ui.files[j], ui.files[i]]; render(); }
      });
    }

    bindResultButtons(rootEl.querySelector('#thResultHost'));
    mountToolSpecificUI(tool, rootEl.querySelector('#thToolBody'));
  }

  /* ---------- تشغيل عملية معالجة بأمان مع progress وإلغاء وتسجيل ---------- */
  async function runJob(toolId, fn) {
    if (ui.busy) return;
    const ctrl = P().beginJob(toolId);
    ui.busy = true;
    ui.errorMsg = '';
    setProgress(5, 'جارٍ التحضير…');
    try {
      await fn(ctrl.signal);
    } catch (e) {
      if (e && e.code === 'ABORTED') showError('تم إلغاء العملية.');
      else showError(e?.message || String(e));
    } finally {
      ui.busy = false;
      P().endJob();
      setProgress(0, '');
    }
  }

  /* ---------- تركيب واجهة ومنطق كل أداة ---------- */
  function mountToolSpecificUI(tool, body) {
    const id = tool.id;
    const baseName = () => P().stripExt(ui.files[0]?.name || 'maktabatuna');

    if (id.startsWith('ai-') && root.MaktabatunaAiBranchUI && typeof root.MaktabatunaAiBranchUI.mountAiToolWorkspace === 'function') {
      root.MaktabatunaAiBranchUI.mountAiToolWorkspace(tool, body, ui.files);
      return;
    }

    if (id === 'pdf-merge') {
      body.innerHTML = `<div class="th-actions"><button type="button" class="pri" id="thRun">دمج الملفات إلى PDF واحد</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        if (ui.files.length < 2) throw new Error('أضف ملفَّين على الأقل للدمج.');
        const out = await PDF().mergeToPdf(ui.files, { signal, onProgress: (c, t) => setProgress((c / t) * 100, `دمج الملف ${c} من ${t}…`) });
        const art = P().putArtifact({ name: `${baseName()}_merged.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `دمج ${ui.files.length} ملفات` });
        showResult(`<strong>تم دمج ${fmtNum(ui.files.length)} ملفات بنجاح</strong> · الحجم: ${fmtBytes(art.size)}`, art);
      });
      return;
    }

    if (id === 'pdf-split') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">طريقة التقسيم<select id="spMode"><option value="ranges">نطاقات مخصصة (افصل بـ ; لعدة ملفات)</option><option value="every">كل N صفحة</option><option value="each">كل صفحة في ملف مستقل</option><option value="parity">صفحات فردية وزوجية</option></select></label>
          <label class="th-field">القيمة / النطاق (مثال: 1-3; 4-6 أو 2)<input type="text" id="spVal" value="1-2"></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">تنفيذ التقسيم</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const mode = body.querySelector('#spMode').value;
        const val = body.querySelector('#spVal').value;
        const res = await PDF().splitPdf(ui.files[0].bytes, mode, val, baseName(), { signal, onProgress: (c, t) => setProgress((c / t) * 100, `تقسيم ${c} من ${t}…`) });
        const art = P().putArtifact({ name: res.name, mime: res.mime, bytes: res.bytes, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `${res.count} ناتج` });
        showResult(`<strong>تم التقسيم بنجاح</strong> · ${res.single ? `استُخرجت ${res.count} صفحة` : `أُنشئت ${res.count} ملفات PDF داخل أرشيف ZIP`}`, art);
      });
      return;
    }

    if (id === 'pdf-organize') {
      body.innerHTML = `
        ${ui.organizeItems.length ? `
          <div class="th-thumb-grid">
            ${ui.organizeItems.map((it, idx) => `
              <div class="th-thumb-card ${it.removed ? 'removed' : ''}">
                <img src="${it.dataUrl}" alt="صفحة ${it.page}" style="transform:rotate(${it.rotate}deg)">
                <div>صفحة ${it.page}${it.rotate ? ` (${it.rotate}°)` : ''}</div>
                <div class="th-thumb-btns">
                  <button type="button" data-og-mv="${idx}:-1">←</button>
                  <button type="button" data-og-mv="${idx}:1">→</button>
                  <button type="button" data-og-rot="${idx}">↻</button>
                  <button type="button" data-og-dup="${idx}">+</button>
                  <button type="button" data-og-del="${idx}">${it.removed ? '↺' : '×'}</button>
                </div>
              </div>
            `).join('')}
          </div>
          <div class="th-actions"><button type="button" class="pri" id="thRun">حفظ PDF المنظّم</button></div>
        ` : `<div class="small mute">اختر ملف PDF وستظهر مصغّرات جميع صفحاته للترتيب والحذف والتدوير والتكرار.</div>`}`;
      body.querySelectorAll('[data-og-mv]').forEach(b => b.onclick = () => {
        const [i, d] = b.dataset.ogMv.split(':').map(Number); const j = i + d;
        if (j >= 0 && j < ui.organizeItems.length) { [ui.organizeItems[i], ui.organizeItems[j]] = [ui.organizeItems[j], ui.organizeItems[i]]; render(); }
      });
      body.querySelectorAll('[data-og-rot]').forEach(b => b.onclick = () => {
        const it = ui.organizeItems[Number(b.dataset.ogRot)]; it.rotate = (it.rotate + 90) % 360; render();
      });
      body.querySelectorAll('[data-og-dup]').forEach(b => b.onclick = () => {
        const i = Number(b.dataset.ogDup); ui.organizeItems.splice(i + 1, 0, { ...ui.organizeItems[i] }); render();
      });
      body.querySelectorAll('[data-og-del]').forEach(b => b.onclick = () => {
        const it = ui.organizeItems[Number(b.dataset.ogDel)]; it.removed = !it.removed; render();
      });
      body.querySelector('#thRun')?.addEventListener('click', () => runJob(id, async () => {
        const active = ui.organizeItems.filter(it => !it.removed);
        if (!active.length) throw new Error('يجب الإبقاء على صفحة واحدة على الأقل.');
        const out = await PDF().organizePdf(ui.files[0].bytes, active);
        const art = P().putArtifact({ name: `${baseName()}_organized.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `${active.length} صفحة` });
        showResult(`<strong>تم حفظ التنظيم الجديد</strong> · عدد الصفحات: ${fmtNum(active.length)}`, art);
      }));
      return;
    }

    if (id === 'pdf-rotate') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">زاوية التدوير<select id="rotDeg"><option value="90">90° مع عقارب الساعة</option><option value="180">180° قلب الصفحة</option><option value="270">270° عكس عقارب الساعة</option></select></label>
          <label class="th-field">الصفحات (فارغ = الكل، مثال: 1-3, 5, odd)<input type="text" id="rotRange" placeholder="الكل"></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">تدوير وحفظ PDF</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const out = await PDF().rotatePdf(ui.files[0].bytes, body.querySelector('#rotDeg').value, body.querySelector('#rotRange').value);
        const art = P().putArtifact({ name: `${baseName()}_rotated.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم التدوير بنجاح</strong> · الحجم: ${fmtBytes(art.size)}`, art);
      });
      return;
    }

    if (id === 'images-to-pdf') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">حجم الصفحة<select id="ipSize"><option value="a4">A4</option><option value="a5">A5</option><option value="letter">Letter</option><option value="fit">مطابق لحجم الصورة</option></select></label>
          <label class="th-field">الاتجاه<select id="ipOrient"><option value="auto">تلقائي</option><option value="portrait">عمودي</option><option value="landscape">أفقي</option></select></label>
          <label class="th-field">الهامش (نقطة)<input type="number" id="ipMargin" value="18" min="0" max="72"></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">تحويل الصور إلى PDF</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        if (!ui.files.length) throw new Error('أضف صورة واحدة على الأقل.');
        const out = await PDF().imagesToPdf(ui.files, {
          pageSize: body.querySelector('#ipSize').value,
          orientation: body.querySelector('#ipOrient').value,
          marginPt: body.querySelector('#ipMargin').value,
          signal, onProgress: (c, t) => setProgress((c / t) * 100, `إدراج صورة ${c} من ${t}…`)
        });
        const art = P().putArtifact({ name: `${baseName()}_images.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `${ui.files.length} صورة` });
        showResult(`<strong>تم إنشاء PDF من ${fmtNum(ui.files.length)} صورة</strong> · الحجم: ${fmtBytes(art.size)}`, art);
      });
      return;
    }

    if (id === 'pdf-to-images') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">صيغة الصور<select id="piFmt"><option value="jpg">JPG</option><option value="png">PNG</option><option value="webp">WebP</option></select></label>
          <label class="th-field">الدقة<select id="piScale"><option value="1.2">متوسطة (1.2×)</option><option value="1.6" selected>عالية (1.6×)</option><option value="2.2">طباعية (2.2×)</option></select></label>
          <label class="th-field">نطاق الصفحات (فارغ = الكل)<input type="text" id="piRange" placeholder="الكل"></label>
          <label class="th-field">الألوان<select id="piGray"><option value="0">ملوّن</option><option value="1">تدرج رمادي</option></select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">تصيير الصفحات إلى صور</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const res = await PDF().pdfToImages(ui.files[0].bytes, {
          format: body.querySelector('#piFmt').value,
          scale: body.querySelector('#piScale').value,
          rangeSpec: body.querySelector('#piRange').value,
          grayscale: body.querySelector('#piGray').value === '1',
          baseName: baseName(), signal,
          onProgress: (c, t) => setProgress((c / t) * 100, `تصيير صفحة ${c} من ${t}…`)
        });
        const art = P().putArtifact({ name: res.name, mime: res.mime, bytes: res.bytes, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `${res.count} صورة` });
        const grid = res.previews.length ? `<div class="th-thumb-grid">${res.previews.map(p => `<div class="th-thumb-card"><img src="${p.dataUrl}" alt="صفحة ${p.page}"><span>صفحة ${p.page}</span></div>`).join('')}</div>` : '';
        showResult(`<strong>تم تصيير ${fmtNum(res.count)} صورة</strong> · الحجم: ${fmtBytes(art.size)}${grid}`, art);
      });
      return;
    }

    if (id === 'doc-to-pdf' || id === 'pdf-writer') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">عنوان المستند<input type="text" id="wpTitle" value="${esc(id === 'pdf-writer' ? 'مستند جديد' : baseName())}"></label>
          <label class="th-field">حجم الصفحة<select id="wpSize"><option value="a4">A4</option><option value="a5">A5</option><option value="letter">Letter</option></select></label>
          <label class="th-field">حجم الخط<input type="number" id="wpFont" value="14" min="10" max="24"></label>
          <label class="th-field">تذييل الصفحة (اختياري)<input type="text" id="wpFooter" placeholder="مثال: مكتبتنا البحثية"></label>
        </div>
        ${id === 'pdf-writer' ? `<label class="th-field">نص المستند (يدعم عناوين # ونقاط - العربية RTL بتشكيل كامل)<textarea id="wpText" placeholder="# العنوان الرئيسي\n\nاكتب فقراتك هنا..."></textarea></label>` : ''}
        <div class="th-actions"><button type="button" class="pri" id="thRun">إنشاء PDF عربي منسّق</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        let text = '';
        let title = body.querySelector('#wpTitle').value.trim();
        if (id === 'pdf-writer') {
          text = body.querySelector('#wpText').value.trim();
          if (!text && ui.files[0]) text = new TextDecoder().decode(ui.files[0].bytes);
          if (!text) throw new Error('اكتب نصاً أو استورد ملف TXT/MD أولاً.');
        } else {
          if (!ui.files[0]) throw new Error('اختر مستنداً أو كتاباً من المكتبة أولاً.');
          setProgress(15, 'جارٍ استخراج النص والبنية…');
          const doc = await CONV().extractDocument(ui.files[0].bytes, ui.files[0].name, { signal });
          if (!title) title = doc.title;
          text = doc.pages.map(p => p.text).join('\n\n---\n\n');
        }
        const out = await PDF().createRtlTextPdf(text, {
          title, pageSize: body.querySelector('#wpSize').value,
          fontSize: body.querySelector('#wpFont').value,
          footer: body.querySelector('#wpFooter').value.trim(),
          signal, onProgress: (c, t) => setProgress(25 + (c / t) * 75, `رسم صفحة ${c} من ${t}…`)
        });
        const art = P().putArtifact({ name: P().sanitizeFileName(title || 'document', 'pdf'), mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم إنشاء ملف PDF عربي RTL بنجاح</strong> · الحجم: ${fmtBytes(art.size)}`, art);
      });
      return;
    }

    if (id === 'doc-to-markdown' || id === 'doc-to-html-rtf' || id === 'pdf-extract-text') {
      const optsHtml = id === 'doc-to-html-rtf'
        ? `<option value="doc">Word متوافق (.DOC RTL)</option><option value="rtf">RTF (.rtf)</option><option value="csv">CSV للجداول (.csv)</option>`
        : `<option value="md">Markdown (.md)</option><option value="txt">نص عادي (.txt)</option><option value="html">HTML آمن (.html)</option><option value="json">JSON منظم (.json)</option>`;
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">صيغة الإخراج<select id="cvFmt">${optsHtml}</select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">استخراج وتحويل</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        if (!ui.files[0]) throw new Error('اختر ملفاً أو كتاباً من المكتبة أولاً.');
        const doc = await CONV().extractDocument(ui.files[0].bytes, ui.files[0].name, { signal, onProgress: (c, t) => setProgress((c / t) * 100, `استخراج صفحة ${c} من ${t}…`) });
        const fmt = body.querySelector('#cvFmt').value;
        const out = CONV().convertExtracted(doc, fmt);
        const art = P().putArtifact({ name: P().sanitizeFileName(baseName(), out.ext), mime: out.mime, text: out.text, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `${doc.pages.length} صفحة → ${out.ext}` });
        showResult(`<strong>تم التحويل إلى ${out.ext.toUpperCase()}</strong> (${fmtNum(doc.pages.length)} صفحة)<pre class="th-preview-pre">${esc(out.text.slice(0, 3500))}</pre>`, art);
      });
      return;
    }

    if (id === 'archive-tools') {
      body.innerHTML = `
        <div class="th-actions">
          <button type="button" class="pri" id="thInspect">فحص محتويات الأرشيف بأمان</button>
          <button type="button" id="thZip">ضغط الملفات المضافة في ZIP</button>
        </div>`;
      body.querySelector('#thInspect').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر أرشيفاً (ZIP / TAR / GZ / BZ2 / XZ / 7Z / RAR).');
        const tree = await root.MaktabatunaArchive.inspectArchiveTree(new Blob([ui.files[0].bytes]), ui.files[0].name);
        const list = tree.files.slice(0, 120).map(f => `<tr><td>${esc(f.entryName)}</td><td>${esc(f.ext.toUpperCase())}</td><td>${fmtBytes(f.size)}</td></tr>`).join('');
        showResult(`<strong>ملفات مكتشفة: ${fmtNum(tree.files.length)}</strong> · محجوبة أمنياً: ${fmtNum(tree.blocked.length)} · أخطاء: ${fmtNum(tree.errors.length)}
          <div class="th-table-wrap"><table class="th-table"><thead><tr><th>المسار</th><th>النوع</th><th>الحجم</th></tr></thead><tbody>${list}</tbody></table></div>`);
      });
      body.querySelector('#thZip').onclick = () => runJob(id, async () => {
        if (!ui.files.length) throw new Error('أضف ملفاً واحداً على الأقل لإنشاء أرشيف ZIP.');
        const zip = await CONV().createZipBundle(ui.files);
        const art = P().putArtifact({ name: `${baseName()}_bundle.zip`, mime: 'application/zip', bytes: zip, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `${ui.files.length} ملفات` });
        showResult(`<strong>تم إنشاء أرشيف ZIP محلياً</strong> · ${fmtNum(ui.files.length)} ملفات · ${fmtBytes(art.size)}`, art);
      });
      return;
    }

    if (id === 'pdf-page-numbers') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">الموضع<select id="pnPos"><option value="bottom-center">أسفل الوسط</option><option value="bottom-right">أسفل اليمين</option><option value="bottom-left">أسفل اليسار</option><option value="top-center">أعلى الوسط</option><option value="top-right">أعلى اليمين</option><option value="top-left">أعلى اليسار</option></select></label>
          <label class="th-field">الأرقام<select id="pnDig"><option value="arabic">عربية هندية (١، ٢، ٣)</option><option value="western">إنجليزية (1, 2, 3)</option></select></label>
          <label class="th-field">الصيغة<input type="text" id="pnFmt" value="{n} / {total}"></label>
          <label class="th-field">بداية الترقيم<input type="number" id="pnStart" value="1" min="1"></label>
          <label class="th-field">الحجم (نقطة)<input type="number" id="pnSize" value="11" min="8" max="24"></label>
          <label class="th-field">نطاق الصفحات (فارغ = الكل)<input type="text" id="pnRange" placeholder="الكل"></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">إضافة الترقيم</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const out = await PDF().addPageNumbers(ui.files[0].bytes, {
          position: body.querySelector('#pnPos').value, digits: body.querySelector('#pnDig').value,
          format: body.querySelector('#pnFmt').value, startNumber: body.querySelector('#pnStart').value,
          fontSizePt: body.querySelector('#pnSize').value, rangeSpec: body.querySelector('#pnRange').value,
          signal, onProgress: (c, t) => setProgress((c / t) * 100, `ترقيم صفحة ${c} من ${t}…`)
        });
        const art = P().putArtifact({ name: `${baseName()}_numbered.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم ترقيم الصفحات بنجاح</strong> · الحجم: ${fmtBytes(art.size)}`, art);
      });
      return;
    }

    if (id === 'pdf-watermark') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">نص العلامة المائية (يدعم العربية)<input type="text" id="wmText" value="نسخة للمطالعة — مكتبتنا"></label>
          <label class="th-field">اللون<input type="color" id="wmColor" value="#0a686e"></label>
          <label class="th-field">الشفافية (0.05–0.9)<input type="number" id="wmOp" value="0.22" step="0.05" min="0.05" max="0.9"></label>
          <label class="th-field">الزاوية (درجة)<input type="number" id="wmAng" value="35" min="-90" max="90"></label>
          <label class="th-field">التوزيع<select id="wmTile"><option value="0">واحدة بالوسط</option><option value="1">متكررة على كامل الصفحة</option></select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">تطبيق العلامة المائية</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const out = await PDF().addWatermark(ui.files[0].bytes, {
          text: body.querySelector('#wmText').value, color: body.querySelector('#wmColor').value,
          opacity: body.querySelector('#wmOp').value, angle: body.querySelector('#wmAng').value,
          tile: body.querySelector('#wmTile').value === '1'
        });
        const art = P().putArtifact({ name: `${baseName()}_watermarked.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم إضافة العلامة المائية</strong> · الحجم: ${fmtBytes(art.size)}`, art);
      });
      return;
    }

    if (id === 'pdf-crop') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">قص من الأعلى (%)<input type="number" id="crT" value="5" min="0" max="35"></label>
          <label class="th-field">قص من الأسفل (%)<input type="number" id="crB" value="5" min="0" max="35"></label>
          <label class="th-field">قص من اليمين (%)<input type="number" id="crR" value="5" min="0" max="35"></label>
          <label class="th-field">قص من اليسار (%)<input type="number" id="crL" value="5" min="0" max="35"></label>
          <label class="th-field">الصفحات (فارغ = الكل)<input type="text" id="crRange" placeholder="الكل"></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">تطبيق القص</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const out = await PDF().cropPdf(ui.files[0].bytes, {
          top: body.querySelector('#crT').value, bottom: body.querySelector('#crB').value,
          right: body.querySelector('#crR').value, left: body.querySelector('#crL').value
        }, body.querySelector('#crRange').value);
        const art = P().putArtifact({ name: `${baseName()}_cropped.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم قص الهوامش بنجاح</strong> · الحجم: ${fmtBytes(art.size)}`, art);
      });
      return;
    }

    if (id === 'pdf-sign') {
      const s = ui.sig;
      if (!s.dateText) s.dateText = new Date().toISOString().slice(0, 10);
      const hasFile = Boolean(ui.files[0]);

      body.innerHTML = `
        <div class="th-sig-modes" role="tablist" aria-label="طريقة التوقيع">
          <button type="button" role="tab" class="th-cat-btn" data-sg-mode="draw" aria-selected="${s.mode === 'draw'}">رسم توقيع يدوي</button>
          <button type="button" role="tab" class="th-cat-btn" data-sg-mode="upload" aria-selected="${s.mode === 'upload'}">رفع صورة توقيع</button>
          <button type="button" role="tab" class="th-cat-btn" data-sg-mode="text" aria-selected="${s.mode === 'text'}">توقيع نصي عربي</button>
        </div>

        <div class="th-sig-source" data-sg-pane="draw" ${s.mode === 'draw' ? '' : 'hidden'}>
          <div class="small mute">ارسم توقيعك أدناه بخط اليد (يُحفظ بشفافية PNG دون رفع خارجي):</div>
          <canvas id="sgPad" class="th-sig-pad" width="460" height="150" aria-label="لوحة التوقيع"></canvas>
          <div class="th-actions">
            <label class="small" style="display:inline-flex;align-items:center;gap:6px">لون الحبر <input type="color" id="sgDrawColor" value="${esc(s.color)}" style="min-block-size:32px;inline-size:44px;padding:2px"></label>
            <button type="button" class="ghost" id="sgClear">مسح التوقيع</button>
          </div>
        </div>

        <div class="th-sig-source" data-sg-pane="upload" ${s.mode === 'upload' ? '' : 'hidden'}>
          <div class="small mute">اختر صورة توقيع (PNG شفافة مفضَّلة، كما يُدعم JPG وWebP وGIF وBMP) — تُحفظ الشفافية محلياً بالكامل:</div>
          <div class="th-actions">
            <button type="button" class="pri" id="sgPickImg">اختيار صورة التوقيع</button>
            <input type="file" id="sgImgInput" accept=".png,.jpg,.jpeg,.webp,.gif,.bmp,image/png,image/jpeg,image/webp,image/gif,image/bmp" hidden>
            ${s.uploadedBytes ? `<button type="button" class="ghost" id="sgRemoveImg">إزالة الصورة</button>` : ''}
          </div>
          ${s.uploadedError ? `<div class="th-result-err" role="alert">${esc(s.uploadedError)}</div>` : ''}
          ${s.uploadedPreviewUrl ? `
            <div class="th-sig-upload-preview">
              <div class="th-checker-box"><img src="${s.uploadedPreviewUrl}" alt="معاينة صورة التوقيع"></div>
              <div class="small">
                <strong>${esc(s.uploadedName)}</strong><br>
                <span class="mute"><bdi dir="ltr">${fmtBytes(s.uploadedSize)}</bdi>${s.uploadedWidth ? ` · <bdi dir="ltr">${fmtNum(s.uploadedWidth)}×${fmtNum(s.uploadedHeight)} px</bdi>` : ''}</span>
              </div>
            </div>
          ` : ''}
        </div>

        <div class="th-sig-source" data-sg-pane="text" ${s.mode === 'text' ? '' : 'hidden'}>
          <div class="th-options-grid">
            <label class="th-field">نص التوقيع<input type="text" id="sgText" value="${esc(s.text)}" placeholder="مثال: توقيع معتمد"></label>
            <label class="th-field">لون النص<input type="color" id="sgColor" value="${esc(s.color)}"></label>
          </div>
        </div>

        <div class="th-options-grid">
          <label class="th-field" style="justify-content:center">
            <span style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="sgIncDate" ${s.includeDate ? 'checked' : ''}> إضافة التاريخ أسفل التوقيع</span>
          </label>
          <label class="th-field">التاريخ<input type="date" id="sgDateVal" value="${esc(s.dateText)}" ${s.includeDate ? '' : 'disabled'}></label>
          <label class="th-field">بادئة التاريخ (اختياري)<input type="text" id="sgDatePrefix" value="${esc(s.datePrefix)}" placeholder="مثال: التاريخ:" ${s.includeDate ? '' : 'disabled'}></label>
          <label class="th-field">أرقام التاريخ<select id="sgDateDigits" ${s.includeDate ? '' : 'disabled'}><option value="western" ${s.dateDigits === 'western' ? 'selected' : ''}>1234 (إنجليزية)</option><option value="arabic" ${s.dateDigits === 'arabic' ? 'selected' : ''}>١٢٣٤ (عربية)</option></select></label>
        </div>

        <div class="th-sig-layout">
          <div class="th-sig-controls">
            <div class="th-options-grid">
              <label class="th-field">رقم الصفحة ${s.totalPages > 1 ? `(من ${fmtNum(s.totalPages)})` : ''}
                <div style="display:flex;gap:6px;align-items:center">
                  <button type="button" class="ghost" id="sgPrevPage" ${!hasFile || s.page <= 1 ? 'disabled' : ''} style="min-block-size:36px;padding:4px 10px">السابقة</button>
                  <input type="number" id="sgPage" value="${s.page}" min="1" max="${Math.max(1, s.totalPages)}" style="width:76px;text-align:center">
                  <button type="button" class="ghost" id="sgNextPage" ${!hasFile || s.page >= s.totalPages ? 'disabled' : ''} style="min-block-size:36px;padding:4px 10px">التالية</button>
                </div>
              </label>
              <label class="th-field">الموضع الأفقي X: <span id="sgXLbl">${s.xPct}%</span><input type="range" id="sgX" value="${s.xPct}" min="5" max="95" step="1"></label>
              <label class="th-field">الموضع العمودي Y: <span id="sgYLbl">${s.yPct}%</span><input type="range" id="sgY" value="${s.yPct}" min="5" max="95" step="1"></label>
              <label class="th-field">حجم / عرض التوقيع: <span id="sgWLbl">${s.widthPct}%</span><input type="range" id="sgW" value="${s.widthPct}" min="8" max="60" step="1"></label>
            </div>
            <div class="small mute">يمكنك أيضاً النقر أو السحب مباشرة فوق معاينة الصفحة لتحديد موقع التوقيع بدقة.</div>
            <div class="th-actions">
              <button type="button" class="pri" id="thRun">توليد وحفظ PDF الموقّع</button>
            </div>
          </div>

          <div class="th-sig-preview-pane">
            <div class="small" style="font-weight:700;margin-bottom:6px">معاينة حية قبل التصدير ${hasFile ? `— صفحة ${fmtNum(s.page)} من ${fmtNum(s.totalPages)}` : ''}</div>
            ${!hasFile ? `<div class="th-sig-empty">اختر ملف PDF من الأعلى لعرض معاينة الصفحة ووضع التوقيع تفاعلياً.</div>`
              : s.previewError ? `<div class="th-result-err" role="alert">${esc(s.previewError)}</div>`
              : s.previewLoading ? `<div class="th-sig-empty">جارٍ تصيير معاينة الصفحة محلياً…</div>`
              : s.preview ? `
                <div class="th-sig-stage" id="sgStage" dir="ltr" aria-label="معاينة صفحة PDF التفاعلية">
                  <img class="th-sig-page-img" id="sgPageImg" src="${s.preview.dataUrl}" alt="معاينة صفحة ${s.preview.page}" draggable="false">
                  <div class="th-sig-overlay" id="sgOverlay" style="left:${s.xPct}%;top:${s.yPct}%;width:${s.widthPct}%">
                    <div id="sgOverlayContent" class="th-sig-overlay-content"></div>
                    <div id="sgOverlayDate" class="th-sig-overlay-date" hidden></div>
                  </div>
                </div>
              ` : `<div class="th-sig-empty">جارٍ تجهيز معاينة الصفحة…</div>`}
          </div>
        </div>
      `;

      const updateOverlayPreview = () => {
        const ov = body.querySelector('#sgOverlay');
        if (!ov) return;
        ov.style.left = `${s.xPct}%`;
        ov.style.top = `${s.yPct}%`;
        ov.style.width = `${s.widthPct}%`;
        const contentEl = body.querySelector('#sgOverlayContent');
        if (contentEl) {
          if (s.mode === 'upload' && s.uploadedPreviewUrl) {
            contentEl.innerHTML = `<img src="${s.uploadedPreviewUrl}" alt="توقيع" draggable="false">`;
          } else if (s.mode === 'draw' && s.hasDraw && s.drawDataUrl) {
            contentEl.innerHTML = `<img src="${s.drawDataUrl}" alt="توقيع مرسوم" draggable="false">`;
          } else if (s.mode === 'text' && s.text.trim()) {
            contentEl.innerHTML = `<span class="th-sig-txt-prev" style="color:${esc(s.color)}">${esc(s.text)}</span>`;
          } else {
            contentEl.innerHTML = `<span class="th-sig-placeholder">موضع التوقيع</span>`;
          }
        }
        const dateEl = body.querySelector('#sgOverlayDate');
        if (dateEl) {
          if (s.includeDate) {
            const fmtD = PDF()?.formatSignDate ? PDF().formatSignDate(s.dateText, s.dateDigits, s.datePrefix) : s.dateText;
            dateEl.textContent = fmtD;
            dateEl.hidden = !fmtD;
          } else {
            dateEl.hidden = true;
          }
        }
      };

      // Mode switch tabs
      body.querySelectorAll('[data-sg-mode]').forEach(btn => {
        btn.onclick = () => {
          s.mode = btn.dataset.sgMode;
          body.querySelectorAll('[data-sg-mode]').forEach(b => b.setAttribute('aria-selected', String(b === btn)));
          body.querySelectorAll('[data-sg-pane]').forEach(p => { p.hidden = p.dataset.sgPane !== s.mode; });
          updateOverlayPreview();
        };
      });

      // Drawing canvas setup & restoration
      const pad = body.querySelector('#sgPad');
      if (pad) {
        const ctx = pad.getContext('2d');
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (s.drawDataUrl) {
          const prevImg = new Image();
          prevImg.onload = () => ctx.drawImage(prevImg, 0, 0, pad.width, pad.height);
          prevImg.src = s.drawDataUrl;
        }
        let drawing = false;
        const pt = (e) => {
          const r = pad.getBoundingClientRect();
          const src = e.touches ? e.touches[0] : e;
          return { x: (src.clientX - r.left) * (pad.width / r.width), y: (src.clientY - r.top) * (pad.height / r.height) };
        };
        pad.addEventListener('pointerdown', (e) => {
          drawing = true;
          s.hasDraw = true;
          ctx.strokeStyle = s.color;
          const p = pt(e);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x + 0.1, p.y + 0.1);
          ctx.stroke();
          pad.setPointerCapture?.(e.pointerId);
        });
        pad.addEventListener('pointermove', (e) => {
          if (!drawing) return;
          const p = pt(e);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        });
        const endStroke = () => {
          if (!drawing) return;
          drawing = false;
          s.drawDataUrl = pad.toDataURL('image/png');
          updateOverlayPreview();
        };
        pad.addEventListener('pointerup', endStroke);
        pad.addEventListener('pointercancel', endStroke);
        body.querySelector('#sgDrawColor')?.addEventListener('input', (e) => { s.color = e.target.value; ctx.strokeStyle = s.color; });
        body.querySelector('#sgClear')?.addEventListener('click', () => {
          ctx.clearRect(0, 0, pad.width, pad.height);
          s.hasDraw = false;
          s.drawDataUrl = '';
          updateOverlayPreview();
        });
      }

      // Image upload handling with magic-bytes & dimension validation
      const imgInput = body.querySelector('#sgImgInput');
      body.querySelector('#sgPickImg')?.addEventListener('click', () => imgInput?.click());
      body.querySelector('#sgRemoveImg')?.addEventListener('click', () => {
        if (s.uploadedPreviewUrl) { try { URL.revokeObjectURL(s.uploadedPreviewUrl); } catch (_) {} }
        s.uploadedBytes = null; s.uploadedName = ''; s.uploadedSize = 0; s.uploadedMime = '';
        s.uploadedPreviewUrl = ''; s.uploadedWidth = 0; s.uploadedHeight = 0; s.uploadedError = '';
        render();
      });
      imgInput?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        s.uploadedError = '';
        try {
          const allowedExt = /\.(png|jpe?g|webp|gif|bmp)$/i;
          if (!allowedExt.test(f.name) && !/^image\/(png|jpeg|webp|gif|bmp)$/i.test(f.type || '')) {
            throw new Error('صيغة الصورة غير مدعومة. اختر PNG أو JPG أو WebP أو GIF أو BMP.');
          }
          const u8 = new Uint8Array(await f.arrayBuffer());
          if (!u8.byteLength) throw new Error('ملف الصورة فارغ.');
          const chk = P().verifyMagicBytes(u8, f.name);
          if (!chk.ok && chk.reason === 'EXECUTABLE_BLOCKED') {
            throw new Error('تم رفض الملف لأسباب أمنية.');
          }
          const blob = new Blob([u8], { type: f.type || 'image/png' });
          const objUrl = URL.createObjectURL(blob);
          const dims = await new Promise((resolve, reject) => {
            const im = new Image();
            im.onload = () => resolve({ w: im.naturalWidth, h: im.naturalHeight });
            im.onerror = () => reject(new Error('تعذر فك ترميز الصورة — قد يكون الملف تالفاً.'));
            im.src = objUrl;
          });
          if (!dims.w || !dims.h) {
            URL.revokeObjectURL(objUrl);
            throw new Error('أبعاد الصورة غير صالحة.');
          }
          if (s.uploadedPreviewUrl) { try { URL.revokeObjectURL(s.uploadedPreviewUrl); } catch (_) {} }
          s.uploadedBytes = u8;
          s.uploadedName = P().sanitizeFileName(f.name);
          s.uploadedSize = u8.byteLength;
          s.uploadedMime = f.type || 'image/png';
          s.uploadedPreviewUrl = objUrl;
          s.uploadedWidth = dims.w;
          s.uploadedHeight = dims.h;
          s.mode = 'upload';
          render();
        } catch (err) {
          s.uploadedError = err?.message || String(err);
          render();
        }
      });

      // Text & date controls
      body.querySelector('#sgText')?.addEventListener('input', (e) => { s.text = e.target.value; updateOverlayPreview(); });
      body.querySelector('#sgColor')?.addEventListener('input', (e) => { s.color = e.target.value; updateOverlayPreview(); });
      body.querySelector('#sgIncDate')?.addEventListener('change', (e) => {
        s.includeDate = e.target.checked;
        ['#sgDateVal', '#sgDatePrefix', '#sgDateDigits'].forEach(sel => {
          const el = body.querySelector(sel);
          if (el) el.disabled = !s.includeDate;
        });
        updateOverlayPreview();
      });
      body.querySelector('#sgDateVal')?.addEventListener('input', (e) => { s.dateText = e.target.value; updateOverlayPreview(); });
      body.querySelector('#sgDatePrefix')?.addEventListener('input', (e) => { s.datePrefix = e.target.value; updateOverlayPreview(); });
      body.querySelector('#sgDateDigits')?.addEventListener('change', (e) => { s.dateDigits = e.target.value; updateOverlayPreview(); });

      // Position & size sliders
      const xIn = body.querySelector('#sgX'), yIn = body.querySelector('#sgY'), wIn = body.querySelector('#sgW');
      const syncSliders = () => {
        if (xIn) xIn.value = String(s.xPct);
        if (yIn) yIn.value = String(s.yPct);
        if (wIn) wIn.value = String(s.widthPct);
        const xl = body.querySelector('#sgXLbl'); if (xl) xl.textContent = `${s.xPct}%`;
        const yl = body.querySelector('#sgYLbl'); if (yl) yl.textContent = `${s.yPct}%`;
        const wl = body.querySelector('#sgWLbl'); if (wl) wl.textContent = `${s.widthPct}%`;
        updateOverlayPreview();
      };
      xIn?.addEventListener('input', (e) => { s.xPct = Number(e.target.value); syncSliders(); });
      yIn?.addEventListener('input', (e) => { s.yPct = Number(e.target.value); syncSliders(); });
      wIn?.addEventListener('input', (e) => { s.widthPct = Number(e.target.value); syncSliders(); });

      // Page navigation & auto preview loader
      const loadSigPagePreview = async (pageNo) => {
        if (!ui.files[0] || s.previewLoading) return;
        s.previewLoading = true;
        s.previewError = '';
        s.page = Math.max(1, Number(pageNo) || 1);
        try {
          const pv = await PDF().renderPdfPagePreview(ui.files[0].bytes, s.page, { maxWidth: 680 });
          s.preview = pv;
          s.page = pv.page;
          s.totalPages = pv.totalPages;
        } catch (err) {
          const msg = String(err?.message || err);
          s.preview = null;
          s.previewError = /password|encrypt/i.test(msg)
            ? 'هذا الملف محمي بكلمة مرور ولا يمكن معاينته أو توقيعه قبل فك حمايته.'
            : 'تعذر قراءة ملف PDF للمعاينة — تأكد من سلامة الملف.';
        } finally {
          s.previewLoading = false;
          if (ui.activeToolId === 'pdf-sign') render();
        }
      };

      if (hasFile && !s.preview && !s.previewError && !s.previewLoading) {
        loadSigPagePreview(s.page);
      }
      body.querySelector('#sgPrevPage')?.addEventListener('click', () => loadSigPagePreview(s.page - 1));
      body.querySelector('#sgNextPage')?.addEventListener('click', () => loadSigPagePreview(s.page + 1));
      body.querySelector('#sgPage')?.addEventListener('change', (e) => {
        const next = Math.max(1, Math.min(s.totalPages || 1, Math.floor(Number(e.target.value) || 1)));
        loadSigPagePreview(next);
      });

      // Interactive click/drag positioning on live LTR stage
      const stage = body.querySelector('#sgStage');
      if (stage) {
        let dragging = false;
        const moveFromEvent = (e) => {
          const r = stage.getBoundingClientRect();
          const cx = Math.max(0.05, Math.min(0.95, (e.clientX - r.left) / Math.max(1, r.width)));
          const cy = Math.max(0.05, Math.min(0.95, (e.clientY - r.top) / Math.max(1, r.height)));
          s.xPct = Math.round(cx * 100);
          s.yPct = Math.round(cy * 100);
          syncSliders();
        };
        stage.addEventListener('pointerdown', (e) => {
          dragging = true;
          stage.setPointerCapture?.(e.pointerId);
          moveFromEvent(e);
        });
        stage.addEventListener('pointermove', (e) => { if (dragging) moveFromEvent(e); });
        stage.addEventListener('pointerup', () => { dragging = false; });
        stage.addEventListener('pointercancel', () => { dragging = false; });
      }

      updateOverlayPreview();

      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً من الأعلى.');
        const opts = {
          page: s.page,
          xPct: s.xPct / 100,
          yPct: s.yPct / 100,
          widthPct: s.widthPct,
          color: s.color,
          includeDate: s.includeDate,
          dateText: s.dateText,
          dateDigits: s.dateDigits,
          datePrefix: s.datePrefix
        };
        if (s.mode === 'upload') {
          if (!s.uploadedBytes) throw new Error('اختر صورة توقيع صالحة أولاً.');
          opts.sigImageBytes = s.uploadedBytes;
          opts.sigImageName = s.uploadedName || 'signature.png';
        } else if (s.mode === 'draw') {
          if (!s.hasDraw || !s.drawDataUrl) throw new Error('ارسم توقيعك على اللوحة أولاً أو اختر وضع صورة / نص.');
          opts.sigDataUrl = s.drawDataUrl;
        } else {
          if (!s.text.trim()) throw new Error('أدخل نص التوقيع أولاً.');
          opts.text = s.text.trim();
        }
        setProgress(35, 'جارٍ دمج التوقيع محلياً في PDF…');
        const out = await PDF().signPdf(ui.files[0].bytes, opts);
        setProgress(80, 'جارٍ إنشاء معاينة المستند الموقّع…');
        const art = P().putArtifact({ name: `${baseName()}_signed.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `ص ${s.page} · ${s.mode === 'upload' ? 'صورة' : (s.mode === 'draw' ? 'رسم' : 'نص')}${s.includeDate ? ' + تاريخ' : ''}` });
        let outPreviewHtml = '';
        try {
          const pv = await PDF().renderPdfPagePreview(out, s.page, { maxWidth: 520 });
          outPreviewHtml = `<div class="th-sig-out-preview"><div class="small mute">معاينة الصفحة الموقّعة بعد التوليد (صفحة ${fmtNum(pv.page)} من ${fmtNum(pv.totalPages)}):</div><img src="${pv.dataUrl}" alt="معاينة PDF الموقّع"></div>`;
        } catch (_) {
          outPreviewHtml = '<div class="small mute">تم إنشاء PDF الموقّع بنجاح (تعذر تصيير المعاينة، يمكنك تنزيل الملف مباشرة).</div>';
        }
        showResult(`<strong>تم توقيع الصفحة ${fmtNum(s.page)} محلياً بنجاح</strong> · الحجم: <bdi dir="ltr">${fmtBytes(art.size)}</bdi>${outPreviewHtml}`, art);
      });
      return;
    }

    if (id === 'pdf-overlay') {
      body.innerHTML = `
        <p class="small mute">أضف ملفَّين PDF: الأول هو المستند الأساسي، والثاني هو الترويسة أو الخلفية.</p>
        <div class="th-options-grid">
          <label class="th-field">وضع الدمج<select id="ovMode"><option value="background">وضع الثاني كخلفية</option><option value="foreground">وضع الثاني كطبقة فوقية</option></select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">تراكب الملفَّين</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        if (ui.files.length < 2) throw new Error('أضف ملفّي PDF (الأساسي + القالب).');
        const out = await PDF().overlayPdf(ui.files[0].bytes, ui.files[1].bytes, body.querySelector('#ovMode').value);
        const art = P().putArtifact({ name: `${baseName()}_overlay.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم تراكب الطبقتين بنجاح</strong> · الحجم: ${fmtBytes(art.size)}`, art);
      });
      return;
    }

    if (id === 'photo-collage') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">عدد الأعمدة<select id="clCols"><option value="2">عمودان (2)</option><option value="3">3 أعمدة</option><option value="1">عمود واحد</option><option value="4">4 أعمدة</option></select></label>
          <label class="th-field">عنوان اللوحة (اختياري)<input type="text" id="clTitle" placeholder="لوحة صور"></label>
          <label class="th-field">صيغة التصدير<select id="clOut"><option value="pdf">PDF</option><option value="png">صورة PNG</option></select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">إنشاء اللوحة</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        if (!ui.files.length) throw new Error('أضف صورة واحدة على الأقل.');
        const res = await PDF().createPhotoCollage(ui.files, {
          cols: body.querySelector('#clCols').value, title: body.querySelector('#clTitle').value,
          asPdf: body.querySelector('#clOut').value === 'pdf'
        });
        const art = P().putArtifact({ name: `collage.${res.ext}`, mime: res.mime, bytes: res.bytes, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم إنشاء اللوحة</strong><br><img src="${res.previewUrl}" style="max-width:100%;max-height:280px;border-radius:10px;border:1px solid var(--line)">`, art);
      });
      return;
    }

    if (id === 'pdf-compress') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">مستوى الضغط<select id="cpLvl"><option value="basic">أساسي (بنيوي بدون فقدان نص)</option><option value="balanced" selected>متوازن (تصيير وضغط صور 72%)</option><option value="strong">قوي (أصغر حجم 52%)</option></select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">ضغط PDF</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const res = await PDF().compressPdf(ui.files[0].bytes, body.querySelector('#cpLvl').value, {
          signal, onProgress: (c, t) => setProgress((c / t) * 100, `ضغط صفحة ${c} من ${t}…`)
        });
        const diffPct = res.origSize ? Math.round(((res.origSize - res.newSize) / res.origSize) * 100) : 0;
        const art = P().putArtifact({ name: `${baseName()}_compressed.pdf`, mime: 'application/pdf', bytes: res.bytes, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `توفير ${diffPct}%` });
        showResult(`<strong>نتيجة الضغط:</strong> ${fmtBytes(res.origSize)} ← ${fmtBytes(res.newSize)} (${diffPct >= 0 ? `توفير ${diffPct}%` : `زيادة ${Math.abs(diffPct)}% — الملف الأصلي مضغوط بالفعل`})`, art);
      });
      return;
    }

    if (id === 'pdf-grayscale') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">التباين<input type="number" id="gsCon" value="1.15" step="0.05" min="0.7" max="1.9"></label>
          <label class="th-field">الدقة<select id="gsSc"><option value="1.2">متوسطة</option><option value="1.5" selected>عالية</option><option value="2.0">طباعية</option></select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">تحويل إلى تدرج رمادي</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const out = await PDF().grayscalePdf(ui.files[0].bytes, {
          contrast: body.querySelector('#gsCon').value, scale: body.querySelector('#gsSc').value,
          signal, onProgress: (c, t) => setProgress((c / t) * 100, `تحويل صفحة ${c} من ${t}…`)
        });
        const art = P().putArtifact({ name: `${baseName()}_grayscale.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم التحويل إلى التدرج الرمادي</strong> · الحجم: ${fmtBytes(art.size)}`, art);
      });
      return;
    }

    if (id === 'pdf-repair') {
      body.innerHTML = `<div class="th-actions"><button type="button" class="pri" id="thRun">محاولة إصلاح وإعادة بناء PDF</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const res = await PDF().repairPdf(ui.files[0].bytes);
        const art = P().putArtifact({ name: `${baseName()}_repaired.pdf`, mime: 'application/pdf', bytes: res.bytes, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `${res.pageCount} صفحة` });
        showResult(`<strong>أُعيد بناء الملف بنجاح</strong> · عدد الصفحات المستعادة: ${fmtNum(res.pageCount)}`, art);
      });
      return;
    }

    if (id === 'pdf-booklet') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">اتجاه تجليد الكُتيّب<select id="bkRtl"><option value="1">عربي (يمين ← يسار)</option><option value="0">لاتيني (يسار ← يمين)</option></select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">إنشاء كُتيّب للطباعة المزدوجة</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const out = await PDF().makeBookletPdf(ui.files[0].bytes, body.querySelector('#bkRtl').value === '1');
        const art = P().putArtifact({ name: `${baseName()}_booklet.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم تجهيز الكُتيّب</strong> · اطبعه على الوجهين (Flip on short edge) ثم اطوه من المنتصف.`, art);
      });
      return;
    }

    if (id === 'pdf-posterize') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">رقم الصفحة المراد تكبيرها<input type="number" id="pzPage" value="1" min="1"></label>
          <label class="th-field">أعمدة A4<input type="number" id="pzCols" value="2" min="1" max="5"></label>
          <label class="th-field">صفوف A4<input type="number" id="pzRows" value="2" min="1" max="5"></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">تقسيم الصفحة إلى أوراق A4</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const out = await PDF().posterizePdf(ui.files[0].bytes, body.querySelector('#pzPage').value, body.querySelector('#pzCols').value, body.querySelector('#pzRows').value);
        const art = P().putArtifact({ name: `${baseName()}_poster.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم تقسيم الصفحة إلى ملصق جاهز للطباعة</strong>`, art);
      });
      return;
    }

    if (id === 'scan-deskew') {
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">الكشف<select id="dkAuto"><option value="1">كشف الزاوية تلقائياً</option><option value="0">زاوية يدوية</option></select></label>
          <label class="th-field">الزاوية اليدوية (درجة)<input type="number" id="dkAng" value="0" step="0.5" min="-15" max="15"></label>
          <label class="th-field">تحسين التباين للنص<select id="dkEnh"><option value="1">نعم</option><option value="0">لا</option></select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">تعديل الميل</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر صورة صفحة ممسوحة ضوئياً.');
        let imgBytes = ui.files[0].bytes;
        if (ui.files[0].name.toLowerCase().endsWith('.pdf')) {
          const rendered = await PDF().pdfToImages(imgBytes, { format: 'png', scale: 1.8, rangeSpec: '1' });
          imgBytes = rendered.bytes;
        }
        const res = await PDF().deskewImage(imgBytes, ui.files[0].name, {
          autoAngle: body.querySelector('#dkAuto').value === '1',
          angle: body.querySelector('#dkAng').value,
          enhanceContrast: body.querySelector('#dkEnh').value === '1'
        });
        const art = P().putArtifact({ name: `${baseName()}_deskewed.png`, mime: 'image/png', bytes: res.png, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `زاوية ${res.angle}°` });
        showResult(`<strong>تم تعديل الميل بزاوية ${res.angle}°</strong><br><img src="${res.previewUrl}" style="max-width:100%;max-height:300px;border-radius:10px;border:1px solid var(--line)">`, art);
      });
      return;
    }

    if (id === 'pdf-redact') {
      body.innerHTML = `
        <p class="small mute">اسحب بالفأرة/الإصبع فوق المناطق الحساسة لطمسها؛ تُحوَّل الصفحات المتأثرة إلى صورة غير قابلة للاسترجاع.</p>
        <div class="th-actions">
          <button type="button" id="rdLoad">تحميل معاينة الصفحة</button>
          <label class="small">صفحة <input type="number" id="rdPage" value="${ui.redactPage}" min="1" style="width:68px;padding:4px 8px"></label>
          <button type="button" class="ghost" id="rdClear">مسح مربعات الصفحة</button>
          <button type="button" class="pri" id="thRun">تطبيق الطمس الدائم</button>
        </div>
        <div class="th-redact-wrap"><canvas id="rdCanvas" class="th-redact-canvas" width="520" height="720"></canvas></div>`;
      const cv = body.querySelector('#rdCanvas');
      const ctx = cv.getContext('2d');
      let bgImg = null, startPt = null;
      const drawOverlay = () => {
        ctx.clearRect(0, 0, cv.width, cv.height);
        if (bgImg) ctx.drawImage(bgImg, 0, 0, cv.width, cv.height);
        ctx.fillStyle = 'rgba(0,0,0,0.85)';
        for (const r of (ui.redactRects[ui.redactPage] || [])) {
          ctx.fillRect(r.x * cv.width, r.y * cv.height, r.w * cv.width, r.h * cv.height);
        }
      };
      body.querySelector('#rdLoad').onclick = async () => {
        if (!ui.files[0]) { showError('اختر ملف PDF أولاً.'); return; }
        try {
          ui.redactPage = Math.max(1, Number(body.querySelector('#rdPage').value) || 1);
          const th = await PDF().renderPageThumbnails(ui.files[0].bytes, { maxPages: ui.redactPage, width: 320 });
          const item = th[th.length - 1];
          if (!item) { showError('تعذر تحميل الصفحة المطلوبة.'); return; }
          ui.redactTotalPages = item.totalPages;
          const img = new Image();
          img.onload = () => { bgImg = img; cv.width = img.width; cv.height = img.height; drawOverlay(); };
          img.onerror = () => showError('تعذر عرض معاينة الصفحة.');
          img.src = item.dataUrl;
        } catch (e) {
          showError('تعذر معاينة الصفحة: ' + (e?.message || e));
        }
      };
      const getPt = (e) => { const r = cv.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; };
      cv.addEventListener('pointerdown', (e) => { startPt = getPt(e); cv.setPointerCapture?.(e.pointerId); });
      cv.addEventListener('pointerup', (e) => {
        if (!startPt) return;
        const end = getPt(e);
        const x = Math.min(startPt.x, end.x), y = Math.min(startPt.y, end.y);
        const w = Math.abs(end.x - startPt.x), h = Math.abs(end.y - startPt.y);
        startPt = null;
        if (w > 0.01 && h > 0.01) {
          if (!ui.redactRects[ui.redactPage]) ui.redactRects[ui.redactPage] = [];
          ui.redactRects[ui.redactPage].push({ x, y, w, h });
          drawOverlay();
        }
      });
      body.querySelector('#rdClear').onclick = () => { ui.redactRects[ui.redactPage] = []; drawOverlay(); };
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const out = await PDF().redactPdfPages(ui.files[0].bytes, ui.redactRects, { signal, onProgress: (c, t) => setProgress((c / t) * 100, `طمس صفحة ${c} من ${t}…`) });
        const art = P().putArtifact({ name: `${baseName()}_redacted.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم الطمس الدائم وحرق الصفحات المتأثرة كصور آمنة.</strong>`, art);
      });
      return;
    }

    if (id === 'pdf-metadata') {
      body.innerHTML = `
        <div class="th-actions"><button type="button" id="mdInspect">قراءة البيانات الحالية</button></div>
        <div class="th-options-grid">
          <label class="th-field">العنوان<input type="text" id="mdTitle"></label>
          <label class="th-field">المؤلف<input type="text" id="mdAuthor"></label>
          <label class="th-field">الموضوع<input type="text" id="mdSubject"></label>
          <label class="th-field">الكلمات المفتاحية (بفاصلة)<input type="text" id="mdKw"></label>
        </div>
        <div class="th-actions">
          <button type="button" class="pri" id="thSave">تحديث وحفظ</button>
          <button type="button" class="danger" id="thStrip">مسح كل البيانات الوصفية</button>
        </div>`;
      body.querySelector('#mdInspect').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const info = await PDF().inspectPdf(ui.files[0].bytes);
        body.querySelector('#mdTitle').value = info.title;
        body.querySelector('#mdAuthor').value = info.author;
        body.querySelector('#mdSubject').value = info.subject;
        body.querySelector('#mdKw').value = info.keywords;
        showResult(`<strong>عدد الصفحات:</strong> ${fmtNum(info.pageCount)} · <strong>الأبعاد (ص١):</strong> ${info.sizes[0] ? `${info.sizes[0].w}×${info.sizes[0].h} pt` : '—'} · <strong>المنشئ:</strong> ${esc(info.creator || '—')}`);
      });
      body.querySelector('#thSave').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const out = await PDF().updateMetadata(ui.files[0].bytes, {
          title: body.querySelector('#mdTitle').value, author: body.querySelector('#mdAuthor').value,
          subject: body.querySelector('#mdSubject').value, keywords: body.querySelector('#mdKw').value
        }, false);
        const art = P().putArtifact({ name: `${baseName()}_meta.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>تم تحديث البيانات الوصفية.</strong>`, art);
      });
      body.querySelector('#thStrip').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const out = await PDF().updateMetadata(ui.files[0].bytes, {}, true);
        const art = P().putArtifact({ name: `${baseName()}_clean.pdf`, mime: 'application/pdf', bytes: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: 'مسح البيانات' });
        showResult(`<strong>تم مسح جميع البيانات الوصفية لحماية الخصوصية.</strong>`, art);
      });
      return;
    }

    if (id === 'pdf-flatten') {
      body.innerHTML = `<div class="th-actions"><button type="button" class="pri" id="thRun">تسطيح حقول النماذج</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const res = await PDF().flattenPdf(ui.files[0].bytes);
        const art = P().putArtifact({ name: `${baseName()}_flat.pdf`, mime: 'application/pdf', bytes: res.bytes, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `${res.fieldCount} حقل` });
        showResult(`<strong>تم التسطيح</strong> · الحقول التفاعلية المثبّتة: ${fmtNum(res.fieldCount)}`, art);
      });
      return;
    }

    if (id === 'pdf-compare') {
      body.innerHTML = `
        <p class="small mute">أضف ملفَّين أعلاه (أو الصق النصَّين أدناه للمقارنة الفورية).</p>
        <div class="th-options-grid">
          <label class="th-field">النص الأول (اختياري)<textarea id="dfA"></textarea></label>
          <label class="th-field">النص الثاني (اختياري)<textarea id="dfB"></textarea></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">مقارنة المستندين</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        let a = body.querySelector('#dfA').value;
        let b = body.querySelector('#dfB').value;
        if (ui.files.length >= 2) {
          const dA = await CONV().extractDocument(ui.files[0].bytes, ui.files[0].name, { signal });
          const dB = await CONV().extractDocument(ui.files[1].bytes, ui.files[1].name, { signal });
          a = dA.pages.map(p => p.text).join('\n');
          b = dB.pages.map(p => p.text).join('\n');
        }
        if (!a && !b) throw new Error('أضف ملفَّين أو الصق النصين للمقارنة.');
        const diff = P().diffLines(a, b);
        const html = diff.ops.slice(0, 400).map(o => `<div class="th-diff-line ${o.type}">${o.type === 'add' ? '+ ' : (o.type === 'remove' ? '- ' : '  ')}${esc(o.text)}</div>`).join('');
        const report = diff.ops.map(o => `${o.type === 'add' ? '+ ' : (o.type === 'remove' ? '- ' : '  ')}${o.text}`).join('\n');
        const art = P().putArtifact({ name: 'comparison_diff.md', mime: 'text/markdown', text: `# تقرير المقارنة (نسبة التشابه ${diff.similarity}%)\n\n\`\`\`diff\n${report}\n\`\`\``, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `تشابه ${diff.similarity}%` });
        showResult(`<strong>نسبة التشابه: ${diff.similarity}%</strong> · مضافة: ${diff.added} · محذوفة: ${diff.removed}<div class="th-diff-box">${html}</div>`, art);
      });
      return;
    }

    if (id === 'pdf-extract-images') {
      body.innerHTML = `<div class="th-actions"><button type="button" class="pri" id="thRun">استخراج الصور المضمّنة</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        if (!ui.files[0]) throw new Error('اختر ملف PDF أولاً.');
        const res = await PDF().extractEmbeddedImages(ui.files[0].bytes, { signal, onProgress: (c, t) => setProgress((c / t) * 100, `فحص صفحة ${c} من ${t}…`) });
        if (!res.count) { showResult('لم يُعثر على صور مضمّنة منفصلة في هذا المستند.'); return; }
        const art = P().putArtifact({ name: `${baseName()}_embedded_images.zip`, mime: 'application/zip', bytes: res.zipBytes, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `${res.count} صورة` });
        const grid = `<div class="th-thumb-grid">${res.previews.map(p => `<div class="th-thumb-card"><img src="${p.dataUrl}" alt="${esc(p.name)}"><span>ص ${p.page} (${p.width}×${p.height})</span></div>`).join('')}</div>`;
        showResult(`<strong>تم استخراج ${fmtNum(res.count)} صورة</strong>${grid}`, art);
      });
      return;
    }

    if (id === 'ocr-bridge') {
      const ocrApi = root.MaktabatunaOcr;
      const docModel = root.MaktabatunaDocModel;
      const nativeBridge = root.MaktabatunaAndroidBridge?.ocr;
      const nativeOk = Boolean(ocrApi?.isNativeAvailable?.() && nativeBridge?.isAvailable?.());
      const st = ui.ocr;
      const hasDocModel = Boolean(docModel && typeof docModel.buildPageDocument === 'function');
      const books = Array.isArray(root.S?.booksArr) ? root.S.booksArr : [];

      const renderOcrDocTab = () => {
        const doc = st.doc;
        if (!doc) return '<div class="small mute">أدخل نصاً أو استورد ملفاً ثم اضغط «تحليل بنية الصفحة (v3)» لعرض النتائج المنظمة والجداول والحواشي والنص الخام المحفوظ.</div>';
        if (st.tab === 'structured') {
          return `<div class="th-ocr-structured">${docModel.renderDocumentAs(doc, 'html')}</div>`;
        }
        if (st.tab === 'tables') {
          const tables = Array.isArray(doc.tables) ? doc.tables : [];
          const fns = (doc.elements || []).filter(e => e.type === 'footnote');
          const margins = (doc.elements || []).filter(e => e.type === 'marginal_note');
          const tblHtml = tables.length ? tables.map(t => `
            <div class="th-ocr-block">
              <div class="small"><strong>جدول ${esc(t.tableId)}</strong> · ${fmtNum(t.rows)} صف × ${fmtNum(t.cols)} عمود · ثقة: ${Math.round((t.confidence || 0) * 100)}% ${t.reviewNeeded ? '· <span class="th-status-txt warn">يحتاج مراجعة</span>' : '· <span class="th-status-txt ok">جاهز</span>'}</div>
              <div class="th-table-wrap">${t.html || ''}</div>
            </div>
          `).join('') : '<div class="small mute">لم تُكتشف جداول في هذه الصفحة.</div>';
          const fnHtml = fns.length ? fns.map((f, i) => `
            <div class="th-item-row"><div><strong>[${esc(f.footnoteNo || f.label || (i + 1))}]</strong> ${esc(f.text)}<div class="small mute">الحالة: ${esc(f.linkStatus || 'غير مرتبط')} · ثقة: ${Math.round((f.confidence || 0) * 100)}%</div></div></div>
          `).join('') : '<div class="small mute">لم تُكتشف حواشٍ سفلية.</div>';
          const mgHtml = margins.length ? margins.map(m => `<div class="th-item-row"><div>${esc(m.text)}</div></div>`).join('') : '';
          return `<div class="th-list-stack"><h4>الجداول المكتشفة (${fmtNum(tables.length)})</h4>${tblHtml}<h4>الحواشي السفلية (${fmtNum(fns.length)})</h4>${fnHtml}${mgHtml ? `<h4>الهوامش الجانبية (${fmtNum(margins.length)})</h4>${mgHtml}` : ''}</div>`;
        }
        if (st.tab === 'elements') {
          const counts = {};
          for (const el of (doc.elements || [])) counts[el.type] = (counts[el.type] || 0) + 1;
          const labels = docModel.ELEMENT_LABELS_AR || {};
          const ttsSafe = typeof docModel.buildTtsSafeBodyText === 'function' ? docModel.buildTtsSafeBodyText(doc) : '';
          const warns = Array.isArray(doc.warnings) ? doc.warnings : [];
          return `
            <div class="th-stats-grid">
              <div class="th-stat-box"><strong>${fmtNum((doc.elements || []).length)}</strong><span>عناصر</span></div>
              <div class="th-stat-box"><strong>${fmtNum((doc.tables || []).length)}</strong><span>جداول</span></div>
              <div class="th-stat-box"><strong>${fmtNum((doc.relations || []).length)}</strong><span>علاقات ربط</span></div>
              <div class="th-stat-box"><strong>${fmtNum((doc.figures || []).length)}</strong><span>أشكال</span></div>
            </div>
            <div class="th-list-stack">
              <div class="small"><strong>توزيع العناصر:</strong> ${Object.entries(counts).map(([k, v]) => `${esc(labels[k] || k)}: ${fmtNum(v)}`).join(' · ') || '—'}</div>
              ${warns.length ? `<div class="th-meta-warn small"><strong>تنبيهات:</strong> ${warns.map(w => esc(typeof w === 'string' ? w : (w.message || w.code || JSON.stringify(w)))).join(' · ')}</div>` : ''}
              <div class="small"><strong>معاينة المتن الآمن للقراءة الصوتية (TTS — دون الحواشي):</strong></div>
              <pre class="th-preview-pre">${esc(ttsSafe || 'لا يوجد متن مستخلص.')}</pre>
            </div>
          `;
        }
        if (st.tab === 'raw') {
          return `
            <div class="small mute">النص الخام الأصلي محفوظ كما ورد تماماً ولا تستبدله نتائج التحليل البنيوي:</div>
            <pre class="th-preview-pre" id="ocrRawBox">${esc(st.preservedRaw || doc.rawText || '')}</pre>
          `;
        }
        return `
          <div class="small mute">صدّر نتيجة الصفحة بصيغ متعددة دون المساس بالنص الخام الأصلي:</div>
          <div class="th-actions">
            <button type="button" class="pri" data-ocr-exp="text">تصدير نص (TXT)</button>
            <button type="button" data-ocr-exp="markdown">تصدير Markdown</button>
            <button type="button" data-ocr-exp="html">تصدير HTML</button>
            <button type="button" data-ocr-exp="json">تصدير JSON</button>
            <button type="button" class="ghost" data-ocr-exp="raw">تصدير النص الخام</button>
          </div>
        `;
      };

      body.innerHTML = `
        <div class="th-ocr-env ${nativeOk ? 'is-native' : 'is-web'}">
          <strong>${nativeOk ? 'بيئة Android الأصلية — Waraqa v1 INT8 نشط' : 'بيئة المتصفح (Web) — التعرف البصري على الصور غير متاح هنا'}</strong>
          <div class="small">
            ${nativeOk
              ? 'يمكنك تشغيل طابور OCR المحلي (ONNX + SQLite/FTS5)، وإدارة المهام، وتحليل التخطيط وتصدير الصفحات.'
              : 'التعرف البصري على الصور الممسوحة (Waraqa v1 INT8 ONNX + طابور SQLite/FTS5) يعمل داخل تطبيق Android فقط. المتاح هنا فعلياً في المتصفح: تحليل تخطيط الصفحة والجداول والحواشي (Document Intelligence v3)، استيراد نصوص/ملفات JSON أو طبقة نص PDF، المراجعة المنظمة، والتصدير دون تعديل النص الخام.'}
          </div>
          <div class="th-actions">
            <button type="button" id="ocrOpenCfg">إعدادات OCR في الضبط</button>
            <button type="button" id="ocrGoLib">فتح المكتبة</button>
          </div>
        </div>

        <section class="th-ocr-panel">
          <div class="th-sec-title">١) وظائف محرك Android الأصلي (Waraqa OCR) ${nativeOk ? '— متاحة' : '— Android فقط'}</div>
          <div class="th-actions">
            <button type="button" data-ocr-native="status" ${nativeOk ? '' : 'disabled'}>الحالة</button>
            <button type="button" data-ocr-native="model" ${nativeOk ? '' : 'disabled'}>معلومات النموذج</button>
            <button type="button" data-ocr-native="storage" ${nativeOk ? '' : 'disabled'}>التخزين</button>
            <button type="button" data-ocr-native="diag" ${nativeOk ? '' : 'disabled'}>التشخيص</button>
            <button type="button" data-ocr-native="pause" ${nativeOk ? '' : 'disabled'}>إيقاف مؤقت</button>
            <button type="button" data-ocr-native="resume" ${nativeOk ? '' : 'disabled'}>استئناف</button>
            <button type="button" data-ocr-native="retry" ${nativeOk ? '' : 'disabled'}>إعادة المحاولة للفاشلة</button>
            <button type="button" data-ocr-native="cancelLow" ${nativeOk ? '' : 'disabled'}>إلغاء منخفضة الأولوية</button>
          </div>
          ${nativeOk ? `
            <div class="th-options-grid">
              <label class="th-field">معرّف الكتاب<select id="ocrBookSel"><option value="">— اختر كتاباً —</option>${books.map(m => `<option value="${esc(m.key)}" ${st.nativeBookKey === m.key ? 'selected' : ''}>${esc(typeof root.bookTitle === 'function' ? root.bookTitle(m) : (m.title || m.key))}</option>`).join('')}</select></label>
              <label class="th-field">بحث داخل نصوص OCR (FTS5)<input type="search" id="ocrNatQ" placeholder="عبارة بحث…"></label>
            </div>
            <div class="th-actions">
              <button type="button" id="ocrBookSum">ملخص الكتاب</button>
              <button type="button" id="ocrNatSearch">بحث FTS5</button>
              <button type="button" id="ocrBookExport">تصدير الكتاب</button>
            </div>
          ` : ''}
          ${st.nativeLog ? `<pre class="th-preview-pre" dir="ltr">${esc(st.nativeLog)}</pre>` : ''}
        </section>

        <section class="th-ocr-panel">
          <div class="th-sec-title">٢) تحليل تخطيط الصفحة والجداول والحواشي والمراجعة (Document Intelligence v3 — Web + Android)</div>
          <div class="th-actions">
            <button type="button" id="ocrPickSrc">استيراد ملف (TXT / MD / JSON / طبقة نص PDF)</button>
            <input type="file" id="ocrFileIn" accept=".txt,.md,.json,.pdf" hidden>
            <label class="small" style="display:inline-flex;align-items:center;gap:6px">رقم الصفحة <input type="number" id="ocrPageNo" value="${st.pageNo}" min="1" style="width:72px;padding:4px 8px"></label>
            <button type="button" class="pri" id="ocrAnalyze" ${hasDocModel ? '' : 'disabled'}>تحليل بنية الصفحة (v3)</button>
          </div>
          ${st.infoMsg ? `<div class="small mute">${esc(st.infoMsg)}</div>` : ''}
          <label class="th-field">النص الخام المستخرج (يُحفظ دون أي تعديل عند التحليل)<textarea id="ocrRawIn" placeholder="الصق هنا نصاً عربياً يحتوي عنواناً وفقرات أو جدولاً أو حواشي سفلية (مثل: (1) نص الحاشية)…">${esc(st.rawInput)}</textarea></label>

          ${st.doc ? `
            <div class="th-ocr-tabs" role="tablist" aria-label="عرض نتائج التحليل">
              <button type="button" role="tab" class="th-cat-btn" data-ocr-tab="structured" aria-selected="${st.tab === 'structured'}">المنظم</button>
              <button type="button" role="tab" class="th-cat-btn" data-ocr-tab="tables" aria-selected="${st.tab === 'tables'}">الجداول والحواشي</button>
              <button type="button" role="tab" class="th-cat-btn" data-ocr-tab="elements" aria-selected="${st.tab === 'elements'}">العناصر ومعاينة TTS</button>
              <button type="button" role="tab" class="th-cat-btn" data-ocr-tab="raw" aria-selected="${st.tab === 'raw'}">النص الخام (محفوظ)</button>
              <button type="button" role="tab" class="th-cat-btn" data-ocr-tab="export" aria-selected="${st.tab === 'export'}">تصدير (٥ صيغ)</button>
            </div>
            <div class="th-ocr-out" id="ocrOutPane">${renderOcrDocTab()}</div>
          ` : ''}
        </section>
      `;

      body.querySelector('#ocrOpenCfg').onclick = () => {
        root.showTab?.('index');
        setTimeout(() => document.getElementById('ocrSettingsAccordion')?.scrollIntoView({ behavior: 'smooth' }), 150);
      };
      body.querySelector('#ocrGoLib').onclick = () => root.showTab?.('library');

      body.querySelectorAll('[data-ocr-native]').forEach(btn => {
        btn.onclick = async () => {
          if (!nativeOk) return;
          const act = btn.dataset.ocrNative;
          try {
            let res;
            if (act === 'status') res = await nativeBridge.getStatus();
            else if (act === 'model') res = await nativeBridge.getModelInfo();
            else if (act === 'storage') res = await nativeBridge.getStorageStats();
            else if (act === 'diag') res = await nativeBridge.getDiagnostics();
            else if (act === 'pause') res = await nativeBridge.pause();
            else if (act === 'resume') res = await nativeBridge.resume();
            else if (act === 'retry') res = await nativeBridge.retryFailedJobs();
            else if (act === 'cancelLow') res = await nativeBridge.cancelLowPriority();
            st.nativeLog = JSON.stringify(res ?? {}, null, 2);
            render();
          } catch (err) {
            st.nativeLog = 'خطأ: ' + (err?.message || err);
            render();
          }
        };
      });

      if (nativeOk) {
        body.querySelector('#ocrBookSel')?.addEventListener('change', (e) => { st.nativeBookKey = e.target.value; });
        body.querySelector('#ocrBookSum')?.addEventListener('click', async () => {
          if (!st.nativeBookKey) { showError('اختر كتاباً أولاً.'); return; }
          try { st.nativeLog = JSON.stringify(await nativeBridge.getBookSummary({ bookKey: st.nativeBookKey }), null, 2); render(); }
          catch (e) { showError(e?.message || e); }
        });
        body.querySelector('#ocrNatSearch')?.addEventListener('click', async () => {
          const q = body.querySelector('#ocrNatQ')?.value.trim();
          if (!q) { showError('أدخل عبارة بحث.'); return; }
          try { st.nativeLog = JSON.stringify(await nativeBridge.search({ query: q, bookKey: st.nativeBookKey || undefined, limit: 30 }), null, 2); render(); }
          catch (e) { showError(e?.message || e); }
        });
        body.querySelector('#ocrBookExport')?.addEventListener('click', async () => {
          if (!st.nativeBookKey) { showError('اختر كتاباً أولاً.'); return; }
          try { st.nativeLog = JSON.stringify(await nativeBridge.exportBook({ bookKey: st.nativeBookKey }), null, 2); render(); }
          catch (e) { showError(e?.message || e); }
        });
      }

      const fileIn = body.querySelector('#ocrFileIn');
      body.querySelector('#ocrPickSrc')?.addEventListener('click', () => fileIn?.click());
      fileIn?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        st.infoMsg = '';
        try {
          const lower = f.name.toLowerCase();
          st.sourceName = P().stripExt(f.name) || 'page_ocr';
          if (lower.endsWith('.pdf')) {
            const u8 = new Uint8Array(await f.arrayBuffer());
            const pageNo = Math.max(1, Math.floor(Number(body.querySelector('#ocrPageNo')?.value) || 1));
            const pages = await PDF().extractPdfText(u8);
            const target = pages.find(p => p.page === pageNo) || pages[0];
            const txt = String(target?.text || '').trim();
            if (!txt) {
              st.infoMsg = 'هذا الملف PDF لا يحتوي على طبقة نص قابلة للاستخراج (ممسوح ضوئياً) — يتطلب تشغيل Waraqa OCR داخل تطبيق Android.';
              st.rawInput = '';
            } else {
              st.pageNo = target.page || pageNo;
              st.rawInput = txt;
              st.infoMsg = `استُخرجت طبقة النص للصفحة ${fmtNum(st.pageNo)} من ${fmtNum(pages.length)}.`;
            }
          } else if (lower.endsWith('.json')) {
            const parsed = JSON.parse(await f.text());
            st.importedPayload = parsed;
            if (Array.isArray(parsed.lines)) {
              st.rawInput = parsed.rawText || parsed.lines.map(l => typeof l === 'string' ? l : (l.text || '')).join('\n');
            } else if (Array.isArray(parsed.blocks)) {
              st.rawInput = parsed.rawText || parsed.blocks.map(b => b.text || '').join('\n');
            } else if (typeof parsed.rawText === 'string') {
              st.rawInput = parsed.rawText;
            } else if (typeof parsed.text === 'string') {
              st.rawInput = parsed.text;
            } else {
              st.rawInput = JSON.stringify(parsed, null, 2);
            }
            if (parsed.pageNo) st.pageNo = Math.max(1, Number(parsed.pageNo) || 1);
            st.infoMsg = `استُورد ملف OCR JSON (${f.name})${Array.isArray(parsed.lines) || Array.isArray(parsed.blocks) ? ' مع إحداثيات الأسطر' : ''}.`;
          } else {
            st.importedPayload = null;
            st.rawInput = await f.text();
            st.infoMsg = `استُورد النص من (${f.name}).`;
          }
          render();
        } catch (err) {
          showError('تعذر استيراد الملف: ' + (err?.message || err));
        }
      });

      body.querySelector('#ocrRawIn')?.addEventListener('input', (e) => {
        st.rawInput = e.target.value;
        st.importedPayload = null;
      });
      body.querySelector('#ocrPageNo')?.addEventListener('change', (e) => { st.pageNo = Math.max(1, Math.floor(Number(e.target.value) || 1)); });

      body.querySelector('#ocrAnalyze')?.addEventListener('click', () => {
        if (!hasDocModel) { showError('محرك تحليل الوثائق (23-ocr-document-model.js) غير محمّل.'); return; }
        const raw = body.querySelector('#ocrRawIn')?.value ?? st.rawInput;
        if (!String(raw).trim()) { showError('أدخل نصاً أو استورد ملفاً أولاً قبل التحليل.'); return; }
        st.rawInput = raw;
        st.preservedRaw = raw;
        st.pageNo = Math.max(1, Math.floor(Number(body.querySelector('#ocrPageNo')?.value) || 1));

        const imp = st.importedPayload;
        let docInput;
        if (imp && (Array.isArray(imp.lines) || Array.isArray(imp.blocks))) {
          const srcLines = Array.isArray(imp.lines) ? imp.lines : imp.blocks;
          docInput = {
            bookKey: imp.bookKey || st.sourceName,
            pageNo: st.pageNo,
            width: Number(imp.imageWidth || imp.width || 1000),
            height: Number(imp.imageHeight || imp.height || 1400),
            lines: srcLines.map((ln, i) => typeof ln === 'string'
              ? { id: `ln_${i + 1}`, text: ln, x0: 80, y0: 90 + i * 38, x1: 920, y1: 120 + i * 38, confidence: 0.9 }
              : {
                  id: ln.id || `ln_${i + 1}`,
                  text: String(ln.text ?? ''),
                  x0: Number(ln.x0 ?? ln.box?.x0 ?? 80),
                  y0: Number(ln.y0 ?? ln.box?.y0 ?? (90 + i * 38)),
                  x1: Number(ln.x1 ?? ln.box?.x1 ?? 920),
                  y1: Number(ln.y1 ?? ln.box?.y1 ?? (120 + i * 38)),
                  confidence: Number(ln.confidence ?? ln.avgConfidence ?? 0.9),
                  regionType: ln.regionType || 'line',
                  hintType: ln.hintType || '',
                  regionId: ln.regionId || ''
                }),
            figures: Array.isArray(imp.figures) ? imp.figures : [],
            rules: Array.isArray(imp.rules) ? imp.rules : []
          };
        } else {
          const rawArr = String(raw).replace(/\r\n?/g, '\n').split('\n');
          const nonEmpty = [];
          let y = 96;
          for (let i = 0; i < rawArr.length; i++) {
            const lineTxt = rawArr[i];
            if (!lineTxt.trim()) { y += 22; continue; }
            const isShort = lineTxt.trim().length <= 42 && i === 0;
            nonEmpty.push({
              id: `ln_${nonEmpty.length + 1}`,
              text: lineTxt,
              x0: 80,
              y0: y,
              x1: isShort ? 700 : 920,
              y1: y + (isShort ? 36 : 28),
              confidence: 0.95,
              regionType: 'line'
            });
            y += isShort ? 48 : 38;
          }
          docInput = {
            bookKey: st.sourceName,
            pageNo: st.pageNo,
            width: 1000,
            height: Math.max(1400, y + 120),
            lines: nonEmpty,
            figures: [],
            rules: []
          };
        }

        const built = docModel.buildPageDocument(docInput, { useFootnoteEngine: true });
        st.doc = built;
        st.tab = 'structured';
        ui.errorMsg = '';
        P().recordRun(id, { name: `${st.sourceName}_p${st.pageNo}`, size: raw.length, summary: `تحليل v3 (${(built.elements || []).length} عنصر)` });
        render();
      });

      body.querySelectorAll('[data-ocr-tab]').forEach(btn => {
        btn.onclick = () => {
          st.tab = btn.dataset.ocrTab;
          render();
        };
      });

      body.querySelectorAll('[data-ocr-exp]').forEach(btn => {
        btn.onclick = () => {
          if (!st.doc || !docModel) return;
          const fmt = btn.dataset.ocrExp;
          const out = fmt === 'raw' ? (st.preservedRaw || st.doc.rawText || '') : docModel.renderDocumentAs(st.doc, fmt);
          const extMap = { text: 'txt', markdown: 'md', html: 'html', json: 'json', raw: 'raw.txt' };
          const mimeMap = { text: 'text/plain', markdown: 'text/markdown', html: 'text/html', json: 'application/json', raw: 'text/plain' };
          const art = P().putArtifact({
            name: `${st.sourceName}_p${st.pageNo}.${extMap[fmt] || 'txt'}`,
            mime: mimeMap[fmt] || 'text/plain',
            text: out,
            sourceTool: id
          });
          showResult(`<strong>تم تجهيز التصدير (${esc(fmt.toUpperCase())})</strong> · النص الخام الأصلي محفوظ دون تعديل.`, art);
        };
      });
      return;
    }

    if (id === 'arabic-text-studio') {
      body.innerHTML = `
        <label class="th-field">النص (أو استورد ملفاً أعلاه)<textarea id="arIn" placeholder="الصق النص العربي هنا…">${esc(ui.files[0]?.text || '')}</textarea></label>
        <div class="th-options-grid">
          <label><input type="checkbox" id="arBreaks" checked> إصلاح فواصل أسطر OCR</label>
          <label><input type="checkbox" id="arTat"> حذف التطويل (ـ)</label>
          <label><input type="checkbox" id="arDiac"> حذف التشكيل</label>
          <label><input type="checkbox" id="arAlef"> توحيد الألفات (أ/إ/آ ← ا)</label>
          <label><input type="checkbox" id="arYeh"> توحيد الياء (ى ← ي)</label>
          <label><input type="checkbox" id="arTa"> توحيد التاء المربوطة (ة ← ه)</label>
          <label class="th-field">تحويل الأرقام<select id="arDig"><option value="keep">بدون تغيير</option><option value="arabic">إلى عربية (١٢٣)</option><option value="western">إلى إنجليزية (123)</option></select></label>
        </div>
        <div class="th-actions">
          <button type="button" class="pri" id="thRun">تطبيق المعالجة</button>
          <button type="button" id="thCatt">تشكيل اختياري (CATT)</button>
        </div>`;
      const getText = async () => {
        let t = body.querySelector('#arIn').value;
        if (!t.trim() && ui.files[0]) {
          const doc = await CONV().extractDocument(ui.files[0].bytes, ui.files[0].name);
          t = doc.pages.map(p => p.text).join('\n\n');
          body.querySelector('#arIn').value = t;
        }
        return t;
      };
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        const raw = await getText();
        if (!raw.trim()) throw new Error('أدخل نصاً أو اختر مستنداً.');
        const out = P().transformArabicText(raw, {
          fixOcrBreaks: body.querySelector('#arBreaks').checked,
          stripTatweel: body.querySelector('#arTat').checked,
          stripDiacritics: body.querySelector('#arDiac').checked,
          normalizeAlef: body.querySelector('#arAlef').checked,
          normalizeYeh: body.querySelector('#arYeh').checked,
          normalizeTaMarbuta: body.querySelector('#arTa').checked,
          digits: body.querySelector('#arDig').value,
          collapseSpaces: true
        });
        const art = P().putArtifact({ name: `${baseName()}_cleaned.txt`, mime: 'text/plain', text: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<pre class="th-preview-pre">${esc(out.slice(0, 4000))}</pre>`, art);
      });
      body.querySelector('#thCatt').onclick = () => runJob(id, async () => {
        const raw = await getText();
        if (!raw.trim()) throw new Error('أدخل نصاً أولاً.');
        const res = await CONV().optionalDiacritizeArabic(raw);
        if (!res.ok) throw new Error(res.error);
        const art = P().putArtifact({ name: `${baseName()}_diacritized.txt`, mime: 'text/plain', text: res.text, sourceTool: id });
        showResult(`<strong>تم التشكيل الاختياري (لم يتغير النص الأصلي):</strong><pre class="th-preview-pre">${esc(res.text)}</pre>`, art);
      });
      return;
    }

    if (id === 'footnote-splitter') {
      body.innerHTML = `
        <label class="th-field">نص الصفحة (أو اختر ملفاً أعلاه)<textarea id="fnIn" placeholder="الصق صفحة تحتوي على متن وحاشية…">${esc(ui.files[0]?.text || '')}</textarea></label>
        <div class="th-actions">
          <button type="button" class="pri" id="thRun">فصل المتن عن الحواشي</button>
          <button type="button" id="fnSpeak">قراءة المتن صوتياً (TTS)</button>
        </div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async () => {
        let raw = body.querySelector('#fnIn').value;
        if (!raw.trim() && ui.files[0]) {
          const doc = await CONV().extractDocument(ui.files[0].bytes, ui.files[0].name);
          raw = doc.pages[0]?.text || '';
          body.querySelector('#fnIn').value = raw;
        }
        if (!raw.trim()) throw new Error('أدخل نصاً لتحليله.');
        const fe = root.MaktabatunaFootnoteEngine;
        if (!fe || typeof fe.analyzePageText !== 'function') throw new Error('محرك الحواشي غير محمّل.');
        const res = fe.analyzePageText(raw);
        const bodyTxt = res.bodyText || raw;
        const fnList = Array.isArray(res.items) ? res.items.map(it => `[${it.label || '*'}] ${it.rawText || ''}`).join('\n') : '';
        const md = `## المتن\n\n${bodyTxt}\n\n## الحواشي (${res.items?.length || 0})\n\n${fnList || 'لم تُكتشف حواشٍ.'}`;
        const art = P().putArtifact({ name: `${baseName()}_footnotes.md`, mime: 'text/markdown', text: md, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size, summary: `${res.items?.length || 0} حاشية` });
        showResult(`<strong>عدد الحواشي المكتشفة: ${fmtNum(res.items?.length || 0)}</strong><pre class="th-preview-pre">${esc(md.slice(0, 4000))}</pre>`, art);
      });
      body.querySelector('#fnSpeak').onclick = () => {
        const txt = body.querySelector('#fnIn').value.trim();
        if (!txt) { showError('أدخل نصاً أولاً.'); return; }
        const res = root.MaktabatunaFootnoteEngine?.analyzePageText?.(txt);
        const bodyOnly = res?.bodyText || txt;
        if (root.MaktabatunaTTS?.speakSelection) root.MaktabatunaTTS.speakSelection(bodyOnly);
        else showError('القارئ الصوتي غير مهيّأ حالياً.');
      };
      return;
    }

    if (id === 'citation-builder') {
      body.innerHTML = `
        <div class="th-actions"><button type="button" id="cbPick">ملء البيانات من كتاب في المكتبة</button></div>
        <div class="th-options-grid">
          <label class="th-field">عنوان الكتاب<input type="text" id="cbTitle"></label>
          <label class="th-field">المؤلف<input type="text" id="cbAuthor"></label>
          <label class="th-field">الناشر<input type="text" id="cbPub"></label>
          <label class="th-field">المدينة<input type="text" id="cbCity"></label>
          <label class="th-field">السنة<input type="text" id="cbYear"></label>
          <label class="th-field">الطبعة<input type="text" id="cbEd"></label>
          <label class="th-field">الصفحة<input type="text" id="cbPage"></label>
          <label class="th-field">صيغة التوثيق<select id="cbStyle"><option value="arabic">عربي أكاديمي</option><option value="apa">APA 7</option><option value="chicago">Chicago</option><option value="mla">MLA 9</option><option value="bibtex">BibTeX (.bib)</option><option value="ris">RIS (.ris / Zotero)</option></select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="thRun">توليد الإسناد</button></div>`;
      body.querySelector('#cbPick').onclick = () => openLibraryPickerModal((key, meta) => {
        body.querySelector('#cbTitle').value = typeof root.bookTitle === 'function' ? root.bookTitle(meta) : (meta.title || '');
        body.querySelector('#cbAuthor').value = typeof root.authorLine === 'function' ? root.authorLine(meta) : '';
        body.querySelector('#cbPub').value = meta.publisher || '';
        body.querySelector('#cbYear').value = meta.year || '';
      });
      body.querySelector('#thRun').onclick = () => {
        const style = body.querySelector('#cbStyle').value;
        const out = P().formatCitation({
          title: body.querySelector('#cbTitle').value, author: body.querySelector('#cbAuthor').value,
          publisher: body.querySelector('#cbPub').value, city: body.querySelector('#cbCity').value,
          year: body.querySelector('#cbYear').value, edition: body.querySelector('#cbEd').value,
          page: body.querySelector('#cbPage').value
        }, style);
        const ext = style === 'bibtex' ? 'bib' : (style === 'ris' ? 'ris' : 'txt');
        const art = P().putArtifact({ name: `citation.${ext}`, mime: 'text/plain', text: out, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<pre class="th-preview-pre">${esc(out)}</pre>`, art);
      };
      return;
    }

    if (id === 'extractive-summary') {
      body.innerHTML = `
        <label class="th-field">النص (أو اختر ملفاً أعلاه)<textarea id="smIn" placeholder="الصق نصاً لاستخلاص إحصاءاته وأهم مصطلحاته…">${esc(ui.files[0]?.text || '')}</textarea></label>
        <div class="th-actions"><button type="button" class="pri" id="thRun">تحليل واستخلاص (بدون AI)</button></div>`;
      body.querySelector('#thRun').onclick = () => runJob(id, async (signal) => {
        let raw = body.querySelector('#smIn').value;
        if (!raw.trim() && ui.files[0]) {
          const doc = await CONV().extractDocument(ui.files[0].bytes, ui.files[0].name, { signal });
          raw = doc.pages.map(p => p.text).join('\n\n');
        }
        const a = P().analyzeDocumentText(raw, { maxSentences: 6 });
        const md = `# تحليل استخلاصي\n- الكلمات: ${a.words}\n- الفقرات: ${a.paragraphs}\n- زمن القراءة التقريبي: ${a.readingMinutes} دقيقة\n\n## أهم المصطلحات\n${a.keywords.map(k => `- ${k.term} (${k.count})`).join('\n')}\n\n## الجمل المفتاحية\n${a.summarySentences.map(s => `- ${s}`).join('\n')}`;
        const art = P().putArtifact({ name: `${baseName()}_summary.md`, mime: 'text/markdown', text: md, sourceTool: id });
        P().recordRun(id, { name: art.name, size: art.size });
        showResult(`<strong>${fmtNum(a.words)} كلمة · ${fmtNum(a.paragraphs)} فقرة · ~${fmtNum(a.readingMinutes)} دقيقة قراءة</strong><pre class="th-preview-pre">${esc(md)}</pre>`, art);
      });
      return;
    }

    /* ---------- أدوات المعرفة والبحث (ChatPDF / Logseq / Quivr / Kotaemon) ---------- */
    if (id === 'knowledge-collections') {
      const data = KN().load();
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">اسم المجموعة الجديدة<input type="text" id="kcName" placeholder="مثال: أصول الفقه — رسالة"></label>
          <label class="th-field">وصف مختصر<input type="text" id="kcDesc" placeholder="هدف هذا الملف البحثي"></label>
        </div>
        <div class="th-actions">
          <button type="button" class="pri" id="kcAdd">إنشاء مجموعة</button>
          <button type="button" id="kcExport">تصدير خزنة المعرفة (Markdown)</button>
        </div>
        <div class="th-list-stack">
          ${data.collections.length ? data.collections.map(c => `
            <div class="th-item-row">
              <div>
                <strong>${esc(c.name)}</strong>
                <div class="small mute">${esc(c.desc || '—')} · ${fmtNum(c.bookKeys.length)} كتاب · ${fmtNum(c.excerpts.length)} شاهد</div>
              </div>
              <div class="th-actions" style="gap:6px">
                <button type="button" data-kc-book="${esc(c.id)}">+ كتاب</button>
                <button type="button" class="danger" data-kc-del="${esc(c.id)}">حذف</button>
              </div>
            </div>`).join('') : '<div class="empty">أنشئ أول مجموعة بحثية لتجميع الكتب والشواهد والملاحظات معاً.</div>'}
        </div>`;
      body.querySelector('#kcAdd').onclick = () => {
        const name = body.querySelector('#kcName').value.trim();
        if (!name) return;
        KN().createCollection(name, body.querySelector('#kcDesc').value.trim());
        render();
      };
      body.querySelector('#kcExport').onclick = () => {
        const md = KN().exportKnowledgeMarkdown();
        const art = P().putArtifact({ name: 'maktabatuna_knowledge.md', mime: 'text/markdown', text: md, sourceTool: id });
        P().downloadArtifact(art);
      };
      body.querySelectorAll('[data-kc-book]').forEach(b => b.onclick = () => openLibraryPickerModal((key) => {
        KN().addBookToCollection(b.dataset.kcBook, key);
        root.toast?.('أُضيف الكتاب إلى المجموعة');
        render();
      }));
      body.querySelectorAll('[data-kc-del]').forEach(b => b.onclick = () => { KN().deleteCollection(b.dataset.kcDel); render(); });
      return;
    }

    if (id === 'evidence-search') {
      const data = KN().load();
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">عبارة البحث في الكتب والحواشي والملاحظات<input type="search" id="evQ" placeholder="ابحث عن شاهد أو مصطلح…"></label>
          <label class="th-field">تقييد بمجموعة بحثية<select id="evCol"><option value="">كل المكتبة والملاحظات</option>${data.collections.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="evGo">بحث الشواهد</button></div>`;
      body.querySelector('#evGo').onclick = () => runJob(id, async () => {
        const q = body.querySelector('#evQ').value.trim();
        const colId = body.querySelector('#evCol').value;
        const res = await KN().searchEvidence(q, { collectionId: colId });
        if (!res.ok) throw new Error(res.error);
        const rows = res.hits.map(h => `
          <div class="th-item-row">
            <div>
              <strong>${esc(h.title)}</strong> <small class="mute">(${esc(h.source)} · صلة ${h.score})</small>
              <div class="small">${esc(h.snippet)}</div>
            </div>
            ${h.bookKey ? `<button type="button" data-ev-open="${esc(h.bookKey)}" data-ev-pg="${h.page || 1}">فتح ص ${h.page || 1}</button>` : ''}
          </div>`).join('');
        showResult(`${res.libraryNote ? `<div class="small mute">${esc(res.libraryNote)}</div>` : ''}<strong>النتائج: ${fmtNum(res.total)}</strong><div class="th-list-stack">${rows || '<div class="empty">لا شواهد مطابقة.</div>'}</div>`);
        document.querySelectorAll('[data-ev-open]').forEach(btn => btn.onclick = () => root.openBook?.(btn.dataset.evOpen, Number(btn.dataset.evPg) || 1));
      });
      return;
    }

    if (id === 'knowledge-outliner') {
      const data = KN().load();
      const active = data.notes.find(n => n.id === ui.activeNoteId) || null;
      const backlinks = active ? KN().computeBacklinks(data.notes, active.title) : [];
      const flashcards = KN().extractFlashcardsFromNotes(data.notes);
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">عنوان الملاحظة<input type="text" id="ntTitle" value="${esc(active?.title || '')}" placeholder="مثال: مبدأ الاستصحاب"></label>
          <label class="th-field">ربط بمجموعة<select id="ntCol"><option value="">بدون مجموعة</option>${data.collections.map(c => `<option value="${esc(c.id)}" ${active?.collectionId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        </div>
        <label class="th-field">المحتوى الهرمي (يدعم [[روابط داخلية]] و #وسوم و #card لبطاقات المراجعة)<textarea id="ntBody" placeholder="- فكرة رئيسية #بحث\n  - تفصيل مرتبط بـ [[ملاحظة أخرى]]">${esc(active?.content || '')}</textarea></label>
        <div class="th-actions">
          <button type="button" class="pri" id="ntSave">حفظ الملاحظة</button>
          ${active ? `<button type="button" class="ghost" id="ntNew">ملاحظة جديدة</button><button type="button" class="danger" id="ntDel">حذف</button>` : ''}
          <button type="button" class="ghost" id="ntOpenCards">بطاقات #card المستخرجة: ${fmtNum(flashcards.length)} ←</button>
        </div>
        ${backlinks.length ? `<div class="small"><strong>روابط خلفية (Backlinks):</strong> ${backlinks.map(b => esc(b.title)).join(' · ')}</div>` : ''}
        <div class="th-list-stack">
          ${data.notes.map(n => `<div class="th-item-row"><div><strong>${esc(n.title)}</strong><div class="small mute">${esc(n.content.slice(0, 110))}</div></div><button type="button" data-nt-open="${esc(n.id)}">تحرير</button></div>`).join('')}
        </div>`;
      body.querySelector('#ntOpenCards')?.addEventListener('click', () => openTool('flashcards-manager'));
      body.querySelector('#ntSave').onclick = () => {
        const saved = KN().saveNote({ id: ui.activeNoteId, title: body.querySelector('#ntTitle').value, content: body.querySelector('#ntBody').value, collectionId: body.querySelector('#ntCol').value });
        ui.activeNoteId = saved.id;
        root.toast?.('تم حفظ الملاحظة محلياً');
        render();
      };
      body.querySelector('#ntNew')?.addEventListener('click', () => { ui.activeNoteId = null; render(); });
      body.querySelector('#ntDel')?.addEventListener('click', () => { KN().deleteNote(ui.activeNoteId); ui.activeNoteId = null; render(); });
      body.querySelectorAll('[data-nt-open]').forEach(b => b.onclick = () => { ui.activeNoteId = b.dataset.ntOpen; render(); });
      return;
    }

    if (id === 'knowledge-graph') {
      const g = KN().buildGraphData(null, root.S?.books);
      const W = 760, H = 400, cx = W / 2, cy = H / 2;
      const colors = { collection: '#0a686e', book: '#b89146', note: '#2563eb', tag: '#16a34a', ref: '#64748b' };
      const pos = new Map();
      g.nodes.forEach((n, i) => {
        const ang = (i / Math.max(1, g.nodes.length)) * Math.PI * 2;
        const rad = n.kind === 'collection' ? 65 : (n.kind === 'book' ? 140 : 165);
        pos.set(n.id, { x: Math.round(cx + Math.cos(ang) * rad), y: Math.round(cy + Math.sin(ang) * rad) });
      });
      const svg = `<svg class="th-graph-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
        ${g.edges.map(e => { const a = pos.get(e.from), b = pos.get(e.to); return a && b ? `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="currentColor" stroke-opacity="0.25" stroke-width="1.4"/>` : ''; }).join('')}
        ${g.nodes.map(n => { const p = pos.get(n.id); const col = colors[n.kind] || '#0a686e'; const isLtrTag = /^#[a-zA-Z0-9_-]+$/.test(n.label); return `<g><circle cx="${p.x}" cy="${p.y}" r="${n.kind === 'collection' ? 16 : 11}" fill="${col}"/><text x="${p.x}" y="${p.y + 24}" text-anchor="middle" direction="${isLtrTag ? 'ltr' : 'rtl'}" unicode-bidi="isolate" fill="currentColor" font-size="11">${esc(n.label)}</text></g>`; }).join('')}
      </svg>`;
      body.innerHTML = g.nodes.length
        ? `<div class="small mute">العقد: ${fmtNum(g.nodes.length)} · الروابط: ${fmtNum(g.edges.length)}</div>${svg}`
        : '<div class="empty">أضف مجموعات بحثية وملاحظات مترابطة بـ [[روابط]] أو #وسوم لتظهر خريطة المعرفة تلقائياً.</div>';
      return;
    }

    if (id === 'research-alerts') {
      const data = KN().load();
      body.innerHTML = `
        <div class="th-options-grid">
          <label class="th-field">استعلام / كلمة للمراقبة<input type="text" id="alQ" placeholder="مثال: الاجتهاد المقاصدي"></label>
          <label class="th-field">ضمن مجموعة<select id="alCol"><option value="">كل المكتبة</option>${data.collections.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
        </div>
        <div class="th-actions"><button type="button" class="pri" id="alAdd">حفظ الاستعلام</button></div>
        <div class="th-list-stack">
          ${data.alerts.map(a => `<div class="th-item-row"><div><strong>${esc(a.query)}</strong></div><div class="th-actions" style="gap:6px"><button type="button" data-al-run="${esc(a.query)}">بحث الآن</button><button type="button" class="danger" data-al-del="${esc(a.id)}">حذف</button></div></div>`).join('') || '<div class="empty">لا توجد استعلامات محفوظة بعد.</div>'}
        </div>`;
      body.querySelector('#alAdd').onclick = () => {
        const q = body.querySelector('#alQ').value.trim();
        if (!q) return;
        KN().addAlert(q, body.querySelector('#alCol').value);
        render();
      };
      body.querySelectorAll('[data-al-run]').forEach(b => b.onclick = async () => {
        openTool('evidence-search');
        setTimeout(() => { const inp = document.getElementById('evQ'); if (inp) { inp.value = b.dataset.alRun; document.getElementById('evGo')?.click(); } }, 60);
      });
      body.querySelectorAll('[data-al-del]').forEach(b => b.onclick = () => { KN().deleteAlert(b.dataset.alDel); render(); });
      return;
    }

    /* ---------- قدرات قائمة في المشروع أُبرزت داخل مركز الأدوات دون تكرار ---------- */
    if (id === 'font-hub') {
      const fontsApi = root.MaktabatunaFonts;
      if (!fontsApi) {
        body.innerHTML = '<div class="th-result-err" role="alert">وحدة الخطوط العربية (04-font-registry.js) غير محمّلة حالياً.</div>';
        return;
      }
      body.innerHTML = `
        <div class="th-actions">
          <button type="button" class="pri" id="fhOpenDlg">فتح نافذة الخطوط الكاملة</button>
        </div>
        <div id="fhMount"></div>`;
      body.querySelector('#fhOpenDlg')?.addEventListener('click', () => fontsApi.openFontsDialog?.());
      const host = body.querySelector('#fhMount');
      if (host && typeof fontsApi.renderFontManagerUI === 'function') {
        try { fontsApi.renderFontManagerUI(host); }
        catch (e) { host.innerHTML = `<div class="th-result-err">${esc(e?.message || e)}</div>`; }
      }
      return;
    }

    if (id === 'footnote-index') {
      const store = root.MaktabatunaFootnoteStore;
      if (!store) {
        body.innerHTML = '<div class="th-result-err" role="alert">فهرس الحواشي الدائم (20-footnote-store.js) غير محمّل حالياً.</div>';
        return;
      }
      const stats = typeof store.getAggregateStats === 'function' ? store.getAggregateStats() : { booksCount: 0, withFn: 0, uncertain: 0, pages: 0, fnTotal: 0, reviewPages: 0 };
      const q = String(ui.fnSearchQuery || '').trim();
      const hits = q && typeof store.searchFootnotes === 'function' ? store.searchFootnotes(q, { limit: 60 }) : [];
      body.innerHTML = `
        <div class="th-stats-grid">
          <div class="th-stat-box"><strong>${fmtNum(stats.booksCount)}</strong><span>كتب مفهرسة</span></div>
          <div class="th-stat-box"><strong>${fmtNum(stats.withFn)}</strong><span>كتب بها حواشٍ</span></div>
          <div class="th-stat-box"><strong>${fmtNum(stats.fnTotal)}</strong><span>إجمالي الحواشي</span></div>
          <div class="th-stat-box"><strong>${fmtNum(stats.reviewPages)}</strong><span>صفحات للمراجعة</span></div>
        </div>
        <div class="th-actions">
          <input type="search" id="fniQ" class="th-search-input" value="${esc(ui.fnSearchQuery)}" placeholder="ابحث داخل الحواشي المفهرسة…">
          <button type="button" class="pri" id="fniGo">بحث</button>
          <button type="button" id="fniOpenSettings">لوحة الفهرسة في الضبط</button>
          <button type="button" class="ghost" id="fniOpenSplit">فصل حواشي نص مباشر</button>
        </div>
        <div class="th-list-stack">
          ${q ? (hits.length ? hits.map(h => `
            <div class="th-item-row">
              <div>
                <strong>${esc(h.bookTitle || h.bookKey)}</strong> <small class="mute">· ص ${fmtNum(h.page || 1)}${h.label ? ` · [${esc(h.label)}]` : ''}</small>
                <div class="small">${esc(h.snippet || h.rawText || h.text || '')}</div>
              </div>
              ${h.bookKey ? `<button type="button" data-fni-open="${esc(h.bookKey)}" data-fni-pg="${h.page || 1}">فتح ص ${fmtNum(h.page || 1)}</button>` : ''}
            </div>`).join('') : '<div class="empty">لا توجد حواشٍ مطابقة. تأكد من تشغيل الفهرسة من لوحة الضبط إذا كانت الأرقام صفراً.</div>')
          : '<div class="small mute">أدخل كلمة أو مصطلحاً للبحث داخل فهرس الحواشي الدائم (IndexedDB)، أو افتح لوحة الفهرسة في الضبط لفهرسة كتب المكتبة.</div>'}
        </div>`;
      const runFnSearch = () => { ui.fnSearchQuery = body.querySelector('#fniQ')?.value || ''; render(); };
      body.querySelector('#fniGo')?.addEventListener('click', runFnSearch);
      body.querySelector('#fniQ')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') runFnSearch(); });
      body.querySelector('#fniOpenSettings')?.addEventListener('click', () => {
        root.showTab?.('index');
        setTimeout(() => document.getElementById('mpFootnotesHost')?.scrollIntoView({ behavior: 'smooth' }), 150);
      });
      body.querySelector('#fniOpenSplit')?.addEventListener('click', () => openTool('footnote-splitter'));
      body.querySelectorAll('[data-fni-open]').forEach(btn => btn.onclick = () => root.openBook?.(btn.dataset.fniOpen, Number(btn.dataset.fniPg) || 1));
      return;
    }

    if (id === 'flashcards-manager') {
      const data = KN().load();
      const cards = KN().extractFlashcardsFromNotes(data.notes);
      const fc = ui.fc;
      if (fc.index >= cards.length) fc.index = 0;
      const cur = cards[fc.index] || null;
      body.innerHTML = `
        <div class="th-actions">
          <button type="button" class="th-cat-btn" data-fc-view="card" aria-selected="${fc.view === 'card'}">وضع المراجعة</button>
          <button type="button" class="th-cat-btn" data-fc-view="list" aria-selected="${fc.view === 'list'}">قائمة البطاقات (${fmtNum(cards.length)})</button>
          <button type="button" id="fcOpenNotes">تحرير ملاحظات #card</button>
          <button type="button" id="fcOpenSaved">مراجعة الاقتباسات المحفوظة</button>
          ${cards.length ? `<button type="button" class="ghost" id="fcExpMd">تصدير MD</button><button type="button" class="ghost" id="fcExpJson">تصدير JSON</button>` : ''}
        </div>
        ${!cards.length ? `
          <div class="empty">لا توجد بطاقات #card مستخرجة بعد.<br>أضف سطراً يحتوي <code>#card</code> داخل أي ملاحظة في «ملاحظات هرمية» متبوعاً بسطر الإجابة.</div>
        ` : fc.view === 'card' ? `
          <div class="th-fc-card">
            <div class="small mute">بطاقة ${fmtNum(fc.index + 1)} من ${fmtNum(cards.length)} · ${esc(cur.noteTitle || 'ملاحظة')}</div>
            <div class="th-fc-front">${esc(cur.front)}</div>
            ${fc.flipped ? `<div class="th-fc-back">${esc(cur.back || '— (لا يوجد سطر إجابة تالٍ)')}</div>` : ''}
            <div class="th-actions" style="justify-content:center">
              <button type="button" class="ghost" id="fcPrev">→ السابقة</button>
              <button type="button" class="pri" id="fcFlip">${fc.flipped ? 'إخفاء الإجابة' : 'إظهار الإجابة'}</button>
              <button type="button" class="ghost" id="fcNext">التالية ←</button>
            </div>
          </div>
        ` : `
          <div class="th-list-stack">
            ${cards.map((c, i) => `
              <div class="th-item-row">
                <div>
                  <strong>${fmtNum(i + 1)}. ${esc(c.front)}</strong>
                  <div class="small">${esc(c.back || '—')}</div>
                  <div class="small mute">المصدر: ${esc(c.noteTitle || 'ملاحظة')}</div>
                </div>
                <button type="button" class="ghost" data-fc-jump="${i}">مراجعة</button>
              </div>`).join('')}
          </div>
        `}`;
      body.querySelectorAll('[data-fc-view]').forEach(b => b.onclick = () => { fc.view = b.dataset.fcView; render(); });
      body.querySelector('#fcOpenNotes')?.addEventListener('click', () => openTool('knowledge-outliner'));
      body.querySelector('#fcOpenSaved')?.addEventListener('click', () => {
        root.showTab?.('saved');
        setTimeout(() => document.getElementById('revBtn')?.click(), 120);
      });
      body.querySelector('#fcPrev')?.addEventListener('click', () => { fc.index = (fc.index - 1 + cards.length) % cards.length; fc.flipped = false; render(); });
      body.querySelector('#fcNext')?.addEventListener('click', () => { fc.index = (fc.index + 1) % cards.length; fc.flipped = false; render(); });
      body.querySelector('#fcFlip')?.addEventListener('click', () => { fc.flipped = !fc.flipped; render(); });
      body.querySelectorAll('[data-fc-jump]').forEach(b => b.onclick = () => { fc.index = Number(b.dataset.fcJump) || 0; fc.view = 'card'; fc.flipped = false; render(); });
      body.querySelector('#fcExpMd')?.addEventListener('click', () => {
        const md = cards.map((c, i) => `### ${i + 1}. ${c.front}\n\n${c.back || ''}\n\n_المصدر: ${c.noteTitle || 'ملاحظة'}_`).join('\n\n---\n\n');
        const art = P().putArtifact({ name: 'flashcards.md', mime: 'text/markdown', text: md, sourceTool: id });
        showResult(`<strong>تم تجهيز ${fmtNum(cards.length)} بطاقة بصيغة Markdown.</strong>`, art);
      });
      body.querySelector('#fcExpJson')?.addEventListener('click', () => {
        const art = P().putArtifact({ name: 'flashcards.json', mime: 'application/json', text: JSON.stringify(cards, null, 2), sourceTool: id });
        showResult(`<strong>تم تجهيز ${fmtNum(cards.length)} بطاقة بصيغة JSON.</strong>`, art);
      });
      return;
    }

    if (id === 'reader-draw-launcher') {
      const drawApi = root.MaktabatunaDraw;
      const curBook = root.S?.cur || null;
      const st = drawApi?.getState?.() || null;
      body.innerHTML = `
        <div class="th-ocr-panel">
          <div><strong>حالة القارئ:</strong> ${curBook ? `كتاب مفتوح حالياً (${esc(typeof root.bookTitle === 'function' ? root.bookTitle(curBook) : (curBook.title || curBook.key || 'كتاب'))})` : 'لا يوجد كتاب مفتوح في القارئ حالياً.'}</div>
          <div class="small mute">${drawApi ? `أداة الرسم جاهزة${st?.active ? ' (مفعّلة الآن)' : ''}.` : 'وحدة الرسم (21-draw-annotate.js) غير محمّلة حالياً.'}</div>
          <div class="th-actions">
            <button type="button" class="pri" id="drOpenReader">${curBook ? 'العودة إلى القارئ' : 'فتح المكتبة لاختيار كتاب'}</button>
            <button type="button" id="drToggle" ${drawApi && curBook ? '' : 'disabled'}>فتح شريط الرسم في القارئ</button>
            <button type="button" id="drMgr" ${drawApi ? '' : 'disabled'}>فتح مدير الرسوم</button>
          </div>
        </div>`;
      body.querySelector('#drOpenReader')?.addEventListener('click', () => root.showTab?.(curBook ? 'read' : 'library'));
      body.querySelector('#drToggle')?.addEventListener('click', () => {
        if (!curBook || !drawApi) return;
        root.showTab?.('read');
        setTimeout(() => drawApi.open?.(), 100);
      });
      body.querySelector('#drMgr')?.addEventListener('click', () => {
        if (!drawApi) return;
        drawApi.openManager?.();
      });
      return;
    }
  }

  /* ---------- رسم العرض الحالي ---------- */
  function render() {
    ensureViewSection();
    const rootEl = document.getElementById('toolsHubRoot');
    if (!rootEl) return;
    if (ui.view === 'inventory') renderInventoryView(rootEl);
    else if (ui.view === 'history') renderHistoryView(rootEl);
    else if (ui.view === 'tool') renderToolWorkspace(rootEl);
    else renderHubView(rootEl);
  }

  /* ---------- التهيئة وربط showTab الآمن ---------- */
  function boot() {
    ensureViewSection();
    mountHomeEntry();
    // Re-mount Home entry whenever HomeDashboard re-renders its shell
    if (root.MaktabatunaHome && typeof root.MaktabatunaHome.render === 'function' && !root.MaktabatunaHome.__toolsHooked) {
      const origHomeRender = root.MaktabatunaHome.render;
      root.MaktabatunaHome.render = function () {
        const res = origHomeRender.apply(this, arguments);
        mountHomeEntry();
        return res;
      };
      root.MaktabatunaHome.__toolsHooked = true;
    }
    if (typeof root.showTab === 'function' && !root.showTab.__toolsHooked) {
      const origShowTab = root.showTab;
      const wrapped = function (tab, opts) {
        const res = origShowTab.call(this, tab, opts);
        if (tab === 'tools') {
          ensureViewSection();
          document.querySelectorAll('section.view').forEach(v => v.classList.toggle('on', v.id === 'v-tools'));
          render();
        } else if (tab === 'home') {
          mountHomeEntry();
        }
        return res;
      };
      wrapped.__toolsHooked = true;
      root.showTab = wrapped;
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else setTimeout(boot, 0);
  }

  root.MaktabatunaToolsHub = {
    openHub,
    openTool,
    render,
    mountHomeEntry
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
