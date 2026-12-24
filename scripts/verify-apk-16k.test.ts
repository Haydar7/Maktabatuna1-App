import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseElfLoadAlignments,
  evaluateSoAlignment,
  validateApkEntries,
  parseUnzipVerboseSizes,
  checkExpectedSizes,
  parseElfMachine,
  isMachineMatchingAbi,
  checkReleaseHardening,
  REQUIRED_APK_ENTRIES,
} from './verify-apk-16k.mjs';
import { execFileSync } from 'node:child_process';

test('parseElfLoadAlignments handles readelf -lW single-line 16KB and 4KB outputs', () => {
  const sample16k = [
    'Program Headers:',
    '  Type           Offset   VirtAddr           PhysAddr           FileSiz  MemSiz   Flg Align',
    '  LOAD           0x000000 0x0000000000000000 0x0000000000000000 0x123400 0x123400 R E 0x4000',
    '  LOAD           0x124000 0x0000000000124000 0x0000000000124000 0x008000 0x00a000 RW  0x10000',
  ].join('\n');
  assert.deepEqual(parseElfLoadAlignments(sample16k), [0x4000, 0x10000]);
  assert.equal(evaluateSoAlignment('lib/arm64-v8a/liba.so', sample16k).ok, true);

  const sampleMixed = [
    '  LOAD           0x000000 0x0000000000000000 0x0000000000000000 0x100000 0x100000 R E 0x4000',
    '  LOAD           0x101000 0x0000000000101000 0x0000000000101000 0x004000 0x005000 RW  0x1000',
  ].join('\n');
  const res = evaluateSoAlignment('lib/arm64-v8a/libonnxruntime.so', sampleMixed);
  assert.equal(res.ok, false);
  assert.equal(res.minFound, 0x1000);
});

test('parseElfLoadAlignments handles wrapped readelf -l two-line and llvm-objdump -p outputs', () => {
  const wrapped = [
    '  LOAD           0x0000000000000000 0x0000000000000000 0x0000000000000000',
    '                 0x000000000009a120 0x000000000009a120  R E    0x4000',
    '  LOAD           0x000000000009c000 0x000000000009c000 0x000000000009c000',
    '                 0x0000000000001000 0x0000000000002000  RW     0x4000',
  ].join('\n');
  assert.deepEqual(parseElfLoadAlignments(wrapped), [0x4000, 0x4000]);
  assert.equal(evaluateSoAlignment('lib/arm64-v8a/libmaktabatuna_llama.so', wrapped).ok, true);

  const objdump16k = '    LOAD off    0x0000000000000000 vaddr 0x0000000000000000 align 2**14';
  const objdump4k = '    LOAD off    0x0000000000000000 vaddr 0x0000000000000000 align 2**12';
  assert.equal(evaluateSoAlignment('lib/arm64-v8a/ok.so', objdump16k).ok, true);
  assert.equal(evaluateSoAlignment('lib/arm64-v8a/bad.so', objdump4k).ok, false);
  assert.equal(evaluateSoAlignment('lib/arm64-v8a/empty.so', '').ok, false);
});

test('validateApkEntries enforces all TTS/OCR/llama assets and catches leaked forbidden files', () => {
  const full = [
    ...REQUIRED_APK_ENTRIES,
    'lib/arm64-v8a/libonnxruntime.so',
    'lib/arm64-v8a/libonnxruntime4j_jni.so',
  ];
  const ok = validateApkEntries(full);
  assert.equal(ok.ok, true);
  assert.equal(ok.missing.length, 0);
  assert.equal(ok.forbidden.length, 0);
  assert.equal(ok.native64Libs.length, 3);

  const bad = validateApkEntries([
    ...full.filter((e) => e !== 'assets/ocr/waraqa-v1/v1-int8.onnx'),
    'assets/public/n1.zip',
    'assets/maktabatuna-release.jks',
    'assets/model.gguf',
  ]);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.missing, ['assets/ocr/waraqa-v1/v1-int8.onnx']);
  assert.equal(bad.forbidden.length, 3);
});

