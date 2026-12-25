"""python3 -m ancestry_map tree.ged --config tree.local.json"""
import argparse
import json
import os
import sys

from . import page, people
from .gedcom import Tree
from .places import Gazetteer, Nominatim, read_geonames


def main():
    parser = argparse.ArgumentParser(prog="ancestry_map", description="Draw a family tree on a map.")
    parser.add_argument("gedcom")
    parser.add_argument("--config", required=True)
    parser.add_argument("--root", help="GEDCOM id of the person to start from (default: 'root' in the config)")
    parser.add_argument("--sources", default="sources")
    parser.add_argument("--basemap", default="cache/basemap.json")
    parser.add_argument("--osm-cache", default="cache/nominatim.json")
    parser.add_argument("--online", action="store_true",
                        help="look farms up at OpenStreetMap's Nominatim (sends place names, nothing else)")
    parser.add_argument("--out", default="out/map.html")
    args = parser.parse_args()

    with open(args.config, encoding="utf-8") as f:
        config = json.load(f)
    root = args.root or config.get("root")
    if not root:
        sys.exit("Give --root, or 'root' in the config.")
    if not os.path.exists(args.basemap):
        sys.exit(f"{args.basemap} is missing. Run: python3 -m ancestry_map.basemap --config {args.config}")
    geonames = []
    for country in config.get("basemap", {}).get("countries", ["SE"]):
        geonames += read_geonames(os.path.join(args.sources, f"{country}.txt"))
    tree = Tree.read(args.gedcom)
    if root not in tree.people:
        sys.exit(f"No person {root} in {args.gedcom}.")
    data = people.build(tree, root, Gazetteer(config, geonames, Nominatim(args.osm_cache, args.online)), config)
    with open(args.basemap, encoding="utf-8") as f:
        text = page.render(data, json.load(f))
    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(text)
    placed = sum(1 for p in data["p"] if p[6])
    print(f"{args.out}: {placed} of {len(data['p'])} people placed, {len(data['l'])} locations")
    for name, who in data["u"]:
        print(f"  not placed: {name!r} ({len(who)})")


if __name__ == "__main__":
    main()
