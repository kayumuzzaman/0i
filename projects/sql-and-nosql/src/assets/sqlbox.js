/* Runnable SQL. Every <div class="code sqlrun"> already shows the result the book got when it ran
   the query at build time. This script adds Run and Edit: the query then runs in a real PostgreSQL
   compiled to WebAssembly (assets/vendor/pglite), inside this page, on the Jhuri sample data.
   The database lives in a Web Worker (sqlbox-worker.js), so a query that never ends is stopped after
   LIMIT seconds and does not freeze the page.
   Nothing is sent anywhere. With scripts off, or in a browser that cannot run it, the page still
   shows the book's own results.

   Keeping results honest: blocks on a page run in order on one database, and some of them change
   data. Before an unedited block runs, the data is brought to the state the book had at that point
   (earlier changing blocks are replayed; if the reader's own changes are in the way, the data is
   reset first and the note under the result says so). An edited query runs on the data as it is. */
(function () {
  'use strict';
  var doc = document;
  // ------------------------------------------------------------ judging a reader's query
  // Practice questions (<div class="drill">) are checked the way the labs check a SQL task: the
  // reader's SQL and the book's answer run on the same freshly loaded data and their results are
  // compared; with a "variant", both run again on data with extra rows. This is a copy of
  // shared/lab/sql.js (judgeSql); tools/drills.mjs runs both on every question and fails if they disagree.
  // db: { reset(): Promise, exec(sql): Promise<{ kind: 'rows'|'ok'|'error', … }> }
  function bareSql(s) { return s.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '').trim(); }
  function splitStatements(sql) {
    var out = [], cur = '', i = 0, end, stop, q, j, dollar;
    while (i < sql.length) {
      var two = sql.slice(i, i + 2);
      if (two === '--') { end = sql.indexOf('\n', i); stop = end < 0 ? sql.length : end; cur += sql.slice(i, stop); i = stop; continue; }
      if (two === '/*') { end = sql.indexOf('*/', i); stop = end < 0 ? sql.length : end + 2; cur += sql.slice(i, stop); i = stop; continue; }
      if (sql[i] === "'" || sql[i] === '"') { q = sql[i]; j = i + 1; while (j < sql.length && sql[j] !== q) j += 1; cur += sql.slice(i, j + 1); i = j + 1; continue; }
      dollar = /^\$[A-Za-z_]*\$/.exec(sql.slice(i));
      if (dollar) { end = sql.indexOf(dollar[0], i + dollar[0].length); stop = end < 0 ? sql.length : end + dollar[0].length; cur += sql.slice(i, stop); i = stop; continue; }
      if (sql[i] === ';') { if (bareSql(cur)) out.push(cur.trim()); cur = ''; i += 1; continue; }
      cur += sql[i]; i += 1;
    }
    if (bareSql(cur)) out.push(cur.trim());
    return out;
  }
  async function outcome(db, task, sql, variant) {
    await db.reset();
    var steps = [['before', task.before], ['variant', variant]];
    for (var s = 0; s < steps.length; s += 1) {
      if (!steps[s][1]) continue;
      var r = await db.exec(steps[s][1]);
      if (r.kind === 'error') throw new Error('the question’s own “' + steps[s][0] + '” SQL failed: ' + r.message);
    }
    var main = bareSql(sql) ? await db.exec(sql) : { kind: 'empty' };
    var checks = [];
    if (task.verify && main.kind !== 'empty') {
      await db.exec('ROLLBACK');
      var list = splitStatements(task.verify);
      for (var k = 0; k < list.length; k += 1) checks.push({ statement: list[k], result: await db.exec(list[k]) });
    }
    return { main: main, checks: checks };
  }
  function cellText(v) { return v === null ? 'NULL' : String(v); }
  function rowKey(row) { return JSON.stringify(row); }
  function rowLine(row) { return row.map(cellText).join(' | '); }
  function compareRows(mine, book, ordered) {
    if (mine.kind === 'empty') return 'There is no SQL to run yet.';
    if (book.kind === 'error') return mine.kind === 'error' ? null : 'PostgreSQL should refuse this, and it was accepted.';
    if (mine.kind === 'error') return mine.message;
    if (book.kind !== 'rows') return null;
    if (mine.kind !== 'rows') return 'This statement returned no table. The question asks for a query that returns rows.';
    if (mine.columns.length !== book.columns.length) return 'Expected ' + book.columns.length + ' column' + (book.columns.length === 1 ? '' : 's') + ' (' + book.columns.join(', ') + '), and yours has ' + mine.columns.length + ' (' + mine.columns.join(', ') + ').';
    var left = new Map(), extra = [];
    book.rows.forEach(function (r) { left.set(rowKey(r), (left.get(rowKey(r)) || 0) + 1); });
    mine.rows.forEach(function (r) { var k = rowKey(r); if (left.get(k)) left.set(k, left.get(k) - 1); else extra.push(r); });
    var missing = book.rows.filter(function (r) { var k = rowKey(r); if (left.get(k)) { left.set(k, left.get(k) - 1); return true; } return false; });
    if (extra.length || missing.length) {
      var parts = ['Expected ' + book.rows.length + ' row' + (book.rows.length === 1 ? '' : 's') + ', yours has ' + mine.rows.length + '.'];
      if (missing.length) parts.push('Missing from yours: ' + rowLine(missing[0]) + (missing.length > 1 ? ' (and ' + (missing.length - 1) + ' more)' : ''));
      if (extra.length) parts.push('Should not be there: ' + rowLine(extra[0]) + (extra.length > 1 ? ' (and ' + (extra.length - 1) + ' more)' : ''));
      return parts.join('\n');
    }
    if (ordered) {
      var at = book.rows.findIndex(function (r, i) { return rowKey(r) !== rowKey(mine.rows[i]); });
      if (at >= 0) return 'The rows are right, but the order is not. Row ' + (at + 1) + ' should be: ' + rowLine(book.rows[at]);
    }
    return null;
  }
  async function judge(db, task, sql) {
    var results = [], mains = [], rounds = [['on the sample data', '']];
    if (task.variant) rounds.push(['on data with extra rows', task.variant]);
    for (var n = 0; n < rounds.length; n += 1) {
      var name = rounds[n][0], variant = rounds[n][1];
      var book = await outcome(db, task, task.solution, variant);
      var mine = await outcome(db, task, sql, variant);
      mains.push(mine.main);
      if (task.verify) {
        if (mine.main.kind === 'empty' || (mine.main.kind === 'error' && book.main.kind !== 'error')) {
          results.push({ name: 'Runs ' + name, ok: false, message: mine.main.kind === 'empty' ? 'There is no SQL to run yet.' : mine.main.message });
          continue;
        }
        mine.checks.forEach(function (c, i) {
          var message = compareRows(c.result, book.checks[i].result, true);
          var label = c.statement.replace(/^\s*--\s*(.*)\n[\s\S]*$/, '$1');
          results.push({ name: (label === c.statement ? 'Check' : label) + ' (' + name + ')', ok: message === null, message: message === null ? '' : (label === c.statement ? c.statement + '\n' : '') + message });
        });
      } else {
        var message = compareRows(mine.main, book.main, task.ordered);
        results.push({ name: 'Right rows ' + name, ok: message === null, message: message || '' });
      }
    }
    return { ok: results.every(function (r) { return r.ok; }), results: results, shown: mains[0], mains: mains };
  }
  // Which common mistake (if any) gives exactly the reader's rows in every round.
  async function sameAsMistake(db, task, mains) {
    if (task.verify || !task.wrong) return null;
    var rounds = [''];
    if (task.variant) rounds.push(task.variant);
    for (var w = 0; w < task.wrong.length; w += 1) {
      var same = true;
      for (var n = 0; n < rounds.length && same; n += 1) {
        var r = await outcome(db, task, task.wrong[w][1], rounds[n]);
        if (!mains[n] || mains[n].kind !== 'rows' || compareRows(mains[n], r.main, task.ordered) !== null) same = false;
      }
      if (same) return task.wrong[w][0];
    }
    return null;
  }
  window.RD_JUDGE = { judge: judge, sameAsMistake: sameAsMistake, compareRows: compareRows, splitStatements: splitStatements };

  var all = Array.prototype.slice.call(doc.querySelectorAll('.code.sqlrun'));
  if (!all.length) return;
  var here = doc.currentScript && doc.currentScript.src ? doc.currentScript.src.replace(/[^/]*$/, '') : 'assets/';
  var can = typeof WebAssembly === 'object' && typeof Worker === 'function' && typeof DecompressionStream === 'function' && /^https?:$/.test(location.protocol);
  var WRITES = /\b(insert|update|delete|merge|create|alter|drop|truncate|begin|commit|rollback|set|setval|nextval|grant|revoke|analyze|vacuum|refresh|copy|call|lock|savepoint|release|prepare|execute|reindex|cluster|comment)\b/i;
  var NUMERIC = { 20: 1, 21: 1, 23: 1, 26: 1, 700: 1, 701: 1, 1700: 1 };
  var MAX_ROWS = 100;
  var LIMIT = 20; // seconds for one run

  function make(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function plural(n, word) { return n.toLocaleString('en-US') + ' ' + word + (n === 1 ? '' : 's'); }
  function noComments(sql) { return sql.replace(/--[^\n]*/g, ''); }

  // ------------------------------------------------------------ the engine
  function text(path) {
    return fetch(here + path).then(function (r) { if (!r.ok) throw new Error('could not load ' + path); return r.text(); });
  }
  var seeds = {};
  function seed(name) {
    if (!seeds[name]) { seeds[name] = text('data/' + name + '.sql'); seeds[name].catch(function () { delete seeds[name]; }); }
    return seeds[name];
  }

  // One database per data-run name on this page. log: which changing blocks have run since the data was
  // seeded (their index in the group), or 'x' for a change the reader wrote.
  // link: the worker. pg: the same worker once its database is ready.
  var engines = {};
  function engine(db) { return engines[db] || (engines[db] = { db: db, link: null, pg: null, log: [], queue: Promise.resolve() }); }
  function connect(en) {
    var w = new Worker(here + 'sqlbox-worker.js', { type: 'module' });
    var waiting = {}, count = 0;
    function end(err) {                                            // the next run starts a new worker
      w.terminate();
      en.link = en.pg = null; en.log = [];
      Object.keys(waiting).forEach(function (id) { clearTimeout(waiting[id].timer); waiting[id].no(err); });
      waiting = {};
    }
    function call(message, limited) {
      return new Promise(function (yes, no) {
        message.id = count += 1;
        waiting[message.id] = { yes: yes, no: no, timer: limited ? setTimeout(function () {
          var err = new Error('Stopped after ' + LIMIT + ' seconds. Look for a recursive query that keeps finding the same rows, or a join without its condition. PostgreSQL starts afresh at your next run.');
          err.stopped = true;
          end(err);
        }, LIMIT * 1000) : 0 };
        w.postMessage(message);
      });
    }
    w.onmessage = function (e) {
      var job = waiting[e.data.id];
      if (!job) return;
      delete waiting[e.data.id];
      clearTimeout(job.timer);
      if (!e.data.error) { job.yes(e.data.result); return; }
      var err = new Error(e.data.error.message); err.detail = e.data.error.detail; err.hint = e.data.error.hint;
      job.no(err);
    };
    w.onerror = function (e) { end(new Error(e.message || 'the worker could not start')); };
    return {
      open: function (list) { return call({ op: 'open', seeds: list }); },
      exec: function (sql) { return call({ op: 'exec', sql: sql }, true); }
    };
  }
  function open(en) {
    return Promise.all([seed('shop'), en.db === 'big' ? seed('big') : '']).then(function (sql) {
      var link = en.link || (en.link = connect(en));
      return link.open(sql.filter(Boolean)).then(function () { en.pg = link; en.log = []; });
    });
  }
  function reseed(en) { en.pg = null; return open(en); }
  function exec(en, sql) {
    return en.pg.exec(sql).then(function (done) {
      var list = done.list, ms = done.ms;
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
      if (!en.pg) return { kind: 'error', message: err.message, stopped: true };
      var msg = 'ERROR: ' + err.message + (err.detail ? '\nDETAIL: ' + err.detail : '') + (err.hint ? '\nHINT: ' + err.hint : '');
      return en.pg.exec('ROLLBACK').catch(function () {}).then(function () { return { kind: 'error', message: msg }; });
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
      if (res.stopped) { setNote(b, 'PostgreSQL was stopped. Your next run starts on the sample data as it was at first.', true); return; }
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

  // ------------------------------------------------------------ practice questions
  // <div class="drill" data-qid="…" [data-ordered]>: a question, a <script class="drill-check"> with
  // the variant rows, verify statements and common mistakes, and the book's answer as a runnable block
  // inside <details class="drill-answer">. The reader writes a query from an empty editor and presses
  // Check. The check runs on a second, private PostgreSQL in the page, so the page's own data is untouched.
  var drillEngine = null;
  function drillDb() {
    if (!drillEngine) drillEngine = engine('drill');
    var en = drillEngine;
    var db = {
      reset: function () {
        var pg = en.pg;
        return pg.exec('ROLLBACK').catch(function () {}).then(function () {
          return pg.exec('DISCARD ALL').catch(function () {});
        }).then(function () {
          return pg.exec("SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname NOT IN ('public', 'information_schema')");
        }).then(function (others) {
          return others.list[0].rows.reduce(function (p, r) { return p.then(function () { return pg.exec('DROP SCHEMA "' + r[0] + '" CASCADE'); }); }, Promise.resolve());
        }).then(function () {
          return pg.exec('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
        }).then(function () { return seed('shop'); }).then(function (sql) { return pg.exec(sql); });
      },
      exec: function (sql) { return exec(en, sql).then(function (res) { if (res.stopped) { var err = new Error(res.message); err.stopped = true; throw err; } return res; }); }
    };
    return (en.pg ? Promise.resolve() : open(en)).then(function () { return db; });
  }
  Array.prototype.forEach.call(doc.querySelectorAll('.drill'), function (el) {
    var answer = el.querySelector('.drill-answer .code.sqlrun pre code');
    var specEl = el.querySelector('script.drill-check');
    if (!answer) return;
    var spec = {};
    try { spec = specEl ? JSON.parse(specEl.textContent) : {}; } catch (e) { return; }
    var task = { solution: answer.textContent, ordered: el.hasAttribute('data-ordered'), variant: spec.variant || '', before: spec.before || '', verify: spec.verify || '', wrong: spec.wrong || [] };
    var box = make('div', 'drill-box');
    var input = make('textarea');
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off'); input.setAttribute('autocomplete', 'off'); input.setAttribute('autocorrect', 'off');
    input.setAttribute('aria-label', 'Your SQL for this question');
    input.placeholder = task.verify ? 'Write your CREATE TABLE statements here' : 'Write your query here';
    input.rows = task.verify ? 12 : 6;
    var bar = make('div', 'drill-bar');
    var check = make('button', 'run-btn', 'Check'); check.type = 'button';
    check.title = 'Run your SQL and compare it with the book’s answer (Ctrl or Cmd + Enter)';
    var note = make('span', 'run-note'); note.setAttribute('aria-live', 'polite');
    bar.appendChild(check); bar.appendChild(note);
    var out = make('div', 'drill-out');
    box.appendChild(input); box.appendChild(bar); box.appendChild(out);
    var details = el.querySelector('.drill-answer');
    el.insertBefore(box, details);
    function verdict(r, mistake) {
      var list = make('ul', 'drill-results');
      r.results.forEach(function (x) {
        var li = make('li', x.ok ? 'pass' : 'fail');
        li.appendChild(make('span', 'drill-mark', x.ok ? '✓' : '✗'));
        li.appendChild(make('span', '', ' ' + x.name));
        if (!x.ok && x.message) li.appendChild(make('pre', 'qr-msg', x.message));
        list.appendChild(li);
      });
      var head = make('p', 'drill-verdict ' + (r.ok ? 'pass' : 'fail'), r.ok
        ? (task.verify ? 'Right: your tables accept and refuse the same rows as the book’s design.' : 'Right: the same rows as the book’s answer' + (task.variant ? ', on the sample data and on data with extra rows.' : '.'))
        : 'Not yet. Read what differs, change your SQL and check again.');
      out.textContent = '';
      out.appendChild(head);
      if (mistake) out.appendChild(make('p', 'drill-hint', 'Your rows are the ones a common mistake gives: ' + mistake + '.'));
      out.appendChild(list);
      if (r.shown && !task.verify) out.appendChild(render(r.shown, MAX_ROWS, true));
    }
    function go() {
      if (!can) {
        note.className = 'run-note warn';
        note.textContent = location.protocol === 'file:' ? 'Checking needs the book opened from a web address (http or https), not from a file.' : 'This browser cannot run PostgreSQL in the page.';
        return;
      }
      if (!input.value.trim()) { note.className = 'run-note'; note.textContent = 'Write some SQL first.'; input.focus(); return; }
      check.disabled = true;
      note.className = 'run-note';
      note.textContent = drillEngine && drillEngine.pg ? 'Checking…' : 'Loading PostgreSQL into this page: about 5 MB, the first time only…';
      var sql = input.value;
      var en = drillEngine || engine('drill');
      drillEngine = en;
      en.queue = en.queue.then(function () {
        return drillDb().then(function (db) {
          note.textContent = 'Checking…';
          return judge(db, task, sql).then(function (r) {
            return (r.ok ? Promise.resolve(null) : sameAsMistake(db, task, r.mains)).then(function (m) { return db.reset().then(function () { return [r, m]; }); });
          });
        });
      }).then(function (rm) {
        verdict(rm[0], rm[1]);
        note.textContent = rm[0].ok ? 'Checked in your browser on PostgreSQL 18.' : '';
        check.disabled = false;
      }, function (err) {
        check.disabled = false;
        note.className = 'run-note warn';
        note.textContent = err && err.stopped ? err.message : 'The check could not run (' + String(err && err.message || err) + ').';
      });
    }
    check.addEventListener('click', go);
    input.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); go(); } });
  });
})();
