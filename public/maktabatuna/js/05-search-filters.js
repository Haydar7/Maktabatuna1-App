(()=>{
 const $$=id=>document.getElementById(id), bar=document.querySelector('#v-library .sbar');
 const filters=document.querySelector('#v-library .filters');
 if(!bar||!filters)return;
 const CHUNK=60;
 const FACET_KEYS=['authors','topics','death','languages','publishers','bookTypes','personal'];
 const opt=a=>a.map(x=>`<option>${x}</option>`).join('');
 const row=first=>{const d=document.createElement('div');d.className='cond';d.innerHTML=(first?'':`<select class="op">${opt(['و','أو','بدون'])}</select>`)+`<select class="ty">${opt(['جميع الكلمات','أي من الكلمات','بحث مطابق','فاصلة بين الكلمات'])}</select><input class="w" placeholder="عبارة البحث"><input class="n" type="number" min="1" value="5" title="أقصى فاصلة بين الكلمات"><label><input type="checkbox" class="sx"> مع ملحقات الكلمة</label>`;return d};

 const p=document.createElement('div');p.id='advP';p.className='card search-meta-panel';
 p.innerHTML=`<div class="sf-head"><div><b>تصفية المكتبة</b><div class="mute small">اختر أكثر من قيمة داخل المعيار الواحد؛ وتُجمع المعايير المختلفة معاً.</div></div><button type="button" id="sfReset" class="ghost">إعادة ضبط</button></div>
 <div id="sfDraftNote" class="sf-draft-note" hidden>توجد اختيارات في المسودة لم تُطبَّق بعد.</div>
 <label class="sf-title-label">عنوان الكتاب<input id="sfTitle" type="search" placeholder="اكتب عنوان الكتاب أو جزءاً منه" autocomplete="off"></label>
 <div class="sf-browse-row">
  <label class="sf-title-label">ترتيب النتائج
   <select id="sfSort" aria-label="ترتيب الكتب">
    <option value="title">الأبجدي (العنوان)</option>
    <option value="author">المؤلف</option>
    <option value="recent">الأحدث قراءة</option>
    <option value="pages">عدد الصفحات</option>
   </select>
  </label>
  <label class="sf-title-label">المجموعة الشخصية
   <select id="sfGroup" aria-label="المجموعة الشخصية"><option value="">كل المجموعات</option></select>
  </label>
  <button type="button" id="sfNewGroup" class="ghost">+ مجموعة جديدة</button>
 </div>
 <div class="sf-facets">
  <details class="sf-field" data-facet-wrap="topics"><summary class="sf-field-head"><b>الموضوعات</b><span class="sf-head-meta"><span class="sf-sel-badge" data-sel-badge="topics" hidden></span><span class="sf-count" id="sfTopicsCount"></span><span class="sf-chev" aria-hidden="true">⌄</span></span></summary><div class="sf-field-body"><input class="sf-list-search" data-list-search="topics" type="search" placeholder="تصفية الموضوعات…" autocomplete="off"><div class="sf-option-list" id="sfTopics" data-facet-list="topics" role="group" aria-label="الموضوعات"></div></div></details>
  <details class="sf-field" data-facet-wrap="authors"><summary class="sf-field-head"><b>المؤلفون</b><span class="sf-head-meta"><span class="sf-sel-badge" data-sel-badge="authors" hidden></span><span class="sf-count" id="sfAuthorsCount"></span><span class="sf-chev" aria-hidden="true">⌄</span></span></summary><div class="sf-field-body"><input class="sf-list-search" data-list-search="authors" type="search" placeholder="تصفية أسماء المؤلفين…" autocomplete="off"><div class="sf-option-list" id="sfAuthors" data-facet-list="authors" role="group" aria-label="المؤلفون"></div></div></details>
  <details class="sf-field" data-facet-wrap="death"><summary class="sf-field-head"><b>الوفاة / الحقبة</b><span class="sf-head-meta"><span class="sf-sel-badge" data-sel-badge="death" hidden></span><span class="sf-count" id="sfDeathCount"></span><span class="sf-chev" aria-hidden="true">⌄</span></span></summary><div class="sf-field-body"><input class="sf-list-search" data-list-search="death" type="search" placeholder="تصفية سنوات الوفاة أو الحقبة…" autocomplete="off"><div class="sf-option-list" id="sfDeath" data-facet-list="death" role="group" aria-label="الوفاة والحقبة"></div></div></details>
  <details class="sf-field" data-facet-wrap="languages"><summary class="sf-field-head"><b>اللغة</b><span class="sf-head-meta"><span class="sf-sel-badge" data-sel-badge="languages" hidden></span><span class="sf-count" id="sfLanguagesCount"></span><span class="sf-chev" aria-hidden="true">⌄</span></span></summary><div class="sf-field-body"><input class="sf-list-search" data-list-search="languages" type="search" placeholder="تصفية اللغات…" autocomplete="off"><div class="sf-option-list" id="sfLanguages" data-facet-list="languages" role="group" aria-label="اللغة"></div></div></details>
  <details class="sf-field" data-facet-wrap="publishers"><summary class="sf-field-head"><b>الناشر</b><span class="sf-head-meta"><span class="sf-sel-badge" data-sel-badge="publishers" hidden></span><span class="sf-count" id="sfPublishersCount"></span><span class="sf-chev" aria-hidden="true">⌄</span></span></summary><div class="sf-field-body"><input class="sf-list-search" data-list-search="publishers" type="search" placeholder="تصفية الناشرين…" autocomplete="off"><div class="sf-option-list" id="sfPublishers" data-facet-list="publishers" role="group" aria-label="الناشر"></div></div></details>
  <details class="sf-field" data-facet-wrap="bookTypes" hidden><summary class="sf-field-head"><b>نوع الكتاب</b><span class="sf-head-meta"><span class="sf-sel-badge" data-sel-badge="bookTypes" hidden></span><span class="sf-count" id="sfBookTypesCount"></span><span class="sf-chev" aria-hidden="true">⌄</span></span></summary><div class="sf-field-body"><input class="sf-list-search" data-list-search="bookTypes" type="search" placeholder="تصفية أنواع الكتب…" autocomplete="off"><div class="sf-option-list" id="sfBookTypes" data-facet-list="bookTypes" role="group" aria-label="نوع الكتاب"></div></div></details>
  <details class="sf-field" data-facet-wrap="personal"><summary class="sf-field-head"><b>تصنيفاتي</b><span class="sf-head-meta"><span class="sf-sel-badge" data-sel-badge="personal" hidden></span><span class="sf-count" id="sfPersonalCount"></span><span class="sf-chev" aria-hidden="true">⌄</span></span></summary><div class="sf-field-body"><input class="sf-list-search" data-list-search="personal" type="search" placeholder="تصفية تصنيفاتك الشخصية…" autocomplete="off"><div class="sf-option-list" id="sfPersonal" data-facet-list="personal" role="group" aria-label="تصنيفاتي"></div></div></details>
 </div>
 <div class="sf-selected-wrap"><b>الاختيارات الحالية (المسودة)</b><div id="sfSelected" class="sf-selected"><span class="mute small">لم تختر أي فلاتر بعد.</span></div></div>
 <details class="sf-text-advanced"><summary>خيارات البحث النصي المتقدم</summary><div id="conds"></div><label><input type="checkbox" id="pre"> مع إضافات أول الكلمة</label><div class="sf-actions"><button type="button" class="ghost" id="addC">إضافة شرط</button><button type="button" class="pri" id="advGo">تنفيذ البحث النصي</button></div></details>
 <div class="sf-actions sf-apply-bar"><span id="sfMatchPreview" class="mute small"></span><button type="button" class="pri" id="sfApply">تطبيق التصفية</button></div>`;
 filters.before(p);

 filters.innerHTML=`<div class="sf-legacy-state" hidden aria-hidden="true"><label>التصنيف السابق<select id="fCat"><option value="">كل التصنيفات</option></select></label><label>المؤلف السابق<input id="fAuthor" list="authList"><datalist id="authList"></datalist></label></div>
 <label class="sf-source-label">مصدر النص<select id="fSrc"><option value="">جميع المصادر</option><option value="ABX">ABX (نص مُدقَّق)</option><option value="OCR">OCR</option></select></label>
 <label class="sf-book-label">كتاب محدّد <span class="row"><span id="fBook" class="chip" style="display:none"></span></span></label>`;
 p.querySelector('#conds').append(row(true));

 const makeEmptySelections=()=>({titleRaw:'',source:'',authors:new Set(),topics:new Set(),death:new Set(),languages:new Set(),publishers:new Set(),bookTypes:new Set(),personal:new Set()});
 const cloneSelections=src=>{
  const out=makeEmptySelections();
  out.titleRaw=String(src.titleRaw||'');
  out.source=String(src.source||'');
  for(const k of FACET_KEYS) out[k]=new Set(src[k]||[]);
  return out;
 };
 const selectionsEqual=(a,b)=>{
  if(normalizeTitleFilter(a.titleRaw)!==normalizeTitleFilter(b.titleRaw))return false;
  if(String(a.source||'')!==String(b.source||''))return false;
  for(const k of FACET_KEYS){
   if(a[k].size!==b[k].size)return false;
   for(const v of a[k]) if(!b[k].has(v))return false;
  }
  return true;
 };

 let draft=makeEmptySelections();
 let applied=makeEmptySelections();

 const defs={
  topics:{label:'الموضوعات',box:'sfTopics',count:'sfTopicsCount'},
  authors:{label:'المؤلفون',box:'sfAuthors',count:'sfAuthorsCount'},
  death:{label:'الوفاة / الحقبة',box:'sfDeath',count:'sfDeathCount'},
  languages:{label:'اللغة',box:'sfLanguages',count:'sfLanguagesCount'},
  publishers:{label:'الناشر',box:'sfPublishers',count:'sfPublishersCount'},
  bookTypes:{label:'نوع الكتاب',box:'sfBookTypes',count:'sfBookTypesCount'},
  personal:{label:'تصنيفاتي',box:'sfPersonal',count:'sfPersonalCount'}
 };
 const facetCache={};
 FACET_KEYS.forEach(k=>{facetCache[k]={items:[],filtered:[],rendered:0,query:''};});

 function getMetaData(){
  if(S?.facetsMeta){
   const groups=(S.bookGroups||[]).map(g=>{
    const label=String(g.name||'تصنيف بلا اسم');
    return {value:String(g.id),label,norm:C.normLong(label),count:(g.books||[]).length};
   });
   return {...S.facetsMeta,personal:groups};
  }
  if(typeof buildFacetsMeta==='function') return buildFacetsMeta(Array.isArray(S?.booksArr)?S.booksArr:[],S?.bookGroups||[]);
  return {topics:[],authors:[],death:[],languages:[],publishers:[],bookTypes:[],personal:[]};
 }

 function toFilterObject(st){
  const title=normalizeTitleFilter(st.titleRaw||'');
  const fields={
   title,
   source:String(st.source||''),
   authors:[...st.authors],
   topics:[...st.topics],
   death:[...st.death],
   languages:[...st.languages],
   publishers:[...st.publishers],
   bookTypes:[...st.bookTypes],
   personal:[...st.personal]
  };
  fields.active=!!(title||fields.source||FACET_KEYS.some(k=>fields[k].length>0));
  return fields;
 }
 function readState(){return toFilterObject(applied);}

 function countDraftSelected(st){
  let n=0;
  if(String(st.titleRaw||'').trim())n++;
  if(st.source)n++;
  for(const k of FACET_KEYS)n+=st[k].size;
  return n;
 }

 function updateDraftBadgesAndPreview(){
  for(const k of FACET_KEYS){
   const b=p.querySelector(`[data-sel-badge="${k}"]`);
   if(b){
    const sc=draft[k].size;
    b.hidden=!sc;
    b.textContent=sc?sc.toLocaleString('ar-IQ'):'';
   }
  }
  const hasBooks=Array.isArray(S?.booksArr)&&S.booksArr.length>0;
  const dfObj=toFilterObject(draft);
  const fullDraft={...dfObj,group:S?.lib?.group||'',filterBook:S?.filterBook||'',active:!!(dfObj.active||S?.lib?.group||S?.filterBook)};
  const matchCount=typeof countFilterMatches==='function'?countFilterMatches(fullDraft):0;
  const selCount=countDraftSelected(draft);
  const preview=$$('sfMatchPreview');
  if(preview){
   if(!hasBooks) preview.textContent='';
   else if(selCount) preview.textContent=`المختار: ${selCount.toLocaleString('ar-IQ')} · يطابق ${matchCount.toLocaleString('ar-IQ')} كتاب`;
   else preview.textContent=`إجمالي الكتب: ${S.booksArr.length.toLocaleString('ar-IQ')}`;
  }
  const applyBtn=$$('sfApply');
  if(applyBtn){
   applyBtn.textContent=hasBooks?`تطبيق التصفية (${matchCount.toLocaleString('ar-IQ')})`:'تطبيق التصفية';
  }
  const draftNote=$$('sfDraftNote');
  if(draftNote) draftNote.hidden=selectionsEqual(draft,applied);
 }

 function renderSelected(){
  const box=$$('sfSelected');if(!box)return;
  const frag=document.createDocumentFragment();
  let total=0;
  const meta=getMetaData();
  for(const key of FACET_KEYS){
   const set=draft[key];
   if(!set.size)continue;
   const src=meta[key]||[];
   for(const value of set){
    total++;
    const item=document.createElement('button');
    item.type='button';item.className='sf-chip';
    item.dataset.clearFacet=key;item.dataset.value=value;
    const found=src.find(x=>x.value===value);
    item.textContent=(found?.label||value)+' ×';
    frag.append(item);
   }
  }
  if(String(draft.titleRaw||'').trim()){
   total++;
   const b=document.createElement('button');
   b.type='button';b.className='sf-chip';b.dataset.clearTitle='1';
   b.textContent='عنوان: '+draft.titleRaw.trim()+' ×';
   frag.append(b);
  }
  if(draft.source){
   total++;
   const b=document.createElement('button');
   b.type='button';b.className='sf-chip';b.dataset.clearSource='1';
   b.textContent='المصدر: '+draft.source+' ×';
   frag.append(b);
  }
  if(!total){
   const empty=document.createElement('span');
   empty.className='mute small';empty.textContent='لم تختر أي فلاتر بعد.';
   frag.append(empty);
  }
  box.replaceChildren(frag);
  updateDraftBadgesAndPreview();
 }

 function createOptionButton(key,item){
  const b=document.createElement('button');
  b.type='button';b.className='sf-option';
  b.dataset.facet=key;b.dataset.value=item.value;
  const isSel=draft[key].has(item.value);
  b.setAttribute('aria-pressed',String(isSel));
  if(isSel)b.classList.add('selected');
  const label=document.createElement('span');label.textContent=item.label;
  b.append(label);
  if(Number.isFinite(Number(item.count))){
   const count=document.createElement('small');
   count.textContent=Number(item.count).toLocaleString('ar-IQ');
   b.append(count);
  }
  return b;
 }

 function appendFacetChunk(key){
  const box=$$(defs[key]?.box), fc=facetCache[key];
  if(!box||!fc)return;
  box.querySelector('.sf-load-more')?.remove();
  if(!fc.filtered.length){
   const empty=document.createElement('div');
   empty.className='sf-empty';
   empty.textContent=fc.items.length?'لا توجد مطابقة.':(key==='bookTypes'?'لا تتوفر بيانات موثقة لنوع الكتاب في الفهرس الحالي.':'لا توجد بيانات متاحة بعد.');
   box.replaceChildren(empty);
   return;
  }
  const end=Math.min(fc.filtered.length,fc.rendered+CHUNK);
  const frag=document.createDocumentFragment();
  for(let i=fc.rendered;i<end;i++){
   frag.append(createOptionButton(key,fc.filtered[i]));
  }
  fc.rendered=end;
  if(end<fc.filtered.length){
   const more=document.createElement('button');
   more.type='button';more.className='ghost small sf-load-more';
   more.dataset.loadMoreFacet=key;
   more.textContent=`عرض المزيد (${(fc.filtered.length-end).toLocaleString('ar-IQ')} متبقية)`;
   frag.append(more);
  }
  box.append(frag);
 }

 function renderFacetBox(key,forceReset=false){
  const wrap=p.querySelector(`[data-facet-wrap="${key}"]`);
  const box=$$(defs[key]?.box), fc=facetCache[key];
  if(!box||!fc)return;
  const query=C.normLong(p.querySelector(`[data-list-search="${key}"]`)?.value||'');
  if(!wrap?.open){
   // Keep closed accordions empty to keep #advP instant at 200k+ books
   if(forceReset){box.replaceChildren();fc.rendered=0;}
   return;
  }
  fc.query=query;
  fc.filtered=query?fc.items.filter(it=>it.norm.includes(query)||C.normLong(it.value).includes(query)):fc.items;
  fc.rendered=0;
  box.replaceChildren();
  appendFacetChunk(key);
 }

 function syncOptionButtonsInPlace(key){
  const box=$$(defs[key]?.box);if(!box)return;
  box.querySelectorAll('.sf-option').forEach(btn=>{
   const on=draft[key].has(btn.dataset.value);
   btn.classList.toggle('selected',on);
   btn.setAttribute('aria-pressed',String(on));
  });
 }

 function syncBrowseControls(){
  const sortEl=$$('sfSort');
  if(sortEl){sortEl.value=S?.lib?.sort||'title';window.__syncSelectLabel?.(sortEl);}
  const grpEl=$$('sfGroup');
  if(grpEl){
   const cur=S?.lib?.group||'';
   const groups=S?.bookGroups||[];
   const _esc=typeof esc==='function'?esc:s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   const _fmt=typeof fmt==='function'?fmt:n=>Number(n||0).toLocaleString('ar-IQ');
   grpEl.innerHTML='<option value="">كل المجموعات</option>'+groups.map(g=>`<option value="${_esc(g.id)}">${_esc(g.name)} (${_fmt((g.books||[]).length)})</option>`).join('');
   grpEl.value=cur;
   window.__syncSelectLabel?.(grpEl);
  }
 }
 function syncFormInputsFromDraft(){
  if($$('sfTitle'))$$('sfTitle').value=draft.titleRaw||'';
  if($$('fSrc'))$$('fSrc').value=draft.source||'';
  window.__syncSelectLabel?.($$('fSrc'));
  syncBrowseControls();
 }

 function renderOptions(resetOpen=false){
  const data=getMetaData();
  for(const [key,def] of Object.entries(defs)){
   const wrap=p.querySelector(`[data-facet-wrap="${key}"]`), counter=$$(def.count);
   const items=data[key]||[];
   facetCache[key].items=items;
   if(wrap)wrap.hidden=key==='bookTypes'&&!items.length;
   if(counter)counter.textContent=items.length?`(${items.length.toLocaleString('ar-IQ')})`:'';
   if(wrap?.open||resetOpen)renderFacetBox(key,true);
  }
  syncFormInputsFromDraft();
  renderSelected();
 }

 function runCurrentScopeSearch(){
  const scope=window.__libSearchScope||'library';
  if(scope==='library'){
   if(typeof renderLibrary==='function')renderLibrary(true);
   return;
  }
  const q=$$('libQ')?.value.trim()||$$('q')?.value.trim()||'';
  const f=readState();
  if(q||f.active||S.filterBook||S.lib?.group||S.lib?.cat||S.lib?.author||S.lib?.pub){
   if(typeof doSearch==='function')doSearch(q);
  }else{
   RS=null;S.query=null;
   if($$('resWrap'))$$('resWrap').style.display='none';
   if($$('resList'))$$('resList').innerHTML='';
   if($$('resSum'))$$('resSum').textContent='';
   if($$('searchEmpty'))$$('searchEmpty').style.display=S.booksArr.length?'':'block';
   if(typeof renderActiveFilterChips==='function')renderActiveFilterChips();
  }
 }

 function closeAdvSheet(){
  document.getElementById('v-library')?.classList.remove('adv');
  const fb=$$('libFilterBtn');
  if(fb){fb.classList.remove('active');fb.setAttribute('aria-expanded','false');}
  window.__closeSelectMenu?.();
  window.syncOverlayState?.();
 }

 function commitDraftAndApply(){
  applied=cloneSelections(draft);
  if($$('fSrc')){$$('fSrc').value=applied.source||'';window.__syncSelectLabel?.($$('fSrc'));}
  renderSelected();
  closeAdvSheet();
  runCurrentScopeSearch();
 }

 // Delegate facet clicks & accordion toggles
 p.querySelector('.sf-facets')?.addEventListener('toggle',e=>{
  const det=e.target;
  if(!det?.matches?.('details.sf-field')||!det.open)return;
  const key=det.dataset.facetWrap;
  if(key)renderFacetBox(key,true);
 },true);

 p.addEventListener('scroll',e=>{
  const listEl=e.target.closest?.('.sf-option-list');
  if(!listEl)return;
  const key=listEl.dataset.facetList,fc=facetCache[key];
  if(!key||!fc||fc.rendered>=fc.filtered.length)return;
  if(listEl.scrollTop+listEl.clientHeight>=listEl.scrollHeight-60){
   appendFacetChunk(key);
  }
 },true);

 p.addEventListener('click',e=>{
  const moreBtn=e.target.closest('[data-load-more-facet]');
  if(moreBtn){appendFacetChunk(moreBtn.dataset.loadMoreFacet);return;}
  const clear=e.target.closest('[data-clear-facet]');
  if(clear){
   const k=clear.dataset.clearFacet,v=clear.dataset.value;
   draft[k]?.delete(v);
   syncOptionButtonsInPlace(k);
   renderSelected();
   return;
  }
  if(e.target.closest('[data-clear-title]')){
   draft.titleRaw='';
   if($$('sfTitle'))$$('sfTitle').value='';
   renderSelected();
   return;
  }
  if(e.target.closest('[data-clear-source]')){
   draft.source='';
   if($$('fSrc')){$$('fSrc').value='';window.__syncSelectLabel?.($$('fSrc'));}
   renderSelected();
   return;
  }
  const b=e.target.closest('.sf-option');if(!b)return;
  const k=b.dataset.facet,set=draft[k];if(!set)return;
  const val=b.dataset.value;
  const next=!set.has(val);
  if(next)set.add(val);else set.delete(val);
  b.classList.toggle('selected',next);
  b.setAttribute('aria-pressed',String(next));
  renderSelected();
 });

 const searchTimers={};
 let titlePreviewTimer=0;
 p.addEventListener('input',e=>{
  if(e.target.id==='sfTitle'){
   draft.titleRaw=e.target.value||'';
   clearTimeout(titlePreviewTimer);
   titlePreviewTimer=setTimeout(()=>renderSelected(),90);
   return;
  }
  const key=e.target.dataset.listSearch;
  if(key){
   clearTimeout(searchTimers[key]);
   searchTimers[key]=setTimeout(()=>renderFacetBox(key,true),100);
  }
 });

 p.addEventListener('keydown',e=>{
  if(e.target.id==='sfTitle'&&e.key==='Enter'){
   e.preventDefault();
   commitDraftAndApply();
  }
 });

 $$('fSrc').addEventListener('change',e=>{
  draft.source=e.target.value||'';
  renderSelected();
 });

 $$('sfSort')?.addEventListener('change',e=>{
  if(S?.lib)S.lib.sort=e.target.value||'title';
  updateDraftBadgesAndPreview();
  if(typeof renderActiveFilterChips==='function')renderActiveFilterChips();
  runCurrentScopeSearch();
 });
 $$('sfGroup')?.addEventListener('change',e=>{
  if(S?.lib)S.lib.group=e.target.value||'';
  updateDraftBadgesAndPreview();
  if(typeof renderActiveFilterChips==='function')renderActiveFilterChips();
  runCurrentScopeSearch();
 });
 $$('sfNewGroup')?.addEventListener('click',async()=>{
  if(typeof createBookGroup==='function')await createBookGroup();
  renderOptions(false);
  if(typeof renderActiveFilterChips==='function')renderActiveFilterChips();
 });

 $$('sfApply').onclick=commitDraftAndApply;

 $$('sfReset').onclick=()=>{
  draft=makeEmptySelections();
  const libChanged=!!(S?.lib&&(S.lib.group!==''||S.lib.sort!=='title'));
  if(S?.lib){S.lib.group='';S.lib.sort='title';}
  for(const k of FACET_KEYS)syncOptionButtonsInPlace(k);
  syncFormInputsFromDraft();
  renderSelected();
  updateDraftBadgesAndPreview();
  if(typeof renderActiveFilterChips==='function')renderActiveFilterChips();
  if(libChanged)runCurrentScopeSearch();
  if(toFilterObject(applied).active&&typeof toast==='function'){
   toast('تم مسح مسودة التصفية — اضغط «تطبيق التصفية» لاعتماد الإلغاء');
  }
 };

 $$('fBook').onclick=()=>{
  S.filterBook=null;
  $$('fBook').style.display='none';
  if(typeof renderActiveFilterChips==='function')renderActiveFilterChips();
  runCurrentScopeSearch();
 };

 $$('addC').onclick=()=>$$('conds').append(row());
 $$('advGo').onclick=()=>{
  let q='';
  for(const d of $$('conds').children){
   const v=s=>d.querySelector(s),t=v('.ty').selectedIndex,op=v('.op')?.value;
   let w=v('.w').value.replace(/["|*]/g,' ').trim().split(/\s+/).filter(Boolean);
   if(!w.length)continue;
   if(v('.sx').checked&&t<2)w=w.map(x=>x+'*');
   const neg=op==='بدون';
   let part=t===2?`"${w.join(' ')}"`:t===3?`"${w.join(' ')}"~${+v('.n').value||5}`:w.join(t===1&&!neg?' | ':' ');
   if(neg)part=t>=2?'-'+part:w.map(x=>'-'+x).join(' ');
   q+=(q?(op==='أو'?' | ':' '):'')+part;
  }
  if($$('pre').checked){
   const d=$$('conds').children,w=d[0]?.querySelector('.w')?.value.trim();
   if(d.length===1&&w&&!/\s/.test(w))q=['','و','ف','ب','ل','ك','وال','بال','لل'].map(x=>x+w).join(' | ');
   else if(d.length)toast('إضافات أول الكلمة تعمل مع كلمة واحدة');
  }
  if(q){
   applied=cloneSelections(draft);
   $$('scope').value='text';$$('q').value=q;
   if($$('libQ'))$$('libQ').value=q;
   if(window.__setLibSearchScope)window.__setLibSearchScope('text',false);
   closeAdvSheet();
   doSearch(q);
  }
 };

 window.ABLSearchFilters={
  readState,
  render:()=>renderOptions(false),
  refreshOpen:()=>renderOptions(true),
  hasPendingDraft:()=>!selectionsEqual(draft,applied),
  setField:(key,values,applyNow=true)=>{
   if(!FACET_KEYS.includes(key))return;
   const arr=Array.isArray(values)?values:[values];
   draft[key]=new Set(arr.filter(Boolean).map(String));
   syncOptionButtonsInPlace(key);
   if(applyNow){
    applied=cloneSelections(draft);
    renderSelected();
    runCurrentScopeSearch();
   }else{
    renderSelected();
   }
  },
  removeAppliedFacet:(key,val,applyNow=true)=>{
   if(!FACET_KEYS.includes(key))return;
   applied[key].delete(val);
   draft[key].delete(val);
   syncOptionButtonsInPlace(key);
   renderSelected();
   if(applyNow)runCurrentScopeSearch();
  },
  clearTitle:(applyNow=true)=>{
   applied.titleRaw='';draft.titleRaw='';
   if($$('sfTitle'))$$('sfTitle').value='';
   renderSelected();
   if(applyNow)runCurrentScopeSearch();
  },
  clearSource:(applyNow=true)=>{
   applied.source='';draft.source='';
   if($$('fSrc')){$$('fSrc').value='';window.__syncSelectLabel?.($$('fSrc'));}
   renderSelected();
   if(applyNow)runCurrentScopeSearch();
  },
  reset:(applyNow=true)=>{
   draft=makeEmptySelections();
   if(applyNow)applied=makeEmptySelections();
   $$('fCat').value='';$$('fAuthor').value='';$$('fSrc').value='';
   S.filterBook=null;if($$('fBook'))$$('fBook').style.display='none';
   for(const k of FACET_KEYS)syncOptionButtonsInPlace(k);
   syncFormInputsFromDraft();
   renderSelected();
   if(applyNow)runCurrentScopeSearch();
  },
  getSnapshot:()=>({
   titleRaw:String(applied.titleRaw||''),
   source:String(applied.source||''),
   ...Object.fromEntries(FACET_KEYS.map(k=>[k,[...applied[k]]]))
  }),
  applySnapshot:(snap,applyNow=false)=>{
   if(!snap||typeof snap!=='object')return;
   const next=makeEmptySelections();
   next.titleRaw=String(snap.titleRaw||'');
   next.source=String(snap.source||'');
   for(const k of FACET_KEYS){
    if(Array.isArray(snap[k])) next[k]=new Set(snap[k].filter(Boolean).map(String));
   }
   draft=cloneSelections(next);
   if(applyNow)applied=cloneSelections(next);
   for(const k of FACET_KEYS)syncOptionButtonsInPlace(k);
   syncFormInputsFromDraft();
   renderSelected();
   if(applyNow)runCurrentScopeSearch();
  }
 };
 window.renderSearchMetaFacets=()=>renderOptions(false);
 renderOptions(false);
})();
