
'use strict';
/* =====================================================================
   الجزء المشترك: يعمل في الصفحة وفي خيوط الفهرسة (Web Workers)
   ===================================================================== */
function makeCommon(){
  const WORD_SRC='[\\p{L}\\p{N}\\p{M}\\u0640]+';
  const DIAC=/[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g;
  const LET={'أ':'ا','إ':'ا','آ':'ا','ٱ':'ا','ى':'ي','ئ':'ي','ؤ':'و','ة':'ه','ی':'ي','ې':'ي','ک':'ك','ھ':'ه','ہ':'ه','ۀ':'ه'};
  const LETRE=/[أإآٱىئؤةیېکھہۀ]/g, DIG=/[٠-٩۰-۹]/g;
  const cache=new Map();
  function norm(w){
    let r=cache.get(w); if(r!==undefined) return r;
    r=w.replace(DIAC,'').replace(LETRE,c=>LET[c]).replace(DIG,d=>{const c=d.charCodeAt(0);return String(c>=0x6F0?c-0x6F0:c-0x660)}).toLowerCase();
    if(cache.size>400000) cache.clear(); cache.set(w,r); return r;
  }
  function normLong(s){return s.replace(DIAC,'').replace(LETRE,c=>LET[c]).replace(DIG,d=>{const c=d.charCodeAt(0);return String(c>=0x6F0?c-0x6F0:c-0x660)}).toLowerCase()}
  const ART=/^[وفبك]ال/;
  function stem(t){const n=t.length; if(n>=6&&ART.test(t)) return t.slice(3); if(n>=5&&t.charCodeAt(0)===0x627&&t.charCodeAt(1)===0x644) return t.slice(2); return t}
  const tok=(w,smart)=>smart?stem(norm(w)):norm(w);
  const newWord=()=>new RegExp(WORD_SRC,'gu');
  // ---------- varint ----------
  function encode(pl){
    let n=0; for(let i=0;i<pl.length;i++){const v=pl[i]; n+=v<128?1:v<16384?2:v<2097152?3:v<268435456?4:5}
    const out=new Uint8Array(n); let p=0;
    for(let i=0;i<pl.length;i++){let v=pl[i]; while(v>=128){out[p++]=(v&127)|128; v>>>=7} out[p++]=v}
    return out;
  }
  function decode(b){
    let cnt=0; for(let i=0;i<b.length;i++) if(b[i]<128) cnt++;
    const n=cnt>>1, docs=new Int32Array(n), tfs=new Uint16Array(n);
    let p=0,d=0;
    for(let k=0;k<n;k++){
      let v=0,s=0,c; do{c=b[p++]; v+=(c&127)*(2**s); s+=7}while(c&128); d+=v; docs[k]=d;
      v=0;s=0; do{c=b[p++]; v+=(c&127)*(2**s); s+=7}while(c&128); tfs[k]=v;
    }
    return {docs,tfs};
  }
  function shardOf(t){let h=2166136261; for(let i=0;i<t.length;i++){h^=t.charCodeAt(i); h=Math.imul(h,16777619)} return (h>>>0)&255}
  // ---------- zip ----------
  const td=new TextDecoder('utf-8');
  async function readZip(blob){
    const size=Math.max(0,Number(blob&&blob.size)||0);
    if(size<22) throw new Error(size===0?'تعذر قراءة حجم الملف (0 بايت) — قد لا يدعم مزوّد الملفات القراءة المباشرة':'ليس ملف ZIP صالحًا (أقصر من الترويسة القياسية)');
    const tailLen=Math.min(size,65557);
    const tailBuf=await blob.slice(size-tailLen,size).arrayBuffer();
    if(!tailBuf||tailBuf.byteLength<22) throw new Error('تعذر قراءة نهاية ملف ZIP من مصدره');
    const tail=new DataView(tailBuf);
    let e=-1;
    for(let i=tail.byteLength-22;i>=0;i--){
      if(tail.getUint32(i,true)===0x06054b50){
        const cmtLen=tail.getUint16(i+20,true);
        if(i+22+cmtLen<=tail.byteLength){e=i;break}
      }
    }
    if(e<0){
      for(let i=tail.byteLength-22;i>=0;i--){
        if(tail.getUint32(i,true)===0x06054b50){e=i;break}
      }
    }
    if(e<0){
      const bytes=new Uint8Array(tailBuf);
      const toHex=(arr,off,n)=>{let s='';for(let k=off;k<Math.min(arr.length,off+n);k++)s+=arr[k].toString(16).padStart(2,'0');return s;};
      const headHex=toHex(bytes,0,4), tailHex=toHex(bytes,Math.max(0,bytes.length-4),4);
      throw new Error(`ليس ملف ZIP صالحًا (لم يُعثر على فهرس EOCD) [size=${size}, off=${size-tailLen}, read=${bytes.length}, head=${headHex}, tail=${tailHex}]`);
    }
    const readU64=(dv,o)=>{const v=dv.getUint32(o+4,true)*4294967296+dv.getUint32(o,true); if(!Number.isSafeInteger(v)) throw new Error('قيمة ZIP64 تتجاوز الحد الآمن'); return v};
    let count=tail.getUint16(e+10,true), cdSize=tail.getUint32(e+12,true), cdOff=tail.getUint32(e+16,true);
    if(count===0xFFFF||cdSize===0xFFFFFFFF||cdOff===0xFFFFFFFF){
      const loc=e-20;
      if(loc<0||tail.getUint32(loc,true)!==0x07064b50) throw new Error('سجل محدد ZIP64 مفقود أو تالف');
      const e64Abs=readU64(tail,loc+8);
      if(e64Abs<0||e64Abs+56>size) throw new Error('موضع سجل ZIP64 خارج حدود الملف');
      const e64Buf=await blob.slice(e64Abs,e64Abs+56).arrayBuffer();
      if(!e64Buf||e64Buf.byteLength<56) throw new Error('تعذر قراءة سجل ZIP64');
      const e64=new DataView(e64Buf);
      if(e64.getUint32(0,true)!==0x06064b50) throw new Error('توقيع سجل ZIP64 غير صالح');
      count=readU64(e64,32); cdSize=readU64(e64,40); cdOff=readU64(e64,48);
    }
    if(cdOff<0||cdOff+cdSize>size) throw new Error('نطاق الدليل المركزي خارج حدود ملف ZIP');
    const cdBuf=cdSize>0?await blob.slice(cdOff,cdOff+cdSize).arrayBuffer():new ArrayBuffer(0);
    if(cdSize>0&&(!cdBuf||cdBuf.byteLength<cdSize)) throw new Error('تعذر قراءة الدليل المركزي لملف ZIP');
    const cd=new DataView(cdBuf), map=new Map(); let p=0;
    for(let i=0;i<count&&p+46<=cd.byteLength;i++){
      if(cd.getUint32(p,true)!==0x02014b50) break;
      const m=cd.getUint16(p+10,true);
      let cs=cd.getUint32(p+20,true), us=cd.getUint32(p+24,true);
      const n=cd.getUint16(p+28,true), x=cd.getUint16(p+30,true), c=cd.getUint16(p+32,true);
      let off=cd.getUint32(p+42,true);
      if(p+46+n+x+c>cd.byteLength) break;
      const name=td.decode(new Uint8Array(cd.buffer,cd.byteOffset+p+46,n));
      if(us===0xFFFFFFFF||cs===0xFFFFFFFF||off===0xFFFFFFFF){
        let ep=p+46+n, eEnd=ep+x;
        while(ep+4<=eEnd){
          const id=cd.getUint16(ep,true), sz=cd.getUint16(ep+2,true); ep+=4;
          if(id===0x0001&&ep+sz<=eEnd){
            let zp=ep;
            if(us===0xFFFFFFFF&&zp+8<=ep+sz){us=readU64(cd,zp);zp+=8}
            if(cs===0xFFFFFFFF&&zp+8<=ep+sz){cs=readU64(cd,zp);zp+=8}
            if(off===0xFFFFFFFF&&zp+8<=ep+sz){off=readU64(cd,zp);zp+=8}
          }
          ep+=sz;
        }
      }
      map.set(name,{m,cs,us,off}); p+=46+n+x+c;
    }
    return map;
  }
  async function entryBlob(blob,ent){
    const h=new DataView(await blob.slice(ent.off,ent.off+30).arrayBuffer());
    const start=ent.off+30+h.getUint16(26,true)+h.getUint16(28,true);
    return blob.slice(start,start+ent.cs);
  }
  async function entryDataBlob(blob,ent){
    const raw=await entryBlob(blob,ent); if(ent.m===0) return raw;
    if(ent.m===8) return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    throw new Error('طريقة ضغط ZIP غير مدعومة: '+ent.m);
  }
  async function readText(blob,ent){
    const b=await entryBlob(blob,ent);
    if(ent.m===0) return b.text();
    if(ent.m===8) return new Response(b.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    throw new Error('طريقة ضغط ZIP غير مدعومة: '+ent.m);
  }
  // ---------- IndexedDB ----------
  function openDB(){return new Promise((res,rej)=>{
    const r=indexedDB.open('abl-local-library',2);
    r.onupgradeneeded=()=>{const d=r.result;
      if(!d.objectStoreNames.contains('parts')) d.createObjectStore('parts',{keyPath:'name'});
      if(!d.objectStoreNames.contains('units')) d.createObjectStore('units',{keyPath:'id'}).createIndex('part','part');
      if(!d.objectStoreNames.contains('post')) d.createObjectStore('post');
      if(!d.objectStoreNames.contains('books')) d.createObjectStore('books',{keyPath:'key'}).createIndex('part','part');
      if(!d.objectStoreNames.contains('toc')) d.createObjectStore('toc'); if(!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      if(!d.objectStoreNames.contains('bookmarks')) d.createObjectStore('bookmarks',{keyPath:'id'}).createIndex('bookKey','bookKey');
      if(!d.objectStoreNames.contains('highlights')) d.createObjectStore('highlights',{keyPath:'id'}).createIndex('bookKey','bookKey');
      if(!d.objectStoreNames.contains('externalPages')) {const x=d.createObjectStore('externalPages',{keyPath:'id'});x.createIndex('bookKey','bookKey');x.createIndex('part','part')}
    };
    r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error);
  })}
  const reqP=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
  const txDone=t=>new Promise((res,rej)=>{t.oncomplete=()=>res();t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('abort'))});
  return {newWord,norm,normLong,stem,tok,encode,decode,shardOf,readZip,entryBlob,entryDataBlob,readText,openDB,reqP,txDone};
}

/* =====================================================================
   خيط الفهرسة: يقرأ جزء ZIP ويبني فهرسًا مقلوبًا مجزّأً (256 شظية)
   ===================================================================== */
function workerMain(C){
  let db; const safPending=new Map(); let safSeq=0;
  function makeSafBlob(meta,start,end){
    const size=Math.max(0,end-start), uri=meta.uri, type=meta.mimeType||'application/octet-stream';
    const read=(off,len)=>new Promise((res,rej)=>{
      const id=++safSeq; safPending.set(id,{res,rej});
      self.postMessage({type:'saf_read',reqId:id,uri,offset:off,length:len});
    });
    return {
      size, type,
      slice(s,e,ct){
        let a=s===undefined?0:Number(s), b=e===undefined?size:Number(e);
        if(!Number.isFinite(a)) a=0; if(!Number.isFinite(b)) b=size;
        if(a<0) a=Math.max(size+a,0); if(b<0) b=Math.max(size+b,0);
        a=Math.min(Math.max(0,Math.floor(a)),size); b=Math.min(Math.max(a,Math.floor(b)),size);
        return makeSafBlob({uri,mimeType:ct||type},start+a,start+b);
      },
      arrayBuffer(){ return read(start,size); },
      async text(){ return new TextDecoder('utf-8').decode(await read(start,size)); },
      stream(){
        let cur=0;
        return new ReadableStream({
          async pull(ctrl){
            if(cur>=size){ctrl.close();return}
            const take=Math.min(256*1024,size-cur);
            try{
              const buf=await read(start+cur,take);
              const u8=new Uint8Array(buf);
              if(!u8.byteLength){ctrl.close();return}
              cur+=u8.byteLength; ctrl.enqueue(u8);
            }catch(err){ctrl.error(err)}
          }
        });
      }
    };
  }
  self.onmessage=async e=>{
    const m=e.data;
    if(m.type==='saf_read_res'){
      const p=safPending.get(m.reqId); if(!p) return; safPending.delete(m.reqId);
      if(m.err) p.rej(new Error(m.err)); else p.res(m.buf||new ArrayBuffer(0));
      return;
    }
    if(m.type!=='index') return;
    const payload=m.file&&m.file.__safProxy?{...m,file:makeSafBlob(m.file,0,m.file.size)}:m;
    try{ db=db||await C.openDB(); const r=await indexPart(payload); self.postMessage({type:'done',name:m.name,stageName:m.stageName,...r}); }
    catch(err){ self.postMessage({type:'error',name:m.name,stageName:m.stageName,error:String(err&&err.message||err)}); }
  };
  async function indexPart({file,name,size,mtime,stageName=name}){
    const zip=await C.readZip(file), be=zip.get('index/books.jsonl');
    let standalone=false, metas=[];
    if(be) metas=(await C.readText(file,be)).split('\n').filter(Boolean).map(l=>JSON.parse(l));
    else {
      const ie=zip.get('index.json'); if(!ie) throw new Error('هذا ملف ZIP عادي لا يحتوي على فهرس جزء (index/books.jsonl أو index.json)؛ لفهرسة كتبك العادية استخدم قسم «المصادر الشخصية والأرشيفات» ← «ربط ملفات أو أرشيفات».');
      let manifest; try{manifest=JSON.parse(await C.readText(file,ie))}catch(_){throw new Error('تعذر قراءة index.json في أرشيف أداة التحميل')}
      if(!Array.isArray(manifest.books)) throw new Error('صيغة index.json غير معروفة'); standalone=true;
      metas=manifest.books.map(b=>{const source=String(b.source||'').toUpperCase();if(!['ABX','OCR'].includes(source))throw new Error('مصدر كتاب غير مدعوم: '+source);return {id:String(b.id),source,title:b.title||'بلا عنوان',volume_number:b.volume_number||0,volume_label:b.volume_label||'',pages:b.pages_count||0,pages_count:b.pages_count||0,language:typeof b.language==='string'&&b.language.trim()?b.language.trim():'',categories:[],authors:[],publisher:'',part:stageName,external:true,epub:b.path,pagesEntry:(b.pages_index||'').split('#').pop()||'EPUB/pages.jsonl'}});
    }
    const tocMap=new Map(), te=zip.get('index/toc.jsonl');
    if(te) for(const l of (await C.readText(file,te)).split('\n')){
      if(!l) continue; let r; try{r=JSON.parse(l)}catch(_){continue}
      const k=r.source+'-'+r.book_id; let a=tocMap.get(k); if(!a) tocMap.set(k,a=[]);
      a.push([r.level,r.title,r.page,r.page_label,r.anchor||'']);
    }
    const W=C.newWord(); let unitNo=0, U=newUnit(), pages=0, books=0, skipped=0; const units=[];
    function newUnit(){return {id:stageName+'#'+(unitNo++),books:[],post:new Map(),docBook:[],docPage:[],docLen:[],pairs:0,tot:0}}
    async function flush(){
      if(!U.books.length){return}
      const shards=Array.from({length:256},()=>null);
      for(const [t,p] of U.post){const s=C.shardOf(t); (shards[s]||(shards[s]={}))[t]=C.encode(p.pl)}
      const tx=db.transaction(['post','units','books','toc'],'readwrite');
      for(let s=0;s<256;s++) if(shards[s]) tx.objectStore('post').put(shards[s],U.id+'|'+s);
      tx.objectStore('units').put({id:U.id,part:stageName,books:U.books.map(b=>b.canonicalKey),nDocs:U.docPage.length,totalLen:U.tot,
        docBook:Int32Array.from(U.docBook),docPage:Int32Array.from(U.docPage),docLen:Uint16Array.from(U.docLen)});
      for(const b of U.books){const {toc,...m}=b; m.part=stageName; m.unit=U.id; tx.objectStore('books').put(m); tx.objectStore('toc').put(toc,b.key)}
      await C.txDone(tx); units.push(U.id); U=newUnit();
    }
    for(let i=0;i<metas.length;i++){
      const m=metas[i], key=m.source+'-'+m.id, storageKey=stageName+'|'+key, ent=standalone?null:zip.get('index/pages/'+key+'.jsonl');
      if(!standalone&&!ent){skipped++; continue}
      let pageLines;
      if(standalone){
        const ee=zip.get(m.epub); if(!ee){skipped++;continue}
        const epubBlob=await C.entryDataBlob(file,ee), epubMap=await C.readZip(epubBlob), pe=epubMap.get(m.pagesEntry);
        if(!pe){skipped++;continue}
        const raw=await C.readText(epubBlob,pe); pageLines=raw.split('\n').filter(Boolean).map((line,i)=>{try{const r=JSON.parse(line);const fn=r.footnotes||r.footnote||r.notes||r.hamesh||r.hashia||r.margin;const obj={page:Number(r.page_number)||i+1,label:String(r.printed_page_label||r.page_number||i+1),text:String(r.text||'')};if(fn&&(typeof fn==='string'?fn.trim():Array.isArray(fn)&&fn.length))obj.footnotes=fn;return JSON.stringify(obj)}catch(_){return ''}}).filter(Boolean);
      } else pageLines=(await C.readText(file,ent)).split('\n');
      const bi=U.books.length, cleanMeta={...m}; delete cleanMeta.epub; delete cleanMeta.pagesEntry;
      U.books.push({...cleanMeta,key:storageKey,canonicalKey:key,storageKey,staging:true,toc:tocMap.get(key)||[]}); books++;
      const savedPages=[];
      for(const line of pageLines){
        if(!line) continue; let r; try{r=JSON.parse(line)}catch(_){continue}
        const text=r.text||'';
        if(standalone){const pgRec={id:storageKey+'|'+(Number(r.page)||0),bookKey:storageKey,part:stageName,page:Number(r.page)||0,label:String(r.label||r.page||''),text};const fn=r.footnotes||r.footnote||r.notes||r.hamesh||r.hashia||r.margin;if(fn&&(typeof fn==='string'?fn.trim():Array.isArray(fn)&&fn.length))pgRec.footnotes=fn;savedPages.push(pgRec);}
        const counts=new Map(); let len=0, mm; W.lastIndex=0;
        while((mm=W.exec(text))){const t=C.tok(mm[0],true); if(t.length<2) continue; len++; counts.set(t,(counts.get(t)||0)+1)}
        const d=U.docPage.length; U.docBook.push(bi); U.docPage.push(r.page|0); U.docLen.push(Math.min(len,65535)); U.tot+=len; pages++;
        for(const [t,tf] of counts){let p=U.post.get(t); if(!p){p={last:0,pl:[]};U.post.set(t,p)} p.pl.push(d-p.last,Math.min(tf,255)); p.last=d; U.pairs++}
      }
      if(standalone&&savedPages.length){const tx=db.transaction('externalPages','readwrite');for(const pg of savedPages)tx.objectStore('externalPages').put(pg);await C.txDone(tx)}
      if(U.pairs>7e6) await flush();
      if(i%3===0||i===metas.length-1) self.postMessage({type:'progress',name,done:i+1,total:metas.length,pages});
    }
    if(!books) throw new Error('لم يُستخرج أي كتاب صالح من هذا الجزء؛ حُفظ الفهرس السابق دون تغيير');
    await flush();
    const rec={name:stageName,sourceName:name,size,mtime,books,pages,skipped,units,indexedAt:Date.now()};
    const tx=db.transaction('parts','readwrite'); tx.objectStore('parts').put(rec); await C.txDone(tx);
    return {books,pages,skipped};
  }
}

/* =====================================================================
   الصفحة الرئيسة
   ===================================================================== */
const C=makeCommon();
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmt=n=>Number(n).toLocaleString('en-US');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let toastT; function toast(t){const e=$('#toast'); e.textContent=t; e.classList.add('on'); clearTimeout(toastT); toastT=setTimeout(()=>e.classList.remove('on'),2600)}
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
// يمنع تبديل الفهرس النشط أثناء قراءة البحث أو نص الصفحات.
let indexReaders=0,indexWritersPending=0,indexWriteQueue=Promise.resolve();
const indexReadWaiters=[],indexWriteWaiters=[];
function withIndexRead(fn){return (async()=>{
  while(indexWritersPending) await new Promise(resolve=>indexReadWaiters.push(resolve));
  indexReaders++;
  try{return await fn()}
  finally{indexReaders--;if(!indexReaders)indexWriteWaiters.splice(0).forEach(resolve=>resolve())}
})();}
function withIndexWrite(fn){
  indexWritersPending++;
  const run=indexWriteQueue.then(async()=>{
    if(indexReaders) await new Promise(resolve=>indexWriteWaiters.push(resolve));
    try{return await fn()}
    finally{indexWritersPending--;if(!indexWritersPending)indexReadWaiters.splice(0).forEach(resolve=>resolve())}
  });
  indexWriteQueue=run.catch(()=>{});
  return run;
}
let savedSelection=null;

const S={db:null,books:new Map(),booksArr:[],units:[],unitsLoaded:false,sortOrders:{},files:new Map(),zips:new Map(),parts:[],
  settings:{fontSize:24,font:'AmiriLocal',width:'820px',theme:'auto',lineH:2.2},favs:new Set(),history:{},searchHist:[],
  bookmarks:[],bookGroups:[],cats:[],authors:[],pubs:[],readMode:'page',contStart:0,cur:null,query:null,lib:{cat:'',author:'',pub:'',group:'',sort:'title',shown:60,list:[]},savedTab:'bookmarks',workers:[],indexing:false,cacheBooks:[]};

/* ---------- قاعدة البيانات ---------- */
const store=(n,m='readonly')=>S.db.transaction(n,m).objectStore(n);
const getAll=n=>C.reqP(store(n).getAll());
const putRec=async(n,v,k)=>{const t=S.db.transaction(n,'readwrite'); k===undefined?t.objectStore(n).put(v):t.objectStore(n).put(v,k); await C.txDone(t)};
const delRec=async(n,k)=>{const t=S.db.transaction(n,'readwrite'); t.objectStore(n).delete(k); await C.txDone(t)};
const kvGet=async(k,d)=>{const v=await C.reqP(store('kv').get(k)); return v===undefined?d:v};
const kvSet=(k,v)=>putRec('kv',v,k);

async function deletePartData(name){
  const units=await C.reqP(store('units').index('part').getAll(name));
  const bkeys=await C.reqP(store('books').index('part').getAllKeys(name));
  const pkeys=await C.reqP(store('externalPages').index('part').getAllKeys(name));
  const t=S.db.transaction(['units','post','books','toc','parts','externalPages'],'readwrite');
  for(const u of units) t.objectStore('post').delete(IDBKeyRange.bound(u.id+'|',u.id+'|\uffff'));
  for(const u of units) t.objectStore('units').delete(u.id);
  for(const k of bkeys){t.objectStore('books').delete(k); t.objectStore('toc').delete(k)}
  for(const k of pkeys)t.objectStore('externalPages').delete(k);
  t.objectStore('parts').delete(name); await C.txDone(t);
}
async function commitIndexStageCore(stageName,name){
  const stagePart=await C.reqP(store('parts').get(stageName));
  if(!stagePart) throw new Error('لم تُنتج الفهرسة المرحلية سجل الجزء');
  const [stageBooks,stageUnits,oldUnits,oldBooks]=await Promise.all([
    C.reqP(store('books').index('part').getAll(stageName)),
    C.reqP(store('units').index('part').getAll(stageName)),
    C.reqP(store('units').index('part').getAll(name)),
    C.reqP(store('books').index('part').getAll(name))
  ]);
  const stagedTocs=await Promise.all(stageBooks.map(b=>C.reqP(store('toc').get(b.key))));
  const canonicalByStage=new Map(stageBooks.map(b=>[b.storageKey||b.key,b.canonicalKey||b.key]));
  const tx=S.db.transaction(['units','post','books','toc','parts','externalPages'],'readwrite');
  const done=C.txDone(tx), us=tx.objectStore('units'), ps=tx.objectStore('post'), bs=tx.objectStore('books'), ts=tx.objectStore('toc'), parts=tx.objectStore('parts'), ext=tx.objectStore('externalPages');
  for(const u of oldUnits){ps.delete(IDBKeyRange.bound(u.id+'|',u.id+'|\uffff'));us.delete(u.id)}
  for(const b of oldBooks){bs.delete(b.key);ts.delete(b.storageKey||b.key)}
  const promoteStagedPages=()=>{
    const stagedPages=ext.index('part').openCursor(IDBKeyRange.only(stageName));
    stagedPages.onsuccess=e=>{const cur=e.target.result;if(!cur)return;const row=cur.value,canonical=canonicalByStage.get(row.bookKey);if(canonical)ext.put({...row,id:canonical+'|'+row.page,bookKey:canonical,part:name});cur.delete();cur.continue()};
  };
  const oldPages=ext.index('part').openCursor(IDBKeyRange.only(name));
  oldPages.onsuccess=e=>{const cur=e.target.result;if(cur){cur.delete();cur.continue()}else promoteStagedPages()};
  for(const u of stageUnits)us.put({...u,part:name});
  stageBooks.forEach((b,i)=>{
    const canonical=b.canonicalKey||b.key, stageKey=b.key, rec={...b,key:canonical,part:name,storageKey:canonical,staging:false};
    delete rec.canonicalKey; delete rec.toc;
    bs.put(rec);
    ts.put(stagedTocs[i]||[],canonical);
    if(stageKey!==canonical){bs.delete(stageKey);ts.delete(stageKey)}
  });
  parts.put({...stagePart,name,sourceName:name}); parts.delete(stageName);
  await done;
  return true;
}
async function commitIndexStage(stageName,name){
  return withIndexWrite(async()=>{
    const result=await commitIndexStageCore(stageName,name);
    S.cacheBooks=[];
    await loadLibrary();
    return result;
  });
}

/* ---------- تحميل الفهرس إلى الذاكرة ---------- */
const bookTitle=m=>m.title||m.base_title||m.key;
const bookAuthors=m=>(m.authors||[]).filter(a=>a.role_slug==='author').map(a=>a.name);
const authorLine=m=>{const a=bookAuthors(m); return (a.length?a:(m.authors||[]).map(x=>x.name)).slice(0,2).join('، ')};
const HIDDEN_HOME_CATS_LIST=[
  'مصادر الحديث السنية ـ القسم العام',
  'مصادر الحديث السنية ـ قسم الفقه',
  'فقه المذهب المالكي',
  'مصادر العقائد عند السنيين',
  'الأنساب والتراجم',
  'فقه المذهب الشافعي',
  'مصادر رجال الحديث عند السنة',
  'علوم اللغة العربية',
  'فقه المذهب الحنبلي',
  'مصادر التفسير عند السنة',
  'مصادر التاريخ والجغرافيا',
  'القرآن الكريم وعلومه',
  'الأخلاق والعرفان',
  'دواوين الشعر',
  'فقه المذهب الحنفي',
  'الفرق والمذاهب',
  'أصول الفقه عند المذاهب السنية',
  'مصادر فقهية مستقلة',
  'مجلات ومنوعات',
  'دليل المؤلفات وفهارس المكتبات',
  'قضايا إسلامية ومعاصرة',
  'الطب',
  'مصادر سيرة النبي والأئمة (ع)'
];
const normCategoryKey=s=>String(s??'').replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g,'').trim().replace(/[\u0640\-\u2013\u2014]+/g,'ـ').replace(/\s+/g,' ');
const HIDDEN_HOME_CATS_RAW=new Set(HIDDEN_HOME_CATS_LIST);
const HIDDEN_HOME_CATS_NORM=new Set(HIDDEN_HOME_CATS_LIST.map(normCategoryKey));
const isHiddenHomeCategory=name=>{const raw=String(name??'').trim();return HIDDEN_HOME_CATS_RAW.has(raw)||HIDDEN_HOME_CATS_NORM.has(normCategoryKey(raw));};
const FACET_LANG_LABELS={ar:'العربية',fa:'الفارسية',en:'الإنجليزية',ur:'الأردية',tr:'التركية'};
function buildFacetsMeta(arr,groupsArr){
  const cats=new Map(),au=new Map(),pubs=new Map(),eras=new Map(),langs=new Map(),types=new Map();
  for(let i=0;i<arr.length;i++){
    const m=arr[i];if(!m)continue;
    const mCats=m.categories||[];
    for(let j=0;j<mCats.length;j++){const c=String(mCats[j]??'').trim();if(c)cats.set(c,(cats.get(c)||0)+1);}
    const mAus=m.authors||[];
    const seenAuthor=new Set(),seenEra=new Set();
    for(let j=0;j<mAus.length;j++){
      const a=mAus[j];if(!a||a.role_slug!=='author')continue;
      const nm=String(a.name??'').trim();
      if(nm&&!seenAuthor.has(nm)){seenAuthor.add(nm);const o=au.get(nm)||{name:nm,era:a.era||'',n:0};o.n++;au.set(nm,o);}
      const er=String(a.era??'').trim();
      if(er&&!seenEra.has(er)){seenEra.add(er);eras.set(er,(eras.get(er)||0)+1);}
    }
    const pub=String(m.publisher??'').trim();
    if(pub)pubs.set(pub,(pubs.get(pub)||0)+1);
    const lang=String(m.language??'').trim();
    if(lang)langs.set(lang,(langs.get(lang)||0)+1);
    const bt=String(m.book_type??'').trim();
    if(bt)types.set(bt,(types.get(bt)||0)+1);
  }
  const byCount=([va,ca],[vb,cb])=>cb-ca||va.localeCompare(vb,'ar',{numeric:true});
  const byAlpha=([va],[vb])=>va.localeCompare(vb,'ar',{numeric:true});
  const toItems=(entries,labelFn)=>entries.map(([v,count])=>{const label=labelFn?labelFn(v):v;return {value:v,label,norm:C.normLong(label+' '+v),count};});
  const sortedCats=[...cats].sort(byCount);
  const sortedAuthors=[...au.values()].sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name,'ar',{numeric:true}));
  const sortedPubs=[...pubs].sort(byCount);
  const sortedEras=[...eras].sort(byAlpha);
  const sortedLangs=[...langs].sort(byCount);
  const sortedTypes=[...types].sort(byCount);
  const groups=(Array.isArray(groupsArr)?groupsArr:[]).map(g=>{
    const label=String(g.name||'تصنيف بلا اسم');
    return {value:String(g.id),label,norm:C.normLong(label),count:(g.books||[]).length};
  });
  return {
    cats:sortedCats,
    authorsRaw:sortedAuthors,
    pubsRaw:sortedPubs,
    topics:toItems(sortedCats),
    authors:sortedAuthors.map(a=>({value:a.name,label:a.name,norm:C.normLong(a.name),count:a.n})),
    death:toItems(sortedEras),
    languages:toItems(sortedLangs,v=>FACET_LANG_LABELS[v]||v),
    publishers:toItems(sortedPubs),
    bookTypes:toItems(sortedTypes),
    personal:groups
  };
}
async function loadLibrary(){
  const allBooks=await getAll('books'), arr=allBooks.filter(m=>!m.staging&&!String(m.part||'').startsWith('__ab_stage__')); S.books=new Map(); 
  for(const m of arr){ m._s=C.normLong([m.title,(m.authors||[]).map(a=>a.name).join(' '),m.publisher,(m.categories||[]).join(' ')].join(' ')); S.books.set(m.key,m) }
  S.booksArr=arr; S.parts=(await getAll('parts')).filter(p=>!String(p.name||'').startsWith('__ab_stage__')); S.unitsLoaded=false;
  if(typeof window.MaktabatunaPlatform?.mergeCatalogIntoMemory==='function'){
    window.MaktabatunaPlatform.mergeCatalogIntoMemory();
  }
  const mergedArr=S.booksArr;
  // تجنّب إنشاء 3 نسخ مرتبة كاملة في الذاكرة عند تجاوز 5,000 كتاب؛ تُبنى عند الطلب فقط
  S.sortOrders={};
  if(mergedArr.length<=5000){
    const coll=new Intl.Collator('ar',{sensitivity:'base',numeric:true});
    S.sortOrders={title:[...mergedArr].sort((a,b)=>coll.compare(bookTitle(a),bookTitle(b))),author:[...mergedArr].sort((a,b)=>coll.compare(authorLine(a),authorLine(b))||coll.compare(bookTitle(a),bookTitle(b))),pages:[...mergedArr].sort((a,b)=>(b.pages||b.pages_count||0)-(a.pages||a.pages_count||0))};
  }
  const facetsMeta=buildFacetsMeta(mergedArr,S.bookGroups);
  S.facetsMeta=facetsMeta;
  S.cats=facetsMeta.cats;
  S.authors=facetsMeta.authorsRaw;
  S.pubs=facetsMeta.pubsRaw;
  if(typeof window.renderSearchMetaFacets==='function') window.renderSearchMetaFacets();
  $('#fCat').innerHTML='<option value="">كل التصنيفات</option>'+S.cats.slice(0,2500).map(([c,n])=>`<option value="${esc(c)}">${esc(c)} (${fmt(n)})</option>`).join('');
  $('#authList').innerHTML=S.authors.slice(0,4000).map(a=>`<option value="${esc(a.name)}">`).join('');
  renderLibrary(true); renderParts(); renderStats(); updateBanner(); if($('#v-home').classList.contains('on')) renderHome();
  $('#searchEmpty').style.display=mergedArr.length?'none':'block';
}
async function ensureUnits(){ if(!S.unitsLoaded){const valid=new Set(S.parts.flatMap(p=>p.units||[])); S.units=(await getAll('units')).filter(u=>valid.has(u.id)); S.unitsLoaded=true; S.totalDocs=S.units.reduce((a,u)=>a+u.nDocs,0); S.totalLen=S.units.reduce((a,u)=>a+u.totalLen,0)} }

