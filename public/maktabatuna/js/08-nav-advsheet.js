const LOGO="data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A//www.w3.org/2000/svg%27%20viewBox%3D%270%200%2064%2064%27%3E%3Crect%20width%3D%2764%27%20height%3D%2764%27%20rx%3D%2716%27%20fill%3D%27%23047f86%27/%3E%3Cpath%20fill%3D%27%23d2aa68%27%20d%3D%27M14%2014h36v36H14zM32%207l25%2025-25%2025L7%2032z%27/%3E%3Cpath%20fill%3D%27%23fff%27%20d%3D%27M17%2023q8-3%2015%203%207-6%2015-3v20q-8-3-15%203-7-6-15-3z%27/%3E%3Cpath%20stroke%3D%27%23047f86%27%20stroke-width%3D%272%27%20d%3D%27M32%2026v20%27/%3E%3C/svg%3E";(()=>{const $$=i=>document.getElementById(i),mk=(t,p)=>Object.assign(document.createElement(t),p),B=(t,f)=>mk('button',{textContent:t,type:'button',onclick:f});
document.head.append(mk('link',{rel:'icon',href:LOGO}),mk('meta',{name:'mobile-web-app-capable',content:'yes'}));
const navEl=document.querySelector('nav.tabs');if(navEl&&navEl.parentElement!==document.body)document.body.append(navEl);

const adv=$$('advSheet')||mk('div',{id:'advSheet'}),F=document.querySelector('#v-library .filters'),V=$$('v-library');
if(!adv.parentElement&&V){
  let backdrop=$$('advSheetBackdrop');
  if(!backdrop){
    backdrop=mk('div',{id:'advSheetBackdrop'});
    backdrop.setAttribute('aria-hidden','true');
    backdrop.onclick=()=>{
      V.classList.remove('adv');
      const fb=$$('libFilterBtn');
      if(fb){fb.classList.remove('active');fb.setAttribute('aria-expanded','false');window.__syncFilterBtnBadge?.();}
      window.__closeSelectMenu?.();
      window.syncOverlayState?.();
    };
    V.append(backdrop);
  }
  const closeAdv=()=>{
    V.classList.remove('adv');
    const fb=$$('libFilterBtn');
    if(fb){fb.classList.remove('active');fb.setAttribute('aria-expanded','false');window.__syncFilterBtnBadge?.();}
    window.__closeSelectMenu?.();
    window.syncOverlayState?.();
  };
  const head=mk('div',{className:'adv-sheet-head'});
  const titleWrap=mk('div',{className:'adv-sheet-title-wrap'});
  titleWrap.append(mk('b',{textContent:'تصفية الكتب والبحث المتقدم'}));
  const closeBtn=B('إغلاق ×',closeAdv);
  closeBtn.className='ghost adv-close-btn';
  closeBtn.setAttribute('aria-label','إغلاق نافذة التصفية');
  head.append(titleWrap,closeBtn);
  adv.append(head);

  const scrollBody=mk('div',{className:'adv-sheet-scroll'});
  const advP=$$('advP');
  let applyBar=null;
  if(advP){
    applyBar=advP.querySelector('.sf-apply-bar');
    scrollBody.append(advP);
  }
  if(F){
    F.hidden=false;
    F.removeAttribute('aria-hidden');
    scrollBody.append(F);
  }
  adv.append(scrollBody);

  const syncApplyFooter=()=>{
    if(!applyBar){
      applyBar=advP?.querySelector('.sf-apply-bar')||adv.querySelector('.sf-apply-bar');
    }
    if(!applyBar)return;
    let btnGroup=applyBar.querySelector('.sf-apply-btns');
    if(!btnGroup){
      btnGroup=mk('div',{className:'sf-apply-btns'});
      applyBar.append(btnGroup);
    }
    const resetBtn=$$('sfReset');
    if(resetBtn&&resetBtn.parentElement!==btnGroup){
      resetBtn.classList.add('ghost');
      btnGroup.prepend(resetBtn);
    }
    const applyBtn=$$('sfApply');
    if(applyBtn&&applyBtn.parentElement!==btnGroup){
      btnGroup.append(applyBtn);
    }
    if(applyBar.parentElement!==adv)adv.append(applyBar);
  };
  syncApplyFooter();
  if(advP&&typeof MutationObserver!=='undefined'){
    new MutationObserver(syncApplyFooter).observe(advP,{childList:true,subtree:true});
  }

  adv.setAttribute('role','dialog');
  adv.setAttribute('aria-modal','true');
  adv.setAttribute('aria-label','تصفية الكتب والبحث المتقدم');
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&V.classList.contains('adv'))closeAdv();
  });
  V.append(adv);
}

const tools=$$('tools'),pager=document.querySelector('.pager'),back=tools.firstElementChild,dots=tools.querySelector('[data-i="⋯"]'),more=$$('more');
pager.prepend(back);pager.append(dots);back.textContent='رجوع';dots.textContent='⋯';
dots.onclick=e=>{e.preventDefault();e.stopPropagation();window.openRS?.(0);window.MaktabatunaFootnotes?.closeSheet?.();window.__closeBookMenu?.();window.closeBookTocSheet?.();window.__closeSelectMenu?.();const on=tools.classList.toggle('on');more.classList.toggle('on',on);more.style.removeProperty('display');dots.setAttribute('aria-expanded',String(on));window.syncOverlayState?.();};
Object.entries({rCite:'❝',rCopyPage:'⧉',rDownload:'⤓',rPrint:'⎙',rInfo:'ⓘ',rReadMode:'▤',pFirst:'⇥',pLast:'⇤'}).forEach(([k,v])=>$$(k).dataset.i=v);$$('pFirst').textContent='الأولى';$$('pLast').textContent='الأخيرة';
document.querySelector('.tabs').addEventListener('click',()=>document.body.classList.remove('hidebar'));
})();
