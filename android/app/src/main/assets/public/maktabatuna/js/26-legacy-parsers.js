/* =====================================================================
   مكتبتنا — محلّلات الصيغ الثنائية والكتب الإلكترونية وPDF والصور (Pure JS)
   صفر اعتماديات خارجية، آمنة تجارياً، وتعمل في Browser / WebView / Node.js:
     - OLE2 / CFBF Reader (MS-DOC / BIFF8 XLS / MS-PPT + SummaryInfo)
     - PalmDB / PalmDOC / MOBI / EXTH / KF8 (AZW / AZW3)
     - PDF Native Validator + Text Layer Extractor (FlateDecode + ToUnicode CMap)
     - Image & Multi-page TIFF IFD / EXIF Orientation Inspector
   لا تتجاوز أي حماية DRM أو كلمات مرور، وترفض الملفات المشفّرة أو التالفة بصدق.
   ===================================================================== */
(function (root) {
  'use strict';

  const ENDOFCHAIN = 0xFFFFFFFE;
  const FREESECT = 0xFFFFFFFF;
  const NOSTREAM = 0xFFFFFFFF;

  function makeErr(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }

  function u16le(u8, o) { return (u8[o] | (u8[o + 1] << 8)) >>> 0; }
  function i16le(u8, o) { const v = u16le(u8, o); return v & 0x8000 ? v - 0x10000 : v; }
  function u32le(u8, o) { return (u8[o] | (u8[o + 1] << 8) | (u8[o + 2] << 16) | (u8[o + 3] << 24)) >>> 0; }
  function i32le(u8, o) { return u32le(u8, o) | 0; }
  function u16be(u8, o) { return ((u8[o] << 8) | u8[o + 1]) >>> 0; }
  function u32be(u8, o) { return ((u8[o] << 24) | (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3]) >>> 0; }
  function f64le(u8, o) { return new DataView(u8.buffer, u8.byteOffset + o, 8).getFloat64(0, true); }

  function decodeWin1256(bytes) {
    try { return new TextDecoder('windows-1256').decode(bytes); } catch (_) {}
    if (root.MaktabatunaFormats?.decodeTextBytes) {
      // Fallback via existing module decoder
      return new TextDecoder('latin1').decode(bytes);
    }
    return new TextDecoder('latin1').decode(bytes);
  }

  function decodeWin1252(bytes) {
    try { return new TextDecoder('windows-1252').decode(bytes); } catch (_) {
      return new TextDecoder('latin1').decode(bytes);
    }
  }

  function decodeUtf16LE(bytes) {
    return new TextDecoder('utf-16le').decode(bytes).replace(/\0+$/, '');
  }

  function decodeUtf16BE(bytes) {
    try { return new TextDecoder('utf-16be').decode(bytes).replace(/\0+$/, ''); } catch (_) {
      let s = '';
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      }
      return s.replace(/\0+$/, '');
    }
  }

  function baseTitleFromName(name) {
    return String(name || 'مستند').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '') || 'مستند';
  }

  function splitPages(text) {
    if (root.MaktabatunaFormats?.splitLogicalPages) {
      return root.MaktabatunaFormats.splitLogicalPages(text);
    }
    const clean = String(text || '').trim();
    if (!clean) return [];
    const out = [];
    let pos = 0, p = 1;
    while (pos < clean.length) {
      let end = Math.min(clean.length, pos + 2400);
      if (end < clean.length) {
        const br = clean.lastIndexOf('\n', end);
        if (br > pos + 900) end = br;
      }
      const chunk = clean.slice(pos, end).trim();
      if (chunk) out.push({ page: p++, label: String(p - 1), text: chunk });
      pos = end;
    }
    return out;
  }

  /* =====================================================================
     1. OLE2 / CFBF Compound File Binary Format Reader
     ===================================================================== */
  function parseCfbf(input) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (u8.length < 512) throw makeErr('OLE_CORRUPT', 'ملف OLE قصير جداً أو تالف.');
    if (u8[0] !== 0xD0 || u8[1] !== 0xCF || u8[2] !== 0x11 || u8[3] !== 0xE0 ||
        u8[4] !== 0xA1 || u8[5] !== 0xB1 || u8[6] !== 0x1A || u8[7] !== 0xE1) {
      throw makeErr('OLE_CORRUPT', 'توقيع OLE2/CFBF غير صالح.');
    }

    const majorVer = u16le(u8, 26);
    const sectorShift = u16le(u8, 30);
    const sectorSize = 1 << sectorShift;
    if (sectorSize !== 512 && sectorSize !== 4096) {
      throw makeErr('OLE_CORRUPT', `حجم قطاع OLE غير مدعوم: ${sectorSize}`);
    }
    const miniShift = u16le(u8, 32);
    const miniSectorSize = 1 << miniShift;
    const fatCount = u32le(u8, 44);
    const firstDirSec = u32le(u8, 48);
    const miniCutoff = u32le(u8, 56) || 4096;
    const firstMiniFatSec = u32le(u8, 60);
    const miniFatCount = u32le(u8, 64);
    const firstDifatSec = u32le(u8, 68);
    const difatCount = u32le(u8, 72);

    const maxSec = Math.floor((u8.length - 512) / sectorSize);
    function secOffset(sid) {
      return (sid + 1) * sectorSize;
    }

    // Build DIFAT -> list of FAT sector indices
    const fatSectors = [];
    for (let i = 0; i < 109 && fatSectors.length < fatCount; i++) {
      const s = u32le(u8, 76 + i * 4);
      if (s !== FREESECT && s !== ENDOFCHAIN) fatSectors.push(s);
    }
    let difatSec = firstDifatSec;
    const difatVisited = new Set();
    for (let d = 0; d < difatCount && difatSec !== ENDOFCHAIN && difatSec !== FREESECT && fatSectors.length < fatCount; d++) {
      if (difatVisited.has(difatSec) || difatSec >= maxSec) break;
      difatVisited.add(difatSec);
      const off = secOffset(difatSec);
      const perSec = (sectorSize / 4) - 1;
      for (let i = 0; i < perSec && fatSectors.length < fatCount; i++) {
        const s = u32le(u8, off + i * 4);
        if (s !== FREESECT && s !== ENDOFCHAIN) fatSectors.push(s);
      }
      difatSec = u32le(u8, off + perSec * 4);
    }

    // Build FAT table
    const intsPerSec = sectorSize / 4;
    const fat = new Uint32Array(fatSectors.length * intsPerSec);
    for (let i = 0; i < fatSectors.length; i++) {
      const sid = fatSectors[i];
      if (sid >= maxSec) continue;
      const off = secOffset(sid);
      for (let j = 0; j < intsPerSec; j++) {
        fat[i * intsPerSec + j] = u32le(u8, off + j * 4);
      }
    }

    function readChain(startSec, maxLen) {
      const chunks = [];
      const visited = new Set();
      let sid = startSec;
      let total = 0;
      while (sid !== ENDOFCHAIN && sid !== FREESECT && sid < fat.length && sid < maxSec) {
        if (visited.has(sid)) break;
        visited.add(sid);
        const off = secOffset(sid);
        if (off + sectorSize > u8.length) {
          const tail = u8.subarray(off, u8.length);
          if (tail.length) { chunks.push(tail); total += tail.length; }
          break;
        }
        chunks.push(u8.subarray(off, off + sectorSize));
        total += sectorSize;
        if (maxLen !== undefined && total >= maxLen) break;
        sid = fat[sid];
      }
      const targetLen = maxLen !== undefined ? Math.min(total, maxLen) : total;
      const out = new Uint8Array(targetLen);
      let pos = 0;
      for (const c of chunks) {
        const take = Math.min(c.length, targetLen - pos);
        if (take <= 0) break;
        out.set(c.subarray(0, take), pos);
        pos += take;
      }
      return out;
    }

    // Read directory stream
    const dirBytes = readChain(firstDirSec);
    const entries = [];
    const byName = new Map();
    const tdUtf16 = new TextDecoder('utf-16le');
    for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
      const nameLen = u16le(dirBytes, off + 64);
      const objType = dirBytes[off + 66];
      if (objType === 0 || nameLen < 2) continue;
      const name = tdUtf16.decode(dirBytes.subarray(off, off + Math.min(64, nameLen - 2)));
      const startSec = u32le(dirBytes, off + 116);
      const sizeLo = u32le(dirBytes, off + 120);
      const sizeHi = majorVer >= 4 ? u32le(dirBytes, off + 124) : 0;
      const size = sizeHi * 0x100000000 + sizeLo;
      const ent = { name, type: objType, startSec, size };
      entries.push(ent);
      if (objType === 2 && !byName.has(name.toLowerCase())) {
        byName.set(name.toLowerCase(), ent);
      }
    }

    // MiniStream & MiniFAT (for streams smaller than miniCutoff)
    let miniFat = null;
    let miniStream = null;
    function ensureMini() {
      if (miniStream !== null) return;
      const rootEnt = entries.find(e => e.type === 5);
      if (!rootEnt || rootEnt.startSec === ENDOFCHAIN || !rootEnt.size) {
        miniStream = new Uint8Array(0);
        miniFat = new Uint32Array(0);
        return;
      }
      miniStream = readChain(rootEnt.startSec, rootEnt.size);
      if (firstMiniFatSec !== ENDOFCHAIN && miniFatCount > 0) {
        const mfBytes = readChain(firstMiniFatSec, miniFatCount * sectorSize);
        miniFat = new Uint32Array(Math.floor(mfBytes.length / 4));
        for (let i = 0; i < miniFat.length; i++) miniFat[i] = u32le(mfBytes, i * 4);
      } else {
        miniFat = new Uint32Array(0);
      }
    }

    function readStream(name) {
      const ent = byName.get(String(name || '').toLowerCase());
      if (!ent) return null;
      if (ent.size === 0) return new Uint8Array(0);
      if (ent.size < miniCutoff && ent.type === 2) {
        ensureMini();
        const out = new Uint8Array(ent.size);
        let pos = 0;
        let sid = ent.startSec;
        const vis = new Set();
        while (sid !== ENDOFCHAIN && sid !== FREESECT && pos < ent.size && sid < miniFat.length) {
          if (vis.has(sid)) break;
          vis.add(sid);
          const off = sid * miniSectorSize;
          const take = Math.min(miniSectorSize, ent.size - pos, Math.max(0, miniStream.length - off));
          if (take <= 0) break;
          out.set(miniStream.subarray(off, off + take), pos);
          pos += take;
          sid = miniFat[sid];
        }
        return out;
      }
      return readChain(ent.startSec, ent.size);
    }

    function hasStream(name) {
      return byName.has(String(name || '').toLowerCase());
    }

    function detectKind() {
      if (hasStream('WordDocument')) return 'doc';
      if (hasStream('Workbook') || hasStream('Book')) return 'xls';
      if (hasStream('PowerPoint Document')) return 'ppt';
      if (hasStream('EncryptedPackage') || hasStream('EncryptionInfo')) return 'ole_encrypted';
      return 'ole_unknown';
    }

    return { entries, byName, readStream, hasStream, detectKind };
  }

  function parseSummaryInfo(cfbf) {
    const out = { title: '', author: '', subject: '', keywords: '' };
    const buf = cfbf.readStream('\x05SummaryInformation');
    if (!buf || buf.length < 48) return out;
    try {
      const secCount = u32le(buf, 24);
      if (!secCount) return out;
      const secOff = u32le(buf, 44);
      if (secOff + 8 > buf.length) return out;
      const propCount = u32le(buf, secOff + 4);
      let codepage = 1256;
      const props = [];
      for (let i = 0; i < propCount && secOff + 8 + (i + 1) * 8 <= buf.length; i++) {
        const pid = u32le(buf, secOff + 8 + i * 8);
        const poff = secOff + u32le(buf, secOff + 12 + i * 8);
        props.push({ pid, poff });
      }
      // First find codepage (pid 1)
      for (const p of props) {
        if (p.pid === 1 && p.poff + 6 <= buf.length && u32le(buf, p.poff) === 2) {
          codepage = i16le(buf, p.poff + 4);
          if (codepage < 0) codepage += 65536;
        }
      }
      for (const p of props) {
        if (p.poff + 8 > buf.length) continue;
        const vt = u32le(buf, p.poff);
        let val = '';
        if (vt === 30) { // VT_LPSTR
          const len = u32le(buf, p.poff + 4);
          if (p.poff + 8 + len > buf.length) continue;
          const slice = buf.subarray(p.poff + 8, p.poff + 8 + len).filter(b => b !== 0);
          val = codepage === 65001 ? new TextDecoder('utf-8', { fatal: false }).decode(slice)
            : codepage === 1256 ? decodeWin1256(slice)
            : decodeWin1252(slice);
        } else if (vt === 31) { // VT_LPWSTR
          const chars = u32le(buf, p.poff + 4);
          const blen = chars * 2;
          if (p.poff + 8 + blen > buf.length) continue;
          val = decodeUtf16LE(buf.subarray(p.poff + 8, p.poff + 8 + blen));
        }
        val = val.trim();
        if (!val) continue;
        if (p.pid === 2) out.title = val;
        else if (p.pid === 3) out.subject = val;
        else if (p.pid === 4) out.author = val;
        else if (p.pid === 5) out.keywords = val;
      }
    } catch (_) {}
    return out;
  }

  /* =====================================================================
     2. MS-DOC Binary Parser (OLE2 WordDocument + Clx/Pcd Piece Table)
     ===================================================================== */
  function cleanDocText(raw) {
    // Strip Word field codes (\x13 field ... \x14 result ... \x15) keeping display result
    let s = '';
    let inFieldCode = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw.charCodeAt(i);
      if (ch === 0x13) { inFieldCode = true; continue; }
      if (ch === 0x14) { inFieldCode = false; continue; }
      if (ch === 0x15) { inFieldCode = false; continue; }
      if (inFieldCode) continue;
      if (ch === 0x01 || ch === 0x08 || ch === 0x12) continue; // embedded object / footnote placeholder
      s += raw[i];
    }
    return s;
  }

  function formatDocTablesAndParagraphs(text) {
    const clean = cleanDocText(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\f/g, '\n\n').replace(/\x0B/g, '\n');
    const lines = [];
    const tables = [];
    let currentRows = [];
    let currentCells = [];

    function flushTable() {
      if (currentCells.length) { currentRows.push(currentCells); currentCells = []; }
      if (currentRows.length) {
        const cleanRows = currentRows.filter(r => r.some(c => c.trim()));
        if (cleanRows.length) {
          const maxCols = Math.max(...cleanRows.map(r => r.length));
          const normalized = cleanRows.map(r => {
            const arr = r.slice();
            while (arr.length < maxCols) arr.push('');
            return arr;
          });
          tables.push({ title: '', headers: normalized[0], rows: normalized.slice(1) });
          for (const r of normalized) lines.push(r.join(' | '));
        }
        currentRows = [];
      }
    }

    let cellBuf = '';
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (ch === '\x07') {
        const next = clean[i + 1];
        if (cellBuf === '' && currentCells.length && (next === '\x07' || next === '\n' || next === undefined)) {
          currentRows.push(currentCells);
          currentCells = [];
          if (next === '\n') i++;
        } else {
          currentCells.push(cellBuf.replace(/[\x00-\x08\x0E-\x1F]/g, ' ').trim());
          cellBuf = '';
          if (next === '\x07') {
            currentRows.push(currentCells);
            currentCells = [];
            i++;
          }
        }
      } else if (ch === '\n') {
        if (currentCells.length) {
          if (cellBuf.trim()) {
            currentCells.push(cellBuf.replace(/[\x00-\x08\x0E-\x1F]/g, ' ').trim());
            cellBuf = '';
          }
          currentRows.push(currentCells);
          currentCells = [];
          flushTable();
        } else {
          const line = cellBuf.replace(/[\x00-\x08\x0E-\x1F]/g, ' ').trim();
          if (line) lines.push(line);
          cellBuf = '';
        }
      } else {
        cellBuf += ch;
      }
    }
    if (cellBuf.trim()) {
      if (currentCells.length) {
        currentCells.push(cellBuf.replace(/[\x00-\x08\x0E-\x1F]/g, ' ').trim());
        currentRows.push(currentCells);
        currentCells = [];
      } else {
        lines.push(cellBuf.replace(/[\x00-\x08\x0E-\x1F]/g, ' ').trim());
      }
    }
    flushTable();
    return { text: lines.join('\n'), lines, tables };
  }

  function parseDoc(input, name, opts) {
    const cfbf = parseCfbf(input);
    const kind = cfbf.detectKind();
    if (kind === 'ole_encrypted') {
      throw makeErr('FILE_ENCRYPTED', 'مستند Word محمي بكلمة مرور ولا يمكن قراءته محلياً.');
    }
    const wd = cfbf.readStream('WordDocument');
    if (!wd || wd.length < 192) {
      throw makeErr('DOC_CORRUPT', 'ملف DOC لا يحتوي على دفق WordDocument صالح.');
    }
    const wIdent = u16le(wd, 0);
    if (wIdent !== 0xA5EC && wIdent !== 0xA5DC && wIdent !== 0xA5DB) {
      throw makeErr('DOC_CORRUPT', 'ترويسة FIB في ملف DOC غير صالحة.');
    }
    const flags = u16le(wd, 0x0A);
    const isEncrypted = (flags & 0x0100) !== 0;
    const isWhichTable1 = (flags & 0x0200) !== 0;
    if (isEncrypted) {
      throw makeErr('FILE_ENCRYPTED', 'مستند DOC محمي بكلمة مرور (fEncrypted).');
    }

    const summary = parseSummaryInfo(cfbf);
    const tableStream = cfbf.readStream(isWhichTable1 ? '1Table' : '0Table') ||
                        cfbf.readStream(isWhichTable1 ? '0Table' : '1Table');

    let extracted = '';
    let method = 'piece_table';

    // Word 97-2003 FIBRgFcLcb97: fcClx at offset 0x01A2, lcbClx at 0x01A6
    if (tableStream && wd.length >= 0x01AA) {
      const fcClx = u32le(wd, 0x01A2);
      const lcbClx = u32le(wd, 0x01A6);
      if (lcbClx > 0 && fcClx + lcbClx <= tableStream.length) {
        let p = fcClx;
        const end = fcClx + lcbClx;
        // Skip optional Prc records (clxt == 0x01)
        while (p < end && tableStream[p] === 0x01) {
          if (p + 3 > end) break;
          const cbGrpprl = u16le(tableStream, p + 1);
          p += 3 + cbGrpprl;
        }
        if (p < end && tableStream[p] === 0x02) {
          const lcb = u32le(tableStream, p + 1);
          p += 5;
          if (p + lcb <= end && lcb >= 12) {
            // PlcPcd: (n+1) uint32 CPs followed by n 8-byte PCDs
            const n = Math.floor((lcb - 4) / 12);
            const cps = [];
            for (let i = 0; i <= n; i++) cps.push(u32le(tableStream, p + i * 4));
            const pcdBase = p + (n + 1) * 4;
            const ccpText = wd.length >= 0x50 ? u32le(wd, 0x4C) : 0;
            const parts = [];
            let charTotal = 0;
            for (let i = 0; i < n; i++) {
              const cpLen = cps[i + 1] - cps[i];
              if (cpLen <= 0) continue;
              const fcRaw = u32le(tableStream, pcdBase + i * 8 + 2);
              const isCompressed = (fcRaw & 0x40000000) !== 0;
              const fc = fcRaw & 0x3FFFFFFF;
              let piece = '';
              if (isCompressed) {
                const start = Math.floor(fc / 2);
                const slice = wd.subarray(start, Math.min(wd.length, start + cpLen));
                piece = decodeWin1256(slice);
              } else {
                const slice = wd.subarray(fc, Math.min(wd.length, fc + cpLen * 2));
                piece = decodeUtf16LE(slice);
              }
              parts.push(piece);
              charTotal += cpLen;
              if (ccpText > 0 && charTotal >= ccpText) break;
            }
            extracted = parts.join('');
            if (ccpText > 0 && extracted.length > ccpText) {
              extracted = extracted.slice(0, ccpText);
            }
          }
        }
      }
    }

    // Fallback for Word 6/95 or malformed piece table (fcMin..fcMac)
    if (!extracted.trim() && wd.length >= 0x20) {
      method = 'fc_range_fallback';
      const fcMin = u32le(wd, 0x18);
      const fcMac = u32le(wd, 0x1C);
      if (fcMac > fcMin && fcMac <= wd.length) {
        extracted = decodeWin1256(wd.subarray(fcMin, fcMac));
      }
    }

    const structured = formatDocTablesAndParagraphs(extracted);
    if (!structured.text.trim()) {
      return { ok: false, code: 'DOC_EMPTY', ext: 'doc', message: 'لم يُستخرج نص قابل للقراءة من ملف DOC.' };
    }

    const pages = splitPages(structured.text);
    // Attach extracted tables to the first page (or dedicated view) so reader renders clean HTML <table>
    if (pages.length && structured.tables.length) {
      pages[0].tables = structured.tables;
    }

    const toc = [];
    for (let i = 0; i < pages.length; i++) {
      const pLines = pages[i].text.split('\n');
      for (const ln of pLines) {
        if (/^(?:الفصل|الباب|المبحث|المطلب|المقدمة|الخاتمة|تمهيد)\b/.test(ln.trim()) && ln.length <= 120) {
          toc.push([1, ln.trim(), pages[i].page, ln.trim(), '']);
        }
      }
    }

    const title = summary.title || baseTitleFromName(name);
    const authors = summary.author ? [{ name: summary.author, role_slug: 'author' }] : [];
    return {
      ok: true,
      format: 'doc',
      title,
      authors,
      publisher: '',
      year: '',
      language: /[\u0600-\u06FF]/.test(structured.text) ? 'ar' : '',
      pages,
      toc,
      meta: { method, tableCount: structured.tables.length, summary }
    };
  }

  /* =====================================================================
     3. BIFF8 XLS Parser (OLE2 Workbook/Book: Sheets, SST, Numbers, RK, Dates, Formulas)
     ===================================================================== */
  function excelSerialToIsoDate(serial, is1904) {
    if (!Number.isFinite(serial) || serial < 0 || serial > 2958465) return String(serial);
    const epoch = is1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    const adj = (!is1904 && serial < 60) ? serial + 1 : serial;
    const d = new Date(epoch + Math.round(adj * 86400000));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function decodeRk(rk) {
    const isDiv100 = (rk & 1) !== 0;
    const isInt = (rk & 2) !== 0;
    let val;
    if (isInt) {
      val = (rk >> 2);
    } else {
      const buf = new ArrayBuffer(8);
      const dv = new DataView(buf);
      dv.setUint32(4, rk & 0xFFFFFFFC, true);
      dv.setUint32(0, 0, true);
      val = dv.getFloat64(0, true);
    }
    return isDiv100 ? val / 100 : val;
  }

  function isExcelDateFmtStr(fmtStr) {
    const s = String(fmtStr || '').replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, '').replace(/\\./g, '').toLowerCase();
    return /[ymdhs]/.test(s) && !/^[0#.,e%+-]+$/.test(s);
  }

  const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

  function parseXls(input, name, opts) {
    const cfbf = parseCfbf(input);
    const wb = cfbf.readStream('Workbook') || cfbf.readStream('Book');
    if (!wb || wb.length < 16) {
      throw makeErr('XLS_CORRUPT', 'ملف XLS لا يحتوي على دفق Workbook/Book صالح.');
    }
    const summary = parseSummaryInfo(cfbf);

    // First pass: parse record list (type, offset, len)
    const recs = [];
    let pos = 0;
    while (pos + 4 <= wb.length) {
      const type = u16le(wb, pos);
      const len = u16le(wb, pos + 2);
      if (pos + 4 + len > wb.length) break;
      recs.push({ type, off: pos + 4, len });
      pos += 4 + len;
    }

    const sheets = [];
    const formats = new Map();
    const xfs = [];
    const sst = [];
    let is1904 = false;

    // Decode workbook globals
    for (let ri = 0; ri < recs.length; ri++) {
      const r = recs[ri];
      if (r.type === 0x002F) { // FILEPASS
        throw makeErr('FILE_ENCRYPTED', 'ملف XLS محمي بكلمة مرور (FILEPASS).');
      } else if (r.type === 0x0022 && r.len >= 2) { // DATEMODE
        is1904 = u16le(wb, r.off) === 1;
      } else if (r.type === 0x041E && r.len >= 5) { // FORMAT
        const fid = u16le(wb, r.off);
        const cch = u16le(wb, r.off + 2);
        const flags = wb[r.off + 4];
        const is16 = (flags & 1) !== 0;
        const fStr = is16
          ? decodeUtf16LE(wb.subarray(r.off + 5, r.off + 5 + cch * 2))
          : decodeWin1256(wb.subarray(r.off + 5, r.off + 5 + cch));
        formats.set(fid, fStr);
      } else if (r.type === 0x00E0 && r.len >= 4) { // XF
        xfs.push(u16le(wb, r.off + 2));
      } else if (r.type === 0x0085 && r.len >= 8) { // BOUNDSHEET
        const bofPos = u32le(wb, r.off);
        const sheetType = wb[r.off + 5]; // 0=worksheet
        const cch = wb[r.off + 6];
        const flags = wb[r.off + 7];
        const is16 = (flags & 1) !== 0;
        const sName = is16
          ? decodeUtf16LE(wb.subarray(r.off + 8, r.off + 8 + cch * 2))
          : decodeWin1256(wb.subarray(r.off + 8, r.off + 8 + cch));
        if (sheetType === 0) {
          sheets.push({ name: sName || `ورقة ${sheets.length + 1}`, bofPos, cells: new Map(), maxRow: 0, maxCol: 0 });
        }
      } else if (r.type === 0x00FC && r.len >= 8) { // SST (+ CONTINUE 0x003C)
        const chunks = [wb.subarray(r.off, r.off + r.len)];
        let j = ri + 1;
        while (j < recs.length && recs[j].type === 0x003C) {
          chunks.push(wb.subarray(recs[j].off, recs[j].off + recs[j].len));
          j++;
        }
        ri = j - 1;
        const uniqueCount = u32le(chunks[0], 4);
        let ci = 0, cp = 8;
        function readBytes(n) {
          const out = new Uint8Array(n);
          let got = 0;
          while (got < n && ci < chunks.length) {
            const avail = chunks[ci].length - cp;
            if (avail <= 0) { ci++; cp = 0; continue; }
            const take = Math.min(n - got, avail);
            out.set(chunks[ci].subarray(cp, cp + take), got);
            cp += take;
            got += take;
          }
          return out;
        }
        function readU8() {
          while (ci < chunks.length && cp >= chunks[ci].length) { ci++; cp = 0; }
          if (ci >= chunks.length) return 0;
          return chunks[ci][cp++];
        }
        function readU16() { const lo = readU8(); const hi = readU8(); return lo | (hi << 8); }
        function readU32() { const b = readBytes(4); return u32le(b, 0); }

        for (let si = 0; si < uniqueCount && ci < chunks.length; si++) {
          let cch = readU16();
          let grbit = readU8();
          let is16 = (grbit & 0x01) !== 0;
          const hasExt = (grbit & 0x04) !== 0;
          const hasRich = (grbit & 0x08) !== 0;
          const rtCount = hasRich ? readU16() : 0;
          const extSize = hasExt ? readU32() : 0;
          let str = '';
          while (cch > 0 && ci < chunks.length) {
            if (cp >= chunks[ci].length) {
              ci++; cp = 0;
              if (ci >= chunks.length) break;
              // At CONTINUE boundary, first byte is compression option flag
              const contFlag = readU8();
              is16 = (contFlag & 0x01) !== 0;
            }
            const availBytes = chunks[ci].length - cp;
            const availChars = is16 ? Math.floor(availBytes / 2) : availBytes;
            const takeChars = Math.min(cch, Math.max(0, availChars));
            if (takeChars <= 0) break;
            const blen = is16 ? takeChars * 2 : takeChars;
            const slice = chunks[ci].subarray(cp, cp + blen);
            cp += blen;
            str += is16 ? decodeUtf16LE(slice) : decodeWin1256(slice);
            cch -= takeChars;
          }
          if (rtCount > 0) readBytes(rtCount * 4);
          if (extSize > 0) readBytes(extSize);
          sst.push(str);
        }
      }
    }

    function formatNumeric(val, xfIdx) {
      const fmtId = xfs[xfIdx] !== undefined ? xfs[xfIdx] : 0;
      const custom = formats.get(fmtId);
      const isDate = BUILTIN_DATE_FMTS.has(fmtId) || (custom && isExcelDateFmtStr(custom));
      if (isDate) return excelSerialToIsoDate(val, is1904);
      if (Number.isInteger(val)) return String(val);
      return String(Math.round(val * 1e6) / 1e6);
    }

    // Parse each worksheet's records
    const bofMap = new Map();
    for (const s of sheets) bofMap.set(s.bofPos, s);
    let activeSheet = null;
    let lastFormulaPos = null;

    for (const r of recs) {
      const recStart = r.off - 4;
      if (bofMap.has(recStart)) {
        activeSheet = bofMap.get(recStart);
        continue;
      }
      if (!activeSheet) continue;
      if (r.type === 0x000A) { // EOF
        activeSheet = null;
        continue;
      }
      const setCell = (row, col, val) => {
        const sVal = String(val ?? '').trim();
        if (!sVal) return;
        activeSheet.cells.set(row + ',' + col, sVal);
        if (row > activeSheet.maxRow) activeSheet.maxRow = row;
        if (col > activeSheet.maxCol) activeSheet.maxCol = col;
      };

      if (r.type === 0x00FD && r.len >= 10) { // LABELSST
        const row = u16le(wb, r.off);
        const col = u16le(wb, r.off + 2);
        const idx = u32le(wb, r.off + 6);
        setCell(row, col, sst[idx] || '');
      } else if (r.type === 0x0204 && r.len >= 9) { // LABEL
        const row = u16le(wb, r.off);
        const col = u16le(wb, r.off + 2);
        const cch = u16le(wb, r.off + 6);
        const is16 = (wb[r.off + 8] & 1) !== 0;
        const val = is16
          ? decodeUtf16LE(wb.subarray(r.off + 9, r.off + 9 + cch * 2))
          : decodeWin1256(wb.subarray(r.off + 9, r.off + 9 + cch));
        setCell(row, col, val);
      } else if (r.type === 0x0203 && r.len >= 14) { // NUMBER
        const row = u16le(wb, r.off);
        const col = u16le(wb, r.off + 2);
        const xf = u16le(wb, r.off + 4);
        const num = f64le(wb, r.off + 6);
        setCell(row, col, formatNumeric(num, xf));
      } else if (r.type === 0x027E && r.len >= 10) { // RK
        const row = u16le(wb, r.off);
        const col = u16le(wb, r.off + 2);
        const xf = u16le(wb, r.off + 4);
        const num = decodeRk(i32le(wb, r.off + 6));
        setCell(row, col, formatNumeric(num, xf));
      } else if (r.type === 0x00BD && r.len >= 12) { // MULRK
        const row = u16le(wb, r.off);
        const firstCol = u16le(wb, r.off + 2);
        const lastCol = u16le(wb, r.off + r.len - 2);
        const cnt = lastCol - firstCol + 1;
        for (let i = 0; i < cnt && r.off + 4 + i * 6 + 6 <= r.off + r.len - 2; i++) {
          const xf = u16le(wb, r.off + 4 + i * 6);
          const num = decodeRk(i32le(wb, r.off + 6 + i * 6));
          setCell(row, firstCol + i, formatNumeric(num, xf));
        }
      } else if (r.type === 0x0006 && r.len >= 14) { // FORMULA (cached result)
        const row = u16le(wb, r.off);
        const col = u16le(wb, r.off + 2);
        const xf = u16le(wb, r.off + 4);
        lastFormulaPos = { row, col };
        if (wb[r.off + 12] === 0xFF && wb[r.off + 13] === 0xFF) {
          const resType = wb[r.off + 6];
          if (resType === 1) setCell(row, col, wb[r.off + 8] ? 'صحيح' : 'خطأ');
          else if (resType === 2) setCell(row, col, '#ERR');
        } else {
          const num = f64le(wb, r.off + 6);
          setCell(row, col, formatNumeric(num, xf));
        }
      } else if (r.type === 0x0207 && lastFormulaPos && r.len >= 3) { // STRING (formula cached string)
        const cch = u16le(wb, r.off);
        const is16 = (wb[r.off + 2] & 1) !== 0;
        const val = is16
          ? decodeUtf16LE(wb.subarray(r.off + 3, r.off + 3 + cch * 2))
          : decodeWin1256(wb.subarray(r.off + 3, r.off + 3 + cch));
        setCell(lastFormulaPos.row, lastFormulaPos.col, val);
      } else if (r.type === 0x0205 && r.len >= 8) { // BOOLERR
        const row = u16le(wb, r.off);
        const col = u16le(wb, r.off + 2);
        const isErr = wb[r.off + 7] === 1;
        setCell(row, col, isErr ? '#ERR' : (wb[r.off + 6] ? 'صحيح' : 'خطأ'));
      }
    }

    const pages = [], toc = [];
    for (const s of sheets) {
      if (!s.cells.size) continue;
      const rows = [];
      for (let r = 0; r <= Math.min(s.maxRow, 5000); r++) {
        const vals = [];
        let hasAny = false;
        for (let c = 0; c <= Math.min(s.maxCol, 128); c++) {
          const v = s.cells.get(r + ',' + c) || '';
          if (v) hasAny = true;
          vals.push(v);
        }
        if (hasAny) rows.push(vals);
      }
      if (!rows.length) continue;
      const pn = pages.length + 1;
      const text = rows.map(r => r.join(' | ')).join('\n');
      pages.push({
        page: pn,
        label: s.name,
        text,
        tables: [{ title: s.name, headers: rows[0], rows: rows.slice(1) }]
      });
      toc.push([1, s.name, pn, s.name, '']);
    }

    if (!pages.length) {
      return { ok: false, code: 'XLS_EMPTY', ext: 'xls', message: 'لم تُستخرج أوراق بيانات من ملف XLS.' };
    }
    const title = summary.title || baseTitleFromName(name);
    const authors = summary.author ? [{ name: summary.author, role_slug: 'author' }] : [];
    return {
      ok: true,
      format: 'xls',
      title,
      authors,
      publisher: '',
      year: '',
      language: pages.some(p => /[\u0600-\u06FF]/.test(p.text)) ? 'ar' : '',
      pages,
      toc,
      meta: { sheets: pages.length, summary }
    };
  }

  /* =====================================================================
     4. MS-PPT Binary Parser (OLE2 PowerPoint Document Record Tree)
     ===================================================================== */
  function parsePpt(input, name, opts) {
    const cfbf = parseCfbf(input);
    if (cfbf.hasStream('EncryptedPackage') || cfbf.hasStream('EncryptionInfo')) {
      throw makeErr('FILE_ENCRYPTED', 'عرض PowerPoint محمي بكلمة مرور.');
    }
    const ppt = cfbf.readStream('PowerPoint Document');
    if (!ppt || ppt.length < 16) {
      throw makeErr('PPT_CORRUPT', 'ملف PPT لا يحتوي على دفق PowerPoint Document صالح.');
    }
    const summary = parseSummaryInfo(cfbf);

    const slides = [];
    let currentSlide = null;
    let lastTextType = -1; // 0=title, 1=body, 2=notes, 5=centerBody, 6=centerTitle

    function pushSlideIfNeeded(forceNew) {
      if (forceNew || !currentSlide) {
        currentSlide = { title: '', items: [] };
        slides.push(currentSlide);
      }
    }

    function walkRecords(start, end, depth) {
      if (depth > 16) return;
      let pos = start;
      while (pos + 8 <= end) {
        const verInst = u16le(ppt, pos);
        const recVer = verInst & 0x0F;
        const recInst = (verInst >>> 4) & 0x0FFF;
        const recType = u16le(ppt, pos + 2);
        const recLen = u32le(ppt, pos + 4);
        const bodyStart = pos + 8;
        const bodyEnd = bodyStart + recLen;
        if (bodyEnd > end) break;

        if (recType === 0x03F3) { // SlidePersistAtom -> new slide boundary in SlideListWithText
          pushSlideIfNeeded(true);
        } else if (recType === 0x0F9F && recLen >= 4) { // TextHeaderAtom
          lastTextType = u32le(ppt, bodyStart);
        } else if (recType === 0x0FA0) { // TextCharsAtom (UTF-16LE)
          const txt = decodeUtf16LE(ppt.subarray(bodyStart, bodyEnd)).replace(/\r/g, '\n').trim();
          if (txt && !/^Click to edit/i.test(txt)) {
            pushSlideIfNeeded(false);
            if ((lastTextType === 0 || lastTextType === 6) && !currentSlide.title) {
              currentSlide.title = txt.split('\n')[0].trim();
              const rest = txt.split('\n').slice(1).join('\n').trim();
              if (rest) currentSlide.items.push(rest);
            } else {
              currentSlide.items.push(txt);
            }
          }
          lastTextType = -1;
        } else if (recType === 0x0FA8) { // TextBytesAtom (single-byte: Windows-1256 if high bytes present or ANSI)
          const slice = ppt.subarray(bodyStart, bodyEnd);
          const txt = decodeWin1256(slice).replace(/\r/g, '\n').trim();
          if (txt && !/^Click to edit/i.test(txt)) {
            pushSlideIfNeeded(false);
            if ((lastTextType === 0 || lastTextType === 6) && !currentSlide.title) {
              currentSlide.title = txt.split('\n')[0].trim();
              const rest = txt.split('\n').slice(1).join('\n').trim();
              if (rest) currentSlide.items.push(rest);
            } else {
              currentSlide.items.push(txt);
            }
          }
          lastTextType = -1;
        } else if (recType === 0x0FBA) { // CString (UTF-16LE) — sometimes slide title/meta
          // Skip font/meta CStrings outside slide containers
        } else if (recType === 0x03EE) { // Slide container (fallback if no SlideListWithText)
          if (!slides.length || slides.some(s => s.title || s.items.length)) {
            pushSlideIfNeeded(true);
          }
          walkRecords(bodyStart, bodyEnd, depth + 1);
        } else if (recVer === 0x0F && recType === 0x0FF0 && recInst === 0) {
          // SlideListWithText (slides only, not notes/masters)
          walkRecords(bodyStart, bodyEnd, depth + 1);
        } else if (recVer === 0x0F && recType === 0x03E8) {
          // Document container
          walkRecords(bodyStart, bodyEnd, depth + 1);
        } else if (recVer === 0x0F && (recType === 0x040C || recType === 0xF002 || recType === 0xF003 || recType === 0xF004 || recType === 0xF00D)) {
          walkRecords(bodyStart, bodyEnd, depth + 1);
        }
        pos = bodyEnd;
      }
    }

    walkRecords(0, ppt.length, 0);

    const nonEmpty = slides.filter(s => s.title || s.items.length);
    if (!nonEmpty.length) {
      return { ok: false, code: 'PPT_EMPTY', ext: 'ppt', message: 'لم يُستخرج نص قابل للقراءة من شرائح ملف PPT.' };
    }

    const pages = [], toc = [];
    for (let i = 0; i < nonEmpty.length; i++) {
      const s = nonEmpty[i];
      const pn = i + 1;
      const slideTitle = s.title || `شريحة ${pn}`;
      const lines = [slideTitle, ...s.items];
      pages.push({
        page: pn,
        label: `شريحة ${pn}`,
        text: lines.join('\n\n'),
        slides: [{ index: pn, title: slideTitle, items: s.items }]
      });
      toc.push([1, slideTitle, pn, slideTitle, '']);
    }

    const title = summary.title || baseTitleFromName(name);
    const authors = summary.author ? [{ name: summary.author, role_slug: 'author' }] : [];
    return {
      ok: true,
      format: 'ppt',
      title,
      authors,
      publisher: '',
      year: '',
      language: pages.some(p => /[\u0600-\u06FF]/.test(p.text)) ? 'ar' : '',
      pages,
      toc,
      meta: { slides: nonEmpty.length, summary }
    };
  }

  /* =====================================================================
     5. PalmDB / PalmDOC / MOBI / EXTH / KF8 (AZW / AZW3) Parser
     ===================================================================== */
  function decompressPalmDoc(recBytes) {
    const out = [];
    let i = 0;
    while (i < recBytes.length) {
      const b = recBytes[i++];
      if (b === 0x00 || (b >= 0x09 && b <= 0x7F)) {
        out.push(b);
      } else if (b >= 0x01 && b <= 0x08) {
        const cnt = b;
        for (let k = 0; k < cnt && i < recBytes.length; k++) out.push(recBytes[i++]);
      } else if (b >= 0x80 && b <= 0xBF) {
        if (i >= recBytes.length) break;
        const b2 = recBytes[i++];
        const pair = (b << 8) | b2;
        const dist = (pair >>> 3) & 0x07FF;
        const len = (pair & 0x07) + 3;
        if (dist > 0 && dist <= out.length) {
          for (let k = 0; k < len; k++) out.push(out[out.length - dist]);
        }
      } else {
        // 0xC0..0xFF: space + (byte ^ 0x80)
        out.push(0x20);
        out.push(b ^ 0x80);
      }
    }
    return new Uint8Array(out);
  }

  function trimPalmDocExtraBytes(rec, extraFlags) {
    if (!extraFlags) return rec;
    let end = rec.length;
    // Bitwise trailing flags (bits 1..15)
    for (let bit = 1; bit <= 15; bit++) {
      if ((extraFlags & (1 << bit)) === 0) continue;
      let size = 0;
      let shift = 0;
      for (let k = 0; k < 4 && end > 0; k++) {
        const byte = rec[--end];
        size |= (byte & 0x7F) << shift;
        shift += 7;
        if (byte & 0x80) break;
      }
      end = Math.max(0, end + 1 - size);
    }
    // Bit 0: multibyte char overlap count
    if ((extraFlags & 1) !== 0 && end > 0) {
      const ov = (rec[end - 1] & 0x03) + 1;
      end = Math.max(0, end - ov);
    }
    return rec.subarray(0, end);
  }

  function parseMobi(input, name, opts) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const ext = String(name || '').toLowerCase().split('.').pop() || 'mobi';
    const outFmt = (ext === 'azw' || ext === 'azw3') ? ext : 'mobi';
    if (u8.length < 86) throw makeErr('MOBI_CORRUPT', 'ملف الكتاب الإلكتروني قصير جداً أو تالف.');

    const pdbName = decodeWin1252(u8.subarray(0, 32)).replace(/\0+$/, '').trim();
    const pdbType = String.fromCharCode(u8[60], u8[61], u8[62], u8[63]);
    const pdbCreator = String.fromCharCode(u8[64], u8[65], u8[66], u8[67]);
    if (!((pdbType === 'BOOK' && pdbCreator === 'MOBI') || (pdbType === 'TEXt' && pdbCreator === 'REAd'))) {
      throw makeErr('MOBI_CORRUPT', 'توقيع PalmDB/MOBI غير صالح.');
    }
    const numRecs = u16be(u8, 76);
    if (numRecs < 2 || 78 + numRecs * 8 > u8.length) {
      throw makeErr('MOBI_CORRUPT', 'جدول سجلات PalmDB غير صالح.');
    }
    const recOffsets = [];
    for (let i = 0; i < numRecs; i++) {
      recOffsets.push(u32be(u8, 78 + i * 8));
    }
    function getRecord(idx) {
      const start = recOffsets[idx];
      const end = idx + 1 < recOffsets.length ? recOffsets[idx + 1] : u8.length;
      if (start >= u8.length || end < start) return new Uint8Array(0);
      return u8.subarray(start, Math.min(u8.length, end));
    }

    const r0 = getRecord(0);
    if (r0.length < 16) throw makeErr('MOBI_CORRUPT', 'ترويسة PalmDOC غير صالحة.');
    const compression = u16be(r0, 0); // 1=none, 2=PalmDOC LZ77, 17480=HUFF/CDIC
    const textRecordCount = u16be(r0, 8);
    const encryption = u16be(r0, 12); // 0=none, 1=Old Mobipocket, 2=DRM

    if (encryption !== 0) {
      throw makeErr('DRM_PROTECTED', 'هذا الكتاب محمي بـ DRM أو التشفير. لا يتجاوز التطبيق حماية الحقوق الرقمية.');
    }
    if (compression === 17480) {
      throw makeErr('MOBI_HUFF_UNSUPPORTED', 'الكتاب مضغوط بخوارزمية HUFF/CDIC غير المدعومة محلياً بعد؛ يُرجى تحويله إلى EPUB.');
    }
    if (compression !== 1 && compression !== 2) {
      throw makeErr('MOBI_CORRUPT', `طريقة ضغط PalmDOC غير معروفة: ${compression}`);
    }

    let encoding = 65001; // Default UTF-8
    let fullName = pdbName;
    let authorList = [];
    let publisher = '';
    let language = '';
    let extraFlags = 0;
    let mobiVersion = 0;

    // Check MOBI header
    if (r0.length >= 24 && String.fromCharCode(r0[16], r0[17], r0[18], r0[19]) === 'MOBI') {
      const mobiHdrLen = u32be(r0, 20);
      encoding = u32be(r0, 28) || 65001;
      mobiVersion = r0.length >= 40 ? u32be(r0, 36) : 0;
      const fnOff = r0.length >= 92 ? u32be(r0, 84) : 0;
      const fnLen = r0.length >= 92 ? u32be(r0, 88) : 0;
      if (fnOff > 0 && fnLen > 0 && fnOff + fnLen <= r0.length) {
        const fnBytes = r0.subarray(fnOff, fnOff + fnLen);
        fullName = encoding === 65001 ? new TextDecoder('utf-8', { fatal: false }).decode(fnBytes)
          : encoding === 1256 ? decodeWin1256(fnBytes) : decodeWin1252(fnBytes);
      }
      if (mobiHdrLen >= 228 && r0.length >= 244) {
        extraFlags = u16be(r0, 242);
      }
      // EXTH header
      const exthFlag = r0.length >= 132 ? u32be(r0, 128) : 0;
      const exthOff = 16 + mobiHdrLen;
      if ((exthFlag & 0x40) !== 0 && exthOff + 12 <= r0.length &&
          String.fromCharCode(r0[exthOff], r0[exthOff + 1], r0[exthOff + 2], r0[exthOff + 3]) === 'EXTH') {
        const exthCnt = u32be(r0, exthOff + 8);
        let ep = exthOff + 12;
        for (let i = 0; i < exthCnt && ep + 8 <= r0.length; i++) {
          const recType = u32be(r0, ep);
          const recLen = u32be(r0, ep + 4);
          if (recLen < 8 || ep + recLen > r0.length) break;
          const valBytes = r0.subarray(ep + 8, ep + recLen);
          const val = encoding === 65001 ? new TextDecoder('utf-8', { fatal: false }).decode(valBytes).trim()
            : encoding === 1256 ? decodeWin1256(valBytes).trim() : decodeWin1252(valBytes).trim();
          if (recType === 100 && val) authorList.push({ name: val, role_slug: 'author' });
          else if (recType === 101 && val) publisher = val;
          else if (recType === 503 && val) fullName = val;
          else if (recType === 524 && val) language = val;
          ep += recLen;
        }
      }
    }

    // Extract text records (capped safely to prevent zip-bomb expansion)
    const maxBytes = (opts && opts.maxBytes) || 60 * 1024 * 1024;
    const chunks = [];
    let totalBytes = 0;
    const count = Math.min(textRecordCount, numRecs - 1);
    for (let i = 1; i <= count; i++) {
      const rawRec = trimPalmDocExtraBytes(getRecord(i), extraFlags);
      const dec = compression === 2 ? decompressPalmDoc(rawRec) : rawRec;
      totalBytes += dec.length;
      if (totalBytes > maxBytes) throw makeErr('ZIP_BOMB_SIZE', 'تجاوز محتوى الكتاب الإلكتروني الحد الأقصى للذاكرة.');
      chunks.push(dec);
    }

    const joined = new Uint8Array(totalBytes);
    let pos = 0;
    for (const c of chunks) { joined.set(c, pos); pos += c.length; }

    let rawText = encoding === 65001 ? new TextDecoder('utf-8', { fatal: false }).decode(joined)
      : encoding === 1256 ? decodeWin1256(joined) : decodeWin1252(joined);

    const isHtml = /<(?:html|body|p|div|h[1-6]|mbp:pagebreak|br)\b/i.test(rawText.slice(0, 4096));
    let pages = [], toc = [];
    if (isHtml && root.MaktabatunaFormats?.stripMarkupSafe) {
      // Split by <mbp:pagebreak/> when present to preserve chapter reading order
      const sections = rawText.split(/<mbp:pagebreak\s*\/?>/i);
      for (const sec of sections) {
        const headingM = sec.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
        const hTitle = headingM ? root.MaktabatunaFormats.stripMarkupSafe(headingM[1], { isHtml: true }).trim() : '';
        const cleanSec = root.MaktabatunaFormats.stripMarkupSafe(sec, { isHtml: true }).trim();
        if (!cleanSec) continue;
        const secPages = splitPages(cleanSec);
        const startPage = pages.length + 1;
        for (const sp of secPages) {
          const pn = pages.length + 1;
          pages.push({ page: pn, label: String(pn), text: sp.text });
        }
        if (hTitle) toc.push([1, hTitle, startPage, hTitle, '']);
      }
    } else {
      pages = splitPages(rawText);
    }

    if (!pages.length) {
      return { ok: false, code: 'MOBI_EMPTY', ext: outFmt, message: 'لم يُستخرج نص قابل للقراءة من ملف الكتاب الإلكتروني.' };
    }
    return {
      ok: true,
      format: outFmt,
      title: fullName || baseTitleFromName(name),
      authors: authorList,
      publisher,
      year: '',
      language: language || (pages.some(p => /[\u0600-\u06FF]/.test(p.text)) ? 'ar' : ''),
      pages,
      toc,
      meta: { compression, encoding, mobiVersion, isKf8: mobiVersion >= 8 || outFmt === 'azw3', records: count }
    };
  }

  /* =====================================================================
     6. Local PDF Validator + Native Text Layer Extractor (FlateDecode + CMap)
     ===================================================================== */
  async function inflateZlib(u8, maxBytes) {
    const cap = maxBytes || 24 * 1024 * 1024;
    if (typeof DecompressionStream === 'function') {
      try {
        const ds = new DecompressionStream('deflate');
        const writer = ds.writable.getWriter();
        const reader = ds.readable.getReader();
        const chunks = [];
        let total = 0;
        const wp = writer.write(u8).then(() => writer.close()).catch(() => {});
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > cap) {
            try { await reader.cancel(); } catch (_) {}
            throw makeErr('ZIP_BOMB_SIZE', 'تجاوز دفق PDF المفكوك الحد الأقصى.');
          }
          chunks.push(value);
        }
        await wp;
        const out = new Uint8Array(total);
        let p = 0;
        for (const c of chunks) { out.set(c, p); p += c.byteLength; }
        return out;
      } catch (e) {
        if (e && e.code === 'ZIP_BOMB_SIZE') throw e;
        // Try deflate-raw fallback (some PDFs omit zlib header)
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        const reader = ds.readable.getReader();
        const chunks = [];
        let total = 0;
        const wp = writer.write(u8).then(() => writer.close()).catch(() => {});
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > cap) { try { await reader.cancel(); } catch (_) {} throw makeErr('ZIP_BOMB_SIZE', 'تجاوز دفق PDF.'); }
          chunks.push(value);
        }
        await wp;
        const out = new Uint8Array(total);
        let p = 0;
        for (const c of chunks) { out.set(c, p); p += c.byteLength; }
        return out;
      }
    }
    throw makeErr('FLATE_UNSUPPORTED', 'بيئة التشغيل لا تدعم DecompressionStream.');
  }

  function decodePdfLiteralString(raw) {
    const bytes = [];
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '\\' && i + 1 < raw.length) {
        const nxt = raw[++i];
        if (nxt === 'n') bytes.push(0x0A);
        else if (nxt === 'r') bytes.push(0x0D);
        else if (nxt === 't') bytes.push(0x09);
        else if (nxt === 'b') bytes.push(0x08);
        else if (nxt === 'f') bytes.push(0x0C);
        else if (nxt === '(' || nxt === ')' || nxt === '\\') bytes.push(nxt.charCodeAt(0));
        else if (nxt === '\r' || nxt === '\n') { if (nxt === '\r' && raw[i + 1] === '\n') i++; }
        else if (nxt >= '0' && nxt <= '7') {
          let oct = nxt;
          if (raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
          if (raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
          bytes.push(parseInt(oct, 8) & 0xFF);
        } else bytes.push(nxt.charCodeAt(0));
      } else {
        bytes.push(ch.charCodeAt(0) & 0xFF);
      }
    }
    return new Uint8Array(bytes);
  }

  function decodePdfHexString(hex) {
    const clean = hex.replace(/[^0-9a-fA-F]/g, '');
    const padded = clean.length % 2 ? clean + '0' : clean;
    const out = new Uint8Array(padded.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16);
    return out;
  }

  function parseToUnicodeCmap(cmapText) {
    const map = new Map();
    let codeLen = 1;
    // beginbfchar
    const charBlocks = cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g);
    for (const blk of charBlocks) {
      for (const m of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
        const src = m[1].toUpperCase();
        if (src.length / 2 > codeLen) codeLen = src.length / 2;
        map.set(src, decodeUtf16BE(decodePdfHexString(m[2])));
      }
    }
    // beginbfrange
    const rngBlocks = cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g);
    for (const blk of rngBlocks) {
      for (const m of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
        const start = parseInt(m[1], 16);
        const end = parseInt(m[2], 16);
        let dst = parseInt(m[3], 16);
        const padLen = m[1].length;
        if (padLen / 2 > codeLen) codeLen = padLen / 2;
        if (end - start <= 1024) {
          for (let c = start; c <= end; c++, dst++) {
            map.set(c.toString(16).toUpperCase().padStart(padLen, '0'), String.fromCodePoint(dst));
          }
        }
      }
    }
    return { map, codeLen: Math.max(1, Math.min(2, codeLen)) };
  }

  function decodePdfBytesWithFont(bytes, cmap) {
    if (cmap && cmap.map.size) {
      let s = '';
      const step = cmap.codeLen;
      for (let i = 0; i < bytes.length; i += step) {
        const hex = Array.from(bytes.subarray(i, i + step)).map(b => b.toString(16).toUpperCase().padStart(2, '0')).join('');
        if (cmap.map.has(hex)) s += cmap.map.get(hex);
        else if (step === 2 && i + 1 < bytes.length) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
        else s += String.fromCharCode(bytes[i]);
      }
      return s;
    }
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
      return decodeUtf16BE(bytes.subarray(2));
    }
    return decodeWin1252(bytes);
  }

  function extractTextFromPdfContentStream(contentStr, fontCmaps) {
    let text = '';
    let hasImageOp = false;
    let activeCmap = null;

    // Detect image drawing operator "Do"
    if (/\b\/(?:Im|Img|XObj|I)\w*\s+Do\b/.test(contentStr) || /\bBI\b[\s\S]*?\bID\b/.test(contentStr)) {
      hasImageOp = true;
    }

    const btBlocks = contentStr.matchAll(/BT\b([\s\S]*?)ET\b/g);
    for (const blk of btBlocks) {
      const body = blk[1];
      let i = 0;
      const tokens = [];
      // Lightweight PDF content tokenizer inside BT..ET
      while (i < body.length) {
        const ch = body[i];
        if (/\s/.test(ch)) { i++; continue; }
        if (ch === '%') { while (i < body.length && body[i] !== '\n') i++; continue; }
        if (ch === '(') {
          let depth = 1, raw = ''; i++;
          while (i < body.length && depth > 0) {
            if (body[i] === '\\' && i + 1 < body.length) { raw += body[i] + body[i + 1]; i += 2; continue; }
            if (body[i] === '(') depth++;
            else if (body[i] === ')') { depth--; if (depth === 0) { i++; break; } }
            raw += body[i++];
          }
          tokens.push({ t: 'str', v: decodePdfLiteralString(raw) });
        } else if (ch === '<') {
          const end = body.indexOf('>', i + 1);
          if (end < 0) break;
          tokens.push({ t: 'hex', v: decodePdfHexString(body.slice(i + 1, end)) });
          i = end + 1;
        } else if (ch === '[') {
          const arr = []; i++;
          while (i < body.length && body[i] !== ']') {
            if (/\s/.test(body[i])) { i++; continue; }
            if (body[i] === '(') {
              let depth = 1, raw = ''; i++;
              while (i < body.length && depth > 0) {
                if (body[i] === '\\' && i + 1 < body.length) { raw += body[i] + body[i + 1]; i += 2; continue; }
                if (body[i] === '(') depth++;
                else if (body[i] === ')') { depth--; if (depth === 0) { i++; break; } }
                raw += body[i++];
              }
              arr.push({ t: 'str', v: decodePdfLiteralString(raw) });
            } else if (body[i] === '<') {
              const end = body.indexOf('>', i + 1);
              if (end < 0) break;
              arr.push({ t: 'hex', v: decodePdfHexString(body.slice(i + 1, end)) });
              i = end + 1;
            } else {
              let num = '';
              while (i < body.length && !/[\s()<>[\]]/.test(body[i])) num += body[i++];
              arr.push({ t: 'num', v: Number(num) });
            }
          }
          if (body[i] === ']') i++;
          tokens.push({ t: 'arr', v: arr });
        } else if (ch === '/') {
          let nm = '/'; i++;
          while (i < body.length && !/[\s/<>()[\]{}%]/.test(body[i])) nm += body[i++];
          tokens.push({ t: 'name', v: nm });
        } else {
          let w = '';
          while (i < body.length && !/[\s/<>()[\]{}%]/.test(body[i])) w += body[i++];
          if (w === 'Tf' && tokens.length >= 2) {
            const fontName = tokens[tokens.length - 2].v;
            activeCmap = fontCmaps.get(fontName) || null;
          } else if ((w === 'Tj' || w === "'" || w === '"') && tokens.length >= 1) {
            const last = tokens[tokens.length - 1];
            if (w === "'" || w === '"') text += '\n';
            if (last.t === 'str' || last.t === 'hex') text += decodePdfBytesWithFont(last.v, activeCmap);
          } else if (w === 'TJ' && tokens.length >= 1) {
            const last = tokens[tokens.length - 1];
            if (last.t === 'arr') {
              for (const el of last.v) {
                if (el.t === 'str' || el.t === 'hex') text += decodePdfBytesWithFont(el.v, activeCmap);
                else if (el.t === 'num' && el.v < -160) text += ' ';
              }
            }
          } else if (w === 'T*' || w === 'Td' || w === 'TD') {
            if (w === 'T*') text += '\n';
            else if (tokens.length >= 1 && Number(tokens[tokens.length - 1].v) !== 0) text += '\n';
          }
          tokens.push({ t: 'op', v: w });
        }
      }
      text += '\n';
    }

    // Clean whitespace while keeping Arabic text & line breaks intact
    const clean = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return { text: clean, hasImageOp };
  }

  async function parsePdfNative(input, name, opts) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (u8.length < 16 || u8[0] !== 0x25 || u8[1] !== 0x50 || u8[2] !== 0x44 || u8[3] !== 0x46) {
      throw makeErr('PDF_CORRUPT', 'توقيع ملف PDF غير صالح.');
    }

    const latin = new TextDecoder('latin1').decode(u8);
    // Parse indirect objects into a map
    const objects = new Map();
    const objRe = /(\d+)\s+(\d+)\s+obj\b/g;
    let m;
    while ((m = objRe.exec(latin))) {
      const num = Number(m[1]);
      const start = m.index + m[0].length;
      const endIdx = latin.indexOf('endobj', start);
      if (endIdx < 0) continue;
      const rawBody = latin.slice(start, endIdx);
      const streamIdx = rawBody.indexOf('stream');
      let dict = rawBody;
      let streamBytes = null;
      if (streamIdx >= 0) {
        dict = rawBody.slice(0, streamIdx);
        let sStart = start + streamIdx + 6;
        if (u8[sStart] === 0x0D && u8[sStart + 1] === 0x0A) sStart += 2;
        else if (u8[sStart] === 0x0A || u8[sStart] === 0x0D) sStart += 1;
        const eStream = latin.lastIndexOf('endstream', endIdx);
        if (eStream > sStart) {
          let sEnd = eStream;
          while (sEnd > sStart && (u8[sEnd - 1] === 0x0A || u8[sEnd - 1] === 0x0D)) sEnd--;
          streamBytes = u8.subarray(sStart, sEnd);
        }
      }
      objects.set(num, { num, dict, streamBytes });
    }

    // Check encryption honestly
    if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(latin) || /\/Encrypt\s*<</.test(latin)) {
      throw makeErr('FILE_ENCRYPTED', 'ملف PDF محمي بكلمة مرور أو مشفّر ولا يمكن استخراج نصه محلياً.');
    }

    async function readStreamDecoded(obj) {
      if (!obj || !obj.streamBytes) return null;
      if (/\/FlateDecode\b/.test(obj.dict)) {
        return inflateZlib(obj.streamBytes);
      }
      return obj.streamBytes;
    }

    // Parse /Info metadata (title / author)
    let title = '';
    const authors = [];
    const infoRef = latin.match(/\/Info\s+(\d+)\s+\d+\s+R/);
    if (infoRef && objects.has(Number(infoRef[1]))) {
      const idict = objects.get(Number(infoRef[1])).dict;
      const parseMetaStr = (key) => {
        const lm = idict.match(new RegExp('\\/' + key + '\\s*\\(([^)]*)\\)'));
        if (lm) return decodePdfBytesWithFont(decodePdfLiteralString(lm[1]), null).trim();
        const hm = idict.match(new RegExp('\\/' + key + '\\s*<([0-9a-fA-F\\s]+)>'));
        if (hm) return decodePdfBytesWithFont(decodePdfHexString(hm[1]), null).trim();
        return '';
      };
      title = parseMetaStr('Title');
      const auth = parseMetaStr('Author');
      if (auth) authors.push({ name: auth, role_slug: 'author' });
    }

    // Collect pages in document order via /Pages tree
    const pageObjs = [];
    const visitedPages = new Set();
    function collectPages(objNum) {
      if (visitedPages.has(objNum) || !objects.has(objNum)) return;
      visitedPages.add(objNum);
      const obj = objects.get(objNum);
      if (/\/Type\s*\/Page\b/.test(obj.dict) && !/\/Type\s*\/Pages\b/.test(obj.dict)) {
        pageObjs.push(obj);
        return;
      }
      const kidsM = obj.dict.match(/\/Kids\s*\[([\s\S]*?)\]/);
      if (kidsM) {
        for (const km of kidsM[1].matchAll(/(\d+)\s+\d+\s+R/g)) {
          collectPages(Number(km[1]));
        }
      }
    }
    const rootRef = latin.match(/\/Root\s+(\d+)\s+\d+\s+R/);
    if (rootRef && objects.has(Number(rootRef[1]))) {
      const pagesRef = objects.get(Number(rootRef[1])).dict.match(/\/Pages\s+(\d+)\s+\d+\s+R/);
      if (pagesRef) collectPages(Number(pagesRef[1]));
    }
    if (!pageObjs.length) {
      for (const obj of objects.values()) {
        if (/\/Type\s*\/Page\b/.test(obj.dict) && !/\/Type\s*\/Pages\b/.test(obj.dict)) pageObjs.push(obj);
      }
    }
    if (!pageObjs.length) {
      throw makeErr('PDF_CORRUPT', 'لم يُعثر على أي صفحات صالحة داخل ملف PDF.');
    }

    // Decode ToUnicode CMaps per font object
    const cmapCache = new Map();
    async function getFontCmap(fontObjNum) {
      if (cmapCache.has(fontObjNum)) return cmapCache.get(fontObjNum);
      const fObj = objects.get(fontObjNum);
      if (!fObj) return null;
      const tuRef = fObj.dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
      if (!tuRef || !objects.has(Number(tuRef[1]))) { cmapCache.set(fontObjNum, null); return null; }
      try {
        const buf = await readStreamDecoded(objects.get(Number(tuRef[1])));
        if (!buf) return null;
        const parsed = parseToUnicodeCmap(new TextDecoder('latin1').decode(buf));
        cmapCache.set(fontObjNum, parsed);
        return parsed;
      } catch (_) {
        cmapCache.set(fontObjNum, null);
        return null;
      }
    }

    const pages = [];
    const pageClasses = [];
    const needsOcrPages = [];
    let nativeTextPages = 0, mixedPages = 0, imageOnlyPages = 0, blankPages = 0;

    for (let pi = 0; pi < pageObjs.length; pi++) {
      const pObj = pageObjs[pi];
      const pNo = pi + 1;

      // Resolve Resources -> Font CMaps & XObject Image presence
      const fontCmaps = new Map();
      let resText = pObj.dict;
      const resRef = pObj.dict.match(/\/Resources\s+(\d+)\s+\d+\s+R/);
      if (resRef && objects.has(Number(resRef[1]))) resText += ' ' + objects.get(Number(resRef[1])).dict;

      const fontDictRef = resText.match(/\/Font\s+(\d+)\s+\d+\s+R/);
      const fontDictStr = fontDictRef && objects.has(Number(fontDictRef[1]))
        ? objects.get(Number(fontDictRef[1])).dict
        : (resText.match(/\/Font\s*<<([\s\S]*?)>>/) || [])[1] || '';
      for (const fm of fontDictStr.matchAll(/(\/[^\s/<>[\]]+)\s+(\d+)\s+\d+\s+R/g)) {
        const cmap = await getFontCmap(Number(fm[2]));
        if (cmap) fontCmaps.set(fm[1], cmap);
      }

      let hasResImage = false;
      const xoDictRef = resText.match(/\/XObject\s+(\d+)\s+\d+\s+R/);
      const xoDictStr = xoDictRef && objects.has(Number(xoDictRef[1]))
        ? objects.get(Number(xoDictRef[1])).dict
        : (resText.match(/\/XObject\s*<<([\s\S]*?)>>/) || [])[1] || '';
      for (const xm of xoDictStr.matchAll(/(\d+)\s+\d+\s+R/g)) {
        const xObj = objects.get(Number(xm[1]));
        if (xObj && /\/Subtype\s*\/Image\b/.test(xObj.dict)) { hasResImage = true; break; }
      }

      // Extract & combine content streams
      const cRefs = [];
      const arrM = pObj.dict.match(/\/Contents\s*\[([\s\S]*?)\]/);
      if (arrM) {
        for (const cm of arrM[1].matchAll(/(\d+)\s+\d+\s+R/g)) cRefs.push(Number(cm[1]));
      } else {
        const singleM = pObj.dict.match(/\/Contents\s+(\d+)\s+\d+\s+R/);
        if (singleM) cRefs.push(Number(singleM[1]));
      }

      let combinedText = '';
      let hasImageOp = hasResImage;
      for (const ref of cRefs) {
        const cObj = objects.get(ref);
        if (!cObj) continue;
        try {
          const decoded = await readStreamDecoded(cObj);
          if (!decoded) continue;
          const res = extractTextFromPdfContentStream(new TextDecoder('latin1').decode(decoded), fontCmaps);
          if (res.text) combinedText += (combinedText ? '\n' : '') + res.text;
          if (res.hasImageOp) hasImageOp = true;
        } catch (_) {}
      }

      const textLen = combinedText.trim().length;
      const pageClass = (textLen >= 15 && hasImageOp) ? 'mixed'
        : (textLen >= 15) ? 'native_text'
        : hasImageOp ? 'image_only' : 'blank';

      if (pageClass === 'native_text') nativeTextPages++;
      else if (pageClass === 'mixed') mixedPages++;
      else if (pageClass === 'image_only') imageOnlyPages++;
      else blankPages++;

      const alreadyOcr = opts?.skipOcrPageSet?.has?.(pNo);
      if ((pageClass === 'image_only' || pageClass === 'mixed') && !alreadyOcr) {
        needsOcrPages.push(pNo);
      }
      pageClasses.push({ page: pNo, pageClass, textLength: textLen, hasImages: hasImageOp });

      pages.push({
        page: pNo,
        label: String(pNo),
        text: combinedText,
        pageClass,
        hasImages: hasImageOp,
        ocrPending: (pageClass === 'image_only' || (pageClass === 'mixed' && !alreadyOcr))
      });
    }

    const hasNativeText = nativeTextPages > 0 || mixedPages > 0;
    return {
      ok: true,
      format: 'pdf',
      title: title || baseTitleFromName(name),
      authors,
      publisher: '',
      year: '',
      language: pages.some(p => /[\u0600-\u06FF]/.test(p.text)) ? 'ar' : '',
      pages,
      toc: [],
      ocrCandidate: needsOcrPages.length > 0,
      hasNativeText,
      meta: {
        pageCount: pages.length,
        nativeTextPages,
        mixedPages,
        imageOnlyPages,
        blankPages,
        needsOcrPages,
        pageClasses
      }
    };
  }

  /* =====================================================================
     7. Image & Multi-page TIFF IFD / EXIF Orientation Inspector
     ===================================================================== */
  function parseTiffIfds(u8) {
    if (u8.length < 8) throw makeErr('IMAGE_CORRUPT', 'ملف TIFF قصير جداً أو تالف.');
    const le = u8[0] === 0x49 && u8[1] === 0x49 && u8[2] === 0x2A && u8[3] === 0x00;
    const be = u8[0] === 0x4D && u8[1] === 0x4D && u8[2] === 0x00 && u8[3] === 0x2A;
    if (!le && !be) throw makeErr('IMAGE_CORRUPT', 'توقيع TIFF غير صالح.');
    const r16 = o => le ? u16le(u8, o) : u16be(u8, o);
    const r32 = o => le ? u32le(u8, o) : u32be(u8, o);

    const pagesMeta = [];
    const visited = new Set();
    let ifdOff = r32(4);
    while (ifdOff > 0 && ifdOff + 2 <= u8.length && pagesMeta.length < 10000) {
      if (visited.has(ifdOff)) break;
      visited.add(ifdOff);
      const numEntries = r16(ifdOff);
      let width = 0, height = 0, orientation = 1, compression = 1;
      for (let i = 0; i < numEntries; i++) {
        const eo = ifdOff + 2 + i * 12;
        if (eo + 12 > u8.length) break;
        const tag = r16(eo);
        const type = r16(eo + 2);
        const val = type === 3 ? r16(eo + 8) : r32(eo + 8);
        if (tag === 256) width = val;
        else if (tag === 257) height = val;
        else if (tag === 259) compression = val;
        else if (tag === 274) orientation = val;
      }
      pagesMeta.push({ page: pagesMeta.length + 1, width, height, orientation, compression });
      const nextPtrOff = ifdOff + 2 + numEntries * 12;
      if (nextPtrOff + 4 > u8.length) break;
      ifdOff = r32(nextPtrOff);
    }
    return pagesMeta;
  }

  function parseExifOrientationFromApp1(u8, start, len) {
    // Expect "Exif\0\0" followed by TIFF header
    if (start + 14 > u8.length || len < 14) return 1;
    if (u8[start] !== 0x45 || u8[start + 1] !== 0x78 || u8[start + 2] !== 0x69 || u8[start + 3] !== 0x66) return 1;
    const tiffStart = start + 6;
    const le = u8[tiffStart] === 0x49 && u8[tiffStart + 1] === 0x49;
    const be = u8[tiffStart] === 0x4D && u8[tiffStart + 1] === 0x4D;
    if (!le && !be) return 1;
    const r16 = o => le ? u16le(u8, o) : u16be(u8, o);
    const r32 = o => le ? u32le(u8, o) : u32be(u8, o);
    const ifdOff = tiffStart + r32(tiffStart + 4);
    if (ifdOff + 2 > u8.length) return 1;
    const cnt = r16(ifdOff);
    for (let i = 0; i < cnt; i++) {
      const eo = ifdOff + 2 + i * 12;
      if (eo + 12 > u8.length) break;
      if (r16(eo) === 0x0112) {
        const ori = r16(eo + 8);
        return (ori >= 1 && ori <= 8) ? ori : 1;
      }
    }
    return 1;
  }

  function inspectImageMedia(input, name) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (u8.length < 12) throw makeErr('IMAGE_CORRUPT', 'ملف الصورة قصير جداً أو تالف.');

    // PNG
    if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) {
      if (u8.length < 24) throw makeErr('IMAGE_CORRUPT', 'ترويسة PNG غير مكتملة.');
      const width = u32be(u8, 16);
      const height = u32be(u8, 20);
      return { format: 'png', width, height, orientation: 1, pageCount: 1, pagesMeta: [{ page: 1, width, height, orientation: 1 }] };
    }

    // JPEG
    if (u8[0] === 0xFF && u8[1] === 0xD8 && u8[2] === 0xFF) {
      let width = 0, height = 0, orientation = 1;
      let pos = 2;
      while (pos + 4 < u8.length) {
        if (u8[pos] !== 0xFF) { pos++; continue; }
        const marker = u8[pos + 1];
        if (marker === 0xD9 || marker === 0xDA) break;
        const segLen = u16be(u8, pos + 2);
        if (segLen < 2 || pos + 2 + segLen > u8.length) break;
        if (marker === 0xE1) {
          orientation = parseExifOrientationFromApp1(u8, pos + 4, segLen - 2);
        } else if (marker === 0xC0 || marker === 0xC2 || marker === 0xC1) {
          height = u16be(u8, pos + 5);
          width = u16be(u8, pos + 7);
        }
        pos += 2 + segLen;
      }
      return { format: 'jpg', width, height, orientation, pageCount: 1, pagesMeta: [{ page: 1, width, height, orientation }] };
    }

    // WEBP
    if (u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46 &&
        u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) {
      let width = 0, height = 0;
      const chunk = String.fromCharCode(u8[12], u8[13], u8[14], u8[15]);
      if (chunk === 'VP8X' && u8.length >= 30) {
        width = 1 + (u8[24] | (u8[25] << 8) | (u8[26] << 16));
        height = 1 + (u8[27] | (u8[28] << 8) | (u8[29] << 16));
      } else if (chunk === 'VP8L' && u8.length >= 25) {
        const b = u32le(u8, 21);
        width = (b & 0x3FFF) + 1;
        height = ((b >>> 14) & 0x3FFF) + 1;
      } else if (chunk === 'VP8 ' && u8.length >= 30) {
        width = u16le(u8, 26) & 0x3FFF;
        height = u16le(u8, 28) & 0x3FFF;
      }
      return { format: 'webp', width, height, orientation: 1, pageCount: 1, pagesMeta: [{ page: 1, width, height, orientation: 1 }] };
    }

    // TIFF (multi-page)
    if ((u8[0] === 0x49 && u8[1] === 0x49 && u8[2] === 0x2A && u8[3] === 0x00) ||
        (u8[0] === 0x4D && u8[1] === 0x4D && u8[2] === 0x00 && u8[3] === 0x2A)) {
      const pagesMeta = parseTiffIfds(u8);
      if (!pagesMeta.length) throw makeErr('IMAGE_CORRUPT', 'ملف TIFF لا يحتوي على أي صفحات IFD صالحة.');
      const p0 = pagesMeta[0];
      return {
        format: 'tiff',
        width: p0.width,
        height: p0.height,
        orientation: p0.orientation,
        compression: p0.compression,
        pageCount: pagesMeta.length,
        pagesMeta
      };
    }

    throw makeErr('IMAGE_CORRUPT', `صيغة الصورة غير معروفة أو تالفة: ${name || ''}`);
  }

  function parseImageDocument(input, name) {
    const info = inspectImageMedia(input, name);
    const title = baseTitleFromName(name);
    const pages = info.pagesMeta.map(pm => ({
      page: pm.page,
      label: info.pageCount > 1 ? `صفحة ${pm.page}` : 'صورة',
      text: '',
      imageMeta: {
        format: info.format,
        width: pm.width,
        height: pm.height,
        orientation: pm.orientation,
        compression: pm.compression || 0,
        pageCount: info.pageCount
      },
      ocrPending: true,
      pageClass: 'image_only'
    }));
    return {
      ok: true,
      format: info.format,
      title,
      authors: [],
      publisher: '',
      year: '',
      language: '',
      pages,
      toc: info.pageCount > 1 ? pages.map(p => [1, p.label, p.page, p.label, '']) : [],
      ocrCandidate: true,
      hasNativeText: false,
      meta: info
    };
  }

  const api = {
    parseCfbf,
    parseSummaryInfo,
    parseDoc,
    parseXls,
    parsePpt,
    parseMobi,
    parsePdfNative,
    inspectImageMedia,
    parseImageDocument,
    excelSerialToIsoDate,
    decompressPalmDoc
  };

  root.MaktabatunaLegacyParsers = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
