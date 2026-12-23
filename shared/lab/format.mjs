// The lab file format: labs/<book>/<slug>.lab.md -> a plain object.
// Used at build time by scripts/labs.mjs and by scripts/check-labs.mjs.
// The format is described in labs/AUTHORING.md. No dependencies.

export const KINDS = ['code', 'text', 'sql', 'number', 'order', 'sort', 'choice'];
export const HANDS_ON = new Set(['code', 'text', 'sql']);
const ROLES = new Set(['setup', 'starter', 'tests', 'solution', 'wrong', 'before', 'variant', 'verify']);
const SEP = / \|\| /;

export class LabError extends Error {}

function frontMatter(src, file) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(src);
  if (!m) throw new LabError(`${file}: missing the --- header`);
  const meta = {};
  for (const line of m[1].split('\n')) {
    if (!line.trim()) continue;
    const at = line.indexOf(':');
    if (at < 1) throw new LabError(`${file}: header line "${line}" is not "key: value"`);
    meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return { meta, rest: src.slice(m[0].length) };
}

// Splits a task body into prose, role fences and "key: value" lines.
function readBody(lines, where) {
  const out = { prose: [], fences: {}, wrong: [], keys: {} };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^(`{3,})\s*([\w-]*)\s*(.*)$/.exec(line);
    if (fence) {
      const end = lines.findIndex((l, j) => j > i && l.trim() === fence[1]);
      if (end < 0) throw new LabError(`${where}: a code fence is never closed`);
      const code = lines.slice(i + 1, end).join('\n');
      const [roleRaw, ...labelParts] = fence[3].split('|');
      const role = roleRaw.trim();
      if (role && !ROLES.has(role)) throw new LabError(`${where}: unknown fence role "${role}"`);
      if (role === 'wrong') {
        const label = labelParts.join('|').trim();
        if (!label) throw new LabError(`${where}: a "wrong" fence needs a label: \`\`\`ts wrong | what the mistake is`);
        out.wrong.push({ label, code });
      } else if (role) {
        if (out.fences[role]) throw new LabError(`${where}: two "${role}" fences`);
        out.fences[role] = { lang: fence[2] || 'text', code };
      } else {
        out.prose.push(line, ...lines.slice(i + 1, end), fence[1]);
      }
      i = end + 1;
      continue;
    }
    const key = /^(see|hint|why|field|step|item|option|ordered|db):\s*(.*)$/.exec(line);
    if (key) {
      let value = key[2];
      // A value may continue on indented lines.
      while (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1])) { i += 1; value += ` ${lines[i].trim()}`; }
      (out.keys[key[1]] ||= []).push(value.trim());
    } else out.prose.push(line);
    i += 1;
  }
  out.prose = out.prose.join('\n').trim();
  return out;
}

export function parseNumber(s) {
  const t = String(s).trim().replace(/[,_\s]/g, '').replace(/−/g, '-');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return NaN;
  return Number(t);
}

function readTask(head, lines, file) {
  const m = /^##\s+(\w+)\s*\|\s*([a-z0-9][a-z0-9-]*)\s*\|\s*(.+)$/.exec(head);
  if (!m) throw new LabError(`${file}: task heading must be "## kind | task-id | Title", got "${head}"`);
  const [, kind, id, title] = m;
  const where = `${file} #${id}`;
  if (!KINDS.includes(kind)) throw new LabError(`${where}: unknown kind "${kind}" (use ${KINDS.join(', ')})`);
  const b = readBody(lines, where);
  const one = (k) => { const v = b.keys[k]; if (v && v.length > 1) throw new LabError(`${where}: more than one "${k}:"`); return v ? v[0] : ''; };
  const task = { kind, id, title: title.trim(), prose: b.prose, see: one('see'), hints: b.keys.hint || [], why: one('why') };
  const need = (role) => { if (!b.fences[role]) throw new LabError(`${where}: missing the "${role}" fence`); return b.fences[role]; };

  if (kind === 'code' || kind === 'text') {
    task.lang = need('starter').lang;
    task.setup = b.fences.setup ? b.fences.setup.code : '';
    task.starter = need('starter').code;
    task.tests = need('tests').code;
    task.solution = need('solution').code;
    task.wrong = b.wrong;
  } else if (kind === 'sql') {
    task.lang = 'sql';
    task.db = one('db') || 'shop';
    task.ordered = /^y/i.test(one('ordered'));
    task.starter = need('starter').code;
    task.solution = need('solution').code;
    for (const role of ['before', 'variant', 'verify']) task[role] = b.fences[role] ? b.fences[role].code : '';
    task.wrong = b.wrong;
  } else if (kind === 'number') {
    task.fields = (b.keys.field || []).map((f) => {
      const [label, value, tol = '0', unit = ''] = f.split(SEP).map((x) => x.trim());
      const answer = parseNumber(value);
      if (!label || !Number.isFinite(answer)) throw new LabError(`${where}: field "${f}" needs "label || number || tolerance || unit"`);
      const pct = /^([\d.]+)%$/.exec(tol);
      const slack = pct ? Math.abs(answer) * Number(pct[1]) / 100 : parseNumber(tol);
      if (!Number.isFinite(slack)) throw new LabError(`${where}: tolerance "${tol}" is not a number or a percentage`);
      return { label, answer, slack, unit };
    });
    if (!task.fields.length) throw new LabError(`${where}: a number task needs at least one "field:"`);
  } else if (kind === 'order') {
    task.steps = b.keys.step || [];
    if (task.steps.length < 4) throw new LabError(`${where}: an order task needs at least four "step:" lines`);
    if (new Set(task.steps).size !== task.steps.length) throw new LabError(`${where}: two steps have the same text`);
  } else if (kind === 'sort') {
    task.items = (b.keys.item || []).map((line) => {
      const [text, bucket, why = ''] = line.split(SEP).map((x) => x.trim());
      if (!text || !bucket) throw new LabError(`${where}: item "${line}" needs "text || bucket || why"`);
      return { text, bucket, why };
    });
    task.buckets = [...new Set(task.items.map((x) => x.bucket))];
    if (task.items.length < 4 || task.buckets.length < 2) throw new LabError(`${where}: a sort task needs four items and two buckets or more`);
  } else if (kind === 'choice') {
    task.options = (b.keys.option || []).map((line) => {
      const [text, mark, why = ''] = line.split(SEP).map((x) => x.trim());
      if (!text || !/^(right|wrong)$/.test(mark) || !why) throw new LabError(`${where}: option "${line}" needs "text || right|wrong || why"`);
      return { text, right: mark === 'right', why };
    });
    if (task.options.length < 3 || !task.options.some((o) => o.right)) throw new LabError(`${where}: a choice task needs three options or more and at least one right one`);
  }
  return task;
}

