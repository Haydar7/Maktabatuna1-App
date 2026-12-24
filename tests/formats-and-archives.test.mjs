import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'maktabatuna-fmt-test-'));

after(() => {
  try {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  } catch (_) {}
});

function loadBrowserScripts() {
  const ctx = {
    console,
    Uint8Array,
    Uint16Array,
    Uint32Array,
    Int32Array,
    Float32Array,
    Float64Array,
    ArrayBuffer,
    DataView,
    TextDecoder,
    TextEncoder,
    Blob,
    File,
    DecompressionStream,
    CompressionStream,
    TransformStream,
    Response,
    URL,
    Promise,
    Map,
    Set,
    WeakMap,
    Date,
    Math,
    JSON,
    RegExp,
    Error,
    TypeError,
    RangeError,
    BigInt,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Symbol,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    setTimeout,
    clearTimeout,
    crypto: globalThis.crypto,
    atob: globalThis.atob,
    btoa: globalThis.btoa,
    structuredClone: globalThis.structuredClone,
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  ctx.window = ctx;
  vm.createContext(ctx);

  const files = [
    'public/maktabatuna/js/24-format-registry.js',
    'public/maktabatuna/js/19-footnote-engine.js',
    'public/maktabatuna/js/25-archive-codecs.js',
    'public/maktabatuna/js/26-legacy-parsers.js',
    'public/maktabatuna/js/15-archive-engine.js',
    'public/maktabatuna/js/16-format-parsers.js',
    'public/maktabatuna/js/22-ocr-coordinator.js',
  ];
  for (const rel of files) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
  return ctx;
}

const env = loadBrowserScripts();
const REG = env.MaktabatunaFormatRegistry;
const CODECS = env.MaktabatunaArchiveCodecs;
const LEGACY = env.MaktabatunaLegacyParsers;
const ARCH = env.MaktabatunaArchive;
const FP = env.MaktabatunaFormats;
const OCR = env.MaktabatunaOcr;
const FN = env.MaktabatunaFootnoteEngine;

function runPythonFixtures() {
  const pyScript = String.raw`
import bz2, gzip, io, json, lzma, os, struct, tarfile, zipfile, zlib, sys

out_dir = sys.argv[1]

def write_bin(name, data):
    p = os.path.join(out_dir, name)
    with open(p, 'wb') as f:
        f.write(data)
    return p

# 1. Sample Arabic text (single & multi-block)
ar_short = "بسم الله الرحمن الرحيم\nمقدمة كتاب البيان والتبيين للجاحظ.\nهذا نص عربي لاختبار الضغط والفك المحلي بدقة كاملة.\n".encode('utf-8')
ar_big = (("الفصل الأول: في فضل العلم والبيان ومعرفة الصيغ والكتب العربية القديمة والحديثة. " * 220) + "\n" +
          ("الفصل الثاني: نماذج متكررة وبيانات متنوعة لاختبار كتل متعددة من الضغط. " * 300) + "\n" +
          "".join(f"سطر {i}: رقم {i*17 % 997} نص {chr(0x0627 + (i % 28))}\n" for i in range(4000))).encode('utf-8')

# 2. BZ2 (level 1 multi-block + level 9 single-block)
write_bin('ar_short.txt.bz2', bz2.compress(ar_short, compresslevel=9))
write_bin('ar_big.txt.bz2', bz2.compress(ar_big, compresslevel=1))  # 100KB blocks => multi-block!
write_bin('empty.bz2', bz2.compress(b''))

# 3. XZ (CRC32, CRC64, None, and BCJ filter to test honest rejection)
write_bin('ar_short.txt.xz', lzma.compress(ar_short, format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC64))
write_bin('ar_short_crc32.xz', lzma.compress(ar_short, format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC32))
write_bin('ar_big.txt.xz', lzma.compress(ar_big, format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC64, preset=1))
write_bin('ar_bcj.xz', lzma.compress(ar_short, format=lzma.FORMAT_XZ, filters=[
    {"id": lzma.FILTER_X86},
    {"id": lzma.FILTER_LZMA2, "preset": 1},
]))

# 4. LZMA1 raw + props (for 7Z LZMA1)
lzma_alone = lzma.compress(ar_short, format=lzma.FORMAT_ALONE, filters=[
    {"id": lzma.FILTER_LZMA1, "lc": 3, "lp": 0, "pb": 2, "dict_size": 65536}
])
lzma1_props = lzma_alone[:5]
lzma1_stream = lzma_alone[13:]
write_bin('lzma1_props.bin', lzma1_props)
write_bin('lzma1_stream.bin', lzma1_stream)

# 5. TAR.BZ2 & TAR.XZ & TAR.GZ with Arabic UTF-8 filenames + GNU LongLink
def make_tar_bytes():
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w', format=tarfile.GNU_FORMAT) as tf:
        for fname, content in [
            ('مكتبة/الكتاب الأول.txt', ar_short),
            ('مجلد/مسار_طويل_جداً_' + ('كتاب_' * 20) + 'نهاية.txt', 'نص داخل مسار طويل جداً'.encode('utf-8')),
            ('sub/data.csv', 'الاسم,العمر,المدينة\nأحمد,30,الرياض\nسارة,25,القاهرة\n'.encode('utf-8')),
        ]:
            info = tarfile.TarInfo(name=fname)
            info.size = len(content)
            tf.addfile(info, io.BytesIO(content))
    return buf.getvalue()

tar_raw = make_tar_bytes()
write_bin('books.tar', tar_raw)
write_bin('books.tar.gz', gzip.compress(tar_raw))
write_bin('books.tar.bz2', bz2.compress(tar_raw, compresslevel=5))
write_bin('books.tar.xz', lzma.compress(tar_raw, format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC64))

# 6. Helper: 7Z builder (Copy, Deflate, LZMA1, LZMA2, BZip2, AES flag, path traversal)
def enc7z_u64(val):
    first_byte = 0
    mask = 0x80
    for i in range(8):
        if val < (1 << (7 * (i + 1))):
            first_byte |= (val >> (8 * i))
            out = bytes([first_byte])
            for j in range(i):
                out += bytes([(val >> (8 * j)) & 0xFF])
            return out
        first_byte |= mask
        mask >>= 1
    return bytes([0xFF]) + struct.pack('<Q', val)

def make_7z(entries_spec, method_id_bytes, compress_fn, props_bytes=b'', encrypted=False):
    # entries_spec: list of (name, raw_bytes)
    packed_chunks = []
    pack_sizes = []
    unpack_sizes = []
    crcs = []
    for name, raw in entries_spec:
        c = compress_fn(raw)
        packed_chunks.append(c)
        pack_sizes.append(len(c))
        unpack_sizes.append(len(raw))
        crcs.append(zlib.crc32(raw) & 0xFFFFFFFF)
    body = b''.join(packed_chunks)

    # Build Header
    hdr = bytearray()
    hdr.append(0x01) # Header
    # MainStreamsInfo
    hdr.append(0x04)
    # PackInfo
    hdr.append(0x06)
    hdr += enc7z_u64(0) # packPos
    hdr += enc7z_u64(len(entries_spec))
    hdr.append(0x09) # Size
    for s in pack_sizes:
        hdr += enc7z_u64(s)
    hdr.append(0x00) # End PackInfo

    # UnPackInfo
    hdr.append(0x07)
    hdr.append(0x0B) # Folder
    hdr += enc7z_u64(len(entries_spec))
    hdr.append(0x00) # external = 0
    for _ in entries_spec:
        hdr += enc7z_u64(1) # numCoders
        flags = len(method_id_bytes)
        if props_bytes:
            flags |= 0x20
        hdr.append(flags)
        hdr += method_id_bytes
        if props_bytes:
            hdr += enc7z_u64(len(props_bytes))
            hdr += props_bytes
    hdr.append(0x0C) # CodersUnPackSize
    for s in unpack_sizes:
        hdr += enc7z_u64(s)
    hdr.append(0x0A) # CRC
    hdr.append(1) # allDefined
    for c in crcs:
        hdr += struct.pack('<I', c)
    hdr.append(0x00) # End UnPackInfo
    hdr.append(0x00) # End MainStreamsInfo

    # FilesInfo
    hdr.append(0x05)
    hdr += enc7z_u64(len(entries_spec))
    names_raw = b''.join((name.encode('utf-16le') + b'\x00\x00') for name, _ in entries_spec)
    hdr.append(0x11) # Name
    hdr += enc7z_u64(1 + len(names_raw))
    hdr.append(0x00) # external = 0
    hdr += names_raw
    hdr.append(0x00) # End FilesInfo
    hdr.append(0x00) # End Header

    hdr_bytes = bytes(hdr)
    hdr_crc = zlib.crc32(hdr_bytes) & 0xFFFFFFFF
    start_hdr = struct.pack('<QQI', len(body), len(hdr_bytes), hdr_crc)
    start_hdr_crc = zlib.crc32(start_hdr) & 0xFFFFFFFF
    sig = b'\x37\x7a\xbc\xaf\x27\x1c\x00\x04' + struct.pack('<I', start_hdr_crc) + start_hdr
    return sig + body + hdr_bytes

def lzma2_encode_raw(data):
    c = lzma.compress(data, format=lzma.FORMAT_RAW, filters=[{"id": lzma.FILTER_LZMA2, "dict_size": 65536}])
    return c

def deflate_raw(data):
    co = zlib.compressobj(6, zlib.DEFLATED, -15)
    return co.compress(data) + co.flush()

sample_entries = [('مجلد/رسالة عربية.txt', ar_short), ('notes.txt', 'Hello 7z!'.encode('utf-8'))]
write_bin('test_copy.7z', make_7z(sample_entries, b'\x00', lambda d: d))
write_bin('test_deflate.7z', make_7z(sample_entries, b'\x04\x01\x08', deflate_raw))
write_bin('test_bzip2.7z', make_7z(sample_entries, b'\x04\x02\x02', lambda d: bz2.compress(d)))
write_bin('test_lzma2.7z', make_7z(sample_entries, b'\x21', lzma2_encode_raw, bytes([0x08])))  # dict=64KB -> prop 0x10? check formula: (2|(p&1))<<((p>>1)+11) -> p=10 -> 2<<16 = 131072
write_bin('test_aes.7z', make_7z([('secret.txt', b'encrypted')], b'\x06\xf1\x07\x01', lambda d: d, b'\x00'))
write_bin('test_ppmd.7z', make_7z([('a.txt', b'ppmd')], b'\x03\x04\x01', lambda d: d))
write_bin('test_traversal.7z', make_7z([('../evil.txt', b'bad'), ('safe.txt', b'good')], b'\x00', lambda d: d))

# 7Z with LZMA1 (single entry using props)
write_bin('test_lzma1.7z', make_7z([('arabic.txt', ar_short)], b'\x03\x01\x01', lambda d: lzma.compress(d, format=lzma.FORMAT_ALONE, filters=[{"id": lzma.FILTER_LZMA1, "lc": 3, "lp": 0, "pb": 2, "dict_size": 65536}])[13:], lzma1_props))

# 7. RAR4 (STORE Arabic UTF-8/Unicode + compressed + encrypted) & RAR5 (STORE + encrypted header)
def make_rar4(files_spec, enc_headers=False):
    out = bytearray(b'Rar!\x1a\x07\x00')
    # Main header (0x73)
    mflags = 0x0080 if enc_headers else 0x0000
    mhdr = struct.pack('<BHHHIH', 0x73, mflags, 13, 0, 0, 0)[:11]
    mh_full = struct.pack('<BHH', 0x73, mflags, 13) + b'\x00' * 6
    out += struct.pack('<H', zlib.crc32(mh_full) & 0xFFFF) + mh_full
    for fname, raw, method, encrypted in files_spec:
        name_bytes = fname.encode('utf-8')
        fflags = 0x8000 | (0x0004 if encrypted else 0)
        hdr_size = 7 + 25 + len(name_bytes)
        body = struct.pack('<BHHIIBI IBBHI'.replace(' ',''),
            0x74, fflags, hdr_size,
            len(raw), len(raw), 3,
            zlib.crc32(raw) & 0xFFFFFFFF, 0,
            29, method, len(name_bytes), 0x20
        ) + name_bytes
        crc = zlib.crc32(body) & 0xFFFF
        out += struct.pack('<H', crc) + body + raw
    # End header (0x7B)
    eh = struct.pack('<BHH', 0x7B, 0x4000, 7)
    out += struct.pack('<H', zlib.crc32(eh) & 0xFFFF) + eh
    return bytes(out)

write_bin('test_store.rar', make_rar4([('كتاب.txt', ar_short, 0x30, False), ('compressed.txt', b'xxxx', 0x33, False), ('secret.txt', b'zzzz', 0x30, True)]))
write_bin('test_enc.rar', make_rar4([('hidden.txt', b'xxxx', 0x30, False)], enc_headers=True))

def vint(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n: out.append(b | 0x80)
        else: out.append(b); break
    return bytes(out)

def make_rar5(files_spec, enc_archive=False):
    out = bytearray(b'Rar!\x1a\x07\x01\x00')
    def add_blk(htype, hflags, payload, data=b''):
        hdr = vint(htype) + vint(hflags) + (vint(len(data)) if (hflags & 2) else b'') + payload
        sz = vint(len(hdr))
        crc = zlib.crc32(sz + hdr) & 0xFFFFFFFF
        out.extend(struct.pack('<I', crc) + sz + hdr + data)
    if enc_archive:
        add_blk(4, 0, b'\x00\x00')
    else:
        add_blk(1, 0, vint(0)) # Main archive header
        for fname, raw, method in files_spec:
            nb = fname.encode('utf-8')
            comp_info = (method << 7)
            pl = vint(0x04) + vint(len(raw)) + vint(0x20) + struct.pack('<I', zlib.crc32(raw) & 0xFFFFFFFF) + vint(comp_info) + vint(0) + vint(len(nb)) + nb
            add_blk(2, 0x02, pl, raw)
        add_blk(5, 0, vint(0)) # End
    return bytes(out)

write_bin('test_rar5.rar', make_rar5([('رواية عربية.txt', ar_short, 0), ('packed.txt', b'1234', 3)]))
write_bin('test_rar5_enc.rar', make_rar5([], enc_archive=True))

# 8. Nested ZIP (containing books.tar.bz2 + arabic txt)
zip_buf = io.BytesIO()
with zipfile.ZipFile(zip_buf, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
    zf.writestr('داخل الأرشيف/حزمة.tar.bz2', bz2.compress(tar_raw, compresslevel=3))
    zf.writestr('مقدمة.txt', ar_short)
write_bin('nested.zip', zip_buf.getvalue())

# 9. Zip Bomb fixture (10MB of zeros deflated to ~10KB)
zb_buf = io.BytesIO()
with zipfile.ZipFile(zb_buf, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
    zf.writestr('bomb.txt', b'A' * (10 * 1024 * 1024))
write_bin('zipbomb.zip', zb_buf.getvalue())
write_bin('bz2bomb.bz2', bz2.compress(b'A' * (5 * 1024 * 1024)))
write_bin('xzbomb.xz', lzma.compress(b'A' * (5 * 1024 * 1024), format=lzma.FORMAT_XZ))

# 10. OLE2 / CFBF Builder for DOC, XLS, PPT tests
def build_cfbf(streams):
    # streams: list of (name, bytes)
    sec_sz = 512
    mini_cutoff = 4096
    # Use regular sectors (>= 4096 bytes) for simplicity to avoid miniFAT ambiguity, padding smaller streams or testing MiniFAT separately
    # Actually let's support real MiniFAT too!
    mini_streams = [(n, d) for n, d in streams if len(d) < mini_cutoff]
    reg_streams = [(n, d) for n, d in streams if len(d) >= mini_cutoff]

    sectors = []
    fat = []
    def alloc_chain(data):
        if not data:
            return 0xFFFFFFFE
        start = len(sectors)
        num = (len(data) + sec_sz - 1) // sec_sz
        for i in range(num):
            chunk = data[i*sec_sz:(i+1)*sec_sz]
            sectors.append(chunk + b'\x00' * (sec_sz - len(chunk)))
            fat.append(start + i + 1 if i + 1 < num else 0xFFFFFFFE)
        return start

    # Build MiniStream
    mini_data = bytearray()
    mini_fat = []
    mini_starts = {}
    for n, d in mini_streams:
        if not d:
            mini_starts[n] = 0xFFFFFFFE
            continue
        ms = len(mini_data) // 64
        mini_starts[n] = ms
        nblocks = (len(d) + 63) // 64
        for i in range(nblocks):
            ch = d[i*64:(i+1)*64]
            mini_data.extend(ch + b'\x00' * (64 - len(ch)))
            mini_fat.append(ms + i + 1 if i + 1 < nblocks else 0xFFFFFFFE)

    mini_container_start = alloc_chain(bytes(mini_data)) if mini_data else 0xFFFFFFFE
    reg_starts = {}
    for n, d in reg_streams:
        reg_starts[n] = alloc_chain(d)

    # MiniFAT sectors
    if mini_fat:
        mf_bytes = struct.pack('<' + 'I'*len(mini_fat), *mini_fat)
        mf_start = alloc_chain(mf_bytes)
        mf_count = (len(mf_bytes) + sec_sz - 1) // sec_sz
    else:
        mf_start = 0xFFFFFFFE
        mf_count = 0

    # Directory entries (Root + streams)
    def dir_entry(name, obj_type, start_sec, size, child=0xFFFFFFFF, left=0xFFFFFFFF, right=0xFFFFFFFF):
        nb = name.encode('utf-16le') + b'\x00\x00'
        nb_pad = nb + b'\x00' * (64 - len(nb))
        return struct.pack('<64sHBBIII16sIQQQ',
            nb_pad, len(nb), obj_type, 1, left, right, child,
            b'\x00'*16, 0, 0, 0, 0
        )[:116] + struct.pack('<IQ', start_sec, size)

    dentries = [dir_entry('Root Entry', 5, mini_container_start, len(mini_data), child=1 if streams else 0xFFFFFFFF)]
    for i, (n, d) in enumerate(streams):
        is_mini = len(d) < mini_cutoff
        st = mini_starts[n] if is_mini else reg_starts[n]
        right = i + 2 if i + 1 < len(streams) else 0xFFFFFFFF
        dentries.append(dir_entry(n, 2, st, len(d), right=right))
    dir_bytes = b''.join(dentries)
    dir_start = alloc_chain(dir_bytes)

    # FAT sectors
    n_fat = 1
    while True:
        total_entries = len(fat) + n_fat
        needed = (total_entries + 127) // 128
        if needed == n_fat:
            break
        n_fat = needed
    fat_starts = []
    for i in range(n_fat):
        fat_starts.append(len(sectors))
        fat.append(0xFFFFFFFD) # FATSECT
        sectors.append(b'')
    fat_pad = fat + [0xFFFFFFFF] * (n_fat * 128 - len(fat))
    for i, fs_idx in enumerate(fat_starts):
        sectors[fs_idx] = struct.pack('<128I', *fat_pad[i*128:(i+1)*128])

    difat = fat_starts + [0xFFFFFFFF] * (109 - len(fat_starts))
    # Wait: verify exact CFBF header layout (76 bytes + 436 bytes DIFAT = 512)
    hdr = (
        b'\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1' +  # 0..7
        b'\x00'*16 +                              # 8..23 CLSID
        struct.pack('<HHHHH', 0x003E, 0x0003, 0xFFFE, 9, 6) + # 24..33
        b'\x00'*6 +                               # 34..39 reserved
        struct.pack('<IIIIIIII',
            0, n_fat, dir_start, 0, mini_cutoff,
            mf_start, mf_count, 0xFFFFFFFE
        ) +                                        # 40..71
        struct.pack('<I', 0) +                     # 72..75 numDifat=0
        struct.pack('<109I', *difat)               # 76..511
    )
    assert len(hdr) == 512, len(hdr)
    return hdr + b''.join(sectors)

# 11. Build genuine DOC (OLE2 + FIB + 1Table Clx/Pcd UTF-16LE Arabic + table)
def make_doc(text_utf16_str, encrypted=False, summary_title='عنوان الكتاب الوثائقي'):
    txt_bytes = text_utf16_str.encode('utf-16le')
    wd = bytearray(max(2048, 0x600 + len(txt_bytes)))
    struct.pack_into('<HH', wd, 0, 0xA5EC, 0x00C1) # wIdent, nFib
    flags = (0x0200) | (0x0100 if encrypted else 0) # fWhichTblStm=1Table, fEncrypted
    struct.pack_into('<H', wd, 0x0A, flags)
    struct.pack_into('<I', wd, 0x18, 0x600) # fcMin
    struct.pack_into('<I', wd, 0x4C, len(text_utf16_str)) # ccpText
    # fcClx at 0x01A2, lcbClx at 0x01A6
    # Build PlcPcd: 2 CPs (0, charLen) + 1 Pcd (8 bytes)
    cp_count = len(text_utf16_str)
    pcd = struct.pack('<HIH', 0, 0x600, 0) # fc=0x600 (UTF-16LE, bit 30 = 0)
    plcpcd = struct.pack('<II', 0, cp_count) + pcd
    clx = struct.pack('<BI', 0x02, len(plcpcd)) + plcpcd
    struct.pack_into('<II', wd, 0x01A2, 0, len(clx))
    wd[0x600:0x600+len(txt_bytes)] = txt_bytes
    # SummaryInformation with UTF-16LE title (PID 2)
    cp_sec = bytearray()
    t_b = summary_title.encode('utf-16le') + b'\x00\x00'
    prop_payload = struct.pack('<II', 31, len(summary_title)+1) + t_b
    prop_off = 8 + 8 + 8
    cp_sec = struct.pack('<II', prop_off + len(prop_payload), 2) + struct.pack('<II', 1, 24) + struct.pack('<II', 2, prop_off) + prop_payload
    # Fix codepage prop 1 at offset 24 (VT_I2 = 2, value 1200)
    cp_val = struct.pack('<IH', 2, 1200) + b'\x00\x00'
    sec = struct.pack('<II', 8 + 16 + len(cp_val) + len(prop_payload), 2)
    sec += struct.pack('<II', 1, 24) + struct.pack('<II', 2, 24 + len(cp_val))
    sec += cp_val + prop_payload
    fmtid = bytes.fromhex('e0859ff2f94f6810ab9108002b27b3d9')
    sihdr = struct.pack('<HHI16sI', 0xFFFE, 0, 0, b'\x00'*16, 1) + fmtid + struct.pack('<I', 48)
    si = sihdr + sec
    return build_cfbf([('WordDocument', bytes(wd)), ('1Table', clx), ('\x05SummaryInformation', si)])

doc_text = "الفصل الأول: مقدمة في اللغة العربية\rهذه فقرة كاملة تحتوي على نص عربي واضح.\rالاسم\x07العمر\x07\x07أحمد\x0730\x07\x07"
write_bin('sample.doc', make_doc(doc_text))
write_bin('encrypted.doc', make_doc("سري", encrypted=True))

# 12. Build genuine XLS (OLE2 + BIFF8 multi-sheet + SST + NUMBER + RK + DATE + FORMULA + Arabic)
def biff(rec_id, payload):
    return struct.pack('<HH', rec_id, len(payload)) + payload

def biff_ustr(s):
    b = s.encode('utf-16le')
    return struct.pack('<HB', len(s), 0x01) + b

def make_xls(encrypted=False):
    wb = bytearray()
    wb += biff(0x0809, struct.pack('<HHHH', 0x0600, 0x0005, 0x0000, 0x0000)) # BOF globals
    if encrypted:
        wb += biff(0x002F, b'\x00'*16) # FILEPASS
    wb += biff(0x0022, struct.pack('<H', 0)) # DATEMODE 1900
    # Custom date XF (xf 0 = general, xf 1 = date fmt 14)
    wb += biff(0x00E0, struct.pack('<HH', 0, 0) + b'\x00'*16)
    wb += biff(0x00E0, struct.pack('<HH', 0, 14) + b'\x00'*16)

    # Placeholders for BOUNDSHEET offsets
    bs1_pos = len(wb)
    s1_name = 'المبيعات'
    s1_nb = s1_name.encode('utf-16le')
    wb += biff(0x0085, struct.pack('<IHBB', 0, 0, len(s1_name), 1) + s1_nb)
    bs2_pos = len(wb)
    s2_name = 'الملخص'
    s2_nb = s2_name.encode('utf-16le')
    wb += biff(0x0085, struct.pack('<IHBB', 0, 0, len(s2_name), 1) + s2_nb)

    # SST
    strs = ['الكتاب', 'السعر', 'التاريخ', 'البيان والتبيين', 'الإجمالي']
    sst = bytearray(struct.pack('<II', len(strs), len(strs)))
    for s in strs:
        sst += biff_ustr(s)
    wb += biff(0x00FC, bytes(sst))
    wb += biff(0x000A, b'') # EOF globals

    # Sheet 1
    s1_off = len(wb)
    wb += biff(0x0809, struct.pack('<HHHH', 0x0600, 0x0010, 0, 0))
    wb += biff(0x00FD, struct.pack('<HHHI', 0, 0, 0, 0)) # A1: الكتاب
    wb += biff(0x00FD, struct.pack('<HHHI', 0, 1, 0, 1)) # B1: السعر
    wb += biff(0x00FD, struct.pack('<HHHI', 0, 2, 0, 2)) # C1: التاريخ
    wb += biff(0x00FD, struct.pack('<HHHI', 1, 0, 0, 3)) # A2: البيان والتبيين
    wb += biff(0x027E, struct.pack('<HHHI', 1, 1, 0, (42 << 2) | 0x02)) # B2: RK int 42
    wb += biff(0x0203, struct.pack('<HHHd', 1, 2, 1, 45658.0)) # C2: date 2025-01-01 (serial 45658)
    wb += biff(0x000A, b'') # EOF sheet1

    # Sheet 2
    s2_off = len(wb)
    wb += biff(0x0809, struct.pack('<HHHH', 0x0600, 0x0010, 0, 0))
    wb += biff(0x00FD, struct.pack('<HHHI', 0, 0, 0, 4)) # الإجمالي
    wb += biff(0x0006, struct.pack('<HHHdHH', 0, 1, 0, 142.5, 0, 0) + b'\x00'*4) # FORMULA cached=142.5
    wb += biff(0x000A, b'') # EOF sheet2

    struct.pack_into('<I', wb, bs1_pos + 4, s1_off)
    struct.pack_into('<I', wb, bs2_pos + 4, s2_off)
    return build_cfbf([('Workbook', bytes(wb))])

write_bin('sample.xls', make_xls())
write_bin('encrypted.xls', make_xls(encrypted=True))

# 13. Build genuine PPT (OLE2 + PowerPoint Document + SlideListWithText)
def ppt_rec(ver_inst, rec_type, payload):
    return struct.pack('<HHI', ver_inst, rec_type, len(payload)) + payload

def make_ppt(slides):
    # slides: list of (title, body)
    slwt_body = bytearray()
    for i, (title, body) in enumerate(slides):
        slwt_body += ppt_rec(0, 1011, struct.pack('<IIIII', 1, 0, 0, 0x100 + i, 0)) # SlidePersistAtom
        slwt_body += ppt_rec(0, 3999, struct.pack('<I', 0)) # TextHeaderAtom type=0 (title)
        slwt_body += ppt_rec(0, 4000, title.encode('utf-16le')) # TextCharsAtom
        slwt_body += ppt_rec(0, 3999, struct.pack('<I', 1)) # TextHeaderAtom type=1 (body)
        slwt_body += ppt_rec(0, 4000, body.encode('utf-16le')) # TextCharsAtom
    slwt = ppt_rec(0x000F, 4080, bytes(slwt_body))
    doc_atom = ppt_rec(0x000F, 1000, slwt)
    return build_cfbf([('PowerPoint Document', doc_atom)])

write_bin('sample.ppt', make_ppt([
    ('الشريحة الأولى: مدخل', 'تعريف منظومة مكتبتنا لقراءة الصيغ المتعددة محلياً.'),
    ('الشريحة الثانية: النتائج', 'دعم العربية وترتيب الشرائح وحفظ النصوص والبحث.')
]))

# 14. Build genuine MOBI / AZW / AZW3 (PalmDB + PalmDOC None & LZ77 + EXTH + DRM)
def palmdoc_lz77_compress(data):
    # Simple literal-pass LZ77 encoder valid per PalmDOC spec (1..8 literal runs)
    out = bytearray()
    i = 0
    while i < len(data):
        # Try finding back-reference match
        best_dist, best_len = 0, 0
        if i >= 3:
            window_start = max(0, i - 2047)
            for ml in range(min(10, len(data) - i), 2, -1):
                pat = data[i:i+ml]
                pos = data.find(pat, window_start, i)
                if pos >= 0:
                    best_dist = i - pos
                    best_len = ml
                    break
        if best_len >= 3:
            val = 0x8000 | (best_dist << 3) | (best_len - 3)
            out += struct.pack('>H', val)
            i += best_len
        else:
            b = data[i]
            if b == 0x20 and i + 1 < len(data) and 0x40 <= data[i+1] <= 0x7F:
                out.append(data[i+1] | 0x80)
                i += 2
            elif b == 0x00 or (0x09 <= b <= 0x7F):
                out.append(b)
                i += 1
            else:
                run = []
                while len(run) < 8 and i < len(data):
                    c = data[i]
                    if c == 0 or c >= 0x80 or (0x01 <= c <= 0x08):
                        run.append(c)
                        i += 1
                    else:
                        break
                out.append(len(run))
                out.extend(run)
    return bytes(out)

def make_mobi(html_str, title='مقدمة ابن خلدون', author='ابن خلدون', compression=1, enc_type=0, kf8=False):
    html_bytes = html_str.encode('utf-8')
    # Split into 4096-byte uncompressed records
    rec_texts = [html_bytes[i:i+4096] for i in range(0, len(html_bytes), 4096)] or [b'']
    if compression == 2:
        data_recs = [palmdoc_lz77_compress(r) for r in rec_texts]
    else:
        data_recs = rec_texts

    # Record 0: PalmDOC header (16) + MOBI header (232) + EXTH + Title
    title_b = title.encode('utf-8')
    auth_b = author.encode('utf-8')
    # EXTH
    exth_recs = struct.pack('>II', 100, 8 + len(auth_b)) + auth_b
    exth_recs += struct.pack('>II', 503, 8 + len(title_b)) + title_b
    exth_len = 12 + len(exth_recs)
    pad = (4 - (exth_len % 4)) % 4
    exth = b'EXTH' + struct.pack('>II', exth_len + pad, 2) + exth_recs + b'\x00'*pad

    mobi_len = 232
    full_name_off = 16 + mobi_len + len(exth)
    pdoc = struct.pack('>HHIHHHH', compression, 0, len(html_bytes), len(data_recs), 4096, enc_type, 0)
    mobi = bytearray(mobi_len)
    mobi[0:4] = b'MOBI'
    struct.pack_into('>I', mobi, 4, mobi_len)
    struct.pack_into('>I', mobi, 8, 2) # type
    struct.pack_into('>I', mobi, 12, 65001) # UTF-8
    struct.pack_into('>I', mobi, 20, 8 if kf8 else 6) # fileVersion
    struct.pack_into('>I', mobi, 68, full_name_off)
    struct.pack_into('>I', mobi, 72, len(title_b))
    struct.pack_into('>I', mobi, 112, 0x40) # EXTH flag
    rec0 = pdoc + bytes(mobi) + exth + title_b

    all_recs = [rec0] + data_recs
    # PalmDB header (78 bytes) + record list (8 * N) + 2 pad bytes
    pdb_name = b'MaktabatunaBook'.ljust(32, b'\x00')
    pdb_hdr = pdb_name + struct.pack('>HHIIIIII4s4sII',
        0, 0, 0, 0, 0, 0, 0, 0,
        b'BOOK', b'MOBI', 0, 0
    ) + struct.pack('>H', len(all_recs))
    off = 78 + 8 * len(all_recs) + 2
    rec_list = bytearray()
    for i, r in enumerate(all_recs):
        rec_list += struct.pack('>II', off, i)
        off += len(r)
    return pdb_hdr + bytes(rec_list) + b'\x00\x00' + b''.join(all_recs)

mobi_html = '<html><body><h1>الفصل الأول</h1><p>بسم الله الرحمن الرحيم، هذا نص عربي لاختبار MOBI وAZW.</p><mbp:pagebreak/><h2>الفصل الثاني</h2><p>تفاصيل الفصل الثاني من الكتاب مع تكرار كلمات البحث: التبيين والبيان والتبيين والبيان.</p></body></html>'
write_bin('sample.mobi', make_mobi(mobi_html, compression=1))
write_bin('sample_lz77.mobi', make_mobi(mobi_html, compression=2))
write_bin('sample.azw3', make_mobi(mobi_html, compression=2, kf8=True))
write_bin('drm.azw', make_mobi(mobi_html, enc_type=2))
write_bin('huff.mobi', make_mobi(mobi_html, compression=17480))

# 15. Build genuine PDFs (FlateDecode + ToUnicode CMap Arabic + mixed + image-only + encrypted)
def make_pdf(pages_spec, encrypted=False):
    # pages_spec: list of dicts { 'stream': bytes, 'flate': bool, 'cmap': bytes|None, 'has_image': bool }
    objs = []
    def add_obj(body_bytes):
        objs.append(body_bytes)
        return len(objs)

    cat_id = add_obj(b'') # placeholder 1
    pages_id = add_obj(b'') # placeholder 2
    page_ids = []
    for p in pages_spec:
        res_parts = []
        if p.get('cmap'):
            cmap_b = p['cmap']
            cmap_id = add_obj(f'<< /Length {len(cmap_b)} >>\nstream\n'.encode('latin1') + cmap_b + b'\nendstream')
            font_id = add_obj(f'<< /Type /Font /Subtype /Type0 /BaseFont /TestArabic /Encoding /Identity-H /ToUnicode {cmap_id} 0 R >>'.encode('latin1'))
            res_parts.append(f'/Font << /F1 {font_id} 0 R >>')
        if p.get('has_font_ascii'):
            font_id = add_obj(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
            res_parts.append(f'/Font << /F1 {font_id} 0 R >>')
        if p.get('has_image'):
            img_b = b'\xff\x00\x00'
            img_id = add_obj(f'<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length {len(img_b)} >>\nstream\n'.encode('latin1') + img_b + b'\nendstream')
            res_parts.append(f'/XObject << /Im1 {img_id} 0 R >>')
        raw_s = p['stream']
        if p.get('flate'):
            comp_s = zlib.compress(raw_s)
            c_id = add_obj(f'<< /Filter /FlateDecode /Length {len(comp_s)} >>\nstream\n'.encode('latin1') + comp_s + b'\nendstream')
        else:
            c_id = add_obj(f'<< /Length {len(raw_s)} >>\nstream\n'.encode('latin1') + raw_s + b'\nendstream')
        res_str = ' '.join(res_parts)
        pid = add_obj(f'<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 612 792] /Resources << {res_str} >> /Contents {c_id} 0 R >>'.encode('latin1'))
        page_ids.append(pid)

    kids = ' '.join(f'{pid} 0 R' for pid in page_ids)
    objs[pages_id - 1] = f'<< /Type /Pages /Kids [ {kids} ] /Count {len(page_ids)} >>'.encode('latin1')
    objs[cat_id - 1] = f'<< /Type /Catalog /Pages {pages_id} 0 R >>'.encode('latin1')
    enc_ref = ''
    if encrypted:
        enc_id = add_obj(b'<< /Filter /Standard /V 2 /R 3 /Length 128 >>')
        enc_ref = f' /Encrypt {enc_id} 0 R'

    out = bytearray(b'%PDF-1.7\n')
    offsets = [0]
    for i, b in enumerate(objs, 1):
        offsets.append(len(out))
        out += f'{i} 0 obj\n'.encode('latin1') + b + b'\nendobj\n'
    xref_off = len(out)
    out += f'xref\n0 {len(objs)+1}\n0000000000 65535 f \n'.encode('latin1')
    for off in offsets[1:]:
        out += f'{off:010d} 00000 n \n'.encode('latin1')
    out += f'trailer\n<< /Size {len(objs)+1} /Root {cat_id} 0 R{enc_ref} >>\nstartxref\n{xref_off}\n%%EOF\n'.encode('latin1')
    return bytes(out)

# Arabic ToUnicode CMap for "كتاب البيان"
ar_word = "كتاب البيان العربي"
cmap_lines = [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin begincmap",
    "1 begincodespacerange", "<0001> <FFFF>", "endcodespacerange",
    f"{len(set(ar_word))} beginbfchar",
]
gid_map = {}
for idx, ch in enumerate(sorted(set(ar_word)), 1):
    gid_map[ch] = idx
    cmap_lines.append(f"<{idx:04X}> <{ord(ch):04X}>")
cmap_lines += ["endbfchar", "endcmap"]
cmap_bytes = '\n'.join(cmap_lines).encode('ascii')
hex_text = ''.join(f'{gid_map[ch]:04X}' for ch in ar_word)
pdf_ar_stream = f"BT /F1 14 Tf 72 720 Td <{hex_text}> Tj ET".encode('ascii')
pdf_mixed_stream = f"BT /F1 12 Tf 72 720 Td <{hex_text}> Tj ET q 100 0 0 100 72 500 cm /Im1 Do Q".encode('ascii')
pdf_img_only_stream = b"q 400 0 0 600 50 50 cm /Im1 Do Q"
write_bin('sample.pdf', make_pdf([
    {'stream': pdf_ar_stream, 'flate': True, 'cmap': cmap_bytes},
    {'stream': pdf_mixed_stream, 'flate': True, 'cmap': cmap_bytes, 'has_image': True},
    {'stream': pdf_img_only_stream, 'flate': False, 'has_image': True},
]))
write_bin('encrypted.pdf', make_pdf([{'stream': b'BT /F1 12 Tf (Secret) Tj ET', 'has_font_ascii': True}], encrypted=True))

# 16. Images: PNG, JPEG with EXIF Orientation 6, WEBP VP8X, multi-page TIFF (LE & BE)
# PNG 320x240
png_ihdr = struct.pack('>IIBBBBB', 320, 240, 8, 2, 0, 0, 0)
png_data = (b'\x89PNG\r\n\x1a\n' +
    struct.pack('>I', 13) + b'IHDR' + png_ihdr + struct.pack('>I', zlib.crc32(b'IHDR'+png_ihdr) & 0xFFFFFFFF) +
    struct.pack('>I', 0) + b'IEND' + struct.pack('>I', zlib.crc32(b'IEND') & 0xFFFFFFFF))
write_bin('sample.png', png_data)

# JPEG 640x480 with APP1 EXIF Orientation = 6 (90 deg CW)
exif_tiff = (b'II' + struct.pack('<HI', 42, 8) +
    struct.pack('<H', 1) +
    struct.pack('<HHII', 0x0112, 3, 1, 6) + # Orientation=6
    struct.pack('<I', 0))
exif_payload = b'Exif\x00\x00' + exif_tiff
app1 = b'\xff\xe1' + struct.pack('>H', len(exif_payload) + 2) + exif_payload
sof0_body = struct.pack('>BHHB', 8, 480, 640, 3) + b'\x01\x11\x00\x02\x11\x00\x03\x11\x00'
sof0 = b'\xff\xc0' + struct.pack('>H', len(sof0_body) + 2) + sof0_body
write_bin('sample_rot6.jpg', b'\xff\xd8' + app1 + sof0 + b'\xff\xd9')

# WEBP VP8X 800x600
vp8x_payload = struct.pack('<I', 0) + (800-1).to_bytes(3, 'little') + (600-1).to_bytes(3, 'little')
webp_body = b'VP8X' + struct.pack('<I', len(vp8x_payload)) + vp8x_payload
write_bin('sample.webp', b'RIFF' + struct.pack('<I', 4 + len(webp_body)) + b'WEBP' + webp_body)

# Multi-page TIFF (Little-Endian, 3 pages with different dimensions & orientations)
def make_multipage_tiff(endian='<', pages=((1000, 1400, 1), (1200, 1600, 6), (800, 600, 3))):
    magic = b'II' if endian == '<' else b'MM'
    out = bytearray(magic + struct.pack(endian + 'HI', 42, 8))
    for i, (w, h, ori) in enumerate(pages):
        # Write 3 tags: ImageWidth (256), ImageLength (257), Orientation (274)
        cur_end = len(out) + 2 + 3*12 + 4
        next_ifd = cur_end if i + 1 < len(pages) else 0
        out += struct.pack(endian + 'H', 3)
        out += struct.pack(endian + 'HHI', 256, 4, 1) + struct.pack(endian + 'I', w)
        out += struct.pack(endian + 'HHI', 257, 4, 1) + struct.pack(endian + 'I', h)
        # Orientation SHORT=3, value padded to 4 bytes per endian
        ori_bytes = struct.pack(endian + 'HH', ori, 0)
        out += struct.pack(endian + 'HHI', 274, 3, 1) + ori_bytes
        out += struct.pack(endian + 'I', next_ifd)
    return bytes(out)

write_bin('multipage_le.tiff', make_multipage_tiff('<'))
write_bin('multipage_be.tiff', make_multipage_tiff('>'))

# Cyclic TIFF (next_ifd points back to itself)
cyc = bytearray(b'II' + struct.pack('<HI', 42, 8))
cyc += struct.pack('<H', 1) + struct.pack('<HHII', 256, 4, 1, 500) + struct.pack('<I', 8)
write_bin('cyclic.tiff', bytes(cyc))

print(json.dumps({
    'ar_short_len': len(ar_short),
    'ar_big_len': len(ar_big),
    'tar_len': len(tar_raw),
    'ar_short_crc': zlib.crc32(ar_short) & 0xFFFFFFFF
}))
`;
  const raw = execFileSync('python3', ['-c', pyScript, TMP_DIR], { encoding: 'utf8' });
  return JSON.parse(raw.trim());
}

const meta = runPythonFixtures();

function readFix(name) {
  return new Uint8Array(fs.readFileSync(path.join(TMP_DIR, name)));
}

describe('Unified Format Registry (MaktabatunaFormatRegistry)', () => {
  it('includes all newly supported formats in getPickerAccept() and DOC/ARCHIVE sets', () => {
    const accept = REG.getPickerAccept();
    for (const ext of ['.epub', '.fb2', '.txt', '.md', '.html', '.xml', '.docx', '.doc', '.rtf', '.odt',
      '.mobi', '.azw', '.azw3', '.pdf', '.pptx', '.ppt', '.xlsx', '.xls', '.ods', '.csv',
      '.jpg', '.jpeg', '.png', '.webp', '.tiff', '.tif',
      '.zip', '.tar', '.gz', '.tgz', '.tar.gz', '.bz2', '.tbz2', '.tar.bz2', '.xz', '.txz', '.tar.xz', '.7z', '.rar']) {
      assert.ok(accept.includes(ext), `Missing ${ext} in getPickerAccept(): ${accept}`);
    }
    assert.equal(REG.extOf('books.tar.bz2'), 'tar.bz2');
    assert.equal(REG.extOf('books.tar.xz'), 'tar.xz');
    assert.equal(REG.normalizeExt('tbz2'), 'tar.bz2');
    assert.equal(REG.normalizeExt('txz'), 'tar.xz');
    assert.equal(REG.normalizeExt('jpeg'), 'jpg');
    assert.equal(REG.normalizeExt('tif'), 'tiff');
    assert.equal(REG.isOcrExt('tiff'), true);
    assert.equal(REG.isOcrExt('pdf'), true);
    assert.equal(REG.isOcrExt('doc'), false);
    assert.equal(OCR.isOcrExtension('webp'), true);
    assert.equal(OCR.sourceTypeForExt('tif'), 'single_image');
  });

  it('sniffs magic bytes accurately for archives, documents, ebooks, and images', () => {
    assert.equal(REG.sniffFormatFromBytes(readFix('ar_short.txt.bz2'), 'x.txt'), 'bz2');
    assert.equal(REG.sniffFormatFromBytes(readFix('ar_short.txt.xz'), 'x.txt'), 'xz');
    assert.equal(REG.sniffFormatFromBytes(readFix('test_copy.7z'), 'x.txt'), '7z');
    assert.equal(REG.sniffFormatFromBytes(readFix('test_store.rar'), 'x.txt'), 'rar');
    assert.equal(REG.sniffFormatFromBytes(readFix('sample.pdf'), 'x.txt'), 'pdf');
    assert.equal(REG.sniffFormatFromBytes(readFix('sample.doc'), 'x.docx'), 'ole_legacy');
    assert.equal(REG.sniffFormatFromBytes(readFix('sample.mobi'), 'x.txt'), 'mobi');
    assert.equal(REG.sniffFormatFromBytes(readFix('sample.png'), 'x.txt'), 'png');
    assert.equal(REG.sniffFormatFromBytes(readFix('sample_rot6.jpg'), 'x.txt'), 'jpg');
    assert.equal(REG.sniffFormatFromBytes(readFix('sample.webp'), 'x.txt'), 'webp');
    assert.equal(REG.sniffFormatFromBytes(readFix('multipage_le.tiff'), 'x.txt'), 'tiff');
    assert.equal(REG.sniffFormatFromBytes(readFix('multipage_be.tiff'), 'x.txt'), 'tiff');
    assert.equal(REG.sniffFormatFromBytes(readFix('books.tar'), 'x.bin'), 'tar');
  });
});

describe('Pure-JS Archive Codecs & Engine', () => {
  it('decompresses real Python BZip2 (short, multi-block Arabic, empty) and rejects corrupt/bomb', () => {
    const shortOut = CODECS.decodeBzip2(readFix('ar_short.txt.bz2'));
    assert.equal(shortOut.length, meta.ar_short_len);
    assert.match(new TextDecoder().decode(shortOut), /البيان والتبيين/);

    const bigOut = CODECS.decodeBzip2(readFix('ar_big.txt.bz2'));
    assert.equal(bigOut.length, meta.ar_big_len);
    assert.match(new TextDecoder().decode(bigOut), /الفصل الثاني/);

    const emptyOut = CODECS.decodeBzip2(readFix('empty.bz2'));
    assert.equal(emptyOut.length, 0);

    // Corrupt CRC
    const bad = readFix('ar_short.txt.bz2').slice();
    bad[bad.length - 1] ^= 0xFF;
    assert.throws(() => CODECS.decodeBzip2(bad), /CRC|BZip2/);

    // Zip bomb guard
    assert.throws(() => CODECS.decodeBzip2(readFix('bz2bomb.bz2'), { maxBytes: 1024 * 1024 }), (e) => e.code === 'ZIP_BOMB_SIZE' || e.code === 'ZIP_BOMB_RATIO');
  });

  it('decompresses real Python XZ (CRC64, CRC32, large Arabic) and rejects BCJ/bomb honestly', () => {
    const s64 = CODECS.decodeXz(readFix('ar_short.txt.xz'));
    assert.equal(s64.length, meta.ar_short_len);
    assert.match(new TextDecoder().decode(s64), /مقدمة كتاب البيان/);

    const s32 = CODECS.decodeXz(readFix('ar_short_crc32.xz'));
    assert.equal(s32.length, meta.ar_short_len);

    const big = CODECS.decodeXz(readFix('ar_big.txt.xz'));
    assert.equal(big.length, meta.ar_big_len);
    assert.match(new TextDecoder().decode(big), /الفصل الثاني/);

    // BCJ filter honestly rejected
    assert.throws(() => CODECS.decodeXz(readFix('ar_bcj.xz')), (e) => e.code === 'ARCHIVE_UNSUPPORTED_METHOD');

    // Bomb guard
    assert.throws(() => CODECS.decodeXz(readFix('xzbomb.xz'), { maxBytes: 1024 * 1024 }), (e) => e.code === 'ZIP_BOMB_SIZE' || e.code === 'ZIP_BOMB_RATIO');
  });

  it('opens TAR.GZ, TAR.BZ2, and TAR.XZ with Arabic UTF-8 filenames and GNU LongLink', async () => {
    for (const fname of ['books.tar.gz', 'books.tar.bz2', 'books.tar.xz']) {
      const handle = await ARCH.openArchive(readFix(fname), fname);
      const names = Array.from(handle.entries.keys());
      assert.ok(names.some((n) => n.includes('الكتاب الأول.txt')), `${fname} missing Arabic name: ${names}`);
      assert.ok(names.some((n) => n.includes('نهاية.txt') && n.length > 60), `${fname} missing LongLink: ${names}`);
      const first = names.find((n) => n.includes('الكتاب الأول.txt'));
      const data = await handle.readEntry(first);
      assert.match(new TextDecoder().decode(data), /بسم الله الرحمن الرحيم/);
    }
  });

  it('parses and extracts 7Z archives across Copy, Deflate, BZip2, LZMA1, LZMA2, blocks traversal & AES/PPMd', async () => {
    for (const fname of ['test_copy.7z', 'test_deflate.7z', 'test_bzip2.7z', 'test_lzma2.7z']) {
      const h = await ARCH.openArchive(readFix(fname), fname);
      const arName = Array.from(h.entries.keys()).find((k) => k.includes('رسالة عربية.txt'));
      assert.ok(arName, `${fname} missing Arabic UTF-16LE filename`);
      const out = await h.readEntry(arName);
      assert.match(new TextDecoder().decode(out), /مقدمة كتاب البيان/);
    }

    const h1 = await ARCH.openArchive(readFix('test_lzma1.7z'), 'test_lzma1.7z');
    const out1 = await h1.readEntry('arabic.txt');
    assert.match(new TextDecoder().decode(out1), /مقدمة كتاب البيان/);

    const hAes = await ARCH.openArchive(readFix('test_aes.7z'), 'test_aes.7z');
    await assert.rejects(() => hAes.readEntry('secret.txt'), (e) => e.code === 'ARCHIVE_ENCRYPTED');

    const hPpmd = await ARCH.openArchive(readFix('test_ppmd.7z'), 'test_ppmd.7z');
    await assert.rejects(() => hPpmd.readEntry('a.txt'), (e) => e.code === 'ARCHIVE_UNSUPPORTED_METHOD');

    const hTrav = await ARCH.openArchive(readFix('test_traversal.7z'), 'test_traversal.7z');
    assert.equal(hTrav.entries.has('../evil.txt'), false);
    assert.ok(hTrav.blocked.length >= 1);
    assert.equal(hTrav.entries.has('safe.txt'), true);
  });

  it('reads RAR4 & RAR5 headers with Arabic names, extracts STORE, rejects proprietary compression & encryption', async () => {
    const r4 = await ARCH.openArchive(readFix('test_store.rar'), 'test_store.rar');
    assert.equal(r4.rarVersion, 4);
    const k4 = Array.from(r4.entries.keys()).find((k) => k.includes('كتاب.txt'));
    assert.ok(k4);
    assert.match(new TextDecoder().decode(await r4.readEntry(k4)), /بسم الله الرحمن الرحيم/);
    await assert.rejects(() => r4.readEntry('compressed.txt'), (e) => e.code === 'RAR_PROPRIETARY_COMPRESSION');
    await assert.rejects(() => r4.readEntry('secret.txt'), (e) => e.code === 'ARCHIVE_ENCRYPTED');

    await assert.rejects(() => ARCH.openArchive(readFix('test_enc.rar'), 'test_enc.rar'), (e) => e.code === 'ARCHIVE_ENCRYPTED');

    const r5 = await ARCH.openArchive(readFix('test_rar5.rar'), 'test_rar5.rar');
    assert.equal(r5.rarVersion, 5);
    assert.match(new TextDecoder().decode(await r5.readEntry('رواية عربية.txt')), /البيان والتبيين/);
    await assert.rejects(() => r5.readEntry('packed.txt'), (e) => e.code === 'RAR_PROPRIETARY_COMPRESSION');

    await assert.rejects(() => ARCH.openArchive(readFix('test_rar5_enc.rar'), 'test_rar5_enc.rar'), (e) => e.code === 'ARCHIVE_ENCRYPTED');
  });

  it('recursively inspects nested ZIP -> TAR.BZ2 -> Arabic document and blocks Zip Bomb', async () => {
    const res = await ARCH.inspectArchiveTree(readFix('nested.zip'), 'nested.zip', {
      includeFile: (name) => REG.isDocumentExt(REG.extOf(name))
    });
    assert.ok(res.files.some((f) => f.name.includes('الكتاب الأول.txt')));
    assert.ok(res.files.some((f) => f.name.includes('data.csv')));
    assert.ok(res.files.some((f) => f.name.includes('مقدمة.txt')));

    const zbRes = await ARCH.inspectArchiveTree(readFix('zipbomb.zip'), 'zipbomb.zip', {
      limits: { maxArchiveTotalBytes: 1024 * 1024, maxSingleEntryBytes: 1024 * 1024 },
      includeFile: () => true
    });
    assert.equal(zbRes.files.length, 0);
    assert.ok(zbRes.blocked.some((b) => /ZIP_BOMB/.test(b.code || '')), JSON.stringify(zbRes));
  });
});

describe('Legacy Office, E-Book, PDF, and Image Parsers', () => {
  it('parses OLE2 DOC with Arabic UTF-16LE, SummaryInformation title, tables, and rejects encrypted DOC', async () => {
    const r = await FP.parseDocument(readFix('sample.doc'), 'sample.doc');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.title, 'عنوان الكتاب الوثائقي');
    assert.match(r.pages[0].text, /الفصل الأول/);
    assert.ok(r.pages[0].tables?.length >= 1, 'Expected DOC table extracted');
    assert.deepEqual(Array.from(r.pages[0].tables[0].headers), ['الاسم', 'العمر']);
    assert.match(r.pages[0].tables[0].rows[0][0], /أحمد/);

    const rEnc = await FP.parseDocument(readFix('encrypted.doc'), 'encrypted.doc');
    assert.equal(rEnc.ok, false);
    assert.equal(rEnc.code, 'FILE_ENCRYPTED');
  });

  it('parses OLE2 BIFF8 XLS multi-sheet with Arabic SST, RK, Excel dates, FORMULA cached value, and rejects encrypted', async () => {
    const r = await FP.parseDocument(readFix('sample.xls'), 'sample.xls');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.pages.length, 2);
    assert.equal(r.pages[0].label, 'المبيعات');
    assert.equal(r.pages[1].label, 'الملخص');
    assert.ok(r.pages[0].tables?.length === 1);
    assert.deepEqual(Array.from(r.pages[0].tables[0].headers), ['الكتاب', 'السعر', 'التاريخ']);
    assert.equal(r.pages[0].tables[0].rows[0][0], 'البيان والتبيين');
    assert.equal(r.pages[0].tables[0].rows[0][1], '42');
    assert.match(r.pages[0].tables[0].rows[0][2], /2025-01-01/);
    assert.equal(r.pages[1].tables[0].headers[1], '142.5');

    const rEnc = await FP.parseDocument(readFix('encrypted.xls'), 'encrypted.xls');
    assert.equal(rEnc.ok, false);
    assert.equal(rEnc.code, 'FILE_ENCRYPTED');
  });

  it('parses OLE2 PPT slides in order with Arabic titles and body text', async () => {
    const r = await FP.parseDocument(readFix('sample.ppt'), 'sample.ppt');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.pages.length, 2);
    assert.ok(r.pages[0].slides?.length === 1);
    assert.match(r.pages[0].slides[0].title, /الشريحة الأولى/);
    assert.match(r.pages[0].slides[0].items.join(' '), /منظومة مكتبتنا/);
    assert.match(r.pages[1].slides[0].title, /الشريحة الثانية/);
  });

  it('parses MOBI / AZW3 (uncompressed & PalmDOC LZ77), splits chapters, and honestly rejects DRM / HUFF-CDIC', async () => {
    const r1 = await FP.parseDocument(readFix('sample.mobi'), 'sample.mobi');
    assert.equal(r1.ok, true, JSON.stringify(r1));
    assert.equal(r1.title, 'مقدمة ابن خلدون');
    assert.equal(r1.authors[0]?.name, 'ابن خلدون');
    assert.equal(r1.pages.length, 2);
    assert.match(r1.pages[0].text, /بسم الله الرحمن الرحيم/);
    assert.match(r1.pages[1].text, /الفصل الثاني/);

    const r2 = await FP.parseDocument(readFix('sample_lz77.mobi'), 'sample_lz77.mobi');
    assert.equal(r2.ok, true, JSON.stringify(r2));
    assert.match(r2.pages[1].text, /التبيين والبيان/);

    const r3 = await FP.parseDocument(readFix('sample.azw3'), 'sample.azw3');
    assert.equal(r3.ok, true, JSON.stringify(r3));

    const rDrm = await FP.parseDocument(readFix('drm.azw'), 'drm.azw');
    assert.equal(rDrm.ok, false);
    assert.equal(rDrm.code, 'DRM_PROTECTED');

    const rHuff = await FP.parseDocument(readFix('huff.mobi'), 'huff.mobi');
    assert.equal(rHuff.ok, false);
    assert.equal(rHuff.code, 'MOBI_HUFF_UNSUPPORTED');
  });

  it('validates PDF, decodes FlateDecode + ToUnicode Arabic CMap, classifies native/mixed/image_only, rejects encrypted', async () => {
    const r = await FP.parseDocument(readFix('sample.pdf'), 'sample.pdf');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.pages.length, 3);
    assert.equal(r.pages[0].pageClass, 'native_text');
    assert.match(r.pages[0].text, /كتاب البيان العربي/);
    assert.equal(r.pages[1].pageClass, 'mixed');
    assert.match(r.pages[1].text, /كتاب البيان العربي/);
    assert.equal(r.pages[2].pageClass, 'image_only');
    assert.equal(r.ocrCandidate, true);
    assert.equal(r.hasNativeText, true);
    assert.deepEqual(Array.from(r.meta.needsOcrPages), [2, 3]);

    const rEnc = await FP.parseDocument(readFix('encrypted.pdf'), 'encrypted.pdf');
    assert.equal(rEnc.ok, false);
    assert.equal(rEnc.code, 'FILE_ENCRYPTED');
  });

  it('inspects PNG, JPEG EXIF orientation, WEBP, and multi-page TIFF (LE & BE + cycle guard)', async () => {
    const png = await FP.parseDocument(readFix('sample.png'), 'sample.png');
    assert.equal(png.ok, true);
    assert.equal(png.ocrCandidate, true);
    assert.equal(png.pages[0].imageMeta.width, 320);
    assert.equal(png.pages[0].imageMeta.height, 240);

    const jpg = await FP.parseDocument(readFix('sample_rot6.jpg'), 'sample_rot6.jpg');
    assert.equal(jpg.ok, true);
    assert.equal(jpg.pages[0].imageMeta.width, 640);
    assert.equal(jpg.pages[0].imageMeta.height, 480);
    assert.equal(jpg.pages[0].imageMeta.orientation, 6);

    const webp = await FP.parseDocument(readFix('sample.webp'), 'sample.webp');
    assert.equal(webp.ok, true);
    assert.equal(webp.pages[0].imageMeta.width, 800);
    assert.equal(webp.pages[0].imageMeta.height, 600);

    const tiffLe = await FP.parseDocument(readFix('multipage_le.tiff'), 'multipage_le.tiff');
    assert.equal(tiffLe.ok, true);
    assert.equal(tiffLe.pages.length, 3);
    assert.equal(tiffLe.pages[0].imageMeta.width, 1000);
    assert.equal(tiffLe.pages[1].imageMeta.orientation, 6);
    assert.equal(tiffLe.pages[2].imageMeta.width, 800);

    const tiffBe = await FP.parseDocument(readFix('multipage_be.tiff'), 'multipage_be.tiff');
    assert.equal(tiffBe.ok, true);
    assert.equal(tiffBe.pages.length, 3);
    assert.equal(tiffBe.pages[1].imageMeta.width, 1200);

    const tiffCyc = LEGACY.inspectImageMedia(readFix('cyclic.tiff'), 'tiff');
    assert.equal(tiffCyc.pageCount, 1);
  });

  it('rejects disguised format mismatches honestly', async () => {
    const rPdfAsTxt = await FP.parseDocument(readFix('sample.pdf'), 'disguised.txt');
    assert.equal(rPdfAsTxt.ok, false);
    assert.equal(rPdfAsTxt.code, 'FORMAT_MISMATCH');

    const rDocAsDocx = await FP.parseDocument(readFix('sample.doc'), 'old.docx');
    assert.equal(rDocAsDocx.ok, false);
    assert.equal(rDocAsDocx.code, 'FORMAT_MISMATCH');

    const rZipAsDoc = await FP.parseDocument(readFix('nested.zip'), 'fake.doc');
    assert.equal(rZipAsDoc.ok, false);
    assert.equal(rZipAsDoc.code, 'FORMAT_MISMATCH');
  });

  it('keeps CSV structured tables working alongside legacy XLS', async () => {
    const csv = new TextEncoder().encode('المؤلف,الكتاب\nالجاحظ,"البيان, والتبيين"\n');
    const r = await FP.parseDocument(csv, 'list.csv');
    assert.equal(r.ok, true);
    assert.ok(r.pages[0].tables?.length === 1);
    assert.deepEqual(Array.from(r.pages[0].tables[0].headers), ['المؤلف', 'الكتاب']);
    assert.equal(r.pages[0].tables[0].rows[0][1], 'البيان, والتبيين');
  });

  it('tracks end-to-end discover -> parse -> search -> per-format stats honestly (pending OCR != indexed)', async () => {
    const inputs = [
      ['sample.doc', readFix('sample.doc')],
      ['sample.xls', readFix('sample.xls')],
      ['sample.ppt', readFix('sample.ppt')],
      ['sample.mobi', readFix('sample.mobi')],
      ['sample.pdf', readFix('sample.pdf')],
      ['sample.png', readFix('sample.png')],
      ['multipage_le.tiff', readFix('multipage_le.tiff')],
      ['drm.azw', readFix('drm.azw')],
      ['encrypted.doc', readFix('encrypted.doc')],
    ];
    const byFormat = {};
    const searchableTexts = [];
    const bump = (ext, field, err) => {
      const k = REG.normalizeExt(ext);
      if (!byFormat[k]) byFormat[k] = REG.createEmptyFormatStatBucket();
      byFormat[k][field]++;
      if (err) byFormat[k].lastError = err;
    };

    for (const [name, bytes] of inputs) {
      const ext = REG.extOf(name);
      bump(ext, 'discovered');
      const res = await FP.parseDocument(bytes, name);
      if (!res.ok) {
        bump(ext, 'failed', res.code);
        continue;
      }
      bump(ext, 'imported');
      bump(ext, 'parsed');
      const hasText = res.pages.some((p) => (p.text || '').trim().length > 0);
      if (res.ocrCandidate && !hasText) {
        bump(ext, 'pending');
      } else {
        bump(ext, 'indexed');
        if (res.ocrCandidate) bump(ext, 'pending');
        searchableTexts.push({ name, text: res.pages.map((p) => p.text).join('\n') });
      }
    }

    assert.equal(byFormat.doc.indexed, 1);
    assert.equal(byFormat.doc.failed, 1);
    assert.equal(byFormat.xls.indexed, 1);
    assert.equal(byFormat.ppt.indexed, 1);
    assert.equal(byFormat.mobi.indexed, 1);
    assert.equal(byFormat.azw.failed, 1);
    assert.equal(byFormat.azw.lastError, 'DRM_PROTECTED');
    assert.equal(byFormat.pdf.indexed, 1);
    assert.equal(byFormat.pdf.pending, 1); // mixed/image-only pages flagged!
    assert.equal(byFormat.png.indexed, 0);
    assert.equal(byFormat.png.pending, 1);
    assert.equal(byFormat.tiff.indexed, 0);
    assert.equal(byFormat.tiff.pending, 1);

    const q = FP.normalizeArabic('البيان', 'search_smart');
    const hits = searchableTexts.filter((d) => FP.normalizeArabic(d.text, 'search_smart').includes(q));
    assert.ok(hits.some((h) => h.name === 'sample.xls'));
    assert.ok(hits.some((h) => h.name === 'sample.pdf'));
  });
});

