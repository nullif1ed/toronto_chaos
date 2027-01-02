// Downloads city centres from OpenStreetMap and writes data/<city>.json.
// Usage: node tools/fetch-osm.mjs [city ...]   (data (c) OpenStreetMap contributors, ODbL)
// Run fetch-traffic.mjs afterwards.
import { readFileSync, writeFileSync } from 'node:fs';

// bbox: [south, west, north, east]. spawns: [label, OSM name pattern, fallback lat, fallback lon]
const CITIES = {
  toronto: { bbox: [43.6360, -79.4010, 43.6630, -79.3640], spawns: [
    ['Union Station', /^Union Station$/, 43.6453, -79.3806], ['CN Tower', /^CN Tower$/, 43.6426, -79.3871], ['Rogers Centre', /^Rogers Centre$/, 43.6414, -79.3894],
    ['City Hall / Nathan Phillips Square', /^Nathan Phillips Square$/, 43.6525, -79.3835], ['Yonge & Dundas (Sankofa Square)', /^(Sankofa|Yonge.Dundas) Square$/, 43.6561, -79.3802],
    ['Scotiabank Arena', /^Scotiabank Arena$/, 43.6435, -79.3791], ['St. Lawrence Market', /^St\.? Lawrence Market/, 43.6487, -79.3716]] },
  vancouver: { bbox: [49.2730, -123.1350, 49.2930, -123.1020], spawns: [
    ['Canada Place', /^Canada Place$/, 49.2888, -123.1111], ['Waterfront Station', /^Waterfront( Station)?$/, 49.2857, -123.1115], ['Vancouver Art Gallery', /^Vancouver Art Gallery$/, 49.2830, -123.1207],
    ['BC Place', /^BC Place/, 49.2767, -123.1119], ['Rogers Arena', /^Rogers Arena$/, 49.2778, -123.1089], ['Victory Square', /^Victory Square/, 49.2822, -123.1105]] },
  montreal: { bbox: [45.4930, -73.5820, 45.5130, -73.5500], spawns: [
    ['Place Ville Marie', /^(1 )?Place Ville.Marie$/, 45.5017, -73.5686], ['Centre Bell', /^Centre Bell$/, 45.4960, -73.5693], ['Place des Arts', /^Place des Arts$/, 45.5080, -73.5668],
    ['Notre-Dame Basilica', /^Basilique Notre-Dame/, 45.5045, -73.5561], ['Square Dorchester', /^Square Dorchester$/, 45.4994, -73.5708], ['Complexe Desjardins', /^Complexe Desjardins$/, 45.5075, -73.5640]] },
  ottawa: { bbox: [45.4130, -75.7120, 45.4330, -75.6860], spawns: [
    ['Parliament Hill', /^(Parliament Hill|Centre Block)/, 45.4236, -75.7009], ['National War Memorial', /^National War Memorial$/, 45.4236, -75.6955], ['Château Laurier', /Château Laurier/, 45.4255, -75.6950],
    ['ByWard Market', /^ByWard Market( Building)?$/, 45.4275, -75.6920], ['Rideau Centre', /Rideau Centre$/, 45.4251, -75.6919], ['Supreme Court', /^Supreme Court of Canada/, 45.4219, -75.7054]] },
  newyork: { bbox: [40.7010, -74.0200, 40.7220, -73.9960], spawns: [
    ['One World Trade Center', /^One World Trade Center$/, 40.7127, -74.0134], ['Wall Street / Stock Exchange', /^New York Stock Exchange/, 40.7069, -74.0113], ['City Hall', /^(New York )?City Hall$/, 40.7128, -74.0060],
    ['Battery Park', /^(The )?Battery( Park)?$/, 40.7033, -74.0170], ['Trinity Church', /^Trinity Church/, 40.7081, -74.0122], ['Brooklyn Bridge approach', /^Brooklyn Bridge$/, 40.7115, -74.0040]] },
  chicago: { bbox: [41.8700, -87.6400, 41.8930, -87.6140], spawns: [
    ['Willis Tower', /^Willis Tower$/, 41.8789, -87.6352], ['Millennium Park / Cloud Gate', /^Cloud Gate$/, 41.8827, -87.6233], ['Art Institute', /^(The )?Art Institute of Chicago$/, 41.8796, -87.6237],
    ['Daley Plaza', /^(Richard J\. )?Daley Plaza$/, 41.8839, -87.6301], ['Chicago Theatre', /^Chicago Theatre$/, 41.8855, -87.6275], ['DuSable Bridge', /^DuSable Bridge$/, 41.8887, -87.6244]] },
};
const hosts = ['https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

async function overpass(city, query) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const h = hosts[attempt % hosts.length];
    try {
      const r = await fetch(h, { method: 'POST', body: new URLSearchParams({ data: query }),
        headers: { 'User-Agent': 'city-chaos-game/1.0' }, signal: AbortSignal.timeout(200000) });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      if (j.remark) throw new Error(j.remark);
      return j.elements;
    } catch (e) { console.error(city, h, e.message); await new Promise(res => setTimeout(res, 8000)); }
  }
  throw new Error(`no Overpass server answered for ${city}`);
}

