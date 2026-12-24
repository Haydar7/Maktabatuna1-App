#!/usr/bin/env node
/**
 * Standalone Arabic OCR Nano v0.3 ONNX test harness (zero modifications to the main app).
 * Uses the already-installed `onnxruntime-web` WASM backend (CPU SIMD, 1 thread).
 *
 * Usage:
 *   node vendor/arabic-ocr-nano/v0.3/sandbox/run_ocr_onnx.mjs [options] [sample.pgm ...]
 *
 * Options:
 *   --mode=fp32|int8|both   (default: both)
 *   --single                (run only the first sample)
 *   --out=<dir>             (default: sandbox/out)
 *
 * NOTE: This runner exercises the REAL ONNX FP32 and INT8 weights from v0.3.
 * PyTorch + v0.3 GRU LM beam search is NOT executed here because `torch`,
 * `safetensors`, `numpy`, `cv2`, and `PIL` are not installed in this container.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ort from 'onnxruntime-web';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEIGHTS_DIR = path.resolve(__dirname, '../arabic_ocr_nano/weights');
const SAMPLES_DIR = path.join(__dirname, 'samples');
const DEFAULT_OUT = path.join(__dirname, 'out');

// Match tashkeel_labels.py exact 15 classes (NFC normalized)
const FATHA = '\u064e', DAMMA = '\u064f', KASRA = '\u0650';
const FATHATAN = '\u064b', DAMMATAN = '\u064c', KASRATAN = '\u064d';
const SUKUN = '\u0652', SHADDA = '\u0651';
function marksForLabel(label) {
  if (label === 0 || label == null) return '';
  if (label >= 1 && label <= 4) return [FATHA, DAMMA, KASRA, SUKUN][label - 1];
  if (label >= 5 && label <= 7) return [FATHATAN, DAMMATAN, KASRATAN][label - 5];
  if (label === 8) return SHADDA;
  if (label >= 9 && label <= 14) {
    return (SHADDA + [FATHA, DAMMA, KASRA, FATHATAN, DAMMATAN, KASRATAN][label - 9]).normalize('NFC');
  }
  return '';
}

function loadVocab() {
  const raw = JSON.parse(fs.readFileSync(path.join(WEIGHTS_DIR, 'vocab.json'), 'utf8'));
  return raw.tokens;
}

function readPgm(filePath) {
  const buf = fs.readFileSync(filePath);
  let i = 0;
  const readToken = () => {
    while (i < buf.length && (buf[i] === 32 || buf[i] === 9 || buf[i] === 10 || buf[i] === 13)) i++;
    if (buf[i] === 35) {
      while (i < buf.length && buf[i] !== 10) i++;
      return readToken();
    }
    const start = i;
    while (i < buf.length && buf[i] > 32) i++;
    return buf.subarray(start, i).toString('ascii');
  };
  const magic = readToken();
  if (magic !== 'P5') throw new Error(`Unsupported PGM format (${magic}): ${filePath}`);
  const w = Number(readToken());
  const h = Number(readToken());
  const maxVal = Number(readToken());
  if (maxVal !== 255) throw new Error(`Unsupported maxVal (${maxVal}): ${filePath}`);
  i++; // single whitespace byte before raster
  const data = new Uint8Array(buf.buffer.slice(buf.byteOffset + i, buf.byteOffset + i + w * h));
  if (data.length !== w * h) throw new Error(`Truncated PGM data: ${filePath}`);
  return { w, h, data };
}

function medianUint8(arr) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < arr.length; i++) hist[arr[i]]++;
  const half = arr.length >> 1;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= half) return v;
  }
  return 255;
}

function prepAutoInvert(img, autoInvert = true) {
  if (!autoInvert) return { ...img, inverted: false };
  const med = medianUint8(img.data);
  if (med >= 128) return { ...img, inverted: false };
  const out = new Uint8Array(img.data.length);
  for (let i = 0; i < out.length; i++) out[i] = 255 - img.data[i];
  return { w: img.w, h: img.h, data: out, inverted: true };
}

function resizeGrayBilinear(src, sw, sh, dw, dh) {
  const dst = new Uint8Array(dw * dh);
  const xRatio = sw / dw;
  const yRatio = sh / dh;
  for (let y = 0; y < dh; y++) {
    const sy0 = y * yRatio;
    const sy1 = Math.min(sh, Math.max(sy0 + 1, (y + 1) * yRatio));
    const iy0 = Math.floor(sy0);
    const iy1 = Math.min(sh - 1, Math.floor(sy1 - 1e-6));
    for (let x = 0; x < dw; x++) {
      const sx0 = x * xRatio;
      const sx1 = Math.min(sw, Math.max(sx0 + 1, (x + 1) * xRatio));
      const ix0 = Math.floor(sx0);
      const ix1 = Math.min(sw - 1, Math.floor(sx1 - 1e-6));
      let sum = 0;
      let cnt = 0;
      for (let yy = iy0; yy <= iy1; yy++) {
        const row = yy * sw;
        for (let xx = ix0; xx <= ix1; xx++) {
          sum += src[row + xx];
          cnt++;
        }
      }
      dst[y * dw + x] = cnt ? Math.round(sum / cnt) : 255;
    }
  }
  return dst;
}

function otsuThreshold(data) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i++) hist[data[i]]++;
  const total = data.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, bestVar = -1, thr = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > bestVar) { bestVar = v; thr = t; }
  }
  return thr;
}

function nTextBands(img) {
  const thr = otsuThreshold(img.data);
  const bands = [];
  let y = 0;
  while (y < img.h) {
    let ink = 0;
    const row = y * img.w;
    for (let x = 0; x < img.w; x++) if (img.data[row + x] <= thr) ink++;
    if (ink / img.w > 0.01) {
      let z = y + 1;
      while (z < img.h) {
        let ink2 = 0;
        const r2 = z * img.w;
        for (let x = 0; x < img.w; x++) if (img.data[r2 + x] <= thr) ink2++;
        if (ink2 / img.w <= 0.01) break;
        z++;
      }
      bands.push([y, z]);
      y = z;
    } else y++;
  }
  if (!bands.length) return 0;
  let hmax = Math.max(...bands.map(([a, b]) => b - a));
  const merged = [bands[0]];
  for (let i = 1; i < bands.length; i++) {
    if (bands[i][0] - merged[merged.length - 1][1] < 0.25 * hmax) {
      merged[merged.length - 1][1] = bands[i][1];
    } else merged.push(bands[i]);
  }
  hmax = Math.max(...merged.map(([a, b]) => b - a));
  return merged.filter(([a, b]) => b - a >= 0.4 * hmax).length;
}

function tightenRows(img, rows) {
  const out = [];
  for (const row of rows) {
    const nr = [];
    for (const [l, t, r, b] of row) {
      const x0 = Math.max(0, Math.floor(l)), x1 = Math.min(img.w, Math.floor(r));
      const y0 = Math.max(0, Math.floor(t)), y1 = Math.min(img.h, Math.floor(b));
      if (x1 <= x0 || y1 - y0 < 6) { nr.push([x0, y0, x1, y1]); continue; }
      const cw = x1 - x0, ch = y1 - y0;
      const crop = new Uint8Array(cw * ch);
      for (let yy = 0; yy < ch; yy++) {
        crop.set(img.data.subarray((y0 + yy) * img.w + x0, (y0 + yy) * img.w + x1), yy * cw);
      }
      const thr = otsuThreshold(crop);
      const minInk = Math.max(2, 0.004 * cw);
      let top = -1, bot = -1;
      for (let yy = 0; yy < ch; yy++) {
        let cnt = 0;
        for (let xx = 0; xx < cw; xx++) if (crop[yy * cw + xx] <= thr) cnt++;
        if (cnt >= minInk) {
          if (top < 0) top = yy;
          bot = yy;
        }
      }
      nr.push(top >= 0 ? [x0, y0 + top, x1, y0 + bot + 1] : [x0, y0, x1, y1]);
    }
    out.push(nr);
  }
  return out;
}

function rowsOf(boxes) {
  const sorted = [...boxes].sort((a, b) => (a[1] + a[3]) / 2 - (b[1] + b[3]) / 2);
  const rows = [];
  for (const b of sorted) {
    const cy = (b[1] + b[3]) / 2;
    if (rows.length && cy < rows[rows.length - 1].limit) {
      rows[rows.length - 1].items.push(b);
      rows[rows.length - 1].limit = Math.max(rows[rows.length - 1].limit, b[3] - 0.3 * (b[3] - b[1]));
    } else {
      rows.push({ limit: b[3] - 0.3 * (b[3] - b[1]), items: [b] });
    }
  }
  return rows.map((r) => r.items.sort((a, b) => b[2] - a[2]));
}

function connectedComponents8(mask, w, h, prob0) {
  const lab = new Int32Array(w * h);
  const stats = [null]; // index 0 unused (background)
  const stack = [];
  let nextLab = 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!mask[idx] || lab[idx]) continue;
      const id = nextLab++;
      let minX = x, maxX = x, minY = y, maxY = y, area = 0, sumP = 0;
      lab[idx] = id;
      stack.push(idx);
      while (stack.length) {
        const cur = stack.pop();
        const cy = (cur / w) | 0;
        const cx = cur - cy * w;
        area++;
        sumP += prob0[cur];
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            if (nx < 0 || nx >= w) continue;
            const nIdx = ny * w + nx;
            if (mask[nIdx] && !lab[nIdx]) {
              lab[nIdx] = id;
              stack.push(nIdx);
            }
          }
        }
      }
      stats.push({
        id, x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1,
        area, meanProb: sumP / Math.max(1, area),
      });
    }
  }
  return { lab, stats };
}

function medianNum(vals) {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  return s[s.length >> 1];
}

function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }

async function detectLines(detSess, img, opts = {}) {
  const IN_H = opts.inH || 1024;
  const thr = opts.thr ?? 0.5;
  const thrFull = opts.thrFull ?? 0.5;
  const conf = opts.conf ?? 0.8;
  const minH = opts.minH ?? 0.5;
  const reach = opts.reach ?? 0.75;

  // Wide-strip aspect padding matching detector.py:87
  let srcW = img.w, srcH = img.h, srcData = img.data;
  if (srcW > 1.4 * srcH) {
    const newH = Math.ceil(srcW / 1.4);
    const padVal = medianUint8(srcData);
    srcData = new Uint8Array(srcW * newH).fill(padVal);
    srcData.set(img.data, 0);
    srcH = newH;
  }
  const r = IN_H / srcH;
  const rw = Math.max(16, Math.round(srcW * r));
  const rh = IN_H;
  const resized = resizeGrayBilinear(srcData, srcW, srcH, rw, rh);
  const ph = rh + ((-rh) % 16 + 16) % 16;
  const pw = rw + ((-rw) % 16 + 16) % 16;
  const inp = new Float32Array(ph * pw);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      inp[y * pw + x] = (255 - resized[y * rw + x]) / 255.0;
    }
  }
  const t0 = performance.now();
  const outMap = await detSess.run({ image: new ort.Tensor('float32', inp, [1, 1, ph, pw]) });
  const detInferMs = performance.now() - t0;
  const logits = outMap.logits;
  const [, C, OH, OW] = logits.dims;
  const plane = OH * OW;
  const raw = logits.data;
  const p0 = new Float32Array(plane);
  const p1 = new Float32Array(plane);
  const coreMask = new Uint8Array(plane);
  for (let i = 0; i < plane; i++) {
    const v0 = sigmoid(raw[i]);
    const v1 = C > 1 ? sigmoid(raw[plane + i]) : 0;
    p0[i] = v0;
    p1[i] = v1;
    coreMask[i] = v0 > thr ? 1 : 0;
  }

  const { lab, stats } = connectedComponents8(coreMask, OW, OH, p0);
  const wideHeights = stats.slice(1).filter((s) => s.w > 4 * s.h).map((s) => s.h);
  const medH = medianNum(wideHeights);
  const validIds = new Set();
  for (const s of stats.slice(1)) {
    if (s.meanProb >= conf && s.h >= minH * medH) validIds.add(s.id);
  }
  for (let i = 0; i < plane; i++) if (lab[i] && !validIds.has(lab[i])) lab[i] = 0;

  // Multi-source BFS growth inside full mask (nearest-core approximation, max 64 steps)
  const queue = new Int32Array(plane);
  const dist = new Int16Array(plane).fill(-1);
  let head = 0, tail = 0;
  for (let i = 0; i < plane; i++) {
    if (lab[i] > 0) {
      dist[i] = 0;
      queue[tail++] = i;
    }
  }
  const fullMask = new Uint8Array(plane);
  for (let i = 0; i < plane; i++) fullMask[i] = (p1[i] > thrFull || lab[i] > 0) ? 1 : 0;
  const dirs = [-1, 1, -OW, OW, -OW - 1, -OW + 1, OW - 1, OW + 1];
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur];
    if (d >= 64) continue;
    const cy = (cur / OW) | 0;
    const cx = cur - cy * OW;
    const lId = lab[cur];
    for (let k = 0; k < dirs.length; k++) {
      const ni = cur + dirs[k];
      if (ni < 0 || ni >= plane) continue;
      const ny = (ni / OW) | 0;
      const nx = ni - ny * OW;
      if (Math.abs(nx - cx) > 1 || Math.abs(ny - cy) > 1) continue;
      if (!fullMask[ni] || dist[ni] >= 0) continue;
      lab[ni] = lId;
      dist[ni] = d + 1;
      queue[tail++] = ni;
    }
  }

  const sFactor = 2 / r;
  const bounds = new Map();
  for (let y = 0; y < OH; y++) {
    for (let x = 0; x < OW; x++) {
      const id = lab[y * OW + x];
      if (!id) continue;
      const st = stats[id];
      const m = reach * st.h;
      if (y < st.y - m || y >= st.y + st.h + m) continue;
      if (x < st.x - 2 * st.h || x >= st.x + st.w + 2 * st.h) continue;
      let b = bounds.get(id);
      if (!b) bounds.set(id, (b = { x0: x, x1: x, y0: y, y1: y, n: 0 }));
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y;
      if (y > b.y1) b.y1 = y;
      b.n++;
    }
  }
  const boxes = [];
  for (const b of bounds.values()) {
    if (b.n < 3) continue;
    const x0 = Math.max(0, Math.floor(b.x0 * sFactor));
    const x1 = Math.min(img.w, Math.floor((b.x1 + 1) * sFactor));
    const y0 = Math.max(0, Math.floor(b.y0 * sFactor));
    const y1 = Math.min(img.h, Math.floor((b.y1 + 1) * sFactor));
    if (x1 - x0 < y1 - y0 && (y1 - y0) * (x1 - x0) < 4 * sFactor * sFactor * 9) continue;
    boxes.push([x0, y0, x1, y1]);
  }
  return { rows: rowsOf(boxes), detInferMs, coreCount: validIds.size, dims: [ph, pw] };
}

function fromScanOrderSimple(units) {
  // Reverse LTR runs (digits & ASCII Latin) within RTL scan order
  const isLtr = (ch) => /[0-9\u0660-\u0669A-Za-z]/.test(ch);
  const out = [];
  let run = [];
  for (const u of units) {
    if (isLtr(u[0])) run.push(u);
    else {
      if (run.length) { out.push(...run.reverse()); run = []; }
      out.push(u);
    }
  }
  if (run.length) out.push(...run.reverse());
  return out;
}

function decodeUnits(vocab, tokenIds) {
  const rev = [...tokenIds].reverse().map((t) => vocab[t]);
  const logical = fromScanOrderSimple(rev);
  let s = '';
  for (const u of logical) {
    if (typeof u === 'string') continue;
    s += u[0] + marksForLabel(u[1]);
  }
  return s.normalize('NFC');
}

async function recognizeLines(recSess, vocab, crops) {
  if (!crops.length) return { results: [], recInferMs: 0 };
  const H = 32;
  const resized = crops.map((c) => {
    const rw = Math.max(8, Math.round((c.w * H) / c.h));
    return { w: rw, data: resizeGrayBilinear(c.data, c.w, c.h, rw, H) };
  });
  const maxW = Math.max(...resized.map((r) => r.w));
  const W = maxW + ((-maxW) % 4 + 4) % 4;
  const B = resized.length;
  const inp = new Float32Array(B * H * W);
  for (let b = 0; b < B; b++) {
    const r = resized[b];
    const base = b * H * W;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < r.w; x++) {
        inp[base + y * W + x] = (255 - r.data[y * r.w + x]) / 255.0;
      }
    }
  }
  const t0 = performance.now();
  const outMap = await recSess.run({ lines: new ort.Tensor('float32', inp, [B, 1, H, W]) });
  const recInferMs = performance.now() - t0;
  const logits = outMap.logits;
  const [, T, V] = logits.dims;
  const data = logits.data;
  const results = [];
  for (let b = 0; b < B; b++) {
    const validFrames = Math.min(T, Math.floor(resized[b].w / 2));
    const seq = [];
    const cp = [];
    let last = 0;
    for (let f = 0; f < validFrames; f++) {
      const off = (b * T + f) * V;
      let bestId = 0, bestVal = -Infinity;
      for (let v = 0; v < V; v++) {
        const val = data[off + v];
        if (val > bestVal) { bestVal = val; bestId = v; }
      }
      let prob = 0;
      if (bestId !== 0) {
        let sumExp = 0;
        for (let v = 0; v < V; v++) sumExp += Math.exp(data[off + v] - bestVal);
        prob = 1 / sumExp;
      }
      if (bestId !== 0 && bestId !== last) {
        seq.push(bestId);
        cp.push(prob);
      } else if (bestId !== 0 && cp.length) {
        if (prob > cp[cp.length - 1]) cp[cp.length - 1] = prob;
      }
      last = bestId;
    }
    const text = decodeUnits(vocab, seq);
    const conf = cp.length ? Number(Math.min(...cp).toFixed(4)) : 0;
    results.push({ text, conf });
  }
  return { results, recInferMs };
}

function stripMarks(s) {
  return s.replace(/[\u064B-\u065F\u0670]/g, '').replace(/\s+/g, ' ').trim();
}
function editDistance(a, b) {
  const dp = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) dp[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}
function cerPct(hyp, ref) {
  const h = stripMarks(hyp), r = stripMarks(ref);
  if (!r.length) return null;
  return Number(((100 * editDistance(h, r)) / r.length).toFixed(2));
}

async function runMode(mode, samplePaths, vocab, outDir) {
  const detFile = mode === 'int8' ? 'det.int8.onnx' : 'det.onnx';
  const recFile = mode === 'int8' ? 'rec.int8.onnx' : 'rec.onnx';
  const tLoad0 = performance.now();
  const detSess = await ort.InferenceSession.create(fs.readFileSync(path.join(WEIGHTS_DIR, detFile)), { executionProviders: ['wasm'] });
  const recSess = await ort.InferenceSession.create(fs.readFileSync(path.join(WEIGHTS_DIR, recFile)), { executionProviders: ['wasm'] });
  const loadMs = Number((performance.now() - tLoad0).toFixed(1));
  const pages = [];

  for (const sp of samplePaths) {
    const t0 = performance.now();
    const rawImg = readPgm(sp);
    const img = prepAutoInvert(rawImg, true);
    let rows, detInferMs = 0, usedStripBypass = false;
    if (img.w >= 4.0 * img.h && nTextBands(img) <= 1) {
      rows = tightenRows(img, [[[0, 0, img.w, img.h]]]);
      usedStripBypass = true;
    } else {
      const det = await detectLines(detSess, img);
      detInferMs = det.detInferMs;
      rows = tightenRows(img, det.rows);
    }
    const flatBoxes = [];
    const crops = [];
    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      for (const box of rows[rIdx]) {
        const [x0, y0, x1, y1] = box;
        if (y1 - y0 < 6 || x1 - x0 < 6) continue;
        const cw = x1 - x0, ch = y1 - y0;
        const data = new Uint8Array(cw * ch);
        for (let yy = 0; yy < ch; yy++) {
          data.set(img.data.subarray((y0 + yy) * img.w + x0, (y0 + yy) * img.w + x1), yy * cw);
        }
        flatBoxes.push({ row: rIdx, box });
        crops.push({ w: cw, h: ch, data });
      }
    }
    const rec = await recognizeLines(recSess, vocab, crops);
    const lines = flatBoxes.map((fb, idx) => ({
      row: fb.row,
      box: fb.box,
      text: rec.results[idx].text,
      confidence: rec.results[idx].conf,
    }));
    const rowTexts = [];
    for (const l of lines) {
      rowTexts[l.row] = rowTexts[l.row] ? rowTexts[l.row] + ' ' + l.text : l.text;
    }
    const fullText = rowTexts.filter(Boolean).join('\n');
    const totalMs = Number((performance.now() - t0).toFixed(1));
    const rssMb = Number((process.memoryUsage().rss / 1048576).toFixed(1));
    const gtPath = sp.replace(/\.pgm$/i, '.txt');
    const gt = fs.existsSync(gtPath) ? fs.readFileSync(gtPath, 'utf8').trim() : null;
    pages.push({
      mode,
      sample: path.basename(sp),
      width: img.w,
      height: img.h,
      inverted: img.inverted,
      usedStripBypass,
      lineCount: lines.length,
      detMs: Number(detInferMs.toFixed(1)),
      recMs: Number(rec.recInferMs.toFixed(1)),
      totalMs,
      rssMb,
      cerBarePct: gt != null ? cerPct(fullText, gt) : null,
      text: fullText,
      lines,
    });
  }

  await detSess.release();
  await recSess.release();

  fs.mkdirSync(outDir, { recursive: true });
  const jsonlPath = path.join(outDir, `results_${mode}.jsonl`);
  fs.writeFileSync(jsonlPath, pages.map((p) => JSON.stringify(p)).join('\n') + '\n', 'utf8');
  for (const p of pages) {
    fs.writeFileSync(path.join(outDir, `${path.basename(p.sample, '.pgm')}.${mode}.txt`), p.text + '\n', 'utf8');
  }
  return { mode, detFile, recFile, loadMs, pages, jsonlPath };
}

async function main() {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;

  const args = process.argv.slice(2);
  let mode = 'both';
  let single = false;
  let outDir = DEFAULT_OUT;
  const files = [];
  for (const a of args) {
    if (a.startsWith('--mode=')) mode = a.slice(7);
    else if (a === '--single') single = true;
    else if (a.startsWith('--out=')) outDir = path.resolve(a.slice(6));
    else files.push(path.resolve(a));
  }
  let samplePaths = files.length
    ? files
    : fs.readdirSync(SAMPLES_DIR).filter((f) => f.endsWith('.pgm')).sort().map((f) => path.join(SAMPLES_DIR, f));
  if (single) samplePaths = samplePaths.slice(0, 1);
  if (!samplePaths.length) throw new Error('No .pgm sample images found');

  const vocab = loadVocab();
  const modes = mode === 'both' ? ['fp32', 'int8'] : [mode];
  const summary = [];
  for (const m of modes) {
    summary.push(await runMode(m, samplePaths, vocab, outDir));
  }
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error('OCR_SANDBOX_ERROR:', err);
  process.exit(1);
});
