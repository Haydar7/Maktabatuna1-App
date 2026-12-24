/* =====================================================================
   مكتبتنا — جسر Android الهجين (Capacitor + Kotlin SAF / Export / Print / Media3)
   طبقة محول رقيقة ومقيّدة أمنياً:
   - تعمل فقط داخل بيئة Android الأصلية (Capacitor / AndroidBridge).
   - تبقى خاملة تماماً في متصفح الويب دون أي أثر جانبي على الوظائف أو التصميم.
   - تقرأ الكتب الخارجية تدريجياً (Lazy Range Reading) من موقعها الأصلي عبر SAF
     دون نسخ الملفات إلى مساحة التطبيق أو تحميل الأرشيفات الكبيرة كاملةً إلى الذاكرة.
   ===================================================================== */
(function (root) {
  'use strict';

  const MAX_READ_RANGE_BYTES = 4 * 1024 * 1024; // 4 MB max per native bridge IPC slice
  const MAX_BASE64_EXPORT_CHUNK = 2 * 1024 * 1024; // 2 MB per write chunk
  const MIN_RECOMMENDED_WEBVIEW_MAJOR = 91;

  function getCapacitor() {
    try {
      return root && root.Capacitor ? root.Capacitor : null;
    } catch (_) {
      return null;
    }
  }

  function getPlugin(name) {
    const cap = getCapacitor();
    if (!cap) return null;
    if (cap.Plugins && cap.Plugins[name]) return cap.Plugins[name];
    if (typeof cap.registerPlugin === 'function') {
      try { return cap.registerPlugin(name); } catch (_) { return null; }
    }
    return null;
  }

  function isNative() {
    const cap = getCapacitor();
    if (cap && typeof cap.isNativePlatform === 'function') {
      try {
        if (cap.isNativePlatform()) {
          const plat = typeof cap.getPlatform === 'function' ? cap.getPlatform() : '';
          return !plat || plat === 'android' || plat === 'ios';
        }
      } catch (_) {}
    }
    return !!(root && root.AndroidBridge && typeof root.AndroidBridge.isNative === 'function' && root.AndroidBridge.isNative());
  }

  function isAndroidNative() {
    if (!isNative()) return false;
    const cap = getCapacitor();
    if (cap && typeof cap.getPlatform === 'function') {
      try { return cap.getPlatform() === 'android'; } catch (_) {}
    }
    return !!(typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || ''));
  }

  /* ---------- دوال تحقق أمنية نقية (مختبرة بوحدة اختبار مستقلة) ---------- */

  function isSafeContentUri(uri) {
    if (typeof uri !== 'string') return false;
    const s = uri.trim();
    if (!s || s.length > 2048) return false;
    if (s.includes('\0') || s.includes('\r') || s.includes('\n')) return false;
    if (!/^content:\/\/[a-zA-Z0-9._-]+(\/.*)?$/.test(s)) return false;
    // Block suspicious traversal segments even inside content URIs
    const decoded = (() => { try { return decodeURIComponent(s); } catch (_) { return s; } })();
    if (/(?:^|\/)\.\.(?:\/|$)/.test(decoded)) return false;
    return true;
  }

  function isSafeExternalUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return false;
    const s = rawUrl.trim();
    if (!s || s.length > 2048 || s.includes('\0')) return false;
    try {
      const parsed = new URL(s);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch (_) {
      return false;
    }
  }

  function sanitizeFilename(name, fallback) {
    const fb = fallback || 'maktabatuna-export';
    if (typeof name !== 'string') return fb;
    const cleaned = name
      .replace(/[\x00-\x1f\x7f]/g, '')
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\.\.+/g, '.')
      .replace(/^\.+/, '')
      .trim()
      .slice(0, 120);
    return cleaned || fb;
  }

  function parseWebViewMajor(ua) {
    if (typeof ua !== 'string') return 0;
    const m = ua.match(/Chrome\/(\d+)/i) || ua.match(/Version\/\d+\.\d+.*AppleWebKit.*Chrome\/(\d+)/i);
    return m ? Number(m[1]) || 0 : 0;
  }

  function isWebViewSupported(major) {
    if (!major || major <= 0) return true; // unknown desktop/non-chromium env
    return major >= MIN_RECOMMENDED_WEBVIEW_MAJOR;
  }

  /* ---------- تحويل Base64 <-> Uint8Array بدون تعليق الخيط الرئيسي ---------- */

  function bytesToBase64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const step = 0x8000;
    let bin = '';
    for (let i = 0; i < u8.length; i += step) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, Math.min(u8.length, i + step)));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    if (!b64) return new Uint8Array(0);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* ---------- ملف/مقطع كسول فوق SAF (Lazy Range File/Blob) ---------- */

  function clampSlice(start, end, totalSize) {
    const size = Math.max(0, Number(totalSize) || 0);
    let s = start === undefined ? 0 : Number(start);
    let e = end === undefined ? size : Number(end);
    if (!Number.isFinite(s)) s = 0;
    if (!Number.isFinite(e)) e = size;
    if (s < 0) s = Math.max(size + s, 0);
    if (e < 0) e = Math.max(size + e, 0);
    s = Math.min(Math.max(0, Math.floor(s)), size);
    e = Math.min(Math.max(s, Math.floor(e)), size);
    return { start: s, end: e, length: e - s };
  }

  async function readRangeChunked(uri, start, length, readerFn) {
    if (!isSafeContentUri(uri)) throw new Error('URI غير مسموح به أمنياً');
    const baseStart = Math.max(0, Math.floor(Number(start) || 0));
    const len = Math.max(0, Math.floor(Number(length) || 0));
    if (len === 0) return new Uint8Array(0);
    const read = readerFn || defaultSafReadRange;
    if (len <= MAX_READ_RANGE_BYTES) {
      return read(uri, baseStart, len);
    }
    const out = new Uint8Array(len);
    let offset = 0;
    while (offset < len) {
      const take = Math.min(MAX_READ_RANGE_BYTES, len - offset);
      const part = await read(uri, baseStart + offset, take);
      if (!part || !part.byteLength) break;
      out.set(part.subarray(0, Math.min(part.byteLength, len - offset)), offset);
      offset += part.byteLength;
      if (part.byteLength < take) break;
    }
    return offset === len ? out : out.subarray(0, offset);
  }

  function withTimeout(promise, ms, label) {
    const limit = Number(ms) || 0;
    if (limit <= 0) return promise;
    let timer = null;
    return Promise.race([
      promise.finally(() => { if (timer) clearTimeout(timer); }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label || 'انتهت مهلة العملية الأصلية')), limit);
      }),
    ]);
  }

  async function defaultSafReadRange(uri, offset, length) {
    const plugin = getPlugin('MaktabatunaSAF');
    if (!plugin || typeof plugin.readRange !== 'function') {
      throw new Error('إضافة MaktabatunaSAF غير متاحة');
    }
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const safeLength = Math.max(0, Math.floor(Number(length) || 0));
    const res = await withTimeout(
      plugin.readRange({ uri, offset: safeOffset, length: safeLength }),
      20000,
      'انتهت مهلة قراءة المقطع من الملف الخارجي'
    );
    return base64ToBytes(res && res.data ? res.data : '');
  }

  class SafLazyBlob {
    constructor(uri, totalSize, start, end, mimeType, readerFn) {
      this._uri = uri;
      this._totalSize = Math.max(0, Number(totalSize) || 0);
      this._start = start;
      this._end = end;
      this._readerFn = readerFn || null;
      this.size = Math.max(0, end - start);
      this.type = mimeType || 'application/octet-stream';
    }
    slice(start, end, contentType) {
      const rel = clampSlice(start, end, this.size);
      return new SafLazyBlob(
        this._uri,
        this._totalSize,
        this._start + rel.start,
        this._start + rel.end,
        contentType || this.type,
        this._readerFn
      );
    }
    async arrayBuffer() {
      const bytes = await readRangeChunked(this._uri, this._start, this.size, this._readerFn);
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }
    async text() {
      const buf = await this.arrayBuffer();
      return new TextDecoder('utf-8').decode(buf);
    }
    stream() {
      const self = this;
      let cursor = 0;
      return new ReadableStream({
        async pull(controller) {
          if (cursor >= self.size) {
            controller.close();
            return;
          }
          const take = Math.min(256 * 1024, self.size - cursor);
          try {
            const chunk = await readRangeChunked(self._uri, self._start + cursor, take, self._readerFn);
            if (!chunk || chunk.byteLength === 0) {
              controller.close();
              return;
            }
            cursor += chunk.byteLength;
            controller.enqueue(chunk);
          } catch (err) {
            controller.error(err);
          }
        }
      });
    }
  }

  class SafLazyFile extends SafLazyBlob {
    constructor(meta, readerFn) {
      const size = Math.max(0, Number(meta && meta.size) || 0);
      super(meta.uri, size, 0, size, meta.mimeType || 'application/octet-stream', readerFn);
      this.name = String((meta && meta.name) || 'book');
      this.lastModified = Number(meta && meta.lastModified) || 0;
      this.webkitRelativePath = String((meta && meta.relPath) || this.name);
      this.uri = meta.uri;
      this.isSafLazyFile = true;
    }
    toWorkerProxy() {
      return {
        __safProxy: true,
        uri: this._uri,
        name: this.name,
        relPath: this.webkitRelativePath,
        size: this.size,
        lastModified: this.lastModified,
        mimeType: this.type,
      };
    }
  }

  /* ---------- واجهة SAF الأصلية ---------- */

  const saf = {
    isAvailable() {
      const p = getPlugin('MaktabatunaSAF');
      return !!(isAndroidNative() && p && typeof p.pickDirectory === 'function');
    },
    isSafeContentUri,
    createLazyFile(meta, readerFn) {
      if (!meta || !isSafeContentUri(meta.uri)) {
        throw new Error('مرجع الملف الخارجي (URI) غير صالح');
      }
      return new SafLazyFile(meta, readerFn);
    },
    async pickDirectory() {
      const p = getPlugin('MaktabatunaSAF');
      if (!p) throw new Error('إضافة MaktabatunaSAF غير متاحة');
      const res = await p.pickDirectory();
      if (!res || res.cancelled) return null;
      if (!isSafeContentUri(res.uri)) throw new Error('أعاد النظام URI غير صالح');
      return {
        uri: res.uri,
        name: String(res.name || 'مجلد خارجي'),
        persisted: !!res.persisted,
      };
    },
    async pickFiles(options) {
      const p = getPlugin('MaktabatunaSAF');
      if (!p) throw new Error('إضافة MaktabatunaSAF غير متاحة');
      const res = await p.pickFiles({
        multiple: options && options.multiple !== false,
        mimeTypes: (options && Array.isArray(options.mimeTypes)) ? options.mimeTypes : ['*/*'],
      });
      if (!res || res.cancelled || !Array.isArray(res.files)) return [];
      const out = [];
      for (const f of res.files) {
        if (!f || !isSafeContentUri(f.uri)) continue;
        out.push(new SafLazyFile(f));
      }
      return out;
    },
    async listTree(treeUri, options) {
      if (!isSafeContentUri(treeUri)) throw new Error('URI المجلد غير صالح');
      const p = getPlugin('MaktabatunaSAF');
      if (!p) throw new Error('إضافة MaktabatunaSAF غير متاحة');
      const res = await p.listTree({
        uri: treeUri,
        maxDepth: Math.min(8, Math.max(1, Number(options && options.maxDepth) || 6)),
        maxEntries: Math.min(50000, Math.max(100, Number(options && options.maxEntries) || 20000)),
        extensions: (options && Array.isArray(options.extensions)) ? options.extensions : [],
      });
      const raw = (res && Array.isArray(res.files)) ? res.files : [];
      return raw
        .filter((f) => f && isSafeContentUri(f.uri))
        .map((f) => ({
          relPath: String(f.relPath || f.name || ''),
          file: new SafLazyFile(f),
          uri: f.uri,
          name: String(f.name || ''),
          size: Number(f.size) || 0,
          lastModified: Number(f.lastModified) || 0,
        }));
    },
    async stat(uri) {
      if (!isSafeContentUri(uri)) return { exists: false, reason: 'INVALID_URI' };
      const p = getPlugin('MaktabatunaSAF');
      if (!p) return { exists: false, reason: 'PLUGIN_MISSING' };
      try {
        return await withTimeout(p.stat({ uri }), 8000, 'STAT_TIMEOUT');
      } catch (e) {
        return { exists: false, reason: (e && e.message) || 'STAT_FAILED' };
      }
    },
    async checkPermission(uri) {
      if (!isSafeContentUri(uri)) return { granted: false, exists: false };
      const p = getPlugin('MaktabatunaSAF');
      if (!p) return { granted: false, exists: false };
      try {
        const res = await withTimeout(p.checkPermission({ uri }), 8000, 'CHECK_TIMEOUT');
        return { granted: !!(res && res.granted), exists: !!(res && res.exists) };
      } catch (_) {
        return { granted: false, exists: false };
      }
    },
    async releasePermission(uri) {
      if (!isSafeContentUri(uri)) return false;
      const p = getPlugin('MaktabatunaSAF');
      if (!p || typeof p.releasePermission !== 'function') return false;
      try {
        const res = await p.releasePermission({ uri });
        return !!(res && res.released);
      } catch (_) {
        return false;
      }
    },
    async consumePendingExternalFile() {
      const p = getPlugin('MaktabatunaSAF');
      if (!isAndroidNative() || !p || typeof p.consumePendingExternalFile !== 'function') {
        return null;
      }
      try {
        const res = await withTimeout(p.consumePendingExternalFile(), 8000, 'EXT_FILE_TIMEOUT');
        if (!res || !res.pending || !res.file || !isSafeContentUri(res.file.uri)) return null;
        return new SafLazyFile(res.file);
      } catch (_) {
        return null;
      }
    },
    onExternalFile(handler) {
      if (typeof handler !== 'function' || typeof window === 'undefined') return () => {};
      const listener = async () => {
        const file = await saf.consumePendingExternalFile();
        if (file) {
          try { handler(file); } catch (_) {}
        }
      };
      window.addEventListener('maktabatuna:external-file', listener);
      return () => {
        try { window.removeEventListener('maktabatuna:external-file', listener); } catch (_) {}
      };
    },
  };

  /* ---------- التصدير والحفظ والمشاركة ---------- */

  const files = {
    async saveBlob(blob, rawName, mimeType) {
      const p = getPlugin('MaktabatunaExport');
      if (!p || !isAndroidNative()) return { handled: false };
      const filename = sanitizeFilename(rawName, 'maktabatuna-export');
      const mime = mimeType || (blob && blob.type) || 'application/octet-stream';
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (bytes.byteLength <= MAX_BASE64_EXPORT_CHUNK && typeof p.saveFile === 'function') {
        const res = await p.saveFile({
          filename,
          mimeType: mime,
          data: bytesToBase64(bytes),
        });
        return { handled: true, cancelled: !!(res && res.cancelled), uri: res && res.uri };
      }
      if (typeof p.beginSaveFile === 'function') {
        const start = await p.beginSaveFile({ filename, mimeType: mime });
        if (!start || start.cancelled || !start.token) {
          return { handled: true, cancelled: true };
        }
        try {
          for (let off = 0; off < bytes.byteLength; off += MAX_BASE64_EXPORT_CHUNK) {
            const slice = bytes.subarray(off, Math.min(bytes.byteLength, off + MAX_BASE64_EXPORT_CHUNK));
            await p.writeSaveChunk({ token: start.token, data: bytesToBase64(slice) });
          }
          const done = await p.finishSaveFile({ token: start.token });
          return { handled: true, cancelled: false, uri: done && done.uri };
        } catch (err) {
          try { await p.abortSaveFile({ token: start.token }); } catch (_) {}
          throw err;
        }
      }
      return { handled: false };
    },
    async shareText(title, text) {
      const p = getPlugin('MaktabatunaExport');
      if (!p || !isAndroidNative()) return { handled: false };
      await p.shareText({
        title: String(title || 'مكتبتنا').slice(0, 140),
        text: String(text || ''),
      });
      return { handled: true };
    },
    async shareBlob(blob, rawName, title, mimeType) {
      const p = getPlugin('MaktabatunaExport');
      if (!p || !isAndroidNative() || typeof p.shareFile !== 'function') return { handled: false };
      const filename = sanitizeFilename(rawName, 'quote.png');
      const mime = mimeType || (blob && blob.type) || 'application/octet-stream';
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await p.shareFile({
        title: String(title || 'مكتبتنا').slice(0, 140),
        filename,
        mimeType: mime,
        data: bytesToBase64(bytes),
      });
      return { handled: true };
    },
  };

  /* ---------- الطباعة الأصلية ---------- */

  const print = {
    async printCurrentPage(jobTitle) {
      const p = getPlugin('MaktabatunaPrint');
      if (!p || !isAndroidNative()) return { handled: false };
      await p.printCurrentPage({ title: sanitizeFilename(jobTitle || 'مكتبتنا', 'maktabatuna') });
      return { handled: true };
    },
  };

  /* ---------- الشاشة والجهاز ---------- */

  const screen = {
    async setKeepScreenOn(enabled) {
      const p = getPlugin('MaktabatunaDevice');
      if (!p || !isAndroidNative()) return false;
      try {
        await p.setKeepScreenOn({ enabled: !!enabled });
        return true;
      } catch (_) {
        return false;
      }
    },
    async openExternalUrl(url) {
      if (!isSafeExternalUrl(url)) return false;
      const p = getPlugin('MaktabatunaDevice');
      if (!p || !isAndroidNative()) return false;
      try {
        await p.openExternalUrl({ url });
        return true;
      } catch (_) {
        return false;
      }
    },
    async getRuntimeInfo() {
      const p = getPlugin('MaktabatunaDevice');
      const fallbackMajor = parseWebViewMajor(typeof navigator !== 'undefined' ? navigator.userAgent : '');
      if (!p || !isAndroidNative()) {
        return {
          native: false,
          webViewMajor: fallbackMajor,
          webViewSupported: isWebViewSupported(fallbackMajor),
        };
      }
      try {
        const info = await p.getRuntimeInfo();
        const major = Number(info && info.webViewMajor) || fallbackMajor;
        return { ...info, native: true, webViewMajor: major, webViewSupported: isWebViewSupported(major) };
      } catch (_) {
        return { native: true, webViewMajor: fallbackMajor, webViewSupported: isWebViewSupported(fallbackMajor) };
      }
    },
  };

  /* ---------- خدمة القارئ الصوتي في الخلفية (Media3 Foreground Service) ---------- */

  const tts = {
    _subscribed: false,
    _lastSig: '',
    syncMediaState(payload) {
      const p = getPlugin('MaktabatunaTTS');
      if (!p || !isAndroidNative()) return;
      try {
        const st = payload || {};
        const next = {
          playing: !!st.playing,
          paused: !!st.paused,
          title: String(st.title || 'مكتبتنا — قارئ صوتي').slice(0, 140),
          subtitle: String(st.subtitle || '').slice(0, 180),
          position: Number(st.index) || 0,
          total: Number(st.total) || 0,
        };
        const sig = `${next.playing ? 1 : 0}|${next.paused ? 1 : 0}|${next.position}|${next.total}|${next.title}|${next.subtitle}`;
        if (sig === this._lastSig) return;
        this._lastSig = sig;
        p.updatePlaybackState(next).catch(() => {});
      } catch (_) {}
    },
    stopService() {
      this._lastSig = '';
      const p = getPlugin('MaktabatunaTTS');
      if (!p || !isAndroidNative()) return;
      try { p.stopService().catch(() => {}); } catch (_) {}
    },
    handleMediaAction(action) {
      const player = root.MaktabatunaTTSPlayer;
      if (!player) return false;
      const snap = typeof player.getSnapshot === 'function' ? player.getSnapshot() : {};
      switch (action) {
        case 'play':
          if (snap.status === 'paused' && typeof player.resume === 'function') player.resume();
          else if (typeof player.play === 'function') player.play();
          return true;
        case 'pause':
          if (typeof player.pause === 'function') player.pause();
          return true;
        case 'toggle':
          if (snap.status === 'playing' || snap.status === 'loading') player.pause?.();
          else if (snap.status === 'paused') player.resume?.();
          else player.play?.();
          return true;
        case 'next':
          player.next?.();
          return true;
        case 'prev':
          player.prev?.();
          return true;
        case 'stop':
          player.stop?.();
          return true;
        default:
          return false;
      }
    },
  };

  /* ---------- نافذة تأكيد الخروج المتوافقة مع هوية مكتبتنا ---------- */

  const EXIT_DIALOG_ID = 'mktExitDialog';
  let lastBackTs = 0;

  function ensureExitDialog() {
    if (typeof document === 'undefined') return null;
    let dlg = document.getElementById(EXIT_DIALOG_ID);
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = EXIT_DIALOG_ID;
    dlg.className = 'mkt-exit-dlg';
    dlg.setAttribute('dir', 'rtl');
    dlg.setAttribute('aria-labelledby', 'mktExitTitle');

    const title = document.createElement('h2');
    title.id = 'mktExitTitle';
    title.className = 'mkt-exit-title';
    title.textContent = 'هل تريد الخروج من التطبيق؟';

    const desc = document.createElement('p');
    desc.className = 'mkt-exit-desc';
    desc.textContent = 'ستبقى جميع كتبك وعلاماتك ومواضع القراءة محفوظة بأمان.';

    const actions = document.createElement('div');
    actions.className = 'mkt-exit-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'ghost mkt-exit-cancel';
    cancelBtn.textContent = 'إلغاء';
    cancelBtn.addEventListener('click', () => {
      try { dlg.close('cancel'); } catch (_) { dlg.removeAttribute('open'); }
    });

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'mkt-exit-confirm';
    confirmBtn.textContent = 'نعم، خروج';
    confirmBtn.addEventListener('click', () => {
      try { dlg.close('exit'); } catch (_) { dlg.removeAttribute('open'); }
      exitApp();
    });

    actions.appendChild(confirmBtn);
    actions.appendChild(cancelBtn);
    dlg.appendChild(title);
    dlg.appendChild(desc);
    dlg.appendChild(actions);

    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) {
        try { dlg.close('cancel'); } catch (_) { dlg.removeAttribute('open'); }
      }
    });
    document.body.appendChild(dlg);
    return dlg;
  }

  function showExitDialog() {
    const dlg = ensureExitDialog();
    if (!dlg) return false;
    if (dlg.open) return true; // Guard against duplicate opening
    try {
      dlg.showModal();
    } catch (_) {
      dlg.setAttribute('open', '');
    }
    try {
      dlg.querySelector('.mkt-exit-cancel')?.focus?.();
    } catch (_) {}
    return true;
  }

  function exitApp() {
    const device = getPlugin('MaktabatunaDevice');
    if (device && typeof device.exitApp === 'function') {
      device.exitApp().catch(() => {
        const appPlugin = getPlugin('App');
        if (appPlugin && typeof appPlugin.exitApp === 'function') {
          appPlugin.exitApp().catch(() => {});
        }
      });
      return true;
    }
    const appPlugin = getPlugin('App');
    if (appPlugin && typeof appPlugin.exitApp === 'function') {
      appPlugin.exitApp().catch(() => {});
      return true;
    }
    return false;
  }

  /* ---------- منطق أولوية زر الرجوع في Android (مصدر حقيقة موحد) ---------- */

  function computeBackAction(state) {
    if (!state) return 'show_exit_confirm';
    if (state.exitDialogOpen) return 'close_exit_dialog';
    if (state.dialogOpen) return 'close_dialog';
    if (state.bookMenuOpen) return 'close_book_menu';
    if (state.selectMenuOpen) return 'close_select_menu';
    if (state.bookTocModalOpen) return 'close_book_toc_modal';
    if (state.advSheetOpen) return 'close_adv_sheet';
    if (state.drawToolbarOpen) return 'close_draw';
    if (state.footnoteSheetOpen) return 'close_footnote';
    if (state.ttsPanelOpen || state.readerSettingsOpen) return 'close_reader_sheet';
    if (state.toolsOpen) return 'close_tools';
    if (state.selectionBarOpen) return 'close_selection';
    if (state.tocDrawerOpen) return 'close_toc';
    if (state.readingBook) return 'exit_reader';
    if (state.activeTab && state.activeTab !== 'home') return 'go_home';
    return 'show_exit_confirm';
  }

  const back = {
    computeBackAction,
    showExitDialog,
    exitApp,
    handleBackPress() {
      const now = Date.now();
      if (now - lastBackTs < 140) return true; // Prevent double-tap race/crash
      lastBackTs = now;
      try {
        const exitDlg = document.getElementById(EXIT_DIALOG_ID);
        const anyDlg = document.querySelector('dialog[open]');
        const bookMenu = document.querySelector('.book-menu-pop.is-open');
        const selMenu = document.querySelector('#albSelectMenu.on');
        const bookTocModal = document.querySelector('#bookTocModal.on');
        const libView = document.getElementById('v-library');
        const advOpen = !!(libView && libView.classList.contains('adv'));
        const drawOn = document.body.classList.contains('alb-draw-mode') || document.body.classList.contains('draw-mode');
        const fnSheet = document.querySelector('#fnSheet.on, .fn-sheet.on, .fn-sheet.open, #footnoteSheet[aria-hidden="false"]');
        const rsOpen = !!document.querySelector('#rs.on, #rs.open');
        const ttsPanel = !!document.querySelector('#ttsPanel.open, .tts-sheet.open');
        const toolsOpen = !!document.querySelector('#tools.on, #more.on');
        const selBar = document.getElementById('selbar');
        const tocOpen = document.body.classList.contains('toc');
        const readingBook = document.body.classList.contains('reading-book');
        const activeSection = document.querySelector('section.view.on');
        const activeTab = activeSection ? activeSection.id.replace(/^v-/, '') : 'home';

        const action = computeBackAction({
          exitDialogOpen: !!(exitDlg && exitDlg.open),
          dialogOpen: !!(anyDlg && anyDlg !== exitDlg),
          bookMenuOpen: !!bookMenu,
          selectMenuOpen: !!selMenu,
          bookTocModalOpen: !!bookTocModal,
          advSheetOpen: advOpen,
          drawToolbarOpen: drawOn,
          footnoteSheetOpen: !!fnSheet,
          ttsPanelOpen: ttsPanel,
          readerSettingsOpen: rsOpen,
          toolsOpen,
          selectionBarOpen: !!(selBar && selBar.classList.contains('on')),
          tocDrawerOpen: tocOpen,
          readingBook,
          activeTab,
        });

        switch (action) {
          case 'close_exit_dialog':
            try { exitDlg.close('cancel'); } catch (_) { exitDlg.removeAttribute('open'); }
            return true;
          case 'close_dialog':
            try { anyDlg.close('cancel'); } catch (_) { anyDlg.removeAttribute('open'); }
            return true;
          case 'close_book_menu':
            if (typeof root.__closeBookMenu === 'function') root.__closeBookMenu();
            else bookMenu.classList.remove('is-open');
            return true;
          case 'close_select_menu':
            if (typeof root.__closeSelectMenu === 'function') root.__closeSelectMenu();
            else selMenu.classList.remove('on');
            return true;
          case 'close_book_toc_modal':
            if (typeof root.closeBookTocSheet === 'function') root.closeBookTocSheet();
            else bookTocModal.classList.remove('on');
            return true;
          case 'close_adv_sheet': {
            const advClose = document.querySelector('#advClose, #libFilterBtn[aria-expanded="true"]');
            if (advClose && typeof advClose.click === 'function') advClose.click();
            else libView?.classList.remove('adv');
            return true;
          }
          case 'close_draw':
            if (root.MaktabatunaDraw?.close) root.MaktabatunaDraw.close();
            else if (root.MaktabatunaDraw?.setActive) root.MaktabatunaDraw.setActive(false);
            else document.body.classList.remove('alb-draw-mode', 'draw-mode');
            return true;
          case 'close_footnote':
            root.MaktabatunaFootnotes?.closeSheet?.();
            return true;
          case 'close_reader_sheet':
            if (typeof root.openRS === 'function') root.openRS(0);
            root.MaktabatunaTTSUI?.close?.();
            return true;
          case 'close_tools':
            document.getElementById('tools')?.classList.remove('on');
            document.getElementById('more')?.classList.remove('on');
            root.syncOverlayState?.();
            return true;
          case 'close_selection':
            selBar?.classList.remove('on', 'is-floating');
            try { root.getSelection?.()?.removeAllRanges?.(); } catch (_) {}
            return true;
          case 'close_toc':
            document.body.classList.remove('toc');
            root.syncOverlayState?.();
            return true;
          case 'exit_reader': {
            const ctx = root.MaktabatunaNav?.getReturnContext?.();
            const target = ctx ? (ctx.tab === 'readerHub' ? 'reader' : ctx.tab) : 'library';
            if (typeof root.showTab === 'function') root.showTab(target);
            root.MaktabatunaNav?.restoreReturnContext?.();
            return true;
          }
          case 'go_home':
            if (typeof root.showTab === 'function') root.showTab('home');
            return true;
          case 'show_exit_confirm':
          default:
            return showExitDialog();
        }
      } catch (_) {
        return false;
      }
    },
  };

  /* ---------- مستمعات دورة حياة Android الآمنة (بدون تكرار مستمع الرجوع) ---------- */

  function installLifecycleListeners() {
    if (typeof window === 'undefined' || !isAndroidNative()) return;
    if (root.__mktAndroidLifecycleInstalled) return;
    root.__mktAndroidLifecycleInstalled = true;
    document.documentElement.classList.add('maktabatuna-android');

    // Sync system status/nav bar colors dynamically on boot AND every theme switch
    const syncThemeColor = () => {
      try {
        const meta = document.querySelector('meta[name="theme-color"]');
        const bg = meta ? meta.getAttribute('content') : '#f3f0e7';
        const isDark =
          document.documentElement.dataset.theme === 'dark' ||
          document.body.classList.contains('dark') ||
          document.body.dataset.theme === 'dark';
        const device = getPlugin('MaktabatunaDevice');
        if (device && typeof device.setSystemBarTheme === 'function') {
          device.setSystemBarTheme({ color: bg || '#f3f0e7', dark: isDark }).catch(() => {});
        }
      } catch (_) {}
    };
    let themeObserver = null;
    const attachBodyObserver = () => {
      if (themeObserver && document.body) {
        try {
          themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'class'] });
        } catch (_) {}
      }
    };
    window.addEventListener('DOMContentLoaded', () => {
      attachBodyObserver();
      syncThemeColor();
    }, { once: true });
    if (typeof MutationObserver === 'function') {
      themeObserver = new MutationObserver(syncThemeColor);
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
      attachBodyObserver();
    }

    // NOTE: Back button is owned exclusively by MainActivity.kt OnBackPressedCallback
    // which invokes window.MaktabatunaAndroidBridge.back.handleBackPress().
    // We intentionally do NOT register a duplicate Capacitor App 'backButton' listener.

    // Forward native Media3 playback commands back to existing TTS player
    const ttsPlugin = getPlugin('MaktabatunaTTS');
    if (ttsPlugin && typeof ttsPlugin.addListener === 'function' && !tts._subscribed) {
      tts._subscribed = true;
      try {
        ttsPlugin.addListener('mediaAction', (ev) => {
          if (ev && ev.action) tts.handleMediaAction(ev.action);
        });
      } catch (_) {}
    }

    // Handle native low-memory signal without harming IndexedDB or active playback
    window.addEventListener('maktabatuna:low-memory', (ev) => {
      try {
        if (typeof root.MaktabatunaTTSPlayer?.trimMemory === 'function') {
          root.MaktabatunaTTSPlayer.trimMemory({
            aggressive: true,
            level: ev?.detail?.level || 'critical',
          }).catch(() => {});
        } else {
          root.MaktabatunaTTSPlayer?.clearAudioCache?.();
        }
      } catch (_) {}
      try { root.MaktabatunaPlatform?.trimMemory?.(); } catch (_) {}
      try { root.MaktabatunaLocalAI?.onLowMemory?.(ev?.detail?.level || 'critical'); } catch (_) {}
    });

    // Global external link interceptor: keep WebView restricted to localhost
    document.addEventListener('click', (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      const href = a.getAttribute('href') || '';
      if (/^https?:\/\//i.test(href) && !href.startsWith(location.origin)) {
        e.preventDefault();
        screen.openExternalUrl(href);
      }
    }, true);
  }

  /* ---------- محول جسر OCR الأصلي (واجهة رقيقة فوق MaktabatunaOCR) ---------- */

  const ocr = {
    _subscribed: false,
    _handlers: new Set(),
    isAvailable() {
      const p = isAndroidNative() ? getPlugin('MaktabatunaOCR') : null;
      return !!(p && typeof p.getStatus === 'function');
    },
    _plugin() {
      return isAndroidNative() ? getPlugin('MaktabatunaOCR') : null;
    },
    async _call(method, args, timeoutMs = 15000) {
      const p = this._plugin();
      if (!p || typeof p[method] !== 'function') {
        throw new Error('OCR_NATIVE_UNAVAILABLE');
      }
      return withTimeout(p[method](args || {}), timeoutMs, `ocr.${method}`);
    },
    subscribe(handler) {
      if (typeof handler !== 'function') return () => {};
      this._handlers.add(handler);
      const p = this._plugin();
      if (p && typeof p.addListener === 'function' && !this._subscribed) {
        this._subscribed = true;
        ['ocrProgress', 'ocrPageReady', 'ocrStateChanged'].forEach((evName) => {
          try {
            p.addListener(evName, (payload) => {
              this._handlers.forEach((fn) => {
                try { fn(evName, payload); } catch (_) {}
              });
            });
          } catch (_) {}
        });
      }
      return () => { this._handlers.delete(handler); };
    },
    getStatus: () => ocr._call('getStatus', {}, 8000),
    getModelInfo: () => ocr._call('getModelInfo', {}, 8000),
    updateConfig: (cfg) => ocr._call('updateConfig', cfg, 8000),
    inspectSource: (args) => ocr._call('inspectSource', args, 20000),
    enqueuePages: (args) => ocr._call('enqueuePages', args, 15000),
    unsubscribe: (args) => ocr._call('unsubscribe', args, 8000),
    getPageResult: (args) => ocr._call('getPageResult', args, 10000),
    getBookSummary: (args) => ocr._call('getBookSummary', args, 10000),
    search: (args) => ocr._call('search', args, 10000),
    saveUserEdit: (args) => ocr._call('saveUserEdit', args, 10000),
    pause: () => ocr._call('pause', {}, 5000),
    resume: () => ocr._call('resume', {}, 5000),
    cancelBook: (args) => ocr._call('cancelBook', args, 8000),
    reprocessPages: (args) => ocr._call('reprocessPages', args, 15000),
    exportBook: (args) => ocr._call('exportBook', args, 30000),
    getStorageStats: () => ocr._call('getStorageStats', {}, 10000),
    clearBookResults: (args) => ocr._call('clearBookResults', args, 15000),
    clearAllResults: () => ocr._call('clearAllResults', {}, 20000),
    retryFailedJobs: () => ocr._call('retryFailedJobs', {}, 15000),
    cancelLowPriority: () => ocr._call('cancelLowPriority', {}, 10000),
    getDiagnostics: () => ocr._call('getDiagnostics', {}, 10000),
    drainEvents: (sinceSeq) => ocr._call('drainEvents', { sinceSeq: Number(sinceSeq) || 0 }, 8000),
    renderPagePreview: (args) => ocr._call('renderPagePreview', args, 20000),
  };

  /* ---------- محول جسر الذكاء الاصطناعي المحلي (واجهة رقيقة فوق MaktabatunaLlama) ---------- */

  const llama = {
    _subscribed: false,
    _handlers: new Set(),
    isAvailable() {
      const p = isAndroidNative() ? getPlugin('MaktabatunaLlama') : null;
      return !!(p && typeof p.getStatus === 'function');
    },
    _plugin() {
      return isAndroidNative() ? getPlugin('MaktabatunaLlama') : null;
    },
    async _call(method, args, timeoutMs = 20000) {
      const p = this._plugin();
      if (!p || typeof p[method] !== 'function') {
        throw new Error('LLAMA_NATIVE_UNAVAILABLE');
      }
      return withTimeout(p[method](args || {}), timeoutMs, `llama.${method}`);
    },
    subscribe(handler) {
      if (typeof handler !== 'function') return () => {};
      this._handlers.add(handler);
      const p = this._plugin();
      if (p && typeof p.addListener === 'function' && !this._subscribed) {
        this._subscribed = true;
        ['llamaToken', 'llamaStateChanged', 'llamaImportProgress'].forEach((evName) => {
          try {
            p.addListener(evName, (payload) => {
              this._handlers.forEach((fn) => {
                try { fn(evName, payload); } catch (_) {}
              });
            });
          } catch (_) {}
        });
      }
      return () => { this._handlers.delete(handler); };
    },
    getStatus: () => llama._call('getStatus', {}, 8000),
    getCapabilities: () => llama._call('getCapabilities', {}, 8000),
    listModels: () => llama._call('listModels', {}, 10000),
    pickAndImportModel: () => llama._call('pickAndImportModel', {}, 1800000),
    importModelUri: (uri) => {
      if (!isSafeContentUri(uri)) return Promise.reject(new Error('INVALID_CONTENT_URI'));
      return llama._call('importModelUri', { uri }, 1800000);
    },
    cancelImport: () => llama._call('cancelImport', {}, 5000),
    setDefaultModel: (modelId) => llama._call('setDefaultModel', { modelId }, 8000),
    renameModel: (modelId, displayName) => llama._call('renameModel', { modelId, displayName }, 8000),
    verifyModel: (modelId, fullSha256) => llama._call('verifyModel', { modelId, fullSha256: Boolean(fullSha256) }, 60000),
    deleteModel: (modelId) => llama._call('deleteModel', { modelId }, 15000),
    updateConfig: (cfg) => llama._call('updateConfig', cfg || {}, 8000),
    loadModel: (modelId) => llama._call('loadModel', { modelId: modelId || '' }, 120000),
    unloadModel: () => llama._call('unloadModel', {}, 15000),
    clearMemory: () => llama._call('clearMemory', {}, 8000),
    cancelGeneration: () => llama._call('cancelGeneration', {}, 5000),
    generate: (args) => llama._call('generate', args || {}, 300000),
  };

  const api = {
    isNative,
    isAndroidNative,
    isSafeContentUri,
    isSafeExternalUrl,
    sanitizeFilename,
    parseWebViewMajor,
    isWebViewSupported,
    withTimeout,
    clampSlice,
    bytesToBase64,
    base64ToBytes,
    readRangeChunked,
    computeBackAction,
    SafLazyBlob,
    SafLazyFile,
    saf,
    files,
    print,
    screen,
    tts,
    ocr,
    llama,
    back,
    MAX_READ_RANGE_BYTES,
    MIN_RECOMMENDED_WEBVIEW_MAJOR,
  };

  root.MaktabatunaAndroidBridge = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  // Only install DOM/native listeners inside Android WebView
  if (typeof document !== 'undefined') {
    installLifecycleListeners();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
