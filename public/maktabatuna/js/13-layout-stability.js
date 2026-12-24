
(()=>{'use strict';
  const nav=document.querySelector('body>nav.tabs'),pager=document.querySelector('#v-reader .pager');
  if(nav){nav.style.removeProperty('transform');nav.setAttribute('aria-label','التنقل الرئيسي');}
  if(pager){pager.style.removeProperty('transform');pager.setAttribute('aria-label','التنقل بين صفحات الكتاب');}
  window.addEventListener('resize',()=>window.syncOverlayState?.(),{passive:true});
  document.addEventListener('click',()=>requestAnimationFrame(()=>window.syncOverlayState?.()),{passive:true});
  document.querySelectorAll('dialog').forEach(d=>{
    d.addEventListener('close',()=>{d.style.removeProperty('color-scheme');window.syncOverlayState?.();});
    d.addEventListener('click',e=>{if(e.target===d)d.close();});
  });
})();
