(()=>{const $$=i=>document.getElementById(i), get=k=>{try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}}, put=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const mk=(t,p)=>Object.assign(document.createElement(t),p);
const cont=$$('cont')||mk('button',{id:'cont',className:'card'});if(!cont.parentElement)$$('v-library').prepend(cont);
const show=()=>{const l=get('ab-last');cont.hidden=!l||!S.books.get(l.key);if(!cont.hidden){cont.textContent='تابع القراءة: '+bookTitle(S.books.get(l.key));cont.onclick=()=>openBook(l.key,l.page)}};
window.refreshLibraryContinueCard=show;
const F=['fCat','fAuthor','fSrc'];
const restoreScope=()=>{
  const v2=get('ab-scope-v2');
  if(v2&&window.ABLSearchFilters?.applySnapshot){window.ABLSearchFilters.applySnapshot(v2,true);return;}
  const s=get('ab-scope');
  if(s){F.forEach((i,n)=>{if($$(i)&&s[n]!=null)$$(i).value=s[n]});window.__syncSelectLabels?.();}
};
document.querySelector('[data-tab=library]').addEventListener('click',show);
let tries=0;const waitReady=()=>{if(S?.db){show();restoreScope();return;}if(!window.__libraryDbUnavailable&&tries++<40)setTimeout(waitReady,150);};waitReady();
const sv=mk('button',{className:'ghost',textContent:'حفظ النطاق',type:'button'});
sv.onclick=()=>{
  if(window.ABLSearchFilters?.getSnapshot) put('ab-scope-v2',window.ABLSearchFilters.getSnapshot());
  put('ab-scope',F.map(i=>$$(i)?.value||''));
  toast('تم حفظ نطاق التصفية');
};
document.querySelector('#v-library .filters')?.append(sv);
const rf=window.renderFacets;if(typeof rf==='function'){window.renderFacets=()=>{rf();const box=$$('facets');if(!box)return;const items=[...box.querySelectorAll('.f[data-fb]')];if(items.length<2||$$('libFacetSort'))return;const sel=mk('select',{id:'libFacetSort','aria-label':'ترتيب الكتب الأكثر وروداً',innerHTML:'<option>ترتيب الكتب حسب عدد النتائج</option><option>ترتيب الكتب حسب العنوان</option>'});sel.onchange=()=>{items.slice().sort((a,b)=>{const na=parseInt((a.lastElementChild?.textContent||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g,''),10)||0;const nb=parseInt((b.lastElementChild?.textContent||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g,''),10)||0;return sel.selectedIndex?(a.firstElementChild?.textContent||'').localeCompare(b.firstElementChild?.textContent||'','ar'):nb-na}).forEach(x=>box.append(x))};const hdr=box.querySelector('.mute');if(hdr)hdr.after(sel);else box.prepend(sel)}};
})();
