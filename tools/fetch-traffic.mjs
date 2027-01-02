// Adds open-data traffic counts to data/<city>.json so busy streets are busy in game.
// Usage: node tools/fetch-traffic.mjs [city ...]   (run after fetch-osm.mjs)
// Ottawa and Vancouver publish no usable vehicle volumes that we found; the game
// estimates them from road class instead.
import { readFileSync, writeFileSync } from 'node:fs';

const get = async url => {
  const r = await fetch(url, { headers: { 'User-Agent': 'toronto-chaos-game/1.0' }, signal: AbortSignal.timeout(600000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
};
function csv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  const head = rows.shift();
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
// New York publishes State Plane Long Island feet (EPSG:2263); invert the Lambert projection.
function statePlane(x, y) {
  const a = 6378137, e = 0.0818191910428, ft = 0.3048006096, rad = Math.PI / 180;
  const p1 = 40.666666667 * rad, p2 = 41.033333333 * rad, p0 = 40.166666667 * rad, l0 = -74 * rad, x0 = 300000;
  const m = p => Math.cos(p) / Math.sqrt(1 - (e * Math.sin(p)) ** 2);
  const t = p => Math.tan(Math.PI / 4 - p / 2) / ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2);
  const n = Math.log(m(p1) / m(p2)) / Math.log(t(p1) / t(p2)), F = m(p1) / (n * t(p1) ** n), r0 = a * F * t(p0) ** n;
  const dx = x * ft - x0, dy = r0 - y * ft, tp = (Math.hypot(dx, dy) / (a * F)) ** (1 / n);
  let lat = Math.PI / 2 - 2 * Math.atan(tp);
  for (let i = 0; i < 6; i++) lat = Math.PI / 2 - 2 * Math.atan(tp * ((1 - e * Math.sin(lat)) / (1 + e * Math.sin(lat))) ** (e / 2));
  return [lat / rad, (Math.atan2(dx, dy) / n + l0) / rad];
}

// Each source returns [{lat, lon, cars, people?}]
const SOURCES = {
  toronto: {
    credit: 'City of Toronto turning movement counts (Open Government Licence – Toronto)',
    load: async () => csv(await get('https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/811c4c10-7e5d-4c76-8d42-dab4e31c8265/resource/d5999173-dd33-4156-a5c7-bbbf2d2763b8/download/tmc_most_recent_summary_data.csv'))
      .filter(r => r.latest_count_date > '2015').map(r => ({ lat: +r.latitude, lon: +r.longitude, cars: +r.total_vehicle, people: +r.total_pedestrian })),
  },
  montreal: {
    credit: 'Ville de Montréal, comptages des véhicules, cyclistes et piétons (CC BY 4.0)',
    load: async () => {
      const days = new Map();
      for (const r of csv(await get('https://donnees.montreal.ca/dataset/584de76b-13b9-47ea-af12-0c37b8eb5de5/resource/c34e0f58-8615-488b-92c2-46a518057be9/download/comptages_vehicules_cyclistes_pietons_2023_2025.csv'))) {
        const k = r.Id_Intersection + ' ' + r.Date;
        if (!days.has(k)) days.set(k, { id: r.Id_Intersection, lat: +r.Latitude, lon: +r.Longitude, cars: 0, people: 0 });
        const d = days.get(k), kind = r.Description_Code_Banque || '';
        const moves = ['NBLT', 'NBT', 'NBRT', 'SBLT', 'SBT', 'SBRT', 'EBLT', 'EBT', 'EBRT', 'WBLT', 'WBT', 'WBRT'].reduce((s, c) => s + (+r[c] || 0), 0);
        if (/pi[eé]ton/i.test(kind)) d.people += moves + ['Approche_Nord', 'Approche_Sud', 'Approche_Est', 'Approche_Ouest'].reduce((s, c) => s + (+r[c] || 0), 0);
        else if (!/v[eé]lo/i.test(kind)) d.cars += moves;
      }
      return [...new Map([...days.values()].map(d => [d.id, d])).values()];
    },
  },
  newyork: {
    credit: 'NYC DOT automated traffic volume counts (NYC Open Data)',
    load: async () => {
      const q = new URLSearchParams({ $select: 'segmentid, wktgeom, avg(vol) as v', $where: "boro='Manhattan' AND yr>'2014'", $group: 'segmentid, wktgeom', $limit: '20000' });
      return JSON.parse(await get(`https://data.cityofnewyork.us/resource/7ym2-wayt.json?${q}`)).map(r => {
        const [x, y] = r.wktgeom.match(/[\d.]+/g).map(Number), [lat, lon] = statePlane(x, y);
        return { lat, lon, cars: +r.v };
      });
    },
  },
  chicago: {
    credit: 'City of Chicago average daily traffic counts (Chicago Data Portal)',
    load: async () => {
      const q = new URLSearchParams({ $select: 'segmentid, midpointlat, midpointlon, avg(vehiclecount) as v', $group: 'segmentid, midpointlat, midpointlon', $limit: '20000' });
      return JSON.parse(await get(`https://data.cityofchicago.org/resource/gc7y-n4xa.json?${q}`)).map(r => ({ lat: +r.midpointlat, lon: +r.midpointlon, cars: +r.v }));
    },
  },
};

for (const city of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SOURCES)) {
  try {
    const file = new URL(`../data/${city}.json`, import.meta.url), data = JSON.parse(readFileSync(file));
    const [lat0, lon0] = data.origin, mx = 111320 * Math.cos(lat0 * Math.PI / 180), mz = 110950;
    const points = (await SOURCES[city].load())
      .map(r => [Math.round((r.lon - lon0) * mx), Math.round((lat0 - r.lat) * mz), Math.round(r.cars || 0), Math.round(r.people || 0)])
      .filter(([x, z, c, p]) => Math.abs(x) < data.half[0] + 100 && Math.abs(z) < data.half[1] + 100 && (c || p));
    data.traffic = { credit: SOURCES[city].credit, points };
    writeFileSync(file, JSON.stringify(data));
    console.log(city, points.length, 'count sites, e.g.', points.slice(0, 2));
  } catch (e) { console.error(city, 'FAILED', e.message); }
}