test('parseUnzipVerboseSizes & checkExpectedSizes catch truncated CATT/OCR models inside APK', () => {
  const unzipOut = [
    'Archive:  app-release.apk',
    '  Length      Date    Time    Name',
    '---------  ---------- -----   ----',
    '  8523776  2026-12-23 18:21   assets/public/maktabatuna/tts/catt/encoder.onnx',
    ' 52699358  2026-12-23 18:21   assets/public/maktabatuna/tts/catt/decoder.onnx',
    '---------                     -------',
    ' 61223134                     2 files',
  ].join('\n');
  const map = parseUnzipVerboseSizes(unzipOut);
  assert.equal(map.get('assets/public/maktabatuna/tts/catt/encoder.onnx'), 8523776);
  const errs = checkExpectedSizes(map, {
    'assets/public/maktabatuna/tts/catt/encoder.onnx': 40049261,
    'assets/public/maktabatuna/tts/catt/decoder.onnx': 52699358,
    'assets/ocr/waraqa-v1/lines.onnx': 4826590,
  });
  assert.equal(errs.length, 2);
  assert.match(errs[0], /SIZE_MISMATCH.*encoder\.onnx/);
  assert.match(errs[1], /MISSING.*lines\.onnx/);
});

test('parseElfLoadAlignments parses real system readelf -lW output', () => {
  const out = execFileSync('readelf', ['-lW', '/bin/ls'], { encoding: 'utf8' });
  const aligns = parseElfLoadAlignments(out);
  assert.ok(aligns.length >= 2, 'Expected at least 2 LOAD segments in /bin/ls');
  assert.ok(aligns.every((v) => v >= 0x1000 && (v & (v - 1)) === 0));
});

test('parseElfMachine & isMachineMatchingAbi enforce exact ARM64 vs x86_64 architecture', () => {
  const hdrArm = 'ELF Header:\n  Machine:                           AArch64\n';
  const hdrX86 = 'ELF Header:\n  Machine:                           Advanced Micro Devices X86-64\n';
  assert.equal(parseElfMachine(hdrArm), 'AArch64');
  assert.equal(isMachineMatchingAbi('lib/arm64-v8a/libmaktabatuna_llama.so', 'AArch64'), true);
  assert.equal(isMachineMatchingAbi('lib/arm64-v8a/libmaktabatuna_llama.so', 'Advanced Micro Devices X86-64'), false);
  assert.equal(isMachineMatchingAbi('lib/x86_64/libmaktabatuna_llama.so', parseElfMachine(hdrX86)), true);
  assert.equal(isMachineMatchingAbi('lib/x86_64/libmaktabatuna_llama.so', 'AArch64'), false);

  const realHdr = execFileSync('readelf', ['-h', '/bin/ls'], { encoding: 'utf8' });
  assert.ok(parseElfMachine(realHdr).length > 0);
});

test('checkReleaseHardening blocks x86_64 leak, debuggable flag, and test DocumentsProvider', () => {
  assert.deepEqual(checkReleaseHardening(['lib/arm64-v8a/libmaktabatuna_llama.so'], 'package: name=\'com.maktabatuna.app\''), []);
  const bad = checkReleaseHardening(
    ['lib/arm64-v8a/liba.so', 'lib/x86_64/libmaktabatuna_llama.so', 'com/maktabatuna/app/TestDocumentsProvider.class'],
    'package: name=\'com.maktabatuna.app\'\napplication-debuggable'
  );
  assert.equal(bad.length, 3);
  assert.match(bad[0], /TEST_ABI_LEAKED_INTO_RELEASE/);
  assert.match(bad[1], /RELEASE_IS_DEBUGGABLE/);
  assert.match(bad[2], /TEST_PROVIDER_LEAKED_INTO_RELEASE/);
});
