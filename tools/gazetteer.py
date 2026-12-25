"""Make web/data/sweden.json and web/data/world.json, the place names the page looks places up in."""
import argparse
import json
import os

# County letters by the first two digits of the municipality code; three counties were merged later.
_LETTERS = {"01": "AB", "03": "C", "04": "D", "05": "E", "06": "F", "07": "G", "08": "H", "09": "I",
            "10": "K", "12": "M", "13": "N", "14": "R", "17": "S", "18": "T", "19": "U", "20": "W",
            "21": "X", "22": "Y", "23": "Z", "24": "AC", "25": "BD"}
_OLD_COUNTIES = {
    "L": "1214 1256 1257 1272 1273 1275 1276 1277 1278 1290 1291 1292 1293",
    "O": "1401 1402 1407 1415 1419 1421 1427 1430 1435 1480 1481 1482 1484 1485 1486",
    "P": "1438 1439 1440 1441 1442 1443 1452 1460 1461 1462 1463 1465 1466 1487 1488 1489 1490 1491 1492"}
_BY_MUNICIPALITY = {code: letter for letter, codes in _OLD_COUNTIES.items() for code in codes.split()}
_ESTATES = {"FRM", "FRMS", "EST", "ML", "MLSW", "HSE", "MNS", "MN", "FY", "CSTL", "PAL"}
_ISLANDS = {"ISL", "PEN", "PT"}
LOCAL_NAMES = {"Gothenburg": "Göteborg"}


def county_letter(municipality):
    return _BY_MUNICIPALITY.get(municipality) or _LETTERS.get(municipality[:2], "")


def _spot(row):
    return [LOCAL_NAMES.get(row[1], row[1]), round(float(row[4]), 3), round(float(row[5]), 3)]


def sweden(rows):
    """parishes and towns: [name, lat, lon, county letter, municipality(, population)];
    municipalities: [name, lat, lon, code]; places: [name, lat, lon]."""
    made = {"parishes": [], "municipalities": [], "towns": [], "places": []}
    churches = {}
    for r in rows:
        kind, code, municipality = r[6], r[7], r[11]
        if code == "CH":
            churches[r[1].lower().removesuffix(" kyrka"), municipality] = _spot(r)[1:]
        elif code == "ADM4" and r[1].endswith(" socken"):
            made["parishes"].append([r[1][:-7], *_spot(r)[1:], county_letter(municipality), municipality])
        elif code == "ADM2":
            made["municipalities"].append([r[1].removesuffix(" Kommun"), *_spot(r)[1:], municipality])
        elif kind == "P" or code in _ESTATES or code in _ISLANDS:
            made["places"].append(_spot(r))
            if int(r[14] or 0) >= 2000 and code != "PPLX" and municipality:
                made["towns"].append([*_spot(r), county_letter(municipality), municipality, int(r[14])])
    for p in made["parishes"]:
        church = next((churches[n, p[4]] for n in (p[0].lower(), p[0].lower() + "s")
                       if (n, p[4]) in churches), None)
        if church:
            p[1:3] = church
    return made


def world(rows, states):
    """cities: [name, lat, lon, country, state or '', population], largest first."""
    cities = [[*_spot(r), r[8], r[10] if r[8] in ("US", "CA") else "", int(r[14] or 0)]
              for r in rows if r[8] != "SE" and r[7] != "PPLX"]
    named = {}
    for code, name, *_ in states:
        country, state = code.split(".", 1)
        if country in ("US", "CA"):
            named.setdefault(country, {})[state] = name
    return {"cities": sorted(cities, key=lambda c: -c[5]), "states": named}


def read(path):
    with open(path, encoding="utf-8") as f:
        return [line.rstrip("\n").split("\t") for line in f]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", default="sources")
    parser.add_argument("--out", default="web/data")
    args = parser.parse_args()
    source = lambda name: read(os.path.join(args.sources, name))
    for name, made in (("sweden", sweden(source("SE.txt"))),
                       ("world", world(source("cities15000.txt"), source("admin1CodesASCII.txt")))):
        path = os.path.join(args.out, name + ".json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(made, f, ensure_ascii=False, separators=(",", ":"))
        print(path, os.path.getsize(path) // 1024, "kB", {k: len(v) for k, v in made.items()})


if __name__ == "__main__":
    main()
