# تقرير التنزيل والتشريح الهندسي: Arabic OCR Nano v0.3

> حالة المرحلة: **تجهيز ودراسة واختبار مستقل فقط** — لم يتم تعديل أي ملف في تطبيق «مكتبتنا» أو قاعدة البيانات `abl-local-library` v2 أو `externalPages` أو القارئ أو البحث أو الفهرسة أو القارئ الصوتي أو مشروع Android أو إعدادات البناء، ولم يُبنَ أي APK.

---

## 1. رقم الإصدار المعتمد ومصدره
- **الاسم الرسمي:** `arabic-ocr-nano` (`pyproject.toml`: `version = "0.3.0"`)
- **الوسم المعتمد (Pinned Tag):** `v0.3` (أحدث إصدار مستقر منشور وقت الفحص `2026-12-22`)
- **Hugging Face:** `https://huggingface.co/ahmadsy/arabic-ocr-nano/tree/v0.3`
  - Commit SHA للوسم `v0.3`: `97a3e5406edc0227eb425f3b02ff630fc7657a33`
  - Commit SHA لفرع `main`: `b3157e420201d422bbc0bfbffcc0a82cf30d3817` (`2026-12-19T16:25:05Z`) — **متطابق 100% في الملفات مع `v0.3` (`0` فروقات)**
- **GitHub:** `https://github.com/ahmadmhmdsy/arabic-ocr-nano/tree/v0.3`
  - Commit SHA للوسم `v0.3`: `c21b5b10b1f4ad70ec514b5aab9fcda9fcd746d9` (`2026-12-19T16:26:11Z`) — **متطابق 100% مع `main` (`ahead_by: 0, behind_by: 0`)**
  - ملاحظة: قائمة Releases في GitHub تعرض `v0.1` و`v0.1.1` فقط، بينما `v0.2` و`v0.3` منشورتان كـ Git Tags فقط.
- **ملاحظة ترخيص مهمة:**
  - `LICENSE`: MIT للشيفرة فقط (ويحمل سطراً قديماً غير محدّث يقول `research-use-only -> see LICENSE-MODELS` بينما الملف غير موجود).
  - `LICENSE-WEIGHTS.md` و`README.md`: الأوزان بترخيص **CC BY-SA 4.0** (الاستخدام التجاري مسموح مع الإسناد ونشر الأوزان المعدّلة بنفس الترخيص؛ والنصوص المستخرجة ملك للمستخدم).
  - `LICENSE-WEIGHTS.md` يذكر `det.safetensors` و`rec.safetensors` بالاسم ولا يسرد صراحةً `lm.safetensors` أو `*.onnx`، بينما `README.md` يوضّح أن CC BY-SA 4.0 يغطي جميع صيغ الأوزان.

## 2. مسار حفظ النظام داخل المشروع
- المسار المختار: **`vendor/arabic-ocr-nano/v0.3/`** (في جذر المشروع، معزول تماماً عن `src/` و`public/` و`dist/` و`android/` و`android-web/`).
- سبب الاختيار:
  - لا توجد أي مكتبات أو نماذج OCR سابقة في المشروع (الموجود فقط `onnxruntime-web@1.31.1` مخصّص لمحرك TTS في `public/maktabatuna/tts/`).
  - `scripts/prepare-android-web.mjs` ينسخ `public/maktabatuna/` إلى `android-web/` ثم إلى APK؛ وضع OCR في `public/` كان سيلوّث نسختي الويب وأندرويد فوراً.
  - بنية `vendor/arabic-ocr-nano/v0.3/` تسمح لاحقاً بإضافة `v0.4/` أو استبدال النسخة دون المساس بأي ملف في التطبيق.

