// Great-circle distance and the least round trip that light in glass fibre allows.
// Coastlines: Natural Earth (public domain) through world-atlas.
import { T, stage, line } from './stage.js';

const CITIES = { Dhaka: [23.81, 90.41], Singapore: [1.35, 103.82], Mumbai: [19.08, 72.88], Tokyo: [35.68, 139.69], Sydney: [-33.87, 151.21], Frankfurt: [50.11, 8.68], London: [51.51, -0.13], Nairobi: [-1.29, 36.82], 'Cape Town': [-33.92, 18.42], 'São Paulo': [-23.55, -46.63], Virginia: [39.04, -77.49], Oregon: [45.84, -119.7] };
const READERS = ['Dhaka', 'London', 'Nairobi', 'São Paulo', 'Sydney', 'Tokyo'];
const SETS = { one: ['One region', ['Virginia']], three: ['Three regions', ['Virginia', 'Frankfurt', 'Singapore']], many: ['Edge sites in ten cities', ['Virginia', 'Oregon', 'Frankfurt', 'London', 'Singapore', 'Mumbai', 'Tokyo', 'Sydney', 'São Paulo', 'Cape Town']] };
const R = 4; const EARTH_KM = 6371; const FIBRE_KM_PER_MS = 200;

const point = ([lat, lon], r = R) => { const a = lat * Math.PI / 180; const o = lon * Math.PI / 180; return new T.Vector3(Math.cos(a) * Math.sin(o) * r, Math.sin(a) * r, Math.cos(a) * Math.cos(o) * r); };
export const kilometres = (a, b) => EARTH_KM * point(a, 1).angleTo(point(b, 1));

function coastlines(topo) {
  const [sx, sy] = topo.transform.scale; const [tx, ty] = topo.transform.translate; const out = [];
  for (const arc of topo.arcs) { let x = 0; let y = 0; let last = null; for (const [dx, dy] of arc) { x += dx; y += dy; const p = point([y * sy + ty, x * sx + tx], R * 1.002); if (last) out.push(last, p); last = p; } }
  return out;
}

export async function mount(fig) {
  const res = await fetch(new URL('../vendor/land-110m.json', import.meta.url)); if (!res.ok) throw new Error('the coastline file did not load');
  const land = coastlines(await res.json());
  const s = stage(fig, { at: [0, 4, 12], fov: 40 });
  const sea = new T.MeshBasicMaterial(); s.scene.add(new T.Mesh(new T.SphereGeometry(R * 0.995, 48, 32), sea));
  const coast = new T.LineBasicMaterial(); s.scene.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(land), coast));
  const near = new T.MeshLambertMaterial(); const other = new T.LineBasicMaterial({ transparent: true, opacity: 0.8 }); const siteMat = new T.MeshLambertMaterial(); const meMat = new T.MeshLambertMaterial();
  let group = new T.Group(); s.scene.add(group); let tags = []; let me = 'Dhaka'; let set = 'one';
  const behind = (p, cam) => p.clone().normalize().dot(cam.position.clone().sub(p).normalize()) < 0.02;
  function arc(a, b) { const A = point(a, 1); const B = point(b, 1); const w = A.angleTo(B); return Array.from({ length: 49 }, (_, i) => { const t = i / 48; const p = w < 1e-6 ? A.clone() : A.clone().multiplyScalar(Math.sin((1 - t) * w) / Math.sin(w)).add(B.clone().multiplyScalar(Math.sin(t * w) / Math.sin(w))); return p.multiplyScalar(R * (1.01 + 0.05 * w * Math.sin(Math.PI * t))); }); }
  function draw(turn) {
    s.scene.remove(group); group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); group = new T.Group(); s.scene.add(group); tags.forEach((t) => t.remove()); tags = [];
    const sites = SETS[set][1].map((name) => { const km = kilometres(CITIES[me], CITIES[name]); return { name, km, ms: km * 2 / FIBRE_KM_PER_MS }; }).sort((a, b) => a.km - b.km);
    sites.forEach((x, i) => {
      const dot = new T.Mesh(new T.SphereGeometry(0.09, 14, 10), siteMat); dot.position.copy(point(CITIES[x.name], R * 1.01)); group.add(dot);
      if (x.km < 1) return;
      const pts = arc(CITIES[me], CITIES[x.name]);
      if (i === 0) { const c = new T.CatmullRomCurve3(pts); const step = 48; for (let k = 0; k < step; k += 1) { const a = c.getPoint(k / step); const b = c.getPoint((k + 1) / step); const t = new T.Mesh(new T.CylinderGeometry(0.035, 0.035, a.distanceTo(b), 6), near); t.position.copy(a).lerp(b, 0.5); t.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize()); group.add(t); } } else group.add(line(pts, other));
      if (i < 4) tags.push(s.label(`${x.name} · ${Math.round(x.ms)} ms`, point(CITIES[x.name], R * 1.01), { hide: behind }));
    });
    const home = new T.Mesh(new T.SphereGeometry(0.13, 16, 12), meMat); home.position.copy(point(CITIES[me], R * 1.01)); group.add(home);
    const mine = s.label(`You: ${me}`, point(CITIES[me], R * 1.01), { hide: behind, lift: 10, first: true }); mine.el.style.fontWeight = '700'; tags.push(mine);
    const best = sites[0]; const far = sites[sites.length - 1]; const km = (n) => Math.round(n).toLocaleString('en-US');
    s.say(best.km < 1 ? `There is an edge site in ${me} itself, so distance costs almost nothing. The farthest site, ${far.name}, is ${km(far.km)} km away: at least ${Math.round(far.ms)} ms.`
      : `Nearest to ${me}: ${best.name}, ${km(best.km)} km away. A round trip takes at least ${Math.round(best.ms)} ms${sites.length > 1 ? `. The farthest, ${far.name}, needs at least ${Math.round(far.ms)} ms` : ''}. Real cables are longer than this line, so real times are higher.`);
    if (turn) {
      const goal = point(CITIES[me], 1).add(point(CITIES[best.name], 1).multiplyScalar(0.55)).normalize(); const from = s.camera.position.clone().normalize(); const w = from.angleTo(goal); const axis = from.clone().cross(goal).normalize();
      if (w > 0.01 && axis.lengthSq() > 0) s.animate(700, (x) => { s.camera.position.copy(from.clone().applyAxisAngle(axis, w * x)).multiplyScalar(12.6); s.camera.lookAt(0, 0, 0); }).then(() => s.controls.update());
    }
    s.render();
  }
  s.select('You are in', READERS.map((c) => [c, c]), me, (v) => { me = v; draw(true); });
  s.select('Your data is in', Object.entries(SETS).map(([k, [n]]) => [k, n]), set, (v) => { set = v; draw(true); });
  s.turnButtons();
  s.onPaint(() => { sea.color = s.color('--paper'); coast.color = s.color('--soft'); near.color = s.color('--fig-sig'); other.color = s.color('--fig-async'); siteMat.color = s.color('--fig-store'); meMat.color = s.color('--fig-fault'); });
  draw(true);
}
