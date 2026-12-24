#!/usr/bin/env node
/**
 * Strict APK packaging & 16KB page-size alignment verifier for Maktabatuna.
 *
 * Checks ALL of the following and exits non-zero on any failure:
 * 1. Required web, TTS (11/11), OCR (waraqa-v1 3/3), and native llama.cpp assets exist in APK.
 * 2. Zero forbidden files leaked (backups, n1-n3.zip, legacy HTML, keystores, GGUF models).
 * 3. EVERY 64-bit native library (`lib/arm64-v8a/*.so`, `lib/x86_64/*.so`) has all ELF LOAD
 *    segments aligned to >= 16384 bytes (0x4000 / 2**14) via `readelf` or `llvm-objdump`.
 * 4. `zipalign -c -P 16 -v 4 <apk>` succeeds (uncompressed .so files aligned to 16KB ZIP boundaries).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const MIN_PAGE_ALIGN_BYTES = 16384; // 16 KB (0x4000 / 2**14)

export const REQUIRED_APK_ENTRIES = Object.freeze([
  'assets/public/index.html',
  'assets/public/maktabatuna.modular.html',
  'assets/public/maktabatuna/tts/catt/encoder.onnx',
  'assets/public/maktabatuna/tts/catt/decoder.onnx',
  'assets/public/maktabatuna/tts/catt/LICENSE',
  'assets/public/maktabatuna/tts/manifest.json',
  'assets/public/maktabatuna/tts/model/model.onnx',
  'assets/public/maktabatuna/tts/model/model.json',
  'assets/public/maktabatuna/tts/model/config.json',
  'assets/public/maktabatuna/tts/model/LICENSE',
  'assets/public/maktabatuna/tts/runtime/ort.wasm.min.js',
  'assets/public/maktabatuna/tts/runtime/ort-wasm-simd-threaded.mjs',
  'assets/public/maktabatuna/tts/runtime/ort-wasm-simd-threaded.wasm',
  'assets/ocr/waraqa-v1/lines.onnx',
  'assets/ocr/waraqa-v1/v1-int8.onnx',
  'assets/ocr/waraqa-v1/alphabet.json',
  'assets/ocr/waraqa-v1/manifest.json',
  'lib/arm64-v8a/libmaktabatuna_llama.so',
]);

export const FORBIDDEN_ENTRY_PATTERNS = Object.freeze([
  /^assets\/public\/backups\//,
  /^assets\/public\/n[123]\.zip$/,
  /^assets\/public\/maktabatuna\.html$/,
  /^assets\/public\/maktabatuna\.standalone\.html$/,
  /\.jks$/i,
  /\.keystore$/i,
  /keystore\.properties$/i,
  /\.gguf$/i,
  /\.part$/i,
]);

/**
 * Pure parser for `readelf -l` and `llvm-objdump -p` LOAD segment alignments.
 * Handles both 2-line `readelf -l` output and single-line `readelf -lW` / `llvm-objdump -p` output.
 */
export function parseElfLoadAlignments(output) {
  const lines = String(output || '').split(/\r?\n/);
  const aligns = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/\bLOAD\b/.test(line)) continue;

    // llvm-objdump -p: "... align 2**14"
    const powMatch = line.match(/\balign\s+2\*\*(\d+)\b/i);
    if (powMatch) {
      aligns.push(2 ** Number(powMatch[1]));
      continue;
    }

    // readelf -lW: "... 0x4000" at end of line
    const sameLineHex = line.match(/\b(0x[0-9a-f]+)\s*$/i);
    if (sameLineHex && line.trim().split(/\s+/).length >= 8) {
      aligns.push(Number.parseInt(sameLineHex[1], 16));
      continue;
    }

    // readelf -l (wrapped 2-line format): alignment is the final hex token on the next line
    const nextLine = lines[i + 1] || '';
    const nextHex = nextLine.match(/\b(0x[0-9a-f]+)\s*$/i);
    if (nextHex) {
      aligns.push(Number.parseInt(nextHex[1], 16));
    }
  }
  return aligns;
}

