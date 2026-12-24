# دليل بناء وتثبيت تطبيق «مكتبتنا» لنظام Android

تم تجهيز مشروع Android الهجين بالكامل داخل مجلد `android/` فوق **النسخة المعيارية الوحيدة المعتمدة** `public/maktabatuna.modular.html`، مع الحفاظ الكامل على قاعدة البيانات `abl-local-library v2` وموارد القارئ الصوتي الـ11 دون إنترنت.

> **تنبيه بيئة البناء:** بيئة AI Studio الحالية لا تحتوي على JDK 21 أو Android SDK أو Gradle، لذا يتم تنفيذ التجميع النهائي لملف `.apk` على جهازك عبر **Android Studio** أو تلقائياً عبر **GitHub Actions** (الملف جاهز في `.github/workflows/build-android-apk.yml`).

---

## 1. المتطلبات (للبناء المحلي)
- Node.js **22** (مُختبر على `v22.24.0`).
- **Android Studio** (أحدث إصدار مستقر) مع **JDK 21** و**Android SDK 35** و**Build-Tools 35**.
- هاتف Android (Android 8.0 / API 26 أو أحدث، مع **Android System WebView ≥ 91**).

---

## 2. تجهيز نسخة الويب والتحقق من بصمات الصوت (قبل كل بناء)
```bash
npm install
node scripts/restore-catt-models.mjs   # يستعيد ملفي CATT الرسميين فقط إن كانا مفقودين أو تالفين ويتحقق من SHA-256
npm run android:prepare                # ينسخ المعيارية فقط إلى android-web ويفحص بصمات SHA-256 لكل ملفات TTS الـ11
npm run android:sync                   # يزامن android-web مع android/app/src/main/assets/public
```

> لا تُدرَج ملفات `backups/` أو `n1-n3.zip` أو النسخ القديمة (`maktabatuna.html`، `maktabatuna.standalone.html`) داخل الـ APK أبداً.

---

## 3. بناء APK تجريبي (Debug)
```bash
cd android
./gradlew assembleDebug
```
الناتج: `android/app/build/outputs/apk/debug/app-debug.apk`

---

## 4. إنشاء مفتاح التوقيع الدائم وبناء APK نهائي (Release)
> **تحذير حرج:** احتفظ بنسختين احتياطيتين من ملف `.jks` وكلمات المرور خارج المشروع. تغييره أو تغيّر `applicationId` (`com.maktabatuna.app`) يمنع تحديث التطبيق فوق النسخة المثبتة ويفصل بيانات المستخدم عن القاعدة الحالية.

```bash
keytool -genkey -v -keystore maktabatuna-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias maktabatuna
```

أنشئ ملف `android/keystore.properties` **(لا ترفعه إلى Git)**:
```properties
storeFile=maktabatuna-release.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=maktabatuna
keyPassword=YOUR_KEY_PASSWORD
```

ثم ابنِ الـ APK النهائي (وAAB عند الحاجة للمتجر):
```bash
cd android
./gradlew assembleRelease bundleRelease
```
الناتج:
- `android/app/build/outputs/apk/release/app-release.apk`
- `android/app/build/outputs/bundle/release/app-release.aab`

---

## 5. التثبيت والتحديث الآمن على الهاتف
```bash
adb install -r android/app/build/outputs/apk/release/app-release.apk
```
- **التحديث:** استخدم دائماً نفس `applicationId` ونفس مفتاح التوقيع وزِد `versionCode` في `android/app/build.gradle`.
- جميع الكتب الخارجية المربوطة عبر **Android SAF** تبقى في مواقعها الأصلية دون نسخ، وتستمر صلاحياتها الدائمة بعد إغلاق التطبيق وإعادة تشغيل الهاتف.

---

## 6. قائمة اختبارات الجهاز الفعلي الإلزامية قبل التوزيع
تحقّق يدوياً على جهازين (اقتصادي 3–4 GB RAM ومتوسط/حديث Android 12–15) من:
1. التثبيت والإقلاع الأول والشاشة الافتتاحية دون شاشة بيضاء.
2. تصفح المكتبة والكتب ووضع الطيران (Offline) بالكامل.
3. ربط مجلد كتب خارجي عبر SAF (التحقق من عدم زيادة مساحة التطبيق بحجم الأرشيفات).
4. قراءة أرشيف ZIP كبير وإعادة تشغيل الهاتف وإعادة الفتح.
5. إلغاء صلاحية المجلد أو نقل ملف والتأكد من تحوّله إلى `needs_permission` دون فقدان العلامات/الملاحظات.
6. القارئ الصوتي (CATT + `tiny-voca-arabic`) دون إنترنت، ثم اختبار إطفاء الشاشة للتحقق من سلوك `MaktabatunaTtsService` (قد يختلف بين الشركات مثل Samsung/Xiaomi وفق إعدادات البطارية).
7. تصدير نسخة احتياطية/ملف ومشاركة اقتباس والطباعة عبر `PrintManager`.
8. زر الرجوع، لوحة المفاتيح (`adjustResize`)، التدوير، والحواف الآمنة (Edge-to-Edge).
9. الترقية فوق نسخة سابقة (v1.0 → v1.1) مع بقاء `abl-local-library v2` سليمة تماماً.
