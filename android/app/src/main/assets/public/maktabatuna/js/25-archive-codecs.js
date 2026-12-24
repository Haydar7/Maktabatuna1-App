/* =====================================================================
   مكتبتنا — مفكّكات الضغط والأرشيفات النقية (Pure JS — صفر اعتماديات خارجية)
   آمنة تجارياً بالكامل (بلا كود GPL أو UnRAR مقيّد ترخيصاً):
     - BZip2 (BWT + MTF + Huffman + RLE1/RLE2 + CRC32)
     - LZMA1 Range Decoder + LZMA2 Chunk Decoder
     - XZ Container (CRC32 / CRC64 / LZMA2)
     - 7Z Container (Copy / Deflate / LZMA / LZMA2 / BZip2 + Encoded Headers)
     - RAR4 / RAR5 Header Reader + STORE Extraction (يرفض الضغط المملوك لـ RAR والتشفير بصدق)
   جميع المفكّكات تفرض حدود الحجم ونسبة الضغط لحماية الذاكرة من Zip Bombs.
   ===================================================================== */
(function (root) {
  'use strict';

  const DEFAULT_MAX_BYTES = 80 * 1024 * 1024;
  const DEFAULT_MAX_RATIO = 120;

  function makeErr(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }

  /* ---------- CRC32 (IEEE) & CRC32 (BZip2 normal) & CRC64 (XZ ECMA-182) ---------- */
  const CRC32_IEEE = new Uint32Array(256);
  const CRC32_BZ2 = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    CRC32_IEEE[i] = c >>> 0;
    let b = (i << 24) >>> 0;
    for (let j = 0; j < 8; j++) b = (b & 0x80000000) ? (((b << 1) ^ 0x04C11DB7) >>> 0) : ((b << 1) >>> 0);
    CRC32_BZ2[i] = b >>> 0;
  }

  function crc32(u8, start, end) {
    let c = 0xFFFFFFFF;
    const s = start || 0;
    const e = end !== undefined ? end : u8.length;
    for (let i = s; i < e; i++) c = CRC32_IEEE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function crc32Bz2(u8) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = (CRC32_BZ2[((c >>> 24) ^ u8[i]) & 0xFF] ^ (c << 8)) >>> 0;
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  let CRC64_TABLE = null;
  function getCrc64Table() {
    if (CRC64_TABLE) return CRC64_TABLE;
    if (typeof BigInt !== 'function') return null;
    const poly = 0xC96C5795D7870F42n;
    const t = new Array(256);
    for (let i = 0; i < 256; i++) {
      let c = BigInt(i);
      for (let j = 0; j < 8; j++) {
        c = (c & 1n) ? ((c >> 1n) ^ poly) : (c >> 1n);
      }
      t[i] = c;
    }
    CRC64_TABLE = t;
    return t;
  }

  function crc64xz(u8) {
    const t = getCrc64Table();
    if (!t) return null;
    let c = 0xFFFFFFFFFFFFFFFFn;
    for (let i = 0; i < u8.length; i++) {
      c = t[Number((c ^ BigInt(u8[i])) & 0xFFn)] ^ (c >> 8n);
    }
    return c ^ 0xFFFFFFFFFFFFFFFFn;
  }

  function readU32LE(u8, o) {
    return (u8[o] | (u8[o + 1] << 8) | (u8[o + 2] << 16) | (u8[o + 3] << 24)) >>> 0;
  }

  function readU64LE(u8, o) {
    const lo = readU32LE(u8, o);
    const hi = readU32LE(u8, o + 4);
    return hi * 0x100000000 + lo;
  }

  async function inflateRawBytes(u8, maxBytes) {
    if (typeof DecompressionStream !== 'function') {
      throw makeErr('DEFLATE_UNSUPPORTED', 'بيئة التشغيل لا تدعم DecompressionStream لفك Deflate.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const reader = ds.readable.getReader();
    const chunks = [];
    let total = 0;
    const writePromise = writer.write(u8).then(() => writer.close()).catch(() => {});
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch (_) {}
          throw makeErr('ZIP_BOMB_SIZE', 'تجاوز الملف المفكوك الحد الأقصى المسموح به للذاكرة.');
        }
        chunks.push(value);
      }
      await writePromise;
    } catch (e) {
      await writePromise;
      throw e;
    }
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) { out.set(c, pos); pos += c.byteLength; }
    return out;
  }

  function safeRatioCheck(inSize, outSize, maxRatio) {
    const ratio = maxRatio || DEFAULT_MAX_RATIO;
    if (inSize > 0 && outSize > 256 * 1024 && (outSize / inSize) > ratio) {
      throw makeErr('ZIP_BOMB_RATIO', `نسبة ضغط مشبوهة (${Math.round(outSize / inSize)}x) — تم الإيقاف لحماية الجهاز.`);
    }
  }

  function sanitizePath(p) {
    const norm = String(p || '').replace(/\\/g, '/').replace(/\0/g, '').trim();
    if (!norm) return '';
    if (/^[a-zA-Z]:/.test(norm) || norm.startsWith('/')) return null;
    const parts = norm.split('/').filter(Boolean);
    const out = [];
    for (const part of parts) {
      if (part === '.') continue;
      if (part === '..') return null;
      out.push(part);
    }
    return out.join('/');
  }

  /* =====================================================================
     1. BZip2 Decoder (Pure JS — Full spec: multi-block, Huffman, MTF, BWT, RLE)
     ===================================================================== */
  function decodeBzip2(input, opts) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const maxBytes = (opts && opts.maxBytes) || DEFAULT_MAX_BYTES;
    const maxRatio = (opts && opts.maxRatio) || DEFAULT_MAX_RATIO;
    if (u8.length < 10) throw makeErr('ARCHIVE_CORRUPT', 'ملف BZ2 قصير جداً أو تالف.');
    if (u8[0] !== 0x42 || u8[1] !== 0x5A || u8[2] !== 0x68 || u8[3] < 0x31 || u8[3] > 0x39) {
      throw makeErr('ARCHIVE_CORRUPT', 'توقيع BZip2 غير صالح (ليس BZh1..BZh9).');
    }

    const blockSize100k = u8[3] - 0x30;
    const maxBlockLen = Math.min(blockSize100k * 100000, maxBytes + 1024);

    let bytePos = 4;
    let bitBuf = 0;
    let bitCount = 0;

    function readBits(n) {
      while (bitCount < n) {
        if (bytePos >= u8.length) throw makeErr('ARCHIVE_CORRUPT', 'نهاية غير متوقعة لبيانات BZip2.');
        bitBuf = (bitBuf << 8) | u8[bytePos++];
        bitCount += 8;
      }
      bitCount -= n;
      const val = (bitBuf >>> bitCount) & ((1 << n) - 1);
      // Keep buffer clean
      if (bitCount === 0) bitBuf = 0;
      else bitBuf &= (1 << bitCount) - 1;
      return val >>> 0;
    }

    function readByte() { return readBits(8); }

    const outChunks = [];
    let totalOut = 0;
    let combinedCrc = 0;
    let blockCount = 0;

    while (true) {
      // 48-bit magic
      const mHi = (readBits(16) << 8) | readBits(8);
      const mLo = (readBits(16) << 8) | readBits(8);

      // End of stream magic: 0x177245385090
      if (mHi === 0x177245 && mLo === 0x385090) {
        const storedStreamCrc = ((readBits(16) << 16) | readBits(16)) >>> 0;
        if (blockCount > 0 && storedStreamCrc !== (combinedCrc >>> 0) && opts?.strictCrc !== false) {
          throw makeErr('ARCHIVE_CORRUPT', 'فشل التحقق من سلامة CRC32 لملف BZip2.');
        }
        break;
      }

      // Block magic: 0x314159265359
      if (mHi !== 0x314159 || mLo !== 0x265359) {
        throw makeErr('ARCHIVE_CORRUPT', 'توقيع كتلة BZip2 غير صالح.');
      }

      blockCount++;
      const blockCrc = ((readBits(16) << 16) | readBits(16)) >>> 0;
      const randomised = readBits(1);
      if (randomised !== 0) {
        throw makeErr('ARCHIVE_CORRUPT', 'كتلة BZip2 العشوائية القديمة غير مدعومة.');
      }
      const origPtr = readBits(24);

      // Symbol mapping bitmap
      const inUse16 = readBits(16);
      const symMap = [];
      for (let i = 0; i < 16; i++) {
        if ((inUse16 & (1 << (15 - i))) !== 0) {
          const inner = readBits(16);
          for (let j = 0; j < 16; j++) {
            if ((inner & (1 << (15 - j))) !== 0) symMap.push(i * 16 + j);
          }
        }
      }
      const alphaSize = symMap.length + 2; // + RUNA, RUNB, EOB (symMap.length + 1)
      const eob = symMap.length + 1;
      if (symMap.length === 0) throw makeErr('ARCHIVE_CORRUPT', 'جدول رموز BZip2 فارغ.');

      const numGroups = readBits(3);
      if (numGroups < 2 || numGroups > 6) throw makeErr('ARCHIVE_CORRUPT', 'عدد جداول Huffman غير صالح في BZip2.');
      const numSelectors = readBits(15);
      if (numSelectors < 1 || numSelectors > 18002) throw makeErr('ARCHIVE_CORRUPT', 'عدد محددات BZip2 غير صالح.');

      // Selector MTF decode
      const selList = new Uint8Array(numGroups);
      for (let i = 0; i < numGroups; i++) selList[i] = i;
      const selectors = new Uint8Array(numSelectors);
      for (let i = 0; i < numSelectors; i++) {
        let j = 0;
        while (readBits(1) === 1) {
          j++;
          if (j >= numGroups) throw makeErr('ARCHIVE_CORRUPT', 'محدد Huffman غير صالح في BZip2.');
        }
        const tmp = selList[j];
        for (let k = j; k > 0; k--) selList[k] = selList[k - 1];
        selList[0] = tmp;
        selectors[i] = tmp;
      }

      // Code lengths -> canonical Huffman decode tables
      const tables = new Array(numGroups);
      for (let t = 0; t < numGroups; t++) {
        const lens = new Uint8Array(alphaSize);
        let curr = readBits(5);
        for (let i = 0; i < alphaSize; i++) {
          while (readBits(1) === 1) {
            curr += readBits(1) === 0 ? 1 : -1;
            if (curr < 1 || curr > 20) throw makeErr('ARCHIVE_CORRUPT', 'طول رمز Huffman غير صالح في BZip2.');
          }
          lens[i] = curr;
        }
        let minLen = 23, maxLen = 0;
        for (let i = 0; i < alphaSize; i++) {
          if (lens[i] < minLen) minLen = lens[i];
          if (lens[i] > maxLen) maxLen = lens[i];
        }
        const limit = new Int32Array(maxLen + 2);
        const base = new Int32Array(maxLen + 2);
        const perm = new Int32Array(alphaSize);
        let pp = 0;
        for (let l = minLen; l <= maxLen; l++) {
          for (let i = 0; i < alphaSize; i++) {
            if (lens[i] === l) perm[pp++] = i;
          }
        }
        for (let i = 0; i < alphaSize; i++) base[lens[i] + 1]++;
        for (let i = 1; i <= maxLen + 1; i++) base[i] += base[i - 1];
        let vec = 0;
        for (let l = minLen; l <= maxLen; l++) {
          vec += (base[l + 1] - base[l]);
          limit[l] = vec - 1;
          vec <<= 1;
        }
        for (let l = minLen + 1; l <= maxLen; l++) {
          base[l] = ((limit[l - 1] + 1) << 1) - base[l];
        }
        tables[t] = { minLen, maxLen, limit, base, perm };
      }

      // Decode MTF + RLE2 stream
      const yy = new Uint8Array(256);
      for (let i = 0; i < symMap.length; i++) yy[i] = symMap[i];

      const tt = [];
      const counts = new Int32Array(256);
      let groupNo = -1;
      let groupPos = 0;
      let curTable = tables[selectors[0]];

      function nextSym() {
        if (groupPos === 0) {
          groupNo++;
          if (groupNo >= numSelectors) throw makeErr('ARCHIVE_CORRUPT', 'تجاوز عدد محددات BZip2.');
          curTable = tables[selectors[groupNo]];
          groupPos = 50;
        }
        groupPos--;
        let zn = curTable.minLen;
        let zvec = readBits(zn);
        while (zvec > curTable.limit[zn]) {
          zn++;
          if (zn > curTable.maxLen) throw makeErr('ARCHIVE_CORRUPT', 'رمز Huffman غير معروف في BZip2.');
          zvec = (zvec << 1) | readBits(1);
        }
        return curTable.perm[zvec - curTable.base[zn]];
      }

      let sym = nextSym();
      while (sym !== eob) {
        if (sym === 0 || sym === 1) {
          // RUNA / RUNB
          let runLen = 0;
          let shift = 1;
          while (sym === 0 || sym === 1) {
            runLen += (sym + 1) * shift;
            shift <<= 1;
            if (tt.length + runLen > maxBlockLen) {
              throw makeErr('ZIP_BOMB_SIZE', 'تجاوزت كتلة BZip2 الحد الأقصى المسموح به.');
            }
            sym = nextSym();
          }
          const ch = yy[0];
          counts[ch] += runLen;
          for (let r = 0; r < runLen; r++) tt.push(ch);
        } else {
          const idx = sym - 1;
          const ch = yy[idx];
          for (let k = idx; k > 0; k--) yy[k] = yy[k - 1];
          yy[0] = ch;
          if (tt.length + 1 > maxBlockLen) {
            throw makeErr('ZIP_BOMB_SIZE', 'تجاوزت كتلة BZip2 الحد الأقصى المسموح به.');
          }
          counts[ch]++;
          tt.push(ch);
          sym = nextSym();
        }
      }

      const nblock = tt.length;
      if (origPtr >= nblock && nblock > 0) throw makeErr('ARCHIVE_CORRUPT', 'مؤشر BWT غير صالح في BZip2.');

      // Inverse BWT
      const cftab = new Int32Array(256);
      let sum = 0;
      for (let i = 0; i < 256; i++) { cftab[i] = sum; sum += counts[i]; }
      const T = new Int32Array(nblock);
      for (let i = 0; i < nblock; i++) {
        const b = tt[i];
        T[cftab[b]++] = i;
      }

      // RLE1 decode + block CRC
      const blockOut = [];
      let crcVal = 0xFFFFFFFF;
      let tPos = origPtr;
      let runByte = -1;
      let runCnt = 0;
      let awaitingCount = false;

      function emitByte(b) {
        totalOut++;
        if (totalOut > maxBytes) throw makeErr('ZIP_BOMB_SIZE', 'تجاوز ملف BZip2 المفكوك الحد الأقصى للذاكرة.');
        blockOut.push(b);
        crcVal = (CRC32_BZ2[((crcVal >>> 24) ^ b) & 0xFF] ^ (crcVal << 8)) >>> 0;
      }

      for (let i = 0; i < nblock; i++) {
        tPos = T[tPos];
        const b = tt[tPos];
        if (awaitingCount) {
          for (let r = 0; r < b; r++) emitByte(runByte);
          runByte = -1;
          runCnt = 0;
          awaitingCount = false;
        } else if (b === runByte) {
          emitByte(b);
          runCnt++;
          if (runCnt === 4) awaitingCount = true;
        } else {
          emitByte(b);
          runByte = b;
          runCnt = 1;
        }
      }
      if (awaitingCount) {
        // valid trailing count omitted only in corrupt stream
      }

      const calcBlockCrc = (crcVal ^ 0xFFFFFFFF) >>> 0;
      if (calcBlockCrc !== blockCrc && opts?.strictCrc !== false) {
        throw makeErr('ARCHIVE_CORRUPT', 'فشل التحقق من سلامة كتلة BZip2 (CRC).');
      }
      combinedCrc = (((combinedCrc << 1) | (combinedCrc >>> 31)) ^ calcBlockCrc) >>> 0;
      outChunks.push(new Uint8Array(blockOut));
      safeRatioCheck(u8.length, totalOut, maxRatio);
    }

    const out = new Uint8Array(totalOut);
    let pos = 0;
    for (const c of outChunks) { out.set(c, pos); pos += c.length; }
    return out;
  }

  /* =====================================================================
     2. LZMA1 Range Decoder & LZMA2 Chunk Decoder (Pure JS)
     ===================================================================== */
  const NUM_STATES = 12;
  const NUM_POS_BITS_MAX = 4;
  const NUM_LEN_TO_POS_STATES = 4;
  const START_POS_MODEL_INDEX = 4;
  const END_POS_MODEL_INDEX = 14;
  const NUM_FULL_DISTANCES = 1 << (END_POS_MODEL_INDEX >> 1);
  const NUM_ALIGN_BITS = 4;
  const MATCH_MIN_LEN = 2;

  function makeProbArray(len) {
    const a = new Uint16Array(len);
    a.fill(1024);
    return a;
  }

  function createLzmaDecoderState(lc, lp, pb, dictSize) {
    const numPosStates = 1 << pb;
    const isMatch = makeProbArray(NUM_STATES << NUM_POS_BITS_MAX);
    const isRep = makeProbArray(NUM_STATES);
    const isRepG0 = makeProbArray(NUM_STATES);
    const isRepG1 = makeProbArray(NUM_STATES);
    const isRepG2 = makeProbArray(NUM_STATES);
    const isRep0Long = makeProbArray(NUM_STATES << NUM_POS_BITS_MAX);
    const posSlot = Array.from({ length: NUM_LEN_TO_POS_STATES }, () => makeProbArray(64));
    const posDecoders = makeProbArray(115);
    const alignDecoder = makeProbArray(1 << NUM_ALIGN_BITS);
    const litProbs = makeProbArray(0x300 << (lc + lp));

    function makeLenDecoder() {
      return {
        choice: makeProbArray(2),
        low: Array.from({ length: 16 }, () => makeProbArray(8)),
        mid: Array.from({ length: 16 }, () => makeProbArray(8)),
        high: makeProbArray(256)
      };
    }

    const lenDec = makeLenDecoder();
    const repLenDec = makeLenDecoder();

    const safeDict = Math.max(4096, Math.min(dictSize || 4096, 64 * 1024 * 1024));
    return {
      lc, lp, pb, numPosStates, dictSize: safeDict,
      isMatch, isRep, isRepG0, isRepG1, isRepG2, isRep0Long,
      posSlot, posDecoders, alignDecoder, litProbs, lenDec, repLenDec,
      state: 0, rep0: 0, rep1: 0, rep2: 0, rep3: 0,
      resetState() {
        this.isMatch.fill(1024);
        this.isRep.fill(1024);
        this.isRepG0.fill(1024);
        this.isRepG1.fill(1024);
        this.isRepG2.fill(1024);
        this.isRep0Long.fill(1024);
        for (const a of this.posSlot) a.fill(1024);
        this.posDecoders.fill(1024);
        this.alignDecoder.fill(1024);
        this.litProbs.fill(1024);
        for (const d of [this.lenDec, this.repLenDec]) {
          d.choice.fill(1024);
          for (const a of d.low) a.fill(1024);
          for (const a of d.mid) a.fill(1024);
          d.high.fill(1024);
        }
        this.state = 0;
        this.rep0 = 0; this.rep1 = 0; this.rep2 = 0; this.rep3 = 0;
      }
    };
  }

  function decodeLzmaChunkWithState(dec, src, srcOffset, srcEnd, outBuf, outPosStart, targetOutPos, maxOut, allowEos) {
    let pos = srcOffset;
    if (pos + 5 > srcEnd) throw makeErr('ARCHIVE_CORRUPT', 'ترويسة Range Coder غير مكتملة في LZMA.');
    if (src[pos] !== 0) throw makeErr('ARCHIVE_CORRUPT', 'بايت بداية Range Coder غير صالح في LZMA.');
    let code = 0;
    for (let i = 1; i < 5; i++) code = ((code << 8) | src[pos + i]) >>> 0;
    pos += 5;
    let range = 0xFFFFFFFF;

    function normalize() {
      if (range < 0x01000000) {
        if (pos < srcEnd) code = ((code << 8) | src[pos++]) >>> 0;
        else code = (code << 8) >>> 0;
        range = (range << 8) >>> 0;
      }
    }

    function decodeBit(probs, idx) {
      const prob = probs[idx];
      const bound = ((range >>> 11) * prob) >>> 0;
      if (code < bound) {
        range = bound;
        probs[idx] = (prob + ((2048 - prob) >>> 5)) & 0xFFFF;
        normalize();
        return 0;
      } else {
        range = (range - bound) >>> 0;
        code = (code - bound) >>> 0;
        probs[idx] = (prob - (prob >>> 5)) & 0xFFFF;
        normalize();
        return 1;
      }
    }

    function decodeDirectBits(numBits) {
      let res = 0;
      for (let i = numBits; i > 0; i--) {
        range >>>= 1;
        const t = ((code - range) >>> 31) === 0 ? 1 : 0;
        if (t) code = (code - range) >>> 0;
        res = (res << 1) | t;
        normalize();
      }
      return res >>> 0;
    }

    function decodeBitTree(probs, numBits) {
      let m = 1;
      for (let i = 0; i < numBits; i++) m = (m << 1) | decodeBit(probs, m);
      return m - (1 << numBits);
    }

    function decodeReverseBitTree(probs, startIdx, numBits) {
      let m = 1;
      let symbol = 0;
      for (let i = 0; i < numBits; i++) {
        const bit = decodeBit(probs, startIdx + m);
        m = (m << 1) | bit;
        symbol |= (bit << i);
      }
      return symbol;
    }

    function decodeLen(lenDec, posState) {
      if (decodeBit(lenDec.choice, 0) === 0) return decodeBitTree(lenDec.low[posState], 3);
      if (decodeBit(lenDec.choice, 1) === 0) return 8 + decodeBitTree(lenDec.mid[posState], 3);
      return 16 + decodeBitTree(lenDec.high, 8);
    }

    const posMask = (1 << dec.pb) - 1;
    const lpMask = (1 << dec.lp) - 1;
    const lc = dec.lc;
    let outPos = outPosStart;

    function pushByte(b) {
      if (outPos >= maxOut) throw makeErr('ZIP_BOMB_SIZE', 'تجاوز الملف المفكوك (LZMA) الحد الأقصى للذاكرة.');
      if (outPos >= outBuf.arr.length) outBuf.grow(outPos + 1);
      outBuf.arr[outPos++] = b;
    }

    while (targetOutPos < 0 || outPos < targetOutPos) {
      if (outPos >= maxOut) throw makeErr('ZIP_BOMB_SIZE', 'تجاوز الملف المفكوك (LZMA) الحد الأقصى للذاكرة.');
      const posState = outPos & posMask;
      const idx = (dec.state << NUM_POS_BITS_MAX) + posState;

      if (decodeBit(dec.isMatch, idx) === 0) {
        // Literal
        const prevByte = outPos > 0 ? outBuf.arr[outPos - 1] : 0;
        const litIdx = (((outPos & lpMask) << lc) + (prevByte >>> (8 - lc))) * 0x300;
        let sym = 1;
        if (dec.state < 7) {
          do {
            sym = (sym << 1) | decodeBit(dec.litProbs, litIdx + sym);
          } while (sym < 0x100);
        } else {
          const matchPos = outPos - dec.rep0 - 1;
          let matchByte = matchPos >= 0 ? outBuf.arr[matchPos] : 0;
          let offset = 0x100;
          do {
            matchByte <<= 1;
            const matchBit = matchByte & offset;
            const bit = decodeBit(dec.litProbs, litIdx + offset + matchBit + sym);
            sym = (sym << 1) | bit;
            offset &= ~(matchBit ^ (bit << 8));
          } while (sym < 0x100);
        }
        pushByte(sym & 0xFF);
        dec.state = dec.state < 4 ? 0 : (dec.state < 10 ? dec.state - 3 : dec.state - 6);
      } else {
        let len;
        if (decodeBit(dec.isRep, dec.state) === 1) {
          if (decodeBit(dec.isRepG0, dec.state) === 0) {
            if (decodeBit(dec.isRep0Long, idx) === 0) {
              dec.state = dec.state < 7 ? 9 : 11;
              const back = outPos - dec.rep0 - 1;
              if (back < 0) throw makeErr('ARCHIVE_CORRUPT', 'إزاحة LZMA غير صالحة (rep0).');
              pushByte(outBuf.arr[back]);
              continue;
            }
          } else {
            let dist;
            if (decodeBit(dec.isRepG1, dec.state) === 0) {
              dist = dec.rep1;
            } else {
              if (decodeBit(dec.isRepG2, dec.state) === 0) {
                dist = dec.rep2;
              } else {
                dist = dec.rep3;
                dec.rep3 = dec.rep2;
              }
              dec.rep2 = dec.rep1;
            }
            dec.rep1 = dec.rep0;
            dec.rep0 = dist;
          }
          len = MATCH_MIN_LEN + decodeLen(dec.repLenDec, posState);
          dec.state = dec.state < 7 ? 8 : 11;
        } else {
          dec.rep3 = dec.rep2;
          dec.rep2 = dec.rep1;
          dec.rep1 = dec.rep0;
          len = MATCH_MIN_LEN + decodeLen(dec.lenDec, posState);
          dec.state = dec.state < 7 ? 7 : 10;
          const lenToPos = Math.min(len - MATCH_MIN_LEN, NUM_LEN_TO_POS_STATES - 1);
          const slot = decodeBitTree(dec.posSlot[lenToPos], 6);
          if (slot >= START_POS_MODEL_INDEX) {
            const numDirectBits = (slot >> 1) - 1;
            let dist = (2 | (slot & 1)) << numDirectBits;
            if (slot < END_POS_MODEL_INDEX) {
              dist += decodeReverseBitTree(dec.posDecoders, dist - slot, numDirectBits);
            } else {
              dist += decodeDirectBits(numDirectBits - NUM_ALIGN_BITS) << NUM_ALIGN_BITS;
              dist += decodeReverseBitTree(dec.alignDecoder, 0, NUM_ALIGN_BITS);
            }
            dec.rep0 = dist >>> 0;
          } else {
            dec.rep0 = slot;
          }
          if (dec.rep0 === 0xFFFFFFFF) {
            if (allowEos) break;
            throw makeErr('ARCHIVE_CORRUPT', 'علامة نهاية غير متوقعة في LZMA.');
          }
        }
        const dist = dec.rep0 + 1;
        if (dist > outPos) throw makeErr('ARCHIVE_CORRUPT', 'مسافة تطابق تتجاوز بداية البيانات في LZMA.');
        if (targetOutPos >= 0 && outPos + len > targetOutPos) {
          // Clamp only if spec overflow in corrupt stream
          throw makeErr('ARCHIVE_CORRUPT', 'طول تطابق يتجاوز الحجم المتوقع في LZMA.');
        }
        for (let i = 0; i < len; i++) {
          pushByte(outBuf.arr[outPos - dist]);
        }
      }
      if (pos > srcEnd + 8) throw makeErr('ARCHIVE_CORRUPT', 'تجاوز نهاية دفق LZMA المضغوط.');
    }
    return outPos;
  }

  function makeGrowableBuf(initialCap, maxBytes) {
    const cap = Math.max(256, Math.min(initialCap || 4096, maxBytes));
    const buf = {
      arr: new Uint8Array(cap),
      grow(needed) {
        if (needed > maxBytes) throw makeErr('ZIP_BOMB_SIZE', 'تجاوز الملف المفكوك الحد الأقصى للذاكرة.');
        let next = this.arr.length * 2;
        if (next < needed) next = needed;
        if (next > maxBytes) next = maxBytes;
        const nArr = new Uint8Array(next);
        nArr.set(this.arr);
        this.arr = nArr;
      }
    };
    return buf;
  }

  function parseLzmaProps(propByte) {
    if (propByte >= 225) throw makeErr('ARCHIVE_CORRUPT', 'خصائص LZMA غير صالحة.');
    const lc = propByte % 9;
    const rem = Math.floor(propByte / 9);
    const lp = rem % 5;
    const pb = Math.floor(rem / 5);
    return { lc, lp, pb };
  }

  function decodeLzmaRaw(src, propsBytes, outSize, opts) {
    const maxBytes = (opts && opts.maxBytes) || DEFAULT_MAX_BYTES;
    if (propsBytes.length < 5) throw makeErr('ARCHIVE_CORRUPT', 'خصائص LZMA1 قصيرة جداً.');
    const { lc, lp, pb } = parseLzmaProps(propsBytes[0]);
    const dictSize = readU32LE(propsBytes, 1);
    const hasSize = outSize !== undefined && outSize !== null && outSize >= 0;
    if (hasSize && outSize > maxBytes) throw makeErr('ZIP_BOMB_SIZE', 'الحجم المعلن يتجاوز الحد الأقصى للذاكرة.');
    const dec = createLzmaDecoderState(lc, lp, pb, dictSize);
    const outBuf = makeGrowableBuf(hasSize ? outSize : Math.max(4096, src.length * 4), maxBytes);
    const finalLen = decodeLzmaChunkWithState(dec, src, 0, src.length, outBuf, 0, hasSize ? outSize : -1, maxBytes, !hasSize);
    return outBuf.arr.slice(0, finalLen);
  }

  function decodeLzma2(src, propsByteOrDict, opts) {
    const maxBytes = (opts && opts.maxBytes) || DEFAULT_MAX_BYTES;
    const maxRatio = (opts && opts.maxRatio) || DEFAULT_MAX_RATIO;
    const dictSize = typeof propsByteOrDict === 'number'
      ? ((2 | (propsByteOrDict & 1)) << ((propsByteOrDict >> 1) + 11))
      : 8 * 1024 * 1024;
    const outBuf = makeGrowableBuf(Math.min(maxBytes, Math.max(4096, src.length * 4)), maxBytes);
    let pos = 0;
    let outPos = 0;
    let dec = null;

    while (pos < src.length) {
      const ctrl = src[pos++];
      if (ctrl === 0x00) break; // End of stream

      if (ctrl === 0x01 || ctrl === 0x02) {
        // Uncompressed chunk
        if (pos + 2 > src.length) throw makeErr('ARCHIVE_CORRUPT', 'كتلة LZMA2 غير مضغوطة ناقصة.');
        const uncompSize = ((src[pos] << 8) | src[pos + 1]) + 1;
        pos += 2;
        if (pos + uncompSize > src.length) throw makeErr('ARCHIVE_CORRUPT', 'بيانات LZMA2 غير مضغوطة ناقصة.');
        if (outPos + uncompSize > maxBytes) throw makeErr('ZIP_BOMB_SIZE', 'تجاوز ملف LZMA2 المفكوك الحد الأقصى.');
        if (outPos + uncompSize > outBuf.arr.length) outBuf.grow(outPos + uncompSize);
        outBuf.arr.set(src.subarray(pos, pos + uncompSize), outPos);
        pos += uncompSize;
        outPos += uncompSize;
        if (ctrl === 0x01 && dec) dec.resetState();
      } else if (ctrl >= 0x80) {
        // LZMA compressed chunk
        if (pos + 4 > src.length) throw makeErr('ARCHIVE_CORRUPT', 'ترويسة كتلة LZMA2 مضغوطة ناقصة.');
        const uncompHigh = (ctrl & 0x1F) << 16;
        const uncompSize = uncompHigh + ((src[pos] << 8) | src[pos + 1]) + 1;
        const compSize = ((src[pos + 2] << 8) | src[pos + 3]) + 1;
        pos += 4;
        const resetMode = (ctrl >>> 5) & 0x03; // 0=none,1=state,2=state+props,3=dict+state+props
        if (resetMode >= 2) {
          if (pos + 1 > src.length) throw makeErr('ARCHIVE_CORRUPT', 'خصائص LZMA2 مفقودة.');
          const p = parseLzmaProps(src[pos++]);
          if (resetMode === 3 || !dec) dec = createLzmaDecoderState(p.lc, p.lp, p.pb, dictSize);
          else {
            dec.lc = p.lc; dec.lp = p.lp; dec.pb = p.pb;
            dec.numPosStates = 1 << p.pb;
            dec.litProbs = makeProbArray(0x300 << (p.lc + p.lp));
            dec.resetState();
          }
        } else {
          if (!dec) throw makeErr('ARCHIVE_CORRUPT', 'كتلة LZMA2 مضغوطة قبل تهيئة الخصائص.');
          if (resetMode === 1) dec.resetState();
        }
        if (pos + compSize > src.length) throw makeErr('ARCHIVE_CORRUPT', 'بيانات LZMA2 المضغوطة ناقصة.');
        if (outPos + uncompSize > maxBytes) throw makeErr('ZIP_BOMB_SIZE', 'تجاوز ملف LZMA2 المفكوك الحد الأقصى.');
        outPos = decodeLzmaChunkWithState(dec, src, pos, pos + compSize, outBuf, outPos, outPos + uncompSize, maxBytes, false);
        pos += compSize;
      } else {
        throw makeErr('ARCHIVE_CORRUPT', `بايت تحكم غير صالح في LZMA2: 0x${ctrl.toString(16)}`);
      }
      safeRatioCheck(src.length, outPos, maxRatio);
    }
    return outBuf.arr.slice(0, outPos);
  }

  /* =====================================================================
     3. XZ Container Decoder (Pure JS — LZMA2 filter, CRC32 / CRC64 checks)
     ===================================================================== */
  function readVli(u8, state) {
    let res = 0;
    let shift = 0;
    for (let i = 0; i < 9; i++) {
      if (state.pos >= u8.length) throw makeErr('ARCHIVE_CORRUPT', 'عدد VLI غير مكتمل في XZ/7Z.');
      const b = u8[state.pos++];
      res += (b & 0x7F) * Math.pow(2, shift);
      if ((b & 0x80) === 0) return res;
      shift += 7;
    }
    throw makeErr('ARCHIVE_CORRUPT', 'عدد VLI غير صالح في XZ.');
  }

  function decodeXz(input, opts) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const maxBytes = (opts && opts.maxBytes) || DEFAULT_MAX_BYTES;
    const maxRatio = (opts && opts.maxRatio) || DEFAULT_MAX_RATIO;
    if (u8.length < 24) throw makeErr('ARCHIVE_CORRUPT', 'ملف XZ قصير جداً أو تالف.');
    if (u8[0] !== 0xFD || u8[1] !== 0x37 || u8[2] !== 0x7A || u8[3] !== 0x58 || u8[4] !== 0x5A || u8[5] !== 0x00) {
      throw makeErr('ARCHIVE_CORRUPT', 'توقيع ملف XZ غير صالح.');
    }
    const headerCrc = readU32LE(u8, 8);
    if (crc32(u8, 6, 8) !== headerCrc) {
      throw makeErr('ARCHIVE_CORRUPT', 'فشل التحقق من CRC32 لترويسة XZ.');
    }
    const checkType = u8[7] & 0x0F; // 0=none, 1=crc32, 4=crc64, 10=sha256
    const checkSize = checkType === 0 ? 0 : checkType === 1 ? 4 : checkType === 4 ? 8 : checkType === 10 ? 32 : -1;
    if (checkSize < 0) throw makeErr('ARCHIVE_CORRUPT', 'نوع التحقق في XZ غير مدعوم.');

    let pos = 12;
    const outChunks = [];
    let totalOut = 0;

    while (pos < u8.length) {
      const hdrSizeByte = u8[pos];
      if (hdrSizeByte === 0x00) break; // Index indicator
      const blkHdrLen = (hdrSizeByte + 1) * 4;
      if (pos + blkHdrLen > u8.length) throw makeErr('ARCHIVE_CORRUPT', 'ترويسة كتلة XZ غير مكتملة.');
      const calcHdrCrc = crc32(u8, pos, pos + blkHdrLen - 4);
      if (calcHdrCrc !== readU32LE(u8, pos + blkHdrLen - 4)) {
        throw makeErr('ARCHIVE_CORRUPT', 'فشل التحقق من CRC لترويسة كتلة XZ.');
      }

      const st = { pos: pos + 1 };
      const flags = u8[st.pos++];
      const numFilters = (flags & 0x03) + 1;
      const hasCompSize = (flags & 0x40) !== 0;
      const hasUncompSize = (flags & 0x80) !== 0;
      const compSize = hasCompSize ? readVli(u8, st) : -1;
      const uncompSize = hasUncompSize ? readVli(u8, st) : -1;

      const filters = [];
      for (let f = 0; f < numFilters; f++) {
        const fid = readVli(u8, st);
        const plen = readVli(u8, st);
        if (st.pos + plen > pos + blkHdrLen - 4) throw makeErr('ARCHIVE_CORRUPT', 'مرشح XZ تالف.');
        filters.push({ id: fid, props: u8.subarray(st.pos, st.pos + plen) });
        st.pos += plen;
      }
      if (numFilters !== 1 || filters[0].id !== 0x21) {
        throw makeErr('ARCHIVE_UNSUPPORTED_METHOD', 'مرشح XZ (مثل BCJ/Delta) غير مدعوم محلياً بعد؛ يدعم LZMA2 فقط.');
      }
      const lzma2DictProp = filters[0].props.length ? filters[0].props[0] : 0x18;
      pos += blkHdrLen;

      // Determine compressed data end
      let dataStart = pos;
      let chunkOut;
      if (compSize >= 0) {
        if (dataStart + compSize > u8.length) throw makeErr('ARCHIVE_CORRUPT', 'بيانات كتلة XZ ناقصة.');
        chunkOut = decodeLzma2(u8.subarray(dataStart, dataStart + compSize), lzma2DictProp, { maxBytes: maxBytes - totalOut, maxRatio });
        pos = dataStart + compSize;
      } else {
        // Walk LZMA2 chunks until 0x00 terminator
        const slice = u8.subarray(dataStart);
        let scan = 0;
        while (scan < slice.length) {
          const c = slice[scan++];
          if (c === 0) break;
          if (c === 1 || c === 2) {
            if (scan + 2 > slice.length) throw makeErr('ARCHIVE_CORRUPT', 'نهاية مفاجئة لكتلة XZ.');
            const sz = ((slice[scan] << 8) | slice[scan + 1]) + 1;
            scan += 2 + sz;
          } else if (c >= 0x80) {
            if (scan + 4 > slice.length) throw makeErr('ARCHIVE_CORRUPT', 'نهاية مفاجئة لكتلة XZ.');
            const reset = (c >>> 5) & 3;
            const sz = ((slice[scan + 2] << 8) | slice[scan + 3]) + 1;
            scan += 4 + (reset >= 2 ? 1 : 0) + sz;
          } else {
            throw makeErr('ARCHIVE_CORRUPT', 'بيانات LZMA2 غير صالحة داخل XZ.');
          }
        }
        chunkOut = decodeLzma2(slice.subarray(0, scan), lzma2DictProp, { maxBytes: maxBytes - totalOut, maxRatio });
        pos = dataStart + scan;
      }

      if (uncompSize >= 0 && chunkOut.length !== uncompSize) {
        throw makeErr('ARCHIVE_CORRUPT', 'الحجم المفكوك لكتلة XZ لا يطابق القيمة المسجلة.');
      }

      // 4-byte block padding
      while ((pos - dataStart) % 4 !== 0) {
        if (pos >= u8.length || u8[pos] !== 0) throw makeErr('ARCHIVE_CORRUPT', 'حشو كتلة XZ غير صالح.');
        pos++;
      }

      // Check integrity
      if (checkSize > 0) {
        if (pos + checkSize > u8.length) throw makeErr('ARCHIVE_CORRUPT', 'بصمة سلامة كتلة XZ مفقودة.');
        if (checkType === 1 && opts?.strictCrc !== false) {
          const expected = readU32LE(u8, pos);
          if (crc32(chunkOut) !== expected) throw makeErr('ARCHIVE_CORRUPT', 'فشل التحقق من CRC32 لكتلة XZ.');
        } else if (checkType === 4 && typeof BigInt === 'function' && opts?.strictCrc !== false) {
          const calc = crc64xz(chunkOut);
          let expected = 0n;
          for (let i = 0; i < 8; i++) expected |= BigInt(u8[pos + i]) << BigInt(i * 8);
          if (calc !== null && calc !== expected) throw makeErr('ARCHIVE_CORRUPT', 'فشل التحقق من CRC64 لكتلة XZ.');
        }
        pos += checkSize;
      }

      totalOut += chunkOut.length;
      if (totalOut > maxBytes) throw makeErr('ZIP_BOMB_SIZE', 'تجاوز ملف XZ المفكوك الحد الأقصى للذاكرة.');
      safeRatioCheck(u8.length, totalOut, maxRatio);
      outChunks.push(chunkOut);
    }

    const out = new Uint8Array(totalOut);
    let o = 0;
    for (const c of outChunks) { out.set(c, o); o += c.length; }
    return out;
  }

  /* =====================================================================
     4. 7Z Archive Parser (Pure JS — Copy / Deflate / LZMA / LZMA2 / BZip2)
     ===================================================================== */
  const k7z = {
    End: 0x00, Header: 0x01, MainStreamsInfo: 0x04, FilesInfo: 0x05,
    PackInfo: 0x06, UnPackInfo: 0x07, SubStreamsInfo: 0x08, Size: 0x09,
    CRC: 0x0A, Folder: 0x0B, CodersUnPackSize: 0x0C, NumUnPackStream: 0x0D,
    EmptyStream: 0x0E, EmptyFile: 0x0F, Name: 0x11, EncodedHeader: 0x17
  };

  function read7zU64(u8, st) {
    if (st.pos >= u8.length) throw makeErr('ARCHIVE_CORRUPT', 'نهاية غير متوقعة في ترويسة 7Z.');
    const first = u8[st.pos++];
    let mask = 0x80;
    let val = 0;
    for (let i = 0; i < 8; i++) {
      if ((first & mask) === 0) {
        const high = (first & (mask - 1)) * Math.pow(2, 8 * i);
        return val + high;
      }
      if (st.pos >= u8.length) throw makeErr('ARCHIVE_CORRUPT', 'عدد 7Z U64 ناقص.');
      val += u8[st.pos++] * Math.pow(2, 8 * i);
      mask >>>= 1;
    }
    return val;
  }

  function read7zBitVector(u8, st, count) {
    const bits = new Uint8Array(count);
    let mask = 0;
    let b = 0;
    for (let i = 0; i < count; i++) {
      if (mask === 0) {
        if (st.pos >= u8.length) throw makeErr('ARCHIVE_CORRUPT', 'متجه بتات 7Z ناقص.');
        b = u8[st.pos++];
        mask = 0x80;
      }
      bits[i] = (b & mask) !== 0 ? 1 : 0;
      mask >>>= 1;
    }
    return bits;
  }

  function parse7zDigests(u8, st, count) {
    const allDefined = u8[st.pos++];
    const defined = allDefined ? new Uint8Array(count).fill(1) : read7zBitVector(u8, st, count);
    const crcs = new Array(count).fill(null);
    for (let i = 0; i < count; i++) {
      if (defined[i]) {
        crcs[i] = readU32LE(u8, st.pos);
        st.pos += 4;
      }
    }
    return crcs;
  }

  function parse7zStreamsInfo(u8, st) {
    let packPos = 0, packSizes = [], folders = [], subCounts = [], subSizes = [], subCrcs = [];
    while (st.pos < u8.length) {
      const id = u8[st.pos++];
      if (id === k7z.End) break;
      if (id === k7z.PackInfo) {
        packPos = read7zU64(u8, st);
        const numPack = read7zU64(u8, st);
        while (st.pos < u8.length) {
          const pid = u8[st.pos++];
          if (pid === k7z.End) break;
          if (pid === k7z.Size) {
            packSizes = [];
            for (let i = 0; i < numPack; i++) packSizes.push(read7zU64(u8, st));
          } else if (pid === k7z.CRC) {
            parse7zDigests(u8, st, numPack);
          } else {
            throw makeErr('ARCHIVE_CORRUPT', `خاصية PackInfo غير معروفة في 7Z: ${pid}`);
          }
        }
      } else if (id === k7z.UnPackInfo) {
        const fid = u8[st.pos++];
        if (fid !== k7z.Folder) throw makeErr('ARCHIVE_CORRUPT', 'قسم Folder مفقود في UnPackInfo بملف 7Z.');
        const numFolders = read7zU64(u8, st);
        const ext = u8[st.pos++];
        if (ext !== 0) throw makeErr('ARCHIVE_CORRUPT', 'مجلدات 7Z الخارجية غير مدعومة.');
        folders = [];
        for (let i = 0; i < numFolders; i++) {
          const numCoders = read7zU64(u8, st);
          const coders = [];
          let totalIn = 0, totalOut = 0;
          for (let c = 0; c < numCoders; c++) {
            const flags = u8[st.pos++];
            const idSize = flags & 0x0F;
            const isComplex = (flags & 0x10) !== 0;
            const hasAttr = (flags & 0x20) !== 0;
            const methodBytes = u8.subarray(st.pos, st.pos + idSize);
            st.pos += idSize;
            const numIn = isComplex ? read7zU64(u8, st) : 1;
            const numOut = isComplex ? read7zU64(u8, st) : 1;
            let props = new Uint8Array(0);
            if (hasAttr) {
              const pLen = read7zU64(u8, st);
              props = u8.subarray(st.pos, st.pos + pLen);
              st.pos += pLen;
            }
            coders.push({ method: Array.from(methodBytes).map(x => x.toString(16).padStart(2, '0')).join(''), props, numIn, numOut });
            totalIn += numIn;
            totalOut += numOut;
          }
          const numBind = totalOut - 1;
          for (let b = 0; b < numBind; b++) { read7zU64(u8, st); read7zU64(u8, st); }
          const numPacked = totalIn - numBind;
          const packedIndices = [];
          if (numPacked > 1) {
            for (let p = 0; p < numPacked; p++) packedIndices.push(read7zU64(u8, st));
          }
          folders.push({ coders, unpackSizes: [], crc: null });
        }
        while (st.pos < u8.length) {
          const uid = u8[st.pos++];
          if (uid === k7z.End) break;
          if (uid === k7z.CodersUnPackSize) {
            for (const f of folders) {
              const outCount = f.coders.reduce((s, c) => s + c.numOut, 0);
              for (let k = 0; k < outCount; k++) f.unpackSizes.push(read7zU64(u8, st));
            }
          } else if (uid === k7z.CRC) {
            const crcs = parse7zDigests(u8, st, folders.length);
            for (let i = 0; i < folders.length; i++) folders[i].crc = crcs[i];
          } else {
            throw makeErr('ARCHIVE_CORRUPT', `خاصية UnPackInfo غير معروفة في 7Z: ${uid}`);
          }
        }
      } else if (id === k7z.SubStreamsInfo) {
        subCounts = folders.map(() => 1);
        while (st.pos < u8.length) {
          const sid = u8[st.pos++];
          if (sid === k7z.End) break;
          if (sid === k7z.NumUnPackStream) {
            for (let i = 0; i < folders.length; i++) subCounts[i] = read7zU64(u8, st);
          } else if (sid === k7z.Size) {
            subSizes = [];
            for (let i = 0; i < folders.length; i++) {
              const cnt = subCounts[i];
              const folderTotal = folders[i].unpackSizes[folders[i].unpackSizes.length - 1] || 0;
              let acc = 0;
              for (let j = 0; j < cnt - 1; j++) {
                const sz = read7zU64(u8, st);
                subSizes.push(sz);
                acc += sz;
              }
              subSizes.push(Math.max(0, folderTotal - acc));
            }
          } else if (sid === k7z.CRC) {
            const totalStreams = subCounts.reduce((a, b) => a + b, 0);
            subCrcs = parse7zDigests(u8, st, totalStreams);
          } else {
            throw makeErr('ARCHIVE_CORRUPT', `خاصية SubStreamsInfo غير معروفة في 7Z: ${sid}`);
          }
        }
      }
    }
    if (!subCounts.length) subCounts = folders.map(() => 1);
    if (!subSizes.length) {
      for (let i = 0; i < folders.length; i++) {
        subSizes.push(folders[i].unpackSizes[folders[i].unpackSizes.length - 1] || 0);
      }
    }
    return { packPos, packSizes, folders, subCounts, subSizes, subCrcs };
  }

  async function decode7zFolder(bodyU8, startOffset, packSize, folder, opts) {
    if (!folder || folder.coders.length !== 1) {
      const methods = folder ? folder.coders.map(c => c.method) : [];
      if (methods.some(m => m === '06f10701')) {
        throw makeErr('ARCHIVE_ENCRYPTED', 'أرشيف 7Z محمي بكلمة مرور (تشفير AES-256).');
      }
      throw makeErr('ARCHIVE_UNSUPPORTED_METHOD', 'أرشيف 7Z يستخدم سلسلة مرشحات متعددة غير مدعومة محلياً.');
    }
    const coder = folder.coders[0];
    const packed = bodyU8.subarray(startOffset, startOffset + packSize);
    const outSize = folder.unpackSizes[folder.unpackSizes.length - 1];
    const maxBytes = (opts && opts.maxBytes) || DEFAULT_MAX_BYTES;
    if (outSize > maxBytes) throw makeErr('ZIP_BOMB_SIZE', 'تجاوز حجم الملف داخل 7Z الحد الأقصى المسموح.');

    let data;
    if (coder.method === '00') {
      data = packed.slice(); // Copy
    } else if (coder.method === '040108') {
      data = await inflateRawBytes(packed, maxBytes); // Deflate
    } else if (coder.method === '030101') {
      data = decodeLzmaRaw(packed, coder.props, outSize, opts); // LZMA1
    } else if (coder.method === '21') {
      const prop = coder.props.length ? coder.props[0] : 0x18;
      data = decodeLzma2(packed, prop, opts); // LZMA2
    } else if (coder.method === '040202') {
      data = decodeBzip2(packed, opts); // BZip2
    } else if (coder.method === '06f10701') {
      throw makeErr('ARCHIVE_ENCRYPTED', 'أرشيف 7Z محمي بكلمة مرور (AES-256).');
    } else if (coder.method === '030401') {
      throw makeErr('ARCHIVE_UNSUPPORTED_METHOD', 'أرشيف 7Z مضغوط بطريقة PPMd غير المدعومة محلياً.');
    } else {
      throw makeErr('ARCHIVE_UNSUPPORTED_METHOD', `طريقة ضغط 7Z غير مدعومة محلياً (0x${coder.method}).`);
    }
    if (folder.crc !== null && opts?.strictCrc !== false && crc32(data) !== folder.crc) {
      throw makeErr('ARCHIVE_CORRUPT', 'فشل التحقق من سلامة CRC لبيانات 7Z.');
    }
    return data;
  }

  function parse7zFilesInfo(u8, st) {
    const numFiles = read7zU64(u8, st);
    const names = new Array(numFiles).fill('');
    let emptyStream = new Uint8Array(numFiles);
    let emptyFile = [];
    while (st.pos < u8.length) {
      const pid = u8[st.pos++];
      if (pid === k7z.End) break;
      const size = read7zU64(u8, st);
      const end = st.pos + size;
      if (pid === k7z.Name) {
        const ext = u8[st.pos++];
        if (ext === 0) {
          const td = new TextDecoder('utf-16le');
          let idx = 0;
          let curStart = st.pos;
          while (st.pos + 1 < end && idx < numFiles) {
            if (u8[st.pos] === 0 && u8[st.pos + 1] === 0) {
              names[idx++] = td.decode(u8.subarray(curStart, st.pos));
              st.pos += 2;
              curStart = st.pos;
            } else {
              st.pos += 2;
            }
          }
        }
      } else if (pid === k7z.EmptyStream) {
        emptyStream = read7zBitVector(u8, st, numFiles);
      } else if (pid === k7z.EmptyFile) {
        let esCnt = 0;
        for (let i = 0; i < numFiles; i++) if (emptyStream[i]) esCnt++;
        emptyFile = read7zBitVector(u8, st, esCnt);
      }
      st.pos = end;
    }
    const files = [];
    let efIdx = 0;
    for (let i = 0; i < numFiles; i++) {
      const isEmpty = emptyStream[i] === 1;
      const isDir = isEmpty && emptyFile[efIdx++] === 0;
      files.push({ rawName: names[i], isEmpty, isDir });
    }
    return files;
  }

  async function parse7z(input, opts) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const maxEntries = (opts && opts.maxEntries) || 20000;
    if (u8.length < 32) throw makeErr('ARCHIVE_CORRUPT', 'ملف 7Z قصير جداً أو تالف.');
    if (u8[0] !== 0x37 || u8[1] !== 0x7A || u8[2] !== 0xBC || u8[3] !== 0xAF || u8[4] !== 0x27 || u8[5] !== 0x1C) {
      throw makeErr('ARCHIVE_CORRUPT', 'توقيع ملف 7Z غير صالح.');
    }
    const nextHeaderOffset = readU64LE(u8, 12);
    const nextHeaderSize = readU64LE(u8, 20);
    const bodyStart = 32;
    if (bodyStart + nextHeaderOffset + nextHeaderSize > u8.length) {
      throw makeErr('ARCHIVE_CORRUPT', 'ترويسة 7Z تتجاوز حجم الملف.');
    }
    let headerBytes = u8.subarray(bodyStart + nextHeaderOffset, bodyStart + nextHeaderOffset + nextHeaderSize);
    if (!headerBytes.length) throw makeErr('ARCHIVE_CORRUPT', 'ترويسة 7Z فارغة.');

    // Decode EncodedHeader if present
    if (headerBytes[0] === k7z.EncodedHeader) {
      const est = { pos: 1 };
      const info = parse7zStreamsInfo(headerBytes, est);
      if (!info.folders.length) throw makeErr('ARCHIVE_CORRUPT', 'EncodedHeader في 7Z بلا مجلدات.');
      const pSize = info.packSizes[0] || 0;
      headerBytes = await decode7zFolder(u8, bodyStart + info.packPos, pSize, info.folders[0], opts);
    }

    if (headerBytes[0] !== k7z.Header) {
      throw makeErr('ARCHIVE_CORRUPT', 'ترويسة 7Z غير متوقعة.');
    }
    const st = { pos: 1 };
    let streamsInfo = null;
    let filesInfo = [];
    while (st.pos < headerBytes.length) {
      const id = headerBytes[st.pos++];
      if (id === k7z.End) break;
      if (id === k7z.MainStreamsInfo) {
        streamsInfo = parse7zStreamsInfo(headerBytes, st);
      } else if (id === k7z.FilesInfo) {
        filesInfo = parse7zFilesInfo(headerBytes, st);
      }
    }
    if (filesInfo.length > maxEntries) {
      throw makeErr('ZIP_BOMB_ENTRIES', 'تجاوز عدد الملفات في أرشيف 7Z الحد الأقصى المسموح.');
    }

    // Build virtual folder cache for lazy extraction
    const entries = new Map();
    const blocked = [];
    const folderCache = new Map();
    let streamIdx = 0;
    let packOffset = streamsInfo ? (bodyStart + streamsInfo.packPos) : bodyStart;
    const folderRanges = [];
    if (streamsInfo) {
      for (let fi = 0; fi < streamsInfo.folders.length; fi++) {
        const pSize = streamsInfo.packSizes[fi] || 0;
        folderRanges.push({ folderIdx: fi, offset: packOffset, packSize: pSize, folder: streamsInfo.folders[fi], count: streamsInfo.subCounts[fi] || 1 });
        packOffset += pSize;
      }
    }

    let curFolderIdx = 0;
    let curSubIdx = 0;
    let curSubOffset = 0;
    for (const f of filesInfo) {
      if (f.isDir) continue;
      const safe = sanitizePath(f.rawName);
      if (safe === null || !safe) {
        blocked.push({ path: f.rawName, code: 'PATH_TRAVERSAL', reason: 'مسار غير آمن خارج مجلد الأرشيف.' });
        if (!f.isEmpty) streamIdx++;
        continue;
      }
      if (f.isEmpty) {
        entries.set(safe, { name: safe, size: 0, compressedSize: 0, isEmpty: true, encrypted: false });
      } else {
        // Advance folder cursor
        while (curFolderIdx < folderRanges.length && curSubIdx >= folderRanges[curFolderIdx].count) {
          curFolderIdx++;
          curSubIdx = 0;
          curSubOffset = 0;
        }
        const fr = folderRanges[curFolderIdx];
        const size = (streamsInfo && streamsInfo.subSizes[streamIdx]) || 0;
        const encrypted = Boolean(fr && fr.folder.coders.some(c => c.method === '06f10701'));
        entries.set(safe, {
          name: safe,
          size,
          compressedSize: fr ? fr.packSize : 0,
          encrypted,
          _fr: fr,
          _subOffset: curSubOffset,
          _subSize: size,
          _crc: (streamsInfo && streamsInfo.subCrcs[streamIdx]) ?? null
        });
        curSubOffset += size;
        curSubIdx++;
        streamIdx++;
      }
    }

    return {
      format: '7z',
      entries,
      blocked,
      async readEntry(name) {
        const ent = entries.get(name);
        if (!ent) throw makeErr('ENTRY_NOT_FOUND', `لم يُعثر على الملف داخل 7Z: ${name}`);
        if (ent.isEmpty) return new Uint8Array(0);
        if (ent.encrypted) throw makeErr('ARCHIVE_ENCRYPTED', `الملف مشفّر داخل 7Z (AES-256): ${name}`);
        const fr = ent._fr;
        if (!fr) throw makeErr('ARCHIVE_CORRUPT', `معلومات الضغط مفقودة للملف: ${name}`);
        let raw = folderCache.get(fr.folderIdx);
        if (!raw) {
          raw = await decode7zFolder(u8, fr.offset, fr.packSize, fr.folder, opts);
          folderCache.set(fr.folderIdx, raw);
        }
        const out = raw.subarray(ent._subOffset, ent._subOffset + ent._subSize).slice();
        if (ent._crc !== null && opts?.strictCrc !== false && crc32(out) !== ent._crc) {
          throw makeErr('ARCHIVE_CORRUPT', `فشل التحقق من سلامة الملف داخل 7Z: ${name}`);
        }
        return out;
      }
    };
  }

  /* =====================================================================
     5. RAR4 / RAR5 Header Reader + STORE Extractor (Zero UnRAR restricted code)
     ===================================================================== */
  function readRarVint(u8, st) {
    let val = 0;
    let shift = 0;
    for (let i = 0; i < 10; i++) {
      if (st.pos >= u8.length) throw makeErr('ARCHIVE_CORRUPT', 'عدد vint غير مكتمل في ترويسة RAR5.');
      const b = u8[st.pos++];
      val += (b & 0x7F) * Math.pow(2, shift);
      if ((b & 0x80) === 0) return val;
      shift += 7;
    }
    throw makeErr('ARCHIVE_CORRUPT', 'عدد vint غير صالح في RAR5.');
  }

  function decodeRar4UnicodeName(nameBytes, nameLen) {
    // Standard ASCII/UTF-8 fallback for non-encoded names
    const td = new TextDecoder('utf-8', { fatal: false });
    if (nameBytes.indexOf(0) < 0) return td.decode(nameBytes.subarray(0, nameLen));
    const nul = nameBytes.indexOf(0);
    const std = nameBytes.subarray(0, nul);
    const enc = nameBytes.subarray(nul + 1, nameLen);
    if (!enc.length) return td.decode(std);
    let out = '';
    let encPos = 0;
    let flags = 0;
    let flagBits = 0;
    const highByte = enc[encPos++];
    let stdPos = 0;
    while (encPos < enc.length) {
      if (flagBits === 0) {
        flags = enc[encPos++];
        flagBits = 8;
      }
      const mode = (flags >>> 6) & 0x03;
      flags = (flags << 2) & 0xFF;
      flagBits -= 2;
      if (mode === 0) {
        out += String.fromCharCode(enc[encPos++]);
      } else if (mode === 1) {
        out += String.fromCharCode((highByte << 8) | enc[encPos++]);
      } else if (mode === 2) {
        const lo = enc[encPos++];
        const hi = enc[encPos++];
        out += String.fromCharCode((hi << 8) | lo);
      } else {
        let len = enc[encPos++];
        if (len & 0x80) {
          const corr = enc[encPos++];
          const cnt = (len & 0x7F) + 2;
          for (let i = 0; i < cnt && stdPos < std.length; i++) {
            out += String.fromCharCode((highByte << 8) | ((std[stdPos++] + corr) & 0xFF));
          }
        } else {
          const cnt = len + 2;
          for (let i = 0; i < cnt && stdPos < std.length; i++) {
            out += String.fromCharCode(std[stdPos++]);
          }
        }
      }
    }
    return out || td.decode(std);
  }

  function parseRar(input, opts) {
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const entries = new Map();
    const blocked = [];
    if (u8.length < 16) throw makeErr('ARCHIVE_CORRUPT', 'ملف RAR قصير جداً أو تالف.');
    const isSig = u8[0] === 0x52 && u8[1] === 0x61 && u8[2] === 0x72 && u8[3] === 0x21 && u8[4] === 0x1A && u8[5] === 0x07;
    if (!isSig) throw makeErr('ARCHIVE_CORRUPT', 'توقيع ملف RAR غير صالح.');

    const tdUtf8 = new TextDecoder('utf-8', { fatal: false });
    let rarVersion = 4;

    if (u8[6] === 0x01 && u8[7] === 0x00) {
      // RAR5
      rarVersion = 5;
      const st = { pos: 8 };
      while (st.pos + 5 <= u8.length) {
        const _hdrCrc = readU32LE(u8, st.pos); st.pos += 4;
        const hdrSize = readRarVint(u8, st);
        const hdrStart = st.pos;
        const hdrEnd = hdrStart + hdrSize;
        if (hdrEnd > u8.length) break;

        const hdrType = readRarVint(u8, st);
        const hdrFlags = readRarVint(u8, st);
        const _extraSize = (hdrFlags & 0x01) ? readRarVint(u8, st) : 0;
        const dataSize = (hdrFlags & 0x02) ? readRarVint(u8, st) : 0;

        if (hdrType === 4) {
          // Archive encryption header — all filenames are encrypted
          throw makeErr('ARCHIVE_ENCRYPTED', 'أرشيف RAR5 مشفّر بالكامل (ترويسات محمية بكلمة مرور).');
        }
        if (hdrType === 5) break; // End of archive
        if (hdrType === 2) {
          const fileFlags = readRarVint(u8, st);
          const unpSize = readRarVint(u8, st);
          const _attrs = readRarVint(u8, st);
          if (fileFlags & 0x02) st.pos += 4; // mtime
          if (fileFlags & 0x04) st.pos += 4; // data CRC
          const compInfo = readRarVint(u8, st);
          const _hostOs = readRarVint(u8, st);
          const nameLen = readRarVint(u8, st);
          const rawName = tdUtf8.decode(u8.subarray(st.pos, st.pos + nameLen));
          const isDir = (fileFlags & 0x01) !== 0;
          const compMethod = (compInfo >>> 7) & 0x07; // 0 = STORE
          const encrypted = (hdrFlags & 0x01) !== 0 && _extraSize > 0 && hasRar5EncRecord(u8, hdrEnd - _extraSize, hdrEnd);
          const safe = sanitizePath(rawName);
          if (!isDir) {
            if (safe === null || !safe) {
              blocked.push({ path: rawName, code: 'PATH_TRAVERSAL', reason: 'مسار غير آمن خارج مجلد الأرشيف.' });
            } else {
              entries.set(safe, {
                name: safe,
                size: unpSize,
                compressedSize: dataSize,
                method: compMethod,
                stored: compMethod === 0,
                encrypted,
                rarVersion: 5,
                dataOffset: hdrEnd
              });
            }
          }
        }
        st.pos = hdrEnd + dataSize;
      }
    } else if (u8[6] === 0x00) {
      // RAR4
      rarVersion = 4;
      let pos = 7;
      while (pos + 7 <= u8.length) {
        const hdrType = u8[pos + 2];
        const hdrFlags = u8[pos + 3] | (u8[pos + 4] << 8);
        const hdrSize = u8[pos + 5] | (u8[pos + 6] << 8);
        if (hdrSize < 7 || pos + hdrSize > u8.length) break;

        if (hdrType === 0x73) {
          // Main archive header
          if (hdrFlags & 0x0080) {
            throw makeErr('ARCHIVE_ENCRYPTED', 'أرشيف RAR4 مشفّر بالكامل (ترويسات محمية بكلمة مرور).');
          }
        } else if (hdrType === 0x7B) {
          break; // End of archive
        } else if (hdrType === 0x74) {
          // File header
          let p = pos + 7;
          const packSize = readU32LE(u8, p); p += 4;
          const unpSize = readU32LE(u8, p); p += 4;
          p += 1 + 4 + 4 + 1; // hostOs, crc, ftime, unpVer
          const method = u8[p++]; // 0x30 = STORE
          const nameSize = u8[p] | (u8[p + 1] << 8); p += 2;
          p += 4; // attr
          let fullPack = packSize;
          let fullUnp = unpSize;
          if (hdrFlags & 0x0100) {
            const hiPack = readU32LE(u8, p); p += 4;
            const hiUnp = readU32LE(u8, p); p += 4;
            fullPack = hiPack * 0x100000000 + packSize;
            fullUnp = hiUnp * 0x100000000 + unpSize;
          }
          const nameBuf = u8.subarray(p, Math.min(p + nameSize, pos + hdrSize));
          const isUnicode = (hdrFlags & 0x0200) !== 0;
          const rawName = isUnicode ? decodeRar4UnicodeName(nameBuf, nameBuf.length) : tdUtf8.decode(nameBuf);
          const isDir = (hdrFlags & 0x00E0) === 0x00E0;
          const encrypted = (hdrFlags & 0x0004) !== 0;
          const safe = sanitizePath(rawName);
          if (!isDir) {
            if (safe === null || !safe) {
              blocked.push({ path: rawName, code: 'PATH_TRAVERSAL', reason: 'مسار غير آمن خارج مجلد الأرشيف.' });
            } else {
              entries.set(safe, {
                name: safe,
                size: fullUnp,
                compressedSize: fullPack,
                method,
                stored: method === 0x30,
                encrypted,
                rarVersion: 4,
                dataOffset: pos + hdrSize
              });
            }
          }
          pos = pos + hdrSize + fullPack;
          continue;
        }
        const addSize = (hdrFlags & 0x8000) ? readU32LE(u8, pos + 7) : 0;
        pos = pos + hdrSize + addSize;
      }
    } else {
      throw makeErr('ARCHIVE_CORRUPT', 'إصدار RAR غير معروف.');
    }

    return {
      format: 'rar',
      rarVersion,
      entries,
      blocked,
      async readEntry(name) {
        const ent = entries.get(name);
        if (!ent) throw makeErr('ENTRY_NOT_FOUND', `لم يُعثر على الملف داخل RAR: ${name}`);
        if (ent.encrypted) throw makeErr('ARCHIVE_ENCRYPTED', `الملف مشفّر داخل RAR (محمي بكلمة مرور): ${name}`);
        if (!ent.stored) {
          throw makeErr(
            'RAR_PROPRIETARY_COMPRESSION',
            `الملف داخل RAR${ent.rarVersion} مضغوط بخوارزمية RAR المملوكة. لأسباب قانونية وتجارية لا يتضمن التطبيق كود UnRAR المقيّد ترخيصاً؛ يُرجى تحويل الأرشيف إلى ZIP أو 7Z أو TAR أو حفظه بوضع STORE.`
          );
        }
        if (ent.dataOffset + ent.compressedSize > u8.length) {
          throw makeErr('ARCHIVE_CORRUPT', `بيانات الملف داخل RAR ناقصة أو تالفة: ${name}`);
        }
        const maxBytes = (opts && opts.maxBytes) || DEFAULT_MAX_BYTES;
        if (ent.compressedSize > maxBytes) throw makeErr('ZIP_BOMB_SIZE', 'تجاوز الملف الحد الأقصى للذاكرة.');
        return u8.slice(ent.dataOffset, ent.dataOffset + ent.compressedSize);
      }
    };
  }

  function hasRar5EncRecord(u8, start, end) {
    const st = { pos: Math.max(0, start) };
    while (st.pos < end) {
      try {
        const rSize = readRarVint(u8, st);
        const rStart = st.pos;
        const rType = readRarVint(u8, st);
        if (rType === 1) return true; // CRYPT extra record
        st.pos = rStart + rSize;
      } catch (_) {
        break;
      }
    }
    return false;
  }

  const api = {
    crc32,
    crc32Bz2,
    crc64xz,
    decodeBzip2,
    decodeLzmaRaw,
    decodeLzma2,
    decodeXz,
    parse7z,
    parseRar,
    sanitizePath
  };

  root.MaktabatunaArchiveCodecs = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
