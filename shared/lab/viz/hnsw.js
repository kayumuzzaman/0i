// A real HNSW search on 220 points in the plane: greedy with one candidate on the upper layers,
// then a best-first search with a list of ef candidates on the bottom layer.
import { T, stage, rng, line } from './stage.js';

const N = 220; const M = 5; const GAP = 2.7; const SIZE = 8.5;

function build() {
  const r = rng(42); const centers = Array.from({ length: 9 }, () => [r() * 0.8 + 0.1, r() * 0.8 + 0.1]);
  const gauss = () => (r() + r() + r() + r() - 2) * 0.13;
  const pts = Array.from({ length: N }, (_, i) => { const c = centers[i % 9]; const clamp = (x) => Math.min(Math.max(x, 0.01), 0.99); return { x: clamp(c[0] + gauss()), y: clamp(c[1] + gauss()), level: 0 }; });
  // Each point is promoted with a fixed chance per layer, as in the paper.
  pts.forEach((p) => { p.level = Math.min(Math.floor(-Math.log(1 - r()) / Math.log(M)), 2); });
  if (pts.filter((p) => p.level === 2).length < 4) pts.slice(0, 4).forEach((p) => { p.level = 2; });
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const layers = [0, 1, 2].map((lv) => {
    const ids = pts.map((_p, i) => i).filter((i) => pts[i].level >= lv); const links = new Map(ids.map((i) => [i, new Set()]));
    for (const i of ids) {
      // The paper's neighbour rule: keep a candidate only if it is closer to i than to a neighbour already kept.
      const kept = [];
      for (const j of ids.filter((x) => x !== i).sort((a, b) => d(pts[i], pts[a]) - d(pts[i], pts[b]))) { if (kept.length >= M) break; if (kept.every((k) => d(pts[j], pts[k]) > d(pts[i], pts[j]))) kept.push(j); }
      kept.forEach((j) => { links.get(i).add(j); links.get(j).add(i); });
    }
    return { ids, links };
  });
  return { pts, layers, d };
}

// Returns the steps of a search, so the figure only has to play them back.
function search({ pts, layers, d }, q, ef) {
  const steps = []; let count = 0; const seen = new Map();
  const dist = (i) => { if (!seen.has(i)) { seen.set(i, d(pts[i], q)); count += 1; } return seen.get(i); };
  let cur = layers[2].ids[0]; dist(cur);
  steps.push({ layer: 2, at: cur, count, text: 'Enter at the fixed entry point on the top layer.' });
  for (const lv of [2, 1]) {
    for (;;) {
      let best = cur; for (const j of layers[lv].links.get(cur)) if (dist(j) < dist(best)) best = j;
      if (best === cur) break;
      steps.push({ layer: lv, from: cur, at: best, count, text: `Layer ${lv}: hop to a neighbour that is closer to the query.` }); cur = best;
    }
    steps.push({ layer: lv - 1, from: cur, at: cur, drop: true, count, text: `No neighbour on layer ${lv} is closer, so drop to layer ${lv - 1}.` });
  }
  const visited = new Set([cur]); let cand = [cur]; let top = [cur]; const by = (a, b) => dist(a) - dist(b);
  while (cand.length) {
    cand.sort(by); const c = cand.shift(); if (top.length >= ef && dist(c) > dist(top[top.length - 1])) break;
    const fresh = [];
    for (const j of layers[0].links.get(c)) { if (visited.has(j)) continue; visited.add(j); const dj = dist(j); if (top.length < ef || dj < dist(top[top.length - 1])) { cand.push(j); top.push(j); top.sort(by); if (top.length > ef) top.pop(); fresh.push(j); } }
    steps.push({ layer: 0, from: cur, at: c, fresh, count, text: `Layer 0: look at the neighbours of the closest unexplored candidate, and keep the best ${ef}.` });
    cur = c;
  }
  const truth = pts.map((_p, i) => i).sort((a, b) => d(pts[a], q) - d(pts[b], q))[0];
  return { steps, found: top[0], truth, count };
}

