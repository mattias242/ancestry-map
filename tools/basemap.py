"""Make web/data/basemap.json, the background map. Run tools.gazetteer first: the town names come from it."""
import argparse
import json
import math
import os

from shapely import STRtree
from shapely.geometry import LineString, Point, box, mapping, shape
from shapely.ops import polygonize, unary_union

# west, south, east, north
NORDIC = [2.5, 48.5, 32, 71.5]  # drawn from the 1:10 million data
BOHUSLAN = [11.1, 57.75, 12.1, 58.45]  # drawn from OpenStreetMap's coastline, if sources/coast.json is there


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


def _merge(shapes, area, tolerance, smallest=0.0):
    parts = [g if g.is_valid else g.buffer(0) for g in shapes]
    parts = [g.intersection(area) for g in parts if g.area >= smallest and g.intersects(area)]
    return unary_union(parts).simplify(tolerance)


def _borders(folder, name, area, tolerance):
    lines = [g.intersection(area) for g in _shapes(folder, name)]
    return unary_union([g.simplify(tolerance) for g in lines if not g.is_empty])


def towns(sweden, world):
    """[name, lat, lon, population] for the labels: Swedish towns and the large cities elsewhere."""
    return [[t[0], t[1], t[2], t[5]] for t in sweden["towns"]] + \
        [[c[0], c[1], c[2], c[5]] for c in world["cities"] if c[5] >= 100000 or (c[3] in ("NO", "DK", "FI") and c[5] >= 20000)]


def build(folder, data):
    nordic, detail = box(*NORDIC), None
    elsewhere = box(-180, -60, 180, 84).difference(nordic)
    detailed = unary_union([])
    if os.path.exists(os.path.join(folder, "coast.json")):
        detail = box(*BOHUSLAN)
        ways = [e for e in _load(folder, "coast.json")["elements"]
                if e.get("type") == "way" and len(e["geometry"]) > 1]
        lines = [LineString([(p["lon"], p["lat"]) for p in w["geometry"]]) for w in ways]
        detailed = unary_union([p.simplify(.00025) for p in land_from_coastline(lines, detail)
                                if p.area > 1.2e-6])
    land = _merge(_shapes(folder, "ne_10m_land.geojson"), nordic.difference(detail) if detail else nordic, .006)
    lakes = _shapes(folder, "ne_10m_lakes.geojson") + _shapes(folder, "ne_10m_lakes_europe.geojson")
    return {
        "land": _geojson(land, 3),
        "det": _geojson(detailed, 4),
        "lakes": _geojson(_merge(lakes, nordic, .004, .0006), 3),
        "borders": _geojson(_borders(folder, "ne_10m_admin_0_boundary_lines_land.geojson", nordic, .01), 2),
        "world": _geojson(_merge(_shapes(folder, "ne_50m_land.geojson"), elsewhere, .05, .02), 2),
        "worldLakes": _geojson(_merge(_shapes(folder, "ne_50m_lakes.geojson"), elsewhere, .05, .3), 2),
        "worldBorders": _geojson(_borders(folder, "ne_50m_admin_0_boundary_lines_land.geojson", elsewhere, .05), 2),
        "towns": towns(_load(data, "sweden.json"), _load(data, "world.json"))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", default="sources")
    parser.add_argument("--data", default="web/data", help="where the gazetteer is, and the map is written")
    args = parser.parse_args()
    path = os.path.join(args.data, "basemap.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(build(args.sources, args.data), f, ensure_ascii=False, separators=(",", ":"))
    print(f"{path}: {os.path.getsize(path) // 1024} kB")


if __name__ == "__main__":
    main()