/* ---------- ربط الملفات ---------- */
async function addFiles(list){
  for(const f of list){
    if(!f) continue;
    const rawName=String(f.name||'');
    const isZip=/\.zip$/i.test(rawName)||/^application\/(x-)?zip(-compressed)?$/i.test(String(f.type||''));
    if(isZip){
      const key=/\.zip$/i.test(rawName)?rawName:(rawName||'archive')+'.zip';
      S.files.set(key,f); S.zips.delete(key);
    }
  }
  renderParts(); updateBanner();
}
async function scanDir(h){ const out=[]; for await(const [n,e] of h.entries()){ if(e.kind==='file'&&/\.zip$/i.test(n)) out.push(await e.getFile()) } await addFiles(out); return out.length }
async function pickDir(){
  const ab=window.MaktabatunaAndroidBridge;
  if(ab?.saf?.isAvailable()){
    try{
      const picked=await ab.saf.pickDirectory();
      if(!picked) return;
      await kvSet('dir',{__safTree:true,uri:picked.uri,name:picked.name});
      const entries=await ab.saf.listTree(picked.uri,{extensions:['zip']});
      await addFiles(entries.map(e=>e.file));
      toast('رُبط '+fmt(entries.length)+' جزء من الهاتف دون نسخ');
      return;
    }catch(e){ toast('تعذر الربط عبر Android SAF: '+(e?.message||e)); return }
  }
  if(!window.showDirectoryPicker){ toast('هذا المتصفح لا يدعم اختيار مجلد؛ استخدم «اختيار ملفات ZIP» (يُفضّل Chrome أو Edge)'); return }
  try{ const h=await showDirectoryPicker({mode:'read'}); await kvSet('dir',h); const n=await scanDir(h); toast('رُبط '+fmt(n)+' جزء') }catch(e){ if(e.name!=='AbortError') toast('تعذر الربط: '+e.message) }
}
async function reconnectDir(ask){
  const h=await kvGet('dir'); if(!h) return false;
  const ab=window.MaktabatunaAndroidBridge;
  if(h&&h.__safTree&&ab?.saf?.isAvailable()){
    try{
      const st=await ab.saf.checkPermission(h.uri);
      if(st.granted&&st.exists){
        const entries=await ab.saf.listTree(h.uri,{extensions:['zip']});
        await addFiles(entries.map(e=>e.file));
        return true;
      }
    }catch(e){}
    return false;
  }
  try{ let p=await h.queryPermission({mode:'read'}); if(p!=='granted'&&ask) p=await h.requestPermission({mode:'read'}); if(p==='granted'){await scanDir(h); return true} }catch(e){}
  return false;
}
function updateBanner(){
  const need=S.parts.filter(p=>!S.files.has(p.name)&&S.booksArr.some(b=>b.part===p.name&&!b.external)).length, b=$('#banner');
  if(S.parts.length&&need){ b.classList.add('on'); $('#bannerTxt').textContent=`الفهرس جاهز، لكن ${fmt(need)} جزءًا غير مربوط بالملفات (لازم لعرض النصوص).`;
    $('#bannerBtn').textContent='ربط المجلد'; $('#bannerBtn').onclick=async()=>{ if(!(await reconnectDir(true))) pickDir() } }
  else b.classList.remove('on');
}
async function getZip(part){
  let z=S.zips.get(part); if(z) return z;
  const f=S.files.get(part); if(!f) throw new Error('FILE_MISSING:'+part);
  z={file:f,map:await C.readZip(f)}; S.zips.set(part,z); return z;
}

/* ---------- الفهرسة ---------- */
function log(t){const e=$('#idxLog'); e.hidden=false; e.textContent+=t+'\n'; e.scrollTop=e.scrollHeight}
function renderParts(){
  const known=new Map(S.parts.map(p=>[p.name,p])), names=[...new Set([...known.keys(),...S.files.keys()])].sort();
  $('#connInfo').textContent=S.files.size?`مربوط: ${fmt(S.files.size)} ملف`:'لا ملفات مربوطة';
  $('#partsTbl').innerHTML='<tr><th>الجزء</th><th>الحجم</th><th>الحالة</th><th>كتب</th><th>صفحات</th><th></th></tr>'+(names.map(n=>{
    const p=known.get(n), f=S.files.get(n); let st;
    if(p&&f&&(f.size!==p.size)) st='<span style="color:var(--danger)">تغيّر الملف — أعد الفهرسة</span>'; else if(p) st='مفهرس'+(f?'':' <span class="mute">(الملف غير مربوط)</span>'); else st='غير مفهرس';
    return `<tr><td>${esc(n)}</td><td>${f?(f.size/1048576).toFixed(1)+' MB':'—'}</td><td>${st}</td><td>${p?fmt(p.books):'—'}</td><td>${p?fmt(p.pages):'—'}</td>
      <td class="row">${f?`<button data-re="${esc(n)}">${p?'إعادة فهرسة':'فهرسة'}</button>`:''}${p?`<button class="danger" data-del="${esc(n)}">حذف</button>`:''}</td></tr>`}).join('')||'<tr><td colspan="6" class="empty">لا أجزاء بعد.</td></tr>');
}
async function renderStats(){
  if(window.MaktabatunaPlatform?.renderStatsDashboard) return window.MaktabatunaPlatform.renderStatsDashboard();
  const pages=S.parts.reduce((a,p)=>a+p.pages,0); let est='';
  try{const e=await navigator.storage.estimate(); est=`<br>مساحة الفهرس في المتصفح: <b>${(e.usage/1048576).toFixed(0)} MB</b>`}catch(_){}
  $('#stats').innerHTML=`الأجزاء المفهرسة: <b>${fmt(S.parts.length)}</b> · الكتب: <b>${fmt(S.booksArr.length)}</b> · الصفحات: <b>${fmt(pages)}</b> · التصنيفات: <b>${fmt((S.cats||[]).length)}</b> · المؤلفون: <b>${fmt((S.authors||[]).length)}</b>${est}`;
}
function setIdxUI(on){S.indexing=on; $('#idxNew').disabled=on; $('#idxStop').disabled=!on}
async function runIndex(names){
  if(S.indexing||!names.length) return; setIdxUI(true); $('#idxLog').textContent=''; $('#idxBar').style.width='0';
  const src=`const C=(${makeCommon})();(${workerMain})(C);`, url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
  const nThreads=Math.max(1,+$('#idxThreads').value||1), queue=[...names], prog=new Map(), stop={v:false}; S.stop=stop;
  let doneParts=0,failedParts=0; const total=names.length;
  const upd=()=>{let s=0; for(const v of prog.values()) s+=v; $('#idxBar').style.width=Math.min(100,100*(doneParts+s)/total)+'%'; $('#idxInfo').textContent=`${fmt(doneParts)} من ${fmt(total)} جزء`+(failedParts?` · ${fmt(failedParts)} فشل`: '')};
  await Promise.all(Array.from({length:Math.min(nThreads,names.length)},async()=>{
    const w=new Worker(url); S.workers.push(w);
    w.onerror=()=>{if(w._res){const r=w._res;w._res=null;r(false)}};
    w.onmessageerror=()=>{if(w._res){const r=w._res;w._res=null;r(false)}};
    while(queue.length&&!stop.v){
      const name=queue.shift(), f=S.files.get(name); if(!f){log('✗ تعذر العثور على الملف: '+name);doneParts++;failedParts++;upd();continue}
      const stageName='__ab_stage__'+uid(); w._stageName=stageName;
      log('◂ بدء فهرسة مرحلية '+name+'؛ تبقى النسخة السابقة متاحة حتى الاعتماد.');
      let counted=false; const markDone=ok=>{if(counted)return;counted=true;doneParts++;if(!ok)failedParts++;upd()};
      const ok=await new Promise(res=>{
        let settled=false; const finish=v=>{if(settled)return;settled=true;w._res=null;res(v)}; w._res=finish;
        w.onmessage=async e=>{const m=e.data;
          if(m.type==='saf_read'){
            try{
              const ab=window.MaktabatunaAndroidBridge;
              if(!ab||!ab.readRangeChunked) throw new Error('جسر SAF غير متاح');
              const u8=await ab.readRangeChunked(m.uri,m.offset,m.length);
              const buf=u8.byteOffset===0&&u8.byteLength===u8.buffer.byteLength?u8.buffer:u8.buffer.slice(u8.byteOffset,u8.byteOffset+u8.byteLength);
              w.postMessage({type:'saf_read_res',reqId:m.reqId,buf},[buf]);
            }catch(err){
              try{w.postMessage({type:'saf_read_res',reqId:m.reqId,err:String(err&&err.message||err)})}catch(_){}
            }
          }else if(m.type==='progress'){prog.set(name,m.done/m.total);upd()}
          else if(m.type==='done'){
            w._res=null;
            let committed=false;try{await commitIndexStage(stageName,name);committed=true;log(`✓ ${name}: ${fmt(m.books)} كتاب، ${fmt(m.pages)} صفحة`+(m.skipped?` (تخطي ${m.skipped})`:''));finish(true)}
            catch(err){log(`✗ لم يُعتمد ${name}: ${err.message||err}`);finish(false)}
            prog.delete(name);markDone(committed);
          }else if(m.type==='error'){log(`✗ ${name}: ${m.error}`);prog.delete(name);markDone(false);finish(false)}
        };
        const filePayload=f&&f.isSafLazyFile&&typeof f.toWorkerProxy==='function'?f.toWorkerProxy():f;
        try{w.postMessage({type:'index',file:filePayload,name,stageName,size:f.size,mtime:f.lastModified})}catch(err){log(`✗ ${name}: ${err.message||err}`);finish(false)}
      });
      if(!ok) await deletePartData(stageName).catch(()=>{});
      if(!counted)markDone(false);
      w._stageName=null; prog.delete(name);
    }
    w.terminate();
  }));
  S.workers=[]; URL.revokeObjectURL(url);
  if(stop.v) log('أُوقفت الفهرسة؛ حُذفت النسخ المرحلية غير المعتمدة وبقيت الأجزاء السابقة سليمة.');
  S.zips.clear(); S.cacheBooks=[]; setIdxUI(false); $('#idxBar').style.width=stop.v?'0':'100%'; await loadLibrary(); toast(stop.v?'أوقفت':failedParts?`اكتملت مع ${fmt(failedParts)} أخطاء`:'اكتملت الفهرسة');
}

/* ---------- محلل الاستعلام ---------- */
function parseQuery(q,smart){
  const items=[], groups=[{pos:[],neg:[]}]; let g=groups[0];
  const re=/(-?)"([^"]+)"(?:~(\d+))?|(-?)(\S+)/gu; let m;
  while((m=re.exec(q))){
    if(m[5]!==undefined&&(m[5]==='|'||m[5]==='OR')){groups.push({pos:[],neg:[]}); g=groups[groups.length-1]; continue}
    const neg=!!(m[1]||m[4]), raw=m[2]!==undefined?m[2]:m[5], quoted=m[2]!==undefined, near=m[3]?+m[3]:0;
    const prefix=!quoted&&/\*$/.test(raw);
    const ws=(raw.match(C.newWord())||[]); const idx=ws.map(w=>C.tok(w,true)), ver=ws.map(w=>C.tok(w,smart));
    if(!idx.length) continue;
    const keep=idx.map(t=>t.length>=2||/^\d$/.test(t));
    const it={neg,prefix,near,phrase:(quoted||ws.length>1)&&ws.length>1,idx:idx.filter((_,i)=>keep[i]),ver:ver.filter((_,i)=>keep[i])};
    if(!it.idx.length) continue; if(prefix){it.idx=[it.idx[it.idx.length-1]]; it.ver=[it.ver[it.ver.length-1]]; it.phrase=false}
    (neg?g.neg:g.pos).push(it);
  }
  const ok=groups.filter(x=>x.pos.length);
  return {groups:ok,smart,empty:!ok.length,needVerify:!smart||ok.some(x=>[...x.pos,...x.neg].some(i=>i.phrase||i.near))};
}
/* ---------- مطابقة صفحة بعينها (تحقّق + إبراز) ---------- */
function matchPage(text,P){
  const W=C.newWord(), toks=[],ss=[],ee=[]; let m;
  while((m=W.exec(text))){const t=C.tok(m[0],P.smart); if(!t) continue; toks.push(t); ss.push(m.index); ee.push(m.index+m[0].length)}
  const pos=new Map(); toks.forEach((t,i)=>{let a=pos.get(t); if(!a) pos.set(t,a=[]); a.push(i)});
  const hit=(it,collect)=>{
    if(it.prefix){const p=it.ver[0]; let any=false; for(const [t,a] of pos) if(t.startsWith(p)){any=true; if(collect) a.forEach(i=>collect.push(i))} return any}
    if(it.ver.length===1){const a=pos.get(it.ver[0]); if(a&&collect) a.forEach(i=>collect.push(i)); return !!a}
    if(it.near){ const lists=it.ver.map(t=>pos.get(t)); if(lists.some(x=>!x)) return false; let ok=false;
      for(const p0 of lists[0]){ const sel=[p0]; let good=true; for(let k=1;k<lists.length;k++){const q=lists[k].find(x=>Math.abs(x-p0)<=it.near+it.ver.length-1&&x!==p0); if(q===undefined){good=false;break} sel.push(q)} if(good){ok=true; if(collect) sel.forEach(i=>collect.push(i)); break} } return ok }
    const f=pos.get(it.ver[0]); if(!f) return false; let ok=false;
    for(const p0 of f){ let g=true; for(let k=1;k<it.ver.length;k++) if(toks[p0+k]!==it.ver[k]){g=false;break} if(g){ok=true; if(collect) for(let k=0;k<it.ver.length;k++) collect.push(p0+k); if(!collect) break} }
    return ok;
  };
  for(const g of P.groups){
    const idxs=[]; let ok=true;
    for(const it of g.pos) if(!hit(it,idxs)){ok=false;break}
    if(ok) for(const it of g.neg) if(hit(it)){ok=false;break}
    if(ok){ const u=[...new Set(idxs)].sort((a,b)=>a-b); return {ok:true,ranges:u.map(i=>[ss[i],ee[i]])} }
  }
  return {ok:false};
}
function snippet(text,ranges,len=170){
  if(!ranges||!ranges.length){const s=text.slice(0,len*2).replace(/\s+/g,' '); return esc(s)+(text.length>len*2?'…':'')}
  let a=Math.max(0,ranges[0][0]-len), b=Math.min(text.length,ranges[0][1]+len*1.3);
  if(a>0){const k=text.indexOf(' ',a); if(k>0&&k<ranges[0][0]) a=k+1}
  if(b<text.length){const k=text.lastIndexOf(' ',b); if(k>ranges[0][1]) b=k}
  let out='',pos=a;
  for(const [s,e] of ranges){ if(e<=a||s>=b) continue; out+=esc(text.slice(pos,Math.max(s,pos))); out+='<mark>'+esc(text.slice(Math.max(s,pos),Math.min(e,b)))+'</mark>'; pos=Math.min(e,b) }
  out+=esc(text.slice(pos,b));
  return (a>0?'… ':'')+out.replace(/\s+/g,' ')+(b<text.length?' …':'');
}

/* ---------- محرك البحث على الفهرس ---------- */
const decCache=new Map();
function lst(ui,t,post){const k=ui+'|'+t; let r=decCache.get(k); if(r===undefined){const b=post[ui].get(t); r=b?C.decode(b):null; decCache.set(k,r)} return r}
function interSum(a,b){const d=[],s=[]; let i=0,j=0; while(i<a.docs.length&&j<b.docs.length){const x=a.docs[i],y=b.docs[j]; if(x===y){d.push(x);s.push(a.sc[i]+b.sc[j]);i++;j++} else if(x<y)i++; else j++} return {docs:Int32Array.from(d),sc:Float32Array.from(s)}}
function unionSum(a,b,mx){const d=[],s=[]; let i=0,j=0; while(i<a.docs.length||j<b.docs.length){
  if(j>=b.docs.length||(i<a.docs.length&&a.docs[i]<b.docs[j])){d.push(a.docs[i]);s.push(a.sc[i]);i++}
  else if(i>=a.docs.length||b.docs[j]<a.docs[i]){d.push(b.docs[j]);s.push(b.sc[j]);j++}
  else{d.push(a.docs[i]);s.push(mx?Math.max(a.sc[i],b.sc[j]):a.sc[i]+b.sc[j]);i++;j++}} return {docs:Int32Array.from(d),sc:Float32Array.from(s)}}
function minus(a,b){const d=[],s=[]; let j=0; for(let i=0;i<a.docs.length;i++){const x=a.docs[i]; while(j<b.docs.length&&b.docs[j]<x)j++; if(j<b.docs.length&&b.docs[j]===x) continue; d.push(x);s.push(a.sc[i])} return {docs:Int32Array.from(d),sc:Float32Array.from(s)}}

