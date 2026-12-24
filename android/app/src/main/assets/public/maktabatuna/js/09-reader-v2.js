
(()=>{
/* -------- مساعدات الأرقام العربية وتحليل الحواشي المستقل عن DOM -------- */
const SUP_DIGITS={'⁰':'0','¹':'1','²':'2','³':'3','⁴':'4','⁵':'5','⁶':'6','⁷':'7','⁸':'8','⁹':'9'};
const toWestern=s=>String(s??'').replace(/[٠-٩۰-۹⁰¹²³⁴⁵⁶⁷⁸⁹]/g,d=>{if(SUP_DIGITS[d])return SUP_DIGITS[d];const c=d.charCodeAt(0);return String(c>=0x6F0?c-0x6F0:c-0x660)});
const toArabicNum=n=>String(n??'').replace(/[0-9]/g,d=>'٠١٢٣٤٥٦٧٨٩'[+d]);

const ZW_CLASS='\\u00A0\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF';
const FN_BLOCK_SEL='section.footnotes,div.footnotes,footer.footnotes,ol.footnotes,ul.footnotes,section.endnotes,div.endnotes,section.notes,div.notes,div.fn-block,section.fn-block,div.fn,div.hamesh,div.hashia,div.margin-notes,div.margin-note,footer.footnote,footer.fn,div[epub\\:type="footnotes"],section[epub\\:type="footnotes"],aside[epub\\:type*="footnote"],aside[role="doc-footnote"],aside[role="note"],div.footnote,#footnotes,#endnotes,#fn-block,[role="doc-endnotes"],[role="doc-footnotes"]';
const FN_REF_SEL='a.fnref,a.footnote-ref,a.note-ref,a[epub\\:type*="noteref"],a[role="doc-noteref"],a[data-fn-ref]';
const FN_RULE_CHAR='\\-_\\u0640\\u2012-\\u2015\\u2212\\u23AF\\u2500-\\u257F\\u2581-\\u2583\\uFE4D-\\uFE4F\\uFF3F';
const FN_DIVIDER_RE=new RegExp('^[ \\t'+ZW_CLASS+']*(?:['+FN_RULE_CHAR+'=~*·•][ \\t'+ZW_CLASS+']*){2,}[ \\t'+ZW_CLASS+'\\r]*$');
const FN_STRICT_RULE_RE=new RegExp('['+FN_RULE_CHAR+']');
// بداية حاشية عربية مثل: (١) ، [١] ، ﴿١﴾ ، {١} ، «١» ، ١- ، ١-نص ، ١. ، ١: ، ¹ ، (*) ، [*]
const FN_MARK_DIG='[٠-٩۰-۹0-9*†‡]+';
const FN_SUP_DIG='[⁰¹²³⁴⁵⁶⁷⁸⁹]+';
const FN_START_RE=new RegExp(
  '^[ \\t'+ZW_CLASS+']*(?:'+
    '\\(('+FN_MARK_DIG+')\\)|'+
    '\\[('+FN_MARK_DIG+')\\]|'+
    '﴿('+FN_MARK_DIG+')﴾|'+
    '\\{('+FN_MARK_DIG+')\\}|'+
    '«('+FN_MARK_DIG+')»|'+
    '‹('+FN_MARK_DIG+')›|'+
    '〖('+FN_MARK_DIG+')〗|'+
    '([٠-٩۰-۹0-9]{1,4})[ \\t]*[\\-–—\\.\\)\\/:：](?:[ \\t]+|(?=[^\\s0-9٠-٩۰-۹]))|'+
    '('+FN_SUP_DIG+')(?:[ \\t\\-–—\\.\\):：]+|(?=[^\\s⁰¹²³⁴⁵⁶⁷⁸⁹]))|'+
    '([*†‡])[ \\t]+'+
  ')'
);
const FN_HEADER_RE=new RegExp('^[ \\t'+ZW_CLASS+']*(?:الهوامش|الحواشي|الحاشية|الهامش|هامش)[ \\t]*[:：\\-—]?[ \\t\\r]*$');
const FN_CHAPTER_RE=/^(?:الفصل|الباب|المبحث|المطلب|المسألة|الكتاب|الجزء|المجلد|المقدمة|التمهيد|الخاتمة)\s/;

function matchFnStart(line){
  const m=String(line||'').match(FN_START_RE);
  if(!m)return null;
  const rawMark=m[1]||m[2]||m[3]||m[4]||m[5]||m[6]||m[7]||m[8]||m[9]||m[10]||'';
  const hasBracket=Boolean(m[1]||m[2]||m[3]||m[4]||m[5]||m[6]||m[7]||m[9]||rawMark==='*'||rawMark==='†'||rawMark==='‡');
  return {match:m,rawMark,normMark:toWestern(rawMark),hasBracket};
}

function buildRefCheckRegex(rawMark,normMark){
  const escaped=rawMark.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  if(!/^\d+$/.test(normMark)){
    return new RegExp('(?:\\('+escaped+'\\)|\\['+escaped+'\\]|﴿'+escaped+'﴾|\\{'+escaped+'\\}|«'+escaped+'»|‹'+escaped+'›|〖'+escaped+'〗|\\^'+escaped+')');
  }
  const altDigits=normMark.split('').map(d=>'(?:'+d+'|'+'٠١٢٣٤٥٦٧٨٩'[+d]+'|'+'۰۱۲۳۴۵۶۷۸۹'[+d]+')').join('');
  const supDigits=normMark.split('').map(d=>'⁰¹²³⁴⁵⁶⁷⁸⁹'[+d]).join('');
  return new RegExp('(?:\\('+altDigits+'\\)|\\['+altDigits+'\\]|﴿'+altDigits+'﴾|\\{'+altDigits+'\\}|«'+altDigits+'»|‹'+altDigits+'›|〖'+altDigits+'〗|\\^'+altDigits+'|'+supDigits+')');
}

function splitLinesWithOffsets(text){
  const lines=[],offsets=[];
  const re=/\r\n|\r|\n|\u2028|\u2029/g;
  let last=0,m;
  while((m=re.exec(text))){
    offsets.push(last);
    lines.push({text:text.slice(last,m.index),sep:m[0]});
    last=m.index+m[0].length;
  }
  offsets.push(last);
  lines.push({text:text.slice(last),sep:''});
  return {lines,offsets};
}

function parseRawTextFootnotes(rawText){
  const text=String(rawText||'');
  if(!text.trim())return null;
  const {lines:lineObjs,offsets}=splitLinesWithOffsets(text);
  const lines=lineObjs.map(o=>o.text);
  if(lines.length<2)return null;

  // المسار الأول: البحث عن خط فاصل صريح أسفل أو وسط الصفحة (يدعم الصفحات القصيرة والشروح كثيرة الحواشي)
  let dividerIdx=-1;
  for(let i=lines.length-2;i>=1;i--){
    const rawLine=lines[i];
    const isHdr=FN_HEADER_RE.test(rawLine);
    const isDiv=FN_DIVIDER_RE.test(rawLine);
    if(!isHdr&&!isDiv)continue;
    const belowLines=lines.slice(i+1).filter(l=>l.trim().length>0);
    if(!belowLines.length)continue;
    if(isHdr){dividerIdx=i;break;}
    const firstBelow=belowLines[0].trim();
    const aboveNonEmpty=lines.slice(0,i).filter(l=>l.trim().length>0).length;
    if(!aboveNonEmpty)continue;
    const isShortRule=rawLine.replace(/[ \t\u00A0\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\r]/g,'').length<3;
    const startsWithMarker=Boolean(matchFnStart(firstBelow));
    const isOrnamentalDouble=/[═=~*]/.test(rawLine);
    const isRule=FN_STRICT_RULE_RE.test(rawLine);
    if(startsWithMarker){dividerIdx=i;break;}
    if(isShortRule||isOrnamentalDouble)continue;
    // خط فاصل حقيقي (___ / --- / ─── / ـــ) قبل تتمة حاشية بدون رقم في الكتب والشروح
    if(isRule&&!FN_CHAPTER_RE.test(firstBelow)){
      if(belowLines.length<=aboveNonEmpty||(lines.length>=6&&aboveNonEmpty>=1&&i>=2)){
        dividerIdx=i;break;
      }
    }
    if(!FN_CHAPTER_RE.test(firstBelow)&&belowLines.length<=aboveNonEmpty&&belowLines.length<=Math.max(10,Math.floor(lines.length*0.5))){
      dividerIdx=i;break;
    }
  }

  let fnStartLine=-1;
  let hasExplicitDivider=false;

  if(dividerIdx!==-1){
    fnStartLine=dividerIdx;
    hasExplicitDivider=true;
  }else{
    // المسار الثاني: كشف ذكي بلا فاصل فقط إذا وُجد تعريف حاشية متطابق مع إشارة في المتن فوقه (يشمل الترقيم المتواصل ١٤- / (١٤) / ¹)
    const startSearch=Math.max(1,Math.floor(lines.length*0.2));
    for(let i=startSearch;i<lines.length;i++){
      const lineStr=lines[i];
      if(FN_CHAPTER_RE.test(lineStr.trim()))continue;
      const ms=matchFnStart(lineStr);
      if(!ms||!ms.normMark)continue;
      const trailing=lineStr.slice(ms.match[0].length).trim();
      if(!trailing)continue;
      const above=text.slice(0,offsets[i]);
      const refCheck=buildRefCheckRegex(ms.rawMark,ms.normMark);
      if(!refCheck.test(above))continue;
      const remainingLines=lines.slice(i).filter(l=>l.trim());
      if(remainingLines.length>=1&&remainingLines.length<=Math.max(18,Math.floor(lines.length*0.75))){
        fnStartLine=i;
        break;
      }
    }
  }

  if(fnStartLine===-1)return null;

  const contentStartLine=hasExplicitDivider?fnStartLine+1:fnStartLine;
  const dividerEndOffset=hasExplicitDivider?(offsets[fnStartLine]+lines[fnStartLine].length):offsets[fnStartLine];
  const bodyEndOffset=offsets[fnStartLine];
  const bodyText=text.slice(0,bodyEndOffset);
  const dividerText=hasExplicitDivider?text.slice(bodyEndOffset,dividerEndOffset):'';

  // تقسيم سطور الحواشي إلى بنود مع الحفاظ الحرفي على كل محرف وفراغ وسطراً جديداً
  const items=[];
  let curItem=null;
  let localPos=contentStartLine<offsets.length?offsets[contentStartLine]:text.length;
  for(let i=contentStartLine;i<lines.length;i++){
    const line=lines[i];
    const lineWithNl=line+lineObjs[i].sep;
    const trimmed=line.trim();
    const ms=trimmed?matchFnStart(line):null;
    if(ms&&ms.normMark){
      curItem={
        key:ms.normMark,
        label:ms.rawMark,
        startOffset:localPos,
        rawText:lineWithNl,
        hasMarker:true
      };
      items.push(curItem);
    }else if(curItem){
      curItem.rawText+=lineWithNl;
    }else if(trimmed||items.length===0){
      curItem={
        key:String(items.length+1),
        label:'',
        startOffset:localPos,
        rawText:lineWithNl,
        hasMarker:false
      };
      items.push(curItem);
    }
    localPos+=lineWithNl.length;
  }

  const validItems=items.filter(it=>it.rawText.trim().length>0||!hasExplicitDivider);
  if(!validItems.length)return null;
  if(!hasExplicitDivider&&items.every(x=>!x.hasMarker))return null;

  return {
    bodyText,
    dividerText,
    bodyEndOffset,
    dividerEndOffset,
    contentStartOffset:contentStartLine<offsets.length?offsets[contentStartLine]:text.length,
    items,
    hasExplicitDivider,
    fnText:text.slice(contentStartLine<offsets.length?offsets[contentStartLine]:text.length)
  };
}

function normalizeStructuredFootnotes(rawFn){
  if(!rawFn)return null;
  if(typeof rawFn==='string'){
    const clean=rawFn.trim();
    if(!clean)return null;
    const {lines:lineObjs,offsets}=splitLinesWithOffsets(clean);
    const items=[];
    let curItem=null;
    for(let i=0;i<lineObjs.length;i++){
      const line=lineObjs[i].text,lineWithNl=line+lineObjs[i].sep,trimmed=line.trim();
      const ms=trimmed?matchFnStart(line):null;
      if(ms&&ms.normMark){
        curItem={key:ms.normMark,label:ms.rawMark,startOffset:offsets[i],rawText:lineWithNl,hasMarker:true};
        items.push(curItem);
      }else if(curItem){
        curItem.rawText+=lineWithNl;
      }else if(trimmed||items.length===0){
        curItem={key:String(items.length+1),label:'',startOffset:offsets[i],rawText:lineWithNl,hasMarker:false};
        items.push(curItem);
      }
    }
    const valid=items.filter(x=>x.rawText.trim().length>0);
    return valid.length?{items:valid,fnText:clean}:null;
  }
  if(Array.isArray(rawFn)){
    const items=[];
    for(let i=0;i<rawFn.length;i++){
      const entry=rawFn[i];
      if(typeof entry==='string'){
        const t=entry.trim();if(!t)continue;
        const ms=matchFnStart(t);
        items.push({key:ms?ms.normMark:String(items.length+1),label:ms?ms.rawMark:'',startOffset:0,rawText:t+'\n',hasMarker:Boolean(ms)});
      }else if(entry&&typeof entry==='object'){
        const t=String(entry.text??entry.body??entry.content??'').trim();if(!t)continue;
        const rawLbl=String(entry.label??entry.number??entry.marker??entry.key??'').trim();
        const key=rawLbl?toWestern(rawLbl.replace(/[()\[\]﴿﴾{}«»‹›〖〗]/g,'')):String(items.length+1);
        const prefix=rawLbl&&!matchFnStart(t)?`(${rawLbl}) `:'';
        items.push({key,label:rawLbl||String(items.length+1),startOffset:0,rawText:prefix+t+'\n',hasMarker:Boolean(rawLbl)});
      }
    }
    return items.length?{items,fnText:items.map(x=>x.rawText).join('').trim()}:null;
  }
  return null;
}

const _legacyParseRawTextFootnotes=parseRawTextFootnotes;
function unifiedParseRawTextFootnotes(rawText){
  const FE=globalThis.MaktabatunaFootnoteEngine;
  if(FE&&typeof FE.analyzePageText==='function'){
    const r=FE.analyzePageText(rawText,null);
    return r&&r.hasFootnotes?r:null;
  }
  return _legacyParseRawTextFootnotes(rawText);
}
globalThis.__maktabatunaReaderLogic={parseRawTextFootnotes:unifiedParseRawTextFootnotes,normalizeStructuredFootnotes,matchFnStart,toWestern,toArabicNum};
if(typeof document==='undefined'||!document.getElementById('v-reader'))return;

const G=i=>document.getElementById(i),R=document.documentElement,B=document.body,mk=(t,p,...c)=>{const e=Object.assign(document.createElement(t),p||{});e.append(...c);return e};
/* =====================================================================
   محرك القارئ والحواشي الموحد لمكتبتنا — مصدر الحقيقة الوحيد
   (يحفظ نفس مفتاح ab2 في localStorage ولا يمس قاعدة البيانات أبداً)
   ===================================================================== */
const D={
  rm:'continuous',swipe:1,hide:1,sel:1,rbi:0,rbg:'',rink:'',bri:1,warm:0,pad:14,lab:1,awake:0,speed:3,
  // إعدادات الحواشي العلمية والحديثة
  fnMode:'both',          // both | popup | bottom | collapsible | hidden
  fnSize:80,              // نسبة من حجم خط المتن (65..105)
  fnLineH:1.85,           // تباعد أسطر الحواشي
  fnFont:'match',         // match | AmiriLocal | 'sch',serif | 'lat',serif | CairoLocal | 'elm',serif
  fnDivider:'ornate',     // ornate | line | double | none
  fnStyle:'sup',          // sup | badge | paren
  fnRefs:1,               // إظهار أرقام الإشارة في المتن
  fnBacklink:1,           // زر العودة السريعة للمتن ↩
  fnAutoParse:1,          // اكتشاف تلقائي لحواشي النص الخام عند غياب XHTML
  fnPrint:1,              // تضمين الحواشي عند الطباعة والتصدير
  fnCollapsedDefault:1,   // بدء الحواشي مطوية في وضع «مطوية»
  fnRawView:0,            // عرض النص الأصلي دون أي فصل تحليلي
  fnConfidence:'high',    // high | medium (إظهار الاقتراحات متوسطة الثقة)
  fnColor:'',             // لون نص الهوامش المخصص
  fnDividerColor:'',      // لون خط الفاصل المخصص
  fnDividerWidth:1,       // سُمك خط الفاصل بالبكسل (1..4)
  fnGap:1.7,              // المسافة بين المتن والهوامش (em)
  // إعدادات النص المتقدمة
  fontWeight:400,         // 300..800
  paraGap:0.7,            // 0.2..2.2 em
  letterSpacing:0,        // -0.02..0.12 em
  inkSecondary:'',        // لون النص الثانوي/المصطلحات/الحواشي الخفيفة
  textContrast:100,       // 85..130 %
  textStroke:0,           // 0..1.2 px
  textStrokeColor:'',     // لون حد الحروف الخفيف
  showTashkeel:1,         // إظهار/إخفاء التشكيل (غير تدميري)
  headingStyle:'ornate',  // ornate | bold | accent | plain
  quoteStyle:'border',    // border | tinted | italic | plain
  // إعدادات الخلفيات الورقية والرقمية
  bgPreset:'auto',        // auto | classic | warm | ivory | parchment | manuscript | lined | dotted | grid | calm | eink | dark | gray | custom
  bgTextureOpacity:0.38,  // 0..1
  bgPatternScale:100,     // 60..180 %
  bgPatternDir:'ltr',     // ltr | rtl | diag
  bgLineClarity:45,       // 15..100 %
  bgImage:'',             // DataURL محلية آمنة فقط
  bgImageOpacity:0.25,    // 0.05..0.9
  // إعدادات بطاقة الصفحة والتقليب
  pageCardShape:'flat',   // flat | paper | framed | rounded | elevated
  pageCardBg:'',          // لون بطاقة الصفحة المخصص
  pageCardBorderW:0,      // 0..6 px
  pageCardBorderColor:'', // لون إطار الصفحة
  pageCardRadius:14,      // 0..32 px
  pageCardShadow:16,      // 0..48 %
  pageCardSpacing:18,     // 6..48 px
  pageFlip:'curl',        // curl | simple | off
  // إعدادات التحديد والنسخ
  allowNativeCopy:1       // السماح بالتحديد والنسخ الأصلي للمتصفح داخل صفحة القراءة
};
const U={...D};
try{
  const stored=JSON.parse(localStorage.getItem('ab2')||'{}');
  if(stored&&typeof stored==='object'&&!Array.isArray(stored)){
    for(const k of Object.keys(D)){
      if(Object.prototype.hasOwnProperty.call(stored,k))U[k]=stored[k];
    }
  }
}catch(e){}
const save=()=>{try{localStorage.setItem('ab2',JSON.stringify(U));return true;}catch(e){try{if(typeof toast==='function')toast('تعذر حفظ إعدادات القارئ (المساحة المحلية ممتلئة)');}catch(_){}return false;}};
const RB=[['','','تلقائي'],['#ffffff','#111111','أبيض'],['#f4ecd8','#3b2f1d','ورقي'],['#1b1d21','#dcdcdc','داكن'],['#000000','#d6d6d6','OLED']];
const IC={
  bk:'M5 12h14M13 6l6 6-6 6',
  pv:'M9 6l6 6-6 6',
  nx:'M15 6l-6 6 6 6',
  sl:'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  mo:'M6 12m-1 0a1 1 0 102 0a1 1 0 10-2 0M12 12m-1 0a1 1 0 102 0a1 1 0 10-2 0M18 12m-1 0a1 1 0 102 0a1 1 0 10-2 0',
  toc:'M4 6h16M4 12h16M4 18h10',
  bm:'M7 4h10v16l-5-4-5 4z',
  hr:'M12 20s-7-4.5-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.5-7 10-7 10z',
  ln:'M10 14a4 4 0 005.5 0l3-3a4 4 0 00-5.5-5.5l-1 1M14 10a4 4 0 00-5.5 0l-3 3a4 4 0 005.5 5.5l1-1',
  cp:'M8 8h11v12H8zM5 16V4h11',
  dl:'M12 4v11M7 11l5 5 5-5M5 20h14',
  pr:'M7 9V4h10v5M7 17H5v-6h14v6h-2M7 14h10v6H7z',
  in:'M12 11v6M12 7.5h.01M12 3a9 9 0 100 18 9 9 0 000-18z',
  rm:'M5 5h14M5 10h14M5 15h14M5 20h8',
  f1:'M5 6l6 6-6 6M11 6l6 6-6 6',
  f2:'M19 6l-6 6 6 6M13 6l-6 6 6 6',
  fn:'M4 6h16M4 11h16M4 16h10M18 15v5M16 17h4',
  lib:'M4 5v14M9 5v14M14.5 6.5l4-1 2 13.5-4 1z',
  se:'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4.5 4.5'
};
const svg=d=>'url("data:image/svg+xml,'+encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='#000' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'><path d='${d}'/></svg>`)+'")';
const ico=(b,k,c)=>{if(!b)return;b.style.setProperty('--i',svg(IC[k]));if(c)b.classList.add(c)};

/* -------- تطبيق تفضيلات القراءة والحواشي -------- */
const apply=()=>{
  const rb=RB[Number(U.rbi)||0]||RB[0],computed=getComputedStyle(R);
  const reader=U.rbg||rb[0]||computed.getPropertyValue('--alb-reader-default').trim()||computed.getPropertyValue('--reader').trim()||'#fffdf8';
  const ink=U.rink||rb[1]||computed.getPropertyValue('--alb-rink-default').trim()||computed.getPropertyValue('--ink').trim()||'#28352f';
  R.style.setProperty('--reader',reader,'important');
  R.style.setProperty('--rink',ink,'important');
  const isDarkHex=hex=>{const h=String(hex||'').trim().replace('#','');if(!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(h))return false;const f=h.length===3?h.split('').map(x=>x+x).join(''):h;const r=parseInt(f.slice(0,2),16),g=parseInt(f.slice(2,4),16),b=parseInt(f.slice(4,6),16);return (0.299*r+0.587*g+0.114*b)<110;};
  const readerIsDark=isDarkHex(reader);
  R.dataset.readerTone=readerIsDark?'dark':'light';
  const pwEl=G('pageWrap');if(pwEl)pwEl.style.colorScheme=readerIsDark?'dark':'light';
  B.classList.toggle('nohide',!U.hide);
  B.classList.toggle('nosel',!U.sel);
  B.classList.toggle('nolab',!U.lab);
  R.style.setProperty('--rpad',Math.max(0,Math.min(80,U.pad==null||U.pad===''||Number.isNaN(Number(U.pad))?16:Number(U.pad)))+'px');
  R.style.setProperty('--bri',String(Math.max(.5,Math.min(1,Number(U.bri)||1))));
  const rawWarm=Math.max(0,Math.min(.35,Number(U.warm)||0));
  const effWarm=readerIsDark?Math.min(rawWarm,.08):rawWarm;
  R.style.setProperty('--warm',String(effWarm));
  const warmEl=G('warm');if(warmEl)warmEl.style.opacity=effWarm>0?String(effWarm):'0';

  // خصائص الحواشي الحديثة
  const validModes=['both','popup','bottom','collapsible','hidden'];
  const fnMode=validModes.includes(U.fnMode)?U.fnMode:'both';
  B.dataset.fnMode=fnMode;
  B.dataset.fnDivider=['ornate','line','double','none'].includes(U.fnDivider)?U.fnDivider:'ornate';
  B.dataset.fnStyle=['sup','badge','paren'].includes(U.fnStyle)?U.fnStyle:'sup';
  B.classList.toggle('fn-hide-refs',!U.fnRefs);
  B.classList.toggle('fn-hide-backlink',!U.fnBacklink);
  B.classList.toggle('fn-no-print',!U.fnPrint);
  B.classList.toggle('fn-raw-view',!!U.fnRawView);
  const fnSizePct=Math.max(65,Math.min(105,Number(U.fnSize)||80));
  const fnLH=Math.max(1.4,Math.min(2.6,Number(U.fnLineH)||1.85));
  R.style.setProperty('--fn-size',(fnSizePct/100)+'em');
  R.style.setProperty('--fn-lh',String(fnLH));
  R.style.setProperty('--fn-font',U.fnFont==='match'||!U.fnFont?'var(--rf, AmiriLocal), serif':U.fnFont);
  const defFnColor=computed.getPropertyValue('--alb-fn-color-default').trim()||'';
  if(U.fnColor)R.style.setProperty('--fn-color',String(U.fnColor));
  else if(defFnColor)R.style.setProperty('--fn-color',defFnColor);
  else R.style.removeProperty('--fn-color');
  if(U.fnDividerColor)R.style.setProperty('--fn-divider-color',String(U.fnDividerColor));else R.style.removeProperty('--fn-divider-color');
  const fnDivW=Math.max(1,Math.min(4,Number(U.fnDividerWidth)||1));
  R.style.setProperty('--fn-divider-w',fnDivW+'px');
  const fnGap=Math.max(0.8,Math.min(3.0,Number(U.fnGap)||1.7));
  R.style.setProperty('--fn-gap',fnGap.toFixed(2)+'em');

  // خصائص النص المتقدمة
  const fw=Math.max(300,Math.min(800,Number(U.fontWeight)||400));
  R.style.setProperty('--r-weight',String(fw));
  const pgGap=Math.max(0.15,Math.min(2.4,U.paraGap==null?0.7:Number(U.paraGap)));
  R.style.setProperty('--r-para-gap',pgGap.toFixed(2)+'em');
  const lsp=Math.max(-0.02,Math.min(0.12,Number(U.letterSpacing)||0));
  R.style.setProperty('--r-letter-sp',lsp.toFixed(3)+'em');
  if(U.inkSecondary)R.style.setProperty('--r-ink2',String(U.inkSecondary));else R.style.removeProperty('--r-ink2');
  const tc=Math.max(85,Math.min(130,Number(U.textContrast)||100));
  R.style.setProperty('--r-text-contrast',(tc/100).toFixed(2));
  const ts=Math.max(0,Math.min(1.2,Number(U.textStroke)||0));
  R.style.setProperty('--r-stroke-w',ts.toFixed(2)+'px');
  R.style.setProperty('--r-stroke-color',U.textStrokeColor||'currentColor');
  B.dataset.headingStyle=['ornate','bold','accent','plain'].includes(U.headingStyle)?U.headingStyle:'ornate';
  B.dataset.quoteStyle=['border','tinted','italic','plain'].includes(U.quoteStyle)?U.quoteStyle:'border';
  B.classList.toggle('hide-tashkeel',!U.showTashkeel);
  applyTashkeelVisibility(G('pageBody'),!!U.showTashkeel);

  // خصائص الخلفيات الورقية والرقمية
  const validBgPresets=['auto','classic','warm','ivory','parchment','manuscript','lined','dotted','grid','calm','eink','dark','gray','custom'];
  const bgPreset=validBgPresets.includes(U.bgPreset)?U.bgPreset:'auto';
  B.dataset.bgPreset=bgPreset;
  const bgTexOp=Math.max(0,Math.min(1,U.bgTextureOpacity==null?0.38:Number(U.bgTextureOpacity)));
  R.style.setProperty('--r-bg-tex-op',bgTexOp.toFixed(2));
  const bgScale=Math.max(60,Math.min(180,Number(U.bgPatternScale)||100));
  R.style.setProperty('--r-bg-scale',bgScale+'%');
  R.style.setProperty('--r-bg-line-px',Math.round(28*(bgScale/100))+'px');
  B.dataset.bgPatternDir=['ltr','rtl','diag'].includes(U.bgPatternDir)?U.bgPatternDir:'ltr';
  const bgClar=Math.max(15,Math.min(100,Number(U.bgLineClarity)||45));
  R.style.setProperty('--r-bg-line-alpha',(bgClar/100*0.28).toFixed(3));
  const safeImg=typeof U.bgImage==='string'&&/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(U.bgImage)?U.bgImage:'';
  if(safeImg){
    R.style.setProperty('--r-bg-image',`url("${safeImg}")`);
    R.style.setProperty('--r-bg-img-op',Math.max(0.05,Math.min(0.9,Number(U.bgImageOpacity)||0.25)).toFixed(2));
    B.classList.add('has-r-bg-image');
  }else{
    R.style.removeProperty('--r-bg-image');
    B.classList.remove('has-r-bg-image');
  }

  // خصائص بطاقة الصفحة والتقليب
  const validCardShapes=['flat','paper','framed','rounded','elevated'];
  B.dataset.pageCardShape=validCardShapes.includes(U.pageCardShape)?U.pageCardShape:'flat';
  if(U.pageCardBg)R.style.setProperty('--r-card-bg',String(U.pageCardBg));else R.style.removeProperty('--r-card-bg');
  R.style.setProperty('--r-card-bw',Math.max(0,Math.min(6,Number(U.pageCardBorderW)||0))+'px');
  if(U.pageCardBorderColor)R.style.setProperty('--r-card-bc',String(U.pageCardBorderColor));else R.style.removeProperty('--r-card-bc');
  R.style.setProperty('--r-card-rad',Math.max(0,Math.min(32,U.pageCardRadius==null?14:Number(U.pageCardRadius)))+'px');
  R.style.setProperty('--r-card-sh',Math.max(0,Math.min(48,U.pageCardShadow==null?16:Number(U.pageCardShadow)))+'%');
  R.style.setProperty('--r-card-gap',Math.max(6,Math.min(48,U.pageCardSpacing==null?18:Number(U.pageCardSpacing)))+'px');
  B.dataset.pageFlip=['curl','simple','off'].includes(U.pageFlip)?U.pageFlip:'curl';

  // التحكم بالنسخ والتحديد الأصلي للمتصفح داخل صفحة القراءة فقط
  B.classList.toggle('no-native-copy',!U.allowNativeCopy);

  // حدّث حالة طي الحواشي إذا تغير الوضع
  document.querySelectorAll('#pageBody .fn-block').forEach(blk=>{
    if(fnMode==='collapsible'){
      blk.classList.add('is-collapsible');
      if(blk.dataset.userToggled!=='1')blk.classList.toggle('is-collapsed',!!U.fnCollapsedDefault);
    }else{
      blk.classList.remove('is-collapsible','is-collapsed');
    }
  });
};

// حفظ النص الأصلي بأمان داخل WeakMap لإخفاء/إظهار التشكيل دون أي تعديل على البيانات
const origTashkeelMap=new WeakMap();
const TASHKEEL_RE=/[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
function applyTashkeelVisibility(root,show){
  if(!root)return;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  let node;
  while((node=walker.nextNode())){
    if(node.parentElement?.closest('input,textarea,select,button,[data-fn-ui="1"]'))continue;
    if(!show){
      if(!origTashkeelMap.has(node)){
        if(!TASHKEEL_RE.test(node.nodeValue||'')){TASHKEEL_RE.lastIndex=0;continue;}
        TASHKEEL_RE.lastIndex=0;
        origTashkeelMap.set(node,node.nodeValue);
      }
      const orig=origTashkeelMap.get(node);
      const stripped=orig.replace(TASHKEEL_RE,'');
      if(node.nodeValue!==stripped)node.nodeValue=stripped;
    }else if(origTashkeelMap.has(node)){
      const orig=origTashkeelMap.get(node);
      if(node.nodeValue!==orig)node.nodeValue=orig;
    }
  }
}

window.applyReaderPreferences=apply;
const set=(k,v)=>{U[k]=v;save();apply();updateFnPreview?.()};

function buildBodyWithTextRefs(container,bodyText,items,pageNum){
  const FE=window.MaktabatunaFootnoteEngine;
  const normKey=k=>FE?FE.normalizeMarkerKey(k):toWestern(k);
  // بناء خريطة العلامات المتوفرة في الحواشي لربط الإشارات في المتن فقط
  const keyMap=new Map();
  for(const it of items){
    if(it.hasMarker&&it.key){
      const nk=normKey(it.key);
      if(nk&&!keyMap.has(nk))keyMap.set(nk,it);
    }
  }
  const bodyDiv=document.createElement('div');
  bodyDiv.className='pre fn-main-text';
  if(!keyMap.size){
    bodyDiv.textContent=bodyText;
    container.appendChild(bodyDiv);
    return;
  }
  const refs=FE&&typeof FE.scanBodyRefs==='function'
    ? FE.scanBodyRefs(bodyText)
    : (()=>{
        const re=/\(([٠-٩۰-۹0-9*†‡]+)\)|\[([٠-٩۰-۹0-9*†‡]+)\]|﴿([٠-٩۰-۹0-9*†‡]+)﴾|\{([٠-٩۰-۹0-9*†‡]+)\}|«([٠-٩۰-۹0-9*†‡]+)»|\^([٠-٩۰-۹0-9*†‡]+)|([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g;
        const arr=[];let mm;
        while((mm=re.exec(bodyText))){
          const rawMark=mm[1]||mm[2]||mm[3]||mm[4]||mm[5]||mm[6]||mm[7];
          arr.push({raw:mm[0],rawMark,normMark:toWestern(rawMark),start:mm.index,end:mm.index+mm[0].length});
        }
        return arr;
      })();
  let last=0,frag=document.createDocumentFragment();
  const refOcc=new Map();
  for(const r of refs){
    if(r.start<last)continue;
    const hit=keyMap.get(r.normMark);
    if(!hit)continue;
    if(r.start>last)frag.appendChild(document.createTextNode(bodyText.slice(last,r.start)));
    const a=document.createElement('a');
    const safeKey=encodeURIComponent(r.normMark).replace(/%/g,'_');
    const fnId=`fn-p${pageNum}-t-${safeKey}`;
    const baseRefId=`fnref-p${pageNum}-t-${safeKey}`;
    const occ=(refOcc.get(r.normMark)||0)+1;
    refOcc.set(r.normMark,occ);
    const uniqRefId=occ===1?baseRefId:`${baseRefId}-${occ}`;
    a.className='fnref';
    a.href='#'+fnId;
    a.id=uniqRefId;
    if(!hit.firstRefId)hit.firstRefId=uniqRefId;
    a.dataset.fnRef=fnId;
    a.dataset.fnLabel=r.rawMark;
    a.setAttribute('role','doc-noteref');
    a.setAttribute('aria-label','حاشية '+r.rawMark);
    a.textContent=r.raw;
    frag.appendChild(a);
    last=r.end;
  }
  if(last<bodyText.length)frag.appendChild(document.createTextNode(bodyText.slice(last)));
  bodyDiv.appendChild(frag);
  container.appendChild(bodyDiv);
}

function buildFootnotesBlock(pageNum,items,dividerText,source,meta={}){
  const FE=window.MaktabatunaFootnoteEngine;
  const TYPE_LABELS=FE?.TYPE_LABELS||{footnote:'هامش'};
  const sec=document.createElement('section');
  sec.className='footnotes fn-block';
  sec.dataset.fnSource=source||'text';
  sec.dataset.fnPage=String(pageNum);
  if(meta.manualOverride)sec.dataset.fnManual='1';
  if(meta.suggested)sec.dataset.fnSuggested='1';
  sec.setAttribute('role','doc-endnotes');
  sec.setAttribute('aria-label','الحواشي');

  // الحفاظ على نص الفاصل الأصلي غير مرئي لحساب الإزاحات بدقة عند الحاجة + فاصل بصري زخرفي
  if(dividerText){
    const rawSep=document.createElement('span');
    rawSep.className='fn-raw-sep';
    rawSep.setAttribute('aria-hidden','true');
    rawSep.textContent=dividerText.endsWith('\n')?dividerText:(dividerText+'\n');
    sec.appendChild(rawSep);
  }

  // شريط عنوان الحواشي القابل للطي + زر التصحيح اليدوي (يُستبعدان من فهارس التمييز عبر data-fn-ui="1")
  const hdrWrap=document.createElement('div');
  hdrWrap.className='fn-header-wrap';
  hdrWrap.dataset.fnUi='1';
  const hdr=document.createElement('button');
  hdr.type='button';
  hdr.className='fn-header';
  hdr.dataset.fnUi='1';
  const count=items.filter(x=>x.rawText.trim().length>0).length;
  const statusTag=meta.manualOverride?' <span class="fn-type-badge" data-fn-ui="1">يدوي</span>':(meta.suggested?' <span class="fn-type-badge" data-fn-ui="1">مقترح</span>':'');
  hdr.innerHTML=`<span class="fn-header-title">الحواشي <span class="fn-count">${fmt(count)}</span>${statusTag}</span><span class="fn-chev" aria-hidden="true">⌄</span>`;
  hdr.onclick=()=>{
    sec.dataset.userToggled='1';
    sec.classList.toggle('is-collapsed');
  };
  const editBtn=document.createElement('button');
  editBtn.type='button';
  editBtn.className='fn-header-edit';
  editBtn.dataset.fnUi='1';
  editBtn.title='تصحيح فصل وتصنيف هوامش هذه الصفحة';
  editBtn.textContent='تصحيح';
  editBtn.onclick=ev=>{ev.preventDefault();ev.stopPropagation();openFnEditor(S.cur?.key,pageNum);};
  hdrWrap.append(hdr,editBtn);
  sec.appendChild(hdrWrap);

  const body=document.createElement('div');
  body.className='fn-list';

  for(let idx=0;idx<items.length;idx++){
    const it=items[idx];
    const row=document.createElement('div');
    const safeKey=encodeURIComponent(it.key||'').replace(/%/g,'_');
    const fnId=`fn-p${pageNum}-t-${it.hasMarker?safeKey:('i'+idx)}`;
    const isSpacer=!it.rawText.trim();
    row.className=isSpacer?'fn-item fn-spacer':'fn-item';
    row.id=fnId;
    row.dataset.fnId=fnId;
    row.dataset.fnIdx=String(idx);
    row.dataset.fnLabel=it.label||String(idx+1);
    if(it.type&&it.type!=='footnote'&&TYPE_LABELS[it.type]){
      const tb=document.createElement('span');
      tb.className='fn-type-badge';
      tb.dataset.fnUi='1';
      tb.textContent=TYPE_LABELS[it.type];
      row.appendChild(tb);
    }
    const txtSpan=document.createElement('span');
    txtSpan.className='fn-item-text pre';
    txtSpan.textContent=it.rawText;
    row.appendChild(txtSpan);
    if(it.firstRefId){
      const back=document.createElement('button');
      back.type='button';
      back.className='fn-back';
      back.dataset.fnUi='1';
      back.dataset.fnBack=it.firstRefId;
      back.title='العودة إلى موضع الإشارة في المتن';
      back.setAttribute('aria-label','العودة إلى المتن');
      back.textContent='↩';
      row.appendChild(back);
    }
    body.appendChild(row);
    it.id=fnId;
    it.el=row;
  }

  sec.appendChild(body);
  if(U.fnMode==='collapsible'){
    sec.classList.add('is-collapsible');
    if(U.fnCollapsedDefault)sec.classList.add('is-collapsed');
  }
  return sec;
}

function renderPlainTextWithFootnotes(rec,pageNum,bookKey){
  const wrap=document.createElement('div');
  wrap.className='fn-page-root';
  wrap.dataset.fnPage=String(pageNum);
  const raw=String(rec?.text||'');
  const FE=window.MaktabatunaFootnoteEngine;
  const FS=window.MaktabatunaFootnoteStore;

  // وضع العرض الأصلي غير المفصول بناءً على رغبة المستخدم
  if(U.fnRawView){
    const ban=document.createElement('div');
    ban.className='fn-raw-banner';
    ban.dataset.fnUi='1';
    ban.innerHTML='<span>وضع العرض الأصلي (النص الخام دون فصل)</span>';
    const bOn=document.createElement('button');
    bOn.type='button';bOn.textContent='تفعيل الفصل الذكي';
    bOn.onclick=()=>{set('fnRawView',0);if(S.cur)window.refreshCurrentReaderPage?.(S.cur.page);};
    ban.appendChild(bOn);
    wrap.appendChild(ban);
    const d=document.createElement('div');d.className='pre';d.textContent=raw;wrap.appendChild(d);
    wrap._fnList=[];
    return wrap;
  }

  // ١) الأولوية القصوى للتصحيح اليدوي المحفوظ
  const ov=(bookKey&&FS?.getOverride)?FS.getOverride(bookKey,pageNum):null;
  if(ov&&FE?.applyManualOverride){
    const mr=FE.applyManualOverride(raw,ov);
    if(mr&&mr.hasFootnotes){
      buildBodyWithTextRefs(wrap,mr.bodyText,mr.items,pageNum);
      wrap.appendChild(buildFootnotesBlock(pageNum,mr.items,mr.dividerText,'manual',{manualOverride:true}));
      wrap._fnList=mr.items.filter(x=>x.rawText.trim()).map(x=>({
        id:x.id,label:x.label||'•',text:x.rawText.trim(),html:'',refId:x.firstRefId||'',type:x.type||'footnote',confidence:'high'
      }));
      return wrap;
    }
    if(mr){
      const d=document.createElement('div');d.className='pre';d.textContent=raw;wrap.appendChild(d);
      wrap._fnList=[];
      return wrap;
    }
  }

  // ٢) الهوامش البنيوية الصريحة المستخرجة من EPUB / HTML / DOCX / FB2 / ODT
  const rawStruct=rec?.footnotes||rec?.footnote||rec?.notes||rec?.hamesh||rec?.hashia||rec?.margin;
  if(rawStruct){
    if(FE?.analyzeStructuredFootnotes){
      const arr=Array.isArray(rawStruct)?rawStruct:[rawStruct];
      const sr=FE.analyzeStructuredFootnotes(raw,arr);
      if(sr&&sr.hasFootnotes){
        buildBodyWithTextRefs(wrap,sr.bodyText,sr.items,pageNum);
        wrap.appendChild(buildFootnotesBlock(pageNum,sr.items,'','structured',{confidence:'high'}));
        wrap._fnList=sr.items.filter(x=>x.rawText.trim()).map(x=>({
          id:x.id,label:x.label||'•',text:x.rawText.trim(),html:'',refId:x.firstRefId||'',type:x.type||'footnote',confidence:'high'
        }));
        return wrap;
      }
    }
    const structured=normalizeStructuredFootnotes(rawStruct);
    if(structured){
      buildBodyWithTextRefs(wrap,raw,structured.items,pageNum);
      wrap.appendChild(buildFootnotesBlock(pageNum,structured.items,'','structured'));
      wrap._fnList=structured.items.filter(x=>x.rawText.trim()).map(x=>({
        id:x.id,label:x.label||'•',text:x.rawText.trim(),html:'',refId:x.firstRefId||'',type:'footnote',confidence:'high'
      }));
      return wrap;
    }
  }

  if(!U.fnAutoParse){
    const d=document.createElement('div');d.className='pre';d.textContent=raw;wrap.appendChild(d);
    wrap._fnList=[];
    return wrap;
  }

  // ٣) التحليل الذكي متعدد الأدلة
  const res=FE?.analyzePageText?FE.analyzePageText(raw,null):unifiedParseRawTextFootnotes(raw);
  if(res&&res.hasFootnotes){
    buildBodyWithTextRefs(wrap,res.bodyText,res.items,pageNum);
    wrap.appendChild(buildFootnotesBlock(pageNum,res.items,res.dividerText,'text',{confidence:res.confidence}));
    wrap._fnList=res.items.filter(x=>x.rawText.trim()).map(x=>({
      id:x.id,label:x.label||'•',text:x.rawText.trim(),html:'',refId:x.firstRefId||'',type:x.type||'footnote',confidence:x.confidence||'high'
    }));
    return wrap;
  }

  // ٤) حالة متوسطة الثقة (غير مؤكدة) — نحمي المتن افتراضياً أو نعرضها مقترحة حسب اختيار المستخدم
  if(res&&res.status==='uncertain'&&res.suggestedSplit){
    if(U.fnConfidence==='medium'){
      const sg=res.suggestedSplit;
      buildBodyWithTextRefs(wrap,sg.bodyText,sg.items,pageNum);
      wrap.appendChild(buildFootnotesBlock(pageNum,sg.items,sg.dividerText,'text',{suggested:true,confidence:'medium'}));
      wrap._fnList=sg.items.filter(x=>x.rawText.trim()).map(x=>({
        id:x.id,label:x.label||'•',text:x.rawText.trim(),html:'',refId:x.firstRefId||'',type:x.type||'footnote',confidence:'medium'
      }));
      return wrap;
    }
    const bar=document.createElement('div');
    bar.className='fn-suggest-bar';
    bar.dataset.fnUi='1';
    bar.innerHTML=`<span>توجد هوامش محتملة بهذه الصفحة (ثقة متوسطة ${Math.round((res.score||0)*100)}%) — لم تُفصل آلياً لحماية المتن.</span>`;
    const revBtn=document.createElement('button');
    revBtn.type='button';revBtn.textContent='مراجعة وتصحيح';
    revBtn.onclick=()=>openFnEditor(bookKey||S.cur?.key,pageNum);
    bar.appendChild(revBtn);
    const d=document.createElement('div');d.className='pre';d.textContent=raw;
    wrap.append(d,bar);
    wrap._fnList=[];
    return wrap;
  }

  const d=document.createElement('div');d.className='pre';d.textContent=raw;wrap.appendChild(d);
  wrap._fnList=[];
  return wrap;
}

function extractHrefFragment(href){
  if(!href)return '';
  const s=String(href).trim();
  const h=s.indexOf('#');
  if(h===-1)return '';
  try{return decodeURIComponent(s.slice(h+1)).trim()}catch(_){return s.slice(h+1).trim()}
}

function hasEpubType(el,token){
  if(!el||el.nodeType!==1)return false;
  const vals=[
    el.getAttribute?.('epub:type')||'',
    el.getAttributeNS?el.getAttributeNS('http://www.idpf.org/2007/ops','type')||'':'',
    el.getAttribute?.('role')||''
  ].join(' ').toLowerCase();
  if(!vals.trim())return false;
  const tokens=vals.split(/\s+/);
  return tokens.some(t=>t===token||t.includes(token));
}

const FN_CONTAINER_CLASS_RE=/^(?:footnotes?|endnotes?|fn-block|fn|fns|notes|hashia|hamesh|margin-notes?|foot|page-notes?)$/i;
const FN_CONTAINER_ID_RE=/^(?:footnotes?|endnotes?|fn-block|hamesh|hashia)$/i;

function isFootnoteBlockEl(el){
  if(!el||el.nodeType!==1)return false;
  if(el.classList){
    for(const c of el.classList){if(FN_CONTAINER_CLASS_RE.test(c)&&!/^(?:footnote|fn|note|margin-note)$/i.test(c))return true;}
  }
  if(el.id&&FN_CONTAINER_ID_RE.test(el.id))return true;
  if(hasEpubType(el,'footnotes')||hasEpubType(el,'endnotes'))return true;
  const role=String(el.getAttribute?.('role')||'').toLowerCase();
  if(role==='doc-endnotes'||role==='doc-footnotes')return true;
  return false;
}

function findFootnoteBlocks(root){
  if(!root||!root.querySelectorAll)return [];
  const out=[],seen=new Set();
  const push=el=>{if(el&&!seen.has(el)){seen.add(el);out.push(el);}};
  if(root.nodeType===1&&isFootnoteBlockEl(root))push(root);
  root.querySelectorAll('section.footnotes,div.footnotes,footer.footnotes,ol.footnotes,ul.footnotes,section.endnotes,div.endnotes,section.notes,div.notes,div.fn-block,section.fn-block,div.fns,div.hamesh,div.hashia,div.margin-notes,[id="footnotes"],[id="endnotes"],[id="fn-block"],[id="hamesh"],[id="hashia"],[role="doc-endnotes"],[role="doc-footnotes"]').forEach(push);
  root.querySelectorAll('section,div,footer,ol,ul').forEach(el=>{
    if(isFootnoteBlockEl(el))push(el);
  });
  return out;
}

function findStandaloneFootnotes(root,blocks){
  if(!root||!root.querySelectorAll)return [];
  const out=[],seen=new Set();
  root.querySelectorAll('aside,div.footnote,p.footnote,p.footnote-text,p.hamesh,p.hashia,p.fn,div.hamesh,div.hashia,div.margin-note,li.footnote,footer').forEach(el=>{
    if(seen.has(el))return;
    const tag=el.tagName?.toLowerCase()||'';
    const cls=[...(el.classList||[])].map(c=>c.toLowerCase());
    const hasFnClass=cls.some(c=>/^(?:footnote|footnote-text|hamesh|hashia|margin-note|fn|fn-item|note)$/.test(c));
    const isFooterWithFn=tag==='footer'&&Boolean(el.textContent&&matchFnStart(el.textContent.trim().split('\n')[0]||''));
    const isFn=hasFnClass||isFooterWithFn||hasEpubType(el,'footnote')||hasEpubType(el,'doc-footnote')||el.getAttribute?.('role')==='doc-footnote'||(tag==='aside'&&el.getAttribute?.('role')==='note');
    if(!isFn)return;
    if(blocks.some(b=>b===el||b.contains(el)))return;
    seen.add(el);out.push(el);
  });
  return out;
}

function extractHrFootnoteBlock(node){
  if(!node||!node.querySelectorAll)return null;
  const hrs=[...node.querySelectorAll('hr')];
  for(let i=hrs.length-1;i>=0;i--){
    const hr=hrs[i];
    if(hr.closest('.fn-block,.footnotes'))continue;
    const parent=hr.parentElement;
    if(!parent)continue;
    const sibs=[];
    let cur=hr.nextElementSibling;
    while(cur){sibs.push(cur);cur=cur.nextElementSibling;}
    if(!sibs.length)continue;
    const hrCls=String(hr.className||'').toLowerCase();
    const firstTxt=(sibs[0].textContent||'').trim();
    const isFnHr=/foot|fn|note|hamesh|hashia/.test(hrCls)||Boolean(matchFnStart(firstTxt))||sibs.some(el=>el.querySelector?.('a[role="doc-backlink"],.fn-back')||Boolean(matchFnStart((el.textContent||'').trim())));
    if(!isFnHr)continue;
    const sec=document.createElement('section');
    sec.className='footnotes fn-block';
    sec.dataset.fnSource='xhtml-hr';
    hr.remove();
    for(const s of sibs)sec.appendChild(s);
    parent.appendChild(sec);
    return sec;
  }
  return null;
}

function convertInlineTextDividedFootnotesInXhtml(node,pageNum){
  if(!node||!U.fnAutoParse)return false;
  // إذا كان ملف XHTML يغلّف النص الخام داخل عنصر <pre> أو <div class="pre"> أو فقرات <p> بفاصل نصي
  const singlePre=node.querySelectorAll(':scope>pre,:scope>div.pre');
  if(singlePre.length===1&&node.children.length<=2){
    const raw=singlePre[0].textContent||'';
    const parsed=parseRawTextFootnotes(raw);
    if(parsed){
      const frag=document.createDocumentFragment();
      buildBodyWithTextRefs(frag,parsed.bodyText,parsed.items,pageNum);
      const blk=buildFootnotesBlock(pageNum,parsed.items,parsed.dividerText,'xhtml-text');
      frag.appendChild(blk);
      singlePre[0].replaceWith(frag);
      node._fnList=parsed.items.filter(x=>x.rawText.trim()).map(x=>({
        id:x.id,label:x.label||'•',text:x.rawText.trim(),html:'',refId:x.firstRefId||''
      }));
      return true;
    }
  }
  const kids=[...node.children].filter(el=>/^(?:P|DIV)$/i.test(el.tagName||''));
  if(kids.length<2)return false;
  let divIdx=-1;
  for(let i=kids.length-2;i>=1;i--){
    const t=(kids[i].textContent||'').trim();
    if(!t)continue;
    const isHdr=FN_HEADER_RE.test(t);
    const isDiv=FN_DIVIDER_RE.test(t);
    if(!isHdr&&!isDiv)continue;
    const below=kids.slice(i+1).filter(el=>(el.textContent||'').trim().length>0);
    if(!below.length)continue;
    const firstBelow=(below[0].textContent||'').trim();
    if(isHdr||matchFnStart(firstBelow)||FN_STRICT_RULE_RE.test(t)){divIdx=i;break;}
  }
  if(divIdx===-1)return false;
  const sec=document.createElement('section');
  sec.className='footnotes fn-block';
  sec.dataset.fnSource='xhtml-text';
  sec.dataset.fnPage=String(pageNum);
  const sepEl=kids[divIdx];
  const rawSep=document.createElement('span');
  rawSep.className='fn-raw-sep';
  rawSep.setAttribute('aria-hidden','true');
  rawSep.textContent=(sepEl.textContent||'')+'\n';
  sec.appendChild(rawSep);
  const toMove=kids.slice(divIdx+1);
  sepEl.replaceWith(sec);
  for(const el of toMove){el.classList.add('fn-item');sec.appendChild(el);}
  return true;
}

function isFootnoteRefEl(el){
  if(!el||el.nodeType!==1)return false;
  const tag=el.tagName.toLowerCase();
  if(tag!=='a'&&tag!=='span'&&tag!=='button')return false;
  if(el.classList?.contains('fnref')||el.classList?.contains('footnote-ref')||el.classList?.contains('note-ref'))return true;
  if(el.hasAttribute?.('data-fn-ref'))return true;
  if(hasEpubType(el,'noteref')||el.getAttribute?.('role')==='doc-noteref')return true;
  if(tag==='a'){
    const href=String(el.getAttribute('href')||el.getAttribute('xlink:href')||'').toLowerCase();
    if(href.includes('#')){
      if(el.parentElement?.tagName?.toLowerCase()==='sup')return true;
      if(/#(?:_?ftn|fn|note|endnote|footnote|n\d+)/i.test(href))return true;
    }
  }
  return false;
}

function findFootnoteRefs(root,blocks=[]){
  if(!root||!root.querySelectorAll)return [];
  const out=[],seen=new Set();
  root.querySelectorAll('a,span[data-fn-ref],span.fnref').forEach(el=>{
    if(seen.has(el))return;
    if(!isFootnoteRefEl(el))return;
    if(blocks.some(b=>b.contains(el)))return;
    seen.add(el);out.push(el);
  });
  return out;
}

function normalizeXhtmlFootnotes(node,pageNum){
  if(!node)return [];
  const scopePrefix=`fn-p${pageNum}-`;
  const idMap=new Map();

  // اكتشاف جميع كتل الحواشي وعناصرها (دعم كامل لـ XHTML وHTML Fallback و<hr> والفاصل النصي داخل XHTML)
  const rawBlocks=findFootnoteBlocks(node);
  const standaloneAsides=findStandaloneFootnotes(node,rawBlocks);
  if(!rawBlocks.length&&!standaloneAsides.length){
    const hrBlk=extractHrFootnoteBlock(node);
    if(hrBlk)rawBlocks.push(hrBlk);
    else if(convertInlineTextDividedFootnotesInXhtml(node,pageNum)){
      if(Array.isArray(node._fnList)&&node._fnList.length)return node._fnList;
      const detected=findFootnoteBlocks(node);
      detected.forEach(b=>rawBlocks.push(b));
    }
  }

  // جمّع الحواشي المستقلة داخل قسم موحد أسفل الصفحة إذا لزم
  if(standaloneAsides.length&&!rawBlocks.length){
    const wrapSec=document.createElement('section');
    wrapSec.className='footnotes fn-block';
    wrapSec.dataset.fnSource='xhtml';
    wrapSec.dataset.fnPage=String(pageNum);
    wrapSec.setAttribute('role','doc-endnotes');
    for(const a of standaloneAsides){
      a.classList.add('fn-item');
      wrapSec.appendChild(a);
    }
    node.appendChild(wrapSec);
    rawBlocks.push(wrapSec);
  }

  // إذا كانت الكتلة <ol> أو <ul> لفّها داخل <section> لتبقى بنية HTML سليمة عند إضافة الترويسة
  for(let bi=0;bi<rawBlocks.length;bi++){
    const blk=rawBlocks[bi];
    if((blk.tagName==='OL'||blk.tagName==='UL')&&blk.parentNode){
      const wrapSec=document.createElement('section');
      wrapSec.className='footnotes fn-block';
      wrapSec.dataset.fnSource='xhtml';
      wrapSec.dataset.fnPage=String(pageNum);
      wrapSec.setAttribute('role','doc-endnotes');
      blk.parentNode.insertBefore(wrapSec,blk);
      wrapSec.appendChild(blk);
      rawBlocks[bi]=wrapSec;
    }
  }

  // تأكد من إعادة تسمية كل id داخل الحواشي لتفادي التصادم بين الصفحات في الوضع المتواصل
  rawBlocks.forEach(blk=>{
    blk.classList.add('footnotes','fn-block');
    blk.dataset.fnSource=blk.dataset.fnSource||'xhtml';
    blk.dataset.fnPage=String(pageNum);
    if(blk.id&&!blk.id.startsWith(scopePrefix)){const nid=scopePrefix+blk.id;idMap.set(blk.id,nid);blk.id=nid;}
    blk.querySelectorAll('[id]').forEach(el=>{
      const old=el.id;
      if(old&&!old.startsWith(scopePrefix)){
        const nid=scopePrefix+old;
        idMap.set(old,nid);
        el.id=nid;
      }
    });
  });

  // أيضا عيّن id مرجعي لأي إشارات حواشٍ في المتن (بما فيها #fn / #note / #endnote / #ftn)
  const refs=findFootnoteRefs(node,rawBlocks);
  const firstRefForTarget=new Map();
  refs.forEach((a,i)=>{
    const frag=a.dataset.fnRef||extractHrefFragment(a.getAttribute('href')||a.getAttribute('xlink:href'));
    if(!frag)return;
    a.classList.add('fnref');
    const cleanFrag=frag.replace(/^fn-p\d+-/,'');
    const newTargetId=idMap.get(frag)||idMap.get(cleanFrag)||(frag.startsWith(scopePrefix)?frag:(scopePrefix+frag));
    if(a.tagName.toLowerCase()==='a')a.setAttribute('href','#'+newTargetId);
    a.dataset.fnRef=newTargetId;
    if(!a.id){a.id=`fnref-p${pageNum}-${i}`;}else if(!a.id.startsWith('fnref-p')){a.id=`fnref-p${pageNum}-${a.id}`;}
    const lbl=(a.textContent||'').replace(/[()\[\]﴿﴾{}«»\s]/g,'').trim()||String(i+1);
    a.dataset.fnLabel=lbl;
    if(!firstRefForTarget.has(newTargetId))firstRefForTarget.set(newTargetId,a.id);
    if(!a.getAttribute('aria-label'))a.setAttribute('aria-label','حاشية '+lbl);
  });

  // بناء شريط العنوان القابل للطي وأزرار العودة السريعة للمتن
  const fnList=[];
  rawBlocks.forEach(blk=>{
    let items=[...blk.querySelectorAll(':scope>ol>li,:scope>ul>li,:scope>aside,:scope>div.fn-item,:scope>div.footnote,:scope>p[id]')];
    if(!items.length){
      items=[...blk.querySelectorAll('li[id],p[id],aside[id],div[id]')].filter(el=>el.parentElement===blk||el.parentElement?.parentElement===blk);
    }
    if(!items.length){
      items=[...blk.querySelectorAll(':scope>p,:scope>div,:scope>span,li')].filter(el=>!el.classList?.contains('fn-raw-sep')&&!el.hasAttribute?.('data-fn-ui')&&(el.textContent||'').trim().length>0);
    }
    if(!items.length&&(blk.textContent||'').trim().length>0){
      const wrapItem=document.createElement('div');
      wrapItem.className='fn-item';
      while(blk.firstChild)wrapItem.appendChild(blk.firstChild);
      blk.appendChild(wrapItem);
      items=[wrapItem];
    }
    // أزل أي عنوان قديم مكرر إذا كان موجوداً
    if(!blk.querySelector(':scope>.fn-header')){
      const hdr=document.createElement('button');
      hdr.type='button';
      hdr.className='fn-header';
      hdr.dataset.fnUi='1';
      hdr.innerHTML=`<span class="fn-header-title">الحواشي <span class="fn-count">${fmt(items.length||1)}</span></span><span class="fn-chev" aria-hidden="true">⌄</span>`;
      hdr.onclick=()=>{blk.dataset.userToggled='1';blk.classList.toggle('is-collapsed');};
      blk.prepend(hdr);
    }
    items.forEach((el,idx)=>{
      el.classList.add('fn-item');
      const fid=el.id||`${scopePrefix}x-${idx}`;
      el.id=fid;
      el.dataset.fnId=fid;
      const refId=firstRefForTarget.get(fid)||'';
      // حدّث روابط العودة الداخلية إن وُجدت
      el.querySelectorAll('a[href*="#"]').forEach(ba=>{
        if(/back|rev|↩|↑/.test(ba.textContent||'')||ba.getAttribute('role')==='doc-backlink'||ba.classList.contains('fnback')){
          ba.classList.add('fn-back');
          ba.dataset.fnUi='1';
          if(refId)ba.dataset.fnBack=refId;
        }
      });
      if(refId&&!el.querySelector('.fn-back')){
        const back=document.createElement('button');
        back.type='button';
        back.className='fn-back';
        back.dataset.fnUi='1';
        back.dataset.fnBack=refId;
        back.title='العودة إلى موضع الإشارة في المتن';
        back.setAttribute('aria-label','العودة إلى المتن');
        back.textContent='↩';
        el.appendChild(back);
      }
      const txt=(el.textContent||'').replace(/↩/g,'').trim();
      const labelMatch=txt.match(/^[\(\[]?([٠-٩۰-۹0-9*†‡]+)[\)\]\.\-–]?/);
      const lbl=el.dataset.fnLabel||(labelMatch?labelMatch[1]:String(idx+1));
      const clone=el.cloneNode(true);
      clone.querySelectorAll('[data-fn-ui="1"],.fn-back').forEach(z=>z.remove());
      fnList.push({id:fid,label:lbl,text:clone.textContent.trim(),html:clone.innerHTML,refId});
    });

    if(U.fnMode==='collapsible'){
      blk.classList.add('is-collapsible');
      if(U.fnCollapsedDefault)blk.classList.add('is-collapsed');
    }
  });

  node._fnList=fnList;
  return fnList;
}

/* -------- نافذة الحاشية المنبثقة الحديثة (#fnSheet) -------- */
const fnOv=mk('div',{id:'fnOv'});
const fnSheet=mk('div',{id:'fnSheet',role:'dialog','aria-modal':'true','aria-label':'عرض الحاشية'});
fnSheet.innerHTML=`
  <div class="fn-sheet-head">
    <span class="fn-sheet-badge" id="fnSheetBadge">حاشية</span>
    <span class="fn-sheet-title" id="fnSheetTitle">حواشي الصفحة</span>
    <button type="button" class="fn-sheet-close" id="fnSheetClose" aria-label="إغلاق">×</button>
  </div>
  <div class="fn-sheet-body" id="fnSheetBody"></div>
  <div class="fn-sheet-foot">
    <div class="fn-sheet-nav">
      <button type="button" id="fnSheetPrev" title="الحاشية السابقة">‹ السابقة</button>
      <span id="fnSheetIdx" class="small mute"></span>
      <button type="button" id="fnSheetNext" title="الحاشية التالية">التالية ›</button>
    </div>
    <div class="fn-sheet-actions">
      <button type="button" id="fnSheetEdit">تصحيح</button>
      <button type="button" id="fnSheetCopy">نسخ</button>
      <button type="button" id="fnSheetJump" class="pri">موضعها بالصفحة</button>
    </div>
  </div>`;
const fnEditOv=mk('div',{id:'fnEditOv'});
const fnEditModal=mk('div',{id:'fnEditModal',role:'dialog','aria-modal':'true','aria-label':'تصحيح هوامش الصفحة'});
fnEditModal.inert=true;fnEditModal.setAttribute('aria-hidden','true');
B.append(fnOv,fnSheet,fnEditOv,fnEditModal);
fnSheet.inert=true;fnSheet.setAttribute('aria-hidden','true');

let fnSheetState={list:[],index:0,returnRefId:''};
const openFnSheet=(list,index=0,returnRefId='')=>{
  if(!list||!list.length)return;
  G('tools')?.classList.remove('on');
  G('more')?.classList.remove('on');
  rs?.classList.remove('on');
  document.getElementById('ov')?.classList.remove('on');
  if(rs){rs.inert=true;rs.setAttribute('aria-hidden','true');}
  window.__closeBookMenu?.();
  window.closeBookTocSheet?.();
  window.__closeSelectMenu?.();
  fnSheetState={list,index:Math.max(0,Math.min(list.length-1,index)),returnRefId:returnRefId||''};
  renderFnSheet();
  fnSheet.inert=false;fnSheet.setAttribute('aria-hidden','false');
  fnSheet.classList.add('on');
  fnOv.classList.add('on');
  syncOverlayState();
};
const closeFnSheet=()=>{
  fnSheet.classList.remove('on');
  fnOv.classList.remove('on');
  fnSheet.inert=true;fnSheet.setAttribute('aria-hidden','true');
  syncOverlayState();
};
const renderFnSheet=()=>{
  const {list,index}=fnSheetState;
  const item=list[index];
  if(!item)return;
  const FE=window.MaktabatunaFootnoteEngine;
  const typeLbl=(item.type&&item.type!=='footnote'&&FE?.TYPE_LABELS?.[item.type])?(' · '+FE.TYPE_LABELS[item.type]):'';
  G('fnSheetBadge').textContent=item.label||'•';
  const c=S.cur,rec=c?.pages?.by?.get(c.page);
  G('fnSheetTitle').textContent=`حاشية صفحة ${rec?.label??c?.page??''}${typeLbl}`;
  const body=G('fnSheetBody');
  body.classList.toggle('is-xhtml',!!item.html);
  if(item.html){body.innerHTML=item.html;}else{body.textContent=item.text||'';}
  G('fnSheetIdx').textContent=`${fmt(index+1)} / ${fmt(list.length)}`;
  G('fnSheetPrev').disabled=index<=0;
  G('fnSheetNext').disabled=index>=list.length-1;
};
fnOv.onclick=closeFnSheet;
G('fnSheetClose').onclick=closeFnSheet;
G('fnSheetPrev').onclick=()=>{if(fnSheetState.index>0){fnSheetState.index--;renderFnSheet();}};
G('fnSheetNext').onclick=()=>{if(fnSheetState.index<fnSheetState.list.length-1){fnSheetState.index++;renderFnSheet();}};
G('fnSheetEdit').onclick=()=>{closeFnSheet();if(S.cur)openFnEditor(S.cur.key,S.cur.page);};
G('fnSheetCopy').onclick=()=>{
  const it=fnSheetState.list[fnSheetState.index];
  if(!it)return;
  const ref=S.cur?(' — '+citation(S.cur.page)):'';
  copyText(`[حاشية ${it.label}] ${it.text}${ref}`);
};

/* -------- نافذة التصحيح اليدوي لهوامش الصفحة (#fnEditModal) -------- */
let fnEditState={bookKey:'',page:0,raw:'',lines:[],splitLine:-1,endLine:null,typeOverrides:{}};
const closeFnEditor=()=>{
  fnEditModal.classList.remove('on');
  fnEditOv.classList.remove('on');
  fnEditModal.inert=true;fnEditModal.setAttribute('aria-hidden','true');
  syncOverlayState();
};
fnEditOv.onclick=closeFnEditor;

const renderFnEditorModal=()=>{
  const FE=window.MaktabatunaFootnoteEngine;
  const FS=window.MaktabatunaFootnoteStore;
  const TYPE_LABELS=FE?.TYPE_LABELS||{footnote:'هامش'};
  const {bookKey,page,lines,splitLine,endLine,typeOverrides}=fnEditState;
  const existingOv=FS?.getOverride?.(bookKey,page);
  const escT=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

  const linesHTML=lines.map((ln,idx)=>{
    const isStart=splitLine>=0&&idx===splitLine;
    const isInFn=splitLine>=0&&idx>=splitLine&&(endLine==null||idx<endLine);
    const cls='fn-edit-line'+(isStart?' is-split':'')+(isInFn&&!isStart?' is-fn-area':'');
    return `<div class="${cls}" data-line="${idx}" title="انقر لتعيين بداية الهوامش هنا"><span class="ln-no">${idx+1}</span><span class="ln-tx">${escT(ln)||' '}</span></div>`;
  }).join('');

  // معاينة البنود المقسمة لتصنيف النوع وتعديل العلامات
  let itemsHTML='';
  if(splitLine>=0&&FE?.applyManualOverride){
    const preview=FE.applyManualOverride(fnEditState.raw,{splitLine,endLine:endLine??undefined,typeOverrides});
    if(preview?.items?.length){
      itemsHTML=`<div class="fn-edit-items"><b>البنود المكتشفة (${fmt(preview.items.length)}) — يمكنك تصنيف كل بند:</b>`+
        preview.items.map((it,idx)=>{
          const curT=typeOverrides[idx]||it.type||'footnote';
          const opts=['footnote','author_note','editor_note','takhrij','citation','linguistic','commentary','continuation']
            .map(k=>`<option value="${k}"${curT===k?' selected':''}>${escT(TYPE_LABELS[k]||k)}</option>`).join('');
          return `<div class="fn-edit-item-row"><span class="fn-type-badge">${escT(it.label||('#'+(idx+1)))}</span><select data-fn-type-idx="${idx}">${opts}</select><span class="small mute" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escT((it.rawText||'').trim().slice(0,65))}</span></div>`;
        }).join('')+`</div>`;
    }
  }

  fnEditModal.innerHTML=`
    <div class="fn-edit-head">
      <b>تصحيح الهوامش — صفحة ${fmt(page)}</b>
      <button type="button" class="ghost small" id="fnEditClose">إغلاق</button>
    </div>
    <div class="fn-edit-body">
      <div class="small mute">انقر على السطر الذي تبدأ منه الهوامش في هذه الصفحة (يُحفظ التصحيح بشكل دائم ولا يمس الملف الأصلي):</div>
      <div class="fn-edit-lines">${linesHTML}</div>
      ${itemsHTML}
    </div>
    <div class="fn-edit-foot">
      <div class="row" style="gap:6px;flex-wrap:wrap">
        <button type="button" id="fnEditNoFn">لا توجد هوامش في هذه الصفحة</button>
        ${existingOv?'<button type="button" id="fnEditClear" class="danger">إلغاء التصحيح اليدوي</button>':''}
      </div>
      <div class="row" style="gap:6px">
        <button type="button" id="fnEditSave" class="pri"${splitLine<0?' disabled':''}>حفظ التصحيح</button>
      </div>
    </div>`;

  fnEditModal.querySelector('#fnEditClose').onclick=closeFnEditor;
  fnEditModal.querySelectorAll('.fn-edit-line').forEach(el=>{
    el.onclick=()=>{
      const idx=+el.dataset.line;
      fnEditState.splitLine=idx;
      renderFnEditorModal();
    };
  });
  fnEditModal.querySelectorAll('[data-fn-type-idx]').forEach(sel=>{
    sel.onchange=()=>{
      fnEditState.typeOverrides[+sel.dataset.fnTypeIdx]=sel.value;
    };
  });
  fnEditModal.querySelector('#fnEditNoFn').onclick=async()=>{
    await FS?.saveOverride?.(bookKey,page,{action:'no_footnotes'});
    if(S.cur?.key===bookKey&&S.cur?.pages?.list&&FS?.analyzeSingleBook){
      try{await FS.analyzeSingleBook(S.cur.m,S.cur.pages.list);}catch(_){}
    }
    closeFnEditor();
    if(S.cur?.key===bookKey)window.refreshCurrentReaderPage?.(page);
    toast('حُفظ: لا توجد هوامش في هذه الصفحة');
  };
  fnEditModal.querySelector('#fnEditClear')?.addEventListener('click',async()=>{
    await FS?.deleteOverride?.(bookKey,page);
    if(S.cur?.key===bookKey&&S.cur?.pages?.list&&FS?.analyzeSingleBook){
      try{await FS.analyzeSingleBook(S.cur.m,S.cur.pages.list);}catch(_){}
    }
    closeFnEditor();
    if(S.cur?.key===bookKey)window.refreshCurrentReaderPage?.(page);
    toast('أُلغي التصحيح اليدوي لهذه الصفحة');
  });
  fnEditModal.querySelector('#fnEditSave').onclick=async()=>{
    if(fnEditState.splitLine<0)return;
    await FS?.saveOverride?.(bookKey,page,{
      action:'split',
      splitLine:fnEditState.splitLine,
      endLine:fnEditState.endLine,
      typeOverrides:{...fnEditState.typeOverrides}
    });
    if(S.cur?.key===bookKey&&S.cur?.pages?.list&&FS?.analyzeSingleBook){
      try{await FS.analyzeSingleBook(S.cur.m,S.cur.pages.list);}catch(_){}
    }
    closeFnEditor();
    if(S.cur?.key===bookKey)window.refreshCurrentReaderPage?.(page);
    toast('حُفظ تصحيح الهوامش بنجاح');
  };
};

const openFnEditor=(bookKey,pageNum)=>{
  if(!bookKey||!S.cur?.pages?.by)return;
  const rec=S.cur.pages.by.get(pageNum);
  if(!rec){toast('لا يوجد نص لهذه الصفحة');return;}
  const raw=String(rec.text||'');
  const FE=window.MaktabatunaFootnoteEngine;
  const FS=window.MaktabatunaFootnoteStore;
  const lines=FE?FE.splitLinesWithOffsets(raw).lines.map(o=>o.text):raw.split(/\r\n|\r|\n/);
  const existing=FS?.getOverride?.(bookKey,pageNum);
  let initSplit=-1;
  let initTypes={};
  if(existing&&existing.action==='split'){
    initSplit=Number(existing.splitLine);
    initTypes={...(existing.typeOverrides||{})};
  }else if(FE?.analyzePageText){
    const auto=FE.analyzePageText(raw,null);
    if(auto.splitLine>=0)initSplit=auto.splitLine;
  }
  fnEditState={bookKey,page:pageNum,raw,lines,splitLine:initSplit,endLine:existing?.endLine??null,typeOverrides:initTypes};
  closeFnSheet();openRS(0);
  renderFnEditorModal();
  fnEditModal.inert=false;fnEditModal.setAttribute('aria-hidden','false');
  fnEditModal.classList.add('on');
  fnEditOv.classList.add('on');
  syncOverlayState();
};

const jumpToFootnoteOnPage=(pageNum,fnIdx,fnLabel)=>{
  const scope=S.readMode==='continuous'
    ? document.querySelector(`.contPage[data-page="${pageNum}"]`)
    : document.getElementById('pageBody');
  if(!scope)return false;
  let el=null;
  if(fnIdx!==undefined&&fnIdx!==null&&Number.isFinite(+fnIdx)){
    el=scope.querySelector(`.fn-item[data-fn-idx="${+fnIdx}"]`)||scope.querySelectorAll('.fn-item')[+fnIdx]||null;
  }
  if(!el&&fnLabel){
    const list=scope.querySelectorAll('.fn-item');
    for(const it of list){if(String(it.dataset.fnLabel||'').trim()===String(fnLabel).trim()){el=it;break;}}
  }
  if(!el)return false;
  const blk=el.closest('.fn-block');
  if(blk){blk.dataset.userToggled='1';blk.classList.remove('is-collapsed');}
  el.scrollIntoView({block:'center',behavior:'smooth'});
  el.classList.remove('fn-flash');void el.offsetWidth;el.classList.add('fn-flash');
  const backBtn=el.querySelector('.fn-back[data-fn-back]');
  const refId=backBtn?.dataset?.fnBack;
  if(refId){
    const refEl=document.getElementById(refId);
    if(refEl){refEl.classList.remove('fn-flash');void refEl.offsetWidth;refEl.classList.add('fn-flash');}
  }
  return true;
};
G('fnSheetJump').onclick=()=>{
  const it=fnSheetState.list[fnSheetState.index];
  const refId=fnSheetState.returnRefId||it?.refId||'';
  closeFnSheet();
  if(!it)return;
  if(B.dataset.fnMode==='hidden'||B.dataset.fnMode==='popup'){
    const refEl=refId&&document.getElementById(refId);
    if(refEl){
      refEl.scrollIntoView({block:'center',behavior:'smooth'});
      refEl.classList.remove('fn-flash');void refEl.offsetWidth;refEl.classList.add('fn-flash');
    }
    toast('الحاشية في وضع «منبثقة»؛ تم الانتقال للإشارة بالمتن');
    return;
  }
  const el=document.getElementById(it.id);
  if(el){
    const blk=el.closest('.fn-block');
    if(blk){blk.dataset.userToggled='1';blk.classList.remove('is-collapsed');}
    el.scrollIntoView({block:'center',behavior:'smooth'});
    el.classList.remove('fn-flash');void el.offsetWidth;el.classList.add('fn-flash');
  }else if(refId){
    const refEl=document.getElementById(refId);
    if(refEl){
      refEl.scrollIntoView({block:'center',behavior:'smooth'});
      refEl.classList.remove('fn-flash');void refEl.offsetWidth;refEl.classList.add('fn-flash');
    }
  }
};

function getPageFootnotesList(hostEl){
  const scope=hostEl||document.querySelector('#pageBody');
  if(!scope)return [];
  if(Array.isArray(scope._fnList)&&scope._fnList.length)return scope._fnList;
  const candidates=[
    ...scope.querySelectorAll('.fn-page-root, section.page, article.page, .page-inner > *, [data-fn-page]')
  ];
  for(const el of candidates){
    if(Array.isArray(el._fnList)&&el._fnList.length)return el._fnList;
  }
  const out=[];
  scope.querySelectorAll('.fn-item').forEach((el,idx)=>{
    const cl=el.cloneNode(true);
    cl.querySelectorAll('[data-fn-ui="1"],.fn-back').forEach(z=>z.remove());
    out.push({id:el.id||'',label:el.dataset.fnLabel||String(idx+1),text:cl.textContent.trim(),html:cl.innerHTML,refId:el.querySelector('.fn-back')?.dataset?.fnBack||''});
  });
  return out;
}

function getCurrentPageFnCount(){
  const c=S.cur; if(!c)return 0;
  if(S.readMode==='continuous'){
    const sec=document.querySelector(`.contPage[data-page="${c.page}"] .contContent`);
    return sec?getPageFootnotesList(sec).length:0;
  }
  return getPageFootnotesList(document.getElementById('pageBody')).length;
}

function updateFnToolbarBadge(){
  const n=getCurrentPageFnCount();
  const btn=document.getElementById('rFnBtn');
  if(btn){
    btn.disabled=false;
    btn.classList.toggle('has-fn',n>0);
    btn.innerHTML=n>0?`الحواشي <span class="rbar-badge">${fmt(n)}</span>`:'الحواشي';
    btn.title=n>0?`عرض حواشي هذه الصفحة (${fmt(n)})`:'إعدادات الحواشي';
  }
  const tbtn=document.getElementById('toolsFnBtn');
  if(tbtn){
    tbtn.classList.toggle('lit',n>0);
    tbtn.dataset.badge=n>0?fmt(n):'';
    tbtn.title=n>0?`عرض حواشي هذه الصفحة (${fmt(n)})`:'إعدادات الحواشي';
  }
}

// معالجة الضغط الموحدة على رقم الحاشية أو رأس الحاشية أو زر العودة للمتن
document.addEventListener('click',e=>{
  const hdr=e.target.closest?.('.fn-header');
  if(hdr&&hdr.closest('#pageBody')){
    e.preventDefault();e.stopPropagation();
    const blk=hdr.closest('.fn-block');
    if(blk){blk.dataset.userToggled='1';blk.classList.toggle('is-collapsed');}
    return;
  }
  const back=e.target.closest?.('.fn-back[data-fn-back], a.fn-back');
  if(back&&back.closest('#pageBody')){
    e.preventDefault();e.stopPropagation();
    const refId=back.dataset.fnBack||extractHrefFragment(back.getAttribute('href'));
    const refEl=refId&&document.getElementById(refId);
    if(refEl){
      refEl.scrollIntoView({block:'center',behavior:'smooth'});
      refEl.classList.remove('fn-flash');void refEl.offsetWidth;refEl.classList.add('fn-flash');
    }
    return;
  }
  const maybeRef=e.target.closest?.('a,span[data-fn-ref],span.fnref,button[data-fn-ref]');
  if(maybeRef&&maybeRef.closest('#pageBody')&&!maybeRef.closest('.fn-block')&&isFootnoteRefEl(maybeRef)){
    window.MaktabatunaFootnotes?.handleRefClick(maybeRef,e);
  }
},true);

window.MaktabatunaFootnotes={
  getPrefs:()=>({...U}),
  hasEpubType,
  isFootnoteRefEl,
  findFootnoteBlocks,
  findFootnoteRefs,
  parseRawTextFootnotes,
  splitPlainTextForExport:raw=>{
    const p=parseRawTextFootnotes(raw);
    return p?{bodyText:p.bodyText,fnText:p.fnText}:null;
  },
  renderPlainTextWithFootnotes,
  normalizeXhtmlFootnotes,
  getCurrentPageFnList:()=>{
    const c=S.cur;if(!c)return [];
    if(S.readMode==='continuous'){
      const sec=document.querySelector(`.contPage[data-page="${c.page}"] .contContent`);
      return sec?getPageFootnotesList(sec):[];
    }
    return getPageFootnotesList(document.getElementById('pageBody'));
  },
  closeSheet:closeFnSheet,
  openEditor:openFnEditor,
  closeEditor:closeFnEditor,
  jumpToFootnote:jumpToFootnoteOnPage,
  openCurrentPageFootnotes:()=>{
    const list=window.MaktabatunaFootnotes.getCurrentPageFnList();
    if(list.length)openFnSheet(list,0);
    else{openRS(1,'الحواشي');toast('لا توجد حواشٍ ظاهرة في هذه الصفحة');}
  },
  handleRefClick:(a,e)=>{
    if(e){e.preventDefault();e.stopPropagation();}
    const targetId=String(a.dataset.fnRef||extractHrefFragment(a.getAttribute('href')||a.getAttribute('xlink:href'))||'').trim();
    const cleanTarget=targetId.replace(/^fn-p\d+-/,'');
    const lblNorm=toWestern(String(a.dataset.fnLabel||a.textContent||'').replace(/[()\[\]\s]/g,''));
    const scope=a.closest('.contContent')||document.getElementById('pageBody');
    let list=getPageFootnotesList(scope);
    let idx=list.findIndex(x=>x.id===targetId);
    if(idx===-1&&cleanTarget)idx=list.findIndex(x=>x.id&&x.id.replace(/^fn-p\d+-/,'')===cleanTarget);
    if(idx===-1&&lblNorm)idx=list.findIndex(x=>toWestern(String(x.label||'').replace(/[()\[\]\s]/g,''))===lblNorm);
    if(idx===-1&&targetId){
      const el=document.getElementById(targetId)||(cleanTarget&&scope?.querySelector('#'+CSS.escape(cleanTarget)))||scope?.querySelector('#'+CSS.escape(targetId));
      if(el){
        const cl=el.cloneNode(true);
        cl.querySelectorAll('[data-fn-ui="1"],.fn-back').forEach(z=>z.remove());
        list=[{id:el.id,label:a.dataset.fnLabel||'•',text:cl.textContent.trim(),html:cl.innerHTML,refId:a.id}];
        idx=0;
      }
    }
    if(!list.length||idx===-1){
      toast('تعذر العثور على نص هذه الحاشية في هذه الصفحة');
      return true;
    }
    const mode=U.fnMode||'both';
    if(mode==='bottom'||mode==='collapsible'){
      const el=document.getElementById(list[idx].id);
      if(el){
        const blk=el.closest('.fn-block');
        if(blk){blk.dataset.userToggled='1';blk.classList.remove('is-collapsed');}
        el.scrollIntoView({block:'center',behavior:'smooth'});
        el.classList.remove('fn-flash');void el.offsetWidth;el.classList.add('fn-flash');
        return true;
      }
    }
    openFnSheet(list,idx,a.id);
    return true;
  }
};

/* -------- ترقية pageNode لدعم جميع مسارات EPUB والحواشي خارج section.page -------- */
const findEpubPageEntry=(ep,num)=>{
  const pad=String(num).padStart(5,'0');
  const direct=[
    'EPUB/pages/p'+pad+'.xhtml',
    'EPUB/pages/page-'+pad+'.xhtml',
    'EPUB/pages/p'+num+'.xhtml',
    'EPUB/pages/page-'+num+'.xhtml',
    'OEBPS/pages/p'+pad+'.xhtml',
    'OEBPS/pages/page-'+pad+'.xhtml',
    'OEBPS/pages/p'+num+'.xhtml',
    'pages/p'+pad+'.xhtml'
  ];
  for(const k of direct){const e=ep.map.get(k);if(e)return e;}
  if(!ep._pageIndex){
    ep._pageIndex=new Map();
    for(const [k,v] of ep.map){
      const m=k.match(/(?:^|\/)p(?:age[-_]?)?0*(\d+)\.(?:xhtml|html|htm)$/i);
      if(m)ep._pageIndex.set(+m[1],v);
    }
  }
  return ep._pageIndex.get(+num)||null;
};

pageNode=async function(num,context=S.cur){
  const ep=await getEpub(context);if(!ep)return null;
  const ent=findEpubPageEntry(ep,num);if(!ent)return null;
  const xml=await C.readText(ep.blob,ent);
  let doc=new DOMParser().parseFromString(xml,'application/xhtml+xml');
  if(doc.querySelector('parsererror'))doc=new DOMParser().parseFromString(xml,'text/html');
  const sec=doc.querySelector('section.page')||doc.querySelector('article.page')||doc.querySelector('section')||doc.querySelector('main')||doc.body;
  if(!sec)return null;
  const n=document.importNode(sec,true);
  // اجمع الحواشي التي قد تقع خارج section.page في نفس ملف XHTML (باستخدام الفحص الآمن للـ namespaces)
  const docBlocks=findFootnoteBlocks(doc);
  const docStandalone=findStandaloneFootnotes(doc,docBlocks);
  [...docBlocks,...docStandalone].filter(el=>!sec.contains(el)&&el!==sec).forEach(el=>n.appendChild(document.importNode(el,true)));
  // تنظيف أمني مع الإبقاء التام على الحواشي وروابطها
  n.querySelectorAll('script,iframe,object,embed,link,style,.pagehead,base,meta,form,input,button,textarea,select,video,audio,source,track,portal,foreignObject').forEach(x=>x.remove());
  n.querySelectorAll('*').forEach(x=>{
    for(const a of [...x.attributes]){
      const k=a.name.toLowerCase(),v=String(a.value||'').trim();
      if(k.startsWith('on')||k==='srcdoc'||k==='srcset'||k==='formaction'||k==='action'||k==='poster'){x.removeAttribute(a.name);continue}
      if(['href','xlink:href','src'].includes(k)){
        if(/^(?:javascript|vbscript)\s*:/i.test(v)||/^data\s*:\s*text\/html/i.test(v)||/^data:image\/svg\+xml/i.test(v)){x.removeAttribute(a.name);continue}
        if(k==='src'&&/^(?:https?:)?\/\//i.test(v)){x.removeAttribute(a.name);continue}
        if(k==='href'&&/^(?:https?:)?\/\//i.test(v)){if(x.tagName.toLowerCase()==='a'){x.setAttribute('target','_blank');x.setAttribute('rel','noopener noreferrer')}else x.removeAttribute(a.name)}
      }
      if(k==='style'&&/(?:url\s*\(|expression\s*\(|@import|behavior\s*:)/i.test(v))x.removeAttribute(a.name);
    }
  });
  try{
    normalizeXhtmlFootnotes(n,num);
  }catch(fnErr){
    console.warn('footnote-normalize',fnErr);
  }
  return n;
};

/* -------- عناصر تحكم لوحة إعدادات المطالعة والحواشي (#rs) -------- */
const segRegistry=[],swcRegistry=[];
const row=(l,c)=>mk('div',{className:'ct'},mk('span',{textContent:l}),c);
const seg=(l,k,o,fn,get,put)=>{get=get||(()=>U[k]);put=put||(v=>set(k,v));const g=mk('div',{className:'sg'});const btns=o.map(([v,t])=>{const b=mk('button',{type:'button',textContent:t,className:get()===v?'on':''});b.onclick=()=>{put(v);btns.forEach(([,x])=>x.classList.toggle('on',x===b));fn&&fn(v)};g.append(b);return [v,b]});segRegistry.push(()=>btns.forEach(([v,b])=>b.classList.toggle('on',get()===v)));return row(l,g)};
const swc=(l,k,fn)=>{const b=mk('button',{type:'button',className:'sw'+(U[k]?' on':''),onclick:()=>{set(k,+!U[k]);b.classList.toggle('on',!!U[k]);fn&&fn()}});swcRegistry.push(()=>b.classList.toggle('on',!!U[k]));return row(l,b)};
const rng=(l,k,a,b,s,get,put,fmtVal)=>{const i=mk('input',{type:'range',min:a,max:b,step:s,value:get?get():U[k]});const val=mk('span',{className:'ct-val',textContent:fmtVal?fmtVal(+(get?get():U[k])):''});i.oninput=()=>{const v=+i.value;if(fmtVal)val.textContent=fmtVal(v);put?put(v):set(k,v)};const wrap=mk('span',{className:'ct-rng'},i);if(fmtVal)wrap.append(val);return row(l,wrap)};
const syncRinkInputs=v=>{if(!isHex6(v))return;rs.querySelectorAll('[data-clr="rink"],[data-clr="rink-text"]').forEach(el=>{if(el.value!==v)el.value=v;});};
const clr=(l,k,d)=>{const i=mk('input',{type:'color',value:U[k]||d});i.setAttribute('data-clr',k);i.oninput=()=>{if(k==='rbg')U.bgPreset='custom';set(k,i.value);if(k==='rink')syncRinkInputs(i.value);if(k==='rbg')segRegistry.forEach(fn=>fn());};return row(l,mk('span',{className:'row'},i,mk('button',{type:'button',className:'ghost',textContent:'افتراضي',onclick:()=>{if(k==='rbg')U.bgPreset='auto';set(k,'');if(k==='rbg'){const [fb]=resolveAutoReaderColors();i.value=fb;segRegistry.forEach(fn=>fn());}else if(k==='rink'){const [,fi]=resolveAutoReaderColors();i.value=fi;syncRinkInputs(fi);}else{i.value=d;}}})))};

/* ورقة إعدادات المطالعة */
const ov=document.getElementById('ov')||mk('div',{id:'ov'});
const rs=document.getElementById('rs')||mk('div',{id:'rs',role:'dialog','aria-modal':'true','aria-label':'إعدادات المطالعة والحواشي'}),warm=document.getElementById('warm')||mk('div',{id:'warm'});
if(!ov.parentElement)B.append(ov);
if(!rs.parentElement)B.append(rs);
if(!warm.parentElement)B.append(warm);
rs.inert=true;rs.setAttribute('aria-hidden','true');
const overlaySelector='#tools.on,#rs.on,#fnSheet.on,#fnEditModal.on,#more.on,#advSheet.on,.sh.on,.book-menu-pop.is-open,#bookTocModal.on,dialog[open],#selbar.on,#v-library.adv #advSheet,#albSelectMenu.on';
const syncOverlayState=()=>{
  const open=!!document.querySelector(overlaySelector)||B.classList.contains('toc');
  B.classList.toggle('alb-overlay-open',open);
  if(open)B.classList.remove('hidebar');
};
window.syncOverlayState=syncOverlayState;

const tabButtonsMap={};
const openRS=(on,tabName)=>{
  const show=!!on;
  rs.classList.toggle('on',show);
  ov.classList.toggle('on',show);
  rs.inert=!show;
  rs.setAttribute('aria-hidden',String(!show));
  if(show){
    G('tools')?.classList.remove('on');
    G('more')?.classList.remove('on');
    document.querySelectorAll('#v-reader .pager [aria-expanded="true"]').forEach(b=>b.setAttribute('aria-expanded','false'));
    closeFnSheet();
    window.__closeBookMenu?.();
    window.closeBookTocSheet?.();
    window.__closeSelectMenu?.();
    window.syncReaderSettingsUI?.();
    if(tabName&&tabButtonsMap[tabName])tabButtonsMap[tabName].click();
  }else{
    window.__closeSelectMenu?.();
  }
  syncOverlayState();
};
window.openRS=openRS;
ov.onclick=()=>openRS(0);

// التمرير التلقائي
let run=0,af=0,lt=0,acc=0;
const tick=t=>{if(!run)return;acc+=U.speed*.5*Math.min(50,t-(lt||t))/16;lt=t;const d=Math.floor(acc);if(d){scrollBy(0,d);acc-=d}af=requestAnimationFrame(tick)};
const auto=on=>{run=on;lt=0;cancelAnimationFrame(af);if(on)af=requestAnimationFrame(tick)};
const autoSw=mk('button',{type:'button',className:'sw'});
autoSw.onclick=()=>{autoSw.classList.toggle('on');auto(autoSw.classList.contains('on'));if(run)openRS(0)};
addEventListener('touchstart',()=>{if(run){auto(0);autoSw.classList.remove('on')}},{passive:true});

const setMode=m=>{U.rm=m;save();S.readMode=m;if(S.cur)goPage(S.cur.page,{hl:false,keepScroll:false});else syncReaderChrome();};
let wl;const wake=async()=>{try{const w=!!(U.awake&&B.classList.contains('reading')&&!document.hidden);const ab=window.MaktabatunaAndroidBridge;if(ab?.isAndroidNative?.()){await ab.screen.setKeepScreenOn(w);return}if(w&&!wl){wl=await navigator.wakeLock.request('screen');wl.onrelease=()=>wl=null}else if(!w&&wl){await wl.release();wl=null}}catch(e){}};
document.addEventListener('visibilitychange',wake);new MutationObserver(wake).observe(B,{attributes:true,attributeFilter:['class']});

// معاينة حيّة داخل تبويب «الحواشي»
const fnPreviewBox=mk('div',{className:'fn-preview'});
fnPreviewBox.innerHTML=`<div class="fn-preview-body">قال المصنّف في تعريف العلم: هو إدراك الشيء على ما هو به<a class="fnref" data-fn-preview-ref="1" data-fn-label="١" href="#" aria-label="معاينة الحاشية">(١)</a>.</div><div class="fn-preview-notes fn-block"><div class="fn-item"><span>(١) يُراجع: التفسير الكبير، باب مباحث المعرفة، ص ٤٢.</span><button type="button" class="fn-back" aria-label="معاينة زر العودة">↩</button></div></div>`;
fnPreviewBox.querySelector('[data-fn-preview-ref]')?.addEventListener('click',e=>e.preventDefault());
const updateFnPreview=()=>{
  const notes=fnPreviewBox.querySelector('.fn-preview-notes');
  if(!notes)return;
  const mode=U.fnMode||'both';
  notes.style.display=(mode==='hidden'||mode==='popup')?'none':'block';
  const ref=fnPreviewBox.querySelector('.fnref');
  if(ref){ref.textContent=U.fnStyle==='badge'?'١':U.fnStyle==='paren'?'(١)':'¹';ref.classList.toggle('is-sup-preview',!U.fnStyle||U.fnStyle==='sup');}
  notes.classList.toggle('is-collapsed',mode==='collapsible'&&!!U.fnCollapsedDefault);
  // معاينة حية كاملة لجميع خصائص الحواشي (المسافة، الحجم، التباعد، الخط، الألوان، سُمك الفاصل)
  const fnGap=Math.max(0.8,Math.min(3.0,Number(U.fnGap)||1.7));
  const fnSizePct=Math.max(65,Math.min(105,Number(U.fnSize)||80));
  const fnLH=Math.max(1.4,Math.min(2.6,Number(U.fnLineH)||1.85));
  const fnDivW=Math.max(1,Math.min(4,Number(U.fnDividerWidth)||1));
  const fnFont=U.fnFont==='match'||!U.fnFont?'var(--rf, AmiriLocal), serif':(window.MaktabatunaFonts?.resolveCssStack?window.MaktabatunaFonts.resolveCssStack(U.fnFont,U.fnFont):U.fnFont);
  notes.style.setProperty('margin-top',fnGap.toFixed(2)+'em','important');
  notes.style.setProperty('font-size',(fnSizePct/100)+'em','important');
  notes.style.setProperty('line-height',String(fnLH),'important');
  notes.style.setProperty('font-family',fnFont,'important');
  if(U.fnColor)notes.style.setProperty('color',String(U.fnColor),'important');
  else notes.style.removeProperty('color');
  notes.style.setProperty('--fn-divider-w',fnDivW+'px');
  if(U.fnDividerColor)notes.style.setProperty('--fn-divider-color',String(U.fnDividerColor));
  else notes.style.removeProperty('--fn-divider-color');
};

// بناء قائمة خط الحواشي متصلةً بمستودع الخطوط الموحد
const fnFontSel=mk('select',{'aria-label':'خط الحواشي'});
const syncFnFontOptions=()=>{
  if(window.MaktabatunaFonts?.populateSelect){
    window.MaktabatunaFonts.populateSelect(fnFontSel,{currentValue:U.fnFont||'match',includeMatchOption:true,matchLabel:'مطابقة خط المتن',includeTahomaFallback:true});
  }else{
    fnFontSel.replaceChildren();
    [['match','مطابقة خط المتن'],['AmiriLocal','أميري'],['CairoLocal','كايرو'],['NaskhLocal','نسخ محلي']].forEach(([v,t])=>fnFontSel.add(new Option(t,v)));
    fnFontSel.value=U.fnFont||'match';
  }
};
syncFnFontOptions();
document.addEventListener('maktabatuna:fonts-changed',syncFnFontOptions);
fnFontSel.onchange=async()=>{
  if(fnFontSel.value&&fnFontSel.value!=='match')await window.MaktabatunaFonts?.ensureFontLoaded?.(fnFontSel.value);
  set('fnFont',fnFontSel.value);
};

const resetFnBtn=mk('button',{type:'button',className:'ghost small',textContent:'استعادة إعدادات الحواشي الافتراضية',onclick:()=>{
  Object.assign(U,{fnMode:'both',fnSize:80,fnLineH:1.85,fnFont:'match',fnDivider:'ornate',fnStyle:'sup',fnRefs:1,fnBacklink:1,fnAutoParse:1,fnPrint:1,fnCollapsedDefault:1,fnRawView:0,fnConfidence:'high',fnColor:'',fnDividerColor:'',fnDividerWidth:1,fnGap:1.7});
  save();apply();fnFontSel.value='match';
  if(S.cur)window.refreshCurrentReaderPage?.(S.cur.page);
  openRS(1,'الحواشي');
  toast('استُعيدت إعدادات الحواشي الافتراضية');
}});

const f=G('rFont'),w=G('rWidth');
const syncFontRange=rng('حجم الخط','',14,52,1,()=>S.settings.fontSize,v=>{S.settings.fontSize=v;saveSettings()},v=>fmt(v)+'px');
const syncLineHRange=rng('تباعد الأسطر','',1.4,3,.1,()=>S.settings.lineH||2.2,v=>{S.settings.lineH=v;saveSettings()},v=>v.toFixed(1));
const syncWeightRange=rng('وزن الخط','fontWeight',300,800,100,null,null,v=>fmt(v));
const syncParaGapRange=rng('المسافة بين الفقرات','paraGap',0.15,2.4,0.05,null,null,v=>v.toFixed(2)+'em');
const syncLetterSpRange=rng('تباعد الحروف','letterSpacing',-0.02,0.12,0.005,null,null,v=>v.toFixed(3)+'em');
const syncContrastRange=rng('وضوح وتباين النص','textContrast',85,130,5,null,null,v=>fmt(v)+'%');
const syncStrokeRange=rng('تحديد خفيف للحروف','textStroke',0,1.2,0.1,null,null,v=>v.toFixed(1)+'px');
const syncPadRange=rng('هوامش النص','pad',0,80,2,null,null,v=>fmt(v)+'px');
const syncBriRange=rng('السطوع','bri',.5,1,.05,null,null,v=>Math.round(v*100)+'%');
const syncWarmRange=rng('تدفئة الألوان (حماية العين)','warm',0,.35,.01,null,null,v=>Math.round(v/.35*100)+'%');
const syncBgTexOpRange=rng('شفافية نسيج الورق/الخطوط','bgTextureOpacity',0,1,0.05,null,null,v=>Math.round(v*100)+'%');
const syncBgScaleRange=rng('حجم النمط/تباعد السطور','bgPatternScale',60,180,10,null,null,v=>fmt(v)+'%');
const syncBgClarRange=rng('وضوح الخطوط والنقاط','bgLineClarity',15,100,5,null,null,v=>fmt(v)+'%');
const syncBgImgOpRange=rng('شفافية الصورة الخلفية','bgImageOpacity',0.05,0.9,0.05,null,null,v=>Math.round(v*100)+'%');
const syncCardBWRange=rng('سُمك إطار الصفحة','pageCardBorderW',0,6,1,null,null,v=>fmt(v)+'px');
const syncCardRadRange=rng('انحناء زوايا الصفحة','pageCardRadius',0,32,2,null,null,v=>fmt(v)+'px');
const syncCardShRange=rng('شدة ظل الصفحة','pageCardShadow',0,48,2,null,null,v=>fmt(v)+'%');
const syncCardGapRange=rng('المسافة المحيطة ببطاقة الصفحة','pageCardSpacing',6,48,2,null,null,v=>fmt(v)+'px');

// عنصر رفع صورة خلفية محلية آمنة للقراءة (تُحفظ كـ DataURL في ab2)
const bgImgInput=mk('input',{type:'file',accept:'image/png,image/jpeg,image/webp,image/gif',style:'display:none','aria-label':'اختيار صورة خلفية للقراءة'});
const bgImgStatus=mk('span',{className:'small mute',textContent:U.bgImage?'صورة مخصصة مفعّلة':'بلا صورة مخصصة'});
bgImgInput.onchange=async()=>{
  const file=bgImgInput.files?.[0];if(!file)return;
  if(file.size>2.2*1024*1024){toast('الصورة كبيرة جداً (الحد الأقصى 2.2 ميجابايت)');bgImgInput.value='';return;}
  if(!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)){toast('صيغة الصورة غير مدعومة');bgImgInput.value='';return;}
  const reader=new FileReader();
  reader.onload=()=>{
    if(typeof reader.result==='string'&&reader.result.startsWith('data:image/')){
      const prevImg=U.bgImage;
      U.bgImage=reader.result;
      if(save()){
        apply();
        bgImgStatus.textContent='صورة مخصصة: '+(file.name||'محفوظة').slice(0,22);
        toast('تم تعيين خلفية القراءة بنجاح');
      }else{
        U.bgImage=prevImg;
        apply();
        bgImgStatus.textContent=prevImg?'صورة مخصصة مفعّلة':'بلا صورة مخصصة';
      }
      bgImgInput.value='';
    }
  };
  reader.readAsDataURL(file);
};
const bgImgControls=mk('div',{className:'ct'},
  mk('span',{textContent:'صورة خلفية محلية'}),
  mk('span',{className:'row',style:'gap:6px;flex-wrap:wrap'},
    bgImgInput,
    mk('button',{type:'button',className:'ghost small',textContent:'اختيار صورة',onclick:()=>bgImgInput.click()}),
    mk('button',{type:'button',className:'ghost small',textContent:'إزالة',onclick:()=>{set('bgImage','');bgImgInput.value='';bgImgStatus.textContent='بلا صورة مخصصة';}}),
    bgImgStatus
  )
);

const BG_PRESET_OPTS=[
  ['auto','تلقائي'],
  ['classic','كلاسيكي'],
  ['warm','أبيض دافئ'],
  ['ivory','عاجي'],
  ['parchment','رقّ عتيق'],
  ['manuscript','مخطوط'],
  ['lined','دفتر مسطّر'],
  ['dotted','دفتر منقّط'],
  ['grid','مربعات'],
  ['calm','رقمي هادئ'],
  ['eink','حبر إلكتروني'],
  ['dark','ليلي داكن'],
  ['gray','رمادي محايد'],
  ['custom','مخصص']
];
const BG_PRESET_COLORS={
  classic:['#fffdf8','#1f2328'],
  warm:['#faf5ec','#2c241b'],
  ivory:['#f8f3e3','#2d281c'],
  parchment:['#efe2c6','#342614'],
  manuscript:['#e9d9b4','#2d1e0d'],
  lined:['#fcfaf3','#22272e'],
  dotted:['#fcfbf7','#24292f'],
  grid:['#f9faf8','#22272e'],
  calm:['#eef3f4','#1e2a2e'],
  eink:['#eceee9','#1a1c19'],
  dark:['#181b20','#dce1e7'],
  gray:['#d6d8dc','#1f2328']
};

const rsTtsHost=mk('div',{id:'rsTtsHost',className:'tts-rs-host'});
window.getReaderTtsHost=()=>rsTtsHost;
const SEC=[
  ['النص',[
    row('الخط',f),
    syncFontRange,
    syncWeightRange,
    syncLineHRange,
    syncParaGapRange,
    syncLetterSpRange,
    row('عرض النص',w),
    (()=>{const rowEl=clr('لون النص الأساسي','rink','#111111');rowEl.querySelector('input[type=color]')?.setAttribute('data-clr','rink-text');return rowEl})(),
    clr('لون النص الثانوي','inkSecondary','#5a6460'),
    syncContrastRange,
    syncStrokeRange,
    clr('لون حد الحروف','textStrokeColor','#1f2937'),
    swc('إظهار التشكيل','showTashkeel'),
    seg('أسلوب العناوين','headingStyle',[['ornate','زخرفي'],['bold','بارز'],['accent','ملوّن'],['plain','بسيط']]),
    seg('أسلوب الاقتباسات','quoteStyle',[['border','شريط جانبي'],['tinted','مظلّل'],['italic','مائل'],['plain','بسيط']])
  ]],
  ['الصوت',[
    rsTtsHost
  ]],
  ['الحواشي',[
    fnPreviewBox,
    seg('طريقة العرض','fnMode',[['both','كلاهما'],['popup','منبثقة'],['bottom','أسفل'],['collapsible','مطوية'],['hidden','إخفاء']],()=>{if(S.cur)updateFnToolbarBadge();}),
    seg('دقة الفصل الآلي','fnConfidence',[['high','ثقة مرتفعة فقط'],['medium','مع المقترحة']],()=>{if(S.cur)window.refreshCurrentReaderPage?.(S.cur.page)}),
    swc('عرض النص الأصلي دون فصل','fnRawView',()=>{if(S.cur)window.refreshCurrentReaderPage?.(S.cur.page)}),
    rng('حجم خط الحواشي','fnSize',65,105,5,null,null,v=>fmt(v)+'%'),
    rng('تباعد الأسطر','fnLineH',1.4,2.6,.05,null,null,v=>v.toFixed(2)),
    rng('المسافة بين المتن والهوامش','fnGap',0.8,3.0,0.1,null,null,v=>v.toFixed(1)+'em'),
    row('خط الحواشي',fnFontSel),
    seg('نمط الفاصل','fnDivider',[['ornate','زخرفي'],['line','رفيع'],['double','مزدوج'],['none','بدون']]),
    rng('سُمك خط الفاصل','fnDividerWidth',1,4,1,null,null,v=>fmt(v)+'px'),
    clr('لون خط الفاصل','fnDividerColor','#8b948f'),
    clr('لون نص الهوامش','fnColor','#4b5563'),
    seg('شكل الرقم','fnStyle',[['sup','علوي'],['badge','شارة'],['paren','أقواس']]),
    swc('إظهار أرقام الإشارة في المتن','fnRefs'),
    swc('زر العودة السريعة للمتن (↩)','fnBacklink'),
    swc('اكتشاف ذكي لحواشي النص الخام','fnAutoParse',()=>{if(S.cur)window.refreshCurrentReaderPage?.(S.cur.page)}),
    swc('تضمين الحواشي عند الطباعة','fnPrint'),
    mk('div',{className:'row',style:'justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:8px'},
      mk('button',{type:'button',className:'pri small',textContent:'تصحيح الهوامش في هذه الصفحة',onclick:()=>{if(S.cur)openFnEditor(S.cur.key,S.cur.page);else toast('افتح كتاباً أولاً') }}),
      resetFnBtn
    )
  ]],
  ['التمرير',[
    seg('طريقة المطالعة','rm',[['continuous','تمرير متواصل'],['page','صفحة بصفحة']],v=>setMode(v)),
    seg('حركة تقليب الصفحات (RTL)','pageFlip',[['curl','طيّ ورقي واقعي'],['simple','انزلاق خفيف'],['off','بدون حركة']]),
    row('تمرير تلقائي',autoSw),
    rng('سرعة التمرير','speed',1,10,1,null,null,v=>fmt(v)),
    swc('السحب الأفقي لتقليب الصفحات','swipe'),
    mk('p',{className:'small mute',textContent:'التقليب بالسحب مفعّل تلقائياً في وضع صفحة بصفحة: اسحب لليمين للتالية ولليسار للسابقة. يتوقف السحب تلقائياً عند تحديد النص.'}),
    swc('إخفاء الشريط أثناء التمرير','hide')
  ]],
  ['التحديد',[
    swc('شريط أدوات النص المحدد','sel'),
    swc('السماح بتحديد ونسخ المتصفح الأصلي','allowNativeCopy'),
    mk('p',{className:'small mute',textContent:'حدّد أي نص لتمييزه أو حفظ ملاحظة أو الاستماع إليه أو نسخه مع المرجع. تعطيل التحديد الأصلي يمنع النسخ العرضي داخل صفحة القراءة فقط ولا يؤثر على الحقول أو الإعدادات.'})
  ]],
  ['البصر',[
    seg('أنماط الورق والخلفيات','bgPreset',BG_PRESET_OPTS,v=>{
      if(v==='auto'){U.rbg='';U.rink='';U.rbi=0;save();apply();}
      else if(BG_PRESET_COLORS[v]){U.rbg=BG_PRESET_COLORS[v][0];U.rink=BG_PRESET_COLORS[v][1];save();apply();}
      const bi=rs.querySelector('[data-clr="rbg"]');
      const [fb,fi]=resolveAutoReaderColors();
      if(bi)bi.value=isHex6(U.rbg)?U.rbg:fb;
      syncRinkInputs(isHex6(U.rink)?U.rink:fi);
    }),
    seg('خلفية سريعة','rbi',RB.map((r,i)=>[i,r[2]]),()=>{U.bgPreset='auto';U.rbg='';U.rink='';save();apply();const bi=rs.querySelector('[data-clr="rbg"]');const [fb,fi]=resolveAutoReaderColors();if(bi)bi.value=fb;syncRinkInputs(fi);segRegistry.forEach(fn=>fn());}),
    (()=>{const rowEl=clr('لون خلفية مخصص','rbg','#ffffff');rowEl.querySelector('input[type=color]')?.setAttribute('data-clr','rbg');return rowEl})(),
    (()=>{const rowEl=clr('لون النص','rink','#111111');rowEl.querySelector('input[type=color]')?.setAttribute('data-clr','rink');return rowEl})(),
    syncBgTexOpRange,
    syncBgScaleRange,
    seg('اتجاه النمط','bgPatternDir',[['ltr','أفقي'],['rtl','عمودي'],['diag','مائل']]),
    syncBgClarRange,
    bgImgControls,
    syncBgImgOpRange,
    syncBriRange,
    syncWarmRange,
    swc('إبقاء الشاشة مضاءة','awake',wake)
  ]],
  ['الصفحة',[
    seg('شكل بطاقة الصفحة','pageCardShape',[['flat','مسطّحة'],['paper','ورقة'],['framed','مؤطّرة'],['rounded','ناعمة'],['elevated','بارزة']]),
    clr('لون بطاقة الصفحة','pageCardBg','#fffdf8'),
    syncCardBWRange,
    clr('لون إطار الصفحة','pageCardBorderColor','#c9c2b2'),
    syncCardRadRange,
    syncCardShRange,
    syncCardGapRange,
    syncPadRange,
    swc('فواصل أرقام الصفحات','lab')
  ]]
];
const isHex6=v=>/^#[0-9a-fA-F]{6}$/.test(String(v||'').trim());
const resolveAutoReaderColors=()=>{
  const preset=RB[Number(U.rbi)||0]||RB[0];
  if(preset[0]&&preset[1])return [preset[0],preset[1]];
  const cs=getComputedStyle(document.documentElement);
  const dark=/dark/.test(document.documentElement.dataset.theme||'')||document.documentElement.dataset.albMode==='dark';
  const defBg=cs.getPropertyValue('--alb-reader-default').trim()||(dark?'#1b1d21':'#ffffff');
  const defInk=cs.getPropertyValue('--alb-rink-default').trim()||(dark?'#e5e7eb':'#111111');
  return [isHex6(defBg)?defBg:(dark?'#1b1d21':'#ffffff'),isHex6(defInk)?defInk:(dark?'#e5e7eb':'#111111')];
};
const syncRangeRow=(rowEl,val,label)=>{if(!rowEl)return;const i=rowEl.querySelector('input[type=range]'),v=rowEl.querySelector('.ct-val');if(i)i.value=String(val);if(v&&label!=null)v.textContent=label;};
window.syncReaderSettingsUI=()=>{
  const fs=Number(S.settings.fontSize)||24,lh=Number(S.settings.lineH)||2.2;
  syncRangeRow(syncFontRange,fs,fmt(fs)+'px');
  syncRangeRow(syncLineHRange,lh,lh.toFixed(1));
  syncRangeRow(syncWeightRange,Number(U.fontWeight||400),fmt(Number(U.fontWeight||400)));
  syncRangeRow(syncParaGapRange,Number(U.paraGap??0.7),Number(U.paraGap??0.7).toFixed(2)+'em');
  syncRangeRow(syncLetterSpRange,Number(U.letterSpacing??0),Number(U.letterSpacing??0).toFixed(3)+'em');
  syncRangeRow(syncContrastRange,Number(U.textContrast??100),fmt(Number(U.textContrast??100))+'%');
  syncRangeRow(syncStrokeRange,Number(U.textStroke??0),Number(U.textStroke??0).toFixed(1)+'px');
  syncRangeRow(syncPadRange,Number(U.pad??14),fmt(Number(U.pad??14))+'px');
  syncRangeRow(syncBriRange,Number(U.bri??1),Math.round((Number(U.bri??1))*100)+'%');
  syncRangeRow(syncWarmRange,Number(U.warm??0),Math.round((Number(U.warm??0))/.35*100)+'%');
  syncRangeRow(syncBgTexOpRange,Number(U.bgTextureOpacity??0.38),Math.round(Number(U.bgTextureOpacity??0.38)*100)+'%');
  syncRangeRow(syncBgScaleRange,Number(U.bgPatternScale??100),fmt(Number(U.bgPatternScale??100))+'%');
  syncRangeRow(syncBgClarRange,Number(U.bgLineClarity??45),fmt(Number(U.bgLineClarity??45))+'%');
  syncRangeRow(syncBgImgOpRange,Number(U.bgImageOpacity??0.25),Math.round(Number(U.bgImageOpacity??0.25)*100)+'%');
  syncRangeRow(syncCardBWRange,Number(U.pageCardBorderW??0),fmt(Number(U.pageCardBorderW??0))+'px');
  syncRangeRow(syncCardRadRange,Number(U.pageCardRadius??14),fmt(Number(U.pageCardRadius??14))+'px');
  syncRangeRow(syncCardShRange,Number(U.pageCardShadow??16),fmt(Number(U.pageCardShadow??16))+'%');
  syncRangeRow(syncCardGapRange,Number(U.pageCardSpacing??18),fmt(Number(U.pageCardSpacing??18))+'px');
  if(bgImgStatus)bgImgStatus.textContent=U.bgImage?'صورة مخصصة مفعّلة':'بلا صورة مخصصة';
  const bi=rs.querySelector('[data-clr="rbg"]'),ii=rs.querySelector('[data-clr="rink"]'),it=rs.querySelector('[data-clr="rink-text"]');
  const [fb,fi]=resolveAutoReaderColors();
  if(bi)bi.value=isHex6(U.rbg)?U.rbg:fb;
  if(ii)ii.value=isHex6(U.rink)?U.rink:fi;
  if(it)it.value=isHex6(U.rink)?U.rink:fi;
  const defFnHex=getComputedStyle(document.documentElement).getPropertyValue('--alb-fn-color-default').trim()||'#4b5563';
  const clrDefaults={
    inkSecondary:'#5a6460',
    textStrokeColor:'#1f2937',
    fnDividerColor:'#8b948f',
    fnColor:isHex6(defFnHex)?defFnHex:'#4b5563',
    pageCardBg:fb,
    pageCardBorderColor:'#c9c2b2'
  };
  Object.entries(clrDefaults).forEach(([k,def])=>{
    const inp=rs.querySelector(`[data-clr="${k}"]`);
    if(inp)inp.value=isHex6(U[k])?U[k]:def;
  });
  if(f&&S?.settings?.font){const hasOpt=[...f.options].some(o=>o.value===S.settings.font);f.value=hasOpt?S.settings.font:(f.options[0]?.value||'AmiriLocal');}
  if(w&&S?.settings?.width)w.value=S.settings.width;
  const lhSel=G('rLineH');if(lhSel&&S?.settings?.lineH!=null)lhSel.value=String(S.settings.lineH);
  if(fnFontSel)fnFontSel.value=U.fnFont||'match';
  segRegistry.forEach(fn=>fn());
  swcRegistry.forEach(fn=>fn());
  updateFnPreview();
  window.MaktabatunaTTS?.mountReaderSettings?.(rsTtsHost);
  window.MaktabatunaTTS?.syncAllUI?.();
  window.__syncSelectLabels?.();
};
window.reloadReaderPreferences=()=>{
  Object.assign(U,D);
  try{
    const stored=JSON.parse(localStorage.getItem('ab2')||'{}');
    if(stored&&typeof stored==='object'&&!Array.isArray(stored)){
      for(const k of Object.keys(D)){
        if(Object.prototype.hasOwnProperty.call(stored,k))U[k]=stored[k];
      }
    }
  }catch(_){}
  apply();
  window.syncReaderSettingsUI?.();
  if(S.cur)window.refreshCurrentReaderPage?.(S.cur.page);
};
window.resetReaderPreferences=()=>{
  Object.assign(U,D);
  try{localStorage.removeItem('ab2')}catch(_){}
  if(S?.settings){
    S.settings.fontSize=24;
    S.settings.font='AmiriLocal';
    S.settings.width='820px';
    S.settings.lineH=2.2;
    if(typeof saveSettings==='function')saveSettings();
  }
  apply();
  window.syncReaderSettingsUI?.();
  if(S.cur)window.refreshCurrentReaderPage?.(S.cur.page);
};
const tb=mk('div',{className:'sg rs-tabs'}),panes=SEC.map(([t,c],i)=>{
  const p=mk('div',{className:'rs-pane',hidden:i>0});
  p.append(...c);
  const b=mk('button',{type:'button',textContent:t,className:i?'':'on',onclick:()=>{
    [...tb.children].forEach((x,j)=>{x.classList.toggle('on',j===i);panes[j].hidden=j!==i});
    if(t==='الحواشي')updateFnPreview();
    if(t==='الصوت'){
      window.MaktabatunaTTS?.mountReaderSettings?.(rsTtsHost);
      window.MaktabatunaTTS?.syncAllUI?.();
    }
  }});
  tabButtonsMap[t]=b;
  tb.append(b);
  return p;
});
rs.append(mk('div',{className:'grip'}),mk('div',{className:'rs-head'},mk('b',{textContent:'إعدادات المطالعة'}),mk('button',{type:'button',className:'ghost small rs-close',textContent:'تم',onclick:()=>openRS(0)})),tb,mk('div',{style:'height:6px'}),...panes);

/* -------- شريط القراءة العلوي (.rbar) + شريط التقدم + شريط الصفحات (.pager) -------- */
const readProg=mk('div',{id:'readProg'});readProg.innerHTML='<i></i>';G('v-reader').prepend(readProg);

// أضف زر الحواشي وزر الفهرس السريع وزر الرجوع النظيف في الشريط العلوي
const rbar=document.querySelector('#v-reader .rbar');
const rBackTop=mk('button',{type:'button',id:'rBackTop','aria-label':'العودة',title:'العودة'});
rBackTop.textContent='→';
const rFnBtn=mk('button',{type:'button',id:'rFnBtn','aria-label':'حواشي الصفحة',title:'حواشي الصفحة'});
rFnBtn.textContent='الحواشي';
rFnBtn.onclick=()=>{window.MaktabatunaFootnotes.openCurrentPageFootnotes()};
const rTocTop=mk('button',{type:'button',id:'rTocTop','aria-label':'الفهرس والبحث بالكتاب',title:'الفهرس والبحث بالكتاب'});
rTocTop.textContent='الفهرس';
rTocTop.onclick=()=>{toggleTocDrawer()};
if(rbar){
  rbar.prepend(rBackTop);
  rbar.append(rFnBtn,rTocTop);
}

// خلفية وزر إغلاق لدرج الفهرس (#rside) على الشاشات الصغيرة
const rsideOv=mk('div',{id:'rsideOv'});
B.append(rsideOv);
const rside=G('rside');
if(rside&&!rside.querySelector('.rside-head')){
  const rsh=mk('div',{className:'rside-head'},mk('b',{textContent:'التصفح داخل الكتاب'}),mk('button',{type:'button',className:'ghost small rside-close','aria-label':'إغلاق',textContent:'إغلاق',onclick:()=>closeTocDrawer()}));
  rside.prepend(rsh);
}
const closeTocDrawer=()=>{B.classList.remove('toc');syncOverlayState();};
const toggleTocDrawer=()=>{
  if(window.innerWidth<980){
    const next=!B.classList.contains('toc');
    if(next){
      openRS(0);
      closeFnSheet();
      G('tools')?.classList.remove('on');
      G('more')?.classList.remove('on');
      window.__closeBookMenu?.();
      window.closeBookTocSheet?.();
      window.__closeSelectMenu?.();
    }
    B.classList.toggle('toc',next);
    if(next){
      const curToc=document.querySelector('#tocBox a.cur');
      if(curToc&&rside){
        setTimeout(()=>{
          const top=curToc.offsetTop - rside.clientHeight/2 + curToc.offsetHeight/2;
          rside.scrollTop=Math.max(0,top);
        },40);
      }
    }
    syncOverlayState();
  }else{
    G('rgrid')?.classList.toggle('noside');
  }
};
rsideOv.onclick=closeTocDrawer;
window.toggleTocDrawer=toggleTocDrawer;
G('togSide')?.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();toggleTocDrawer()},{capture:true});

// تذكر التبويب الذي فُتح منه الكتاب ليعود إليه زر «رجوع»
let readerReturnTab='library';
document.addEventListener('click',e=>{
  const trigger=e.target.closest('[data-open],[data-rh-open]');
  if(!trigger)return;
  const activeView=document.querySelector('section.view.on');
  if(activeView?.id==='v-home')readerReturnTab='home';
  else if(activeView?.id==='v-library')readerReturnTab='library';
  else if(activeView?.id==='v-reader')readerReturnTab='readerHub';
  else if(activeView?.id==='v-saved')readerReturnTab='saved';
},{capture:true});

const goBackFromReader=()=>{
  flushHistoryNow();
  closeFnSheet();openRS(0);closeTocDrawer();
  window.__closeBookMenu?.();
  window.closeBookTocSheet?.();
  window.__closeSelectMenu?.();
  G('tools')?.classList.remove('on');G('more')?.classList.remove('on');
  document.querySelectorAll('#v-reader .pager [aria-expanded="true"]').forEach(b=>b.setAttribute('aria-expanded','false'));
  syncOverlayState();
  const navCtx=window.MaktabatunaNav?.getReturnContext?.()?.tab||readerReturnTab;
  if(navCtx==='home'){showTab('home');}
  else if(navCtx==='readerHub'){showTab('reader');}
  else{showTab('library');}
};
rBackTop.onclick=goBackFromReader;

// بناء شريط القراءة السفلي المبسّط (.pager): رجوع · رقم الصفحة/الإجمالي · إعدادات · المزيد (⋯)
const pager=document.querySelector('#v-reader .pager');
const dots=pager.lastElementChild,back=pager.firstElementChild;
const tot=mk('span',{id:'pTot'});
const bset=mk('button',{type:'button',id:'openRSBtn',title:'إعدادات المطالعة والحواشي','aria-label':'إعدادات المطالعة',onclick:e=>{e.preventDefault();e.stopPropagation();openRS(1)}});
G('pJump').after(tot);dots.before(bset);
// إزالة أزرار التنقل والسلايدر القديمة من الشريط المرئي مع إبقاء المراجع آمنة برمجياً
['pFirst','pPrev','pNext','pLast'].forEach(id=>{const el=G(id);if(el)el.removeAttribute('style');});
[[back,'bk'],[dots,'mo'],[bset,'sl']].forEach(([b,k])=>ico(b,k,'ib'));
back?.setAttribute('aria-label','رجوع');
bset?.setAttribute('aria-label','إعدادات المطالعة');
dots?.setAttribute('aria-label','المزيد من الخيارات');
back.onclick=goBackFromReader;
// تحديث قائمة زر ثلاث نقاط (#tools) لإضافة زر الحواشي وزر الإعدادات كأيقونات مربعة دائرية
const toolsBox=G('tools');
const toolsFnBtn=mk('button',{type:'button',id:'toolsFnBtn',textContent:'الحواشي',title:'حواشي الصفحة','aria-label':'حواشي الصفحة',onclick:e=>{e.preventDefault();e.stopPropagation();toolsBox?.classList.remove('on');G('more')?.classList.remove('on');dots?.setAttribute('aria-expanded','false');syncOverlayState();window.MaktabatunaFootnotes?.openCurrentPageFootnotes();}});
const toolsSetBtn=mk('button',{type:'button',id:'toolsSetBtn',textContent:'الإعدادات',title:'إعدادات المطالعة والحواشي','aria-label':'إعدادات المطالعة والحواشي',onclick:e=>{e.preventDefault();e.stopPropagation();toolsBox?.classList.remove('on');G('more')?.classList.remove('on');dots?.setAttribute('aria-expanded','false');syncOverlayState();openRS(1);}});
const moreBox=G('more');
if(toolsBox){
  if(moreBox)moreBox.before(toolsFnBtn,toolsSetBtn);
  else toolsBox.append(toolsFnBtn,toolsSetBtn);
}
Object.entries({togSide:'toc',toolsFnBtn:'fn',toolsSetBtn:'sl',rBm:'bm',rFav:'hr',rCite:'ln',rCopyPage:'cp',rDownload:'dl',rPrint:'pr',rInfo:'in',rReadMode:'rm'}).forEach(([i,k])=>ico(G(i),k,'tl'));
// مزامنة فئة reading-book لإعطاء الصفحة كامل مساحة الشاشة فقط أثناء فتح كتاب فعلي
const syncReadingBookClass=()=>{
  const hub=G('readerHub'),rwrap=G('rwrap'),vr=G('v-reader');
  const active=!!(vr?.classList.contains('on')&&rwrap&&rwrap.style.display!=='none'&&(!hub||hub.hidden));
  B.classList.toggle('reading-book',active);
  B.classList.toggle('reading',active);
  R.classList.toggle('reading-book-root',active);
  if(!active){
    try{
      const sel=window.getSelection?.(),pb=G('pageBody');
      if(sel&&!sel.isCollapsed&&pb&&sel.rangeCount&&pb.contains(sel.getRangeAt(0).commonAncestorContainer)){
        sel.removeAllRanges();
      }
    }catch(_){}
    window.MaktabatunaSelection?.hide?.(true);
    closeFnSheet?.();
    closeTocDrawer?.();
    G('tools')?.classList.remove('on');
    G('more')?.classList.remove('on');
  }
  const pwEl=G('pageWrap');
  if(pwEl)pwEl.style.colorScheme=R.dataset.readerTone==='dark'?'dark':'light';
};
window.syncReadingBookClass=syncReadingBookClass;
const _rwrap=G('rwrap'),_hub=G('readerHub'),_vr=G('v-reader');
if(_rwrap)new MutationObserver(syncReadingBookClass).observe(_rwrap,{attributes:true,attributeFilter:['style']});
if(_hub)new MutationObserver(syncReadingBookClass).observe(_hub,{attributes:true,attributeFilter:['hidden']});
if(_vr)new MutationObserver(syncReadingBookClass).observe(_vr,{attributes:true,attributeFilter:['class']});
syncReadingBookClass();

// إخفاء زر التبديل اليدوي المكرر في #tools ليظل متزامناً مع #rs
G('rReadMode').addEventListener('click',e=>{
  e.preventDefault();e.stopImmediatePropagation();
  const next=S.readMode==='page'?'continuous':'page';
  setMode(next);
},{capture:true});

/* -------- حفظ موضع القراءة المؤجّل (بلا ضغط على IndexedDB) -------- */
let historySaveTimer=null;
const scheduleHistorySave=(bookKey,page)=>{
  if(!bookKey||!S.db)return;
  S.history[bookKey]={...(S.history[bookKey]||{}),page,ts:Date.now()};
  try{localStorage.setItem('ab-last',JSON.stringify({key:bookKey,page}))}catch(_){}
  clearTimeout(historySaveTimer);
  historySaveTimer=setTimeout(()=>{
    historySaveTimer=null;
    if(S.db)kvSet('history',S.history).catch(()=>{});
  },420);
};
const flushHistoryNow=()=>{
  clearTimeout(historySaveTimer);historySaveTimer=null;
  const c=S?.cur;if(!c?.key||!S.db)return;
  S.history[c.key]={...(S.history[c.key]||{}),page:c.page||1,ts:Date.now()};
  try{localStorage.setItem('ab-last',JSON.stringify({key:c.key,page:c.page||1}))}catch(_){}
  try{kvSet('history',S.history).catch(()=>{})}catch(_){}
};
window.flushReaderHistory=flushHistoryNow;
addEventListener('pagehide',flushHistoryNow);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushHistoryNow()});

/* -------- مزامنة واحدة موثوقة لكل عناصر واجهة القارئ -------- */
let sliderDragging=false;
const syncReaderChrome=(page)=>{
  const c=S.cur;
  B.classList.toggle('reader-continuous',S.readMode==='continuous');
  const rmBtn=G('rReadMode');
  if(rmBtn){
    rmBtn.textContent=S.readMode==='continuous'?'وضع: متواصل':'وضع: صفحة';
    rmBtn.setAttribute('aria-pressed',String(S.readMode==='continuous'));
  }
  if(!c||!c.nums?.length)return;
  const num=page??c.page??c.nums[0];
  let i=c.nums.indexOf(num);
  if(i<0)i=0;
  const rec=c.pages?.by?.get(num);
  const pJump=G('pJump');
  if(pJump&&document.activeElement!==pJump)pJump.value=rec?rec.label:num;
  const pOf=G('pOf');
  if(pOf)pOf.textContent=`من ${fmt(c.nums.length)} (صفحة ${fmt(i+1)})`;
  tot.dir='ltr';tot.textContent='/ '+fmt(c.nums.length);
  /* #pSl removed per minimal reader design */
  // شريط التقدم العلوي
  const bar=readProg.firstElementChild;
  if(bar)bar.style.width=(c.nums.length>1?((i+1)/c.nums.length*100):100).toFixed(2)+'%';
  // حالة أزرار التنقل
  const atStart=i<=0, atEnd=i>=c.nums.length-1;
  ['#pPrev','#pPrev2','#pFirst'].forEach(s=>{const b=$(s);if(b)b.disabled=atStart});
  ['#pNext','#pNext2','#pLast'].forEach(s=>{const b=$(s);if(b)b.disabled=atEnd});
  // تمييز الفهرس
  let activeToc=null;
  $$('#tocBox a').forEach(a=>{a.classList.remove('cur');if(+a.dataset.pg<=num)activeToc=a});
  if(activeToc)activeToc.classList.add('cur');
  updateReaderBtns();
  updateFnToolbarBadge();
};
window.syncReaderChrome=syncReaderChrome;

// تمت إزالة شريط التمرير (#pSl) واعتماد السحب بالإصبع بين الصفحات

/* -------- عرض موحّد للجداول والشرائح وبيانات PDF والصور/TIFF داخل القارئ -------- */
function buildStructuredFormatNode(rec,pageNum,bookKey){
  const frag=document.createDocumentFragment();
  if(rec?.pageClass&&rec.pageClass!=='native_text'&&(rec.imageMeta||rec.ocrPending!==undefined)){
    const banner=document.createElement('div');
    banner.className='mp-fmt-banner';
    banner.dataset.fnUi='1';
    if(rec.pageClass==='mixed'){
      banner.textContent='صفحة مختلطة (نص أصلي مستخرج محلياً + صور مدمجة). يمكن استكمال استخراج نص الصور داخل تطبيق Android عبر Waraqa v1 INT8.';
    }else if(rec.pageClass==='image_only'&&!rec.imageMeta){
      banner.textContent='صفحة PDF مصوّرة بدون طبقة نصية أصلية. يعمل التعرف الضوئي العربي (Waraqa v1 INT8) محلياً داخل تطبيق Android فقط.';
    }
    if(banner.textContent)frag.appendChild(banner);
  }
  if(rec?.imageMeta){
    const im=rec.imageMeta;
    const card=document.createElement('div');
    card.className='mp-img-card';
    card.dataset.fnUi='1';
    const meta=document.createElement('div');
    meta.className='mp-img-meta';
    const oriLabels={1:'عادي',2:'معكوس أفقياً',3:'مدوّر 180°',4:'معكوس رأسياً',5:'مدوّر معكوس',6:'مدوّر 90° يميناً',7:'مدوّر معكوس',8:'مدوّر 90° يساراً'};
    const dims=(im.width&&im.height)?`${im.width} × ${im.height}`:'غير محدد';
    meta.textContent=`${(im.format||'صورة').toUpperCase()} · الأبعاد: ${dims} · الاتجاه: ${oriLabels[im.orientation]||im.orientation||'عادي'}${im.pageCount>1?` · الصفحة ${pageNum} من ${im.pageCount}`:''}`;
    card.appendChild(meta);
    if(rec.previewUrl&&im.format!=='tiff'){
      const img=document.createElement('img');
      img.src=rec.previewUrl;
      img.alt=rec.label||'صورة مستند';
      img.loading='lazy';
      img.className='mp-img-preview';
      const oriTransforms={2:'scaleX(-1)',3:'rotate(180deg)',4:'scaleY(-1)',5:'rotate(90deg) scaleX(-1)',6:'rotate(90deg)',7:'rotate(-90deg) scaleX(-1)',8:'rotate(-90deg)'};
      if(oriTransforms[im.orientation])img.style.transform=oriTransforms[im.orientation];
      card.appendChild(img);
    }else{
      const note=document.createElement('div');
      note.className='mp-fmt-banner';
      note.textContent=im.format==='tiff'
        ?`ملف TIFF (${im.pageCount} صفحة) — محفوظ كمرجع دون تعديل الأصل. تُعرض الصفحات وتُعالَج عبر محرك التعرف الضوئي العربي (Waraqa v1 INT8) داخل تطبيق Android.`
        :'صورة محفوظة كمرجع دون تعديل الأصل.';
      card.appendChild(note);
    }
    const ocrNote=document.createElement('div');
    ocrNote.className='mute small';
    ocrNote.textContent='حالة النص: بانتظار التعرف الضوئي المحلي (OCR) على Android — لم يُختلق أي نص في المتصفح.';
    card.appendChild(ocrNote);
    frag.appendChild(card);
    return frag;
  }
  if(Array.isArray(rec?.slides)&&rec.slides.length){
    for(const sl of rec.slides){
      const box=document.createElement('article');
      box.className='mp-slide-card';
      const head=document.createElement('header');
      head.className='mp-slide-head';
      const badge=document.createElement('span');
      badge.className='mp-slide-num';
      badge.textContent=`شريحة ${sl.index}`;
      const h3=document.createElement('h3');
      h3.textContent=sl.title||`شريحة ${sl.index}`;
      head.append(badge,h3);
      box.appendChild(head);
      if(Array.isArray(sl.items)&&sl.items.length){
        const ul=document.createElement('div');
        ul.className='mp-slide-body';
        for(const item of sl.items){
          const p=document.createElement('p');
          p.textContent=item;
          ul.appendChild(p);
        }
        box.appendChild(ul);
      }
      frag.appendChild(box);
    }
    return frag;
  }
  if(Array.isArray(rec?.tables)&&rec.tables.length){
    // For DOC documents with paragraphs + tables, keep plain text flow first then render tables cleanly
    const isSheetOnly=rec.tables.length===1&&rec.tables[0].title&&rec.label===rec.tables[0].title;
    if(!isSheetOnly&&(rec.text||'').trim()){
      frag.appendChild(renderPlainTextWithFootnotes(rec,pageNum,bookKey));
    }
    for(const tb of rec.tables){
      const wrap=document.createElement('div');
      wrap.className='mp-tbl-wrap';
      if(tb.title){
        const cap=document.createElement('div');
        cap.className='mp-tbl-title';
        cap.textContent=tb.title;
        wrap.appendChild(cap);
      }
      const tbl=document.createElement('table');
      tbl.className='t mp-data-tbl';
      if(Array.isArray(tb.headers)&&tb.headers.length){
        const thead=document.createElement('thead');
        const tr=document.createElement('tr');
        for(const h of tb.headers){
          const th=document.createElement('th');
          th.textContent=String(h??'');
          tr.appendChild(th);
        }
        thead.appendChild(tr);
        tbl.appendChild(thead);
      }
      const tbody=document.createElement('tbody');
      const rows=Array.isArray(tb.rows)?tb.rows.slice(0,500):[];
      for(const r of rows){
        const tr=document.createElement('tr');
        for(const cell of r){
          const td=document.createElement('td');
          td.textContent=String(cell??'');
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      wrap.appendChild(tbl);
      if(Array.isArray(tb.rows)&&tb.rows.length>500){
        const more=document.createElement('div');
        more.className='mute small';
        more.textContent=`عُرض أول ٥٠٠ صف من أصل ${tb.rows.length} صفاً للحفاظ على سرعة القارئ.`;
        wrap.appendChild(more);
      }
      frag.appendChild(wrap);
    }
    return frag;
  }
  if((rec?.text||'').trim()){
    frag.appendChild(renderPlainTextWithFootnotes(rec,pageNum,bookKey));
  }
  return frag;
}

/* -------- بناء محتوى صفحة واحدة خارج الـDOM (منع الوميض الأبيض) -------- */
async function buildPageContentNode(num,context,opts={}){
  const rec=context.pages.by.get(num);
  const holder=document.createElement('div');
  holder.className='page-inner';
  const srcKind=context?.m?.sourceKind||'core';
  let node=null;
  if(srcKind!=='personal'&&srcKind!=='archive'){
    try{node=await pageNode(num,context)}catch(_){}
  }
  if(node){
    holder.appendChild(node);
  }else if(rec?.tables?.length||rec?.slides?.length||rec?.imageMeta||(rec?.pageClass&&rec.pageClass!=='native_text')){
    holder.appendChild(buildStructuredFormatNode(rec,num,context.key));
  }else{
    holder.appendChild(renderPlainTextWithFootnotes(rec,num,context.key));
  }
  await applyUserHighlights(holder,num,context.key);
  if(opts.hl&&S.query)highlightQuery(S.query.P,holder);
  return holder;
}

/* -------- إيقاف كل مراقبي الوضع المتواصل -------- */
function disconnectContinuous(c){
  if(!c)return;
  c.obs?.disconnect();c.obs=null;
  c.io?.disconnect();c.io=null;
  c.contObserver?.disconnect();c.contObserver=null;
  c.cgen=(c.cgen||0)+1;
}

/* -------- مراقبة خط القراءة الفعلي في الوضع المتواصل -------- */
let contScrollRaf=0;
function updateContinuousActivePage(){
  contScrollRaf=0;
  const c=S.cur;
  if(!c||S.readMode!=='continuous'||!B.classList.contains('reading'))return;
  const pages=document.querySelectorAll('#pageBody .contPage');
  if(!pages.length)return;
  // خط القراءة عند 28% من أعلى الشاشة — دقيق على الصفحات القصيرة والطويلة
  const readLine=window.innerHeight*0.28;
  let chosen=null;
  for(const sec of pages){
    const r=sec.getBoundingClientRect();
    if(r.top<=readLine&&r.bottom>=readLine){chosen=sec;break;}
    if(r.top<=readLine)chosen=sec;
  }
  if(!chosen)chosen=pages[0];
  const pg=+chosen.dataset.page;
  if(!pg||pg===c.page)return;
  c.page=pg;
  scheduleHistorySave(c.key,pg);
  syncReaderChrome(pg);
  renderPageNotes();
}

/* -------- الوضع المتواصل (المصدر الوحيد للحقيقة) -------- */
window.renderContinuous=async function(anchor,opts={}){
  const c=S.cur;if(!c||!c.nums?.length)return;
  const navRequest=c.navRequest=(c.navRequest||0)+1;
  disconnectContinuous(c);
  const gen=c.cgen;
  const nums=c.nums,host=G('pageBody');
  const idx=Math.max(0,nums.indexOf(anchor));
  const top=mk('div',{className:'sent'}),bot=mk('div',{className:'sent'});
  let lo=idx,hi=idx-1,busy=false;

  const buildSection=async i=>{
    const n=nums[i],rec=c.pages.by.get(n);
    const s=mk('section',{className:'contPage'});
    s.dataset.page=n;
    const lbl=mk('div',{className:'contLabel',textContent:`صفحة ${rec?.label??n} · ${fmt(i+1)} من ${fmt(nums.length)}`});
    const t=mk('div',{className:'contContent'});
    const content=await buildPageContentNode(n,c,{hl:opts.hl&&n===anchor});
    if(gen!==c.cgen||c.navRequest!==navRequest||S.cur!==c)return null;
    t.appendChild(content);
    s.append(lbl,t);
    return s;
  };

  // ابنِ الصفحة المستهدفة وصفحات الجوار أولاً قبل مسح DOM القديم لمنع الوميض
  const initialNodes=[];
  for(let j=0;j<2&&idx+j<nums.length;j++){
    const s=await buildSection(idx+j);
    if(!s)return;
    initialNodes.push(s);
    hi=idx+j;
  }
  let prevNode=null;
  if(idx>0){
    prevNode=await buildSection(idx-1);
    if(!prevNode)return;
    lo=idx-1;
  }
  if(gen!==c.cgen||c.navRequest!==navRequest||S.cur!==c)return;

  host.replaceChildren(top,...(prevNode?[prevNode]:[]),...initialNodes,bot);
  c.page=nums[idx];

  const scrollTarget=()=>{
    const sec=host.querySelector(`.contPage[data-page="${c.page}"]`);
    if(opts.fnIdx!==undefined||opts.fnLabel){
      if(jumpToFootnoteOnPage(c.page,opts.fnIdx,opts.fnLabel))return;
    }
    if(opts.anchor&&sec){
      const a=sec.querySelector('#'+CSS.escape(opts.anchor));
      if(a){a.scrollIntoView({block:'start',behavior:'instant'});return;}
    }
    if(opts.hl){
      const mkEl=sec?.querySelector('mark.qh')||host.querySelector('mark.qh');
      if(mkEl){mkEl.scrollIntoView({block:'center',behavior:'instant'});return;}
    }
    if(!opts.keepScroll&&sec)sec.scrollIntoView({block:'start',behavior:'instant'});
  };
  scrollTarget();
  requestAnimationFrame(()=>{if(gen===c.cgen&&c.navRequest===navRequest&&S.cur===c)scrollTarget();});
  setTimeout(()=>{if(gen===c.cgen&&c.navRequest===navRequest&&S.cur===c)scrollTarget();},90);

  syncReaderChrome(c.page);
  renderPageNotes();
  scheduleHistorySave(c.key,c.page);

  const down=async k=>{
    if(busy||hi>=nums.length-1||gen!==c.cgen||S.cur!==c)return;
    busy=true;
    try{
      const fr=document.createDocumentFragment();
      for(let j=0;j<k&&hi<nums.length-1;j++){
        const node=await buildSection(++hi);
        if(!node){hi--;break;}
        fr.appendChild(node);
      }
      if(gen===c.cgen&&S.cur===c){
        bot.before(fr);
        c.io?.unobserve(bot);c.io?.observe(bot);
      }
    }finally{busy=false;}
  };
  const up=async k=>{
    if(busy||lo<=0||gen!==c.cgen||S.cur!==c)return;
    busy=true;
    try{
      const arr=[];
      for(let j=0;j<k&&lo>0;j++){
        const node=await buildSection(--lo);
        if(!node){lo++;break;}
        arr.unshift(node);
      }
      if(gen===c.cgen&&S.cur===c&&arr.length){
        const prevH=document.documentElement.scrollHeight;
        const prevY=window.scrollY;
        top.after(...arr);
        const delta=document.documentElement.scrollHeight-prevH;
        if(delta>0)window.scrollTo({top:prevY+delta,behavior:'instant'});
        c.io?.unobserve(top);c.io?.observe(top);
      }
    }finally{busy=false;}
  };

  c.io=new IntersectionObserver(es=>{
    if(gen!==c.cgen||S.cur!==c)return;
    for(const e of es){
      if(!e.isIntersecting)continue;
      if(e.target===bot)down(3);
      else if(e.target===top)up(2);
    }
  },{rootMargin:'1200px 0px'});
  c.io.observe(top);c.io.observe(bot);
};

/* -------- تحديث صفحة واحدة في مكانها (للتظليل أو تبديل إعدادات الحواشي) -------- */
window.refreshCurrentReaderPage=async function(targetPage){
  const c=S.cur;if(!c)return;
  const pg=targetPage??c.page;
  if(S.readMode==='continuous'){
    const sec=document.querySelector(`.contPage[data-page="${pg}"] .contContent`);
    if(sec){
      const content=await buildPageContentNode(pg,c,{hl:false});
      if(S.cur!==c)return;
      sec.replaceChildren(content);
      updateFnToolbarBadge();
      renderPageNotes();
      return;
    }
  }
  const y=window.scrollY;
  await goPage(pg,{keepScroll:true,hl:false});
  window.scrollTo({top:y,behavior:'instant'});
};

/* -------- goPage الموحّد (المصدر الوحيد للحقيقة) -------- */
goPage=async function(num,opts={}){
  const c=S.cur;if(!c||!c.nums?.length)return;
  const nums=c.nums;
  if(!nums.includes(num)){
    num=nums.reduce((b,x)=>Math.abs(x-num)<Math.abs(b-num)?x:b,nums[0]);
  }
  if(window.MaktabatunaSelection)window.MaktabatunaSelection.hide(true);
  else{savedSelection=null;G('selbar')?.classList.remove('on','is-floating');}
  closeFnSheet();

  // في الوضع المتواصل: إذا كانت الصفحة محمّلة مسبقاً، انتقل إليها فوراً مع مزامنة كاملة!
  if(S.readMode==='continuous'){
    if(c.cgen&&!opts.hl){
      const sec=document.querySelector(`.contPage[data-page="${num}"]`);
      if(sec){
        c.page=num;
        if(opts.anchor){
          const a=sec.querySelector('#'+CSS.escape(opts.anchor));
          (a||sec).scrollIntoView({block:'start',behavior:'instant'});
        }else if(!opts.keepScroll){
          sec.scrollIntoView({block:'start',behavior:'instant'});
        }
        syncReaderChrome(num);
        renderPageNotes();
        scheduleHistorySave(c.key,num);
        return;
      }
    }
    await window.renderContinuous(num,opts);
    return;
  }

  // وضع صفحة بصفحة: إيقاف أي مراقب قديم للوضع المتواصل أولاً!
  disconnectContinuous(c);
  const navRequest=c.navRequest=(c.navRequest||0)+1;
  const body=G('pageBody');
  const content=await buildPageContentNode(num,c,{hl:opts.hl});
  if(S.cur!==c||c.navRequest!==navRequest)return;

  const prevKey=c.lastRenderedKey,prevPg=c.lastRenderedPage;
  c.page=num;
  c.lastRenderedKey=c.key;
  c.lastRenderedPage=num;
  body.replaceChildren(content);
  if(!U.showTashkeel)applyTashkeelVisibility(body,false);

  // حركة طيّ وتقليب الصفحات العربية RTL في وضع «صفحة بصفحة»
  const reducedMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches||B.classList.contains('alb-motion-off');
  if(prevKey===c.key&&prevPg!=null&&prevPg!==num&&!opts.keepScroll&&U.pageFlip!=='off'&&!reducedMotion){
    const dir=num>prevPg?'next':'prev';
    const flipKind=U.pageFlip==='simple'?'turn':'curl';
    const cls=`page-${flipKind}-${dir}`;
    body.classList.remove('page-turn-next','page-turn-prev','page-curl-next','page-curl-prev');
    void body.offsetWidth;
    body.classList.add(cls);
    const pwWrap=G('pageWrap');
    let sh=pwWrap?.querySelector('.page-curl-shadow');
    if(flipKind==='curl'&&pwWrap){
      if(!sh){sh=document.createElement('div');sh.className='page-curl-shadow';pwWrap.appendChild(sh);}
      sh.classList.remove('is-next','is-prev');
      void sh.offsetWidth;
      sh.classList.add(dir==='next'?'is-next':'is-prev');
      clearTimeout(sh._t);sh._t=setTimeout(()=>sh.classList.remove('is-next','is-prev'),480);
    }
    clearTimeout(body._turnT);
    body._turnT=setTimeout(()=>body.classList.remove('page-turn-next','page-turn-prev','page-curl-next','page-curl-prev'),flipKind==='curl'?480:280);
  }

  if(opts.fnIdx!==undefined||opts.fnLabel){
    jumpToFootnoteOnPage(num,opts.fnIdx,opts.fnLabel);
  }else if(opts.anchor){
    const a=body.querySelector('#'+CSS.escape(opts.anchor));
    if(a)a.scrollIntoView({block:'start',behavior:'instant'});
  }else if(opts.hl&&S.query){
    const mkEl=body.querySelector('mark.qh');
    if(mkEl)mkEl.scrollIntoView({block:'center',behavior:'instant'});
  }else if(!opts.keepScroll){
    window.scrollTo({top:0,behavior:'instant'});
  }

  syncReaderChrome(num);
  renderPageNotes();
  scheduleHistorySave(c.key,num);
};

/* -------- ربط أزرار التنقل (بدون قفل يبتلع النقرات المتتالية) -------- */
const pagerActions={pFirst:'first',pPrev:'prev',pPrev2:'prev',pNext:'next',pNext2:'next',pLast:'last'};
Object.entries(pagerActions).forEach(([id,action])=>{
  const btn=G(id);if(!btn)return;
  btn.type='button';
  btn.onclick=e=>{
    e.preventDefault();e.stopPropagation();
    if(btn.disabled)return;
    B.classList.remove('hidebar');
    step(action);
  };
});

/* -------- وحدة تحكم التمرير وإخفاء الأشرطة الوحيدة (تشمل جميع التبويبات) -------- */
let lastScrollY=window.scrollY||0,scrollTick=false,navDownAcc=0,navUpAcc=0;
const onUnifiedScroll=()=>{
  scrollTick=false;
  const y=window.scrollY||0;
  const dy=y-lastScrollY;
  lastScrollY=y;
  if(S.readMode==='continuous'&&B.classList.contains('reading')){
    if(!contScrollRaf)contScrollRaf=requestAnimationFrame(updateContinuousActivePage);
  }
  // When Library view is active, 14-unified-search.js owns coordinated hide/show of BOTH
  // the search shell and bottom nav bar so they move together without jitter.
  const libOn=document.getElementById('v-library')?.classList.contains('on');
  if(libOn&&!B.classList.contains('reading-book')&&typeof window.__syncLibSearchShell==='function'){
    navDownAcc=0;navUpAcc=0;
    return;
  }
  const activeEl=document.activeElement;
  const typingFocus=activeEl&&/INPUT|TEXTAREA|SELECT/.test(activeEl.tagName);
  const blockHide=!U.hide||Date.now()<(window.__suppressHideBarUntil||0)||typingFocus||B.classList.contains('pjump-focus')||B.classList.contains('alb-overlay-open')||B.classList.contains('toc')||B.classList.contains('alb-draw-mode')||sliderDragging;
  if(blockHide){
    navDownAcc=0;navUpAcc=0;
    B.classList.remove('hidebar');
    return;
  }
  if(y<=52){
    navDownAcc=0;navUpAcc=0;
    B.classList.remove('hidebar');
    return;
  }
  if(dy>0){
    navDownAcc+=dy;navUpAcc=0;
    if(navDownAcc>=28&&y>92){
      B.classList.add('hidebar');
      navDownAcc=0;
    }
  }else if(dy<0){
    navUpAcc+=Math.abs(dy);navDownAcc=0;
    if(navUpAcc>=12){
      B.classList.remove('hidebar');
      navUpAcc=0;
    }
  }
};
window.addEventListener('scroll',()=>{if(!scrollTick){scrollTick=true;requestAnimationFrame(onUnifiedScroll)}},{passive:true});

// النقر الهادئ في وسط الصفحة يُظهر/يخفي الأشرطة دون تعطيل التحديد أو الروابط
G('pageBody').addEventListener('click',e=>{
  if(!B.classList.contains('reading'))return;
  if(e.target.closest('a,button,.uhl,.fn-header,.fn-back'))return;
  const sel=getSelection();
  if(sel&&!sel.isCollapsed&&sel.toString().trim().length>0)return;
  if(!U.hide){B.classList.remove('hidebar');return;}
  if(B.classList.contains('hidebar'))B.classList.remove('hidebar');
  else if((window.scrollY||0)>60)B.classList.add('hidebar');
});

/* -------- تقليب الصفحات بالسحب بالإصبع (مفعّل تلقائياً في وضع صفحة بصفحة) -------- */
let swipeStart=null,swipeLocked=null;
const pw=G('pageWrap');
const pb=G('pageBody');
const swipeActive=()=>B.classList.contains('reading-book')&&(S.readMode==='page'||!!U.swipe);
const resetSwipeTransform=()=>{if(pb){pb.style.transition='transform .18s ease-out';pb.style.transform='';setTimeout(()=>{if(pb)pb.style.transition='';},190);}};
pw.addEventListener('touchstart',e=>{
  if(!swipeActive()||e.touches.length!==1){swipeStart=null;swipeLocked=null;return;}
  if(e.target.closest('input,select,textarea,button,a,table,#fnSheet,#rs,#selbar,#tools'))return;
  const sel=getSelection();
  if(sel&&!sel.isCollapsed&&sel.toString().trim().length>0){swipeStart=null;swipeLocked=null;return;}
  swipeStart={x:e.touches[0].clientX,y:e.touches[0].clientY,t:Date.now()};
  swipeLocked=null;
},{passive:true});
pw.addEventListener('touchmove',e=>{
  if(!swipeStart||e.touches.length!==1){swipeStart=null;swipeLocked=null;resetSwipeTransform();return;}
  const sel=getSelection();
  if(sel&&!sel.isCollapsed&&sel.toString().trim().length>0){swipeStart=null;swipeLocked='v';resetSwipeTransform();return;}
  const dx=e.touches[0].clientX-swipeStart.x;
  const dy=e.touches[0].clientY-swipeStart.y;
  if(!swipeLocked){
    if(Math.abs(dx)<14&&Math.abs(dy)<14)return;
    swipeLocked=(Math.abs(dx)>Math.abs(dy)*1.5)?'h':'v';
  }
  if(swipeLocked==='h'&&S.readMode==='page'&&pb){
    pb.style.transition='none';
    pb.style.transform=`translate3d(${Math.max(-90,Math.min(90,dx*0.42))}px,0,0)`;
  }
},{passive:true});
pw.addEventListener('touchcancel',()=>{swipeStart=null;swipeLocked=null;resetSwipeTransform();},{passive:true});
pw.addEventListener('touchend',e=>{
  if(!swipeStart||!swipeActive()||!S.cur){swipeStart=null;swipeLocked=null;resetSwipeTransform();return;}
  const st=swipeStart,lock=swipeLocked;swipeStart=null;swipeLocked=null;
  const dt=Date.now()-st.t;
  const sel=getSelection();
  if(lock==='v'||dt>700||(sel&&!sel.isCollapsed&&sel.toString().trim().length>0)){resetSwipeTransform();return;}
  const dx=e.changedTouches[0].clientX-st.x;
  const dy=e.changedTouches[0].clientY-st.y;
  if(Math.abs(dx)<56||Math.abs(dx)<Math.abs(dy)*1.5){resetSwipeTransform();return;}
  // في الكتاب العربي RTL: السحب لليمين يقلب للتالية، ولليسار يعود للسابقة
  const dir=dx>0?'next':'prev';
  if(pb){pb.style.transition='';pb.style.transform='';}
  step(dir);
},{passive:true});

/* -------- اختصارات لوحة المفاتيح الموحدة -------- */
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(G('albSelectMenu')?.classList.contains('on')){e.preventDefault();window.__closeSelectMenu?.();return;}
    if(G('bookTocModal')?.classList.contains('on')){e.preventDefault();window.closeBookTocSheet?.();return;}
    if(document.querySelector('.book-menu-pop.is-open')){e.preventDefault();window.__closeBookMenu?.();return;}
    if(fnEditModal.classList.contains('on')){e.preventDefault();closeFnEditor();return;}
    if(fnSheet.classList.contains('on')){e.preventDefault();closeFnSheet();return;}
    if(rs.classList.contains('on')){e.preventDefault();openRS(0);return;}
    if(G('tools')?.classList.contains('on')){e.preventDefault();G('tools').classList.remove('on');G('more')?.classList.remove('on');document.querySelectorAll('#v-reader .pager [aria-expanded="true"]').forEach(b=>b.setAttribute('aria-expanded','false'));syncOverlayState();return;}
    if(B.classList.contains('toc')){e.preventDefault();closeTocDrawer();return;}
    return;
  }
  if(fnSheet.classList.contains('on')){
    if(e.key==='ArrowLeft'){e.preventDefault();G('fnSheetNext')?.click();return;}
    if(e.key==='ArrowRight'){e.preventDefault();G('fnSheetPrev')?.click();return;}
  }
  if(!B.classList.contains('reading')||!S.cur)return;
  const typing=/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'');
  if(typing||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='ArrowLeft'){e.preventDefault();step('next');}
  else if(e.key==='ArrowRight'){e.preventDefault();step('prev');}
  else if(e.key==='Home'){e.preventDefault();step('first');}
  else if(e.key==='End'){e.preventDefault();step('last');}
  else if(e.key==='PageDown'&&S.readMode==='page'){e.preventDefault();step('next');}
  else if(e.key==='PageUp'&&S.readMode==='page'){e.preventDefault();step('prev');}
});

/* -------- محرك التحديد والتمييز الموحد (#selbar العائم الديناميكي) -------- */
const selBar=G('selbar');
let selDebounceTimer=0,selRafId=0,lastAnchorRect=null,selBarInteracting=false,selInteractReset=0;
const getViewportMetrics=()=>{
  const vv=window.visualViewport;
  return {
    vw:vv?.width||window.innerWidth||390,
    vh:vv?.height||window.innerHeight||844,
    ox:vv?.offsetLeft||0,
    oy:vv?.offsetTop||0
  };
};
const getSelectionClientRect=()=>{
  const sel=window.getSelection?.();
  if(!sel||sel.isCollapsed||!sel.rangeCount)return null;
  const r=sel.getRangeAt(0);
  const body=G('pageBody');
  if(!body||!body.contains(r.commonAncestorContainer))return null;
  if(!r.toString().trim())return null;
  const rects=[...r.getClientRects()].filter(x=>x.width>0||x.height>0);
  const base=rects.length?rects[0]:r.getBoundingClientRect();
  if(!base||(base.width===0&&base.height===0&&base.top===0&&base.left===0))return null;
  let left=base.left,right=base.right,top=base.top,bottom=base.bottom;
  for(const rc of rects){
    if(rc.left<left)left=rc.left;
    if(rc.right>right)right=rc.right;
    if(rc.top<top)top=rc.top;
    if(rc.bottom>bottom)bottom=rc.bottom;
  }
  return {left,right,top,bottom,width:right-left,height:bottom-top};
};
const positionSelBar=(rect)=>{
  if(!selBar)return;
  if(!rect){
    selBar.classList.remove('is-floating');
    selBar.style.removeProperty('--sel-x');
    selBar.style.removeProperty('--sel-y');
    return;
  }
  const {vw,vh,ox,oy}=getViewportMetrics();
  const pad=10;
  selBar.classList.add('is-floating');
  selBar.style.setProperty('--sel-x',Math.round(ox+pad)+'px');
  selBar.style.setProperty('--sel-y',Math.round(oy+12)+'px');
  const bw=Math.min(selBar.offsetWidth||340,vw-pad*2);
  const bh=selBar.offsetHeight||48;
  const centerX=(rect.left+rect.right)/2;
  let x=Math.max(ox+pad,Math.min(ox+vw-bw-pad,centerX-bw/2));
  const pagerVisible=pager&&getComputedStyle(pager).display!=='none'&&!B.classList.contains('hidebar');
  const pagerRect=pagerVisible?pager.getBoundingClientRect():null;
  const bottomEdge=oy+vh;
  const bottomLimit=(pagerRect&&pagerRect.top>oy+100&&pagerRect.top<bottomEdge)?(pagerRect.top-bh-10):(bottomEdge-bh-14);
  const topLimit=oy+12;
  let y=rect.top-bh-12;
  if(y<topLimit){
    y=rect.bottom+12;
    if(y>bottomLimit){
      y=Math.max(topLimit,Math.min(bottomLimit,rect.top-bh-8));
    }
  }else if(y>bottomLimit){
    y=Math.max(topLimit,bottomLimit);
  }
  selBar.style.setProperty('--sel-x',Math.round(x)+'px');
  selBar.style.setProperty('--sel-y',Math.round(y)+'px');
  const placed=selBar.getBoundingClientRect();
  if(placed.right>ox+vw-pad){
    x=Math.max(ox+pad,ox+vw-placed.width-pad);
    selBar.style.setProperty('--sel-x',Math.round(x)+'px');
  }
};
const hideSelBar=(clearSaved=false)=>{
  clearTimeout(selDebounceTimer);
  cancelAnimationFrame(selRafId);
  lastAnchorRect=null;
  if(selBar){
    selBar.classList.remove('on','is-floating');
    selBar.style.removeProperty('--sel-x');
    selBar.style.removeProperty('--sel-y');
  }
  if(clearSaved&&typeof savedSelection!=='undefined'){
    if(!selBarInteracting&&!document.querySelector('dialog#dlg[open]'))savedSelection=null;
  }
  syncOverlayState();
};
const updateSelBarNow=()=>{
  if(selBarInteracting)return;
  if(!B.classList.contains('reading-book')||B.classList.contains('nosel')||!U.sel||!S.cur){
    hideSelBar(true);return;
  }
  if(document.querySelector('#rs.on,#fnSheet.on,#tools.on,dialog#dlg[open],#bookTocModal.on')){
    hideSelBar(false);return;
  }
  const info=typeof selInfo==='function'?selInfo():null;
  if(!info){hideSelBar(true);return;}
  const rect=getSelectionClientRect();
  lastAnchorRect=rect;
  if(selBar){
    selBar.classList.add('on');
    positionSelBar(rect);
  }
  syncOverlayState();
};
const scheduleSelUpdate=(delay=80)=>{
  if(selBarInteracting)return;
  clearTimeout(selDebounceTimer);
  cancelAnimationFrame(selRafId);
  selDebounceTimer=setTimeout(()=>{
    selRafId=requestAnimationFrame(updateSelBarNow);
  },delay);
};
if(selBar){
  const beginSelInteract=()=>{
    selBarInteracting=true;
    clearTimeout(selInteractReset);
    if(typeof selInfo==='function')selInfo();
  };
  const endSelInteract=()=>{
    clearTimeout(selInteractReset);
    selInteractReset=setTimeout(()=>{selBarInteracting=false;},380);
  };
  selBar.addEventListener('pointerdown',beginSelInteract,{capture:true,passive:true});
  selBar.addEventListener('touchstart',beginSelInteract,{capture:true,passive:true});
  selBar.addEventListener('pointerup',endSelInteract,{passive:true});
  selBar.addEventListener('pointercancel',endSelInteract,{passive:true});
  selBar.addEventListener('touchend',endSelInteract,{passive:true});
}
document.addEventListener('selectionchange',()=>{
  if(selBarInteracting)return;
  if(!B.classList.contains('reading-book')||B.classList.contains('nosel')||!U.sel){
    if(selBar?.classList.contains('on'))hideSelBar(true);
    return;
  }
  const sel=window.getSelection?.();
  if(!sel||sel.isCollapsed||!sel.toString().trim()){
    scheduleSelUpdate(35);
  }else{
    scheduleSelUpdate(80);
  }
});
const pbSelHost=G('pageBody');
pbSelHost?.addEventListener('pointerup',()=>scheduleSelUpdate(25),{passive:true});
pbSelHost?.addEventListener('touchend',()=>scheduleSelUpdate(35),{passive:true});
pbSelHost?.addEventListener('keyup',()=>scheduleSelUpdate(25),{passive:true});
// منع النسخ/القائمة السياقية الأصلية داخل #pageBody فقط عند تعطيل allowNativeCopy
const guardNativeCopy=e=>{
  if(U.allowNativeCopy)return;
  if(e.target?.closest?.('input,textarea,select,[contenteditable="true"]'))return;
  e.preventDefault();
};
pbSelHost?.addEventListener('contextmenu',guardNativeCopy);
pbSelHost?.addEventListener('copy',guardNativeCopy);
pbSelHost?.addEventListener('cut',guardNativeCopy);
const onSelViewportChange=()=>{
  if(!selBar?.classList.contains('on'))return;
  cancelAnimationFrame(selRafId);
  selRafId=requestAnimationFrame(()=>{
    const rect=getSelectionClientRect()||lastAnchorRect;
    if(rect)positionSelBar(rect);
  });
};
window.addEventListener('resize',onSelViewportChange,{passive:true});
window.addEventListener('scroll',onSelViewportChange,{passive:true});
window.visualViewport?.addEventListener('resize',onSelViewportChange,{passive:true});
window.visualViewport?.addEventListener('scroll',onSelViewportChange,{passive:true});
window.MaktabatunaSelection={
  update:()=>scheduleSelUpdate(0),
  hide:hideSelBar,
  clearInteract:()=>{selBarInteracting=false;clearTimeout(selInteractReset);},
  reposition:()=>{const rect=getSelectionClientRect()||lastAnchorRect;if(selBar?.classList.contains('on'))positionSelBar(rect);}
};

/* -------- إعدادات الشاشة وتحديث الحالة عند الإقلاع -------- */
document.querySelector('meta[name=viewport]').content='width=device-width,initial-scale=1,viewport-fit=cover';
document.head.append(mk('meta',{name:'apple-mobile-web-app-capable',content:'yes'}),mk('meta',{name:'apple-mobile-web-app-status-bar-style',content:'black-translucent'}));
document.addEventListener('fullscreenchange',()=>B.classList.toggle('fs',!!document.fullscreenElement));
S.readMode=U.rm;
apply();
updateFnPreview();
})();
