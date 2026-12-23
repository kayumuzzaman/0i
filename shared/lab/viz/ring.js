// A real hash ring: the same hash function and rule as the lab. Keys rise when they change server.
import { T, stage } from './stage.js';

const hash = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619); h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); return (h ^ (h >>> 16)) >>> 0; };
const HUES = ['--fig-sig', '--fig-store', '--fig-async', '--fig-fault', '--warn', '--soft'];
const KEYS = Array.from({ length: 360 }, (_, i) => `photo:${i}`);
const R = 4.6;

export function mount(fig) {
  const s = stage(fig, { at: [0, 8.6, 11.2], look: [0, 0.2, 0.5], fov: 38 });
  let servers = 4; let points = 1; let scheme = 'ring';
  const pct = (n) => `${Math.round(n / KEYS.length * 100)}%`;
  const place = (h, r, y) => { const a = h / 4294967296 * Math.PI * 2 - Math.PI / 2; return new T.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); };

  const circleMat = new T.LineBasicMaterial();
  s.scene.add(new T.LineLoop(new T.BufferGeometry().setFromPoints(Array.from({ length: 160 }, (_, i) => place(i / 160 * 4294967296, R, 0))), circleMat));
  const dots = new T.InstancedMesh(new T.SphereGeometry(0.085, 10, 8), new T.MeshLambertMaterial(), KEYS.length);
  s.scene.add(dots);
  let posts = new T.Group(); s.scene.add(posts); let names = [];

  const ringPoints = () => { const list = []; for (let n = 0; n < servers; n += 1) for (let i = 0; i < points; i += 1) list.push({ at: hash(`cache-${n}#${i}`), n }); return list.sort((a, b) => a.at - b.at); };
  const owners = () => { const list = ringPoints(); return KEYS.map((k) => { const h = hash(k); return scheme === 'mod' ? h % servers : (list.find((p) => p.at >= h) || list[0]).n; }); };
  let now = owners(); const m = new T.Matrix4();
  function drawKeys(lift, x) {
    KEYS.forEach((k, i) => { const y = 0.14 + (lift[i] ? Math.sin(x * Math.PI) * 1.7 : 0); m.setPosition(place(hash(k), R + 0.42 + (i % 3) * 0.2, y)); dots.setMatrixAt(i, m); });
    dots.instanceMatrix.needsUpdate = true;
  }
  function drawPosts() {
    s.scene.remove(posts); posts.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); posts = new T.Group(); names.forEach((l) => l.remove()); names = [];
    if (scheme === 'ring') for (const p of ringPoints()) {
      const post = new T.Mesh(new T.CylinderGeometry(0.1, 0.1, points > 20 ? 0.45 : 0.95, 10), new T.MeshLambertMaterial({ color: s.color(HUES[p.n]) }));
      post.position.copy(place(p.at, R - 0.05, points > 20 ? 0.22 : 0.47)); posts.add(post);
      if (points === 1) names.push(s.label(`cache-${p.n}`, place(p.at, R, 1)));
    }
    s.scene.add(posts);
  }
  const paintKeys = () => { const c = HUES.map((h) => s.color(h)); now.forEach((n, i) => dots.setColorAt(i, c[n])); dots.instanceColor.needsUpdate = true; };
  function shares() { const n = Array(servers).fill(0); now.forEach((o) => { n[o] += 1; }); return n; }
  async function change(text) {
    const before = now; now = owners(); const lift = now.map((o, i) => o !== before[i]); const moved = lift.filter(Boolean).length;
    drawPosts(); let painted = false;
    const n = shares();
    s.say(`${text} ${moved} of ${KEYS.length} keys changed server (${pct(moved)}). Shares now: ${n.map((x, i) => `cache-${i} ${pct(x)}`).join(', ')}.`);
    await s.animate(moved ? 1100 : 0, (x) => { if (x > 0.5 && !painted) { painted = true; paintKeys(); } drawKeys(lift, x); });
    paintKeys(); s.render();
  }
  const add = s.button('Add a server', () => { if (servers < 6) { servers += 1; limits(); change(`Added cache-${servers - 1}.`); } }, true);
  const drop = s.button('Remove a server', () => { if (servers > 2) { servers -= 1; limits(); change(`Removed cache-${servers}.`); } });
  const limits = () => { add.disabled = servers >= 6; drop.disabled = servers <= 2; };
  s.select('Points per server', [['1', '1'], ['8', '8'], ['60', '60']], '1', (v) => { points = Number(v); change(`Each server now sits at ${v} point${v === '1' ? '' : 's'}.`); });
  s.select('Rule', [['ring', 'Next server clockwise'], ['mod', 'hash % servers']], 'ring', (v) => { scheme = v; change(v === 'mod' ? 'Each key now goes to hash % servers.' : 'Each key now goes to the next server clockwise.'); });
  s.turnButtons();
  s.onPaint(() => { circleMat.color = s.color('--rule-strong'); paintKeys(); drawPosts(); });
  drawKeys([], 0);
  s.say(`Four servers with one point each. Shares: ${shares().map((x, i) => `cache-${i} ${pct(x)}`).join(', ')}. Add a server and watch which keys rise.`);
}
