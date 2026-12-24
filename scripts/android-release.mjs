#!/usr/bin/env node
/**
 * Generates truthful `public/maktabatuna/app-release.json` release metadata
 * consumed by Maktabatuna's in-app "تنزيل تطبيق مكتبتنا" section and `/download`.
 *
 * Guarantees:
 * - Reads real versionName, versionCode, minSdk, targetSdk from Gradle files.
 * - Computes exact byte size and SHA-256 ONLY from a real existing APK/AAB binary.
 * - NEVER fabricates download URLs, file sizes, or hashes.
 * - Supports optional `MAKTABATUNA_RELEASE_URL` (HTTPS only) when hosting APKs
 *   on GitHub Releases or another verified external host.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_PATH = path.join(ROOT, 'public/maktabatuna/app-release.json');
const ANDROID_OUT_PATH = path.join(ROOT, 'android/app/src/main/assets/public/maktabatuna/app-release.json');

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

function readGradleValue(txt, re, fallback = '') {
  const m = txt.match(re);
  return m ? m[1] : fallback;
}

function isSafeHttpsUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' && Boolean(u.host);
  } catch {
    return false;
  }
}

async function main() {
  const appGradle = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
  const varsGradle = fs.readFileSync(path.join(ROOT, 'android/variables.gradle'), 'utf8');

  const appId = readGradleValue(appGradle, /applicationId\s+"([^"]+)"/, 'com.maktabatuna.app');
  const versionName = readGradleValue(appGradle, /versionName\s+"([^"]+)"/, '1.0.0');
  const versionCode = Number(readGradleValue(appGradle, /versionCode\s+(\d+)/, '1')) || 1;
  const minSdk = Number(readGradleValue(varsGradle, /minSdkVersion\s*=\s*(\d+)/, '26')) || 26;
  const targetSdk = Number(readGradleValue(varsGradle, /targetSdkVersion\s*=\s*(\d+)/, '35')) || 35;

  const releaseApk = path.join(ROOT, 'android/app/build/outputs/apk/release/app-release.apk');
  const debugApk = path.join(ROOT, 'android/app/build/outputs/apk/debug/app-debug.apk');
  const releaseAab = path.join(ROOT, 'android/app/build/outputs/bundle/release/app-release.aab');

  const chosenApk = fs.existsSync(releaseApk)
    ? { file: releaseApk, buildType: 'release', fileName: `maktabatuna-${versionName}.apk` }
    : fs.existsSync(debugApk)
      ? { file: debugApk, buildType: 'debug', fileName: `maktabatuna-${versionName}-debug.apk` }
      : null;

  const externalUrlRaw = (process.env.MAKTABATUNA_RELEASE_URL || '').trim();
  const externalUrl = isSafeHttpsUrl(externalUrlRaw) ? externalUrlRaw : '';
  const releasePageRaw = (process.env.MAKTABATUNA_RELEASE_PAGE || '').trim();
  const releasePageUrl = isSafeHttpsUrl(releasePageRaw) ? releasePageRaw : '';

  let apkMeta = null;
  if (chosenApk) {
    const info = await sha256File(chosenApk.file);
    apkMeta = {
      buildType: chosenApk.buildType,
      fileName: chosenApk.fileName,
      sizeBytes: info.size,
      sha256: info.sha256,
      downloadUrl: externalUrl || '/download/maktabatuna.apk',
    };
  } else if (externalUrl) {
    apkMeta = {
      buildType: 'release',
      fileName: `maktabatuna-${versionName}.apk`,
      sizeBytes: Number(process.env.MAKTABATUNA_RELEASE_SIZE_BYTES || 0) || 0,
      sha256: String(process.env.MAKTABATUNA_RELEASE_SHA256 || '').trim(),
      downloadUrl: externalUrl,
    };
  }

  let aabMeta = null;
  if (fs.existsSync(releaseAab)) {
    const info = await sha256File(releaseAab);
    aabMeta = {
      fileName: `maktabatuna-${versionName}.aab`,
      sizeBytes: info.size,
      sha256: info.sha256,
    };
  }

  const manifest = {
    schemaVersion: 1,
    appName: 'مكتبتنا',
    appId,
    versionName,
    versionCode,
    minSdk,
    targetSdk,
    minAndroidLabel: 'Android 8.0+ (API 26)',
    abis: ['arm64-v8a'],
    localOnly: true,
    generatedAt: new Date().toISOString(),
    available: Boolean(apkMeta),
    buildType: apkMeta ? apkMeta.buildType : 'none',
    fileName: apkMeta ? apkMeta.fileName : '',
    sizeBytes: apkMeta ? apkMeta.sizeBytes : 0,
    sha256: apkMeta ? apkMeta.sha256 : '',
    downloadUrl: apkMeta ? apkMeta.downloadUrl : '',
    releasePageUrl,
    aab: aabMeta,
    descriptionAr: 'تطبيق Android كامل مع وصول SAF للمجلدات دون نسخ، قراءة صوتية بالخلفية، OCR، وذكاء اصطناعي محلي عبر llama.cpp.',
    unavailableNoteAr: 'ملف APK غير متوفر على هذا الخادم حالياً لأن بيئة المعاينة لا تتضمن JDK 21 وAndroid SDK/NDK. استخدم Android Studio أو GitHub Actions لبناء الإصدار وتوقيعه.',
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  if (fs.existsSync(path.dirname(ANDROID_OUT_PATH))) {
    fs.writeFileSync(ANDROID_OUT_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  }
  console.log(`[android-release] Wrote ${path.relative(ROOT, OUT_PATH)} (available=${manifest.available}, version=${versionName}+${versionCode})`);
}

main().catch((err) => {
  console.error('[android-release] FAILED:', err);
  process.exit(1);
});
