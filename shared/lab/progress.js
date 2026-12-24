// Lab progress, kept in this browser only.
//   zi-labs            { "<book>/<slug>": { done: [taskId], shown: [taskId], n: taskCount, at: ms } }
//   zi-lab-draft:<id>  { taskId: "what the reader typed" }

const KEY = 'zi-labs';
const draftKey = (id) => `zi-lab-draft:${id}`;

function read(key) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
function write(key, value) {
  try { if (Object.keys(value).length) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key); } catch { /* private mode: progress lasts for this visit */ }
}

const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
export function readProgress() {
  const out = {};
  for (const [id, p] of Object.entries(read(KEY))) if (p && typeof p === 'object') out[id] = { done: list(p.done), shown: list(p.shown), n: Number(p.n) || 0, at: Number(p.at) || 0 };
  return out;
}
export function saveTask(id, task, mark, n) {
  const all = readProgress();
  const p = all[id] || { done: [], shown: [] };
  if (!p[mark].includes(task)) p[mark].push(task);
  all[id] = { ...p, n, at: Date.now() };
  write(KEY, all);
}
export function clearProgress() {
  try { Object.keys(localStorage).filter((k) => k === KEY || k.startsWith('zi-lab-draft:')).forEach((k) => localStorage.removeItem(k)); } catch { /* nothing stored */ }
}
export const readDrafts = (id) => read(draftKey(id));
export function saveDraft(id, task, text) {
  const all = readDrafts(id);
  if (text === null) delete all[task]; else all[task] = text;
  write(draftKey(id), all);
}
