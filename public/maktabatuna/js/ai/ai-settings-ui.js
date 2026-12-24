/*!
 * Maktabatuna Local AI Settings & Personalization Center (`MaktabatunaAiSettingsUI`)
 *
 * Renders the unified Local-Only AI Settings Center inside `#localAiSettingsRoot`
 * using 100% safe DOM APIs (zero innerHTML, zero eval, zero alert/confirm).
 * Never displays unsupported features as ready, and contains zero cloud AI options.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.MaktabatunaAiSettingsUI = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  let activeTab = 'models'; // models | profiles | persona | branches | generation | storage
  let pendingWipe = false;
  let pendingDeleteProfileId = null;
  let renamingProfileId = null;
  let renamingModelId = null;
  let statusFeedback = { text: '', isErr: false };

  const STATE_LABELS_AR = {
    uninitialized: 'غير مهيّأ',
    native_unavailable: 'مكتبة llama.cpp الأصلية غير مجمّعة في هذه النسخة',
    idle: 'خامل (لا يوجد نموذج محمّل)',
    loading: 'جارٍ تحميل النموذج…',
    ready: 'جاهز للاستدلال المحلي',
    generating: 'جارٍ التوليد…',
    paused_thermal: 'متوقف مؤقتاً بسبب حرارة الجهاز',
    paused_memory: 'محرَّر مؤقتاً بسبب ضغط الذاكرة',
    error: 'حدث خطأ',
  };

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.entries(attrs).forEach(([k, v]) => {
        if (v === undefined || v === null) return;
        if (k === 'class') node.className = String(v);
        else if (k === 'type') node.type = String(v);
        else if (k === 'checked') node.checked = Boolean(v);
        else if (k === 'disabled') node.disabled = Boolean(v);
        else if (k === 'selected') node.selected = Boolean(v);
        else if (k === 'hidden') node.hidden = Boolean(v);
        else node.setAttribute(k, String(v));
      });
    }
    if (text !== undefined) node.textContent = String(text);
    return node;
  }

  function makeSelect(labelText, options, currentVal, onChange, disabled) {
    const wrap = el('label', { class: 'lai-field' });
    wrap.appendChild(el('span', null, labelText));
    const sel = el('select', { disabled: Boolean(disabled), 'aria-label': labelText });
    options.forEach(([val, lbl]) => {
      const opt = el('option', { value: String(val), selected: String(currentVal) === String(val) }, lbl);
      sel.appendChild(opt);
    });
    if (onChange) sel.addEventListener('change', () => onChange(sel.value));
    wrap.appendChild(sel);
    return { wrap, sel };
  }

  function makeInput(labelText, attrs, value) {
    const wrap = el('label', { class: 'lai-field' });
    wrap.appendChild(el('span', null, labelText));
    const inp = el('input', { ...(attrs || {}), 'aria-label': labelText });
    if (value !== undefined && value !== null) inp.value = String(value);
    wrap.appendChild(inp);
    return { wrap, inp };
  }

  function makeCheck(labelText, checked, disabled) {
    const wrap = el('label', { class: 'lai-check' });
    const chk = el('input', { type: 'checkbox', checked: Boolean(checked), disabled: Boolean(disabled) });
    wrap.appendChild(chk);
    wrap.appendChild(el('span', null, labelText));
    return { wrap, chk };
  }

  function setFeedback(text, isErr) {
    statusFeedback = { text: String(text || ''), isErr: Boolean(isErr) };
  }

  function getBridge() {
    const b = root.MaktabatunaAndroidBridge && root.MaktabatunaAndroidBridge.llama;
    return (b && typeof b.isAvailable === 'function' && b.isAvailable()) ? b : null;
  }

  async function syncEngineConfigToNative(engineConfig) {
    const br = getBridge();
    if (!br) return;
    try {
      await br.updateConfig({
        contextSize: engineConfig.contextSize,
        kvCacheType: engineConfig.kvCacheType,
        threads: engineConfig.threads,
        idleUnloadMs: engineConfig.idleUnloadSec * 1000,
        yieldOnTtsPlayback: engineConfig.yieldOnTtsPlayback,
      });
    } catch (_) {}
  }

  function downloadJsonFile(filename, dataObj) {
    const json = JSON.stringify(dataObj, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function renderSettingsPanel(targetHost) {
    if (typeof document === 'undefined') return;
    const host = targetHost || document.getElementById('localAiSettingsRoot');
    if (!host) return;
    const core = root.MaktabatunaAiCore;
    const store = root.MaktabatunaAiStore;
    if (!core || !store) {
      host.textContent = 'تعذّر تحميل نواة الذكاء الاصطناعي المحلي.';
      return;
    }

    const settings = await core.loadSettings();
    const activeProfile = core.getActiveProfile(settings);
    const br = getBridge();
    let runtimeStatus = null;
    let nativeModels = [];
    if (br) {
      try { runtimeStatus = await br.getStatus(); } catch (_) {}
      try {
        const res = await br.listModels();
        nativeModels = Array.isArray(res && res.models) ? res.models : [];
      } catch (_) {}
    }
    const webCatalog = await store.listModelCatalog();
    const allModels = br ? nativeModels : webCatalog;
    const activeModel = allModels.find((m) => m.id === (runtimeStatus && runtimeStatus.activeModelId))
      || allModels.find((m) => m.isDefault)
      || allModels[0]
      || null;
    const caps = core.getEngineCapabilities(runtimeStatus, activeModel);
    const stats = await store.getStats();

    host.textContent = '';
    const shell = el('div', { class: 'lai-shell', 'data-testid': 'local-ai-center' });

    // Top Status Strip (always visible across all tabs)
    const statusBar = el('div', { class: 'lai-status-bar' });
    const stLeft = el('div');
    if (!br) {
      stLeft.appendChild(el('div', { class: 'lai-status-title' }, 'وضع المتصفح: الإعدادات والنواة والتخزين جاهزة (الاستدلال الأصلي متاح في Android ARM64 فقط)'));
      stLeft.appendChild(el('div', { class: 'lai-status-sub' }, `الملف الشخصي النشط: ${activeProfile.name} · لا توجد خدمات سحابية أو اتصالات خارجية.`));
    } else {
      const label = STATE_LABELS_AR[runtimeStatus && runtimeStatus.state] || String((runtimeStatus && runtimeStatus.state) || 'غير معروف');
      stLeft.appendChild(el('div', { class: 'lai-status-title' }, `الحالة: ${label}`));
      if (runtimeStatus && runtimeStatus.deviceProfile) {
        const dp = runtimeStatus.deviceProfile;
        stLeft.appendChild(el('div', { class: 'lai-status-sub' },
          `الذاكرة: ${dp.availRamMb} / ${dp.totalRamMb} MB · الأنوية: ${dp.perfCoreCount} أداء من ${dp.cpuCount} · الملف الشخصي: ${activeProfile.name}`
        ));
      } else {
        stLeft.appendChild(el('div', { class: 'lai-status-sub' }, `الملف الشخصي النشط: ${activeProfile.name}`));
      }
    }
    const stRight = el('div', { class: 'lai-offline-mark' });
    stRight.appendChild(el('span', { class: 'lai-offline-dot', 'aria-hidden': 'true' }));
    stRight.appendChild(el('span', null, 'محلي بالكامل · دون اتصال'));
    statusBar.appendChild(stLeft);
    statusBar.appendChild(stRight);
    shell.appendChild(statusBar);

    if (runtimeStatus && runtimeStatus.deviceProfile && runtimeStatus.deviceProfile.warningAr) {
      shell.appendChild(el('div', { class: 'lai-warn' }, runtimeStatus.deviceProfile.warningAr));
    }

    // Tabs Navigation
    const tabsDef = [
      ['models', 'النماذج والمحرك'],
      ['profiles', 'ملفات التخصيص'],
      ['persona', 'الشخصية والبحث'],
      ['branches', 'الفروع والأدوات'],
      ['generation', 'التوليد والقدرات'],
      ['storage', 'التخزين والخصوصية'],
    ];
    const tabList = el('div', { class: 'lai-tabs', role: 'tablist', 'aria-label': 'أقسام الذكاء الاصطناعي المحلي' });
    tabsDef.forEach(([id, label]) => {
      const btn = el('button', {
        type: 'button',
        class: 'lai-tab-btn',
        role: 'tab',
        'aria-selected': activeTab === id ? 'true' : 'false',
        id: `lai-tab-${id}`,
      }, label);
      btn.addEventListener('click', () => {
        activeTab = id;
        pendingWipe = false;
        pendingDeleteProfileId = null;
        renamingProfileId = null;
        renamingModelId = null;
        setFeedback('');
        renderSettingsPanel(host).catch(() => {});
      });
      tabList.appendChild(btn);
    });
    shell.appendChild(tabList);

    if (statusFeedback.text) {
      shell.appendChild(el('div', {
        class: statusFeedback.isErr ? 'lai-feedback err' : 'lai-feedback',
        role: 'status',
      }, statusFeedback.text));
    }

    const pane = el('div', { class: 'lai-pane', role: 'tabpanel' });

    if (activeTab === 'models') {
      renderModelsTab(pane, { core, store, settings, br, runtimeStatus, allModels, nativeModels, webCatalog, caps, host });
    } else if (activeTab === 'profiles') {
      renderProfilesTab(pane, { core, settings, activeProfile, host });
    } else if (activeTab === 'persona') {
      renderPersonaTab(pane, { core, settings, activeProfile, host });
    } else if (activeTab === 'branches') {
      renderBranchesTab(pane, { core, settings, activeProfile, host });
    } else if (activeTab === 'generation') {
      renderGenerationTab(pane, { core, settings, activeProfile, caps, activeModel, runtimeStatus, host });
    } else if (activeTab === 'storage') {
      renderStorageTab(pane, { core, store, settings, stats, host });
    }

    shell.appendChild(pane);
    host.appendChild(shell);
  }

  /* ---------- Tab 1: Models & Engine ---------- */

  function renderModelsTab(pane, ctx) {
    const { core, store, settings, br, runtimeStatus, allModels, host } = ctx;

    // Import / Inspection Section
    const importSec = el('section', { class: 'lai-section' });
    importSec.appendChild(el('h3', { class: 'lai-section-title' }, br ? 'استيراد نماذج GGUF المحلية' : 'فحص ترويسة نموذج GGUF محلياً'));
    if (br) {
      importSec.appendChild(el('p', { class: 'lai-section-desc' }, 'يُنسخ النموذج بأمان إلى مساحة التطبيق الخاصة مع فحص الترويسة وبصمة SHA-256 دون تعديل الملف الأصلي أو حفظ الأوزان داخل IndexedDB.'));
      const row = el('div', { class: 'lai-row' });
      const importBtn = el('button', { type: 'button', class: 'pri' }, 'استيراد نموذج GGUF من الهاتف');
      const progressLbl = el('span', { class: 'lai-status-sub' }, '');
      importBtn.addEventListener('click', async () => {
        importBtn.disabled = true;
        progressLbl.textContent = 'جارٍ فتح منتقي الملفات…';
        const unsub = br.subscribe((evName, payload) => {
          if (evName === 'llamaImportProgress' && payload) {
            const pct = payload.totalBytes > 0
              ? ` (${Math.min(100, Math.round((payload.copiedBytes / payload.totalBytes) * 100))}%)`
              : '';
            progressLbl.textContent = payload.stage === 'validating'
              ? 'جارٍ التحقق من ترويسة GGUF…'
              : (payload.stage === 'verifying' ? 'جارٍ مطابقة SHA-256…' : `جارٍ النسخ الآمن${pct}`);
          }
        });
        try {
          const res = await br.pickAndImportModel();
          if (res && res.cancelled) {
            setFeedback('أُلغي استيراد النموذج.', false);
          } else {
            setFeedback('تم استيراد النموذج والتحقق من سلامته محلياً.', false);
          }
          await renderSettingsPanel(host);
        } catch (err) {
          setFeedback(`تعذّر الاستيراد: ${err && err.message ? err.message : err}`, true);
          await renderSettingsPanel(host);
        } finally {
          unsub();
          importBtn.disabled = false;
        }
      });
      row.appendChild(importBtn);
      if (runtimeStatus && runtimeStatus.activeModelId) {
        const unloadBtn = el('button', { type: 'button' }, 'تفريغ النموذج المحمّل');
        unloadBtn.addEventListener('click', async () => {
          await br.unloadModel();
          setFeedback('تم تفريغ النموذج من الذاكرة.', false);
          await renderSettingsPanel(host);
        });
        row.appendChild(unloadBtn);
      }
      row.appendChild(progressLbl);
      importSec.appendChild(row);
    } else {
      importSec.appendChild(el('p', { class: 'lai-section-desc' }, 'في المتصفح يمكنك اختيار ملف GGUF لفحص ترويسته وأبعاده (GQA/السياق/الذاكرة المتوقعة) محلياً دون رفع أي بايت أو تحميل الأوزان في الذاكرة. التشغيل الفعلي للاستدلال يتطلب تطبيق Android ARM64.'));
      const row = el('div', { class: 'lai-row' });
      const fileInput = el('input', { type: 'file', accept: '.gguf', hidden: true, 'aria-label': 'اختيار ملف GGUF للفحص المحلي' });
      const pickBtn = el('button', { type: 'button', class: 'pri' }, 'فحص ملف GGUF من الجهاز');
      pickBtn.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        try {
          const sliceSize = Math.min(file.size, 4 * 1024 * 1024);
          const buf = await file.slice(0, sliceSize).arrayBuffer();
          const parsed = core.parseGgufMetadata(buf, file.size);
          if (!parsed.valid) {
            setFeedback(`الملف ليس GGUF صالحاً (${parsed.reason}).`, true);
          } else {
            const m = parsed.metadata;
            const id = `cat_${Date.now().toString(36)}`;
            await store.saveModelCatalogEntry({
              id,
              displayName: m.name || file.name.replace(/\.gguf$/i, ''),
              fileName: file.name,
              sizeBytes: file.size,
              metadata: m,
            });
            setFeedback(`تم فحص «${file.name}» بنجاح وحفظ بياناته الوصفية فقط (دون تخزين الأوزان).`, false);
          }
        } catch (err) {
          setFeedback(`تعذّر قراءة ترويسة الملف: ${err && err.message ? err.message : err}`, true);
        } finally {
          fileInput.value = '';
          await renderSettingsPanel(host);
        }
      });
      row.appendChild(pickBtn);
      row.appendChild(fileInput);
      importSec.appendChild(row);
    }
    pane.appendChild(importSec);

    // Installed / Inspected Models List
    const listSec = el('section', { class: 'lai-section' });
    listSec.appendChild(el('h3', { class: 'lai-section-title' }, br ? `النماذج المستوردة (${allModels.length})` : `سجل النماذج المفحوصة محلياً (${allModels.length})`));
    if (!allModels.length) {
      listSec.appendChild(el('div', { class: 'lai-status-sub' }, br
        ? 'لا توجد نماذج GGUF مستوردة حالياً.'
        : 'لم تفحص أي نموذج GGUF بعد. يمكنك فحص ترويسة نموذج لمعرفة توافقه ومتطلبات ذاكرته.'
      ));
    } else {
      allModels.forEach((m) => {
        const meta = m.metadata || m;
        const card = el('div', { class: 'lai-model-card' });
        const head = el('div', { class: 'lai-model-head' });
        const title = el('span', { class: 'lai-profile-name' }, m.displayName || m.fileName);
        const badges = `${core.formatBytesAr(m.sizeBytes)} · ${meta.quantizationLabel || 'GGUF'}${m.isDefault ? ' · افتراضي' : ''}${runtimeStatus && runtimeStatus.activeModelId === m.id ? ' · محمّل' : ''}`;
        head.appendChild(title);
        head.appendChild(el('span', { class: 'lai-status-sub' }, badges));
        card.appendChild(head);

        const kvInfo = meta.blockCount > 0 && (meta.headCountKv > 0 || meta.headCount > 0)
          ? ` | الطبقات: ${meta.blockCount} (KV Heads: ${meta.headCountKv || meta.headCount})`
          : '';
        card.appendChild(el('div', { class: 'lai-status-sub' },
          `المعمارية: ${meta.architecture || 'unknown'} | السياق الأقصى: ${meta.contextLength || 'غير محدد'}${kvInfo}`
        ));
        card.appendChild(el('div', { class: 'lai-status-sub' },
          `قالب محادثة: ${meta.hasChatTemplate ? 'متوفر' : 'غير متوفر'} | مؤشر أدوات: ${meta.supportsToolTemplate ? 'مدعوم بالقالب' : 'نصي فقط'} | الذاكرة المقدّرة عند 2K/4K (Q8): ${meta.estimatedRamMbAt2k || core.estimateRuntimeRamMb(m.sizeBytes, 2048, 'q8_0', meta)} / ${meta.estimatedRamMbAt4k || core.estimateRuntimeRamMb(m.sizeBytes, 4096, 'q8_0', meta)} MB`
        ));

        const actions = el('div', { class: 'lai-row' });
        if (br) {
          const isLoaded = runtimeStatus && runtimeStatus.activeModelId === m.id;
          const loadBtn = el('button', {
            type: 'button',
            disabled: !runtimeStatus || runtimeStatus.nativeAvailable === false || isLoaded,
          }, isLoaded ? 'محمّل حالياً' : 'تحميل');
          loadBtn.addEventListener('click', async () => {
            loadBtn.disabled = true;
            try {
              await br.loadModel(m.id);
              setFeedback(`تم تحميل «${m.displayName || m.fileName}».`, false);
            } catch (err) {
              setFeedback(core.normalizeError(err).messageAr, true);
            }
            await renderSettingsPanel(host);
          });
          actions.appendChild(loadBtn);

          if (!m.isDefault) {
            const defBtn = el('button', { type: 'button' }, 'تعيين كافتراضي');
            defBtn.addEventListener('click', async () => {
              await br.setDefaultModel(m.id);
              setFeedback('تم تعيين النموذج الافتراضي.', false);
              await renderSettingsPanel(host);
            });
            actions.appendChild(defBtn);
          }

          const verBtn = el('button', { type: 'button' }, 'التحقق');
          verBtn.addEventListener('click', async () => {
            try {
              const v = await br.verifyModel(m.id, false);
              setFeedback(v && v.ok ? `سلامة الملف مؤكدة (${v.architecture || 'GGUF'} v${v.ggufVersion || ''}).` : `مشكلة في الملف: ${v && v.reason}`, !(v && v.ok));
            } catch (err) {
              setFeedback(`تعذّر التحقق: ${err && err.message ? err.message : err}`, true);
            }
            await renderSettingsPanel(host);
          });
          actions.appendChild(verBtn);

          if (renamingModelId === m.id) {
            const rnInp = el('input', { type: 'text', value: m.displayName || m.fileName, 'aria-label': 'الاسم الجديد للنموذج' });
            const rnSave = el('button', { type: 'button', class: 'pri' }, 'حفظ الاسم');
            rnSave.addEventListener('click', async () => {
              if (rnInp.value.trim()) {
                await br.renameModel(m.id, rnInp.value.trim());
                renamingModelId = null;
                setFeedback('تم تحديث اسم العرض.', false);
                await renderSettingsPanel(host);
              }
            });
            actions.appendChild(rnInp);
            actions.appendChild(rnSave);
          } else {
            const rnBtn = el('button', { type: 'button' }, 'تسمية');
            rnBtn.addEventListener('click', () => {
              renamingModelId = m.id;
              renderSettingsPanel(host).catch(() => {});
            });
            actions.appendChild(rnBtn);
          }

          const delBtn = el('button', { type: 'button', class: 'danger' }, 'حذف النسخة الداخلية');
          delBtn.addEventListener('click', async () => {
            await br.deleteModel(m.id);
            setFeedback('تم حذف النسخة الداخلية بأمان دون المساس بملفك الأصلي.', false);
            await renderSettingsPanel(host);
          });
          actions.appendChild(delBtn);
        } else {
          const delCatBtn = el('button', { type: 'button', class: 'danger' }, 'إزالة من سجل الفحص');
          delCatBtn.addEventListener('click', async () => {
            await store.deleteModelCatalogEntry(m.id);
            setFeedback('أُزيل السجل الوصفي من المتصفح.', false);
            await renderSettingsPanel(host);
          });
          actions.appendChild(delCatBtn);
        }
        card.appendChild(actions);
        listSec.appendChild(card);
      });
    }
    pane.appendChild(listSec);

    // Per-Task Model Assignment
    const taskSec = el('section', { class: 'lai-section' });
    taskSec.appendChild(el('h3', { class: 'lai-section-title' }, 'تخصيص النماذج حسب المهمة'));
    taskSec.appendChild(el('p', { class: 'lai-section-desc' }, 'يعمل التطبيق بنموذج واحد افتراضياً لتوفير الذاكرة، ويمكن ربط مهمة بنموذج آخر عند استيراد أكثر من نموذج.'));
    const taskGrid = el('div', { class: 'lai-grid' });
    const modelOpts = [['', 'استخدام النموذج الافتراضي']];
    allModels.forEach((m) => modelOpts.push([m.id, m.displayName || m.fileName]));
    const taskSelects = {};
    Object.keys(core.TASK_ROLE_LABELS_AR).forEach((role) => {
      const opts = role === 'default'
        ? [['', 'تلقائي (أول/افتراضي نموذج)']].concat(modelOpts.slice(1))
        : modelOpts;
      const { wrap, sel } = makeSelect(core.TASK_ROLE_LABELS_AR[role], opts, settings.taskModels[role] || '');
      taskSelects[role] = sel;
      taskGrid.appendChild(wrap);
    });
    taskSec.appendChild(taskGrid);

    // Engine Resource Controls
    const ec = settings.engineConfig;
    const resTitle = el('h3', { class: 'lai-section-title', style: 'margin-top:6px' }, 'إعدادات الموارد والحماية');
    taskSec.appendChild(resTitle);
    const resGrid = el('div', { class: 'lai-grid' });
    const ctxSel = makeSelect('حجم السياق (Context)', [
      [0, 'تلقائي (حسب الجهاز)'], [1024, '1024'], [2048, '2048'], [4096, '4096'], [8192, '8192'],
    ], ec.contextSize);
    const kvSel = makeSelect('ضغط KV Cache', [
      ['auto', 'تلقائي (حسب الجهاز)'], ['q4_0', 'Q4_0 (أقل ذاكرة)'], ['q8_0', 'Q8_0 (متوازن)'], ['f16', 'F16 (أعلى ذاكرة)'],
    ], ec.kvCacheType);
    const thrSel = makeSelect('خيوط المعالجة', [
      [0, 'تلقائي (حسب الجهاز)'], [1, '1'], [2, '2'], [4, '4'], [6, '6'],
    ], ec.threads);
    const idleInp = makeInput('مهلة التفريغ عند الخمول (ثانية)', { type: 'number', min: 30, max: 1800, step: 30 }, ec.idleUnloadSec);
    const timeoutInp = makeInput('مهلة إلغاء التوليد (ثانية)', { type: 'number', min: 15, max: 600, step: 15 }, ec.timeoutSec);
    resGrid.append(ctxSel.wrap, kvSel.wrap, thrSel.wrap, idleInp.wrap, timeoutInp.wrap);
    taskSec.appendChild(resGrid);

    const checks = el('div', { class: 'lai-checks' });
    const yieldChk = makeCheck('خفض أولوية المعالجة تلقائياً أثناء القراءة الصوتية (TTS)', ec.yieldOnTtsPlayback);
    const toolChk = makeCheck('تفعيل استدعاء الأدوات المحلية للقراءة فقط (يعمل مع نماذج GGUF الداعمة لقالب الأدوات؛ الأدوات التفاعلية مثل القراءة الصوتية تتطلب موافقة يدوية)', ec.enableToolCalling);
    checks.append(yieldChk.wrap, toolChk.wrap);
    taskSec.appendChild(checks);

    const saveRow = el('div', { class: 'lai-row' });
    const saveBtn = el('button', { type: 'button', class: 'pri' }, 'حفظ إعدادات المحرك والمهام');
    saveBtn.addEventListener('click', async () => {
      const nextTaskModels = {};
      Object.keys(taskSelects).forEach((k) => { nextTaskModels[k] = taskSelects[k].value; });
      const nextSettings = {
        ...settings,
        taskModels: nextTaskModels,
        engineConfig: core.sanitizeEngineConfig({
          ...ec,
          contextSize: Number(ctxSel.sel.value),
          kvCacheType: kvSel.sel.value,
          threads: Number(thrSel.sel.value),
          idleUnloadSec: Number(idleInp.inp.value),
          timeoutSec: Number(timeoutInp.inp.value),
          yieldOnTtsPlayback: yieldChk.chk.checked,
          enableToolCalling: toolChk.chk.checked,
        }),
      };
      const saved = await core.saveSettings(nextSettings);
      await syncEngineConfigToNative(saved.engineConfig);
      setFeedback('تم حفظ إعدادات المحرك وتخصيص المهام.', false);
      await renderSettingsPanel(host);
    });
    saveRow.appendChild(saveBtn);
    taskSec.appendChild(saveRow);
    pane.appendChild(taskSec);
  }

  /* ---------- Tab 2: Personalization Profiles ---------- */

  function renderProfilesTab(pane, ctx) {
    const { core, settings, activeProfile, host } = ctx;

    const sec = el('section', { class: 'lai-section' });
    sec.appendChild(el('h3', { class: 'lai-section-title' }, 'ملفات التخصيص الشخصية'));
    sec.appendChild(el('p', { class: 'lai-section-desc' }, 'ترث جميع الفروع والأدوات إعدادات الملف الشخصي النشط تلقائياً مع إمكانية التجاوز المحلي داخل كل فرع دون تغيير الإعدادات العامة.'));

    const grid = el('div', { class: 'lai-profile-list', 'data-testid': 'lai-profiles-list' });
    settings.profiles.forEach((p) => {
      const isActive = p.id === activeProfile.id;
      const card = el('div', { class: isActive ? 'lai-profile-card is-active' : 'lai-profile-card', 'data-profile-id': p.id });
      card.appendChild(el('div', { class: 'lai-profile-name' }, `${p.name}${isActive ? ' (نشط)' : ''}`));
      card.appendChild(el('div', { class: 'lai-profile-desc' }, p.description || 'ملف تخصيص محلي.'));

      const row = el('div', { class: 'lai-row' });
      if (!isActive) {
        const useBtn = el('button', { type: 'button', class: 'pri', 'aria-label': `تفعيل ملف ${p.name}` }, 'تفعيل');
        useBtn.addEventListener('click', async () => {
          const next = core.switchProfile(settings, p.id);
          await core.saveSettings(next);
          setFeedback(`تم التبديل إلى ملف «${p.name}».`, false);
          await renderSettingsPanel(host);
        });
        row.appendChild(useBtn);
      }
      const dupBtn = el('button', { type: 'button', 'aria-label': `نسخ ملف ${p.name}` }, 'نسخ');
      dupBtn.addEventListener('click', async () => {
        const res = core.duplicateProfile(settings, p.id);
        await core.saveSettings(res.settings);
        setFeedback(`تم إنشاء «${res.profile.name}».`, false);
        await renderSettingsPanel(host);
      });
      row.appendChild(dupBtn);

      if (renamingProfileId === p.id) {
        const rInp = el('input', { type: 'text', value: p.name, 'aria-label': 'الاسم الجديد للملف' });
        const rSave = el('button', { type: 'button', class: 'pri' }, 'حفظ');
        rSave.addEventListener('click', async () => {
          try {
            const next = core.renameProfile(settings, p.id, rInp.value);
            await core.saveSettings(next);
            renamingProfileId = null;
            setFeedback('تمت إعادة تسمية الملف.', false);
          } catch (err) {
            setFeedback('الاسم مطلوب لإعادة التسمية.', true);
          }
          await renderSettingsPanel(host);
        });
        const rCancel = el('button', { type: 'button', class: 'ghost' }, 'إلغاء');
        rCancel.addEventListener('click', () => {
          renamingProfileId = null;
          renderSettingsPanel(host).catch(() => {});
        });
        card.append(rInp, el('div', { class: 'lai-row' }));
        card.lastChild.append(rSave, rCancel);
      } else {
        const rnBtn = el('button', { type: 'button', 'aria-label': `تسمية ملف ${p.name}` }, 'تسمية');
        rnBtn.addEventListener('click', () => {
          renamingProfileId = p.id;
          renderSettingsPanel(host).catch(() => {});
        });
        row.appendChild(rnBtn);
      }

      if (settings.profiles.length > 1) {
        if (pendingDeleteProfileId === p.id) {
          const confirmDel = el('button', { type: 'button', class: 'danger', 'aria-label': `تأكيد حذف ملف ${p.name}` }, 'تأكيد الحذف');
          confirmDel.addEventListener('click', async () => {
            const next = core.deleteProfile(settings, p.id);
            await core.saveSettings(next);
            pendingDeleteProfileId = null;
            setFeedback('تم حذف الملف الشخصي.', false);
            await renderSettingsPanel(host);
          });
          const cancelDel = el('button', { type: 'button', class: 'ghost' }, 'تراجع');
          cancelDel.addEventListener('click', () => {
            pendingDeleteProfileId = null;
            renderSettingsPanel(host).catch(() => {});
          });
          row.append(confirmDel, cancelDel);
        } else {
          const delBtn = el('button', { type: 'button', class: 'danger', 'aria-label': `حذف ملف ${p.name}` }, 'حذف');
          delBtn.addEventListener('click', () => {
            pendingDeleteProfileId = p.id;
            renderSettingsPanel(host).catch(() => {});
          });
          row.appendChild(delBtn);
        }
      }

      card.appendChild(row);
      grid.appendChild(card);
    });
    sec.appendChild(grid);
    pane.appendChild(sec);

    // Create New Profile Form
    const createSec = el('section', { class: 'lai-section' });
    createSec.appendChild(el('h3', { class: 'lai-section-title' }, 'إنشاء ملف تخصيص جديد'));
    const formGrid = el('div', { class: 'lai-grid' });
    const nameInp = makeInput('اسم الملف الجديد', { type: 'text', placeholder: 'مثال: دراسة الفقه المقارن' }, '');
    const descInp = makeInput('وصف مختصر', { type: 'text', placeholder: 'مقارنة الأقوال مع إبراز الأدلة' }, '');
    const baseSel = makeSelect('النسخ من ملف', settings.profiles.map((p) => [p.id, p.name]), activeProfile.id);
    formGrid.append(nameInp.wrap, descInp.wrap, baseSel.wrap);
    createSec.appendChild(formGrid);
    const addRow = el('div', { class: 'lai-row' });
    const addBtn = el('button', { type: 'button', class: 'pri' }, 'إنشاء وتفعيل الملف');
    addBtn.addEventListener('click', async () => {
      try {
        const res = core.createProfile(settings, {
          name: nameInp.inp.value,
          description: descInp.inp.value,
          baseProfileId: baseSel.sel.value,
        });
        await core.saveSettings(res.settings);
        setFeedback(`تم إنشاء وتفعيل «${res.profile.name}».`, false);
        await renderSettingsPanel(host);
      } catch (err) {
        setFeedback('اكتب اسماً واضحاً للملف الجديد.', true);
        await renderSettingsPanel(host);
      }
    });
    addRow.appendChild(addBtn);
    createSec.appendChild(addRow);
    pane.appendChild(createSec);
  }

  /* ---------- Tab 3: Persona & Sources ---------- */

  function renderPersonaTab(pane, ctx) {
    const { core, settings, activeProfile, host } = ctx;
    const p = activeProfile.persona;
    const s = activeProfile.sources;

    const pSec = el('section', { class: 'lai-section' });
    pSec.appendChild(el('h3', { class: 'lai-section-title' }, `الشخصية العامة للمساعد — ملف «${activeProfile.name}»`));
    const pGrid = el('div', { class: 'lai-grid' });
    const styleSel = makeSelect('أسلوب الصياغة', [
      ['scientific', 'علمي'], ['academic', 'أكاديمي'], ['educational', 'تعليمي'], ['simplified', 'مبسّط'],
    ], p.style);
    const lenSel = makeSelect('طول الإجابة', [
      ['concise', 'مختصر'], ['medium', 'متوسط'], ['extended', 'موسّع'],
    ], p.length);
    const lvlSel = makeSelect('مستوى الشرح', [
      ['beginner', 'مبتدئ'], ['intermediate', 'متوسط'], ['advanced', 'متقدم'],
    ], p.level);
    const langSel = makeSelect('لغة الإجابة', [
      ['ar_msa', 'العربية الفصحى'], ['ar_heritage', 'العربية مع المصطلحات التراثية'], ['en', 'الإنجليزية'], ['bilingual', 'ثنائي اللغة (عربي/إنجليزي)'],
    ], p.language);
    pGrid.append(styleSel.wrap, lenSel.wrap, lvlSel.wrap, langSel.wrap);
    pSec.appendChild(pGrid);

    const pChecks = el('div', { class: 'lai-checks' });
    const exChk = makeCheck('تضمين أمثلة توضيحية', p.showExamples);
    const tblChk = makeCheck('استخدام الجداول للمقارنات', p.showTables);
    const lstChk = makeCheck('تنظيم النقاط في قوائم', p.showLists);
    pChecks.append(exChk.wrap, tblChk.wrap, lstChk.wrap);
    pSec.appendChild(pChecks);

    const customWrap = el('label', { class: 'lai-field' });
    customWrap.appendChild(el('span', null, 'تعليمات مخصصة يكتبها المستخدم'));
    const customTa = el('textarea', { placeholder: 'مثال: ركّز على تعريف المصطلحات قبل التحليل وابتعد عن الاستطراد.' });
    customTa.value = p.customInstructions || '';
    customWrap.appendChild(customTa);
    pSec.appendChild(customWrap);
    pane.appendChild(pSec);

    const sSec = el('section', { class: 'lai-section' });
    sSec.appendChild(el('h3', { class: 'lai-section-title' }, 'إعدادات البحث والمصادر والاستشهاد'));
    const sGrid = el('div', { class: 'lai-grid' });
    const scopeSel = makeSelect('نطاق البحث الافتراضي', [
      ['current_page', 'الصفحة الحالية'], ['current_book', 'الكتاب الحالي'], ['selected_collection', 'المجموعة المحددة'], ['full_library', 'المكتبة كاملة'],
    ], s.defaultScope);
    const citeSel = makeSelect('طريقة إظهار الأدلة والاستشهادات', [
      ['inline_refs', 'إحالات مضمّنة [S#]'], ['footnotes', 'حواشٍ مرقّمة في النهاية'], ['cards', 'فصل اقتباس / تحليل / استنتاج'], ['minimal', 'مختصر عند الاقتباس فقط'],
    ], s.citationStyle);
    const confSel = makeSelect('التعامل مع المعلومات المتعارضة', [
      ['highlight_both', 'إبراز القولين بموضوعية'], ['chronological', 'عرض السياق والترتيب'], ['neutral_conservative', 'حياد متحفّظ وبيان حدود الدليل'],
    ], s.conflictHandling);
    sGrid.append(scopeSel.wrap, citeSel.wrap, confSel.wrap);
    sSec.appendChild(sGrid);

    const locChk = makeCheck('إظهار اسم الكتاب ورقم الصفحة مع كل مصدر', s.showLocations);
    sSec.appendChild(locChk.wrap);

    const prefWrap = makeInput('تفضيلات المصادر والكتب والمجموعات', {
      type: 'text',
      placeholder: 'مثال: أعطِ الأولوية لكتب المتون والشروح المعتمدة في مكتبتي.',
    }, s.preferredBooksNote || '');
    sSec.appendChild(prefWrap.wrap);

    const previewBtn = el('button', { type: 'button' }, 'معاينة تعليمات النظام الناتجة');
    const previewPre = el('pre', { class: 'lai-preview-pre', hidden: true });
    const buildCurrentDraft = () => core.updateProfile(settings, activeProfile.id, {
      persona: {
        style: styleSel.sel.value,
        length: lenSel.sel.value,
        level: lvlSel.sel.value,
        language: langSel.sel.value,
        showExamples: exChk.chk.checked,
        showTables: tblChk.chk.checked,
        showLists: lstChk.chk.checked,
        customInstructions: customTa.value,
      },
      sources: {
        defaultScope: scopeSel.sel.value,
        citationStyle: citeSel.sel.value,
        conflictHandling: confSel.sel.value,
        showLocations: locChk.chk.checked,
        preferredBooksNote: prefWrap.inp.value,
      },
    });
    previewBtn.addEventListener('click', () => {
      const draftSettings = buildCurrentDraft();
      const eff = core.resolveEffectiveSettings(draftSettings);
      previewPre.textContent = core.composeSystemPrompt(eff);
      previewPre.hidden = !previewPre.hidden;
    });

    const saveBtn = el('button', { type: 'button', class: 'pri' }, 'حفظ الشخصية والمصادر في الملف النشط');
    saveBtn.addEventListener('click', async () => {
      const next = buildCurrentDraft();
      await core.saveSettings(next);
      setFeedback(`تم حفظ إعدادات الشخصية والمصادر في «${activeProfile.name}».`, false);
      await renderSettingsPanel(host);
    });

    const row = el('div', { class: 'lai-row' });
    row.append(saveBtn, previewBtn);
    sSec.appendChild(row);
    sSec.appendChild(previewPre);
    pane.appendChild(sSec);
  }

  /* ---------- Tab 3b: Per-Branch Settings (All 8 Local AI Branches) ---------- */

  function renderBranchesTab(pane, ctx) {
    const { core, settings, activeProfile, host } = ctx;
    const branches = root.MaktabatunaAiBranches;
    if (!branches) {
      pane.appendChild(el('div', { class: 'lai-note' }, 'تعذّر تحميل وحدة فروع الذكاء الاصطناعي المحلي.'));
      return;
    }

    const intro = el('section', { class: 'lai-section' });
    intro.appendChild(el('h3', { class: 'lai-section-title' }, `إعدادات الفروع الثمانية — ملف «${activeProfile.name}»`));
    intro.appendChild(el('p', { class: 'lai-section-desc' }, 'تُحفَظ هذه التفضيلات داخل الملف الشخصي النشط وتُطبَّق مباشرةً على كل فرع دون تسرب الإعدادات بين الأدوات.'));
    pane.appendChild(intro);

    const rawMap = (activeProfile.branchSettings && typeof activeProfile.branchSettings === 'object') ? activeProfile.branchSettings : {};
    const draft = {};
    branches.BRANCH_IDS.forEach((id) => {
      draft[id] = branches.sanitizeBranchSettings(id, rawMap[id]);
    });
    const controls = {};

    const makeBranchCard = (branchId, title, desc) => {
      const sec = el('section', { class: 'lai-section', 'data-branch-settings': branchId });
      sec.appendChild(el('h3', { class: 'lai-section-title' }, title));
      if (desc) sec.appendChild(el('p', { class: 'lai-section-desc' }, desc));
      const grid = el('div', { class: 'lai-grid' });
      sec.appendChild(grid);
      pane.appendChild(sec);
      return { sec, grid };
    };

    // 1. Reader
    const rCard = makeBranchCard('reader', '١. مساعد القارئ', 'يتحكم في الشرح والتلخيص والمصطلحات والنطاق الافتراضي داخل القارئ.');
    const rExp = makeSelect('مستوى الشرح', [['simple', 'مبسّط'], ['medium', 'متوسط'], ['academic', 'أكاديمي']], draft.reader.explanationLevel);
    const rLen = makeSelect('طول الملخص', [['brief', 'مختصر'], ['medium', 'متوسط'], ['detailed', 'مفصّل']], draft.reader.summaryLength);
    const rTerm = makeSelect('عرض المصطلحات', [['inline', 'ضمن الشرح'], ['glossary', 'معجم مستقل'], ['examples', 'مع أمثلة']], draft.reader.termStyle);
    const rScope = makeSelect('نطاق الأسئلة الافتراضي', [['selection', 'النص المحدد'], ['page', 'الصفحة الحالية'], ['book', 'الكتاب الحالي']], draft.reader.questionScope);
    const rFmt = makeSelect('شكل المخرجات', [['points', 'نقاط'], ['paragraphs', 'فقرات'], ['table', 'جدول منظم']], draft.reader.outputFormat);
    rCard.grid.append(rExp.wrap, rLen.wrap, rTerm.wrap, rScope.wrap, rFmt.wrap);
    controls.reader = () => ({
      explanationLevel: rExp.sel.value,
      summaryLength: rLen.sel.value,
      termStyle: rTerm.sel.value,
      questionScope: rScope.sel.value,
      outputFormat: rFmt.sel.value,
    });

    // 2. Book
    const bCard = makeBranchCard('book', '٢. فهم الكتاب وتحليله', 'يحدد عمق تحليل بنية الكتب وتجميع الموضوعات.');
    const bDepth = makeSelect('عمق التحليل', [['overview', 'نظرة سريعة'], ['standard', 'تحليل قياسي'], ['deep', 'تحليل عميق']], draft.book.analysisDepth);
    const bGroup = makeSelect('تجميع الموضوعات', [['chapters', 'حسب الفصول'], ['themes', 'حسب المحاور'], ['chronological', 'تسلسل عرض الكتاب']], draft.book.topicGrouping);
    const bFmt = makeSelect('صيغة ملخص الكتاب', [['structured', 'مهيكل'], ['narrative', 'سردي'], ['outline', 'خطوط عريضة']], draft.book.summaryFormat);
    bCard.grid.append(bDepth.wrap, bGroup.wrap, bFmt.wrap);
    const bKindsWrap = el('div', { class: 'lai-checks' });
    const bkTerms = makeCheck('المصطلحات', draft.book.extractKinds.includes('terms'));
    const bkPeople = makeCheck('الأعلام', draft.book.extractKinds.includes('people'));
    const bkDates = makeCheck('التواريخ', draft.book.extractKinds.includes('dates'));
    const bkDefs = makeCheck('التعريفات', draft.book.extractKinds.includes('definitions'));
    bKindsWrap.append(bkTerms.wrap, bkPeople.wrap, bkDates.wrap, bkDefs.wrap);
    bCard.sec.appendChild(bKindsWrap);
    controls.book = () => ({
      analysisDepth: bDepth.sel.value,
      topicGrouping: bGroup.sel.value,
      summaryFormat: bFmt.sel.value,
      extractKinds: [
        bkTerms.chk.checked && 'terms',
        bkPeople.chk.checked && 'people',
        bkDates.chk.checked && 'dates',
        bkDefs.chk.checked && 'definitions',
      ].filter(Boolean),
    });

    // 3. Search
    const sCard = makeBranchCard('search', '٣. البحث الدلالي والمعرفي', 'يتحكم في توسيع الاستعلام العربي وعدد النتائج وعرض التشابه.');
    const sScope = makeSelect('نطاق البحث الافتراضي', [['all', 'الكل (متن + حواشٍ + ملاحظات)'], ['body', 'المتن فقط'], ['footnotes', 'الحواشي فقط'], ['notes', 'الملاحظات فقط']], draft.search.searchScope);
    const sMax = makeSelect('الحد الأقصى للنتائج', [[10, '10'], [20, '20'], [40, '40']], draft.search.maxResults);
    const sExpand = makeSelect('توسيع الاستعلام العربي', [['off', 'مُعطّل'], ['light', 'خفيف (موصى به)'], ['full', 'موسّع']], draft.search.expansionLevel);
    const sView = makeSelect('عرض النتائج المتشابهة', [['grouped', 'مجمّع حسب الكتاب'], ['ranked', 'مرتّب حسب الصلة'], ['pairs', 'أزواج متشابهة']], draft.search.similarityView);
    sCard.grid.append(sScope.wrap, sMax.wrap, sExpand.wrap, sView.wrap);
    controls.search = () => ({
      searchScope: sScope.sel.value,
      maxResults: Number(sMax.sel.value),
      expansionLevel: sExpand.sel.value,
      similarityView: sView.sel.value,
    });

    // 4. QA
    const qCard = makeBranchCard('qa', '٤. السؤال والجواب على المكتبة', 'يضبط عدد الأدلة وطريقة الاستشهاد والتعامل مع التعارض.');
    const qStyle = makeSelect('أسلوب الإجابة', [['evidence_first', 'الأدلة أولاً'], ['concise', 'مختصر'], ['academic', 'أكاديمي موثّق']], draft.qa.answerStyle);
    const qCount = makeSelect('عدد الأدلة المسترجعة', [[3, '3 أدلة'], [5, '5 أدلة'], [8, '8 أدلة']], draft.qa.evidenceCount);
    const qCite = makeSelect('صيغة الإحالة', [['inline_refs', 'إحالة مضمّنة [S#]'], ['footnotes', 'حواشٍ مرقّمة'], ['cards', 'فصل اقتباس/ملخص/استنتاج']], draft.qa.citationFormat);
    const qConf = makeSelect('التعامل مع التعارض', [['highlight_both', 'إبراز القولين'], ['neutral_conservative', 'حياد متحفّظ'], ['chronological', 'ترتيب السياق']], draft.qa.conflictMode);
    qCard.grid.append(qStyle.wrap, qCount.wrap, qCite.wrap, qConf.wrap);
    controls.qa = () => ({
      answerStyle: qStyle.sel.value,
      evidenceCount: Number(qCount.sel.value),
      citationFormat: qCite.sel.value,
      conflictMode: qConf.sel.value,
    });

    // 5. Knowledge
    const kCard = makeBranchCard('knowledge', '٥. الحواشي والملاحظات والمعرفة', 'يتحكم في تصنيف الملاحظات والروابط المقترحة (بموافقة يدوية دائماً).');
    const kCls = makeSelect('طريقة التصنيف', [['topics', 'حسب الموضوعات'], ['types', 'حسب النوع'], ['tags', 'حسب الوسوم']], draft.knowledge.classifyMode);
    const kOrg = makeSelect('تنظيم الملاحظة الناتجة', [['outliner', 'نقاط هرمية (Outliner)'], ['summary', 'ملخص مباشر'], ['evidence', 'بطاقة شاهد']], draft.knowledge.noteOrg);
    kCard.grid.append(kCls.wrap, kOrg.wrap);
    const kLinksWrap = el('div', { class: 'lai-checks' });
    const klSim = makeCheck('تشابه النصوص', draft.knowledge.linkTypes.includes('similar'));
    const klWiki = makeCheck('روابط [[الملاحظات]]', draft.knowledge.linkTypes.includes('wikilink'));
    const klFn = makeCheck('الحواشي', draft.knowledge.linkTypes.includes('footnote'));
    const klBk = makeCheck('الكتب والصفحات', draft.knowledge.linkTypes.includes('book'));
    kLinksWrap.append(klSim.wrap, klWiki.wrap, klFn.wrap, klBk.wrap);
    kCard.sec.appendChild(kLinksWrap);
    controls.knowledge = () => ({
      classifyMode: kCls.sel.value,
      noteOrg: kOrg.sel.value,
      linkTypes: [
        klSim.chk.checked && 'similar',
        klWiki.chk.checked && 'wikilink',
        klFn.chk.checked && 'footnote',
        klBk.chk.checked && 'book',
      ].filter(Boolean),
    });

    // 6. Tools
    const tCard = makeBranchCard('tools', '٦. مركز الأدوات والمعالجة', 'صيغة الإخراج وسلوك الحفظ الافتراضي لأدوات الذكاء المحلي.');
    const tOut = makeSelect('صيغة الإخراج الافتراضية', [['markdown', 'Markdown'], ['notes', 'ملاحظة'], ['cards', 'بطاقات'], ['json', 'JSON']], draft.tools.defaultOutput);
    const tSave = makeSelect('سلوك الحفظ', [['manual', 'يدوي بالكامل'], ['confirm', 'طلب تأكيد قبل الحفظ']], draft.tools.saveBehavior);
    const tCite = makeCheck('تضمين الإسناد والمرجع تلقائياً في المخرجات', draft.tools.includeCitations);
    tCard.grid.append(tOut.wrap, tSave.wrap);
    tCard.sec.appendChild(tCite.wrap);
    controls.tools = () => ({
      defaultOutput: tOut.sel.value,
      saveBehavior: tSave.sel.value,
      includeCitations: tCite.chk.checked,
    });

    // 7. Learning
    const lCard = makeBranchCard('learning', '٧. التعلم والحفظ والمراجعة (SM-2 / FSRS)', 'إعدادات الاختبارات التفاعلية والبطاقات الذكية وجدولة المراجعة.');
    const lDiff = makeSelect('مستوى الصعوبة', [['easy', 'سهل'], ['medium', 'متوسط'], ['hard', 'صعب'], ['mixed', 'متنوع']], draft.learning.difficulty);
    const lCnt = makeSelect('عدد الأسئلة الافتراضي', [[3, '3 أسئلة'], ['5', '5 أسئلة'], ['10', '10 أسئلة'], ['15', '15 سؤالاً']], draft.learning.questionCount);
    const lGrade = makeSelect('طريقة التصحيح', [['instant', 'فوري بعد كل سؤال'], ['review_end', 'في نهاية الاختبار']], draft.learning.gradingMode);
    const lRev = makeSelect('أسلوب المراجعة', [['sm2', 'تكرار متباعد SM-2'], ['fsrs', 'تكرار متكيّف FSRS'], ['shuffle', 'عشوائي']], draft.learning.reviewStyle);
    lCard.grid.append(lDiff.wrap, lCnt.wrap, lGrade.wrap, lRev.wrap);
    const lTypesWrap = el('div', { class: 'lai-checks' });
    const ltMcq = makeCheck('اختيار من متعدد', draft.learning.questionTypes.includes('mcq'));
    const ltTf = makeCheck('صح / خطأ', draft.learning.questionTypes.includes('tf'));
    const ltEssay = makeCheck('مقالي قصير', draft.learning.questionTypes.includes('essay'));
    lTypesWrap.append(ltMcq.wrap, ltTf.wrap, ltEssay.wrap);
    lCard.sec.appendChild(lTypesWrap);
    controls.learning = () => ({
      difficulty: lDiff.sel.value,
      questionCount: Number(lCnt.sel.value),
      gradingMode: lGrade.sel.value,
      reviewStyle: lRev.sel.value,
      questionTypes: [
        ltMcq.chk.checked && 'mcq',
        ltTf.chk.checked && 'tf',
        ltEssay.chk.checked && 'essay',
      ].filter(Boolean),
    });

    // 8. Audio
    const aCard = makeBranchCard('audio', '٨. الصوت والملخصات السمعية (TTS)', 'إعدادات نص الملخص المسموع المرسل إلى محرك الصوت الحالي.');
    const aMin = makeSelect('المدة المستهدفة', [[2, 'دقيقتان'], [3, '3 دقائق'], [5, '5 دقائق'], [10, '10 دقائق']], draft.audio.summaryMinutes);
    const aStyle = makeSelect('أسلوب النص الصوتي', [['narration', 'سرد سلس'], ['lesson', 'شرح تعليمي'], ['qa_recap', 'مراجعة سؤال وجواب']], draft.audio.scriptStyle);
    const aSpeed = makeSelect('سرعة القراءة المفضلة', [[0.85, '0.85×'], [1.0, '1.0×'], [1.15, '1.15×'], [1.3, '1.3×']], draft.audio.speed);
    aCard.grid.append(aMin.wrap, aStyle.wrap, aSpeed.wrap);
    controls.audio = () => ({
      summaryMinutes: Number(aMin.sel.value),
      scriptStyle: aStyle.sel.value,
      speed: Number(aSpeed.sel.value),
      preferredVoice: draft.audio.preferredVoice || 'auto',
    });

    const saveSec = el('section', { class: 'lai-section' });
    const row = el('div', { class: 'lai-row' });
    const saveBtn = el('button', { type: 'button', class: 'pri' }, 'حفظ إعدادات الفروع الثمانية');
    const resetBtn = el('button', { type: 'button', class: 'ghost' }, 'استعادة الإعدادات الافتراضية للفروع');
    saveBtn.addEventListener('click', async () => {
      const nextBranchSettings = {};
      branches.BRANCH_IDS.forEach((id) => {
        nextBranchSettings[id] = controls[id]();
      });
      const next = core.updateProfile(settings, activeProfile.id, { branchSettings: nextBranchSettings });
      await core.saveSettings(next);
      setFeedback(`تم حفظ إعدادات الفروع الثمانية في ملف «${activeProfile.name}».`, false);
      await renderSettingsPanel(host);
    });
    resetBtn.addEventListener('click', async () => {
      const next = core.updateProfile(settings, activeProfile.id, { branchSettings: branches.DEFAULT_BRANCH_SETTINGS });
      await core.saveSettings(next);
      setFeedback('تمت استعادة الإعدادات الافتراضية للفروع الثمانية.', false);
      await renderSettingsPanel(host);
    });
    row.append(saveBtn, resetBtn);
    saveSec.appendChild(row);
    pane.appendChild(saveSec);
  }

  /* ---------- Tab 4: Generation & Capabilities ---------- */

  function renderGenerationTab(pane, ctx) {
    const { core, settings, activeProfile, caps, activeModel, runtimeStatus, host } = ctx;
    const g = activeProfile.generation;

    const sec = el('section', { class: 'lai-section' });
    sec.appendChild(el('h3', { class: 'lai-section-title' }, `إعدادات التوليد — ملف «${activeProfile.name}»`));

    if (!caps.nativeAvailable) {
      sec.appendChild(el('div', { class: 'lai-note' }, 'تُحفَظ إعدادات التوليد أدناه داخل الملف الشخصي وتُطبَّق فعلياً عند تشغيل نموذج GGUF داخل تطبيق Android ARM64 المجمّع مع llama.cpp.'));
    }

    const modeSel = makeSelect('وضع الإعدادات', [
      ['simple', 'وضع بسيط (موصى به)'], ['advanced', 'وضع متقدم'],
    ], g.mode);
    const grid = el('div', { class: 'lai-grid' });
    const tempInp = makeInput('Temperature (الإبداع / الحتمية 0–2)', { type: 'number', min: 0, max: 2, step: 0.05 }, g.temperature);
    const maxTokInp = makeInput('الحد الأقصى للتوليد (Tokens)', { type: 'number', min: 32, max: 4096, step: 32 }, g.maxTokens);
    grid.append(modeSel.wrap, tempInp.wrap, maxTokInp.wrap);

    const topPInp = makeInput('Top-P (0.05–1)', { type: 'number', min: 0.05, max: 1, step: 0.05 }, g.topP);
    const topKInp = makeInput('Top-K (0–200)', { type: 'number', min: 0, max: 200, step: 5 }, g.topK);
    const minPInp = makeInput('Min-P (0–1)', { type: 'number', min: 0, max: 1, step: 0.01 }, g.minP);
    const repInp = makeInput('Repeat Penalty (0.9–2)', { type: 'number', min: 0.9, max: 2, step: 0.02 }, g.repeatPenalty);
    const repLastInp = makeInput('Repeat Last N (0–512)', { type: 'number', min: 0, max: 512, step: 16 }, g.repeatLastN);
    const stopInp = makeInput('تسلسلات التوقف (بفاصلة)', { type: 'text', placeholder: '</s>, <|im_end|>' }, (g.stopSequences || []).join(', '));

    const advWrap = el('div', { class: 'lai-grid', hidden: g.mode !== 'advanced' });
    advWrap.append(topPInp.wrap, topKInp.wrap, minPInp.wrap, repInp.wrap, repLastInp.wrap, stopInp.wrap);
    modeSel.sel.addEventListener('change', () => {
      advWrap.hidden = modeSel.sel.value !== 'advanced';
    });

    sec.appendChild(grid);
    sec.appendChild(advWrap);

    if (activeModel) {
      const targetCtx = settings.engineConfig.contextSize || (runtimeStatus && runtimeStatus.deviceProfile && runtimeStatus.deviceProfile.recommendedContextSize) || 2048;
      const targetKv = settings.engineConfig.kvCacheType === 'auto' ? 'q8_0' : settings.engineConfig.kvCacheType;
      const estRam = core.estimateRuntimeRamMb(activeModel.sizeBytes, targetCtx, targetKv, activeModel.metadata || activeModel);
      sec.appendChild(el('div', { class: 'lai-status-sub' },
        `تقدير ذاكرة التشغيل للنموذج «${activeModel.displayName || activeModel.fileName}» عند سياق ${targetCtx} (${targetKv.toUpperCase()}): نحو ${estRam} MB تقريباً (تقدير نظري).`
      ));
    }

    const saveRow = el('div', { class: 'lai-row' });
    const saveBtn = el('button', { type: 'button', class: 'pri' }, 'حفظ إعدادات التوليد');
    saveBtn.addEventListener('click', async () => {
      const next = core.updateProfile(settings, activeProfile.id, {
        generation: {
          mode: modeSel.sel.value,
          temperature: Number(tempInp.inp.value),
          maxTokens: Number(maxTokInp.inp.value),
          topP: Number(topPInp.inp.value),
          topK: Number(topKInp.inp.value),
          minP: Number(minPInp.inp.value),
          repeatPenalty: Number(repInp.inp.value),
          repeatLastN: Number(repLastInp.inp.value),
          stopSequences: stopInp.inp.value,
        },
      });
      await core.saveSettings(next);
      setFeedback('تم حفظ إعدادات التوليد في الملف النشط.', false);
      await renderSettingsPanel(host);
    });
    saveRow.appendChild(saveBtn);
    sec.appendChild(saveRow);
    pane.appendChild(sec);

    // Truthful Capability Matrix
    const capSec = el('section', { class: 'lai-section' });
    capSec.appendChild(el('h3', { class: 'lai-section-title' }, 'مصفوفة القدرات الفعلية للبيئة الحالية'));
    const tbl = el('table', { class: 'lai-cap-table' });
    const rows = [
      ['فحص ترويسة GGUF وقراءة أبعاد GQA محلياً', caps.canInspectGgufHeader, 'متاح الآن محلياً'],
      ['إدارة ملفات التخصيص والتخزين المستقل (IndexedDB)', true, 'متاح الآن محلياً'],
      ['استيراد وتشغيل نماذج GGUF (llama.cpp)', caps.canLoadGguf, caps.canLoadGguf ? 'متاح على Android ARM64' : 'غير متاح في المتصفح (Android فقط)'],
      ['الحوار متعدد الأدوار (Multi-Turn)', caps.supportsMultiTurn, caps.supportsMultiTurn ? 'مدعوم' : 'يتطلب Android ARM64'],
      ['Temperature / Top-P / Top-K / Min-P / Repeat Penalty', caps.supportsRepeatPenalty, caps.supportsRepeatPenalty ? 'مدعوم في المحرك' : 'يتطلب Android ARM64'],
      ['تسلسلات التوقف (Stop Sequences)', caps.supportsStopSequences, caps.supportsStopSequences ? 'مدعوم في المحرك' : 'يتطلب Android ARM64'],
      ['استدعاء الأدوات عبر قالب النموذج', caps.supportsToolTemplate, caps.supportsToolTemplate ? 'مدعوم بالقالب' : 'غير مؤكد / نصي فقط'],
      ['قواعد GBNF الصارمة', caps.supportsGrammar, 'غير مفعّل في هذا الإصدار'],
      ['البحث الدلالي بالمتجهات (Embeddings)', caps.supportsEmbeddings, 'مؤجل حتى إثبات الجدوى أمام BM25/FTS5'],
      ['التصحيح البصري لـ OCR (.mmproj)', caps.supportsVision, 'مؤجل (يتطلب أجهزة عالية الذاكرة)'],
    ];
    rows.forEach(([label, ok, desc]) => {
      const tr = el('tr');
      tr.appendChild(el('td', null, label));
      tr.appendChild(el('td', { class: ok ? 'lai-cap-ok' : 'lai-cap-no' }, desc));
      tbl.appendChild(tr);
    });
    capSec.appendChild(tbl);
    pane.appendChild(capSec);
  }

  /* ---------- Tab 5: Storage & Privacy ---------- */

  function renderStorageTab(pane, ctx) {
    const { core, store, settings, stats, host } = ctx;

    const privSec = el('section', { class: 'lai-section' });
    privSec.appendChild(el('h3', { class: 'lai-section-title' }, 'الخصوصية وفصل التخزين'));
    privSec.appendChild(el('div', { class: 'lai-note' },
      'تعمل هذه المنظومة محلياً بالكامل دون اتصال: لا توجد خدمات سحابية، ولا مفاتيح API، ولا تُرسل نصوص كتبك أو محادثاتك إلى أي جهة خارجية. تُحفظ جميع بيانات الذكاء الاصطناعي داخل قاعدة مستقلة (maktabatuna-ai-v1) منفصلة تماماً عن الكتب والفهارس والحواشي والملاحظات، ولا تُخزَّن المحادثات أو أوزان النماذج داخل localStorage.'
    ));

    const totalProfiles = Math.max(Number(stats.profileCount) || 0, (settings && Array.isArray(settings.profiles)) ? settings.profiles.length : 0);
    const statsGrid = el('div', { class: 'lai-stats-grid' });
    const statItems = [
      ['محرك التخزين', stats.backend === 'indexeddb' ? 'IndexedDB' : 'ذاكرة مؤقتة'],
      ['ملفات التخصيص', totalProfiles],
      ['المحادثات', stats.conversationCount],
      ['الرسائل', stats.messageCount],
      ['المخرجات المحفوظة', stats.artifactCount],
      ['سجل فحص النماذج', stats.modelCatalogCount],
      ['الحجم التقريبي', core.formatBytesAr(stats.approxBytes)],
    ];
    statItems.forEach(([lbl, val]) => {
      const box = el('div', { class: 'lai-stat' });
      box.appendChild(el('div', { class: 'lai-stat-label' }, lbl));
      box.appendChild(el('div', { class: 'lai-stat-val' }, String(val)));
      statsGrid.appendChild(box);
    });
    privSec.appendChild(statsGrid);
    pane.appendChild(privSec);

    // Export / Import / Wipe Section
    const opsSec = el('section', { class: 'lai-section' });
    opsSec.appendChild(el('h3', { class: 'lai-section-title' }, 'التصدير والاستعادة والحذف الآمن'));
    const expRow = el('div', { class: 'lai-row' });
    const expBtn = el('button', { type: 'button', class: 'pri' }, 'تصدير بيانات الذكاء والتخصيص (JSON)');
    expBtn.addEventListener('click', async () => {
      const backup = await store.exportAll();
      const stamp = new Date().toISOString().slice(0, 10);
      downloadJsonFile(`maktabatuna-ai-backup-${stamp}.json`, backup);
      setFeedback('تم تجهيز ملف النسخة الاحتياطية المحلية.', false);
      await renderSettingsPanel(host);
    });
    expRow.appendChild(expBtn);

    const impMode = makeSelect('وضع الاستعادة', [
      ['merge', 'دمج مع البيانات الحالية'], ['replace', 'استبدال بيانات الذكاء فقط'],
    ], 'merge');
    const impFile = el('input', { type: 'file', accept: '.json', hidden: true, 'aria-label': 'اختيار ملف نسخة احتياطية JSON' });
    const impBtn = el('button', { type: 'button' }, 'استيراد نسخة احتياطية');
    impBtn.addEventListener('click', () => impFile.click());
    impFile.addEventListener('change', async () => {
      const file = impFile.files && impFile.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const res = await store.importAll(parsed, impMode.sel.value);
        if (!res.ok) {
          setFeedback(`ملف النسخة الاحتياطية غير صالح (${res.error}).`, true);
        } else {
          setFeedback(`تمت الاستعادة (${res.mode === 'replace' ? 'استبدال' : 'دمج'}): ${res.imported.conversations} محادثة، ${res.imported.messages} رسالة.`, false);
        }
      } catch (_) {
        setFeedback('تعذّر قراءة ملف JSON للاستعادة.', true);
      } finally {
        impFile.value = '';
        await renderSettingsPanel(host);
      }
    });
    opsSec.appendChild(expRow);
    const impRow = el('div', { class: 'lai-row lai-imp-row' });
    impRow.append(impMode.wrap, impBtn, impFile);
    opsSec.appendChild(impRow);

    if (pendingWipe) {
      const confirmBar = el('div', { class: 'lai-confirm-bar' });
      confirmBar.appendChild(el('span', null, 'سيتم مسح إعدادات ومحادثات الذكاء الاصطناعي المحلي فقط (لن تُمسّ الكتب أو الحواشي أو الملاحظات).'));
      const yesBtn = el('button', { type: 'button', class: 'danger' }, 'نعم، امسح بيانات الذكاء فقط');
      yesBtn.addEventListener('click', async () => {
        await store.wipeAll();
        pendingWipe = false;
        setFeedback('تم مسح بيانات الذكاء المحلي وإعادة الإعدادات الافتراضية.', false);
        await renderSettingsPanel(host);
      });
      const noBtn = el('button', { type: 'button', class: 'ghost' }, 'إلغاء');
      noBtn.addEventListener('click', () => {
        pendingWipe = false;
        renderSettingsPanel(host).catch(() => {});
      });
      confirmBar.append(yesBtn, noBtn);
      opsSec.appendChild(confirmBar);
    } else {
      const wipeRow = el('div', { class: 'lai-row' });
      const wipeBtn = el('button', { type: 'button', class: 'danger' }, 'مسح بيانات الذكاء الاصطناعي فقط');
      wipeBtn.addEventListener('click', () => {
        pendingWipe = true;
        renderSettingsPanel(host).catch(() => {});
      });
      wipeRow.appendChild(wipeBtn);
      opsSec.appendChild(wipeRow);
    }

    pane.appendChild(opsSec);
  }

  return {
    renderSettingsPanel,
    setActiveTab: (tab) => { activeTab = tab; },
    getActiveTab: () => activeTab,
  };
});
