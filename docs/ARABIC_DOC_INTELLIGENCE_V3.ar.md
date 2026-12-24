# وثيقة البحث والتصميم المعماري الشامل — منظومة فهم المستندات العربية v3 في «مكتبتنا»

**التاريخ:** 23 ديسمبر 2026  
**الحالة:** معتمد للتنفيذ المرحلي (A → J) ضمن نطاق البحث والتصميم والتطوير دون بناء APK نهائي أو المساس بـ `abl-local-library v2` أو `externalPages`.  
**المرجع الأساسي:** تطوير نواة `Waraqa v1 INT8` (`Apache-2.0`) من مجرّد OCR نصي مسطّح إلى **منظومة فهم بنيوي للصفحة العربية (Arabic Document Intelligence v3)**.

---

## 1) تحليل المنظومة الحالية وأوجه القصور الجذرية (قبل التطوير)

بفحص الكود الفعلي داخل المستودع (`OcrContracts.kt`, `PageLayoutAnalyzer.kt`, `ArabicImageOps.kt`, `OcrPipeline.kt`, `WaraqaDecoder.kt`, `OcrDatabase.kt`, `MaktabatunaOcrPlugin.kt`, `19-footnote-engine.js`, `22-ocr-coordinator.js`, `tts-reader-ui.js`, `tts-chunker.js`) وبالمقارنة مع تقرير المرحلة الرابعة (`ocr-phase4-lab/PHASE4_REPORT.ar.md`):

| # | الخلل الجذري المكتشف | موقعه الفعلي في الكود | الأثر العملي على المستخدم |
|---|---|---|---|
| 1 | **غياب نموذج بنية الصفحة الموحّد (Document DOM)** | `OcrContracts.kt` (`OcrRegionType` يضم 5 قيم فقط)، `OcrDatabase.kt` (جدول `ocr_blocks` مسطّح بلا علاقات) | لا يمكن تمثيل `IMAGE`/`FIGURE`, `DIAGRAM`, `CAPTION`, `HEADER`, `FOOTER`, `PAGE_NUMBER`, `HEADING`, `POETRY`, `QUOTE`, `EQUATION`, `MARGINAL_NOTE`, `TABLE_CELL` ولا علاقاتها. |
| 2 | **تسرّب نصوص الصور والمخططات إلى المتن** | `OcrPipeline.kt:114–185` + `PageLayoutAnalyzer.kt` | كاشف السطور `lines.onnx` يلتقط الكلمات داخل الصور والأشكال التوضيحية ويدمجها مباشرة داخل `rawText` دون عزل العنصر البصري أو وضع علامة `[صورة]`. |
| 3 | **فصل الحواشي يعتمد على فجوة سفلية ساذجة فقط** | `PageLayoutAnalyzer.kt:114–129` (`imgH * 0.52`, `gap >= 2.2 * medH`) | يفشل في الصفحات ذات الخط الفاصل بمسافة ضيقة، والصفحات بلا فجوة (خط أصغر فقط)، والحواشي الجانبية التراثية، وتكملة الحاشية من صفحة سابقة، كما لا تُستدعى `MaktabatunaFootnoteEngine` لربط الإحالات! |
| 4 | **الجداول تُفقد بنيتها وتُسطّح بمسافة واحدة** | `PageLayoutAnalyzer.kt:208–232` (سقف `<= 14` صفاً، عمودين فقط) + `OcrPipeline.kt:179–182` | الجداول الكبيرة (>14 صفاً) أو ذات 3+ أعمدة تنهار، والخلية تُدمج بالمتن بلا `HTML`/`Markdown`/`JSON` منظم، وأبيات الشعر المشطَّرة تُوسم خطأً كـ `TABLE_CANDIDATE`. |
| 5 | **ترتيب القراءة يتعثر في مشكلة «شكل L» والعناصر العابرة للأعمدة** | `PageLayoutAnalyzer.kt:256–288` | العناوين الممتدة بعرض الصفحة أو الصور الوسطية تكسر قطع `XY-Cut` التقليدي فتخلط الأعمدة أو تضع الرأس/رقم الصفحة وسط المتن. |
| 6 | **غياب كاشفات الخطوط الفاصلة والإطارات والعناصر البصرية** | `ArabicImageOps.kt` | لا يوجد كشف للخطوط الأفقية/الرأسية (فواصل الحواشي وشبكات الجداول)، ولا كشف للمناطق غير النصية (صور/مخططات)، ولا إزالة لإطارات الصفحات التراثية الزخرفية. |
| 7 | **فجوة الفهرسة في `ocr_fts` وعدم عزل مناطق القراءة الصوتية (TTS)** | `OcrDatabase.kt:251–258`, `tts-reader-ui.js:117`, `tts-chunker.js:241` | `ocr_fts` يضم المتن والحاشية فقط (بلا `table_text`, `caption_text`, `heading_text`, `figure_text`)، وTTS يقرأ النص المسطّح فيخلط الصور والجداول وأرقام الصفحات بالمتن. |
| 8 | **إهمال حالات تراثية ومختلطة لم تُذكر في المتطلبات الأولية** | `OcrPipeline.kt`, `WaraqaDecoder.kt` | الصفحات المزدوجة (Spread)، الإحالة العابرة للصفحات، التشكيل المهلوس مقابل الأصلي، الأرقام المختلطة والرموز القرآنية `ﷺ`/`﴿...﴾`، الحواشي المحشورة في الهوامش الجانبية (عمودياً/مائلاً)، تسرب حبر الوجه الخلفي (Bleed-through)، والأختام المطبوعة فوق النص. |

