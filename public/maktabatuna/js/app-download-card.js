/**
 * Maktabatuna — Honest In-App Android Download & Installed Runtime Card
 * Strictly Local-Only / Safe DOM APIs (zero innerHTML, zero eval, zero fake links).
 */
(function () {
  'use strict';

  var ACCORDION_ID = 'appDownloadAccordion';
  var TOGGLE_ID = 'appDownloadToggle';
  var BODY_ID = 'appDownloadBody';
  var ROOT_ID = 'appDownloadRoot';
  var HOME_ENTRY_ID = 'mkaHomeDownloadEntry';
  var CHUNK_SIZE = 8 * 1024 * 1024;

  var DEFAULT_META = {
    appName: 'مكتبتنا',
    appId: 'com.maktabatuna.app',
    versionName: '1.0.0',
    versionCode: 1,
    minSdk: 26,
    targetSdk: 35,
    minAndroidLabel: 'Android 8.0+ (API 26)',
    abis: ['arm64-v8a'],
    available: false,
    buildType: 'none',
    fileName: '',
    sizeBytes: 0,
    sha256: '',
    downloadUrl: '',
    releasePageUrl: '',
    unavailableNoteAr:
      'لا توجد حزمة APK مبنية على هذا الخادم حالياً. يمكنك البناء والتوقيع محلياً عبر Android Studio أو عبر مسار GitHub Actions المرفق بالمشروع.'
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function fmtBytes(bytes) {
    var n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return 'غير محدد';
    var mb = n / (1024 * 1024);
    if (mb >= 1) return mb.toFixed(1) + ' MB';
    return Math.round(n / 1024) + ' KB';
  }

  function isSafeDownloadUrl(raw) {
    if (!raw || typeof raw !== 'string') return false;
    var trimmed = raw.trim();
    if (!trimmed) return false;
    if (trimmed.indexOf('/download/') === 0) return true;
    try {
      var u = new URL(trimmed, window.location.origin);
      return u.protocol === 'https:';
    } catch (_e) {
      return false;
    }
  }

  function isAndroidNative() {
    var br = window.MaktabatunaAndroidBridge;
    return Boolean(br && typeof br.isAndroidNative === 'function' && br.isAndroidNative());
  }

  function makeKv(label, value) {
    var box = el('div', 'mka-dl-kv');
    box.appendChild(el('span', 'mka-dl-k', label));
    var val = el('span', 'mka-dl-v', value);
    if (/^[A-Za-z0-9._:+/\-\s]+$/.test(String(value))) {
      val.setAttribute('dir', 'ltr');
      val.style.textAlign = 'right';
    }
    box.appendChild(val);
    return box;
  }

  function makeSvgIcon(pathD) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS(ns, 'path');
    p.setAttribute('d', pathD);
    svg.appendChild(p);
    return svg;
  }

  function fetchWithTimeout(url, options, timeoutMs) {
    var ms = timeoutMs || 2500;
    var hasAbort = typeof AbortController === 'function';
    var controller = hasAbort ? new AbortController() : null;
    var timer = null;
    var opts = Object.assign({ cache: 'no-store' }, options || {});
    if (controller) opts.signal = controller.signal;

    var timeoutPromise = new Promise(function (_resolve, reject) {
      timer = window.setTimeout(function () {
        if (controller) {
          try { controller.abort(); } catch (_e) {}
        }
        reject(new Error('timeout'));
      }, ms);
    });

    return Promise.race([fetch(url, opts), timeoutPromise]).then(
      function (res) {
        if (timer) window.clearTimeout(timer);
        return res;
      },
      function (err) {
        if (timer) window.clearTimeout(timer);
        throw err;
      }
    );
  }

  function fetchJsonQuiet(url, timeoutMs) {
    return fetchWithTimeout(url, { method: 'GET' }, timeoutMs || 2500)
      .then(function (res) {
        if (!res || !res.ok) return null;
        var ct = String(res.headers.get('content-type') || '').toLowerCase();
        if (ct.indexOf('json') === -1) return null;
        return res.text().then(function (txt) {
          if (!txt) return null;
          try {
            var parsed = JSON.parse(txt);
            return parsed && typeof parsed === 'object' ? parsed : null;
          } catch (_e) {
            return null;
          }
        });
      })
      .catch(function () {
        return null;
      });
  }

  function probeLocalApk(timeoutMs) {
    return fetchWithTimeout('/download/maktabatuna.apk', { method: 'HEAD' }, timeoutMs || 2500)
      .then(function (res) {
        if (!res || !res.ok) return null;
        var ct = String(res.headers.get('content-type') || '').toLowerCase();
        var len = parseInt(res.headers.get('content-length') || '0', 10);
        if (ct.indexOf('android.package-archive') !== -1 && len > 0) {
          return { sizeBytes: len, downloadUrl: '/download/maktabatuna.apk' };
        }
        return null;
      })
      .catch(function () {
        return null;
      });
  }

  function renderNativeInfo(root) {
    clearNode(root);
    var wrap = el('div', 'mka-dl-wrap');

    var head = el('div', 'mka-dl-head');
    var tg = el('div', 'mka-dl-title-group');
    var ico = el('span', 'mka-dl-icon');
    ico.appendChild(makeSvgIcon('M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm5 16h.01'));
    tg.appendChild(ico);
    var tx = el('div');
    tx.appendChild(el('h3', 'mka-dl-title', 'تطبيق مكتبتنا مثبّت على هذا الجهاز'));
    tx.appendChild(el('p', 'mka-dl-sub', 'تعمل الآن داخل حزمة Android الأصلية بوضع Local-Only الكامل.'));
    tg.appendChild(tx);
    head.appendChild(tg);
    head.appendChild(el('span', 'mka-dl-status is-native', 'متصل بالبيئة الأصلية'));
    wrap.appendChild(head);

    var grid = el('div', 'mka-dl-grid');
    wrap.appendChild(grid);

    var note = el('div', 'mka-dl-note is-ok', 'جميع الكتب والملفات والملاحظات والفهارس والذكاء الاصطناعي المحلي تعمل مباشرة على جهازك دون إرسال بيانات لأي خادم.');
    wrap.appendChild(note);

    root.appendChild(wrap);

    var br = window.MaktabatunaAndroidBridge;
    if (br && br.device && typeof br.device.getRuntimeInfo === 'function') {
      br.device
        .getRuntimeInfo()
        .then(function (info) {
          clearNode(grid);
          if (!info) return;
          grid.appendChild(makeKv('معرّف الحزمة', info.applicationId || DEFAULT_META.appId));
          grid.appendChild(makeKv('الإصدار', (info.versionName || '1.0.0') + ' (' + (info.versionCode || 1) + ')'));
          grid.appendChild(makeKv('إصدار Android', 'API ' + (info.sdkInt || '?') + (info.release ? ' · ' + info.release : '')));
          grid.appendChild(makeKv('الذاكرة (RAM)', info.totalRamBytes ? fmtBytes(info.totalRamBytes) : 'غير متاح'));
          grid.appendChild(makeKv('محرك llama.cpp', info.llamaNativeEnabled ? 'مدمج (Native JNI)' : 'غير مضمّن في هذه النسخة'));
          if (Array.isArray(info.supportedAbis) && info.supportedAbis.length) {
            grid.appendChild(makeKv('المعماريات', info.supportedAbis.slice(0, 3).join(', ')));
          }
        })
        .catch(function () {
          clearNode(grid);
          grid.appendChild(makeKv('معرّف الحزمة', DEFAULT_META.appId));
          grid.appendChild(makeKv('الوضع', 'Android Native'));
        });
    } else {
      grid.appendChild(makeKv('معرّف الحزمة', DEFAULT_META.appId));
      grid.appendChild(makeKv('الإصدار', DEFAULT_META.versionName));
    }
  }

  function startChunkedDownload(url, fileName, totalSize, btn, barWrap, barFill, progTxt) {
    if (!url || !totalSize || totalSize <= 0) return;
    btn.disabled = true;
    barWrap.classList.add('is-on');
    barFill.style.width = '0%';
    progTxt.textContent = 'جارٍ تجهيز التنزيل…';

    var chunks = [];
    var received = 0;

    function nextChunk() {
      if (received >= totalSize) {
        if (received !== totalSize) {
          throw new Error('حجم غير مطابق');
        }
        var blob = new Blob(chunks, { type: 'application/vnd.android.package-archive' });
        chunks.length = 0;
        var objUrl = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = objUrl;
        a.download = fileName || 'maktabatuna.apk';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(function () {
          URL.revokeObjectURL(objUrl);
        }, 60000);
        progTxt.textContent = 'اكتمل التنزيل! افتح الملف من قائمة التنزيلات لتثبيت مكتبتنا.';
        btn.disabled = false;
        return Promise.resolve();
      }
      var end = Math.min(received + CHUNK_SIZE - 1, totalSize - 1);
      return fetch(url, {
        headers: { Range: 'bytes=' + received + '-' + end },
        cache: 'no-store'
      })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.arrayBuffer();
        })
        .then(function (buf) {
          if (!buf || buf.byteLength === 0) throw new Error('حزمة فارغة');
          chunks.push(buf);
          received += buf.byteLength;
          var pct = Math.min(100, Math.round((received / totalSize) * 100));
          barFill.style.width = pct + '%';
          progTxt.textContent =
            'تم تنزيل ' + fmtBytes(received) + ' من ' + fmtBytes(totalSize) + ' (' + pct + '%)';
          return nextChunk();
        });
    }

    nextChunk().catch(function (err) {
      progTxt.textContent =
        'تعذر التنزيل المجزأ (' + (err && err.message ? err.message : 'خطأ') + '). استخدم الرابط المباشر.';
      btn.disabled = false;
    });
  }

  function renderWebDownload(root, meta, opts) {
    if (!root) return;
    var options = opts || {};
    var isChecking = Boolean(options.checking);
    var safeMeta = meta && typeof meta === 'object' ? Object.assign({}, DEFAULT_META, meta) : Object.assign({}, DEFAULT_META);
    meta = safeMeta;

    clearNode(root);
    var wrap = el('div', 'mka-dl-wrap');
    var ready = Boolean(!isChecking && meta.available && isSafeDownloadUrl(meta.downloadUrl));
    var isLocal = ready && meta.downloadUrl.indexOf('/download/') === 0;
    var buildLabel = isChecking
      ? 'جارٍ الفحص…'
      : meta.buildType === 'release'
        ? 'Release (إصدار رسمي)'
        : meta.buildType === 'debug'
          ? 'Debug (تجريبي)'
          : 'غير مبني حالياً';

    var head = el('div', 'mka-dl-head');
    var tg = el('div', 'mka-dl-title-group');
    var ico = el('span', 'mka-dl-icon');
    ico.appendChild(makeSvgIcon('M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2'));
    tg.appendChild(ico);
    var tx = el('div');
    tx.appendChild(el('h3', 'mka-dl-title', 'تنزيل تطبيق مكتبتنا لنظام Android'));
    tx.appendChild(
      el(
        'p',
        'mka-dl-sub',
        'وصول مباشر لمجلدات SAF دون نسخ، قراءة صوتية بالخلفية، OCR، وذكاء اصطناعي محلي (llama.cpp).'
      )
    );
    tg.appendChild(tx);
    head.appendChild(tg);
    head.appendChild(
      el(
        'span',
        'mka-dl-status ' + (ready ? 'is-ready' : 'is-missing'),
        isChecking ? 'جارٍ التحقق…' : ready ? 'جاهز للتنزيل' : 'غير متوفر على هذا الخادم'
      )
    );
    wrap.appendChild(head);

    var grid = el('div', 'mka-dl-grid');
    grid.appendChild(makeKv('معرّف الحزمة', meta.appId || DEFAULT_META.appId));
    grid.appendChild(makeKv('الإصدار', (meta.versionName || '1.0.0') + ' (build ' + (meta.versionCode || 1) + ')'));
    grid.appendChild(makeKv('النوع', buildLabel));
    grid.appendChild(makeKv('الحجم', meta.sizeBytes > 0 ? fmtBytes(meta.sizeBytes) : 'غير متاح'));
    grid.appendChild(makeKv('التوافق', meta.minAndroidLabel || 'Android 8.0+ (API 26)'));
    grid.appendChild(makeKv('المعمارية', Array.isArray(meta.abis) && meta.abis.length ? meta.abis.join(', ') : 'arm64-v8a'));
    wrap.appendChild(grid);

    if (ready) {
      var actions = el('div', 'mka-dl-actions');
      var progWrap = el('div', 'mka-dl-progress');
      var progFill = el('i');
      progWrap.appendChild(progFill);
      var progTxt = el('div', 'mka-dl-prog-txt');

      if (isLocal && meta.sizeBytes > 0) {
        var btn = el(
          'button',
          'mka-dl-btn-primary',
          'تنزيل تطبيق مكتبتنا (' + fmtBytes(meta.sizeBytes) + ')'
        );
        btn.type = 'button';
        btn.addEventListener('click', function () {
          startChunkedDownload(
            meta.downloadUrl,
            meta.fileName || 'maktabatuna.apk',
            meta.sizeBytes,
            btn,
            progWrap,
            progFill,
            progTxt
          );
        });
        actions.appendChild(btn);

        var alt = el('a', 'mka-dl-btn-sec', 'رابط مباشر بديل');
        alt.href = meta.downloadUrl;
        alt.setAttribute('download', meta.fileName || 'maktabatuna.apk');
        actions.appendChild(alt);
      } else {
        var ext = el('a', 'mka-dl-btn-primary', 'تنزيل تطبيق مكتبتنا (APK)');
        ext.href = meta.downloadUrl;
        ext.rel = 'noopener noreferrer';
        ext.setAttribute('download', meta.fileName || 'maktabatuna.apk');
        actions.appendChild(ext);
      }

      if (isLocal) {
        var dlPage = el('a', 'mka-dl-btn-sec', 'صفحة التنزيل المستقلة');
        dlPage.href = '/download';
        actions.appendChild(dlPage);
      }

      wrap.appendChild(actions);
      wrap.appendChild(progWrap);
      wrap.appendChild(progTxt);

      if (meta.sha256) {
        wrap.appendChild(el('div', 'mka-dl-hash', 'SHA-256: ' + meta.sha256));
      }

      var steps = el('ol', 'mka-dl-steps');
      steps.appendChild(el('li', '', 'افتح ملف APK بعد اكتمال التنزيل على هاتف Android.'));
      steps.appendChild(el('li', '', 'اسمح بالتثبيت من «مصادر غير معروفة» عند ظهور رسالة النظام.'));
      steps.appendChild(el('li', '', 'أكمل التثبيت وافتح «مكتبتنا»؛ ويمكنك ربط مجلد كتبك أو استيراد نموذج GGUF لاحقاً.'));
      wrap.appendChild(steps);
    } else {
      var warn = el(
        'div',
        'mka-dl-note is-warn',
        meta.unavailableNoteAr || DEFAULT_META.unavailableNoteAr
      );
      wrap.appendChild(warn);

      var actionsOff = el('div', 'mka-dl-actions');
      var disabledBtn = el('button', 'mka-dl-btn-primary', 'ملف APK غير متوفر حالياً');
      disabledBtn.type = 'button';
      disabledBtn.disabled = true;
      disabledBtn.setAttribute('aria-disabled', 'true');
      actionsOff.appendChild(disabledBtn);

      if (isSafeDownloadUrl(meta.releasePageUrl)) {
        var rel = el('a', 'mka-dl-btn-sec', 'صفحة الإصدارات');
        rel.href = meta.releasePageUrl;
        rel.rel = 'noopener noreferrer';
        actionsOff.appendChild(rel);
      }

      var recheckBtn = el('button', 'mka-dl-btn-sec', isChecking ? 'جارٍ التحقق…' : 'إعادة فحص التوفر');
      recheckBtn.type = 'button';
      recheckBtn.disabled = isChecking;
      recheckBtn.addEventListener('click', function () {
        loadAndRender(root);
      });
      actionsOff.appendChild(recheckBtn);

      var statusLink = el('a', 'mka-dl-btn-sec', 'فحص حالة التنزيل (/download)');
      statusLink.href = '/download';
      actionsOff.appendChild(statusLink);

      wrap.appendChild(actionsOff);

      var buildSteps = el('ol', 'mka-dl-steps');
      var li1 = el('li');
      li1.appendChild(document.createTextNode('لفحص جاهزية بيئة Android المحلية نفّذ: '));
      li1.appendChild(el('code', '', 'npm run android:doctor'));
      buildSteps.appendChild(li1);

      var li2 = el('li');
      li2.appendChild(document.createTextNode('لبناء نسخة موقّعة تلقائياً عبر GitHub Actions: ادفع المستودع وأضف أسرار التوقيع ثم أنشئ وسماً مثل '));
      li2.appendChild(el('code', '', 'v1.0.0'));
      buildSteps.appendChild(li2);

      var li3 = el('li');
      li3.appendChild(document.createTextNode('أو افتح المجلد '));
      li3.appendChild(el('code', '', 'android/'));
      li3.appendChild(document.createTextNode(' في Android Studio مع JDK 21 وNDK r28 لإنتاج APK/AAB.'));
      buildSteps.appendChild(li3);

      wrap.appendChild(buildSteps);
    }

    root.appendChild(wrap);
  }

  var activeCheckId = 0;

  function applyResolvedMeta(root, meta) {
    try {
      renderWebDownload(root, meta, { checking: false });
      updateHomeEntry(meta);
    } catch (_err) {
      try {
        renderWebDownload(root, DEFAULT_META, { checking: false });
        updateHomeEntry(DEFAULT_META);
      } catch (_e2) {}
    }
  }

  function loadAndRender(root) {
    if (!root) return;
    if (isAndroidNative()) {
      try {
        renderNativeInfo(root);
      } catch (_e) {
        applyResolvedMeta(root, DEFAULT_META);
      }
      return;
    }

    var checkId = ++activeCheckId;
    try {
      renderWebDownload(root, DEFAULT_META, { checking: true });
    } catch (_e) {}

    if (window.location && window.location.protocol === 'file:') {
      applyResolvedMeta(root, DEFAULT_META);
      return;
    }

    // Hard safety net: never leave the card in checking state even if network stalls
    var fallbackTimer = window.setTimeout(function () {
      if (checkId === activeCheckId) {
        applyResolvedMeta(root, DEFAULT_META);
      }
    }, 3200);

    Promise.all([
      fetchJsonQuiet('/download/manifest.json', 2500),
      fetchJsonQuiet('./maktabatuna/app-release.json', 2500)
    ])
      .then(function (results) {
        if (checkId !== activeCheckId) return;
        window.clearTimeout(fallbackTimer);
        var devManifest = results[0];
        var staticManifest = results[1];
        var merged = Object.assign({}, DEFAULT_META, staticManifest || {}, devManifest || {});

        if (devManifest && devManifest.available === false) {
          applyResolvedMeta(root, merged);
          return;
        }

        if (merged.available && merged.downloadUrl === '/download/maktabatuna.apk') {
          return probeLocalApk(2500).then(function (localProbe) {
            if (checkId !== activeCheckId) return;
            if (!localProbe) {
              merged.available = false;
              merged.sizeBytes = 0;
              merged.downloadUrl = '';
            } else {
              merged.sizeBytes = merged.sizeBytes || localProbe.sizeBytes;
            }
            applyResolvedMeta(root, merged);
          });
        }

        applyResolvedMeta(root, merged);
      })
      .catch(function () {
        if (checkId !== activeCheckId) return;
        window.clearTimeout(fallbackTimer);
        applyResolvedMeta(root, DEFAULT_META);
      });
  }

  function updateHomeEntry(meta) {
    var entry = document.getElementById(HOME_ENTRY_ID);
    if (!entry) return;
    var sub = entry.querySelector('.mka-dl-home-entry-sub');
    if (!sub) return;
    if (isAndroidNative()) {
      sub.textContent = 'تعمل الآن على تطبيق Android الأصلي — اضغط لعرض معلومات الإصدار.';
    } else if (meta && meta.available && isSafeDownloadUrl(meta.downloadUrl)) {
      sub.textContent =
        'الإصدار ' + (meta.versionName || '1.0.0') + ' جاهز للتنزيل (' + fmtBytes(meta.sizeBytes) + ').';
    } else {
      sub.textContent = 'الإصدار ' + (meta && meta.versionName ? meta.versionName : '1.0.0') + ' — حالة البناء ومتطلبات Android Studio.';
    }
  }

  function openDownloadAccordion() {
    var tabBtn = document.querySelector('.tabs button[data-tab="index"]');
    if (tabBtn) tabBtn.click();
    window.setTimeout(function () {
      var acc = document.getElementById(ACCORDION_ID);
      var toggle = document.getElementById(TOGGLE_ID);
      if (acc && toggle) {
        acc.classList.add('is-open');
        toggle.setAttribute('aria-expanded', 'true');
        loadAndRender(document.getElementById(ROOT_ID));
        acc.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
  }

  function mountAccordion() {
    var sec = document.getElementById('v-index');
    if (!sec || document.getElementById(ACCORDION_ID)) return;

    var acc = el('div', 'card alb-stats-accordion');
    acc.id = ACCORDION_ID;
    acc.style.marginTop = '12px';

    var toggle = el('button', 'alb-stats-toggle');
    toggle.type = 'button';
    toggle.id = TOGGLE_ID;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', BODY_ID);

    var labelSpan = el(
      'span',
      '',
      isAndroidNative()
        ? '٧. معلومات تطبيق مكتبتنا (Android)'
        : '٧. تنزيل تطبيق مكتبتنا (Android)'
    );
    toggle.appendChild(labelSpan);

    var chev = makeSvgIcon('M6 9l6 6 6-6');
    chev.setAttribute('class', 'alb-stats-chev');
    chev.setAttribute('width', '20');
    chev.setAttribute('height', '20');
    chev.setAttribute('stroke-width', '2.2');
    toggle.appendChild(chev);

    var body = el('div', 'alb-stats-body');
    body.id = BODY_ID;
    var inner = el('div', 'alb-stats-inner');
    var root = el('div', 'small', 'جارٍ التحقق من حالة إصدار التطبيق…');
    root.id = ROOT_ID;
    inner.appendChild(root);
    body.appendChild(inner);

    acc.appendChild(toggle);
    acc.appendChild(body);
    var anchor = document.getElementById('localAiSettingsAccordion');
    if (anchor && anchor.parentNode === sec) {
      sec.insertBefore(acc, anchor.nextSibling);
    } else {
      sec.appendChild(acc);
    }

    var loadedOnce = false;
    toggle.addEventListener('click', function () {
      var open = acc.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open && !loadedOnce) {
        loadedOnce = true;
        loadAndRender(root);
      }
    });

    // Pre-fetch metadata quietly so home entry stays accurate
    loadedOnce = true;
    loadAndRender(root);
  }

  function mountHomeEntry() {
    var homeSec = document.getElementById('v-home');
    if (!homeSec || document.getElementById(HOME_ENTRY_ID)) return;
    if (isAndroidNative()) return;

    var bar = el('div', 'mka-dl-home-entry');
    bar.id = HOME_ENTRY_ID;
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'تنزيل تطبيق مكتبتنا');

    var metaWrap = el('div', 'mka-dl-home-entry-meta');
    metaWrap.appendChild(el('span', 'mka-dl-home-entry-title', 'تنزيل تطبيق مكتبتنا (Android)'));
    metaWrap.appendChild(el('span', 'mka-dl-home-entry-sub', 'جارٍ التحقق من توفر حزمة APK…'));
    bar.appendChild(metaWrap);

    var goBtn = el('button', 'mka-dl-btn-sec', 'عرض حالة التنزيل');
    goBtn.type = 'button';
    goBtn.addEventListener('click', openDownloadAccordion);
    bar.appendChild(goBtn);

    homeSec.appendChild(bar);
  }

  function init() {
    mountAccordion();
    mountHomeEntry();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.MaktabatunaAppDownload = {
    open: openDownloadAccordion,
    refresh: function () {
      loadAndRender(document.getElementById(ROOT_ID));
    }
  };
})();
