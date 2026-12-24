(()=>{
  'use strict';
  const STORAGE_KEY = 'abl-design-v3';
  const root = document.documentElement;

  const isHex = (v) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(v || '').trim());
  const expandHex = (hex) => {
    const h = String(hex || '').trim().replace('#', '');
    if (h.length === 3) return '#' + h.split('').map((c) => c + c).join('').toLowerCase();
    return '#' + h.toLowerCase();
  };
  const safeColor = (v, d = '') => {
    if (typeof v !== 'string') return d;
    const s = v.trim();
    if (!s) return d;
    try {
      return isHex(s) ? expandHex(s) : (typeof CSS !== 'undefined' && CSS.supports && CSS.supports('color', s) ? s : d);
    } catch (_) {
      return d;
    }
  };
  const hexToRgb = (hex) => {
    const e = expandHex(isHex(hex) ? hex : '#000000').slice(1);
    return [parseInt(e.slice(0, 2), 16), parseInt(e.slice(2, 4), 16), parseInt(e.slice(4, 6), 16)];
  };
  const relativeLuminance = (hex) => {
    const [r, g, b] = hexToRgb(hex).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrastRatio = (c1, c2) => {
    if (!isHex(c1) || !isHex(c2)) return null;
    const l1 = relativeLuminance(c1), l2 = relativeLuminance(c2);
    const bright = Math.max(l1, l2), dark = Math.min(l1, l2);
    return (bright + 0.05) / (dark + 0.05);
  };
  const isDarkHex = (hex) => isHex(hex) && relativeLuminance(hex) < 0.18;

  const mkTokens = (t) => ({
    bg: t.bg,
    panel: t.panel,
    panel2: t.panel2,
    ink: t.ink,
    mute: t.mute,
    line: t.line,
    acc: t.acc,
    accInk: t.accInk || '#ffffff',
    gold: t.gold,
    reader: t.reader || t.panel,
    rink: t.rink || t.ink,
    btnSec: t.btnSec || t.panel2,
    btnSecInk: t.btnSecInk || t.ink,
    hover: t.hover || t.panel2,
    active: t.active || t.acc,
    link: t.link || t.acc,
    selBg: t.selBg || t.hit || '#fde68a',
    selInk: t.selInk || t.ink,
    hit: t.hit || '#fde68a',
    hitInk: t.hitInk || '#1a1a1a',
    fnColor: t.fnColor || t.acc,
    ok: t.ok || '#1e7e55',
    warn: t.warn || '#b7791f',
    danger: t.danger || '#b8322a',
    info: t.info || '#2563a6',
    glassBg: t.glassBg || t.panel,
    glassBorder: t.glassBorder || t.line,
    shadowColor: t.shadowColor || 'rgba(18, 28, 24, 0.08)',
    floatShadow: t.floatShadow || '0 18px 48px rgba(15, 23, 20, 0.16)',
    blur: t.blur != null ? t.blur : 18
  });

  // 14 curated themes — each with complete, independently tuned Light & Dark variants.
  const THEMES = {
    'glass': {
      name: 'زجاجي',
      en: 'Glass',
      desc: 'أسطح مصنفرة شفافة وحدود ضوئية ناعمة',
      surface: 'glass',
      radius: 20,
      light: mkTokens({
        bg: '#edf2f7', panel: '#f8fafc', panel2: '#e2e9f2', ink: '#16202e', mute: '#58677b', line: '#cdd8e6',
        acc: '#1f6feb', accInk: '#ffffff', gold: '#b58d3d', reader: '#fcfdff', rink: '#16202e',
        btnSec: '#e6edf6', hover: '#dde6f2', link: '#1b5fd1', selBg: '#cfe2ff', selInk: '#0f223d',
        hit: '#ffe69a', hitInk: '#2a2208', fnColor: '#1f6feb',
        ok: '#18794e', warn: '#a46b0e', danger: '#c2332a', info: '#1f6feb',
        glassBg: 'rgba(248, 251, 255, 0.72)', glassBorder: 'rgba(255, 255, 255, 0.85)',
        shadowColor: 'rgba(15, 35, 65, 0.10)', floatShadow: '0 20px 54px rgba(15, 35, 65, 0.16)', blur: 22
      }),
      dark: mkTokens({
        bg: '#0d131d', panel: '#161f2e', panel2: '#1f2b3f', ink: '#edf2fa', mute: '#9aabbf', line: '#2c3c55',
        acc: '#5b9cff', accInk: '#071429', gold: '#d8b66c', reader: '#111926', rink: '#e9eff8',
        btnSec: '#1e2a3d', hover: '#25344c', link: '#78aeff', selBg: '#264470', selInk: '#f4f8ff',
        hit: '#5c4b14', hitInk: '#fff4cc', fnColor: '#78aeff',
        ok: '#3ec287', warn: '#e5a943', danger: '#f06c64', info: '#66a6ff',
        glassBg: 'rgba(22, 31, 46, 0.68)', glassBorder: 'rgba(255, 255, 255, 0.14)',
        shadowColor: 'rgba(0, 0, 0, 0.36)', floatShadow: '0 22px 60px rgba(0, 0, 0, 0.52)', blur: 24
      })
    },
    'liquid-glass': {
      name: 'زجاج سائل',
      en: 'Liquid Glass',
      desc: 'انكسار بصري انسيابي وعمق لوني متوازن',
      surface: 'liquid',
      radius: 24,
      light: mkTokens({
        bg: '#f0f5fb', panel: '#fbfdff', panel2: '#e4ecf7', ink: '#0e1726', mute: '#516178', line: '#cad7ea',
        acc: '#2563eb', accInk: '#ffffff', gold: '#a9843b', reader: '#fdfeff', rink: '#101827',
        btnSec: '#e6effa', hover: '#d9e6f6', link: '#1d4ed8', selBg: '#d8e6ff', selInk: '#0d2042',
        hit: '#fde496', hitInk: '#271e05', fnColor: '#2563eb',
        ok: '#147a52', warn: '#a4650c', danger: '#bd2f34', info: '#2563eb',
        glassBg: 'rgba(255, 255, 255, 0.64)', glassBorder: 'rgba(255, 255, 255, 0.92)',
        shadowColor: 'rgba(18, 42, 82, 0.11)', floatShadow: '0 24px 62px rgba(18, 42, 82, 0.18)', blur: 28
      }),
      dark: mkTokens({
        bg: '#080c14', panel: '#121a28', panel2: '#1a2538', ink: '#f0f5fc', mute: '#94a7c0', line: '#293a54',
        acc: '#5e9dff', accInk: '#061224', gold: '#dbb86d', reader: '#0d1420', rink: '#eef3fb',
        btnSec: '#192436', hover: '#22314a', link: '#7db2ff', selBg: '#234473', selInk: '#f4f8ff',
        hit: '#5c4912', hitInk: '#fff4c8', fnColor: '#7db2ff',
        ok: '#43c98d', warn: '#ebb14c', danger: '#f37175', info: '#6ea8ff',
        glassBg: 'rgba(18, 26, 40, 0.60)', glassBorder: 'rgba(255, 255, 255, 0.18)',
        shadowColor: 'rgba(0, 0, 0, 0.44)', floatShadow: '0 26px 68px rgba(0, 0, 0, 0.62)', blur: 30
      })
    },
    'ios-elegant': {
      name: 'أنيق iOS',
      en: 'iOS Elegant',
      desc: 'نقاء حديث وحواف ناعمة وتنظيم هادئ',
      surface: 'soft',
      radius: 22,
      light: mkTokens({
        bg: '#f2f2f7', panel: '#ffffff', panel2: '#e9e9ef', ink: '#1c1c1e', mute: '#636366', line: '#d8d8de',
        acc: '#0071e3', accInk: '#ffffff', gold: '#a5803d', reader: '#fefefe', rink: '#1c1c1e',
        btnSec: '#ebebf0', hover: '#e1e1e8', link: '#0066cc', selBg: '#cce4ff', selInk: '#0b2545',
        hit: '#ffeb99', hitInk: '#261f04', fnColor: '#0071e3',
        ok: '#1f8a4c', warn: '#b26b00', danger: '#c92a2a', info: '#0071e3',
        glassBg: 'rgba(255, 255, 255, 0.80)', glassBorder: 'rgba(60, 60, 67, 0.14)',
        shadowColor: 'rgba(0, 0, 0, 0.06)', floatShadow: '0 16px 46px rgba(0, 0, 0, 0.14)', blur: 20
      }),
      dark: mkTokens({
        bg: '#000000', panel: '#1c1c1e', panel2: '#2c2c2e', ink: '#f2f2f7', mute: '#98989d', line: '#38383a',
        acc: '#0068d6', accInk: '#ffffff', gold: '#d4b06a', reader: '#121214', rink: '#f2f2f7',
        btnSec: '#2c2c2e', hover: '#363639', link: '#4da3ff', selBg: '#194575', selInk: '#f2f8ff',
        hit: '#5d4d15', hitInk: '#fff2c2', fnColor: '#4da3ff',
        ok: '#30d158', warn: '#ff9f0a', danger: '#ff453a', info: '#409cff',
        glassBg: 'rgba(28, 28, 30, 0.78)', glassBorder: 'rgba(255, 255, 255, 0.14)',
        shadowColor: 'rgba(0, 0, 0, 0.42)', floatShadow: '0 20px 56px rgba(0, 0, 0, 0.60)', blur: 22
      })
    },
    'midnight': {
      name: 'ليلي عميق',
      en: 'Midnight',
      desc: 'كحلي رصين مريح لجلسات القراءة الليلية والنهارية',
      surface: 'flat',
      radius: 18,
      light: mkTokens({
        bg: '#eaeff5', panel: '#f9fbfe', panel2: '#dde5ef', ink: '#162231', mute: '#556578', line: '#c5d1e0',
        acc: '#25606f', accInk: '#ffffff', gold: '#a7843e', reader: '#fbfcfe', rink: '#162231',
        btnSec: '#e1e8f1', hover: '#d6dfeb', link: '#1d5669', selBg: '#cde2ea', selInk: '#0e2833',
        hit: '#ffe696', hitInk: '#261e04', fnColor: '#25606f',
        ok: '#1b7a58', warn: '#a46b11', danger: '#b63532', info: '#255e96',
        glassBg: 'rgba(249, 251, 254, 0.88)', glassBorder: 'rgba(37, 66, 98, 0.15)',
        shadowColor: 'rgba(18, 33, 52, 0.08)', floatShadow: '0 18px 48px rgba(18, 33, 52, 0.16)', blur: 16
      }),
      dark: mkTokens({
        bg: '#0f1722', panel: '#162230', panel2: '#1e2e40', ink: '#e7edf5', mute: '#98a9be', line: '#2c4056',
        acc: '#58b0a6', accInk: '#0a1f1c', gold: '#d4b26e', reader: '#131e2b', rink: '#e6edf5',
        btnSec: '#203144', hover: '#273c52', link: '#73c7be', selBg: '#1e4a4f', selInk: '#eaf9f7',
        hit: '#5c4b14', hitInk: '#fff4c9', fnColor: '#73c7be',
        ok: '#43c58e', warn: '#e5a944', danger: '#ee6f68', info: '#6aa9e8',
        glassBg: 'rgba(22, 34, 48, 0.86)', glassBorder: 'rgba(152, 169, 190, 0.18)',
        shadowColor: 'rgba(0, 0, 0, 0.35)', floatShadow: '0 22px 58px rgba(0, 0, 0, 0.54)', blur: 18
      })
    },
    'obsidian': {
      name: 'أوبسيديان',
      en: 'Obsidian',
      desc: 'تباين نقي للشاشات المعتمة وطابع حجري أنيق',
      surface: 'hairline',
      radius: 16,
      light: mkTokens({
        bg: '#eceeed', panel: '#fafbfb', panel2: '#e1e5e4', ink: '#171b1a', mute: '#58615f', line: '#cfd5d3',
        acc: '#1e6e60', accInk: '#ffffff', gold: '#a17e3c', reader: '#fcfdfc', rink: '#171b1a',
        btnSec: '#e4e8e7', hover: '#d9dfdd', link: '#196154', selBg: '#cbe6e0', selInk: '#0d2e28',
        hit: '#ffe694', hitInk: '#251f06', fnColor: '#1e6e60',
        ok: '#18754e', warn: '#9f670e', danger: '#b2322b', info: '#256099',
        glassBg: 'rgba(250, 251, 251, 0.90)', glassBorder: 'rgba(23, 27, 26, 0.12)',
        shadowColor: 'rgba(10, 14, 13, 0.06)', floatShadow: '0 16px 42px rgba(10, 14, 13, 0.14)', blur: 14
      }),
      dark: mkTokens({
        bg: '#060809', panel: '#0f1315', panel2: '#181e21', ink: '#f0f3f2', mute: '#96a2a0', line: '#262f33',
        acc: '#5dc9b4', accInk: '#051c17', gold: '#d6b66f', reader: '#080a0b', rink: '#eef2f0',
        btnSec: '#1a2024', hover: '#222a2f', link: '#7ad8c5', selBg: '#19473e', selInk: '#ecfaf6',
        hit: '#5c4b11', hitInk: '#fff4c4', fnColor: '#7ad8c5',
        ok: '#46cc92', warn: '#e8ae46', danger: '#f07169', info: '#6bb0f0',
        glassBg: 'rgba(15, 19, 21, 0.88)', glassBorder: 'rgba(255, 255, 255, 0.12)',
        shadowColor: 'rgba(0, 0, 0, 0.50)', floatShadow: '0 22px 58px rgba(0, 0, 0, 0.72)', blur: 16
      })
    },
    'pearl': {
      name: 'لؤلؤي',
      en: 'Pearl',
      desc: 'بياض لؤلؤي ناعم ونفحة وردية-رمادية مترفة',
      surface: 'soft',
      radius: 22,
      light: mkTokens({
        bg: '#f5f2f3', panel: '#fffdfd', panel2: '#ece7e9', ink: '#2c2529', mute: '#70656c', line: '#dcd4d8',
        acc: '#7a495f', accInk: '#ffffff', gold: '#b0915a', reader: '#fffefe', rink: '#2c2529',
        btnSec: '#eee8eb', hover: '#e4dce0', link: '#6f3f55', selBg: '#ead6df', selInk: '#381928',
        hit: '#fde7a2', hitInk: '#2a2107', fnColor: '#7a495f',
        ok: '#227a57', warn: '#a46b14', danger: '#b4353d', info: '#3b6496',
        glassBg: 'rgba(255, 253, 253, 0.84)', glassBorder: 'rgba(122, 73, 95, 0.13)',
        shadowColor: 'rgba(44, 37, 41, 0.065)', floatShadow: '0 18px 46px rgba(44, 37, 41, 0.13)', blur: 20
      }),
      dark: mkTokens({
        bg: '#171316', panel: '#221c20', panel2: '#2d252b', ink: '#f2ecef', mute: '#aa9ca5', line: '#3e333b',
        acc: '#cf92ad', accInk: '#29101c', gold: '#d6b67b', reader: '#1a1519', rink: '#f0eaed',
        btnSec: '#2f272d', hover: '#3a3037', link: '#dca8bf', selBg: '#523041', selInk: '#fcf2f6',
        hit: '#5c4917', hitInk: '#fff2cc', fnColor: '#dca8bf',
        ok: '#4fc994', warn: '#e5ae4d', danger: '#ef767d', info: '#7aaee8',
        glassBg: 'rgba(34, 28, 32, 0.82)', glassBorder: 'rgba(255, 255, 255, 0.12)',
        shadowColor: 'rgba(0, 0, 0, 0.40)', floatShadow: '0 22px 54px rgba(0, 0, 0, 0.56)', blur: 20
      })
    },
    'ivory': {
      name: 'عاجي',
      en: 'Ivory',
      desc: 'ورق عاجي دافئ ومريح للمطالعة الطويلة',
      surface: 'editorial',
      radius: 16,
      light: mkTokens({
        bg: '#f6f3eb', panel: '#fffefb', panel2: '#ece7da', ink: '#2c2924', mute: '#6f6a5e', line: '#dbd4c4',
        acc: '#566d54', accInk: '#ffffff', gold: '#a98a4f', reader: '#fffdf7', rink: '#2b2822',
        btnSec: '#eee9dd', hover: '#e4decb', link: '#455c44', selBg: '#dce7d8', selInk: '#1c2b1b',
        hit: '#f7e18f', hitInk: '#292005', fnColor: '#566d54',
        ok: '#2d7a4c', warn: '#a46910', danger: '#ad352c', info: '#36648b',
        glassBg: 'rgba(255, 254, 251, 0.88)', glassBorder: 'rgba(86, 109, 84, 0.14)',
        shadowColor: 'rgba(44, 41, 36, 0.06)', floatShadow: '0 16px 44px rgba(44, 41, 36, 0.12)', blur: 16
      }),
      dark: mkTokens({
        bg: '#181612', panel: '#221f1a', panel2: '#2d2922', ink: '#efeadd', mute: '#a7a08e', line: '#3e382e',
        acc: '#8fb28b', accInk: '#112110', gold: '#d5b574', reader: '#1c1a15', rink: '#ede8db',
        btnSec: '#2e2a23', hover: '#38332b', link: '#a4c6a0', selBg: '#374734', selInk: '#f0f7ef',
        hit: '#5d4a13', hitInk: '#fff3c4', fnColor: '#a4c6a0',
        ok: '#56c786', warn: '#e5ab48', danger: '#e9736b', info: '#78a8d8',
        glassBg: 'rgba(34, 31, 26, 0.86)', glassBorder: 'rgba(239, 234, 221, 0.13)',
        shadowColor: 'rgba(0, 0, 0, 0.38)', floatShadow: '0 22px 54px rgba(0, 0, 0, 0.56)', blur: 16
      })
    },
    'emerald': {
      name: 'زمردي',
      en: 'Emerald',
      desc: 'وقار زمردي إسلامي معاصر مع توازن ذهبي هادئ',
      surface: 'flat',
      radius: 18,
      light: mkTokens({
        bg: '#e9f0ec', panel: '#fafffc', panel2: '#dce7e1', ink: '#163129', mute: '#526b62', line: '#c5d6cc',
        acc: '#0a6f59', accInk: '#ffffff', gold: '#b59044', reader: '#fbfffd', rink: '#163129',
        btnSec: '#e1ebe5', hover: '#d4e2da', link: '#085d4b', selBg: '#cbe6dc', selInk: '#0a2b22',
        hit: '#fae493', hitInk: '#282005', fnColor: '#0a6f59',
        ok: '#0e7a52', warn: '#a46b0e', danger: '#b6342c', info: '#1d6694',
        glassBg: 'rgba(250, 255, 252, 0.88)', glassBorder: 'rgba(10, 111, 89, 0.15)',
        shadowColor: 'rgba(16, 49, 41, 0.08)', floatShadow: '0 18px 46px rgba(16, 49, 41, 0.15)', blur: 18
      }),
      dark: mkTokens({
        bg: '#0c1915', panel: '#12241f', panel2: '#1a322b', ink: '#e7f2ee', mute: '#92afa5', line: '#27453c',
        acc: '#43bf9e', accInk: '#062019', gold: '#d6b468', reader: '#0f1f1a', rink: '#e6f1ed',
        btnSec: '#1c352d', hover: '#234238', link: '#67d2b5', selBg: '#1b4f41', selInk: '#e8faf4',
        hit: '#5a4a12', hitInk: '#fff4c4', fnColor: '#67d2b5',
        ok: '#45d198', warn: '#e6ad47', danger: '#ef7168', info: '#6aaef0',
        glassBg: 'rgba(18, 36, 31, 0.86)', glassBorder: 'rgba(67, 191, 158, 0.20)',
        shadowColor: 'rgba(0, 0, 0, 0.42)', floatShadow: '0 22px 58px rgba(0, 0, 0, 0.58)', blur: 18
      })
    },
    'sapphire': {
      name: 'ياقوتي أزرق',
      en: 'Sapphire',
      desc: 'عمق أزرق ياقوتي واضح ومثالي للأبحاث والمراجع',
      surface: 'flat',
      radius: 18,
      light: mkTokens({
        bg: '#eaf0f8', panel: '#fcfdff', panel2: '#dde6f4', ink: '#182840', mute: '#536884', line: '#c4d2e8',
        acc: '#1e4fa3', accInk: '#ffffff', gold: '#ae8941', reader: '#fdfeff', rink: '#182840',
        btnSec: '#e2eaf6', hover: '#d4e0f2', link: '#19438a', selBg: '#cde0fc', selInk: '#0d2248',
        hit: '#ffe694', hitInk: '#261e04', fnColor: '#1e4fa3',
        ok: '#187a52', warn: '#a4680f', danger: '#b8322c', info: '#1e4fa3',
        glassBg: 'rgba(252, 253, 255, 0.88)', glassBorder: 'rgba(30, 79, 163, 0.14)',
        shadowColor: 'rgba(24, 40, 64, 0.08)', floatShadow: '0 18px 46px rgba(24, 40, 64, 0.16)', blur: 18
      }),
      dark: mkTokens({
        bg: '#0c1526', panel: '#132038', panel2: '#1b2d4d', ink: '#e8effa', mute: '#94a9c9', line: '#294068',
        acc: '#669df6', accInk: '#081a38', gold: '#d6b46c', reader: '#101b30', rink: '#e6eef9',
        btnSec: '#1d3052', hover: '#253c66', link: '#85b3ff', selBg: '#23447c', selInk: '#eef5ff',
        hit: '#5c4b14', hitInk: '#fff4c8', fnColor: '#85b3ff',
        ok: '#44c791', warn: '#e6ac48', danger: '#f0716b', info: '#70a9ff',
        glassBg: 'rgba(19, 32, 56, 0.86)', glassBorder: 'rgba(102, 157, 246, 0.20)',
        shadowColor: 'rgba(0, 0, 0, 0.42)', floatShadow: '0 22px 58px rgba(0, 0, 0, 0.60)', blur: 18
      })
    },
    'royal-gold': {
      name: 'ذهبي ملكي',
      en: 'Royal Gold',
      desc: 'فخامة تذهيب المخطوطات مع حبر عنابي/كحلي عميق',
      surface: 'editorial',
      radius: 16,
      light: mkTokens({
        bg: '#f4efe5', panel: '#fffdf8', panel2: '#eae2d2', ink: '#2f2419', mute: '#736350', line: '#d7cab2',
        acc: '#8a6420', accInk: '#ffffff', gold: '#b5862e', reader: '#fffdf6', rink: '#2f2419',
        btnSec: '#ece3d2', hover: '#e2d7c2', link: '#7a5718', selBg: '#f0dfbb', selInk: '#362306',
        hit: '#fbe088', hitInk: '#2b1e02', fnColor: '#8a6420',
        ok: '#28774e', warn: '#9c600b', danger: '#a6322f', info: '#2a5f94',
        glassBg: 'rgba(255, 253, 248, 0.90)', glassBorder: 'rgba(181, 134, 46, 0.22)',
        shadowColor: 'rgba(47, 36, 25, 0.08)', floatShadow: '0 18px 46px rgba(47, 36, 25, 0.14)', blur: 16
      }),
      dark: mkTokens({
        bg: '#15110c', panel: '#201a12', panel2: '#2b2319', ink: '#f2eadc', mute: '#ac9d86', line: '#3e3324',
        acc: '#d6a94b', accInk: '#1f1505', gold: '#e0ba68', reader: '#19140e', rink: '#f0e7d8',
        btnSec: '#2d251a', hover: '#382e21', link: '#e6c06f', selBg: '#533e16', selInk: '#fff4da',
        hit: '#665015', hitInk: '#fff3c4', fnColor: '#e6c06f',
        ok: '#52c68c', warn: '#ebb04a', danger: '#ec746d', info: '#78ade6',
        glassBg: 'rgba(32, 26, 18, 0.88)', glassBorder: 'rgba(214, 169, 75, 0.22)',
        shadowColor: 'rgba(0, 0, 0, 0.44)', floatShadow: '0 22px 58px rgba(0, 0, 0, 0.62)', blur: 16
      })
    },
    'academic': {
      name: 'أكاديمي',
      en: 'Academic',
      desc: 'طابع الجامعات والمجلات المحكّمة بوضوح عالٍ',
      surface: 'hairline',
      radius: 12,
      light: mkTokens({
        bg: '#f0f3f6', panel: '#ffffff', panel2: '#e6ebf0', ink: '#1d2939', mute: '#5a6878', line: '#cfd8e3',
        acc: '#1e4268', accInk: '#ffffff', gold: '#9d7c3f', reader: '#ffffff', rink: '#1d2939',
        btnSec: '#e9eef3', hover: '#dde4ec', link: '#1b4f82', selBg: '#cfe0f0', selInk: '#10243a',
        hit: '#ffe694', hitInk: '#251e03', fnColor: '#1e4268',
        ok: '#18754e', warn: '#9e650d', danger: '#b2322b', info: '#1e4268',
        glassBg: 'rgba(255, 255, 255, 0.92)', glassBorder: 'rgba(29, 41, 57, 0.14)',
        shadowColor: 'rgba(16, 24, 40, 0.05)', floatShadow: '0 14px 36px rgba(16, 24, 40, 0.12)', blur: 12
      }),
      dark: mkTokens({
        bg: '#10151c', panel: '#18202a', panel2: '#212b38', ink: '#e9eef4', mute: '#9aa8b8', line: '#2f3d4f',
        acc: '#6ca4dd', accInk: '#091b2e', gold: '#d0af6c', reader: '#141b24', rink: '#e8edf3',
        btnSec: '#222d3b', hover: '#2a3748', link: '#85b7eb', selBg: '#254261', selInk: '#edf5ff',
        hit: '#5c4b14', hitInk: '#fff4c8', fnColor: '#85b7eb',
        ok: '#48c68e', warn: '#e5ab46', danger: '#ee726a', info: '#78aee6',
        glassBg: 'rgba(24, 32, 42, 0.90)', glassBorder: 'rgba(255, 255, 255, 0.13)',
        shadowColor: 'rgba(0, 0, 0, 0.36)', floatShadow: '0 20px 48px rgba(0, 0, 0, 0.54)', blur: 14
      })
    },
    'editorial': {
      name: 'تحريري',
      en: 'Editorial',
      desc: 'إحساس المجلات الثقافية والصحف الراقية بخطوط رفيعة',
      surface: 'editorial',
      radius: 10,
      light: mkTokens({
        bg: '#f7f5f0', panel: '#ffffff', panel2: '#edeae2', ink: '#1b1917', mute: '#625e57', line: '#d8d3c9',
        acc: '#8f3020', accInk: '#ffffff', gold: '#987941', reader: '#fffefb', rink: '#1b1917',
        btnSec: '#efece5', hover: '#e6e2d8', link: '#7e2a1b', selBg: '#f2d9d4', selInk: '#3d120a',
        hit: '#fae08c', hitInk: '#271e04', fnColor: '#8f3020',
        ok: '#1f744c', warn: '#9f630d', danger: '#a82d27', info: '#2b5d8f',
        glassBg: 'rgba(255, 255, 255, 0.94)', glassBorder: 'rgba(27, 25, 23, 0.14)',
        shadowColor: 'rgba(27, 25, 23, 0.045)', floatShadow: '0 14px 36px rgba(27, 25, 23, 0.12)', blur: 10
      }),
      dark: mkTokens({
        bg: '#141210', panel: '#1e1b18', panel2: '#292521', ink: '#f2eee8', mute: '#a59e95', line: '#3b352f',
        acc: '#e07a64', accInk: '#2b0d07', gold: '#d4b274', reader: '#181512', rink: '#f0ece6',
        btnSec: '#2b2723', hover: '#35302b', link: '#ea9481', selBg: '#572820', selInk: '#fff1ee',
        hit: '#5d4a13', hitInk: '#fff3c4', fnColor: '#ea9481',
        ok: '#50c48c', warn: '#e5aa46', danger: '#f07169', info: '#78ace6',
        glassBg: 'rgba(30, 27, 24, 0.92)', glassBorder: 'rgba(242, 238, 232, 0.14)',
        shadowColor: 'rgba(0, 0, 0, 0.42)', floatShadow: '0 20px 50px rgba(0, 0, 0, 0.58)', blur: 12
      })
    },
    'classic-library': {
      name: 'مكتبة كلاسيكية',
      en: 'Classic Library',
      desc: 'دفء المكتبات التراثية والرق والجلد والزخرفة الذهبية',
      surface: 'editorial',
      radius: 18,
      light: mkTokens({
        bg: '#f1ecdf', panel: '#fffdf7', panel2: '#e9e1cf', ink: '#28352f', mute: '#586157', line: '#d8cfbc',
        acc: '#155f52', accInk: '#ffffff', gold: '#b28b4e', reader: '#fffdf8', rink: '#28352f',
        btnSec: '#ebe4d4', hover: '#e2d9c5', link: '#125347', selBg: '#d2e5df', selInk: '#0e2d27',
        hit: '#f7df8d', hitInk: '#2a2005', fnColor: '#155f52',
        ok: '#1b7a52', warn: '#a46b10', danger: '#b2352c', info: '#245d8f',
        glassBg: 'rgba(255, 253, 247, 0.90)', glassBorder: 'rgba(178, 139, 78, 0.22)',
        shadowColor: 'rgba(40, 53, 47, 0.08)', floatShadow: '0 18px 48px rgba(24, 38, 31, 0.16)', blur: 18
      }),
      dark: mkTokens({
        bg: '#131917', panel: '#1b2421', panel2: '#24302c', ink: '#ede9de', mute: '#9ca8a1', line: '#32423c',
        acc: '#4fb8a2', accInk: '#07201b', gold: '#d6b36c', reader: '#171f1c', rink: '#ece8dd',
        btnSec: '#26332e', hover: '#2f3f39', link: '#6ecab6', selBg: '#1d4940', selInk: '#ebf9f5',
        hit: '#5c4a12', hitInk: '#fff4c4', fnColor: '#6ecab6',
        ok: '#48c990', warn: '#e5ad48', danger: '#ee7269', info: '#72ace8',
        glassBg: 'rgba(27, 36, 33, 0.88)', glassBorder: 'rgba(214, 179, 108, 0.20)',
        shadowColor: 'rgba(0, 0, 0, 0.40)', floatShadow: '0 22px 58px rgba(0, 0, 0, 0.58)', blur: 18
      })
    },
    'minimal': {
      name: 'بسيط',
      en: 'Minimal',
      desc: 'تركيز كامل بلا تشتيت بصري مع حياد أنيق',
      surface: 'flat',
      radius: 14,
      light: mkTokens({
        bg: '#f5f6f7', panel: '#ffffff', panel2: '#eceef0', ink: '#181a1c', mute: '#62686e', line: '#d8dce0',
        acc: '#2c353d', accInk: '#ffffff', gold: '#8d7a56', reader: '#ffffff', rink: '#181a1c',
        btnSec: '#eef0f2', hover: '#e4e7ea', link: '#222b33', selBg: '#dce1e5', selInk: '#14181c',
        hit: '#ffe89b', hitInk: '#261f04', fnColor: '#374151',
        ok: '#1f7a52', warn: '#a46b10', danger: '#b4342d', info: '#2b5f94',
        glassBg: 'rgba(255, 255, 255, 0.92)', glassBorder: 'rgba(24, 26, 28, 0.12)',
        shadowColor: 'rgba(0, 0, 0, 0.04)', floatShadow: '0 14px 36px rgba(0, 0, 0, 0.11)', blur: 14
      }),
      dark: mkTokens({
        bg: '#121315', panel: '#1a1c1f', panel2: '#23262b', ink: '#f0f1f3', mute: '#9ba1a8', line: '#31363d',
        acc: '#cbd2d9', accInk: '#14171a', gold: '#c9b385', reader: '#15171a', rink: '#eeeff1',
        btnSec: '#25292e', hover: '#2e3339', link: '#d8dfe6', selBg: '#38404a', selInk: '#f4f6f8',
        hit: '#5c4b14', hitInk: '#fff4c8', fnColor: '#cbd2d9',
        ok: '#4bc48e', warn: '#e5ac47', danger: '#ee7269', info: '#78ade6',
        glassBg: 'rgba(26, 28, 31, 0.90)', glassBorder: 'rgba(255, 255, 255, 0.12)',
        shadowColor: 'rgba(0, 0, 0, 0.36)', floatShadow: '0 20px 50px rgba(0, 0, 0, 0.56)', blur: 14
      })
    }
  };

  const LEGACY_THEME_MAP = {
    heritage: { theme: 'classic-library', mode: 'light' },
    paper: { theme: 'ivory', mode: 'light' },
    slate: { theme: 'minimal', mode: 'light' },
    burgundy: { theme: 'royal-gold', mode: 'light' },
    olive: { theme: 'emerald', mode: 'light' },
    rose: { theme: 'pearl', mode: 'light' },
    charcoal: { theme: 'obsidian', mode: 'dark' },
    midnight: { theme: 'midnight', mode: 'dark' },
    obsidian: { theme: 'obsidian', mode: 'dark' },
    ivory: { theme: 'ivory', mode: 'light' },
    emerald: { theme: 'emerald', mode: 'light' },
    academic: { theme: 'academic', mode: 'light' }
  };

  const EXPORT_DEFAULTS = {
    defaultFormat: 'pdf',
    includeCover: true,
    coverMode: 'editorial',
    coverTitle: '',
    coverSubtitle: '',
    coverAuthor: '',
    coverPublisher: '',
    coverTemplate: 'emerald-gold',
    coverBg: '#155f52',
    coverAccent: '#0c3730',
    coverGold: '#d8b770',
    coverTextColor: '#fff8ea',
    coverOverlayOpacity: 0.42,
    coverOrnament: 'arabesque',
    paperTemplate: 'ivory',
    paperBg: '#fdfaf3',
    paperInk: '#1d2623',
    paperAccent: '#155f52',
    paperBorder: 'double',
    paperFont: 'AmiriLocal',
    paperFontSize: 32,
    paperLineHeight: 1.88,
    paperMargin: 92,
    pageSize: 'A4',
    imageFormat: 'png',
    imageScale: 2,
    includeFootnotes: true,
    includeHeader: true,
    includeFooter: true,
    includePageNumbers: true,
    includeAttribution: true,
    includeMetadata: true,
    includeTocSummary: false,
    shareWatermark: 'مكتبتنا',
    copyIncludeCitation: true,
    copyIncludeTitle: true,
    copyIncludePage: true,
    shareMode: 'text'
  };

  const UI_FONT_MAP = {
    'AmiriLocal': "'AmiriLocal', 'CairoLocal', serif",
    'CairoLocal': "'CairoLocal', 'Tahoma', sans-serif",
    'NaskhLocal': "'NaskhLocal', 'AmiriLocal', serif",
    'sch': "'sch', 'AmiriLocal', serif",
    'lat': "'lat', 'NaskhLocal', serif",
    'mar': "'mar', 'AmiriLocal', serif",
    'kuf': "'kuf', 'CairoLocal', sans-serif",
    'elm': "'elm', 'CairoLocal', sans-serif",
    'kat': "'kat', 'CairoLocal', sans-serif",
    'ab': "'AB', 'CairoLocal', sans-serif"
  };

  const DEFAULT_DESIGN = {
    schemaVersion: 5,
    theme: 'classic-library',
    mode: 'light',
    keepCustomColors: false,
    colors: {},
    gradient: {
      enabled: false,
      type: 'linear',
      angle: 135,
      stops: 2,
      c1: '#155f52',
      c2: '#b28b4e',
      c3: '#0f2f29',
      opacity: 0.14
    },
    colorFinish: 'solid',
    colorSaturation: 1,
    savedPalettes: {},
    cardStyle: {
      preset: 'default',
      shape: 'rounded',
      bg: '',
      borderColor: '',
      borderWidth: 1,
      radius: 18,
      shadow: 'soft',
      padding: 11,
      hoverLift: true,
      cornerOrnament: 'none',
      savedPresets: {}
    },
    uiFonts: {
      headFont: 'AmiriLocal',
      bodyFont: 'CairoLocal',
      headWeight: 700,
      bodyWeight: 400,
      tracking: 0,
      lineHeight: 1.65
    },
    view: 'grid',
    cols: 3,
    mobileCols: 2,
    cardSize: 'medium',
    coverScale: 'medium',
    cardGap: 14,
    cardPadding: 11,
    cardAlign: 'start',
    cardOrder: 'cover-top',
    titleLines: 2,
    showCover: true,
    showAuthor: true,
    showMeta: true,
    showPages: true,
    showProgress: true,
    authorDisplay: 'block',
    radius: 18,
    density: 'comfortable',
    motion: 'normal',
    fontScale: 1,
    iconScale: 1,
    spaceScale: 1,
    shadow: 'soft',
    savedThemes: {},
    ornament: 'arabesque',
    ornamentColor: '#b28b4e',
    ornamentOpacity: 0.075,
    ornamentSize: 64,
    ornamentRotate: 0,
    ornamentFlip: 'none',
    ornamentRepeat: 'repeat',
    ornamentAlign: 'center',
    ornamentSpacing: 0,
    ornamentLayer: 'back',
    ornamentMask: 'fade',
    ornamentMotion: {
      enabled: false,
      type: 'drift',
      direction: 'normal',
      speed: 1,
      intensity: 4,
      repeat: 'infinite',
      duration: 24
    },
    covers: {},
    exportSettings: JSON.parse(JSON.stringify(EXPORT_DEFAULTS)),
    openSections: []
  };

  function migrateStored(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return JSON.parse(JSON.stringify(DEFAULT_DESIGN));
    }
    const out = JSON.parse(JSON.stringify(DEFAULT_DESIGN));
    let rawTheme = typeof raw.theme === 'string' ? raw.theme : 'classic-library';
    let rawMode = raw.mode === 'dark' || raw.mode === 'light' ? raw.mode : null;

    if (raw.schemaVersion !== 4 && raw.schemaVersion !== 5) {
      const mapped = LEGACY_THEME_MAP[rawTheme];
      if (mapped) {
        out.theme = mapped.theme;
        out.mode = rawMode || mapped.mode;
      } else if (THEMES[rawTheme]) {
        out.theme = rawTheme;
        out.mode = rawMode || 'light';
      } else if (rawTheme === 'custom') {
        out.theme = 'classic-library';
        out.mode = rawMode || (raw.colors && isDarkHex(raw.colors.bg) ? 'dark' : 'light');
      }
      if (raw.colors && typeof raw.colors === 'object' && rawTheme === 'custom') {
        out.colors = {};
        for (const [k, v] of Object.entries(raw.colors)) {
          if (k in THEMES['classic-library'].light) {
            const sv = safeColor(v, '');
            if (sv) out.colors[k] = sv;
          }
        }
      }
    } else {
      out.theme = THEMES[rawTheme] ? rawTheme : 'classic-library';
      out.mode = rawMode || 'light';
      if (raw.colors && typeof raw.colors === 'object') {
        for (const [k, v] of Object.entries(raw.colors)) {
          if (k in THEMES['classic-library'].light) {
            const sv = safeColor(v, '');
            if (sv) out.colors[k] = sv;
          }
        }
      }
    }

    const num = (v, min, max, def) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
    };
    const pick = (v, arr, def) => (arr.includes(v) ? v : def);

    out.keepCustomColors = !!raw.keepCustomColors;
    // Simplify layout views to 2 primary modes: 'grid' and 'list'. Migrate legacy values cleanly.
    const rawView = raw.view === 'compact' ? 'grid' : (raw.view === 'shelf' ? 'list' : raw.view);
    out.view = pick(rawView, ['grid', 'list'], 'grid');
    out.cols = Math.round(num(raw.cols, 2, 6, 3));
    out.mobileCols = Math.round(num(raw.mobileCols, 1, 3, 2));
    out.cardSize = pick(raw.cardSize, ['small', 'medium', 'large', 'xlarge'], 'medium');
    out.coverScale = pick(raw.coverScale, ['small', 'medium', 'large', 'tall'], 'medium');
    out.cardGap = Math.round(num(raw.cardGap, 4, 32, 14));
    out.cardPadding = Math.round(num(raw.cardPadding, 6, 24, 11));
    out.cardAlign = pick(raw.cardAlign, ['start', 'center', 'end'], 'start');
    out.cardOrder = pick(raw.cardOrder, ['cover-top', 'cover-side', 'title-first'], 'cover-top');
    out.titleLines = Math.round(num(raw.titleLines, 1, 3, 2));
    out.showCover = raw.showCover !== false;
    out.showAuthor = raw.showAuthor !== false;
    out.showMeta = raw.showMeta !== false;
    out.showPages = raw.showPages !== false;
    out.showProgress = raw.showProgress !== false;
    out.authorDisplay = pick(raw.authorDisplay, ['block', 'inline', 'hidden'], 'block');
    out.radius = Math.round(num(raw.radius, 6, 28, THEMES[out.theme].radius));
    out.density = pick(raw.density, ['comfortable', 'normal', 'compact'], 'comfortable');
    out.motion = pick(raw.motion, ['normal', 'reduced', 'off'], 'normal');
    out.fontScale = Number(num(raw.fontScale, 0.85, 1.2, 1).toFixed(2));
    out.iconScale = Number(num(raw.iconScale, 0.8, 1.35, 1).toFixed(2));
    out.spaceScale = Number(num(raw.spaceScale, 0.75, 1.35, 1).toFixed(2));
    out.shadow = pick(raw.shadow, ['soft', 'strong', 'none'], 'soft');

    if (raw.gradient && typeof raw.gradient === 'object') {
      const g = raw.gradient;
      out.gradient = {
        enabled: !!g.enabled,
        type: pick(g.type, ['linear', 'radial'], 'linear'),
        angle: Math.round(num(g.angle, 0, 360, 135)),
        stops: Number(g.stops) === 3 ? 3 : 2,
        c1: safeColor(g.c1, THEMES[out.theme][out.mode].acc),
        c2: safeColor(g.c2, THEMES[out.theme][out.mode].gold),
        c3: safeColor(g.c3, THEMES[out.theme][out.mode].panel2),
        opacity: Number(num(g.opacity, 0.02, 0.45, 0.14).toFixed(2))
      };
    }
    out.colorFinish = pick(raw.colorFinish, ['solid', 'oil', 'glass', 'glossy', 'glow', 'animated'], 'solid');
    out.colorSaturation = Number(num(raw.colorSaturation, 0.65, 1.35, 1).toFixed(2));
    if (raw.savedPalettes && typeof raw.savedPalettes === 'object' && !Array.isArray(raw.savedPalettes)) {
      out.savedPalettes = { ...raw.savedPalettes };
    }

    if (raw.cardStyle && typeof raw.cardStyle === 'object') {
      const cs = raw.cardStyle;
      out.cardStyle = {
        preset: pick(cs.preset, ['default', 'glass', 'oil', 'floating', 'glossy', 'paper', 'gradient', 'ambient', 'artistic'], 'default'),
        shape: pick(cs.shape, ['rounded', 'sharp', 'arch', 'capsule'], 'rounded'),
        bg: safeColor(cs.bg, ''),
        borderColor: safeColor(cs.borderColor, ''),
        borderWidth: Math.round(num(cs.borderWidth, 0, 4, 1)),
        radius: Math.round(num(cs.radius, 0, 32, out.radius)),
        shadow: pick(cs.shadow, ['none', 'soft', 'deep', 'glow'], 'soft'),
        padding: Math.round(num(cs.padding, 6, 26, out.cardPadding)),
        hoverLift: cs.hoverLift !== false,
        cornerOrnament: pick(cs.cornerOrnament, ['none', 'dots', 'brackets', 'gold-frame', 'diamond'], 'none'),
        savedPresets: (cs.savedPresets && typeof cs.savedPresets === 'object' && !Array.isArray(cs.savedPresets)) ? { ...cs.savedPresets } : {}
      };
    } else {
      out.cardStyle.radius = out.radius;
      out.cardStyle.padding = out.cardPadding;
    }

    if (raw.uiFonts && typeof raw.uiFonts === 'object') {
      const uf = raw.uiFonts;
      const safeFontId = (val, fallback) => {
        const s = typeof val === 'string' ? val.trim() : '';
        if (!s || s.length > 80 || /['"\\;\r\n<>]/.test(s)) return fallback;
        return s;
      };
      out.uiFonts = {
        headFont: safeFontId(uf.headFont, 'AmiriLocal'),
        bodyFont: safeFontId(uf.bodyFont, 'CairoLocal'),
        headWeight: pick(Number(uf.headWeight), [400, 600, 700, 800], 700),
        bodyWeight: pick(Number(uf.bodyWeight), [400, 500, 600, 700], 400),
        tracking: Number(num(uf.tracking, -0.02, 0.08, 0).toFixed(3)),
        lineHeight: Number(num(uf.lineHeight, 1.35, 2.0, 1.65).toFixed(2))
      };
    }

    out.ornament = typeof raw.ornament === 'string' ? raw.ornament : 'arabesque';
    out.ornamentColor = safeColor(raw.ornamentColor, THEMES[out.theme][out.mode].gold);
    out.ornamentOpacity = Number(num(raw.ornamentOpacity, 0, 0.35, 0.075).toFixed(3));
    out.ornamentSize = Math.round(num(raw.ornamentSize, 24, 180, 64));
    out.ornamentRotate = Math.round(num(raw.ornamentRotate, 0, 360, 0));
    out.ornamentFlip = pick(raw.ornamentFlip, ['none', 'x', 'y', 'both'], 'none');
    out.ornamentRepeat = pick(raw.ornamentRepeat, ['repeat', 'repeat-x', 'repeat-y', 'no-repeat'], 'repeat');
    out.ornamentAlign = pick(raw.ornamentAlign, ['center', 'top', 'bottom', 'top right', 'top left'], 'center');
    out.ornamentSpacing = Math.round(num(raw.ornamentSpacing, 0, 24, 0));
    out.ornamentLayer = pick(raw.ornamentLayer, ['back', 'overlay'], 'back');
    out.ornamentMask = pick(raw.ornamentMask, ['none', 'fade', 'vignette'], 'fade');

    if (raw.ornamentMotion && typeof raw.ornamentMotion === 'object') {
      const om = raw.ornamentMotion;
      out.ornamentMotion = {
        enabled: !!om.enabled,
        type: pick(om.type, ['none', 'drift', 'float', 'rotate', 'pulse', 'breathe'], 'drift'),
        direction: pick(om.direction, ['normal', 'reverse', 'alternate'], 'normal'),
        speed: Number(num(om.speed, 0.25, 3, 1).toFixed(2)),
        intensity: Math.round(num(om.intensity, 1, 10, 4)),
        repeat: pick(String(om.repeat || 'infinite'), ['infinite', '1', '2', '3'], 'infinite'),
        duration: Math.round(num(om.duration, 4, 60, 24))
      };
    }

    if (raw.savedThemes && typeof raw.savedThemes === 'object') {
      out.savedThemes = { ...raw.savedThemes };
    }
    if (raw.covers && typeof raw.covers === 'object') {
      out.covers = { ...raw.covers };
    }
    const ed = EXPORT_DEFAULTS;
    const rawExp = raw.exportSettings && typeof raw.exportSettings === 'object' ? raw.exportSettings : {};
    const str = (v, max, def) => (typeof v === 'string' ? v.slice(0, max) : def);
    out.exportSettings = {
      defaultFormat: pick(rawExp.defaultFormat, ['pdf', 'pdf-page', 'png', 'jpg', 'doc', 'epub', 'html', 'txt'], ed.defaultFormat),
      includeCover: rawExp.includeCover !== false,
      coverMode: pick(rawExp.coverMode, ['editorial', 'book', 'custom', 'none'], ed.coverMode),
      coverTitle: str(rawExp.coverTitle, 140, ed.coverTitle),
      coverSubtitle: str(rawExp.coverSubtitle, 180, ed.coverSubtitle),
      coverAuthor: str(rawExp.coverAuthor, 120, ed.coverAuthor),
      coverPublisher: str(rawExp.coverPublisher, 120, ed.coverPublisher),
      coverTemplate: pick(rawExp.coverTemplate, ['classic-border', 'emerald-gold', 'minimal-modern', 'royal-manuscript', 'dark-academic'], ed.coverTemplate),
      coverBg: safeColor(rawExp.coverBg, ed.coverBg),
      coverAccent: safeColor(rawExp.coverAccent, ed.coverAccent),
      coverGold: safeColor(rawExp.coverGold, ed.coverGold),
      coverTextColor: safeColor(rawExp.coverTextColor, ed.coverTextColor),
      coverOverlayOpacity: Number(num(rawExp.coverOverlayOpacity, 0, 0.9, ed.coverOverlayOpacity).toFixed(2)),
      coverOrnament: typeof rawExp.coverOrnament === 'string' ? rawExp.coverOrnament.slice(0, 40) : ed.coverOrnament,
      paperTemplate: pick(rawExp.paperTemplate, ['parchment', 'white', 'ivory', 'academic', 'emerald', 'dark-ink', 'minimal'], ed.paperTemplate),
      paperBg: safeColor(rawExp.paperBg, ed.paperBg),
      paperInk: safeColor(rawExp.paperInk, ed.paperInk),
      paperAccent: safeColor(rawExp.paperAccent, ed.paperAccent),
      paperBorder: pick(rawExp.paperBorder, ['double', 'single', 'ornate', 'none'], ed.paperBorder),
      paperFont: (typeof rawExp.paperFont === 'string' && rawExp.paperFont.trim() && !/['"\\;\r\n<>]/.test(rawExp.paperFont)) ? rawExp.paperFont.trim() : ed.paperFont,
      paperFontSize: Math.round(num(rawExp.paperFontSize, 20, 48, ed.paperFontSize)),
      paperLineHeight: Number(num(rawExp.paperLineHeight, 1.4, 2.6, ed.paperLineHeight).toFixed(2)),
      paperMargin: Math.round(num(rawExp.paperMargin, 48, 160, ed.paperMargin)),
      pageSize: pick(rawExp.pageSize, ['A4', 'A5', 'B5', 'Letter'], ed.pageSize),
      imageFormat: pick(rawExp.imageFormat, ['png', 'jpg'], ed.imageFormat),
      imageScale: [1, 2, 3].includes(Number(rawExp.imageScale)) ? Number(rawExp.imageScale) : ed.imageScale,
      includeFootnotes: rawExp.includeFootnotes !== false,
      includeHeader: rawExp.includeHeader !== false,
      includeFooter: rawExp.includeFooter !== false,
      includePageNumbers: rawExp.includePageNumbers !== false,
      includeAttribution: rawExp.includeAttribution !== false,
      includeMetadata: rawExp.includeMetadata !== false,
      includeTocSummary: !!rawExp.includeTocSummary,
      shareWatermark: str(rawExp.shareWatermark, 80, ed.shareWatermark),
      copyIncludeCitation: rawExp.copyIncludeCitation !== false,
      copyIncludeTitle: rawExp.copyIncludeTitle !== false,
      copyIncludePage: rawExp.copyIncludePage !== false,
      shareMode: pick(rawExp.shareMode, ['text', 'image'], ed.shareMode)
    };
    if (Array.isArray(raw.openSections)) {
      out.openSections = raw.openSections.filter((s) => typeof s === 'string').slice(0, 12);
    }
    return out;
  }

  function buildGradientCss(g) {
    if (!g || !g.enabled) return 'none';
    const pct = Math.round(Math.max(0.02, Math.min(0.45, Number(g.opacity) || 0.14)) * 100);
    const s1 = `color-mix(in srgb, ${safeColor(g.c1, '#155f52')} ${pct}%, transparent)`;
    const s2 = `color-mix(in srgb, ${safeColor(g.c2, '#b28b4e')} ${pct}%, transparent)`;
    const s3 = `color-mix(in srgb, ${safeColor(g.c3, '#0f2f29')} ${pct}%, transparent)`;
    const stops = Number(g.stops) === 3 ? `${s1} 0%, ${s2} 50%, ${s3} 100%` : `${s1} 0%, ${s2} 100%`;
    return g.type === 'radial'
      ? `radial-gradient(circle at 22% 16%, ${stops})`
      : `linear-gradient(${Math.round(Number(g.angle) || 135)}deg, ${stops})`;
  }

  function resolveTokens(design) {
    const themeObj = THEMES[design.theme] || THEMES['classic-library'];
    const mode = design.mode === 'dark' ? 'dark' : 'light';
    const base = themeObj[mode];
    return { themeObj, mode, base, tokens: Object.assign({}, base, design.colors || {}) };
  }

  function applyTokensEarly(design) {
    const { themeObj, mode, tokens: c } = resolveTokens(design);
    const set = (k, v) => root.style.setProperty('--' + k, String(v));
    const shadow = design.shadow === 'none'
      ? 'none'
      : design.shadow === 'strong'
        ? `0 14px 36px ${c.shadowColor}, 0 3px 10px ${c.shadowColor}`
        : `0 6px 20px ${c.shadowColor}`;
    const uf = design.uiFonts || DEFAULT_DESIGN.uiFonts;
    const cs = design.cardStyle || DEFAULT_DESIGN.cardStyle;
    const pairs = {
      bg: c.bg,
      panel: c.panel,
      panel2: c.panel2,
      ink: c.ink,
      mute: c.mute,
      line: c.line,
      acc: c.acc,
      'acc-ink': c.accInk,
      gold: c.gold,
      reader: c.reader,
      rink: c.rink,
      'alb-reader-default': c.reader,
      'alb-rink-default': c.rink,
      'btn-sec': c.btnSec,
      'btn-sec-ink': c.btnSecInk,
      'surf-hover': c.hover,
      'surf-active': c.active,
      'link-color': c.link,
      'sel-bg': c.selBg,
      'sel-ink': c.selInk,
      hit: c.hit,
      'hit-ink': c.hitInk,
      'fn-color': c.fnColor,
      'alb-fn-color-default': c.fnColor,
      ok: c.ok,
      warn: c.warn,
      danger: c.danger,
      info: c.info,
      glass: c.glassBg,
      'glass-line': c.glassBorder,
      'glass-blur': (themeObj.surface === 'glass' || themeObj.surface === 'liquid' ? c.blur : Math.min(18, c.blur)) + 'px',
      shadow,
      'float-shadow': design.shadow === 'none' ? 'none' : c.floatShadow,
      'alb-radius': design.radius + 'px',
      'alb-cols': String(design.cols),
      'alb-cols-mobile': String(design.mobileCols),
      'alb-gap': design.cardGap + 'px',
      'alb-pad': design.cardPadding + 'px',
      'alb-title-lines': String(design.titleLines),
      'alb-font-scale': String(design.fontScale),
      'alb-icon-scale': String(design.iconScale),
      'alb-space-scale': String(design.spaceScale),
      'alb-bg-gradient': buildGradientCss(design.gradient),
      'alb-color-sat': String(design.colorSaturation || 1),
      'alb-ui-head-font': UI_FONT_MAP[uf.headFont] || UI_FONT_MAP.AmiriLocal,
      'alb-ui-body-font': UI_FONT_MAP[uf.bodyFont] || UI_FONT_MAP.CairoLocal,
      'alb-ui-head-weight': String(uf.headWeight || 700),
      'alb-ui-body-weight': String(uf.bodyWeight || 400),
      'alb-ui-tracking': (uf.tracking || 0) + 'em',
      'alb-ui-lh': String(uf.lineHeight || 1.65),
      'alb-card-radius': (cs.radius != null ? cs.radius : design.radius) + 'px',
      'alb-card-border-w': (cs.borderWidth != null ? cs.borderWidth : 1) + 'px',
      'alb-card-border-c': cs.borderColor || c.line,
      'alb-card-bg': cs.bg || c.panel,
      'alb-card-pad': (cs.padding != null ? cs.padding : design.cardPadding) + 'px'
    };
    Object.entries(pairs).forEach(([k, v]) => set(k, v));
    // Also maintain high-priority root vars that legacy css/08-v2.css tried to override
    root.style.setProperty('--gold', c.gold, 'important');
    root.style.setProperty('--bg', c.bg, 'important');
    root.style.setProperty('--panel', c.panel, 'important');
    root.style.setProperty('--panel2', c.panel2, 'important');
    root.style.setProperty('--ink', c.ink, 'important');
    root.style.setProperty('--mute', c.mute, 'important');
    root.style.setProperty('--line', c.line, 'important');
    root.style.setProperty('--acc', c.acc, 'important');
    root.style.setProperty('--acc-ink', c.accInk, 'important');
    root.style.setProperty('--danger', c.danger, 'important');
    root.style.setProperty('--hit', c.hit, 'important');
    root.style.setProperty('--hit-ink', c.hitInk, 'important');
    root.style.setProperty('--reader', c.reader, 'important');
    root.style.setProperty('--rink', c.rink, 'important');

    root.dataset.albTheme = design.theme;
    root.dataset.albMode = mode;
    root.dataset.albSurface = themeObj.surface;
    root.dataset.albFinish = design.colorFinish || 'solid';
    root.dataset.albCardPreset = cs.preset || 'default';
    root.dataset.albCardShape = cs.shape || 'rounded';
    root.dataset.albCardShadow = cs.shadow || 'soft';
    root.dataset.albCardOrn = cs.cornerOrnament || 'none';
    root.dataset.albCardLift = cs.hoverLift === false ? '0' : '1';
    root.style.colorScheme = mode;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = c.bg;
  }

  let initialDesign;
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    initialDesign = migrateStored(raw);
  } catch (_) {
    initialDesign = JSON.parse(JSON.stringify(DEFAULT_DESIGN));
  }

  applyTokensEarly(initialDesign);

  // Real-stage boot splash controller (no fake timers — only advances on real milestones)
  let bootDone = false;
  let bootPct = 15;
  const bootUI = {
    stages: { theme: true, layout: false, db: false, library: false },
    setStage(stage, label, pct) {
      if (bootDone) return;
      if (stage) this.stages[stage] = true;
      if (typeof pct === 'number' && pct > bootPct) bootPct = Math.min(100, pct);
      const bar = document.getElementById('albBootBar');
      const txt = document.getElementById('albBootStatus');
      if (bar) bar.style.width = bootPct + '%';
      if (txt && label) txt.textContent = label;
    },
    finish(errMsg) {
      if (bootDone) return;
      bootDone = true;
      const el = document.getElementById('albBootSplash');
      const bar = document.getElementById('albBootBar');
      const txt = document.getElementById('albBootStatus');
      if (bar) bar.style.width = '100%';
      if (txt) txt.textContent = errMsg ? 'تعذر إكمال التهيئة — يمكنك المتابعة' : 'مكتبتنا جاهزة';
      if (el) {
        el.classList.add('is-done');
        el.setAttribute('aria-hidden', 'true');
        setTimeout(() => el.remove(), 340);
      }
      root.classList.remove('alb-booting');
    }
  };
  root.classList.add('alb-booting');
  // Absolute safety cap so splash can NEVER hang even if an unexpected script error occurs
  setTimeout(() => { if (!bootDone) bootUI.finish(); }, 6000);

  window.ALB_DESIGN_REGISTRY = {
    STORAGE_KEY,
    THEMES,
    UI_FONT_MAP,
    buildGradientCss,
    EXPORT_DEFAULTS,
    DEFAULT_DESIGN,
    LEGACY_THEME_MAP,
    initialDesign,
    safeColor,
    isHex,
    expandHex,
    isDarkHex,
    relativeLuminance,
    contrastRatio,
    migrateStored,
    resolveTokens,
    applyTokensEarly
  };
  window.ALB_BOOT = bootUI;
})();
