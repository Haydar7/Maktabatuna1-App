#!/usr/bin/env node
/**
 * Fetches or verifies the pinned upstream `ggml-org/llama.cpp` source tree
 * into the gitignored path `android/app/src/main/cpp/vendor/llama.cpp`.
 *
 * Guarantees:
 * - Single source of truth: reads tag, commit SHA, repository, and license from
 *   `android/app/src/main/cpp/llama-source.json`.
 * - Verifies exact commit SHA after checkout.
 * - Never modifies existing databases, models, or web assets.
 * - `--verify-only` performs an offline check without network access.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SPEC_PATH = path.join(ROOT, 'android/app/src/main/cpp/llama-source.json');
const VERIFY_ONLY = process.argv.includes('--verify-only');

function loadSpec() {
  if (!fs.existsSync(SPEC_PATH)) {
    throw new Error(`Missing spec file: ${SPEC_PATH}`);
  }
  const spec = JSON.parse(fs.readFileSync(SPEC_PATH, 'utf8'));
  if (!spec.repository || !spec.pinnedCommit || !/^[0-9a-f]{40}$/.test(spec.pinnedCommit)) {
    throw new Error('Invalid llama-source.json: repository or 40-char pinnedCommit missing');
  }
  if (!spec.vendorPath) {
    throw new Error('Invalid llama-source.json: vendorPath missing');
  }
  const resolvedVendor = path.resolve(ROOT, spec.vendorPath);
  const cppRoot = path.resolve(ROOT, 'android/app/src/main/cpp');
  if (!resolvedVendor.startsWith(cppRoot + path.sep)) {
    throw new Error(`Unsafe vendorPath outside android/app/src/main/cpp: ${spec.vendorPath}`);
  }
  return { ...spec, resolvedVendor };
}

function readGitHead(dir) {
  try {
    return execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

function checkHeaderApi(vendorDir) {
  const header = path.join(vendorDir, 'include/llama.h');
  if (!fs.existsSync(header)) {
    return ['MISSING: include/llama.h'];
  }
  const txt = fs.readFileSync(header, 'utf8');
  const required = [
    'llama_model_load_from_file',
    'llama_init_from_model',
    'llama_memory_clear',
    'llama_memory_seq_rm',
    'llama_get_memory',
    'llama_batch_ext_init',
    'llama_batch_ext_free',
    'llama_batch_ext_clear',
    'llama_batch_ext_add_token',
    'llama_batch_ext_set_pos',
    'llama_batch_ext_set_output_logits',
    'llama_process',
    'llama_set_abort_callback',
    'llama_model_chat_template',
    'llama_chat_apply_template',
    'llama_model_meta_val_str',
    'llama_token_to_piece',
    'llama_vocab_is_eog',
    'llama_sampler_init_penalties',
    'llama_sampler_init_min_p',
    'llama_vocab_n_tokens',
    'llama_load_mode',
    'llama_flash_attn_type',
  ];
  return required.filter((sym) => !txt.includes(sym)).map((sym) => `MISSING_API: ${sym}`);
}

function main() {
  const spec = loadSpec();
  const cmakePath = path.join(spec.resolvedVendor, 'CMakeLists.txt');

  if (VERIFY_ONLY) {
    if (!fs.existsSync(cmakePath)) {
      console.log(
        `[fetch-llama] NOT_FETCHED (optional): ${spec.vendorPath} (pinned ${spec.releaseTag}@${spec.pinnedCommit.slice(0, 12)}, license=${spec.license})`
      );
      process.exit(0);
    }
    const head = readGitHead(spec.resolvedVendor);
    if (head && head !== spec.pinnedCommit) {
      throw new Error(`Commit mismatch: got ${head}, expected ${spec.pinnedCommit}`);
    }
    const missing = checkHeaderApi(spec.resolvedVendor);
    if (missing.length) {
      throw new Error(`Header API verification failed: ${missing.join(', ')}`);
    }
    console.log(
      `[fetch-llama] OK: ${spec.releaseTag}@${(head || spec.pinnedCommit).slice(0, 12)} verified in ${spec.vendorPath}`
    );
    return;
  }

  if (fs.existsSync(cmakePath)) {
    const head = readGitHead(spec.resolvedVendor);
    if (head === spec.pinnedCommit) {
      const missing = checkHeaderApi(spec.resolvedVendor);
      if (!missing.length) {
        console.log(`[fetch-llama] Already present & verified: ${spec.releaseTag}@${head.slice(0, 12)}`);
        return;
      }
    }
  }

  fs.mkdirSync(path.dirname(spec.resolvedVendor), { recursive: true });
  if (!fs.existsSync(path.join(spec.resolvedVendor, '.git'))) {
    console.log(`[fetch-llama] Initializing shallow fetch for ${spec.repository} (${spec.releaseTag})...`);
    fs.mkdirSync(spec.resolvedVendor, { recursive: true });
    execFileSync('git', ['-C', spec.resolvedVendor, 'init'], { stdio: 'inherit' });
    execFileSync('git', ['-C', spec.resolvedVendor, 'remote', 'add', 'origin', spec.repository], { stdio: 'inherit' });
  }
  execFileSync('git', ['-C', spec.resolvedVendor, 'fetch', '--depth', '1', 'origin', spec.pinnedCommit], {
    stdio: 'inherit',
  });
  execFileSync('git', ['-C', spec.resolvedVendor, 'checkout', '--detach', spec.pinnedCommit], {
    stdio: 'inherit',
  });

  const actualHead = readGitHead(spec.resolvedVendor);
  if (actualHead !== spec.pinnedCommit) {
    throw new Error(`Fetched commit mismatch: got ${actualHead}, expected ${spec.pinnedCommit}`);
  }
  const missing = checkHeaderApi(spec.resolvedVendor);
  if (missing.length) {
    throw new Error(`Header API verification failed after fetch: ${missing.join(', ')}`);
  }
  console.log(`[fetch-llama] VERIFIED: ${spec.releaseTag}@${actualHead} (${spec.license})`);
}

try {
  main();
} catch (err) {
  console.error('[fetch-llama] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
}
