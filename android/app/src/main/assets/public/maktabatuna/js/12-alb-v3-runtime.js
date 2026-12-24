(()=>{
  'use strict';
  const REG = window.ALB_DESIGN_REGISTRY;
  if (!REG) return;
  const { STORAGE_KEY, THEMES, DEFAULT_DESIGN, safeColor, isHex, expandHex, contrastRatio, migrateStored, resolveTokens, applyTokensEarly } = REG;

  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const body = document.body;
  const escText = (v) => (typeof esc === 'function' ? esc(String(v ?? '')) : String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  // Deep clone active state from the single registry initialized in <head>
  let design = migrateStored(REG.initialDesign);
  const persist = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(design));
    } catch (e) {
      console.warn('تعذر حفظ إعدادات المظهر محلياً', e);
    }
  };

  // =========================================================================
  // 21 Original Geometric / Islamic / Editorial SVG Ornament Patterns (+ none)
  // Generated dynamically EVERY time color, rotation, flip, or spacing changes
  // =========================================================================
  const ORNAMENT_LIST = [
    ['none', 'بدون زخارف'],
    ['arabesque', 'أرابيسك كلاسيكي'],
    ['shamseh', 'شمسة مذهّبة'],
    ['girih', 'تكوين گرِه هندسي'],
    ['star-8', 'نجمة إسلامية ثمانية'],
    ['star-12', 'نجمة إسلامية اثنا عشرية'],
    ['mashrabiya', 'مشربية هندسية'],
    ['mihrab-lattice', 'شبكة محراب'],
    ['floral', 'توريق نباتي'],
    ['kufic-lines', 'إيقاع خطي كوفي'],
    ['manuscript-frame', 'إطارات مخطوطات'],
    ['manuscript-corner', 'زوايا مخطوط تراثية'],
    ['arch-motif', 'أقواس معمارية'],
    ['divider-diamond', 'فواصل تراثية'],
    ['zellige', 'زليّج مغربي'],
    ['diamonds', 'معينات متداخلة'],
    ['grid', 'شبكة إسلامية'],
    ['waves', 'تموجات ناعمة'],
    ['dots', 'نقاط دقيقة'],
    ['circles', 'دوائر متداخلة'],
    ['diagonal-modern', 'خطوط قطرية حديثة'],
    ['royal-border', 'إطار ملكي رقيق']
  ];

  function ornamentSvgBody(id, col) {
    switch (id) {
      case 'arabesque':
        return `<path d="M24 2C11 2 2 11 2 24s9 22 22 22 22-9 22-22S37 2 24 2zm0 7c8 0 15 7 15 15s-7 15-15 15S9 32 9 24 16 9 24 9z" fill="none" stroke="${col}" stroke-width="1"/><path d="M24 5l6 19-6 19-6-19zM5 24l19-6 19 6-19 6z" fill="none" stroke="${col}" stroke-width="0.9"/>`;
      case 'shamseh':
        return `<g fill="none" stroke="${col}" stroke-width="0.85"><circle cx="24" cy="24" r="10"/><circle cx="24" cy="24" r="17" stroke-dasharray="2 2"/><path d="M24 2l4 8 8-2-2 8 8 4-8 4 2 8-8-2-4 8-4-8-8 2 2-8-8-4 8-4-2-8 8 2z"/><circle cx="24" cy="24" r="3" fill="${col}"/></g>`;
      case 'girih':
        return `<g fill="none" stroke="${col}" stroke-width="0.9"><polygon points="24,2 34,10 46,12 42,24 46,36 34,38 24,46 14,38 2,36 6,24 2,12 14,10"/><polygon points="24,10 38,24 24,38 10,24"/><path d="M0 0l14 10M48 0L34 10M0 48l14-10M48 48L34 38"/></g>`;
      case 'mihrab-lattice':
        return `<g fill="none" stroke="${col}" stroke-width="0.9"><path d="M0 48V28C0 14 11 5 24 2c13 3 24 12 24 26v20"/><path d="M8 48V30c0-10 7-17 16-20 9 3 16 10 16 20v18"/><path d="M24 10v38M8 30h32"/></g>`;
      case 'manuscript-corner':
        return `<g fill="none" stroke="${col}" stroke-width="0.95"><path d="M3 16V3h13M32 3h13v13M45 32v13H32M16 45H3V32"/><path d="M9 9h30v30H9z" stroke-dasharray="4 3"/><circle cx="24" cy="24" r="6"/><circle cx="9" cy="9" r="1.6" fill="${col}"/><circle cx="39" cy="9" r="1.6" fill="${col}"/><circle cx="9" cy="39" r="1.6" fill="${col}"/><circle cx="39" cy="39" r="1.6" fill="${col}"/></g>`;
      case 'star-8':
        return `<rect x="11" y="11" width="26" height="26" fill="none" stroke="${col}" stroke-width="1"/><rect x="11" y="11" width="26" height="26" transform="rotate(45 24 24)" fill="none" stroke="${col}" stroke-width="1"/><circle cx="24" cy="24" r="4" fill="none" stroke="${col}" stroke-width="0.9"/>`;
      case 'star-12':
        return `<g fill="none" stroke="${col}" stroke-width="0.85"><rect x="12" y="12" width="24" height="24"/><rect x="12" y="12" width="24" height="24" transform="rotate(30 24 24)"/><rect x="12" y="12" width="24" height="24" transform="rotate(60 24 24)"/><circle cx="24" cy="24" r="5"/></g>`;
      case 'mashrabiya':
        return `<path d="M24 0v12M24 36v12M0 24h12M36 24h12M12 12l24 24M36 12L12 36" stroke="${col}" stroke-width="0.9" fill="none"/><polygon points="24,8 40,24 24,40 8,24" fill="none" stroke="${col}" stroke-width="1"/>`;
      case 'floral':
        return `<g fill="none" stroke="${col}" stroke-width="1"><path d="M24 6c6 8 6 12 0 18-6-6-6-10 0-18zM24 42c6-8 6-12 0-18-6 6-6 10 0 18zM6 24c8-6 12-6 18 0-6 6-10 6-18 0zM42 24c-8-6-12-6-18 0 6 6 10 6 18 0z"/><circle cx="24" cy="24" r="2.2" fill="${col}"/></g>`;
      case 'kufic-lines':
        return `<path d="M4 4h40v12H16v8h28v20H4V32h28v-8H4z" fill="none" stroke="${col}" stroke-width="1.1"/>`;
      case 'manuscript-frame':
        return `<rect x="3" y="3" width="42" height="42" fill="none" stroke="${col}" stroke-width="1"/><rect x="7" y="7" width="34" height="34" fill="none" stroke="${col}" stroke-width="0.7" stroke-dasharray="3 2"/><circle cx="7" cy="7" r="2" fill="${col}"/><circle cx="41" cy="7" r="2" fill="${col}"/><circle cx="7" cy="41" r="2" fill="${col}"/><circle cx="41" cy="41" r="2" fill="${col}"/>`;
      case 'arch-motif':
        return `<path d="M6 46V26C6 14 14 6 24 2c10 4 18 12 18 24v20" fill="none" stroke="${col}" stroke-width="1.1"/><path d="M12 46V28c0-9 5-15 12-18 7 3 12 9 12 18v18" fill="none" stroke="${col}" stroke-width="0.75"/>`;
      case 'divider-diamond':
        return `<path d="M0 24h16l8-8 8 8h16M16 24l8 8 8-8" fill="none" stroke="${col}" stroke-width="1"/><circle cx="24" cy="24" r="2" fill="${col}"/>`;
      case 'zellige':
        return `<g fill="none" stroke="${col}" stroke-width="0.95"><path d="M0 12L12 0h24l12 12v24L36 48H12L0 36z"/><path d="M12 24l12-12 12 12-12 12z"/><path d="M24 0v12M24 36v12M0 24h12M36 24h12"/></g>`;
      case 'diamonds':
        return `<path d="M24 0l24 24-24 24L0 24zM24 10l14 14-14 14-14-14z" fill="none" stroke="${col}" stroke-width="0.95"/>`;
      case 'grid':
        return `<path d="M0 0h48v48H0zM24 0v48M0 24h48" fill="none" stroke="${col}" stroke-width="0.8"/>`;
      case 'waves':
        return `<path d="M0 12q12-10 24 0t24 0M0 28q12-10 24 0t24 0M0 44q12-10 24 0t24 0" fill="none" stroke="${col}" stroke-width="1"/>`;
      case 'dots':
        return `<circle cx="12" cy="12" r="1.8" fill="${col}"/><circle cx="36" cy="12" r="1.8" fill="${col}"/><circle cx="12" cy="36" r="1.8" fill="${col}"/><circle cx="36" cy="36" r="1.8" fill="${col}"/>`;
      case 'circles':
        return `<g fill="none" stroke="${col}" stroke-width="0.9"><circle cx="24" cy="24" r="18"/><circle cx="0" cy="24" r="18"/><circle cx="48" cy="24" r="18"/><circle cx="24" cy="0" r="18"/><circle cx="24" cy="48" r="18"/></g>`;
      case 'diagonal-modern':
        return `<path d="M-8 8L8 -8M0 48L48 0M40 56L56 40" stroke="${col}" stroke-width="1" fill="none"/>`;
      case 'royal-border':
        return `<path d="M0 6h48M0 42h48M6 0v48M42 0v48" stroke="${col}" stroke-width="0.8" fill="none"/><path d="M18 18h12v12H18z" fill="none" stroke="${col}" stroke-width="1"/><path d="M24 14v20M14 24h20" stroke="${col}" stroke-width="0.7"/>`;
      default:
        return '';
    }
  }

  function buildOrnamentDataUrl(id, color, rotate = 0, flip = 'none', spacing = 0) {
    if (!id || id === 'none') return 'none';
    const col = safeColor(color, '#b28b4e');
    const bodySvg = ornamentSvgBody(id, col);
    if (!bodySvg) return 'none';
    const pad = Math.max(0, Math.min(24, Number(spacing) || 0));
    const size = 48 + pad * 2;
    const fx = flip === 'x' || flip === 'both' ? -1 : 1;
    const fy = flip === 'y' || flip === 'both' ? -1 : 1;
    const deg = Number(rotate) || 0;
    const tf = `translate(${size / 2} ${size / 2}) rotate(${deg}) scale(${fx} ${fy}) translate(-24 -24)`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><g transform="${tf}">${bodySvg}</g></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }

  function ornamentAnimName(type) {
    const map = { drift: 'albOrnDrift', float: 'albOrnFloat', rotate: 'albOrnRotate', pulse: 'albOrnPulse', breathe: 'albOrnBreathe' };
    return map[type] || 'none';
  }

  // =========================================================================
  // Central Design & Layout Application Engine
  // =========================================================================
  function applyDesign() {
    applyTokensEarly(design);

    // Ornament pattern regenerated dynamically from current state (fixes stale color bug!)
    const dataUrl = buildOrnamentDataUrl(design.ornament, design.ornamentColor, design.ornamentRotate, design.ornamentFlip, design.ornamentSpacing);
    root.style.setProperty('--alb-pattern', dataUrl);
    root.style.setProperty('--alb-pattern-color', safeColor(design.ornamentColor, '#b28b4e'));
    root.style.setProperty('--alb-pattern-opacity', String(Math.max(0, Math.min(0.35, Number(design.ornamentOpacity) || 0))));
    root.style.setProperty('--alb-pattern-size', `${Math.max(24, Math.min(180, Number(design.ornamentSize) || 64))}px`);
    root.style.setProperty('--alb-pattern-repeat', design.ornamentRepeat || 'repeat');
    root.style.setProperty('--alb-pattern-position', design.ornamentAlign || 'center');
    const maskMap = {
      none: 'none',
      fade: 'linear-gradient(to bottom, black, transparent 84%)',
      vignette: 'radial-gradient(circle at center, black 35%, transparent 96%)'
    };
    root.style.setProperty('--alb-pattern-mask', maskMap[design.ornamentMask] || maskMap.fade);

    // Ornament motion (honors global motion level!)
    const om = design.ornamentMotion || DEFAULT_DESIGN.ornamentMotion;
    const allowMotion = design.motion !== 'off' && om.enabled && om.type !== 'none' && design.ornament !== 'none';
    const effDur = Math.max(2, (Number(om.duration) || 24) / Math.max(0.25, Number(om.speed) || 1));
    root.style.setProperty('--alb-orn-anim-name', allowMotion ? ornamentAnimName(om.type) : 'none');
    root.style.setProperty('--alb-orn-anim-dur', `${effDur.toFixed(2)}s`);
    root.style.setProperty('--alb-orn-anim-dir', om.direction || 'normal');
    root.style.setProperty('--alb-orn-anim-iter', String(om.repeat || 'infinite'));
    root.style.setProperty('--alb-orn-shift', `${Math.max(4, Math.min(48, (Number(om.intensity) || 4) * 4))}px`);
    const isNone = !design.ornament || design.ornament === 'none';
    body.classList.toggle('alb-orn-none', isNone);
    body.classList.toggle('alb-orn-layer-overlay', !isNone && design.ornamentLayer === 'overlay');
    body.classList.toggle('alb-orn-paused', !allowMotion || isNone);

    // Library Layout classes — 2 refined primary modes: 'grid' and 'list'
    const rawView = design.view === 'compact' ? 'grid' : (design.view === 'shelf' ? 'list' : design.view);
    const view = rawView === 'list' ? 'list' : 'grid';
    design.view = view;
    body.classList.toggle('vw-grid', view === 'grid');
    body.classList.toggle('vw-list', view === 'list');
    body.classList.remove('vw-compact', 'vw-shelf');
    body.dataset.albView = view;
    body.dataset.albCardSize = design.cardSize || 'medium';
    body.dataset.albCoverScale = design.coverScale || 'medium';
    body.dataset.albCardAlign = design.cardAlign || 'start';
    body.dataset.albCardOrder = design.cardOrder || 'cover-top';
    body.dataset.albAuthorDisplay = design.authorDisplay || 'block';
    body.dataset.albColsMobile = String(design.mobileCols || 2);
    body.classList.toggle('alb-hide-cover', design.showCover === false);
    body.classList.toggle('alb-hide-author', design.showAuthor === false || design.authorDisplay === 'hidden');
    body.classList.toggle('alb-hide-meta', design.showMeta === false);
    body.classList.toggle('alb-hide-pages', design.showPages === false);
    body.classList.toggle('alb-hide-progress', design.showProgress === false);

    body.classList.toggle('alb-motion-off', design.motion === 'off');
    body.classList.toggle('alb-motion-reduced', design.motion === 'reduced');
    body.classList.toggle('alb-density-compact', design.density === 'compact');
    body.classList.toggle('alb-density-normal', design.density === 'normal');

    updateLayoutButtons();
    updateModeButtons();
    window.applyReaderPreferences?.();
  }

  // Keep legacy applySettings hook wrapped so reader changes never erase the central design layer
  try {
    if (typeof applySettings === 'function') {
      const oldApplySettings = applySettings;
      applySettings = function () {
        oldApplySettings();
        applyDesign();
      };
    }
  } catch (_) {}

  // =========================================================================
  // Book Cover Studio — 20 Templates, 10 Shapes, 16 Palettes, Adaptive Arabic Text
  // =========================================================================
  const TEMPLATE_LIST = [
    ['arabesque', 'زخرفي إسلامي'],
    ['arch', 'قوس تراثي'],
    ['geometric', 'هندسي'],
    ['star', 'نجمي'],
    ['manuscript', 'مخطوط'],
    ['minimal', 'بسيط'],
    ['academic', 'أكاديمي'],
    ['botanical', 'نباتي'],
    ['woven', 'نسيجي'],
    ['night', 'ليلي'],
    ['ornate', 'فاخر'],
    ['split', 'تقسيم أفقي'],
    ['diagonal', 'تقسيم قطري'],
    ['duotone', 'ثنائي اللون'],
    ['multiframe', 'إطارات متعددة'],
    ['medallion', 'ميدالية'],
    ['ribbon', 'شريط عمودي'],
    ['layered', 'طبقات متداخلة'],
    ['modern', 'حديث'],
    ['border-grid', 'إطار متقطع']
  ];
  const SHAPE_LIST = [
    ['none', 'بدون شكل'],
    ['circle', 'دائرة'],
    ['oval', 'بيضاوي'],
    ['square', 'مربع'],
    ['rect', 'مستطيل'],
    ['diamond', 'معين'],
    ['pentagon', 'خماسي'],
    ['hexagon', 'سداسي'],
    ['arch', 'قوس معماري'],
    ['rings', 'حلقات متداخلة'],
    ['frame2', 'إطار مزدوج']
  ];
  const COVER_ORNAMENTS = [
    ['none', 'بدون'],
    ['arabesque', 'عربي هندسي'],
    ['star-8', 'نجمة ثمانية'],
    ['diamonds', 'معينات'],
    ['zellige', 'زليّج'],
    ['floral', 'نباتي'],
    ['mashrabiya', 'مشربية'],
    ['grid', 'شبكة'],
    ['waves', 'تموجات'],
    ['dots', 'نقاط'],
    ['circles', 'دوائر'],
    ['diagonal-modern', 'قطري حديث']
  ];
  const COVER_PALETTES = [
    ['#155f52', '#0c3730', '#d8b770'],
    ['#1e3f6e', '#0e2240', '#d8b770'],
    ['#752b44', '#421625', '#e2be84'],
    ['#4f6632', '#283619', '#dfd08e'],
    ['#7e4d23', '#462811', '#e6c588'],
    ['#48386f', '#241b3d', '#d8be90'],
    ['#1f586b', '#10313d', '#cfb478'],
    ['#68453f', '#35221f', '#e0be8d'],
    ['#2a333e', '#131920', '#c9a96e'],
    ['#846437', '#48351c', '#f0d7a2'],
    ['#1a4f4a', '#0c2725', '#c9d7cf'],
    ['#5d354f', '#301a28', '#e5c199'],
    ['#364d6b', '#1a2738', '#d4b46c'],
    ['#5b4b2a', '#2d2412', '#e8cf8a'],
    ['#2f4a3c', '#16241d', '#d2be88'],
    ['#6e3226', '#3a1811', '#e6c387']
  ];

  const fnvHash = (s) => {
    let h = 2166136261;
    for (const ch of String(s || '')) {
      h ^= ch.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };
  const originalCover = (m) => {
    if (!m) return '';
    const v = m.coverData || m.coverUrl || m.coverImage || m.cover;
    if (typeof v !== 'string') return '';
    const x = v.trim();
    if (/^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(x)) return x;
    if (/^(?:https?:\/\/|blob:)/i.test(x)) return x;
    return '';
  };

  // Deterministic cover derived strictly from book key + optional variant seed
  function defaultCover(m, variant = 0) {
    const seedStr = (m?.key || bookTitle(m) || 'book') + (variant ? `#v${variant}` : '');
    const h = fnvHash(seedStr);
    const h2 = fnvHash(seedStr + ':layer');
    const pal = COVER_PALETTES[h % COVER_PALETTES.length];
    const template = TEMPLATE_LIST[(h >>> 4) % TEMPLATE_LIST.length][0];
    const shape = SHAPE_LIST[(h2 >>> 2) % SHAPE_LIST.length][0];
    const ornament = COVER_ORNAMENTS[(h >>> 8) % COVER_ORNAMENTS.length][0];
    return {
      template,
      shape,
      a: pal[0],
      b: pal[1],
      g: pal[2],
      ornament,
      position: 'center',
      authorPosition: 'bottom',
      font: (h2 & 1) ? 'cairo' : 'amiri',
      opacity: 0.36 + ((h2 >>> 6) % 24) / 100,
      titleScale: 1
    };
  }

  // Adaptive Arabic title sizing so long titles never overflow or collide with ornaments/author
  function computeTitleCqi(titleText) {
    const len = String(titleText || '').trim().length;
    if (len <= 14) return { cqi: 13.2, lines: 2 };
    if (len <= 24) return { cqi: 11.2, lines: 3 };
    if (len <= 38) return { cqi: 9.4, lines: 3 };
    if (len <= 58) return { cqi: 8.1, lines: 4 };
    if (len <= 85) return { cqi: 7.0, lines: 5 };
    return { cqi: 6.2, lines: 5 };
  }

  function coverMarkup(m, small = false, override = null) {
    const titleRaw = (typeof bookTitle === 'function' ? bookTitle(m) : m?.title) || 'كتاب جديد';
    const authorRaw = (typeof authorLine === 'function' ? authorLine(m) : m?.author) || '';
    const src = originalCover(m);
    if (src) {
      return `<div class="book-cover"><img class="book-cover-img" src="${escText(src)}" alt="غلاف ${escText(titleRaw)}" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div>`;
    }
    const cfg = override || design.covers?.[m?.key] || defaultCover(m);
    const t = TEMPLATE_LIST.some((x) => x[0] === cfg.template) ? cfg.template : 'arabesque';
    const sh = SHAPE_LIST.some((x) => x[0] === cfg.shape) ? cfg.shape : 'none';
    const ornId = COVER_ORNAMENTS.some((x) => x[0] === cfg.ornament) ? cfg.ornament : 'arabesque';
    const a = safeColor(cfg.a, '#155f52');
    const b = safeColor(cfg.b, '#0c3730');
    const g = safeColor(cfg.g, '#d8b770');
    const fit = computeTitleCqi(titleRaw);
    const userScale = Math.max(0.7, Math.min(1.35, Number(cfg.titleScale) || 1));
    const ornUrl = buildOrnamentDataUrl(ornId, g, 0, 'none', 0);
    const emblem = t === 'manuscript' ? '۞' : t === 'minimal' || t === 'modern' ? '◈' : t === 'academic' ? '§' : '✦';
    const dataSmall = small ? ' data-small="1"' : '';
    const pos = ['top', 'bottom'].includes(cfg.position) ? cfg.position : 'center';
    const apos = cfg.authorPosition === 'top' ? 'top' : 'bottom';
    const rawFont = String(cfg.font || 'amiri');
    const coverFontStack = window.MaktabatunaFonts?.resolveCssStack
      ? window.MaktabatunaFonts.resolveCssStack(rawFont === 'cairo' ? 'CairoLocal' : (rawFont === 'amiri' ? 'AmiriLocal' : rawFont), 'AmiriLocal, serif')
      : (rawFont === 'cairo' ? 'CairoLocal, sans-serif' : 'AmiriLocal, serif');
    const font = rawFont;
    const opacity = Math.max(0, Math.min(1, Number.isFinite(Number(cfg.opacity)) ? Number(cfg.opacity) : 0.42));

    return `<div class="book-cover t-${t}" data-cover-key="${escText(m?.key || '')}" data-template="${t}" data-position="${pos}" data-author-position="${apos}" data-font="${escText(font)}"${dataSmall} style="--cover-a:${a};--cover-b:${b};--cover-g:${g};--cover-ornament-opacity:${opacity};--cover-font:${coverFontStack};--cover-title-cqi:${fit.cqi}cqi;--cover-title-lines:${fit.lines};--cover-user-scale:${userScale};--cover-pattern:${ornUrl}">
      <span class="cover-shape s-${sh}" aria-hidden="true"></span>
      <div class="cover-head"><span class="cover-top">مكتبتنا</span><span class="cover-emblem" aria-hidden="true">${emblem}</span></div>
      <div class="cover-body"><span class="cover-title">${escText(titleRaw)}</span></div>
      <div class="cover-foot"><span class="cover-author">${escText(authorRaw || 'مصنف علمي')}</span><span class="cover-bottom" aria-hidden="true">· ✧ ·</span></div>
    </div>`;
  }
  window.coverMarkup = coverMarkup;

  // Book card HTML — clean classes for every visibility/layout toggle
  if (typeof bookCardHTML === 'function') {
    const oldCard = bookCardHTML;
    bookCardHTML = function (m) {
      if (!m) return oldCard(m);
      const k = escText(m.key);
      const n = bookTitle(m);
      const auth = authorLine(m) || '—';
      const h = S.history?.[m.key];
      const pg = +h?.page || 0;
      const total = +m.pages || 0;
      const pct = total ? Math.min(100, Math.max(0, (pg / total) * 100)) : 0;
      const meta = [(m.categories || []).slice(0, 2).join(' · '), m.publisher].filter(Boolean).join(' · ');
      const srcBadge = m.sourceKind === 'archive' ? '<span class="mp-src-badge archive">أرشيف</span>' : (m.sourceKind === 'personal' ? '<span class="mp-src-badge personal">شخصي</span>' : '');
      return `<article class="book" data-open="${k}" data-t="${escText(n)}"><div class="book-cover-slot">${coverMarkup(m)}</div><div class="grow"><div class="bt-wrap"><div class="bt" title="${escText(n)}">${escText(n)}${srcBadge}</div><div class="bm bm-author" title="${escText(auth)}">${escText(auth)}</div></div>${meta ? `<div class="bm bm-meta" title="${escText(meta)}">${escText(meta)}</div>` : ''}<div class="bm bm-pages">${fmt(m.pages)} صفحة${h ? ' · آخر قراءة ' + fmt(pg) : ''}</div><div class="book-progress"><i style="width:${pct}%"></i></div></div><button type="button" class="book-menu" data-bookmenu="${k}" aria-label="خيارات الكتاب" aria-haspopup="menu" aria-expanded="false" title="خيارات الكتاب"></button></article>`;
    };
  }

  // Library toolbar (synced with central design.view)
  const bookList = $('bookList'), libSum = $('libSum');
  if (bookList && libSum && !$('albLibraryToolbar')) {
    const bar = document.createElement('div');
    bar.id = 'albLibraryToolbar';
    bar.className = 'alb-library-toolbar';
    bar.innerHTML = `<div class="alb-view-toggle" role="group" aria-label="طريقة عرض الكتب"><button type="button" data-layout="grid">شبكة</button><button type="button" data-layout="list">قائمة</button></div>`;
    libSum.after(bar);
    bar.prepend(libSum);
    libSum.style.marginBottom = '0';
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-layout]');
      if (!b) return;
      design.view = b.dataset.layout;
      persist();
      applyDesign();
      syncLayoutControlsIfOpen();
    });
  }
  function updateLayoutButtons() {
    document.querySelectorAll('[data-layout]').forEach((b) => b.classList.toggle('active', b.dataset.layout === design.view));
  }

  // Home Dashboard is owned solely by MaktabatunaHome (js/18-home-dashboard.js)
  // Legacy fallback kept only if 18-home-dashboard.js is absent
  if (!window.MaktabatunaHome) {
    const home = $('v-home');
    if (home && !$('albHomeTop')) {
      const top = document.createElement('div');
      top.id = 'albHomeTop';
      top.className = 'alb-home-top';
      top.innerHTML = `<div class="alb-brand-lockup"><div class="alb-brand-mark" aria-hidden="true">م</div><div><div class="alb-brand-title">مكتبتنا</div><div class="alb-brand-sub">فضاء محلي للقراءة والبحث والفهرسة</div></div></div><span class="alb-local-chip">تعمل محلياً · بلا رفع للكتب</span>`;
      home.prepend(top);
    }
    const renderFavorites = () => {
      const out = $('homeFavoriteList');
      if (!out || !S?.favs) return;
      const items = [...S.favs].map((k) => S.books.get(k)).filter(Boolean).slice(0, 8);
      out.innerHTML = items.length
        ? items.map(bookCardHTML).join('')
        : `<div class="emptyHome">لم تضف كتباً إلى المفضلة بعد. افتح قائمة خيارات أي كتاب واختر «إضافة إلى المفضلة» ليظهر هنا.</div>`;
    };
    if (typeof renderHome === 'function') {
      const oldHome = renderHome;
      renderHome = function () {
        oldHome();
        renderFavorites();
      };
    }
  }

  // =========================================================================
  // Collapsible Settings Center DOM Builder
  // =========================================================================
  $('cfg')?.remove();
  $('seg')?.closest('.card')?.remove();
  const indexView = $('v-index');
  const center = document.createElement('section');
  center.id = 'albDesignCenter';
  center.className = 'card';
  center.innerHTML = `
    <div class="alb-settings-head">
      <div>
        <h2>إعدادات المظهر والتخصيص</h2>
        <p>تحكم مستقل في الثيم والوضع وتخطيط المكتبة والألوان والأغلفة والزخارف.</p>
      </div>
      <div class="alb-mode-switch" role="group" aria-label="وضع العرض">
        <button type="button" data-mode-btn="light">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>
          <span>فاتح</span>
        </button>
        <button type="button" data-mode-btn="dark">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>
          <span>داكن</span>
        </button>
      </div>
    </div>
    <div id="albAccordion" class="alb-accordion"></div>
    <div class="alb-settings-foot">
      <small>تُحفظ التخصيصات محلياً في المتصفح دون تعديل بيانات الكتب.</small>
      <div class="alb-actions" style="margin:0">
        <button type="button" id="albExport">تصدير التخصيص</button>
        <button type="button" id="albImport">استيراد تخصيص</button>
        <input type="file" id="albImportFile" accept="application/json,.json">
        <button type="button" id="albReset" class="danger">استعادة الافتراضيات</button>
      </div>
    </div>
  `;
  if (indexView) indexView.prepend(center);

  // Add mandatory literal credits footer at the very end of #v-index
  if (indexView && !$('albCreditsFooter')) {
    const credits = document.createElement('footer');
    credits.id = 'albCreditsFooter';
    credits.className = 'alb-credits-footer';
    credits.innerHTML = `<div class="alb-credits-line1">مشروع فهرسة لطلاب العلم والباحثين</div><div class="alb-credits-line2">HAIDER NAWAF</div>`;
    indexView.append(credits);
  }

  // Single helper so dynamically mounted #v-index cards always stay before #albCreditsFooter in numeric order.
  window.insertIndexCard = function (node, orderNum) {
    if (!indexView || !node) return;
    const ord = Number(orderNum);
    if (Number.isFinite(ord)) node.setAttribute('data-index-order', String(ord));
    const footer = $('albCreditsFooter');
    if (Number.isFinite(ord)) {
      const siblings = [...indexView.children].filter(
        (c) => c !== node && c !== footer && c.hasAttribute('data-index-order')
      );
      const beforeNode = siblings.find((c) => Number(c.getAttribute('data-index-order')) > ord);
      if (beforeNode) {
        indexView.insertBefore(node, beforeNode);
        return;
      }
    }
    if (footer && footer.parentElement === indexView) {
      indexView.insertBefore(node, footer);
    } else {
      indexView.appendChild(node);
    }
  };

  function updateModeButtons() {
    center.querySelectorAll('[data-mode-btn]').forEach((btn) => {
      const active = btn.dataset.modeBtn === design.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }
  center.querySelectorAll('[data-mode-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.modeBtn === 'dark' ? 'dark' : 'light';
      if (design.mode === next) return;
      design.mode = next;
      // If user chose not to keep custom overrides, keep theme switching clean
      if (!design.keepCustomColors) {
        design.colors = {};
        if (design.cardStyle) {
          design.cardStyle.bg = '';
          design.cardStyle.borderColor = '';
        }
      }
      const { tokens } = resolveTokens(design);
      if (!design.ornamentColor || design.ornamentColor === THEMES[design.theme][next === 'dark' ? 'light' : 'dark'].gold) {
        design.ornamentColor = tokens.gold;
      }
      cardDraft = null;
      persist();
      applyDesign();
      refreshAllSections();
    });
  });

  // DOM helpers
  const el = (tag, props = {}, children = []) => {
    const n = document.createElement(tag);
    Object.entries(props).forEach(([k, v]) => {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (v !== null && v !== undefined) n.setAttribute(k, v);
    });
    children.forEach((c) => { if (c) n.append(c); });
    return n;
  };
  const controlRow = (label, node) => el('div', { class: 'alb-control-row' }, [el('span', { text: label }), node]);
  const makeSwitch = (checked, label, onChange) => {
    const b = el('button', { type: 'button', class: 'alb-switch', role: 'switch', 'aria-checked': String(!!checked), 'aria-label': label });
    b.addEventListener('click', () => {
      const next = b.getAttribute('aria-checked') !== 'true';
      b.setAttribute('aria-checked', String(next));
      onChange(next);
    });
    return b;
  };
  const makeRange = (min, max, step, value, unit, onInput) => {
    const valSpan = el('span', { class: 'alb-val', text: `${value}${unit}` });
    const input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      valSpan.textContent = `${v}${unit}`;
      onInput(v);
    });
    const wrap = el('div', { class: 'alb-range-wrap' }, [input, valSpan]);
    return { wrap, input, valSpan };
  };
  const makeSelect = (options, value, onChange, ariaLabel) => {
    const s = el('select', ariaLabel ? { 'aria-label': ariaLabel } : {});
    options.forEach(([v, t]) => s.append(el('option', { value: String(v), text: t })));
    s.value = String(value);
    s.addEventListener('change', () => onChange(s.value));
    return s;
  };
  const makeSeg = (options, value, onChange) => {
    const wrap = el('div', { class: 'alb-seg', role: 'group' });
    const buttons = [];
    options.forEach(([v, t]) => {
      const b = el('button', { type: 'button', class: value === v ? 'active' : '', text: t });
      b.addEventListener('click', () => {
        buttons.forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        onChange(v);
      });
      buttons.push(b);
      wrap.append(b);
    });
    return wrap;
  };

  // =========================================================================
  // Section Builders
  // =========================================================================
  const openSet = new Set(Array.isArray(design.openSections) ? design.openSections : []);
  const accordion = $('albAccordion');
  const sectionRefs = {};

  function selectTheme(key) {
    if (!THEMES[key]) return;
    design.theme = key;
    if (!design.keepCustomColors) {
      design.colors = {};
      if (design.cardStyle) {
        design.cardStyle.bg = '';
        design.cardStyle.borderColor = '';
      }
    }
    design.radius = THEMES[key].radius;
    design.ornamentColor = resolveTokens(design).tokens.gold;
    cardDraft = null;
    persist();
    applyDesign();
    refreshAllSections();
  }

  function buildAppearanceSection(bodyEl) {
    bodyEl.replaceChildren();
    const grid = el('div', { class: 'alb-theme-grid alb-theme-chips' });
    const curMode = design.mode === 'dark' ? 'dark' : 'light';
    Object.entries(THEMES).forEach(([k, th]) => {
      const q = th[curMode];
      const dots = el('span', { class: 'alb-tc-dots', 'aria-hidden': 'true' }, [
        el('span', { class: 'alb-tc-dot' }),
        el('span', { class: 'alb-tc-dot' }),
        el('span', { class: 'alb-tc-dot' })
      ]);
      dots.children[0].style.background = q.bg;
      dots.children[1].style.background = q.acc;
      dots.children[2].style.background = q.gold;
      const chip = el('button', {
        type: 'button',
        class: 'alb-theme-chip' + (design.theme === k ? ' active' : ''),
        'data-theme-key': k,
        title: th.desc || th.name,
        'aria-pressed': String(design.theme === k)
      }, [dots, el('span', { class: 'alb-tc-name', text: th.name })]);
      chip.addEventListener('click', () => selectTheme(k));
      grid.append(chip);
    });
    bodyEl.append(el('div', { class: 'alb-setting-block' }, [
      el('h4', { text: `مكتبة الثيمات (${Object.keys(THEMES).length} ثيماً — ${curMode === 'dark' ? 'النسخة الداكنة' : 'النسخة الفاتحة'})` }),
      el('p', { class: 'alb-setting-desc', text: 'تبديل الوضع الفاتح/الداكن أعلى الصفحة يحافظ على الثيم المختار ويحوّله لنسخته المقابلة.' }),
      grid
    ]));

    // Surface parameters
    const surf = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'خصائص السطوح والحواف' })]);
    surf.append(controlRow('استدارة الحواف', makeRange(6, 28, 1, design.radius, 'px', (v) => { design.radius = v; persist(); applyDesign(); }).wrap));
    surf.append(controlRow('الظلال', makeSeg([['none', 'بلا ظل'], ['soft', 'ناعمة'], ['strong', 'واضحة']], design.shadow, (v) => { design.shadow = v; persist(); applyDesign(); })));
    surf.append(controlRow('حجم الخط العام', makeRange(0.85, 1.2, 0.05, design.fontScale, 'x', (v) => { design.fontScale = v; persist(); applyDesign(); }).wrap));
    surf.append(controlRow('حجم الأيقونات', makeRange(0.8, 1.35, 0.05, design.iconScale, 'x', (v) => { design.iconScale = v; persist(); applyDesign(); }).wrap));
    bodyEl.append(surf);

    // Saved custom themes
    const saveBlock = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'الثيمات المحفوظة' })]);
    const manage = el('div', { class: 'alb-theme-manage' });
    const nameInput = el('input', { type: 'text', placeholder: 'اسم الثيم المخصص', maxlength: '40', 'aria-label': 'اسم الثيم المخصص' });
    const saveBtn = el('button', { type: 'button', class: 'pri', text: 'حفظ الحالي' });
    saveBtn.addEventListener('click', () => {
      const name = nameInput.value.trim();
      if (!name) { toast?.('اكتب اسماً للثيم أولاً'); nameInput.focus(); return; }
      const id = 'saved-' + Date.now().toString(36);
      design.savedThemes = design.savedThemes || {};
      design.savedThemes[id] = {
        name,
        theme: design.theme,
        mode: design.mode,
        radius: design.radius,
        shadow: design.shadow,
        fontScale: design.fontScale,
        iconScale: design.iconScale,
        spaceScale: design.spaceScale,
        colorFinish: design.colorFinish,
        colorSaturation: design.colorSaturation,
        colors: { ...design.colors },
        gradient: design.gradient ? JSON.parse(JSON.stringify(design.gradient)) : undefined,
        cardStyle: design.cardStyle ? { ...design.cardStyle, savedPresets: undefined } : undefined,
        uiFonts: design.uiFonts ? JSON.parse(JSON.stringify(design.uiFonts)) : undefined,
        ornamentColor: design.ornamentColor
      };
      persist();
      buildAppearanceSection(bodyEl);
      toast?.('تم حفظ الثيم');
    });
    manage.append(nameInput, saveBtn);
    saveBlock.append(manage);

    const savedWrap = el('div', { class: 'alb-saved-themes' });
    Object.entries(design.savedThemes || {}).forEach(([id, item]) => {
      const chip = el('span', { class: 'alb-saved-theme' });
      const use = el('button', { type: 'button', text: item.name || 'ثيم محفوظ' });
      use.addEventListener('click', () => {
        if (THEMES[item.theme]) design.theme = item.theme;
        if (item.mode === 'dark' || item.mode === 'light') design.mode = item.mode;
        if (item.radius) design.radius = item.radius;
        if (['none', 'soft', 'strong'].includes(item.shadow)) design.shadow = item.shadow;
        if (Number.isFinite(Number(item.fontScale))) design.fontScale = Number(item.fontScale);
        if (Number.isFinite(Number(item.iconScale))) design.iconScale = Number(item.iconScale);
        if (Number.isFinite(Number(item.spaceScale))) design.spaceScale = Number(item.spaceScale);
        if (typeof item.colorFinish === 'string') design.colorFinish = item.colorFinish;
        if (Number.isFinite(Number(item.colorSaturation))) design.colorSaturation = Number(item.colorSaturation);
        const cleanColors = {};
        if (item.colors && typeof item.colors === 'object') {
          for (const [ck, cv] of Object.entries(item.colors)) {
            if (typeof cv === 'string' && /^#[0-9a-fA-F]{6}$/.test(cv.trim())) cleanColors[ck] = cv.trim();
          }
        }
        design.colors = cleanColors;
        if (item.gradient && typeof item.gradient === 'object') {
          design.gradient = JSON.parse(JSON.stringify(Object.assign({}, DEFAULT_DESIGN.gradient, item.gradient)));
        }
        if (item.cardStyle && typeof item.cardStyle === 'object') {
          const keepPresets = design.cardStyle?.savedPresets || {};
          design.cardStyle = { ...DEFAULT_DESIGN.cardStyle, ...item.cardStyle, savedPresets: keepPresets };
        }
        if (item.uiFonts && typeof item.uiFonts === 'object') {
          design.uiFonts = { ...DEFAULT_DESIGN.uiFonts, ...item.uiFonts };
        }
        if (typeof item.ornamentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.ornamentColor.trim())) {
          design.ornamentColor = item.ornamentColor.trim();
        } else {
          design.ornamentColor = resolveTokens(design).tokens.gold;
        }
        cardDraft = null;
        persist();
        applyDesign();
        refreshAllSections();
        toast?.(`طُبّق ثيم «${item.name || ''}»`);
      });
      const del = el('button', { type: 'button', class: 'ghost danger', text: 'حذف' });
      del.addEventListener('click', async () => {
        const ok = await window.appConfirm?.('حذف الثيم المحفوظ', `هل تريد حذف «${item.name || ''}»؟`, { ok: 'حذف', danger: true });
        if (!ok) return;
        delete design.savedThemes[id];
        persist();
        buildAppearanceSection(bodyEl);
      });
      chip.append(use, del);
      savedWrap.append(chip);
    });
    if (savedWrap.childElementCount) saveBlock.append(savedWrap);
    bodyEl.append(saveBlock);
  }

  function syncLayoutControlsIfOpen() {
    if (sectionRefs.layout && openSet.has('layout')) buildLayoutSection(sectionRefs.layout.body);
  }

  function buildLayoutSection(bodyEl) {
    bodyEl.replaceChildren();
    const g1 = el('div', { class: 'alb-setting-block' }, [
      el('h4', { text: 'طريقة العرض والأعمدة' }),
      el('p', { class: 'alb-setting-desc', text: 'تتحكم مباشرة في شبكة المكتبة دون تعارض على الحاسوب والهاتف.' })
    ]);
    g1.append(controlRow('نمط العرض', makeSeg([['grid', 'شبكة'], ['list', 'شريط أفقي']], design.view, (v) => { design.view = v; persist(); applyDesign(); })));
    g1.append(controlRow('أعمدة الحاسوب', makeSeg([[2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']], design.cols, (v) => { design.cols = +v; persist(); applyDesign(); })));
    g1.append(controlRow('أعمدة الهاتف', makeSeg([[1, '1'], [2, '2'], [3, '3']], design.mobileCols, (v) => { design.mobileCols = +v; persist(); applyDesign(); })));
    g1.append(controlRow('حجم البطاقة', makeSeg([['small', 'صغير'], ['medium', 'متوسط'], ['large', 'كبير'], ['xlarge', 'واسع']], design.cardSize, (v) => { design.cardSize = v; persist(); applyDesign(); })));
    g1.append(controlRow('نسبة الغلاف', makeSeg([['small', 'مربع'], ['medium', 'قياسي'], ['large', 'طويل'], ['tall', 'ممتد']], design.coverScale, (v) => { design.coverScale = v; persist(); applyDesign(); })));
    g1.append(controlRow('كثافة العرض', makeSeg([['comfortable', 'مريح'], ['normal', 'متوسط'], ['compact', 'مكثف']], design.density, (v) => { design.density = v; persist(); applyDesign(); })));
    bodyEl.append(g1);

    const g2 = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'المسافات والترتيب والمحاذاة' })]);
    g2.append(controlRow('المسافة بين الكتب', makeRange(4, 32, 1, design.cardGap, 'px', (v) => { design.cardGap = v; persist(); applyDesign(); }).wrap));
    g2.append(controlRow('الحشو الداخلي للبطاقة', makeRange(6, 24, 1, design.cardPadding, 'px', (v) => { design.cardPadding = v; persist(); applyDesign(); }).wrap));
    g2.append(controlRow('مقياس المسافات العام', makeRange(0.75, 1.35, 0.05, design.spaceScale, 'x', (v) => { design.spaceScale = v; persist(); applyDesign(); }).wrap));
    g2.append(controlRow('ترتيب عناصر البطاقة', makeSeg([['cover-top', 'غلاف أعلى'], ['cover-side', 'غلاف جانبي'], ['title-first', 'عنوان أولاً']], design.cardOrder, (v) => { design.cardOrder = v; persist(); applyDesign(); })));
    g2.append(controlRow('محاذاة النص', makeSeg([['start', 'يمين'], ['center', 'وسط'], ['end', 'يسار']], design.cardAlign, (v) => { design.cardAlign = v; persist(); applyDesign(); })));
    g2.append(controlRow('أسطر العنوان', makeSeg([[1, 'سطر'], [2, 'سطران'], [3, '3 أسطر']], design.titleLines, (v) => { design.titleLines = +v; persist(); applyDesign(); })));
    g2.append(controlRow('عرض المؤلف', makeSeg([['block', 'سطر مستقل'], ['inline', 'مضمّن'], ['hidden', 'إخفاء']], design.authorDisplay, (v) => { design.authorDisplay = v; design.showAuthor = v !== 'hidden'; persist(); applyDesign(); syncLayoutControlsIfOpen(); })));
    bodyEl.append(g2);

    const g3 = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'إظهار وإخفاء تفاصيل البطاقة' })]);
    g3.append(controlRow('إظهار أغلفة الكتب', makeSwitch(design.showCover, 'إظهار الأغلفة', (v) => { design.showCover = v; persist(); applyDesign(); })));
    g3.append(controlRow('إظهار اسم المؤلف', makeSwitch(design.showAuthor, 'إظهار المؤلف', (v) => { design.showAuthor = v; design.authorDisplay = v ? (design.authorDisplay === 'hidden' ? 'block' : design.authorDisplay) : 'hidden'; persist(); applyDesign(); syncLayoutControlsIfOpen(); })));
    g3.append(controlRow('إظهار التصنيف والناشر', makeSwitch(design.showMeta, 'إظهار التصنيف', (v) => { design.showMeta = v; persist(); applyDesign(); })));
    g3.append(controlRow('إظهار عدد الصفحات وآخر قراءة', makeSwitch(design.showPages, 'إظهار الصفحات', (v) => { design.showPages = v; persist(); applyDesign(); })));
    g3.append(controlRow('إظهار شريط تقدم القراءة', makeSwitch(design.showProgress, 'إظهار شريط التقدم', (v) => { design.showProgress = v; persist(); applyDesign(); })));
    bodyEl.append(g3);
    window.__scanSelects?.(bodyEl);
  }

  function renderContrastSummary(host) {
    const { tokens: c } = resolveTokens(design);
    const checks = [
      ['النص على الخلفية', c.ink, c.bg],
      ['النص على البطاقات', c.ink, c.panel],
      ['النص داخل القارئ', c.rink, c.reader],
      ['الزر الرئيسي', c.accInk, c.acc]
    ];
    host.replaceChildren();
    checks.forEach(([label, fg, bg]) => {
      const ratio = contrastRatio(fg, bg);
      const cls = ratio == null ? '' : ratio >= 4.5 ? 'alb-c-ok' : ratio >= 3 ? 'alb-c-warn' : 'alb-c-bad';
      const txt = ratio == null ? '—' : `${ratio.toFixed(1)}:1 ${ratio >= 4.5 ? 'ممتاز' : ratio >= 3 ? 'مقبول للعناوين' : 'منخفض'}`;
      host.append(el('span', { class: 'alb-contrast-item' }, [
        el('span', { text: label + ':' }),
        el('span', { class: cls, text: txt })
      ]));
    });
  }

  const COLOR_GROUPS = [
    ['الأسطح والخلفيات', [
      ['bg', 'الخلفية العامة'],
      ['panel', 'البطاقات'],
      ['panel2', 'القوائم والسطوح'],
      ['reader', 'خلفية القارئ']
    ]],
    ['النصوص والحدود', [
      ['ink', 'النص الأساسي'],
      ['mute', 'النص الثانوي'],
      ['rink', 'نص القارئ'],
      ['line', 'الحدود والفواصل']
    ]],
    ['الهوية والأزرار والتفاعل', [
      ['acc', 'اللون الرئيسي'],
      ['accInk', 'نص الزر الرئيسي'],
      ['gold', 'الذهبي والزخرفة'],
      ['btnSec', 'الأزرار الثانوية'],
      ['hover', 'حالة التحويم'],
      ['link', 'الروابط']
    ]],
    ['البحث والقراءة والتحديد', [
      ['hit', 'خلفية نتائج البحث'],
      ['hitInk', 'نص نتائج البحث'],
      ['selBg', 'خلفية التحديد'],
      ['selInk', 'نص التحديد'],
      ['fnColor', 'الحواشي والمراجع']
    ]],
    ['الحالات الدلالية', [
      ['ok', 'نجاح'],
      ['warn', 'تحذير'],
      ['danger', 'خطأ / حذف'],
      ['info', 'معلومات']
    ]]
  ];

  function buildColorsSection(bodyEl) {
    bodyEl.replaceChildren();
    const { base, tokens } = resolveTokens(design);
    const contrastHost = el('div', { class: 'alb-contrast-bar' });
    renderContrastSummary(contrastHost);

    bodyEl.append(controlRow('الاحتفاظ بالألوان المخصصة عند تبديل الثيم', makeSwitch(design.keepCustomColors, 'الاحتفاظ بالألوان المخصصة', (v) => { design.keepCustomColors = v; persist(); })));
    bodyEl.append(contrastHost);

    COLOR_GROUPS.forEach(([groupName, items]) => {
      const grp = el('div', { class: 'alb-color-group' }, [el('h4', { text: groupName })]);
      const grid = el('div', { class: 'alb-color-grid' });
      items.forEach(([key, label]) => {
        const curVal = safeColor(tokens[key], base[key] || '#000000');
        const pickerVal = isHex(curVal) ? expandHex(curVal) : '#155f52';
        const picker = el('input', { type: 'color', value: pickerVal, 'aria-label': label });
        const hexIn = el('input', { type: 'text', class: 'alb-hex-input', value: pickerVal, maxlength: '7', 'aria-label': `قيمة HEX لـ ${label}` });
        const resetOne = el('button', { type: 'button', class: 'ghost alb-color-reset', text: '↺', title: 'استعادة اللون الافتراضي للثيم', 'aria-label': `إعادة ${label}` });

        const applyKey = (val) => {
          design.colors = design.colors || {};
          design.colors[key] = val;
          persist();
          applyDesign();
          renderContrastSummary(contrastHost);
        };
        picker.addEventListener('input', () => {
          hexIn.value = picker.value;
          applyKey(picker.value);
        });
        hexIn.addEventListener('input', () => {
          const v = hexIn.value.trim();
          if (isHex(v)) {
            const ex = expandHex(v);
            picker.value = ex;
            applyKey(ex);
          }
        });
        resetOne.addEventListener('click', () => {
          if (design.colors) delete design.colors[key];
          const defVal = isHex(base[key]) ? expandHex(base[key]) : '#155f52';
          picker.value = defVal;
          hexIn.value = defVal;
          persist();
          applyDesign();
          renderContrastSummary(contrastHost);
        });

        const item = el('div', { class: 'alb-color-item' }, [
          picker,
          el('div', { class: 'alb-color-info' }, [el('span', { text: label }), hexIn]),
          resetOne
        ]);
        grid.append(item);
      });
      grp.append(grid);
      bodyEl.append(grp);
    });

    const resetAll = el('button', { type: 'button', text: 'إعادة ضبط جميع ألوان القسم للثيم الحالي' });
    resetAll.addEventListener('click', () => {
      design.colors = {};
      design.gradient = JSON.parse(JSON.stringify(DEFAULT_DESIGN.gradient));
      design.colorFinish = 'solid';
      design.colorSaturation = 1;
      design.ornamentColor = resolveTokens(design).tokens.gold;
      if (design.cardStyle) {
        design.cardStyle.bg = '';
        design.cardStyle.borderColor = '';
      }
      cardDraft = null;
      persist();
      applyDesign();
      refreshAllSections();
      toast?.('أُعيدت ألوان الثيم الافتراضية');
    });

    // Surface Finish & Saturation Block
    const finBlock = el('div', { class: 'alb-setting-block' }, [
      el('h4', { text: 'طابع السطوح والتشبع' }),
      el('p', { class: 'alb-setting-desc', text: 'اختر ملمس السطح البصري ودرجة تشبع الألوان دون الإضرار بتباين القراءة.' })
    ]);
    finBlock.append(controlRow('ملمس الواجهة', makeSeg([
      ['solid', 'مطفي'],
      ['oil', 'زيتي'],
      ['glass', 'زجاجي'],
      ['glossy', 'لامع'],
      ['glow', 'توهج هادئ'],
      ['animated', 'إضاءة متحركة']
    ], design.colorFinish || 'solid', (v) => { design.colorFinish = v; persist(); applyDesign(); })));
    finBlock.append(controlRow('درجة تشبع التأثير', makeRange(0.65, 1.35, 0.05, design.colorSaturation || 1, 'x', (v) => { design.colorSaturation = v; persist(); applyDesign(); }).wrap));
    bodyEl.append(finBlock);

    // Custom Gradient Builder (2/3-stop, angle, opacity, live preview)
    const gState = design.gradient || (design.gradient = JSON.parse(JSON.stringify(DEFAULT_DESIGN.gradient)));
    const gradBlock = el('div', { class: 'alb-setting-block' }, [
      el('h4', { text: 'منشئ التدرج اللوني للخلفية' }),
      el('p', { class: 'alb-setting-desc', text: 'طبقة تدرج لوني اختيارية لطيفة توضع خلف البطاقات مع الحفاظ على وضوح النصوص.' })
    ]);
    const gradPrev = el('div', { class: 'alb-grad-preview' });
    const updateGradPrev = () => {
      gradPrev.style.backgroundImage = REG.buildGradientCss ? REG.buildGradientCss(gState) : 'none';
    };
    gradBlock.append(gradPrev);
    gradBlock.append(controlRow('تفعيل التدرج الخلفي', makeSwitch(!!gState.enabled, 'تفعيل التدرج الخلفي', (v) => { gState.enabled = v; persist(); applyDesign(); updateGradPrev(); })));
    gradBlock.append(controlRow('نوع التدرج', makeSeg([['linear', 'خطي'], ['radial', 'شعاعي']], gState.type || 'linear', (v) => { gState.type = v; persist(); applyDesign(); updateGradPrev(); })));
    gradBlock.append(controlRow('عدد الألوان', makeSeg([[2, 'لونان'], [3, '3 ألوان']], gState.stops === 3 ? 3 : 2, (v) => { gState.stops = +v; persist(); applyDesign(); buildColorsSection(bodyEl); })));
    gradBlock.append(controlRow('زاوية التدرج', makeRange(0, 360, 5, gState.angle || 135, '°', (v) => { gState.angle = v; persist(); applyDesign(); updateGradPrev(); }).wrap));
    gradBlock.append(controlRow('شفافية التدرج', makeRange(0.02, 0.45, 0.01, gState.opacity || 0.14, '', (v) => { gState.opacity = v; persist(); applyDesign(); updateGradPrev(); }).wrap));
    const gColors = el('div', { class: 'alb-color-grid' });
    [['c1', 'لون التدرج 1'], ['c2', 'لون التدرج 2'], ...(gState.stops === 3 ? [['c3', 'لون التدرج 3']] : [])].forEach(([k, lbl]) => {
      const inp = el('input', { type: 'color', value: safeColor(gState[k], '#155f52'), 'aria-label': lbl });
      inp.addEventListener('input', () => { gState[k] = inp.value; persist(); applyDesign(); updateGradPrev(); });
      gColors.append(el('div', { class: 'alb-color-item' }, [inp, el('div', { class: 'alb-color-info' }, [el('span', { text: lbl })])]));
    });
    gradBlock.append(gColors);
    updateGradPrev();
    bodyEl.append(gradBlock);

    // Saved Palettes Manager
    const palBlock = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'اللوحات اللونية المحفوظة' })]);
    const palRow = el('div', { class: 'alb-theme-manage' });
    const palName = el('input', { type: 'text', placeholder: 'اسم اللوحة المخصصة', maxlength: '32' });
    const palSave = el('button', { type: 'button', class: 'pri', text: 'حفظ اللوحة' });
    palSave.addEventListener('click', () => {
      const nm = palName.value.trim();
      if (!nm) { toast?.('اكتب اسماً للوحة'); return; }
      design.savedPalettes = design.savedPalettes || {};
      design.savedPalettes['pal-' + Date.now().toString(36)] = {
        name: nm,
        colors: { ...(design.colors || {}) },
        gradient: JSON.parse(JSON.stringify(gState)),
        colorFinish: design.colorFinish || 'solid',
        colorSaturation: design.colorSaturation || 1
      };
      persist();
      buildColorsSection(bodyEl);
      toast?.('تم حفظ اللوحة اللونية');
    });
    palRow.append(palName, palSave);
    palBlock.append(palRow);
    const palChips = el('div', { class: 'alb-preset-chips' });
    Object.entries(design.savedPalettes || {}).forEach(([pid, pObj]) => {
      const chip = el('span', { class: 'alb-preset-chip' });
      const applyBtn = el('button', { type: 'button', text: pObj.name || 'لوحة' });
      applyBtn.addEventListener('click', () => {
        design.colors = { ...(pObj.colors || {}) };
        if (pObj.gradient) design.gradient = JSON.parse(JSON.stringify(pObj.gradient));
        if (pObj.colorFinish) design.colorFinish = pObj.colorFinish;
        if (pObj.colorSaturation) design.colorSaturation = pObj.colorSaturation;
        persist(); applyDesign(); buildColorsSection(bodyEl);
        toast?.(`طُبّقت لوحة «${pObj.name || ''}»`);
      });
      const delBtn = el('button', { type: 'button', class: 'ghost danger', text: '×', 'aria-label': 'حذف اللوحة' });
      delBtn.addEventListener('click', () => { delete design.savedPalettes[pid]; persist(); buildColorsSection(bodyEl); });
      chip.append(applyBtn, delBtn);
      palChips.append(chip);
    });
    if (palChips.childElementCount) palBlock.append(palChips);
    bodyEl.append(palBlock);

    bodyEl.append(el('div', { class: 'alb-actions' }, [resetAll]));
  }

  // =========================================================================
  // «تخصيص الواجهة» — Card & Element Visual Studio (Live Preview + Presets)
  // =========================================================================
  let cardDraft = null;
  function buildCustomizeSection(bodyEl) {
    bodyEl.replaceChildren();
    if (!design.cardStyle) design.cardStyle = JSON.parse(JSON.stringify(DEFAULT_DESIGN.cardStyle));
    if (!cardDraft) cardDraft = JSON.parse(JSON.stringify(design.cardStyle));

    const stage = el('div', { class: 'alb-custom-preview-stage' });
    const prevCard = el('div', { class: 'alb-custom-preview-card' }, [
      el('h5', { text: 'بطاقة معاينة حيّة' }),
      el('p', { text: 'يعكس هذا النموذج شكل البطاقات والأسطح وحدودها واستدارتها وزخرفتها فور التعديل.' })
    ]);
    const draftBadge = el('span', { class: 'alb-draft-hint', text: 'معاينة غير محفوظة — اضغط «تطبيق التخصيص وحفظه» لتعميمها على التطبيق', hidden: '' });
    stage.append(prevCard);
    bodyEl.append(stage, draftBadge);

    const isDraftDirty = () => {
      const a = design.cardStyle || DEFAULT_DESIGN.cardStyle;
      const b = cardDraft || DEFAULT_DESIGN.cardStyle;
      return ['preset', 'shape', 'shadow', 'cornerOrnament', 'hoverLift', 'radius', 'borderWidth', 'padding', 'bg', 'borderColor'].some((k) => (a[k] ?? '') !== (b[k] ?? ''));
    };

    const previewApply = () => {
      // Strictly scoped to .alb-custom-preview-card so unsaved draft NEVER leaks globally!
      prevCard.dataset.albCardPreset = cardDraft.preset || 'default';
      prevCard.dataset.albCardShape = cardDraft.shape || 'rounded';
      prevCard.dataset.albCardShadow = cardDraft.shadow || 'soft';
      prevCard.dataset.albCardOrn = cardDraft.cornerOrnament || 'none';
      prevCard.dataset.albCardLift = cardDraft.hoverLift === false ? '0' : '1';
      prevCard.style.setProperty('--alb-card-radius', (cardDraft.radius ?? 18) + 'px');
      prevCard.style.setProperty('--alb-card-border-w', (cardDraft.borderWidth ?? 1) + 'px');
      prevCard.style.setProperty('--alb-card-pad', (cardDraft.padding ?? 12) + 'px');
      if (cardDraft.bg) prevCard.style.setProperty('--alb-card-bg', cardDraft.bg);
      else prevCard.style.setProperty('--alb-card-bg', resolveTokens(design).tokens.panel);
      if (cardDraft.borderColor) prevCard.style.setProperty('--alb-card-border-c', cardDraft.borderColor);
      else prevCard.style.setProperty('--alb-card-border-c', resolveTokens(design).tokens.line);
      draftBadge.hidden = !isDraftDirty();
    };

    const g1 = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'المادة والشكل الهندسي للبطاقات' })]);
    g1.append(controlRow('نمط المادة الجاهز', makeSelect([
      ['default', 'افتراضي الثيم'],
      ['glass', 'زجاجي شفاف'],
      ['oil', 'زيتي ناعم'],
      ['floating', 'عائم مرتفع'],
      ['glossy', 'لامع خفيف'],
      ['paper', 'ورقي دافئ'],
      ['gradient', 'متدرج خافت'],
      ['ambient', 'توهج محيطي'],
      ['artistic', 'فني مزخرف']
    ], cardDraft.preset || 'default', (v) => { cardDraft.preset = v; previewApply(); }, 'نمط المادة')));
    g1.append(controlRow('شكل البطاقة', makeSeg([['rounded', 'مستدير'], ['sharp', 'حاد'], ['arch', 'مقوّس'], ['capsule', 'ناعم جداً']], cardDraft.shape || 'rounded', (v) => { cardDraft.shape = v; previewApply(); })));
    g1.append(controlRow('زخرفة الزوايا والإطار', makeSeg([['none', 'بدون'], ['gold-frame', 'إطار داخلي'], ['brackets', 'علوي وسفلي'], ['dots', 'منقّط'], ['diamond', 'بارز']], cardDraft.cornerOrnament || 'none', (v) => { cardDraft.cornerOrnament = v; previewApply(); })));
    g1.append(controlRow('الظل والعمق', makeSeg([['none', 'بلا ظل'], ['soft', 'ناعم'], ['deep', 'عميق'], ['glow', 'متوهج']], cardDraft.shadow || 'soft', (v) => { cardDraft.shadow = v; previewApply(); })));
    g1.append(controlRow('استدارة البطاقة', makeRange(0, 32, 1, cardDraft.radius ?? 18, 'px', (v) => { cardDraft.radius = v; previewApply(); }).wrap));
    g1.append(controlRow('سماكة الحدود', makeRange(0, 4, 1, cardDraft.borderWidth ?? 1, 'px', (v) => { cardDraft.borderWidth = v; previewApply(); }).wrap));
    g1.append(controlRow('الحشو الداخلي', makeRange(6, 26, 1, cardDraft.padding ?? 12, 'px', (v) => { cardDraft.padding = v; previewApply(); }).wrap));
    g1.append(controlRow('رفع خفيف عند التمرير', makeSwitch(cardDraft.hoverLift !== false, 'رفع عند التمرير', (v) => { cardDraft.hoverLift = v; previewApply(); })));
    const cGrid = el('div', { class: 'alb-color-grid' });
    const bgPick = el('input', { type: 'color', value: safeColor(cardDraft.bg, resolveTokens(design).tokens.panel) });
    bgPick.addEventListener('input', () => { cardDraft.bg = bgPick.value; previewApply(); });
    const bgReset = el('button', { type: 'button', class: 'ghost small', text: 'إزالة' });
    bgReset.title = 'إرجاع خلفية البطاقة للون الثيم الافتراضي';
    bgReset.addEventListener('click', () => {
      cardDraft.bg = '';
      bgPick.value = safeColor(resolveTokens(design).tokens.panel, '#ffffff');
      previewApply();
    });
    const bdPick = el('input', { type: 'color', value: safeColor(cardDraft.borderColor, resolveTokens(design).tokens.line) });
    bdPick.addEventListener('input', () => { cardDraft.borderColor = bdPick.value; previewApply(); });
    const bdReset = el('button', { type: 'button', class: 'ghost small', text: 'إزالة' });
    bdReset.title = 'إرجاع لون إطار البطاقة للون الثيم الافتراضي';
    bdReset.addEventListener('click', () => {
      cardDraft.borderColor = '';
      bdPick.value = safeColor(resolveTokens(design).tokens.line, '#d6d0c4');
      previewApply();
    });
    cGrid.append(
      el('div', { class: 'alb-color-item' }, [bgPick, el('div', { class: 'alb-color-info' }, [el('span', { text: 'خلفية مخصصة للبطاقات' })]), bgReset]),
      el('div', { class: 'alb-color-item' }, [bdPick, el('div', { class: 'alb-color-info' }, [el('span', { text: 'لون إطار مخصص' })]), bdReset])
    );
    g1.append(cGrid);
    bodyEl.append(g1);

    const actions = el('div', { class: 'alb-actions' });
    const applyBtn = el('button', { type: 'button', class: 'pri', text: 'تطبيق التخصيص وحفظه' });
    applyBtn.addEventListener('click', () => {
      design.cardStyle = { ...cardDraft, savedPresets: design.cardStyle?.savedPresets || {} };
      persist(); applyDesign(); previewApply();
      toast?.('تم تطبيق تخصيص الواجهة وحفظه');
    });
    const cancelBtn = el('button', { type: 'button', text: 'إلغاء التغييرات' });
    cancelBtn.addEventListener('click', () => {
      cardDraft = JSON.parse(JSON.stringify(design.cardStyle));
      applyDesign();
      buildCustomizeSection(bodyEl);
      toast?.('أُلغيت التغييرات غير المحفوظة');
    });
    const resetBtn = el('button', { type: 'button', class: 'danger', text: 'استعادة الافتراضي' });
    resetBtn.addEventListener('click', () => {
      const keep = design.cardStyle?.savedPresets || {};
      design.cardStyle = { ...JSON.parse(JSON.stringify(DEFAULT_DESIGN.cardStyle)), savedPresets: keep };
      cardDraft = JSON.parse(JSON.stringify(design.cardStyle));
      persist(); applyDesign(); buildCustomizeSection(bodyEl);
      toast?.('أُعيد تخصيص البطاقات للافتراضي');
    });
    actions.append(applyBtn, cancelBtn, resetBtn);
    bodyEl.append(actions);

    // Saved Card Presets
    const saveBlock = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'الأنماط المحفوظة للواجهة' })]);
    const pRow = el('div', { class: 'alb-theme-manage' });
    const pName = el('input', { type: 'text', placeholder: 'اسم النمط المحفوظ', maxlength: '32' });
    const pSave = el('button', { type: 'button', text: 'حفظ كنمط' });
    pSave.addEventListener('click', () => {
      const nm = pName.value.trim();
      if (!nm) { toast?.('اكتب اسماً للنمط'); return; }
      design.cardStyle.savedPresets = design.cardStyle.savedPresets || {};
      design.cardStyle.savedPresets['cp-' + Date.now().toString(36)] = {
        name: nm,
        data: { ...cardDraft, savedPresets: undefined }
      };
      persist(); buildCustomizeSection(bodyEl); toast?.('تم حفظ النمط');
    });
    pRow.append(pName, pSave);
    saveBlock.append(pRow);
    const chips = el('div', { class: 'alb-preset-chips' });
    Object.entries(design.cardStyle.savedPresets || {}).forEach(([id, item]) => {
      const c = el('span', { class: 'alb-preset-chip' });
      const u = el('button', { type: 'button', text: item.name || 'نمط' });
      u.addEventListener('click', () => {
        cardDraft = { ...DEFAULT_DESIGN.cardStyle, ...(item.data || {}), savedPresets: design.cardStyle.savedPresets };
        design.cardStyle = JSON.parse(JSON.stringify(cardDraft));
        persist(); applyDesign(); buildCustomizeSection(bodyEl);
      });
      const d = el('button', { type: 'button', class: 'ghost danger', text: '×' });
      d.addEventListener('click', () => { delete design.cardStyle.savedPresets[id]; persist(); buildCustomizeSection(bodyEl); });
      c.append(u, d);
      chips.append(c);
    });
    if (chips.childElementCount) saveBlock.append(chips);
    bodyEl.append(saveBlock);

    previewApply();
    window.__scanSelects?.(bodyEl);
  }

  // =========================================================================
  // «تخصيص خطوط الواجهة والمستودع الموحد» — Connected to window.MaktabatunaFonts
  // =========================================================================
  const buildUnifiedFontSelect = (currentVal, onChange, ariaLabel) => {
    const sel = el('select', { 'aria-label': ariaLabel || '' });
    if (window.MaktabatunaFonts?.populateSelect) {
      window.MaktabatunaFonts.populateSelect(sel, { currentValue: currentVal });
    } else {
      [['AmiriLocal', 'أميري'], ['CairoLocal', 'القاهرة'], ['NaskhLocal', 'نسخ عربي']].forEach(([v, t]) => sel.add(new Option(t, v)));
      sel.value = currentVal || 'AmiriLocal';
    }
    sel.addEventListener('change', async () => {
      await window.MaktabatunaFonts?.ensureFontLoaded?.(sel.value);
      onChange(sel.value);
    });
    return sel;
  };
  function buildTypographySection(bodyEl) {
    bodyEl.replaceChildren();
    const uf = design.uiFonts || (design.uiFonts = JSON.parse(JSON.stringify(DEFAULT_DESIGN.uiFonts)));
    const box = el('div', { class: 'alb-font-preview-box' }, [
      el('div', { class: 'fp-head', text: 'مكتبتنا — فضاء القراءة والبحث العربي' }),
      el('div', { class: 'fp-body', text: 'تُطبّق هذه الخطوط على الواجهة الرئيسية والقوائم والأزرار والعناوين فقط، وتبقى خطوط القارئ مستقلة تماماً كما تختارها داخل الكتاب.' })
    ]);
    bodyEl.append(box);

    const g = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'خطوط الواجهة الرئيسية (متصلة بالمستودع الموحد)' })]);
    g.append(controlRow('خط العناوين الرئيسية', buildUnifiedFontSelect(uf.headFont || 'AmiriLocal', (v) => { uf.headFont = v; persist(); applyDesign(); }, 'خط العناوين')));
    g.append(controlRow('خط نصوص الواجهة والقوائم', buildUnifiedFontSelect(uf.bodyFont || 'CairoLocal', (v) => { uf.bodyFont = v; persist(); applyDesign(); }, 'خط الواجهة')));
    g.append(controlRow('سُمك العناوين', makeSeg([[400, 'عادي'], [600, 'متوسط'], [700, 'عريض'], [800, 'ثقيل']], uf.headWeight || 700, (v) => { uf.headWeight = +v; persist(); applyDesign(); })));
    g.append(controlRow('سُمك نصوص الواجهة', makeSeg([[400, 'عادي'], [500, 'متوسط'], [600, 'شبه عريض'], [700, 'عريض']], uf.bodyWeight || 400, (v) => { uf.bodyWeight = +v; persist(); applyDesign(); })));
    g.append(controlRow('تباعد الأحرف الخفيف', makeRange(-0.02, 0.08, 0.005, uf.tracking || 0, 'em', (v) => { uf.tracking = v; persist(); applyDesign(); }).wrap));
    g.append(controlRow('ارتفاع السطر للواجهة', makeRange(1.35, 2.0, 0.05, uf.lineHeight || 1.65, '', (v) => { uf.lineHeight = v; persist(); applyDesign(); }).wrap));
    bodyEl.append(g);

    const resetBtn = el('button', { type: 'button', text: 'استعادة خطوط الواجهة الافتراضية' });
    resetBtn.addEventListener('click', () => {
      design.uiFonts = JSON.parse(JSON.stringify(DEFAULT_DESIGN.uiFonts));
      persist(); applyDesign(); buildTypographySection(bodyEl);
      toast?.('أُعيدت خطوط الواجهة الافتراضية');
    });
    const repoDlgBtn = el('button', { type: 'button', class: 'pri', text: 'فتح نافذة مستودع الخطوط' });
    repoDlgBtn.addEventListener('click', () => window.MaktabatunaFonts?.openFontsDialog?.());
    bodyEl.append(el('div', { class: 'alb-actions' }, [repoDlgBtn, resetBtn]));

    const managerHost = el('div', { class: 'alb-setting-block', id: 'albFontRepoHost' });
    if (window.MaktabatunaFonts?.renderFontManagerUI) {
      window.MaktabatunaFonts.renderFontManagerUI(managerHost);
      bodyEl.append(managerHost);
    }
    window.__scanSelects?.(bodyEl);
  }
  document.addEventListener('maktabatuna:fonts-changed', () => {
    try {
      applyDesign();
      if (sectionRefs.typography && openSet.has('typography')) buildTypographySection(sectionRefs.typography.body);
      if (sectionRefs.covers && openSet.has('covers')) buildCoversSection(sectionRefs.covers.body);
      if (sectionRefs.export && openSet.has('export')) buildExportSection(sectionRefs.export.body);
    } catch (_) {}
  });

  // Book Cover Studio state & builder
  let coverDraft = { bookKey: '', template: 'arabesque', shape: 'circle', a: '#155f52', b: '#0c3730', g: '#d8b770', ornament: 'arabesque', position: 'center', authorPosition: 'bottom', font: 'amiri', opacity: 0.42, titleScale: 1, variant: 0 };
  let coverPreviewNode = null;
  const libraryBooks = () => (Array.isArray(S?.booksArr) ? S.booksArr.filter(Boolean) : []);

  function loadCoverDraft(key) {
    coverDraft.bookKey = key || '';
    const m = S?.books?.get(key);
    if (!m) return;
    coverDraft = { ...defaultCover(m), ...(design.covers?.[key] || {}), bookKey: key, variant: 0 };
  }
  function updateCoverPreview() {
    if (!coverPreviewNode) return;
    const m = S?.books?.get(coverDraft.bookKey);
    const sample = m || { key: 'preview-sample', title: 'مختصر الفقه والآداب للباحثين والطلاب', author: 'نموذج معاينة الغلاف' };
    coverPreviewNode.innerHTML = coverMarkup(sample, false, coverDraft);
  }
  function buildCoversSection(bodyEl) {
    bodyEl.replaceChildren();
    const list = libraryBooks();
    if (!coverDraft.bookKey && list[0]) loadCoverDraft(list[0].key);

    const editor = el('div', { class: 'alb-cover-editor' });
    const prevWrap = el('div', { class: 'alb-cover-preview' });
    coverPreviewNode = el('div');
    prevWrap.append(coverPreviewNode, el('small', { class: 'mute', text: 'معاينة فورية مع تحجيم ذكي للعنوان العربي الطويل' }));

    const controls = el('div', { class: 'alb-cover-controls' });
    const bookSel = el('select', { id: 'albCoverBook', 'aria-label': 'اختيار الكتاب' });
    if (list.length) {
      list.forEach((m) => bookSel.append(el('option', { value: m.key, text: `${bookTitle(m) || 'كتاب'} — ${authorLine(m) || 'غير محدد'}` })));
      if (list.some((m) => m.key === coverDraft.bookKey)) bookSel.value = coverDraft.bookKey;
      else { bookSel.value = list[0].key; loadCoverDraft(list[0].key); }
    } else {
      bookSel.append(el('option', { value: '', text: 'معاينة نموذجية (لا توجد كتب مفهرسة بعد)' }));
    }
    bookSel.addEventListener('change', () => {
      loadCoverDraft(bookSel.value);
      buildCoversSection(bodyEl);
    });
    controls.append(el('label', { class: 'alb-field' }, [el('span', { text: 'الكتاب' }), bookSel]));

    const templSel = makeSelect(TEMPLATE_LIST, coverDraft.template, (v) => { coverDraft.template = v; updateCoverPreview(); }, 'قالب الغلاف');
    controls.append(el('label', { class: 'alb-field' }, [el('span', { text: 'قالب الغلاف (20 تصميماً)' }), templSel]));

    const shapeSel = makeSelect(SHAPE_LIST, coverDraft.shape || 'none', (v) => { coverDraft.shape = v; updateCoverPreview(); }, 'الشكل الهندسي');
    controls.append(el('label', { class: 'alb-field' }, [el('span', { text: 'الشكل الهندسي الداخلي' }), shapeSel]));

    const ornSel = makeSelect(COVER_ORNAMENTS, coverDraft.ornament, (v) => { coverDraft.ornament = v; updateCoverPreview(); }, 'الزخرفة');
    controls.append(el('label', { class: 'alb-field' }, [el('span', { text: 'نقش الخلفية' }), ornSel]));

    const colGrid = el('div', { class: 'alb-color-grid' });
    [['a', 'اللون الأساسي'], ['b', 'اللون الثانوي'], ['g', 'لون الزخرفة والإطار']].forEach(([k, label]) => {
      const i = el('input', { type: 'color', value: safeColor(coverDraft[k], '#155f52') });
      i.addEventListener('input', () => { coverDraft[k] = i.value; updateCoverPreview(); });
      colGrid.append(el('div', { class: 'alb-color-item' }, [i, el('div', { class: 'alb-color-info' }, [el('span', { text: label })])]));
    });
    controls.append(colGrid);

    controls.append(controlRow('موضع العنوان', makeSeg([['top', 'أعلى'], ['center', 'وسط'], ['bottom', 'أسفل']], coverDraft.position, (v) => { coverDraft.position = v; updateCoverPreview(); })));
    controls.append(controlRow('موضع المؤلف', makeSeg([['top', 'أعلى'], ['bottom', 'أسفل']], coverDraft.authorPosition, (v) => { coverDraft.authorPosition = v; updateCoverPreview(); })));
    controls.append(controlRow('خط الغلاف', buildUnifiedFontSelect(coverDraft.font === 'cairo' ? 'CairoLocal' : (coverDraft.font === 'amiri' ? 'AmiriLocal' : (coverDraft.font || 'AmiriLocal')), (v) => { coverDraft.font = v; updateCoverPreview(); }, 'خط الغلاف')));
    controls.append(controlRow('حجم العنوان الإضافي', makeRange(0.7, 1.35, 0.05, coverDraft.titleScale || 1, 'x', (v) => { coverDraft.titleScale = v; updateCoverPreview(); }).wrap));
    controls.append(controlRow('شفافية الزخرفة', makeRange(0, 1, 0.04, coverDraft.opacity ?? 0.42, '', (v) => { coverDraft.opacity = v; updateCoverPreview(); }).wrap));

    const actions = el('div', { class: 'alb-actions' });
    const nextVariant = el('button', { type: 'button', text: 'توليد نمط ثابت آخر' });
    nextVariant.addEventListener('click', () => {
      const m = S?.books?.get(coverDraft.bookKey) || { key: 'preview-sample', title: 'مختصر الفقه والآداب' };
      const nv = (coverDraft.variant || 0) + 1;
      coverDraft = { ...defaultCover(m, nv), bookKey: coverDraft.bookKey, variant: nv };
      buildCoversSection(bodyEl);
      toast?.('معاينة ثابتة جديدة — اضغط «حفظ الغلاف» لتثبيتها');
    });
    const saveBtn = el('button', { type: 'button', class: 'pri', text: 'حفظ الغلاف' });
    saveBtn.addEventListener('click', () => {
      const m = S?.books?.get(coverDraft.bookKey);
      if (!m) { toast?.('اختر كتاباً مفهرساً أولاً'); return; }
      if (originalCover(m)) { toast?.('هذا الكتاب له غلاف أصلي؛ لم يُستبدل.'); return; }
      design.covers = design.covers || {};
      design.covers[m.key] = {
        template: coverDraft.template, shape: coverDraft.shape, a: safeColor(coverDraft.a, '#155f52'),
        b: safeColor(coverDraft.b, '#0c3730'), g: safeColor(coverDraft.g, '#d8b770'),
        ornament: coverDraft.ornament, position: coverDraft.position, authorPosition: coverDraft.authorPosition,
        font: coverDraft.font, opacity: coverDraft.opacity, titleScale: coverDraft.titleScale
      };
      persist();
      if (typeof renderLibrary === 'function') renderLibrary();
      if (typeof renderHome === 'function') renderHome();
      toast?.('تم حفظ الغلاف المخصص');
    });
    const resetBtn = el('button', { type: 'button', text: 'استعادة الافتراضي للكتاب' });
    resetBtn.addEventListener('click', () => {
      const m = S?.books?.get(coverDraft.bookKey);
      if (!m) return;
      if (design.covers) delete design.covers[m.key];
      persist();
      loadCoverDraft(m.key);
      buildCoversSection(bodyEl);
      if (typeof renderLibrary === 'function') renderLibrary();
      toast?.('استُعيد الغلاف التوليدي الثابت لهذا الكتاب');
    });
    actions.append(nextVariant, saveBtn, resetBtn);
    controls.append(actions);
    controls.append(el('div', { class: 'alb-help-note', text: 'كل كتاب يحصل تلقائياً على غلاف متنوع وثابت مشتق من معرّفه فلا يتغير عند إعادة الفتح، ولا تُستبدل الأغلفة المخصصة أو الأصلية أبداً.' }));

    editor.append(prevWrap, controls);
    bodyEl.append(editor);
    updateCoverPreview();
    window.__scanSelects?.(bodyEl);
  }

  window.openCoverEditor = (key) => {
    openSet.add('covers');
    if (key && S?.books?.has(key)) loadCoverDraft(key);
    syncAccordionState();
    buildCoversSection(sectionRefs.covers.body);
    showTab?.('index');
    $('albDesignCenter')?.scrollIntoView({ behavior: design.motion === 'off' ? 'auto' : 'smooth', block: 'start' });
  };

  // Arabic Ornaments & Motion Studio
  let ornPreviewLayer = null;
  let ornPreviewWrap = null;
  function updateOrnPreview() {
    if (!ornPreviewLayer) return;
    const url = buildOrnamentDataUrl(design.ornament, design.ornamentColor, design.ornamentRotate, design.ornamentFlip, design.ornamentSpacing);
    const om = design.ornamentMotion || DEFAULT_DESIGN.ornamentMotion;
    const effDur = Math.max(2, (Number(om.duration) || 24) / Math.max(0.25, Number(om.speed) || 1));
    ornPreviewLayer.style.backgroundImage = url;
    ornPreviewLayer.style.backgroundSize = `${design.ornamentSize}px ${design.ornamentSize}px`;
    ornPreviewLayer.style.backgroundRepeat = design.ornamentRepeat;
    ornPreviewLayer.style.backgroundPosition = design.ornamentAlign;
    const opVal = Number(design.ornamentOpacity);
    const previewOp = design.ornament === 'none' || !Number.isFinite(opVal) || opVal <= 0
      ? 0
      : Math.max(0.12, Math.min(1, opVal * 3));
    ornPreviewLayer.style.opacity = String(previewOp);
    ornPreviewLayer.style.animationName = (om.enabled && om.type !== 'none' && design.ornament !== 'none' && design.motion !== 'off') ? ornamentAnimName(om.type) : 'none';
    ornPreviewLayer.style.animationDuration = `${effDur.toFixed(2)}s`;
    ornPreviewLayer.style.animationDirection = om.direction || 'normal';
    ornPreviewLayer.style.animationIterationCount = String(om.repeat || 'infinite');
    ornPreviewWrap?.classList.toggle('is-paused', !om.enabled);
  }

  function buildOrnamentsSection(bodyEl) {
    bodyEl.replaceChildren();
    ornPreviewWrap = el('div', { class: 'alb-orn-preview-wrap' });
    ornPreviewLayer = el('div', { class: 'alb-orn-preview-layer' });
    ornPreviewWrap.append(ornPreviewLayer, el('span', { class: 'alb-orn-preview-label', text: 'معاينة حية للزخرفة والحركة' }));
    bodyEl.append(ornPreviewWrap);

    const g1 = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'الزخرفة الهندسية والخطية' })]);
    g1.append(controlRow('النمط (21 زخرفة أصلية)', makeSelect(ORNAMENT_LIST, design.ornament, (v) => { design.ornament = v; persist(); applyDesign(); updateOrnPreview(); }, 'نمط الزخرفة')));
    const oc = el('input', { type: 'color', value: safeColor(design.ornamentColor, '#b28b4e') });
    oc.addEventListener('input', () => { design.ornamentColor = oc.value; persist(); applyDesign(); updateOrnPreview(); });
    g1.append(controlRow('لون الزخرفة', oc));
    g1.append(controlRow('الشفافية', makeRange(0, 0.35, 0.005, design.ornamentOpacity, '', (v) => { design.ornamentOpacity = v; persist(); applyDesign(); updateOrnPreview(); }).wrap));
    g1.append(controlRow('الحجم', makeRange(24, 180, 2, design.ornamentSize, 'px', (v) => { design.ornamentSize = v; persist(); applyDesign(); updateOrnPreview(); }).wrap));
    g1.append(controlRow('التدوير', makeRange(0, 360, 5, design.ornamentRotate, '°', (v) => { design.ornamentRotate = v; persist(); applyDesign(); updateOrnPreview(); }).wrap));
    g1.append(controlRow('المسافة الداخلية', makeRange(0, 24, 1, design.ornamentSpacing, 'px', (v) => { design.ornamentSpacing = v; persist(); applyDesign(); updateOrnPreview(); }).wrap));
    g1.append(controlRow('الانعكاس', makeSeg([['none', 'بلا'], ['x', 'أفقي'], ['y', 'عمودي'], ['both', 'مزدوج']], design.ornamentFlip, (v) => { design.ornamentFlip = v; persist(); applyDesign(); updateOrnPreview(); })));
    g1.append(controlRow('التكرار', makeSelect([['repeat', 'شبكة كاملة'], ['repeat-x', 'أفقي فقط'], ['repeat-y', 'عمودي فقط'], ['no-repeat', 'وحدة واحدة']], design.ornamentRepeat, (v) => { design.ornamentRepeat = v; persist(); applyDesign(); updateOrnPreview(); }, 'التكرار')));
    g1.append(controlRow('المحاذاة', makeSelect([['center', 'وسط'], ['top', 'أعلى'], ['bottom', 'أسفل'], ['top right', 'أعلى اليمين'], ['top left', 'أعلى اليسار']], design.ornamentAlign, (v) => { design.ornamentAlign = v; persist(); applyDesign(); updateOrnPreview(); }, 'المحاذاة')));
    g1.append(controlRow('الطبقة', makeSeg([['back', 'خلفية'], ['overlay', 'فوقية لطيفة']], design.ornamentLayer, (v) => { design.ornamentLayer = v; persist(); applyDesign(); })));
    g1.append(controlRow('قناع التدرج', makeSeg([['fade', 'تلاشي سفلي'], ['vignette', 'بيضاوي'], ['none', 'كامل']], design.ornamentMask, (v) => { design.ornamentMask = v; persist(); applyDesign(); })));
    bodyEl.append(g1);

    const om = design.ornamentMotion || (design.ornamentMotion = { ...DEFAULT_DESIGN.ornamentMotion });
    const g2 = el('div', { class: 'alb-setting-block' }, [
      el('h4', { text: 'محرك حركة الزخارف' }),
      el('p', { class: 'alb-setting-desc', text: 'حركة GPU هادئة تحترم إعداد تقليل الحركة في الجهاز والنظام.' })
    ]);
    let pauseBtn;
    const motionSwitch = makeSwitch(om.enabled, 'تفعيل حركة الزخارف', (v) => {
      om.enabled = v;
      if (pauseBtn) pauseBtn.textContent = om.enabled ? 'إيقاف مؤقت' : 'تشغيل المعاينة';
      persist();
      applyDesign();
      updateOrnPreview();
    });
    g2.append(controlRow('تفعيل الحركة', motionSwitch));
    g2.append(controlRow('نوع الحركة', makeSelect([['drift', 'انسياب'], ['float', 'طفو'], ['rotate', 'دوران بطيء'], ['pulse', 'نبض شفافية'], ['breathe', 'تنفّس هادئ'], ['none', 'بدون']], om.type, (v) => { om.type = v; persist(); applyDesign(); updateOrnPreview(); }, 'نوع الحركة')));
    g2.append(controlRow('الاتجاه', makeSeg([['normal', 'عادي'], ['reverse', 'معكوس'], ['alternate', 'متردد']], om.direction, (v) => { om.direction = v; persist(); applyDesign(); updateOrnPreview(); })));
    g2.append(controlRow('السرعة', makeRange(0.25, 3, 0.25, om.speed, 'x', (v) => { om.speed = v; persist(); applyDesign(); updateOrnPreview(); }).wrap));
    g2.append(controlRow('شدة التأثير', makeRange(1, 10, 1, om.intensity, '', (v) => { om.intensity = v; persist(); applyDesign(); updateOrnPreview(); }).wrap));
    g2.append(controlRow('المدة الأساسية', makeRange(4, 60, 2, om.duration, 'ث', (v) => { om.duration = v; persist(); applyDesign(); updateOrnPreview(); }).wrap));
    g2.append(controlRow('عدد التكرار', makeSeg([['infinite', 'مستمر'], ['1', 'مرة'], ['2', 'مرتان'], ['3', '3 مرات']], String(om.repeat), (v) => { om.repeat = v; persist(); applyDesign(); updateOrnPreview(); })));
    pauseBtn = el('button', { type: 'button', text: om.enabled ? 'إيقاف مؤقت' : 'تشغيل المعاينة' });
    pauseBtn.addEventListener('click', () => {
      om.enabled = !om.enabled;
      motionSwitch.setAttribute('aria-checked', String(om.enabled));
      pauseBtn.textContent = om.enabled ? 'إيقاف مؤقت' : 'تشغيل المعاينة';
      persist();
      applyDesign();
      updateOrnPreview();
    });
    g2.append(el('div', { class: 'alb-actions' }, [pauseBtn]));
    bodyEl.append(g2);

    updateOrnPreview();
    window.__scanSelects?.(bodyEl);
  }

  function buildReadingSection(bodyEl) {
    bodyEl.replaceChildren();
    const g = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'الوصول وسلوك الحركة العام' })]);
    g.append(controlRow('مستوى الحركة في كامل التطبيق', makeSeg([['normal', 'عادية'], ['reduced', 'مخففة'], ['off', 'متوقفة']], design.motion, (v) => { design.motion = v; persist(); applyDesign(); updateOrnPreview(); })));
    g.append(el('p', { class: 'alb-help-note', text: 'يحترم التطبيق تلقائياً تفضيل prefers-reduced-motion في نظام جهازك.' }));
    bodyEl.append(g);

    const g2 = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'إعدادات القارئ والحواشي' })]);
    g2.append(el('p', { class: 'alb-setting-desc', text: 'تحكم الخط والتباعد والعرض والحواشي محفوظ لكل قراءة دون المساس بعلاماتك أو تظليلاتك.' }));
    const openReaderBtn = el('button', { type: 'button', class: 'pri', text: 'فتح إعدادات القارئ' });
    openReaderBtn.addEventListener('click', () => {
      if (typeof window.openRS === 'function') window.openRS(1);
      else showTab?.('reader');
    });
    const resetReaderBtn = el('button', { type: 'button', text: 'إعادة تفضيلات القارئ للافتراضي' });
    resetReaderBtn.addEventListener('click', async () => {
      const ok = await window.appConfirm?.('إعادة تفضيلات القارئ', 'سيُعاد خط وحواف وألوان القارئ للوضع الافتراضي دون المساس بعلاماتك أو كتبك.', { ok: 'إعادة', danger: true });
      if (!ok) return;
      if (typeof window.resetReaderPreferences === 'function') {
        window.resetReaderPreferences();
      } else {
        try { localStorage.removeItem('ab2'); } catch (_) {}
      }
      toast?.('أُعيدت تفضيلات القارئ للافتراضي');
    });
    g2.append(el('div', { class: 'alb-actions' }, [openReaderBtn, resetReaderBtn]));
    bodyEl.append(g2);
  }

  // =========================================================================
  // Export, PDF Cover & Paper / Share Design Studio
  // =========================================================================
  const EXPORT_COVER_TEMPLATES = {
    'emerald-gold': { label: 'زمردي وذهبي (افتراضي)', bg: '#155f52', acc: '#0c3730', gold: '#d8b770', text: '#fff8ea' },
    'classic-border': { label: 'إطار كلاسيكي فاتح', bg: '#f6efe0', acc: '#dfd1b4', gold: '#8c6b32', text: '#1f2b27' },
    'minimal-modern': { label: 'حديث هادئ', bg: '#eef1f4', acc: '#dde3ea', gold: '#1d4ed8', text: '#17202b' },
    'royal-manuscript': { label: 'مخطوط ملكي', bg: '#4e1f30', acc: '#2b1019', gold: '#e3c07b', text: '#fff6e8' },
    'dark-academic': { label: 'أكاديمي داكن', bg: '#18222c', acc: '#0f161d', gold: '#c9a96e', text: '#f3ede0' }
  };
  const EXPORT_PAPER_TEMPLATES = {
    ivory: { label: 'عاجي دافئ', bg: '#fdfaf3', ink: '#1d2623', acc: '#155f52', border: 'double' },
    white: { label: 'أبيض مطبعي ناصع', bg: '#ffffff', ink: '#161b1d', acc: '#254c46', border: 'single' },
    parchment: { label: 'ورق مخطوط قديم', bg: '#f2e6cf', ink: '#322414', acc: '#7a5828', border: 'ornate' },
    academic: { label: 'أكاديمي متوازن', bg: '#f7f8fa', ink: '#182029', acc: '#1e3a5f', border: 'single' },
    emerald: { label: 'نسخة زمردية راقية', bg: '#f2f7f4', ink: '#132822', acc: '#155f52', border: 'double' },
    'dark-ink': { label: 'ليلي داكن للمشاركة', bg: '#141a1d', ink: '#ece7dc', acc: '#c9a96e', border: 'ornate' },
    minimal: { label: 'بسيط بلا إطار', bg: '#ffffff', ink: '#1f2426', acc: '#5f6b6d', border: 'none' }
  };
  const EXP_DEF = REG.EXPORT_DEFAULTS || {};
  const ensureExportState = () => {
    if (!design.exportSettings || typeof design.exportSettings !== 'object') {
      design.exportSettings = JSON.parse(JSON.stringify(EXP_DEF));
    }
    return design.exportSettings;
  };
  let cachedExportCover = undefined;
  const loadExportCoverImage = async () => {
    if (cachedExportCover !== undefined) return cachedExportCover;
    try {
      if (typeof kvGet === 'function') {
        const val = await kvGet('exportCoverImage', '');
        cachedExportCover = typeof val === 'string' && val.startsWith('data:image/') ? val : '';
      } else {
        cachedExportCover = '';
      }
    } catch (_) {
      cachedExportCover = '';
    }
    return cachedExportCover;
  };
  const saveExportCoverImage = async (dataUrl) => {
    const clean = typeof dataUrl === 'string' && dataUrl.startsWith('data:image/') ? dataUrl : '';
    cachedExportCover = clean;
    try {
      if (typeof kvSet === 'function') await kvSet('exportCoverImage', clean);
    } catch (err) {
      toast?.('تعذر حفظ صورة الغلاف في قاعدة المتصفح');
      throw err;
    }
    return clean;
  };
  const resizeCoverFileToDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح'));
      img.onload = () => {
        const maxSide = 1600;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (!w || !h) return reject(new Error('أبعاد الصورة غير صالحة'));
        if (Math.max(w, h) > maxSide) {
          const r = maxSide / Math.max(w, h);
          w = Math.round(w * r);
          h = Math.round(h * r);
        }
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const type = file.type === 'image/png' && file.size < 450 * 1024 ? 'image/png' : 'image/jpeg';
        resolve(cv.toDataURL(type, 0.86));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });

  function buildExportSection(bodyEl) {
    bodyEl.replaceChildren();
    const es = ensureExportState();
    const previews = el('div', { class: 'alb-export-previews' });

    const coverCard = el('div', { class: 'alb-exp-prev-card' });
    const coverPrev = el('div', { class: 'alb-exp-cover-prev' });
    const coverOv = el('div', { class: 'ec-overlay' });
    const coverFrame = el('div', { class: 'ec-frame' });
    const coverBrand = el('div', { class: 'ec-brand' });
    const coverTitleEl = el('div', { class: 'ec-title' });
    const coverSubEl = el('div', { class: 'ec-sub' });
    const coverMetaEl = el('div', { class: 'ec-meta' });
    const coverBadge = el('span', { class: 'ec-img-badge', text: 'صورة مخصصة' });
    const coverInner = el('div', { class: 'ec-inner' }, [
      coverBrand,
      el('div', {}, [coverTitleEl, coverSubEl]),
      coverMetaEl
    ]);
    coverPrev.append(coverOv, coverFrame, coverInner, coverBadge);
    coverCard.append(coverPrev, el('small', { text: 'معاينة غلاف PDF والكتاب' }));

    const paperCard = el('div', { class: 'alb-exp-prev-card' });
    const paperPrev = el('div', { class: 'alb-exp-paper-prev' });
    const epHead = el('div', { class: 'ep-head' }, [el('span', { text: 'عنوان الكتاب' }), el('span', { text: 'ص ١٢' })]);
    const epBody = el('div', { class: 'ep-body', text: 'العلمُ نورٌ يهدي صاحبه إلى الفهم الدقيق، ويجمع بين التحقيق الرصين وحسن العرض والبيان الواضح في الصفحات العربية الأصيلة.' });
    const epFn = el('div', { class: 'ep-fn', text: '(١) حاشية نموذجية توضّح شكل الفصل وحجم الخط عند التصدير.' });
    const epFoot = el('div', { class: 'ep-foot' }, [el('span', { text: 'مكتبتنا' }), el('span', { text: '١٢' })]);
    paperPrev.append(epHead, epBody, epFn, epFoot);
    paperCard.append(paperPrev, el('small', { text: 'معاينة تصميم الورقة وصورة الصفحة' }));
    previews.append(coverCard, paperCard);
    bodyEl.append(previews);

    const refreshPreviews = () => {
      const hasCustomImg = !!(cachedExportCover && es.coverMode === 'custom');
      coverPrev.style.opacity = es.includeCover && es.coverMode !== 'none' ? '1' : '0.38';
      coverPrev.style.backgroundImage = hasCustomImg ? `url("${cachedExportCover}")` : `linear-gradient(155deg, ${safeColor(es.coverBg, '#155f52')}, ${safeColor(es.coverAccent, '#0c3730')})`;
      coverPrev.style.color = safeColor(es.coverTextColor, '#fff8ea');
      coverFrame.style.color = safeColor(es.coverGold, '#d8b770');
      coverFrame.style.display = es.coverTemplate === 'minimal-modern' ? 'none' : '';
      coverOv.style.background = hasCustomImg
        ? `rgba(0,0,0,${Math.max(0, Math.min(0.9, Number(es.coverOverlayOpacity) || 0))})`
        : 'none';
      coverBrand.textContent = es.shareWatermark || 'مكتبتنا';
      coverTitleEl.textContent = es.coverTitle || 'عنوان الكتاب المصدّر';
      coverSubEl.textContent = es.coverSubtitle || '';
      coverSubEl.style.display = es.coverSubtitle ? '' : 'none';
      coverMetaEl.textContent = es.includeMetadata
        ? [es.coverAuthor || 'اسم المؤلف', es.coverPublisher || 'دار النشر'].filter(Boolean).join(' · ')
        : '';
      coverBadge.style.display = hasCustomImg ? '' : 'none';

      paperPrev.className = `alb-exp-paper-prev ep-b-${es.paperBorder || 'double'}`;
      paperPrev.style.background = safeColor(es.paperBg, '#fdfaf3');
      paperPrev.style.color = safeColor(es.paperInk, '#1d2623');
      paperPrev.style.setProperty('--ep-acc', safeColor(es.paperAccent, '#155f52'));
      paperPrev.style.fontFamily = window.MaktabatunaFonts?.resolveCssStack ? window.MaktabatunaFonts.resolveCssStack(es.paperFont, 'AmiriLocal, serif') : `${es.paperFont || 'AmiriLocal'}, AmiriLocal, serif`;
      paperPrev.style.padding = `${Math.round(Math.max(8, Math.min(20, (Number(es.paperMargin) || 92) / 7)))}px`;
      epBody.style.lineHeight = String(es.paperLineHeight || 1.88);
      epBody.style.fontSize = `${Math.round(Math.max(8, Math.min(13, (Number(es.paperFontSize) || 32) / 3.2)))}px`;
      epHead.style.display = es.includeHeader ? '' : 'none';
      epFn.style.display = es.includeFootnotes ? '' : 'none';
      epFoot.style.display = (es.includeFooter || es.includePageNumbers || es.includeAttribution) ? '' : 'none';
      epFoot.children[0].textContent = es.includeAttribution ? (es.shareWatermark || 'مكتبتنا') : '';
      epFoot.children[1].textContent = es.includePageNumbers ? '١٢' : '';
    };

    const gGeneral = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'الصيغة الافتراضية وحجم الصفحة وجودة الصور' })]);
    gGeneral.append(controlRow('الصيغة المفضلة', makeSelect([['pdf', 'PDF — الكتاب كاملاً'], ['pdf-page', 'PDF — الصفحة الحالية'], ['png', 'صورة PNG عالية الدقة'], ['jpg', 'صورة JPG مضغوطة'], ['doc', 'Word (.doc)'], ['epub', 'EPUB إلكتروني'], ['html', 'HTML للطباعة'], ['txt', 'TXT نص خام']], es.defaultFormat, (v) => { es.defaultFormat = v; persist(); }, 'الصيغة المفضلة')));
    gGeneral.append(controlRow('مقاس الصفحة', makeSeg([['A4', 'A4'], ['A5', 'A5'], ['B5', 'B5'], ['Letter', 'Letter']], es.pageSize, (v) => { es.pageSize = v; persist(); })));
    gGeneral.append(controlRow('صيغة صورة الورقة', makeSeg([['png', 'PNG (أنقى)'], ['jpg', 'JPG (أخف)']], es.imageFormat, (v) => { es.imageFormat = v; persist(); })));
    gGeneral.append(controlRow('دقة صورة الورقة (DPI)', makeSeg([[1, '1x عادية'], [2, '2x عالية'], [3, '3x طباعية']], Number(es.imageScale), (v) => { es.imageScale = Number(v); persist(); })));
    bodyEl.append(gGeneral);

    const gCover = el('div', { class: 'alb-setting-block' }, [
      el('h4', { text: 'تخصيص غلاف PDF والتصدير' }),
      el('p', { class: 'alb-setting-desc', text: 'استبدل الغلاف الباهت الافتراضي بقالب احترافي أو صورة غلاف ترفعها وتُحفظ محلياً في قاعدة المتصفح (IndexedDB).' })
    ]);
    gCover.append(controlRow('تضمين صفحة الغلاف في PDF و Word', makeSwitch(es.includeCover, 'تضمين الغلاف', (v) => { es.includeCover = v; persist(); refreshPreviews(); })));
    gCover.append(controlRow('مصدر الغلاف', makeSeg([['editorial', 'قالب مصمَّم'], ['book', 'غلاف الكتاب'], ['custom', 'صورة مرفوعة'], ['none', 'بدون غلاف']], es.coverMode, (v) => { es.coverMode = v; persist(); refreshPreviews(); })));
    gCover.append(controlRow('قالب الغلاف', makeSelect(Object.entries(EXPORT_COVER_TEMPLATES).map(([k, v]) => [k, v.label]), es.coverTemplate, (v) => {
      es.coverTemplate = v;
      const preset = EXPORT_COVER_TEMPLATES[v];
      if (preset) { es.coverBg = preset.bg; es.coverAccent = preset.acc; es.coverGold = preset.gold; es.coverTextColor = preset.text; }
      persist(); buildExportSection(bodyEl);
    }, 'قالب الغلاف')));
    gCover.append(controlRow('زخرفة الغلاف', makeSelect(COVER_ORNAMENTS, es.coverOrnament, (v) => { es.coverOrnament = v; persist(); refreshPreviews(); }, 'زخرفة الغلاف')));

    const uploadStatus = el('span', { class: 'alb-val', text: cachedExportCover ? 'توجد صورة محفوظة' : 'لا توجد صورة مرفوعة' });
    const fileIn = el('input', { type: 'file', accept: 'image/*' });
    const uploadBtn = el('button', { type: 'button', class: 'pri', text: 'رفع صورة غلاف مخصصة' });
    const removeImgBtn = el('button', { type: 'button', class: 'danger', text: 'إزالة الصورة' });
    removeImgBtn.hidden = !cachedExportCover;
    uploadBtn.addEventListener('click', () => fileIn.click());
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      try {
        const du = await resizeCoverFileToDataUrl(f);
        await saveExportCoverImage(du);
        es.coverMode = 'custom';
        es.includeCover = true;
        persist();
        uploadStatus.textContent = 'حُفظت الصورة محلياً';
        removeImgBtn.hidden = false;
        refreshPreviews();
        toast?.('حُفظت صورة الغلاف المخصصة');
      } catch (err) {
        toast?.(err?.message || 'تعذر رفع الصورة');
      } finally {
        fileIn.value = '';
      }
    });
    removeImgBtn.addEventListener('click', async () => {
      await saveExportCoverImage('');
      if (es.coverMode === 'custom') es.coverMode = 'editorial';
      persist();
      uploadStatus.textContent = 'لا توجد صورة مرفوعة';
      removeImgBtn.hidden = true;
      refreshPreviews();
      toast?.('أُزيلت صورة الغلاف المخصصة');
    });
    gCover.append(el('div', { class: 'alb-exp-upload-row' }, [fileIn, uploadBtn, removeImgBtn, uploadStatus]));
    gCover.append(controlRow('تعتيم الطبقة فوق الصورة', makeRange(0, 0.9, 0.05, es.coverOverlayOpacity, '', (v) => { es.coverOverlayOpacity = v; persist(); refreshPreviews(); }).wrap));

    const mkTextField = (lbl, key, ph) => {
      const inp = el('input', { type: 'text', value: es[key] || '', placeholder: ph });
      inp.addEventListener('input', () => { es[key] = inp.value; persist(); refreshPreviews(); });
      return el('label', { class: 'alb-field' }, [el('span', { text: lbl }), inp]);
    };
    gCover.append(el('div', { class: 'alb-exp-fields' }, [
      mkTextField('عنوان مخصص (اختياري)', 'coverTitle', 'يستخدم عنوان الكتاب تلقائياً'),
      mkTextField('عنوان فرعي (اختياري)', 'coverSubtitle', 'طبعة خاصة / تحقيق…'),
      mkTextField('مؤلف مخصص (اختياري)', 'coverAuthor', 'يستخدم مؤلف الكتاب تلقائياً'),
      mkTextField('ناشر / جهة (اختياري)', 'coverPublisher', 'يستخدم ناشر الكتاب تلقائياً')
    ]));
    const mkColor = (lbl, key) => {
      const inp = el('input', { type: 'color', value: safeColor(es[key], '#155f52') });
      inp.addEventListener('input', () => { es[key] = inp.value; persist(); refreshPreviews(); });
      return el('label', { class: 'alb-exp-color-chip' }, [el('span', { text: lbl }), inp]);
    };
    gCover.append(el('div', { class: 'alb-exp-color-row' }, [
      mkColor('خلفية الغلاف', 'coverBg'),
      mkColor('لون التدرج', 'coverAccent'),
      mkColor('الإطار والزخرفة', 'coverGold'),
      mkColor('لون النص', 'coverTextColor')
    ]));
    bodyEl.append(gCover);

    const gPaper = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'تصميم الورقة (PDF وصور الصفحات عالية الدقة)' })]);
    gPaper.append(controlRow('قالب الورقة', makeSelect(Object.entries(EXPORT_PAPER_TEMPLATES).map(([k, v]) => [k, v.label]), es.paperTemplate, (v) => {
      es.paperTemplate = v;
      const preset = EXPORT_PAPER_TEMPLATES[v];
      if (preset) { es.paperBg = preset.bg; es.paperInk = preset.ink; es.paperAccent = preset.acc; es.paperBorder = preset.border; }
      persist(); buildExportSection(bodyEl);
    }, 'قالب الورقة')));
    gPaper.append(controlRow('نوع الإطار', makeSeg([['double', 'مزدوج'], ['single', 'أحادي'], ['ornate', 'مزخرف'], ['none', 'بلا إطار']], es.paperBorder, (v) => { es.paperBorder = v; persist(); refreshPreviews(); })));
    gPaper.append(controlRow('خط الورقة', buildUnifiedFontSelect(es.paperFont || 'AmiriLocal', (v) => { es.paperFont = v; persist(); refreshPreviews(); }, 'خط الورقة')));
    gPaper.append(controlRow('حجم الخط', makeRange(20, 48, 1, es.paperFontSize, 'px', (v) => { es.paperFontSize = v; persist(); refreshPreviews(); }).wrap));
    gPaper.append(controlRow('تباعد الأسطر', makeRange(1.4, 2.6, 0.04, es.paperLineHeight, '', (v) => { es.paperLineHeight = v; persist(); refreshPreviews(); }).wrap));
    gPaper.append(controlRow('الهوامش الجانبية', makeRange(48, 160, 4, es.paperMargin, 'px', (v) => { es.paperMargin = v; persist(); refreshPreviews(); }).wrap));
    gPaper.append(el('div', { class: 'alb-exp-color-row' }, [
      mkColor('لون الورقة', 'paperBg'),
      mkColor('لون الحبر', 'paperInk'),
      mkColor('لون الإطار والفواصل', 'paperAccent'),
      el('div', {})
    ]));
    bodyEl.append(gPaper);

    const gContent = el('div', { class: 'alb-setting-block' }, [el('h4', { text: 'عناصر الصفحة والنسخ والمشاركة' })]);
    gContent.append(controlRow('تضمين الحواشي السفلية', makeSwitch(es.includeFootnotes, 'تضمين الحواشي', (v) => { es.includeFootnotes = v; persist(); refreshPreviews(); })));
    gContent.append(controlRow('ترويسة أعلى الصفحة', makeSwitch(es.includeHeader, 'ترويسة الصفحة', (v) => { es.includeHeader = v; persist(); refreshPreviews(); })));
    gContent.append(controlRow('تذييل أسفل الصفحة', makeSwitch(es.includeFooter, 'تذييل الصفحة', (v) => { es.includeFooter = v; persist(); refreshPreviews(); })));
    gContent.append(controlRow('أرقام الصفحات', makeSwitch(es.includePageNumbers, 'أرقام الصفحات', (v) => { es.includePageNumbers = v; persist(); refreshPreviews(); })));
    gContent.append(controlRow('إظهار اسم التطبيق / العلامة المائية', makeSwitch(es.includeAttribution, 'العلامة المائية', (v) => { es.includeAttribution = v; persist(); refreshPreviews(); })));
    gContent.append(controlRow('تضمين بيانات الكتاب في الغلاف', makeSwitch(es.includeMetadata, 'بيانات الكتاب', (v) => { es.includeMetadata = v; persist(); refreshPreviews(); })));
    gContent.append(controlRow('ملخص الفهرس عند تصدير Word', makeSwitch(es.includeTocSummary, 'ملخص الفهرس', (v) => { es.includeTocSummary = v; persist(); })));
    gContent.append(el('div', { class: 'alb-exp-fields' }, [mkTextField('نص العلامة المائية / الإسناد', 'shareWatermark', 'مكتبتنا')]));
    gContent.append(controlRow('تضمين عنوان الكتاب عند النسخ', makeSwitch(es.copyIncludeTitle, 'عنوان الكتاب عند النسخ', (v) => { es.copyIncludeTitle = v; persist(); })));
    gContent.append(controlRow('تضمين رقم الصفحة عند النسخ', makeSwitch(es.copyIncludePage, 'رقم الصفحة عند النسخ', (v) => { es.copyIncludePage = v; persist(); })));
    gContent.append(controlRow('تضمين الإسناد الكامل عند النسخ', makeSwitch(es.copyIncludeCitation, 'الإسناد عند النسخ', (v) => { es.copyIncludeCitation = v; persist(); })));
    gContent.append(controlRow('وضع زر المشاركة للاقتباس', makeSeg([['text', 'نص منسّق'], ['image', 'بطاقة صورة مصمَّمة']], es.shareMode, (v) => { es.shareMode = v; persist(); })));

    const resetExpBtn = el('button', { type: 'button', text: 'إعادة ضبط إعدادات التصدير والغلاف' });
    resetExpBtn.addEventListener('click', async () => {
      design.exportSettings = JSON.parse(JSON.stringify(EXP_DEF));
      persist();
      await saveExportCoverImage('');
      buildExportSection(bodyEl);
      toast?.('أُعيدت إعدادات التصدير والغلاف للافتراضي');
    });
    gContent.append(el('div', { class: 'alb-actions' }, [resetExpBtn]));
    bodyEl.append(gContent);

    refreshPreviews();
    loadExportCoverImage().then(() => {
      removeImgBtn.hidden = !cachedExportCover;
      uploadStatus.textContent = cachedExportCover ? 'توجد صورة محفوظة' : 'لا توجد صورة مرفوعة';
      refreshPreviews();
    });
    window.__scanSelects?.(bodyEl);
  }

  window.ALB_EXPORT_SETTINGS = {
    get: () => Object.assign({}, EXP_DEF, ensureExportState()),
    set: (patch) => {
      const cur = ensureExportState();
      if (patch && typeof patch === 'object') {
        Object.assign(cur, patch);
        persist();
        if (sectionRefs.export && openSet.has('export')) buildExportSection(sectionRefs.export.body);
      }
      return Object.assign({}, cur);
    },
    reset: async () => {
      design.exportSettings = JSON.parse(JSON.stringify(EXP_DEF));
      persist();
      await saveExportCoverImage('');
      if (sectionRefs.export && openSet.has('export')) buildExportSection(sectionRefs.export.body);
    },
    getCoverImage: loadExportCoverImage,
    setCoverImage: saveExportCoverImage,
    coverTemplates: EXPORT_COVER_TEMPLATES,
    paperTemplates: EXPORT_PAPER_TEMPLATES,
    openSection: () => {
      openSet.add('export');
      design.openSections = [...openSet];
      persist();
      syncAccordionState();
      if (sectionRefs.export?.body) buildExportSection(sectionRefs.export.body);
      showTab?.('index');
      setTimeout(() => {
        sectionRefs.export?.item?.scrollIntoView({ behavior: design.motion === 'off' ? 'auto' : 'smooth', block: 'start' });
      }, 60);
    }
  };

  function buildTtsSection(bodyEl) {
    if (window.MaktabatunaTTS && typeof window.MaktabatunaTTS.mountSettingsDashboard === 'function') {
      window.MaktabatunaTTS.mountSettingsDashboard(bodyEl);
      return;
    }
    bodyEl.replaceChildren(
      el('p', { class: 'alb-setting-desc', text: 'جارٍ تهيئة إعدادات القارئ الصوتي العربي المحلي…' })
    );
  }

  window.ALB_TTS_SETTINGS = {
    getBody: () => sectionRefs.tts?.body || null,
    getItem: () => sectionRefs.tts?.item || null,
    setSubtitle: (text) => {
      const sub = sectionRefs.tts?.trigger?.querySelector('.alb-acc-sub');
      if (sub && typeof text === 'string') sub.textContent = text;
    },
    markRendered: () => {
      if (sectionRefs.tts) sectionRefs.tts.rendered = true;
    },
    open: () => {
      openSet.add('tts');
      design.openSections = [...openSet];
      persist();
      syncAccordionState();
      if (sectionRefs.tts?.body) buildTtsSection(sectionRefs.tts.body);
      showTab?.('index');
      setTimeout(() => {
        sectionRefs.tts?.item?.scrollIntoView({ behavior: design.motion === 'off' ? 'auto' : 'smooth', block: 'start' });
      }, 60);
    }
  };

  const SECTION_DEFS = [
    ['appearance', 'الثيمات والمظهر العام', '14 ثيماً بنسختين فاتحة وداكنة مع معاينة حية', buildAppearanceSection, 'theme'],
    ['colors', 'ألوان الواجهة والتباين', 'ألوان، تدرجات لونية، ملمس سطوح، لوحات محفوظة، وفحص WCAG', buildColorsSection, 'theme'],
    ['customize', 'تخصيص الواجهة', 'تخصيص البطاقات والعناصر (زجاجي/زيتي/عائم/ورقي/فني) مع معاينة حيّة', buildCustomizeSection, 'theme'],
    ['typography', 'خطوط الواجهة والمستودع الموحد', 'الخطوط المدمجة، استيراد خط محلي، وتنزيل 10 خطوط قراءة عربية موثّقة', buildTypographySection, 'theme'],
    ['ornaments', 'الزخارف العربية والحركة', '21 زخرفة هندسية وتراثية أصلية (+ خيار بدون) مع تحكم كامل وإزالة تامة', buildOrnamentsSection, 'theme'],
    ['layout', 'تخطيط المكتبة والبطاقات', 'عرض شبكة أو شريط أفقي نحيف، الأعمدة، الأحجام، وتفاصيل البطاقة', buildLayoutSection, 'library'],
    ['covers', 'استوديو أغلفة الكتب', 'معاينة مكبّرة و20 قالباً وأشكال هندسية وتوليد ثابت متنوع', buildCoversSection, 'library'],
    ['export', 'التنزيل والتصدير وتصميم الورق', 'غلاف PDF مخصص، صور الصفحات عالية الدقة، Word، والمشاركة', buildExportSection, 'reading'],
    ['reading', 'القراءة والوصول', 'إعدادات الحركة العامة وربط إعدادات القارئ والحواشي', buildReadingSection, 'reading'],
    ['tts', 'القارئ الصوتي العربي المحلي', 'محرك محلي دون اتصال · الصوت والسرعة والتكامل مع التحديد', buildTtsSection, 'reading']
  ];

  // Add category filter bar above accordion for cleaner grouped browsing
  let activeSettingsCat = 'all';
  const catTabs = el('div', { class: 'alb-cat-tabs', role: 'tablist', 'aria-label': 'تصنيف الإعدادات' });
  [['all', 'الكل'], ['theme', 'المظهر والهوية'], ['library', 'المكتبة والأغلفة'], ['reading', 'القراءة والتصدير']].forEach(([cid, label]) => {
    const b = el('button', { type: 'button', role: 'tab', 'data-scat': cid, class: cid === 'all' ? 'active' : '', 'aria-selected': String(cid === 'all'), text: label });
    b.addEventListener('click', () => {
      activeSettingsCat = cid;
      catTabs.querySelectorAll('button').forEach((x) => {
        const on = x.dataset.scat === cid;
        x.classList.toggle('active', on);
        x.setAttribute('aria-selected', String(on));
      });
      Object.values(sectionRefs).forEach((ref) => {
        ref.item.hidden = cid !== 'all' && ref.cat !== cid;
      });
    });
    catTabs.append(b);
  });
  accordion.before(catTabs);

  function syncAccordionState() {
    Object.entries(sectionRefs).forEach(([id, ref]) => {
      const isOpen = openSet.has(id);
      ref.item.classList.toggle('is-open', isOpen);
      ref.trigger.setAttribute('aria-expanded', String(isOpen));
      if (isOpen && !ref.rendered) {
        ref.builder(ref.body);
        ref.rendered = true;
      }
    });
  }

  function refreshAllSections() {
    Object.entries(sectionRefs).forEach(([id, ref]) => {
      ref.rendered = false;
      if (openSet.has(id)) {
        ref.builder(ref.body);
        ref.rendered = true;
      }
    });
  }

  SECTION_DEFS.forEach(([id, title, sub, builder, cat]) => {
    const item = el('div', { class: 'alb-acc-item', 'data-acc-id': id, 'data-acc-cat': cat || 'theme' });
    const chev = el('svg', { class: 'alb-acc-chev', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    chev.innerHTML = '<path d="M6 9l6 6 6-6"/>';
    const trigger = el('button', { type: 'button', class: 'alb-acc-trigger', 'aria-expanded': String(openSet.has(id)) }, [
      el('span', { class: 'alb-acc-title-wrap' }, [
        el('span', { class: 'alb-acc-title', text: title }),
        el('span', { class: 'alb-acc-sub', text: sub })
      ]),
      chev
    ]);
    const bodyEl = el('div', { class: 'alb-acc-body' });
    trigger.addEventListener('click', () => {
      if (openSet.has(id)) {
        openSet.delete(id);
        if (id === 'customize' && cardDraft) {
          cardDraft = null;
          applyDesign();
          if (sectionRefs.customize) sectionRefs.customize.rendered = false;
        }
      } else {
        openSet.add(id);
      }
      design.openSections = [...openSet];
      persist();
      syncAccordionState();
    });
    item.append(trigger, bodyEl);
    accordion.append(item);
    sectionRefs[id] = { item, trigger, body: bodyEl, builder, cat: cat || 'theme', rendered: false };
  });

  // Apply initial state + render open section(s)
  applyDesign();
  syncAccordionState();
  window.ALB_BOOT?.setStage('layout', 'تمت تهيئة نظام التخطيط والمظهر…', 40);

  // Safe diagonal swipe guard on reader hub (preserved from existing app)
  const hub = $('readerHub');
  let touch = null;
  hub?.addEventListener('touchstart', (e) => { if (e.touches.length === 1) touch = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { capture: true, passive: true });
  hub?.addEventListener('touchend', (e) => {
    if (!touch) return;
    const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
    if (Math.abs(dy) > Math.abs(dx) * 0.8) {
      const c = e.target.closest('[data-rh-card]');
      if (c) delete c.dataset.touchX;
      e.stopImmediatePropagation();
    }
    touch = null;
  }, { capture: true, passive: true });

  const flushReading = () => { try { window.flushReaderHistory?.(); } catch (_) {} };
  addEventListener('pagehide', flushReading);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushReading(); });

  // Export / Import / Reset Design JSON
  $('albExport')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ version: 5, design }, null, 2)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: 'maktabatuna-settings.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('albImport')?.addEventListener('click', () => $('albImportFile')?.click());
  $('albImportFile')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      if (f.size > 1024 * 1024) throw new Error('حجم الملف أكبر من الحد المسموح');
      const data = JSON.parse(await f.text());
      const incoming = data.design || data;
      design = migrateStored(incoming);
      cardDraft = null;
      cachedExportCover = undefined;
      persist();
      applyDesign();
      refreshAllSections();
      if (typeof renderLibrary === 'function') renderLibrary();
      toast?.('تم استيراد إعدادات المظهر');
    } catch (err) {
      toast?.('تعذر استيراد الملف: ' + err.message);
    } finally {
      e.target.value = '';
    }
  });
  $('albReset')?.addEventListener('click', async () => {
    const ok = await window.appConfirm?.('استعادة الإعدادات الافتراضية', 'هل تريد استعادة جميع إعدادات المظهر والتخطيط والألوان والزخارف والأغلفة إلى الوضع الافتراضي؟', { ok: 'استعادة', danger: true });
    if (!ok) return;
    design = migrateStored(null);
    cardDraft = null;
    cachedExportCover = undefined;
    persist();
    applyDesign();
    refreshAllSections();
    if (typeof renderLibrary === 'function') renderLibrary();
    toast?.('تمت استعادة الإعدادات الافتراضية');
  });

  window.reloadDesignSettings = () => {
    try {
      const raw = localStorage.getItem('abl-design-v3');
      design = migrateStored(raw ? JSON.parse(raw) : null);
      cardDraft = null;
      cachedExportCover = undefined;
      applyDesign();
      refreshAllSections();
    } catch (_) {}
  };

  // Wire collapsible User Stats accordion (collapsed by default)
  const statsAcc = $('userStatsAccordion');
  const statsBtn = $('userStatsToggle');
  if (statsAcc && statsBtn) {
    statsBtn.addEventListener('click', () => {
      const willOpen = !statsAcc.classList.contains('is-open');
      statsAcc.classList.toggle('is-open', willOpen);
      statsBtn.setAttribute('aria-expanded', String(willOpen));
    });
  }
})();