## 3. قائمة الملفات المنزّلة وأحجامها
- الإجمالي: **33 ملفاً** بحجم **18,866,097 بايت (17.99 MiB)** + ملف القفل `MANIFEST.sha256.json` + مجلد `sandbox/` المستقل (الحجم الكلي للمجلد `20M`).
- الشيفرة المصدرية (`arabic_ocr_nano/`): `__init__.py` (262 B)، `__main__.py` (36 B)، `augment.py` (2,999 B)، `charset.py` (8,537 B)، `det_train.py` (11,206 B)، `detector.py` (11,364 B)، `finetune.py` (8,176 B)، `lineseg.py` (2,646 B)، `lmbeam.py` (8,336 B)، `lmbeam_np.py` (6,754 B)، `pipeline.py` (21,391 B)، `recognizer.py` (8,834 B)، `tashkeel_labels.py` (4,077 B).
- الأوزان والتهيئة (`arabic_ocr_nano/weights/`):
  - `det.int8.onnx`: `961,773 B`
  - `det.onnx`: `3,719,869 B`
  - `det.safetensors`: `3,727,704 B`
  - `rec.int8.onnx`: `959,745 B`
  - `rec.onnx`: `3,736,662 B`
  - `rec.safetensors`: `3,742,960 B`
  - `lm.safetensors`: `1,878,808 B`
  - `lm.json`: `71 B` (`{"tag": "s469k_ml50", "params": 469482, "H": 208, "layers": 2, "E": 64}`)
  - `vocab.json`: `7,620 B` (`642` رمز CTC، `blank = 0`)
- التوثيق والترخيص والتشغيل: `CITATION.cff` (436 B)، `LICENSE` (1,495 B)، `LICENSE-WEIGHTS.md` (927 B)، `NOTICE.md` (2,226 B)، `README.md` (19,426 B)، `README.ar.md` (5,948 B)، `example.py` (516 B)، `fonts.txt` (2,654 B)، `pyproject.toml` (1,076 B)، `.gitattributes` (1,519 B)، `.gitignore` من GitHub (44 B).
- لا توجد ملفات عينات أو مجلد اختبارات داخل المستودع الرسمي نفسه؛ لذا أُنشئت عينات اختبارية داخل `sandbox/samples/`.

## 4. نتائج التحقق من سلامة الملفات والبصمات SHA-256
تم التحقق برمجياً من جميع الملفات (33/33 `sizeMatch: true`) ومن مطابقة **7/7 ملفات ثنائية** لبصمات LFS الرسمية على Hugging Face:
- `det.int8.onnx`: `d00b7007c2aad66b540df1993aca155d86d8205c996d1f66e9a833a7a80af458` — **LFS-VERIFIED**
- `det.onnx`: `3e94fd4676dfd9849d24218c6192a51cb5ddc0055899afea92c7bfcd7575a332` — **LFS-VERIFIED**
- `det.safetensors`: `9b151844d1b22b16076f8c081d4009c365051e611f0dac0ea636cd083af4aca4` — **LFS-VERIFIED**
- `lm.safetensors`: `58f96dd6749af68342bdb9946727eb39f885bc81eb2619b3ff45cfad2d37f3a7` — **LFS-VERIFIED**
- `rec.int8.onnx`: `55316dbb9eba1f66e6ac981c079814c11d5efdaa89240d0ea6768dff300da120` — **LFS-VERIFIED**
- `rec.onnx`: `01629a023c0a3431ff0809a5655e906054c3f7982c6a7a478aa852b884ad5d62` — **LFS-VERIFIED**
- `rec.safetensors`: `6f8b208962d2e93d681af45904548f1995d6e7c1dcaf3e25da44852756abd94f` — **LFS-VERIFIED**

القفل الكامل محفوظ في `vendor/arabic-ocr-nano/v0.3/MANIFEST.sha256.json`.

