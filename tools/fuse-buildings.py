#!/usr/bin/env python3
"""Improves building shapes and heights in data/<city>.json with other open data.

  LiDAR          Natural Resources Canada HRDEM 1 m surface and terrain models (Canadian cities)
                 USGS 3DEP point clouds (New York, Chicago)
  Footprints     Overture Maps buildings (all cities)
  City data      Toronto 3D Massing, New York Building Footprints, Chicago Building Footprints

Run once, after fetch-osm.mjs and before fetch-traffic.mjs:
  pip install numpy scipy shapely pyproj rasterio pyshp overturemaps 'laspy[lazrs]'
  python3 tools/fuse-buildings.py [city ...]
Downloads are cached in tools/.cache/.
"""
import io, json, math, pathlib, subprocess, sys, time, urllib.parse, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import laspy, rasterio, shapefile
from pyproj import Transformer
from rasterio.features import rasterize, shapes
from rasterio.transform import Affine
from rasterio.windows import from_bounds
from scipy import ndimage
from shapely.geometry import LineString, Polygon, box, shape
from shapely.geometry.polygon import orient
from shapely.ops import unary_union
from shapely.strtree import STRtree

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / 'tools' / '.cache'
CANADA = {'toronto', 'vancouver', 'montreal', 'ottawa'}
HRDEM = 'https://datacube.services.geo.ca/stac/api/search'
MASSING = ('https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/387b2e3b-2a76-4199-8b3b-0b7d22e2ec10/resource/'
           '41b2075d-1aad-4b17-9f61-7bf2de404cd8/download/3dmassingshapefile_2026_wgs84.zip')
FLOOR = 3.6
# USGS point clouds, and the octree depth that gives about one point spacing per metre
EPT = {'newyork': ('NY_NewYorkCity', 8), 'chicago': ('USGS_LPC_IL_4County_Cook_2017_LAS_2019', 10)}


def fetch(url, data=None, headers=None):
    req = urllib.request.Request(url, data=data, headers={'User-Agent': 'city-chaos-game/1.0', **(headers or {})})
    with urllib.request.urlopen(req, timeout=600) as r:
        return r.read()