const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const area = p => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return Math.abs(a / 2); };
const inside = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++)
  if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const centroid = p => p.reduce((a, q) => [a[0] + q[0] / p.length, a[1] + q[1] / p.length], [0, 0]);
const same = (a, b) => a[0] === b[0] && a[1] === b[1];

// Multipolygon members are often split into many ways; join them end to end into closed rings.
function stitch(ways) {
  const open = ways.map(w => [...w]), rings = [];
  while (open.length) {
    const r = open.shift();
    for (let grew = true; grew && !same(r[0], r.at(-1));) {
      grew = false;
      for (let i = 0; i < open.length; i++) {
        const w = open[i];
        if (same(w[0], r.at(-1))) r.push(...w.slice(1));
        else if (same(w.at(-1), r.at(-1))) r.push(...w.slice(0, -1).reverse());
        else continue;
        open.splice(i, 1); grew = true; break;
      }
    }
    if (r.length > 3 && same(r[0], r.at(-1))) rings.push(r.slice(0, -1));
  }
  return rings;
}

async function build(city) {
  const { bbox: [S, W, N, E], spawns } = CITIES[city];
  const LAT0 = (S + N) / 2, LON0 = (W + E) / 2, MX = 111320 * Math.cos(LAT0 * Math.PI / 180), MZ = 110950;
  // x = east, z = south, metres from the box centre
  const xz = (lat, lon) => [Math.round((lon - LON0) * MX * 10) / 10, Math.round((LAT0 - lat) * MZ * 10) / 10];
  const line = g => g.filter(Boolean).map(p => xz(p.lat, p.lon));
  const b = `${S},${W},${N},${E}`;
  const elements = await overpass(city, `[out:json][timeout:180];(
 way["building"](${b}); relation["building"](${b}); way["building:part"](${b});
 way["highway"](${b}); way["railway"="rail"](${b});
 way["leisure"~"park|garden"](${b}); relation["leisure"~"park|garden"](${b});
 way["natural"="water"](${b}); relation["natural"="water"](${b}); way["natural"="coastline"](${b}); way["natural"="tree_row"](${b});
 node["highway"~"^(bus_stop|traffic_signals|street_lamp)$"](${b}); node["amenity"~"^(bench|shelter|waste_basket)$"](${b}); node["natural"="tree"](${b});
);out body geom qt;`);
  const named = await overpass(city, `[out:json][timeout:120];(${spawns.map(s => `nwr["name"~"${s[1].source.replace(/\\/g, '\\\\')}"](${S - 0.002},${W - 0.002},${N + 0.002},${E + 0.002});`).join('')});out tags center qt;`);

  const columns = [], outlines = [], parts = [], roads = [], rails = [], railBridges = [], parks = [], water = [], shore = [];
  const points = { stops: [], signals: [], lamps: [], benches: [], shelters: [], bins: [], trees: [] };
  for (const el of elements) {
    const t = el.tags || {};
    if (el.type === 'node') {
      const key = { bus_stop: 'stops', traffic_signals: 'signals', street_lamp: 'lamps' }[t.highway]
        || { bench: 'benches', shelter: 'shelters', waste_basket: 'bins' }[t.amenity] || (t.natural === 'tree' ? 'trees' : null);
      if (key) points[key].push(xz(el.lat, el.lon));
      continue;
    }
    if (el.type === 'way' && !el.geometry) continue;
    // outer and inner rings of this element
    let outers, inners = [];
    if (el.type === 'relation') {
      const role = r => stitch((el.members || []).filter(m => m.type === 'way' && m.geometry && (m.role || 'outer') === r).map(m => line(m.geometry)));
      outers = role('outer'); inners = role('inner');
    }
    // free-standing columns, such as a station's colonnade
    if (t['building:part'] === 'column' && el.type === 'way') {
      const ring = line(el.geometry), [x, z] = centroid(ring.slice(0, -1));
      const r = ring.slice(0, -1).reduce((s, q) => s + Math.hypot(q[0] - x, q[1] - z), 0) / (ring.length - 1);
      columns.push([Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(Math.max(0.35, Math.min(2, r)) * 100) / 100, num(t.height) ?? 12, num(t.min_height) ?? 0]);
      continue;
    }
    if (t.building || t['building:part']) {
      if (el.type === 'way') outers = stitch([line(el.geometry)]);
      if (t.location === 'underground' || num(t.layer) < 0 || t.building === 'roof' || t['building:part'] === 'roof') continue;
      const levels = num(t['building:levels']), tagged = num(t.height);
      const h = tagged ?? (levels != null ? levels * 3.6 + 1 : 8 + (el.id % 5) * 2);
      for (const p of outers) {
        if (p.length < 3 || area(p) < 25) continue;
        const holes = inners.filter(q => area(q) > 30 && inside(...centroid(q), p));
        const o = { p, holes: holes.length ? holes : undefined, h: Math.round(h * 10) / 10, est: tagged == null && levels == null ? 1 : undefined, n: t.name || undefined, t: t.building || 'part',
          b: num(t.min_height) ?? (num(t['building:min_level']) != null ? num(t['building:min_level']) * 3.6 : undefined), m: t['building:material'] || undefined, c: t['building:colour'] || undefined, rc: t['roof:colour'] || undefined,
          r: t['roof:shape'] && t['roof:shape'] !== 'flat' ? t['roof:shape'] : undefined, rh: num(t['roof:height']) ?? undefined,
          x: tagged == null ? 1 : undefined, part: t['building:part'] && !t.building ? 1 : undefined };
        (t['building:part'] && !t.building ? parts : outlines).push(o);
      }
    } else if (t.highway) {
      // enclosed walkways are usually tagged indoor, but a bridge is one we can see
      const bridge = t.bridge && t.bridge !== 'no', enclosed = t.indoor === 'yes' || t.covered === 'yes';
      if ((t.tunnel && t.tunnel !== 'no') || num(t.layer) < 0 || num(t.level) < 0 || t.area === 'yes' || (enclosed && !bridge)) continue;
      if (!/^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|pedestrian|footway|living_street)(_link)?$/.test(t.highway)) continue;
      const lanes = num(t.lanes), width = num(t.width) ?? (lanes ? lanes * 3.3 : undefined);
      roads.push({ p: line(el.geometry), k: t.highway.replace('_link', ''), n: t.name, o: t.oneway === 'yes' ? 1 : t.oneway === '-1' ? -1 : undefined,
        w: width && width > 2 && width < 35 ? Math.round(width * 10) / 10 : undefined, br: bridge ? num(t.layer) ?? 1 : undefined, cov: bridge && enclosed ? 1 : undefined });
    } else if (t.railway) { if (!t.tunnel && !(num(t.layer) < 0)) (t.bridge && t.bridge !== 'no' ? railBridges : rails).push(line(el.geometry)); }
    else if (t.leisure) parks.push(...(el.type === 'way' ? stitch([line(el.geometry)]) : outers));
    else if (t.natural === 'water') water.push(...(el.type === 'way' ? stitch([line(el.geometry)]) : outers));
    else if (t.natural === 'coastline') shore.push(line(el.geometry));
    else if (t.natural === 'tree_row') {
      const l = line(el.geometry);
      for (let i = 1; i < l.length; i++) for (let s = 0, len = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); s < len; s += 8)
        points.trees.push([l[i - 1][0] + (l[i][0] - l[i - 1][0]) * s / len, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * s / len]);
    }
  }
  // Every building:part is drawn. The outline is drawn as well unless the parts
  // already fill it, so towers on a wide podium (Toronto City Hall) survive.
  const buildings = [], used = new Set();
  for (const o of outlines) {
    const mine = parts.filter(q => !used.has(q) && inside(...centroid(q.p), o.p));
    for (const q of mine) { used.add(q); buildings.push({ ...q, n: q.n || o.n, t: o.t }); }
    if (mine.reduce((s, q) => s + area(q.p), 0) > area(o.p) * 0.6) continue;
    // an outline's height is that of its tallest part, so keep only the podium under the parts
    if (mine.length && o.h >= Math.max(...mine.map(q => q.h)) * 0.9) {
      const bases = mine.map(q => q.b).filter(b => b > 2);
      o.h = bases.length ? Math.min(...bases) : Math.min(12, ...mine.map(q => q.h));
      delete o.x;
    }
    buildings.push(o);
  }
  for (const q of parts) if (!used.has(q)) buildings.push(q);
  const half = [Math.round((E - W) / 2 * MX), Math.round((N - S) / 2 * MZ)];
  // Closed shoreline rings are islands or ponds. Open shorelines are flood filled:
  // the water side of them is filled in.
  const closed = l => l.length > 3 && same(l[0], l.at(-1));
  const wet = [...water, ...flood(shore.filter(l => !closed(l)), half)];
  const spots = spawns.map(([label, pattern, lat, lon]) => {
    const hit = named.find(el => pattern.test(el.tags?.name || '') && (el.center || el.lat));
    const [x, z] = hit ? xz(hit.center?.lat ?? hit.lat, hit.center?.lon ?? hit.lon) : xz(lat, lon);
    return { n: label, x: Math.max(-half[0] + 20, Math.min(half[0] - 20, x)), z: Math.max(-half[1] + 20, Math.min(half[1] - 20, z)), found: hit ? 1 : 0 };
  });
  // --water-only refreshes the water of an existing file and leaves its fused buildings alone
  const file = new URL(`../data/${city}.json`, import.meta.url);
  if (process.env.WATER_ONLY) return writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file)), water: wet }));
  const out = { attribution: '© OpenStreetMap contributors (ODbL)', bbox: { s: S, w: W, n: N, e: E }, origin: [LAT0, LON0], half,
    spawns: spots, buildings, columns, roads, rails, railBridges, parks, water: wet, ...points };
  writeFileSync(file, JSON.stringify(out));
  console.log(city, JSON.stringify({ buildings: buildings.length, estimatedHeight: buildings.filter(x => x.est).length, holes: buildings.filter(x => x.holes).length,
    roads: roads.length, ...Object.fromEntries(Object.entries(points).map(([k, v]) => [k, v.length])), spawnsFromOSM: spots.filter(s => s.found).length + '/' + spots.length }));
}

