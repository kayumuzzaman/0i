// A page pulled apart into compositor layers. What each change costs follows the browser's own
// order of work: layout, then paint, then composite. A change that skips a stage is cheaper.
import { T, stage } from './stage.js';

const BOXES = [
  { id: 'root', name: 'Page background', x: 0, y: 0, w: 6, h: 8, own: true, fixed: true, hue: '--card' },
  { id: 'text', name: 'Article text', x: -0.6, y: -1.3, w: 4.2, h: 3.4, own: false, hue: '--tag-sand' },
  { id: 'card', name: 'Card', x: 0.8, y: 1.3, w: 3.2, h: 1.6, own: false, hue: '--fig-store-line' },
  { id: 'button', name: 'Button on the card', x: 1.5, y: 1.0, w: 1.3, h: 0.5, own: false, parent: 'card', hue: '--fig-async-line' },
  { id: 'header', name: 'Fixed header', x: 0, y: 3.4, w: 6, h: 0.9, own: true, hue: '--fig-sig-line' },
];
const CHANGES = {
  transform: { name: 'Move it with transform', stages: (own) => (own ? ['Composite'] : ['Paint', 'Composite']), why: (own) => (own ? 'Its pixels are already in a layer of their own, so the compositor only draws that layer in a new place.' : 'It shares a layer with its surroundings, so that shared layer has to be painted again.') },
  left: { name: 'Move it with left', stages: () => ['Layout', 'Paint', 'Composite'], why: () => 'left changes geometry. The browser works out positions again, then paints, then composites.' },
  color: { name: 'Change its background color', stages: () => ['Paint', 'Composite'], why: () => 'Nothing moves, so layout is skipped. The pixels change, so its layer is painted again.' },
  opacity: { name: 'Fade it with opacity', stages: (own) => (own ? ['Composite'] : ['Paint', 'Composite']), why: (own) => (own ? 'The compositor blends the layer it already has.' : 'Without a layer of its own, the fade has to be painted into the shared layer.') },
  width: { name: 'Make it wider', stages: () => ['Layout', 'Paint', 'Composite'], why: () => 'A new width can push other boxes, so layout runs first and everything after it follows.' },
};

