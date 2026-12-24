import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function loadFormatAndArchive() {
  const ctx: Record<string, any> = {
    console,
    TextDecoder,
    TextEncoder,
    Blob,
    Uint8Array,
    Int32Array,
    Uint16Array,
    ArrayBuffer,
    DataView,
    Math,
    Date,
    setTimeout,
    clearTimeout,
    DecompressionStream: globalThis.DecompressionStream
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('public/maktabatuna/js/15-archive-engine.js'), ctx);
  vm.runInContext(read('public/maktabatuna/js/16-format-parsers.js'), ctx);
  return { A: ctx.MaktabatunaArchive, F: ctx.MaktabatunaFormats };
}

function makeStoreZip(entries: Array<{ name: string; data: string | Buffer }>): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const dataBuf = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const crc = crc32(dataBuf);
    const lh = Buffer.alloc(30 + nameBuf.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(dataBuf.length, 18);
    lh.writeUInt32LE(dataBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lh, 30);
    locals.push(lh, dataBuf);

    const ch = Buffer.alloc(46 + nameBuf.length);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(dataBuf.length, 20);
    ch.writeUInt32LE(dataBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    nameBuf.copy(ch, 46);
    centrals.push(ch);
    offset += lh.length + dataBuf.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cdBuf, eocd]));
}

test('decodeXmlEntities handles out-of-range numeric codepoints safely', () => {
  const { F } = loadFormatAndArchive();
  assert.doesNotThrow(() => F.decodeXmlEntities('&#999999999; &#xFFFFFFFF; &#x41;'));
  assert.equal(F.decodeXmlEntities('&#x41;&#66;'), 'AB');
  assert.equal(F.decodeXmlEntities('&#999999999;'), '');
});

test('parseTxt strips folder prefix from title (nested archive paths)', () => {
  const { F } = loadFormatAndArchive();
  const parsed = F.parseTxt(new TextEncoder().encode('نص عربي'), 'نسخة/كتاب_عربي_مشكول.txt');
  assert.equal(parsed.title, 'كتاب عربي مشكول');
});

test('parseDocx preserves w:br and w:tab separators inside paragraphs', async () => {
  const { F } = loadFormatAndArchive();
  const docx = makeStoreZip([
    {
      name: 'word/document.xml',
      data: '<w:document><w:body><w:p><w:r><w:t>أول</w:t></w:r><w:br/><w:r><w:t>ثاني</w:t></w:r><w:tab/><w:r><w:t>ثالث</w:t></w:r></w:p></w:body></w:document>'
    }
  ]);
  const res = await F.parseDocx(docx, 'test.docx');
  assert.equal(res.ok, true);
  assert.match(res.pages[0].text, /أول\nثاني\tثالث/);
});

test('parseXlsx handles self-closing empty cells without swallowing adjacent values', async () => {
  const { F } = loadFormatAndArchive();
  const xlsx = makeStoreZip([
    {
      name: 'xl/workbook.xml',
      data: '<workbook><sheets><sheet name="الورقة 1"/></sheets></workbook>'
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: '<worksheet><sheetData><row><c r="A1" s="1"/><c r="B1" t="inlineStr"><is><t>قيمة صالحة</t></is></c><c r="C1"><v>42</v></c></row></sheetData></worksheet>'
    }
  ]);
  const res = await F.parseXlsx(xlsx, 'sheet.xlsx');
  assert.equal(res.ok, true);
  assert.equal(res.pages[0].text, 'قيمة صالحة | 42');
});

test('18-home-dashboard ensureShell populates even when empty #homeRoot exists in HTML', () => {
  const homeJs = read('public/maktabatuna/js/18-home-dashboard.js');
  assert.match(homeJs, /if\s*\(\s*shell\s*&&\s*shell\.querySelector\('#homeSearchForm'\)\s*\)\s*return\s*shell/);
});

test('03-core moreResults keeps personal/archive hits when core hits are zero', () => {
  const coreJs = read('public/maktabatuna/js/03-core.js');
  assert.match(coreJs, /const pCount=Array\.isArray\(R\.personalHits\)\?R\.personalHits\.length:0/);
  assert.match(coreJs, /if\(!totalShown&&!more\)/);
  assert.match(coreJs, /mergeCatalogIntoMemory/);
});

test('17-library-platform guards 1-page completion and clears S.sortOrders', () => {
  const platJs = read('public/maktabatuna/js/17-library-platform.js');
  assert.match(platJs, /totalPages\s*>=\s*2\s*&&\s*pct\s*>=\s*95/);
  assert.match(platJs, /S\.sortOrders\s*=\s*\{\s*\}/);
  assert.match(platJs, /mergeCatalogIntoMemory/);
});

test('09-reader-v2 exposes reset/reload hooks and skips EPUB fetch for personal/archive books', () => {
  const r2Js = read('public/maktabatuna/js/09-reader-v2.js');
  assert.match(r2Js, /window\.resetReaderPreferences=/);
  assert.match(r2Js, /window\.reloadReaderPreferences=/);
  assert.match(r2Js, /srcKind!=='personal'&&srcKind!=='archive'/);
  assert.match(r2Js, /'NaskhLocal'/);
});

test('14-unified-search ignores scroll events inside #albSelectMenu', () => {
  const s14 = read('public/maktabatuna/js/14-unified-search.js');
  assert.match(s14, /!selMenu\.contains\(ev\.target\)/);
});
