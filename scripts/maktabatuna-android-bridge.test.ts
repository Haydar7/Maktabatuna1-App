import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { verifyTtsDir, EXPECTED_TTS_FILES } from './prepare-android-web.mjs';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const bridge = require(path.join(ROOT, 'public/maktabatuna/js/android-bridge.js'));

test('isSafeContentUri accepts valid SAF content:// URIs and rejects unsafe schemes/traversal', () => {
  assert.equal(bridge.isSafeContentUri('content://com.android.externalstorage.documents/tree/primary%3ABooks'), true);
  assert.equal(bridge.isSafeContentUri('content://com.android.providers.downloads.documents/document/42'), true);

  assert.equal(bridge.isSafeContentUri(''), false);
  assert.equal(bridge.isSafeContentUri('file:///sdcard/books/a.zip'), false);
  assert.equal(bridge.isSafeContentUri('javascript:alert(1)'), false);
  assert.equal(bridge.isSafeContentUri('data:text/html,hi'), false);
  assert.equal(bridge.isSafeContentUri('https://example.com/book.zip'), false);
  assert.equal(bridge.isSafeContentUri('content://authority/../../etc/passwd'), false);
  assert.equal(bridge.isSafeContentUri('content://authority/%2e%2e/secret'), false);
  assert.equal(bridge.isSafeContentUri('content://authority/a\0b'), false);
  assert.equal(bridge.isSafeContentUri('content://authority/a\nb'), false);
});

test('isSafeExternalUrl allows only http/https', () => {
  assert.equal(bridge.isSafeExternalUrl('https://example.org/docs'), true);
  assert.equal(bridge.isSafeExternalUrl('http://example.org/'), true);
  assert.equal(bridge.isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(bridge.isSafeExternalUrl('intent://foo#Intent;end'), false);
  assert.equal(bridge.isSafeExternalUrl('file:///etc/passwd'), false);
  assert.equal(bridge.isSafeExternalUrl('content://com.foo/bar'), false);
  assert.equal(bridge.isSafeExternalUrl('not-a-url'), false);
});

test('sanitizeFilename strips dangerous characters and traversal dots', () => {
  assert.equal(bridge.sanitizeFilename('كتاب: شرح/الفقه*1.pdf'), 'كتاب_ شرح_الفقه_1.pdf');
  assert.equal(bridge.sanitizeFilename('../../secret.json'), '_._secret.json');
  assert.equal(bridge.sanitizeFilename('...'), 'maktabatuna-export');
  assert.equal(bridge.sanitizeFilename(''), 'maktabatuna-export');
  assert.equal(bridge.sanitizeFilename('a\0b\nc'), 'abc');
  assert.ok(bridge.sanitizeFilename('x'.repeat(250)).length <= 120);
});

test('parseWebViewMajor & isWebViewSupported enforce minimum Chromium 91 baseline', () => {
  assert.equal(
    bridge.parseWebViewMajor('Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/122.0.0.0 Mobile Safari/537.36'),
    122
  );
  assert.equal(bridge.isWebViewSupported(122), true);
  assert.equal(bridge.isWebViewSupported(91), true);
  assert.equal(bridge.isWebViewSupported(90), false);
  assert.equal(bridge.isWebViewSupported(74), false);
  assert.equal(bridge.isWebViewSupported(0), true); // unknown env does not false-block
});

test('clampSlice handles bounds, negative indices, and inverted ranges cleanly', () => {
  assert.deepEqual(bridge.clampSlice(0, 10, 100), { start: 0, end: 10, length: 10 });
  assert.deepEqual(bridge.clampSlice(-10, undefined, 100), { start: 90, end: 100, length: 10 });
  assert.deepEqual(bridge.clampSlice(50, 20, 100), { start: 50, end: 50, length: 0 });
  assert.deepEqual(bridge.clampSlice(0, 500, 100), { start: 0, end: 100, length: 100 });
});

test('base64 roundtrip preserves arbitrary binary bytes', () => {
  const sample = new Uint8Array([0, 1, 2, 127, 128, 250, 254, 255, 42, 99]);
  const b64 = bridge.bytesToBase64(sample);
  const back = bridge.base64ToBytes(b64);
  assert.deepEqual(back, sample);
});

test('SafLazyFile performs lazy bounded range reads without loading full file', async () => {
  const totalSize = 10000;
  const full = new Uint8Array(totalSize);
  for (let i = 0; i < totalSize; i++) full[i] = i & 255;

  const calls: Array<{ offset: number; length: number }> = [];
  const reader = async (_uri: string, offset: number, length: number) => {
    calls.push({ offset, length });
    return full.slice(offset, offset + length);
  };

  const lazy = bridge.saf.createLazyFile(
    {
      uri: 'content://com.android.externalstorage.documents/document/big.zip',
      name: 'big.zip',
      relPath: 'archive/big.zip',
      size: totalSize,
      lastModified: 1700000000,
    },
    reader
  );

  // Simulate ZIP EOCD tail read (last 22 bytes only!)
  const tailBuf = new Uint8Array(await lazy.slice(totalSize - 22, totalSize).arrayBuffer());
  assert.deepEqual(tailBuf, full.slice(totalSize - 22, totalSize));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { offset: totalSize - 22, length: 22 });

  // Sub-slice of a slice stays offset-accurate
  const mid = lazy.slice(100, 200).slice(10, 30);
  const midBuf = new Uint8Array(await mid.arrayBuffer());
  assert.deepEqual(midBuf, full.slice(110, 130));
  assert.deepEqual(calls[1], { offset: 110, length: 20 });

  // Total bytes read across both ops << totalSize (proves zero full-file load)
  const totalRead = calls.reduce((acc, c) => acc + c.length, 0);
  assert.equal(totalRead, 42);
});

