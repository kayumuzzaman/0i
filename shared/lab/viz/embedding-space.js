// Thirty-six phrases as unit vectors. The positions were chosen by hand to show the idea; the
// similarities are computed from them. A real model uses hundreds or thousands of dimensions.
import { T, stage, line } from './stage.js';

const GROUPS = [
  ['Account access', '--fig-sig', [0.85, 0.45, 0.2], ['reset my password', 'I cannot log in', 'forgot my login details', 'my account is locked', 'change my email address', 'two-step code not arriving']],
  ['Money back', '--fig-store', [-0.2, 0.75, 0.75], ['I want a refund', 'return this item', 'charged twice', 'cancel my order', 'get my money back', 'the invoice is wrong']],
  ['Delivery', '--fig-async', [-0.85, 0.3, 0.35], ['where is my parcel', 'track my order', 'delivery is late', 'change the shipping address', 'parcel arrived damaged', 'how long does shipping take']],
  ['Rivers', '--fig-fault', [0.1, -0.85, 0.45], ['a walk by the river bank', 'the stream is flooding', 'fishing at dawn', 'the ferry crossing', 'a boat on the lake', 'water levels are rising']],
  ['Banking', '--warn', [0.4, 0.55, -0.85], ['open a bank account', 'a bank transfer', 'interest on savings', 'my card was declined', 'exchange rate today', 'apply for a loan']],
  ['Cooking', '--soft', [-0.6, -0.45, -0.7], ['boil rice for four', 'a simple lentil soup', 'how to fry an egg', 'bake bread at home', 'spices for biryani', 'how long to roast fish']],
];
const R = 4;

export function mount(fig) {
  const s = stage(fig, { at: [5.8, 4.2, 11], fov: 40 });
  const spread = [[0, 0, 0], [0.3, 0.06, -0.1], [-0.08, 0.3, 0.12], [0.16, -0.24, 0.2], [-0.28, -0.08, 0.16], [0.02, 0.18, -0.32]];
  const items = GROUPS.flatMap(([group, hue, c, phrases]) => phrases.map((text, i) => ({ text, group, hue, v: new T.Vector3(c[0] + spread[i][0], c[1] + spread[i][1], c[2] + spread[i][2]).normalize() })));
  const globeMat = new T.MeshBasicMaterial({ wireframe: true, transparent: true, opacity: 0.14 });
  s.scene.add(new T.Mesh(new T.SphereGeometry(R, 24, 14), globeMat));
  const dots = items.map((it) => { const d = new T.Mesh(new T.SphereGeometry(0.13, 16, 12), new T.MeshLambertMaterial()); d.position.copy(it.v).multiplyScalar(R); d.userData = it; s.scene.add(d); return d; });
  const ray = new T.LineBasicMaterial(); const near = new T.LineBasicMaterial(); const far = new T.LineDashedMaterial({ dashSize: 0.18, gapSize: 0.12 });
  let extras = []; let picked = 0;
  const arc = (a, b) => Array.from({ length: 25 }, (_, i) => a.clone().lerp(b, i / 24).normalize().multiplyScalar(R * 1.012));

  function pick(i, other = -1) {
    picked = i; extras.forEach((e) => (e.remove ? e.remove() : 0)); extras.filter((e) => e.isObject3D).forEach((e) => { s.scene.remove(e); e.geometry.dispose(); }); extras = [];
    const me = items[i];
    const ranked = items.map((o, j) => ({ j, o, cos: me.v.dot(o.v) })).filter((x) => x.j !== i).sort((a, b) => b.cos - a.cos);
    const put = (o) => { s.scene.add(o); extras.push(o); };
    put(line([new T.Vector3(), me.v.clone().multiplyScalar(R)], ray));
    extras.push(s.label(me.text, dots[i].position, { lift: 6, first: true })); extras[extras.length - 1].el.style.fontWeight = '700';
    ranked.slice(0, 3).forEach(({ o, cos }) => { put(line(arc(me.v, o.v), near)); extras.push(s.label(`${o.text} · ${cos.toFixed(2)}`, o.v.clone().multiplyScalar(R))); });
    const last = ranked[ranked.length - 1]; const l = line([new T.Vector3(), last.o.v.clone().multiplyScalar(R)], far); l.computeLineDistances(); put(l);
    dots.forEach((d, j) => d.scale.setScalar(j === i ? 1.7 : ranked.slice(0, 3).some((x) => x.j === j) ? 1.35 : 1));
    const twin = ranked.find((x) => x.j === other);
    if (twin) { const l2 = line([new T.Vector3(), twin.o.v.clone().multiplyScalar(R)], ray); put(l2); extras.push(s.label(`${twin.o.text} · ${twin.cos.toFixed(2)}`, twin.o.v.clone().multiplyScalar(R), { first: true })); dots[other].scale.setScalar(1.7); }
    s.say(twin ? `“${me.text}” and “${twin.o.text}” share the word bank, but their similarity is only ${twin.cos.toFixed(2)}. The closest phrase to the river bank is “${ranked[0].o.text}” (${ranked[0].cos.toFixed(2)}), which has none of its nouns.` : `“${me.text}” is closest to ${ranked.slice(0, 3).map(({ o, cos }) => `“${o.text}” (${cos.toFixed(2)})`).join(', ')}. The least similar is “${last.o.text}” (${last.cos.toFixed(2)}).`);
    s.render();
  }
  const menu = s.select('Phrase', items.map((it, i) => [String(i), it.text]), '0', (v) => pick(Number(v)));
  s.button('Compare the two banks', () => { const i = items.findIndex((x) => x.text.includes('river bank')); menu.value = String(i); pick(i, items.findIndex((x) => x.text === 'open a bank account')); });
  s.turnButtons();
  // A tap picks a point; a drag turns the view.
  const caster = new T.Raycaster(); let down = null; const canvas = s.box.querySelector('canvas');
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const r = canvas.getBoundingClientRect(); caster.setFromCamera(new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), s.camera);
    const hit = caster.intersectObjects(dots)[0]; if (hit) { const i = dots.indexOf(hit.object); menu.value = String(i); pick(i); }
  });
  s.onPaint(() => { dots.forEach((d) => { d.material.color = s.color(d.userData.hue); }); globeMat.color = s.color('--soft'); ray.color = s.color('--ink'); near.color = s.color('--ink'); far.color = s.color('--soft'); });
  pick(picked);
}
