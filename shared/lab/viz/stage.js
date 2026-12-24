// What every 3D figure shares: a canvas that draws only when something changes, colours from
// shared/tokens.css in both themes, HTML labels, and controls that also work without a mouse.
import * as T from '../vendor/three.js';

export { T };
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888888';

export function stage(fig, { at = [0, 6, 12], look = [0, 0, 0], fov = 40 } = {}) {
  const box = fig.querySelector('.viz-stage');
  const status = fig.querySelector('.viz-status');
  const bar = fig.querySelector('.viz-controls');
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', fig.querySelector('figcaption').textContent);
  box.replaceChildren(canvas);

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(fov, 1, 0.1, 200);
  camera.position.set(...at);
  scene.add(new T.HemisphereLight(0xffffff, 0x998877, 2.4));
  const sun = new T.DirectionalLight(0xffffff, 1.6); sun.position.set(4, 9, 6); scene.add(sun);
  const controls = new T.OrbitControls(camera, canvas);
  controls.target.set(...look); controls.enableZoom = false; controls.enablePan = false; controls.enableDamping = false;
  canvas.style.touchAction = 'pan-y'; // a vertical swipe still scrolls the page

  const labels = [];
  const v = new T.Vector3();
  function placeLabels() {
    const w = box.clientWidth; const h = box.clientHeight; const taken = [];
    for (const l of [...labels].sort((a, b) => (b.first ? 1 : 0) - (a.first ? 1 : 0))) {
      v.copy(l.pos()); const hidden = l.hide ? l.hide(v, camera) : false; v.project(camera);
      const off = hidden || v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05;
      l.el.style.display = off ? 'none' : '';
      if (!off) {
        const lw = l.el.offsetWidth; const lh = l.el.offsetHeight; const x = Math.min(Math.max((v.x + 1) / 2 * w - lw / 2, 2), w - lw - 2);
        const home = Math.min(Math.max((1 - v.y) / 2 * h - lh - 6 - (l.lift || 0), 2), h - lh - 2);
        // Labels never cover each other: try the nearest free row, below first, then above.
        const free = (y) => y >= 0 && y <= h - lh && taken.every((t) => x > t.x + t.w || x + lw < t.x || y > t.y + t.h || y + lh < t.y);
        let y = home; for (let n = 0; n < 12 && !free(y); n += 1) y = home + (n % 2 ? -1 : 1) * (Math.floor(n / 2) + 1) * (lh + 2);
        if (!free(y)) y = home;
        taken.push({ x, y, w: lw, h: lh });
        l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      }
    }
  }
  let queued = false;
  function render() {
    if (queued) return; queued = true;
    requestAnimationFrame(() => { queued = false; renderer.render(scene, camera); placeLabels(); });
  }
  function size() {
    const w = box.clientWidth; const h = box.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    // Keep the whole width in view on a narrow phone.
    camera.fov = camera.aspect < 1.25 ? 2 * Math.atan(Math.tan(fov * Math.PI / 360) * 1.25 / camera.aspect) * 180 / Math.PI : fov;
    camera.updateProjectionMatrix(); render();
  }
  new ResizeObserver(size).observe(box);
  controls.addEventListener('change', render);

  let running = null;
  // Calls step(0..1). Without motion it jumps to the end.
  function animate(ms, step) {
    if (running) running(true);
    return new Promise((resolve) => {
      let over = false;
      const finish = (cut) => { if (over) return; over = true; running = null; if (cut) step(1); render(); resolve(); };
      running = finish;
      if (calm() || ms <= 0) { step(1); finish(false); return; }
      const t0 = performance.now();
      const tick = (t) => {
        if (over) return;
        const x = Math.min((t - t0) / ms, 1); step(x < 0 ? 0 : x * x * (3 - 2 * x)); render();
        if (x < 1) requestAnimationFrame(tick); else finish(false);
      };
      requestAnimationFrame(tick);
    });
  }

  const painters = [];
  const repaint = () => { painters.forEach((p) => p()); render(); };
  document.addEventListener('zi:themechange', () => setTimeout(repaint, 0));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', repaint);
  new MutationObserver(repaint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const api = {
    T, scene, camera, controls, box, render, animate,
    color: (name) => new T.Color(token(name)),
    onPaint(fn) { painters.push(fn); fn(); },
    say(text) { status.textContent = text; },
    label(text, pos, opts = {}) {
      const el = document.createElement('span'); el.className = 'viz-label'; el.textContent = text; box.append(el);
      const l = { el, pos: typeof pos === 'function' ? pos : () => pos, ...opts }; labels.push(l); render();
      return { el, remove() { el.remove(); labels.splice(labels.indexOf(l), 1); } };
    },
    button(text, fn, go) { const b = document.createElement('button'); b.type = 'button'; b.className = `zi-btn${go ? ' is-go' : ''}`; b.textContent = text; b.addEventListener('click', fn); bar.append(b); return b; },
    select(text, options, value, fn) {
      const l = document.createElement('label'); l.append(text); const s = document.createElement('select');
      options.forEach(([val, name]) => { const o = document.createElement('option'); o.value = val; o.textContent = name; s.append(o); });
      s.value = value; s.addEventListener('change', () => fn(s.value)); l.append(s); bar.append(l); return s;
    },
    range(text, min, max, step, value, fn) {
      const l = document.createElement('label'); l.append(text); const r = document.createElement('input'); r.type = 'range';
      Object.assign(r, { min, max, step }); r.value = value; r.addEventListener('input', () => fn(Number(r.value))); l.append(r); bar.append(l); return r;
    },
    // Turning the view without a mouse or a finger.
    turnButtons() {
      const turn = (by) => { const o = camera.position.clone().sub(controls.target); return animate(260, (() => { let last = 0; return (x) => { const d = (x - last) * by; last = x; o.applyAxisAngle(new T.Vector3(0, 1, 0), d); camera.position.copy(controls.target).add(o); camera.lookAt(controls.target); }; })()); };
      api.button('Turn left', () => turn(-0.5)); api.button('Turn right', () => turn(0.5));
    },
  };
  size();
  return api;
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// A line whose points can change.
export function line(points, material) { return new T.Line(new T.BufferGeometry().setFromPoints(points), material); }