export function mount(fig) {
  const s = stage(fig, { at: [7.2, 3.6, 11], look: [0, 0.2, 0.2], fov: 38 });
  let gap = 0.75; let pick = 'card'; let change = 'transform'; const own = new Map(BOXES.map((b) => [b.id, b.own]));
  const parts = BOXES.map((b) => {
    const mat = new T.MeshLambertMaterial({ side: T.DoubleSide }); const mesh = new T.Mesh(new T.BoxGeometry(b.w, b.h, 0.06), mat); const line = new T.LineBasicMaterial(); mesh.add(new T.LineSegments(new T.EdgesGeometry(mesh.geometry), line)); s.scene.add(mesh);
    return { ...b, mesh, mat, line, flash: 0 };
  });
  const part = (id) => parts.find((p) => p.id === id);
  // The layer that a box is painted into: its own, or else the one that its parent is painted into.
  const layerOf = (id) => (own.get(id) ? id : layerOf(part(id).parent || 'root'));
  const layerName = (id) => (layerOf(id) === 'root' ? 'the page’s layer' : `the layer of the ${part(layerOf(id)).name.toLowerCase()}`);
  // Boxes without a layer of their own sit a hair above the layer they are painted into, so they can be seen.
  const depth = () => { let n = 0; let small = 0; const z = new Map(); for (const p of parts) { if (own.get(p.id)) { n += p.id === 'root' ? 0 : 1; z.set(p.id, n); } else { small += 1; z.set(p.id, z.get(layerOf(p.id)) + 0.055 * small / Math.max(gap * 3, 0.4)); } } return z; };
  const target = (p, z) => new T.Vector3(p.x, p.y, (z.get(p.id) - 1) * gap * 3 + 0.05 * parts.indexOf(p));
  function place(x, from) { const z = depth(); parts.forEach((p, i) => { const t = target(p, z); p.mesh.position.copy(from ? from[i].clone().lerp(t, x) : t); }); }
  parts.forEach((p) => { p.tag = s.label(p.name, () => p.mesh.position.clone().add(new T.Vector3(-p.w / 2 + 0.6, p.h / 2, 0))); });
  function paint() {
    const fault = s.color('--fig-fault'); const ink = s.color('--ink');
    parts.forEach((p) => { p.mat.color = s.color(p.hue).lerp(fault, p.flash * 0.75); p.line.color = p.id === pick ? s.color('--fig-sig') : ink; p.tag.el.style.fontWeight = p.id === pick ? '700' : '600'; p.tag.el.style.display = ''; });
  }
  const layerCount = () => [...own.values()].filter(Boolean).length;
  async function apply() {
    const c = CHANGES[change]; const mine = own.get(pick); const stages = c.stages(mine); const p = part(pick);
    s.say(`${c.name}: ${stages.join(', then ')}. ${c.why(mine)} The page has ${layerCount()} layers.`);
    // Red marks what gets painted again: every box in the same layer.
    const hit = stages.includes('Paint') ? parts.filter((q) => layerOf(q.id) === layerOf(pick)) : [];
    const start = p.mesh.position.clone(); const wide = p.mesh.scale.x;
    const inside = parts.filter((q) => q.parent === pick).map((q) => ({ mesh: q.mesh, mat: q.mat, x: q.mesh.position.x })); // what stands in the box goes with it
    await s.animate(1200, (x) => {
      const wave = Math.sin(x * Math.PI); hit.forEach((q) => { q.flash = wave; });
      if (change === 'transform' || change === 'left') { p.mesh.position.x = start.x - wave * 0.9; inside.forEach((q) => { q.mesh.position.x = q.x - wave * 0.9; }); }
      if (change === 'opacity') [p, ...inside].forEach((q) => { q.mat.transparent = true; q.mat.opacity = 1 - wave * 0.75; });
      if (change === 'width') p.mesh.scale.x = wide + wave * 0.35;
      if (change === 'color') p.flash = wave;
      paint();
    });
    parts.forEach((q) => { q.flash = 0; }); [p, ...inside].forEach((q) => { q.mat.opacity = 1; q.mat.transparent = false; }); inside.forEach((q) => { q.mesh.position.x = q.x; }); p.mesh.position.copy(start); p.mesh.scale.x = wide; paint(); s.render();
  }
  const names = () => BOXES.filter((b) => !b.fixed).map((b) => [b.id, b.name]);
  s.select('Box', names(), pick, (v) => { pick = v; toggle.textContent = own.get(pick) ? 'Take its own layer away' : 'Give it its own layer'; paint(); s.say(`${part(pick).name} ${own.get(pick) ? 'has its own layer' : `is painted into ${layerName(pick)}`}.`); s.render(); });
  s.select('Change', Object.entries(CHANGES).map(([k, c]) => [k, c.name]), change, (v) => { change = v; });
  s.button('Apply the change', apply, true);
  const toggle = s.button('Give it its own layer', async () => {
    const from = parts.map((p) => p.mesh.position.clone()); own.set(pick, !own.get(pick)); toggle.textContent = own.get(pick) ? 'Take its own layer away' : 'Give it its own layer';
    s.say(own.get(pick) ? `${part(pick).name} now has its own layer. That costs memory, about width × height × 4 bytes, so it is worth it only for things that move or fade.` : `${part(pick).name} is painted into ${layerName(pick)} again.`);
    await s.animate(600, (x) => place(x, from));
  });
  s.range('Pull apart', 0, 1, 0.05, gap, (v) => { gap = v; place(1); s.render(); });
  s.turnButtons(); s.onPaint(paint); place(1);
  s.say('Two boxes start with their own layer: the page and the fixed header. Pick a box, pick a change, and see which steps the browser has to do. Red marks what is painted again.');
}
