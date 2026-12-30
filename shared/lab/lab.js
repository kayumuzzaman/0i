// The lab page. Every task is already readable as plain HTML; this script turns each one into
// something you can do and check. Answers and progress stay in this browser (localStorage).
// Nothing is sent anywhere: code runs in a Web Worker and SQL runs in PostgreSQL inside the page.

import { readProgress, saveTask, readDrafts, saveDraft } from './progress.js';

const page = document.querySelector('[data-lab]');
const lab = JSON.parse(document.getElementById('lab-data').textContent);
const LAB_ID = page.dataset.lab;
const TIME_LIMIT = 8000;
const SQL_LIMIT = 20000;
const drafts = readDrafts(LAB_ID);

const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const button = (text, cls, fn) => { const b = make('button', `zi-btn ${cls || ''}`.trim(), text); b.type = 'button'; b.addEventListener('click', fn); return b; };

// ------------------------------------------------------------ loaded when first needed
let editorModule = null;
const loadEditor = () => (editorModule ||= import('./vendor/editor.js'));
let stripModule = null;
const loadStrip = () => (stripModule ||= import('./vendor/strip-types.js'));

// ------------------------------------------------------------ running code
// Checks wait for each other, so that an endless loop in one task never costs another task its time.
let queue = Promise.resolve();
const inTurn = (run) => { const mine = queue.then(run); queue = mine.catch(() => {}); return mine; };

// The worker's two files are fetched once and kept. So the time limit never counts the download, and
// every check gets a new worker: a timer that one check leaves behind cannot reach the next one.
let workerFile = null;
const loadWorker = () => (workerFile ||= Promise.all(['./harness.js', './worker.js'].map(async (file) => {
  const res = await fetch(new URL(file, import.meta.url));
  if (!res.ok) throw new Error(`${file.slice(2)} did not load (${res.status})`);
  return res.text();
})).then((files) => URL.createObjectURL(new Blob([files.join('\n')], { type: 'text/javascript' })))
  .catch((e) => { workerFile = null; throw e; })); // the next check tries again

const runInWorker = (job) => inTurn(async () => { const file = await loadWorker(); return new Promise((resolve, reject) => {
  const w = new Worker(file, { type: 'module' });
  const stop = (fn) => { clearTimeout(timer); w.terminate(); fn(); };
  const timer = setTimeout(() => stop(() => {
    resolve({ ok: false, logs: [], results: [], line: null, error: `Stopped after ${TIME_LIMIT / 1000} seconds. Look for a loop that never ends or a promise that never settles.` });
  }), TIME_LIMIT);
  w.onmessage = (e) => stop(() => resolve(e.data));
  w.onerror = (e) => stop(() => reject(new Error(e.message || 'the worker could not start')));
  w.postMessage(job);
}); });

async function checkCode(task, text) {
  const { stripTypes } = await loadStrip();
  const strip = (s) => (s ? stripTypes(s) : '');
  if (task.kind === 'text') return runInWorker({ setup: strip(task.setup), tests: strip(task.tests), answer: text });
  let code;
  try { code = stripTypes(text); } catch (e) {
    const at = /\((\d+):\d+\)/.exec(e.message);
    return { ok: false, logs: [], results: [], line: at ? Number(at[1]) : null, error: `This does not parse yet: ${e.message.replace(/^Error transforming .*?: /, '').replace(/\s*\(\d+:\d+\)/, '')}` };
  }
  return runInWorker({ setup: strip(task.setup), code, tests: strip(task.tests) });
}

let sqlWorker = null;
const checkSql = (task, text, say) => inTurn(() => new Promise((resolve, reject) => {
  const first = !sqlWorker;
  sqlWorker ||= new Worker(new URL('./sql-worker.js', import.meta.url), { type: 'module' });
  const w = sqlWorker; let timer = 0;
  const stop = (fn) => { clearTimeout(timer); w.onmessage = null; w.onerror = null; fn(); };
  const drop = () => { w.terminate(); sqlWorker = null; };
  say(first ? 'Loading PostgreSQL into this page: about 5 MB, the first time only.' : 'Running.');
  w.onerror = (e) => stop(() => { drop(); reject(new Error(e.message || 'PostgreSQL could not start')); });
  w.onmessage = ({ data }) => {
    if (data.ready) {
      say('Running.');
      timer = setTimeout(() => stop(() => {
        drop();
        resolve({ ok: false, results: [], line: null, error: `Stopped after ${SQL_LIMIT / 1000} seconds. Look for a recursive query that keeps finding the same rows, or a join without its condition. PostgreSQL starts afresh at your next check.` });
      }), SQL_LIMIT);
    } else if (data.failed) stop(() => { drop(); reject(new Error(data.failed)); });
    else stop(() => resolve(data.done));
  };
  w.postMessage({ task, text });
}));

