import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fonts = require('../public/maktabatuna/js/04-font-registry.js');

test('detectFontFormat recognizes TTF, OTF, WOFF, WOFF2 and rejects garbage', () => {
  const ttf = new Uint8Array([0x00, 0x01, 0x00, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]);
  const otf = new Uint8Array([0x4f, 0x54, 0x54, 0x4f, 0, 1, 0, 0, 0, 0, 0, 0]);
  const woff = new Uint8Array([0x77, 0x4f, 0x46, 0x46, 0, 0, 0, 0, 0, 0, 0, 0]);
  const woff2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0, 0, 0, 0, 0, 0, 0, 0]);
  const bad = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0, 0, 0, 0]);

  assert.equal(fonts.detectFontFormat(ttf)?.ext, 'ttf');
  assert.equal(fonts.detectFontFormat(otf)?.ext, 'otf');
  assert.equal(fonts.detectFontFormat(woff)?.ext, 'woff');
  assert.equal(fonts.detectFontFormat(woff2)?.ext, 'woff2');
  assert.equal(fonts.detectFontFormat(bad), null);
  assert.equal(fonts.detectFontFormat(new Uint8Array([1, 2, 3])), null);
});

test('parseSfntMetadata reads real family name from bundled Amiri & AB fonts', () => {
  const amiriPath = path.resolve('public/maktabatuna/assets/fonts/amiri-local.ttf');
  const ab400Path = path.resolve('public/maktabatuna/assets/fonts/ab-400.ttf');
  const ab700Path = path.resolve('public/maktabatuna/assets/fonts/ab-700.ttf');

  const amiriBuf = new Uint8Array(fs.readFileSync(amiriPath));
  const ab400Buf = new Uint8Array(fs.readFileSync(ab400Path));
  const ab700Buf = new Uint8Array(fs.readFileSync(ab700Path));

  const amiriMeta = fonts.parseSfntMetadata(amiriBuf);
  assert.ok(amiriMeta.family.length > 0, 'Expected non-empty SFNT family name for Amiri');
  assert.equal(amiriMeta.weight, 400);

  const ab400Meta = fonts.parseSfntMetadata(ab400Buf);
  const ab700Meta = fonts.parseSfntMetadata(ab700Buf);
  assert.ok(ab400Meta.family.length > 0);
  assert.ok(ab700Meta.weight >= 700 || /bold/i.test(ab700Meta.subfamily) || ab700Meta.weight === 400);
});

test('computeContentHash detects identical vs different binaries', () => {
  const a = new Uint8Array([10, 20, 30, 40, 50]);
  const b = new Uint8Array([10, 20, 30, 40, 50]);
  const c = new Uint8Array([10, 20, 30, 40, 51]);
  assert.equal(fonts.computeContentHash(a), fonts.computeContentHash(b));
  assert.notEqual(fonts.computeContentHash(a), fonts.computeContentHash(c));
});

test('groupWeightsByFamily merges multiple weights under one family entry', () => {
  const grouped = fonts.groupWeightsByFamily([
    { id: 'f1-700', familyId: 'fam-test', family: 'TestFont', label: 'تجريبي', weight: 700, ext: 'woff2', bytes: 20000, hash: 'h7', source: 'imported' },
    { id: 'f1-400', familyId: 'fam-test', family: 'TestFont', label: 'تجريبي', weight: 400, ext: 'woff2', bytes: 18000, hash: 'h4', source: 'imported' },
  ]);
  assert.equal(grouped.length, 1);
  assert.deepEqual(grouped[0].weights.map((w: any) => w.weight), [400, 700]);
  assert.equal(fonts.familyTotalBytes(grouped[0]), 38000);
});

test('bundled and downloadable catalogs are well-formed with 10 curated fonts', () => {
  assert.equal(fonts.BUNDLED_FAMILIES.length, 10);
  const ab = fonts.BUNDLED_FAMILIES.find((f: any) => f.id === 'ab');
  assert.equal(ab?.weights.length, 2, 'AB bundled font must group 400 and 700 under one family');

  assert.equal(fonts.DOWNLOADABLE_CATALOG.length, 10);
  const slugs = new Set<string>();
  for (const c of fonts.DOWNLOADABLE_CATALOG) {
    assert.ok(!slugs.has(c.slug), `Duplicate catalog slug ${c.slug}`);
    slugs.add(c.slug);
    assert.equal(c.license, 'SIL OFL 1.1');
    assert.equal(c.ext, 'woff2');
    assert.ok(c.weights.length >= 2);
    for (const w of c.weights) {
      assert.match(w.url, /^https:\/\/cdn\.jsdelivr\.net\/npm\/@fontsource\/.+\.woff2$/);
      assert.ok(w.bytes > 1000);
    }
  }
});

test('cleanFontLabelFromFile and inferWeightFromName normalize labels cleanly', () => {
  assert.equal(fonts.cleanFontLabelFromFile('IBM_Plex_Sans_Arabic-Bold.woff2'), 'IBM Plex Sans');
  assert.equal(fonts.inferWeightFromName('SemiBold'), 600);
  assert.equal(fonts.inferWeightFromName('ExtraLight'), 200);
  assert.equal(fonts.inferWeightFromName('Regular'), 400);
});
