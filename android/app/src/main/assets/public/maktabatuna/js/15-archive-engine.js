/* =====================================================================
   مكتبتنا — محرّك الأرشيفات الآمن والمتداخل (ZIP / ZIP64 / TAR / GZ / TAR.GZ)
   يعمل محلياً داخل المتصفح وNode.js دون استخراج دائم أو رفع للملفات.
   ===================================================================== */
(function (root) {
  'use strict';

  const DEFAULT_LIMITS = Object.freeze({
    maxDepth: 4,
    maxEntriesPerArchive: 50000,
    maxSingleEntryBytes: 64 * 1024 * 1024, // 64 MB
    maxArchiveTotalBytes: 512 * 1024 * 1024, // 512 MB
    maxCompressionRatio: 100, // reject Zip Bombs > 100:1 when uncompressed >= min bytes
    maxRatioCheckMinBytes: 1024 * 1024, // 1 MB
    allowEncrypted: false
  });

  const DEVICE_PROFILES = Object.freeze({
    low: Object.freeze({
      maxDepth: 3,
      maxEntriesPerArchive: 15000,
      maxSingleEntryBytes: 24 * 1024 * 1024,
      maxArchiveTotalBytes: 192 * 1024 * 1024,
      maxCompressionRatio: 60,
      maxRatioCheckMinBytes: 512 * 1024,
      allowEncrypted: false
    }),
    balanced: DEFAULT_LIMITS,
    high: Object.freeze({
      maxDepth: 6,
      maxEntriesPerArchive: 100000,
      maxSingleEntryBytes: 128 * 1024 * 1024,
      maxArchiveTotalBytes: 1024 * 1024 * 1024,
      maxCompressionRatio: 120,
      maxRatioCheckMinBytes: 2 * 1024 * 1024,
      allowEncrypted: false
    })
  });

  const REG = root.MaktabatunaFormatRegistry || null;
  const SUPPORTED_ARCHIVE_EXTS = new Set(
    REG
      ? [...REG.ARCHIVE_EXTS, ...REG.ZIP_CONTAINER_DOCS]
      : ['zip', 'epub', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'tar', 'gz', 'tgz', 'bz2', 'tbz', 'tbz2', 'tar.bz2', 'xz', 'txz', 'tar.xz', '7z', 'rar']
  );
  const RECURSIVE_ARCHIVE_EXTS = new Set(
    REG
      ? [...REG.RECURSIVE_ARCHIVE_EXTS]
      : ['zip', 'tar', 'gz', 'tgz', 'tar.gz', 'bz2', 'tbz', 'tbz2', 'tar.bz2', 'xz', 'txz', 'tar.xz', '7z', 'rar']
  );
  const ARCHIVE_MATRIX = REG ? Object.freeze(REG.getArchiveMatrix().map(r => ({
    ext: r.ext,
    status: r.status,
    engine: r.engine || r.parser,
    nested: Boolean(r.nested),
    permanentExtract: false,
    notes: r.limitations
  }))) : Object.freeze([
    { ext: 'ZIP / ZIP64', status: 'full', engine: 'MaktabatunaArchive (ZIP32/ZIP64)', nested: true, permanentExtract: false, notes: 'STORE (0) وDEFLATE (8) وZIP64 مع فحص Zip Bomb وPath Traversal والتشفير.' },
    { ext: 'TAR', status: 'full', engine: 'MaktabatunaArchive (USTAR/GNU)', nested: true, permanentExtract: false, notes: 'قراءة متدفقة دون استخراج دائم؛ يدعم LongLink.' },
    { ext: 'GZ / TAR.GZ / TGZ', status: 'full', engine: 'DecompressionStream(gzip) + TAR', nested: true, permanentExtract: false, notes: 'فك ضغط متدفق محدود السقف لحماية الذاكرة.' },
    { ext: 'BZ2 / TAR.BZ2', status: 'full', engine: 'MaktabatunaArchiveCodecs (Pure JS BZip2)', nested: true, permanentExtract: false, notes: 'مفكّك BZip2 نقي محلياً مع دعم TAR.BZ2.' },
    { ext: 'XZ / TAR.XZ', status: 'full', engine: 'MaktabatunaArchiveCodecs (Pure JS XZ/LZMA2)', nested: true, permanentExtract: false, notes: 'مفكّك XZ/LZMA2 نقي محلياً مع دعم TAR.XZ.' },
    { ext: '7Z', status: 'conditional', engine: 'MaktabatunaArchiveCodecs (Pure JS 7Z)', nested: true, permanentExtract: false, notes: 'مشروط بطريقة الضغط: يدعم Copy/Deflate/LZMA/LZMA2/BZip2؛ يرفض AES/PPMd بصدق.' },
    { ext: 'RAR', status: 'conditional', engine: 'MaktabatunaArchiveCodecs (RAR4/RAR5 Store Reader)', nested: true, permanentExtract: false, notes: 'مشروط بوضع التخزين: قراءة الترويسات واستخراج STORE فقط بلا كود UnRAR مقيّد ترخيصاً.' }
  ]);

  const tdUtf8 = new TextDecoder('utf-8');

  class ArchiveError extends Error {
    constructor(code, message, detail) {
      super(message || code);
      this.name = 'ArchiveError';
      this.code = code;
      this.detail = detail || null;
    }
  }

  function mergeLimits(custom) {
    const base = typeof custom === 'string' && DEVICE_PROFILES[custom]
      ? DEVICE_PROFILES[custom]
      : DEFAULT_LIMITS;
    if (!custom || typeof custom === 'string') return { ...base };
    return {
      maxDepth: Math.max(1, Math.min(8, Number(custom.maxDepth) || base.maxDepth)),
      maxEntriesPerArchive: Math.max(1, Number(custom.maxEntriesPerArchive) || base.maxEntriesPerArchive),
      maxSingleEntryBytes: Math.max(1024, Number(custom.maxSingleEntryBytes) || base.maxSingleEntryBytes),
      maxArchiveTotalBytes: Math.max(4096, Number(custom.maxArchiveTotalBytes) || base.maxArchiveTotalBytes),
      maxCompressionRatio: Math.max(5, Number(custom.maxCompressionRatio) || base.maxCompressionRatio),
      maxRatioCheckMinBytes: Math.max(64 * 1024, Number(custom.maxRatioCheckMinBytes) || base.maxRatioCheckMinBytes),
      allowEncrypted: !!custom.allowEncrypted
    };
  }

  /** تنظيف وتحقق صارم من مسارات الملفات داخل الأرشيف لمنع Path Traversal. */
  function sanitizeArchivePath(rawPath) {
    const s = String(rawPath ?? '');
    if (!s) return { ok: false, path: '', reason: 'EMPTY_PATH' };
    if (s.includes('\0')) return { ok: false, path: '', reason: 'NULL_BYTE' };
    const normalized = s.replace(/\\/g, '/').trim();
    if (!normalized) return { ok: false, path: '', reason: 'EMPTY_PATH' };
    if (normalized.startsWith('/')) return { ok: false, path: '', reason: 'ABSOLUTE_PATH' };
    if (/^[a-zA-Z]:/.test(normalized)) return { ok: false, path: '', reason: 'DRIVE_PREFIX' };
    if (/^(?:file|javascript|data|vbscript):/i.test(normalized)) return { ok: false, path: '', reason: 'URI_SCHEME' };
    const rawParts = normalized.split('/');
    const safeParts = [];
    for (let i = 0; i < rawParts.length; i++) {
      const part = rawParts[i];
      if (!part || part === '.') continue;
      if (part === '..') return { ok: false, path: '', reason: 'PATH_TRAVERSAL' };
      safeParts.push(part);
    }
    if (!safeParts.length) return { ok: false, path: '', reason: 'EMPTY_PATH' };
    const isDir = normalized.endsWith('/');
    return { ok: true, path: safeParts.join('/') + (isDir ? '/' : ''), isDir, reason: null };
  }

  function extOf(name) {
    if (REG && typeof REG.extOf === 'function') return REG.extOf(name);
    const lower = String(name || '').toLowerCase();
    if (lower.endsWith('.tar.gz')) return 'tar.gz';
    if (lower.endsWith('.tar.bz2')) return 'tar.bz2';
    if (lower.endsWith('.tar.xz')) return 'tar.xz';
    const dot = lower.lastIndexOf('.');
    return dot >= 0 ? lower.slice(dot + 1) : '';
  }

  function isRecursiveArchiveName(name) {
    const e = extOf(name);
    return e === 'tar.gz' || e === 'tar.bz2' || e === 'tar.xz' || RECURSIVE_ARCHIVE_EXTS.has(e);
  }

  function detectArchiveKind(name, headBytes) {
    const ext = extOf(name);
    if (headBytes && headBytes.length >= 4) {
      if (headBytes[0] === 0x50 && headBytes[1] === 0x4b && (headBytes[2] === 0x03 || headBytes[2] === 0x05 || headBytes[2] === 0x07)) return 'zip';
      if (headBytes[0] === 0x1f && headBytes[1] === 0x8b) return (ext === 'tar.gz' || ext === 'tgz') ? 'tar.gz' : 'gz';
      if (headBytes.length >= 6 && headBytes[0] === 0x37 && headBytes[1] === 0x7a && headBytes[2] === 0xbc && headBytes[3] === 0xaf && headBytes[4] === 0x27 && headBytes[5] === 0x1c) return '7z';
      if (headBytes.length >= 6 && headBytes[0] === 0x52 && headBytes[1] === 0x61 && headBytes[2] === 0x72 && headBytes[3] === 0x21 && headBytes[4] === 0x1a && headBytes[5] === 0x07) return 'rar';
      if (headBytes[0] === 0x42 && headBytes[1] === 0x5a && headBytes[2] === 0x68) return (ext === 'tar.bz2' || ext === 'tbz2' || ext === 'tbz') ? 'tar.bz2' : 'bz2';
      if (headBytes.length >= 6 && headBytes[0] === 0xfd && headBytes[1] === 0x37 && headBytes[2] === 0x7a && headBytes[3] === 0x58 && headBytes[4] === 0x5a && headBytes[5] === 0x00) return (ext === 'tar.xz' || ext === 'txz') ? 'tar.xz' : 'xz';
      if (headBytes.length >= 262) {
        const magic = String.fromCharCode(headBytes[257], headBytes[258], headBytes[259], headBytes[260], headBytes[261]);
        if (magic === 'ustar') return 'tar';
      }
    }
    const e = extOf(name);
    if (e === 'tar.gz' || e === 'tgz') return 'tar.gz';
    if (e === 'tar.bz2') return 'bz2';
    if (e === 'tar.xz') return 'xz';
    if (['zip', 'epub', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'fbz'].includes(e)) return 'zip';
    if (e === 'tar') return 'tar';
    if (e === 'gz') return 'gz';
    if (e === '7z') return '7z';
    if (e === 'rar') return 'rar';
    if (e === 'bz2') return 'bz2';
    if (e === 'xz') return 'xz';
    return 'unknown';
  }

  function toBlob(input) {
    if (!input) throw new ArchiveError('CORRUPT_ARCHIVE', 'مدخل الأرشيف فارغ');
    if (typeof Blob !== 'undefined' && input instanceof Blob) return input;
    if (input instanceof Uint8Array || input instanceof ArrayBuffer) return new Blob([input]);
    if (
      typeof input === 'object' &&
      typeof input.size === 'number' &&
      typeof input.slice === 'function' &&
      typeof input.arrayBuffer === 'function'
    ) {
      return input;
    }
    throw new ArchiveError('CORRUPT_ARCHIVE', 'نوع مدخل الأرشيف غير مدعوم');
  }

  function readUint64Safe(view, off) {
    const lo = view.getUint32(off, true);
    const hi = view.getUint32(off + 4, true);
    // Max safe JS integer ~9 PB
    const val = hi * 4294967296 + lo;
    if (!Number.isSafeInteger(val)) {
      throw new ArchiveError('SIZE_OVERFLOW', 'قيمة ZIP64 تتجاوز الحد الآمن');
    }
    return val;
  }

  function checkRatio(uncompressed, compressed, limits, label) {
    if (uncompressed > limits.maxSingleEntryBytes) {
      throw new ArchiveError('ZIP_BOMB_SIZE', 'حجم الملف داخل الأرشيف يتجاوز الحد الأقصى المسموح', { entry: label, uncompressed, max: limits.maxSingleEntryBytes });
    }
    if (uncompressed >= limits.maxRatioCheckMinBytes) {
      const denom = Math.max(1, compressed);
      const ratio = uncompressed / denom;
      if (ratio > limits.maxCompressionRatio) {
        throw new ArchiveError('ZIP_BOMB_RATIO', 'نسبة الضغط مشبوهة (احتمال Zip Bomb)', { entry: label, ratio: Math.round(ratio), maxRatio: limits.maxCompressionRatio });
      }
    }
  }

  /** فك ضغط متدفق مع سقف حجم حقيقي (لا يعتمد على ترويسة الحجم وحدها). */
  async function decompressWithLimit(rawBlob, format, maxBytes, limits, compressedSize, label) {
    if (typeof DecompressionStream !== 'function') {
      throw new ArchiveError('UNSUPPORTED_RUNTIME', 'بيئة التشغيل لا تدعم DecompressionStream(' + format + ')');
    }
    const stream = rawBlob.stream().pipeThrough(new DecompressionStream(format));
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new ArchiveError('ZIP_BOMB_SIZE', 'تجاوز الحجم المفكوك السقف المسموح أثناء البث', { entry: label, seenBytes: total, max: maxBytes });
        }
        if (limits && compressedSize >= 0 && total >= limits.maxRatioCheckMinBytes) {
          const ratio = total / Math.max(1, compressedSize);
          if (ratio > limits.maxCompressionRatio) {
            await reader.cancel().catch(() => {});
            throw new ArchiveError('ZIP_BOMB_RATIO', 'نسبة فك الضغط الفعلية تتجاوز الحد الآمن', { entry: label, ratio: Math.round(ratio), maxRatio: limits.maxCompressionRatio });
          }
        }
        chunks.push(value);
      }
    } catch (err) {
      if (err instanceof ArchiveError) throw err;
      throw new ArchiveError('CORRUPT_ARCHIVE', 'تعذر فك الضغط: ' + (err && err.message || err), { entry: label });
    }
    const out = new Uint8Array(total);
    let pos = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], pos);
      pos += chunks[i].byteLength;
    }
    return out;
  }

  /** قراءة فهرس ZIP وZIP64 مع التحقق الكامل من الأمان والتكرار. */
  async function readZipIndex(blobInput, opts) {
    const blob = toBlob(blobInput);
    const limits = mergeLimits(opts && opts.limits);
    const size = blob.size;
    if (size < 22) throw new ArchiveError('CORRUPT_ARCHIVE', 'ملف ZIP أقصر من الترويسة القياسية');

    const tailLen = Math.min(size, 65557);
    const tailOffset = size - tailLen;
    const tailBuf = await blob.slice(tailOffset, size).arrayBuffer();
    if (!tailBuf || tailBuf.byteLength < 22) {
      throw new ArchiveError('CORRUPT_ARCHIVE', 'تعذر قراءة نهاية ملف ZIP من مصدره');
    }
    const tail = new DataView(tailBuf);
    let eocdOff = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) {
      if (tail.getUint32(i, true) === 0x06054b50) {
        const cmtLen = tail.getUint16(i + 20, true);
        if (i + 22 + cmtLen <= tail.byteLength) { eocdOff = i; break; }
      }
    }
    if (eocdOff < 0) {
      for (let i = tail.byteLength - 22; i >= 0; i--) {
        if (tail.getUint32(i, true) === 0x06054b50) { eocdOff = i; break; }
      }
    }
    if (eocdOff < 0) {
      const bytes = new Uint8Array(tailBuf);
      const toHex = (off, n) => {
        let s = '';
        for (let k = off; k < Math.min(bytes.length, off + n); k++) s += bytes[k].toString(16).padStart(2, '0');
        return s;
      };
      throw new ArchiveError(
        'CORRUPT_ARCHIVE',
        `لم يُعثر على نهاية الدليل المركزي (EOCD) في ملف ZIP [size=${size}, off=${tailOffset}, read=${bytes.length}, head=${toHex(0, 4)}, tail=${toHex(Math.max(0, bytes.length - 4), 4)}]`
      );
    }

    let count = tail.getUint16(eocdOff + 10, true);
    let cdSize = tail.getUint32(eocdOff + 12, true);
    let cdOff = tail.getUint32(eocdOff + 16, true);
    let isZip64 = false;

    if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) {
      const locOff = eocdOff - 20;
      if (locOff < 0 || tail.getUint32(locOff, true) !== 0x07064b50) {
        throw new ArchiveError('CORRUPT_ARCHIVE', 'سجل محدد ZIP64 مفقود أو تالف');
      }
      const eocd64Abs = readUint64Safe(tail, locOff + 8);
      if (eocd64Abs < 0 || eocd64Abs + 56 > size) {
        throw new ArchiveError('CORRUPT_ARCHIVE', 'موضع سجل ZIP64 خارج حدود الملف');
      }
      const e64View = new DataView(await blob.slice(eocd64Abs, eocd64Abs + 56).arrayBuffer());
      if (e64View.getUint32(0, true) !== 0x06064b50) {
        throw new ArchiveError('CORRUPT_ARCHIVE', 'توقيع سجل ZIP64 غير صالح');
      }
      count = readUint64Safe(e64View, 32);
      cdSize = readUint64Safe(e64View, 40);
      cdOff = readUint64Safe(e64View, 48);
      isZip64 = true;
    }

    if (count > limits.maxEntriesPerArchive) {
      throw new ArchiveError('MAX_ENTRIES', 'عدد ملفات الأرشيف يتجاوز الحد الأقصى الآمن', { count, max: limits.maxEntriesPerArchive });
    }
    if (cdOff < 0 || cdOff + cdSize > size) {
      throw new ArchiveError('CORRUPT_ARCHIVE', 'نطاق الدليل المركزي خارج حدود ملف ZIP');
    }

    const cdBuf = await blob.slice(cdOff, cdOff + cdSize).arrayBuffer();
    const cd = new DataView(cdBuf);
    const entries = new Map();
    const duplicates = [];
    const blocked = [];
    let p = 0;
    let totalUncompressed = 0;

    for (let i = 0; i < count && p + 46 <= cd.byteLength; i++) {
      if (cd.getUint32(p, true) !== 0x02014b50) {
        throw new ArchiveError('CORRUPT_ARCHIVE', 'توقيع مدخل دليل مركزي غير صالح عند الفهرس ' + i);
      }
      const gpbf = cd.getUint16(p + 8, true);
      const method = cd.getUint16(p + 10, true);
      let compSize = cd.getUint32(p + 20, true);
      let uncompSize = cd.getUint32(p + 24, true);
      const nameLen = cd.getUint16(p + 28, true);
      const extraLen = cd.getUint16(p + 30, true);
      const commentLen = cd.getUint16(p + 32, true);
      let localOff = cd.getUint32(p + 42, true);
      const recordEnd = p + 46 + nameLen + extraLen + commentLen;
      if (recordEnd > cd.byteLength) {
        throw new ArchiveError('CORRUPT_ARCHIVE', 'سجل ZIP مبتور');
      }

      const rawName = tdUtf8.decode(new Uint8Array(cdBuf, p + 46, nameLen));
      // Parse ZIP64 extra field (0x0001) if sentinel values exist
      if (uncompSize === 0xffffffff || compSize === 0xffffffff || localOff === 0xffffffff) {
        let ep = p + 46 + nameLen;
        const eEnd = ep + extraLen;
        while (ep + 4 <= eEnd) {
          const id = cd.getUint16(ep, true);
          const sz = cd.getUint16(ep + 2, true);
          ep += 4;
          if (id === 0x0001 && ep + sz <= eEnd) {
            let zp = ep;
            if (uncompSize === 0xffffffff && zp + 8 <= ep + sz) { uncompSize = readUint64Safe(cd, zp); zp += 8; isZip64 = true; }
            if (compSize === 0xffffffff && zp + 8 <= ep + sz) { compSize = readUint64Safe(cd, zp); zp += 8; isZip64 = true; }
            if (localOff === 0xffffffff && zp + 8 <= ep + sz) { localOff = readUint64Safe(cd, zp); zp += 8; isZip64 = true; }
          }
          ep += sz;
        }
      }

      p = recordEnd;
      const safe = sanitizeArchivePath(rawName);
      if (!safe.ok) {
        blocked.push({ rawName, code: safe.reason === 'PATH_TRAVERSAL' ? 'PATH_TRAVERSAL' : 'UNSAFE_PATH', reason: safe.reason });
        continue;
      }
      if (safe.isDir) continue;

      if ((gpbf & 0x0001) !== 0 && !limits.allowEncrypted) {
        blocked.push({ rawName: safe.path, code: 'ZIP_ENCRYPTED', reason: 'الملف محمي بكلمة مرور' });
        continue;
      }

      try {
        checkRatio(uncompSize, compSize, limits, safe.path);
      } catch (err) {
        blocked.push({ rawName: safe.path, code: err.code, reason: err.message });
        continue;
      }

      totalUncompressed += uncompSize;
      if (totalUncompressed > limits.maxArchiveTotalBytes) {
        throw new ArchiveError('ZIP_BOMB_TOTAL', 'إجمالي الحجم المفكوك للأرشيف يتجاوز السقف المسموح', { totalUncompressed, max: limits.maxArchiveTotalBytes });
      }

      if (entries.has(safe.path)) {
        duplicates.push(safe.path);
        continue;
      }
      entries.set(safe.path, {
        kind: 'zip',
        name: safe.path,
        m: method,
        cs: compSize,
        us: uncompSize,
        off: localOff,
        encrypted: (gpbf & 0x0001) !== 0,
        isZip64
      });
    }

    return { kind: isZip64 ? 'zip64' : 'zip', entries, duplicates, blocked, totalUncompressed, entryCount: entries.size };
  }

  async function readZipEntryBytes(blobInput, ent, opts) {
    const blob = toBlob(blobInput);
    const limits = mergeLimits(opts && opts.limits);
    if (ent.encrypted && !limits.allowEncrypted) {
      throw new ArchiveError('ZIP_ENCRYPTED', 'الملف داخل الأرشيف محمي بكلمة مرور: ' + ent.name);
    }
    checkRatio(ent.us, ent.cs, limits, ent.name);
    if (ent.off < 0 || ent.off + 30 > blob.size) {
      throw new ArchiveError('CORRUPT_ARCHIVE', 'موضع الملف المحلي خارج حدود ZIP: ' + ent.name);
    }
    const lh = new DataView(await blob.slice(ent.off, ent.off + 30).arrayBuffer());
    if (lh.getUint32(0, true) !== 0x04034b50) {
      throw new ArchiveError('CORRUPT_ARCHIVE', 'توقيع الترويسة المحلية لملف ZIP غير صالح: ' + ent.name);
    }
    const start = ent.off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    if (start + ent.cs > blob.size) {
      throw new ArchiveError('CORRUPT_ARCHIVE', 'بيانات الملف داخل ZIP مبتورة: ' + ent.name);
    }
    const raw = blob.slice(start, start + ent.cs);
    if (ent.m === 0) {
      const buf = new Uint8Array(await raw.arrayBuffer());
      if (buf.byteLength > limits.maxSingleEntryBytes) {
        throw new ArchiveError('ZIP_BOMB_SIZE', 'حجم الملف يتجاوز السقف المسموح: ' + ent.name);
      }
      return buf;
    }
    if (ent.m === 8) {
      return decompressWithLimit(raw, 'deflate-raw', limits.maxSingleEntryBytes, limits, ent.cs, ent.name);
    }
    throw new ArchiveError('UNSUPPORTED_METHOD', 'طريقة ضغط ZIP غير مدعومة: ' + ent.m, { entry: ent.name, method: ent.m });
  }

  function parseTarOctal(bytes, off, len) {
    // Handle GNU base-256 sizes (high bit set)
    if (bytes[off] & 0x80) {
      let val = 0;
      for (let i = 1; i < len; i++) val = val * 256 + bytes[off + i];
      return val;
    }
    let s = '';
    for (let i = 0; i < len; i++) {
      const c = bytes[off + i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    const t = s.trim();
    if (!t) return 0;
    const n = parseInt(t, 8);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  function readCString(bytes, off, len) {
    let end = off;
    const limit = off + len;
    while (end < limit && bytes[end] !== 0) end++;
    return tdUtf8.decode(bytes.subarray(off, end));
  }

  /** قراءة فهرس TAR دون استخراج دائم (يدعم ustar وGNU LongLink). */
  function readTarIndexFromBytes(bytes, opts) {
    const limits = mergeLimits(opts && opts.limits);
    const entries = new Map();
    const duplicates = [];
    const blocked = [];
    let pos = 0;
    let totalUncompressed = 0;
    let longName = '';
    let seen = 0;

    while (pos + 512 <= bytes.byteLength) {
      let allZero = true;
      for (let i = 0; i < 512; i++) { if (bytes[pos + i] !== 0) { allZero = false; break; } }
      if (allZero) break;

      const nameField = readCString(bytes, pos, 100);
      const size = parseTarOctal(bytes, pos + 124, 12);
      const typeFlag = String.fromCharCode(bytes[pos + 156] || 48);
      const prefix = readCString(bytes, pos + 345, 155);
      const dataOff = pos + 512;
      const nextPos = dataOff + Math.ceil(size / 512) * 512;
      if (dataOff + size > bytes.byteLength) {
        throw new ArchiveError('CORRUPT_ARCHIVE', 'أرشيف TAR مبتور عند الإزاحة ' + pos);
      }

      if (typeFlag === 'L') {
        longName = readCString(bytes, dataOff, size);
        pos = nextPos;
        continue;
      }

      const rawName = longName || (prefix ? prefix + '/' + nameField : nameField);
      longName = '';
      pos = nextPos;

      // Only regular files ('0', '\0') and skip directories/symlinks/devices safely
      if (typeFlag === '5') continue;
      if (typeFlag !== '0' && typeFlag !== '\0') {
        blocked.push({ rawName, code: 'UNSAFE_ENTRY_TYPE', reason: 'تم تجاهل مدخل خاص (رابط أو جهاز): ' + typeFlag });
        continue;
      }

      seen++;
      if (seen > limits.maxEntriesPerArchive) {
        throw new ArchiveError('MAX_ENTRIES', 'عدد ملفات TAR يتجاوز الحد الأقصى الآمن', { count: seen, max: limits.maxEntriesPerArchive });
      }
      const safe = sanitizeArchivePath(rawName);
      if (!safe.ok) {
        blocked.push({ rawName, code: safe.reason === 'PATH_TRAVERSAL' ? 'PATH_TRAVERSAL' : 'UNSAFE_PATH', reason: safe.reason });
        continue;
      }
      if (size > limits.maxSingleEntryBytes) {
        blocked.push({ rawName: safe.path, code: 'ZIP_BOMB_SIZE', reason: 'حجم الملف يتجاوز السقف المسموح' });
        continue;
      }
      totalUncompressed += size;
      if (totalUncompressed > limits.maxArchiveTotalBytes) {
        throw new ArchiveError('ZIP_BOMB_TOTAL', 'إجمالي حجم TAR يتجاوز السقف المسموح');
      }
      if (entries.has(safe.path)) {
        duplicates.push(safe.path);
        continue;
      }
      entries.set(safe.path, { kind: 'tar', name: safe.path, us: size, cs: size, off: dataOff });
    }
    return { kind: 'tar', entries, duplicates, blocked, totalUncompressed, entryCount: entries.size };
  }

  async function openArchive(blobInput, name, opts) {
    const blob = toBlob(blobInput);
    const limits = mergeLimits(opts && opts.limits);
    const headLen = Math.min(blob.size, 512);
    const head = new Uint8Array(await blob.slice(0, headLen).arrayBuffer());
    const kind = detectArchiveKind(name, head);

    const codecs = root.MaktabatunaArchiveCodecs || null;
    if (kind === 'bz2' || kind === 'tar.bz2') {
      if (!codecs?.decodeBzip2) {
        throw new ArchiveError('ARCHIVE_REQUIRES_NATIVE_OR_WASM', 'مفكّك BZip2 غير محمّل في هذه الجلسة.', { kind });
      }
      if (blob.size > limits.maxArchiveTotalBytes) {
        throw new ArchiveError('ZIP_BOMB_TOTAL', 'حجم ملف BZ2 يتجاوز الحد المسموح للذاكرة');
      }
      const compressed = new Uint8Array(await blob.arrayBuffer());
      const rawBytes = codecs.decodeBzip2(compressed, { maxBytes: limits.maxArchiveTotalBytes, maxRatio: limits.maxCompressionRatio });
      const looksTar = rawBytes.length >= 262 && String.fromCharCode(rawBytes[257], rawBytes[258], rawBytes[259], rawBytes[260], rawBytes[261]) === 'ustar';
      if (kind === 'tar.bz2' || looksTar) {
        const idx = readTarIndexFromBytes(rawBytes, { limits });
        return {
          ...idx,
          kind: 'tar.bz2',
          readEntry: async (entryName) => {
            const ent = idx.entries.get(entryName);
            if (!ent) throw new ArchiveError('ENTRY_NOT_FOUND', 'الملف غير موجود داخل TAR.BZ2: ' + entryName);
            return rawBytes.slice(ent.off, ent.off + ent.us);
          }
        };
      }
      const base = String(name || 'file.bz2').replace(/\.(?:tar\.bz2|tbz2?|bz2)$/i, '') || 'file';
      const safe = sanitizeArchivePath(base);
      const entryName = safe.ok ? safe.path : 'decompressed';
      const entries = new Map([[entryName, { kind: 'bz2', name: entryName, us: rawBytes.byteLength, cs: blob.size, off: 0 }]]);
      return {
        kind: 'bz2',
        entries,
        duplicates: [],
        blocked: [],
        totalUncompressed: rawBytes.byteLength,
        entryCount: 1,
        readEntry: async (n) => {
          if (n !== entryName) throw new ArchiveError('ENTRY_NOT_FOUND', 'الملف غير موجود داخل BZ2');
          return rawBytes;
        }
      };
    }
    if (kind === 'xz' || kind === 'tar.xz') {
      if (!codecs?.decodeXz) {
        throw new ArchiveError('ARCHIVE_REQUIRES_NATIVE_OR_WASM', 'مفكّك XZ/LZMA2 غير محمّل في هذه الجلسة.', { kind });
      }
      if (blob.size > limits.maxArchiveTotalBytes) {
        throw new ArchiveError('ZIP_BOMB_TOTAL', 'حجم ملف XZ يتجاوز الحد المسموح للذاكرة');
      }
      const compressed = new Uint8Array(await blob.arrayBuffer());
      const rawBytes = codecs.decodeXz(compressed, { maxBytes: limits.maxArchiveTotalBytes, maxRatio: limits.maxCompressionRatio });
      const looksTar = rawBytes.length >= 262 && String.fromCharCode(rawBytes[257], rawBytes[258], rawBytes[259], rawBytes[260], rawBytes[261]) === 'ustar';
      if (kind === 'tar.xz' || looksTar) {
        const idx = readTarIndexFromBytes(rawBytes, { limits });
        return {
          ...idx,
          kind: 'tar.xz',
          readEntry: async (entryName) => {
            const ent = idx.entries.get(entryName);
            if (!ent) throw new ArchiveError('ENTRY_NOT_FOUND', 'الملف غير موجود داخل TAR.XZ: ' + entryName);
            return rawBytes.slice(ent.off, ent.off + ent.us);
          }
        };
      }
      const base = String(name || 'file.xz').replace(/\.(?:tar\.xz|txz|xz)$/i, '') || 'file';
      const safe = sanitizeArchivePath(base);
      const entryName = safe.ok ? safe.path : 'decompressed';
      const entries = new Map([[entryName, { kind: 'xz', name: entryName, us: rawBytes.byteLength, cs: blob.size, off: 0 }]]);
      return {
        kind: 'xz',
        entries,
        duplicates: [],
        blocked: [],
        totalUncompressed: rawBytes.byteLength,
        entryCount: 1,
        readEntry: async (n) => {
          if (n !== entryName) throw new ArchiveError('ENTRY_NOT_FOUND', 'الملف غير موجود داخل XZ');
          return rawBytes;
        }
      };
    }
    if (kind === '7z') {
      if (!codecs?.parse7z) {
        throw new ArchiveError('ARCHIVE_REQUIRES_NATIVE_OR_WASM', 'محلّل 7Z غير محمّل في هذه الجلسة.', { kind });
      }
      if (blob.size > limits.maxArchiveTotalBytes) {
        throw new ArchiveError('ZIP_BOMB_TOTAL', 'حجم ملف 7Z يتجاوز الحد المسموح للذاكرة');
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const parsed = await codecs.parse7z(bytes, {
        maxBytes: limits.maxSingleEntryBytes,
        maxRatio: limits.maxCompressionRatio,
        maxEntries: limits.maxEntriesPerArchive
      });
      const entries = new Map();
      let totalUncompressed = 0;
      for (const [k, ent] of parsed.entries) {
        totalUncompressed += ent.size || 0;
        entries.set(k, { kind: '7z', name: k, us: ent.size || 0, cs: ent.compressedSize || 0, encrypted: Boolean(ent.encrypted) });
      }
      return {
        kind: '7z',
        entries,
        duplicates: [],
        blocked: (parsed.blocked || []).map(b => ({ rawName: b.path, code: b.code, reason: b.reason })),
        totalUncompressed,
        entryCount: entries.size,
        readEntry: (entryName) => parsed.readEntry(entryName)
      };
    }
    if (kind === 'rar') {
      if (!codecs?.parseRar) {
        throw new ArchiveError('ARCHIVE_REQUIRES_NATIVE_OR_WASM', 'قارئ RAR غير محمّل في هذه الجلسة.', { kind });
      }
      if (blob.size > limits.maxArchiveTotalBytes) {
        throw new ArchiveError('ZIP_BOMB_TOTAL', 'حجم ملف RAR يتجاوز الحد المسموح للذاكرة');
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const parsed = codecs.parseRar(bytes, { maxBytes: limits.maxSingleEntryBytes });
      const entries = new Map();
      let totalUncompressed = 0;
      for (const [k, ent] of parsed.entries) {
        totalUncompressed += ent.size || 0;
        entries.set(k, { kind: 'rar', name: k, us: ent.size || 0, cs: ent.compressedSize || 0, encrypted: Boolean(ent.encrypted), stored: Boolean(ent.stored) });
      }
      return {
        kind: 'rar',
        rarVersion: parsed.rarVersion,
        entries,
        duplicates: [],
        blocked: (parsed.blocked || []).map(b => ({ rawName: b.path, code: b.code, reason: b.reason })),
        totalUncompressed,
        entryCount: entries.size,
        readEntry: (entryName) => parsed.readEntry(entryName)
      };
    }
    if (kind === 'zip') {
      const idx = await readZipIndex(blob, { limits });
      return {
        ...idx,
        readEntry: async (entryName) => {
          const ent = idx.entries.get(entryName);
          if (!ent) throw new ArchiveError('ENTRY_NOT_FOUND', 'الملف غير موجود داخل الأرشيف: ' + entryName);
          return readZipEntryBytes(blob, ent, { limits });
        }
      };
    }
    if (kind === 'tar') {
      if (blob.size > limits.maxArchiveTotalBytes) {
        throw new ArchiveError('ZIP_BOMB_TOTAL', 'حجم ملف TAR يتجاوز الحد المسموح للذاكرة');
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const idx = readTarIndexFromBytes(bytes, { limits });
      return {
        ...idx,
        readEntry: async (entryName) => {
          const ent = idx.entries.get(entryName);
          if (!ent) throw new ArchiveError('ENTRY_NOT_FOUND', 'الملف غير موجود داخل TAR: ' + entryName);
          return bytes.slice(ent.off, ent.off + ent.us);
        }
      };
    }
    if (kind === 'tar.gz') {
      const tarBytes = await decompressWithLimit(blob, 'gzip', limits.maxArchiveTotalBytes, limits, blob.size, name);
      const idx = readTarIndexFromBytes(tarBytes, { limits });
      return {
        ...idx,
        kind: 'tar.gz',
        readEntry: async (entryName) => {
          const ent = idx.entries.get(entryName);
          if (!ent) throw new ArchiveError('ENTRY_NOT_FOUND', 'الملف غير موجود داخل TAR.GZ: ' + entryName);
          return tarBytes.slice(ent.off, ent.off + ent.us);
        }
      };
    }
    if (kind === 'gz') {
      const base = String(name || 'file.gz').replace(/\.gz$/i, '') || 'file';
      const safe = sanitizeArchivePath(base);
      const entryName = safe.ok ? safe.path : 'decompressed';
      const rawBytes = await decompressWithLimit(blob, 'gzip', limits.maxSingleEntryBytes, limits, blob.size, name);
      const entries = new Map([[entryName, { kind: 'gz', name: entryName, us: rawBytes.byteLength, cs: blob.size, off: 0 }]]);
      return {
        kind: 'gz',
        entries,
        duplicates: [],
        blocked: [],
        totalUncompressed: rawBytes.byteLength,
        entryCount: 1,
        readEntry: async (n) => {
          if (n !== entryName) throw new ArchiveError('ENTRY_NOT_FOUND', 'الملف غير موجود داخل GZ');
          return rawBytes;
        }
      };
    }
    throw new ArchiveError('UNSUPPORTED_ARCHIVE', 'صيغة أرشيف غير معروفة أو غير مدعومة: ' + name);
  }

  /** فحص شجرة أرشيف متداخل وإرجاع المسارات الكاملة للكتب دون استخراج دائم. */
  async function inspectArchiveTree(blobInput, rootName, opts) {
    const limits = mergeLimits(opts && opts.limits);
    const shouldIncludeFile = (opts && typeof opts.includeFile === 'function') ? opts.includeFile : () => true;
    const files = [];
    const blocked = [];
    const duplicates = [];
    const errors = [];
    let nestedArchives = 0;

    async function walk(blob, label, chain, depth) {
      if (depth > limits.maxDepth) {
        blocked.push({ path: chain.concat([label]).join('!/'), code: 'MAX_DEPTH', reason: 'تم بلوغ الحد الأقصى لعمق التداخل (' + limits.maxDepth + ')' });
        return;
      }
      let arc;
      try {
        arc = await openArchive(blob, label, { limits });
      } catch (err) {
        const ec = (err && err.code) || '';
        if (['ZIP_BOMB_SIZE', 'ZIP_BOMB_RATIO', 'ZIP_BOMB_TOTAL', 'MAX_ENTRIES', 'PATH_TRAVERSAL', 'ZIP_ENCRYPTED', 'ARCHIVE_ENCRYPTED'].includes(ec)) {
          blocked.push({ path: chain.join('!/') || label, code: ec, reason: err.message });
        } else {
          errors.push({ path: chain.join('!/') || label, code: ec || 'CORRUPT_ARCHIVE', message: err.message || String(err) });
        }
        return;
      }
      for (const b of arc.blocked) blocked.push({ ...b, path: chain.concat([b.rawName]).join('!/') });
      for (const d of arc.duplicates) duplicates.push(chain.concat([d]).join('!/'));

      for (const [entryName, ent] of arc.entries) {
        const entryChain = chain.concat([entryName]);
        const uri = entryChain.join('!/');
        if (isRecursiveArchiveName(entryName)) {
          nestedArchives++;
          if (depth + 1 > limits.maxDepth) {
            blocked.push({ path: uri, code: 'MAX_DEPTH', reason: 'تم بلوغ الحد الأقصى لعمق التداخل (' + limits.maxDepth + ')' });
            continue;
          }
          try {
            const innerBytes = await arc.readEntry(entryName);
            await walk(new Blob([innerBytes]), entryName, entryChain, depth + 1);
          } catch (err) {
            const ec = (err && err.code) || '';
            if (['ZIP_BOMB_SIZE', 'ZIP_BOMB_RATIO', 'ZIP_BOMB_TOTAL', 'MAX_ENTRIES', 'PATH_TRAVERSAL', 'ZIP_ENCRYPTED', 'ARCHIVE_ENCRYPTED'].includes(ec)) {
              blocked.push({ path: uri, code: ec, reason: err.message });
            } else {
              errors.push({ path: uri, code: ec || 'READ_ERROR', message: err.message || String(err) });
            }
          }
        } else if (shouldIncludeFile(entryName, ent)) {
          files.push({
            chain: entryChain,
            uri,
            name: entryName.split('/').pop() || entryName,
            entryName,
            ext: extOf(entryName),
            size: ent.us,
            compressedSize: ent.cs,
            archiveKind: arc.kind,
            depth
          });
        }
      }
    }

    await walk(toBlob(blobInput), rootName, [rootName], 0);
    return { files, blocked, duplicates, errors, nestedArchives };
  }

  /** قراءة ملف محدد داخل سلسلة أرشيفات متداخلة عند الطلب ثم تحرير المخازن المؤقتة. */
  async function readNestedEntry(rootBlobInput, chain, opts) {
    if (!Array.isArray(chain) || chain.length < 2) {
      throw new ArchiveError('INVALID_CHAIN', 'سلسلة مسار الأرشيف غير مكتملة');
    }
    const limits = mergeLimits(opts && opts.limits);
    if (chain.length - 1 > limits.maxDepth + 1) {
      throw new ArchiveError('MAX_DEPTH', 'تجاوز عمق التداخل المسموح');
    }
    let currentBlob = toBlob(rootBlobInput);
    let currentName = chain[0];
    for (let i = 1; i < chain.length; i++) {
      const targetEntry = chain[i];
      const safe = sanitizeArchivePath(targetEntry);
      if (!safe.ok) throw new ArchiveError('PATH_TRAVERSAL', 'مسار غير آمن داخل الأرشيف: ' + targetEntry);
      const arc = await openArchive(currentBlob, currentName, { limits });
      const bytes = await arc.readEntry(safe.path);
      if (i === chain.length - 1) return bytes;
      currentBlob = new Blob([bytes]);
      currentName = safe.path;
    }
    throw new ArchiveError('INVALID_CHAIN', 'تعذر الوصول إلى الملف المطلوب داخل الأرشيف');
  }

  const api = {
    DEFAULT_LIMITS,
    DEVICE_PROFILES,
    SUPPORTED_ARCHIVE_EXTS,
    ARCHIVE_MATRIX,
    ArchiveError,
    mergeLimits,
    sanitizeArchivePath,
    extOf,
    isRecursiveArchiveName,
    detectArchiveKind,
    openArchive,
    readZipIndex,
    readZipEntryBytes,
    readTarIndexFromBytes,
    decompressWithLimit,
    inspectArchiveTree,
    readNestedEntry
  };

  root.MaktabatunaArchive = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