async function searchIndex(P,allowed){
  await ensureUnits(); decCache.clear();
  const U=S.units; if(!U.length) return {n:0,cu:[],cd:[],cs:[],facets:new Map()};
  // 1) الرموز المطلوبة
  const exact=new Set(), prefixes=[];
  for(const g of P.groups) for(const it of [...g.pos,...g.neg]){ if(it.prefix) prefixes.push(it); else it.idx.forEach(t=>exact.add(t)) }
  const post=U.map(()=>new Map()), byShard=new Map();
  for(const t of exact){const s=C.shardOf(t); let a=byShard.get(s); if(!a) byShard.set(s,a=[]); a.push(t)}
  await Promise.all(U.map(async(u,ui)=>{ const st=store('post');
    await Promise.all([...byShard].map(async([s,ts])=>{const o=await C.reqP(st.get(u.id+'|'+s)); if(!o) return; for(const t of ts) if(o[t]) post[ui].set(t,o[t])}));
    for(const it of prefixes){ const p=it.idx[0]; it.expanded=it.expanded||new Set();
      for(let s=0;s<256;s++){ const o=await C.reqP(st.get(u.id+'|'+s)); if(!o) continue; for(const t in o) if(t.startsWith(p)&&it.expanded.size<400){ it.expanded.add(t); post[ui].set(t,o[t]) } } }
  }));
  // 2) df عام
  const df=new Map(); for(let ui=0;ui<U.length;ui++) for(const t of post[ui].keys()){const l=lst(ui,t,post); df.set(t,(df.get(t)||0)+(l?l.docs.length:0))}
  const N=S.totalDocs||1, avg=(S.totalLen/N)||1, idf=t=>Math.log(1+(N-(df.get(t)||0)+.5)/((df.get(t)||0)+.5));
  const scored=(l,t,u)=>{const w=idf(t), sc=new Float32Array(l.docs.length); for(let i=0;i<sc.length;i++){const tf=l.tfs[i],len=u.docLen[l.docs[i]]||avg; sc[i]=w*(tf*2.2)/(tf+1.2*(.25+.75*len/avg))} return {docs:l.docs,sc}};
  const allowedU=allowed?U.map(u=>Uint8Array.from(u.books,k=>allowed.has(k)?1:0)):null;
  const cu=[],cd=[],cs=[], facets=new Map(); let n=0;
  for(let ui=0;ui<U.length;ui++){
    const u=U[ui]; const itemList=it=>{
      const toks=it.prefix?[...it.expanded]:it.idx; let acc=null;
      if(it.prefix){ for(const t of toks){const l=lst(ui,t,post); if(l){const x=scored(l,t,u); acc=acc?unionSum(acc,x):x}} return acc }
      for(const t of toks){const l=lst(ui,t,post); if(!l) return null; const x=scored(l,t,u); acc=acc?interSum(acc,x):x; if(!acc.docs.length) return null} return acc };
    let res=null;
    for(const g of P.groups){
      const lists=[]; let dead=false; for(const it of g.pos){const r=itemList(it); if(!r||!r.docs.length){dead=true;break} lists.push(r)}
      if(dead) continue; lists.sort((a,b)=>a.docs.length-b.docs.length); let acc=lists[0]; for(let k=1;k<lists.length&&acc.docs.length;k++) acc=interSum(acc,lists[k]);
      for(const it of g.neg){ if(it.phrase||it.near) continue; const r=itemList(it); if(r&&acc.docs.length) acc=minus(acc,{docs:r.docs}) }
      if(acc.docs.length) res=res?unionSum(res,acc,true):acc;
    }
    if(!res) continue;
    const al=allowedU&&allowedU[ui], fb=new Map();
    for(let i=0;i<res.docs.length;i++){ const d=res.docs[i], b=u.docBook[d]; if(al&&!al[b]) continue; cu.push(ui);cd.push(d);cs.push(res.sc[i]);n++; fb.set(b,(fb.get(b)||0)+1) }
    for(const [b,c] of fb){const k=u.books[b]; facets.set(k,(facets.get(k)||0)+c)}
  }
  return {n,cu,cd,cs,facets};
}
function orderCandidates(r,cap=300000){
  let idx; const n=r.n;
  if(n>cap){const s=Float32Array.from(r.cs); s.sort(); const thr=s[n-cap]; idx=[]; for(let i=0;i<n;i++) if(r.cs[i]>=thr) idx.push(i)} else idx=Array.from({length:n},(_,i)=>i);
  idx.sort((a,b)=>r.cs[b]-r.cs[a]||r.cu[a]-r.cu[b]||r.cd[a]-r.cd[b]); return idx;
}

/* ---------- قراءة نصوص الصفحات من الأجزاء ---------- */
async function getBookPages(key){
  if(window.MaktabatunaPlatform?.hasCatalogBook?.(key)) return window.MaktabatunaPlatform.getBookPagesOnDemand(key);
  let c=S.cacheBooks.find(x=>x.key===key); if(c) return c;
  const m=S.books.get(key); if(!m) throw new Error('كتاب غير معروف');
  const list=[],by=new Map();
  if(m.external){const rows=await C.reqP(store('externalPages').index('bookKey').getAll(key));for(const r of rows){const x={page:r.page,label:r.label,text:r.text};const fn=r.footnotes||r.footnote||r.notes||r.hamesh||r.hashia||r.margin;if(fn&&(typeof fn==='string'?fn.trim():Array.isArray(fn)&&fn.length))x.footnotes=fn;list.push(x);by.set(x.page,x)}}
  else {const z=await getZip(m.part), ent=z.map.get('index/pages/'+key+'.jsonl'); if(!ent) throw new Error('نص الكتاب غير موجود في الجزء');
    for(const l of (await C.readText(z.file,ent)).split('\n')){ if(!l) continue; try{const r=JSON.parse(l); list.push(r); by.set(r.page,r)}catch(_){}}}
  if(!list.length) throw new Error('لم توجد صفحات قابلة للقراءة لهذا الكتاب');
  list.sort((a,b)=>a.page-b.page); c={key,list,by}; S.cacheBooks.unshift(c); if(S.cacheBooks.length>6) S.cacheBooks.pop(); return c;
}

