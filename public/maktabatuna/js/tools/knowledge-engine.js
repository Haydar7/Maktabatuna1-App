/* =====================================================================
   مكتبتنا — محرّك المعرفة والمجموعات والملاحظات المترابطة وخريطة الروابط
   مستلهم معمارياً (دون أي LLM مؤجل أو نسخ كود) من:
     - ChatPDF (المجلدات + الشواهد المرتبطة بالصفحات)
     - Logseq (الملاحظات الهرمية Outliner + [[الروابط]] + Backlinks + #الوسوم + #card)
     - Quivr (المساحات المنطقية Brains + مراقب الكلمات Alerts)
     - Kotaemon (الاسترجاع الهجين + درجة الصلة + مجموعات الملفات + رسم العلاقات)
   التخزين مستقل تماماً في localStorage تحت مفتاح maktabatuna-knowledge-v1
   ولا يمس إطلاقاً مخططات IndexedDB الحالية (abl-local-library v2 وغيرها).
   ===================================================================== */
(function (root) {
  'use strict';

  const STORE_KEY = 'maktabatuna-knowledge-v1';
  const MAX_NOTES = 500;
  const MAX_COLLECTIONS = 100;
  const MAX_ALERTS = 80;

  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function emptyStore() {
    return {
      v: 1,
      collections: [], // { id, name, desc, color, bookKeys: [], excerpts: [{ id, bookKey, title, page, text, ts }], ts }
      notes: [],       // { id, title, content, collectionId, ts, updatedAt }
      alerts: []       // { id, query, collectionId, lastCount, lastChecked, ts }
    };
  }

  function load() {
    try {
      if (typeof localStorage === 'undefined') return emptyStore();
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      return {
        v: 1,
        collections: Array.isArray(raw.collections) ? raw.collections : [],
        notes: Array.isArray(raw.notes) ? raw.notes : [],
        alerts: Array.isArray(raw.alerts) ? raw.alerts : []
      };
    } catch (_) {
      return emptyStore();
    }
  }

  function save(data) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORE_KEY, JSON.stringify({
          v: 1,
          collections: (data.collections || []).slice(0, MAX_COLLECTIONS),
          notes: (data.notes || []).slice(0, MAX_NOTES),
          alerts: (data.alerts || []).slice(0, MAX_ALERTS)
        }));
      }
    } catch (_) {}
  }

  /* ---------- استخراج الروابط الداخلية [[...]] والوسوم #... والبطاقات #card ---------- */
  function extractWikilinks(text) {
    const out = [];
    const seen = new Set();
    const re = /\[\[([^\[\]\n]{1,80})\]\]/g;
    let m;
    while ((m = re.exec(String(text || ''))) !== null) {
      const target = m[1].trim();
      if (target && !seen.has(target)) { seen.add(target); out.push(target); }
    }
    return out;
  }

  function extractTags(text) {
    const out = [];
    const seen = new Set();
    const re = /(?:^|\s)#([\p{L}\p{N}_-]{2,40})/gu;
    let m;
    while ((m = re.exec(String(text || ''))) !== null) {
      const tag = m[1].trim();
      if (tag && !seen.has(tag)) { seen.add(tag); out.push(tag); }
    }
    return out;
  }

  function extractFlashcardsFromNotes(notes) {
    const cards = [];
    for (const n of (notes || [])) {
      const lines = String(n.content || '').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (/#card\b/i.test(lines[i])) {
          const front = lines[i].replace(/#card\b/gi, '').replace(/^\s*[-*•]\s*/, '').trim();
          const back = (lines[i + 1] || '').replace(/^\s*[-*•]\s*/, '').trim();
          if (front) cards.push({ noteId: n.id, noteTitle: n.title, front, back });
        }
      }
    }
    return cards;
  }

  function computeBacklinks(notes, targetTitle) {
    const key = String(targetTitle || '').trim().toLowerCase();
    if (!key) return [];
    const hits = [];
    for (const n of (notes || [])) {
      const links = extractWikilinks(n.content);
      if (links.some(l => l.toLowerCase() === key)) {
        hits.push({ id: n.id, title: n.title, snippet: String(n.content || '').slice(0, 140) });
      }
    }
    return hits;
  }

  /* ---------- عمليات المجموعات البحثية (Collections / Brains) ---------- */
  function createCollection(name, desc, color) {
    const data = load();
    const col = {
      id: uid('col'),
      name: String(name || 'مجموعة جديدة').trim().slice(0, 80),
      desc: String(desc || '').trim().slice(0, 240),
      color: String(color || '#0a686e'),
      bookKeys: [],
      excerpts: [],
      ts: Date.now()
    };
    data.collections.unshift(col);
    save(data);
    return col;
  }

  function deleteCollection(id) {
    const data = load();
    data.collections = data.collections.filter(c => c.id !== id);
    save(data);
  }

  function addBookToCollection(colId, bookKey) {
    const data = load();
    const col = data.collections.find(c => c.id === colId);
    if (!col || !bookKey) return null;
    if (!col.bookKeys.includes(bookKey)) col.bookKeys.push(bookKey);
    save(data);
    return col;
  }

  function removeBookFromCollection(colId, bookKey) {
    const data = load();
    const col = data.collections.find(c => c.id === colId);
    if (!col) return null;
    col.bookKeys = col.bookKeys.filter(k => k !== bookKey);
    save(data);
    return col;
  }

  function addExcerptToCollection(colId, excerpt) {
    const data = load();
    const col = data.collections.find(c => c.id === colId);
    if (!col) return null;
    col.excerpts.unshift({
      id: uid('exc'),
      bookKey: String(excerpt.bookKey || ''),
      title: String(excerpt.title || ''),
      page: Number(excerpt.page) || 1,
      text: String(excerpt.text || '').slice(0, 1200),
      ts: Date.now()
    });
    save(data);
    return col;
  }

  /* ---------- عمليات الملاحظات المترابطة (Outliner Notes) ---------- */
  function saveNote(note) {
    const data = load();
    const now = Date.now();
    if (note.id) {
      const idx = data.notes.findIndex(n => n.id === note.id);
      if (idx >= 0) {
        data.notes[idx] = {
          ...data.notes[idx],
          title: String(note.title || data.notes[idx].title).trim().slice(0, 120),
          content: String(note.content ?? data.notes[idx].content),
          collectionId: note.collectionId !== undefined ? note.collectionId : data.notes[idx].collectionId,
          updatedAt: now
        };
        save(data);
        return data.notes[idx];
      }
    }
    const created = {
      id: uid('note'),
      title: String(note.title || 'ملاحظة بدون عنوان').trim().slice(0, 120),
      content: String(note.content || ''),
      collectionId: note.collectionId || '',
      ts: now,
      updatedAt: now
    };
    data.notes.unshift(created);
    save(data);
    return created;
  }

  function deleteNote(id) {
    const data = load();
    data.notes = data.notes.filter(n => n.id !== id);
    save(data);
  }

  /* ---------- عمليات مراقب الكلمات (Watch / Saved Queries) ---------- */
  function addAlert(query, collectionId) {
    const q = String(query || '').trim();
    if (!q) return null;
    const data = load();
    const al = { id: uid('alt'), query: q, collectionId: collectionId || '', lastCount: 0, lastChecked: 0, ts: Date.now() };
    data.alerts.unshift(al);
    save(data);
    return al;
  }

  function deleteAlert(id) {
    const data = load();
    data.alerts = data.alerts.filter(a => a.id !== id);
    save(data);
  }

  /* ---------- بناء خريطة المعرفة (Nodes + Edges — خالصة وقابلة للاختبار) ---------- */
  function buildGraphData(storeData, booksMap) {
    const data = storeData || load();
    const nodes = [];
    const edges = [];
    const nodeIds = new Set();
    const addNode = (id, label, kind, meta) => {
      if (!id || nodeIds.has(id)) return;
      nodeIds.add(id);
      nodes.push({ id, label: String(label || id).slice(0, 36), kind, meta: meta || {} });
    };
    const addEdge = (from, to, kind) => {
      if (from && to && from !== to && nodeIds.has(from) && nodeIds.has(to)) {
        edges.push({ from, to, kind });
      }
    };

    for (const col of data.collections) {
      const cid = `col:${col.id}`;
      addNode(cid, col.name, 'collection', { id: col.id, count: col.bookKeys.length + col.excerpts.length });
      for (const bk of col.bookKeys) {
        const meta = booksMap && booksMap.get ? booksMap.get(bk) : null;
        const title = meta ? (meta.title || bk) : bk;
        const bid = `book:${bk}`;
        addNode(bid, title, 'book', { bookKey: bk });
        addEdge(cid, bid, 'contains');
      }
    }

    const noteByTitle = new Map();
    for (const n of data.notes) {
      const nid = `note:${n.id}`;
      addNode(nid, n.title, 'note', { id: n.id });
      noteByTitle.set(n.title.toLowerCase(), nid);
      if (n.collectionId) addEdge(`col:${n.collectionId}`, nid, 'contains');
      for (const tag of extractTags(n.content)) {
        const tid = `tag:${tag}`;
        addNode(tid, `#${tag}`, 'tag', { tag });
        addEdge(nid, tid, 'tagged');
      }
    }
    for (const n of data.notes) {
      const nid = `note:${n.id}`;
      for (const link of extractWikilinks(n.content)) {
        const targetNid = noteByTitle.get(link.toLowerCase());
        if (targetNid) {
          addEdge(nid, targetNid, 'link');
        } else {
          const refId = `ref:${link.toLowerCase()}`;
          addNode(refId, link, 'ref', { title: link });
          addEdge(nid, refId, 'link');
        }
      }
    }
    return { nodes: nodes.slice(0, 120), edges: edges.slice(0, 260) };
  }

  /* ---------- بحث الشواهد الهجين (المكتبة + الحواشي + المجموعات + الملاحظات) ---------- */
  async function searchEvidence(query, opts) {
    const o = opts || {};
    const q = String(query || '').trim();
    if (!q) return { ok: false, error: 'اكتب كلمة أو عبارة للبحث.', hits: [] };
    const aiBr = root.MaktabatunaAiBranches || null;
    const norm = (s) => {
      const str = String(s || '');
      if (aiBr && typeof aiBr.normalizeAr === 'function') return aiBr.normalizeAr(str);
      if (root.MaktabatunaToolPipeline) {
        return root.MaktabatunaToolPipeline.transformArabicText(str.toLowerCase(), { stripDiacritics: true, stripTatweel: true, normalizeAlef: true, normalizeYeh: true });
      }
      return str.toLowerCase();
    };
    const nq = norm(q);
    const terms = nq.split(/\s+/).filter(Boolean);
    const data = load();
    const noteHits = [];
    const excerptHits = [];
    const libraryHits = [];
    const footnoteHits = [];

    // 1. Search local notes
    for (const n of data.notes) {
      if (o.collectionId && n.collectionId !== o.collectionId) continue;
      const hay = norm(`${n.title} ${n.content}`);
      const matches = terms.filter(t => hay.includes(t)).length;
      if (matches > 0) {
        noteHits.push({
          id: `note:${n.id}`,
          kind: 'note', score: Number((matches / terms.length + 0.3).toFixed(2)),
          title: n.title, snippet: String(n.content || '').slice(0, 220),
          snippetVerified: true,
          noteId: n.id, source: 'ملاحظاتك'
        });
      }
    }

    // 2. Search collection excerpts
    for (const c of data.collections) {
      if (o.collectionId && c.id !== o.collectionId) continue;
      for (const ex of c.excerpts) {
        const hay = norm(`${ex.title} ${ex.text}`);
        const matches = terms.filter(t => hay.includes(t)).length;
        if (matches > 0) {
          excerptHits.push({
            id: `exc:${ex.id}`,
            kind: 'excerpt', score: Number((matches / terms.length + 0.25).toFixed(2)),
            title: ex.title || c.name, page: ex.page, bookKey: ex.bookKey,
            snippet: ex.text.slice(0, 220),
            snippetVerified: true,
            source: `مجموعة: ${c.name}`
          });
        }
      }
    }

    // 3. Reuse headless library & footnote search API if indexed
    let libraryError = '';
    if (root.MaktabatunaSearchApi?.searchHeadless) {
      try {
        const res = await root.MaktabatunaSearchApi.searchHeadless(q, {
          limit: o.limit || 20,
          includeFootnotes: true,
          includeSnippets: true,
          zone: o.zone || 'all'
        });
        if (res && res.ok) {
          const allowedBooks = o.collectionId
            ? new Set((data.collections.find(c => c.id === o.collectionId)?.bookKeys) || [])
            : null;
          for (const it of (res.results || [])) {
            if (allowedBooks && allowedBooks.size && !allowedBooks.has(it.bookKey)) continue;
            const realSnippet = String(it.snippet || '').trim();
            libraryHits.push({
              id: `page:${it.bookKey}:${it.page}`,
              kind: 'page', score: Number((0.5 + Math.min(0.5, (it.score || 0) / 10)).toFixed(2)),
              title: it.title, author: it.author, bookKey: it.bookKey, page: it.page,
              snippet: realSnippet || `مقتطف النص غير محمّل — صفحة ${it.page}`,
              snippetVerified: Boolean(it.snippetVerified && realSnippet),
              sectionPath: it.sectionPath || '',
              source: 'فهرس المكتبة'
            });
          }
          for (const fh of (res.footnoteHits || [])) {
            if (allowedBooks && allowedBooks.size && !allowedBooks.has(fh.bookKey)) continue;
            const fnSnippet = String(fh.snippet || '').trim();
            footnoteHits.push({
              id: `fn:${fh.bookKey}:${fh.page}:${fh.label || ''}`,
              kind: 'footnote', score: 0.72,
              title: fh.title, bookKey: fh.bookKey, page: fh.page,
              snippet: fnSnippet || `حاشية (${fh.label || ''})`,
              snippetVerified: Boolean(fh.snippetVerified !== false && fnSnippet),
              source: 'فهرس الحواشي'
            });
          }
        } else if (res && res.error === 'INDEX_NOT_READY') {
          libraryError = 'فهرس الكتب غير محمّل بعد؛ تم البحث في الملاحظات والمجموعات فقط.';
        }
      } catch (_) {}
    }

    let merged = [];
    if (aiBr && typeof aiBr.reciprocalRankFusion === 'function') {
      const fused = aiBr.reciprocalRankFusion([
        noteHits.sort((a, b) => b.score - a.score),
        excerptHits.sort((a, b) => b.score - a.score),
        libraryHits.sort((a, b) => b.score - a.score),
        footnoteHits.sort((a, b) => b.score - a.score),
      ]);
      merged = typeof aiBr.rerankPassages === 'function'
        ? aiBr.rerankPassages(q, fused.map((it) => ({ ...it, text: `${it.title || ''} ${it.snippet || ''}` })), { limit: 40 })
          .map((it) => ({ ...it, score: Number((it.rerankScore ?? it.rrfScore ?? it.score ?? 0).toFixed(3)) }))
        : fused.slice(0, 40);
    } else {
      merged = [...noteHits, ...excerptHits, ...libraryHits, ...footnoteHits];
      merged.sort((a, b) => (b.score || 0) - (a.score || 0));
      merged = merged.slice(0, 40);
    }
    return { ok: true, query: q, total: merged.length, hits: merged, libraryNote: libraryError };
  }

  /* ---------- تصدير خزنة المعرفة (Markdown / JSON) ---------- */
  function exportKnowledgeMarkdown() {
    const data = load();
    const lines = ['# خزنة المعرفة — مكتبتنا', ''];
    lines.push(`## المجموعات البحثية (${data.collections.length})`, '');
    for (const c of data.collections) {
      lines.push(`### ${c.name}`);
      if (c.desc) lines.push(c.desc);
      lines.push(`- الكتب المرتبطة: ${c.bookKeys.length}`);
      lines.push(`- الشواهد المحفوظة: ${c.excerpts.length}`);
      for (const ex of c.excerpts) {
        lines.push(`  > "${ex.text.replace(/\n/g, ' ')}" — (${ex.title}، ص ${ex.page})`);
      }
      lines.push('');
    }
    lines.push(`## الملاحظات المترابطة (${data.notes.length})`, '');
    for (const n of data.notes) {
      lines.push(`### ${n.title}`, '', n.content, '');
    }
    return lines.join('\n');
  }

  const api = {
    STORE_KEY,
    load,
    save,
    extractWikilinks,
    extractTags,
    extractFlashcardsFromNotes,
    computeBacklinks,
    createCollection,
    deleteCollection,
    addBookToCollection,
    removeBookFromCollection,
    addExcerptToCollection,
    saveNote,
    deleteNote,
    addAlert,
    deleteAlert,
    buildGraphData,
    searchEvidence,
    exportKnowledgeMarkdown
  };

  root.MaktabatunaKnowledgeEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