class City:
    def __init__(self, name):
        self.name = name
        self.path = ROOT / 'data' / f'{name}.json'
        self.data = json.loads(self.path.read_text())
        self.lat0, self.lon0 = self.data['origin']
        self.mx, self.mz = 111320 * math.cos(math.radians(self.lat0)), 110950
        self.hx, self.hz = self.data['half']
        self.bbox = self.data['bbox']
        # 1 m grid in game coordinates covering the map
        self.x0, self.z0 = -self.hx - 40, -self.hz - 40
        self.nx, self.nz = 2 * self.hx + 80, 2 * self.hz + 80

    def xz(self, lon, lat):
        return (lon - self.lon0) * self.mx, (self.lat0 - lat) * self.mz

    def poly(self, geom):
        """GeoJSON lon/lat geometry to game-coordinate polygons."""
        g = shape(geom)
        out = []
        for p in getattr(g, 'geoms', [g]):
            if p.geom_type != 'Polygon':
                continue
            q = Polygon([self.xz(*c[:2]) for c in p.exterior.coords]).buffer(0)
            out += [s for s in getattr(q, 'geoms', [q]) if s.area > 1]
        return out

    # ---------- LiDAR ----------
    def ndsm(self):
        """Height above ground on the game grid, or None."""
        cache = CACHE / f'{self.name}-ndsm.npy'
        if cache.exists():
            return np.load(cache)
        if self.name not in CANADA:
            out = self.from_points()
            np.save(cache, out)
            return out
        b = self.bbox
        found = json.loads(fetch(HRDEM, json.dumps({'collections': ['hrdem-mosaic-1m'], 'bbox': [b['w'], b['s'], b['e'], b['n']]}).encode(),
                                 {'Content-Type': 'application/json'}))['features']
        xs = self.x0 + np.arange(self.nx) + 0.5
        zs = self.z0 + np.arange(self.nz) + 0.5
        gx, gz = np.meshgrid(xs, zs)
        lon, lat = self.lon0 + gx / self.mx, self.lat0 - gz / self.mz
        out = np.full(gx.shape, np.nan, np.float32)
        for item in found:
            grids = []
            for kind in ('dsm', 'dtm'):
                with rasterio.open(item['assets'][kind]['href']) as src:
                    t = Transformer.from_crs(4326, src.crs, always_xy=True)
                    px, py = t.transform(lon, lat)
                    win = from_bounds(px.min() - 2, py.min() - 2, px.max() + 2, py.max() + 2, src.transform)
                    win = win.round_offsets().round_lengths()
                    a = src.read(1, window=win, boundless=True, fill_value=-32767).astype(np.float32)
                    a[a <= -32000] = np.nan
                    inv = ~src.window_transform(win)
                    col, row = inv * (px, py)
                    grids.append(a[np.clip(row.astype(int), 0, a.shape[0] - 1), np.clip(col.astype(int), 0, a.shape[1] - 1)])
            n = grids[0] - grids[1]
            out = np.where(np.isnan(out), n, out)
        CACHE.mkdir(exist_ok=True)
        np.save(cache, out)
        return out

    def from_points(self):
        """Rasterise the point cloud: highest return per metre, minus the ground under it."""
        dataset, depth = EPT[self.name]
        base = f'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/{dataset}'
        bounds = json.loads(fetch(f'{base}/ept.json'))['bounds']
        size = bounds[3] - bounds[0]
        to_merc = Transformer.from_crs(4326, 3857, always_xy=True)
        to_geo = Transformer.from_crs(3857, 4326, always_xy=True)
        b = self.bbox
        x0, y0 = to_merc.transform(b['w'] - 0.0006, b['s'] - 0.0005)
        x1, y1 = to_merc.transform(b['e'] + 0.0006, b['n'] + 0.0005)

        def touches(key):
            d, i, j, _ = map(int, key.split('-'))
            w = size / 2 ** d
            return bounds[0] + i * w < x1 and bounds[0] + (i + 1) * w > x0 and bounds[1] + j * w < y1 and bounds[1] + (j + 1) * w > y0

        nodes, pages = [], ['0-0-0-0']
        while pages:
            page = json.loads(fetch(f'{base}/ept-hierarchy/{pages.pop()}.json'))
            for key, count in page.items():
                if int(key.split('-')[0]) > depth or not touches(key):
                    continue
                if count == -1:
                    pages.append(key)
                elif count:
                    nodes.append(key)
        print(f'  {self.name}: {len(nodes)} point cloud tiles')

        def load(key):
            for attempt in range(4):
                try:
                    return laspy.read(io.BytesIO(fetch(f'{base}/ept-data/{key}.laz')))
                except Exception:
                    if attempt == 3:
                        raise
                    time.sleep(3)

        top = np.full(self.nx * self.nz, -np.inf, np.float32)
        ground = np.full(self.nx * self.nz, np.inf, np.float32)
        with ThreadPoolExecutor(12) as pool:
            for las in pool.map(load, nodes):
                x, y, z = np.asarray(las.x), np.asarray(las.y), np.asarray(las.z, np.float32)
                keep = (x > x0) & (x < x1) & (y > y0) & (y < y1)
                cls = np.asarray(las.classification)
                keep &= (cls != 7) & (cls != 18)
                lon, lat = to_geo.transform(x[keep], y[keep])
                gx, gz = self.xz(lon, lat)
                i, j = np.floor(gx - self.x0).astype(int), np.floor(gz - self.z0).astype(int)
                ok = (i >= 0) & (j >= 0) & (i < self.nx) & (j < self.nz)
                cell, z, cls = (j * self.nx + i)[ok], z[keep][ok], cls[keep][ok]
                np.maximum.at(top, cell, z)
                np.minimum.at(ground, cell[cls == 2], z[cls == 2])
        top, ground = top.reshape(self.nz, self.nx), ground.reshape(self.nz, self.nx)
        # ground is hidden under buildings: borrow the nearest measured value
        near = ndimage.distance_transform_edt(~np.isfinite(ground), return_distances=False, return_indices=True)
        ground = ground[tuple(near)]
        out = top - ground
        # fill pinholes between returns
        holes = ~np.isfinite(out)
        spread = ndimage.grey_dilation(np.where(holes, -1e9, out), size=3)
        out = np.where(holes, np.where(spread > -1e8, spread, np.nan), out)
        return out.astype(np.float32)

    def window(self, poly):
        """Grid window and inside mask for a polygon."""
        minx, minz, maxx, maxz = poly.bounds
        i0, j0 = max(0, int(minx - self.x0) - 1), max(0, int(minz - self.z0) - 1)
        i1, j1 = min(self.nx, int(maxx - self.x0) + 2), min(self.nz, int(maxz - self.z0) + 2)
        if i1 - i0 < 2 or j1 - j0 < 2:
            return None
        tf = Affine(1, 0, self.x0 + i0, 0, 1, self.z0 + j0)
        mask = rasterize([(poly, 1)], out_shape=(j1 - j0, i1 - i0), transform=tf, dtype='uint8').astype(bool)
        return (slice(j0, j1), slice(i0, i1)), mask, tf

    # ---------- other sources ----------
    def overture(self):
        cache = CACHE / f'{self.name}-overture.geojson'
        if not cache.exists():
            CACHE.mkdir(exist_ok=True)
            b = self.bbox
            subprocess.run(['overturemaps', 'download', f"--bbox={b['w']},{b['s']},{b['e']},{b['n']}", '-f', 'geojson',
                            '--type=building', '-o', str(cache)], check=True)
        for f in json.loads(cache.read_text())['features']:
            p = f['properties']
            h = p.get('height') or (p['num_floors'] * FLOOR + 1 if p.get('num_floors') else None)
            for poly in self.poly(f['geometry']):
                yield poly, h

    def socrata(self, host, dataset, field, to_height):
        cache = CACHE / f'{self.name}-city.json'
        if not cache.exists():
            b = self.bbox
            q = urllib.parse.urlencode({'$limit': 20000, '$select': f'the_geom,{field}',
                                        '$where': f"within_box(the_geom,{b['n']},{b['w']},{b['s']},{b['e']})"})
            CACHE.mkdir(exist_ok=True)
            cache.write_bytes(fetch(f'https://{host}/resource/{dataset}.json?{q}'))
        for r in json.loads(cache.read_text()):
            try:
                h = to_height(float(r[field]))
            except (KeyError, ValueError):
                h = None
            for poly in self.poly(r['the_geom']):
                yield poly, h if h and h > 2 else None

    def massing(self):
        cache = CACHE / 'toronto-massing.json'
        if not cache.exists():
            CACHE.mkdir(exist_ok=True)
            z = zipfile.ZipFile(io.BytesIO(fetch(MASSING)))
            part = {e: io.BytesIO(z.read(next(n for n in z.namelist() if n.lower().endswith(e)))) for e in ('.shp', '.shx', '.dbf')}
            r = shapefile.Reader(shp=part['.shp'], shx=part['.shx'], dbf=part['.dbf'])
            merc = lambda lat, lon: (lon * 20037508.34 / 180, math.log(math.tan((90 + lat) * math.pi / 360)) / math.pi * 20037508.34)
            b = self.bbox
            seen, out = set(), []
            for sr in r.iterShapeRecords(bbox=[*merc(b['s'], b['w']), *merc(b['n'], b['e'])]):
                key = (len(sr.shape.points), tuple(round(v) for v in sr.shape.points[0]), tuple(round(v) for v in sr.shape.bbox))
                if key in seen:
                    continue
                seen.add(key)
                ll = [(x / 20037508.34 * 180, math.degrees(2 * math.atan(math.exp(y / 20037508.34 * math.pi)) - math.pi / 2))
                      for x, y in sr.shape.points[:(list(sr.shape.parts) + [len(sr.shape.points)])[1]]]
                out.append([ll, sr.record['bldgheight']])
            cache.write_text(json.dumps(out))
        for ring, h in json.loads(cache.read_text()):
            if len(ring) > 3:
                for poly in self.poly({'type': 'Polygon', 'coordinates': [ring]}):
                    yield poly, h

    def city_data(self):
        if self.name == 'toronto':
            return self.massing()
        if self.name == 'newyork':  # roof heights in feet
            return self.socrata('data.cityofnewyork.us', '5zhs-2jue', 'height_roof', lambda v: v * 0.3048)
        if self.name == 'chicago':
            return self.socrata('data.cityofchicago.org', 'syp8-uezg', 'stories', lambda v: v * FLOOR + 1 if v > 0 else None)
        return iter(())


