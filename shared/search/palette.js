/*
 * NAV3 — one ⌘K palette for all five books.
 *
 * Every page includes shared/search/palette.css and this script (defer). The
 * script injects its own dialog, so page owners only need the [data-zi-search]
 * button and the two <html> attributes:
 *
 *   data-zi-book="system-design"   current book (absent on home)
 *   data-zi-root="../"             path from this page to the site root
 *
 * Records are fetched from {ROOT}search-index/. All URLs in the index are
 * site-root-relative; they are resolved with data-zi-root at use time, so the
 * same files work at any page depth. Nothing is fetched off-origin.
 */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const BOOK_IDS = ['ai-engineering', 'system-design', 'sql-and-nosql', 'authentication-and-security', 'url-to-pixels'];
  // Best-scoring group first; Parts last (the N-SEARCH S3 decision).
  const GROUP_ORDER = ['chapter', 'step', 'section', 'term', 'lab', 'source', 'book', 'part'];
  const GROUP_LABEL = {
    chapter: 'Chapters', step: 'Steps', section: 'Sections', term: 'Terms / concepts',
    lab: 'Labs & projects', source: 'Sources', book: 'Books', part: 'Parts',
  };
  // Small inline SVGs, not Unicode glyphs: the mono font rendered those as
  // filled squares that looked like broken icons (review 1). Steps keep their
  // number as text instead.
  const ICONS = {
    book: '<rect x="3" y="2" width="10" height="12" rx="1"/><path d="M5.5 2v12"/>',
    part: '<path d="M3.5 2.5h6l3 3v8h-9z"/><path d="M9.5 2.5v3h3"/>',
    chapter: '<path d="M3.5 2.5h6l3 3v8h-9z"/><path d="M9.5 2.5v3h3"/>',
    section: '<path d="M3 4h10M3 8h10M3 12h7"/>',
    term: '<path d="M6 4.5C6 3.7 5.3 3 4.5 3S3 3.7 3 4.5c0 2 1 3 3 3M13 4.5C13 3.7 12.3 3 11.5 3S10 3.7 10 4.5c0 2 1 3 3 3"/><path d="M6 7.5H3v1.5c0 1.7 1 3 3 3M13 7.5h-3v1.5c0 1.7 1 3 3 3"/>',
    lab: '<path d="M6 2h4M7 2v4L4.5 11.5A1.5 1.5 0 0 0 5.8 14h4.4a1.5 1.5 0 0 0 1.3-2.5L9 6V2"/>',
    source: '<path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M12 9v4.5H2.5V4H7"/>',
    page: '<path d="M4 2.5h8v11H4zM6 5.5h4M6 8h4"/>',
  };
  const iconSvg = (kind) =>
    `<svg class="zis-kind" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[kind] || ICONS.page}</svg>`;
  const SHORT = {
    'ai-engineering': 'AI Engineering',
    'system-design': 'System Design',
    'sql-and-nosql': 'SQL and NoSQL',
    'authentication-and-security': 'Behind the Login',
    'url-to-pixels': 'URL to Pixels',
  };
  const KIND_TAG = {
    book: 'Book', part: 'Part', chapter: 'Chapter', step: 'Step', section: 'Section',
    term: 'Term', lab: 'Lab', source: 'Source', page: 'Page',
  };
  const GROUP_LIMIT = 8;
  const MORE_STEP = 12;
  const BEST_COUNT = 5;
  // Questions and comparisons: only content tokens are scored, and `vs`
  // means either side may match (A3·4 / improvement 9).
  const STOPWORDS = new Set([
    'a', 'an', 'the', 'how', 'do', 'does', 'i', 'is', 'are', 'what', 'when',
    'where', 'why', 'of', 'to', 'for', 'vs', 'versus', 'and', 'or', 'in', 'on',
    'with', 'that', 'this', 'it', 'its', 'my', 'me', 'you', 'your', 'we', 'our',
    'from', 'by', 'at', 'as', 'be', 'about',
    // Words that are also acronyms in a title (the passkey flag UP): "scale up" must still find scaling.
    'up', 'us',
  ]);
  const SEED_ACRONYMS = ['rag', 'jwt', 'sql', 'nosql', 'oidc', 'oauth', 'api', 'dns', 'tls', 'llm', 'http', 'tcp', 'udp', 'gpu', 'cpu', 'slo', 'sla'];

  // Destinations that used to live in the old bars/search UIs. They survive an
  // empty query. `books` limits a link to its book (home shows all of them).
  const QUICK_LINKS = [
    { title: 'Contents', crumb: 'System Design · index', url: 'system-design/index.html', tag: 'Contents', books: ['system-design'] },
    { title: 'Glossary', crumb: 'System Design · index', url: 'system-design/glossary.html', tag: 'Glossary', books: ['system-design'] },
    { title: 'Contents', crumb: 'SQL and NoSQL · index', url: 'sql-and-nosql/index.html', tag: 'Contents', books: ['sql-and-nosql'] },
    { title: 'Glossary', crumb: 'SQL and NoSQL · index', url: 'sql-and-nosql/glossary.html', tag: 'Glossary', books: ['sql-and-nosql'] },
    { title: 'Contents', crumb: 'Behind the Login · index', url: 'authentication-and-security/index.html', tag: 'Contents', books: ['authentication-and-security'] },
    { title: 'Glossary', crumb: 'Behind the Login · index', url: 'authentication-and-security/glossary.html', tag: 'Glossary', books: ['authentication-and-security'] },
    { title: 'Contents of AI Engineering', crumb: 'AI Engineering · index', url: 'ai-engineering/index.html', tag: 'Contents', books: ['ai-engineering'] },
    { title: 'Map', crumb: 'AI Engineering · prerequisite map', url: 'ai-engineering/map.html', tag: 'Map', books: ['ai-engineering'] },
    { title: 'The capstone: Lore', crumb: 'AI Engineering · capstone', url: 'ai-engineering/capstone.html', tag: 'Capstone', books: ['ai-engineering'] },
    { title: 'Open in Codespaces', crumb: 'AI Engineering · dev container', url: 'https://codespaces.new/kayumuzzaman/0i?devcontainer_path=.devcontainer/ai-engineering/devcontainer.json', tag: 'Codespaces', books: ['ai-engineering'] },
    { title: 'Stages', crumb: 'URL to Pixels · the six places', url: 'url-to-pixels/index.html', tag: 'Stages', books: ['url-to-pixels'] },
    { title: 'Where the facts come from', crumb: 'URL to Pixels · sources', url: 'url-to-pixels/index.html#sources', tag: 'Sources', books: ['url-to-pixels'] },
  ].map((l) => ({ ...l, kind: 'page', snippet: '' }));

  const html = document.documentElement;
  const rawRoot = html.getAttribute('data-zi-root');
  const ROOT = !rawRoot ? './' : (rawRoot.endsWith('/') ? rawRoot : rawRoot + '/');
  const BOOK_ID = html.getAttribute('data-zi-book') || '';
  // Inside a book the palette opens on that book; home searches all books.
  const DEFAULT_SCOPE = !BOOK_ID ? 'all' : 'book';

  const state = {
    catalog: null,
    indexPromise: null,
    bookRecords: [],
    byBook: {},
    bySteps: {},
    allPromise: null,
    allLoaded: false,
    stepsLoaded: false,
    scope: DEFAULT_SCOPE,
    query: '',
    lastQuery: null,
    correction: null,
    matchAny: false,
    expanded: Object.create(null),
    acronyms: new Set(SEED_ACRONYMS),
    vocab: null,
    records: [],
    options: [],
    activeIndex: 0,
    initialSelection: null,
    open: false,
    opening: false,
    loadingAll: false,
    trigger: null,
    lastMs: 0,
  };
  const els = {};
  let toastTimer = null;

  /* ------------------------------------------------------------- utilities */

  const abs = (rel) => (/^https?:\/\//i.test(rel) ? rel : new URL(ROOT + rel, location.href).href);

  // Nothing is loaded at page load. On first open we try fetch over http(s);
  // on file:// (or if fetch fails) we inject the deterministic .js twin that
  // the builder writes next to every JSON file. No errors are logged: a
  // missing index simply shows the quiet fallback line in the dialog.
  const indexData = Object.create(null);
  const indexPending = Object.create(null);
  function loadViaScript(rel) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = abs(rel.replace(/\.json$/, '.js'));
      script.onload = () => {
        const value = window.ZI_SEARCH && window.ZI_SEARCH[rel.split('/').pop()];
        script.remove();
        if (value) resolve(value);
        else reject(new Error('index copy missing'));
      };
      script.onerror = () => { script.remove(); reject(new Error('index copy unavailable')); };
      document.head.appendChild(script);
    });
  }
  function loadJson(rel) {
    if (indexData[rel]) return Promise.resolve(indexData[rel]);
    if (indexPending[rel]) return indexPending[rel];
    indexPending[rel] = (async () => {
      if (location.protocol !== 'file:') {
        try {
          const res = await fetch(abs(rel));
          if (res.ok) return await res.json();
        } catch (e) { /* fall through to the script copy, silently */ }
      }
      return loadViaScript(rel);
    })().then((value) => { indexData[rel] = value; return value; })
      .catch((err) => { delete indexPending[rel]; throw err; });
    return indexPending[rel];
  }
  // S4: the stylesheet is injected on first open, resolved from this very
  // script's src, so pages no longer need a render-blocking palette.css link.
  let stylesPromise = null;
  function ensureStyles() {
    if (stylesPromise) return stylesPromise;
    if (document.querySelector('link[data-zis-css], link[href*="search/palette.css"]')) {
      stylesPromise = Promise.resolve();
      return stylesPromise;
    }
    stylesPromise = new Promise((resolve) => {
      let href = abs('search/palette.css');
      const script = document.querySelector('script[src*="search/palette.js"]');
      if (script) {
        try { href = new URL('palette.css', new URL(script.src, location.href).href).href; } catch (e) { /* keep fallback */ }
      }
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.setAttribute('data-zis-css', '');
      link.onload = resolve;
      link.onerror = resolve;
      document.head.appendChild(link);
    });
    return stylesPromise;
  }

  const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function normalize(s) {
    return String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function tokensOf(q) {
    state.matchAny = /\b(?:vs|versus)\b/i.test(q);
    const out = [], common = [];
    for (const raw of normalize(q).split(' ').filter(Boolean)) {
      const word = raw.replace(/^\p{P}+|\p{P}+$/gu, '');
      if (!word) continue;
      if (STOPWORDS.has(word)) {
        if (state.acronyms.has(word)) common.push(word);
        continue;
      }
      // Short tokens are noise except known acronyms from the index.
      if (word.length < 3 && !state.acronyms.has(word)) continue;
      out.push(word);
    }
    // "UP" on its own is the passkey flag, not the word.
    return out.length ? out : common;
  }
  function highlight(raw, tokens) {
    const plain = String(raw ?? '');
    const usable = tokens.filter((t) => t.length >= 3 || state.acronyms.has(t));
    if (!usable.length) return escapeHtml(plain);
    // Mark whole words only: "rag" must not light up "storage" (A3·9).
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${usable.map(escapeRe).join('|')})(?=$|[^\\p{L}\\p{N}])`, 'giu');
    // Find the words in the plain text and escape each piece after that: in
    // escaped text "amp" would match inside "&amp;" and break the entity.
    let out = '', last = 0;
    for (const m of plain.matchAll(re)) {
      const from = m.index + m[1].length;
      out += `${escapeHtml(plain.slice(last, from))}<mark>${escapeHtml(m[2])}</mark>`;
      last = from + m[2].length;
    }
    return out + escapeHtml(plain.slice(last));
  }
  // Optimal-string-alignment Damerau–Levenshtein, cut off early at `max`.
  function damerau(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const d = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = 0; i <= a.length; i += 1) d[i][0] = i;
    for (let j = 0; j <= b.length; j += 1) d[0][j] = j;
    for (let i = 1; i <= a.length; i += 1) {
      let rowMin = max + 1;
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
        if (d[i][j] < rowMin) rowMin = d[i][j];
      }
      if (rowMin > max) return max + 1;
    }
    return d[a.length][b.length];
  }
  const typoLimit = (tok) => (tok.length >= 8 ? 2 : tok.length >= 4 ? 1 : -1);
  const isTyping = (el) => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);

  /* --------------------------------------------------------------- ranking */

  function scoreRecord(r, tokens, wordRes, any) {
    const t = r._t, c = r._c, s = r._s, a = r._a || '';
    let total = 0, hits = 0;
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i];
      let part = 0;
      // Two letters stand inside many words ("ai" in "chain"), so an acronym
      // must be a word of its own.
      if (tok.length < 3) {
        const word = wordRes[i];
        if (t === tok) part = 130;
        else if (word.test(t)) part = t.startsWith(tok) ? 100 : 70;
        else if (a && word.test(a)) part = 40;
        else if (word.test(c)) part = 16;
        else if (word.test(s)) part = 8;
        else if (any) continue;
        else return -1;
        hits += 1;
        total += part;
        continue;
      }
      if (t === tok) part = 130;
      else if (t.startsWith(tok)) part = 100;
      else if (wordRes[i].test(t)) part = 70;
      else if (a && wordRes[i].test(a)) part = 40 + Math.min(25, r._aw?.[tok] || 0);
      else if (t.includes(tok)) part = 45;
      else if (c.includes(tok)) part = 16;
      else if (s.includes(tok)) part = 8;
      else if (any) continue;         // "X vs Y": either side is enough
      else return -1;                 // every content token must match
      if (part) hits += 1;
      total += part;
    }
    if (!hits) return -1;
    total += (8 - (r._ko ?? 8)) / 10;
    total -= Math.min(t.length, 120) / 1000;
    return total;
  }

  function getVocab() {
    if (state.vocab) return state.vocab;
    const vocab = new Map();
    for (const r of state.records) {
      for (const word of String(r.title || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)) {
        vocab.set(word, (vocab.get(word) || 0) + 1);
      }
      for (const alias of r.aliases || []) {
        const key = normalize(alias);
        vocab.set(key, (vocab.get(key) || 0) + 1);
      }
    }
    state.vocab = vocab;
    return vocab;
  }

  function scorePool(pool, tokens) {
    const wordRes = tokens.map((tok) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(tok)}${tok.length < 3 ? '(?=$|[^\\p{L}\\p{N}])' : ''}`, 'u'));
    const t0 = performance.now();
    const scored = [];
    for (const r of pool) {
      const sc = scoreRecord(r, tokens, wordRes, state.matchAny);
      if (sc >= 0) scored.push({ r, sc });
    }
    scored.sort((a, b) => b.sc - a.sc || a.r.title.length - b.r.title.length);
    return { scored, ms: performance.now() - t0 };
  }

  function search(query, scope = state.scope) {
    state.correction = null;
    const tokens = tokensOf(query);
    const pool = scope === 'book' && BOOK_ID ? state.records.filter((r) => r.book === BOOK_ID) : state.records;
    if (!tokens.length) return { rows: [], all: [], ms: 0, correction: null };
    let { scored, ms } = scorePool(pool, tokens);
    // Typo recovery only when literal matching found few results (A3·2).
    if (scored.length < 5) {
      const vocab = getVocab();
      const fixes = tokens.map((tok) => {
        const limit = typoLimit(tok);
        if (limit < 0) return tok;
        let best = null;
        for (const word of vocab.keys()) {
          if (word === tok || Math.abs(word.length - tok.length) > limit) continue;
          const d = damerau(tok, word, limit);
          if (d <= limit && (!best || d < best.d || (d === best.d && vocab.get(word) > best.n))) {
            best = { word, d, n: vocab.get(word) };
          }
        }
        return best ? best.word : tok;
      });
      if (fixes.some((word, i) => word !== tokens[i])) {
        const retry = scorePool(pool, fixes);
        if (retry.scored.length > scored.length) {
          scored = retry.scored;
          ms += retry.ms;
          state.correction = { from: String(query).trim(), to: fixes.join(' ') };
        }
      }
    }
    return { rows: scored.map((x) => x.r), all: scored, ms, correction: state.correction };
  }

  function benchmark() {
    const queries = ['cache', 'token', 'embedding', 'cache stampede', 'dns', 'consistency', 'password', 'rag', 'render', 'a2a'];
    const times = [];
    for (const q of queries) times.push(search(q, 'all').ms);
    times.sort((a, b) => a - b);
    return {
      queries: queries.length,
      records: state.records.length,
      avg: +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(2),
      min: +times[0].toFixed(2),
      max: +times[times.length - 1].toFixed(2),
      perQuery: times.map((t) => +t.toFixed(2)),
    };
  }

  /* ------------------------------------------------------------ data load */

  function prepare(rows) {
    for (const r of rows) {
      // Learn the acronyms (AI, CI, IP) here, while the title still has its capitals.
      for (const word of String(r.title || '').split(/[^\p{L}\p{N}]+/u)) {
        if (/^[A-Z]{2,6}$/.test(word)) state.acronyms.add(word.toLowerCase());
      }
      r._t = normalize(r.title);
      r._c = normalize(r.crumb);
      r._s = normalize(r.snippet);
      r._a = (r.aliases || []).map(normalize).join(' ');
      r._aw = r.aliasWeight || {};
      r._ko = GROUP_ORDER.indexOf(r.kind);
    }
    return rows;
  }
  async function loadBook(id) {
    if (state.byBook[id]) return state.byBook[id];
    const rows = prepare(await loadJson(`search-index/${id}.json`));
    state.byBook[id] = rows;
    state.records.push(...rows);
    state.vocab = null;
    return rows;
  }
  async function loadSteps(id) {
    if (state.bySteps[id]) return state.bySteps[id];
    const rows = prepare(await loadJson(`search-index/${id}-steps.json`));
    state.bySteps[id] = rows;
    state.records.push(...rows);
    state.vocab = null;
    return rows;
  }
  // Called only from openPalette / an explicit user action — never at load.
  function ensureIndex() {
    if (state.indexPromise) return state.indexPromise;
    state.indexPromise = (async () => {
      const [catalog, books] = await Promise.all([
        loadJson('search-index/catalog.json'),
        loadJson('search-index/books.json'),
      ]);
      if (BOOK_ID) await loadBook(BOOK_ID);
      state.catalog = catalog;
      state.bookRecords = prepare(books);
      state.records.push(...state.bookRecords);
      state.vocab = null;
      updateCounts();
      render();
    })().catch((err) => {
      // Forget the failed try, so that the next key or the next opening tries again.
      state.indexPromise = null;
      state.lastError = String(err && err.message || err);
      showUnavailable();
      throw err;
    });
    return state.indexPromise;
  }
  // Main files first (current book is already loaded by ensureIndex); steps follow.
  function loadAll() {
    if (state.allLoaded) return Promise.resolve();
    if (!state.allPromise) {
      const order = BOOK_ID
        ? [BOOK_ID, ...BOOK_IDS.filter((id) => id !== BOOK_ID)]
        : ['sql-and-nosql', 'url-to-pixels', 'authentication-and-security', 'system-design', 'ai-engineering'];
      state.allPromise = (async () => {
        state.loadingAll = true;
        render();
        await ensureIndex();
        for (const id of order) {
          await loadBook(id);
          // Show matches as soon as the book that holds them arrives. Only
          // re-render while the list is still empty, so a reader who is
          // already moving through results keeps their place.
          if (state.open && state.query && !state.options.length) render();
        }
        for (const id of BOOK_IDS) await loadSteps(id);
        state.allLoaded = true;
        state.stepsLoaded = true;
        state.loadingAll = false;
        updateCounts();
        render();
      })().catch((err) => {
        state.allPromise = null;   // the next key or scope change tries again
        state.loadingAll = false;
        if (!state.catalog || !state.options.length) showUnavailable();
        else els.status.textContent = 'Some books did not load. Type again to retry.';
        throw err;
      });
    }
    return state.allPromise;
  }
  // A query in All books needs the other books, and a query typed after a
  // failed download needs the index itself.
  function loadForQuery() {
    ensureIndex()
      .then(() => { if (state.query && state.scope === 'all' && !state.allLoaded) return loadAll(); })
      .catch(() => {});
  }
  function showUnavailable() {
    // R3/D6: ⌘K is the only search. Never send a reader to a removed fallback
    // page when the index cannot load; the empty state carries no link.
    els.results.innerHTML = '<div class="zis-empty"><span>Search index not available here — try again in a moment.</span></div>';
    els.status.textContent = '';
    els.count.textContent = '';
    els.q.removeAttribute('aria-activedescendant');
  }

  function updateCounts() {
    const cat = state.catalog;
    if (!cat) return;
    const meta = cat.books.find((b) => b.id === BOOK_ID);
    const bookCount = meta ? meta.count + (state.stepsLoaded ? (meta.stepCount || 0) : 0) : 0;
    els.scopeBookCount.textContent = meta ? bookCount.toLocaleString() : '—';
    els.scopeAllCount.textContent = cat.totals.records.toLocaleString();
    els.scopeBook.hidden = !BOOK_ID;
  }

  /* -------------------------------------------------------------- rendering */

  function here(r) {
    const target = new URL(abs(r.url), location.href);
    return target.pathname === location.pathname;
  }
  function crumbFor(r) {
    const short = SHORT[r.book] || '';
    let c = String(r.crumb || '');
    if (!short || c === short || c.startsWith(`${short} · `)) c = short ? c : `${short} · ${c}`.trim();
    if (window.matchMedia && window.matchMedia('(max-width: 519px)').matches) {
      // On the phone sheet, lead with book · chapter so the identifying part
      // is never truncated away (A3·11 / improvement 14).
      const parts = c.split('·').map((x) => x.trim()).filter(Boolean);
      const chapter = r.kind === 'chapter' ? r.title : (parts[1] || r.title);
      return chapter ? `${short || parts[0] || ''} · ${chapter}`.replace(/^\s*·\s*/, '') : c;
    }
    return c;
  }
  function rowHtml(r, i, tokens, opts = {}) {
    const selected = i === state.activeIndex;
    // Every row in a book scope belongs to one book, so a second colour dot
    // would read as a stray icon; drop it there (review 1).
    const solo = state.scope === 'book' && BOOK_ID;
    const icon = opts.step
      ? `<span class="zis-stepno">${escapeHtml(String(r.step ?? i + 1))}</span>`
      : iconSvg(r.kind);
    const tag = highlight(r.tag === 'Project' ? 'Project' : KIND_TAG[r.kind] || 'Result', tokens);
    return `<div class="zis-row${solo ? ' is-solo' : ''}${selected ? ' is-selected' : ''}${opts.current ? ' is-current' : ''}" id="zis-opt-${i}" role="option" aria-selected="${selected}" data-i="${i}" data-kind="${r.kind}" data-book="${r.book || ''}">
      <span class="zis-icon" aria-hidden="true">${icon}</span>
      ${solo ? '' : '<span class="zis-accent" aria-hidden="true"></span>'}
      <span class="zis-main">
        <span class="zis-title">${highlight(r.title, tokens)}${opts.current ? ' <span class="zis-chip">You are here</span>' : ''}</span>
        <span class="zis-crumb">${highlight(crumbFor(r), tokens)}</span>
        ${r.snippet ? `<span class="zis-snippet">${highlight(r.snippet, tokens)}</span>` : ''}
      </span>
      <span class="zis-right"><span class="zis-tag">${tag}</span>${opts.count ? `<span class="zis-count-row">${escapeHtml(opts.count)}</span>` : ''}</span>
    </div>`;
  }
  function groupHtml(label, rows, tokens, opts = {}) {
    if (!rows.length) return '';
    const key = opts.groupKey || label;
    const limit = (opts.limit || GROUP_LIMIT) + MORE_STEP * (state.expanded[key] || 0);
    const shown = Math.min(rows.length, limit);
    const right = opts.headRight || `top ${shown} of ${rows.length}`;
    let html = `<div class="zis-group" role="group" aria-label="${escapeHtml(label)}"><div class="zis-group-head" aria-hidden="true"><span>${escapeHtml(label)}</span><span>${escapeHtml(right)}</span></div>`;
    for (let k = 0; k < shown; k += 1) {
      html += rowHtml(rows[k], state.options.length, tokens, opts.forRow ? opts.forRow(rows[k], k) : {});
      state.options.push(rows[k]);
    }
    // A keyboard-reachable option: Enter on it expands this group by 12.
    if (shown < rows.length) {
      const i = state.options.length;
      html += `<div class="zis-row zis-more" id="zis-opt-${i}" role="option" aria-selected="false" data-i="${i}" data-more="${escapeHtml(key)}">
        <span class="zis-icon" aria-hidden="true"><svg class="zis-kind" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg></span>
        ${state.scope === 'book' && BOOK_ID ? '' : '<span class="zis-accent" aria-hidden="true"></span>'}
        <span class="zis-main"><span class="zis-title">Show more</span><span class="zis-crumb">${rows.length - shown} more in ${escapeHtml(label)}</span></span>
        <span class="zis-right"><span class="zis-tag">More</span></span>
      </div>`;
      state.options.push({ _more: key, kind: 'more', title: 'Show more', crumb: '', snippet: '' });
    }
    return html + '</div>';
  }
  const partHeading = (label) => String(label || '').replace(/^Part\s+/i, '').toUpperCase();
  function chapterMeta(r) {
    const st = state.catalog?.chapterStats?.[r.url];
    if (!st) return '';
    return `${st.figures} figure${st.figures === 1 ? '' : 's'} · ${st.steps} step${st.steps === 1 ? '' : 's'}`;
  }
  function quickLinks() {
    return QUICK_LINKS.filter((l) => !l.books || !BOOK_ID || l.books.includes(BOOK_ID));
  }

  // Empty query: parts are headings, chapters are rows (N-SEARCH S2), with the
  // current page pre-selected. With All books selected, show the shelf.
  function renderBrowse(tokens) {
    const out = [];
    state.initialSelection = null;
    if (state.scope === 'book' && BOOK_ID) {
      const meta = state.catalog.books.find((b) => b.id === BOOK_ID);
      const chapters = state.records.filter((r) => r.book === BOOK_ID && r.kind === 'chapter');
      const byPart = new Map();
      for (const c of chapters) {
        const key = c.part || 'Chapters';
        if (!byPart.has(key)) byPart.set(key, []);
        byPart.get(key).push(c);
      }
      const order = meta?.parts || [];
      const keys = [...byPart.keys()].sort((a, b) => {
        const ia = order.indexOf(a), ib = order.indexOf(b);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      });
      let currentFound = false;
      for (const key of keys) {
        const rows = byPart.get(key);
        out.push(groupHtml(partHeading(key), rows, tokens, {
          limit: rows.length,
          headRight: `${rows.length} chapter${rows.length === 1 ? '' : 's'}`,
          forRow: (r) => {
            const current = !currentFound && here(r);
            if (current) currentFound = true;
            return { current, count: chapterMeta(r) };
          },
        }));
      }
      if (!currentFound) {
        const idx = state.options.findIndex((r) => here(r));
        if (idx >= 0) {
          state.options[idx]._current = true;
          state.initialSelection = idx;
        }
      }
      out.push(groupHtml('Quick links', quickLinks(), tokens, { limit: 16 }));
      els.count.textContent = meta
        ? `${meta.kinds.chapter || 0} chapters · ${meta.kinds.section || 0} sections · ${meta.kinds.term || 0} terms · ${meta.stepCount || 0} steps`
        : '';
    } else {
      const t = state.catalog.totals;
      out.push(groupHtml('The shelf', state.bookRecords, tokens, { limit: 6 }));
      out.push(groupHtml('Quick links · Map, Capstone, Codespaces, Sources', quickLinks(), tokens, { limit: 16 }));
      els.count.textContent = `${t.books} books · ${t.chapters} chapters · ${t.steps} steps · ${t.labs} labs · ${t.projects} projects`;
    }
    els.status.textContent = state.stepsLoaded
      ? (state.scope === 'book' ? 'Browse · all steps loaded' : 'Browse · all books loaded')
      : (BOOK_ID ? 'Browse · current book loaded' : 'Browse · the shelf');
    return out.join('');
  }

  function renderResults(tokens) {
    const result = search(state.query);
    state.lastMs = result.ms;
    const best = result.rows.slice(0, BEST_COUNT);
    const bestSet = new Set(best);
    const grouped = new Map();
    for (const r of result.rows) {
      if (bestSet.has(r)) continue;   // never duplicate the best-match rows
      if (!grouped.has(r.kind)) grouped.set(r.kind, []);
      grouped.get(r.kind).push(r);
    }
    const out = [];
    if (result.correction) {
      out.push(`<div class="zis-correction">Showing results for <b>${escapeHtml(result.correction.to)}</b></div>`);
    }
    if (best.length) {
      out.push(groupHtml('Best matches', best, tokens, {
        groupKey: 'best', limit: BEST_COUNT,
        headRight: `top ${best.length} of ${result.rows.length}`,
        forRow: (r) => ({ step: r.kind === 'step' }),
      }));
    }
    for (const kind of GROUP_ORDER) {
      const rows = grouped.get(kind);
      if (!rows) continue;
      out.push(groupHtml(GROUP_LABEL[kind], rows, tokens, {
        groupKey: kind,
        forRow: (r) => ({ step: kind === 'step', current: !!r._current && here(r) }),
      }));
    }
    if (!result.rows.length && state.loadingAll) {
      // The other books are still arriving, so "No results" would be untrue:
      // a query typed right after opening found nothing only because the
      // matching book had not loaded yet. loadAll() re-renders as books land.
      out.push(`<div class="zis-empty" role="status"><b>Searching for “${escapeHtml(state.query)}”…</b><span>Loading the other books. Results appear as each one arrives.</span></div>`);
    } else if (!result.rows.length) {
      const advice = state.scope === 'all'
        ? 'Try one shorter word or check the spelling.'
        : 'Try a shorter word, or switch scope to <b>All books</b>.';
      out.push(`<div class="zis-empty"><b>No results for “${escapeHtml(state.query)}”.</b><span>${advice}</span></div>`);
    }
    els.count.textContent = `${result.rows.length} result${result.rows.length === 1 ? '' : 's'}`;
    // Reader-facing counts only; the timing stays in __zisearch.benchmark().
    const byKind = {};
    for (const r of result.rows) byKind[r.kind] = (byKind[r.kind] || 0) + 1;
    const parts = [`${result.rows.length} result${result.rows.length === 1 ? '' : 's'}`];
    for (const [kind, label] of [['chapter', 'chapters'], ['step', 'steps'], ['section', 'sections'], ['term', 'terms']]) {
      if (byKind[kind]) parts.push(`${byKind[kind]} ${label}`);
    }
    els.status.textContent = state.loadingAll ? 'Loading other books…' : parts.join(' · ');
    return out.join('');
  }

  function render() {
    if (!state.catalog || !els.results) return;
    if (state.lastQuery !== state.query) {
      state.expanded = Object.create(null);
      state.lastQuery = state.query;
    }
    state.options = [];
    state.activeIndex = 0;
    const tokens = tokensOf(state.query);
    els.results.innerHTML = state.query ? renderResults(tokens) : renderBrowse(tokens);
    els.scopeBook.setAttribute('aria-pressed', String(state.scope === 'book'));
    els.scopeAll.setAttribute('aria-pressed', String(state.scope === 'all'));
    els.q.value = state.query;
    els.clear.hidden = !state.query;
    if (state.options.length) {
      const start = state.query ? 0 : (state.initialSelection ?? 0);
      setActive(start, !state.query);
    } else {
      els.results.scrollTop = 0;
      els.q.removeAttribute('aria-activedescendant');
    }
  }

  function setActive(i, scroll = true) {
    if (!state.options.length) return;
    state.activeIndex = Math.max(0, Math.min(i, state.options.length - 1));
    const rows = $$('.zis-row', els.results);
    rows.forEach((el, k) => {
      const on = k === state.activeIndex;
      el.classList.toggle('is-selected', on);
      el.setAttribute('aria-selected', String(on));
    });
    const active = rows[state.activeIndex];
    if (active) els.q.setAttribute('aria-activedescendant', active.id);
    else els.q.removeAttribute('aria-activedescendant');
    if (active && scroll) {
      // Scroll only the results pane, never the page behind the dialog.
      els.results.scrollTop = Math.max(0, active.offsetTop - els.results.offsetTop - 8);
    }
  }

  /* ---------------------------------------------------------------- palette */

  function openPalette(trigger) {
    if (state.open || state.opening) return;
    // The menu keeps focus inside itself and closes on Escape, and so does this
    // dialog. Close the menu first, so that only one of them is open.
    const menu = window.ZI && window.ZI.drawer;
    if (menu && !menu.element.hidden) {
      menu.close();
      if (trigger && menu.element.contains(trigger)) trigger = null;
    }
    state.trigger = trigger || document.activeElement;
    state.opening = true;
    syncTriggerLabels();
    // First open: inject CSS, then load only catalog + books + current book.
    // Other books wait for "All books" or a query in all scope (A4·1).
    ensureStyles().then(() => {
      state.opening = false;
      state.open = true;
      els.overlay.hidden = false;
      els.q.value = state.query;
      els.q.setAttribute('aria-expanded', 'true');
      els.q.focus();
      return ensureIndex();
    }).then(() => {
      updateCounts();
      // The box keeps the last query, so its books may still be missing here.
      if (state.query) loadForQuery();
      render();
    }).catch(() => {});
  }
  function closePalette() {
    if (!state.open) return;
    state.open = false;
    els.overlay.hidden = true;
    els.q.setAttribute('aria-expanded', 'false');
    els.q.removeAttribute('aria-activedescendant');
    if (state.trigger && document.contains(state.trigger)) state.trigger.focus();
  }
  function togglePalette(trigger) {
    if (state.open) closePalette(); else openPalette(trigger);
  }
  function toast(message) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, 3200);
  }
  function activate(i) {
    const r = state.options[i];
    if (!r) return;
    if (r._more) {
      state.expanded[r._more] = (state.expanded[r._more] || 0) + 1;
      render();
      return;
    }
    const dest = abs(r.url);
    closePalette();
    window.location.assign(dest);
  }
  function trapFocus(e) {
    const focusables = $$('button:not([disabled]), input:not([disabled]), a[href]', els.dialog)
      .filter((el) => !el.hidden && el.offsetParent !== null && el.getAttribute('tabindex') !== '-1');
    if (!focusables.length) return;
    const first = focusables[0], last = focusables[focusables.length - 1];
    const hereIndex = focusables.indexOf(document.activeElement);
    if (e.shiftKey && hereIndex <= 0) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (hereIndex === focusables.length - 1 || hereIndex === -1)) { e.preventDefault(); first.focus(); }
  }

  /* --------------------------------------------------------------- markup */

  function inject() {
    const overlay = document.createElement('div');
    overlay.className = 'zis-overlay';
    overlay.id = 'zis-overlay';
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="zis-dialog" id="zis-dialog" role="dialog" aria-modal="true" aria-labelledby="zis-title">
        <h2 class="zis-sr" id="zis-title">Search all five books</h2>
        <div class="zis-head">
          <div class="zis-inputpill">
            <svg class="zis-search-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>
            <input id="zis-q" class="zis-q" type="text" role="combobox" aria-label="Search books"
              aria-expanded="false" aria-autocomplete="list" aria-controls="zis-results"
              autocomplete="off" spellcheck="false" placeholder="Search…">
            <button class="zis-clear" id="zis-clear" type="button" aria-label="Clear search" hidden></button>
          </div>
          <button class="zis-close" id="zis-close" type="button" aria-label="Close search"><span class="zis-esc" aria-hidden="true"></span><span class="zis-cancel" aria-hidden="true"></span></button>
        </div>
        <div class="zis-scopes" role="group" aria-label="Search scope">
          <button class="zis-scope" id="zis-scope-book" type="button" aria-pressed="false">This book <b id="zis-scope-book-count">—</b></button>
          <button class="zis-scope" id="zis-scope-all" type="button" aria-pressed="true">All books <b id="zis-scope-all-count">—</b></button>
          <span class="zis-status" id="zis-status" role="status" aria-live="polite"></span>
        </div>
        <div class="zis-results" id="zis-results" role="listbox" aria-label="Search results"></div>
        <div class="zis-foot">
          <span class="zis-keys"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>↵</kbd> open <kbd>esc</kbd> close</span>
          <span class="zis-count" id="zis-count"></span>
        </div>
      </div>
      <div class="zis-toast" id="zis-toast" role="status" hidden></div>`;
    document.body.appendChild(overlay);
    els.overlay = overlay;
    els.dialog = $('#zis-dialog', overlay);
    els.q = $('#zis-q', overlay);
    els.results = $('#zis-results', overlay);
    els.clear = $('#zis-clear', overlay);
    els.scopeBook = $('#zis-scope-book', overlay);
    els.scopeAll = $('#zis-scope-all', overlay);
    els.scopeBookCount = $('#zis-scope-book-count', overlay);
    els.scopeAllCount = $('#zis-scope-all-count', overlay);
    els.status = $('#zis-status', overlay);
    els.count = $('#zis-count', overlay);
    els.toast = $('#zis-toast', overlay);
    // Header is only the rounded input pill (icon + input + small clear ×)
    // and one close control: an esc chip on desktop, Cancel on phones.
    // The footer keys are arrows, not modifiers.
  }

  /* ------------------------------------------------------------------ setup */

  // S5: palette.js is the only owner of the trigger's accessible name and of
  // the platform shortcut label (was duplicated in zi.js / AI book.js).
  function syncTriggerLabels() {
    const mac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
    $$('[data-zi-search]').forEach((button) => {
      const kbd = $('[data-zi-kbd]', button);
      if (kbd && mac && kbd.textContent.trim() === 'Ctrl K') kbd.textContent = '⌘K';
      const text = $('.zi-bar-search-text', button);
      const labelText = text ? text.textContent.trim() : String(button.textContent || '').trim();
      const key = kbd ? kbd.textContent.trim() : '';
      button.setAttribute('aria-label', key && labelText ? `${labelText} ${key}` : (labelText || 'Search'));
    });
  }

  function bind() {
    els.q.addEventListener('input', () => {
      state.query = els.q.value;
      if (state.query) loadForQuery();
      render();
    });
    els.q.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(state.activeIndex + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(state.activeIndex - 1); }
      else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
      else if (e.key === 'End') { e.preventDefault(); setActive(state.options.length - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); activate(state.activeIndex); }
      else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
      else if (e.key === 'Tab') { trapFocus(e); }
    });
    els.results.addEventListener('click', (e) => {
      const row = e.target.closest('.zis-row');
      if (!row) return;
      const i = Number(row.dataset.i);
      setActive(i, false);
      activate(i);
    });
    els.results.addEventListener('mousemove', (e) => {
      const row = e.target.closest('.zis-row');
      if (row) setActive(Number(row.dataset.i), false);
    });
    $('#zis-close', els.overlay).addEventListener('click', closePalette);
    els.clear.addEventListener('click', () => { state.query = ''; render(); els.q.focus(); });
    els.scopeBook.addEventListener('click', () => { state.scope = 'book'; render(); els.q.focus(); });
    els.scopeAll.addEventListener('click', () => {
      state.scope = 'all';
      render();
      loadAll().then(() => { updateCounts(); render(); }).catch(() => {});
      els.q.focus();
    });
    // Show more is an option row; Enter expands it (see activate).
    els.overlay.addEventListener('mousedown', (e) => { if (e.target === els.overlay) closePalette(); });

    document.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && k === 'k') {
        e.preventDefault();
        togglePalette($('[data-zi-search]:not([hidden])'));
        return;
      }
      if (e.key === '/' && !state.open && !isTyping(e.target)) {
        e.preventDefault();
        openPalette($('[data-zi-search]:not([hidden])'));
      }
      if (state.open && e.key === 'Escape') { e.preventDefault(); closePalette(); }
      if (state.open && e.key === 'Tab' && !els.dialog.contains(document.activeElement)) trapFocus(e);
    }, true);

    $$('[data-zi-search]').forEach((button) => button.addEventListener('click', () => togglePalette(button)));
  }

  function start() {
    inject();
    bind();
    syncTriggerLabels();
    // The static placeholder needs no index; the index itself is loaded on
    // first open only (review 3: page load must stay silent).
    els.q.placeholder = BOOK_ID
      ? `Search ${SHORT[BOOK_ID] || 'this book'}…`
      : 'Search all five books…';
    // Inspection hooks used by scripts/search-check.mjs. Read-only state plus
    // the same search function the palette uses; no site data is duplicated.
    window.__zisearch = {
      state,
      search,
      benchmark,
      open: () => openPalette(null),
      close: closePalette,
      setActive,
      setScope: (s) => { state.scope = s === 'book' ? 'book' : 'all'; render(); },
      setQuery: (q) => { state.query = String(q || ''); render(); },
      loadAll,
      get ready() { return loadAll(); },
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