export function parseLab(src, file = 'lab') {
  const { meta, rest } = frontMatter(src.replace(/\r\n/g, '\n'), file);
  for (const k of ['title', 'minutes', 'goal']) if (!meta[k]) throw new LabError(`${file}: the header needs "${k}:"`);
  const lines = rest.split('\n');
  const chunks = [];
  let current = { head: null, lines: [] };
  let fence = '';
  for (const line of lines) {
    const f = /^(`{3,})/.exec(line);
    if (f && !fence) fence = f[1];
    else if (fence && line.trim() === fence) fence = '';
    else if (!fence && /^## /.test(line)) { chunks.push(current); current = { head: line, lines: [] }; continue; }
    current.lines.push(line);
  }
  chunks.push(current);
  const [intro, ...taskChunks] = chunks;
  const tasks = taskChunks.map((c) => readTask(c.head, c.lines, file));
  const ids = new Set();
  for (const t of tasks) { if (ids.has(t.id)) throw new LabError(`${file}: task id "${t.id}" is used twice`); ids.add(t.id); }
  return { title: meta.title, minutes: Number(meta.minutes), goal: meta.goal, viz: meta.viz || '', chapter: meta.chapter || '', stages: meta.stages || '', intro: intro.lines.join('\n').trim(), tasks };
}

// ---------------------------------------------------------------- small Markdown

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function inline(s) {
  const codes = [];
  let t = String(s).replace(/`([^`]+)`/g, (_m, c) => { codes.push(`<code>${esc(c)}</code>`); return `\u0000${codes.length - 1}\u0000`; });
  t = esc(t)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, text, url) => `<a href="${url}">${text}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return t.replace(/\u0000(\d+)\u0000/g, (_m, n) => codes[Number(n)]);
}

export function markdown(src) {
  if (!src) return '';
  const lines = src.split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    const fence = /^(`{3,})\s*([\w-]*)/.exec(line);
    if (fence) {
      const end = lines.findIndex((l, j) => j > i && l.trim() === fence[1]);
      out.push(`<pre class="lab-pre"><code>${esc(lines.slice(i + 1, end).join('\n'))}</code></pre>`);
      i = end + 1; continue;
    }
    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) { rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())); i += 1; }
      const body = rows.filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
      const [head, ...rest] = body;
      out.push(`<div class="lab-table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rest.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const bullet = /^(-|\d+\.)\s+/.exec(line);
    if (bullet) {
      const tag = bullet[1] === '-' ? 'ul' : 'ol';
      const items = [];
      while (i < lines.length && lines[i].trim()) {
        const m = /^(-|\d+\.)\s+(.*)$/.exec(lines[i]);
        if (m) items.push(m[2]); else if (items.length) items[items.length - 1] += ` ${lines[i].trim()}`;
        i += 1;
      }
      out.push(`<${tag}>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</${tag}>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(`{3,}|\||-\s|\d+\.\s)/.test(lines[i])) { para.push(lines[i].trim()); i += 1; }
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return out.join('\n');
}
