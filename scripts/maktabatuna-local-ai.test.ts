import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

function makeGgufHeader(opts: {
  magic?: number;
  version?: number;
  tensorCountLo?: number;
  tensorCountHi?: number;
  kvCountLo?: number;
  kvCountHi?: number;
} = {}): Uint8Array {
  const buf = new ArrayBuffer(24);
  const view = new DataView(buf);
  view.setUint32(0, opts.magic ?? 0x46554747, true);
  view.setUint32(4, opts.version ?? 3, true);
  view.setUint32(8, opts.tensorCountLo ?? 120, true);
  view.setUint32(12, opts.tensorCountHi ?? 0, true);
  view.setUint32(16, opts.kvCountLo ?? 24, true);
  view.setUint32(20, opts.kvCountHi ?? 0, true);
  return new Uint8Array(buf);
}

describe('llama.cpp pinned source & hardened native contract integrity', () => {
  it('pins ggml-org/llama.cpp v1.2.0 MIT with CPU ARM64 baseline policy', () => {
    const srcPath = path.join(ROOT, 'android/app/src/main/cpp/llama-source.json');
    const cfg = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
    assert.equal(cfg.repository, 'https://github.com/ggml-org/llama.cpp');
    assert.equal(cfg.releaseTag, 'v1.2.0');
    assert.equal(cfg.pinnedCommit, '7b923e60af99239b876f33c192b736623ab573cf');
    assert.equal(cfg.license, 'MIT');
    assert.equal(cfg.vendored, false);
    assert.deepEqual(cfg.buildPolicy?.abiFilters, ['arm64-v8a']);
    assert.equal(cfg.buildPolicy?.openmp, false);
    assert.match(String(cfg.pinnedCommit), /^[0-9a-f]{40}$/);
  });

  it('matches every Kotlin external fun in LlamaNativeBridge.kt to a JNI export in maktabatuna_llama_jni.cpp', () => {
    const kt = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/maktabatuna/app/ai/LlamaNativeBridge.kt'),
      'utf8'
    );
    const cpp = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/cpp/maktabatuna_llama_jni.cpp'),
      'utf8'
    );

    const ktMethods = [...kt.matchAll(/external\s+fun\s+(\w+)\s*\(/g)].map((m) => m[1]);
    assert.ok(ktMethods.length >= 10, `Expected >=10 external methods, found ${ktMethods.length}`);

    for (const method of ktMethods) {
      const symbol = `Java_com_maktabatuna_app_ai_LlamaNativeBridge_${method}`;
      assert.ok(cpp.includes(symbol), `Missing JNI export: ${symbol}`);
    }

    const codeOnly = cpp
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    // v1.2.0 API invariants
    assert.ok(!codeOnly.includes('llama_kv_cache_clear'), 'Must use llama_memory_clear instead of removed llama_kv_cache_clear');
    assert.ok(!/\bllama_decode\s*\(/.test(codeOnly), 'Must use llama_process instead of deprecated llama_decode');
    assert.ok(!/\b\.use_mmap\b/.test(codeOnly), 'Must use load_mode instead of deprecated use_mmap');
    assert.ok(!/\b\.use_mlock\b/.test(codeOnly), 'Must not use deprecated use_mlock');
    assert.ok(codeOnly.includes('llama_memory_clear('), 'Expected llama_memory_clear call');
    assert.ok(codeOnly.includes('llama_memory_seq_rm('), 'Expected llama_memory_seq_rm call');
    assert.ok(codeOnly.includes('llama_batch_ext_init('), 'Expected llama_batch_ext_init call');
    assert.ok(codeOnly.includes('llama_process('), 'Expected llama_process call');
    assert.ok(codeOnly.includes('LLAMA_PROCESS_TYPE_DECODE'), 'Expected LLAMA_PROCESS_TYPE_DECODE');
    assert.ok(codeOnly.includes('valid_utf8_prefix_len('), 'Expected UTF-8 safe Arabic streaming helper');
    assert.ok(codeOnly.includes('make_java_utf8_string('), 'Expected Modified-UTF-8 safe Java String helper');
    assert.ok(!codeOnly.includes('env->NewStringUTF(utf8'), 'emit_token must not use NewStringUTF directly');
    assert.ok(codeOnly.includes('ggml_backend_load_all_from_path('), 'Expected dynamic GGML backend loader for ALL_VARIANTS');
    assert.ok(codeOnly.includes('next_sampling_seed('), 'Expected dynamic sampling seed instead of constant LLAMA_DEFAULT_SEED');
    // Deadlock fix & real sampling features
    assert.ok(codeOnly.includes('info_mu'), 'Must separate cached model info mutex from g_state.mu to avoid deadlock/ANR');
    assert.ok(codeOnly.includes('llama_sampler_init_penalties('), 'Expected real repeat penalty sampler');
    assert.ok(codeOnly.includes('llama_sampler_init_min_p('), 'Expected real min_p sampler');
    assert.ok(codeOnly.includes('parse_messages_json('), 'Expected multi-turn messagesJson parser');
    assert.ok(codeOnly.includes('parse_stop_sequences_json('), 'Expected stop sequences parser');
  });

  it('wires plugin, lifecycle, build config, gitignore, proguard, and HTML safely', () => {
    const mainActivity = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/maktabatuna/app/MainActivity.kt'),
      'utf8'
    );
    const buildGradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
    const proguard = fs.readFileSync(path.join(ROOT, 'android/app/proguard-rules.pro'), 'utf8');
    const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'metadata.json'), 'utf8'));
    const html = fs.readFileSync(path.join(ROOT, 'public/maktabatuna.modular.html'), 'utf8');
    const bridge = fs.readFileSync(path.join(ROOT, 'public/maktabatuna/js/android-bridge.js'), 'utf8');
    const ggufKt = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/maktabatuna/app/ai/GgufMetadataReader.kt'),
      'utf8'
    );
    const storeKt = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/maktabatuna/app/ai/LlamaModelStore.kt'),
      'utf8'
    );
    const pluginKt = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/maktabatuna/app/plugins/MaktabatunaLlamaPlugin.kt'),
      'utf8'
    );

    assert.ok(mainActivity.includes('MaktabatunaLlamaPlugin'), 'MainActivity must register MaktabatunaLlamaPlugin');
    assert.ok(mainActivity.includes('LlamaRuntime.onTrimMemory'), 'MainActivity must forward onTrimMemory to LlamaRuntime');
    assert.ok(mainActivity.includes('LlamaRuntime.shutdown'), 'MainActivity must shutdown LlamaRuntime in onDestroy');
    assert.ok(buildGradle.includes("'gguf'"), 'build.gradle should keep gguf uncompressed');
    assert.ok(buildGradle.includes('max-page-size=16384'), 'build.gradle must configure 16KB page-size linker flag');
    assert.ok(proguard.includes('com.maktabatuna.app.ai.**'), 'proguard-rules.pro must keep AI bridge classes');
    assert.ok(gitignore.includes('android/app/src/main/cpp/vendor/'), 'vendor/llama.cpp must stay gitignored');
    assert.ok(pkg.scripts?.['llama:fetch'], 'package.json must define llama:fetch');
    assert.ok(pkg.scripts?.['llama:verify'], 'package.json must define llama:verify');

    // Strict Local-Only enforcement: zero cloud remnants
    assert.equal(pkg.dependencies?.['@google/genai'], undefined, 'package.json must NOT depend on @google/genai');
    assert.ok(!meta.majorCapabilities?.includes('MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API'), 'metadata.json must NOT declare cloud Gemini capability');

    // HTML loading order: ai-store, ai-core, ai-settings-ui before 27-local-ai.js
    assert.ok(html.includes('id="localAiSettingsAccordion"'));
    assert.ok(html.includes('id="localAiSettingsRoot"'));
    const storePos = html.indexOf('maktabatuna/js/ai/ai-store.js');
    const corePos = html.indexOf('maktabatuna/js/ai/ai-core.js');
    const uiPos = html.indexOf('maktabatuna/js/ai/ai-settings-ui.js');
    const facadePos = html.indexOf('maktabatuna/js/27-local-ai.js');
    assert.ok(storePos > 0 && corePos > storePos && uiPos > corePos && facadePos > uiPos, 'AI scripts must load in dependency order');

    assert.ok(bridge.includes('MaktabatunaLocalAI'));
    assert.ok(bridge.includes('renameModel'));
    assert.ok(bridge.includes('verifyModel'));
    assert.ok(bridge.includes('getCapabilities'));

    // GQA extraction & safe store checks
    assert.ok(ggufKt.includes('0x46554747'));
    assert.ok(ggufKt.includes('.attention.head_count_kv'));
    assert.ok(ggufKt.includes('.block_count'));
    assert.ok(storeKt.includes('StatFs'));
    assert.ok(storeKt.includes('out.fd.sync()'));
    assert.ok(storeKt.includes('fun renameModel('));
    assert.ok(storeKt.includes('fun verifyModelIntegrity('));
    const storeCodeOnly = storeKt.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!storeCodeOnly.toLowerCase().includes('indexeddb'));

    // Throttled streaming & no forced full-text duplication in plugin
    assert.ok(pluginKt.includes('flushStream('));
    assert.ok(pluginKt.includes('includeFullText'));
    assert.ok(pluginKt.includes('fun getCapabilities('));
  });

  it('reuses existing TTS service & thermal/memory APIs and checks RAM conservatively', () => {
    const runtimeKt = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/maktabatuna/app/ai/LlamaRuntime.kt'),
      'utf8'
    );
    const contractsKt = fs.readFileSync(
      path.join(ROOT, 'android/app/src/main/java/com/maktabatuna/app/ai/LlamaContracts.kt'),
      'utf8'
    );
    assert.ok(runtimeKt.includes('MaktabatunaTtsService'));
    assert.ok(runtimeKt.includes('PowerManager'));
    assert.ok(runtimeKt.includes('TRIM_MEMORY_UI_HIDDEN'));
    assert.ok(runtimeKt.includes('ttsYieldApplied'));
    assert.ok(runtimeKt.includes('LlamaPolicy.checkRamSafety('));
    assert.ok(runtimeKt.includes('targetState = LlamaEngineState.PAUSED_MEMORY'));
    assert.ok(contractsKt.includes('estimateKvBytesPerToken'));
    assert.ok(contractsKt.includes('estimated_from_total'));
  });
});

