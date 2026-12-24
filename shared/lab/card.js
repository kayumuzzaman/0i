// Shows on a chapter page how far its lab has been taken.
import { readProgress } from './progress.js';

function draw() {
  const all = readProgress();
  document.querySelectorAll('[data-lab-card]').forEach((card) => {
    const p = all[card.dataset.labCard]; const n = Number(card.dataset.n);
    if (!p) return;
    const done = Math.min(p.done.length, n);
    card.classList.toggle('is-done', done === n);
    card.querySelector('[data-lab-state]').textContent = done === n ? 'Done' : `${done} of ${n} tasks done`;
    card.querySelector('.zi-btn').textContent = done === n ? 'Open the lab again' : 'Continue the lab';
  });
}
draw();
window.addEventListener('pageshow', draw);