// ------------------------------------------------------------ showing results
function table(res) {
  if (!res || res.kind === 'empty') return null;
  if (res.kind === 'error') return null;
  if (res.kind === 'ok') return make('p', 'lab-note', res.note);
  const box = make('div', 'lab-table');
  const t = make('table'); const head = make('tr');
  res.columns.forEach((c) => head.append(make('th', '', c)));
  const thead = make('thead'); thead.append(head); t.append(thead);
  const body = make('tbody');
  res.rows.slice(0, 50).forEach((row) => { const tr = make('tr'); row.forEach((v) => tr.append(make('td', v === null ? 'is-null' : '', v === null ? 'NULL' : v))); body.append(tr); });
  t.append(body); box.append(t);
  box.tabIndex = 0; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Rows your SQL returned');
  const wrap = make('div');
  wrap.append(make('p', 'lab-note', `Your result: ${res.rows.length} row${res.rows.length === 1 ? '' : 's'}${res.rows.length > 50 ? ', first 50 shown' : ''}`), box);
  return wrap;
}

function showResult(ui, res) {
  const { out } = ui;
  out.replaceChildren();
  const passed = res.results.filter((r) => r.ok).length;
  const verdict = make('p', `lab-verdict ${res.ok ? 'is-ok' : 'is-no'}`);
  verdict.textContent = res.ok ? 'Passed. Every check is green.'
    : res.error ? 'It stopped before the checks could finish.'
      : `${passed} of ${res.results.length} checks pass.`;
  out.append(verdict);
  if (res.error) {
    const pre = make('pre', 'lab-pre is-error', res.error + (res.line ? `\nat line ${res.line} of your code` : ''));
    out.append(pre);
    if (res.line && ui.editor) out.append(button(`Go to line ${res.line}`, 'is-quiet lab-small', () => ui.editor.goto(res.line)));
  }
  if (res.results.length) {
    const list = make('ul', 'lab-checks');
    res.results.forEach((r) => {
      const li = make('li', r.ok ? 'is-ok' : 'is-no');
      li.append(make('span', 'lab-mark', r.ok ? 'Pass' : 'Fail'), make('span', 'lab-check-name', r.name));
      if (!r.ok && r.message) li.append(make('pre', 'lab-pre', r.message));
      list.append(li);
    });
    out.append(list);
  }
  const rows = table(res.shown);
  if (rows) out.append(rows);
  if (res.logs && res.logs.length) out.append(make('p', 'lab-note', 'Printed by console.log'), make('pre', 'lab-pre', res.logs.join('\n')));
}

// ------------------------------------------------------------ progress
const order = lab.tasks.map((t) => t.id);
function refresh() {
  const p = readProgress()[LAB_ID] || { done: [], shown: [] };
  const done = order.filter((id) => p.done.includes(id));
  lab.tasks.forEach((t) => {
    const el = document.getElementById(`task-${t.id}`);
    const isDone = done.includes(t.id);
    el.classList.toggle('is-done', isDone);
    el.querySelector('.lab-state').textContent = isDone ? (p.shown.includes(t.id) ? 'Done, solution opened' : 'Done') : 'To do';
    el.querySelector('.lab-why').hidden = !isDone;
  });
  const bar = document.getElementById('lab-meter');
  bar.style.setProperty('--done', done.length / order.length);
  document.getElementById('lab-count').textContent = `${done.length} of ${order.length} tasks done`;
  document.getElementById('lab-finish').classList.toggle('is-done', done.length === order.length);
  document.getElementById('lab-finish-text').textContent = done.length === order.length
    ? 'Lab complete. You did this from working code, not from memory of the text.'
    : `${order.length - done.length} task${order.length - done.length === 1 ? '' : 's'} left in this lab.`;
}
function finish(task) {
  saveTask(LAB_ID, task.id, 'done', order.length);
  refresh();
}