describe('Consolidation, Canonical Document Model & Zero Duplication', () => {
  it('enforces the 5-state honest support taxonomy and accurate getCapabilities()', () => {
    const allowed = new Set(['full', 'partial', 'conditional', 'ocr_required', 'unsupported']);
    const counts = { full: 0, partial: 0, conditional: 0, ocr_required: 0, unsupported: 0 };
    for (const def of REG.FORMATS) {
      assert.ok(allowed.has(def.status), `Invalid status "${def.status}" for ${def.id}`);
      counts[def.status]++;
    }
    assert.equal(counts.full, 18);
    assert.equal(counts.partial, 5);
    assert.equal(counts.conditional, 2);
    assert.equal(counts.ocr_required, 2);
    assert.equal(counts.unsupported, 0);

    const epubCaps = REG.getCapabilities('epub');
    assert.equal(epubCaps.canRead, true);
    assert.equal(epubCaps.canTts, true);
    assert.equal(epubCaps.needsOcr, false);
    assert.equal(epubCaps.status, 'full');

    const pdfCaps = REG.getCapabilities('pdf');
    assert.equal(pdfCaps.canRead, true);
    assert.equal(pdfCaps.canTts, true);
    assert.equal(pdfCaps.needsOcr, true);
    assert.equal(pdfCaps.status, 'partial');

    const pngCaps = REG.getCapabilities('png');
    assert.equal(pngCaps.canRead, true);
    assert.equal(pngCaps.canCopy, false);
    assert.equal(pngCaps.canTts, false);
    assert.equal(pngCaps.needsOcr, true);
    assert.equal(pngCaps.isImage, true);
    assert.equal(pngCaps.status, 'ocr_required');

    const sevenZCaps = REG.getCapabilities('7z');
    assert.equal(sevenZCaps.isArchive, true);
    assert.equal(sevenZCaps.canRead, false);
    assert.equal(sevenZCaps.status, 'conditional');

    const unkCaps = REG.getCapabilities('xyz123');
    assert.equal(unkCaps.status, 'unsupported');
    assert.equal(unkCaps.canRead, false);
  });

  it('normalizes every parsed document to canonical schemaVersion: 1 with capabilities & page fields', async () => {
    const samples = [
      ['note.txt', new TextEncoder().encode('بسم الله\nفقرة أولى')],
      ['list.csv', new TextEncoder().encode('أ,ب\n1,2\n')],
      ['sample.doc', readFix('sample.doc')],
      ['sample.xls', readFix('sample.xls')],
      ['sample.ppt', readFix('sample.ppt')],
      ['sample.mobi', readFix('sample.mobi')],
      ['sample.pdf', readFix('sample.pdf')],
      ['sample.png', readFix('sample.png')],
      ['multipage_le.tiff', readFix('multipage_le.tiff')],
    ];
    for (const [name, bytes] of samples) {
      const r = await FP.parseDocument(bytes, name);
      assert.equal(r.ok, true, `${name} failed: ${r.code} ${r.message}`);
      assert.equal(r.schemaVersion, 1, `${name} missing schemaVersion: 1`);
      assert.ok(r.capabilities && typeof r.capabilities === 'object', `${name} missing capabilities`);
      assert.ok(r.pages.length >= 1, `${name} has no pages`);
      const p0 = r.pages[0];
      assert.equal(typeof p0.page, 'number');
      assert.equal(typeof p0.text, 'string');
      if (p0.footnotes !== undefined) assert.ok(Array.isArray(p0.footnotes), `${name} page.footnotes must be array`);
      if (p0.tables !== undefined) assert.ok(Array.isArray(p0.tables), `${name} page.tables must be array`);
      if (p0.slides !== undefined) assert.ok(Array.isArray(p0.slides), `${name} page.slides must be array`);
      if (p0.headings !== undefined) assert.ok(Array.isArray(p0.headings), `${name} page.headings must be array`);
      assert.equal(typeof p0.pageClass, 'string');
      assert.equal(typeof p0.ocrPending, 'boolean');
      assert.equal(typeof p0.readingOrder, 'number');
    }
    const pngRes = await FP.parseDocument(readFix('sample.png'), 'sample.png');
    assert.equal(pngRes.pages[0].ocrPending, true);
    assert.equal(pngRes.capabilities.canTts, false);
  });

  it('delegates sniffFormatFromBytes from FootnoteEngine and OCR sets from Coordinator to FormatRegistry', () => {
    assert.ok(FN && typeof FN.sniffFormatFromBytes === 'function');
    assert.equal(FN.sniffFormatFromBytes(readFix('ar_short.txt.bz2'), 'x.bin'), 'bz2');
    assert.equal(FN.sniffFormatFromBytes(readFix('ar_short.txt.xz'), 'x.bin'), 'xz');
    assert.equal(FN.sniffFormatFromBytes(readFix('test_copy.7z'), 'x.bin'), '7z');
    assert.equal(FN.sniffFormatFromBytes(readFix('test_store.rar'), 'x.bin'), 'rar');
    assert.equal(FN.sniffFormatFromBytes(readFix('sample.mobi'), 'x.bin'), 'mobi');
    assert.equal(FN.sniffFormatFromBytes(readFix('multipage_le.tiff'), 'x.bin'), 'tiff');
    assert.equal(FN.sniffFormatFromBytes(readFix('sample.webp'), 'x.bin'), 'webp');

    assert.deepEqual(Array.from(OCR.OCR_EXTS).sort(), Array.from(REG.OCR_EXTS).sort());
    for (const imgExt of REG.IMAGE_EXTS) {
      assert.equal(OCR.sourceTypeForExt(imgExt), 'single_image', `${imgExt} should be single_image`);
      assert.equal(OCR.isOcrExtension(imgExt), true, `${imgExt} should be OCR extension`);
    }

    for (const row of ARCH.ARCHIVE_MATRIX) {
      assert.ok(['full', 'conditional'].includes(row.status), `Unexpected ARCHIVE_MATRIX status ${row.status} for ${row.ext}`);
    }
  });
});

