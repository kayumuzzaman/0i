// The labs index: which labs are done, a filter, and a button to the next unfinished one.
import { readProgress, clearProgress } from './progress.js';

const rows = [...document.querySelectorAll('[data-lab-id]')];
const tools = document.getElementById('hub-tools');
const reset = document.getElementById('hub-reset');
let filter = 'all';

function stateOf(row, all) {
  const p = all[row.dataset.labId]; const n = Number(row.dataset.n);
  const done = p ? Math.min(p.done.length, n) : 0;
  return { done, n, name: done >= n ? 'done' : p ? 'open' : 'new', at: p ? p.at : 0 };
}
function draw() {
  const all = readProgress(); let finished = 0; let shownCount = 0;
  const perBook = {};
  rows.forEach((row) => {
    const s = stateOf(row, all); const book = row.dataset.labId.split('/')[0];
    perBook[book] ||= [0, 0]; perBook[book][1] += 1;
    if (s.name === 'done') { finished += 1; perBook[book][0] += 1; }
    row.dataset.state = s.name;
    const label = row.querySelector('.hub-state');
    label.dataset.minutes ||= label.textContent;
    label.textContent = s.name === 'done' ? 'Done' : s.name === 'open' ? `${s.done} of ${s.n}` : label.dataset.minutes;
    row.hidden = !(filter === 'all' || filter === s.name);
    if (!row.hidden) shownCount += 1;
  });
  document.querySelectorAll('[data-hub-count]').forEach((el) => { const [d, n] = perBook[el.dataset.hubCount]; el.textContent = `${d} of ${n} done`; });
  document.querySelectorAll('.hub-list').forEach((ol) => { const none = [...ol.children].every((li) => li.hidden); ol.hidden = none; if (ol.previousElementSibling.tagName === 'H3') ol.previousElementSibling.hidden = none; });
  document.querySelectorAll('.hub-book').forEach((s) => { s.hidden = [...s.querySelectorAll('.hub-list')].every((ol) => ol.hidden); });
  document.getElementById('hub-total').textContent = `${finished} of ${rows.length} labs done`;
  document.getElementById('hub-empty').hidden = shownCount > 0;
  // Next: the lab touched last if it is unfinished, otherwise the first one not started in that book, otherwise the first of all.
  const open = rows.filter((r) => r.dataset.state === 'open').sort((a, b) => stateOf(b, all).at - stateOf(a, all).at)[0];
  const latest = rows.filter((r) => r.dataset.state === 'done').sort((a, b) => stateOf(b, all).at - stateOf(a, all).at)[0];
  const sameBook = latest && rows.slice(rows.indexOf(latest)).find((r) => r.dataset.state === 'new' && r.dataset.labId.split('/')[0] === latest.dataset.labId.split('/')[0]);
  const next = open || sameBook || rows.find((r) => r.dataset.state === 'new');
  const go = document.getElementById('hub-next');
  go.hidden = !next;
  if (next) { go.href = next.querySelector('a').getAttribute('href'); go.textContent = open ? 'Continue your last lab' : finished ? 'Start the next lab' : 'Start the first lab'; }
  reset.hidden = !Object.keys(all).length;
}
document.querySelectorAll('.hub-filter').forEach((b) => b.addEventListener('click', () => {
  filter = b.dataset.filter;
  document.querySelectorAll('.hub-filter').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  draw();
}));
let sure = false;
reset.addEventListener('click', () => {
  if (!sure) { sure = true; reset.textContent = 'Press again to clear every answer and all progress'; return; }
  clearProgress(); sure = false; reset.textContent = 'Clear all lab progress'; draw();
});
tools.hidden = false;
draw();
window.addEventListener('pageshow', draw);
