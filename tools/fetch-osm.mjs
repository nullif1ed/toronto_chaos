// Downloads city centres from OpenStreetMap and writes data/<city>.json.
// Usage: node tools/fetch-osm.mjs [city ...]   (data (c) OpenStreetMap contributors, ODbL)
import { writeFileSync } from 'node:fs';

const CITIES = { // [south, west, north, east]
  toronto: [43.6385, -79.3945, 43.6545, -79.3745],
  vancouver: [49.2780, -123.1260, 49.2920, -123.1060],
  montreal: [45.4950, -73.5790, 45.5100, -73.5550],
  ottawa: [45.4160, -75.7090, 45.4300, -75.6890],
  newyork: [40.7020, -74.0190, 40.7160, -74.0010],
  chicago: [41.8750, -87.6360, 41.8890, -87.6170],
};
for (const city of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CITIES)) await build(city);

async function build(city) {
const [S, W, N, E] = CITIES[city];
const BBOX = { s: S, w: W, n: N, e: E };
const LAT0 = (BBOX.s + BBOX.n) / 2, LON0 = (BBOX.w + BBOX.e) / 2;
const MX = 111320 * Math.cos(LAT0 * Math.PI / 180), MZ = 110950;
// x = east, z = south, metres from the box centre
const proj = p => [Math.round((p.lon - LON0) * MX * 10) / 10, Math.round((LAT0 - p.lat) * MZ * 10) / 10];
const b = `${BBOX.s},${BBOX.w},${BBOX.n},${BBOX.e}`;
const query = `[out:json][timeout:180];(
 way["building"](${b}); relation["building"](${b}); way["building:part"](${b});
 way["highway"](${b}); way["railway"="rail"](${b});
 way["leisure"~"park|garden"](${b}); way["natural"="water"](${b}); way["natural"="coastline"](${b});
 node["highway"="bus_stop"](${b});
);out tags geom;
rel["natural"="water"](${b})->.w; way(r.w)(${b}); out tags geom qt;`;

const hosts = ['https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
let json;
for (let attempt = 0; attempt < 9 && !json; attempt++) {
  const h = hosts[attempt % hosts.length];
  try {
    const r = await fetch(h, { method: 'POST', body: new URLSearchParams({ data: query }),
      headers: { 'User-Agent': 'toronto-chaos-game/1.0' }, signal: AbortSignal.timeout(150000) });
    if (!r.ok) throw new Error(r.status);
    const j = await r.json();
    if (j.remark) throw new Error(j.remark);
    json = j;
  } catch (e) { console.error(city, h, e.message); await new Promise(res => setTimeout(res, 8000)); }
}
if (!json) { console.error('FAILED', city); return; }

const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const heightOf = (t, id) => num(t.height) ?? (num(t['building:levels']) != null
  ? num(t['building:levels']) * 3.6 + 1 : 9 + (id % 5) * 2.5);
const area = p => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return Math.abs(a / 2); };
const inside = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++)
  if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const centroid = p => p.reduce((a, q) => [a[0] + q[0] / p.length, a[1] + q[1] / p.length], [0, 0]);
const ring = g => { const p = g.map(proj); const f = p[0], l = p[p.length - 1]; if (f[0] === l[0] && f[1] === l[1]) p.pop(); return p; };