## 5. البنية الداخلية للنظام (مُثبتة من قراءة الشيفرة وفحص التينسورات)
1. **كاشف الأسطر (`detector.py` — `LineDet`):**
   - شبكة U-Net صغيرة (~0.93M معامل، 80 تينسور في `det.safetensors`)، تُخرج خريطتَي احتمالات بنصف الدقة (`[1, 2, H/2, W/2]`):
     - القناة `0`: نواة السطر (`CORE = 0.4` من الارتفاع، مشذّبة الجوانب بـ `END = 0.2`).
     - القناة `1`: القناع الكامل للسطر.
   - المراحل: حشو الصور العريضة (`W > 1.4*H`) ← تحجيم للارتفاع `IN_H = 1024` ← حشو لمضاعفات `16` ← تطبيع الحبر `(255 - gray)/255` ← استدلال ← sigmoid ← إعادة تحجيم تلقائي (`norm_h=7.0`, `norm_tol=2.0`) للخطوط الكبيرة جداً ← تصفية النوى الضعيفة (`conf=0.8`, `min_h=0.5`) ← نمو نحو أقرب نواة (`assign="nearest"` عبر `distanceTransformWithLabels` بحد مسافة `64` ومدى عمودي `reach=0.75`).
2. **نموذج التعرف (`recognizer.py` — `LineNet`):**
   - بنية CRNN-CTC (~0.92M معامل؛ 52 تينسور شاملة إحصائيات BatchNorm = `934,697` عنصر في `rec.safetensors`): 7 طبقات Conv2d+BN+ReLU مع MaxPool غير متماثل `((2,2), (2,1), (2,1))` ← متوسط الصفوف الرأسية الأربعة (`mean`, وتدعم البنية نظرياً `vflat` و`attn` غير المستخدَمَين في الأوزان الرسمية) ← طبقة **BiLSTM** (`hidden=128` لكل اتجاه ← `256`) ← طبقة `Linear(256, 642)`.
   - تُعالج كل صورة سطر بارتفاع `32px` وعرض مضاعف لـ `4`، وتُنتج `W/2` إطاراً زمنياً × `642` رمزاً.
3. **ترتيب القراءة والتقسيم (`pipeline.py` و`lineseg.py`):**
   - `rows_of`: تجميع الصناديق أفقياً في صفوف من الأعلى للأسفل، ثم من اليمين إلى اليسار داخل الصف.
   - `reading_order`: خوارزمية XY-cut عودية تفصل الأعمدة من اليمين أولاً إذا وُجد فراغ رأسي >= `columns * median_line_height`، مع قواعد خاصة للأبيات الشعرية (`_is_verse`) والجداول البسيطة (`_is_table`).
   - مسار الأسطر المفردة: تجاوز الكاشف عند `strip_aspect=4.0`، واحتياطي `short_aspect=1.0` للسطر الواحد القصير (ميزة جديدة في `v0.3`).
4. **اتجاه الكتابة العربية والحركات والأرقام:**
   - القاموس (`642` رمزاً): `<blank>` (1) + `36` حرفاً عربياً أساسياً × `15` فئة تشكيل (`540`) + `20` رقماً (`0-9` و`٠-٩`) + `18` علامة ترقيم ومسافة + `52` حرفاً لاتينياً (`A-Za-z`) + `11` رمزاً إضافياً (`+=&@*#[]_$`).
   - إطارات CTC تُقرأ من **اليمين إلى اليسار** (`reversed(seq)`).
   - `charset.from_scan_order` يعكس مقاطع LTR (الأرقام والحروف اللاتينية) وفق قواعد Unicode Bidi (`W2–W7, N1–N2, I2`) مع تطبيع NFC للشدة والحركات (`tashkeel_labels.py`).
5. **دور نموذج اللغة المضاف في `v0.3` (`lmbeam.py` و`lmbeam_np.py`):**
   - نموذج GRU من طبقتين (`layers=2`, `H=208`, `E=64`, **`469,482` معامل**) فوق **`138`** رمزاً (137 حرفاً أساسياً + `0` كحدّ بداية/نهاية السطر).
   - **لا يقيّم الحركات/التشكيل** (`TOKB` يسقط الحرف مع حركته إلى حرفه الأساسي فقط)، ويُدمج داخل **CTC Prefix Beam Search** (`beam=16`, `lm_alpha=0.7`, `lm_beta=0.5`, `lm_squeeze=-0.01`, `topk=8`, `prune=-10.0`).
   - **ملاحظة تقنية دقيقة في `recognizer.py:146`:** رغم أن القالب `ONNX` يضبط `lm_ckpt=""`، فإن الشيفرة تستدعي `_beam()` متى كان `self.lm is not None` حتى لو كانت `self.sess` هي ONNX، لكن `_beam()` نفسه يستدعي `torch.log_softmax` ولذلك يظل مشروطاً بوجود PyTorch!
   - **عناصر غير مُرفقة فعلياً في `v0.3`:** `order="z7"` و`hf="tag"|"drop"` يرفعان `ValueError`، وأسماء `ppdet`/`ppocr`/`tesseract` مجرد تعليقات وليست مسجّلة في `FINDERS`/`RECOGNISERS`.

