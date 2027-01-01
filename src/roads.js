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
        const add = (from, to) => { const e = { a: from, b: to, len, dx: (to.x - from.x) / len, dz: (to.z - from.z) / len, lane: r.o ? 1.5 : wide / 2 }; return e; };
        const w = add(a, b); w.side = foot ? 0 : wide + 1.6;
        if (!/motorway|trunk/.test(r.k)) { this.walk.push(w); this.grid.insert(w, Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z)); }
        if (car) {
          const back = add(b, a);
          a.out.push(w); this.edges.push(w); a.any.push(w); b.any.push(back); // emergency vehicles ignore one-ways
          if (!r.o) { b.out.push(back); this.edges.push(back); }
        }
      }
    }
  }
  // Random edge at a distance between min and max from (x,z)
  near(list, x, z, min, max) {
    for (let i = 0; i < 60; i++) {
      const e = pick(list), d = Math.hypot(e.a.x - x, e.a.z - z);
      if (d >= min && d <= max) return e;
    }
    return null;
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
