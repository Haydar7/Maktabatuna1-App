# بيئة الاختبار المستقلة — Arabic OCR Nano v0.3

هذه البيئة معزولة تماماً داخل `vendor/arabic-ocr-nano/v0.3/sandbox/` ولا تعدّل أي ملف من ملفات تطبيق «مكتبتنا» أو قاعدة بياناته أو مشروع Android.

## 1. تشغيل مساري ONNX FP32 وONNX INT8 محلياً (مُفعّل ويعمل في هذه البيئة)
تعتمد الأداة على `onnxruntime-web@1.31.1` المثبّت مسبقاً في المشروع (وضع WASM SIMD أحادي الخيط):

```bash
# تشغيل كل العينات على FP32 و INT8 مع حفظ النتائج في sandbox/out/
node vendor/arabic-ocr-nano/v0.3/sandbox/run_ocr_onnx.mjs

# تشغيل صورة واحدة فقط
node vendor/arabic-ocr-nano/v0.3/sandbox/run_ocr_onnx.mjs --single --mode=fp32

# تشغيل ملفات PGM مخصصة
node vendor/arabic-ocr-nano/v0.3/sandbox/run_ocr_onnx.mjs --mode=both path/to/page1.pgm path/to/page2.pgm
```

المخرجات المحفوظة:
- `sandbox/out/results_fp32.jsonl` و`sandbox/out/results_int8.jsonl` (النص، مربعات الأسطر، درجات الثقة، الزمن، الذاكرة، نسبة الخطأ CER).
- `sandbox/out/<sample>.<mode>.txt` (النص المستخرج بترتيب القراءة لكل عينة).

## 2. تشغيل مساري PyTorch (مع وبدون نموذج اللغة v0.3) على جهاز يدعم Python/PyTorch
لم يُنفَّذ مسار PyTorch داخل هذه الحاوية لأن `torch` و`safetensors` و`numpy` و`opencv-python-headless` و`pillow` غير مثبّتة، ومساحة الحاوية محدودة بالذاكرة العشوائية (4 GiB دون swap). لتشغيله خارجياً:

```bash
cd vendor/arabic-ocr-nano/v0.3
python3 -m venv .venv && source .venv/bin/activate
pip install ".[torch]"   # لتشغيل PyTorch + نموذج اللغة v0.3 (أو ".[onnx]" لـ ONNX Runtime Python)

# PyTorch + نموذج اللغة (الإعداد الافتراضي v0.3)
python -m arabic_ocr_nano.pipeline sandbox/samples/sample_book_page.png --json sandbox/out/pt_lm.jsonl

# PyTorch بدون نموذج اللغة (greedy / سرعة أعلى)
python -m arabic_ocr_nano.pipeline sandbox/samples/sample_book_page.png --lm_ckpt "" --json sandbox/out/pt_greedy.jsonl

# ONNX FP32 عبر Python onnxruntime
python -m arabic_ocr_nano.pipeline sandbox/samples/sample_book_page.png --det_ckpt det.onnx --rec_ckpt rec.onnx --lm_ckpt "" --json sandbox/out/ort_py_fp32.jsonl
```

## 3. العينات التجريبية
- `sandbox/samples/sample_single_line.{png,pgm,txt}` — سطر عربي مفرد مع أرقام وترقيم (840×96).
- `sandbox/samples/sample_book_page.{png,pgm,txt}` — صفحة كتاب عربية من 6 أسطر مع حركات وأرقام وعلامات ترقيم (920×640).
- `sandbox/samples/sample_inverted_page.{png,pgm,txt}` — صفحة بخلفية داكنة ونص فاتح لاختبار العكس التلقائي `auto_invert` (900×420).