// ------------------------------------------------------------ the seven kinds of task
function toolbar(ui, onCheck, onReset) {
  const bar = make('div', 'lab-bar');
  ui.check = button('Check my answer', 'is-go', onCheck);
  bar.append(ui.check, button('Start again', 'is-quiet', onReset));
  return bar;
}

async function editorTask(task, ui) {
  const holder = make('div', 'lab-editor');
  const save = (text) => saveDraft(LAB_ID, task.id, text === task.starter ? null : text);
  let busy = false;
  async function check() {
    if (busy) return;
    busy = true; ui.check.disabled = true;
    const say = (t) => ui.out.replaceChildren(make('p', 'lab-note', t));
    say('Running.');
    try {
      const text = ui.editor.get();
      const res = task.kind === 'sql' ? await checkSql(task, text, say) : await checkCode(task, text);
      showResult(ui, res);
      if (res.ok) finish(task);
    } catch (e) {
      ui.out.replaceChildren(make('p', 'lab-verdict is-no', 'The check could not run in this browser.'), make('pre', 'lab-pre is-error', String((e && e.message) || e)));
    }
    busy = false; ui.check.disabled = false;
  }
  ui.work.replaceChildren(holder, toolbar(ui, check, () => { ui.editor.set(task.starter); saveDraft(LAB_ID, task.id, null); ui.out.replaceChildren(); ui.editor.focus(); }), make('p', 'lab-keys', 'Ctrl or Cmd + Enter checks your answer. Escape, then Tab, leaves the editor.'));
  try {
    const { createEditor } = await loadEditor();
    ui.editor = createEditor({ parent: holder, doc: drafts[task.id] ?? task.starter, lang: task.lang, label: task.title, onChange: save, onRun: check });
  } catch (e) {
    // The editor file did not load: a plain text box still works.
    const area = make('textarea', 'lab-textarea'); area.value = drafts[task.id] ?? task.starter; area.setAttribute('aria-label', task.title); area.spellcheck = false;
    area.addEventListener('input', () => save(area.value)); holder.append(area);
    ui.editor = { get: () => area.value, set: (t) => { area.value = t; }, focus: () => area.focus(), goto: () => area.focus() };
  }
}

// A saved draft that cannot be read counts as no draft: the task then starts from its beginning.
function readDraft(id, empty) {
  try { const v = JSON.parse(drafts[id]); return v && typeof v === 'object' && Array.isArray(v) === Array.isArray(empty) ? v : empty; } catch { return empty; }
}
const parseNumber = (s) => { const t = String(s).trim().replace(/[,_\s]/g, '').replace(/−/g, '-'); return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) ? Number(t) : NaN; };
function verdict(ui, ok, text, notes) {
  ui.out.replaceChildren(make('p', `lab-verdict ${ok ? 'is-ok' : 'is-no'}`, text));
  if (notes && notes.length) { const ul = make('ul', 'lab-checks'); notes.forEach(([good, name, why]) => { const li = make('li', good ? 'is-ok' : 'is-no'); li.append(make('span', 'lab-mark', good ? 'Right' : 'Not yet'), make('span', 'lab-check-name', name)); if (why) li.append(make('p', '', why)); ul.append(li); }); ui.out.append(ul); }
}