test('readRangeChunked splits requests exceeding MAX_READ_RANGE_BYTES cleanly', async () => {
  const total = bridge.MAX_READ_RANGE_BYTES + 123;
  const src = new Uint8Array(total);
  src[0] = 77;
  src[bridge.MAX_READ_RANGE_BYTES - 1] = 88;
  src[bridge.MAX_READ_RANGE_BYTES] = 99;
  src[total - 1] = 111;

  const chunksSeen: number[] = [];
  const res = await bridge.readRangeChunked(
    'content://com.example/doc/large',
    0,
    total,
    async (_uri: string, offset: number, length: number) => {
      chunksSeen.push(length);
      return src.slice(offset, offset + length);
    }
  );
  assert.equal(chunksSeen.length, 2);
  assert.equal(chunksSeen[0], bridge.MAX_READ_RANGE_BYTES);
  assert.equal(chunksSeen[1], 123);
  assert.equal(res[0], 77);
  assert.equal(res[bridge.MAX_READ_RANGE_BYTES - 1], 88);
  assert.equal(res[bridge.MAX_READ_RANGE_BYTES], 99);
  assert.equal(res[total - 1], 111);
});

test('computeBackAction enforces deterministic unified Android Back priority across all 14 states', () => {
  assert.equal(bridge.computeBackAction({ exitDialogOpen: true, dialogOpen: true, readingBook: true }), 'close_exit_dialog');
  assert.equal(bridge.computeBackAction({ dialogOpen: true, bookMenuOpen: true, readingBook: true }), 'close_dialog');
  assert.equal(bridge.computeBackAction({ bookMenuOpen: true, selectMenuOpen: true, readingBook: true }), 'close_book_menu');
  assert.equal(bridge.computeBackAction({ selectMenuOpen: true, bookTocModalOpen: true, readingBook: true }), 'close_select_menu');
  assert.equal(bridge.computeBackAction({ bookTocModalOpen: true, advSheetOpen: true, readingBook: true }), 'close_book_toc_modal');
  assert.equal(bridge.computeBackAction({ advSheetOpen: true, drawToolbarOpen: true, readingBook: true }), 'close_adv_sheet');
  assert.equal(bridge.computeBackAction({ drawToolbarOpen: true, footnoteSheetOpen: true, readingBook: true }), 'close_draw');
  assert.equal(bridge.computeBackAction({ footnoteSheetOpen: true, ttsPanelOpen: true, readingBook: true }), 'close_footnote');
  assert.equal(bridge.computeBackAction({ ttsPanelOpen: true, toolsOpen: true, readingBook: true }), 'close_reader_sheet');
  assert.equal(bridge.computeBackAction({ readerSettingsOpen: true, toolsOpen: true, readingBook: true }), 'close_reader_sheet');
  assert.equal(bridge.computeBackAction({ toolsOpen: true, selectionBarOpen: true, readingBook: true }), 'close_tools');
  assert.equal(bridge.computeBackAction({ selectionBarOpen: true, tocDrawerOpen: true, readingBook: true }), 'close_selection');
  assert.equal(bridge.computeBackAction({ tocDrawerOpen: true, readingBook: true }), 'close_toc');
  assert.equal(bridge.computeBackAction({ readingBook: true, activeTab: 'reader' }), 'exit_reader');
  assert.equal(bridge.computeBackAction({ readingBook: false, activeTab: 'library' }), 'go_home');
  assert.equal(bridge.computeBackAction({ readingBook: false, activeTab: 'home' }), 'show_exit_confirm');
  assert.equal(bridge.computeBackAction(null), 'show_exit_confirm');
});

