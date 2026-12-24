
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const baseShowTab=showTab;
const directShowTab=t=>{window.__closeBookMenu?.();window.__closeSelectMenu?.();baseShowTab(t);if(t==='library'&&!window.MaktabatunaNav?.isRestoringReturn?.())renderLibrary(true);};
const hiddenKey='readerHidden';
let hiddenBooks=new Set();
let bookNotes={};
let hubMode='sessions';
let menuNode=null;
const safeLoad=async()=>{
 try{hiddenBooks=new Set(await kvGet(hiddenKey,[])||[])}catch(e){}
 try{bookNotes=await kvGet('bookNotes',{})||{}}catch(e){}
};
const titleOf=k=>{const m=S.books.get(k);return m?bookTitle(m):'كتاب غير متاح'};
const historyItems=()=>Object.entries(S.history||{}).filter(([k,h])=>S.books.has(k)&&h&&h.page&&!hiddenBooks.has(k)).sort((a,b)=>(b[1].ts||0)-(a[1].ts||0));
const hub= document.createElement('section');
hub.id='readerHub';hub.hidden=true;
hub.innerHTML=`<div class="rh-head"><div class="rh-head-text"><div class="rh-title">مساحة القراءة</div><div class="small mute">تحتفظ المكتبة بآخر صفحة لكل كتاب على حدة.</div></div><div class="rh-head-actions"><button type="button" class="ghost" id="rhReview">التظليلات والمراجعة</button><button type="button" class="ghost rh-refresh" id="rhRefresh" title="تحديث القائمة" aria-label="تحديث القائمة">↻</button></div></div><div class="rh-tabs" role="tablist"><button type="button" data-rh="sessions" role="tab" class="active">كتب أقرأها</button><button type="button" data-rh="bookmarks" role="tab">علاماتي</button></div><div id="rhContent"></div>`;
$('v-reader').prepend(hub);
if(typeof window.syncReadingBookClass==='function'){
 new MutationObserver(window.syncReadingBookClass).observe(hub,{attributes:true,attributeFilter:['hidden']});
}
const getPinnedSet=()=>{try{return new Set(JSON.parse(localStorage.getItem('abl-reader-pinned')||'[]'))}catch(_){return new Set()}};
const setPinnedSet=set=>{try{localStorage.setItem('abl-reader-pinned',JSON.stringify([...set]))}catch(_){}};
function renderHub(){
 hub.hidden=false;$('noBook').style.display='none';$('rwrap').style.display='none';
 window.syncReadingBookClass?.();
 const sessions=historyItems();
 const marks=(S.bookmarks||[]).slice().sort((a,b)=>(b.ts||0)-(a.ts||0));
 hub.querySelectorAll('[data-rh]').forEach(b=>{
  const on=b.dataset.rh===hubMode;
  b.classList.toggle('active',on);
  b.setAttribute('aria-selected',String(on));
  if(b.dataset.rh==='sessions')b.textContent=sessions.length?`كتب أقرأها (${fmt(sessions.length)})`:'كتب أقرأها';
  else if(b.dataset.rh==='bookmarks')b.textContent=marks.length?`علاماتي (${fmt(marks.length)})`:'علاماتي';
 });
 const out=$('rhContent');
 const pinnedSet=getPinnedSet();
 const pinBadgeSvg='<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5M9 3h6l-1 6 4 4v2H6v-2l4-4-1-6z"/></svg>';
 if(hubMode==='sessions'){
  const items=sessions.slice().sort((a,b)=>{
   const ap=pinnedSet.has(a[0])?1:0,bp=pinnedSet.has(b[0])?1:0;
   if(ap!==bp)return bp-ap;
   return (b[1].ts||0)-(a[1].ts||0);
  });
  out.innerHTML=items.length?`<div class="rh-list">${items.map(([k,h])=>{
   const m=S.books.get(k),n=bookTitle(m),auth=authorLine(m)||'—',pg=+h.page||1,total=+m.pages||0,pct=total?Math.min(100,Math.max(2,Math.round(pg/total*100))):0;
   const pinOn=pinnedSet.has(k);
   const srcBadge=m.sourceKind==='archive'?'<span class="mp-src-badge archive">أرشيف</span>':(m.sourceKind==='personal'?'<span class="mp-src-badge personal">شخصي</span>':'');
   const cover=typeof window.coverMarkup==='function'?window.coverMarkup(m,true):`<span class="rh-cover-ch">${esc((n||'ك').slice(0,1))}</span>`;
   const dtStr=h.ts?new Date(h.ts).toLocaleDateString('en-CA').replace(/-/g,'/'):'';
   const pinChip=pinOn?`<span class="rh-pin-badge" title="مثبّت في الأعلى" aria-label="مثبّت">${pinBadgeSvg}</span>`:'';
   return `<article class="rh-item book${pinOn?' is-pinned':''}" data-rh-card="${esc(k)}" data-rh-open="${esc(k)}" data-page="${pg}" role="button" tabindex="0" aria-label="فتح ${esc(n)} صفحة ${fmt(pg)}"><div class="book-cover-slot">${cover}</div><div class="grow"><div class="bt-wrap"><div class="bt" title="${esc(n)}">${pinChip}${esc(n)}${srcBadge}</div><div class="bm bm-author" title="${esc(auth)}">${esc(auth)}</div></div><div class="bm bm-pages"><span>صفحة ${fmt(pg)}${total?' من '+fmt(total):''}</span>${dtStr?` · <span>${dtStr}</span>`:''}</div>${total?`<div class="book-progress" aria-label="نسبة القراءة ${pct}%"><i style="width:${pct}%"></i></div>`:''}</div><button type="button" class="book-menu" data-rh-menu="${esc(k)}" data-rh-mode="session" aria-label="خيارات ${esc(n)}" aria-haspopup="menu" aria-expanded="false" title="خيارات الكتاب"></button></article>`;
  }).join('')}</div>`:`<div class="rh-empty">لا توجد كتب في قائمة القراءة بعد. افتح أي كتاب من مكتبتك، وسيظهر هنا بآخر صفحة وصلت إليها.</div>`;
 }else{
  out.innerHTML=marks.length?`<div class="rh-list">${marks.map(b=>{
   const m=S.books.get(b.bookKey),title=b.title||titleOf(b.bookKey),auth=m?(authorLine(m)||''):'';
   const cover=m&&typeof window.coverMarkup==='function'?window.coverMarkup(m,true):'<span class="rh-cover-ch">⚑</span>';
   const srcBadge=m?(m.sourceKind==='archive'?'<span class="mp-src-badge archive">أرشيف</span>':(m.sourceKind==='personal'?'<span class="mp-src-badge personal">شخصي</span>':'')):'';
   const pg=+b.page||1,pgLbl=b.label??pg;
   const noteLine=b.note?` · ${esc(b.note)}`:'';
   return `<article class="rh-item book" data-rh-open="${esc(b.bookKey)}" data-page="${pg}" role="button" tabindex="0" aria-label="فتح ${esc(title)} صفحة ${esc(pgLbl)}"><div class="book-cover-slot">${cover}</div><div class="grow"><div class="bt-wrap"><div class="bt" title="${esc(title)}">${esc(title)}${srcBadge}</div>${auth?`<div class="bm bm-author" title="${esc(auth)}">${esc(auth)}</div>`:''}</div><div class="bm bm-pages"><span>صفحة ${esc(pgLbl)}</span>${noteLine}</div></div><button type="button" class="book-menu" data-rh-menu="${esc(b.bookKey)}" data-rh-mode="bookmark" data-bm-id="${esc(b.id||'')}" data-bm-page="${pg}" aria-label="خيارات علامة ${esc(title)}" aria-haspopup="menu" aria-expanded="false" title="خيارات العلامة"></button></article>`;
  }).join('')}</div>`:`<div class="rh-empty">لا توجد علامات محفوظة بعد. أضف علامة من أدوات القارئ، وستجدها هنا.</div>`;
 }
}
window.renderReaderHub=renderHub;
function activateHub(){hubMode='sessions';renderHub();document.body.classList.remove('reader-continuous');window.syncReadingBookClass?.();}
showTab=function(t,opts){
 if(t==='reader'){
  if(opts?.forBook){
   $('readerHub').hidden=true;
   $('noBook').style.display='none';
   $('rwrap').style.display='block';
   directShowTab('reader');
   window.syncReadingBookClass?.();
   return;
  }
  directShowTab('reader');
  activateHub();
  return;
 }
 if(t==='search'){
   directShowTab('library');
   if(typeof window.__setLibSearchScope==='function'){window.__setLibSearchScope(document.getElementById('scope')?.value||'text',false)}
   document.querySelectorAll('nav.tabs button').forEach(b=>b.setAttribute('aria-selected',b.dataset.tab==='library'?'true':'false'));
   window.syncReadingBookClass?.();
   return;
 }
 directShowTab(t);
 window.syncReadingBookClass?.();
};
function updateReaderNav(){
 const nav=document.querySelector('nav.tabs');if(!nav)return;
 const wanted=['home','library','reader','index'];
 const labels={home:'الرئيسية',library:'مكتبتي',reader:'القارئ',index:'الإعدادات'};
 wanted.forEach(k=>{let b=nav.querySelector(`[data-tab="${k}"]`);if(!b)return;b.textContent=labels[k];nav.append(b)});
 nav.querySelectorAll('button').forEach(b=>{if(!wanted.includes(b.dataset.tab))b.remove()});
 nav.querySelectorAll('button').forEach(b=>b.setAttribute('aria-label',labels[b.dataset.tab]||b.textContent));
}
updateReaderNav();
const baseOpen=openBook;
openBook=async function(k,p,o={}){
 window.__closeBookMenu?.();
 window.closeBookTocSheet?.();
 window.__closeLibPopovers?.();
 window.__closeSelectMenu?.();
 hiddenBooks.delete(k);await kvSet(hiddenKey,[...hiddenBooks]);
 const prevKey=S.cur?.key;
 const result=await baseOpen(k,p,o);
 if(S.cur?.key===k&&S.cur.pages){
   window.__suppressHideBarUntil=Date.now()+900;
   document.body.classList.remove('hidebar');
   $('readerHub').hidden=true;$('noBook').style.display='none';$('rwrap').style.display='block';
   document.body.classList.toggle('reader-continuous',S.readMode==='continuous');
   window.applyReaderPreferences?.();
   window.syncReadingBookClass?.();
   try{localStorage.setItem('ab-last',JSON.stringify({key:k,page:S.cur.page||p||1}))}catch(e){}
 }else if(!S.cur){
   activateHub();
 }else if(prevKey===S.cur.key){
   $('readerHub').hidden=true;$('noBook').style.display='none';$('rwrap').style.display='block';
   window.syncReadingBookClass?.();
 }
 return result;
};
/* goPage & debounced history persistence are unified in the Reader Controller */
hub.addEventListener('click',async e=>{
 const review=e.target.closest('#rhReview');if(review){directShowTab('saved');window.syncReadingBookClass?.();const back=document.getElementById('savedBack');if(back)back.remove();const b=document.createElement('button');b.id='savedBack';b.className='ghost';b.textContent='← العودة إلى القارئ';b.onclick=()=>showTab('reader');$('v-saved').prepend(b);return}
 const tab=e.target.closest('[data-rh]');if(tab){hubMode=tab.dataset.rh;renderHub();return}
 const menuBtn=e.target.closest('[data-rh-menu]');
 if(menuBtn){
  e.preventDefault();e.stopPropagation();
  openBookMenu(menuBtn.dataset.rhMenu,menuBtn,{mode:menuBtn.dataset.rhMode,bmId:menuBtn.dataset.bmId||'',bmPage:+menuBtn.dataset.bmPage||1});
  return;
 }
 const op=e.target.closest('[data-rh-open]');if(op){return openBook(op.dataset.rhOpen,+op.dataset.page||undefined)}
});
hub.addEventListener('keydown',e=>{
 if(e.key!=='Enter'&&e.key!==' ')return;
 const card=e.target.closest('.rh-item[data-rh-open]');
 if(card&&e.target===card){e.preventDefault();openBook(card.dataset.rhOpen,+card.dataset.page||undefined)}
});
$('rhRefresh').onclick=renderHub;
hub.addEventListener('touchstart',e=>{const c=e.target.closest('[data-rh-card]');if(c)c.dataset.touchX=e.touches[0].clientX},{passive:true});
hub.addEventListener('touchend',async e=>{const c=e.target.closest('[data-rh-card]');if(!c||!c.dataset.touchX)return;const dx=e.changedTouches[0].clientX-(+c.dataset.touchX);delete c.dataset.touchX;if(Math.abs(dx)>90){const k=c.dataset.rhCard;hiddenBooks.add(k);await kvSet(hiddenKey,[...hiddenBooks]);c.classList.add('swiping');setTimeout(renderHub,180)}},{passive:true});

