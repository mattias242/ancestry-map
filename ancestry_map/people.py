"""Build the page's data: every direct ancestor with the places in their life."""
import datetime
from collections import defaultdict

from .gedcom import swedish_date
from .places import FARM, REGION

BORN, LIVED, MARRIED, DIED, CHILD_BORN = range(5)  # event kinds, as the page reads them
_KIND = {"BIRT": (BORN, "född"), "CHR": (BORN, "döpt"), "BAPM": (BORN, "döpt"),
         "DEAT": (DIED, "död"), "BURI": (DIED, "begravd")}


class _Locations:
    """Places that share a label or, for farms, a spot become one location."""

    def __init__(self):
        self.rows, self.index = [], {}

    def add(self, found):
        key = label = found["label"]
        if found["precision"] == FARM:
            key = (round(found["lat"], 2), round(found["lon"], 2), label.split(",")[0])
        if key not in self.index:
            self.index[key] = len(self.rows)
            self.rows.append([round(found["lat"], 4), round(found["lon"], 4), label, found["precision"]])
        return self.index[key]


def build(tree, root, gazetteer, config=None, this_year=None):
    config = config or {}
    notes = config.get("notes", {})
    marriage_notes = set(config.get("marriage_in_events", []))
    # A child outside the direct line may be alive: only name those born over 110 years ago.
    cutoff = (this_year or datetime.date.today().year) - 110
    generation = tree.generations(root)
    number = {person: n for n, person in enumerate(generation)}
    locations, missing = _Locations(), defaultdict(list)

    def place(events, person, kind, text, date, name):
        found = gazetteer.find(name)
        if not found:
            missing[name].append(number[person])
            return
        event = [kind, locations.add(found), text, swedish_date(date), name, int(found["guess"])]
        if event not in events:
            events.append(event)

    def own_events(person):
        events = []
        for tag, entries in tree.people[person].items():
            for e in entries:
                if not e.get("PLAC"):
                    continue
                if tag in _KIND:
                    kind, text = _KIND[tag]
                elif person in marriage_notes:
                    kind, text = MARRIED, "vigd"
                elif tag == "OCCU":
                    kind, text = LIVED, f"verksam ({e['value'].split(' - ')[0]})"
                else:
                    kind, text = LIVED, "bosatt"
                place(events, person, kind, text, e.get("DATE", ""), e["PLAC"])
        for name in notes.get(person, []):
            place(events, person, LIVED, "bosatt/verksam enligt yrke eller anteckning", "", name)
        for family in tree.own_families(person):
            for e in family.get("MARR", []):
                if e.get("PLAC"):
                    place(events, person, MARRIED, "vigd", e.get("DATE", ""), e["PLAC"])
        return events

    def children_events(person, events):
        """Where the children were born: a hint of where the parent lived, not proof."""
        born = defaultdict(list)
        children = {e["value"] for f in tree.own_families(person) for e in f.get("CHIL", [])}
        for child in children & tree.people.keys():
            name, birth = tree.first(child, "BIRT", "PLAC"), tree.year(child, "BIRT")
            if not name or not (child in generation or (birth and birth < cutoff)):
                continue
            found = gazetteer.find(name)
            if found and found["precision"] != REGION:
                born[locations.add(found)].append((birth or 9999, tree.name(child), name))
        lived = {e[1] for e in events if e[0] == LIVED}
        for location, rows in born.items():
            if location in lived:
                continue
            rows.sort()
            years = [str(y) for y, _, _ in rows if y < 9999]
            text = "barn fött här: " + ", ".join(n for _, n, _ in rows[:4])
            events.append([CHILD_BORN, location, text + (" m.fl." if len(rows) > 4 else ""),
                           "–".join(dict.fromkeys([years[0], years[-1]])) if years else "",
                           rows[0][2], 0])

    grandparents = [g for p in tree.parents(root) for g in tree.parents(p)]
    lines = [set(tree.generations(g)) for g in grandparents]
    people = []
    for person, back in generation.items():
        events = own_events(person)
        if back > 1:
            children_events(person, events)
        people.append([tree.name(person), back,
                       tree.year(person, "BIRT") or 0, tree.year(person, "DEAT") or 0,
                       [n for n, line in enumerate(lines) if person in line],
                       [number[p] for p in tree.parents(person)], events, tree.sex(person)])
    return {"p": people, "l": locations.rows, "b": [tree.name(g) for g in grandparents],
            "u": sorted(missing.items()),
            "m": {"title": config.get("title", "Anor på kartan"), "view": config.get("view")}}
