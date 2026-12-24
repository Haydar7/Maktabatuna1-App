#!/usr/bin/env node
/**
 * Prepares the clean, offline-ready `android-web/` directory exclusively from
 * `public/maktabatuna.modular.html` and its required runtime assets.
 *
 * Guarantees:
 * - Excludes `backups/`, `n1-n3.zip`, legacy `maktabatuna.html`, and `maktabatuna.standalone.html`.
 * - Enforces exact byte-size & SHA-256 verification on ALL 11 TTS model/runtime files.
 * - Uses `maktabatuna.modular.html` directly as `index.html` (no unnecessary iframe in Android).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const OUT_DIR = path.join(ROOT, 'android-web');
const MODULAR_HTML = path.join(PUBLIC_DIR, 'maktabatuna.modular.html');
const ASSETS_SRC = path.join(PUBLIC_DIR, 'maktabatuna');

export const EXPECTED_TTS_FILES = Object.freeze({
  'catt/encoder.onnx': {
    size: 40049261,
    sha256: '988a91ec817bc50a7857a9851a5edd80d6a4c2f594b7ba6fea615b4ebe336590',
  },
  'catt/decoder.onnx': {
    size: 52699358,
    sha256: '9ab419f6e48b25f81e08e64479fc1caa6921a88dbba9932a901fc64ce8cf1240',
  },
  'catt/LICENSE': {
    size: 10774,
    sha256: '958c2bbc9350931476edb7d354dfca1e420333ff05bf3bfbc62bc047f6816b3d',
  },
  'manifest.json': {
    size: 4141,
    sha256: '1fe671f62b113f6e28d2f31bf63c56d70f47b209572f800a91c5cc089d67a06d',
  },
  'model/model.onnx': {
    size: 21374796,
    sha256: '5e4d26c9188345142080dd84f1382678e8ec066798bdf36607a42ad23ab2d1ca',
  },
  'model/model.json': {
    size: 871,
    sha256: 'e622c35c3a872633b6655da174fd20fc26572816f321678c3c379d9f8031a984',
  },
  'model/config.json': {
    size: 749,
    sha256: '22359e75b39a748363bc2ec6e06a3c59193239cb7683b76bcd80f0d56657f848',
  },
  'model/LICENSE': {
    size: 11358,
    sha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  },
  'runtime/ort.wasm.min.js': {
    size: 53796,
    sha256: 'b8a78c408c40da65fdc8ba0846f7b2948e92a4c6d6b23cc8e4165e428ad95443',
  },
  'runtime/ort-wasm-simd-threaded.mjs': {
    size: 24738,
    sha256: '30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3',
  },
  'runtime/ort-wasm-simd-threaded.wasm': {
    size: 14848852,
    sha256: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d',
  },
});

const FORBIDDEN_TOP_LEVEL = new Set([
  'backups',
  'n1.zip',
  'n2.zip',
  'n3.zip',
  'maktabatuna.html',
  'maktabatuna.standalone.html',
]);

export const REQUIRED_VENDOR_FILES = Object.freeze([
  'js/vendor/pdf-lib/pdf-lib.min.js',
  'js/vendor/fflate/fflate.min.js',
  'js/vendor/pdfjs/pdf.min.mjs',
  'js/vendor/pdfjs/pdf.worker.min.mjs',
]);

export function verifyVendorDir(maktRoot) {
  const errors = [];
  for (const rel of REQUIRED_VENDOR_FILES) {
    const full = path.join(maktRoot, rel);
    if (!fs.existsSync(full)) {
      errors.push(`MISSING_VENDOR: maktabatuna/${rel}`);
      continue;
    }
    if (fs.statSync(full).size <= 0) {
      errors.push(`EMPTY_VENDOR: maktabatuna/${rel}`);
    }
  }
  return errors;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return { size: data.byteLength, sha256: hash.digest('hex') };
}

function copyDirClean(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirClean(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function verifyTtsDir(ttsRoot) {
  const errors = [];
  for (const [rel, expected] of Object.entries(EXPECTED_TTS_FILES)) {
    const full = path.join(ttsRoot, rel);
    if (!fs.existsSync(full)) {
      errors.push(`MISSING: ${rel}`);
      continue;
    }
    const actual = sha256File(full);
    if (actual.size !== expected.size || actual.sha256 !== expected.sha256) {
      errors.push(
        `CORRUPT: ${rel} (size=${actual.size}/${expected.size}, sha256=${actual.sha256})`
      );
    }
  }
  return errors;
}

export function verifyManifestConsistency(ttsRoot) {
  const manifestPath = path.join(ttsRoot, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return ['MISSING: manifest.json'];
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const errors = [];
  for (const entry of manifest.files || []) {
    const expected = EXPECTED_TTS_FILES[entry.path];
    if (!expected) {
      errors.push(`UNTRACKED_IN_EXPECTATIONS: ${entry.path}`);
      continue;
    }
    if (expected.size !== entry.bytes || expected.sha256 !== entry.sha256) {
      errors.push(`MANIFEST_DRIFT: ${entry.path}`);
    }
  }
  return errors;
}

function syncWebAssetsToAndroid() {
  const ANDROID_PUBLIC = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public');
  const ANDROID_MAKT = path.join(ANDROID_PUBLIC, 'maktabatuna');
  if (!fs.existsSync(MODULAR_HTML) || !fs.existsSync(ASSETS_SRC)) {
    throw new Error('Missing modular HTML or public/maktabatuna source directory');
  }
  fs.mkdirSync(ANDROID_PUBLIC, { recursive: true });
  fs.mkdirSync(ANDROID_MAKT, { recursive: true });

  fs.copyFileSync(MODULAR_HTML, path.join(ANDROID_PUBLIC, 'index.html'));
  fs.copyFileSync(MODULAR_HTML, path.join(ANDROID_PUBLIC, 'maktabatuna.modular.html'));

  let copied = 2;
  let pruned = 0;
  for (const sub of ['css', 'js', 'assets']) {
    const srcSub = path.join(ASSETS_SRC, sub);
    if (!fs.existsSync(srcSub)) continue;
    const dstSub = path.join(ANDROID_MAKT, sub);
    const seen = new Set();
    const walkCopy = (s, d, relPrefix) => {
      fs.mkdirSync(d, { recursive: true });
      for (const entry of fs.readdirSync(s, { withFileTypes: true })) {
        const sp = path.join(s, entry.name);
        const dp = path.join(d, entry.name);
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walkCopy(sp, dp, rel);
        else if (entry.isFile()) {
          fs.copyFileSync(sp, dp);
          seen.add(rel);
          copied++;
        }
      }
    };
    const walkPrune = (d, relPrefix) => {
      if (!fs.existsSync(d)) return;
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const dp = path.join(d, entry.name);
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walkPrune(dp, rel);
          try {
            if (fs.readdirSync(dp).length === 0) fs.rmdirSync(dp);
          } catch {}
        } else if (entry.isFile() && !seen.has(rel)) {
          fs.unlinkSync(dp);
          pruned++;
        }
      }
    };
    walkCopy(srcSub, dstSub, '');
    walkPrune(dstSub, '');
  }
  console.log(`[prepare-android-web] SYNCED ${copied} web assets (pruned ${pruned} stale) to Android assets (tts/ untouched).`);
}

function main() {
  const verifyOnly = process.argv.includes('--verify-only');
  const verifyAndroid = process.argv.includes('--verify-android');
  const syncWebAssets = process.argv.includes('--sync-web-assets');
  const ANDROID_TTS = path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'public', 'maktabatuna', 'tts');

  if (syncWebAssets) {
    syncWebAssetsToAndroid();
    return;
  }

  if (verifyAndroid) {
    console.log('[prepare-android-web] Verifying 11 TTS model/runtime assets & offline vendor libs in Android assets...');
    const drift = verifyManifestConsistency(path.join(ASSETS_SRC, 'tts'));
    const androidErrors = verifyTtsDir(ANDROID_TTS);
    const vendorErrors = verifyVendorDir(path.dirname(ANDROID_TTS));
    const allErrors = [...drift, ...androidErrors, ...vendorErrors];
    if (allErrors.length) {
      console.error('[prepare-android-web] ABORT — Android assets integrity check failed:');
      for (const err of allErrors) console.error('  -', err);
      process.exit(1);
    }
    console.log('[prepare-android-web] OK: Android assets match 11/11 TTS SHA-256, manifest.json & offline vendor libs.');
    return;
  }

  if (!fs.existsSync(MODULAR_HTML)) {
    throw new Error(`Modular entry missing: ${MODULAR_HTML}`);
  }
  if (!fs.existsSync(ASSETS_SRC)) {
    throw new Error(`Modular assets missing: ${ASSETS_SRC}`);
  }

  console.log('[prepare-android-web] Verifying 11 TTS model/runtime assets...');
  const driftErrors = verifyManifestConsistency(path.join(ASSETS_SRC, 'tts'));
  const srcErrors = verifyTtsDir(path.join(ASSETS_SRC, 'tts'));
  if (driftErrors.length || srcErrors.length) {
    console.error('[prepare-android-web] ABORT — TTS integrity check failed:');
    for (const err of [...driftErrors, ...srcErrors]) console.error('  -', err);
    console.error('[prepare-android-web] Hint: run `npm run tts:restore` to restore official CATT ONNX files.');
    process.exit(1);
  }

  if (verifyOnly) {
    console.log('[prepare-android-web] OK: Source public/maktabatuna/tts passes 11/11 SHA-256 & manifest checks.');
    return;
  }

  // Safely recreate ONLY our generated android-web staging folder (never touches public/ or dist/)
  if (fs.existsSync(OUT_DIR)) {
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // Use maktabatuna.modular.html directly as index.html (eliminates iframe nesting inside WebView)
  fs.copyFileSync(MODULAR_HTML, path.join(OUT_DIR, 'index.html'));
  fs.copyFileSync(MODULAR_HTML, path.join(OUT_DIR, 'maktabatuna.modular.html'));

  copyDirClean(ASSETS_SRC, path.join(OUT_DIR, 'maktabatuna'));

  // Verify every relative CSS/JS reference inside modular HTML exists in output
  const html = fs.readFileSync(path.join(OUT_DIR, 'index.html'), 'utf8');
  const refs = new Set();
  for (const m of html.matchAll(/maktabatuna\/(?:css|js|assets|tts)\/[^"'?)\s]+/g)) {
    refs.add(m[0]);
  }
  const missingRefs = [...refs].filter((r) => !fs.existsSync(path.join(OUT_DIR, r)));
  if (missingRefs.length) {
    console.error('[prepare-android-web] ABORT — Missing HTML references:', missingRefs);
    process.exit(1);
  }

  // Verify zero forbidden files leaked into staging dir
  const leaked = fs.readdirSync(OUT_DIR).filter((name) => FORBIDDEN_TOP_LEVEL.has(name));
  if (leaked.length) {
    console.error('[prepare-android-web] ABORT — Forbidden files in android-web:', leaked);
    process.exit(1);
  }

  // Re-verify copied TTS files & lazy-loaded offline vendor bundles in android-web/
  const outErrors = [
    ...verifyTtsDir(path.join(OUT_DIR, 'maktabatuna', 'tts')),
    ...verifyVendorDir(path.join(OUT_DIR, 'maktabatuna')),
  ];
  if (outErrors.length) {
    console.error('[prepare-android-web] ABORT — Copied TTS/vendor check failed:', outErrors);
    process.exit(1);
  }

  let totalBytes = 0;
  let totalFiles = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        totalFiles++;
        totalBytes += fs.statSync(p).size;
      }
    }
  };
  walk(OUT_DIR);
  console.log(
    `[prepare-android-web] OK: ${totalFiles} files, ${(totalBytes / 1048576).toFixed(2)} MiB, ${refs.size} HTML refs, 11/11 TTS SHA-256 verified.`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
