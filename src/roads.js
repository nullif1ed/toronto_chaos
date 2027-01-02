import { rand, pick, Grid } from './util.js';

// Road graph shared by traffic and pedestrians
export class Roads {
  constructor(data) {
    this.nodes = new Map(); this.edges = []; this.walk = []; this.grid = new Grid(50);
    const node = p => { const k = p[0] + ',' + p[1]; let n = this.nodes.get(k); if (!n) this.nodes.set(k, n = { x: p[0], z: p[1], out: [], any: [] }); return n; };
    for (const r of data.roads) {
      const foot = /footway|pedestrian/.test(r.k), car = !foot && r.k !== 'service';
      const wide = /motorway|trunk|primary|secondary/.test(r.k) ? 6 : /tertiary/.test(r.k) ? 5 : 4;
      for (let i = 1; i < r.p.length; i++) {
        const a = node(r.p[i - 1]), b = node(r.p[i]), len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 0.5) continue;
        const add = (from, to) => { const e = { a: from, b: to, len, k: r.k, dx: (to.x - from.x) / len, dz: (to.z - from.z) / len, lane: r.o ? 1.5 : wide / 2 }; return e; };
        const w = add(a, b); w.side = foot ? 0 : wide + 1.6;
        if (!/motorway|trunk/.test(r.k)) { this.walk.push(w); this.grid.insert(w, Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z)); }
        if (car) {
          const back = add(b, a);
          a.out.push(w); this.edges.push(w); a.any.push(w); b.any.push(back); // emergency vehicles ignore one-ways
          if (!r.o) { b.out.push(back); this.edges.push(back); }
        }
      }
    }
    this.rate(data.traffic);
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