describe('MaktabatunaLocalAI strictly Local-Only facade & allowlisted tool sandbox', () => {
  const localAi = require(path.join(ROOT, 'public/maktabatuna/js/27-local-ai.js'));

  it('validates GGUF v2/v3 headers and rejects malformed headers', () => {
    const okV3 = localAi.validateGgufHeader(makeGgufHeader({ version: 3, tensorCountLo: 200, kvCountLo: 30 }));
    assert.equal(okV3.valid, true);
    assert.equal(okV3.version, 3);
    assert.equal(localAi.validateGgufHeader(new Uint8Array(10)).reason, 'TOO_SHORT');
    assert.equal(localAi.validateGgufHeader(makeGgufHeader({ magic: 0x12345678 })).reason, 'INVALID_MAGIC');
    assert.equal(localAi.validateGgufHeader(makeGgufHeader({ version: 1 })).reason, 'UNSUPPORTED_VERSION');
    assert.equal(localAi.validateGgufHeader(makeGgufHeader({ kvCountLo: 99999 })).reason, 'INVALID_COUNTS');
  });

  it('estimates runtime RAM monotonically across context sizes and KV quantization', () => {
    const oneGb = 1024 * 1024 * 1024;
    const q4 = localAi.estimateRuntimeRamMb(oneGb, 2048, 'q4_0');
    const q8 = localAi.estimateRuntimeRamMb(oneGb, 2048, 'q8_0');
    const f16 = localAi.estimateRuntimeRamMb(oneGb, 2048, 'f16');
    const q8_4k = localAi.estimateRuntimeRamMb(oneGb, 4096, 'q8_0');

    assert.ok(q4 > 1024);
    assert.ok(q4 < q8 && q8 < f16);
    assert.ok(q8_4k > q8);
  });

  it('permanently blocks ALL cloud routing even if caller requests preferCloud', () => {
    assert.equal(localAi.LOCAL_ONLY, true);
    assert.equal('cloudOptIn' in localAi.DEFAULT_PREFS, false);

    const r1 = localAi.resolveProvider({ provider: 'local_llama' }, { preferCloud: true, userApprovedCloud: true });
    assert.equal(r1.provider, 'local_llama');
    assert.equal(r1.offline, true);
    assert.equal(r1.reason, 'cloud_eliminated_local_only');

    const r2 = localAi.resolveProvider({ provider: 'cloud_gemini' }, {});
    assert.equal(r2.provider, 'local_llama');
    assert.equal(r2.offline, true);

    const r3 = localAi.resolveProvider({ provider: 'none' }, {});
    assert.equal(r3.provider, 'none');
    assert.equal(r3.offline, true);
  });

  it('clamps idleUnloadSec and strips legacy cloud keys in savePrefs', () => {
    const savedLow = localAi.savePrefs({ idleUnloadSec: 5, cloudOptIn: true, provider: 'cloud_gemini' });
    assert.equal(savedLow.idleUnloadSec, 30);
    assert.equal(savedLow.provider, 'local_llama');
    assert.equal('cloudOptIn' in savedLow, false);
    const savedHigh = localAi.savePrefs({ idleUnloadSec: 9999 });
    assert.equal(savedHigh.idleUnloadSec, 1800);
  });

  it('enforces tool-template capability and strict allowlist when parsing tool JSON', () => {
    const noTools = localAi.parseToolCallJson(
      '<tool_call>{"tool":"analyze_footnotes","arguments":{"text":"متن"}}</tool_call>',
      { supportsToolTemplate: false }
    );
    assert.equal(noTools.ok, false);
    assert.equal(noTools.reason, 'MODEL_NO_TOOL_TEMPLATE');

    const disallowed = localAi.parseToolCallJson(
      '<tool_call>{"tool":"delete_database","arguments":{}}</tool_call>',
      { supportsToolTemplate: true }
    );
    assert.equal(disallowed.ok, false);
    assert.equal(disallowed.reason, 'TOOL_NOT_ALLOWED');

    const valid = localAi.parseToolCallJson(
      '<tool_call>{"tool":"analyze_footnotes","arguments":{"text":"بسم الله"}}</tool_call>',
      { supportsToolTemplate: true }
    );
    assert.equal(valid.ok, true);
    assert.equal(valid.tool, 'analyze_footnotes');
  });

  it('contains zero innerHTML, eval, or cloud AI identifiers across active JS/CSS AI modules', () => {
    const files = [
      'public/maktabatuna/js/27-local-ai.js',
      'public/maktabatuna/js/ai/ai-store.js',
      'public/maktabatuna/js/ai/ai-core.js',
      'public/maktabatuna/js/ai/ai-settings-ui.js',
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.ok(!codeOnly.includes('.innerHTML'), `${rel} must not use innerHTML`);
      assert.ok(!codeOnly.includes('eval('), `${rel} must not use eval`);
      assert.ok(!/gemini|openai|anthropic|@google\/genai/i.test(codeOnly), `${rel} must not contain cloud AI provider names`);
    }
  });

  it('enforces approval gate on read_aloud and integrates cleanly with FormatRegistry/OCR/Search', async () => {
    const blocked = await localAi.executeTool('write_file', { path: '/etc/passwd' });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.error, 'TOOL_NOT_ALLOWED');

    const unapprovedTts = await localAi.executeTool('read_aloud', { text: 'سلام' });
    assert.equal(unapprovedTts.ok, false);
    assert.equal(unapprovedTts.error, 'APPROVAL_REQUIRED');

    const realFormatRegistry = require(path.join(ROOT, 'public/maktabatuna/js/24-format-registry.js'));
    const prevReg = (globalThis as any).MaktabatunaFormatRegistry;
    try {
      (globalThis as any).MaktabatunaFormatRegistry = realFormatRegistry;
      const fmts = await localAi.executeTool('list_formats', {});
      assert.equal(fmts.ok, true);
      assert.ok(fmts.data.extensions.includes('pdf'));
    } finally {
      (globalThis as any).MaktabatunaFormatRegistry = prevReg;
    }
  });
});