function numberTask(task, ui) {
  const form = make('div', 'lab-fields');
  const saved = readDraft(task.id, []);
  const inputs = task.fields.map((f, i) => {
    const label = make('label', 'lab-field'); label.append(make('span', '', f.label));
    const box = make('span', 'lab-input'); const input = make('input'); input.inputMode = 'decimal'; input.autocomplete = 'off'; input.value = saved[i] || '';
    input.addEventListener('input', () => { input.removeAttribute('aria-invalid'); saveDraft(LAB_ID, task.id, JSON.stringify(inputs.map((x) => x.value))); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
    box.append(input); if (f.unit) box.append(make('span', 'lab-unit', f.unit)); label.append(box); form.append(label); return input;
  });
  function check() {
    const notes = task.fields.map((f, i) => {
      const n = parseNumber(inputs[i].value); const ok = Math.abs(n - f.answer) <= f.slack + 1e-9;
      inputs[i].setAttribute('aria-invalid', String(!ok));
      let why = '';
      if (Number.isNaN(n)) why = 'Type a number. 1,200 and 1.2e3 both work.';
      else if (!ok) { const ratio = n / f.answer; why = ratio > 0 && (ratio >= 8 || ratio <= 1 / 8) ? `Off by a factor of about ${Math.round(ratio > 1 ? ratio : 1 / ratio).toLocaleString('en-US')}. Check your units.` : n > f.answer ? 'Too high.' : 'Too low.'; }
      return [ok, f.label, why];
    });
    const ok = notes.every((n) => n[0]);
    verdict(ui, ok, ok ? 'Right.' : `${notes.filter((n) => n[0]).length} of ${notes.length} right.`, notes);
    if (ok) finish(task);
  }
  ui.work.replaceChildren(form, toolbar(ui, check, () => { inputs.forEach((i) => { i.value = ''; i.removeAttribute('aria-invalid'); }); saveDraft(LAB_ID, task.id, null); ui.out.replaceChildren(); inputs[0].focus(); }));
}

// The same task always starts in the same mixed order, and never in the right one.
function shuffled(list, key) {
  let h = 2166136261; for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) { h = Math.imul(h ^ (h >>> 13), 1540483477) >>> 0; const j = h % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  if (a.every((x, i) => x === list[i])) a.push(a.shift());
  return a;
}
const code = (el, text) => { String(text).split(/(`[^`]+`)/).forEach((p) => { if (/^`.+`$/.test(p)) el.append(make('code', '', p.slice(1, -1))); else if (p) el.append(p); }); return el; };

function orderTask(task, ui) {
  let now = readDraft(task.id, []);
  if ([...now].sort().join('\n') !== [...task.steps].sort().join('\n')) now = shuffled(task.steps, LAB_ID + task.id);
  const list = make('ol', 'lab-order');
  function draw(focus) {
    list.replaceChildren(...now.map((text, i) => {
      const li = make('li'); li.append(code(make('span', 'lab-order-text'), text));
      const move = (d, name, glyph) => { const b = make('button', 'lab-move', glyph); b.type = 'button'; b.setAttribute('aria-label', `Move ${name}: ${text.replace(/`/g, '')}`); b.disabled = i + d < 0 || i + d >= now.length; b.addEventListener('click', () => { [now[i], now[i + d]] = [now[i + d], now[i]]; saveDraft(LAB_ID, task.id, JSON.stringify(now)); ui.out.replaceChildren(); draw([i + d, d]); }); return b; };
      const pair = make('span', 'lab-moves'); pair.append(move(-1, 'up', '↑'), move(1, 'down', '↓')); li.append(pair); return li;
    }));
    if (focus) { const pair = list.children[focus[0]].querySelectorAll('button'); const want = pair[focus[1] < 0 ? 0 : 1]; (want.disabled ? pair[focus[1] < 0 ? 1 : 0] : want).focus(); }
  }
  function check() {
    const good = now.map((x, i) => x === task.steps[i]);
    [...list.children].forEach((li, i) => { li.classList.toggle('is-ok', good[i]); li.classList.toggle('is-no', !good[i]); });
    const n = good.filter(Boolean).length; const ok = n === good.length;
    verdict(ui, ok, ok ? 'Right order.' : `${n} of ${good.length} are in the right place. The first one that is not is step ${good.indexOf(false) + 1}.`);
    if (ok) finish(task);
  }
  draw();
  ui.work.replaceChildren(list, toolbar(ui, check, () => { now = shuffled(task.steps, LAB_ID + task.id); saveDraft(LAB_ID, task.id, null); ui.out.replaceChildren(); draw(); }));
}