class Lookup:
    """Height from a second source for a footprint: the best overlapping polygon."""
    def __init__(self, items):
        self.items = list(items)
        self.tree = STRtree([p for p, _ in self.items]) if self.items else None

    def height(self, poly):
        if not self.tree:
            return None
        best, area = None, poly.area * 0.4
        for i in self.tree.query(poly):
            p, h = self.items[i]
            if not h:
                continue
            a = p.intersection(poly).area
            if a > area:
                best, area = h, a
        return best


def ring(p, tol=0.6):
    """Simplified outer ring as [x, z] pairs."""
    q = p.simplify(tol)
    if q.is_empty or q.geom_type != 'Polygon' or q.area < 20:
        return None
    return [[round(x, 1), round(z, 1)] for x, z in list(q.exterior.coords)[:-1]]


def tiers(city, grid, poly):
    """Massing of one footprint from LiDAR: [(polygon, base, top)], or None if unseen."""
    inner = poly.buffer(-1.2)
    w = city.window(inner if not inner.is_empty and inner.area > 25 else poly)
    if not w:
        return None
    sl, mask, tf = w
    h = grid[sl]
    values = h[mask]
    values = values[~np.isnan(values)]
    if values.size < 12:
        return None
    seen = values[values > 2.5]
    if seen.size < values.size * 0.45:  # built or demolished since the survey
        return None
    top = float(np.percentile(seen, 97))
    # one-dimensional k-means for the roof levels
    centres = np.percentile(seen, [15, 45, 75, 96])
    for _ in range(15):
        label = np.abs(seen[:, None] - centres[None, :]).argmin(1)
        centres = np.array([seen[label == k].mean() if (label == k).any() else centres[k] for k in range(4)])
    counts = np.bincount(np.abs(seen[:, None] - centres[None, :]).argmin(1), minlength=4)
    levels = []
    for c, n in sorted(zip(centres, counts)):
        if n < max(12, seen.size * 0.02):
            continue
        if levels and c - levels[-1][0] < max(6, levels[-1][0] * 0.18):
            m = levels[-1][1] + n
            levels[-1] = [(levels[-1][0] * levels[-1][1] + c * n) / m, m]
        else:
            levels.append([float(c), int(n)])
    if not levels:
        return None
    if len(levels) == 1 or poly.area < 150:
        return [(poly, 0, float(np.percentile(seen, 65)))]
    out = [(poly, 0, levels[0][0])]
    full = rasterize([(poly, 1)], out_shape=mask.shape, transform=tf, dtype='uint8').astype(bool)
    for (low, _), (high, _) in zip(levels, levels[1:]):
        region = full & (np.nan_to_num(h) >= (low + high) / 2)
        region = ndimage.binary_opening(region, np.ones((3, 3)))
        for geom, v in shapes(region.astype('uint8'), mask=region, transform=tf):
            p = shape(geom).simplify(1.6).intersection(poly)
            for s in getattr(p, 'geoms', [p]):
                if s.geom_type == 'Polygon' and s.area > 70:
                    out.append((s, low, high))
    if len(out) == 1:
        return [(poly, 0, min(top, float(np.percentile(seen, 65))))]
    return out


