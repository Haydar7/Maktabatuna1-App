(()=>{
  'use strict';
  try {
    const reg = window.ALB_DESIGN_REGISTRY;
    const d = reg?.initialDesign || {};
    const b = document.body;
    const view = d.view === 'list' ? 'list' : 'grid';
    b.classList.toggle('vw-grid', view === 'grid');
    b.classList.toggle('vw-list', view === 'list');
    b.classList.toggle('alb-motion-off', d.motion === 'off');
    b.classList.toggle('alb-motion-reduced', d.motion === 'reduced');
    b.classList.toggle('alb-density-compact', d.density === 'compact');
    b.classList.toggle('alb-density-normal', d.density === 'normal');
    b.dataset.albView = view;
    b.dataset.albCardSize = d.cardSize || 'medium';
    b.dataset.albCoverScale = d.coverScale || 'medium';
    b.dataset.albCardAlign = d.cardAlign || 'start';
    b.dataset.albCardOrder = d.cardOrder || 'cover-top';
    b.dataset.albAuthorDisplay = d.authorDisplay || 'block';
    b.classList.toggle('alb-hide-cover', d.showCover === false);
    b.classList.toggle('alb-hide-author', d.showAuthor === false || d.authorDisplay === 'hidden');
    b.classList.toggle('alb-hide-meta', d.showMeta === false);
    b.classList.toggle('alb-hide-pages', d.showPages === false);
    b.classList.toggle('alb-hide-progress', d.showProgress === false);
    window.ALB_BOOT?.setStage('theme', 'تمت استعادة الهوية والسمة المحفوظة…', 28);
  } catch (_) {
    document.body.classList.add('vw-grid');
  }
})();