function closeBookMenu(){
 if(!menuNode)return;
 const prev=menuNode;menuNode=null;
 if(prev._anchor)prev._anchor.setAttribute('aria-expanded','false');
 document.querySelectorAll('[data-bookmenu][aria-expanded="true"],[data-rh-menu][aria-expanded="true"]').forEach(b=>b.setAttribute('aria-expanded','false'));
 prev.classList.remove('is-open');
 setTimeout(()=>prev.remove(),160);
 window.syncOverlayState?.();
}
window.__closeBookMenu=closeBookMenu;
function positionBookMenu(el,anchor){
 if(!el||!anchor)return;
 const r=anchor.getBoundingClientRect();
 const w=Math.min(264,innerWidth-24);
 el.style.width=w+'px';
 const mr=el.getBoundingClientRect();
 const h=Math.min(mr.height||320,innerHeight-24);
 let left=r.left;
 if(left+w>innerWidth-12)left=r.right-w;
 left=Math.max(12,Math.min(left,innerWidth-w-12));
 let top=r.bottom+6;
 let openedAbove=false;
 if(top+h>innerHeight-12){
   const above=r.top-h-6;
   if(above>=12){top=above;openedAbove=true;}
   else{top=Math.max(12,innerHeight-h-12);}
 }
 el.style.left=left+'px';
 el.style.right='auto';
 el.style.top=top+'px';
 el.style.transformOrigin=openedAbove?'bottom center':'top center';
}
function openBookMenu(key,anchor,ctx){
 const mode=ctx?.mode||'library';
 const bmId=ctx?.bmId||'';
 const bmPage=+ctx?.bmPage||1;
 const sameOpen=menuNode&&menuNode.dataset.bookKey===key&&menuNode._anchor===anchor;
 closeBookMenu();
 if(sameOpen)return;
 window.openRS?.(0);
 window.MaktabatunaFootnotes?.closeSheet?.();
 window.closeBookTocSheet?.();
 window.__closeSelectMenu?.();
 window.__closeLibPopovers?.();
 const tEl=document.getElementById('tools'),mEl=document.getElementById('more');
 tEl?.classList.remove('on');mEl?.classList.remove('on');
 const m=S.books.get(key);
 if(!m&&mode!=='bookmark')return;
 const title=m?bookTitle(m):titleOf(key);
 let opts;
 if(mode==='session'){
  const pinOn=getPinnedSet().has(key);
  opts=[
   ['rh-pin',pinOn?'إلغاء التثبيت':'تثبيت في الأعلى'],
   ['toc','فهرس الكتاب'],
   ['info','بيانات الكتاب'],
   ['fav',S.favs.has(key)?'إزالة من المفضلة':'إضافة إلى المفضلة'],
   ['note','ملاحظة على الكتاب'],
   ['group','إضافة إلى مجموعة'],
   ['rh-hide','إخفاء من قائمة القراءة','danger']
  ];
 }else if(mode==='bookmark'){
  opts=[
   ['rh-bm-open','فتح العلامة'],
   ...(m?[['toc','فهرس الكتاب'],['info','بيانات الكتاب'],['fav',S.favs.has(key)?'إزالة من المفضلة':'إضافة إلى المفضلة']]:[]),
   ['rh-bm-del','حذف العلامة','danger']
  ];
 }else{
  opts=[
   ['toc','فهرس الكتاب'],
   ['info','بيانات الكتاب'],
   ['fav',S.favs.has(key)?'إزالة من المفضلة':'إضافة إلى المفضلة'],
   ['note','ملاحظة على الكتاب'],
   ['group','إضافة إلى مجموعة'],
   ['cover','تخصيص غلاف الكتاب'],
   ['download','تنزيل الكتاب'],
   ['print','طباعة']
  ];
 }
 const node=document.createElement('div');
 menuNode=node;
 node.className='book-menu-pop';
 node.dataset.bookKey=key;
 node._anchor=anchor;
 node.setAttribute('role','menu');
 node.setAttribute('aria-label','خيارات '+title);
 node.innerHTML=`<div class="bm-head">${esc(title)}</div>`+opts.map(([a,l,cls])=>`<button type="button" role="menuitem"${cls?' class="bm-'+cls+'"':''} data-book-action="${a}" data-key="${esc(key)}"${bmId?` data-bm-id="${esc(bmId)}"`:''} data-bm-page="${bmPage}">${l}</button>`).join('');
 document.body.append(node);
 anchor?.setAttribute('aria-expanded','true');
 positionBookMenu(node,anchor);
 requestAnimationFrame(()=>{if(menuNode===node){node.classList.add('is-open');window.syncOverlayState?.();}});
}
addEventListener('resize',()=>{if(menuNode&&menuNode._anchor)positionBookMenu(menuNode,menuNode._anchor)},{passive:true});
addEventListener('scroll',()=>{if(menuNode&&menuNode._anchor){const r=menuNode._anchor.getBoundingClientRect();if(r.bottom<0||r.top>innerHeight)closeBookMenu();else positionBookMenu(menuNode,menuNode._anchor)}},{passive:true});