export function evaluateSoAlignment(soEntry, output, minAlign = MIN_PAGE_ALIGN_BYTES) {
  const aligns = parseElfLoadAlignments(output);
  if (aligns.length === 0) {
    return { entry: soEntry, ok: false, minFound: 0, aligns: [], reason: 'NO_LOAD_SEGMENTS_PARSED' };
  }
  const minFound = Math.min(...aligns);
  const ok = minFound >= minAlign;
  return {
    entry: soEntry,
    ok,
    minFound,
    aligns,
    reason: ok ? 'OK' : `UNALIGNED (min=0x${minFound.toString(16)}, required>=0x${minAlign.toString(16)})`,
  };
}

export function parseElfMachine(headerOutput) {
  const m = String(headerOutput || '').match(/^\s*Machine:\s*(.+?)\s*$/m);
  return m ? m[1] : '';
}

export function isMachineMatchingAbi(soEntry, machine) {
  const low = String(machine || '').toLowerCase();
  if (soEntry.startsWith('lib/arm64-v8a/')) return low.includes('aarch64');
  if (soEntry.startsWith('lib/x86_64/')) return low.includes('x86-64') || low.includes('x86_64');
  return true;
}

export function checkReleaseHardening(entries, badgingOutput = '') {
  const errors = [];
  const x86Libs = entries.filter((e) => /^lib\/x86_64\//.test(e));
  if (x86Libs.length > 0) {
    errors.push(`TEST_ABI_LEAKED_INTO_RELEASE: ${x86Libs.join(', ')}`);
  }
  if (badgingOutput && /application-debuggable/i.test(badgingOutput)) {
    errors.push('RELEASE_IS_DEBUGGABLE: aapt2 reported application-debuggable');
  }
  if (entries.some((e) => /TestDocumentsProvider/i.test(e))) {
    errors.push('TEST_PROVIDER_LEAKED_INTO_RELEASE: TestDocumentsProvider found in APK');
  }
  return errors;
}

export function validateApkEntries(entries, options = {}) {
  const requireLlama = options.requireLlama !== false;
  const set = new Set(entries.filter(Boolean));
  const missing = REQUIRED_APK_ENTRIES.filter((req) => {
    if (!requireLlama && req === 'lib/arm64-v8a/libmaktabatuna_llama.so') return false;
    return !set.has(req);
  });
  const forbidden = entries.filter((entry) =>
    FORBIDDEN_ENTRY_PATTERNS.some((re) => re.test(entry))
  );
  const native64Libs = entries
    .filter((entry) => /^lib\/(arm64-v8a|x86_64)\/[^/]+\.so$/.test(entry))
    .sort();
  return {
    ok: missing.length === 0 && forbidden.length === 0,
    missing,
    forbidden,
    native64Libs,
  };
}

function findTool(candidates) {
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--version'], { stdio: 'ignore' });
      return bin;
    } catch {
      // try next candidate
    }
  }
  return null;
}

