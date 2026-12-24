(()=>{
  'use strict';
  const $=id=>document.getElementById(id);
  const libView=$('v-library'), libQ=$('libQ'), qHidden=$('q'), scopeSel=$('scope'), modeSel=$('mode');
  const clearBtn=$('libQClear'), goBtn=$('libSearchGo'), filterBtn=$('libFilterBtn');
  const scopeTabs=$('libScopeTabs'), browseWrap=$('libBrowseWrap'), deepWrap=$('libDeepWrap');
  if(!libView||!libQ||!scopeTabs||!browseWrap||!deepWrap) return;

  const placeholders={
    library:'ابحث في الكتب أو المؤلفين أو الناشرين…',
    text:'ابحث في نصوص الكتب المفهرسة (أو عبارة بين "...")…',
    books:'ابحث في عناوين الكتب والمؤلفين…',
    toc:'ابحث في عناوين فهارس الموضوعات…'
  };

  let currentScope='library';
  window.__libSearchScope=currentScope;

  function syncClear(){ if(clearBtn) clearBtn.hidden=!libQ.value; }

  function syncFilterBtnBadge(explicitCount){
    if(!filterBtn) return;
    let count=explicitCount;
    if(count===undefined){
      if(typeof countActiveFilters==='function'&&typeof searchFilterState==='function'){
        count=countActiveFilters(searchFilterState());
      }else count=0;
    }
    const open=libView.classList.contains('adv');
    const lbl=count>0?`تصفية (${count.toLocaleString('ar-IQ')})`:'تصفية';
    filterBtn.textContent=lbl;
    filterBtn.classList.toggle('active',open||count>0);
    filterBtn.classList.toggle('has-filters',count>0);
    filterBtn.setAttribute('aria-expanded',String(open));
  }
  window.__syncFilterBtnBadge=syncFilterBtnBadge;

  function closePopovers(){
    libView.classList.remove('adv');
    syncFilterBtnBadge();
    window.__closeSelectMenu?.();
    window.syncOverlayState?.();
    syncLibSearchShellOnScroll(true);
  }
  window.__closeLibPopovers=closePopovers;

  function setScope(next, runNow=true){
    const valid=['library','text','books','toc'].includes(next)?next:'library';
    currentScope=valid;
    window.__libSearchScope=valid;
    const isDeep=valid!=='library';
    document.body.classList.toggle('lib-deep-search',isDeep);
    browseWrap.hidden=isDeep;
    deepWrap.hidden=!isDeep;
    if(isDeep&&scopeSel) scopeSel.value=valid;
    libQ.placeholder=placeholders[valid]||placeholders.library;
    scopeTabs.querySelectorAll('[data-lib-scope]').forEach(btn=>{
      const on=btn.dataset.libScope===valid;
      btn.classList.toggle('active',on);
      btn.setAttribute('aria-selected',String(on));
    });
    syncFilterBtnBadge();
    if(isDeep){
      if(qHidden) qHidden.value=libQ.value;
      if(runNow){
        const q=libQ.value.trim();
        const hasFilters=typeof searchFilterState==='function'&&searchFilterState().active;
        if(q||hasFilters) doSearch(q);
        else{
          const empty=$('searchEmpty'),rw=$('resWrap');
          if(rw) rw.style.display='none';
          if(empty) empty.style.display='';
          if(typeof renderActiveFilterChips==='function') renderActiveFilterChips();
        }
      }
    }else{
      if(runNow) renderLibrary(true);
    }
    syncClear();
    syncLibSearchShellOnScroll(true);
  }
  window.__setLibSearchScope=setScope;

  function runUnifiedSearch(){
    const q=libQ.value.trim();
    if(qHidden) qHidden.value=q;
    if(currentScope==='library'){
      renderLibrary(true);
      return;
    }
    doSearch(q);
  }

  scopeTabs.addEventListener('click',e=>{
    const b=e.target.closest('[data-lib-scope]');
    if(!b) return;
    setScope(b.dataset.libScope,true);
  });

  let liveSearchTimer=0, liveSearchSeq=0;
  function clearDeepResults(){
    const rw=$('resWrap'),rl=$('resList'),rs=$('resSum'),mb=$('moreBtn'),em=$('searchEmpty'),sent=$('resScrollSentinel');
    if(rw) rw.style.display='none';
    if(rl) rl.innerHTML='';
    if(rs) rs.textContent='';
    if(mb) mb.style.display='none';
    if(sent){sent.dataset.hasMore='0';sent.textContent='';}
    if(em) em.style.display='';
  }

  libQ.addEventListener('input',()=>{
    clearTimeout(liveSearchTimer);
    const raw=libQ.value;
    const q=raw.trim();
    if(qHidden) qHidden.value=raw;
    syncClear();
    const seq=++liveSearchSeq;
    if(currentScope==='library'){
      liveSearchTimer=setTimeout(()=>{ if(seq===liveSearchSeq) renderLibrary(true); },150);
      return;
    }
    if(!q){
      const hasFilters=typeof searchFilterState==='function'&&searchFilterState().active;
      if(hasFilters){
        liveSearchTimer=setTimeout(()=>{ if(seq===liveSearchSeq) doSearch(''); },180);
      }else{
        clearDeepResults();
      }
      return;
    }
    liveSearchTimer=setTimeout(()=>{
      if(seq!==liveSearchSeq) return;
      doSearch(q);
    },260);
  });

  if(goBtn) goBtn.addEventListener('click',()=>{ clearTimeout(liveSearchTimer); liveSearchSeq++; runUnifiedSearch(); });
  libQ.addEventListener('keydown',e=>{
    if(e.key==='Enter'){
      e.preventDefault();
      clearTimeout(liveSearchTimer);
      liveSearchSeq++;
      runUnifiedSearch();
    }else if(e.key==='Escape'){
      closePopovers();
    }
  });
  if(clearBtn) clearBtn.addEventListener('click',()=>{
    clearTimeout(liveSearchTimer);
    liveSearchSeq++;
    libQ.value='';
    if(qHidden) qHidden.value='';
    syncClear();
    libQ.focus();
    if(currentScope==='library') renderLibrary(true);
    else{
      const hasFilters=typeof searchFilterState==='function'&&searchFilterState().active;
      if(hasFilters) doSearch('');
      else clearDeepResults();
    }
  });

  if(filterBtn) filterBtn.addEventListener('click',e=>{
    e.stopPropagation();
    window.__closeBookMenu?.();
    window.__closeSelectMenu?.();
    const willOpen=!libView.classList.contains('adv');
    if(willOpen && typeof window.renderSearchMetaFacets==='function'){
      window.renderSearchMetaFacets();
    }
    libView.classList.toggle('adv',willOpen);
    syncFilterBtnBadge();
    window.syncOverlayState?.();
    syncLibSearchShellOnScroll(true);
  });

  if(modeSel) modeSel.addEventListener('change',()=>{
    if(currentScope!=='library'&&(libQ.value.trim()||(typeof searchFilterState==='function'&&searchFilterState().active))) doSearch(libQ.value.trim());
  });
  const fnZoneSel=$('fnSearchZone');
  if(fnZoneSel) fnZoneSel.addEventListener('change',()=>{
    if(currentScope!=='library'&&(libQ.value.trim()||(typeof searchFilterState==='function'&&searchFilterState().active))) doSearch(libQ.value.trim());
  });

  libView.addEventListener('click',e=>{
    const deep=e.target.closest('[data-deep-search]');
    if(deep){
      libQ.value=deep.dataset.deepSearch||'';
      if(qHidden) qHidden.value=libQ.value;
      setScope('text',true);
      return;
    }
  });

  let lastPointerInsideAdv=false;
  const isInsideAdvOrControl=(node)=>!!(node&&typeof node.closest==='function'&&node.closest('#advSheet,#libFilterBtn,#albSelectMenu'));
  const eventInAdv=(ev)=>{
    if(isInsideAdvOrControl(ev.target)) return true;
    const path=typeof ev.composedPath==='function'?ev.composedPath():[];
    for(let i=0;i<path.length;i++){
      const n=path[i];
      if(!n||n===window||n===document) continue;
      if(n.id==='advSheet'||n.id==='libFilterBtn'||n.id==='albSelectMenu') return true;
    }
    return false;
  };
  document.addEventListener('pointerdown',e=>{
    lastPointerInsideAdv=eventInAdv(e);
  },{capture:true,passive:true});

  document.addEventListener('click',e=>{
    const fromAdv=lastPointerInsideAdv||eventInAdv(e);
    lastPointerInsideAdv=false;
    if(e.target?.closest?.('dialog[open]')) return;
    if(libView.classList.contains('adv')&&!fromAdv) closePopovers();
  });

  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){window.__closeSelectMenu?.();closePopovers();}
  });

  /* === القائمة المنسدلة الموحدة داخل التطبيق بدلاً من قوائم المتصفح السوداء === */
  let activeSelect=null,activeTrigger=null;
  let selMenu=document.getElementById('albSelectMenu');
  if(!selMenu){
    selMenu=document.createElement('div');
    selMenu.id='albSelectMenu';
    selMenu.setAttribute('role','listbox');
    document.body.append(selMenu);
  }
  selMenu.inert=true;
  selMenu.setAttribute('aria-hidden','true');
  const closeSelectMenu=()=>{
    if(activeTrigger)activeTrigger.setAttribute('aria-expanded','false');
    activeSelect=null;activeTrigger=null;
    selMenu.classList.remove('on');
    selMenu.inert=true;
    selMenu.setAttribute('aria-hidden','true');
    window.syncOverlayState?.();
  };
  window.__closeSelectMenu=closeSelectMenu;

  const positionSelectMenu=(trigger)=>{
    const r=trigger.getBoundingClientRect();
    const w=Math.max(Math.min(r.width,innerWidth-20),Math.min(220,innerWidth-20));
    selMenu.style.width=w+'px';
    const mh=Math.min(selMenu.scrollHeight||240,Math.min(innerHeight*0.54,340));
    let left=r.right-w;
    if(left<10)left=r.left;
    left=Math.max(10,Math.min(left,innerWidth-w-10));
    let top=r.bottom+5;
    if(top+mh>innerHeight-12){
      const above=r.top-mh-5;
      top=above>=12?above:Math.max(12,innerHeight-mh-12);
    }
    selMenu.style.left=left+'px';
    selMenu.style.right='auto';
    selMenu.style.top=top+'px';
  };

  const syncSelectLabel=(sel)=>{
    const trg=sel?._albTrigger;if(!trg)return;
    const lbl=trg.querySelector('.alb-sel-label');
    const cur=sel.options[sel.selectedIndex]||sel.options[0];
    if(lbl)lbl.textContent=cur?cur.textContent.trim():'';
    trg.disabled=!!sel.disabled;
  };
  window.__syncSelectLabel=syncSelectLabel;
  window.__syncSelectLabels=()=>document.querySelectorAll('select[data-alb-enhanced="1"]').forEach(syncSelectLabel);

  const openSelectMenu=(sel,trg)=>{
    if(activeSelect===sel){closeSelectMenu();return;}
    closeSelectMenu();
    activeSelect=sel;activeTrigger=trg;
    trg.setAttribute('aria-expanded','true');
    selMenu.innerHTML='';
    [...sel.options].forEach((opt,idx)=>{
      if(opt.hidden)return;
      const b=document.createElement('button');
      b.type='button';
      b.setAttribute('role','option');
      const isCur=idx===sel.selectedIndex;
      b.className=isCur?'active':'';
      b.setAttribute('aria-selected',String(isCur));
      b.disabled=!!opt.disabled;
      b.textContent=opt.textContent.trim();
      b.addEventListener('click',ev=>{
        ev.preventDefault();ev.stopPropagation();
        sel.selectedIndex=idx;
        sel.value=opt.value;
        syncSelectLabel(sel);
        closeSelectMenu();
        sel.dispatchEvent(new Event('change',{bubbles:true}));
      });
      selMenu.append(b);
    });
    selMenu.inert=false;
    selMenu.setAttribute('aria-hidden','false');
    positionSelectMenu(trg);
    requestAnimationFrame(()=>{selMenu.classList.add('on');window.syncOverlayState?.();selMenu.querySelector('button.active')?.scrollIntoView({block:'nearest'});});
  };

  const protoValDesc=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value');
  const protoIdxDesc=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'selectedIndex');
  const hookSelectSync=(sel)=>{
    if(sel._albSyncedProps)return;
    sel._albSyncedProps=true;
    try{
      if(protoValDesc?.get&&protoValDesc?.set){
        Object.defineProperty(sel,'value',{
          configurable:true,
          get(){return protoValDesc.get.call(this);},
          set(v){protoValDesc.set.call(this,v);syncSelectLabel(this);}
        });
      }
      if(protoIdxDesc?.get&&protoIdxDesc?.set){
        Object.defineProperty(sel,'selectedIndex',{
          configurable:true,
          get(){return protoIdxDesc.get.call(this);},
          set(v){protoIdxDesc.set.call(this,v);syncSelectLabel(this);}
        });
      }
    }catch(_){}
  };

  const enhanceSelect=(sel)=>{
    if(!sel||sel.dataset.albEnhanced==='1'||sel.multiple)return;
    if(sel.closest('dialog,.sbar,#libLegacyFilters,.sf-legacy-state,[hidden],[aria-hidden="true"]'))return;
    sel.dataset.albEnhanced='1';
    sel.classList.add('alb-sel-native-hidden');
    sel.tabIndex=-1;
    const trg=document.createElement('button');
    trg.type='button';
    trg.className='alb-select-trigger';
    trg.setAttribute('aria-haspopup','listbox');
    trg.setAttribute('aria-expanded','false');
    if(sel.getAttribute('aria-label'))trg.setAttribute('aria-label',sel.getAttribute('aria-label'));
    else if(sel.title)trg.setAttribute('aria-label',sel.title);
    if(sel.style.width)trg.style.width=sel.style.width;
    if(sel.classList.contains('grow'))trg.classList.add('grow');
    trg.innerHTML='<span class="alb-sel-label"></span><svg class="alb-sel-chev" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    sel._albTrigger=trg;
    sel.after(trg);
    hookSelectSync(sel);
    syncSelectLabel(sel);
    trg.addEventListener('click',ev=>{ev.preventDefault();ev.stopPropagation();openSelectMenu(sel,trg);});
    sel.addEventListener('change',()=>syncSelectLabel(sel));
    new MutationObserver(()=>syncSelectLabel(sel)).observe(sel,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
  };

  const scanSelects=(root=document)=>{root.querySelectorAll?.('select:not([data-alb-enhanced="1"])').forEach(enhanceSelect);};
  scanSelects();
  window.__scanSelects=scanSelects;
  new MutationObserver(muts=>{
    for(const m of muts){
      for(const n of m.addedNodes){
        if(n.nodeType!==1)continue;
        if(n.tagName==='SELECT')enhanceSelect(n);
        else if(n.querySelectorAll)scanSelects(n);
      }
    }
  }).observe(document.body,{childList:true,subtree:true});
  document.addEventListener('click',ev=>{
    if(activeSelect&&!ev.target.closest('#albSelectMenu,.alb-select-trigger'))closeSelectMenu();
  });
  addEventListener('resize',()=>{if(activeTrigger)positionSelectMenu(activeTrigger)},{passive:true});
  addEventListener('scroll',ev=>{if(activeSelect&&!selMenu.contains(ev.target))closeSelectMenu()},{passive:true,capture:true});
  document.addEventListener('keydown',ev=>{
    if(!activeSelect)return;
    if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){
      const items=[...selMenu.querySelectorAll('button:not(:disabled)')];if(!items.length)return;
      const i=items.indexOf(document.activeElement);
      const next=ev.key==='ArrowDown'?(i+1)%items.length:(i-1+items.length)%items.length;
      ev.preventDefault();items[next]?.focus();
    }
  });

  /* === وحدة التحكم الموحدة في شريط البحث والشريط السفلي داخل «مكتبتي» === */
  const libSearchShell=document.querySelector('.lib-search-shell');
  const SCROLL_DEADZONE=2, HIDE_ACC_THRESHOLD=36, SHOW_ACC_THRESHOLD=14, TOP_LOCK_Y=60, SHOW_START_Y=96;
  let lastY=Math.max(0,window.scrollY||0), downAcc=0, upAcc=0, hiddenByScroll=false, scrollRaf=0, suppressUntil=0;

  function isSearchShellLockedVisible(){
    if(!libView.classList.contains('on')) return true;
    const y=Math.max(0,window.scrollY||0);
    if(y<=TOP_LOCK_Y) return true;
    if(libSearchShell&&libSearchShell.contains(document.activeElement)) return true;
    if(libView.classList.contains('adv')) return true;
    if(document.body.classList.contains('alb-overlay-open')) return true;
    if(document.querySelector('.book-menu-pop.is-open,#albSelectMenu.on,dialog[open],#bookTocModal.on')) return true;
    return false;
  }

  function applyBarsVisibility(hide,syncBottomNav){
    const next=!!hide;
    if(next===hiddenByScroll&&(!syncBottomNav||document.body.classList.contains('hidebar')===next)) return;
    hiddenByScroll=next;
    if(libSearchShell){
      libSearchShell.classList.toggle('hide-on-scroll',hiddenByScroll);
      libSearchShell.setAttribute('aria-hidden',String(hiddenByScroll));
      try{libSearchShell.inert=hiddenByScroll;}catch(_){}
    }
    if(syncBottomNav&&libView.classList.contains('on')&&!document.body.classList.contains('reading-book')){
      document.body.classList.toggle('hidebar',hiddenByScroll);
    }
  }

  function syncLibSearchShellOnScroll(forceShow=false){
    scrollRaf=0;
    const y=Math.max(0,window.scrollY||0);
    if(forceShow){
      downAcc=0;upAcc=0;suppressUntil=Date.now()+220;
      applyBarsVisibility(false,true);
      lastY=y;
      return;
    }
    if(isSearchShellLockedVisible()||Date.now()<(window.__suppressHideBarUntil||0)){
      downAcc=0;upAcc=0;
      applyBarsVisibility(false,true);
      lastY=y;
      return;
    }
    if(Date.now()<suppressUntil){
      lastY=y;
      return;
    }
    const dy=y-lastY;
    lastY=y;
    if(Math.abs(dy)<SCROLL_DEADZONE) return;
    if(dy>0){
      downAcc+=dy;
      upAcc=0;
      if(!hiddenByScroll&&y>SHOW_START_Y&&downAcc>=HIDE_ACC_THRESHOLD){
        downAcc=0;
        applyBarsVisibility(true,true);
      }
    }else{
      upAcc+=-dy;
      downAcc=0;
      if(hiddenByScroll&&upAcc>=SHOW_ACC_THRESHOLD){
        upAcc=0;
        applyBarsVisibility(false,true);
      }
    }
  }
  window.__syncLibSearchShell=syncLibSearchShellOnScroll;

  if(libSearchShell&&libView){
    window.addEventListener('scroll',()=>{
      if(!libView.classList.contains('on')) return;
      if(!scrollRaf) scrollRaf=requestAnimationFrame(()=>syncLibSearchShellOnScroll(false));
    },{passive:true});
    libSearchShell.addEventListener('focusin',()=>syncLibSearchShellOnScroll(true));
    document.querySelector('nav.tabs')?.addEventListener('click',()=>setTimeout(()=>syncLibSearchShellOnScroll(true),20));
    new MutationObserver(()=>{syncLibSearchShellOnScroll(!libView.classList.contains('on'));}).observe(libView,{attributes:true,attributeFilter:['class']});
  }

  setScope('library',false);
  syncFilterBtnBadge();
})();