def to_poly(b):
    p = Polygon(b['p'], b.get('holes'))
    return p if p.is_valid else p.buffer(0)


def fuse(name):
    city = City(name)
    data = city.data
    if data.get('fused'):
        print(name, 'already fused; run fetch-osm.mjs first')
        return
    grid = city.ndsm()
    overture = list(city.overture())
    extra = list(city.city_data())
    lookups = [Lookup(extra), Lookup(overture)] if name in ('newyork', 'chicago') else [Lookup(overture), Lookup(extra)]
    stats = dict(lidar=0, tiers=0, added=0, filled=0, estimated=0)

    osm = data['buildings']
    polys = [to_poly(b) for b in osm]
    part_idx = [i for i, b in enumerate(osm) if b.get('part')]
    part_tree = STRtree([polys[i] for i in part_idx]) if part_idx else None

    def parts_of(i):
        if not part_tree:
            return []
        return [polys[part_idx[k]] for k in part_tree.query(polys[i]) if part_idx[k] != i and polys[i].contains(polys[part_idx[k]].representative_point())]

    out = []

    def emit(src, poly, base, top):
        """A new building record with another shape, keeping the source's tags."""
        p = ring(poly)
        if not p or top - base < 2:
            return
        rec = {k: v for k, v in src.items() if k not in ('p', 'holes', 'h', 'b', 'est', 'x')}
        rec.update(p=p, h=round(float(top), 1))
        holes = [r for r in ([[round(x, 1), round(z, 1)] for x, z in list(i.coords)[:-1]] for i in poly.interiors) if Polygon(r).area > 30]
        if holes:
            rec['holes'] = holes
        if base > 0.5:
            rec['b'] = round(float(base), 1)
            rec.pop('r', None)
        out.append(rec)

    for i, b in enumerate(osm):
        poly = polys[i]
        inside = [] if b.get('part') else parts_of(i)
        # Where only some of a building is mapped in detail, measure the rest of it.
        if inside and grid is not None and b.get('n') != 'CN Tower':
            rest = poly.difference(unary_union(inside).buffer(0.4))
            done = 0
            for piece in getattr(rest, 'geoms', [rest]):
                if piece.geom_type != 'Polygon' or piece.area < 80:
                    continue
                levels = tiers(city, grid, piece)
                if not levels:
                    continue
                src = {**b, 'g': i + 1, 'gh': round(max(t for _, _, t in levels), 1)}
                src.pop('r', None)
                before = len(out)
                for p, base, t in levels:
                    emit(src, p, base, t)
                done += len(out) - before
            if done:
                stats['lidar'] += 1
                continue
        detailed = b.get('part') or b.get('r') or b.get('b') or inside or b.get('n') == 'CN Tower'
        tagged = not b.get('est')
        levels = tiers(city, grid, poly) if grid is not None and poly.geom_type == 'Polygon' else None
        if not detailed and levels:
            top = max(t for _, _, t in levels)
            # a tag far above the survey means it was built (or topped out) afterwards
            if not (tagged and b['h'] > top * 1.35 + 6):
                before = len(out)
                # the tiers of one building share a facade
                src = {**b, 'g': i + 1, 'gh': round(top, 1)} if len(levels) > 1 else b
                for p, base, t in levels:
                    emit(src, p, base, t)
                if len(out) > before:
                    stats['lidar'] += 1
                    stats['tiers'] += len(out) - before - 1
                    continue
        if b.get('est') or (b.get('x') and not detailed and grid is None):
            h = None
            if levels:  # parts without a height of their own still get a measured one
                h = max(t for _, _, t in levels)
            else:
                for look in lookups:
                    h = look.height(poly)
                    if h:
                        break
            if h and h > (b.get('b') or 0) + 2:
                b = {**b, 'h': round(float(h), 1)}
                b.pop('est', None)
                stats['filled'] += 1
        out.append(b)

    # footprints that OpenStreetMap does not have
    covered = STRtree(polys)
    roads = [LineString(r['p']) for r in data['roads'] if r['k'] not in ('footway', 'pedestrian', 'service') and not r.get('br') and len(r['p']) > 1]
    road_tree = STRtree(roads)
    limit = box(-city.hx, -city.hz, city.hx, city.hz)
    added = []
    for poly, h in overture + (extra if name in ('newyork', 'chicago') else []):
        if poly.geom_type != 'Polygon' or not 40 < poly.area < 40000 or not limit.contains(poly):
            continue
        shrunk = poly.buffer(-1)
        if shrunk.is_empty:
            continue
        near = [polys[k] for k in covered.query(poly)] + [a for a in added if a.intersects(poly)]
        if near and unary_union(near).intersection(poly).area > poly.area * 0.15:
            continue
        if any(roads[k].intersects(shrunk) for k in road_tree.query(shrunk)):
            continue
        levels = tiers(city, grid, poly) if grid is not None else None
        if grid is not None and not levels:
            continue  # the survey sees no building there
        if not levels:
            for look in lookups:
                h = h or look.height(poly)
            levels = [(poly, 0, h or 7)]
        src = {'t': 'yes'}
        if grid is None and not h:
            src['guess'] = 1
        before = len(out)
        for p, base, t in levels:
            emit(src, p, base, t)
        if len(out) > before:
            added.append(poly)
            stats['added'] += 1

    for b in out:
        if b.pop('guess', None):
            b['est'] = 1
        b.pop('x', None)
        b.pop('part', None)
    stats['estimated'] = sum(1 for b in out if b.get('est'))
    data['buildings'] = out
    data['fused'] = 1
    used = ['OpenStreetMap contributors (ODbL)', 'Overture Maps Foundation']
    if grid is not None:
        used.append('Natural Resources Canada HRDEM (OGL Canada)' if name in CANADA else 'USGS 3D Elevation Program')
    used += {'toronto': ['City of Toronto 3D Massing'], 'newyork': ['NYC Open Data Building Footprints'],
             'chicago': ['City of Chicago Building Footprints']}.get(name, [])
    data['attribution'] = '© ' + ', '.join(used)
    city.path.write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False))
    print(name, json.dumps(stats), 'buildings', len(out))


if __name__ == '__main__':
    for n in sys.argv[1:] or ['toronto', 'vancouver', 'montreal', 'ottawa', 'newyork', 'chicago']:
        fuse(n)