const seen = new Set(), outlines = [], parts = [], roads = [], rails = [], parks = [], water = [], shore = [], stops = [];
for (const el of json.elements) {
  const t = el.tags || {};
  // The second output block holds the untagged member ways that form the lake shore.
  const key = el.type + el.id;
  if (seen.has(key)) { continue; }
  seen.add(key);
  if (el.type === 'node') { stops.push(proj(el)); continue; }
  const geoms = el.type === 'way' ? [el.geometry] : (el.members || []).filter(m => m.role === 'outer').map(m => m.geometry);
  for (const g of geoms) {
    if (!g || g.length < 2) continue;
    if (t.building || t['building:part']) {
      const p = ring(g);
      if (p.length < 3 || area(p) < 25 || t.location === 'underground' || num(t.layer) < 0) continue;
      if (t.building === 'roof' || t['building:part'] === 'roof') continue;
      const o = { p, h: Math.round(heightOf(t, el.id) * 10) / 10, n: t.name || undefined,
        t: t.building || 'part',
        b: num(t.min_height) ?? (num(t['building:min_level']) != null ? num(t['building:min_level']) * 3.6 : undefined), m: t['building:material'] || undefined };
      (t['building:part'] && !t.building ? parts : outlines).push(o);
    } else if (t.highway) {
      if (t.tunnel || t.indoor || num(t.layer) < 0 || t.area === 'yes') continue;
      if (/^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|pedestrian|footway|living_street|motorway_link|trunk_link)/.test(t.highway))
        roads.push({ p: g.map(proj), k: t.highway, n: t.name, o: t.oneway === 'yes' ? 1 : undefined, br: t.bridge ? 1 : undefined });
    } else if (t.railway) { if (!t.tunnel) rails.push(g.map(proj)); }
    else if (t.leisure) parks.push(ring(g));
    else if (t.natural === 'water') water.push(g.map(proj));
    else shore.push(g.map(proj));
  }
}
// Where an outline is detailed by building:part ways, use the parts for a truer skyline.
const buildings = [];
const used = new Set();
for (const o of outlines) {
  const mine = parts.filter(q => { const c = centroid(q.p); return inside(c[0], c[1], o.p); });
  if (mine.reduce((s, q) => s + area(q.p), 0) > area(o.p) * 0.6) {
    for (const q of mine) if (!used.has(q)) { used.add(q); buildings.push({ ...q, n: q.n || o.n, t: o.t }); }
  } else buildings.push(o);
}
// Closed rings are ponds. Open shorelines (lakes, rivers, sea) are flood filled:
// ground that cannot be reached from any building without crossing a shore is water.
const closed = l => l.length > 3 && l[0][0] === l.at(-1)[0] && l[0][1] === l.at(-1)[1];
const ponds = [...water, ...shore].filter(closed).map(l => l.slice(0, -1));
const half = [Math.round((E - W) / 2 * MX), Math.round((N - S) / 2 * MZ)];
const wet = [...ponds, ...flood(shore.filter(l => !closed(l)))];
const out = { attribution: '© OpenStreetMap contributors (ODbL)', bbox: BBOX, origin: [LAT0, LON0], half, buildings, roads, rails, parks, water: wet, stops };
writeFileSync(new URL(`../data/${city}.json`, import.meta.url), JSON.stringify(out));
console.log(city, { stops: stops.length, buildings: buildings.length, roads: roads.length, water: wet.length });

function flood(lines) {
  if (!lines.length) return [];
  const C = 6, HX = half[0] + 120, HZ = half[1] + 120, nx = Math.ceil(HX * 2 / C), nz = Math.ceil(HZ * 2 / C);
  const grid = new Uint8Array(nx * nz); // 1 = shore, 2 = land
  const cell = (x, z) => { const i = Math.floor((x + HX) / C), j = Math.floor((z + HZ) / C); return i >= 0 && j >= 0 && i < nx && j < nz ? j * nx + i : -1; };
  for (const l of lines) for (let k = 1; k < l.length; k++) {
    const [ax, az] = l[k - 1], [bx, bz] = l[k], steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 2) + 1;
    for (let t = 0; t <= steps; t++) { const c = cell(ax + (bx - ax) * t / steps, az + (bz - az) * t / steps); if (c >= 0) grid[c] = 1; }
  }
  const stack = [];
  const seed = c => { if (c >= 0 && !grid[c]) { grid[c] = 2; stack.push(c); } };
  for (const o of buildings) seed(cell(...centroid(o.p)));
  while (stack.length) {
    const c = stack.pop(), i = c % nx;
    if (i > 0) seed(c - 1); if (i < nx - 1) seed(c + 1); if (c >= nx) seed(c - nx); if (c < nx * (nz - 1)) seed(c + nx);
  }
  // merge water cells into rectangles
  const rects = [], open = new Map();
  for (let j = 0; j <= nz; j++) {
    const runs = new Set();
    for (let i = 0; j < nz && i < nx; i++) if (!grid[j * nx + i]) { let e = i; while (e < nx && !grid[j * nx + e]) e++; runs.add(`${i},${e}`); i = e; }
    for (const [k, j0] of open) if (!runs.has(k)) {
      const [a, b] = k.split(',').map(Number), x0 = a * C - HX, x1 = b * C - HX, z0 = j0 * C - HZ, z1 = j * C - HZ;
      rects.push([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]); open.delete(k);
    }
    for (const k of runs) if (!open.has(k)) open.set(k, j);
  }
  return rects;
}
}
