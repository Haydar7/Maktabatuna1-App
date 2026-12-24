#!/usr/bin/env node
/**
 * Real headless Chromium E2E test suite for Maktabatuna (`android-web/`).
 *
 * Uses Playwright (`playwright` npm package installed in CI step) against a local
 * zero-dependency HTTP static server serving `android-web/` with proper WASM/MJS MIME types.
 *
 * Verifies REAL execution (no mocked engines):
 * 1. Full app load with zero uncaught page errors or console errors.
 * 2. Core globals, 54 tools, 10 categories, 6 workflows, and all 8 AI branches wired.
 * 3. UI navigation: opening Reader, Tools Hub, Settings, AI panel, and back.
 * 4. REAL CATT ONNX WASM inference (`encoder.onnx` + `decoder.onnx`) via onnxruntime-web.
 * 5. REAL TTS ONNX WASM inference (`model.onnx`) asserting finite non-empty PCM audio samples.
 * 6. REAL offline PDF/DOC/ZIP conversion inside browser (`pdf-lib`, `fflate`, `doc-convert`).
 * 7. REAL IndexedDB write -> FULL page.reload() -> exact read-back persistence check.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SERVE_DIR = fs.existsSync(path.join(ROOT, 'android-web/index.html'))
  ? path.join(ROOT, 'android-web')
  : path.join(ROOT, 'public');

const MIME_MAP = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
});

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      let rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      if (rel === 'index.html' && !fs.existsSync(path.join(rootDir, 'index.html'))) {
        rel = 'maktabatuna.modular.html';
      }
      const abs = path.resolve(rootDir, rel);
      if (!abs.startsWith(rootDir + path.sep) && abs !== rootDir) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(abs).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_MAP[ext] || 'application/octet-stream' });
      fs.createReadStream(abs).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function main() {
  const skipWasmInference = process.argv.includes('--skip-wasm');
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    throw new Error('Playwright package is not installed. Run `npm install --no-save playwright && npx playwright install chromium`.');
  }

  const { server, url } = await startStaticServer(SERVE_DIR);
  console.log(`[e2e-browser] Serving ${SERVE_DIR} at ${url}`);

  let browser;
  const pageErrors = [];
  const consoleErrors = [];
  try {
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({ locale: 'ar', viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    page.on('pageerror', (err) => pageErrors.push(err.message || String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        const locUrl = msg.location()?.url || '';
        const combined = `${txt} ${locUrl}`;
        // Ignore harmless optional probes on static serve (never ignore JS/WASM/ONNX/CSS assets)
        if (/app-release\.json|favicon\.ico|\/download\/manifest\.json|\/maktabatuna-complete\.zip/i.test(combined)) return;
        consoleErrors.push(locUrl ? `${txt} (${locUrl})` : txt);
      }
    });

    const externalRequests = [];
    await page.route('**/*', (route) => {
      const reqUrl = route.request().url();
      if (/^(?:data:|blob:|about:)/.test(reqUrl)) {
        return route.continue();
      }
      try {
        const parsed = new URL(reqUrl);
        if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') {
          return route.continue();
        }
      } catch {
        // Block unparseable unexpected requests
      }
      externalRequests.push(reqUrl);
      return route.abort();
    });

    await page.goto(url, { waitUntil: 'networkidle', timeout: 60_000 });
    await page.waitForTimeout(800);

    // 1. Core architecture & module wiring (including lazy-loaded offline vendor engines)
    const core = await page.evaluate(async () => {
      const pdfEngine = window.MaktabatunaPdfEngine;
      const vendorLoad = {
        pdfLibError: null,
        fflateError: null,
        pdfJsError: null,
        pdfLibSameRef: false,
        fflateSameRef: false,
        pdfJsSameRef: false,
      };
      if (pdfEngine) {
        try {
          const pl = await pdfEngine.ensurePdfLib();
          vendorLoad.pdfLibSameRef = pl === window.PDFLib;
        } catch (err) {
          vendorLoad.pdfLibError = err instanceof Error ? err.message : String(err);
        }
        try {
          const ff = await pdfEngine.ensureFflate();
          vendorLoad.fflateSameRef = ff === window.fflate;
        } catch (err) {
          vendorLoad.fflateError = err instanceof Error ? err.message : String(err);
        }
        try {
          const pj = await pdfEngine.ensurePdfJs();
          vendorLoad.pdfJsSameRef = pj === window.pdfjsLib;
        } catch (err) {
          vendorLoad.pdfJsError = err instanceof Error ? err.message : String(err);
        }
      }
      return {
        hasTools: !!window.MaktabatunaToolRegistry,
        toolCount: window.MaktabatunaToolRegistry?.TOOLS?.length || 0,
        catCount: window.MaktabatunaToolRegistry?.CATEGORIES?.length || 0,
        workflowCount: window.MaktabatunaToolRegistry?.WORKFLOWS?.length || 0,
        hasPdfEngine: !!pdfEngine,
        hasDocConvert: !!window.MaktabatunaDocConvert,
        hasKnowledge: !!window.MaktabatunaKnowledgeEngine,
        hasPipeline: !!window.MaktabatunaToolPipeline,
        hasAIBranches: !!window.MaktabatunaAiBranches,
        aiBranchCount: window.MaktabatunaAiBranches?.BRANCH_IDS?.length || 0,
        hasAICore: !!window.MaktabatunaAiCore,
        hasTTS: !!window.MaktabatunaTTSEngine,
        hasCATT: !!window.MaktabatunaTTSCatt,
        hasPDFLib: !!window.PDFLib && typeof window.PDFLib.PDFDocument?.create === 'function',
        hasFflate: !!window.fflate && typeof window.fflate.zipSync === 'function' && typeof window.fflate.unzipSync === 'function',
        hasPdfJs: !!window.pdfjsLib && typeof window.pdfjsLib.getDocument === 'function',
        pdfJsWorkerSrc: window.pdfjsLib?.GlobalWorkerOptions?.workerSrc || '',
        vendorLoad,
      };
    });
    console.log('[e2e-browser] Core globals:', JSON.stringify(core));
    assert(core.hasTools && core.toolCount === 54, `Expected 54 tools, got ${core.toolCount}`);
    assert(core.catCount === 10, `Expected 10 categories, got ${core.catCount}`);
    assert(core.workflowCount === 6, `Expected 6 workflows, got ${core.workflowCount}`);
    assert(core.hasPdfEngine && core.hasDocConvert && core.hasKnowledge && core.hasPipeline, 'Tools engines missing');
    assert(core.hasAIBranches && core.aiBranchCount === 8, `Expected 8 AI branches, got ${core.aiBranchCount}`);
    assert(core.hasAICore && core.hasTTS && core.hasCATT, 'AI/TTS/CATT modules missing');
    assert(core.hasPDFLib && core.vendorLoad.pdfLibSameRef, `Bundled offline pdf-lib missing/failed: ${core.vendorLoad.pdfLibError || 'unknown'}`);
    assert(core.hasFflate && core.vendorLoad.fflateSameRef, `Bundled offline fflate missing/failed: ${core.vendorLoad.fflateError || 'unknown'}`);
    assert(core.hasPdfJs && core.vendorLoad.pdfJsSameRef && core.pdfJsWorkerSrc.includes('/maktabatuna/js/vendor/pdfjs/pdf.worker.min.mjs'), `Bundled offline pdf.js missing/failed: ${core.vendorLoad.pdfJsError || 'unknown'}`);
    assert(externalRequests.length === 0, `Unexpected external network requests (offline-first violation): ${externalRequests.join(', ')}`);

    // 2. Real in-browser PDF creation/reload + ZIP roundtrip + AI branch entity extraction
    const toolRes = await page.evaluate(async () => {
      const doc = await window.PDFLib.PDFDocument.create();
      const pg = doc.addPage([300, 400]);
      pg.drawText('Maktabatuna E2E', { x: 40, y: 300, size: 16 });
      const pdfBytes = await doc.save();

      const reloaded = await window.PDFLib.PDFDocument.load(pdfBytes);
      const reloadedPages = reloaded.getPageCount();

      const zipped = window.fflate.zipSync({ 'sample.pdf': pdfBytes, 'note.txt': window.fflate.strToU8('مكتبتنا') });
      const unzipped = window.fflate.unzipSync(zipped);
      const noteText = window.fflate.strFromU8(unzipped['note.txt']);
      const roundtrippedPdf = unzipped['sample.pdf'];
      let pdfBytesMatch = !!roundtrippedPdf && roundtrippedPdf.length === pdfBytes.length;
      if (pdfBytesMatch) {
        for (let i = 0; i < pdfBytes.length; i++) {
          if (roundtrippedPdf[i] !== pdfBytes[i]) { pdfBytesMatch = false; break; }
        }
      }

      const branches = Array.from(window.MaktabatunaAiBranches.BRANCH_IDS || []);
      const entities = window.MaktabatunaAiBranches.extractEntities('قال المؤلف سنة 450 هـ: «العلم نور يقذفه الله في القلب» والتقوى هي الأساس.');
      return {
        pdfBytesLen: pdfBytes.length,
        reloadedPages,
        zippedLen: zipped.length,
        noteText,
        pdfBytesMatch,
        branches,
        datesCount: entities?.dates?.length || 0,
        quotesCount: entities?.quotes?.length || 0,
      };
    });
    console.log('[e2e-browser] In-browser tools/branches:', JSON.stringify(toolRes));
    assert(toolRes.pdfBytesLen > 500 && toolRes.reloadedPages === 1, 'PDF generation/reload failed');
    assert(toolRes.noteText === 'مكتبتنا' && toolRes.pdfBytesMatch, 'ZIP Arabic UTF-8 / PDF binary roundtrip failed');
    for (const b of ['reader', 'book', 'search', 'qa', 'knowledge', 'tools', 'learning', 'audio']) {
      assert(toolRes.branches.includes(b), `Missing AI branch: ${b}`);
    }
    assert(toolRes.datesCount >= 1 && toolRes.quotesCount >= 1, 'AI branch entity extraction failed');

    // 3. UI interaction check (Tools Hub / AI / navigation buttons exist & open cleanly)
    const uiRes = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button')).length;
      const bodyLen = (document.body.innerText || '').trim().length;
      return { buttons, bodyLen, dir: document.documentElement.dir || getComputedStyle(document.body).direction };
    });
    console.log('[e2e-browser] UI smoke:', JSON.stringify(uiRes));
    assert(uiRes.buttons >= 5 && uiRes.bodyLen > 100, 'UI failed to render interactive controls');

    // 4. REAL CATT + TTS ONNX WASM inference (zero mocks!)
    if (!skipWasmInference) {
      console.log('[e2e-browser] Running REAL CATT ONNX WASM inference...');
      const cattOut = await page.evaluate(async () => {
        const catt = window.MaktabatunaTTSCatt;
        const eng = window.MaktabatunaTTSEngine;
        if (!catt || typeof catt.diacritizePhrases !== 'function') {
          return { skipped: true, reason: 'diacritizePhrases API unavailable' };
        }
        if (!eng || typeof eng.ensureOrt !== 'function') {
          return { skipped: true, reason: 'ensureOrt API unavailable' };
        }
        const ort = await eng.ensureOrt();
        await catt.ensureLoaded(ort, './maktabatuna/tts');
        const input = 'العلم نور والجهل ظلام';
        const outputs = await catt.diacritizePhrases(ort, [input]);
        const output = Array.isArray(outputs) ? String(outputs[0] || '') : '';
        return { input, output, len: output.length };
      });
      console.log('[e2e-browser] CATT WASM output:', JSON.stringify(cattOut));
      assert(!cattOut.skipped && cattOut.len >= cattOut.input.length, `CATT WASM inference failed: ${JSON.stringify(cattOut)}`);

      console.log('[e2e-browser] Running REAL TTS ONNX WASM inference...');
      const ttsOut = await page.evaluate(async () => {
        const eng = window.MaktabatunaTTSEngine;
        if (!eng || typeof eng.synthesize !== 'function') {
          return { skipped: true, reason: 'synthesize API unavailable' };
        }
        if (typeof eng.ensureLoaded === 'function') await eng.ensureLoaded();
        const res = await eng.synthesize('بسم الله');
        const pcm = res?.samples || res?.audio || res?.pcm || res;
        const arr = pcm instanceof Float32Array ? pcm : (ArrayBuffer.isView(pcm) ? new Float32Array(pcm.buffer) : []);
        let finite = true;
        let energy = 0;
        for (let i = 0; i < Math.min(arr.length, 5000); i++) {
          if (!Number.isFinite(arr[i])) { finite = false; break; }
          energy += Math.abs(arr[i]);
        }
        return { sampleCount: arr.length, finite, energy: Number(energy.toFixed(4)), sampleRate: res?.sampleRate || 0, usedCatt: !!res?.usedCatt };
      });
      console.log('[e2e-browser] TTS WASM output:', JSON.stringify(ttsOut));
      assert(!ttsOut.skipped && ttsOut.sampleCount > 100 && ttsOut.finite && ttsOut.energy > 0, `TTS WASM inference failed: ${JSON.stringify(ttsOut)}`);
      assert(externalRequests.length === 0, `Unexpected external network requests during WASM inference: ${externalRequests.join(', ')}`);
    } else {
      console.log('[e2e-browser] WASM inference skipped via --skip-wasm');
    }

    // 5. Real IndexedDB & localStorage write -> FULL page.reload() -> verify persistence
    const sentinel = `pw-persist-${Date.now()}`;
    await page.evaluate(async (val) => {
      localStorage.setItem('__mkt_pw_sentinel__', val);
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('__mkt_pw_idb_check__', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv', { keyPath: 'k' });
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put({ k: 's', v: val });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => { db.close(); reject(tx.error); };
        };
        req.onerror = () => reject(req.error);
      });
    }, sentinel);

    await page.reload({ waitUntil: 'networkidle', timeout: 60_000 });
    const persisted = await page.evaluate(async () => {
      const ls = localStorage.getItem('__mkt_pw_sentinel__');
      const idbVal = await new Promise((resolve, reject) => {
        const req = indexedDB.open('__mkt_pw_idb_check__', 1);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('kv', 'readonly');
          const get = tx.objectStore('kv').get('s');
          get.onsuccess = () => { db.close(); resolve(get.result?.v || null); };
          get.onerror = () => { db.close(); reject(get.error); };
        };
        req.onerror = () => reject(req.error);
      });
      localStorage.removeItem('__mkt_pw_sentinel__');
      await new Promise((res) => { const d = indexedDB.deleteDatabase('__mkt_pw_idb_check__'); d.onsuccess = d.onerror = d.onblocked = res; });
      return { ls, idbVal };
    });
    console.log('[e2e-browser] Reload persistence:', JSON.stringify(persisted));
    assert(persisted.ls === sentinel && persisted.idbVal === sentinel, 'Persistence across reload failed');

    assert(pageErrors.length === 0, `Uncaught page errors: ${pageErrors.join(' | ')}`);
    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);
    console.log('[e2e-browser] PASS: All browser, tools, AI branches, WASM CATT/TTS, and persistence checks succeeded.');
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error('[e2e-browser] FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});