---

## 2) خلاصة البحث العلمي والتقني العميق (أبحاث ومستودعات موثّقة)

> لم يُخترع أي رقم أو معيار؛ كل مرجع أدناه جرى فحصه والتحقق من ورقته العلمية أو مستودعه الرسمي وترخيصه.

### أ. المعايير ومجموعات البيانات المرجعية العربية
1. **KITAB-Bench** (`arXiv:2502.14949`, ACL, MIT License) — [mbzuai-oryx/KITAB-Bench](https://github.com/mbzuai-oryx/KITAB-Bench)
   - `8,809` عينة عبر `9` مجالات و`36` مجالاً فرعياً (نصوص مطبوعة ويدوية، جداول، تقارير مالية/قانونية، مخططات، `21` نوع رسم بياني).
   - مقاييس متخصصة: `CER`, `MARS` (Markdown), `TEDS` (Table Edit Distance), `SCRM` (Charts).
2. **Misraj-DocOCR** (`arXiv:2509.18174`, Apache-2.0) — [Misraj/Misraj-DocOCR](https://huggingface.co/datasets/Misraj/Misraj-DocOCR)
   - `400` صفحة عربية موثّقة يدوياً تشمل الجداول (HTML/Markdown)، الحواشي، القوائم، المعادلات، وتعدد الأعمدة. استُخدمت عينة من 8 صفحات منها سابقاً في `ocr-phase4-lab/` خارج بيانات تدريب Waraqa وNano.
3. **AraMS-28k** (`arXiv:2608.26921`, 2026) — [arXiv:2608.26921](https://arxiv.org/abs/2608.26921)
   - `28,600` سطر مخطوط عربي تاريخي عبر 14 كتاباً (نسخ، رقعة، مغربي) مع وسوم صريحة للهوامش ومرساة الإدراج (Insertion-Anchor)، ونسختين (مشكولة ومجرّدة). مرجع أساسي لتطوير ربط الحواشي الجانبية بالمتن.
4. **HAAM** (Hierarchical Dataset of Ancient Arabic Manuscripts — Zenodo) — يقدّم وسوماً هرمية (COCO bboxes + polygons) لتحليل تخطيط المخطوطات.

### ب. نماذج OCR العربية وفهم المستندات (المقارنة بالأدلة)

| النموذج / المشروع | المرجع العلمي / المستودع | الحجم / التنسيق | الترخيص | الدقة / الملاحظة | القرار لمكتبتنا (Android Offline) |
|---|---|---|---|---|---|
| **Waraqa v1 INT8** (Lines + Rec) | [ieasybooks-org/waraqa](https://huggingface.co/ieasybooks-org/waraqa) | `18.36 MiB` ONNX (`lines.onnx` 4.6MB + `v1-int8.onnx` 13.8MB) | **Apache-2.0** | `CER norm 2.83%`, `Recall 95.31%` على 7 كتب Misraj حقيقية؛ `0.09%` على التراث والشعر! | **يبقى المحرك الأساسي المعتمد** (لا يُستبدل قبل بديل مثبت بالتجربة). |
| **Waraqa aux: `book/layout.onnx`** (Docling Heron fine-tuned 20-class) | [ieasybooks-org/waraqa](https://huggingface.co/ieasybooks-org/waraqa) | `171.77 MB` ONNX | **Apache-2.0** | 20 فئة تراثية (`matn`, `sharh`, `hashiya`, `footnote`, `figure`, `table`, `couplets`...) | **مرشّح مستقبلي للتنزيل الاختياري المتقدم** (ثقيل جداً كحزمة افتراضية). |
| **Waraqa aux: `book/tables.onnx`** (`SLANet+`) | [PaddleOCR / SLANet+](https://www.paddleocr.ai/main/en/version3.x/module_usage/table_structure_recognition.html) | `7.76 MB` ONNX (~6.9MB Paddle) | **Apache-2.0** | ممتاز للجداول السلكية وغير السلكية (`PP-LCNet + CSP-PAN + SLA Head`, 8-point loc) | **أول مرشح خفيف لتنزيل اختياري لاحق للجداول المعقدة**. |
| **PP-DocLayout-S** (`PicoDet-S`) | PaddleOCR / PP-StructureV3 | **`~4.8 MB`** | **Apache-2.0** | كاشف تخطيط سريع جداً مناسب للهواتف والأجهزة المحدودة (أصغر 35× من Heron!) | **أفضل مرشح بحثي لدمج كاشف تخطيط عصبي اختياري مستقبلاً** بعد تدريبه/ضبطه على بيانات عربية. |
| **PP-DocLayout-M / L** | PaddleOCR / PP-StructureV3 | `22.6 MB` / `123.8 MB` | **Apache-2.0** | دقة أعلى مقابل عبء ذاكرة وزمن أكبر | مرجع مقارنة فقط (M مقبول كتنزيل اختياري مستقبلاً، L للخوادم/الحواسيب). |
| **DocLayout-YOLO** (`YOLOv10` based) | [opendatalab/DocLayout-YOLO](https://github.com/opendatalab/DocLayout-YOLO) | `~75 MB` FP32 (~15–20MB INT8) | **Apache-2.0** | قوي في الكتب العلمية والتخطيط الكثيف لكنه غير مضبوط للتراث العربي افتراضياً | مرجع مقارنة. |
| **Baseer** (`Qwen2.5-VL-3B`) | `arXiv:2509.18174` (Misraj AI) | ~6 GB+ (3B VLM) | Apache-2.0 | يتصدر Misraj-DocOCR بنيوياً (`TEDS ~66`, `WER ~0.25`) | **خارج نطاق التشغيل المحلي الخفيف على الهواتف** (للمقارنة البحثية فقط). |
| **Nuqta-0.8B / 4B** | `arXiv:2612.03484` (Dec 2026) | `~765 MB` / `~3.57 GB` (GGUF) | Apache-2.0 | أفضل التزام بالتشكيل الموجود فعلاً دون هلوسة (`Faithful Tashkeel`) | ضخم جداً على الهواتف الاقتصادية (`1.6–6 GB RAM`)؛ **نستلهم منه مبدأ عدم هلوسة التشكيل**. |
| **Qalam** (`SwinV2 + RoBERTa`) | `arXiv:2407.13559` (2024) | ضخم (ثنائي المرحلة) | بحثي/مفتوح | `WER 0.80%` HWR و`1.18%` OCR على التشكيل الكثيف | مرجع بحثي للخط اليدوي والتشكيل. |
| **PP-FormulaNet-S** / **UniMERNet** | PaddleOCR / OpenDataLab | `224 MB` / `1.53 GB` | Apache-2.0 | تحويل المعادلات إلى LaTeX | مؤجل لحزمة علمية اختيارية (غير مناسب مدمجاً افتراضياً). |
| **UVDoc / DewarpNet** | `arXiv:2306.03417` / ICCV 2019 | شبكات ثنائية المسار | MIT / CC BY 4.0 (بيانات) | تصحيح انحناء الصفحات بالشبكات ثلاثية الأبعاد | مؤجل كطبقة اختيارية لكاميرا الهاتف؛ نبدأ بتصحيح الميل + قص الإطار + تسطيح الظلال. |

### ج. خوارزمية ترتيب القراءة الحديثة
- **XY-Cut++: Advanced Layout Ordering via Hierarchical Mask Mechanism** (`arXiv:2504.10258`, Shuai Liu et al., 2025) — [arXiv:2504.10258](https://arxiv.org/abs/2504.10258)
  - المنهجية: **(1) المعالجة المسبقة بالأقنعة (Pre-Masking)** لعزل العناصر العابرة للأعمدة (العناوين الممتدة، الرؤوس، التذييلات، الصور والجداول الكبيرة) وحل مشكلة «شكل L»، **(2) التقطيع المتكيف متعدد المستويات (Adaptive XY/YX Cut)**، **(3) إعادة الإدراج المكاني-المنطقي** وفق الترتيب الـ RTL للعربية.
  - حققت `98.8 BLEU` على `DocBench-100` بسرعة عالية جداً وبدون حمل عصبي إضافي — **مثالية لتنفيذها محلياً بالكامل على Android!**

---

## 3) القرارات المعمارية المعتمدة (Arabic Document Intelligence v3)

### المبدأ الحاكم: **معمارية هجينة طبقية دون إنترنت، بدون نماذج ضخمة إضافية، وبدون ازدواجية!**

1. **التمسك بـ `Waraqa v1 INT8` كمحرك سطور أساسي (`18.36 MiB`, `Apache-2.0`)** مع توثيق `PP-DocLayout-S (~4.8 MB)` و`SLANet+ (~7.8 MB)` كحزم اختيارية مستقبلية قابلة للتنزيل بعد `Gate 0`.
2. **فصل صارم للطبقات الست للصفحة (Non-Destructive Layered Model):**
   1. الصورة الأصلية للصفحة (مرجع SAF).
   2. المناطق الهندسية والبصرية المكتشفة (نصوص، خطوط فاصلة، إطارات، صور/مخططات، شبكات جداول).
   3. النص الخام المستخرج (`raw_text` — لا يُمحى أبداً).
   4. البنية المنطقية الموحدة (`OcrPageDocument`: عناصر + علاقات + ترتيب قراءة + جداول + صور + حواشٍ مرتبطة).
   5. المخرجات المنسّقة (`text`, `markdown`, `html`, `json`, `raw`, `ttsBodyText`).
   6. التعديلات اليدوية للمستخدم (`user_edited_text`).
3. **إبقاء الحدود النظيفة للحواشي (صفر محرك حواشٍ ثالث):**
   - `PageLayoutAnalyzer` (Kotlin) و`analyzeGeometricLayout` (JS) يكتشفان **الإشارات الهندسية فقط** (خطوط فاصلة، فجوات، نسب أحجام الخطوط، هوامش جانبية، مربعات).
   - `MaktabatunaFootnoteEngine` (`19-footnote-engine.js`) يظل **المالك الحصري للربط اللغوي والمنطقي** (`(1) ↔ (1)`، تصنيف نوع الهامش، تكملة الهامش من الصفحة السابقة، التعليقات الجانبية)، مع توسعته بدالة `analyzeStructuredPage()` تقبل الأدلة الهندسية.
4. **عزل الصور والمخططات والجداول قبل بناء المتن:**
   - تُكتشف المناطق البصرية (`IMAGE`, `FIGURE`, `DIAGRAM`) هندسياً ولونياً وبالتباين المحلي، وتُقنَّع أسطر النص الداخلية لها كـ `internalText` **دون تسريبها إلى `MAIN_TEXT` أو `TTS`**, مع حفظ حدودها وتعليقها (`CAPTION`) ووضع علامة `[صورة: fig_1]` / `[مخطط: diag_1]` في موقعها المنطقي.
   - تُبنى الجداول السلكية وغير السلكية (2..N عمود، بلا سقف 14 صفاً، بترتيب RTL، وتمييز `POETRY` المشطَّر عنها) وتُحفظ بصورة منظمة (`rows`, `headers`, `markdown`, `html`, `confidence`, `needsReview`) وتُعزل عن المتن بعلامة `[جدول: tbl_1]`.
5. **XY-Cut++ RTL لترتيب القراءة:**
   - استبعاد الرؤوس والتذييلات وأرقام الصفحات والإطارات أولاً.
   - تقنيع العناصر العابرة للأعمدة (عناوين عريضة، صور، جداول، منطقة الحواشي السفلية).
   - تقطيع تكيّفي `XY/YX` بالاتجاه العربي (يمين ← يسار، أعلى ← أسفل).
   - إعادة إدراج العناصر المقنّعة في مواضعها المنطقية.
6. **توسيع `maktabatuna_ocr.db` إلى الإصدار `v3` (ترحيل أمامي غير هدّام):**
   - إضافة أعمدة/جداول: `document_json`, `ocr_elements`, `ocr_relations`.
   - توسيع `ocr_fts` بأعمدة مستقلة: `searchable_text`, `footnote_text`, `table_text`, `caption_text`, `heading_text`, `figure_text` مع الحفاظ على توافق API 26–29 وتراجع `LIKE`.
7. **تكامل TTS الواعي بالبنية:**
   - قراءة المتن والعناوين والفقرات والاقتباسات والشعر بالترتيب المنطقي فقط افتراضياً، واستبعاد محتويات الصور والجداول والحواشي والرؤوس وأرقام الصفحات إلا بطلب صريح من المستخدم.

---

## 4) خطة التنفيذ المرحلي (A → J) والمخاطر

| المرحلة | الملفات المتأثرة | معيار النجاح |
|---|---|---|
| **A. النموذج البنيوي** | `OcrContracts.kt`, `OcrDatabase.kt` (v3), `23-ocr-document-model.js` | دعم 19 نوع عنصر + علاقات + 6 طبقات غير هدّامة + ترحيل v2→v3 |
| **B. تحليل التخطيط** | `ArabicImageOps.kt`, `PageLayoutAnalyzer.kt`, `23-ocr-document-model.js` | كشف الخطوط الفاصلة والإطارات، المناطق البصرية، الأعمدة، والرؤوس/التذييلات |
| **C. المتون والحواشي** | `19-footnote-engine.js` (`analyzeStructuredPage`), `OcrDocumentBuilder.kt` | فصل حواشٍ سفلية/جانبية/بلا فاصل/تكملة صفحة + ربط الإحالات |
| **D. الصور والأشكال** | `ArabicImageOps.kt`, `OcrPipeline.kt`, `OcrDocumentBuilder.kt`, `23-ocr-document-model.js` | صفر تسريب لنص الصورة داخل المتن + حفظ الإحداثيات والتعليق |
| **E. الجداول والمخططات** | `PageLayoutAnalyzer.kt`, `OcrDocumentBuilder.kt`, `23-ocr-document-model.js` | جداول 2..N عمود بلا سقف 14 صفاً، تمثيل MD/HTML/JSON، تمييز الشعر |
| **F. ترتيب القراءة** | `PageLayoutAnalyzer.kt`, `23-ocr-document-model.js` | خوارزمية XY-Cut++ RTL مع Pre-Masking للعناصر العابرة |
| **G. التحسين العربي** | `ArabicImageOps.kt`, `WaraqaDecoder.kt` | كشف نزف الحبر، عدم هلوسة التشكيل، حفظ `ﷺ`/`﴿...﴾`/الأرقام المختلطة |
| **H. الدمج الشامل** | `MaktabatunaOcrPlugin.kt`, `22-ocr-coordinator.js`, `20-ocr-ui.css`, `tts-reader-ui.js`, `tts-chunker.js` | قارئ منظم + بحث مفرّق بالمناطق + تصدير 5 صيغ + TTS نقي |
| **I. التقييم والقياس** | `tests/arabic-doc-eval.mjs`, `tests/ocr-coordinator.test.mjs` | قياس **قبل vs بعد** على 18 حالة عربية مرجعية بـ 13 مقياساً بنيوياً |
| **J. التحقق والتوثيق** | `compile_applet`, `lint_applet`, `playwright-cli`, فحص Kotlin الساكن | صفر أخطاء، إزالة الميت من الكود، تقرير نهائي صادق وموثّق |

### المخاطر والقيود الحقيقية
- عدم توفر JDK 21 / Gradle / Android SDK / جهاز ARM64 في هذه الحاوية → تُختبر الخوارزميات النقية وواجهات DOM فعلياً عبر Node وPlaywright، بينما تبقى اختبارات JUnit و`Gate 0` العتادي موثّقة كعائق بيئة حقيقي دون اختلاق أي نتائج.
- اكتشاف الصور والمخططات بالرؤية الحاسوبية الكلاسيكية (بدون `PP-DocLayout-S` العصبي) أقل دقة في الرسوم الخطية الخفيفة المدمجة في خلفية بيضاء مقارنة بنموذج مدرَّب؛ لذا نحتفظ بوسم الثقة وتنبيه المراجعة وإمكانية تفعيل `PP-DocLayout-S` لاحقاً كتنزيل اختياري.

---

## 5) الحالة التنفيذية النهائية والتحقق الواقعي (ديسمبر 2026)

### أ. الإصلاحات الجذرية المنفَّذة
1. **تطبيع علامات الترقيم في تقييم الحفاظ على المحتوى** (`23-ocr-document-model.js`): إضافة `normalizeForTokenMatch` واستخدامها داخل `tokenizeWords` لإزالة خطأ القياس الكاذب (`Content Preservation 89.6%` → `100.0%` و`Missing Rate 10.4%` → `0.0%` على الحالات التركيبية الـ 18).
2. **إصلاح خط أساس تصنيف العناوين (`bodyMedH`)** (`23-ocr-document-model.js` + `OcrDocumentBuilder.kt`): احتساب الوسيط من السطور النثرية فقط دون تلويثه بالحواشي أو الهوامش، مع معالجة حالة سطرين بنسبة ارتفاع `>= 1.28` (`Layout Precision 93.1%` → `100.0%`).
3. **توحيد واجهة `buildPageDocument(input, overrideOpts)`**: قبول الخيارات كوسيط ثانٍ أو داخل `input.options`، وقبول `width`/`height` و`imageWidth`/`imageHeight`.
4. **إصلاح ترحيل قاعدة البيانات** (`OcrDatabase.kt`): رفع `DB_VERSION` من `2` إلى `3` (كان شرط `oldVersion < 3` معطّلاً)، وإضافة `requeueFailedJobs()` و`getRecentJobErrors()`.
5. **إصلاح ترتيب القراءة في عمودين RTL** (`OcrDocumentBuilder.kt`): فرز `combinedMain` بمؤشر `rowIndex * 1000 + idx` بدلاً من `y0` للحفاظ على مخرج `XY-Cut++`، وإضافة `<aside class="ocr-doc-marginalia">` في `renderHtml`، وحذف معامل `medH` غير المستخدم من `buildTableModel`.
6. **عزل المخططات في المسار المسطّح الاحتياطي** (`OcrPipeline.kt`): استبعاد `DIAGRAM_CANDIDATE` مع `FIGURE_CANDIDATE`.
7. **توسيع جسر الإضافة الأصلية** (`MaktabatunaOcrPlugin.kt` + `android-bridge.js`): تمرير خيارات المعالجة المسبقة (`enableAutoInvert`, `enableDeskew`, `enableShadowRemoval`, `enableLocalContrast`, `enableDenoise`, `enableSmallTextUpscale`, `lowConfidenceThreshold`, `heritageMode`) في `resolveProfile`، وإضافة `@PluginMethod`s لـ `retryFailedJobs` و`cancelLowPriority` و`getDiagnostics`.
8. **إصلاح 4 ثغرات في المنسّق** (`22-ocr-coordinator.js`):
   - تمرير جميع مناطق البحث (`body`, `footnote`, `table`, `caption`, `heading`, `figure`, `all`) دون اختزالها إلى `all`.
   - توحيد `buildProfileCallArgs()` لكل من `P0` و`P1`.
   - ربط `getTtsBodyText()` مباشرة بخيارات `buildTtsSafeBodyText(doc, opts)` الحية.
   - ربط `renderStructuredDocHtml()` و`renderReaderPage()` بخيارات العرض والثقة والتشكيل (عرضاً فقط دون تعديل `rawText`).

### ب. مركز إعدادات OCR المتقدم (`schemaVersion: 2`)
- مدمج داخل `#ocrSettingsAccordion` في `#v-index` بعنوان **«٥. إعدادات التعرف الضوئي وفهم المستندات (OCR)»**.
- يحفظ الإعدادات في `localStorage` (`mkt_ocr_settings_v1`) مع ترحيل آمن `v1 → v2`، وبقاء `p3BackgroundEnabled = false` و`requestedBackend = 'CPU'` افتراضياً.
- يغطي 12 مجموعة وظيفية: الحالة والتحكم الفوري، الأنماط الجاهزة (5 أنماط) وإعادة الضبط، أوضاع المعالجة والجدولة، الجودة والبروفايلات والمعالجة المسبقة، فهم بنية المستند (13 خياراً)، عرض المتن والحواشي، عرض الصور والجداول والمناطق غير المؤكدة، عتبة الثقة والمراجعة، الأداء والذاكرة والحرارة، البحث الموحّد، القراءة الصوتية (TTS)، التخزين والتشخيص، وبيانات النموذج وبصمات `SHA-256` والترخيص (`Apache-2.0`).
- تحديث واجهة الإعدادات فوري (تزامني) مع الحفاظ على الأقسام المفتوحة ودعم RTL والوضعين الفاتح والداكن وشاشات `390px`–`1440px`.

### ج. الفصل الصريح بين المقاييس التركيبية ونتائج الصفحات الحقيقية
- **تقييم هيكلي تركيبي (`tests/arabic-doc-eval.mjs` — 18 حالة إحداثيات اصطناعية، لا يقيس قراءة البكسلات):**
  - `Layout Precision`: `100.0%` | `Layout Recall`: `100.0%` | `Main vs Footnote F1`: `100.0%` | `Footnote Link Acc`: `100.0%` | `Reading Order`: `100.0%` | `Table Structure Acc`: `100.0%` | `Figure Non-Leakage`: `100.0%` | `Caption Assoc Acc`: `100.0%` | `Content Preservation`: `100.0%` | `Missing Rate`: `0.0%` | `Duplicate Rate`: `0.0%` | `TTS Stream Purity`: `100.0%` | `Overall Structural Fidelity`: `100.0%` | التصدير بـ 5 صيغ: `PASS`.
- **صفحات حقيقية من `Misraj-DocOCR` (`ocr-phase4-lab/`، WASM SIMD خيط واحد — ليس ARM64):**
  - 7 صفحات كتب حقيقية (`Waraqa v1 INT8` وفق `PHASE4_REPORT.ar.md`): `CER norm 2.83%`, `WER norm 7.69%`, `Word Recall 95.31%`, زمن `16,856 ms/صفحة`.
  - 8 صفحات حقيقية (`bench_waraqa_fp16.json` الموجود فعلياً على القرص): `CER norm 4.65%`, `WER norm 13.76%`, `CER bare 7.09%`, `CER diac 7.69%`, `Word Recall 89.02%`, زمن إجمالي `27,721.5 ms/صفحة`.
  - 3 صفحات متدهورة (`yellow_shadow`, `skew_6deg`, `low_dpi_blur`): `FP16 CER norm 14.89%` / `Recall 65.66%` (`INT8 15.16%` / `65.46%`).
  - ملف `bench_waraqa_int8.json` غير موجود فعلياً داخل `ocr-phase4-lab/results/` (الموجود فقط `bench_waraqa_fp16.json`, `bench_nano_fp32.json`, `bench_nano_int8.json`).

### د. القيود المتبقية قبل الاعتماد الكامل
1. لم تُشغَّل اختبارات JDK / Gradle / JUnit أو `Gate 0` على جهاز Android ARM64 حقيقي (غير متوفرة في بيئة الحاوية).
2. نسخة الويب المضمّنة في `android/app/src/main/assets/public/maktabatuna/js/` قديمة ولا تحتوي بعد على `22-ocr-coordinator.js` و`23-ocr-document-model.js` (تحتاج مزامنة عبر `scripts/prepare-android-web.mjs` قبل أي بناء Android مستقبلي خارج هذه المهمة).
3. لا توجد حزمة APK/AAB مبنية أو مرفوعة تطبيقاً للقيد الإلزامي للمهمة.

