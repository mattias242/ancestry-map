"""Make the offline background map from Natural Earth, GeoNames and OpenStreetMap coastlines."""
import argparse
import json
import math
import os

from shapely import STRtree
from shapely.geometry import LineString, Point, box, mapping, shape
from shapely.ops import polygonize, unary_union

DEFAULT_BOUNDS = [2.5, 48.5, 25, 67]  # west, south, east, north
LOCAL_NAMES = {"Gothenburg": "Göteborg"}  # where GeoNames uses the English name


def _load(folder, name):
    with open(os.path.join(folder, name), encoding="utf-8") as f:
        return json.load(f)


def _shapes(folder, name):
    return [shape(f["geometry"]) for f in _load(folder, name)["features"]]


def _round(coords, digits):
    if isinstance(coords[0], (int, float)):
        return [round(v, digits) for v in coords]
    return [_round(c, digits) for c in coords]


def _geojson(geometry, digits):
    if geometry.is_empty:
        return {"type": "GeometryCollection", "geometries": []}
    m = mapping(geometry)
    return {"type": m["type"], "coordinates": _round(m["coordinates"], digits)}


def _line_parts(geometry):
    return [g for g in getattr(geometry, "geoms", [geometry])
            if g.geom_type == "LineString" and g.length > 0]


def land_from_coastline(lines, area):
    """Land polygons inside `area`. OpenStreetMap draws coastlines with land on the left."""
    clipped = [part for line in lines for part in _line_parts(line.intersection(area))]
    polygons = list(polygonize(unary_union(clipped + [area.exterior])))
    index, land, sea = STRtree(polygons), set(), set()
    for line in clipped:
        points = list(line.coords)
        for k in {0, max(0, len(points) // 2 - 1)}:
            (x1, y1), (x2, y2) = points[k][:2], points[k + 1][:2]
            length = math.hypot(x2 - x1, y2 - y1)
            if not length:
                continue
            step = min(1e-6, length / 10) / length
            for side, group in ((1, land), (-1, sea)):
                probe = Point((x1 + x2) / 2 - side * (y2 - y1) * step,
                              (y1 + y2) / 2 + side * (x2 - x1) * step)
                group.update(int(i) for i in index.query(probe, predicate="within"))
    return [polygons[i] for i in sorted(land - sea)]


def towns(path, bounds, detail=None):
    rows = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            r = line.split("\t")
            if r[6] != "P" or r[7] == "PPLX":
                continue
            lat, lon, population = float(r[4]), float(r[5]), int(r[14] or 0)
            inside = detail is not None and detail.contains(Point(lon, lat))
            if bounds.contains(Point(lon, lat)) and population >= (500 if inside else 4000):
                rows.append([LOCAL_NAMES.get(r[1], r[1]), round(lat, 3), round(lon, 3), population])
    return rows


def build(folder, config):
    bounds = box(*config.get("bounds", DEFAULT_BOUNDS))
    detail = box(*config["detail"]) if config.get("detail") else None
    land = unary_union([g.buffer(0).intersection(bounds) for g in _shapes(folder, "ne_10m_land.geojson")])
    detailed = unary_union([])
    if detail:
        ways = [e for e in _load(folder, "coast.json")["elements"]
                if e.get("type") == "way" and len(e["geometry"]) > 1]
        lines = [LineString([(p["lon"], p["lat"]) for p in w["geometry"]]) for w in ways]
        detailed = unary_union([p.simplify(.00025) for p in land_from_coastline(lines, detail)
                                if p.area > 1.2e-6])
        land = land.difference(detail)
    lakes = [g.buffer(0) for name in ("ne_10m_lakes.geojson", "ne_10m_lakes_europe.geojson")
             for g in _shapes(folder, name)]
    lakes = unary_union([g for g in lakes if g.area > .0004 and g.intersects(bounds)])
    borders = [g.intersection(bounds)
               for g in _shapes(folder, "ne_10m_admin_0_boundary_lines_land.geojson")]
    borders = unary_union([g.simplify(.01) for g in borders if not g.is_empty])
    names = [t for country in config.get("countries", ["SE"])
             for t in towns(os.path.join(folder, f"{country}.txt"), bounds, detail)]
    return {"land": _geojson(land.simplify(.004), 3), "det": _geojson(detailed, 4),
            "lakes": _geojson(lakes.intersection(bounds).simplify(.003), 3),
            "borders": _geojson(borders, 2), "towns": names + config.get("extra_towns", [])}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", help="JSON file; only its 'basemap' part is read")
    parser.add_argument("--sources", default="sources")
    parser.add_argument("--out", default="cache/basemap.json")
    args = parser.parse_args()
    config = {}
    if args.config:
        with open(args.config, encoding="utf-8") as f:
            config = json.load(f).get("basemap", {})
    result = build(args.sources, config)
    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{args.out}: {os.path.getsize(args.out) // 1024} kB, {len(result['towns'])} towns")


if __name__ == "__main__":
    main()