/* فهرس الكتاب المنبثق من أي مكان دون القفز للخارج أو إغلاق التبويب الحالي */
async function openBookTocSheet(key){
 const m=S.books.get(key);if(!m)return toast('الكتاب غير موجود');
 window.openRS?.(0);
 window.MaktabatunaFootnotes?.closeSheet?.();
 window.__closeBookMenu?.();
 window.__closeSelectMenu?.();
 document.getElementById('tools')?.classList.remove('on');
 document.getElementById('more')?.classList.remove('on');
 let modal=document.getElementById('bookTocModal');
 if(!modal){
  modal=document.createElement('div');
  modal.id='bookTocModal';
  modal.setAttribute('role','dialog');
  modal.setAttribute('aria-modal','true');
  modal.innerHTML=`<div class="toc-modal-backdrop" data-toc-close></div><div class="toc-modal-card"><div class="toc-modal-head"><div><b id="tocModalTitle"></b><div class="small mute" id="tocModalSub"></div></div><button type="button" class="dlg-x" data-toc-close aria-label="إغلاق الفهرس">×</button></div><div class="toc-modal-search"><input type="search" id="tocModalQ" placeholder="ابحث داخل فهرس هذا الكتاب…" aria-label="بحث في الفهرس"></div><div class="toc-modal-list" id="tocModalList"></div></div>`;
  document.body.append(modal);
  modal.addEventListener('click',e=>{
   if(e.target.closest('[data-toc-close]')){closeBookTocSheet();return}
   const item=e.target.closest('[data-toc-open]');
   if(item){
    const bk=item.dataset.tocOpen,pg=+item.dataset.pg||1;
    closeBookTocSheet();
    if(S.cur?.key===bk&&document.body.classList.contains('reading-book')){goPage(pg,{hl:false});}
    else{openBook(bk,pg);}
   }
  });
  modal.addEventListener('keydown',e=>{if(e.key==='Escape')closeBookTocSheet()});
 }
 const titleEl=document.getElementById('tocModalTitle');
 const subEl=document.getElementById('tocModalSub');
 const qEl=document.getElementById('tocModalQ');
 const listEl=document.getElementById('tocModalList');
 titleEl.textContent=bookTitle(m);
 subEl.textContent=authorLine(m)?authorLine(m)+' · جاري قراءة الفهرس…':'جاري قراءة الفهرس…';
 qEl.value='';
 listEl.innerHTML='<div class="mute" style="padding:18px;text-align:center">جاري تحميل الفهرس…</div>';
 modal.inert=false;modal.setAttribute('aria-hidden','false');
 modal.classList.add('on');
 window.syncOverlayState?.();
 let rows=[];
 try{rows=await readToc(key)||[]}catch(_){rows=[]}
 const renderRows=q=>{
  const normFn=s=>typeof C?.normLong==='function'?C.normLong(String(s||'')):String(s||'').trim().toLowerCase();
  const norm=normFn(q);
  const filtered=norm?rows.filter(r=>normFn(r[1]).includes(norm)||normFn(r[3]).includes(norm)):rows;
  if(!rows.length){listEl.innerHTML='<div class="mute" style="padding:18px;text-align:center">لا يوجد فهرس محفوظ لهذا الكتاب.</div>';return}
  if(!filtered.length){listEl.innerHTML='<div class="mute" style="padding:18px;text-align:center">لا توجد نتائج مطابقة في الفهرس.</div>';return}
  listEl.innerHTML=filtered.map(r=>`<button type="button" class="toc-modal-item" data-toc-open="${esc(key)}" data-pg="${+r[2]||1}" style="padding-inline-start:${12+Math.max(0,(+r[0]||1)-1)*14}px"><span class="toc-item-t">${esc(r[1]||'—')}</span><span class="toc-item-p">${esc(r[3]||r[2]||'')}</span></button>`).join('');
 };
 subEl.textContent=(authorLine(m)?authorLine(m)+' · ':'')+(rows.length?fmt(rows.length)+' عنواناً في الفهرس':'بدون فهرس');
 qEl.oninput=()=>renderRows(qEl.value);
 renderRows('');
 setTimeout(()=>{if(modal.classList.contains('on'))qEl.focus({preventScroll:true})},60);
}
function closeBookTocSheet(){
 const modal=document.getElementById('bookTocModal');
 if(modal){modal.classList.remove('on');modal.inert=true;modal.setAttribute('aria-hidden','true');window.syncOverlayState?.()}
}
window.closeBookTocSheet=closeBookTocSheet;
window.openBookTocSheet=openBookTocSheet;