/* ---------- واجهة البحث ---------- */
function normalizeTitleFilter(value){
  return String(value??'').normalize('NFC').replace(/[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ی/g,'ي').replace(/ک/g,'ك').replace(/[\s\u200B]+/g,' ').trim().toLowerCase();
}
function searchFilterState(){
  const api=window.ABLSearchFilters;
  const f=api&&typeof api.readState==='function'?api.readState():{};
  const cat=$('#fCat')?.value||'', author=C.normLong($('#fAuthor')?.value||'');
  const source=f.source!==undefined?String(f.source||''):($('#fSrc')?.value||'');
  const group=S.lib?.group||'';
  const libFavOnly=S.lib?.cat==='★'||S.lib?.author==='★'||S.lib?.pub==='★';
  const legacyCat=cat||(!libFavOnly?S.lib?.cat||'':'');
  const legacyAuthor=author||(!libFavOnly?C.normLong(S.lib?.author||''):'');
  const legacyPub=!libFavOnly?(S.lib?.pub||''):'';
  return {
    ...f,
    legacyCategory:legacyCat,
    legacyAuthor,
    legacyPublisher:legacyPub,
    favOnly:!!(f.favOnly||libFavOnly),
    source,
    group,
    filterBook:S.filterBook||'',
    active:!!(f.active||legacyCat||legacyAuthor||legacyPub||libFavOnly||source||group||S.filterBook)
  };
}
function bookMatchesSearchFilters(m,f,groupsArr=S.bookGroups,favsSet=S.favs){
  if(!m||!f)return true;
  if(f.favOnly&&!(favsSet&&favsSet.has(m.key))) return false;
  if(f.filterBook&&m.key!==f.filterBook) return false;
  if(f.source&&String(m.source||'')!==String(f.source)) return false;
  if(f.title&&!normalizeTitleFilter(bookTitle(m)).includes(f.title)) return false;
  const authors=(m.authors||[]).filter(a=>a&&a.role_slug==='author');
  const authorNames=authors.map(a=>String(a.name||''));
  const categories=(m.categories||[]).map(String);
  if(f.legacyCategory&&!categories.includes(f.legacyCategory)) return false;
  if(f.legacyAuthor&&!authorNames.some(a=>C.normLong(a).includes(f.legacyAuthor))) return false;
  if(f.legacyPublisher&&String(m.publisher||'')!==f.legacyPublisher) return false;
  if(f.group&&!(groupsArr||[]).some(g=>String(g.id)===String(f.group)&&(g.books||[]).includes(m.key))) return false;
  if(f.authors?.length&&!authorNames.some(a=>f.authors.includes(a))) return false;
  if(f.topics?.length&&!categories.some(c=>f.topics.includes(c))) return false;
  if(f.languages?.length&&!f.languages.includes(String(m.language??''))) return false;
  if(f.death?.length&&!authors.some(a=>f.death.includes(String(a.era??'')))) return false;
  if(f.publishers?.length&&!f.publishers.includes(String(m.publisher??''))) return false;
  if(f.bookTypes?.length&&!f.bookTypes.includes(String(m.book_type??''))) return false;
  if(f.personal?.length&&!f.personal.some(id=>(groupsArr||[]).some(g=>String(g.id)===String(id)&&(g.books||[]).includes(m.key)))) return false;
  return true;
}
function countFilterMatches(f){
  if(!S.booksArr.length) return 0;
  if(!f||!f.active) return S.booksArr.length;
  let n=0;
  for(let i=0;i<S.booksArr.length;i++){if(bookMatchesSearchFilters(S.booksArr[i],f))n++;}
  return n;
}
function countActiveFilters(f){
  if(!f)return 0;
  let n=0;
  if(f.title)n++;
  for(const k of ['topics','authors','death','languages','publishers','bookTypes','personal']) n+=(f[k]?.length||0);
  if(f.source)n++;
  if(f.group)n++;
  if(f.filterBook)n++;
  if(f.legacyCategory&&!(f.topics||[]).includes(f.legacyCategory))n++;
  if(f.favOnly)n++;
  return n;
}
function renderActiveFilterChips(){
  const box=$('#chips');if(!box)return;
  const f=searchFilterState();
  const chips=[];
  const push=(label,action,val='')=>chips.push({label,action,val});
  if(f.title) push('عنوان: '+f.title,'clear-title');
  const langMap=FACET_LANG_LABELS;
  for(const k of ['topics','authors','death','languages','publishers','bookTypes','personal']){
    const arr=f[k]||[];
    for(const v of arr){
      let lbl=v;
      if(k==='languages')lbl=langMap[v]||v;
      else if(k==='personal')lbl=(S.bookGroups||[]).find(g=>String(g.id)===String(v))?.name||v;
      push(lbl,'clear-facet:'+k,v);
    }
  }
  if(f.legacyCategory&&!(f.topics||[]).includes(f.legacyCategory)) push(f.legacyCategory,'clear-legacy-cat');
  if(f.favOnly) push('المفضلة','clear-fav');
  if(f.source) push('المصدر: '+f.source,'clear-source');
  if(f.group){const g=(S.bookGroups||[]).find(x=>String(x.id)===String(f.group));push('مجموعة: '+(g?.name||f.group),'clear-group');}
  if(f.filterBook){const m=S.books.get(f.filterBook);push('كتاب: '+(m?bookTitle(m).slice(0,36):f.filterBook),'clear-book');}
  if(!chips.length){box.replaceChildren();window.__syncFilterBtnBadge?.(0);return;}
  const frag=document.createDocumentFragment();
  chips.forEach(c=>{
    const b=document.createElement('button');
    b.type='button';b.className='chip on active-filter-chip';
    b.dataset.chipAction=c.action;if(c.val)b.dataset.chipVal=c.val;
    b.innerHTML=`<span>${esc(c.label)}</span><span aria-hidden="true"> ×</span>`;
    frag.append(b);
  });
  if(chips.length>1){
    const clr=document.createElement('button');
    clr.type='button';clr.className='chip active-filter-clear-all';clr.dataset.chipAction='clear-all';
    clr.textContent='مسح كل التصفية';
    frag.append(clr);
  }
  box.replaceChildren(frag);
  window.__syncFilterBtnBadge?.(chips.length);
}
function allowedSet(){
  const f=searchFilterState(); if(!f.active) return null;
  const out=new Set(); for(const m of S.booksArr) if(bookMatchesSearchFilters(m,f)) out.add(m.key);
  return out;
}
function saveHist(q){S.searchHist=[q,...S.searchHist.filter(x=>x!==q)].slice(0,30); if(S.db)kvSet('searchHist',S.searchHist); renderHist()}
function renderHist(){ $('#hist').innerHTML=S.searchHist.slice(0,10).map(q=>`<span class="chip" data-q="${esc(q)}">${esc(q)}</span>`).join('') }
let RS=null, searchRunId=0;
async function doSearch(q){
  q=(q??$('#q').value).trim();
  const run=++searchRunId, filters=searchFilterState();
  const hasFilters=filters.active;
  renderActiveFilterChips();
  window.__syncFilterBtnBadge?.();
  if(!q&&!hasFilters){
    window.MaktabatunaOcr?.cancelActiveSearchSubscription?.();
    RS=null; S.query=null;
    $('#resWrap').style.display='none'; $('#resList').innerHTML=''; $('#facets').innerHTML='';
    $('#resSum').textContent=''; if($('#resScrollSentinel')){$('#resScrollSentinel').dataset.hasMore='0';$('#resScrollSentinel').textContent='';} if($('#moreBtn'))$('#moreBtn').style.display='none';
    $('#searchEmpty').style.display=S.booksArr.length?'':'block';
    return;
  }
  $('#q').value=q; if($('#libQ')&&$('#libQ').value!==q)$('#libQ').value=q;
  if(q) { if($('#gq'))$('#gq').value=q; saveHist(q); }
  if(!$('#v-library')?.classList.contains('on')) showTab('library');
  if(window.__setLibSearchScope){const sc=$('#scope')?.value||'text';window.__setLibSearchScope(sc==='library'?'text':sc,false)}
  $('#searchEmpty').style.display='none';
  const scope=$('#scope').value, smart=$('#mode').value==='smart';
  $('#resWrap').style.display='grid'; $('#resList').innerHTML='<div class="empty">جارٍ البحث…</div>'; $('#facets').innerHTML=''; $('#moreBtn').style.display='none'; $('#resSum').textContent='';
  if(!S.booksArr.length){ $('#resList').innerHTML='<div class="empty">لا فهرس بعد. افهرس الأجزاء أولًا من تبويب الضبط.</div>'; return }
  const t0=performance.now();
  if(!q||scope==='books') { S.query=null; return searchBooks(q); }
  if(scope==='toc') { S.query=null; return searchToc(q,smart); }
  const P=parseQuery(q,smart); S.query={P,q};
  if(P.empty){ $('#resList').innerHTML='<div class="empty">لا كلمات صالحة للبحث (الحد الأدنى حرفان).</div>'; return }
  const allowed=allowedSet();
  const fnZone=$('#fnSearchZone')?.value||'all';
  const FN_TYPE_LBLS=window.MaktabatunaFootnoteEngine?.TYPE_LABELS||{footnote:'هامش'};
  const fnHits=(fnZone!=='body'&&window.MaktabatunaFootnoteStore?.searchFootnotes)
    ? window.MaktabatunaFootnoteStore.searchFootnotes(q,{allowed,limit:200})
    : [];
  const fnHitHTML=fh=>{
    const m=S.books.get(fh.bookKey)||{};
    const tLbl=FN_TYPE_LBLS[fh.type]||'هامش';
    return `<article class="hit hit-fn" data-open="${esc(fh.bookKey)}" data-page="${fh.page}" data-fn-idx="${fh.fnIndex}" data-fn-label="${esc(fh.fnLabel||'')}"><div class="hh"><span class="t">${esc(bookTitle(m))}<span class="hit-zone-badge zone-fn">${esc(tLbl)}${fh.fnLabel?' ('+esc(fh.fnLabel)+')':''}</span></span><span class="pg">ص ${esc(fh.label||fh.page)}</span></div><div class="m">${esc(authorLine(m))}</div><p class="snip">${esc(fh.snip||'')}</p></article>`;
  };
  if(fnZone==='footnotes'){
    S.query={P,q,fnZone:'footnotes'};
    RS=null;
    const fMap=new Map();
    for(const fh of fnHits) fMap.set(fh.bookKey,(fMap.get(fh.bookKey)||0)+1);
    $('#facets').innerHTML=`<b>الكتب الأكثر ورودًا في الهوامش</b><div class="mute small" style="margin-bottom:6px">${fmt(fMap.size)} كتاب</div>`+
      ([...fMap.entries()].sort((a,b)=>b[1]-a[1]).slice(0,15).map(([k,c])=>{const m=S.books.get(k);return `<div class="f" data-fb="${esc(k)}"><span>${esc(m?bookTitle(m):k)}</span><span class="mute">${fmt(c)}</span></div>`}).join('')||'<div class="mute">—</div>');
    const sec=((performance.now()-t0)/1000).toFixed(2);
    $('#resSum').innerHTML=`<b>${fmt(fnHits.length)}</b> حاشية مطابقة في <b>${fmt(fMap.size)}</b> كتاب · ${sec}ث`;
    $('#resList').innerHTML=fnHits.map(fnHitHTML).join('')||'<div class="empty">لا نتائج في الهوامش المفهرسة. تأكد من تشغيل «تحليل الكتب» من تبويب الضبط.</div>';
    const resSent=$('#resScrollSentinel');if(resSent){resSent.dataset.hasMore='0';resSent.textContent='';}
    if($('#moreBtn'))$('#moreBtn').style.display='none';
    if(run===searchRunId) window.MaktabatunaOcr?.attachSearchHits?.(q,'footnotes',allowed,run);
    return;
  }
  let r;
  try{ r=await searchIndex(P,allowed) }catch(e){ if(run!==searchRunId)return; $('#resList').innerHTML='<div class="empty">تعذر البحث: '+esc(e.message)+'</div>'; return }
  if(run!==searchRunId)return;
  const order=orderCandidates(r);
  const personalHits=window.MaktabatunaPlatform?.searchPersonalCatalog?window.MaktabatunaPlatform.searchPersonalCatalog(q,{smart}):[];
  const srcCounts={core:r.n,personal:0,archive:0};
  for(const ph of personalHits){ if(ph.meta?.sourceKind==='archive') srcCounts.archive++; else srcCounts.personal++; }
  window.MaktabatunaPlatform?.recordSearchEvent?.(q,srcCounts,r.n+personalHits.length+fnHits.length,[...r.facets.keys()].slice(0,5).concat(personalHits.slice(0,5).map(x=>x.key)));
  RS={P,r,order,cur:0,shown:0,found:0,verified:!P.needVerify,t0,allowed,runId:run,personalHits,fnHits,fnZone};
  renderFacets(); $('#resList').innerHTML='';
  if(personalHits.length){
    $('#resList').insertAdjacentHTML('beforeend',personalHits.slice(0,30).map(ph=>{
      const m=ph.meta, badge=m.sourceKind==='archive'?'<span class="mp-src-badge archive">أرشيف متداخل</span>':'<span class="mp-src-badge personal">مجلد شخصي</span>';
      return `<article class="hit" data-open="${esc(m.key)}" data-page="1"><div class="hh"><span class="t">${esc(bookTitle(m))}${badge}</span><span class="pg">${esc((m.ext||'').toUpperCase())}</span></div><div class="m">${esc(authorLine(m)||m.sourceName||'')}${m.archiveUri?' · '+esc(m.archiveUri):''}</div></article>`;
    }).join(''));
  }
  if(fnZone==='all'&&fnHits.length){
    const seen=new Set();
    const topFn=fnHits.filter(h=>{const k=h.bookKey+'|'+h.page+'|'+h.fnIndex;if(seen.has(k))return false;seen.add(k);return true;}).slice(0,20);
    $('#resList').insertAdjacentHTML('beforeend',topFn.map(fnHitHTML).join(''));
  }
  await moreResults(20,run);
  if(run===searchRunId) window.MaktabatunaOcr?.attachSearchHits?.(q,fnZone,allowed,run);
}
function renderFacets(){
  const top=[...RS.r.facets].sort((a,b)=>b[1]-a[1]).slice(0,15), nb=RS.r.facets.size;
  $('#facets').innerHTML=`<b>الكتب الأكثر ورودًا</b><div class="mute small" style="margin-bottom:6px">${fmt(nb)} كتاب${RS.P.needVerify?' (تقديري قبل التحقق)':''}</div>`+
    (top.map(([k,c])=>{const m=S.books.get(k); return `<div class="f" data-fb="${esc(k)}"><span>${esc(m?bookTitle(m):k)}</span><span class="mute">${fmt(c)}</span></div>`}).join('')||'<div class="mute">—</div>');
}
async function moreResults(want,runId=searchRunId){
  const R=RS; if(!R||R.runId!==runId||runId!==searchRunId) return; const list=$('#resList'); let added=0, scanned=0; const limit=R.P.needVerify?700:want;
  while(added<want&&R.cur<R.order.length&&scanned<limit){
    const chunk=R.order.slice(R.cur,R.cur+(R.P.needVerify?60:want-added)); R.cur+=chunk.length; scanned+=chunk.length;
    const items=chunk.map(i=>{const u=S.units[R.r.cu[i]], d=R.r.cd[i]; return {key:u.books[u.docBook[d]],page:u.docPage[d],score:R.r.cs[i]}});
    const byBook=new Map(); items.forEach(it=>{let a=byBook.get(it.key); if(!a) byBook.set(it.key,a=[]); a.push(it)});
    const done=new Map();
    for(const [key,its] of byBook){ let bp=null; try{bp=await getBookPages(key)}catch(e){ if(!(''+e.message).startsWith('FILE_MISSING')) console.warn(e) }
      if(RS!==R||runId!==searchRunId)return;
      for(const it of its){ const rec=bp&&bp.by.get(it.page); let ok=true,ranges=null;
        if(rec){ const mm=matchPage(rec.text,R.P); ok=mm.ok; ranges=mm.ranges; it.rec=rec } else if(R.P.needVerify){ ok=false; R.noFile=true }
        it.ok=ok; it.ranges=ranges }}
    if(RS!==R||runId!==searchRunId)return;
    for(const it of items){ if(!it.ok) continue; if(added>=want) break; list.insertAdjacentHTML('beforeend',hitHTML(it)); added++; R.found++ }
  }
  const more=R.cur<R.order.length;
  const resSent=$('#resScrollSentinel');
  if(resSent){resSent.dataset.hasMore=more?'1':'0';resSent.textContent=more?'جارٍ تحميل المزيد…':'';}
  if($('#moreBtn'))$('#moreBtn').style.display='none';
  const sec=((performance.now()-R.t0)/1000).toFixed(2);
  const pCount=Array.isArray(R.personalHits)?R.personalHits.length:0;
  const fnCount=(R.fnZone==='all'&&Array.isArray(R.fnHits))?R.fnHits.length:0;
  const totalShown=R.found+pCount+fnCount;
  const pSuffix=pCount?` + <b>${fmt(pCount)}</b> في ملفاتك الشخصية والأرشيفات`:'';
  const fnSuffix=fnCount?` + <b>${fmt(fnCount)}</b> في الهوامش`:'';
  $('#resSum').innerHTML=R.P.needVerify?`عُرض <b>${fmt(R.found)}</b> نتيجة مؤكَّدة بعد فحص ${fmt(R.cur)} من ${fmt(R.order.length)} صفحة مرشَّحة${pSuffix}${fnSuffix} · ${sec}ث`:`<b>${fmt(R.r.n)}</b> صفحة مطابقة في <b>${fmt(R.r.facets.size)}</b> كتاب${pSuffix}${fnSuffix} · ${sec}ث`;
  if(!totalShown&&!more) list.innerHTML='<div class="empty">'+(R.noFile?'لا يمكن التحقق من العبارة لأن ملفات الأجزاء غير مربوطة.':'لا نتائج.')+'</div>';
  if(R.noFile) $('#resSum').innerHTML+=' · <span style="color:var(--danger)">بعض الأجزاء غير مربوطة</span>';
}
function hitHTML(it){
  const m=S.books.get(it.key)||{}, rec=it.rec;
  const zBadge=RS?.fnZone==='body'?'<span class="hit-zone-badge zone-body">متن</span>':'';
  return `<article class="hit" data-open="${esc(it.key)}" data-page="${it.page}"><div class="hh"><span class="t">${esc(bookTitle(m))}${zBadge}</span><span class="pg">ص ${esc(rec?rec.label:it.page)}</span></div>
  <div class="m">${esc(authorLine(m))}${rec&&rec.path_start?' · '+esc(rec.path_start):''}</div>
  <p class="snip">${rec?snippet(rec.text,it.ranges):'<span class="mute">اربط ملفات الأجزاء لعرض المقتطف</span>'}</p></article>`;
}
function searchBooks(q=''){
  const toks=(String(q||'').match(C.newWord())||[]).map(w=>C.norm(w));
  const allowed=allowedSet();
  const srcFilter=window.MaktabatunaPlatform?.getSourceFilter?.()||'all';
  const out=S.booksArr.filter(m=>{
    if(srcFilter!=='all'){const k=m.sourceKind||'core'; if(k!==srcFilter) return false;}
    return (!allowed||allowed.has(m.key))&&toks.every(t=>m._s.includes(t));
  }).slice(0,300);
  const sc={core:0,personal:0,archive:0};
  for(const m of out) sc[m.sourceKind||'core']=(sc[m.sourceKind||'core']||0)+1;
  if(q) window.MaktabatunaPlatform?.recordSearchEvent?.(q,sc,out.length,out.slice(0,5).map(m=>m.key));
  RS=null; S.query=null; $('#facets').innerHTML='';
  $('#resSum').textContent=`${fmt(out.length)} كتاب`+(out.length>=300?' (أول ٣٠٠)':'');
  $('#resList').innerHTML=out.map(bookCardHTML).join('')||'<div class="empty">لا نتائج تطابق معايير التصفية.</div>';
  const resSent=$('#resScrollSentinel');if(resSent){resSent.dataset.hasMore='0';resSent.textContent='';}
  if($('#moreBtn'))$('#moreBtn').style.display='none';
}
async function searchToc(q,smart){
  const run=searchRunId;
  const toks=(q.match(C.newWord())||[]).map(w=>C.norm(w)); const out=[]; let scanned=0; const allowed=allowedSet();
  $('#facets').innerHTML='';
  await new Promise((res,rej)=>{ const c=store('toc').openCursor(); c.onerror=()=>rej(c.error);
    c.onsuccess=()=>{const cur=c.result; if(!cur||out.length>=400){res();return} const key=cur.key; scanned++;
      if(!allowed||allowed.has(key)) for(const r of cur.value){ const s=C.normLong(r[1]); if(toks.every(t=>s.includes(t))){ out.push({key,level:r[0],title:r[1],page:r[2],label:r[3],anchor:r[4]}); if(out.length>=400) break } }
      cur.continue()} });
  if(run!==searchRunId)return;
  $('#resSum').textContent=`${fmt(out.length)} عنوان`+(out.length>=400?' (أول ٤٠٠)':'');
  $('#resList').innerHTML=out.map(o=>{const m=S.books.get(o.key)||{}; return `<article class="hit" data-open="${esc(o.key)}" data-page="${o.page}" data-anchor="${esc(o.anchor)}"><div class="hh"><span class="t">${esc(o.title)}</span><span class="pg">ص ${esc(o.label)}</span></div><div class="m">${esc(bookTitle(m))} — ${esc(authorLine(m))}</div></article>`}).join('')||'<div class="empty">لا نتائج.</div>';
  const resSent=$('#resScrollSentinel');if(resSent){resSent.dataset.hasMore='0';resSent.textContent='';}
  if($('#moreBtn'))$('#moreBtn').style.display='none';
}

// قراءات متسقة للفهرس النشط؛ لا تحجب كتابة البيانات المرحلية غير المعتمدة.
const getBookPagesUnlocked=getBookPages;
getBookPages=(key)=>withIndexRead(()=>getBookPagesUnlocked(key));
const searchIndexUnlocked=searchIndex;
searchIndex=(P,allowed)=>withIndexRead(()=>searchIndexUnlocked(P,allowed));
const searchTocUnlocked=searchToc;
searchToc=(q,smart)=>withIndexRead(()=>searchTocUnlocked(q,smart));
const readToc=key=>withIndexRead(async()=>await C.reqP(store('toc').get(key))||[]);

/* ---------- واجهة بحث قراءة فقط (Headless) للاستدعاء البرمجي والذكاء المحلي ---------- */
window.MaktabatunaSearchApi={
  async searchHeadless(rawQuery,opts={}){
    const q=String(rawQuery||'').trim();
    const limit=Math.max(1,Math.min(40,Math.floor(Number(opts.limit)||5)));
    const smart=opts.smart!==false;
    const zone=opts.zone==='body'||opts.zone==='footnotes'?opts.zone:'all';
    const includeFootnotes=opts.includeFootnotes!==false&&zone!=='body';
    const includeSnippets=opts.includeSnippets!==false;
    if(!q) return {ok:false,error:'EMPTY_QUERY',results:[]};
    if(!S.booksArr.length) return {ok:false,error:'INDEX_NOT_READY',results:[]};
    const P=parseQuery(q,smart);
    if(P.empty) return {ok:false,error:'INVALID_QUERY',results:[]};
    const allowed=opts.respectFilters?allowedSet():null;
    const r=zone==='footnotes'?{n:0,cu:[],cd:[],cs:[]}:await searchIndex(P,allowed);
    const order=zone==='footnotes'?[]:orderCandidates(r,Math.min(2000,Math.max(limit*20,100)));
    const items=[];
    for(let i=0;i<order.length&&items.length<limit;i++){
      const idx=order[i], u=S.units[r.cu[idx]];
      if(!u) continue;
      const doc=r.cd[idx], bookKey=u.books[u.docBook[doc]], page=u.docPage[doc];
      const meta=S.books.get(bookKey)||{};
      items.push({
        kind:'page',
        bookKey,
        title:bookTitle(meta)||bookKey,
        author:authorLine(meta)||'',
        page,
        label:String(page),
        snippet:'',
        snippetVerified:false,
        score:Number(r.cs[idx].toFixed(3))
      });
    }
    if(includeSnippets&&items.length){
      const byBook=new Map();
      for(const it of items){
        let arr=byBook.get(it.bookKey);
        if(!arr) byBook.set(it.bookKey,arr=[]);
        arr.push(it);
      }
      const maxBooksToRead=Math.min(byBook.size,Math.max(6,Math.min(16,limit)));
      let readCount=0;
      for(const [bookKey,arr] of byBook){
        if(readCount>=maxBooksToRead) break;
        readCount++;
        try{
          const bp=await getBookPages(bookKey);
          for(const it of arr){
            const rec=bp&&bp.by&&bp.by.get(it.page);
            if(rec&&rec.text){
              const mm=matchPage(rec.text,P);
              const rawText=String(rec.text);
              let excerpt='';
              if(mm&&mm.ranges&&mm.ranges.length){
                const r0=mm.ranges[0];
                const start=Math.max(0,r0[0]-110);
                const end=Math.min(rawText.length,r0[1]+210);
                excerpt=(start>0?'…':'')+rawText.slice(start,end).replace(/\s+/g,' ').trim()+(end<rawText.length?'…':'');
              }else{
                excerpt=rawText.slice(0,320).replace(/\s+/g,' ').trim()+(rawText.length>320?'…':'');
              }
              it.snippet=excerpt;
              it.label=String(rec.label||it.page);
              it.snippetVerified=true;
              if(rec.path_start) it.sectionPath=String(rec.path_start).slice(0,120);
            }
          }
        }catch(_){}
      }
    }
    const personal=(zone!=='footnotes'&&window.MaktabatunaPlatform?.searchPersonalCatalog
      ? window.MaktabatunaPlatform.searchPersonalCatalog(q,{smart}).slice(0,Math.min(limit,8)).map(ph=>({
          kind:'catalog',
          bookKey:ph.meta?.key||ph.key||'',
          title:bookTitle(ph.meta||{})||ph.key||'',
          author:authorLine(ph.meta||{})||'',
          sourceKind:ph.meta?.sourceKind||'personal',
          snippet:ph.meta?.summary?String(ph.meta.summary).slice(0,220):''
        }))
      : []);
    const footnotes=(includeFootnotes&&window.MaktabatunaFootnoteStore?.searchFootnotes
      ? window.MaktabatunaFootnoteStore.searchFootnotes(q,{allowed,limit:Math.min(limit,12)}).map(fh=>{
          const m=S.books.get(fh.bookKey)||{};
          return {
            kind:'footnote',
            bookKey:fh.bookKey,
            title:bookTitle(m)||fh.bookKey,
            page:fh.page,
            label:String(fh.fnLabel||''),
            snippet:String(fh.snip||'').slice(0,320),
            snippetVerified:Boolean(fh.snip)
          };
        })
      : []);
    return {
      ok:true,
      query:q,
      zone,
      totalMatches:r.n,
      results:items,
      catalogHits:personal,
      footnoteHits:footnotes
    };
  },
  async readBookPagesSlice(bookKey,opts={}){
    if(!bookKey||!S.books.has(bookKey)) return {ok:false,error:'BOOK_NOT_FOUND',pages:[]};
    try{
      const bp=await getBookPages(bookKey);
      const list=Array.isArray(bp&&bp.list)?bp.list:[];
      const totalPages=list.length;
      const startPage=Math.max(1,Math.floor(Number(opts.startPage)||1));
      const endPage=opts.endPage?Math.min(totalPages,Math.max(startPage,Math.floor(Number(opts.endPage)))):totalPages;
      const maxPages=Math.max(1,Math.min(120,Math.floor(Number(opts.maxPages)||40)));
      const sliced=list.slice(startPage-1,endPage);
      let sampled=sliced;
      if(sliced.length>maxPages){
        sampled=[];
        const step=(sliced.length-1)/Math.max(1,maxPages-1);
        for(let i=0;i<maxPages;i++) sampled.push(sliced[Math.round(i*step)]);
      }
      const meta=S.books.get(bookKey)||{};
      return {
        ok:true,
        bookKey,
        title:bookTitle(meta)||bookKey,
        author:authorLine(meta)||'',
        totalPages,
        rangeStart:startPage,
        rangeEnd:endPage,
        sampledCount:sampled.length,
        pages:sampled.map(p=>({page:p.page,label:String(p.label||p.page),text:String(p.text||''),section:String(p.path_start||'')}))
      };
    }catch(e){
      return {ok:false,error:e?.message||'READ_FAILED',pages:[]};
    }
  }
};

/* ---------- المكتبة ---------- */
function bookCardHTML(m){
  const badge=m.sourceKind==='archive'?'<span class="mp-src-badge archive">أرشيف</span>':(m.sourceKind==='personal'?'<span class="mp-src-badge personal">شخصي</span>':'');
  return `<div class="book" data-open="${esc(m.key)}"><div class="grow"><div class="bt">${esc(bookTitle(m))}${badge}</div>
  <div class="bm">${esc(authorLine(m))||'—'}</div><div class="bm">${esc((m.categories||[]).slice(0,2).join(' · '))}${m.publisher?' · '+esc(m.publisher):''} · ${fmt(m.pages)} ص</div></div>
  <button class="star" data-fav="${esc(m.key)}" title="مفضلة">${S.favs.has(m.key)?'★':'☆'}</button><button class="small" data-bookgroup="${esc(m.key)}" title="إضافة إلى مجموعة شخصية">＋ مجموعة</button></div>`;
}
function groupOfBook(key){return (S.bookGroups||[]).find(g=>(g.books||[]).includes(key))}
function renderGroupOptions(){window.ABLSearchFilters?.render?.();}
async function createBookGroup(){const r=await askDialog('مجموعة كتب جديدة','<input placeholder="اسم المجموعة" style="width:100%">');if(!r)return;const name=(r.inp[0]||'').trim();if(!name)return toast('اكتب اسم المجموعة');if(S.bookGroups.some(g=>g.name.toLocaleLowerCase()===name.toLocaleLowerCase()))return toast('توجد مجموعة بهذا الاسم');S.bookGroups.push({id:uid(),name,books:[]});await kvSet('bookGroups',S.bookGroups);renderGroupOptions();renderLibrary(true);toast('أُنشئت المجموعة')}
async function addBookToGroup(key){if(!S.bookGroups.length){await createBookGroup();if(!S.bookGroups.length)return}const opts=S.bookGroups.map((g,i)=>`<option value="${i}">${esc(g.name)}${(g.books||[]).includes(key)?' (مضاف)':''}</option>`).join('')+S.bookGroups.map((g,i)=>(g.books||[]).includes(key)?`<option value="r:${i}">إزالة من «${esc(g.name)}»</option>`:'').join('');const r=await askDialog('إدارة مجموعة الكتاب',`<select style="width:100%">${opts}</select>`);if(!r)return;const val=r.inp[0]||'0',remove=val.startsWith('r:'),i=+(remove?val.slice(2):val),g=S.bookGroups[i];if(!g)return;if(remove){g.books=(g.books||[]).filter(k=>k!==key)}else g.books=[...new Set([...(g.books||[]),key])];await kvSet('bookGroups',S.bookGroups);renderGroupOptions();renderLibrary(true);toast(remove?'أُزيل الكتاب من «'+g.name+'»':'أُضيف الكتاب إلى «'+g.name+'»')}
function renderHome(){
  if(window.MaktabatunaHome?.render) return window.MaktabatunaHome.render();
  if(!$('#homeStats')) return;
  const pages=S.parts.reduce((n,p)=>n+(p.pages||0),0), recent=Object.entries(S.history).filter(([k])=>S.books.has(k)).sort((a,b)=>(b[1].ts||0)-(a[1].ts||0));
  $('#homeStats').innerHTML=`<div class="statbox"><b>${fmt(S.booksArr.length)}</b><span>كتاب في الفهرس</span></div><div class="statbox"><b>${fmt(pages)}</b><span>صفحة مفهرسة للبحث</span></div><div class="statbox"><b>${fmt(S.cats?.length||0)}</b><span>تصنيف متاح</span></div><div class="statbox"><b>${fmt(S.bookmarks.length)}</b><span>علامة محفوظة</span></div>`;
  const cats=(S.cats||[]).filter(([n])=>!isHiddenHomeCategory(n)).slice(0,12);
  $('#homeCats').innerHTML=cats.length?cats.map(([n,count])=>`<button type="button" class="chip" data-homecat="${esc(n)}">${esc(n)} <small>${fmt(count)}</small></button>`).join(''):`<span class="mute small">ستظهر التصنيفات غير المخفية هنا عند توفرها في الفهرس، بينما تبقى جميع التصنيفات متاحة في التصفية والبحث.</span>`;
  $('#homeRecentList').innerHTML=recent.slice(0,6).map(([k,h])=>bookCardHTML(S.books.get(k))).join('')||`<div class="emptyHome">ابدأ بفتح كتاب، وستجد قراءتك الأخيرة هنا.</div>`;
  $('#homeMarks').innerHTML=S.bookmarks.slice().sort((a,b)=>(b.ts||0)-(a.ts||0)).slice(0,4).map(x=>`<div class="item" data-open="${esc(x.bookKey)}" data-page="${x.page}"><b>${esc(x.title)}</b><div class="small mute">صفحة ${esc(x.label)} ${x.note?'· '+esc(x.note):''}</div></div>`).join('')||`<div class="emptyHome">احفظ صفحة بعلامة للعودة إليها سريعاً.</div>`;
}

function renderLibrary(reset){
  if(reset) S.lib.shown=60;
  const rawQ=$('#libQ')?.value.trim()||'', q=C.normLong(rawQ), toks=q?q.split(/\s+/):[];
  const L=S.lib, f=searchFilterState();
  const srcFilter=window.MaktabatunaPlatform?.getSourceFilter?.()||'all';
  const matches=m=>{
    if(srcFilter!=='all'){const k=m.sourceKind||'core'; if(k!==srcFilter) return false;}
    if(f.active&&!bookMatchesSearchFilters(m,f)) return false;
    return !toks.length||toks.every(t=>m._s.includes(t));
  };
  const so=S.lib?.sort||'title'; let arr;
  if(so==='recent') arr=Object.entries(S.history).sort((a,b)=>(b[1].ts||0)-(a[1].ts||0)).map(([k])=>S.books.get(k)).filter(Boolean).filter(matches);
  else{
    if(!S.sortOrders[so]&&S.booksArr.length>0){
      const coll=new Intl.Collator('ar',{sensitivity:'base',numeric:true});
      if(so==='title') S.sortOrders.title=[...S.booksArr].sort((a,b)=>coll.compare(bookTitle(a),bookTitle(b)));
      else if(so==='author') S.sortOrders.author=[...S.booksArr].sort((a,b)=>coll.compare(authorLine(a),authorLine(b))||coll.compare(bookTitle(a),bookTitle(b)));
      else if(so==='pages') S.sortOrders.pages=[...S.booksArr].sort((a,b)=>(b.pages||b.pages_count||0)-(a.pages||a.pages_count||0));
    }
    arr=(S.sortOrders[so]||S.booksArr).filter(matches);
  }
  L.list=arr; renderGroupOptions();
  renderActiveFilterChips();
  window.__syncFilterBtnBadge?.();
  $('#libSum').textContent=`${fmt(arr.length)} كتاب`+(f.active?' (مُصفّى)':'');
  const emptyHtml=q?'<div class="empty">لا كتب تطابق «'+esc(rawQ)+'» في العناوين أو المؤلفين.<br><button type="button" class="pri lib-cross-search" data-deep-search="'+esc(rawQ)+'">ابحث في نصوص الكتب</button></div>':(f.active?'<div class="empty">لا كتب تطابق معايير التصفية الحالية.</div>':'<div class="empty">لا كتب.</div>');
  const listEl=$('#bookList');
  if(!reset&&L._rendered&&arr.length>L._rendered&&L._rendered>0&&listEl.children.length===L._rendered&&L.shown>L._rendered){
    listEl.insertAdjacentHTML('beforeend',arr.slice(L._rendered,L.shown).map(bookCardHTML).join(''));
  }else{
    listEl.innerHTML=arr.slice(0,L.shown).map(bookCardHTML).join('')||emptyHtml;
  }
  L._rendered=Math.min(arr.length,L.shown);
  const libSent=$('#libScrollSentinel');
  if(libSent){libSent.dataset.hasMore=arr.length>L.shown?'1':'0';libSent.textContent=arr.length>L.shown?'جارٍ تحميل المزيد…':'';}
  if($('#libMore'))$('#libMore').style.display='none';
}
async function toggleFav(key){ S.favs.has(key)?S.favs.delete(key):S.favs.add(key); await kvSet('favs',[...S.favs]); renderLibrary(); if(S.cur&&S.cur.key===key) updateReaderBtns(); if(S.savedTab==='favs') renderSaved(); if($('#v-home')?.classList.contains('on')) renderHome() }

/* ---------- القارئ ---------- */
let openBookSequence=0;
async function openBook(key,page,opts={}){
  const request=++openBookSequence;
  let m=S.books.get(key); if(!m) return toast('الكتاب غير موجود في الفهرس');
  if(!m.onDemand&&!S.files.has(m.part)&&!m.external){ if(!(await reconnectDir(true))||!S.files.has(m.part)){ updateBanner(); return toast('اربط ملف الجزء «'+m.part+'» أولًا') } }
  const same=S.cur&&S.cur.key===key; 
  if(!same){
    const previous=S.cur;
    previous?.contObserver?.disconnect(); previous?.obs?.disconnect(); previous?.io?.disconnect();
    const toc=m.onDemand?[]:await readToc(key);
    if(request!==openBookSequence)return;
    m=S.books.get(key)||m;
    const context={key,m,pages:null,page:1,epub:null,toc}; S.cur=context;
    $('#rTitle').textContent=bookTitle(m)+(authorLine(m)?' — '+authorLine(m):''); $('#inRes').innerHTML=''; $('#inQ').value='';
    try{ context.pages=await getBookPages(key) }catch(e){ if(S.cur===context)toast('تعذر قراءة الكتاب: '+e.message); return }
    if(request!==openBookSequence||S.cur!==context)return;
    if(m.onDemand&&context.pages?.toc?.length) context.toc=context.pages.toc;
    context.m=S.books.get(key)||context.m;
    context.nums=context.pages.list.map(r=>r.page).sort((a,b)=>a-b); renderToc();
  }
  if(request!==openBookSequence||!S.cur)return;
  showTab('reader',{forBook:true}); $('#noBook').style.display='none'; $('#rwrap').style.display='block';
  const h=S.history[key]; const target=page||(h&&h.page)||S.cur.nums[0]||1; await goPage(target,opts);
  if(request===openBookSequence&&S.cur?.key===key){
    updateReaderBtns();
    window.MaktabatunaPlatform?.recordBookOpen?.(key,S.cur.page,S.cur.nums?.length||0);
  }
}
function renderToc(){
  const t=S.cur.toc; $('#tocBox').innerHTML=t.length?t.map((r,i)=>`<a data-pg="${r[2]}" data-an="${esc(r[4])}" style="padding-inline-start:${.4+(r[0]-1)*.9}em">${esc(r[1])}<small>${esc(r[3])}</small></a>`).join(''):'<div class="mute">لا فهرس لهذا الكتاب.</div>';
}
async function getEpub(context=S.cur){
  const c=context; if(!c) return null; if(c.epub!==null) return c.epub; c.epub=false; const m=c.m;
  if(m.external&&!S.files.has(m.part)) return false;
  try{ const z=await getZip(m.part), ent=m.epub&&z.map.get(m.epub); if(ent){ const blob=await C.entryDataBlob(z.file,ent); c.epub={blob,map:await C.readZip(blob)} } }catch(e){ console.warn('epub',e) }
  return c.epub;
}
async function pageNode(num,context=S.cur){
  const ep=await getEpub(context); if(!ep) return null; const pad=String(num).padStart(5,'0');
  const ent=ep.map.get('EPUB/pages/p'+pad+'.xhtml')||ep.map.get('EPUB/pages/page-'+pad+'.xhtml'); if(!ent) return null;
  const xml=await C.readText(ep.blob,ent); let doc=new DOMParser().parseFromString(xml,'application/xhtml+xml'); if(doc.querySelector('parsererror')) doc=new DOMParser().parseFromString(xml,'text/html');
  const sec=doc.querySelector('section.page')||doc.querySelector('section'); if(!sec) return null; const n=document.importNode(sec,true);
  n.querySelectorAll('script,iframe,object,embed,link,style,.pagehead,base,meta,form,input,button,textarea,select,video,audio,source,track,portal,foreignObject').forEach(x=>x.remove());
  n.querySelectorAll('*').forEach(x=>{for(const a of [...x.attributes]){const k=a.name.toLowerCase(),v=String(a.value||'').trim();
    if(k.startsWith('on')||k==='srcdoc'||k==='srcset'||k==='formaction'||k==='action'||k==='poster'){x.removeAttribute(a.name);continue}
    if(['href','xlink:href','src'].includes(k)){
      if(/^(?:javascript|vbscript)\s*:/i.test(v)||/^data\s*:\s*text\/html/i.test(v)||/^data:image\/svg\+xml/i.test(v)){x.removeAttribute(a.name);continue}
      if(k==='src'&&/^(?:https?:)?\/\//i.test(v)){x.removeAttribute(a.name);continue}
      if(k==='href'&&/^(?:https?:)?\/\//i.test(v)){if(x.tagName.toLowerCase()==='a'){x.setAttribute('target','_blank');x.setAttribute('rel','noopener noreferrer')}else x.removeAttribute(a.name)}
    }
    if(k==='style'&&/(?:url\s*\(|expression\s*\(|@import|behavior\s*:)/i.test(v))x.removeAttribute(a.name);
  }}); return n;
}
async function goPage(num,opts={}){
  const c=S.cur; if(!c) return; const navRequest=c.navRequest=(c.navRequest||0)+1; const nums=c.nums; if(!nums.includes(num)){ num=nums.reduce((b,x)=>Math.abs(x-num)<Math.abs(b-num)?x:b,nums[0]) }
  c.page=num; savedSelection=null; $('#selbar').classList.remove('on'); const rec=c.pages.by.get(num), body=$('#pageBody'); body.innerHTML='';
  if(S.readMode==='continuous'){await renderContinuous(num,opts);return}
  if(c.m?.ocrCandidate && window.MaktabatunaOcr?.renderReaderPage){
    await window.MaktabatunaOcr.renderReaderPage(body,c.m,num,rec,opts);
    if(S.cur!==c||c.navRequest!==navRequest)return;
    const i=nums.indexOf(num); $('#pJump').value=rec?rec.label:num; $('#pOf').textContent=`من ${fmt(nums.length)} (صفحة ${fmt(i+1)})`;
    for(const id of ['#pPrev','#pPrev2','#pFirst']) $(id).disabled=i<=0; for(const id of ['#pNext','#pNext2','#pLast']) $(id).disabled=i>=nums.length-1;
    await applyUserHighlights(body,num,c.key); if(S.cur!==c||c.navRequest!==navRequest)return;
    S.history[c.key]={page:num,ts:Date.now()};
    window.MaktabatunaPlatform?.recordBookOpen?.(c.key,num,nums.length);
    updateReaderBtns(); renderPageNotes();
    return;
  }
  let node=null; try{ node=await pageNode(num,c) }catch(e){}
  if(S.cur!==c||c.navRequest!==navRequest)return;
  if(node){ body.appendChild(node) } else { const d=document.createElement('div'); d.className='pre'; d.textContent=rec?rec.text:''; body.appendChild(d) }
  const i=nums.indexOf(num); $('#pJump').value=rec?rec.label:num; $('#pOf').textContent=`من ${fmt(nums.length)} (صفحة ${fmt(i+1)})`;
  for(const id of ['#pPrev','#pPrev2','#pFirst']) $(id).disabled=i<=0; for(const id of ['#pNext','#pNext2','#pLast']) $(id).disabled=i>=nums.length-1;
  await applyUserHighlights(body,num,c.key); if(S.cur!==c||c.navRequest!==navRequest)return; if(opts.hl&&S.query) highlightQuery(S.query.P);
  const mk=body.querySelector('mark.qh'); if(opts.anchor){const a=body.querySelector('#'+CSS.escape(opts.anchor)); if(a) a.scrollIntoView({block:'start'})} else if(mk&&opts.hl) mk.scrollIntoView({block:'center'}); else if(!opts.keepScroll) window.scrollTo({top:0});
  S.history[c.key]={page:num,ts:Date.now()};
  window.MaktabatunaPlatform?.recordBookOpen?.(c.key,num,nums.length);
  $$('#tocBox a').forEach(a=>a.classList.remove('cur')); let cur=null; $$('#tocBox a').forEach(a=>{if(+a.dataset.pg<=num) cur=a}); if(cur) cur.classList.add('cur');
  updateReaderBtns(); renderPageNotes();
}
async function renderContinuous(anchor,opts={}){
  const c=S.cur, nums=c.nums, idx=Math.max(0,nums.indexOf(anchor)), maxStart=Math.max(0,nums.length-5), suggested=Math.max(0,idx-2);let start=Number.isFinite(S.contStart)?S.contStart:suggested;if(idx<start||idx>=start+5)start=suggested;start=Math.max(0,Math.min(start,maxStart));const end=Math.min(nums.length,start+5);S.contStart=start;
  const host=$('#pageBody');host.innerHTML='';const ctl=(where,at)=>`<div class="contControls"><button data-cont="prev" ${at<=0?'disabled':''}>تحميل الصفحات السابقة</button><button data-cont="next" ${at+5>=nums.length?'disabled':''}>تحميل الصفحات التالية</button></div>`;host.insertAdjacentHTML('beforeend',ctl('top',start));
  for(let i=start;i<end;i++){const n=nums[i],rec=c.pages.by.get(n),section=document.createElement('section');section.className='contPage';section.dataset.page=n;section.innerHTML=`<div class="contLabel">صفحة ${esc(rec?.label||n)} · ${fmt(i+1)} من ${fmt(nums.length)}</div><div class="contContent"></div>`;host.appendChild(section);const target=section.querySelector('.contContent');let node=null;try{node=await pageNode(n,c)}catch(_){}if(S.cur!==c)return; if(node)target.appendChild(node);else{const d=document.createElement('div');d.className='pre';d.textContent=rec?rec.text:'';target.appendChild(d)} await applyUserHighlights(target,n,c.key);if(S.cur!==c)return; if(opts.hl&&S.query&&n===anchor)highlightQuery(S.query.P,target)}
  host.insertAdjacentHTML('beforeend',ctl('bottom',start));$('#pJump').value=c.pages.by.get(anchor)?.label||anchor;$('#pOf').textContent=`من ${fmt(nums.length)} · نطاق الصفحات ${fmt(start+1)}–${fmt(end)}`;const i=nums.indexOf(anchor);for(const id of ['#pPrev','#pPrev2','#pFirst'])$(id).disabled=i<=0;for(const id of ['#pNext','#pNext2','#pLast'])$(id).disabled=i>=nums.length-1;$('#rReadMode').textContent='وضع: متواصل';$('#rReadMode').setAttribute('aria-pressed','true');
  const sec=host.querySelector(`.contPage[data-page="${anchor}"]`);if(sec&&!opts.keepScroll)sec.scrollIntoView({block:'start'});if(opts.anchor&&sec){const a=sec.querySelector('#'+CSS.escape(opts.anchor));a?.scrollIntoView({block:'start'})}
  S.history[c.key]={page:anchor,ts:Date.now()};kvSet('history',S.history);$$('#tocBox a').forEach(a=>a.classList.remove('cur'));let cur=null;$$('#tocBox a').forEach(a=>{if(+a.dataset.pg<=anchor)cur=a});if(cur)cur.classList.add('cur');updateReaderBtns();renderPageNotes();
  if(c.contObserver)c.contObserver.disconnect();c.contObserver=new IntersectionObserver(entries=>{const hit=entries.filter(x=>x.isIntersecting).sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top)[0];if(!hit)return;const pg=+hit.target.dataset.page;if(!pg||pg===c.page)return;c.page=pg;S.history[c.key]={page:pg,ts:Date.now()};kvSet('history',S.history);updateReaderBtns();renderPageNotes();$$('#tocBox a').forEach(a=>a.classList.remove('cur'));let active=null;$$('#tocBox a').forEach(a=>{if(+a.dataset.pg<=pg)active=a});if(active)active.classList.add('cur')},{root:null,rootMargin:'-12% 0px -68% 0px',threshold:0});host.querySelectorAll('.contPage').forEach(x=>c.contObserver.observe(x));
}
function highlightQuery(P,root=$('#pageBody')){
  if(!P) return; const body=root, W=C.newWord(); const pos=new Set(), pre=[]; 
  for(const g of P.groups) for(const it of g.pos){ if(it.prefix) pre.push(it.ver[0]); else it.ver.forEach(t=>pos.add(t)) }
  const walker=document.createTreeWalker(body,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement?.closest('[data-fn-ui="1"]')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT}), nodes=[]; while(walker.nextNode()) nodes.push(walker.currentNode);
  for(const n of nodes){ const txt=n.nodeValue; let m,last=0,frag=null; W.lastIndex=0;
    while((m=W.exec(txt))){ const t=C.tok(m[0],P.smart); if(pos.has(t)||pre.some(p=>t.startsWith(p))){ frag=frag||document.createDocumentFragment();
      frag.appendChild(document.createTextNode(txt.slice(last,m.index))); const mk=document.createElement('mark'); mk.className='qh'; mk.textContent=m[0]; frag.appendChild(mk); last=m.index+m[0].length } }
    if(frag){ frag.appendChild(document.createTextNode(txt.slice(last))); n.parentNode.replaceChild(frag,n) } }
}
const NAV={first:()=>0,prev:i=>i-1,next:i=>i+1,last:i=>S.cur.nums.length-1};
function step(k){ const c=S.cur; if(!c) return Promise.resolve(); const i=NAV[k](c.nums.indexOf(c.page)); if(i>=0&&i<c.nums.length) return goPage(c.nums[i],{hl:false}); return Promise.resolve() }
function jump(v){ v=v.trim(); if(!v) return; const c=S.cur; const rec=c.pages.list.find(r=>String(r.label)===v)||c.pages.by.get(+v); if(rec) goPage(rec.page,{hl:false}); else toast('الصفحة غير موجودة') }
function citation(page){ const m=S.cur.m, rec=S.cur.pages.by.get(page); const au=authorLine(m); return `${au?au+'، ':''}${bookTitle(m)}${m.publisher?'، '+m.publisher:''}${m.print_year?' ('+m.print_year+')':''}، ص ${rec?rec.label:page}`}
async function copyText(text){try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);toast('نُسخ إلى الحافظة');return true}}catch(e){}try{const t=document.createElement('textarea');t.value=text;t.style.cssText='position:fixed;opacity:0;inset:auto';document.body.append(t);t.select();const ok=document.execCommand('copy');t.remove();if(ok){toast('نُسخ إلى الحافظة');return true}}catch(e){}toast('تعذر النسخ هنا؛ استخدم خيار المشاركة أو افتح الملف من متصفح يدعم الحافظة.');return false}
function downloadBlob(blob,name){
  const ab=window.MaktabatunaAndroidBridge;
  if(ab?.isAndroidNative?.()){
    ab.files.saveBlob(blob,name,blob?.type).then(r=>{
      if(r?.handled){if(!r.cancelled)toast('حُفظ الملف بنجاح');return}
      const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);
    }).catch(e=>toast('تعذر حفظ الملف: '+(e?.message||e)));
    return;
  }
  const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)
}
function xmlEsc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]))}
function crc32bytes(b){let c=-1;for(let i=0;i<b.length;i++){c^=b[i];for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0)}return(c^-1)>>>0}
function zip32(files){const en=new TextEncoder(),le16=n=>Uint8Array.of(n&255,n>>>8&255),le32=n=>Uint8Array.of(n&255,n>>>8&255,n>>>16&255,n>>>24&255),join=a=>{const n=a.reduce((x,b)=>x+b.length,0),o=new Uint8Array(n);let p=0;for(const b of a){o.set(b,p);p+=b.length}return o};const local=[],central=[];let off=0;const dt=new Date(),tm=(dt.getHours()<<11)|(dt.getMinutes()<<5)|(dt.getSeconds()>>1),day=((Math.max(1980,dt.getFullYear())-1980)<<9)|((dt.getMonth()+1)<<5)|dt.getDate();for(const f of files){const name=en.encode(f.name),data=typeof f.data==='string'?en.encode(f.data):f.data;if(name.length>65535||data.length>0xffffffff)throw Error('تجاوز الملف حد ZIP التقليدي');const crc=crc32bytes(data),lh=join([le32(0x04034b50),le16(20),le16(0x0800),le16(0),le16(tm),le16(day),le32(crc),le32(data.length),le32(data.length),le16(name.length),le16(0),name]);local.push(lh,data);central.push(join([le32(0x02014b50),le16(20),le16(20),le16(0x0800),le16(0),le16(tm),le16(day),le32(crc),le32(data.length),le32(data.length),le16(name.length),le16(0),le16(0),le16(0),le16(0),le32(0),le32(off),name]));off+=lh.length+data.length}const lb=join(local),cb=join(central);if(files.length>65535||lb.length+cb.length>0xffffffff)throw Error('هذا الكتاب أكبر من حد ZIP المدعوم في هذا المتصفح');return join([lb,cb,join([le32(0x06054b50),le16(0),le16(0),le16(files.length),le16(files.length),le32(cb.length),le32(lb.length),le16(0)])])}
function textBook(){const c=S.cur,m=c.m;return `# ${bookTitle(m)}\n${authorLine(m)?'المؤلف: '+authorLine(m)+'\n':''}${m.publisher?'الناشر: '+m.publisher+'\n':''}\n`+c.pages.list.map(r=>`========== صفحة ${r.label||r.page} ==========\n${r.text||''}`).join('\n\n')}
function packJpegsToPdf(pages,pageWpt=595.28,pageHpt=841.89){
  // Generates a genuine standards-compliant PDF-1.4 binary from rendered JPEG canvases
  const enc=new TextEncoder();
  const chunks=[];let off=0;
  const push=d=>{const u=typeof d==='string'?enc.encode(d):d;chunks.push(u);off+=u.length};
  const offsets=[0];
  const startObj=id=>{offsets[id]=off;push(`${id} 0 obj\n`)};
  const endObj=()=>push('\nendobj\n');
  push('%PDF-1.4\n');push(new Uint8Array([0x25,0xE2,0xE3,0xCF,0xD3,0x0A]));
  const pageIds=[],imgIds=[],contentIds=[];
  let nextId=3;
  for(let i=0;i<pages.length;i++){
    imgIds.push(nextId++);
    contentIds.push(nextId++);
    pageIds.push(nextId++);
  }
  startObj(1);push('<< /Type /Catalog /Pages 2 0 R >>');endObj();
  startObj(2);push(`<< /Type /Pages /Count ${pages.length} /Kids [ ${pageIds.map(id=>id+' 0 R').join(' ')} ] >>`);endObj();
  for(let i=0;i<pages.length;i++){
    const pg=pages[i],imId=imgIds[i],ctId=contentIds[i],pgId=pageIds[i];
    startObj(imId);
    push(`<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.bytes.length} >>\nstream\n`);
    push(pg.bytes);
    push('\nendstream');
    endObj();
    const cs=`q ${pageWpt.toFixed(2)} 0 0 ${pageHpt.toFixed(2)} 0 0 cm /Im${i} Do Q`;
    const csBytes=enc.encode(cs);
    startObj(ctId);
    push(`<< /Length ${csBytes.length} >>\nstream\n`);
    push(csBytes);
    push('\nendstream');
    endObj();
    startObj(pgId);
    push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWpt.toFixed(2)} ${pageHpt.toFixed(2)}] /Resources << /XObject << /Im${i} ${imId} 0 R >> >> /Contents ${ctId} 0 R >>`);
    endObj();
  }
  const xrefOff=off;
  const total=nextId;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for(let id=1;id<total;id++){
    push(String(offsets[id]).padStart(10,'0')+' 00000 n \n');
  }
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xrefOff}\n%%EOF\n`);
  return new Blob(chunks,{type:'application/pdf'});
}
function getExportPrefs(){
  const d={defaultFormat:'pdf',includeCover:true,coverMode:'editorial',coverTitle:'',coverSubtitle:'',coverAuthor:'',coverPublisher:'',coverTemplate:'emerald-gold',coverBg:'#155f52',coverAccent:'#0c3730',coverGold:'#d8b770',coverTextColor:'#fff8ea',coverOverlayOpacity:0.42,coverOrnament:'arabesque',paperTemplate:'ivory',paperBg:'#fdfaf3',paperInk:'#1d2623',paperAccent:'#155f52',paperBorder:'double',paperFont:'AmiriLocal',paperFontSize:32,paperLineHeight:1.88,paperMargin:92,pageSize:'A4',imageFormat:'png',imageScale:2,includeFootnotes:true,includeHeader:true,includeFooter:true,includePageNumbers:true,includeAttribution:true,includeMetadata:true,includeTocSummary:false,shareWatermark:'مكتبتنا',copyIncludeCitation:true,copyIncludeTitle:true,copyIncludePage:true,shareMode:'text'};
  try{return Object.assign(d,window.ALB_EXPORT_SETTINGS?.get?.()||{});}catch(_){return d;}
}
function getExportPageDims(pageSize){
  const map={A4:[1190,1684],A5:[840,1190],B5:[998,1414],Letter:[1224,1584]};
  return map[pageSize]||map.A4;
}
function resolveExportFont(name){
  if(window.MaktabatunaFonts?.resolveCssStack) return window.MaktabatunaFonts.resolveCssStack(name, 'AmiriLocal, "CairoLocal", serif');
  if(name==='CairoLocal')return 'CairoLocal, AmiriLocal, sans-serif';
  if(name==='NaskhLocal')return 'NaskhLocal, AmiriLocal, serif';
  return 'AmiriLocal, "CairoLocal", serif';
}
async function ensureExportFonts(){
  try{
    const es=getExportPrefs();
    if(es?.paperFont&&window.MaktabatunaFonts?.ensureFontLoaded){
      await window.MaktabatunaFonts.ensureFontLoaded(es.paperFont);
    }
    if(document.fonts?.load){
      await Promise.allSettled([
        document.fonts.load('32px AmiriLocal'),
        document.fonts.load('25px AmiriLocal'),
        document.fonts.load('700 66px AmiriLocal'),
        document.fonts.load('32px CairoLocal'),
        document.fonts.load('700 34px CairoLocal'),
        document.fonts.load('600 22px CairoLocal'),
        document.fonts.load('32px NaskhLocal')
      ]);
    }
    await document.fonts?.ready;
  }catch(_){}
}
function wrapRtlCanvas(ctx,text,font,maxW){
  ctx.font=font;
  const out=[];
  const norm=String(text||'').replace(/\r\n?/g,'\n');
  for(const rawPara of norm.split('\n')){
    const words=rawPara.trim().split(/\s+/).filter(Boolean);
    if(!words.length){out.push('');continue}
    let line='';
    for(const w of words){
      const cand=line?line+' '+w:w;
      if(ctx.measureText(cand).width<=maxW)line=cand;
      else{
        if(line)out.push(line);
        if(ctx.measureText(w).width<=maxW){line=w;}
        else{
          let chunk='';
          for(const ch of Array.from(w)){
            if(chunk&&ctx.measureText(chunk+ch).width>maxW){out.push(chunk);chunk=ch;}
            else chunk+=ch;
          }
          line=chunk;
        }
      }
    }
    if(line)out.push(line);
  }
  return out;
}
function loadImgElement(src){
  return new Promise((res)=>{
    if(!src)return res(null);
    const img=new Image();
    img.onload=()=>res(img);
    img.onerror=()=>res(null);
    img.src=src;
  });
}
function drawExportCoverCanvas(ctx,W,H,m,pageCount,es,customImg,fontBody,fontUI){
  let bg=es.coverBg||'#155f52',acc=es.coverAccent||'#0c3730',gold=es.coverGold||'#d8b770',tx=es.coverTextColor||'#fff8ea';
  if(es.coverMode==='book'){
    try{
      const sKey=window.ALB_DESIGN_REGISTRY?.STORAGE_KEY||'abl-design-v3';
      const saved=JSON.parse(localStorage.getItem(sKey)||'null')?.covers?.[m.key];
      if(saved?.a)bg=saved.a;if(saved?.b)acc=saved.b;if(saved?.g)gold=saved.g;tx='#fff8ea';
    }catch(_){}
  }
  const grad=ctx.createLinearGradient(0,0,W,H);
  grad.addColorStop(0,bg);grad.addColorStop(1,acc);
  ctx.fillStyle=grad;ctx.fillRect(0,0,W,H);

  if(es.coverMode==='custom'&&customImg){
    const iw=customImg.naturalWidth||customImg.width,ih=customImg.naturalHeight||customImg.height;
    if(iw&&ih){
      const sc=Math.max(W/iw,H/ih),dw=iw*sc,dh=ih*sc;
      ctx.drawImage(customImg,(W-dw)/2,(H-dh)/2,dw,dh);
    }
    const ov=Math.max(0,Math.min(0.9,Number(es.coverOverlayOpacity)||0));
    if(ov>0){ctx.fillStyle=`rgba(0,0,0,${ov})`;ctx.fillRect(0,0,W,H);}
  }else if(es.coverOrnament&&es.coverOrnament!=='none'){
    ctx.save();
    ctx.strokeStyle=gold;ctx.globalAlpha=0.14;ctx.lineWidth=1.5;
    const step=110;
    for(let x=-step;x<W+step;x+=step){
      for(let y=-step;y<H+step;y+=step){
        ctx.beginPath();ctx.moveTo(x+step/2,y+12);ctx.lineTo(x+step-12,y+step/2);ctx.lineTo(x+step/2,y+step-12);ctx.lineTo(x+12,y+step/2);ctx.closePath();ctx.stroke();
      }
    }
    ctx.restore();
  }

  if(es.coverTemplate!=='minimal-modern'){
    ctx.strokeStyle=gold;ctx.lineWidth=8;ctx.strokeRect(52,52,W-104,H-104);
    ctx.lineWidth=2.5;ctx.globalAlpha=0.78;ctx.strokeRect(70,70,W-140,H-140);ctx.globalAlpha=1;
  }else{
    ctx.fillStyle=gold;ctx.fillRect(W-86,70,12,H-140);
  }
  const padX=110,CW=W-padX*2;
  ctx.direction='rtl';ctx.textAlign='center';
  const brand=es.includeAttribution?(es.shareWatermark||'مكتبتنا'):'';
  if(brand){ctx.fillStyle=gold;ctx.font=`700 ${Math.round(W*0.03)}px ${fontUI}`;ctx.fillText(brand,W/2,Math.round(H*0.14));}
  const title=(es.coverTitle||'').trim()||bookTitle(m);
  const tSize=Math.round(W*(title.length>55?0.046:0.056));
  const tLines=wrapRtlCanvas(ctx,title,`700 ${tSize}px ${fontBody}`,CW);
  let cy=Math.round(H*0.36);
  ctx.fillStyle=tx;
  for(const l of tLines.slice(0,5)){ctx.fillText(l,W/2,cy);cy+=Math.round(tSize*1.45);}
  const sub=(es.coverSubtitle||'').trim();
  if(sub){
    ctx.fillStyle=gold;ctx.font=`600 ${Math.round(W*0.026)}px ${fontUI}`;
    for(const l of wrapRtlCanvas(ctx,sub,`600 ${Math.round(W*0.026)}px ${fontUI}`,CW).slice(0,2)){ctx.fillText(l,W/2,cy+18);cy+=Math.round(W*0.04);}
  }
  if(es.includeMetadata){
    const auth=(es.coverAuthor||'').trim()||authorLine(m);
    if(auth){ctx.fillStyle=tx;ctx.globalAlpha=0.92;ctx.font=`600 ${Math.round(W*0.03)}px ${fontUI}`;ctx.fillText(auth,W/2,Math.min(H-260,cy+68));ctx.globalAlpha=1;}
    const pub=(es.coverPublisher||'').trim()||[m.publisher,m.print_year].filter(Boolean).join(' · ');
    ctx.fillStyle=tx;ctx.globalAlpha=0.78;ctx.font=`500 ${Math.round(W*0.022)}px ${fontUI}`;
    if(pub)ctx.fillText(pub,W/2,H-175);
    ctx.fillText(`عدد الصفحات المصدّرة: ${fmt(pageCount)}`,W/2,H-128);
    ctx.globalAlpha=1;
  }
}
function drawPaperChrome(ctx,W,H,M,m,rec,sub,pageNum,es,fontUI){
  const bg=es.paperBg||'#fdfaf3',ink=es.paperInk||'#1d2623',acc=es.paperAccent||'#155f52';
  ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
  if(es.paperBorder==='double'){
    ctx.strokeStyle=acc;ctx.lineWidth=4;ctx.strokeRect(28,28,W-56,H-56);
    ctx.lineWidth=1.5;ctx.globalAlpha=0.65;ctx.strokeRect(38,38,W-76,H-76);ctx.globalAlpha=1;
  }else if(es.paperBorder==='single'){
    ctx.strokeStyle=acc;ctx.lineWidth=2;ctx.strokeRect(32,32,W-64,H-64);
  }else if(es.paperBorder==='ornate'){
    ctx.strokeStyle=acc;ctx.lineWidth=3.5;ctx.strokeRect(28,28,W-56,H-56);
    ctx.lineWidth=1.2;ctx.globalAlpha=0.55;ctx.strokeRect(40,40,W-80,H-80);ctx.globalAlpha=1;
    const corners=[[28,28],[W-42,28],[28,H-42],[W-42,H-42]];
    ctx.fillStyle=acc;corners.forEach(([x,y])=>ctx.fillRect(x,y,14,14));
  }
  ctx.direction='rtl';
  if(es.includeHeader){
    ctx.fillStyle=ink;ctx.globalAlpha=0.62;ctx.font=`600 ${Math.round(W*0.0185)}px ${fontUI}`;
    ctx.textAlign='right';ctx.fillText(bookTitle(m).slice(0,55),W-M,Math.max(66,Math.round(M*0.78)));
    ctx.textAlign='left';ctx.fillText(`ص ${rec.label||rec.page}`+(sub?` (${sub+1})`:''),M,Math.max(66,Math.round(M*0.78)));
    ctx.globalAlpha=0.28;ctx.strokeStyle=acc;ctx.lineWidth=1.8;ctx.beginPath();ctx.moveTo(M,Math.max(84,Math.round(M*0.95)));ctx.lineTo(W-M,Math.max(84,Math.round(M*0.95)));ctx.stroke();ctx.globalAlpha=1;
  }
  if(es.includeFooter||es.includePageNumbers||es.includeAttribution){
    const fy=H-Math.max(58,Math.round(M*0.64));
    ctx.globalAlpha=0.24;ctx.strokeStyle=acc;ctx.lineWidth=1.4;ctx.beginPath();ctx.moveTo(M,fy-30);ctx.lineTo(W-M,fy-30);ctx.stroke();
    ctx.globalAlpha=0.62;ctx.fillStyle=ink;ctx.font=`600 ${Math.round(W*0.018)}px ${fontUI}`;
    if(es.includePageNumbers){ctx.textAlign='center';ctx.fillText(`${fmt(pageNum)}`,W/2,fy);}
    if(es.includeAttribution&&(es.shareWatermark||'').trim()){ctx.textAlign='right';ctx.fillText(es.shareWatermark.trim(),W-M,fy);}
    if(es.includeFooter){ctx.textAlign='left';ctx.fillText(authorLine(m).slice(0,36),M,fy);}
    ctx.globalAlpha=1;
  }
}
function layoutPageRows(ctx,rec,includeFn,bFont,fFont,CW){
  const parsed=window.MaktabatunaFootnotes?.splitPlainTextForExport?.(String(rec.text||''));
  const mainText=parsed?parsed.bodyText:String(rec.text||'');
  const fnText=(parsed&&includeFn&&parsed.fnText)?parsed.fnText:'';
  const mainLines=wrapRtlCanvas(ctx,mainText,bFont,CW);
  const fnLines=fnText?wrapRtlCanvas(ctx,fnText,fFont,CW):[];
  const rows=[];
  mainLines.forEach(t=>rows.push({t,fn:false}));
  if(fnLines.length){rows.push({sep:true});fnLines.forEach(t=>rows.push({t,fn:true}));}
  return rows;
}
async function renderArabicBookToPdf(m,pageList,includeFn){
  const es=getExportPrefs();
  const [W,H]=getExportPageDims(es.pageSize);
  const M=Math.max(48,Math.min(160,Math.round((Number(es.paperMargin)||92)*(W/1190))));
  const CW=W-M*2,TOP=Math.max(106,Math.round(M*1.25)),BOT=H-Math.max(96,Math.round(M*1.12));
  const cv=document.createElement('canvas');cv.width=W;cv.height=H;
  const ctx=cv.getContext('2d');
  const fontBody=resolveExportFont(es.paperFont);
  const fontUI='CairoLocal, AmiriLocal, sans-serif';
  await ensureExportFonts();
  const jpgPages=[];
  const snap=()=>{
    const du=cv.toDataURL('image/jpeg',0.88);
    const bin=atob(du.split(',')[1]);
    const bytes=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
    jpgPages.push({w:W,h:H,bytes});
  };
  if(es.includeCover!==false&&es.coverMode!=='none'){
    const customSrc=es.coverMode==='custom'?await window.ALB_EXPORT_SETTINGS?.getCoverImage?.():'';
    const customImg=customSrc?await loadImgElement(customSrc):null;
    drawExportCoverCanvas(ctx,W,H,m,pageList.length,es,customImg,fontBody,fontUI);
    snap();
  }
  const bSize=Math.max(20,Math.min(48,Math.round((Number(es.paperFontSize)||32)*(W/1190))));
  const bLH=Math.round(bSize*(Number(es.paperLineHeight)||1.88));
  const fSize=Math.max(16,Math.round(bSize*0.78));
  const fLH=Math.round(fSize*1.76);
  const bFont=`${bSize}px ${fontBody}`,fFont=`${fSize}px ${fontBody}`;
  const useFn=typeof includeFn==='boolean'?includeFn:es.includeFootnotes!==false;
  const ink=es.paperInk||'#1d2623',acc=es.paperAccent||'#155f52';
  for(let idx=0;idx<pageList.length;idx++){
    if(idx>0&&idx%20===0)await new Promise(r=>setTimeout(r,0));
    const rec=pageList[idx];
    const rows=layoutPageRows(ctx,rec,useFn,bFont,fFont,CW);
    let ri=0,sub=0;
    while(ri<rows.length||(ri===0&&rows.length===0)){
      drawPaperChrome(ctx,W,H,M,m,rec,sub,jpgPages.length+(es.includeCover!==false&&es.coverMode!=='none'?0:1),es,fontUI);
      let y=TOP+Math.round(bSize*0.85);
      if(!rows.length){ctx.textAlign='center';ctx.fillStyle=ink;ctx.globalAlpha=0.5;ctx.font=bFont;ctx.fillText('— صفحة فارغة —',W/2,H/2);ctx.globalAlpha=1;ri=1;}
      while(ri<rows.length){
        const r=rows[ri];
        if(r.sep){
          if(y+68>BOT)break;
          y+=20;ctx.strokeStyle=acc;ctx.globalAlpha=0.55;ctx.lineWidth=1.8;ctx.beginPath();ctx.moveTo(W-M,y);ctx.lineTo(W-M-CW*0.36,y);ctx.stroke();ctx.globalAlpha=1;y+=44;
          ri++;continue;
        }
        const lh=r.fn?fLH:bLH;
        if(y+lh>BOT)break;
        ctx.textAlign='right';ctx.fillStyle=ink;ctx.globalAlpha=r.fn?0.8:1;ctx.font=r.fn?fFont:bFont;
        ctx.fillText(r.t,W-M,y);ctx.globalAlpha=1;
        y+=lh;ri++;
      }
      snap();sub++;
    }
  }
  return packJpegsToPdf(jpgPages);
}
async function renderPageToImage(m,rec,format,opts){
  const es=Object.assign({},getExportPrefs(),opts||{});
  const fmtOut=(format||es.imageFormat||'png').toLowerCase()==='jpg'?'jpg':'png';
  const scale=[1,2,3].includes(Number(es.imageScale))?Number(es.imageScale):2;
  const [BW,BH]=getExportPageDims(es.pageSize);
  const M=Math.max(48,Math.min(160,Math.round((Number(es.paperMargin)||92)*(BW/1190))));
  const CW=BW-M*2,TOP=Math.max(106,Math.round(M*1.25)),BOT=BH-Math.max(96,Math.round(M*1.12));
  const fontBody=resolveExportFont(es.paperFont);
  const fontUI='CairoLocal, AmiriLocal, sans-serif';
  await ensureExportFonts();
  const bSize=Math.max(20,Math.min(48,Math.round((Number(es.paperFontSize)||32)*(BW/1190))));
  const bLH=Math.round(bSize*(Number(es.paperLineHeight)||1.88));
  const fSize=Math.max(16,Math.round(bSize*0.78));
  const fLH=Math.round(fSize*1.76);
  const bFont=`${bSize}px ${fontBody}`,fFont=`${fSize}px ${fontBody}`;
  const tmp=document.createElement('canvas');tmp.width=BW;tmp.height=BH;
  const tctx=tmp.getContext('2d');
  const useFn=es.includeFootnotes!==false&&window.MaktabatunaFootnotes?.getPrefs?.().fnPrint!==0;
  const rows=layoutPageRows(tctx,rec,useFn,bFont,fFont,CW);
  // Auto-grow height gracefully so full Arabic page + footnotes fit cleanly in a single high-res image
  let contentH=0;
  for(const r of rows) contentH+=r.sep?64:(r.fn?fLH:bLH);
  const neededH=TOP+Math.round(bSize*1.1)+contentH+Math.max(104,Math.round(M*1.2));
  const H=Math.max(BH,Math.min(BH*2.8,neededH));
  const cv=document.createElement('canvas');
  cv.width=Math.round(BW*scale);cv.height=Math.round(H*scale);
  const ctx=cv.getContext('2d');
  ctx.scale(scale,scale);
  drawPaperChrome(ctx,BW,H,M,m,rec,0,rec.page||1,es,fontUI);
  let y=TOP+Math.round(bSize*0.85);
  const ink=es.paperInk||'#1d2623',acc=es.paperAccent||'#155f52';
  for(const r of rows){
    if(r.sep){
      y+=20;ctx.strokeStyle=acc;ctx.globalAlpha=0.55;ctx.lineWidth=1.8;ctx.beginPath();ctx.moveTo(BW-M,y);ctx.lineTo(BW-M-CW*0.36,y);ctx.stroke();ctx.globalAlpha=1;y+=44;
      continue;
    }
    const lh=r.fn?fLH:bLH;
    if(y+lh>H-80)break;
    ctx.textAlign='right';ctx.fillStyle=ink;ctx.globalAlpha=r.fn?0.8:1;ctx.font=r.fn?fFont:bFont;
    ctx.fillText(r.t,BW-M,y);ctx.globalAlpha=1;
    y+=lh;
  }
  const mime=fmtOut==='jpg'?'image/jpeg':'image/png';
  return new Promise((res,rej)=>cv.toBlob(b=>b?res(b):rej(new Error('تعذر توليد الصورة')),mime,fmtOut==='jpg'?0.92:1));
}
async function renderShareQuoteCard(text,m,page){
  const es=getExportPrefs();
  const W=1080,H=1350,M=96,CW=W-M*2;
  const cv=document.createElement('canvas');cv.width=W;cv.height=H;
  const ctx=cv.getContext('2d');
  const fontBody=resolveExportFont(es.paperFont);
  const fontUI='CairoLocal, AmiriLocal, sans-serif';
  await ensureExportFonts();
  const bg=es.paperBg||'#fdfaf3',ink=es.paperInk||'#1d2623',acc=es.paperAccent||'#155f52';
  ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
  ctx.strokeStyle=acc;ctx.lineWidth=5;ctx.strokeRect(40,40,W-80,H-80);
  ctx.lineWidth=1.5;ctx.globalAlpha=0.55;ctx.strokeRect(54,54,W-108,H-108);ctx.globalAlpha=1;
  ctx.direction='rtl';ctx.textAlign='center';
  ctx.fillStyle=acc;ctx.font=`700 84px ${fontBody}`;ctx.fillText('«»',W/2,175);
  const clean=String(text||'').replace(/\s+/g,' ').trim().slice(0,900);
  const qSize=clean.length>320?32:clean.length>180?38:44;
  const lines=wrapRtlCanvas(ctx,clean,`600 ${qSize}px ${fontBody}`,CW);
  const lh=Math.round(qSize*1.85);
  let y=Math.max(255,Math.round((H-lines.slice(0,14).length*lh)/2));
  ctx.fillStyle=ink;
  for(const l of lines.slice(0,14)){ctx.fillText(l,W/2,y);y+=lh;}
  ctx.strokeStyle=acc;ctx.globalAlpha=0.45;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(W/2-120,H-230);ctx.lineTo(W/2+120,H-230);ctx.stroke();ctx.globalAlpha=1;
  ctx.fillStyle=ink;ctx.font=`700 28px ${fontUI}`;ctx.fillText(bookTitle(m).slice(0,60),W/2,H-172);
  ctx.fillStyle=ink;ctx.globalAlpha=0.72;ctx.font=`500 23px ${fontUI}`;
  const meta=[authorLine(m),`ص ${page}`].filter(Boolean).join(' · ');
  ctx.fillText(meta,W/2,H-130);
  if(es.includeAttribution&&(es.shareWatermark||'').trim()){ctx.fillStyle=acc;ctx.globalAlpha=0.9;ctx.font=`700 22px ${fontUI}`;ctx.fillText(es.shareWatermark.trim(),W/2,H-82);}
  return new Promise((res,rej)=>cv.toBlob(b=>b?res(b):rej(new Error('تعذر توليد بطاقة المشاركة')),'image/png',1));
}
function buildWordDocHtml(m,pageList,tocList,es){
  const cfg=es||{};
  const hEsc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const bg=cfg.paperBg||'#fdfaf3',ink=cfg.paperInk||'#1d2623',acc=cfg.paperAccent||'#155f52';
  const title=String(cfg.coverTitle||'').trim()||bookTitle(m);
  const author=String(cfg.coverAuthor||'').trim()||authorLine(m);
  const pub=String(cfg.coverPublisher||'').trim()||[m.publisher,m.print_year].filter(Boolean).join(' · ');
  const parts=[];
  if(cfg.includeCover!==false&&cfg.coverMode!=='none'){
    parts.push(`<div style="text-align:center;padding:80pt 36pt;border:3pt double ${hEsc(acc)};background:${hEsc(cfg.coverBg||'#155f52')};color:${hEsc(cfg.coverTextColor||'#fff8ea')};page-break-after:always">
      ${cfg.includeAttribution!==false?`<p style="font-size:14pt;color:${hEsc(cfg.coverGold||'#d8b770')};margin-bottom:48pt">${hEsc(cfg.shareWatermark||'مكتبتنا')}</p>`:''}
      <h1 style="font-size:28pt;margin:0 0 18pt">${hEsc(title)}</h1>
      ${cfg.coverSubtitle?`<p style="font-size:15pt;color:${hEsc(cfg.coverGold||'#d8b770')};margin:0 0 24pt">${hEsc(cfg.coverSubtitle)}</p>`:''}
      ${author?`<p style="font-size:16pt;margin:32pt 0 8pt">${hEsc(author)}</p>`:''}
      ${cfg.includeMetadata!==false&&pub?`<p style="font-size:12pt;margin:6pt 0">${hEsc(pub)}</p>`:''}
      <p style="font-size:11pt;margin-top:42pt">عدد الصفحات: ${fmt(pageList.length)}</p>
    </div>`);
  }
  if(cfg.includeTocSummary&&Array.isArray(tocList)&&tocList.length){
    parts.push(`<div style="page-break-after:always"><h2>ملخص الفهرس</h2><ul>${tocList.slice(0,200).map(t=>`<li>${hEsc(t.t||t.title||'')} — ص ${hEsc(t.p||t.page||'')}</li>`).join('')}</ul></div>`);
  }
  const useFn=cfg.includeFootnotes!==false;
  for(const r of pageList){
    const parsed=globalThis.MaktabatunaFootnotes?.splitPlainTextForExport?.(String(r.text||''));
    const bodyText=parsed?parsed.bodyText:String(r.text||'');
    const fnText=(parsed&&useFn&&parsed.fnText)?parsed.fnText:'';
    const bodyHtml=bodyText.split(/\n{2,}/).map(p=>`<p>${hEsc(p).replace(/\n/g,'<br>')}</p>`).join('');
    const fnHtml=fnText?`<hr style="width:35%;margin:16pt 0 6pt;border-top:1pt solid ${hEsc(acc)}"><div style="font-size:10.5pt;color:#444">${fnText.split(/\n+/).filter(Boolean).map(l=>`<p style="margin:2pt 0">${hEsc(l)}</p>`).join('')}</div>`:'';
    parts.push(`<div style="page-break-after:always">
      ${cfg.includeHeader!==false?`<p style="font-size:10pt;color:#666;border-bottom:1pt solid ${hEsc(acc)};padding-bottom:4pt">${hEsc(title)} — ص ${hEsc(r.label||r.page)}</p>`:''}
      ${bodyHtml}${fnHtml}
      ${cfg.includeAttribution!==false?`<p style="font-size:9pt;color:#777;text-align:center;margin-top:18pt">${hEsc(cfg.shareWatermark||'مكتبتنا')}${cfg.includePageNumbers!==false?' · '+hEsc(r.label||r.page):''}</p>`:''}
    </div>`);
  }
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40" lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${hEsc(title)}</title><style>body{direction:rtl;text-align:right;font-family:"Amiri","Traditional Arabic","Arial",serif;font-size:14pt;line-height:1.85;background:${hEsc(bg)};color:${hEsc(ink)}}h1,h2{text-align:center}</style></head><body>${parts.join('\n')}</body></html>`;
}
async function exportBook(format){if(!S.cur)return toast('افتح كتاباً أولاً');const c=S.cur,m=c.m,title=bookTitle(m).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,80)||'كتاب';const es=getExportPrefs();try{
  if(format==='txt'){downloadBlob(new Blob([textBook()],{type:'text/plain;charset=utf-8'}),title+'.txt');return}
  if(format==='png'||format==='jpg'){
    const rec=c.pages?.by?.get(c.page);if(!rec)return toast('لا صفحة حالية للتصدير');
    toast('جارٍ تجهيز صورة الصفحة عالية الدقة…');
    const blob=await renderPageToImage(m,rec,format,es);
    downloadBlob(blob,`${title}_ص${c.page||1}.${format}`);
    toast(`تم تنزيل صورة الصفحة (${format.toUpperCase()}) بنجاح`);
    return;
  }
  if(format==='doc'){
    toast('جارٍ إنشاء ملف Word (.doc)…');
    const docHtml=buildWordDocHtml(m,c.pages.list,c.toc||[],es);
    downloadBlob(new Blob(['\uFEFF'+docHtml],{type:'application/msword;charset=utf-8'}),title+'.doc');
    toast('تم تنزيل ملف Word بنجاح');
    return;
  }
  if(format==='pdf-page'||format==='pdf'){
    const includeFn=es.includeFootnotes!==false&&window.MaktabatunaFootnotes?.getPrefs?.().fnPrint!==0;
    const list=format==='pdf-page'?[c.pages?.by?.get(c.page)].filter(Boolean):c.pages.list;
    if(!list.length)return toast('لا صفحات متاحة للتصدير');
    if(format==='pdf'&&list.length>150){
      const go=await appConfirm('تصدير كتاب كبير بصيغة PDF',`يحتوي هذا الكتاب على ${fmt(list.length)} صفحة، وقد يستغرق إنشاء ملف PDF بعض الوقت ومساحة مؤقتة. يمكنك بدلاً من ذلك تصدير الصفحة الحالية أو صيغة EPUB/HTML/Word الأسرع. هل تريد المتابعة؟`,{ok:'إنشاء PDF',cancel:'إلغاء'});
      if(!go)return;
    }
    toast(format==='pdf-page'?'جارٍ إنشاء PDF للصفحة الحالية…':'جارٍ تجهيز الكتاب بصيغة PDF…');
    const blob=await renderArabicBookToPdf(m,list,includeFn);
    downloadBlob(blob,title+(format==='pdf-page'?'_ص'+(c.page||1):'')+'.pdf');
    toast('تم تنزيل ملف PDF بنجاح');
    return;
  }
  if(format==='html'){const includeFn=es.includeFootnotes!==false&&window.MaktabatunaFootnotes?.getPrefs?.().fnPrint!==0;const body=c.pages.list.map(r=>{const parsed=window.MaktabatunaFootnotes?.splitPlainTextForExport?.(String(r.text||''));if(parsed&&parsed.fnText){return `<section><h2>الصفحة ${xmlEsc(r.label||r.page)}</h2>${parsed.bodyText.split(/\n{2,}/).map(x=>`<p>${xmlEsc(x).replace(/\n/g,'<br>')}</p>`).join('')}${includeFn?`<hr class="fn-sep"><footer class="fn-export">${parsed.fnText.split(/\n+/).filter(Boolean).map(x=>`<p>${xmlEsc(x)}</p>`).join('')}</footer>`:''}</section>`}return `<section><h2>الصفحة ${xmlEsc(r.label||r.page)}</h2>${String(r.text||'').split(/\n{2,}/).map(x=>`<p>${xmlEsc(x).replace(/\n/g,'<br>')}</p>`).join('')}</section>`}).join('');const html=`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>${xmlEsc(bookTitle(m))}</title><style>body{max-width:850px;margin:2em auto;padding:1em;font:20px/2 Amiri,serif;background:${xmlEsc(es.paperBg||'#fff')};color:${xmlEsc(es.paperInk||'#111')}}h1,h2{text-align:center}section{page-break-after:always}.fn-sep{width:35%;margin:1.5em 0 .6em;border:0;border-top:1px solid #999}.fn-export{font-size:.82em;line-height:1.8;color:#444}.fn-export p{margin:.2em 0}</style><h1>${xmlEsc(bookTitle(m))}</h1><p>${xmlEsc(authorLine(m))}</p>${body}</html>`;downloadBlob(new Blob([html],{type:'text/html;charset=utf-8'}),title+'.html');return}
  if(format!=='epub')return;
  const pages=c.pages.list, items=pages.map((r,i)=>({id:'p'+(i+1),file:'p'+String(i+1).padStart(5,'0')+'.xhtml',page:r}));
  const manifest=items.map(x=>`<item id="${x.id}" href="pages/${x.file}" media-type="application/xhtml+xml"/>`).join(''),spine=items.map(x=>`<itemref idref="${x.id}"/>`).join(''),nav=items.map(x=>`<li><a href="pages/${x.file}">الصفحة ${xmlEsc(x.page.label||x.page.page)}</a></li>`).join('');
  const files=[{name:'mimetype',data:'application/epub+zip'},{name:'META-INF/container.xml',data:'<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'},{name:'EPUB/package.opf',data:`<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="ar"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">abl-local:${xmlEsc(c.key)}</dc:identifier><dc:title>${xmlEsc(bookTitle(m))}</dc:title><dc:language>ar</dc:language>${authorLine(m)?`<dc:creator>${xmlEsc(authorLine(m))}</dc:creator>`:''}</metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/>${manifest}</manifest><spine page-progression-direction="rtl">${spine}</spine></package>`},{name:'EPUB/nav.xhtml',data:`<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ar" lang="ar" dir="rtl"><head><title>فهرس ${xmlEsc(bookTitle(m))}</title></head><body><nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><h1>الفهرس</h1><ol>${nav}</ol></nav></body></html>`},{name:'EPUB/style.css',data:'body{direction:rtl;text-align:justify;font-family:serif;line-height:2}h1,h2{text-align:center}p{white-space:pre-wrap}'}];
  for(const x of items){const ps=String(x.page.text||'').split(/\n{2,}/).map(v=>v.trim()).filter(Boolean).map(v=>`<p>${xmlEsc(v).replace(/\n/g,'<br/>')}</p>`).join('');files.push({name:'EPUB/pages/'+x.file,data:`<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ar" lang="ar" dir="rtl"><head><title>الصفحة ${xmlEsc(x.page.label||x.page.page)}</title><link rel="stylesheet" href="../style.css"/></head><body><h1>الصفحة ${xmlEsc(x.page.label||x.page.page)}</h1>${ps}</body></html>`})}
  const bytes=zip32(files);downloadBlob(new Blob([bytes],{type:'application/epub+zip'}),title+'.epub');toast(`تم تجهيز الكتاب بصيغة EPUB (${fmt(pages.length)} صفحة)`)
}catch(e){toast('تعذر تجهيز التنزيل: '+e.message)}}
async function updateReaderBtns(){
  const c=S.cur; if(!c) return;
  const isFav=S.favs.has(c.key); const favBtn=$('#rFav');
  if(favBtn){favBtn.textContent=isFav?'مفضلة':'تفضيل'; favBtn.classList.toggle('is-active',isFav); favBtn.classList.toggle('lit',isFav); favBtn.setAttribute('aria-pressed',String(isFav));}
  const bm=S.bookmarks.find(b=>b.bookKey===c.key&&b.page===c.page); const bmBtn=$('#rBm');
  if(bmBtn){bmBtn.textContent=bm?'معلّمة':'علامة'; bmBtn.classList.toggle('is-active',!!bm); bmBtn.classList.toggle('lit',!!bm); bmBtn.setAttribute('aria-pressed',String(!!bm));}
}
let bmBusy=false;
async function toggleBookmark(){
  const c=S.cur; if(!c||bmBusy) return;
  bmBusy=true;
  const prev=S.bookmarks.slice();
  try{
    const ex=S.bookmarks.find(b=>b.bookKey===c.key&&b.page===c.page);
    if(ex){
      S.bookmarks=S.bookmarks.filter(b=>b!==ex);
      await delRec('bookmarks',ex.id);
      toast('أُزيلت العلامة');
    }else{
      const rec=c.pages?.by?.get?.(c.page);
      const b={id:uid(),bookKey:c.key,page:c.page,label:rec?rec.label:c.page,note:'',collection:'',ts:Date.now(),title:bookTitle(c.m),ctx:rec?rec.path_start||'':''};
      S.bookmarks.push(b);
      await putRec('bookmarks',b);
      toast('حُفظت العلامة');
    }
    const rwrap=$('#rwrap'),hub=$('#readerHub');
    if(rwrap&&$('#v-reader')?.classList.contains('on')){rwrap.style.display='block';if($('#noBook'))$('#noBook').style.display='none';if(hub)hub.hidden=true;}
    window.syncReadingBookClass?.();
    updateReaderBtns();
    await renderPageNotes();
  }catch(err){
    S.bookmarks=prev;
    updateReaderBtns();
    toast('تعذر حفظ العلامة: '+(err?.message||'خطأ في التخزين'));
  }finally{
    bmBusy=false;
  }
}
/* ---------- التمييز والملاحظات ---------- */
let HL=[];
const textNodes=root=>{const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement?.closest('[data-fn-ui="1"]')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT}),a=[]; while(w.nextNode()) a.push(w.currentNode); return a};
async function applyUserHighlights(body=$('#pageBody'),page=S.cur?.page,bookKey=S.cur?.key){
  if(!bookKey||!body)return;
  const rows=(await C.reqP(store('highlights').index('bookKey').getAll(bookKey))).filter(h=>h.page===page);
  HL=rows;
  if(!rows.length)return;
  // Sort safely by start ascending, ignore invalid offsets, avoid throwing on overlaps
  const ordered=rows.filter(h=>Number.isFinite(+h.start)&&Number.isFinite(+h.end)&&+h.end>+h.start).sort((a,b)=>a.start-b.start||b.end-a.end);
  for(const h of ordered){
    let pos=0;
    const nodes=textNodes(body);
    for(const n of nodes){
      const len=n.nodeValue.length;
      if(!len)continue;
      const a=Math.max(+h.start,pos), b=Math.min(+h.end,pos+len);
      if(a<b&&!n.parentElement?.closest('.uhl')){
        try{
          const mid=n.splitText(a-pos);
          if(b-a<mid.nodeValue.length)mid.splitText(b-a);
          const sp=document.createElement('span');
          sp.className='uhl c'+h.color;
          sp.dataset.id=h.id;
          sp.title=h.note||'';
          mid.parentNode.replaceChild(sp,mid);
          sp.appendChild(mid);
        }catch(_){}
      }
      pos+=len;
      if(pos>=+h.end)break;
    }
  }
}
function selTextLengthUpTo(body,endNode,endOffset){
  const w=document.createTreeWalker(body,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement?.closest('[data-fn-ui="1"]')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
  let total=0,n;
  while((n=w.nextNode())){
    if(n===endNode){total+=endOffset;break;}
    total+=n.nodeValue.length;
  }
  return total;
}
function selInfo(){
  const s=getSelection(); if(!s||s.isCollapsed||!s.rangeCount||!S.cur) return null;
  const r=s.getRangeAt(0);
  const anc=r.commonAncestorContainer.nodeType===1?r.commonAncestorContainer:r.commonAncestorContainer.parentElement;
  if(!anc||anc.closest('[data-fn-ui="1"]')) return null;
  const pageHost=anc.closest?.('.contPage');
  const body=pageHost?pageHost.querySelector('.contContent'):$('#pageBody');
  if(!body||!body.contains(r.commonAncestorContainer)) return null;
  const text=r.toString(); if(!text.trim()) return null;
  let start=0;
  try{
    if(r.startContainer.nodeType===3){
      start=selTextLengthUpTo(body,r.startContainer,r.startOffset);
    }else{
      const pre=document.createRange(); pre.selectNodeContents(body); pre.setEnd(r.startContainer,r.startOffset);
      start=pre.toString().length;
    }
  }catch(_){
    return null;
  }
  const info={start,end:start+text.length,text,page:pageHost?+pageHost.dataset.page:S.cur.page,key:S.cur.key};
  savedSelection=info; return info;
}
function activeSelection(){const now=selInfo();return now||savedSelection}
async function addHighlight(color,note='',collection=''){
  const si=activeSelection(); if(!si||!S.cur||si.key!==S.cur.key) return toast('حدّد نصاً من صفحة الكتاب أولاً');
  const c=S.cur, rec=c.pages.by.get(si.page);
  const h={id:uid(),bookKey:c.key,page:si.page,label:rec?rec.label:si.page,start:si.start,end:si.end,text:si.text.replace(/\s+/g,' ').trim(),color,note:note||'',ts:Date.now(),title:bookTitle(c.m),collection};
  await putRec('highlights',h); window.MaktabatunaHome?.invalidateHighlights?.(); getSelection().removeAllRanges(); savedSelection=null; $('#selbar').classList.remove('on'); if(window.refreshCurrentReaderPage) await window.refreshCurrentReaderPage(si.page); else await goPage(c.page,{keepScroll:true,hl:false}); toast('حُفظ التمييز');
}
function closeReaderPopovers(){
  const t=document.getElementById('tools'),m=document.getElementById('more');
  t?.classList.remove('on');
  if(m){m.classList.remove('on');m.style.removeProperty('display');}
  document.querySelectorAll('#v-reader .pager [aria-expanded="true"]').forEach(b=>b.setAttribute('aria-expanded','false'));
  window.openRS?.(0);
  window.MaktabatunaFootnotes?.closeSheet?.();
  if(typeof window.__closeBookMenu==='function') window.__closeBookMenu();
  else document.querySelectorAll('.book-menu-pop').forEach(x=>x.remove());
  window.closeBookTocSheet?.();
  window.__closeLibPopovers?.();
  window.__closeSelectMenu?.();
  window.syncOverlayState?.();
}
window.closeReaderPopovers=closeReaderPopovers;
function askDialog(title,bodyHTML,{del=false,ok='حفظ',cancel='إلغاء',hideCancel=false,danger=false}={}){
  closeReaderPopovers();
  return new Promise(res=>{
    const d=$('#dlg');
    if(!d)return res(null);
    let settled=false;
    const finish=v=>{if(settled)return;settled=true;d.onclose=null;d.oncancel=null;d.onclick=null;if(d.open)d.close();window.syncOverlayState?.();res(v);};
    d.onclose=null;d.oncancel=null;d.onclick=null;
    if(d.open)d.close();
    $('#dlgT').textContent=title||'';
    $('#dlgB').innerHTML=bodyHTML||'';
    const delBtn=$('#dlgDel'),okBtn=$('#dlgOk'),cancelBtn=$('#dlgCancel'),closeX=$('#dlgClose');
    if(delBtn){delBtn.style.display=del?'':'none';delBtn.onclick=e=>{e.preventDefault();finish('del')};}
    if(okBtn){okBtn.textContent=ok;okBtn.classList.toggle('danger',!!danger);okBtn.classList.toggle('pri',!danger);}
    if(cancelBtn){cancelBtn.textContent=cancel;cancelBtn.style.display=hideCancel?'none':'';cancelBtn.onclick=e=>{e.preventDefault();finish(null)};}
    if(closeX){closeX.onclick=e=>{e.preventDefault();finish(null)};}
    d.oncancel=e=>{e.preventDefault();finish(null)};
    d.onclose=()=>{
      if(settled)return;
      if(d.returnValue==='ok'){
        finish({
          ta:$('#dlgB textarea')?.value,
          inp:[...d.querySelectorAll('#dlgB input,#dlgB select')].map(i=>i.value),
          col:d.querySelector('#dlgB .dot.on')?.dataset?.c
        });
      }else{
        finish(null);
      }
    };
    d.onclick=e=>{if(e.target===d)finish(null)};
    d.returnValue='';
    const dark=/dark/.test(document.documentElement.dataset.theme||'')||['midnight','charcoal','obsidian'].includes(document.documentElement.dataset.albTheme||'');
    d.style.colorScheme=dark?'dark':'light';
    d.showModal();
    window.syncOverlayState?.();
    setTimeout(()=>{const t=d.querySelector('#dlgB textarea,#dlgB input,#dlgB select');if(t)t.focus();},40);
  });
}
window.askDialog=askDialog;
async function appConfirm(title,message,{ok='تأكيد',cancel='إلغاء',danger=false}={}){
  const r=await askDialog(title,`<p class="dlg-msg">${esc(message)}</p>`,{ok,cancel,danger});
  return !!r;
}
window.appConfirm=appConfirm;
async function editHighlight(id){
  const h=await C.reqP(store('highlights').get(id)); if(!h) return;
  const r=await askDialog('تمييز / ملاحظة',`<p class="item"><span class="q">${esc(h.text)}</span></p><div class="row" style="margin:6px 0">${[0,1,2,3].map(i=>`<button type="button" class="dot c${i} ${h.color==i?'on':''}" data-c="${i}" onclick="this.parentNode.querySelectorAll('.dot').forEach(x=>x.classList.remove('on'));this.classList.add('on')" style="${h.color==i?'border-color:var(--acc)':''}"></button>`).join('')}</div><textarea placeholder="ملاحظتك…">${esc(h.note)}</textarea>`,{del:true});
  if(r==='del'){ await delRec('highlights',id); toast('حُذف التمييز') } else if(r){ h.note=r.ta||''; if(r.col!==undefined) h.color=+r.col; await putRec('highlights',h) } else return;
  window.MaktabatunaHome?.invalidateHighlights?.();
  if(S.cur){ if(window.refreshCurrentReaderPage) await window.refreshCurrentReaderPage(h.page||S.cur.page); else await goPage(S.cur.page,{keepScroll:true,hl:false}); } if($('#v-saved').classList.contains('on')) renderSaved();
}
async function renderPageNotes(){
  const c=S.cur; if(!c) return; const hs=(await C.reqP(store('highlights').index('bookKey').getAll(c.key))).filter(h=>h.page===c.page), bms=S.bookmarks.filter(b=>b.bookKey===c.key&&b.page===c.page);
  $('#pgNotes').innerHTML=(bms.map(b=>`<div class="item"><b>★ علامة</b>${b.note?`<div class="note">${esc(b.note)}</div>`:''}<button class="ghost small" data-editbm="${b.id}">تعديل</button></div>`).join('')+
    hs.map(h=>`<div class="item"><div class="q" style="font-size:16px">${esc(h.text)}</div>${h.note?`<div class="note">${esc(h.note)}</div>`:''}<button class="ghost small" data-edithl="${h.id}">تعديل</button></div>`).join(''))||'<div class="mute">لا ملاحظات على هذه الصفحة. حدّد نصًا لتمييزه.</div>';
}
async function inBookSearch(opts){
  let q=($('#inQ')?.value||'').trim(); if(!q||!S.cur) return;
  const literal=!!(opts&&opts.literalPhrase);
  if(literal){
    q=q.replace(/["|*~]+/g,' ').replace(/(^|\s)-+/g,'$1').replace(/\s+/g,' ').trim();
    if(!q)return;
    const words=q.split(/\s+/);
    if(words.length>1)q='"'+q+'"';
  }
  const smart=($('#mode')?.value||'smart')==='smart';
  const P=parseQuery(q,smart);
  if(P.empty){ $('#inRes').innerHTML='<div class="mute small">أدخل كلمة من حرفين على الأقل للبحث.</div>'; return; }
  S.query={P,q};
  const out=[];
  for(const r of S.cur.pages.list){ const m=matchPage(r.text,P,smart?'smart':'exact'); if(m.ok){ out.push({r,m}); if(out.length>=300) break } }
  if(!out.length){
    $('#inRes').innerHTML='<div class="mute small">لا نتائج داخل هذا الكتاب.</div>';
    return;
  }
  $('#inRes').innerHTML=`<div class="mute small" style="margin-bottom:6px">${fmt(out.length)} صفحة${out.length>=300?' (أول ٣٠٠)':''}</div>`+out.map(o=>`<div class="item" data-pg="${o.r.page}" style="cursor:pointer;padding:8px 10px"><div class="m small mute">صفحة ${esc(o.r.label)}</div><div style="font-size:15px">${snippet(o.r.text,o.m.ranges,70)}</div></div>`).join('');
  if(out.some(o=>o.r.page===S.cur.page)) goPage(S.cur.page,{hl:true,keepScroll:true});
}

/* ---------- محفوظاتي ---------- */
const SAVED_TABS=[['bookmarks','العلامات'],['highlights','التمييزات والملاحظات'],['favs','المفضلة'],['recent','سجل القراءة'],['queries','عمليات البحث']];
async function renderSaved(){
  if(!S.db){$('#savedTabs').innerHTML='';$('#savedBody').innerHTML='<div class="empty">التخزين المحلي غير متاح في سياق المتصفح الحالي؛ افتح الملف في نافذة متصفح عادية تسمح بـ IndexedDB.</div>';return}
  $('#savedTabs').innerHTML=SAVED_TABS.map(([k,t])=>`<span class="chip ${S.savedTab===k?'on':''}" data-st="${k}">${t}</span>`).join('');
  const q=C.normLong($('#savedQ').value.trim()), coll=$('#savedColl').value, b=$('#savedBody'); const hls=await getAll('highlights');
  const colls=[...new Set([...S.bookmarks,...hls].map(x=>x.collection).filter(Boolean))]; const keep=$('#savedColl').value;
  $('#savedColl').innerHTML='<option value="">كل المجموعات</option>'+colls.map(c=>`<option ${c===keep?'selected':''}>${esc(c)}</option>`).join('');
  const f=x=>(!q||C.normLong([x.title,x.text,x.note,x.ctx].join(' ')).includes(q))&&(!coll||x.collection===coll); let h='';
  if(S.savedTab==='bookmarks'){ const a=S.bookmarks.filter(f).sort((x,y)=>y.ts-x.ts);
    h=a.map(x=>`<div class="item" data-open="${esc(x.bookKey)}" data-page="${x.page}" style="cursor:pointer"><div class="t" style="font-weight:700;color:var(--acc)">${esc(x.title)}</div><div class="m small mute">صفحة ${esc(x.label)}${x.ctx?' · '+esc(x.ctx):''}${x.collection?' · ['+esc(x.collection)+']':''}</div>${x.note?`<div class="note">${esc(x.note)}</div>`:''}
      <div class="row"><button class="ghost small" data-editbm="${x.id}">ملاحظة / مجموعة</button><button class="ghost small danger" data-delbm="${x.id}">حذف</button></div></div>`).join('') }
  else if(S.savedTab==='highlights'){ const a=hls.filter(f).sort((x,y)=>y.ts-x.ts);
    h=a.map(x=>`<div class="item" data-open="${esc(x.bookKey)}" data-page="${x.page}" style="cursor:pointer"><div class="t" style="font-weight:700;color:var(--acc)">${esc(x.title)} <span class="mute small" style="font-weight:400">— صفحة ${esc(x.label)}${x.collection?' · ['+esc(x.collection)+']':''}</span></div><div class="q"><span class="uhl c${x.color}">${esc(x.text)}</span></div>${x.note?`<div class="note">${esc(x.note)}</div>`:''}
      <div class="row"><button class="ghost small" data-edithl="${x.id}">تعديل</button><button class="ghost small" data-hlcoll="${x.id}">مجموعة</button></div></div>`).join('') }
  else if(S.savedTab==='favs'){ h=[...S.favs].map(k=>S.books.get(k)).filter(Boolean).map(bookCardHTML).join('')||''; h=`<div class="booklist">${h}</div>` }
  else if(S.savedTab==='recent'){ const a=Object.entries(S.history).filter(([k])=>S.books.has(k)).sort((x,y)=>y[1].ts-x[1].ts).slice(0,100);
    h=a.map(([k,v])=>{const m=S.books.get(k); return `<div class="item" data-open="${esc(k)}" data-page="${v.page}" style="cursor:pointer"><b style="color:var(--acc)">${esc(bookTitle(m))}</b><div class="m small mute">${esc(authorLine(m))} · آخر صفحة ${fmt(v.page)} · ${new Date(v.ts).toLocaleDateString('ar')}</div></div>`}).join('') }
  else h=S.searchHist.map(q=>`<div class="item" data-q="${esc(q)}" style="cursor:pointer">${esc(q)}</div>`).join('');
  b.innerHTML=h||'<div class="empty">لا شيء هنا بعد.</div>';
}
function reviewMode(){ // بطاقات مراجعة من التمييزات والملاحظات
  getAll('highlights').then(a=>{ if(!a.length) return toast('لا تمييزات بعد'); a=a.sort(()=>Math.random()-.5); let i=0, show=false;
    const draw=()=>{const x=a[i]; $('#savedBody').innerHTML=`<div class="card cardrev"><div class="mute small">بطاقة ${fmt(i+1)} من ${fmt(a.length)}</div><div class="item" style="border:0"><div class="q">${esc(x.text)}</div>${show?`<div class="m small mute">${esc(x.title)} — صفحة ${esc(x.label)}</div>${x.note?`<div class="note">${esc(x.note)}</div>`:''}`:'<div class="mute small">فكّر: من القائل، وفي أي كتاب؟</div>'}</div>
      <div class="row" style="justify-content:center"><button id="rvShow">${show?'إخفاء المصدر':'إظهار المصدر والملاحظة'}</button><button id="rvPrev">السابقة</button><button id="rvNext" class="pri">التالية</button><button id="rvOpen">فتح في الكتاب</button><button id="rvEnd">خروج</button></div></div>`;
      $('#rvShow').onclick=()=>{show=!show;draw()}; $('#rvNext').onclick=()=>{i=(i+1)%a.length;show=false;draw()}; $('#rvPrev').onclick=()=>{i=(i-1+a.length)%a.length;show=false;draw()}; $('#rvOpen').onclick=()=>openBook(x.bookKey,x.page); $('#rvEnd').onclick=renderSaved}; draw() });
}
async function exportMd(){
  const hls=await getAll('highlights'); let md=`# محفوظاتي\n\n`; const by=new Map();
  for(const x of [...S.bookmarks.map(b=>({...b,kind:'bm'})),...hls.map(h=>({...h,kind:'hl'}))]){ let a=by.get(x.title); if(!a) by.set(x.title,a=[]); a.push(x) }
  for(const [t,a] of by){ md+=`## ${t}\n\n`; for(const x of a.sort((p,q)=>p.page-q.page)){ md+=x.kind==='hl'?`> ${x.text}\n>\n> — صفحة ${x.label}${x.collection?' ['+x.collection+']':''}\n\n${x.note?x.note+'\n\n':''}`:`- علامة: صفحة ${x.label}${x.note?' — '+x.note:''}\n\n` } }
  downloadBlob(new Blob([md],{type:'text/markdown;charset=utf-8'}),'محفوظاتي.md');
}
async function exportUser(){
  try{
    const platformData=window.MaktabatunaPlatform?.getBackupPayload?.()||{};
    const footnotesIndex=window.MaktabatunaFootnoteStore?.getBackupPayload?.()||null;
    const exportCoverImage=await kvGet('exportCoverImage','');
    const data={v:4,exportedAt:new Date().toISOString(),bookmarks:S.bookmarks,highlights:await getAll('highlights'),favs:[...S.favs],bookGroups:S.bookGroups,history:S.history,searchHist:S.searchHist,settings:S.settings,
      userData:{bookNotes:await kvGet('bookNotes',{}),readerHidden:await kvGet('readerHidden',[]),readerPrefs:localStorage.getItem('ab2')||'',lastReader:localStorage.getItem('ab-last')||'',searchScope:localStorage.getItem('ab-scope')||'',annotations:localStorage.getItem('maktabatuna-annotations-v1')||'',exportCoverImage:typeof exportCoverImage==='string'?exportCoverImage:'',footnotesIndex,...platformData}};
    downloadBlob(new Blob([JSON.stringify(data)],{type:'application/json;charset=utf-8'}),'abl-user-data-v4.json'); toast('تم تجهيز نسخة احتياطية كاملة (v4) دون نسخ الكتب الأصلية')
  }catch(e){toast('تعذر تصدير البيانات: '+(e.message||e))}
}
async function importUser(file){
  try{
    if(!file||file.size>25*1024*1024) throw new Error('حجم الملف غير مقبول');
    const d=JSON.parse(await file.text());
    if(!d||typeof d!=='object'||Array.isArray(d)||![2,3,4].includes(+d.v)) throw new Error('إصدار الملف غير مدعوم');
    const list=(v,k)=>{if(v===undefined)return [];if(!Array.isArray(v))throw new Error('بيانات '+k+' غير صالحة');return v};
    const validRecord=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&typeof x.id==='string'&&typeof x.bookKey==='string'&&x.id.length<256&&x.bookKey.length<512;
    const bookmarks=list(d.bookmarks,'العلامات').filter(x=>validRecord(x,'العلامات'));
    const highlights=list(d.highlights,'التظليلات').filter(x=>validRecord(x,'التظليلات'));
    const favs=list(d.favs,'المفضلة').filter(x=>typeof x==='string'&&x.length<512);
    const groups=list(d.bookGroups,'المجموعات').filter(x=>x&&typeof x==='object'&&!Array.isArray(x)&&typeof x.name==='string');
    const notes=d.userData?.bookNotes&&typeof d.userData.bookNotes==='object'&&!Array.isArray(d.userData.bookNotes)?d.userData.bookNotes:{};
    const hidden=list(d.userData?.readerHidden,'الكتب المخفية').filter(x=>typeof x==='string'&&x.length<512);
    const mergedFavs=[...new Set([...S.favs,...favs])];
    const mergedGroups=S.bookGroups.map(g=>({...g,books:[...(g.books||[])]}));
    for(const g of groups){const old=mergedGroups.find(x=>x.id===g.id||x.name===g.name),books=list(g.books,'كتب المجموعة').filter(x=>typeof x==='string');if(old)old.books=[...new Set([...(old.books||[]),...books])];else mergedGroups.push({...g,books:[...new Set(books)]})}
    const mergedHistory={...S.history}; if(d.history&&typeof d.history==='object'&&!Array.isArray(d.history)) for(const [k,v] of Object.entries(d.history)){if(!mergedHistory[k]||(Number(v?.ts)||0)>(Number(mergedHistory[k]?.ts)||0))mergedHistory[k]=v}
    const mergedSearch=[...new Set([...S.searchHist,...list(d.searchHist,'سجل البحث').filter(x=>typeof x==='string')])].slice(0,30);
    const settings=d.settings&&typeof d.settings==='object'&&!Array.isArray(d.settings)?{...S.settings,...d.settings}:S.settings;
    const existingNotes=d.v>=3?await kvGet('bookNotes',{}):{};
    const existingHidden=d.v>=3?await kvGet('readerHidden',[]):[];
    const mergedNotes=(existingNotes&&typeof existingNotes==='object'&&!Array.isArray(existingNotes))?{...existingNotes,...notes}:{...notes};
    const mergedHidden=[...new Set([...(Array.isArray(existingHidden)?existingHidden:[]),...hidden])];
    // One IndexedDB transaction prevents partially imported bookmarks/preferences on malformed data or quota errors.
    const tx=S.db.transaction(['bookmarks','highlights','kv'],'readwrite'), done=C.txDone(tx), bm=tx.objectStore('bookmarks'), hl=tx.objectStore('highlights'), kv=tx.objectStore('kv');
    bookmarks.forEach(x=>bm.put(x)); highlights.forEach(x=>hl.put(x));
    kv.put(mergedFavs,'favs'); kv.put(mergedGroups,'bookGroups'); kv.put(mergedHistory,'history'); kv.put(mergedSearch,'searchHist'); kv.put(settings,'settings');
    if(d.v>=3){kv.put(mergedNotes,'bookNotes');kv.put(mergedHidden,'readerHidden')}
    if(d.v>=4&&typeof d.userData?.exportCoverImage==='string'&&d.userData.exportCoverImage.length<5*1024*1024){kv.put(d.userData.exportCoverImage,'exportCoverImage')}
    await done;
    S.favs=new Set(mergedFavs);S.bookGroups=mergedGroups;S.history=mergedHistory;S.searchHist=mergedSearch;S.settings=settings;
    if(d.v>=3&&d.userData){
      const safeLocal=(k,v,maxLen=100000)=>{if(typeof v==='string'&&v.length>0&&v.length<maxLen){try{localStorage.setItem(k,v)}catch(_){}}};
      safeLocal('ab2',d.userData.readerPrefs,4*1024*1024);safeLocal('ab-last',d.userData.lastReader);safeLocal('ab-scope',d.userData.searchScope);
      if(typeof d.userData.annotations==='string'&&d.userData.annotations.length>0&&d.userData.annotations.length<4*1024*1024){
        try{const parsed=JSON.parse(d.userData.annotations);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed)){localStorage.setItem('maktabatuna-annotations-v1',d.userData.annotations);}}catch(_){}
      }
    }
    let pReport={sourcesAdded:0,catalogAdded:0,conflicts:0,designSkipped:false};
    if(d.v>=4&&d.userData&&window.MaktabatunaPlatform?.restoreBackupPayload){pReport=await window.MaktabatunaPlatform.restoreBackupPayload(d.userData)}
    let fnReport={fnBooksRestored:0,fnOverridesRestored:0};
    if(d.v>=4&&d.userData?.footnotesIndex&&window.MaktabatunaFootnoteStore?.restoreBackupPayload){fnReport=await window.MaktabatunaFootnoteStore.restoreBackupPayload(d.userData.footnotesIndex)}
    S.bookmarks=await getAll('bookmarks');
    await window.reloadReaderUxState?.();
    window.reloadReaderPreferences?.();
    window.MaktabatunaDraw?.reloadPage?.();
    window.reloadDesignSettings?.();
    window.MaktabatunaHome?.invalidateHighlights?.();
    applySettings();renderSaved();renderLibrary(true);if($('#v-home')?.classList.contains('on'))renderHome();
    toast(`تمت الاستعادة (v${d.v}): ${fmt(bookmarks.length)} علامة، ${fmt(highlights.length)} تظليل`+(pReport.sourcesAdded?`، ${fmt(pReport.sourcesAdded)} مصدر`:'')+(fnReport.fnOverridesRestored?`، ${fmt(fnReport.fnOverridesRestored)} تصحيح هوامش`:'')+(pReport.conflicts?` (تعارضات محفوظة: ${fmt(pReport.conflicts)})`:'')+(pReport.designSkipped?' — تعذر استعادة إعدادات المظهر لحجمها الكبير':''))
  }catch(e){toast('تعذر استيراد الملف: '+(e.message||'ملف غير صالح'))}
}

/* ---------- الإعدادات والسمات ---------- */
function applySettings(){
  const s=S.settings, r=document.documentElement;
  if(!window.ALB_DESIGN_REGISTRY){if(s.theme==='auto') r.removeAttribute('data-theme'); else r.dataset.theme=s.theme;}
  const fontStack=window.MaktabatunaFonts?.resolveCssStack?window.MaktabatunaFonts.resolveCssStack(s.font,s.font):s.font;
  r.style.setProperty('--rs',s.fontSize+'px'); r.style.setProperty('--rf',fontStack); r.style.setProperty('--rw',s.width); r.style.setProperty('--rl',s.lineH);
  if(s.font&&window.MaktabatunaFonts?.ensureFontLoaded){window.MaktabatunaFonts.ensureFontLoaded(s.font);}
  const rf=$('#rFont');
  if(rf){
    if(window.MaktabatunaFonts?.populateSelect){
      window.MaktabatunaFonts.populateSelect(rf,{currentValue:s.font,useCssStackValue:false,includeTahomaFallback:true});
    }
    const fam=window.MaktabatunaFonts?.findFamily?.(s.font);
    const targetVal=fam?fam.id:s.font;
    const hasOpt=[...rf.options].some(o=>o.value===targetVal);
    rf.value=hasOpt?targetVal:(rf.options[0]?.value||'AmiriLocal');
    if(!hasOpt&&rf.options[0]){const fs=window.MaktabatunaFonts?.resolveCssStack?window.MaktabatunaFonts.resolveCssStack(rf.value,rf.value):rf.value;r.style.setProperty('--rf',fs);}
  }
  if($('#rWidth'))$('#rWidth').value=s.width; if($('#rLineH'))$('#rLineH').value=String(s.lineH||2.2);
  window.syncReaderSettingsUI?.();
  window.__syncSelectLabels?.();
}
const saveSettings=()=>{kvSet('settings',S.settings); applySettings()};
function showTab(t){
  if(t!=='reader') window.MaktabatunaPlatform?.recordBookClose?.();
  document.body.classList.remove('hidebar');
  $$('nav.tabs button').forEach(b=>b.setAttribute('aria-selected',b.dataset.tab===t)); $$('section.view').forEach(v=>v.classList.toggle('on',v.id==='v-'+t));
  if(t==='home') renderHome(); if(t==='saved') renderSaved(); if(t==='index'){renderParts(); renderStats(); window.MaktabatunaPlatform?.renderPlatformUI?.()}
}

/* ---------- ربط الأحداث وتصدير الدوال الخالصة للاختبار ---------- */
globalThis.__maktabatunaCore={
  C,
  HIDDEN_HOME_CATS_LIST,
  normCategoryKey,
  isHiddenHomeCategory,
  normalizeTitleFilter,
  FACET_LANG_LABELS,
  buildFacetsMeta,
  bookMatchesSearchFilters,
  parseQuery,
  matchPage,
  buildWordDocHtml
};
if(typeof document!=='undefined'&&document.getElementById('v-library')){
document.addEventListener('click',async e=>{
  const t=e.target; let x;
  if((x=t.closest('[data-go]'))){const dest=x.dataset.go; if(x.dataset.savtab) S.savedTab=x.dataset.savtab; showTab(dest); return}
  if((x=t.closest('[data-homecat]'))){
    const cat=x.dataset.homecat;
    showTab('library');
    if(window.__setLibSearchScope) window.__setLibSearchScope('library',false);
    if(window.ABLSearchFilters?.setField) window.ABLSearchFilters.setField('topics',[cat],true);
    else{S.lib.cat=cat;S.lib.author=S.lib.pub='';renderLibrary(true);}
    return;
  }
  if((x=t.closest('[data-chip-action]'))){
    const act=x.dataset.chipAction, val=x.dataset.chipVal||'';
    const refreshActive=()=>{
      if(window.__libSearchScope&&window.__libSearchScope!=='library') doSearch($('#q')?.value||'');
      else renderLibrary(true);
    };
    if(act==='clear-all'){
      S.lib.cat=S.lib.author=S.lib.pub=S.lib.group='';
      S.filterBook=null;
      if($('#fBook'))$('#fBook').style.display='none';
      if(window.ABLSearchFilters?.reset) window.ABLSearchFilters.reset(true);
      else refreshActive();
      return;
    }
    if(act==='clear-title'){window.ABLSearchFilters?.clearTitle?.(true);return;}
    if(act.startsWith('clear-facet:')){window.ABLSearchFilters?.removeAppliedFacet?.(act.slice(12),val,true);return;}
    if(act==='clear-legacy-cat'){S.lib.cat='';if($('#fCat'))$('#fCat').value='';refreshActive();return;}
    if(act==='clear-fav'){S.lib.cat=S.lib.author=S.lib.pub='';refreshActive();return;}
    if(act==='clear-source'){window.ABLSearchFilters?.clearSource?.(true);return;}
    if(act==='clear-group'){S.lib.group='';window.ABLSearchFilters?.render?.();refreshActive();return;}
    if(act==='clear-book'){S.filterBook=null;if($('#fBook'))$('#fBook').style.display='none';refreshActive();return;}
    return;
  }
  if((x=t.closest('[data-exportbook]'))){const f=x.dataset.exportbook,d=$('#dlg');if(d?.open){await new Promise(r=>{let done=false;const fin=()=>{if(!done){done=true;r()}};d.addEventListener('close',fin,{once:true});d.close();setTimeout(fin,80);});}return exportBook(f)}
  if((x=t.closest('[data-fav]'))){ e.stopPropagation(); return toggleFav(x.dataset.fav) }
  if((x=t.closest('[data-bookgroup]'))){e.stopPropagation();return addBookToGroup(x.dataset.bookgroup)}
  if((x=t.closest('[data-cont]'))){return}
  if((x=t.closest('[data-editbm]'))){ e.stopPropagation(); const b=S.bookmarks.find(y=>y.id===x.dataset.editbm); const r=await askDialog('علامة',`<textarea placeholder="ملاحظة…">${esc(b.note)}</textarea><input placeholder="المجموعة (مثال: بحث العصمة)" value="${esc(b.collection)}" style="width:100%;margin-top:8px">`);
    if(r){b.note=r.ta||''; b.collection=(r.inp[0]||'').trim(); await putRec('bookmarks',b); renderSaved(); renderPageNotes()} return }
  if((x=t.closest('[data-delbm]'))){ e.stopPropagation(); S.bookmarks=S.bookmarks.filter(y=>y.id!==x.dataset.delbm); await delRec('bookmarks',x.dataset.delbm); renderSaved(); updateReaderBtns(); return }
  if((x=t.closest('[data-hlcoll]'))){ e.stopPropagation(); const h=await C.reqP(store('highlights').get(x.dataset.hlcoll)); const r=await askDialog('مجموعة',`<input placeholder="اسم المجموعة" value="${esc(h.collection||'')}" style="width:100%">`); if(r){h.collection=(r.inp[0]||'').trim(); await putRec('highlights',h); renderSaved()} return }
  if((x=t.closest('[data-edithl]'))){ e.stopPropagation(); return editHighlight(x.dataset.edithl) }
  if((x=t.closest('.uhl'))&&t.closest('#pageBody')){ return editHighlight(x.dataset.id) }
  if((x=t.closest('#pageBody a'))&&((window.MaktabatunaFootnotes?.isFootnoteRefEl?.(x))||x.matches('a.fnref,a.footnote-ref,a.note-ref,a[role="doc-noteref"],a[data-fn-ref]'))){ if(window.MaktabatunaFootnotes?.handleRefClick(x,e)) return; }
  if(t.closest('[data-bookmenu],[data-book-action],.book-menu,.book-menu-pop,[data-rh-pin],[data-rh-close]')) return;
  if((x=t.closest('[data-open]'))){
    const hl=!!x.closest('#resList')&&!!S.query;
    const fnIdx=x.dataset.fnIdx!==undefined&&x.dataset.fnIdx!==''?+x.dataset.fnIdx:undefined;
    return openBook(x.dataset.open,+x.dataset.page||undefined,{hl,anchor:x.dataset.anchor||undefined,fromSearch:hl,fnIdx,fnLabel:x.dataset.fnLabel||undefined});
  }
  if((x=t.closest('[data-fb]'))){ S.filterBook=x.dataset.fb; const m=S.books.get(x.dataset.fb); $('#fBook').style.display=''; $('#fBook').textContent='✕ '+bookTitle(m).slice(0,40); return doSearch() }
  if((x=t.closest('#hist [data-q],#savedBody [data-q]'))){ showTab('library'); if(window.__setLibSearchScope)window.__setLibSearchScope('text',false); return doSearch(x.dataset.q) }
  if((x=t.closest('#tocBox a'))){ document.body.classList.remove('toc'); window.syncOverlayState?.(); return goPage(+x.dataset.pg,{anchor:x.dataset.an,hl:false}); }
  if((x=t.closest('#inRes [data-pg]'))){ document.body.classList.remove('toc'); window.syncOverlayState?.(); return goPage(+x.dataset.pg,{hl:true}); }
  if((x=t.closest('[data-st]'))){ S.savedTab=x.dataset.st; return renderSaved() }
  if((x=t.closest('[data-re]'))){ return runIndex([x.dataset.re]) }
  if((x=t.closest('[data-del]'))){ const ok=await appConfirm('حذف فهرس الجزء',`هل تريد حذف فهرس «${x.dataset.del}»؟ علاماتك وتظليلاتك تبقى محفوظة، والملف الأصلي لا يُمس.`,{ok:'حذف الفهرس',danger:true}); if(ok){ await deletePartData(x.dataset.del); await loadLibrary(); toast('حُذف فهرس الجزء') } return }
  if((x=t.closest('#rside .tabs2 button'))){ $$('#rside .tabs2 button').forEach(b=>b.setAttribute('aria-selected',b===x)); ['toc','find','notes'].forEach(p=>$('#pane-'+p).style.display=p===x.dataset.p?'':'none'); return }
  if(t.closest('#selbar .dot')){ return addHighlight(+t.closest('.dot').dataset.c) }
});
$$('nav.tabs button').forEach(b=>b.onclick=()=>showTab(b.dataset.tab));
if(!window.MaktabatunaHome&&$('#homeSearchBtn'))$('#homeSearchBtn').onclick=()=>{const q=$('#homeQ')?.value.trim();if(q){$('#q').value=q;showTab('library');doSearch(q)}};
if(!window.MaktabatunaHome&&$('#homeQ'))$('#homeQ').onkeydown=e=>{if(e.key==='Enter')$('#homeSearchBtn')?.click()};
if($('#goSearch'))$('#goSearch').onclick=()=>doSearch();
if($('#q'))$('#q').onkeydown=e=>{if(e.key==='Enter') doSearch()};
$('#moreBtn').onclick=()=>moreResults(20);
$('#fBook').onclick=()=>{S.filterBook=null; $('#fBook').style.display='none'; renderActiveFilterChips(); if($('#q')?.value.trim()||searchFilterState().active) doSearch(); else renderLibrary(true);};
['fCat','fSrc'].forEach(i=>$('#'+i).onchange=()=>{ if(window.__libSearchScope==='library') renderLibrary(true); else if($('#q').value.trim()||searchFilterState().active) doSearch(); });
if($('#libMore'))$('#libMore').onclick=()=>{S.lib.shown+=60; renderLibrary()};
(()=>{
  let libLoading=false,resLoading=false;
  const libSent=$('#libScrollSentinel'),resSent=$('#resScrollSentinel');
  if('IntersectionObserver' in window){
    const io=new IntersectionObserver(entries=>{
      for(const en of entries){
        if(!en.isIntersecting)continue;
        if(en.target===libSent&&libSent.dataset.hasMore==='1'&&!libLoading&&$('#libBrowseWrap')&&!$('#libBrowseWrap').hidden&&$('#v-library')?.classList.contains('on')){
          libLoading=true;
          S.lib.shown+=60;
          renderLibrary(false);
          setTimeout(()=>{libLoading=false;},120);
        }else if(en.target===resSent&&resSent.dataset.hasMore==='1'&&!resLoading&&RS&&$('#libDeepWrap')&&!$('#libDeepWrap').hidden&&$('#v-library')?.classList.contains('on')){
          resLoading=true;
          Promise.resolve(moreResults(20)).finally(()=>{setTimeout(()=>{resLoading=false;},120);});
        }
      }
    },{rootMargin:'420px 0px'});
    if(libSent)io.observe(libSent);
    if(resSent)io.observe(resSent);
  }
})();
$('#fPlus').onclick=()=>{S.settings.fontSize=Math.min(52,S.settings.fontSize+2); saveSettings()}; $('#fMinus').onclick=()=>{S.settings.fontSize=Math.max(14,S.settings.fontSize-2); saveSettings()};
$('#rFont').onchange=async e=>{S.settings.font=e.target.value; await window.MaktabatunaFonts?.ensureFontLoaded?.(S.settings.font); saveSettings()}; $('#rWidth').onchange=e=>{S.settings.width=e.target.value; saveSettings()};$('#rLineH').onchange=e=>{S.settings.lineH=+e.target.value;saveSettings()};
document.addEventListener('maktabatuna:fonts-changed',()=>{applySettings();});
$('#togSide').onclick=()=>$('#rgrid').classList.toggle('noside');$('#rReadMode').onclick=()=>{S.readMode=S.readMode==='page'?'continuous':'page';if(S.cur){S.contStart=Math.max(0,S.cur.nums.indexOf(S.cur.page)-2);goPage(S.cur.page,{keepScroll:true})}else{$('#rReadMode').textContent=S.readMode==='page'?'وضع: صفحة':'وضع: متواصل';$('#rReadMode').setAttribute('aria-pressed',String(S.readMode==='continuous'))}};
$('#pFirst').onclick=()=>step('first'); $('#pPrev').onclick=$('#pPrev2').onclick=()=>step('prev'); $('#pNext').onclick=$('#pNext2').onclick=()=>step('next'); $('#pLast').onclick=()=>step('last');
$('#pJump').onfocus=e=>{e.stopPropagation();document.body.classList.add('pjump-focus');document.body.classList.remove('hidebar')}; $('#pJump').onpointerdown=e=>{e.stopPropagation();document.body.classList.remove('hidebar')}; $('#pJump').onclick=e=>e.stopPropagation(); $('#pJump').onblur=()=>document.body.classList.remove('pjump-focus'); $('#pJump').onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();jump(e.target.value)}};
$('#rBm').onclick=(e)=>{if(e){e.preventDefault();e.stopPropagation();}if(!S.cur)return toast('افتح كتاباً أولاً');closeReaderPopovers();toggleBookmark()};
$('#rFav').onclick=(e)=>{if(e){e.preventDefault();e.stopPropagation();}if(!S.cur)return toast('افتح كتاباً أولاً');closeReaderPopovers();toggleFav(S.cur.key)};
$('#rCite').onclick=()=>{if(!S.cur)return toast('افتح كتاباً أولاً');closeReaderPopovers();copyText(citation(S.cur.page))};
$('#rCopyPage').onclick=()=>{if(!S.cur)return toast('افتح كتاباً أولاً');closeReaderPopovers();const r=S.cur?.pages.by.get(S.cur.page);if(!r||!(r.text||'').trim())return toast('لا يوجد نص مستخرج لهذه الصفحة بعد — شغّل OCR محلياً على Android أو اختر صفحة نصية.');copyText(`${r.text}\n\n— ${citation(S.cur.page)}`)};
$('#rDownload').onclick=async()=>{if(!S.cur)return toast('افتح كتاباً أولاً');const es=getExportPrefs();const r=await askDialog('تنزيل الكتاب وتصميمه',`<p class="small mute" style="margin:0 0 10px">اختر الصيغة المناسبة للقراءة أو الطباعة أو المشاركة (الدقة الحالية للصور: ${es.imageScale||2}x):</p><div class="dl-grid"><button type="button" data-exportbook="pdf" class="pri">PDF — الكتاب كاملاً (بالغلاف المخصص)</button><button type="button" data-exportbook="pdf-page">PDF — الصفحة الحالية</button><button type="button" data-exportbook="png">صورة الورقة الحالية (PNG عالية الدقة)</button><button type="button" data-exportbook="jpg">صورة الورقة الحالية (JPG مضغوطة)</button><button type="button" data-exportbook="doc">Word (.doc) — منسّق RTL</button><button type="button" data-exportbook="epub">EPUB — للكتب الإلكترونية</button><button type="button" data-exportbook="html">HTML — للطباعة</button><button type="button" data-exportbook="txt">TXT — نص خام للبحث</button></div><div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button type="button" class="ghost small" id="dlCustomizeBtn">تخصيص الغلاف وتصميم الورق والمشاركة…</button><button type="button" class="ghost small" id="dlFontsBtn">تنزيل خطوط القراءة العربية (10 خطوط)…</button></div><p class="small mute" style="margin:8px 0 0">يُنشأ الملف محلياً على جهازك دون رفع أي بيانات.</p>`,{ok:'إغلاق',hideCancel:true});void r;};
document.addEventListener('click',e=>{if(e.target?.closest?.('#dlCustomizeBtn')){const d=$('#dlg');if(d?.open)d.close();window.ALB_EXPORT_SETTINGS?.openSection?.();}else if(e.target?.closest?.('#dlFontsBtn')){const d=$('#dlg');if(d?.open)d.close();window.MaktabatunaFonts?.openFontsDialog?.();}});
$('#rPrint').onclick=()=>{if(!S.cur)return toast('افتح كتاباً أولاً');closeReaderPopovers();const ab=window.MaktabatunaAndroidBridge;if(ab?.isAndroidNative?.()){ab.print.printCurrentPage(bookTitle(S.cur.m)).catch(e=>toast('تعذرت الطباعة: '+(e?.message||e)));return}setTimeout(()=>window.print(),80)};
$('#rInfo').onclick=()=>{if(!S.cur)return toast('افتح كتاباً أولاً');const m=S.cur.m; askDialog('بيانات الكتاب',`<table class="t">${[['العنوان',bookTitle(m)],['المؤلف',authorLine(m)],['الناشر',m.publisher],['سنة الطبع',m.print_year],['المطبعة',m.printery],['ISBN',m.isbn],['التصنيف',(m.categories||[]).join('، ')],['الصفحات',m.pages],['المصدر',m.source+' / '+m.part]].filter(r=>r[1]).map(r=>`<tr><th>${r[0]}</th><td>${esc(r[1])}</td></tr>`).join('')}</table>${m.abstract?`<p class="dlg-abstract">${esc(m.abstract)}</p>`:''}`,{ok:'إغلاق',hideCancel:true})};
let inQDebounce, inQSeq=0;
$('#inGo').onclick=()=>{clearTimeout(inQDebounce);inQSeq++;inBookSearch()};
$('#inQ').onkeydown=e=>{if(e.key==='Enter'){clearTimeout(inQDebounce);inQSeq++;inBookSearch()}};
$('#inQ').oninput=()=>{
  clearTimeout(inQDebounce);
  const v=($('#inQ')?.value||'').trim();
  if(!v){inQSeq++;if($('#inRes'))$('#inRes').innerHTML='';return;}
  const seq=++inQSeq;
  inQDebounce=setTimeout(()=>{if(seq===inQSeq&&S.cur)inBookSearch()},220);
};
/* Selection bar lifecycle is managed by MaktabatunaSelection in 09-reader-v2.js */
$('#selbar').addEventListener('pointerdown',e=>{if(e.target.closest('button'))e.preventDefault()});
$('#selNote').onclick=async()=>{const si=activeSelection(); if(!si) return; const r=await askDialog('ملاحظة على النص',`<div class="item"><span class="q">${esc(si.text.slice(0,600))}</span></div><label>ملاحظتك<textarea placeholder="اكتب شرحاً أو سؤالاً أو رابطاً ذهنياً"></textarea></label><label>مجموعة / موضوع<input placeholder="مثال: تعريفات، أدلة، مراجعة" style="width:100%"></label>`,{ok:'حفظ الملاحظة'}); if(r) addHighlight(0,r.ta,r.inp[0]||'')};
$('#selFlash').onclick=async()=>{const si=activeSelection();if(!si)return;const r=await askDialog('بطاقة مراجعة جديدة',`<div class="item"><span class="q">${esc(si.text.slice(0,600))}</span></div><p>سيُحفظ النص كتظليل ويمكن استعراضه من «بطاقات المراجعة».</p><label>سؤال / تلميح للمراجعة<textarea placeholder="من القائل؟ ما وجه الاستدلال؟"></textarea></label><label>مجموعة<input placeholder="مثال: امتحان نهاية الفصل" style="width:100%"></label>`,{ok:'حفظ البطاقة'});if(r)addHighlight(2,r.ta,r.inp[0]||'مراجعة')};
$('#selCopy').onclick=()=>{const si=activeSelection();if(!si||!S.cur)return;const es=getExportPrefs();const body='«'+si.text.replace(/\s+/g,' ').trim()+'»';if(es.copyIncludeCitation)return copyText(body+'\n— '+citation(si.page));const meta=[es.copyIncludeTitle?bookTitle(S.cur.m):'',es.copyIncludePage?'ص '+si.page:''].filter(Boolean).join('، ');copyText(meta?body+'\n— '+meta:body)};
$('#selCopyPlain').onclick=()=>{const si=activeSelection();if(si)copyText(si.text)};
$('#selFindBook').onclick=(e)=>{
  e?.preventDefault?.();e?.stopPropagation?.();
  const si=activeSelection();if(!si||!S.cur)return;
  const queryText=si.text.replace(/\s+/g,' ').trim().slice(0,160);
  if(!queryText)return;
  window.MaktabatunaSelection?.clearInteract?.();
  try{getSelection()?.removeAllRanges?.();}catch(_){}
  savedSelection=null;
  $('#selbar')?.classList.remove('on','is-floating');
  $('#rwrap').style.display='block';
  $('#noBook').style.display='none';
  if(document.getElementById('readerHub'))document.getElementById('readerHub').hidden=true;
  window.syncReadingBookClass?.();
  $('#pane-toc').style.display='none';
  $('#pane-find').style.display='';
  $('#pane-notes').style.display='none';
  $$('#rside .tabs2 button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.p==='find')));
  window.__suppressHideBarUntil=Date.now()+900;
  if(window.innerWidth<980){
    document.body.classList.add('toc');
  }else{
    $('#rgrid')?.classList.remove('noside');
  }
  $('#inQ').value=queryText;
  window.syncOverlayState?.();
  inBookSearch({literalPhrase:true});
};
$('#selFindAll').onclick=()=>{const si=activeSelection();if(!si)return;const q='"'+si.text.replace(/["\n]/g,' ').trim().slice(0,160)+'"';showTab('library');if(typeof window.__setLibSearchScope==='function')window.__setLibSearchScope('text',false);const lq=$('#libQ');if(lq)lq.value=q;$('#q').value=q;doSearch(q)};
$('#selShare').onclick=async()=>{const si=activeSelection();if(!si||!S.cur)return;const es=getExportPrefs();const quote=`«${si.text.trim()}»\n— ${citation(si.page)}`;const ab=window.MaktabatunaAndroidBridge;if(es.shareMode==='image'){try{const blob=await renderShareQuoteCard(si.text,S.cur.m,si.page);const fname='مقتبس_'+bookTitle(S.cur.m).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,40)+'.png';if(ab?.isAndroidNative?.()){await ab.files.shareBlob(blob,fname,bookTitle(S.cur.m),'image/png');return;}const file=new File([blob],'quote.png',{type:'image/png'});if(navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({title:bookTitle(S.cur.m),files:[file]});return;}downloadBlob(blob,fname);toast('تم تنزيل بطاقة المقتبس كصورة');return;}catch(e){if(e?.name==='AbortError')return;}}try{if(ab?.isAndroidNative?.()){await ab.files.shareText(bookTitle(S.cur.m),quote);return;}if(navigator.share)await navigator.share({title:bookTitle(S.cur.m),text:quote});else await copyText(quote)}catch(e){if(e.name!=='AbortError')copyText(quote)}};
$('#savedQ').oninput=renderSaved; $('#savedColl').onchange=renderSaved; $('#revBtn').onclick=reviewMode; $('#expMd').onclick=exportMd;
$('#pickDir').onclick=pickDir;
$('#pickFiles').onclick=async()=>{
  const ab=window.MaktabatunaAndroidBridge;
  if(ab?.saf?.isAvailable()){
    try{
      const list=await ab.saf.pickFiles({multiple:true,mimeTypes:['*/*']});
      if(list.length){await addFiles(list);toast('رُبط '+fmt(list.length)+' ملف من الهاتف دون نسخ')}
    }catch(e){toast('تعذر اختيار الملفات عبر SAF: '+(e?.message||e))}
    return;
  }
  $('#fileIn').click();
};
$('#fileIn').onchange=e=>addFiles([...e.target.files]);
$('#idxNew').onclick=()=>{ const todo=[...S.files.keys()].filter(n=>{const p=S.parts.find(x=>x.name===n); return !p||p.size!==S.files.get(n).size}).sort(); if(!todo.length) return toast('لا أجزاء جديدة للفهرسة'); runIndex(todo) };
$('#idxStop').onclick=()=>{ if(S.stop){S.stop.v=true; S.workers.forEach(w=>{w.terminate(); if(w._res){const r=w._res;w._res=null;r(false)}})} };
$('#expUser').onclick=exportUser; $('#impUser').onclick=()=>$('#impFile').click(); $('#impFile').onchange=e=>e.target.files[0]&&importUser(e.target.files[0]);
$('#keepStorage').onclick=async()=>{try{const ok=await navigator.storage?.persist?.();$('#storageMsg').textContent=ok?'تم طلب حفظ بيانات المكتبة بشكل دائم؛ قرار المنح يتبع للمتصفح.':'لم يمنح المتصفح تخزيناً دائماً. صدّر نسخة JSON واحتفظ بملفات الأجزاء الأصلية.';toast(ok?'تم منح الحماية من التنظيف التلقائي':'لم يمنح المتصفح التخزين الدائم')}catch(e){$('#storageMsg').textContent='لا يدعم هذا المتصفح طلب التخزين الدائم؛ صدّر نسخة احتياطية بانتظام.'}};
$('#wipeIdx').onclick=async()=>{ const ok=await appConfirm('حذف الفهرس كاملًا','هل أنت متأكد من حذف كل الفهرس؟ علاماتك وتظليلاتك تبقى محفوظة.',{ok:'حذف الكل',danger:true}); if(!ok) return; for(const p of [...S.parts]) await deletePartData(p.name); await loadLibrary(); toast('حُذف الفهرس') };
document.addEventListener('keydown',e=>{
  const ae=document.activeElement;
  const typing=Boolean(ae&&(ae.isContentEditable||/INPUT|TEXTAREA|SELECT/.test(ae.tagName||'')));
  if(e.key==='/'&&!typing&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault(); showTab('library'); $('#libQ')?.focus()}
  /* Reader keyboard shortcuts are handled by the unified Reader Controller */
});

/* ---------- الإقلاع ---------- */
(async function boot(){
  try{
    window.ALB_BOOT?.setStage('db','جارٍ فتح قاعدة بيانات المكتبة…',52);
    S.db=await C.openDB();
    const n=navigator.hardwareConcurrency||2; $('#idxThreads').innerHTML=Array.from({length:Math.max(1,Math.min(6,n-1))},(_,i)=>`<option ${i===Math.min(2,Math.max(0,n-2))?'selected':''}>${i+1}</option>`).join('');
    window.ALB_BOOT?.setStage('db','جارٍ تحميل التفضيلات وسجل القراءة…',68);
    Object.assign(S.settings,await kvGet('settings',{})); S.bookGroups=await kvGet('bookGroups',[]); S.favs=new Set(await kvGet('favs',[])); S.history=await kvGet('history',{}); S.searchHist=await kvGet('searchHist',[]);
    S.bookmarks=await getAll('bookmarks'); applySettings(); renderHist();
    window.ALB_BOOT?.setStage('library','جارٍ تهيئة الفهرس والمكتبة…',84);
    await loadLibrary(); await reconnectDir(false); await window.MaktabatunaPlatform?.init?.(); updateBanner(); renderParts();
    showTab('home');
    window.ALB_BOOT?.finish();
  }catch(e){ window.__libraryDbUnavailable=true; document.body.insertAdjacentHTML('afterbegin','<div class="banner on">تعذر فتح قاعدة بيانات المتصفح: '+esc(e.message)+' — جرّب نافذة عادية (غير خاصة).</div>'); window.ALB_BOOT?.finish(e.message); }
})();
}
