/* Runtime consistency fixes for navigation, scroll restoration, reader controls and appearance settings. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const nav = document.querySelector('body>nav.tabs');
  if (nav) {
    nav.setAttribute('aria-label', 'التنقل الرئيسي');
    nav.querySelectorAll('button[data-tab]').forEach((b) => {
      b.type = 'button';
      b.setAttribute('aria-controls', 'v-' + b.dataset.tab);
    });
  }

  // =========================================================================
  // Central Navigation & Scroll Position Context Controller (Item #12)
  // =========================================================================
  const navState = {
    returnContext: null, // { tab, scrollY, libScope, libQuery }
    isRestoring: false,
    pushedHistory: false,
    activeTab: 'home',
  };

  function detectActiveTab() {
    const on = document.querySelector('section.view.on');
    if (!on) return 'home';
    return on.id.replace(/^v-/, '') || 'home';
  }

  function saveReturnContext(reason = 'openBook') {
    if (document.body.classList.contains('reading-book')) return;
    const tab = detectActiveTab();
    if (tab === 'reader' && document.getElementById('readerHub')?.hidden) return;
    const libQ = $('libQ');
    navState.returnContext = {
      tab: tab === 'reader' ? 'readerHub' : tab,
      scrollY: Math.max(0, Math.round(window.scrollY || document.documentElement.scrollTop || 0)),
      libScope: window.__libSearchScope || 'library',
      libQuery: libQ ? libQ.value : '',
      reason,
      ts: Date.now(),
    };
    try {
      window.history.pushState({ mktReader: true, from: navState.returnContext.tab }, '');
      navState.pushedHistory = true;
    } catch (_) {}
  }

  function restoreReturnContext() {
    const ctx = navState.returnContext;
    if (!ctx) return false;
    navState.returnContext = null;
    navState.isRestoring = true;
    navState.pushedHistory = false;
    const targetTab = ctx.tab === 'readerHub' ? 'reader' : ctx.tab;
    if (targetTab === 'library') {
      if (typeof window.__setLibSearchScope === 'function' && ctx.libScope && ctx.libScope !== window.__libSearchScope) {
        window.__setLibSearchScope(ctx.libScope, false);
      }
      const libQ = $('libQ');
      if (libQ && libQ.value !== ctx.libQuery) libQ.value = ctx.libQuery;
    }
    const targetY = ctx.scrollY || 0;
    const applyScroll = () => {
      try { window.scrollTo({ top: targetY, behavior: 'instant' }); } catch (_) { window.scrollTo(0, targetY); }
      window.__syncLibSearchShell?.(true);
    };
    requestAnimationFrame(() => {
      applyScroll();
      requestAnimationFrame(() => {
        applyScroll();
        setTimeout(() => {
          applyScroll();
          navState.isRestoring = false;
        }, 60);
      });
    });
    return true;
  }

  window.MaktabatunaNav = {
    saveReturnContext,
    restoreReturnContext,
    getReturnContext: () => navState.returnContext,
    isRestoringReturn: () => navState.isRestoring,
    clearReturnContext: () => { navState.returnContext = null; navState.pushedHistory = false; },
  };

  // Wrap openBook once to capture exact scroll + view context before leaving current list
  const priorOpenBook = window.openBook;
  if (typeof priorOpenBook === 'function') {
    window.openBook = async function (key, page, opts = {}) {
      if (!opts.skipSaveContext && !document.body.classList.contains('reading-book')) {
        saveReturnContext('openBook');
      }
      return priorOpenBook.call(this, key, page, opts);
    };
  }

  // Handle browser / Android WebView Back button cleanly
  window.addEventListener('popstate', () => {
    if (document.body.classList.contains('reading-book') && navState.returnContext) {
      const ctxTab = navState.returnContext.tab;
      const targetTab = ctxTab === 'readerHub' ? 'reader' : ctxTab;
      navState.pushedHistory = false;
      window.showTab?.(targetTab);
      restoreReturnContext();
    }
  });

  // Preserve the existing view lifecycle, repair selected state, and restore scroll when exiting reader back
  const priorShow = window.showTab;
  if (typeof priorShow === 'function') {
    window.showTab = function (tab, opts) {
      const wasReading = document.body.classList.contains('reading-book');
      const target = tab === 'search' ? 'library' : tab;
      const forBook = tab === 'reader' && Boolean(opts?.forBook);
      const ctx = navState.returnContext;
      const expectedBack = ctx ? (ctx.tab === 'readerHub' ? 'reader' : ctx.tab) : null;
      const shouldRestore = wasReading && ctx && target === expectedBack && !forBook;
      if (shouldRestore) navState.isRestoring = true;

      const result = priorShow.call(this, tab, opts);
      navState.activeTab = target;
      document.querySelectorAll('body>nav.tabs button[data-tab]').forEach((b) =>
        b.setAttribute('aria-selected', String(b.dataset.tab === target))
      );
      document.body.classList.remove('hidebar');
      if(target==='library')window.refreshLibraryContinueCard?.();
      if (tab !== 'reader') {
        document.body.classList.remove('toc');
        window.MaktabatunaFootnotes?.closeSheet?.();
        window.openRS?.(0);
      }
      if (shouldRestore) {
        restoreReturnContext();
      } else if (!navState.isRestoring && !forBook && target !== 'reader' && ctx && target !== expectedBack) {
        // User deliberately navigated to a different tab: clear stale return scroll
        navState.returnContext = null;
        navState.pushedHistory = false;
      }
      window.__syncSelectLabels?.();
      return result;
    };
  }

  /* Four visible destinations are intentional; internal search and saved-workspace links remain functional. */
  document.querySelectorAll('[data-go="saved"]:not([data-keep-saved="1"])').forEach((b) => {
    b.dataset.go = 'reader';
    b.textContent = b.textContent.includes('علام') ? 'القارئ والعلامات' : b.textContent;
  });
  /* Never leave the fixed reader bars translated off-screen after a swipe/scroll. */
  const reveal = () => document.body.classList.remove('hidebar');
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest('body>nav.tabs,#v-reader .pager,#tools')) reveal();
  }, { passive: true });
  window.addEventListener('pageshow', reveal);
  /* Keep page content from being covered by fixed controls when a page is opened. */
  const reader = $('v-reader');
  if (reader) {
    new MutationObserver(() => {
      if (reader.classList.contains('on')) reveal();
    }).observe(reader, { attributes: true, attributeFilter: ['class'] });
  }
})();