document.addEventListener('click',async e=>{
 const mb=e.target.closest('[data-bookmenu]');
 if(mb){e.preventDefault();e.stopPropagation();openBookMenu(mb.dataset.bookmenu,mb);return}
 const a=e.target.closest('[data-book-action]');
 if(a){
  e.preventDefault();e.stopPropagation();
  const k=a.dataset.key,act=a.dataset.bookAction,bmId=a.dataset.bmId||'',bmPage=+a.dataset.bmPage||1,m=S.books.get(k);
  closeBookMenu();
  if(act==='rh-pin'){
   const ps=getPinnedSet();ps.has(k)?ps.delete(k):ps.add(k);setPinnedSet(ps);renderHub();return;
  }
  if(act==='rh-hide'){
   hiddenBooks.add(k);await kvSet(hiddenKey,[...hiddenBooks]);
   if(S.cur?.key===k){S.cur.contObserver?.disconnect();S.cur.obs?.disconnect();S.cur.io?.disconnect();S.cur=null;document.body.classList.remove('reading','reading-book')}
   $('rwrap').style.display='none';renderHub();return;
  }
  if(act==='rh-bm-open'){return openBook(k,bmPage||undefined)}
  if(act==='rh-bm-del'){
   if(bmId){
    S.bookmarks=(S.bookmarks||[]).filter(y=>y.id!==bmId);
    try{await delRec('bookmarks',bmId)}catch(_){}
    renderHub();if(typeof updateReaderBtns==='function')updateReaderBtns();if(typeof renderSaved==='function'&&$('v-saved')?.classList.contains('on'))renderSaved();
   }
   return;
  }
  if(!m)return;
  if(act==='fav'){await toggleFav(k);return}
  if(act==='group'){return addBookToGroup(k)}
  if(act==='cover'){if(typeof window.openCoverEditor==='function')window.openCoverEditor(k);return}
  if(act==='note'){
   const old=bookNotes[k]||'';const r=await askDialog('ملاحظة على الكتاب',`<div class="small mute">${esc(bookTitle(m))}</div><textarea placeholder="اكتب ملاحظة للعودة إليها أثناء الدراسة أو البحث..." style="width:100%;min-height:120px">${esc(old)}</textarea>`,{ok:'حفظ الملاحظة'});
   if(r){bookNotes[k]=r.ta||'';await kvSet('bookNotes',bookNotes);toast('حُفظت ملاحظة الكتاب');renderLibrary()}return;
  }
  if(act==='info'){
   const rows=[['العنوان',bookTitle(m)],['المؤلف',authorLine(m)],['الناشر',m.publisher],['سنة الطبع',m.print_year],['المطبعة',m.printery],['ISBN',m.isbn],['التصنيف',(m.categories||[]).join('، ')],['عدد الصفحات',m.pages],['المصدر',m.source],['الجزء',m.part],['ملاحظة',bookNotes[k]]].filter(x=>x[1]);
   return askDialog('بيانات الكتاب',`<table class="t">${rows.map(x=>`<tr><th>${esc(x[0])}</th><td>${esc(x[1])}</td></tr>`).join('')}</table>`,{ok:'إغلاق',hideCancel:true});
  }
  if(act==='toc'){return openBookTocSheet(k)}
  if(act==='print'){await openBook(k,S.history[k]?.page||undefined);if(S.cur?.key===k){const ab=window.MaktabatunaAndroidBridge;if(ab?.isAndroidNative?.())setTimeout(()=>ab.print.printCurrentPage(bookTitle(m)).catch(()=>{}),350);else setTimeout(()=>window.print(),350);}return}
  if(act==='download'){await openBook(k,S.history[k]?.page||undefined);if(S.cur?.key===k)$('rDownload')?.click();return}
 }
 if(menuNode&&!e.target.closest('.book-menu-pop'))closeBookMenu();
});
document.addEventListener('keydown',e=>{
 if(!menuNode)return;
 if(e.key==='Escape'){closeBookMenu();return}
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){
  const items=[...menuNode.querySelectorAll('button')];if(!items.length)return;
  const i=items.indexOf(document.activeElement);
  const next=e.key==='ArrowDown'?(i+1)%items.length:(i-1+items.length)%items.length;
  e.preventDefault();items[next]?.focus();
 }
});
/* showTab('reader') already activates Reader Hub cleanly */
/* Keep reader active when toggling bookmark inside an open book; refresh hub only if visible */
const originalToggleBookmark=toggleBookmark;
toggleBookmark=async function(){const r=await originalToggleBookmark();if(!hub.hidden&&!document.body.classList.contains('reading-book')&&$('v-reader')?.classList.contains('on'))renderHub();return r};
window.reloadReaderUxState=async()=>{
  try{
    const n=await kvGet('bookNotes',{});
    bookNotes=(n&&typeof n==='object'&&!Array.isArray(n))?n:{};
    const h=await kvGet('readerHidden',[]);
    hiddenBooks=new Set(Array.isArray(h)?h.filter(x=>typeof x==='string'):[]);
    if(!hub.hidden&&!document.body.classList.contains('reading-book')&&$('v-reader')?.classList.contains('on'))renderHub();
  }catch(_){}
};

let bootWaits=0;const loadWhenReady=()=>{if(S.db){safeLoad().then(()=>{if($('v-reader').classList.contains('on'))activateHub()})}else if(!window.__libraryDbUnavailable&&bootWaits++<50)setTimeout(loadWhenReady,100)};loadWhenReady();
})();
