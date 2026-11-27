/* Runnable SQL. Every <div class="code sqlrun"> already shows the result the book got when it ran
   the query at build time. This script adds Run and Edit: the query then runs in a real PostgreSQL
   compiled to WebAssembly (assets/vendor/pglite), inside this page, on the Jhuri sample data.
   Nothing is sent anywhere. With scripts off, or in a browser that cannot run it, the page still
   shows the book's own results.

   Keeping results honest: blocks on a page run in order on one database, and some of them change
   data. Before an unedited block runs, the data is brought to the state the book had at that point
   (earlier changing blocks are replayed; if the reader's own changes are in the way, the data is
   reset first and the note under the result says so). An edited query runs on the data as it is. */
(function () {
  'use strict';
  var doc = document;
  var all = Array.prototype.slice.call(doc.querySelectorAll('.code.sqlrun'));
  if (!all.length) return;
  var here = doc.currentScript && doc.currentScript.src ? doc.currentScript.src.replace(/[^/]*$/, '') : 'assets/';
  var can = typeof WebAssembly === 'object' && typeof DecompressionStream === 'function' && /^https?:$/.test(location.protocol);
  var WRITES = /\b(insert|update|delete|merge|create|alter|drop|truncate|begin|commit|rollback|set|setval|nextval|grant|revoke|analyze|vacuum|refresh|copy|call|lock|savepoint|release|prepare|execute|reindex|cluster|comment)\b/i;
  var NUMERIC = { 20: 1, 21: 1, 23: 1, 26: 1, 700: 1, 701: 1, 1700: 1 };
  var MAX_ROWS = 100;

  function make(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function plural(n, word) { return n.toLocaleString('en-US') + ' ' + word + (n === 1 ? '' : 's'); }
  function noComments(sql) { return sql.replace(/--[^\n]*/g, ''); }

  // ------------------------------------------------------------ the engine
  var partsPromise = null;
  function part(name) {
    return fetch(here + 'vendor/pglite/' + name).then(function (r) {
      if (!r.ok) throw new Error('could not load ' + name + ' (' + r.status + ')');
      return r.arrayBuffer();
    }).then(function (buf) {
      var b = new Uint8Array(buf, 0, 2);
      if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;            // the server already unpacked it
      return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    });
  }
  function text(path) {
    return fetch(here + path).then(function (r) { if (!r.ok) throw new Error('could not load ' + path); return r.text(); });
  }
  function parts() {
    if (!partsPromise) {
      partsPromise = Promise.all([import(here + 'vendor/pglite/index.js'), part('pglite.wasm.gz'), part('initdb.wasm.gz'), part('pglite.data.gz')]).then(function (p) {
        return Promise.all([WebAssembly.compile(p[1]), WebAssembly.compile(p[2])]).then(function (m) {
          return { PGlite: p[0].PGlite, wasm: m[0], initdb: m[1], data: p[3] };
        });
      });
      partsPromise.catch(function () { partsPromise = null; });
    }
    return partsPromise;
  }
  var seeds = {};
  function seed(name) { return seeds[name] || (seeds[name] = text('data/' + name + '.sql')); }

  // One database per data-run name on this page. log: which changing blocks have run since the data was
  // seeded (their index in the group), or 'x' for a change the reader wrote.
  var engines = {};
  function engine(db) { return engines[db] || (engines[db] = { db: db, pg: null, raw: null, log: [], queue: Promise.resolve() }); }
  function open(en) {
    return parts().then(function (p) {
      return Promise.all([seed('shop'), en.db === 'big' ? seed('big') : '']).then(function (sql) {
        return p.PGlite.create({ pgliteWasmModule: p.wasm, initdbWasmModule: p.initdb, fsBundle: new Blob([p.data]) }).then(function (pg) {
          return pg.exec(sql[0]).then(function () { return sql[1] ? pg.exec(sql[1]) : null; }).then(function () {
            return pg.query('SELECT oid FROM pg_type');
          }).then(function (types) {
            var raw = {};
            types.rows.forEach(function (r) { raw[r.oid] = function (x) { return x; }; });   // values as PostgreSQL prints them
            en.pg = pg; en.raw = raw; en.log = [];
          });
        });
      });
    });
  }
  function reseed(en) {
    var old = en.pg;
    en.pg = null;
    return (old ? old.close().catch(function () {}) : Promise.resolve()).then(function () { return open(en); });
  }
  function exec(en, sql) {
    var t0 = performance.now();
    return en.pg.exec(sql, { rowMode: 'array', parsers: en.raw }).then(function (list) {
      var ms = performance.now() - t0;
      var last = null;
      for (var i = list.length - 1; i >= 0; i -= 1) if (list[i].fields && list[i].fields.length) { last = list[i]; break; }
      if (!last) {
        var tail = list[list.length - 1];
        var stmts = noComments(sql).split(';').map(function (s) { return s.trim(); }).filter(Boolean);
        var n = tail ? tail.affectedRows : null;
        var dml = /^(insert|update|delete|merge)/i.test(stmts[stmts.length - 1] || '');
        return { kind: 'ok', note: dml && typeof n === 'number' ? 'OK, ' + plural(n, 'row') + ' affected' : 'OK', ms: ms };
      }
      return {
        kind: 'rows', ms: ms,
        columns: last.fields.map(function (f) { return f.name; }),
        align: last.fields.map(function (f) { return NUMERIC[f.dataTypeID] ? 'r' : ''; }),
        rows: last.rows.map(function (row) {
          return row.map(function (v, i) { return v === null ? null : last.fields[i].dataTypeID === 16 ? (v === 't' || v === true ? 'true' : 'false') : String(v); });
        })
      };
    }, function (err) {
      var msg = 'ERROR: ' + err.message + (err.detail ? '\nDETAIL: ' + err.detail : '') + (err.hint ? '\nHINT: ' + err.hint : '');
      return en.pg.exec('ROLLBACK').catch(function () {}).then(function () { return { kind: 'error', message: msg, ms: performance.now() - t0 }; });
    });
  }

  // ------------------------------------------------------------ results
  function render(res, max, yours) {
    var box = make('div', 'qr' + (yours ? ' is-yours' : ''));
    var head = make('div', 'qr-head');
    var took = yours && res.ms != null ? ' · ' + (res.ms < 10 ? res.ms.toFixed(1) : Math.round(res.ms)) + ' ms' : '';
    var label = yours ? 'Your run' : 'Result';
    var count = make('span', 'qr-count');
    box.appendChild(head);
    if (res.kind === 'error') {
      box.className += ' qr-err';
      head.appendChild(make('span', 'qr-label', label)); count.textContent = 'Error'; head.appendChild(count);
      box.appendChild(make('pre', 'qr-msg', res.message));
      return box;
    }
    if (res.kind === 'ok') {
      box.className += ' qr-ok';
      head.appendChild(make('span', 'qr-label', label)); count.textContent = res.note + took; head.appendChild(count);
      return box;
    }
    if (res.columns.length === 1 && res.columns[0] === 'QUERY PLAN') {
      box.className += ' qr-plan';
      head.appendChild(make('span', 'qr-label', yours ? 'Your query plan' : 'Query plan'));
      count.textContent = plural(res.rows.length, 'line') + took; head.appendChild(count);
      box.appendChild(make('pre', 'qr-msg', res.rows.map(function (r) { return r[0]; }).join('\n')));
      return box;
    }
    var shown = res.rows.slice(0, max);
    head.appendChild(make('span', 'qr-label', label));
    count.textContent = (res.rows.length > shown.length ? plural(res.rows.length, 'row') + ', first ' + shown.length + ' shown' : plural(res.rows.length, 'row')) + took;
    head.appendChild(count);
    var scroll = make('div', 'qr-scroll');
    var table = make('table', 'qr-table');
    var thead = make('thead'); var tr = make('tr');
    res.columns.forEach(function (c, i) { var th = make('th', res.align[i] ? 'num' : '', c); tr.appendChild(th); });
    var fill = make('th', 'qr-fill'); fill.setAttribute('aria-hidden', 'true'); tr.appendChild(fill);
    thead.appendChild(tr); table.appendChild(thead);
    var tbody = make('tbody');
    shown.forEach(function (row) {
      var r = make('tr');
      row.forEach(function (v, i) { r.appendChild(v === null ? make('td', 'null', 'NULL') : make('td', res.align[i] ? 'num' : '', v)); });
      r.appendChild(make('td', 'qr-fill'));
      tbody.appendChild(r);
    });
    table.appendChild(tbody); scroll.appendChild(table); box.appendChild(scroll);
    return box;
  }

  // ------------------------------------------------------------ the boxes
  var groups = {};
  var boxes = all.map(function (el) {
    var db = el.getAttribute('data-run') || 'shop';
    var g = groups[db] || (groups[db] = []);
    var b = {
      el: el, db: db, index: g.length, group: g,
      src: el.querySelector('pre code').textContent,
      reset: el.hasAttribute('data-reset'), writes: el.hasAttribute('data-writes'),
      max: Number(el.getAttribute('data-max')) || 12,
      book: el.querySelector('.qr'), area: null, bar: null, note: null
    };
    g.push(b);
    return b;
  });

  // The changing blocks that must have run, in order, before block b shows what the book shows.
  function before(b) {
    var start = 0, j, list = [];
    for (j = b.index; j >= 0; j -= 1) if (b.group[j].reset) { start = j; break; }
    for (j = start; j < b.index; j += 1) if (b.group[j].writes) list.push(j);
    return list;
  }
  function isPrefix(a, of) { if (a.length > of.length) return false; for (var i = 0; i < a.length; i += 1) if (a[i] !== of[i]) return false; return true; }

  function setNote(b, html, warn) {
    if (!b.bar) {
      b.bar = make('div', 'run-bar');
      b.note = make('span', 'run-note');
      b.note.setAttribute('aria-live', 'polite');
      b.bar.appendChild(b.note);
      var again = make('button', '', 'Reset data'); again.type = 'button';
      again.title = 'Put the sample data back as it was';
      again.addEventListener('click', function () {
        var en = engine(b.db);
        setNote(b, 'Resetting the sample data…');
        en.queue = en.queue.then(function () { return reseed(en); }).then(function () { setNote(b, 'The sample data is back to its starting state.'); }, function (e) { fail(b, e); });
      });
      b.bar.appendChild(again);
      b.el.appendChild(b.bar);
    }
    b.note.className = 'run-note' + (warn ? ' warn' : '');
    b.note.innerHTML = html;
  }
  function fail(b, err) {
    b.runBtn.disabled = false;
    setNote(b, 'PostgreSQL could not start in this page (' + String(err && err.message || err).replace(/[<>&]/g, '') + '). The result above is the book’s own run.', true);
  }
  function show(b, res, yours) {
    var box = render(res, yours ? Math.max(b.max, MAX_ROWS) : b.max, yours);
    var old = b.el.querySelector('.qr');
    if (old) old.replaceWith(box); else b.el.insertBefore(box, b.bar);
  }

  function run(b) {
    if (!can) {
      setNote(b, location.protocol === 'file:'
        ? 'Running a query needs the book opened from a web address (http or https), not from a file. The result above is the book’s own run.'
        : 'This browser cannot run PostgreSQL in the page. The result above is the book’s own run.', true);
      return;
    }
    var edited = b.el.classList.contains('is-editing') && b.input.value.trim() !== b.src.trim();
    var sql = b.el.classList.contains('is-editing') ? b.input.value : b.src;
    if (!sql.trim()) return;
    var en = engine(b.db);
    b.runBtn.disabled = true;
    var wasReset = false;
    if (!en.pg) setNote(b, 'Loading PostgreSQL into this page: about 5 MB, the first time only…');
    en.queue = en.queue.then(function () {
      return en.pg ? null : open(en);
    }).then(function () {
      var need = before(b);
      var fresh = en.log.length === 0;
      if (edited && !fresh) return null;                          // the reader's own experiment: leave the data alone
      if (!edited && b.reset && !fresh) { wasReset = true; return reseed(en); }
      if (!isPrefix(en.log, need)) { wasReset = !edited; return reseed(en).then(function () { return replay(en, b, need, 0); }); }
      return replay(en, b, need, en.log.length);
    }).then(function () {
      return exec(en, sql);
    }).then(function (res) {
      if (edited ? WRITES.test(noComments(sql)) : b.writes) en.log.push(edited ? 'x' : b.index);
      show(b, res, true);
      b.runBtn.disabled = false;
      setNote(b, (wasReset ? '<b>The sample data was reset</b> so this shows what the book shows. ' : '') +
        (edited ? 'Your edited query ran on the data as it is now.' : 'Ran in your browser on PostgreSQL 18. Nothing leaves this page.') +
        (res.kind === 'rows' && res.rows.length > MAX_ROWS ? ' Only the first ' + MAX_ROWS + ' rows are shown.' : ''));
    }, function (err) { fail(b, err); });
  }
  function replay(en, b, need, from) {
    var p = Promise.resolve();
    need.slice(from).forEach(function (j) {
      p = p.then(function () { return exec(en, b.group[j].src); }).then(function () { en.log.push(j); });
    });
    return p;
  }

  boxes.forEach(function (b) {
    var head = b.el.querySelector('.code-head');
    var copy = head.querySelector('.copy-btn');
    b.runBtn = make('button', 'run-btn'); b.runBtn.type = 'button';
    b.runBtn.innerHTML = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1l7 4-7 4z" fill="currentColor"/></svg><span>Run</span>';
    b.runBtn.title = 'Run this query in your browser (Ctrl or Cmd + Enter while editing)';
    b.editBtn = make('button', 'edit-btn', 'Edit'); b.editBtn.type = 'button';
    b.editBtn.setAttribute('aria-pressed', 'false');
    head.insertBefore(b.editBtn, copy);
    head.insertBefore(b.runBtn, b.editBtn);
    b.runBtn.addEventListener('click', function () { run(b); });
    b.editBtn.addEventListener('click', function () {
      var on = !b.el.classList.contains('is-editing');
      if (on && !b.input) {
        b.input = make('textarea');
        b.input.value = b.src;
        b.input.spellcheck = false;
        b.input.setAttribute('autocapitalize', 'off'); b.input.setAttribute('autocomplete', 'off'); b.input.setAttribute('autocorrect', 'off');
        b.input.setAttribute('aria-label', 'SQL query, editable');
        b.input.rows = Math.min(24, b.src.split('\n').length + 1);
        b.input.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(b); } });
        b.el.insertBefore(b.input, b.el.querySelector('pre'));
      }
      if (!on) {                                                   // back to the book's query and the book's result
        b.input.value = b.src;
        var cur = b.el.querySelector('.qr');
        if (cur && b.book) cur.replaceWith(b.book); else if (cur && !b.book) cur.remove();
        if (b.note) setNote(b, 'Back to the book’s query and result.');
      }
      b.el.classList.toggle('is-editing', on);
      b.editBtn.textContent = on ? 'Undo edits' : 'Edit';
      b.editBtn.setAttribute('aria-pressed', String(on));
      if (on) b.input.focus();
    });
  });
})();
