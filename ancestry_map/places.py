"""Turn the place names of a family tree into coordinates.

A place is found in this order: an override from the config, a region, then a farm
near its parish (OpenStreetMap answers, then GeoNames), then the parish centre.
"""
import json
import math
import os
import re
import time
import urllib.parse
import urllib.request

FARM, PARISH, REGION = 0, 1, 2  # precision, as the page reads it

_NOISE = re.compile(
    r"\b(gård|hammare|hammar|hammarebruk|bruk|bruks|s\.?|södra|norra|nedre|övre|lilla|stora|västra"
    r"|vestra|östergård|övergård|nordgård|norrgård|boställe.*|mellangård|sn|\d+[:\d]*|nr|ö)\b")
_OSM_CLASSES = {"place", "boundary", "landuse", "building", "historic", "railway"}


def normalise(name):
    return re.sub(r"[^a-zåäö]", "", _NOISE.sub("", name.lower().replace("ø", "ö")))


def distance_km(a, b):
    return math.hypot((a[0] - b[0]) * 111.2,
                      (a[1] - b[1]) * 111.2 * math.cos(math.radians(a[0])))


def read_geonames(path):
    """[(normalised name, lat, lon)] for the populated places, areas and spots in a GeoNames dump."""
    rows = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            r = line.split("\t")
            if r[6] and r[6] in "PLST":
                rows.append((normalise(r[1]), float(r[4]), float(r[5])))
    return rows


class Nominatim:
    """OpenStreetMap lookups, cached on disk. Sends nothing unless `online` is set."""

    def __init__(self, cache_path, online=False, country="se"):
        self.path, self.online, self.country, self.cache = cache_path, online, country, {}
        if cache_path and os.path.exists(cache_path):
            with open(cache_path, encoding="utf-8") as f:
                self.cache = json.load(f)

    def __call__(self, farm, parish):
        key = f"{farm}|{parish['key']}"
        if key not in self.cache and self.online:
            self.cache[key] = self._ask(farm, parish)
            if self.path:
                os.makedirs(os.path.dirname(self.path) or ".", exist_ok=True)
                with open(self.path, "w", encoding="utf-8") as f:
                    json.dump(self.cache, f, ensure_ascii=False)
            time.sleep(1.1)  # the service allows one request a second
        return [(normalise(name.split(",")[0]), lat, lon)
                for lat, lon, name, kind, _ in self.cache.get(key, []) if kind in _OSM_CLASSES]

    def _ask(self, farm, parish):
        lat, lon = parish["lat"], parish["lon"]
        query = urllib.parse.urlencode({
            "q": farm, "format": "json", "limit": 10, "countrycodes": self.country, "bounded": 1,
            "viewbox": f"{lon - .3},{lat + .15},{lon + .3},{lat - .15}"})
        request = urllib.request.Request("https://nominatim.openstreetmap.org/search?" + query,
                                         headers={"User-Agent": "ancestry-map/1.0"})
        with urllib.request.urlopen(request, timeout=30) as answer:
            return [(float(x["lat"]), float(x["lon"]), x["display_name"], x["class"], x["type"])
                    for x in json.load(answer)]


class Gazetteer:
    def __init__(self, config, geonames=(), osm=lambda farm, parish: []):
        self.parishes = config.get("parishes", [])
        self.by_key = {p["key"]: p for p in self.parishes}
        self.regions = config.get("regions", {})
        self.ignore = set(config.get("ignore", []))
        self.aliases = config.get("farm_aliases", {})
        self.bare = config.get("bare_farms", {})
        self.overrides = config.get("overrides", [])
        self.geonames, self.osm = geonames, osm

    def find(self, place):
        """{'lat', 'lon', 'label', 'precision', 'guess'} or None when it cannot be placed."""
        rule = next((r for r in self.overrides if re.search(r["match"], place, re.I)), None)
        found = self._override(rule, place) if rule else self._locate(place)
        if not found:
            return None
        guess = place in self.bare or bool(rule and rule.get("guess"))
        return dict(found, guess=guess)

    def _override(self, rule, place):
        if rule.get("skip"):
            return None
        if "lat" in rule:
            return _point(rule["lat"], rule["lon"], rule["label"], rule.get("precision", FARM))
        if "parish" in rule:
            parish = self.by_key[rule["parish"]]
            found = self._farm(rule["farm"], parish) if "farm" in rule else _centre(parish)
        else:
            found = self._locate(rule.get("place", place))
        return dict(found, label=rule["label"]) if found and "label" in rule else found

    def _locate(self, place):
        if place in self.regions:
            r = self.regions[place]
            return _point(r["lat"], r["lon"], r["label"], REGION)
        if place in self.ignore:
            return None
        if place in self.bare:
            name = place.split("?")[0].strip()
            return self._farm(self.aliases.get(name, name), self.by_key[self.bare[place]])
        parish = next((p for p in self.parishes if re.search(p["match"], place, re.I)), None)
        if not parish:
            return None
        return self._farm(self._farm_name(place, parish), parish)

    def _farm_name(self, place, parish):
        """The part before the first comma, less the parish's own name."""
        first = re.split(r",|\(", place)[0].strip()
        own = parish["match"].replace("^", "").replace("\\b", "")
        first = re.sub(rf"\b({own})\w*\b.*", "", first, flags=re.I).strip(" ,?")
        return self.aliases.get(first, first)

    def _farm(self, farm, parish):
        wanted = normalise(farm)
        if parish.get("town") or wanted in ("", "socken", "kyrka", "förs"):
            return _centre(parish)
        centre, radius = (parish["lat"], parish["lon"]), parish.get("radius_km", 13)
        for source in (self.osm(farm, parish), self.geonames):
            hits = sorted((distance_km(centre, (lat, lon)), lat, lon)
                          for name, lat, lon in source if name == wanted)
            if hits:
                if hits[0][0] < radius:
                    return _point(hits[0][1], hits[0][2], f"{farm}, {parish['label']}", FARM)
                break
        return _centre(parish)


def _point(lat, lon, label, precision):
    return {"lat": lat, "lon": lon, "label": label, "precision": precision}


def _centre(parish):
    return _point(parish["lat"], parish["lon"], parish["label"], PARISH)