## 6. جميع إعدادات `Config` والواجهات الداخلية
| الخيار | القيمة الافتراضية | النطاق / الخيارات | PyTorch | ONNX | التأثير |
|---|---|---|---|---|---|
| `finder` | `"ourdet"` | فعلياً `"ourdet"` فقط | نعم | نعم | كاشف الأسطر |
| `recogniser` | `"ours"` | فعلياً `"ours"` فقط | نعم | نعم | متعرّف الأسطر |
| `det_ckpt` | `det.safetensors` / `det.onnx` | مسار ملف أو اسم وزن | نعم | نعم | الدقة والسرعة والحجم |
| `rec_ckpt` | `rec.safetensors` / `rec.onnx` | مسار ملف أو اسم وزن | نعم | نعم | الدقة والسرعة والحجم |
| `device` | تلقائي (`cuda` أو `cpu`) | `"cpu"` / `"cuda"` | نعم | نعم | جهاز الاستدلال |
| `lm_ckpt` | `lm.safetensors` (مع Torch) / `""` | مسار `.safetensors` أو `""` | نعم | غير مُفعّل بدون Torch | تفعيل/تعطيل نموذج اللغة |
| `lm_alpha` | `0.7` | float (غالباً `0.3–1.2`) | نعم | — | وزن نموذج اللغة |
| `lm_beta` | `0.5` | float (غالباً `0.0–1.0`) | نعم | — | مكافأة طول/حروف |
| `beam` | `16` | int (`4–32`) | نعم | — | عرض الحزمة (السرعة مقابل الدقة) |
| `lm_impl` | `"auto"` | `"auto"` / `"torch"` / `"numpy"` | نعم | — | تسريع NumPy على CPU |
| `lm_squeeze` | `-0.01` | `0` أو سالب (log-prob) | نعم | — | دمج الإطارات الواثقة لتقليل خطوات LM |
| `thr`, `thr_full` | `0.5`, `0.5` | `0.1–0.9` | نعم | نعم | حساسية نواة وقناع السطر |
| `conf`, `min_h` | `0.8`, `0.5` | `0.0–1.0` | نعم | نعم | تصفية النوى الضعيفة/القصيرة |
| `assign`, `reach` | `"nearest"`, `0.75` | `"nearest"`/`"max"`, float | نعم | نعم | فصل الأسطر المتقاربة |
| `norm_h`, `norm_tol` | `7.0`, `2.0` | float (`0` = تعطيل) | نعم | نعم | إعادة تحجيم للخطوط الضخمة |
| `det_max_up` | `0.0` | float (`0` = تعطيل) | نعم | نعم | سقف تكبير الصور الصغيرة |
| `tight`, `gv` | `True`, `0.0` | bool / float | نعم | نعم | قص الهوامش البيضاء رأسياً |
| `strip_aspect`, `strip_tight` | `4.0`, `True` | float / bool | نعم | نعم | تجاوز الكاشف لصور السطر المفرد |
| `short_aspect` | `1.0` | float (`0` = تعطيل) | نعم | نعم | احتياطي السطر الواحد القصير (`v0.3`) |
| `table_w`, `table_pair` | `8.0`, `0.7` | float | نعم | نعم | كشف الجداول البسيطة |
| `verse_ratio`, `verse_gap`, `verse_w` | `0.0`, `3.5`, `11.0` | float | نعم | نعم | كشف الأبيات الشعرية |
| `columns` | `1.0` | float (`0` = تعطيل) | نعم | نعم | ترتيب الأعمدة من اليمين |
| `auto_invert` | `True` | bool | نعم | نعم | عكس النص الفاتح على خلفية داكنة |
| `my`, `mx` | `0.0`, `0.0` | float | نعم | نعم | هوامش قص إضافية |
| `order`, `hf` | `"rules"`, `""` | `"z7"` و`"tag"/"drop"` غير مدعومة في v0.3 | — | — | يرفعان `ValueError` |

