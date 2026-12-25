"""Minimal GEDCOM 5.5 reader: the individuals, families and events the map needs."""
import html
import re
from collections import defaultdict

LINE = re.compile(r"\s*(\d+) (@[^@]+@ )?(\S+) ?(.*)")


class Tree:
    def __init__(self, text):
        self.people, self.families = {}, {}
        record = event = None
        for line in text.splitlines():
            m = LINE.match(line)
            if not m:
                continue
            level, xref, tag, value = int(m[1]), (m[2] or "").strip(), m[3], m[4].strip()
            if level == 0:
                record, event = defaultdict(list), None
                if tag == "INDI":
                    self.people[xref] = record
                elif tag == "FAM":
                    self.families[xref] = record
            elif record is None:
                continue
            elif level == 1:
                event = {"value": value}
                record[tag].append(event)
            elif level == 2 and tag in ("DATE", "PLAC") and event is not None:
                event[tag] = value

    @classmethod
    def read(cls, path):
        with open(path, encoding="utf-8-sig", errors="replace") as f:
            return cls(f.read())

    def first(self, person, tag, key):
        """The first non-missing `key` among the person's `tag` events, or ''."""
        return next((e[key] for e in self.people[person].get(tag, []) if key in e), "")

    def name(self, person):
        raw = self.first(person, "NAME", "value")
        return re.sub(r"\s+", " ", html.unescape(raw).replace("/", " ")).strip() or "Okänd"

    def sex(self, person):
        return self.first(person, "SEX", "value")

    def year(self, person, tag):
        return year(self.first(person, tag, "DATE"))

    def parents(self, person):
        """Father then mother, from the first family the person is a child in."""
        found = []
        for link in self.people[person].get("FAMC", [])[:1]:
            family = self.families.get(link["value"], {})
            for role in ("HUSB", "WIFE"):
                found += [e["value"] for e in family.get(role, []) if e["value"] in self.people]
        return found

    def own_families(self, person):
        return [self.families.get(e["value"], {}) for e in self.people[person].get("FAMS", [])]

    def generations(self, root):
        """{person: generations back from root}, breadth first; the shortest path wins."""
        if root not in self.people:
            raise KeyError(f"no person {root} in the file")
        found, queue = {root: 0}, [root]
        for person in queue:
            for parent in self.parents(person):
                if parent not in found:
                    found[parent] = found[person] + 1
                    queue.append(parent)
        return found


def year(date):
    m = re.search(r"\b(1\d{3}|20\d\d)\b", date)
    return int(m[1]) if m else None


_WORDS = (("BET ABT ", "mellan ca "), ("BET ", "mellan "), (" AND ", " och "), ("ABT ", "ca "),
          ("BEF ", "före "), ("AFT ", "efter "), ("FROM ", "från "), (" TO ", " till "))
_MONTHS = dict(zip("JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(),
                   "jan feb mar apr maj jun jul aug sep okt nov dec".split()))


def swedish_date(date):
    for old, new in _WORDS:
        date = date.replace(old, new)
    return re.sub(r"\b[A-Z]{3}\b", lambda m: _MONTHS.get(m[0], m[0]), date)