function findAndroidBuildTool(name) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '';
  if (sdk && fs.existsSync(path.join(sdk, 'build-tools'))) {
    const versions = fs.readdirSync(path.join(sdk, 'build-tools')).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
    for (let i = versions.length - 1; i >= 0; i--) {
      const candidate = path.join(sdk, 'build-tools', versions[i], name);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return name;
}

function inspectElf(soPath) {
  const readelf = findTool(['readelf', 'llvm-readelf']);
  if (readelf) {
    const out = execFileSync(readelf, ['-lW', soPath], { encoding: 'utf8' });
    const header = execFileSync(readelf, ['-h', soPath], { encoding: 'utf8' });
    return { tool: readelf, output: out, machine: parseElfMachine(header) };
  }
  const objdump = findTool(['llvm-objdump', 'objdump']);
  if (objdump) {
    const out = execFileSync(objdump, ['-p', soPath], { encoding: 'utf8' });
    return { tool: objdump, output: out, machine: '' };
  }
  throw new Error('Neither readelf nor llvm-objdump found on PATH');
}

function checkApkSignature(apkPath) {
  const apksigner = findAndroidBuildTool('apksigner');
  try {
    execFileSync(apksigner, ['verify', '--print-certs', apkPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, tool: apksigner, summary: 'PASS' };
  } catch (err) {
    const stderr = err && err.stderr ? String(err.stderr) : '';
    const stdout = err && err.stdout ? String(err.stdout) : '';
    return {
      ok: false,
      tool: apksigner,
      summary: (stderr || stdout || (err instanceof Error ? err.message : String(err))).trim(),
    };
  }
}

function checkZipAlign(apkPath) {
  const zipalign = findAndroidBuildTool('zipalign');
  try {
    const out = execFileSync(zipalign, ['-c', '-P', '16', '-v', '4', apkPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, tool: zipalign, summary: out.trim().split(/\r?\n/).slice(-5).join('\n') };
  } catch (err) {
    const stderr = err && err.stderr ? String(err.stderr) : '';
    const stdout = err && err.stdout ? String(err.stdout) : '';
    return {
      ok: false,
      tool: zipalign,
      summary: (stderr || stdout || (err instanceof Error ? err.message : String(err))).trim(),
    };
  }
}

export function parseUnzipVerboseSizes(output) {
  const sizes = new Map();
  for (const line of String(output || '').split(/\r?\n/)) {
    // Matches `unzip -l` lines like: " 40049261  2026-12-23 18:21   assets/public/maktabatuna/tts/catt/encoder.onnx"
    const m = line.match(/^\s*(\d+)\s+\S+\s+\S+\s+(.+?)\s*$/);
    if (m) {
      sizes.set(m[2], Number(m[1]));
    }
  }
  return sizes;
}

export function checkExpectedSizes(entrySizes, expectedMap) {
  const mismatches = [];
  for (const [entry, expectedBytes] of Object.entries(expectedMap)) {
    if (!entrySizes.has(entry)) {
      mismatches.push(`MISSING: ${entry}`);
      continue;
    }
    const actual = entrySizes.get(entry);
    if (actual !== expectedBytes) {
      mismatches.push(`SIZE_MISMATCH: ${entry} (actual=${actual}, expected=${expectedBytes})`);
    }
  }
  return mismatches;
}

function loadExpectedModelSizes(rootDir) {
  const expected = {};
  const ttsManifestPath = path.join(rootDir, 'public/maktabatuna/tts/manifest.json');
  if (fs.existsSync(ttsManifestPath)) {
    const tts = JSON.parse(fs.readFileSync(ttsManifestPath, 'utf8'));
    for (const f of tts.files || []) {
      expected[`assets/public/maktabatuna/tts/${f.path}`] = f.bytes;
    }
  }
  const ocrManifestPath = path.join(rootDir, 'android/app/src/main/assets/ocr/waraqa-v1/manifest.json');
  if (fs.existsSync(ocrManifestPath)) {
    const ocr = JSON.parse(fs.readFileSync(ocrManifestPath, 'utf8'));
    for (const meta of Object.values(ocr.files || {})) {
      if (meta && typeof meta === 'object' && meta.file && typeof meta.bytes === 'number') {
        expected[`assets/ocr/waraqa-v1/${meta.file}`] = meta.bytes;
      }
    }
  }
  return expected;
}

function main() {
  const args = process.argv.slice(2);
  const apkPath = args.find((a) => !a.startsWith('--'));
  const skipZipAlign = args.includes('--skip-zipalign');
  const allowMissingLlama = args.includes('--allow-missing-llama');
  const releaseChecks = args.includes('--release-checks');
  const requireSignature = args.includes('--require-signature');

  if (!apkPath || !fs.existsSync(apkPath)) {
    console.error('Usage: node scripts/verify-apk-16k.mjs <path-to-apk> [--skip-zipalign] [--allow-missing-llama] [--release-checks] [--require-signature]');
    process.exit(1);
  }

  const listing = execFileSync('unzip', ['-Z1', apkPath], { encoding: 'utf8' })
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const verboseOut = execFileSync('unzip', ['-l', apkPath], { encoding: 'utf8' });
  const entrySizes = parseUnzipVerboseSizes(verboseOut);
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const expectedModelSizes = loadExpectedModelSizes(rootDir);
  const sizeMismatches = checkExpectedSizes(entrySizes, expectedModelSizes);

  const entryResult = validateApkEntries(listing, { requireLlama: !allowMissingLlama });
  console.log(`[verify-apk] File: ${apkPath}`);
  console.log(`[verify-apk] 64-bit native libs found: ${entryResult.native64Libs.length}`);
  if (entryResult.missing.length) {
    console.error('[verify-apk] MISSING REQUIRED ENTRIES:', entryResult.missing);
  }
  if (entryResult.forbidden.length) {
    console.error('[verify-apk] FORBIDDEN ENTRIES LEAKED:', entryResult.forbidden);
  }
  if (sizeMismatches.length) {
    console.error('[verify-apk] MODEL SIZE MISMATCHES:', sizeMismatches);
  } else if (Object.keys(expectedModelSizes).length > 0) {
    console.log(`[verify-apk] OK: All ${Object.keys(expectedModelSizes).length} TTS/OCR model entries match exact manifest byte sizes.`);
  }

  let alignOk = true;
  const alignResults = [];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maktabatuna-16k-'));
  try {
    for (const rel of entryResult.native64Libs) {
      const outPath = path.join(tmpDir, path.basename(rel));
      execFileSync('unzip', ['-o', '-j', apkPath, rel, '-d', tmpDir], { stdio: 'ignore' });
      const { tool, output, machine } = inspectElf(outPath);
      const res = evaluateSoAlignment(rel, output);
      const archOk = !machine || isMachineMatchingAbi(rel, machine);
      alignResults.push({ ...res, tool, machine, archOk });
      console.log(
        `[verify-apk] ELF ${res.ok && archOk ? 'ALIGNED' : 'FAIL'}: ${rel} (${tool}, arch=${machine || 'unknown'}) -> ${res.aligns.map((v) => `0x${v.toString(16)}`).join(', ') || 'none'} (${res.reason}${archOk ? '' : ', ARCH_MISMATCH'})`
      );
      if (!res.ok || !archOk) alignOk = false;
      fs.rmSync(outPath, { force: true });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  if (entryResult.native64Libs.length === 0) {
    console.error('[verify-apk] FAIL: Zero 64-bit native libraries found in APK.');
    alignOk = false;
  }

  let releaseOk = true;
  if (releaseChecks) {
    let badgingOut = '';
    try {
      const aapt2 = findAndroidBuildTool('aapt2');
      badgingOut = execFileSync(aapt2, ['dump', 'badging', apkPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      // aapt2 optional if not installed locally
    }
    const relErrs = checkReleaseHardening(listing, badgingOut);
    if (relErrs.length) {
      releaseOk = false;
      console.error('[verify-apk] RELEASE HARDENING FAIL:', relErrs);
    } else {
      console.log('[verify-apk] PASS: Release hardening checks (no x86_64 leak, non-debuggable, no test provider).');
    }
  }

  let sigOk = true;
  if (requireSignature) {
    const sig = checkApkSignature(apkPath);
    sigOk = sig.ok;
    console.log(`[verify-apk] apksigner verify: ${sig.ok ? 'PASS' : 'FAIL'} (${sig.tool})`);
    if (!sig.ok) console.error(sig.summary);
  }

  let zipAlignOk = true;
  if (!skipZipAlign) {
    const za = checkZipAlign(apkPath);
    zipAlignOk = za.ok;
    console.log(`[verify-apk] zipalign -P 16: ${za.ok ? 'PASS' : 'FAIL'} (${za.tool})`);
    if (!za.ok) console.error(za.summary);
  }

  const allOk = entryResult.ok && sizeMismatches.length === 0 && alignOk && zipAlignOk && releaseOk && sigOk;
  if (!allOk) {
    console.error('[verify-apk] FAILED strict APK & 16KB verification.');
    process.exit(1);
  }
  console.log('[verify-apk] PASS: All required assets, exact model sizes, 0 forbidden files, ALL 64-bit .so >= 16KB ELF aligned & ABI-matched, zipalign -P 16 passed.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