function sortTask(task, ui) {
  const saved = readDraft(task.id, {});
  const items = shuffled(task.items, LAB_ID + task.id); const buckets = [...task.buckets].sort();
  const box = make('div', 'lab-sort');
  const picks = items.map((item, i) => {
    const row = make('fieldset', 'lab-sort-row'); const legend = make('legend'); code(legend, item.text); row.append(legend);
    const set = make('div', 'lab-picks');
    buckets.forEach((b) => { const l = make('label', 'lab-pick'); const r = make('input'); r.type = 'radio'; r.name = `${task.id}-${i}`; r.value = b; r.checked = saved[item.text] === b; r.addEventListener('change', () => { saved[item.text] = b; saveDraft(LAB_ID, task.id, JSON.stringify(saved)); }); l.append(r, make('span', '', b)); set.append(l); });
    row.append(set); box.append(row); return row;
  });
  function check() {
    const notes = items.map((item, i) => { const got = picks[i].querySelector('input:checked'); const ok = !!got && got.value === item.bucket; return [ok, item.text.replace(/`/g, ''), ok ? item.why : got ? '' : 'Pick a group for this one.']; });
    const ok = notes.every((n) => n[0]);
    verdict(ui, ok, ok ? 'All sorted.' : `${notes.filter((n) => n[0]).length} of ${notes.length} right.`, notes);
    if (ok) finish(task);
  }
  ui.work.replaceChildren(box, toolbar(ui, check, () => { box.querySelectorAll('input').forEach((r) => { r.checked = false; }); Object.keys(saved).forEach((k) => delete saved[k]); saveDraft(LAB_ID, task.id, null); ui.out.replaceChildren(); }));
}

function choiceTask(task, ui) {
  const many = task.options.filter((o) => o.right).length > 1; const options = shuffled(task.options, LAB_ID + task.id);
  const box = make('fieldset', 'lab-choice'); box.append(make('legend', '', many ? 'Pick every one that is right.' : 'Pick one.'));
  const inputs = options.map((o) => { const l = make('label', 'lab-option'); const r = make('input'); r.type = many ? 'checkbox' : 'radio'; r.name = task.id; const s = make('span'); code(s, o.text); l.append(r, s); box.append(l); return r; });
  function check() {
    if (!inputs.some((i) => i.checked)) { verdict(ui, false, 'Pick an answer first.'); return; }
    const ok = options.every((o, i) => o.right === inputs[i].checked);
    const notes = options.map((o, i) => [o.right === inputs[i].checked, o.text.replace(/`/g, ''), inputs[i].checked || ok ? o.why : '']).filter((n, i) => inputs[i].checked || ok);
    verdict(ui, ok, ok ? 'Right.' : many ? 'Not all of them yet.' : 'Not that one.', notes);
    if (ok) finish(task);
  }
  ui.work.replaceChildren(box, toolbar(ui, check, () => { inputs.forEach((i) => { i.checked = false; }); ui.out.replaceChildren(); }));
}

// ------------------------------------------------------------ start
const starters = { code: editorTask, text: editorTask, sql: editorTask, number: numberTask, order: orderTask, sort: sortTask, choice: choiceTask };
lab.tasks.forEach((task) => {
  const el = document.getElementById(`task-${task.id}`);
  const ui = { el, work: el.querySelector('.lab-work'), out: el.querySelector('.lab-out') };
  // An editor is heavy, so each one starts when its task is about to come into view.
  if (starters[task.kind] === editorTask && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) { io.disconnect(); editorTask(task, ui); } }, { rootMargin: '900px' });
    io.observe(el);
  } else starters[task.kind](task, ui);
  const solution = el.querySelector('.lab-solution');
  if (solution) solution.addEventListener('toggle', () => { if (solution.open && !el.classList.contains('is-done')) saveTask(LAB_ID, task.id, 'shown', order.length); });
});
el3d();
refresh();

// 3D figures load Three.js, so they wait for a click or, with motion allowed, for coming into view.
function el3d() {
  document.querySelectorAll('[data-viz]').forEach((fig) => {
    const start = fig.querySelector('[data-viz-start]');
    const run = () => {
      if (fig.dataset.live) return; fig.dataset.live = '1';
      if (start) start.disabled = true;
      import(`./viz/${fig.dataset.viz}.js`).then((m) => m.mount(fig)).catch((e) => {
        delete fig.dataset.live; if (start) start.disabled = false;
        const p = fig.querySelector('.viz-status'); if (p) p.textContent = `The 3D view could not start here (${(e && e.message) || e}). The description below says what it shows.`;
      });
    };
    if (start) start.addEventListener('click', run);
  });
}