**خيارات موجودة في الفئات الداخلية وغير مكشوفة في `Config`:**
- في `OurDet`: `grow=1.0`, `split=True`, `min_w=1.0`.
- في `Ours`: `H=32`, `stretch=False` (تمديد التباين بين المئين 2 و90)، `topk=8`, `bs=64` (حجم الدفعة).
- للتدريب/التحسين: `finetune.py` (`--train`, `--val`, `--out`, `--init`, `--steps`, `--batch`, `--lr`, `--aug`, `--freeze_trunk`, `--eval_every`, `--device`, `--seed`, `--onnx`) و`det_train.py` (يشمل `--scratch`, `--c`, `--val_crops`, `--workers`).

## 7. نتائج الاختبار التجريبي الفعلية (منفّذة عبر `onnxruntime-web@1.31.1` WASM SIMD)
- **بيئة التنفيذ:** Node.js `v22.24.0` + `onnxruntime-web@1.31.1` (WASM SIMD أحادي الخيط)، عمليتان منفصلتان لضمان قياس ذاكرة RSS عادل.
- **العينات (خط `AmiriLocal` مرسوم بـ Chromium):**
  1. `sample_book_page.pgm` (920×640، 6 أسطر مع حركات وأرقام وترقيم)
  2. `sample_inverted_page.pgm` (900×420، خلفية داكنة ونص فاتح)
  3. `sample_single_line.pgm` (840×96، سطر مفرد — تجاوز الكاشف تلقائياً)

| المسار | التحميل | ذروة RSS | `book_page` الزمن (det+rec) | `book_page` CER | `inverted_page` الزمن | `inverted_page` CER | `single_line` الزمن | `single_line` CER |
|---|---|---|---|---|---|---|---|---|
| **ONNX FP32** | `334.1 ms` | `566.1 MB` | `4916.0 ms` (`4164.7` + `581.8`) | `0.36%` | `4315.1 ms` (`3955.0` + `217.0`) | `0.00%` | `131.5 ms` (`0` + `121.7`) | `0.00%` |
| **ONNX INT8** | `362.3 ms` | `757.2 MB` | `3902.1 ms` (`3376.0` + `305.7`) | `0.00%` | `2672.1 ms` (`2465.0` + `133.0`) | `1.01%` | `82.4 ms` (`0` + `74.4`) | `0.00%` |

- **ملاحظة جوهرية:** على WASM SIMD أحادي الخيط كان INT8 **أسرع بـ 1.26–1.61×** و**أصغر بـ 4×** على القرص (`1.92 MiB` مقابل `7.46 MiB`)، لكنه استهلك **+191 MB ذاكرة RSS إضافية** (`757.2 MB` مقابل `566.1 MB`)! بينما على Python/x86 الأصلي يذكر `README.md` أن FP32 هو الأسرع (`0.53–0.79 s/page`) وأن INT8 أبطأ (`1.00–1.51 s/page`).
- **مسار PyTorch (+LM وبدون LM):** **لم يُنفَّذ في هذه الحاوية** لأن `torch` و`safetensors` و`numpy` و`cv2` و`PIL` غير مثبّتة، وتثبيتها يهدد مساحة الحاوية (4 GiB RAM-backed دون swap).
- **مخرجات الاختبار المحفوظة:** `sandbox/out/results_fp32.jsonl`، `sandbox/out/results_int8.jsonl`، وملفات `.txt` لكل عينة.
