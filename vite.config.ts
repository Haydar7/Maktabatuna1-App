import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      // Streams the built release APK (preferred) or debug APK directly from android/app/build/outputs/apk/
      // without duplicating the large binary inside public/.
      {
        name: 'serve-maktabatuna-apk',
        apply: 'serve',
        configureServer(server) {
          const releaseApkPath = path.resolve(
            __dirname,
            'android/app/build/outputs/apk/release/app-release.apk',
          );
          const debugApkPath = path.resolve(
            __dirname,
            'android/app/build/outputs/apk/debug/app-debug.apk',
          );
          const manifestPath = path.resolve(
            __dirname,
            'public/maktabatuna/app-release.json',
          );
          const apkRoute = '/download/maktabatuna.apk';
          const manifestRoute = '/download/manifest.json';
          const pageRoute = '/download';

          const resolveApk = () => {
            if (fs.existsSync(releaseApkPath)) {
              return { path: releaseApkPath, buildType: 'release', downloadName: 'maktabatuna-release.apk' };
            }
            if (fs.existsSync(debugApkPath)) {
              return { path: debugApkPath, buildType: 'debug', downloadName: 'maktabatuna-debug.apk' };
            }
            return null;
          };

          server.middlewares.use((req, res, next) => {
            const rawUrl = (req.url || '/').split('?')[0];
            const found = resolveApk();

            if (rawUrl === manifestRoute) {
              let meta: Record<string, unknown> = {
                appName: 'مكتبتنا',
                appId: 'com.maktabatuna.app',
                versionName: '1.0.0',
                versionCode: 1,
                available: false,
                buildType: 'none',
                sizeBytes: 0,
                downloadUrl: '',
              };
              if (fs.existsSync(manifestPath)) {
                try {
                  meta = { ...meta, ...JSON.parse(fs.readFileSync(manifestPath, 'utf8')) };
                } catch {}
              }
              if (found) {
                const st = fs.statSync(found.path);
                meta = {
                  ...meta,
                  available: true,
                  buildType: found.buildType,
                  fileName: found.downloadName,
                  sizeBytes: st.size,
                  downloadUrl: apkRoute,
                };
              }
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end(JSON.stringify(meta));
              return;
            }

            if (rawUrl === pageRoute || rawUrl === `${pageRoute}/`) {
              const exists = Boolean(found);
              const apkPath = found ? found.path : debugApkPath;
              const downloadName = found ? found.downloadName : 'maktabatuna.apk';
              const buildLabel = found && found.buildType === 'release' ? 'Release (موقّع)' : 'Debug';
              const totalBytes = exists ? fs.statSync(apkPath).size : 0;
              const sizeMb = exists
                ? (totalBytes / (1024 * 1024)).toFixed(1)
                : '0';
              const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>تنزيل تطبيق مكتبتنا (APK)</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f1ecdf;color:#2c241b;font-family:system-ui,-apple-system,sans-serif;padding:24px;box-sizing:border-box}
    main{max-width:440px;width:100%;background:#fbf8f1;border:1px solid #d9cfb8;border-radius:20px;padding:28px;box-shadow:0 12px 32px rgba(44,36,27,.08)}
    h1{margin:0 0 8px;font-size:24px}
    p{margin:0 0 18px;line-height:1.7;color:#5a4d3c;font-size:15px}
    button.btn,a.btn{display:block;width:100%;box-sizing:border-box;text-align:center;background:#0f4c45;color:#fff;text-decoration:none;font-weight:700;padding:14px 18px;border:0;border-radius:12px;font-size:16px;cursor:pointer}
    button.btn:hover,a.btn:hover{background:#0b3a35}
    button.btn:disabled{opacity:.65;cursor:wait}
    a.alt{display:block;text-align:center;margin-top:10px;color:#0f4c45;font-size:13px;text-decoration:underline}
    .barWrap{display:none;margin-top:14px;background:#e6dcc7;border-radius:999px;height:12px;overflow:hidden}
    .bar{height:100%;width:0%;background:#0f4c45;transition:width .15s ease}
    .status{margin-top:8px;font-size:13px;color:#4f4335;text-align:center}
    .meta{margin-top:16px;padding:12px;border-radius:10px;background:#f1ecdf;font-size:13px;color:#4f4335;line-height:1.7}
    ol{margin:16px 0 0;padding-right:20px;font-size:14px;line-height:1.8;color:#4f4335}
    .miss{padding:14px;border-radius:12px;background:#fbeaea;color:#7a2323;font-size:14px;line-height:1.7}
    code{font-family:ui-monospace,monospace;font-size:12px;word-break:break-all}
  </style>
</head>
<body>
  <main>
    <h1>تنزيل تطبيق «مكتبتنا»</h1>
    <p>تطبيق Android متكامل مع وصول SAF للمجلدات دون نسخ، قراءة صوتية بالخلفية، OCR، وذكاء اصطناعي محلي عبر llama.cpp.</p>
    ${
      exists
        ? `<button id="dlBtn" class="btn" type="button">تنزيل APK (${sizeMb} MB)</button>
           <div id="barWrap" class="barWrap"><div id="bar" class="bar"></div></div>
           <div id="status" class="status"></div>
           <a class="alt" href="${apkRoute}" download="${downloadName}">تنزيل مباشر (رابط بديل)</a>
           <div class="meta">
             الحزمة: <code>com.maktabatuna.app</code><br />
             الإصدار: <code>1.0.0 (${buildLabel})</code><br />
             الحجم الدقيق: <code>${totalBytes.toLocaleString('en-US')} bytes</code><br />
             التوافق: أندرويد 8.0 فأحدث (API 26–35 · ARM64)
           </div>
           <ol>
             <li>افتح الملف بعد اكتمال التنزيل.</li>
             <li>اسمح بالتثبيت من «مصادر غير معروفة» عند الطلب.</li>
             <li>أكمل التثبيت وافتح «مكتبتنا».</li>
           </ol>
           <script>
             const total = ${totalBytes};
             const chunkSize = 8 * 1024 * 1024;
             const btn = document.getElementById('dlBtn');
             const barWrap = document.getElementById('barWrap');
             const bar = document.getElementById('bar');
             const statusEl = document.getElementById('status');
             btn.addEventListener('click', async () => {
               btn.disabled = true;
               barWrap.style.display = 'block';
               statusEl.textContent = 'جارٍ تجهيز التنزيل...';
               try {
                 const chunks = [];
                 let received = 0;
                 while (received < total) {
                   const end = Math.min(received + chunkSize - 1, total - 1);
                   const res = await fetch('${apkRoute}', {
                     headers: { Range: 'bytes=' + received + '-' + end },
                     cache: 'no-store'
                   });
                   if (!res.ok) throw new Error('HTTP ' + res.status);
                   const buf = await res.arrayBuffer();
                   if (buf.byteLength === 0) throw new Error('Empty chunk');
                   chunks.push(buf);
                   received += buf.byteLength;
                   const pct = Math.min(100, Math.round((received / total) * 100));
                   bar.style.width = pct + '%';
                   statusEl.textContent = 'تم تنزيل ' + (received / (1024 * 1024)).toFixed(1) + ' من ${sizeMb} MB (' + pct + '%)';
                 }
                 if (received !== total) throw new Error('Incomplete size: ' + received);
                 const blob = new Blob(chunks, { type: 'application/vnd.android.package-archive' });
                 chunks.length = 0;
                 const url = URL.createObjectURL(blob);
                 const a = document.createElement('a');
                 a.href = url;
                 a.download = '${downloadName}';
                 document.body.appendChild(a);
                 a.click();
                 a.remove();
                 setTimeout(() => URL.revokeObjectURL(url), 60000);
                 statusEl.textContent = 'اكتمل التنزيل! تحقق من قائمة التنزيلات في جهازك وثبّت الملف.';
               } catch (err) {
                 statusEl.textContent = 'تعذر التنزيل المجزأ (' + (err && err.message ? err.message : 'خطأ') + '). جرّب الرابط البديل أعلاه.';
               } finally {
                 btn.disabled = false;
               }
             });
           </script>`
        : `<div class="miss">ملف APK غير موجود حالياً على هذا الخادم. بيئة المعاينة لا تتضمن JDK 21 وAndroid SDK/NDK. افتح مجلد <code>android/</code> في Android Studio أو شغّل مسار GitHub Actions لبناء حزمة الإصدار وتوقيعها.</div>`
    }
  </main>
</body>
</html>`;
              res.statusCode = exists ? 200 : 404;
              res.setHeader('Content-Type', 'text/html; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.setHeader('X-Content-Type-Options', 'nosniff');
              res.end(html);
              return;
            }

            if (rawUrl !== apkRoute) {
              next();
              return;
            }

            if (req.method !== 'GET' && req.method !== 'HEAD') {
              res.statusCode = 405;
              res.setHeader('Allow', 'GET, HEAD');
              res.end('Method Not Allowed');
              return;
            }

            if (!found) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'text/plain; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end('APK file not found.');
              return;
            }

            const apkPath = found.path;
            const stat = fs.statSync(apkPath);
            const totalSize = stat.size;
            res.setHeader(
              'Content-Type',
              'application/vnd.android.package-archive',
            );
            res.setHeader(
              'Content-Disposition',
              `attachment; filename="${found.downloadName}"`,
            );
            res.setHeader('Accept-Ranges', 'bytes');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');

            const rangeHeader = req.headers.range;
            if (typeof rangeHeader === 'string') {
              const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
              if (!match) {
                res.statusCode = 416;
                res.setHeader('Content-Range', `bytes */${totalSize}`);
                res.end();
                return;
              }
              const startStr = match[1];
              const endStr = match[2];
              let start = startStr === '' ? 0 : Number.parseInt(startStr, 10);
              let end =
                endStr === '' ? totalSize - 1 : Number.parseInt(endStr, 10);
              if (startStr === '' && endStr !== '') {
                const suffix = Number.parseInt(endStr, 10);
                start = Math.max(0, totalSize - suffix);
                end = totalSize - 1;
              }
              if (
                !Number.isFinite(start) ||
                !Number.isFinite(end) ||
                start < 0 ||
                end < start ||
                start >= totalSize
              ) {
                res.statusCode = 416;
                res.setHeader('Content-Range', `bytes */${totalSize}`);
                res.end();
                return;
              }
              end = Math.min(end, totalSize - 1);
              res.statusCode = 206;
              res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
              res.setHeader('Content-Length', String(end - start + 1));
              if (req.method === 'HEAD') {
                res.end();
                return;
              }
              fs.createReadStream(apkPath, {start, end}).pipe(res);
              return;
            }

            res.statusCode = 200;
            res.setHeader('Content-Length', String(totalSize));
            if (req.method === 'HEAD') {
              res.end();
              return;
            }
            fs.createReadStream(apkPath).pipe(res);
          });
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
