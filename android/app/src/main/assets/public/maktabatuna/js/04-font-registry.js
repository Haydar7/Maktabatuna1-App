/* =========================================================================
 * «مكتبتنا» — مستودع الخطوط الموحد المركزي (Single Source of Truth)
 * - يفصل بين: (1) المدمجة مع التطبيق، (2) القابلة للتنزيل (10 خطوط عربية موثّقة)،
 *   (3) المستوردة من المستخدم محلياً (TTF/OTF/WOFF/WOFF2).
 * - التخزين في قاعدة IndexedDB معزولة تماماً: `maktabatuna-fonts-v1`
 *   (لا يمسّ `abl-local-library` ولا بيانات الكتب أو externalPages).
 * - يجمّع أوزان العائلة الواحدة معاً، ويحمّل الخطوط الثقيلة عند الحاجة فقط (Lazy).
 * - يبث أحداث تحديث (`onChange`) لتتحدث جميع قوائم الخطوط في التطبيق فوراً.
 * ========================================================================= */
(function (root) {
  'use strict';

  const DB_NAME = 'maktabatuna-fonts-v1';
  const DB_VERSION = 1;
  const STORE_BLOBS = 'font_blobs';
  const MAX_FONT_BYTES = 18 * 1024 * 1024; // 18 MB guard
  const PREVIEW_SAMPLE = 'إنَّ القِراءةَ تَفتحُ للقلبِ والعقلِ أبوابَ المعرفةِ والسكينة — ١٢٣٤٥٦٧٨٩٠';

  const BUNDLED_FAMILIES = [
    {
      id: 'AmiriLocal',
      family: 'AmiriLocal',
      label: 'أميري',
      desc: 'تراثي نسخي أنيق ومثالي للكتب الأدبية والشرعية',
      category: 'serif',
      cssStack: "'AmiriLocal', 'CairoLocal', serif",
      source: 'bundled',
      ext: 'ttf',
      weights: [{ weight: 400, ext: 'ttf', url: './maktabatuna/assets/fonts/amiri-local.ttf', bytes: 386048 }],
    },
    {
      id: 'CairoLocal',
      family: 'CairoLocal',
      label: 'القاهرة',
      desc: 'عصري واضح للواجهات والعناوين والنصوص الحديثة',
      category: 'sans-serif',
      cssStack: "'CairoLocal', 'Tahoma', sans-serif",
      source: 'bundled',
      ext: 'ttf',
      weights: [{ weight: 400, ext: 'ttf', url: './maktabatuna/assets/fonts/cairo-local.ttf', bytes: 92160 }],
    },
    {
      id: 'NaskhLocal',
      family: 'NaskhLocal',
      label: 'نسخ عربي',
      desc: 'نسخ متوازن مريح للقراءة الطويلة',
      category: 'serif',
      cssStack: "'NaskhLocal', 'AmiriLocal', serif",
      source: 'bundled',
      ext: 'ttf',
      weights: [{ weight: 400, ext: 'ttf', url: './maktabatuna/assets/fonts/naskh-local.ttf', bytes: 197632 }],
    },
    {
      id: 'sch',
      family: 'sch',
      label: 'شهرزاد',
      desc: 'كلاسيكي دقيق بالتشكيل الكامل للمتون التراثية',
      category: 'serif',
      cssStack: "'sch', 'AmiriLocal', serif",
      source: 'bundled',
      ext: 'ttf',
      weights: [{ weight: 400, ext: 'ttf', url: './maktabatuna/assets/fonts/sch.ttf', bytes: 263168 }],
    },
    {
      id: 'lat',
      family: 'lat',
      label: 'لطيف',
      desc: 'ناعم بانسيابية مريحة للعين في جلسات القراءة الطويلة',
      category: 'serif',
      cssStack: "'lat', 'NaskhLocal', serif",
      source: 'bundled',
      ext: 'ttf',
      weights: [{ weight: 400, ext: 'ttf', url: './maktabatuna/assets/fonts/lat.ttf', bytes: 223232 }],
    },
    {
      id: 'mar',
      family: 'mar',
      label: 'مركزي',
      desc: 'رصين ومضغوط نسبياً للكتب الكثيفة والمراجع',
      category: 'serif',
      cssStack: "'mar', 'AmiriLocal', serif",
      source: 'bundled',
      ext: 'ttf',
      weights: [{ weight: 400, ext: 'ttf', url: './maktabatuna/assets/fonts/mar.ttf', bytes: 182272 }],
    },
    {
      id: 'kuf',
      family: 'kuf',
      label: 'كوفي',
      desc: 'هندسي واضح للعناوين والهويات البصرية',
      category: 'sans-serif',
      cssStack: "'kuf', 'CairoLocal', sans-serif",
      source: 'bundled',
      ext: 'ttf',
      weights: [{ weight: 400, ext: 'ttf', url: './maktabatuna/assets/fonts/kuf.ttf', bytes: 179200 }],
    },
    {
      id: 'elm',
      family: 'elm',
      label: 'المسيري',
      desc: 'تحريري أنيق للمقالات والعناوين الأدبية',
      category: 'sans-serif',
      cssStack: "'elm', 'CairoLocal', sans-serif",
      source: 'bundled',
      ext: 'ttf',
      weights: [{ weight: 400, ext: 'ttf', url: './maktabatuna/assets/fonts/elm.ttf', bytes: 83968 }],
    },
    {
      id: 'kat',
      family: 'kat',
      label: 'كاتبة',
      desc: 'دافئ بروح عربية معبرة للعناوين والمقدمات',
      category: 'serif',
      cssStack: "'kat', 'CairoLocal', sans-serif",
      source: 'bundled',
      ext: 'ttf',
      weights: [{ weight: 400, ext: 'ttf', url: './maktabatuna/assets/fonts/kat.ttf', bytes: 160768 }],
    },
    {
      id: 'ab',
      family: 'AB',
      label: 'خط المكتبة',
      desc: 'خط عربي مدمج بوزنين (عادي وعريض) للواجهة والعناوين',
      category: 'sans-serif',
      cssStack: "'AB', 'CairoLocal', sans-serif",
      source: 'bundled',
      ext: 'ttf',
      weights: [
        { weight: 400, ext: 'ttf', url: './maktabatuna/assets/fonts/ab-400.ttf', bytes: 126976 },
        { weight: 700, ext: 'ttf', url: './maktabatuna/assets/fonts/ab-700.ttf', bytes: 128000 },
      ],
    },
  ];

  // 10 خطوط قراءة عربية موثّقة ومفحوصة فعلياً (HTTP 200، WOFF2، CORS *، رخصة SIL OFL 1.1)
  const DOWNLOADABLE_CATALOG = [
    {
      id: 'dl-ibm-plex-sans-arabic',
      slug: 'ibm-plex-sans-arabic',
      family: 'IBM Plex Sans Arabic',
      label: 'IBM Plex Sans Arabic',
      desc: 'دقيق ومنظّم للقراءة المعاصرة والشروحات والمراجع التقنية',
      category: 'sans-serif',
      license: 'SIL OFL 1.1',
      sourceLabel: 'jsDelivr / @fontsource',
      sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/ibm-plex-sans-arabic@5/',
      ext: 'woff2',
      weights: [
        { weight: 400, bytes: 42848, url: 'https://cdn.jsdelivr.net/npm/@fontsource/ibm-plex-sans-arabic@5/files/ibm-plex-sans-arabic-arabic-400-normal.woff2' },
        { weight: 700, bytes: 44280, url: 'https://cdn.jsdelivr.net/npm/@fontsource/ibm-plex-sans-arabic@5/files/ibm-plex-sans-arabic-arabic-700-normal.woff2' },
      ],
    },
    {
      id: 'dl-harmattan',
      slug: 'harmattan',
      family: 'Harmattan',
      label: 'هارماتان (Harmattan)',
      desc: 'نسخ عربي واضح ومفتوح الحروف للقراءة المريحة مع التشكيل',
      category: 'serif',
      license: 'SIL OFL 1.1',
      sourceLabel: 'jsDelivr / @fontsource',
      sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/harmattan@5/',
      ext: 'woff2',
      weights: [
        { weight: 400, bytes: 135712, url: 'https://cdn.jsdelivr.net/npm/@fontsource/harmattan@5/files/harmattan-arabic-400-normal.woff2' },
        { weight: 700, bytes: 132476, url: 'https://cdn.jsdelivr.net/npm/@fontsource/harmattan@5/files/harmattan-arabic-700-normal.woff2' },
      ],
    },
    {
      id: 'dl-noto-sans-arabic',
      slug: 'noto-sans-arabic',
      family: 'Noto Sans Arabic',
      label: 'نوتو سانس عربي',
      desc: 'متوازن وشامل لمختلف النصوص والواجهات الرقمية',
      category: 'sans-serif',
      license: 'SIL OFL 1.1',
      sourceLabel: 'jsDelivr / @fontsource',
      sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-arabic@5/',
      ext: 'woff2',
      weights: [
        { weight: 400, bytes: 48840, url: 'https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-arabic@5/files/noto-sans-arabic-arabic-400-normal.woff2' },
        { weight: 700, bytes: 50228, url: 'https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-arabic@5/files/noto-sans-arabic-arabic-700-normal.woff2' },
      ],
    },
    {
      id: 'dl-tajawal',
      slug: 'tajawal',
      family: 'Tajawal',
      label: 'تجوال (Tajawal)',
      desc: 'خفيف الحجم جداً وسهل القراءة على الشاشات الصغيرة',
      category: 'sans-serif',
      license: 'SIL OFL 1.1',
      sourceLabel: 'jsDelivr / @fontsource',
      sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/tajawal@5/',
      ext: 'woff2',
      weights: [
        { weight: 400, bytes: 8932, url: 'https://cdn.jsdelivr.net/npm/@fontsource/tajawal@5/files/tajawal-arabic-400-normal.woff2' },
        { weight: 700, bytes: 9024, url: 'https://cdn.jsdelivr.net/npm/@fontsource/tajawal@5/files/tajawal-arabic-700-normal.woff2' },
      ],
    },
    {
      id: 'dl-almarai',
      slug: 'almarai',
      family: 'Almarai',
      label: 'المراعي (Almarai)',
      desc: 'عصري هادئ بوضوح عالٍ للمقالات والكتب المعاصرة',
      category: 'sans-serif',
      license: 'SIL OFL 1.1',
      sourceLabel: 'jsDelivr / @fontsource',
      sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/almarai@5/',
      ext: 'woff2',
      weights: [
        { weight: 400, bytes: 31672, url: 'https://cdn.jsdelivr.net/npm/@fontsource/almarai@5/files/almarai-arabic-400-normal.woff2' },
        { weight: 700, bytes: 32912, url: 'https://cdn.jsdelivr.net/npm/@fontsource/almarai@5/files/almarai-arabic-700-normal.woff2' },
      ],
    },
    {
      id: 'dl-readex-pro',
      slug: 'readex-pro',
      family: 'Readex Pro',
      label: 'ريدكس برو (Readex Pro)',
      desc: 'مصمّم خصيصاً لتسهيل القراءة الطويلة وإراحة العين',
      category: 'sans-serif',
      license: 'SIL OFL 1.1',
      sourceLabel: 'jsDelivr / @fontsource',
      sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/readex-pro@5/',
      ext: 'woff2',
      weights: [
        { weight: 400, bytes: 9776, url: 'https://cdn.jsdelivr.net/npm/@fontsource/readex-pro@5/files/readex-pro-arabic-400-normal.woff2' },
        { weight: 700, bytes: 10360, url: 'https://cdn.jsdelivr.net/npm/@fontsource/readex-pro@5/files/readex-pro-arabic-700-normal.woff2' },
      ],
    },
    {
      id: 'dl-vazirmatn',
      slug: 'vazirmatn',
      family: 'Vazirmatn',
      label: 'وزيرمتن (Vazirmatn)',
      desc: 'ناعم ودقيق بأوزان متناسقة للقراءة الرقمية المريحة',
      category: 'sans-serif',
      license: 'SIL OFL 1.1',
      sourceLabel: 'jsDelivr / @fontsource',
      sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/vazirmatn@5/',
      ext: 'woff2',
      weights: [
        { weight: 400, bytes: 21088, url: 'https://cdn.jsdelivr.net/npm/@fontsource/vazirmatn@5/files/vazirmatn-arabic-400-normal.woff2' },
        { weight: 700, bytes: 21728, url: 'https://cdn.jsdelivr.net/npm/@fontsource/vazirmatn@5/files/vazirmatn-arabic-700-normal.woff2' },
      ],
    },
    {
      id: 'dl-alexandria',
      slug: 'alexandria',
      family: 'Alexandria',
      label: 'الإسكندرية (Alexandria)',
      desc: 'هندسي أنيق ومشرق للكتب الحديثة والعناوين',
      category: 'sans-serif',
      license: 'SIL OFL 1.1',
      sourceLabel: 'jsDelivr / @fontsource',
      sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/alexandria@5/',
      ext: 'woff2',
      weights: [
        { weight: 400, bytes: 12500, url: 'https://cdn.jsdelivr.net/npm/@fontsource/alexandria@5/files/alexandria-arabic-400-normal.woff2' },
        { weight: 700, bytes: 13224, url: 'https://cdn.jsdelivr.net/npm/@fontsource/alexandria@5/files/alexandria-arabic-700-normal.woff2' },
      ],
    },
    {
      id: 'dl-mada',
      slug: 'mada',
      family: 'Mada',
      label: 'مدى (Mada)',
      desc: 'منخفض الارتفاع ومضغوط لقراءة واضحة بكثافة عالية',
      category: 'sans-serif',
      license: 'SIL OFL 1.1',
      sourceLabel: 'jsDelivr / @fontsource',
      sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/mada@5/',
      ext: 'woff2',
      weights: [
        { weight: 400, bytes: 11316, url: 'https://cdn.jsdelivr.net/npm/@fontsource/mada@5/files/mada-arabic-400-normal.woff2' },
        { weight: 700, bytes: 11804, url: 'https://cdn.jsdelivr.net/npm/@fontsource/mada@5/files/mada-arabic-700-normal.woff2' },
      ],
    },
    {
      id: 'dl-mirza',
      slug: 'mirza',
      family: 'Mirza',
      label: 'ميرزا (Mirza)',
      desc: 'خط عربي كلاسيكي رشيق بلمسة نسخية للأدب والتراجم',
      category: 'serif',
      license: 'SIL OFL 1.1',
      sourceLabel: 'jsDelivr / @fontsource',
      sourceUrl: 'https://cdn.jsdelivr.net/npm/@fontsource/mirza@5/',
      ext: 'woff2',
      weights: [
        { weight: 400, bytes: 40568, url: 'https://cdn.jsdelivr.net/npm/@fontsource/mirza@5/files/mirza-arabic-400-normal.woff2' },
        { weight: 700, bytes: 41196, url: 'https://cdn.jsdelivr.net/npm/@fontsource/mirza@5/files/mirza-arabic-700-normal.woff2' },
      ],
    },
  ];

  // =========================================================================
  // Pure helpers (unit-testable in Node via scripts/maktabatuna-fonts.test.ts)
  // =========================================================================
  function detectFontFormat(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf || []);
    if (u8.length < 12) return null;
    const b0 = u8[0], b1 = u8[1], b2 = u8[2], b3 = u8[3];
    // WOFF2: 'wOF2'
    if (b0 === 0x77 && b1 === 0x4f && b2 === 0x46 && b3 === 0x32) {
      return { ext: 'woff2', mime: 'font/woff2', format: 'woff2' };
    }
    // WOFF: 'wOFF'
    if (b0 === 0x77 && b1 === 0x4f && b2 === 0x46 && b3 === 0x46) {
      return { ext: 'woff', mime: 'font/woff', format: 'woff' };
    }
    // OTF: 'OTTO'
    if (b0 === 0x4f && b1 === 0x54 && b2 === 0x54 && b3 === 0x4f) {
      return { ext: 'otf', mime: 'font/otf', format: 'opentype' };
    }
    // TTF: 0x00010000 or 'true' or 'typ1'
    if (
      (b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00) ||
      (b0 === 0x74 && b1 === 0x72 && b2 === 0x75 && b3 === 0x65) ||
      (b0 === 0x74 && b1 === 0x79 && b2 === 0x70 && b3 === 0x31)
    ) {
      return { ext: 'ttf', mime: 'font/ttf', format: 'truetype' };
    }
    return null;
  }

  function decodeUtf16Be(bytes) {
    let out = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      if (code === 0) continue;
      out += String.fromCharCode(code);
    }
    return out.trim();
  }

  function decodeLatin1(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      const c = bytes[i];
      if (c === 0) continue;
      out += String.fromCharCode(c);
    }
    return out.trim();
  }

  function inferWeightFromName(text) {
    const s = String(text || '').toLowerCase();
    if (/\b(thin|hairline)\b/.test(s)) return 100;
    if (/\b(extra[\s-]?light|ultra[\s-]?light)\b/.test(s)) return 200;
    if (/\blight\b/.test(s)) return 300;
    if (/\bmedium\b/.test(s)) return 500;
    if (/\b(semi[\s-]?bold|demi[\s-]?bold)\b/.test(s)) return 600;
    if (/\b(extra[\s-]?bold|ultra[\s-]?bold)\b/.test(s)) return 800;
    if (/\b(black|heavy)\b/.test(s)) return 900;
    if (/\bbold\b/.test(s)) return 700;
    return 400;
  }

  function parseSfntMetadata(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf || []);
    const fmt = detectFontFormat(u8);
    if (!fmt || (fmt.ext !== 'ttf' && fmt.ext !== 'otf')) return { family: '', subfamily: '', weight: 400 };
    if (u8.length < 16) return { family: '', subfamily: '', weight: 400 };
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const numTables = dv.getUint16(4, false);
    let nameOff = 0, nameLen = 0;
    for (let i = 0; i < numTables; i++) {
      const rec = 12 + i * 16;
      if (rec + 16 > u8.length) break;
      const tag = String.fromCharCode(u8[rec], u8[rec + 1], u8[rec + 2], u8[rec + 3]);
      if (tag === 'name') {
        nameOff = dv.getUint32(rec + 8, false);
        nameLen = dv.getUint32(rec + 12, false);
        break;
      }
    }
    if (!nameOff || nameOff + 6 > u8.length) return { family: '', subfamily: '', weight: 400 };
    const count = dv.getUint16(nameOff + 2, false);
    const strOff = nameOff + dv.getUint16(nameOff + 4, false);
    const maxEnd = Math.min(u8.length, nameOff + Math.max(nameLen, 6));
    let famPref = '', famBasic = '', subPref = '', subBasic = '';
    for (let i = 0; i < count; i++) {
      const r = nameOff + 6 + i * 12;
      if (r + 12 > maxEnd) break;
      const platformID = dv.getUint16(r, false);
      const nameID = dv.getUint16(r + 6, false);
      const len = dv.getUint16(r + 8, false);
      const off = dv.getUint16(r + 10, false);
      if (nameID !== 1 && nameID !== 2 && nameID !== 16 && nameID !== 17) continue;
      const start = strOff + off;
      const end = start + len;
      if (start < 0 || end > u8.length || len <= 0) continue;
      const slice = u8.subarray(start, end);
      const text = (platformID === 3 || platformID === 0) ? decodeUtf16Be(slice) : decodeLatin1(slice);
      if (!text) continue;
      if (nameID === 16 && (!famPref || platformID === 3)) famPref = text;
      else if (nameID === 1 && (!famBasic || platformID === 3)) famBasic = text;
      else if (nameID === 17 && (!subPref || platformID === 3)) subPref = text;
      else if (nameID === 2 && (!subBasic || platformID === 3)) subBasic = text;
    }
    const family = (famPref || famBasic || '').replace(/[\u0000-\u001f]+/g, '').trim();
    const subfamily = (subPref || subBasic || '').replace(/[\u0000-\u001f]+/g, '').trim();
    const weight = inferWeightFromName(subfamily);
    return { family, subfamily, weight };
  }

  function cleanFontLabelFromFile(filename) {
    return String(filename || '')
      .replace(/\.(ttf|otf|woff2?|TTF|OTF|WOFF2?)$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+(regular|normal|bold|medium|light|semibold|extrabold|black|italic|arabic|\d{3})\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim() || 'خط مستورد';
  }

  function computeContentHash(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf || []);
    let h1 = 0xdeadbeef ^ u8.length;
    let h2 = 0x41c6ce57 ^ u8.length;
    for (let i = 0; i < u8.length; i++) {
      const ch = u8[i];
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0') + '-' + u8.length.toString(16);
  }

  function slugifyFamilyId(name) {
    const base = String(name || 'font')
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06ff]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 42);
    return base || 'font';
  }

  function safeCssFamilyName(name) {
    return String(name || 'CustomFont').replace(/['"\\;\r\n]/g, '').trim() || 'CustomFont';
  }

  function formatBytesAr(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' بايت';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' ك.ب';
    return (n / (1024 * 1024)).toFixed(2) + ' م.ب';
  }

  function familyTotalBytes(entry) {
    return (entry?.weights || []).reduce((acc, w) => acc + (Number(w.bytes) || 0), 0);
  }

  function groupWeightsByFamily(records) {
    const map = new Map();
    for (const r of records || []) {
      const key = String(r.familyId || r.family || r.id).toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          id: r.familyId || r.id,
          family: safeCssFamilyName(r.family || r.label),
          label: r.label || r.family || 'خط مخصص',
          source: r.source || 'imported',
          slug: r.slug || '',
          license: r.license || '',
          ext: r.ext || 'ttf',
          category: r.category || 'serif',
          cssStack: `'${safeCssFamilyName(r.family || r.label)}', 'AmiriLocal', serif`,
          weights: [],
          hashes: [],
          addedAt: r.addedAt || 0,
        });
      }
      const g = map.get(key);
      g.label = r.label || g.label;
      if (r.addedAt && r.addedAt > g.addedAt) g.addedAt = r.addedAt;
      if (r.hash && !g.hashes.includes(r.hash)) g.hashes.push(r.hash);
      const existsW = g.weights.find((w) => w.weight === (r.weight || 400) && w.hash === r.hash);
      if (!existsW) {
        g.weights.push({
          id: r.id,
          weight: r.weight || 400,
          ext: r.ext || 'ttf',
          bytes: r.bytes || 0,
          hash: r.hash || '',
          fileName: r.fileName || '',
        });
      }
      g.weights.sort((a, b) => a.weight - b.weight);
    }
    return [...map.values()];
  }

  const pureExports = {
    detectFontFormat,
    parseSfntMetadata,
    inferWeightFromName,
    cleanFontLabelFromFile,
    computeContentHash,
    slugifyFamilyId,
    safeCssFamilyName,
    formatBytesAr,
    familyTotalBytes,
    groupWeightsByFamily,
    BUNDLED_FAMILIES,
    DOWNLOADABLE_CATALOG,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = pureExports;
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // =========================================================================
  // Browser runtime — isolated IndexedDB `maktabatuna-fonts-v1`
  // =========================================================================
  let dbPromise = null;
  let storedRecords = []; // metadata + loaded state (bytes stay in IDB until lazy-loaded)
  const loadedFaces = new Map(); // familyId -> 'loaded' | 'loading' | 'error'
  const listeners = new Set();
  const downloadProgress = new Map(); // catalogId -> { state, pct, error }
  let readyPromise = null;

  function openFontDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      try {
        if (!window.indexedDB) return reject(new Error('المتصفح لا يدعم IndexedDB'));
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_BLOBS)) {
            const st = db.createObjectStore(STORE_BLOBS, { keyPath: 'id' });
            st.createIndex('familyId', 'familyId', { unique: false });
            st.createIndex('hash', 'hash', { unique: false });
            st.createIndex('source', 'source', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('تعذر فتح قاعدة الخطوط'));
      } catch (e) {
        reject(e);
      }
    });
    return dbPromise;
  }

  async function idbGetAllRecords(withBytes = false) {
    const db = await openFontDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).getAll();
      req.onsuccess = () => {
        const list = (req.result || []).map((r) => {
          if (withBytes) return r;
          const { bytesBuf, ...meta } = r;
          void bytesBuf;
          return meta;
        });
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetRecord(id) {
    const db = await openFontDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPutRecord(rec) {
    const db = await openFontDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      tx.objectStore(STORE_BLOBS).put(rec);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDeleteRecord(id) {
    const db = await openFontDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      tx.objectStore(STORE_BLOBS).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  function emitChange(reason) {
    syncEarlyThemeFontMap();
    listeners.forEach((fn) => {
      try { fn(reason); } catch (e) { console.warn('font listener error', e); }
    });
    try {
      document.dispatchEvent(new CustomEvent('maktabatuna:fonts-changed', { detail: { reason } }));
    } catch (_) {}
  }

  function getImportedGroups() {
    return groupWeightsByFamily(storedRecords.filter((r) => r.source === 'imported'));
  }

  function getDownloadedGroups() {
    return groupWeightsByFamily(storedRecords.filter((r) => r.source === 'downloaded'));
  }

  function getAllFamilies() {
    return [
      ...BUNDLED_FAMILIES.map((f) => ({ ...f, status: loadedFaces.get(f.id) || 'ready' })),
      ...getDownloadedGroups().map((f) => ({ ...f, status: loadedFaces.get(f.id) || 'stored' })),
      ...getImportedGroups().map((f) => ({ ...f, status: loadedFaces.get(f.id) || 'stored' })),
    ];
  }

  function findFamily(idOrValue) {
    const raw = String(idOrValue || '').trim();
    if (!raw) return null;
    const all = getAllFamilies();
    const direct = all.find((f) => f.id === raw || f.family === raw || f.cssStack === raw);
    if (direct) return direct;
    // Match legacy values like "'sch',serif" or "'AmiriLocal'"
    const clean = raw.replace(/^['"]|['"]$/g, '').split(',')[0].replace(/^['"]|['"]$/g, '').trim();
    return all.find((f) => f.id === clean || f.family === clean) || null;
  }

  function resolveCssStack(idOrValue, fallback) {
    const f = findFamily(idOrValue);
    if (f) return f.cssStack;
    if (typeof idOrValue === 'string' && idOrValue.trim()) return idOrValue.trim();
    return fallback || "'AmiriLocal', serif";
  }

  function syncEarlyThemeFontMap() {
    const api = window.ALB_EARLY_THEME;
    if (!api || !api.UI_FONT_MAP) return;
    for (const f of getAllFamilies()) {
      api.UI_FONT_MAP[f.id] = f.cssStack;
      api.UI_FONT_MAP[f.family] = f.cssStack;
    }
  }

  async function ensureFontLoaded(idOrValue) {
    const fam = findFamily(idOrValue);
    if (!fam) return false;
    if (fam.source === 'bundled') {
      loadedFaces.set(fam.id, 'loaded');
      return true;
    }
    if (loadedFaces.get(fam.id) === 'loaded') return true;
    if (loadedFaces.get(fam.id) === 'loading') {
      return new Promise((resolve) => {
        const check = () => {
          const st = loadedFaces.get(fam.id);
          if (st === 'loaded') return resolve(true);
          if (st === 'error') return resolve(false);
          setTimeout(check, 50);
        };
        check();
      });
    }
    loadedFaces.set(fam.id, 'loading');
    try {
      let loadedCount = 0;
      for (const w of fam.weights) {
        const rec = await idbGetRecord(w.id);
        if (!rec || !rec.bytesBuf) continue;
        const face = new FontFace(fam.family, rec.bytesBuf, {
          weight: String(w.weight || 400),
          style: 'normal',
          display: 'swap',
        });
        await face.load();
        document.fonts.add(face);
        loadedCount++;
      }
      if (loadedCount > 0) {
        loadedFaces.set(fam.id, 'loaded');
        return true;
      }
      loadedFaces.set(fam.id, 'error');
      return false;
    } catch (err) {
      console.warn('Failed to load FontFace', fam.id, err);
      loadedFaces.set(fam.id, 'error');
      return false;
    }
  }

  async function init() {
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      try {
        storedRecords = await idbGetAllRecords(false);
      } catch (e) {
        console.warn('Font registry IDB unavailable:', e);
        storedRecords = [];
      }
      syncEarlyThemeFontMap();
      // Only lazily load fonts that are currently selected by user settings
      try {
        const targets = new Set();
        const rawDesign = JSON.parse(localStorage.getItem('abl-design-v3') || 'null');
        if (rawDesign?.uiFonts?.headFont) targets.add(rawDesign.uiFonts.headFont);
        if (rawDesign?.uiFonts?.bodyFont) targets.add(rawDesign.uiFonts.bodyFont);
        if (rawDesign?.exportSettings?.paperFont) targets.add(rawDesign.exportSettings.paperFont);
        const ab2 = JSON.parse(localStorage.getItem('ab2') || 'null');
        if (ab2?.fnFont && ab2.fnFont !== 'match') targets.add(ab2.fnFont);
        const readerFont = window.S?.settings?.font;
        if (readerFont) targets.add(readerFont);
        for (const t of targets) {
          const fam = findFamily(t);
          if (fam && fam.source !== 'bundled') await ensureFontLoaded(fam.id);
        }
      } catch (_) {}
      emitChange('init');
      return true;
    })();
    return readyPromise;
  }

  // Validate a local File / ArrayBuffer before adopting (supports preview-before-adopt)
  async function inspectLocalFontFile(file) {
    if (!file) throw new Error('لم يُختَر أي ملف خط.');
    if (file.size > MAX_FONT_BYTES) {
      throw new Error(`حجم الملف (${formatBytesAr(file.size)}) يتجاوز الحد الأقصى المسموح (${formatBytesAr(MAX_FONT_BYTES)}).`);
    }
    const extMatch = String(file.name || '').toLowerCase().match(/\.(ttf|otf|woff2?)$/);
    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const detected = detectFontFormat(u8);
    if (!detected) {
      throw new Error('صيغة الملف غير مدعومة أو الملف تالف. الصيغ المقبولة: TTF وOTF وWOFF وWOFF2 فقط.');
    }
    const hash = computeContentHash(u8);
    const dup = storedRecords.find((r) => r.hash === hash);
    if (dup) {
      throw new Error(`هذا الخط مضاف مسبقاً باسم «${dup.label || dup.family}».`);
    }
    const meta = parseSfntMetadata(u8);
    const fallbackLabel = cleanFontLabelFromFile(file.name);
    const suggestedLabel = meta.family || fallbackLabel;
    const suggestedFamily = safeCssFamilyName(meta.family || fallbackLabel);
    const weight = meta.weight || inferWeightFromName(file.name);
    // Verify FontFace actually loads in this browser before allowing adoption
    const previewFamily = 'MktPreview_' + Math.random().toString(36).slice(2, 9);
    let testFace = null;
    try {
      testFace = new FontFace(previewFamily, buf.slice(0), { weight: String(weight), style: 'normal' });
      await testFace.load();
      document.fonts.add(testFace);
    } catch (_) {
      throw new Error('تعذر تحميل ملف الخط في المتصفح — قد يكون الملف تالفاً أو غير متوافق.');
    }
    return {
      fileName: file.name,
      ext: extMatch ? extMatch[1] : detected.ext,
      detectedExt: detected.ext,
      bytes: u8.length,
      hash,
      family: suggestedFamily,
      label: suggestedLabel,
      weight,
      subfamily: meta.subfamily || (weight === 700 ? 'Bold' : 'Regular'),
      bytesBuf: buf,
      previewFamily,
      cleanupPreview: () => {
        try { if (testFace) document.fonts.delete(testFace); } catch (_) {}
      },
    };
  }

  async function adoptInspectedFont(inspected, customLabel) {
    if (!inspected || !inspected.bytesBuf) throw new Error('لا توجد بيانات خط صالحة للحفظ.');
    const label = String(customLabel || inspected.label || inspected.family).trim() || 'خط مستورد';
    const existingSameFamily = storedRecords.find(
      (r) => r.source === 'imported' && (r.label === label || r.family.toLowerCase() === inspected.family.toLowerCase())
    );
    const familyId = existingSameFamily ? existingSameFamily.familyId : ('usr-' + slugifyFamilyId(label));
    const cssFamily = existingSameFamily ? existingSameFamily.family : safeCssFamilyName(label.replace(/\s+/g, ' ') + (familyId.startsWith('usr-') ? '' : ''));
    const rec = {
      id: `${familyId}__w${inspected.weight || 400}__${inspected.hash.slice(0, 8)}`,
      familyId,
      family: cssFamily,
      label,
      source: 'imported',
      ext: inspected.detectedExt || inspected.ext || 'ttf',
      weight: inspected.weight || 400,
      bytes: inspected.bytes || inspected.bytesBuf.byteLength,
      hash: inspected.hash,
      fileName: inspected.fileName || '',
      addedAt: Date.now(),
      bytesBuf: inspected.bytesBuf,
    };
    await idbPutRecord(rec);
    const { bytesBuf, ...meta } = rec;
    void bytesBuf;
    storedRecords.push(meta);
    inspected.cleanupPreview?.();
    loadedFaces.delete(familyId);
    await ensureFontLoaded(familyId);
    emitChange('import');
    return findFamily(familyId);
  }

  async function renameImportedFont(familyId, newLabel) {
    const clean = String(newLabel || '').trim();
    if (!clean) throw new Error('اكتب اسماً صالحاً للخط.');
    const targets = storedRecords.filter((r) => r.familyId === familyId && r.source === 'imported');
    if (!targets.length) throw new Error('لا يمكن تعديل اسم خط غير مستورد.');
    for (const meta of targets) {
      const full = await idbGetRecord(meta.id);
      if (!full) continue;
      full.label = clean;
      await idbPutRecord(full);
      meta.label = clean;
    }
    emitChange('rename');
    return true;
  }

  async function deleteFontFamily(familyId) {
    const targets = storedRecords.filter((r) => r.familyId === familyId && (r.source === 'imported' || r.source === 'downloaded'));
    if (!targets.length) throw new Error('لا يمكن حذف الخطوط المدمجة مع التطبيق.');
    for (const meta of targets) {
      await idbDeleteRecord(meta.id);
    }
    storedRecords = storedRecords.filter((r) => r.familyId !== familyId);
    loadedFaces.delete(familyId);
    // Safely fall back if active reader/UI font was deleted
    try {
      if (window.S?.settings?.font && !findFamily(window.S.settings.font)) {
        window.S.settings.font = 'AmiriLocal';
        window.saveSettings?.();
      }
    } catch (_) {}
    emitChange('delete');
    return true;
  }

  function isCatalogInstalled(catalogId) {
    return storedRecords.some((r) => r.source === 'downloaded' && r.familyId === catalogId);
  }

  async function downloadCatalogFont(catalogId, onProgress) {
    const entry = DOWNLOADABLE_CATALOG.find((c) => c.id === catalogId);
    if (!entry) throw new Error('الخط غير موجود في القائمة المعتمدة.');
    const totalExpected = familyTotalBytes(entry);
    let received = 0;
    const setProg = (state, pct, error = '') => {
      downloadProgress.set(catalogId, { state, pct, error });
      try { onProgress?.({ state, pct, error }); } catch (_) {}
    };
    setProg('downloading', 5);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const msg = 'هذا الخط الإضافي يتطلب اتصالاً بالإنترنت لتنزيله مرة واحدة. الخطوط الـ11 الأساسية تعمل دون اتصال.';
      setProg('error', 0, msg);
      throw new Error(msg);
    }
    const staged = [];
    try {
      for (const w of entry.weights) {
        const res = await fetch(w.url, { mode: 'cors', credentials: 'omit' });
        if (!res.ok) throw new Error(`تعذر التنزيل من الخادم (HTTP ${res.status}).`);
        const reader = res.body?.getReader ? res.body.getReader() : null;
        let buf;
        if (reader) {
          const chunks = [];
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            received += value.byteLength;
            setProg('downloading', Math.min(92, Math.max(8, Math.round((received / Math.max(1, totalExpected)) * 90))));
          }
          const merged = new Uint8Array(received > 0 ? chunks.reduce((a, c) => a + c.byteLength, 0) : 0);
          let off = 0;
          for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
          buf = merged.buffer;
        } else {
          buf = await res.arrayBuffer();
          received += buf.byteLength;
          setProg('downloading', Math.min(92, Math.round((received / Math.max(1, totalExpected)) * 90)));
        }
        const detected = detectFontFormat(new Uint8Array(buf));
        if (!detected || detected.ext !== 'woff2') {
          throw new Error('فشل التحقق من سلامة الملف المُنزّل (صيغة غير متوافقة).');
        }
        const testFace = new FontFace(entry.family, buf.slice(0), { weight: String(w.weight), style: 'normal' });
        await testFace.load();
        document.fonts.add(testFace);
        staged.push({
          id: `${entry.id}__w${w.weight}`,
          familyId: entry.id,
          family: entry.family,
          label: entry.label,
          slug: entry.slug,
          license: entry.license,
          category: entry.category,
          source: 'downloaded',
          ext: 'woff2',
          weight: w.weight,
          bytes: buf.byteLength,
          hash: computeContentHash(new Uint8Array(buf)),
          fileName: `${entry.slug}-${w.weight}.woff2`,
          addedAt: Date.now(),
          bytesBuf: buf,
        });
      }
      // Remove previous version of same catalog font if re-downloading
      const old = storedRecords.filter((r) => r.source === 'downloaded' && r.familyId === entry.id);
      for (const o of old) await idbDeleteRecord(o.id);
      storedRecords = storedRecords.filter((r) => !(r.source === 'downloaded' && r.familyId === entry.id));
      for (const rec of staged) {
        await idbPutRecord(rec);
        const { bytesBuf, ...meta } = rec;
        void bytesBuf;
        storedRecords.push(meta);
      }
      loadedFaces.set(entry.id, 'loaded');
      setProg('done', 100);
      emitChange('download');
      return findFamily(entry.id);
    } catch (err) {
      setProg('error', 0, err?.message || 'تعذر تنزيل الخط.');
      throw err;
    }
  }

  // Populate any <select> element from the single central font repository
  function populateSelect(selectEl, opts = {}) {
    if (!selectEl) return;
    const {
      currentValue = '',
      includeMatchOption = false,
      matchLabel = 'مطابقة خط المتن',
      useCssStackValue = false,
      includeTahomaFallback = false,
    } = opts;
    const keepVal = currentValue !== '' ? String(currentValue) : String(selectEl.value || '');
    selectEl.replaceChildren();
    if (includeMatchOption) {
      selectEl.add(new Option(matchLabel, 'match'));
    }
    const addGroup = (label, items) => {
      if (!items.length) return;
      const og = document.createElement('optgroup');
      og.label = label;
      for (const f of items) {
        const val = useCssStackValue ? f.cssStack : f.id;
        const wBadge = f.weights?.length > 1 ? ` (${f.weights.length} أوزان)` : '';
        og.appendChild(new Option(`${f.label}${wBadge}`, val));
      }
      selectEl.appendChild(og);
    };
    addGroup('خطوط مدمجة مع التطبيق', BUNDLED_FAMILIES);
    addGroup('خطوط عربية مُنزَّلة', getDownloadedGroups());
    addGroup('خطوطي المستوردة', getImportedGroups());
    if (includeTahomaFallback) {
      const og = document.createElement('optgroup');
      og.label = 'خط النظام';
      og.appendChild(new Option('Tahoma (النظام)', "Tahoma,'Segoe UI',sans-serif"));
      selectEl.appendChild(og);
    }
    // Restore selection matching exact value or family id
    const options = [...selectEl.options];
    const exact = options.find((o) => o.value === keepVal);
    if (exact) selectEl.value = exact.value;
    else {
      const fam = findFamily(keepVal);
      if (fam) {
        const byFam = options.find((o) => o.value === (useCssStackValue ? fam.cssStack : fam.id));
        if (byFam) selectEl.value = byFam.value;
      } else if (options[0]) {
        selectEl.value = options[0].value;
      }
    }
    window.__syncSelectLabel?.(selectEl);
  }

  function makeEl(tag, attrs = {}, children = []) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k === 'html') n.innerHTML = v;
      else n.setAttribute(k, v);
    }
    for (const c of children) {
      if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return n;
  }

  function renderFontManagerUI(container) {
    if (!container) return;
    container.replaceChildren();
    const wrap = makeEl('div', { class: 'mfh-root' });

    // Local Font Import block
    const impBlock = makeEl('div', { class: 'mfh-block' });
    impBlock.append(
      makeEl('h4', { text: 'استيراد خط محلي من جهازك' }),
      makeEl('p', { class: 'small mute mfh-sub', text: 'يدعم الصيغ: TTF وOTF وWOFF وWOFF2. يُتحقق من سلامة الملف واسمه الحقيقي وتُتاح لك معاينة فورية قبل الاعتماد، ويظهر تلقائياً في جميع قوائم الخطوط.' })
    );
    const fileInput = makeEl('input', { type: 'file', accept: '.ttf,.otf,.woff,.woff2', hidden: '' });
    const pickBtn = makeEl('button', { type: 'button', class: 'pri', text: 'اختيار ملف خط للاستيراد…' });
    const impMsg = makeEl('div', { class: 'mfh-msg small', role: 'status', 'aria-live': 'polite' });
    const previewCard = makeEl('div', { class: 'mfh-preview-card', hidden: '' });
    let pendingInspected = null;

    pickBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      if (pendingInspected) { pendingInspected.cleanupPreview?.(); pendingInspected = null; }
      previewCard.hidden = true;
      previewCard.replaceChildren();
      impMsg.className = 'mfh-msg small';
      impMsg.textContent = 'جارٍ فحص ملف الخط وقراءة بياناته…';
      try {
        const info = await inspectLocalFontFile(file);
        pendingInspected = info;
        impMsg.textContent = '';
        const nameIn = makeEl('input', { type: 'text', value: info.label, 'aria-label': 'اسم الخط في مكتبتنا', class: 'mfh-name-in' });
        const sample = makeEl('div', { class: 'mfh-sample', text: PREVIEW_SAMPLE });
        sample.style.fontFamily = `'${info.previewFamily}', 'AmiriLocal', serif`;
        const meta = makeEl('div', { class: 'small mute', text: `الملف: ${info.fileName} · الصيغة: ${info.detectedExt.toUpperCase()} · الوزن: ${info.weight} (${info.subfamily}) · الحجم: ${formatBytesAr(info.bytes)}` });
        const confirmBtn = makeEl('button', { type: 'button', class: 'pri', text: 'اعتماد وإضافة الخط للمستودع' });
        const cancelBtn = makeEl('button', { type: 'button', class: 'ghost', text: 'إلغاء' });
        confirmBtn.addEventListener('click', async () => {
          confirmBtn.disabled = true;
          try {
            const added = await adoptInspectedFont(info, nameIn.value);
            pendingInspected = null;
            previewCard.hidden = true;
            previewCard.replaceChildren();
            impMsg.className = 'mfh-msg small ok';
            impMsg.textContent = `أُضيف الخط «${added.label}» بنجاح وأصبح متاحاً في القارئ والحواشي والواجهة والأغلفة والتصدير والرسم.`;
            renderLists();
          } catch (err) {
            impMsg.className = 'mfh-msg small err';
            impMsg.textContent = err?.message || 'تعذر حفظ الخط.';
            confirmBtn.disabled = false;
          }
        });
        cancelBtn.addEventListener('click', () => {
          info.cleanupPreview?.();
          pendingInspected = null;
          previewCard.hidden = true;
          previewCard.replaceChildren();
          impMsg.textContent = '';
        });
        previewCard.append(
          makeEl('div', { class: 'small', text: 'معاينة الخط قبل الاعتماد:' }),
          sample,
          meta,
          makeEl('label', { class: 'mfh-label' }, [makeEl('span', { text: 'الاسم الظاهر في القوائم:' }), nameIn]),
          makeEl('div', { class: 'row' }, [confirmBtn, cancelBtn])
        );
        previewCard.hidden = false;
      } catch (err) {
        impMsg.className = 'mfh-msg small err';
        impMsg.textContent = err?.message || 'تعذر استيراد الخط.';
      }
    });
    impBlock.append(makeEl('div', { class: 'row' }, [pickBtn, fileInput]), impMsg, previewCard);
    wrap.append(impBlock);

    // Installed lists (Imported + Downloaded + Bundled summary)
    const listsHost = makeEl('div', { class: 'mfh-lists' });
    const renderLists = () => {
      listsHost.replaceChildren();
      const imported = getImportedGroups();
      const downloaded = getDownloadedGroups();

      const impListBlock = makeEl('div', { class: 'mfh-block' }, [makeEl('h4', { text: `الخطوط المستوردة (${imported.length})` })]);
      if (!imported.length) {
        impListBlock.append(makeEl('div', { class: 'small mute', text: 'لم تستورد أي خطوط محلية بعد.' }));
      } else {
        const ul = makeEl('div', { class: 'mfh-font-list' });
        for (const f of imported) {
          const item = makeEl('div', { class: 'mfh-font-item' });
          const title = makeEl('b', { text: f.label });
          const meta = makeEl('div', { class: 'small mute', text: `${f.ext.toUpperCase()} · الأوزان: ${f.weights.map((w) => w.weight).join('، ')} · ${formatBytesAr(familyTotalBytes(f))}` });
          const prev = makeEl('div', { class: 'mfh-mini-sample', text: 'بسم الله الرحمن الرحيم — نص تجريبي' });
          const renBtn = makeEl('button', { type: 'button', class: 'ghost small', text: 'تسمية' });
          const delBtn = makeEl('button', { type: 'button', class: 'ghost small danger', text: 'حذف' });
          const loadBtn = makeEl('button', { type: 'button', class: 'ghost small', text: 'معاينة' });
          loadBtn.addEventListener('click', async () => {
            await ensureFontLoaded(f.id);
            prev.style.fontFamily = f.cssStack;
          });
          renBtn.addEventListener('click', async () => {
            const r = typeof window.askDialog === 'function'
              ? await window.askDialog('تعديل اسم الخط', `<label class="small">الاسم الجديد<input style="width:100%" value="${String(f.label).replace(/"/g, '&quot;')}"></label>`, { ok: 'حفظ الاسم' })
              : null;
            if (!r?.inp?.[0]) return;
            try {
              await renameImportedFont(f.id, r.inp[0]);
              renderLists();
              window.toast?.('تم تحديث اسم الخط');
            } catch (e) { window.toast?.(e.message); }
          });
          delBtn.addEventListener('click', async () => {
            await deleteFontFamily(f.id);
            renderLists();
            window.toast?.('حُذف الخط من المستودع');
          });
          item.append(makeEl('div', { class: 'mfh-item-info' }, [title, meta, prev]), makeEl('div', { class: 'mfh-item-acts' }, [loadBtn, renBtn, delBtn]));
          ul.append(item);
        }
        impListBlock.append(ul);
      }
      listsHost.append(impListBlock);

      if (downloaded.length) {
        const dlDoneBlock = makeEl('div', { class: 'mfh-block' }, [makeEl('h4', { text: `الخطوط العربية المُنزَّلة (${downloaded.length})` })]);
        const ul = makeEl('div', { class: 'mfh-font-list' });
        for (const f of downloaded) {
          const item = makeEl('div', { class: 'mfh-font-item' });
          const title = makeEl('b', { text: f.label });
          const meta = makeEl('div', { class: 'small mute', text: `WOFF2 · ${f.license || 'SIL OFL 1.1'} · ${formatBytesAr(familyTotalBytes(f))}` });
          const delBtn = makeEl('button', { type: 'button', class: 'ghost small danger', text: 'حذف' });
          delBtn.addEventListener('click', async () => {
            await deleteFontFamily(f.id);
            renderLists();
            renderCatalog();
            window.toast?.('أُزيل الخط المُنزّل');
          });
          item.append(makeEl('div', { class: 'mfh-item-info' }, [title, meta]), makeEl('div', { class: 'mfh-item-acts' }, [delBtn]));
          ul.append(item);
        }
        dlDoneBlock.append(ul);
        listsHost.append(dlDoneBlock);
      }
    };

    // Curated 10 downloadable Arabic reading fonts section
    const catBlock = makeEl('div', { class: 'mfh-block mfh-catalog-block' });
    const catHost = makeEl('div', { class: 'mfh-catalog-grid' });
    const renderCatalog = () => {
      catHost.replaceChildren();
      for (const entry of DOWNLOADABLE_CATALOG) {
        const installed = isCatalogInstalled(entry.id);
        const totalB = familyTotalBytes(entry);
        const card = makeEl('article', { class: 'mfh-cat-card' + (installed ? ' installed' : ''), 'data-catalog-font': entry.id });
        const head = makeEl('div', { class: 'mfh-cat-head' }, [
          makeEl('b', { text: entry.label }),
          makeEl('span', { class: 'mfh-cat-size', text: formatBytesAr(totalB) }),
        ]);
        const desc = makeEl('div', { class: 'small mute', text: `${entry.desc} · ${entry.license}` });
        const prevBox = makeEl('div', { class: 'mfh-cat-sample', text: 'مكتبتنا — خيرُ جليسٍ في الزمان كتابُ' });
        const progBar = makeEl('div', { class: 'mfh-prog', hidden: '' }, [makeEl('i')]);
        const statusEl = makeEl('div', { class: 'small mute mfh-cat-status', text: installed ? 'مثبّت محلياً ومتاح في جميع القوائم' : 'غير منزّل (يُحمّل عند طلبك فقط)' });
        const dlBtn = makeEl('button', { type: 'button', class: installed ? 'ghost small' : 'pri small', text: installed ? 'إعادة التنزيل' : `تنزيل (${formatBytesAr(totalB)})` });
        const tryBtn = makeEl('button', { type: 'button', class: 'ghost small', text: 'معاينة' });
        if (installed) {
          ensureFontLoaded(entry.id).then(() => { prevBox.style.fontFamily = `'${entry.family}', 'AmiriLocal', serif`; });
        }
        tryBtn.addEventListener('click', async () => {
          if (installed) {
            await ensureFontLoaded(entry.id);
            prevBox.style.fontFamily = `'${entry.family}', 'AmiriLocal', serif`;
            return;
          }
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            statusEl.textContent = 'المعاينة تتطلب اتصالاً بالإنترنت — الخطوط الـ11 الأساسية متاحة محلياً.';
            return;
          }
          tryBtn.disabled = true;
          try {
            const w400 = entry.weights[0];
            const res = await fetch(w400.url, { mode: 'cors', credentials: 'omit' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const buf = await res.arrayBuffer();
            const f = new FontFace(entry.family + '_prev', buf, { weight: '400' });
            await f.load();
            document.fonts.add(f);
            prevBox.style.fontFamily = `'${entry.family}_prev', 'AmiriLocal', serif`;
            statusEl.textContent = 'معاينة مؤقتة فقط — اضغط «تنزيل» لحفظه محلياً';
          } catch (_) {
            statusEl.textContent = 'تعذر تحميل المعاينة (تحقق من الاتصال).';
          } finally {
            tryBtn.disabled = false;
          }
        });
        dlBtn.addEventListener('click', async () => {
          dlBtn.disabled = true;
          progBar.hidden = false;
          progBar.firstChild.style.width = '8%';
          statusEl.textContent = 'جارٍ تنزيل أوزان الخط والتحقق من سلامته…';
          try {
            await downloadCatalogFont(entry.id, (p) => {
              progBar.firstChild.style.width = (p.pct || 0) + '%';
            });
            prevBox.style.fontFamily = `'${entry.family}', 'AmiriLocal', serif`;
            statusEl.textContent = 'اكتمل التنزيل وحُفظ الخط محلياً بنجاح.';
            renderLists();
            renderCatalog();
            window.toast?.(`تم تنزيل الخط «${entry.label}» بنجاح`);
          } catch (err) {
            statusEl.textContent = err?.message || 'فشل تنزيل الخط.';
            dlBtn.disabled = false;
          }
        });
        const acts = makeEl('div', { class: 'mfh-item-acts' }, [dlBtn, tryBtn]);
        card.append(head, desc, prevBox, progBar, statusEl, acts);
        catHost.append(card);
      }
    };
    catBlock.append(
      makeEl('h4', { text: 'تنزيل خطوط القراءة العربية (10 خطوط مجانية موثّقة)' }),
      makeEl('p', { class: 'small mute mfh-sub', text: 'جميع الخطوط أدناه مرخّصة بـ SIL OFL 1.1 بصيغة WOFF2 من مصدر موثّق، ولا يُنزَّل أي خط إلا عند ضغطك على زر «تنزيل». تُحفظ في قاعدة معزولة لتعمل دون اتصال.' }),
      catHost
    );

    renderLists();
    renderCatalog();
    wrap.append(listsHost, catBlock);
    container.append(wrap);
  }

  function openFontsDialog() {
    let dlg = document.getElementById('mktFontsDialog');
    if (!dlg) {
      dlg = makeEl('dialog', { id: 'mktFontsDialog', class: 'mfh-dialog', 'aria-label': 'مستودع الخطوط وتنزيل خطوط القراءة' });
      const head = makeEl('div', { class: 'dlg-head' }, [
        makeEl('h2', { text: 'مستودع الخطوط وتنزيل خطوط القراءة' }),
        makeEl('button', { type: 'button', class: 'dlg-x', 'aria-label': 'إغلاق', text: '×' }),
      ]);
      const body = makeEl('div', { class: 'mfh-dlg-body' });
      head.querySelector('.dlg-x').addEventListener('click', () => dlg.close());
      dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
      dlg.append(head, body);
      document.body.append(dlg);
    }
    const body = dlg.querySelector('.mfh-dlg-body');
    renderFontManagerUI(body);
    if (!dlg.open) dlg.showModal();
  }

  const api = {
    ...pureExports,
    PREVIEW_SAMPLE,
    init,
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    getAllFamilies,
    getImportedGroups,
    getDownloadedGroups,
    findFamily,
    resolveCssStack,
    ensureFontLoaded,
    inspectLocalFontFile,
    adoptInspectedFont,
    renameImportedFont,
    deleteFontFamily,
    downloadCatalogFont,
    isCatalogInstalled,
    populateSelect,
    renderFontManagerUI,
    openFontsDialog,
    getState: () => ({
      bundledCount: BUNDLED_FAMILIES.length,
      catalogCount: DOWNLOADABLE_CATALOG.length,
      downloadedCount: getDownloadedGroups().length,
      importedCount: getImportedGroups().length,
    }),
  };

  root.MaktabatunaFonts = api;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { init(); });
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
