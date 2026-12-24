#!/usr/bin/env node
/**
 * Truthful end-to-end diagnostic for Maktabatuna Android packaging.
 * Reports exact status of toolchain, Capacitor, llama.cpp, TTS integrity,
 * web-to-Android asset parity, Manifest/Gradle hardening, and APK/AAB outputs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyTtsDir, EXPECTED_TTS_FILES } from './prepare-android-web.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function cmdVersion(bin, args = ['--version']) {
  try {
    return execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim().split(/\r?\n/)[0];
  } catch {
    return null;
  }
}

function walkFiles(dir, base = dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, base, out);
    else if (e.isFile()) out.push(path.relative(base, p).replace(/\\/g, '/'));
  }
  return out;
}

function checkParity() {
  const pubBase = path.join(ROOT, 'public/maktabatuna');
  const andBase = path.join(ROOT, 'android/app/src/main/assets/public/maktabatuna');
  const diffs = [];
  for (const sub of ['css', 'js', 'assets']) {
    const pFiles = new Set(walkFiles(path.join(pubBase, sub)));
    const aFiles = new Set(walkFiles(path.join(andBase, sub)));
    for (const rel of pFiles) {
      if (!aFiles.has(rel)) { diffs.push(`MISSING_IN_ANDROID: ${sub}/${rel}`); continue; }
      const pb = fs.readFileSync(path.join(pubBase, sub, rel));
      const ab = fs.readFileSync(path.join(andBase, sub, rel));
      if (!pb.equals(ab)) diffs.push(`CONTENT_DRIFT: ${sub}/${rel}`);
    }
    for (const rel of aFiles) {
      if (!pFiles.has(rel)) diffs.push(`ORPHAN_IN_ANDROID: ${sub}/${rel}`);
    }
  }
  const pubHtml = path.join(ROOT, 'public/maktabatuna.modular.html');
  const andIdx = path.join(ROOT, 'android/app/src/main/assets/public/index.html');
  const andMod = path.join(ROOT, 'android/app/src/main/assets/public/maktabatuna.modular.html');
  if (!fs.existsSync(andIdx) || !fs.readFileSync(pubHtml).equals(fs.readFileSync(andIdx))) {
    diffs.push('CONTENT_DRIFT: index.html');
  }
  if (!fs.existsSync(andMod) || !fs.readFileSync(pubHtml).equals(fs.readFileSync(andMod))) {
    diffs.push('CONTENT_DRIFT: maktabatuna.modular.html');
  }
  return diffs;
}

function findOutputs() {
  const out = [];
  const candidates = [
    ['release_apk', 'android/app/build/outputs/apk/release/app-release.apk'],
    ['debug_apk', 'android/app/build/outputs/apk/debug/app-debug.apk'],
    ['release_aab', 'android/app/build/outputs/bundle/release/app-release.aab'],
  ];
  for (const [kind, rel] of candidates) {
    const full = path.join(ROOT, rel);
    if (fs.existsSync(full)) {
      out.push({ kind, path: rel, bytes: fs.statSync(full).size });
    }
  }
  return out;
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const capCore = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/@capacitor/core/package.json'), 'utf8')).version;
const manifest = fs.readFileSync(path.join(ROOT, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
const gradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
const llamaCmake = fs.existsSync(path.join(ROOT, 'android/app/src/main/cpp/vendor/llama.cpp/CMakeLists.txt'));
const ttsPubErrs = verifyTtsDir(path.join(ROOT, 'public/maktabatuna/tts'));
const ttsAndErrs = verifyTtsDir(path.join(ROOT, 'android/app/src/main/assets/public/maktabatuna/tts'));
const parityDiffs = checkParity();

const manifestNoComments = manifest.replace(/<!--[\s\S]*?-->/g, '');
const report = {
  environment: {
    node: process.version,
    capacitor: capCore,
    java: cmdVersion('java', ['-version']),
    javac: cmdVersion('javac', ['-version']),
    gradle: cmdVersion('gradle', ['-v']),
    cmake: cmdVersion('cmake', ['--version']),
    adb: cmdVersion('adb', ['version']),
    keytool: cmdVersion('keytool', ['-help']) ? 'present' : null,
    androidHome: process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || null,
    keystorePropsPresent: fs.existsSync(path.join(ROOT, 'android/keystore.properties')),
  },
  project: {
    appId: 'com.maktabatuna.app',
    versionName: (gradle.match(/versionName\s+"([^"]+)"/) || [])[1] || 'unknown',
    versionCode: Number((gradle.match(/versionCode\s+(\d+)/) || [])[1] || 0),
    llamaSourceFetched: llamaCmake,
    buildConfigEnabled: /buildConfig\s+true/.test(gradle),
    page16kUncompressedJni: /useLegacyPackaging\s*=\s*false/.test(gradle) && /max-page-size=16384/.test(gradle),
    manifestExternalViewIntents: /android\.intent\.action\.VIEW/.test(manifestNoComments) && /android:scheme="content"/.test(manifestNoComments),
    manifestCleartextDisabled: /usesCleartextTraffic="false"/.test(manifestNoComments),
    manifestAllowBackupFalse: /allowBackup="false"/.test(manifestNoComments),
    manifestHasManageAllFiles: /MANAGE_EXTERNAL_STORAGE/.test(manifestNoComments),
    webToAndroidParityOk: parityDiffs.length === 0,
    parityDiffs,
    ttsExpectedCount: Object.keys(EXPECTED_TTS_FILES).length,
    ttsPublicErrors: ttsPubErrs,
    ttsAndroidErrors: ttsAndErrs,
    scriptsAvailable: Object.keys(pkg.scripts || {}),
  },
  outputs: findOutputs(),
};

console.log(JSON.stringify(report, null, 2));
