#!/usr/bin/env node
/**
 * Reproducibly verifies and restores the official CATT ONNX models
 * (`encoder.onnx` and `decoder.onnx`) and `LICENSE` into `public/maktabatuna/tts/catt/`
 * ONLY when missing or corrupted (exact byte-size + full SHA-256 verification).
 *
 * Design guarantees:
 * - Single source of truth: reads expected byte sizes, SHA-256 hashes, source repo,
 *   and license directly from `public/maktabatuna/tts/manifest.json`.
 * - Pins the verified upstream HuggingFace commit SHA for `oddadmix/catt-ed-onnx`
 *   (Apache-2.0) — zero untrusted mirrors, zero unverified replacements.
 * - Resumable HTTP Range download into a temporary `.part` file with automatic retries.
 * - Never modifies or deletes an existing valid file, and never replaces a target
 *   until the downloaded `.part` file passes full byte-size + SHA-256 verification.
 * - `--verify-only` checks integrity without performing any network request.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TTS_DIR = path.join(ROOT, 'public/maktabatuna/tts');
const CATT_DIR = path.join(TTS_DIR, 'catt');
const MANIFEST_PATH = path.join(TTS_DIR, 'manifest.json');

const PINNED_COMMIT = '4c1cf38a42359e082dd039f71e05194715a06959';
const EXPECTED_SOURCE = 'oddadmix/catt-ed-onnx';
const EXPECTED_LICENSE = 'Apache-2.0';
const MAX_ATTEMPTS = 5;
const VERIFY_ONLY = process.argv.includes('--verify-only');

const CATT_REMOTE_PATHS = Object.freeze({
  'catt/encoder.onnx': 'onnx/encoder.onnx',
  'catt/decoder.onnx': 'onnx/decoder.onnx',
  'catt/LICENSE': 'LICENSE',
});

function loadCattSpecsFromManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(`Manifest missing: ${MANIFEST_PATH}`);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  const specs = [];
  for (const relPath of Object.keys(CATT_REMOTE_PATHS)) {
    const entry = files.find((f) => f && f.path === relPath);
    if (!entry) {
      throw new Error(`Manifest missing required CATT entry: ${relPath}`);
    }
    if (entry.source !== EXPECTED_SOURCE) {
      throw new Error(`Unexpected source for ${relPath}: ${entry.source} (expected ${EXPECTED_SOURCE})`);
    }
    if (entry.license !== EXPECTED_LICENSE) {
      throw new Error(`Unexpected license for ${relPath}: ${entry.license} (expected ${EXPECTED_LICENSE})`);
    }
    const remotePath = CATT_REMOTE_PATHS[relPath];
    specs.push({
      relPath,
      name: path.basename(relPath),
      target: path.join(TTS_DIR, relPath),
      size: entry.bytes,
      sha256: entry.sha256,
      source: entry.source,
      license: entry.license,
      url: `https://huggingface.co/${EXPECTED_SOURCE}/resolve/${PINNED_COMMIT}/${remotePath}`,
    });
  }
  return specs;
}

function computeFileIntegrity(filePath) {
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

async function inspectFile(filePath, spec) {
  if (!fs.existsSync(filePath)) return { ok: false, reason: 'MISSING' };
  const stat = fs.statSync(filePath);
  const actual = await computeFileIntegrity(filePath);
  if (actual.size !== spec.size || actual.sha256 !== spec.sha256) {
    return {
      ok: false,
      reason: `MISMATCH (size=${stat.size}/${spec.size}, sha256=${actual.sha256})`,
      actual,
    };
  }
  return { ok: true, actual };
}

async function downloadResumableToPart(spec, partPath) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const existingBytes = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
    if (existingBytes > spec.size) {
      fs.unlinkSync(partPath);
    }
    const startByte = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
    if (startByte === spec.size) {
      const check = await inspectFile(partPath, spec);
      if (check.ok) return;
      fs.unlinkSync(partPath);
    }

    const offset = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
    const headers = offset > 0 ? { Range: `bytes=${offset}-` } : {};
    console.log(
      `[restore-catt] Downloading ${spec.relPath} (attempt ${attempt}/${MAX_ATTEMPTS}, offset=${offset}/${spec.size} B)...`
    );

    try {
      const controller = new AbortController();
      let idleTimer = setTimeout(() => controller.abort(new Error('Download stalled (timeout)')), 60_000);
      const resetTimer = () => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => controller.abort(new Error('Download stalled (timeout)')), 60_000);
      };
      let res;
      try {
        res = await fetch(spec.url, { headers, redirect: 'follow', signal: controller.signal });
      } catch (fetchErr) {
        clearTimeout(idleTimer);
        throw fetchErr;
      }
      if (!res.ok || !res.body) {
        clearTimeout(idleTimer);
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const isPartial = res.status === 206 && offset > 0;
      if (isPartial) {
        const contentRange = res.headers.get('content-range') || '';
        const m = contentRange.match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
        if (m && Number(m[1]) !== offset) {
          clearTimeout(idleTimer);
          try { fs.unlinkSync(partPath); } catch (_) {}
          throw new Error(`Unexpected Content-Range start ${m[1]} (expected ${offset})`);
        }
      }
      const flags = isPartial ? 'a' : 'w';
      const out = fs.createWriteStream(partPath, { flags });
      let written = isPartial ? offset : 0;
      const reader = Readable.fromWeb(res.body);

      await new Promise((resolve, reject) => {
        const fail = (err) => {
          clearTimeout(idleTimer);
          reader.destroy();
          out.destroy();
          reject(err);
        };
        reader.on('data', (chunk) => {
          resetTimer();
          written += chunk.byteLength;
          if (written > spec.size) {
            fail(new Error(`Exceeded expected size ${spec.size} B for ${spec.relPath}`));
          }
        });
        reader.on('error', fail);
        out.on('error', fail);
        out.on('finish', () => {
          clearTimeout(idleTimer);
          resolve();
        });
        reader.pipe(out);
      });

      const finalSize = fs.statSync(partPath).size;
      if (finalSize !== spec.size) {
        throw new Error(`Incomplete download (${finalSize}/${spec.size} B)`);
      }
      return;
    } catch (err) {
      console.warn(
        `[restore-catt] Attempt ${attempt} interrupted for ${spec.relPath}: ${err instanceof Error ? err.message : err}`
      );
      if (attempt === MAX_ATTEMPTS) throw err;
      const delayMs = Math.min(15_000, 1000 * Math.pow(2, attempt - 1));
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

async function restoreOne(spec) {
  const current = await inspectFile(spec.target, spec);
  if (current.ok) {
    console.log(`[restore-catt] OK (verified): ${spec.relPath} (${spec.size} B, ${spec.sha256})`);
    return;
  }
  if (VERIFY_ONLY) {
    throw new Error(`${spec.relPath} FAILED verification: ${current.reason}`);
  }

  console.log(`[restore-catt] Needs restore: ${spec.relPath} — ${current.reason}`);
  fs.mkdirSync(path.dirname(spec.target), { recursive: true });
  const partPath = `${spec.target}.part`;

  await downloadResumableToPart(spec, partPath);
  const check = await inspectFile(partPath, spec);
  if (!check.ok) {
    // Remove bad partial file so the next run starts clean; leave original untouched.
    try { fs.unlinkSync(partPath); } catch (_) {}
    throw new Error(`Integrity check FAILED after download for ${spec.relPath}: ${check.reason}`);
  }

  // Atomic swap only after full byte-size + SHA-256 verification.
  fs.renameSync(partPath, spec.target);
  console.log(`[restore-catt] VERIFIED & INSTALLED: ${spec.relPath} (${check.actual.size} B, ${check.actual.sha256})`);
}

async function main() {
  const specs = loadCattSpecsFromManifest();
  console.log(
    `[restore-catt] Mode=${VERIFY_ONLY ? 'verify-only' : 'restore'}, source=${EXPECTED_SOURCE}@${PINNED_COMMIT.slice(0, 12)}, license=${EXPECTED_LICENSE}`
  );
  let hadError = false;
  for (const spec of specs) {
    try {
      await restoreOne(spec);
    } catch (err) {
      hadError = true;
      console.error(`[restore-catt] ERROR: ${err instanceof Error ? err.message : err}`);
    }
  }
  if (hadError) {
    process.exit(1);
  }
  console.log(`[restore-catt] All ${specs.length}/${specs.length} CATT assets verified in ${CATT_DIR}.`);
}

main().catch((err) => {
  console.error('[restore-catt] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