// OSM draws coastlines with the water on the right of the way. Each area fenced off by them
// is water or land by which side of the shore mostly faces it.
function flood(lines, half) {
  if (!lines.length) return [];
  const C = 6, HX = half[0] + 120, HZ = half[1] + 120, nx = Math.ceil(HX * 2 / C), nz = Math.ceil(HZ * 2 / C);
  const grid = new Int32Array(nx * nz); // -1 = shore, otherwise the area's number
  const cell = (x, z) => { const i = Math.floor((x + HX) / C), j = Math.floor((z + HZ) / C); return i >= 0 && j >= 0 && i < nx && j < nz ? j * nx + i : -1; };
  const along = visit => { for (const l of lines) for (let k = 1; k < l.length; k++) {
    const [ax, az] = l[k - 1], [bx, bz] = l[k], len = Math.hypot(bx - ax, bz - az), steps = Math.ceil(len / 2) + 1;
    for (let t = 0; t <= steps; t++) visit(ax + (bx - ax) * t / steps, az + (bz - az) * t / steps, (bx - ax) / (len || 1), (bz - az) / (len || 1));
  } };
  along((x, z) => { const c = cell(x, z); if (c >= 0) grid[c] = -1; });
  let areas = 0;
  for (let s = 0; s < grid.length; s++) {
    if (grid[s]) continue;
    const id = ++areas, stack = [s];
    const add = c => { if (!grid[c]) { grid[c] = id; stack.push(c); } };
    grid[s] = id;
    while (stack.length) {
      const c = stack.pop(), i = c % nx;
      if (i > 0) add(c - 1); if (i < nx - 1) add(c + 1); if (c >= nx) add(c - nx); if (c < nx * (nz - 1)) add(c + nx);
    }
  }
  // x is east and z is south, so the right of heading (dx, dz) is (-dz, dx)
  const vote = new Int32Array(areas + 1);
  along((x, z, dx, dz) => {
    for (const side of [1, -1]) { const c = cell(x - dz * side * 9, z + dx * side * 9); if (c >= 0 && grid[c] > 0) vote[grid[c]] += side; }
  });
  const wet = c => grid[c] > 0 && vote[grid[c]] > 0;
  const rects = [], open = new Map();
  for (let j = 0; j <= nz; j++) {
    const runs = new Set();
    for (let i = 0; j < nz && i < nx; i++) if (wet(j * nx + i)) { let e = i; while (e < nx && wet(j * nx + e)) e++; runs.add(`${i},${e}`); i = e; }
    for (const [k, j0] of open) if (!runs.has(k)) {
      const [a, b] = k.split(',').map(Number), x0 = a * C - HX, x1 = b * C - HX, z0 = j0 * C - HZ, z1 = j * C - HZ;
      rects.push([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]); open.delete(k);
    }
    for (const k of runs) if (!open.has(k)) open.set(k, j);
  }
  return rects;
}

for (const city of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CITIES)) {
  try { await build(city); } catch (e) { console.error(city, 'FAILED', e.message); }
}
