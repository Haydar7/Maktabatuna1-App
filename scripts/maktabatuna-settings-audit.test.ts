import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('01-early-theme exposes --alb-fn-color-default and matches @font-face family AB', () => {
  const src = read('public/maktabatuna/js/01-early-theme.js');
  const abCss = read('public/maktabatuna/css/03-ab-font-ui.css');
  assert.match(abCss, /@font-face\{font-family:AB;/);
  assert.match(src, /'ab':\s*"'AB', 'CairoLocal', sans-serif"/);
  assert.match(src, /'alb-fn-color-default':\s*c\.fnColor/);
  assert.doesNotMatch(abCss, /:root\{--ui:AB/);
  assert.doesNotMatch(abCss, /body,button,input,select\{font-family:AB/);
});

test('Card Studio previewApply isolates unsaved draft to preview card and never mutates documentElement', () => {
  const rt = read('public/maktabatuna/js/12-alb-v3-runtime.js');
  const idx = rt.indexOf('const previewApply = () =>');
  assert.ok(idx > 0, 'previewApply must exist in 12-alb-v3-runtime.js');
  const body = rt.slice(idx, idx + 1800);
  assert.match(body, /prevCard\.dataset\.albCardPreset/);
  assert.match(body, /prevCard\.style\.setProperty\('--alb-card-radius'/);
  assert.match(body, /draftBadge\.hidden\s*=\s*!isDraftDirty\(\)/);
  assert.doesNotMatch(body, /document\.documentElement\.dataset\.albCard/);
  assert.doesNotMatch(body, /r\.dataset\.albCard/);
  assert.doesNotMatch(body, /r\.style\.setProperty\('--alb-card-/);
});

test('Design Studio clears card custom overrides on theme/mode reset, clears export cover on reset, and invalidates draft on import', () => {
  const rt = read('public/maktabatuna/js/12-alb-v3-runtime.js');
  assert.match(rt, /await saveExportCoverImage\(''\)/);
  assert.match(rt, /design\.ornamentColor\s*=\s*resolveTokens\(design\)\.tokens\.gold/);
  assert.match(rt, /refreshAllSections\(\)/);
  const clearMatches = rt.match(/cardDraft = null;/g) || [];
  assert.ok(clearMatches.length >= 6, 'cardDraft must be cleared on theme/mode/preset/reset/import/reload');
});

test('Reader preferences honor --alb-fn-color-default, tag all color pickers with data-clr, and sync selects', () => {
  const reader = read('public/maktabatuna/js/09-reader-v2.js');
  assert.match(reader, /--alb-fn-color-default/);
  assert.match(reader, /setAttribute\('data-clr',k\)/);
  assert.match(reader, /QuotaExceededError|تعذر حفظ/);
  assert.match(reader, /U\.bgPreset='custom'/);
  assert.match(reader, /U\.bgPreset='auto'/);
  assert.match(reader, /if\(f&&S\?\.settings\?\.font\)/);
  assert.match(reader, /if\(w&&S\?\.settings\?\.width\)/);
  assert.match(reader, /G\('rLineH'\)/);
});

test('Enhanced select skips top-layer dialogs and wraps value/selectedIndex setters', () => {
  const us = read('public/maktabatuna/js/14-unified-search.js');
  assert.match(us, /sel\.closest\('dialog,/);
  assert.match(us, /Object\.defineProperty\(sel,'value'/);
  assert.match(us, /Object\.defineProperty\(sel,'selectedIndex'/);
  assert.match(us, /syncSelectLabel\(this\)/);
});

test('Library continue card refreshes on programmatic tab switch and sfReset re-syncs list', () => {
  const cont = read('public/maktabatuna/js/06-continue-scope.js');
  const ux = read('public/maktabatuna/js/11-consolidated-ux.js');
  const sf = read('public/maktabatuna/js/05-search-filters.js');
  assert.match(cont, /window\.refreshLibraryContinueCard\s*=\s*show/);
  assert.match(ux, /if\(target==='library'\)window\.refreshLibraryContinueCard\?\.\(\)/);
  assert.match(ux, /window\.__syncSelectLabels\?\.\(\)/);
  assert.match(sf, /if\(libChanged\)runCurrentScopeSearch\(\)/);
});

test('Backup/restore includes annotations, raises ab2 cap, and guards legacy data-theme', () => {
  const core = read('public/maktabatuna/js/03-core.js');
  assert.match(core, /annotations:localStorage\.getItem\('maktabatuna-annotations-v1'\)/);
  assert.match(core, /safeLocal\('ab2',d\.userData\.readerPrefs,4\*1024\*1024\)/);
  assert.match(core, /window\.MaktabatunaDraw\?\.reloadPage\?\.\(\)/);
  assert.match(core, /if\(!window\.ALB_DESIGN_REGISTRY\)\{/);
});

test('CSS propagates Card Studio tokens and UI fonts across app views without clobbering reading/fn fonts', () => {
  const v3 = read('public/maktabatuna/css/11-alb-v3-design.css');
  const elm = read('public/maktabatuna/css/07-elm-theme-patch.css');
  const re = read('public/maktabatuna/css/14-reader-engine.css');
  const hd = read('public/maktabatuna/css/16-home-dashboard.css');
  const draw = read('public/maktabatuna/css/18-draw-annotate.css');
  const ov = read('public/maktabatuna/css/13-unified-overrides.css');

  assert.doesNotMatch(elm, /h2\{font:700 17px elm,AB!important/);
  assert.match(v3, /var\(--alb-card-radius,var\(--alb-radius\)\)/);
  assert.match(v3, /\.alb-custom-preview-card\[data-alb-card-preset="glass"\]/);
  assert.match(v3, /\.alb-custom-preview-card\[data-alb-card-shape="arch"\]/);
  assert.match(v3, /\.alb-draft-hint/);
  assert.match(v3, /#bookList \.book \.bt\{font-size:clamp\(11\.5px,calc\(12\.5px \* var\(--alb-font-scale,1\)\),18px\)\}/);
  assert.match(re, /color:var\(--fn-color,var\(--acc\)\)!important/);
  const nonVarLines = (css: string) =>
    css.split('\n').filter((l) => /font(-family)?:/.test(l) && /\b(CairoLocal|AmiriLocal|AB|elm)\b/.test(l) && !l.includes('var(--alb-ui-'));
  assert.deepEqual(nonVarLines(ov), [], `Unexpected hardcoded UI font in 13-unified-overrides.css`);
  assert.deepEqual(nonVarLines(hd), [], `Unexpected hardcoded UI font in 16-home-dashboard.css`);
  assert.match(draw, /--alb-ui-body-font/);
  assert.match(draw, /--draw-txt-size/);
});
