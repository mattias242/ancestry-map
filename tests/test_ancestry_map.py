import json
import unittest
from pathlib import Path

from shapely.geometry import LineString, Point, box

from ancestry_map import basemap, page, people
from ancestry_map.gedcom import Tree, swedish_date
from ancestry_map.places import FARM, PARISH, REGION, Gazetteer

EXAMPLES = Path(__file__).parent.parent / "examples"
GEONAMES = [("tällberg", 60.82, 15.0), ("östnor", 61.03, 14.5), ("tällberg", 57.0, 13.0)]


def example():
    config = json.loads((EXAMPLES / "example.json").read_text(encoding="utf-8"))
    return Tree.read(EXAMPLES / "example.gedcom.txt"), config, Gazetteer(config, GEONAMES)


class Gedcom(unittest.TestCase):
    def test_generations_are_counted_from_the_root(self):
        tree, _, _ = example()
        self.assertEqual(tree.generations("@I1@"),
                         {"@I1@": 0, "@I2@": 1, "@I3@": 1, "@I4@": 2, "@I5@": 2})

    def test_a_loop_in_the_file_does_not_hang(self):
        tree = Tree("0 @A@ INDI\n1 FAMC @F@\n0 @F@ FAM\n1 HUSB @A@\n")
        self.assertEqual(tree.generations("@A@"), {"@A@": 0})

    def test_dates_are_shown_in_swedish(self):
        self.assertEqual(swedish_date("BET 3 MAY 1898 AND 1900"), "mellan 3 maj 1898 och 1900")


class Places(unittest.TestCase):
    def setUp(self):
        self.gazetteer = example()[2]

    def test_a_farm_is_found_near_its_parish(self):
        found = self.gazetteer.find("Tällberg, Leksand")
        self.assertEqual((found["lat"], found["precision"], found["guess"]), (60.82, FARM, False))

    def test_an_unknown_farm_falls_back_to_the_parish_centre(self):
        self.assertEqual(self.gazetteer.find("Ingenstans, Leksand")["precision"], PARISH)

    def test_a_farm_without_parish_is_marked_as_a_guess(self):
        self.assertTrue(self.gazetteer.find("Tällberg")["guess"])

    def test_region_override_and_unknown(self):
        self.assertEqual(self.gazetteer.find("Dalarna, Sverige")["precision"], REGION)
        self.assertEqual(self.gazetteer.find("Gamla gruvan")["label"], "Falu gruva, Falun")
        self.assertIsNone(self.gazetteer.find("Okända byn"))


class Data(unittest.TestCase):
    def setUp(self):
        tree, config, gazetteer = example()
        self.data = people.build(tree, "@I1@", gazetteer, config, this_year=2026)

    def test_every_ancestor_is_there_with_links_to_the_parents(self):
        self.assertEqual([p[0] for p in self.data["p"]],
                         ["Exempel Påhittad", "Far Påhittad", "Mor Uppdiktad", "Farfar Påhittad", "Farmor Hittepå"])
        self.assertEqual(self.data["p"][0][5], [1, 2])
        self.assertEqual(self.data["u"], [("Okända byn", [4])])

    def test_a_child_who_may_be_alive_is_not_named(self):
        text = json.dumps(self.data, ensure_ascii=False)
        self.assertIn("barn fött här: Far Påhittad", text)
        self.assertNotIn("Levande", text)

    def test_text_in_the_tree_cannot_break_out_of_the_page(self):
        self.data["p"][0][0] = "</script><script>alert(1)</script>/*BASE*/"
        self.data["m"]["title"] = "<b>x"
        html = page.render(self.data, {"towns": []})
        self.assertNotIn("alert(1)</script>", html)
        self.assertIn("<title>&lt;b>x</title>".replace("b>", "b&gt;"), html)


class Coastline(unittest.TestCase):
    def test_land_is_on_the_left_of_the_line(self):
        land = basemap.land_from_coastline([LineString([(1, -1), (1, 3)])], box(0, 0, 2, 2))
        self.assertEqual([p.contains(Point(.5, 1)) for p in land], [True])


if __name__ == "__main__":
    unittest.main()
