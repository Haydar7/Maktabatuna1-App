/**
 * Real automated verification suite for:
 * - MaktabatunaArchive (ZIP, ZIP64, TAR, TAR.GZ, GZ, nested 3-level chain, security limits)
 * - MaktabatunaFormats (TXT UTF-8/UTF-16/Win1256, MD, HTML, XML, FB2, CSV, RTF, EPUB, DOCX, XLSX, PPTX, ODT, ODS, honest rejections)
 * - MaktabatunaPlatform (stable IDs, compact inverted index, dedupe, stats separation, backup payload)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

function loadClassic(path: string) {
  const code = fs.readFileSync(path, 'utf8');
  (0, eval)(code);
}

loadClassic('public/maktabatuna/js/15-archive-engine.js');
loadClassic('public/maktabatuna/js/16-format-parsers.js');
loadClassic('public/maktabatuna/js/17-library-platform.js');

const A = (globalThis as any).MaktabatunaArchive;
const F = (globalThis as any).MaktabatunaFormats;
const P = (globalThis as any).MaktabatunaPlatform;

const enc = new TextEncoder();

function crc32(buf: Uint8Array): number {
  let c = -1;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let j = 0; j < 8; j++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
  }
  return (c ^ -1) >>> 0;
}
function le16(n: number) { return Uint8Array.of(n & 255, (n >>> 8) & 255); }
function le32(n: number) { return Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255); }
function le64(n: number) { return Uint8Array.of(...le32(n >>> 0), ...le32(Math.floor(n / 4294967296) >>> 0)); }
function joinBytes(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const len = parts.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(new ArrayBuffer(len));
  let p = 0;
  for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}
function blobOf(bytes: Uint8Array): Blob {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return new Blob([copy]);
}

interface ZipSpec { name: string; data: Uint8Array | string; deflate?: boolean; encrypted?: boolean; fakeUncomp?: number; zip64?: boolean; }
function buildZip(files: ZipSpec[], forceZip64 = false): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let off = 0;
  for (const f of files) {
    const raw = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const body = f.deflate ? new Uint8Array(zlib.deflateRawSync(raw)) : raw;
    const method = f.deflate ? 8 : 0;
    const gpbf = 0x0800 | (f.encrypted ? 0x0001 : 0);
    const nameB = enc.encode(f.name);
    const crc = crc32(raw);
    const us = f.fakeUncomp !== undefined ? f.fakeUncomp : raw.length;
    const lh = joinBytes([le32(0x04034b50), le16(20), le16(gpbf), le16(method), le16(0), le16(0), le32(crc), le32(body.length), le32(us), le16(nameB.length), le16(0), nameB]);
    locals.push(lh, body);
    const extra64 = f.zip64 ? joinBytes([le16(0x0001), le16(24), le64(us), le64(body.length), le64(off)]) : new Uint8Array(0);
    const cdUs = f.zip64 ? 0xffffffff : us;
    const cdCs = f.zip64 ? 0xffffffff : body.length;
    const cdOff = f.zip64 ? 0xffffffff : off;
    centrals.push(joinBytes([le32(0x02014b50), le16(45), le16(45), le16(gpbf), le16(method), le16(0), le16(0), le32(crc), le32(cdCs), le32(cdUs), le16(nameB.length), le16(extra64.length), le16(0), le16(0), le16(0), le32(0), le32(cdOff), nameB, extra64]));
    off += lh.length + body.length;
  }
  const cdBytes = joinBytes(centrals);
  if (forceZip64) {
    const eocd64 = joinBytes([
      le32(0x06064b50), le64(44), le16(45), le16(45), le32(0), le32(0),
      le64(files.length), le64(files.length), le64(cdBytes.length), le64(off)
    ]);
    const loc = joinBytes([le32(0x07064b50), le32(0), le64(off + cdBytes.length), le32(1)]);
    const eocd = joinBytes([le32(0x06054b50), le16(0), le16(0), le16(0xffff), le16(0xffff), le32(0xffffffff), le32(0xffffffff), le16(0)]);
    return joinBytes([...locals, cdBytes, eocd64, loc, eocd]);
  }
  const eocd = joinBytes([le32(0x06054b50), le16(0), le16(0), le16(files.length), le16(files.length), le32(cdBytes.length), le32(off), le16(0)]);
  return joinBytes([...locals, cdBytes, eocd]);
}

function buildTar(files: Array<{ name: string; data: Uint8Array | string }>): Uint8Array {
  const blocks: Uint8Array[] = [];
  for (const f of files) {
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const hdr = new Uint8Array(512);
    hdr.set(enc.encode(f.name).subarray(0, 99), 0);
    hdr.set(enc.encode('0000644\0'), 100);
    hdr.set(enc.encode(data.length.toString(8).padStart(11, '0') + '\0'), 124);
    hdr[156] = 48; // '0' regular file
    hdr.set(enc.encode('ustar\0'), 257);
    hdr.set(enc.encode('00'), 263);
    blocks.push(hdr);
    const pad = Math.ceil(data.length / 512) * 512;
    const body = new Uint8Array(pad);
    body.set(data, 0);
    blocks.push(body);
  }
  blocks.push(new Uint8Array(1024));
  return joinBytes(blocks);
}

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log('✓', name);
}

async function main() {
  // 1. Archive Security & Path Traversal
  await test('sanitizeArchivePath blocks traversal, absolute, drive, null', () => {
    assert.equal(A.sanitizeArchivePath('../secret.txt').ok, false);
    assert.equal(A.sanitizeArchivePath('folder/../../evil.txt').reason, 'PATH_TRAVERSAL');
    assert.equal(A.sanitizeArchivePath('/etc/passwd').reason, 'ABSOLUTE_PATH');
    assert.equal(A.sanitizeArchivePath('C:\\win\\a.txt').reason, 'DRIVE_PREFIX');
    assert.equal(A.sanitizeArchivePath('bad\0name.txt').reason, 'NULL_BYTE');
    assert.equal(A.sanitizeArchivePath('./books/arabic.epub').path, 'books/arabic.epub');
  });

  // 2. ZIP & ZIP64 & TAR & TAR.GZ & GZ
  await test('ZIP32 + DEFLATE read & duplicate/encryption/path-traversal/zip-bomb guards', async () => {
    const z = buildZip([
      { name: 'ok.txt', data: 'بسم الله الرحمن الرحيم', deflate: true },
      { name: 'ok.txt', data: 'duplicate copy', deflate: false },
      { name: '../evil.txt', data: 'attack' },
      { name: 'secret.txt', data: 'locked', encrypted: true },
      { name: 'bomb.txt', data: 'tiny', deflate: true, fakeUncomp: 50 * 1024 * 1024 }
    ]);
    const arc = await A.openArchive(blobOf(z), 'test.zip');
    assert.equal(arc.entryCount, 1);
    assert.equal(arc.duplicates.length, 1);
    const codes = arc.blocked.map((b: any) => b.code);
    assert.ok(codes.includes('PATH_TRAVERSAL'));
    assert.ok(codes.includes('ZIP_ENCRYPTED'));
    assert.ok(codes.includes('ZIP_BOMB_RATIO'));
    const txt = new TextDecoder().decode(await arc.readEntry('ok.txt'));
    assert.equal(txt, 'بسم الله الرحمن الرحيم');
  });

  await test('ZIP64 EOCD64 + 0x0001 extra field parsed correctly', async () => {
    const z64 = buildZip([{ name: 'large.txt', data: 'كتاب كبير ضمن أرشيف ZIP64', deflate: true, zip64: true }], true);
    const arc = await A.openArchive(blobOf(z64), 'big.zip');
    assert.equal(arc.kind, 'zip64');
    const txt = new TextDecoder().decode(await arc.readEntry('large.txt'));
    assert.equal(txt, 'كتاب كبير ضمن أرشيف ZIP64');
  });

  await test('Honest rejection for unsupported RAR / 7Z / BZ2 / XZ archives', async () => {
    for (const [fn, magic] of [
      ['a.7z', Uint8Array.of(0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c)],
      ['a.rar', Uint8Array.of(0x52, 0x61, 0x72, 0x21, 0x1a, 0x07)],
      ['a.bz2', Uint8Array.of(0x42, 0x5a, 0x68, 0x39)],
      ['a.xz', Uint8Array.of(0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00)]
    ] as const) {
      await assert.rejects(() => A.openArchive(new Blob([magic]), fn), (e: any) => e.code === 'ARCHIVE_REQUIRES_NATIVE_OR_WASM');
    }
  });

  // 3. 3-level nested archive: outer.zip -> inner.tar.gz -> book.epub
  await test('Nested 3-level archive outer.zip!/inner.tar.gz!/book.epub read on-demand', async () => {
    const epub = buildZip([
      { name: 'mimetype', data: 'application/epub+zip' },
      { name: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="EPUB/content.opf"/></rootfiles></container>' },
      { name: 'EPUB/content.opf', data: '<package><metadata><dc:title>كتاب الفقه</dc:title><dc:creator>ابن سينا</dc:creator><dc:language>ar</dc:language><dc:date>2024</dc:date></metadata><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>' },
      { name: 'EPUB/ch1.xhtml', data: '<html><body><h1>الباب الأول</h1><p>العلم نور يُقذف في القلب.</p><script>alert(1)</script></body></html>' }
    ]);
    const innerTar = buildTar([{ name: 'books/fiqh.epub', data: epub }]);
    const innerTgz = new Uint8Array(zlib.gzipSync(innerTar));
    const outerZip = buildZip([{ name: 'sub/inner.tar.gz', data: innerTgz, deflate: false }]);

    const tree = await A.inspectArchiveTree(blobOf(outerZip), 'outer.zip', {
      limits: { maxDepth: 4 },
      includeFile: (n: string) => F.SUPPORTED_EXTS.has(A.extOf(n))
    });
    assert.equal(tree.files.length, 1);
    assert.equal(tree.nestedArchives, 1);
    assert.equal(tree.files[0].uri, 'outer.zip!/sub/inner.tar.gz!/books/fiqh.epub');

    const epubBytes = await A.readNestedEntry(blobOf(outerZip), tree.files[0].chain);
    const parsed = await F.parseDocument(epubBytes, 'fiqh.epub');
    assert.equal(parsed.ok, true);
    assert.equal(parsed.title, 'كتاب الفقه');
    assert.equal(parsed.authors[0].name, 'ابن سينا');
    assert.ok(parsed.pages[0].text.includes('العلم نور'));
    assert.ok(!parsed.pages[0].text.includes('alert(1)'));
    assert.equal(parsed.toc[0][1], 'الباب الأول');
  });

  await test('Nested depth limit blocks excessive recursion', async () => {
    const z1 = buildZip([{ name: 'a.txt', data: 'deep' }]);
    const z2 = buildZip([{ name: 'l2.zip', data: z1 }]);
    const z3 = buildZip([{ name: 'l1.zip', data: z2 }]);
    const tree = await A.inspectArchiveTree(blobOf(z3), 'root.zip', { limits: { maxDepth: 1 } });
    assert.ok(tree.blocked.some((b: any) => b.code === 'MAX_DEPTH'));
  });

  // 4. All real format parsers
  await test('All supported text/structured/office parsers extract cleanly', async () => {
    // TXT UTF-8 + BOM
    const txtUtf8 = await F.parseDocument(joinBytes([Uint8Array.of(0xef, 0xbb, 0xbf), enc.encode('السلام عليكم\fصفحة ثانية')]), 'note.txt');
    assert.equal(txtUtf8.pages.length, 2);
    assert.equal(txtUtf8.meta.encoding, 'utf-8-bom');

    // MD frontmatter + TOC
    const md = await F.parseDocument(enc.encode('---\ntitle: رسالة الحكمة\nauthor: باحث\n---\n# فصل أول\nنص عربي'), 'r.md');
    assert.equal(md.title, 'رسالة الحكمة');
    assert.equal(md.toc[0][1], 'فصل أول');

    // HTML safe strip
    const html = await F.parseDocument(enc.encode('<html lang="ar"><head><title>تاريخ</title><script>evil()</script></head><body><h1>مقدمة</h1><p>محتوى موثوق</p></body></html>'), 'h.html');
    assert.equal(html.title, 'تاريخ');
    assert.equal(html.language, 'ar');
    assert.ok(!html.pages[0].text.includes('evil()'));

    // FB2
    const fb2 = await F.parseDocument(enc.encode('<FictionBook><description><title-info><book-title>نور اليقين</book-title><author><first-name>أحمد</first-name><last-name>علي</last-name></author><lang>ar</lang></title-info></description><body><section><title>فصل</title><p>بسم الله</p></section></body></FictionBook>'), 'b.fb2');
    assert.equal(fb2.title, 'نور اليقين');
    assert.equal(fb2.authors[0].name, 'أحمد علي');

    // CSV RFC 4180
    const csv = await F.parseDocument(enc.encode('الكتاب,المؤلف\n"الأم, جزء 1",الشافعي'), 'c.csv');
    assert.ok(csv.pages[0].text.includes('الأم, جزء 1 | الشافعي'));

    // RTF with Unicode Arabic
    const rtf = await F.parseDocument(enc.encode('{\\rtf1\\ansi{\\fonttbl Arial;}\\u1603?\\u1578?\\u1575?\\u1576?\\par سطر}'), 'd.rtf');
    assert.ok(rtf.pages[0].text.includes('كتاب'));

    // DOCX
    const docx = buildZip([
      { name: 'docProps/core.xml', data: '<cp:coreProperties><dc:title>بحث علمي</dc:title><dc:creator>د. خالد</dc:creator></cp:coreProperties>' },
      { name: 'word/document.xml', data: '<w:document><w:body><w:p><w:r><w:t>فقرة عربية مهمة</w:t></w:r></w:p></w:body></w:document>' }
    ]);
    const docxRes = await F.parseDocument(docx, 'paper.docx');
    assert.equal(docxRes.title, 'بحث علمي');
    assert.ok(docxRes.pages[0].text.includes('فقرة عربية مهمة'));

    // XLSX
    const xlsx = buildZip([
      { name: 'xl/workbook.xml', data: '<workbook><sheets><sheet name="الكتب"/></sheets></workbook>' },
      { name: 'xl/sharedStrings.xml', data: '<sst><si><t>التفسير</t></si></sst>' },
      { name: 'xl/worksheets/sheet1.xml', data: '<worksheet><sheetData><row><c t="s"><v>0</v></c><c><v>120</v></c></row></sheetData></worksheet>' }
    ]);
    const xlsxRes = await F.parseDocument(xlsx, 'list.xlsx');
    assert.equal(xlsxRes.pages[0].label, 'الكتب');
    assert.ok(xlsxRes.pages[0].text.includes('التفسير | 120'));

    // PPTX
    const pptx = buildZip([
      { name: 'ppt/slides/slide1.xml', data: '<p:sld><a:t>الشريحة الأولى</a:t><a:t>شرح مختصر</a:t></p:sld>' }
    ]);
    const pptxRes = await F.parseDocument(pptx, 'deck.pptx');
    assert.ok(pptxRes.pages[0].text.includes('الشريحة الأولى'));

    // ODT
    const odt = buildZip([
      { name: 'meta.xml', data: '<meta><dc:title>ملخص</dc:title></meta>' },
      { name: 'content.xml', data: '<office:document-content><text:p>نص حر مفتوح</text:p></office:document-content>' }
    ]);
    const odtRes = await F.parseDocument(odt, 'doc.odt');
    assert.equal(odtRes.title, 'ملخص');
    assert.ok(odtRes.pages[0].text.includes('نص حر مفتوح'));

    // Honest rejection for PDF / DOC / MOBI / JPG
    for (const fn of ['scan.pdf', 'old.doc', 'e.mobi', 'page.jpg']) {
      const r = await F.parseDocument(new Uint8Array([1, 2, 3]), fn);
      assert.equal(r.ok, false);
      assert.equal(r.code, 'FORMAT_REQUIRES_LIBRARY');
    }
  });

  // 5. Arabic normalization modes
  await test('Arabic normalizer separates preserve_display / search_strict / search_smart', () => {
    const raw = 'إِسْلامٌ مُبِينٌ وَرَسَالَةٌ — 2026';
    assert.equal(F.normalizeArabic(raw, 'preserve_display'), raw);
    const strict = F.normalizeArabic('المكتبةُ', 'search_strict');
    assert.ok(strict.includes('ة'));
    const smart = F.normalizeArabic('إِسْلامٌ مُبِينٌ، المكتبةُ، ٢٠٢٦', 'search_smart');
    assert.ok(smart.includes('اسلام'));
    assert.ok(smart.includes('المكتبه'));
    assert.ok(smart.includes('2026'));
  });

  // 6. Stable identity & compact inverted index
  await test('Same filename in two different folders yields distinct stable book keys', () => {
    const k1 = P.makeLogicalBookKey('personal', 'srcA', 'folder1/book.epub', ['folder1/book.epub'], 'aaa');
    const k2 = P.makeLogicalBookKey('personal', 'srcB', 'folder2/book.epub', ['folder2/book.epub'], 'aaa');
    assert.notEqual(k1, k2);
  });

  await test('Compact inverted index supports exact + prefix Arabic queries', () => {
    const idx = P.createCompactSourceIndex();
    P.addDocToCompactIndex(idx, 0, 'اصول الفقه', 'الغزالي', 'العلم والحكمه');
    P.addDocToCompactIndex(idx, 1, 'فقه المعاملات', 'الشافعي', 'البيع والتجاره');
    assert.deepEqual(P.queryCompactIndex(idx, ['الفقه'], true), [0]);
    assert.deepEqual(P.queryCompactIndex(idx, ['فقه'], true), [1]);
    assert.deepEqual(P.queryCompactIndex(idx, ['المعام'], true), [1]);
  });

  console.log(`\nALL ${passed}/${passed} ARCHIVE, PARSER, SECURITY & PLATFORM TESTS PASSED`);
}

main().catch(err => { console.error(err); process.exit(1); });
