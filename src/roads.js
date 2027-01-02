import { rand, pick, clamp, inPoly, closest, Grid } from './util.js';

const WIDTHS = { motorway: 12, trunk: 12, primary: 13, secondary: 11, tertiary: 9, unclassified: 8, residential: 8, living_street: 6, service: 4.5, pedestrian: 5, footway: 2.4 };
export const roadWidth = r => r.k === 'footway' || r.k === 'pedestrian' ? WIDTHS[r.k] : clamp(r.w || WIDTHS[r.k] || 8, r.k === 'service' ? 3.5 : 6, 24);
// Expressways, footbridges and skywalks are raised (see bridges.js); street bridges over
// water are flat in this flat world.
export const isElevated = r => r.br >= 1 && /^(motorway|trunk|footway|pedestrian)$/.test(r.k);

// Road graph shared by traffic, emergency vehicles and pedestrians
export class Roads {
  constructor(data) {
    this.nodes = new Map(); this.edges = []; this.walk = []; this.grid = new Grid(50); this.surface = new Grid(30);
    const houses = new Grid(25);
    for (const b of data.buildings) {
      const xs = b.p.map(q => q[0]), zs = b.p.map(q => q[1]);
      if (!b.b) houses.insert(b, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
    }
    const blocked = (x, z) => [...houses.query(x, z, x, z)].some(b => inPoly(x, z, b.p) && !b.holes?.some(h => inPoly(x, z, h)));
    const node = p => { const k = p[0] + ',' + p[1]; let n = this.nodes.get(k); if (!n) this.nodes.set(k, n = { x: p[0], z: p[1], out: [], any: [], walk: [] }); return n; };
    for (const r of data.roads) {
      if (isElevated(r)) continue;
      const foot = r.k === 'footway' || r.k === 'pedestrian', car = !foot && r.k !== 'service', width = roadWidth(r);
      const line = r.o === -1 ? [...r.p].reverse() : r.p;
      for (let i = 1; i < line.length; i++) {
        const a = node(line[i - 1]), b = node(line[i]), len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 0.5) continue;
        // footpaths through buildings are indoor passages: leave them out
        const inside = [0.25, 0.5, 0.75].some(t => blocked(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t));
        if (!foot) this.surface.insert({ a: [a.x, a.z], b: [b.x, b.z], half: width / 2 }, Math.min(a.x, b.x) - width, Math.min(a.z, b.z) - width, Math.max(a.x, b.x) + width, Math.max(a.z, b.z) + width);
        if (inside) continue;
        const edge = (from, to) => ({ a: from, b: to, len, k: r.k, width, oneway: !!r.o, dx: (to.x - from.x) / len, dz: (to.z - from.z) / len });
        if (r.k !== 'motorway' && r.k !== 'trunk') {
          for (const [p, q] of [[a, b], [b, a]]) {
            const e = edge(p, q); e.side = foot ? 0 : width / 2 + 1.7;
            p.walk.push(e); this.walk.push(e);
            if (p === a) this.grid.insert(e, Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z));
          }
        }
        if (car) {
          const fwd = edge(a, b), back = edge(b, a);
          a.out.push(fwd); this.edges.push(fwd); a.any.push(fwd); b.any.push(back); // emergency vehicles ignore one-ways
          if (!r.o) { b.out.push(back); this.edges.push(back); }
        }
      }
    }
    this.buildSignals(data.signals || []);
    this.rate(data.traffic);
  }
  // Legal continuations without doubling back
  next(e, emergency = false) {
    return (emergency ? e.b.any : e.b.out).filter(o => o.b !== e.a && o.dx * e.dx + o.dz * e.dz > -0.6);
  }
  buildSignals(points) {
    const junctions = [...this.nodes.values()].filter(n => n.any.length >= 3);
    this.signals = [];
    for (const [x, z] of points) {
      let best = null, bd = 28;
      for (const n of junctions) { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; } }
      if (!best || best.signal || this.signals.some(s => Math.hypot(s.node.x - best.x, s.node.z - best.z) < 22)) continue;
      // the widest street sets the first phase
      const main = best.any.reduce((a, b) => b.width > a.width ? b : a);
      best.signal = { node: best, ax: main.dx, az: main.dz, offset: rand(0, 30) };
      this.signals.push(best.signal);
    }
  }
  // 'g', 'y' or 'r' for traffic travelling along (dx, dz)
  light(signal, dx, dz, time) {
    const t = (time + signal.offset) % 30, main = Math.abs(dx * signal.ax + dz * signal.az) > 0.7;
    const local = main ? t : (t + 15) % 30;
    return local < 12 ? 'g' : local < 14.5 ? 'y' : 'r';
  }
  onRoad(x, z, margin = 0) {
    for (const s of this.surface.query(x, z, x, z)) {
      const [qx, qz] = closest(x, z, s.a, s.b);
      if (Math.hypot(qx - x, qz - z) < s.half + margin) return true;
    }
    return false;
  }
  // Nearest road surface: {x, z, dist, half, dx, dz}
  nearest(x, z, max = 40) {
    let best = null;
    for (const s of this.surface.query(x - max, z - max, x + max, z + max)) {
      const [qx, qz] = closest(x, z, s.a, s.b), dist = Math.hypot(qx - x, qz - z);
      if (dist < max && (!best || dist < best.dist)) {
        const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
        best = { x: qx, z: qz, dist, half: s.half, dx: (s.b[0] - s.a[0]) / len, dz: (s.b[1] - s.a[1]) / len };
      }
    }
    return best;
  }
  // A* from the end of an edge to the node nearest the target
  route(from, tx, tz, limit = 500) {
    const h = n => Math.hypot(n.x - tx, n.z - tz);
    const open = [{ e: from, g: 0, f: h(from.b), prev: null }], seen = new Set();
    let best = open[0];
    for (let i = 0; i < limit && open.length; i++) {
      let k = 0; for (let j = 1; j < open.length; j++) if (open[j].f < open[k].f) k = j;
      const cur = open.splice(k, 1)[0];
      if (seen.has(cur.e.b)) continue;
      seen.add(cur.e.b);
      if (h(cur.e.b) < h(best.e.b)) best = cur;
      if (h(cur.e.b) < 12) break;
      for (const e of this.next(cur.e, true)) if (!seen.has(e.b)) open.push({ e, g: cur.g + e.len, f: cur.g + e.len + h(e.b), prev: cur });
    }
    const out = [];
    for (let n = best; n && n.prev; n = n.prev) out.unshift(n.e);
    return out;
  }
  // Random edge at a distance between min and max from (x,z), favouring busy ones
  near(list, x, z, min, max, key = 'cars') {
    let fallback = null;
    for (let i = 0; i < 300; i++) {
      const e = pick(list), d = Math.hypot(e.a.x - x, e.a.z - z);
      if (d < min || d > max) continue;
      if (Math.random() < e[key] ** 1.5) return e;
      fallback = e;
    }
    return fallback;
  }
  // How busy the surroundings are, 0..1, weighted by street length
  density(list, x, z, key) {
    let sum = 0, len = 0;
    for (const e of list) if (Math.abs(e.a.x - x) < 180 && Math.abs(e.a.z - z) < 180) { sum += e[key] * e.len; len += e.len; }
    return len ? sum / len : 0;
  }
  // Busyness of every edge: measured counts where the city publishes them,
  // otherwise an estimate from the class of road.
  rate(traffic) {
    const points = traffic?.points || [];
    const top = i => { const v = points.map(p => p[i]).filter(Boolean).sort((a, b) => a - b); return v[Math.floor(v.length * 0.9)] || 0; };
    const topCars = top(2), topPeople = top(3);
    const measured = (x, z, i, max) => {
      let sum = 0, weight = 0;
      for (const p of points) {
        const d = Math.hypot(p[0] - x, p[1] - z);
        if (d < 160 && p[i]) { const w = 1 / (d + 25) ** 2; sum += Math.min(1, p[i] / max) * w; weight += w; }
      }
      return weight ? sum / weight : null;
    };
    for (const e of new Set([...this.edges, ...this.walk, ...[...this.nodes.values()].flatMap(n => n.any)])) {
      const x = (e.a.x + e.b.x) / 2, z = (e.a.z + e.b.z) / 2;
      const base = /motorway|trunk|primary/.test(e.k) ? 0.9 : /secondary/.test(e.k) ? 0.65 : /tertiary/.test(e.k) ? 0.4 : /pedestrian/.test(e.k) ? 0.8 : 0.14;
      const cars = topCars ? measured(x, z, 2, topCars) : null, people = topPeople ? measured(x, z, 3, topPeople) : null;
      // side streets stay quiet even when a counted arterial is nearby
      e.cars = Math.max(0.04, cars === null ? base : cars * (0.3 + 0.7 * base) + base * 0.15);
      e.people = Math.max(0.08, people === null ? (/footway/.test(e.k) ? 0.3 : base * 0.8 + 0.1) : people);
      e.cars = Math.min(1, e.cars); e.people = Math.min(1, e.people);
    }
  }
  nearestWalk(x, z) {
    let best = null, bd = 1e9;
    for (const e of this.grid.query(x - 60, z - 60, x + 60, z + 60)) {
      const d = Math.hypot((e.a.x + e.b.x) / 2 - x, (e.a.z + e.b.z) / 2 - z);
      if (d < bd) { bd = d; best = e; }
    }
    return best || this.near(this.walk, x, z, 0, 400) || pick(this.walk);
  }
}
