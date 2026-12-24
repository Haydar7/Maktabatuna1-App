const IMG={logo:"./maktabatuna/assets/images/logo.png",search:"./maktabatuna/assets/images/search.png"};(()=>{const $$=i=>document.getElementById(i), mk=(t,p)=>Object.assign(document.createElement(t),p), B=(t,f)=>mk('button',{textContent:t,onclick:f,type:'button'});
if(document.querySelector('.brand'))document.querySelector('.brand').textContent='مكتبتنا';
const bar=$$('rBm').parentElement;const more=mk('div',{id:'more'});
['rCite','rCopyPage','rDownload','rPrint','rInfo','rReadMode'].forEach(i=>more.append($$(i)));
const back=B('رجوع',()=>showTab('library')), dots=B('المزيد',e=>{e.stopPropagation();more.classList.toggle('on')});
$$('togSide').textContent='الفهرس';
const tools=mk('div',{id:'tools'});bar.before(tools);tools.append(back,$$('togSide'),$$('rBm'),$$('rFav'),dots,more);
[[back,'→'],[$$('togSide'),'☰'],[dots,'⋯']].forEach(([b,i])=>b.dataset.i=i);$$('rBm').dataset.i='⚑';$$('rFav').dataset.i='♡';
document.head.append(mk('style',{textContent:'#tools>button::before{content:attr(data-i)}'}));
$$('pPrev').parentElement.classList.add('pager');
addEventListener('click',e=>{
 const insideTools=!!e.target.closest('#tools'),onDots=!!e.target.closest('#v-reader .pager [aria-expanded]');
 if(!insideTools&&!onDots&&document.getElementById('tools')?.classList.contains('on')){
  document.getElementById('tools')?.classList.remove('on');more.classList.remove('on');more.style.removeProperty('display');
  document.querySelectorAll('#v-reader .pager [aria-expanded="true"]').forEach(b=>b.setAttribute('aria-expanded','false'));
  window.syncOverlayState?.();
 }
 if((!e.target.closest?.('#togSide,#rTocTop,#rside,#bookTocModal,#selbar,#fnSheet,#tools,#rs')||e.target.closest?.('#tocBox a,#tocBox button,#tocBox [data-page]'))&&document.body.classList.contains('toc')){
  document.body.classList.remove('toc');
  window.syncOverlayState?.();
 }
});
const r=$$('v-reader'),sync=()=>{if(typeof window.syncReadingBookClass==='function')window.syncReadingBookClass();else document.body.classList.toggle('reading',r.classList.contains('on'))};new MutationObserver(sync).observe(r,{attributes:true,attributeFilter:['class']});sync();})();
