/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {useEffect, useState} from 'react';
import {Download, X} from 'lucide-react';

const APK_URL = '/download/maktabatuna.apk';
const MANIFEST_URL = '/download/manifest.json';
const CHUNK_SIZE = 8 * 1024 * 1024;

interface ApkMeta {
  sizeBytes: number;
  versionName: string;
  buildType: string;
  fileName: string;
}

export default function App() {
  const [apkMeta, setApkMeta] = useState<ApkMeta | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');

  useEffect(() => {
    let active = true;
    fetch(MANIFEST_URL, {cache: 'no-store'})
      .then((r) => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : null))
      .catch(() => null)
      .then(async (manifest) => {
        if (!active) return;
        if (manifest && manifest.available === false) return;
        try {
          const res = await fetch(APK_URL, {method: 'HEAD', cache: 'no-store'});
          if (!active || !res.ok) return;
          const type = res.headers.get('content-type') || '';
          const len = Number.parseInt(res.headers.get('content-length') || '0', 10);
          if (type.includes('android.package-archive') && len > 0) {
            setApkMeta({
              sizeBytes: len,
              versionName: typeof manifest?.versionName === 'string' ? manifest.versionName : '1.0.0',
              buildType: typeof manifest?.buildType === 'string' ? manifest.buildType : 'debug',
              fileName: typeof manifest?.fileName === 'string' && manifest.fileName ? manifest.fileName : 'maktabatuna.apk',
            });
          }
        } catch {
          // Ignore when running outside the local dev server.
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleChunkedDownload() {
    if (!apkMeta || downloading) return;
    const apkSize = apkMeta.sizeBytes;
    setDownloading(true);
    setProgress(0);
    setStatus('جارٍ بدء التنزيل...');
    try {
      const chunks: ArrayBuffer[] = [];
      let received = 0;
      while (received < apkSize) {
        const end = Math.min(received + CHUNK_SIZE - 1, apkSize - 1);
        const res = await fetch(APK_URL, {
          headers: {Range: `bytes=${received}-${end}`},
          cache: 'no-store',
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const buf = await res.arrayBuffer();
        if (buf.byteLength === 0) {
          throw new Error('بيانات غير مكتملة');
        }
        chunks.push(buf);
        received += buf.byteLength;
        const pct = Math.min(100, Math.round((received / apkSize) * 100));
        setProgress(pct);
        setStatus(
          `${(received / (1024 * 1024)).toFixed(1)} / ${(apkSize / (1024 * 1024)).toFixed(1)} MB`,
        );
      }
      if (received !== apkSize) {
        throw new Error('اكتمل بحجم غير مطابق');
      }
      const blob = new Blob(chunks, {
        type: 'application/vnd.android.package-archive',
      });
      chunks.length = 0;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = apkMeta.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setStatus('تم حفظ APK في جهازك');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطأ غير معروف';
      setStatus(`تعذر التنزيل (${msg})`);
    } finally {
      setDownloading(false);
    }
  }

  const showBar = apkMeta !== null && !dismissed;
  const apkSize = apkMeta?.sizeBytes ?? 0;
  const buildLabel = apkMeta?.buildType === 'release' ? 'Release' : 'Debug';

  return (
    <div className="fixed inset-0 flex flex-col bg-[#f1ecdf]">
      {showBar && (
        <div
          dir="rtl"
          className="z-50 flex flex-wrap items-center justify-between gap-2 border-b border-[#c9bda2] bg-[#fbf8f1] px-3 py-2 text-[#2c241b] shadow-sm"
        >
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={handleChunkedDownload}
              disabled={downloading}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#0f4c45] px-3.5 py-1.5 text-xs font-bold whitespace-nowrap text-white transition hover:bg-[#0b3a35] disabled:opacity-65"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {downloading
                  ? `جارٍ التنزيل ${progress}%`
                  : `تنزيل تطبيق مكتبتنا v${apkMeta?.versionName} (${(apkSize / (1024 * 1024)).toFixed(1)} MB · ${buildLabel})`}
              </span>
            </button>
            <span
              className={`truncate text-[11px] text-[#5a4d3c] ${
                status ? 'inline' : 'hidden sm:inline'
              }`}
            >
              {status || 'جاهز للتثبيت المباشر على هاتفك'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={APK_URL}
              download={apkMeta?.fileName ?? 'maktabatuna.apk'}
              className="text-[11px] font-medium whitespace-nowrap text-[#0f4c45] underline"
            >
              رابط مباشر
            </a>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="إخفاء شريط التنزيل"
              className="cursor-pointer rounded-md p-1 text-[#6e5d49] transition hover:bg-[#ebe2cf] hover:text-[#2c241b]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {downloading && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e6dcc7]">
              <div
                className="h-full bg-[#0f4c45] transition-all"
                style={{width: `${progress}%`}}
              />
            </div>
          )}
        </div>
      )}
      <iframe
        src="/maktabatuna.modular.html"
        title="مكتبتنا"
        className="w-full flex-1 border-0 bg-[#f1ecdf]"
        allow="fullscreen; clipboard-read; clipboard-write"
      />
    </div>
  );
}