test('all 11 TTS model/runtime files in public/ match verified SHA-256', () => {
  assert.equal(Object.keys(EXPECTED_TTS_FILES).length, 11);
  assert.deepEqual(verifyTtsDir(path.join(ROOT, 'public/maktabatuna/tts')), []);
});

test(
  'all 11 generated TTS model/runtime files in android assets match verified SHA-256',
  {
    skip:
      process.env.MAKTABATUNA_VERIFY_ANDROID_ASSETS === '1'
        ? false
        : 'Generated by `npx cap sync android`; verified strictly after sync in Gate 3 & Gate 4',
  },
  () => {
    assert.equal(Object.keys(EXPECTED_TTS_FILES).length, 11);
    assert.deepEqual(verifyTtsDir(path.join(ROOT, 'android/app/src/main/assets/public/maktabatuna/tts')), []);
  }
);

test('SafLazyFile.toWorkerProxy produces a structuredClone-safe descriptor without methods', () => {
  const lazy = bridge.saf.createLazyFile(
    {
      uri: 'content://com.android.externalstorage.documents/document/part1.zip',
      name: 'part1.zip',
      relPath: 'books/part1.zip',
      size: 123456,
      lastModified: 1700000123,
      mimeType: 'application/zip',
    },
    async () => new Uint8Array(0)
  );
  // Confirm raw class instance with closure cannot be cloned, whereas toWorkerProxy() succeeds
  assert.throws(() => structuredClone(lazy));
  const proxy = lazy.toWorkerProxy();
  const cloned = structuredClone(proxy);
  assert.deepEqual(cloned, {
    __safProxy: true,
    uri: 'content://com.android.externalstorage.documents/document/part1.zip',
    name: 'part1.zip',
    relPath: 'books/part1.zip',
    size: 123456,
    lastModified: 1700000123,
    mimeType: 'application/zip',
  });
});

test('withTimeout resolves fast promises and rejects stalled promises', async () => {
  const ok = await bridge.withTimeout(Promise.resolve('done'), 200, 'TIMEOUT');
  assert.equal(ok, 'done');
  await assert.rejects(
    () => bridge.withTimeout(new Promise(() => {}), 30, 'IPC_TIMEOUT'),
    /IPC_TIMEOUT/
  );
});