export function mount(fig) {
  const s = stage(fig, { at: [8.5, 7.5, 12.5], look: [0, 0.1, 0], fov: 38 });
  const g = build(); const qr = rng(5); let q = { x: 0.62, y: 0.33 }; let ef = 4; let run = search(g, q, ef); let step = 0; let busy = false; let changed = false;
  const pos = (p, lv) => new T.Vector3((p.x - 0.5) * SIZE, (lv - 1) * GAP, (p.y - 0.5) * SIZE);
  const plane = new T.MeshBasicMaterial({ transparent: true, opacity: 0.5, side: T.DoubleSide, depthWrite: false }); const edge = new T.LineBasicMaterial({ transparent: true, opacity: 0.45 });
  const meshes = [0, 1, 2].map((lv) => {
    const sheet = new T.Mesh(new T.PlaneGeometry(SIZE + 0.8, SIZE + 0.8), plane); sheet.rotation.x = -Math.PI / 2; sheet.position.y = (lv - 1) * GAP - 0.03; s.scene.add(sheet);
    const seg = []; g.layers[lv].links.forEach((set, i) => set.forEach((j) => { if (i < j) seg.push(pos(g.pts[i], lv), pos(g.pts[j], lv)); }));
    s.scene.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(seg), edge));
    const dots = new T.InstancedMesh(new T.SphereGeometry(lv ? 0.12 : 0.085, 10, 8), new T.MeshLambertMaterial(), g.layers[lv].ids.length); const m = new T.Matrix4();
    g.layers[lv].ids.forEach((i, k) => { m.setPosition(pos(g.pts[i], lv)); dots.setMatrixAt(k, m); }); s.scene.add(dots);
    s.label(`Layer ${lv}: ${g.layers[lv].ids.length} points`, new T.Vector3(-SIZE / 2 - 0.2, (lv - 1) * GAP, SIZE / 2 + 0.3)); return dots;
  });
  const qMat = new T.MeshLambertMaterial(); const pathMat = new T.MeshLambertMaterial(); const pins = new T.Group(); s.scene.add(pins);
  const post = line([new T.Vector3(), new T.Vector3()], new T.LineDashedMaterial({ dashSize: 0.2, gapSize: 0.15 })); s.scene.add(post);
  const walker = new T.Mesh(new T.SphereGeometry(0.2, 16, 12), pathMat); s.scene.add(walker); let trail = new T.Group(); s.scene.add(trail);
  const tag = s.label('Query', () => pos(q, 2).add(new T.Vector3(0, 0.75, 0)));
  const tube = (a, b) => { const len = a.distanceTo(b); const t = new T.Mesh(new T.CylinderGeometry(0.055, 0.055, len || 0.001, 8), pathMat); t.position.copy(a).lerp(b, 0.5); t.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize()); return t; };
  const looked = new Set();
  function paint() {
    const base = s.color('--rule-strong'); const hot = s.color('--fig-sig'); const ok = s.color('--fig-store');
    plane.color = s.color('--card'); edge.color = s.color('--soft'); qMat.color = s.color('--fig-fault'); pathMat.color = hot; post.material.color = s.color('--fig-fault');
    const done = step >= run.steps.length;
    meshes.forEach((dots, lv) => { g.layers[lv].ids.forEach((i, k) => dots.setColorAt(k, done && lv === 0 && i === run.found ? ok : looked.has(`${lv}:${i}`) ? hot : base)); dots.instanceColor.needsUpdate = true; });
  }
  function reset() {
    run = search(g, q, ef); step = 0; looked.clear(); s.scene.remove(trail); trail = new T.Group(); s.scene.add(trail);
    pins.clear(); [0, 1, 2].forEach((lv) => { const c = new T.Mesh(new T.CylinderGeometry(0.17, 0.17, 0.1, 18), qMat); c.position.copy(pos(q, lv)); pins.add(c); });
    post.geometry.setFromPoints([pos(q, 0), pos(q, 2).add(new T.Vector3(0, 0.6, 0))]); post.computeLineDistances();
    walker.position.copy(pos(g.pts[run.steps[0].at], 2)); paint(); next.disabled = false; play.disabled = false;
    s.say(`Query set. Checking every point would take ${N} distance calculations. Press Next step, or Play.`); s.render();
  }
  async function one() {
    if (step >= run.steps.length) return;
    const st = run.steps[step]; const b = pos(g.pts[st.at], st.layer); const a = st.from === undefined ? b : pos(g.pts[st.from], st.drop ? st.layer + 1 : st.layer);
    if (a.distanceTo(b) > 0.01) trail.add(tube(a, b));
    await s.animate(st.from === undefined ? 0 : 380, (x) => walker.position.copy(a).lerp(b, x));
    looked.add(`${st.layer}:${st.at}`); (st.fresh || []).forEach((i) => looked.add(`0:${i}`)); step += 1; paint();
    if (step < run.steps.length) s.say(`${st.text} Distances so far: ${st.count} of ${N}.`);
    else {
      walker.position.copy(pos(g.pts[run.found], 0)); next.disabled = true; play.disabled = true;
      s.say(run.found === run.truth ? `Found the true nearest point with ${run.count} distance calculations instead of ${N}.` : `Stopped at a point that is close but not the nearest, after ${run.count} distance calculations. A larger ef explores more before it stops.`);
    }
    s.render();
  }
  const guard = (fn) => async () => { if (busy) return; busy = true; try { await fn(); } finally { busy = false; if (changed) { changed = false; reset(); } } };
  const next = s.button('Next step', guard(one), true);
  const play = s.button('Play', guard(async () => { while (step < run.steps.length && !changed) { await one(); await new Promise((r) => setTimeout(r, 120)); } }));
  s.button('New query', guard(async () => { q = { x: 0.08 + qr() * 0.84, y: 0.08 + qr() * 0.84 }; reset(); }));
  // The steps of a run belong to one value of ef, so a new value ends the run and starts the search again.
  s.select('ef', [['1', '1'], ['4', '4'], ['16', '16']], '4', (v) => { ef = Number(v); if (busy) changed = true; else reset(); });
  s.turnButtons(); s.onPaint(paint); tag.el.style.fontWeight = '700'; reset();
}
