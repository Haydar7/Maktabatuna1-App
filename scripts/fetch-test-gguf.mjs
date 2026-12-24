#!/usr/bin/env node
/**
 * Fetches and SHA-256-verifies a tiny official GGUF model strictly for CI JNI
 * testing of `libmaktabatuna_llama.so` (NEVER bundled into APK or Android assets).
 *
 * Default pinned artifact:
 * - Repo:   ggml-org/tiny-llamas (MIT License)
 * - Commit: 99dd1a73db5a37100bd4ae633f4cfce6560e1567
 * - File:   stories15M-q4_0.gguf (19,077,344 B)
 * - SHA256: 6151b1929d7f5aa3385d9ddef3393e55587c0a55de661562322bc51dfda93a04
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_GGUF_SPECS = Object.freeze({
  'stories15M-q4_0': Object.freeze({
    repo: 'ggml-org/tiny-llamas',
    commit: '99dd1a73db5a37100bd4ae633f4cfce6560e1567',
    file: 'stories15M-q4_0.gguf',
    bytes: 19077344,
    sha256: '6151b1929d7f5aa3385d9ddef3393e55587c0a55de661562322bc51dfda93a04',
    license: 'MIT',
  }),
  'stories260K': Object.freeze({
    repo: 'ggml-org/tiny-llamas',
    commit: '99dd1a73db5a37100bd4ae633f4cfce6560e1567',
    file: 'stories260K.gguf',
    bytes: 1185376,
    sha256: '047bf46455a544931cff6fef14d7910154c56afbc23ab1c5e56a72e69912c04b',
    license: 'MIT',
  }),
});

const OUT_DIR = path.join(ROOT, '.ci-test-models');
const VERIFY_ONLY = process.argv.includes('--verify-only');
const MODEL_KEY = process.argv.includes('--tiny') ? 'stories260K' : 'stories15M-q4_0';
const SPEC = TEST_GGUF_SPECS[MODEL_KEY];
const TARGET_PATH = path.join(OUT_DIR, SPEC.file);

function assertOutsideAndroidAssets(p) {
  const resolved = path.resolve(p);
  const assetsDir = path.resolve(ROOT, 'android/app/src/main/assets');
  if (resolved.startsWith(assetsDir + path.sep) || resolved === assetsDir) {
    throw new Error(`REFUSED: test GGUF must NEVER be placed inside Android assets (${resolved})`);
  }
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    let size = 0;
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => {
      size += chunk.byteLength;
      hash.update(chunk);
    });
    stream.on('end', () => resolve({ size, sha256: hash.digest('hex') }));
    stream.on('error', reject);
  });
}

async function verifyExisting(filePath) {
  if (!fs.existsSync(filePath)) return { ok: false, reason: 'MISSING' };
  const actual = await sha256File(filePath);
  if (actual.size !== SPEC.bytes || actual.sha256 !== SPEC.sha256) {
    return {
      ok: false,
      reason: `MISMATCH (size=${actual.size}/${SPEC.bytes}, sha256=${actual.sha256})`,
    };
  }
  return { ok: true, actual };
}

async function main() {
  assertOutsideAndroidAssets(TARGET_PATH);
  const existing = await verifyExisting(TARGET_PATH);
  if (existing.ok) {
    console.log(`[fetch-test-gguf] OK (verified): ${SPEC.file} (${SPEC.bytes} B, ${SPEC.sha256})`);
    return;
  }
  if (VERIFY_ONLY) {
    throw new Error(`Test GGUF verification failed: ${existing.reason} (${TARGET_PATH})`);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const url = `https://huggingface.co/${SPEC.repo}/resolve/${SPEC.commit}/${SPEC.file}`;
  const partPath = `${TARGET_PATH}.part`;
  console.log(`[fetch-test-gguf] Downloading ${SPEC.file} from ${SPEC.repo}@${SPEC.commit.slice(0, 12)} (${SPEC.license})...`);

  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120_000) });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} ${res.statusText} fetching ${url}`);
  }

  const out = fs.createWriteStream(partPath);
  const reader = Readable.fromWeb(res.body);
  let written = 0;
  await new Promise((resolve, reject) => {
    const fail = (err) => {
      reader.destroy();
      out.destroy();
      try { fs.unlinkSync(partPath); } catch {}
      reject(err);
    };
    reader.on('data', (chunk) => {
      written += chunk.byteLength;
      if (written > SPEC.bytes) fail(new Error(`Exceeded expected size ${SPEC.bytes} B`));
    });
    reader.on('error', fail);
    out.on('error', fail);
    out.on('finish', resolve);
    reader.pipe(out);
  });

  const check = await verifyExisting(partPath);
  if (!check.ok) {
    try { fs.unlinkSync(partPath); } catch {}
    throw new Error(`Downloaded test GGUF failed integrity check: ${check.reason}`);
  }
  fs.renameSync(partPath, TARGET_PATH);
  console.log(`[fetch-test-gguf] VERIFIED & READY: ${TARGET_PATH} (${check.actual.size} B, ${check.actual.sha256})`);
}

main().catch((err) => {
  console.error('[fetch-test-gguf] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