test('Android native contracts prevent background TTS crashes, short SAF reads, and screen-lock cache wipes', () => {
  const fs = require('node:fs');
  const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

  const core = read('public/maktabatuna/js/03-core.js');
  assert.match(core, /type:'saf_read'/);
  assert.match(core, /type:'saf_read_res'/);
  assert.match(core, /toWorkerProxy\(\)/);
  assert.match(core, /ab\.saf\.pickFiles\(/);

  const player = read('public/maktabatuna/js/tts/tts-player.js');
  assert.match(player, /state\.status === 'error'/);
  assert.match(player, /synthesizing/);
  assert.match(player, /function pause\(\)[\s\S]{0,300}updateMediaSession\(\)/);
  assert.match(player, /function stop\(\)[\s\S]{0,300}updateMediaSession\(\)/);

  const ttsSvc = read('android/app/src/main/java/com/maktabatuna/app/plugins/MaktabatunaTtsService.kt');
  assert.match(ttsSvc, /MediaSession\(/);
  assert.match(ttsSvc, /Notification\.MediaStyle\(\)/);
  assert.match(ttsSvc, /ic_stat_maktabatuna/);
  assert.match(ttsSvc, /override fun onTaskRemoved/);

  const ttsPlugin = read('android/app/src/main/java/com/maktabatuna/app/plugins/MaktabatunaTtsPlugin.kt');
  assert.match(ttsPlugin, /if \(playing\)[\s\S]{0,120}startForegroundService/);
  assert.match(ttsPlugin, /isServiceRunning/);

  const safPlugin = read('android/app/src/main/java/com/maktabatuna/app/plugins/MaktabatunaSafPlugin.kt');
  assert.match(safPlugin, /DocumentsContract\.isTreeUri\(uri\)/);
  assert.match(safPlugin, /while \(totalRead < requestedLen\)/);

  const mainAct = read('android/app/src/main/java/com/maktabatuna/app/MainActivity.kt');
  assert.equal(mainAct.includes('level == ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN'), false);
  assert.match(mainAct, /TRIM_MEMORY_RUNNING_LOW/);
  assert.match(mainAct, /!isFinishing && !isDestroyed/);
});

test('no Kotlin plugin uses Capacitor 7 strict call.getLong/call.getInt (prevents silent offset=0 bug on files < 2 GiB)', () => {
  const fs = require('node:fs');
  const pluginsDir = path.join(ROOT, 'android/app/src/main/java/com/maktabatuna/app/plugins');
  const files = fs.readdirSync(pluginsDir).filter((f: string) => f.endsWith('.kt'));
  assert.ok(files.length >= 5);
  for (const file of files) {
    const raw = fs.readFileSync(path.join(pluginsDir, file), 'utf8');
    const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.equal(/call\.getLong\s*\(/.test(codeOnly), false, `${file} must not use Capacitor call.getLong()`);
    assert.equal(/call\.getInt\s*\(/.test(codeOnly), false, `${file} must not use Capacitor call.getInt()`);
  }
  const saf = fs.readFileSync(path.join(pluginsDir, 'MaktabatunaSafPlugin.kt'), 'utf8');
  assert.match(saf, /private fun readLongArg\(/);
  assert.match(saf, /private fun readIntArg\(/);
  assert.match(saf, /readLongArg\(call,\s*"offset"/);
  assert.match(saf, /readIntArg\(call,\s*"length"/);
});

test('readRangeChunked normalizes float and negative offsets to safe non-negative integers', async () => {
  const seen: Array<{ offset: number; length: number }> = [];
  await bridge.readRangeChunked(
    'content://com.example/doc/test.zip',
    1234.9,
    10.7,
    async (_uri: string, offset: number, length: number) => {
      seen.push({ offset, length });
      return new Uint8Array(length);
    }
  );
  assert.deepEqual(seen, [{ offset: 1234, length: 10 }]);

  const negSeen: Array<{ offset: number; length: number }> = [];
  await bridge.readRangeChunked(
    'content://com.example/doc/test.zip',
    -50,
    8,
    async (_uri: string, offset: number, length: number) => {
      negSeen.push({ offset, length });
      return new Uint8Array(length);
    }
  );
  assert.deepEqual(negSeen, [{ offset: 0, length: 8 }]);
});

test('ZIP > 65557 bytes reads exact non-zero EOCD offset and detects broken offset=0 behavior', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');

  // Build a real stored ZIP > 100 KB (well past the 65557-byte EOCD tail window)
  const payload = new Uint8Array(96 * 1024);
  for (let i = 0; i < payload.length; i++) payload[i] = (i * 31) & 255;
  const entryName = Buffer.from('index/books.jsonl', 'utf8');

  const lfh = Buffer.alloc(30 + entryName.length);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt16LE(0, 8);
  lfh.writeUInt32LE(payload.length, 18);
  lfh.writeUInt32LE(payload.length, 22);
  lfh.writeUInt16LE(entryName.length, 26);
  entryName.copy(lfh, 30);

  const cd = Buffer.alloc(46 + entryName.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0, 10);
  cd.writeUInt32LE(payload.length, 20);
  cd.writeUInt32LE(payload.length, 24);
  cd.writeUInt16LE(entryName.length, 28);
  cd.writeUInt32LE(0, 42);
  entryName.copy(cd, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(lfh.length + payload.length, 16);

  const zipBytes = Buffer.concat([lfh, Buffer.from(payload), cd, eocd]);
  assert.ok(zipBytes.length > 65557);

  // Extract makeCommon from 03-core.js safely
  const coreSrc = fs.readFileSync(path.join(ROOT, 'public/maktabatuna/js/03-core.js'), 'utf8');
  const startIdx = coreSrc.indexOf('function makeCommon(){');
  const endIdx = coreSrc.indexOf('/* ===', startIdx);
  assert.ok(startIdx >= 0 && endIdx > startIdx);
  const sandbox: Record<string, unknown> = { TextDecoder, DataView, Uint8Array, ArrayBuffer, Map, RegExp, Response, DecompressionStream };
  vm.createContext(sandbox);
  vm.runInContext(coreSrc.slice(startIdx, endIdx) + '\nthis.C = makeCommon();', sandbox);
  const C = sandbox.C as { readZip: (b: unknown) => Promise<Map<string, { off: number; cs: number }>> };

  // (a) Simulate broken Capacitor 7 getLong: coerces every offset <= Int.MAX_VALUE to 0
  const brokenLazy = bridge.saf.createLazyFile(
    { uri: 'content://com.android.externalstorage.documents/document/ablibrary_part_073.zip', name: 'ablibrary_part_073.zip', size: zipBytes.length },
    async (_uri: string, _offset: number, length: number) => new Uint8Array(zipBytes.subarray(0, length))
  );
  await assert.rejects(
    () => C.readZip(brokenLazy),
    /ليس ملف ZIP صالحًا \(لم يُعثر على فهرس EOCD\) \[size=\d+, off=\d+, read=65557, head=504b0304/
  );

  // (b) Simulate fixed readLongArg: honors exact non-zero offset
  const seenOffsets: number[] = [];
  const fixedLazy = bridge.saf.createLazyFile(
    { uri: 'content://com.android.externalstorage.documents/document/ablibrary_part_073.zip', name: 'ablibrary_part_073.zip', size: zipBytes.length },
    async (_uri: string, offset: number, length: number) => {
      seenOffsets.push(offset);
      return new Uint8Array(zipBytes.subarray(offset, offset + length));
    }
  );
  const map = await C.readZip(fixedLazy);
  assert.equal(seenOffsets[0], zipBytes.length - 65557);
  assert.ok(seenOffsets[0] > 0);
  assert.ok(map.has('index/books.jsonl'));
  assert.equal(map.get('index/books.jsonl')?.cs, payload.length);

  // (c) Verify 15-archive-engine.js readZipIndex handles short tail read without RangeError
  require(path.join(ROOT, 'public/maktabatuna/js/15-archive-engine.js'));
  const archive = (globalThis as unknown as { MaktabatunaArchive: { readZipIndex: (b: unknown) => Promise<{ entries: Map<string, unknown> }> } }).MaktabatunaArchive;
  const okIdx = await archive.readZipIndex(fixedLazy);
  assert.ok(okIdx.entries.has('index/books.jsonl'));

  const shortLazy = bridge.saf.createLazyFile(
    { uri: 'content://com.android.externalstorage.documents/document/short.zip', name: 'short.zip', size: zipBytes.length },
    async () => new Uint8Array(64) // shorter than requested 65557 bytes
  );
  await assert.rejects(
    () => archive.readZipIndex(shortLazy),
    (err: Error & { code?: string }) => err.code === 'CORRUPT_ARCHIVE' && /read=64/.test(err.message)
  );
});


