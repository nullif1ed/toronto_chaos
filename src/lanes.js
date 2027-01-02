// A smooth driving line through a chain of road edges. Vehicles follow it by
// distance, so they turn through corners and can never orbit a waypoint.
export class Path {
  constructor(lane = 0.5) { this.pts = []; this.length = 0; this.stops = []; this.last = null; this.lane = lane; this.i = 0; }
  offsetOf(e) { return e.oneway ? (e.width >= 10 ? (this.lane - 0.5) * e.width * 0.5 : 0) : e.width / 4; }
  push(x, z) {
    const p = this.pts.at(-1);
    if (p) { const d = Math.hypot(x - p.x, z - p.z); if (d < 0.05) return; this.length += d; }
    this.pts.push({ x, z, s: this.length });
  }
  add(e) {
    const o = this.offsetOf(e), trim = Math.min(e.len * 0.45, Math.max(5, e.width * 0.6));
    // right-hand traffic: offset to the driver's right
    const at = d => [e.a.x + e.dx * d - e.dz * o, e.a.z + e.dz * d + e.dx * o];
    const start = at(trim), end = at(e.len - trim);
    if (this.last) { // curve from the previous lane into this one
      const p = this.pts.at(-1), prev = this.last;
      const den = prev.dx * e.dz - prev.dz * e.dx;
      let cx = (p.x + start[0]) / 2, cz = (p.z + start[1]) / 2;
      if (Math.abs(den) > 0.2) {
        const t = ((start[0] - p.x) * e.dz - (start[1] - p.z) * e.dx) / den;
        const x = p.x + prev.dx * t, z = p.z + prev.dz * t, span = Math.hypot(start[0] - p.x, start[1] - p.z);
        if (Math.hypot(x - cx, z - cz) < span) { cx = x; cz = z; }
      }
      const x0 = p.x, z0 = p.z, n = Math.max(2, Math.ceil((Math.hypot(cx - x0, cz - z0) + Math.hypot(start[0] - cx, start[1] - cz)) / 1.2));
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t;
        this.push(u * u * x0 + 2 * u * t * cx + t * t * start[0], u * u * z0 + 2 * u * t * cz + t * t * start[1]);
      }
    } else this.push(...start);
    this.push(...end);
    if (e.b.signal) this.stops.push({ s: this.length - Math.max(0, e.width * 0.35), signal: e.b.signal, dx: e.dx, dz: e.dz });
    this.last = e;
  }
  // Position and direction at distance s
  at(s) {
    const p = this.pts;
    if (p.length < 2) return { x: p[0]?.x || 0, z: p[0]?.z || 0, tx: 0, tz: 1 };
    let i = Math.min(Math.max(this.i, 1), p.length - 1);
    while (i > 1 && p[i - 1].s > s) i--;
    while (i < p.length - 1 && p[i].s < s) i++;
    this.i = i;
    const a = p[i - 1], b = p[i], len = b.s - a.s || 1, t = (s - a.s) / len, tx = (b.x - a.x) / len, tz = (b.z - a.z) / len;
    return { x: a.x + tx * len * t, z: a.z + tz * len * t, tx, tz };
  }
  trim(s) {
    let n = 0;
    while (n < this.pts.length - 2 && this.pts[n + 1].s < s - 8) n++;
    if (n) { this.pts.splice(0, n); this.i = Math.max(1, this.i - n); }
    while (this.stops.length && this.stops[0].s < s - 1) this.stops.shift();
  }
}
