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


def example_data():
    tree, config, gazetteer = example()
    return people.build(tree, "@I1@", gazetteer, config, this_year=2026)


class ReadingTheTree(unittest.TestCase):
    """Feature: Reading the family tree"""

    def test_generations(self):
        """Scenario: Ancestors are counted in generations from the starting person"""
        # Given the invented family
        tree, _, _ = example()
        # When the ancestors of the youngest are looked up
        generations = tree.generations("@I1@")
        # Then parents are one step back and grandparents two, and a father's sibling is left out
        self.assertEqual(generations, {"@I1@": 0, "@I2@": 1, "@I3@": 1, "@I4@": 2, "@I5@": 2})

    def test_loop(self):
        """Scenario: A person entered as their own parent does not hang the program"""
        # Given a tree with a loop
        tree = Tree("0 @A@ INDI\n1 FAMC @F@\n0 @F@ FAM\n1 HUSB @A@\n")
        # When the ancestors are looked up
        generations = tree.generations("@A@")
        # Then the person is counted once
        self.assertEqual(generations, {"@A@": 0})

    def test_dates(self):
        """Scenario: Dates are shown in Swedish"""
        # Given a GEDCOM date range
        date = "BET 3 MAY 1898 AND 1900"
        # When it is translated
        shown = swedish_date(date)
        # Then both the words and the month are Swedish
        self.assertEqual(shown, "mellan 3 maj 1898 och 1900")


class FindingPlaces(unittest.TestCase):
    """Feature: Finding places on the map"""

    def setUp(self):
        # Given the example's parishes and a gazetteer with two farms called Tällberg
        self.gazetteer = example()[2]

    def test_farm(self):
        """Scenario: A farm is found near the parish it is written with"""
        # When a farm is written with its parish
        found = self.gazetteer.find("Tällberg, Leksand")
        # Then the farm in that parish is chosen, with an exact position
        self.assertEqual((found["lat"], found["precision"], found["guess"]), (60.82, FARM, False))

    def test_unknown_farm(self):
        """Scenario: An unknown farm is placed at the parish centre"""
        # When the farm is not in any source
        found = self.gazetteer.find("Ingenstans, Leksand")
        # Then the place is approximate
        self.assertEqual((found["label"], found["precision"]), ("Leksand, Dalarna", PARISH))

    def test_bare_farm(self):
        """Scenario: A farm written without a parish is marked as interpreted"""
        # When only the farm's name is written
        found = self.gazetteer.find("Tällberg")
        # Then it is placed, but marked as a guess
        self.assertEqual((found["lat"], found["guess"]), (60.82, True))

    def test_region(self):
        """Scenario: A province is shown as an area, not a spot"""
        # When only the province is written
        found = self.gazetteer.find("Dalarna, Sverige")
        # Then the precision is that of a region
        self.assertEqual(found["precision"], REGION)

    def test_override(self):
        """Scenario: A rule in the config decides the place"""
        # When a place matches an override
        found = self.gazetteer.find("Gamla gruvan")
        # Then the override's place is used
        self.assertEqual(found["label"], "Falu gruva, Falun")

    def test_unknown_place(self):
        """Scenario: An unknown place is not guessed"""
        # When nothing matches
        found = self.gazetteer.find("Okända byn")
        # Then it has no position
        self.assertIsNone(found)


class DescribingLives(unittest.TestCase):
    """Feature: Describing the ancestors' lives"""

    def test_ancestors(self):
        """Scenario: Every ancestor is included and linked to their parents"""
        # Given the invented family
        # When the page's data is built
        data = example_data()
        # Then all five are there, and the starting person points to both parents
        self.assertEqual([p[0] for p in data["p"]],
                         ["Exempel Påhittad", "Far Påhittad", "Mor Uppdiktad",
                          "Farfar Påhittad", "Farmor Hittepå"])
        self.assertEqual(data["p"][0][5], [1, 2])

    def test_missing_places(self):
        """Scenario: Places that could not be found are reported"""
        # Given a grandmother born in an unknown village
        # When the page's data is built
        data = example_data()
        # Then the village is listed together with her
        self.assertEqual(data["u"], [("Okända byn", [4])])

    def test_possibly_living_child(self):
        """Scenario: A child outside the direct line who may be alive is not named"""
        # Given grandparents with one child in the direct line and one born in 1990
        # When the page's data is built
        text = json.dumps(example_data(), ensure_ascii=False)
        # Then only the child in the direct line is named
        self.assertIn("barn fött här: Far Påhittad", text)
        self.assertNotIn("Levande", text)


class MakingThePage(unittest.TestCase):
    """Feature: Making the page"""

    def test_hostile_text(self):
        """Scenario: Text in the tree cannot run as code"""
        # Given a name and a title that contain HTML
        data = example_data()
        data["p"][0][0] = "</script><script>alert(1)</script>/*BASE*/"
        data["m"]["title"] = "<b>x"
        # When the page is made
        html = page.render(data, {"towns": []})
        # Then neither is left as HTML
        self.assertNotIn("alert(1)</script>", html)
        self.assertIn("<title>&lt;b&gt;x</title>", html)


class DrawingTheCoast(unittest.TestCase):
    """Feature: Drawing the coastline"""

    def test_land_side(self):
        """Scenario: Land is on the left of the coastline"""
        # Given a coastline drawn northwards through a square
        coast = LineString([(1, -1), (1, 3)])
        # When land is worked out
        land = basemap.land_from_coastline([coast], box(0, 0, 2, 2))
        # Then only the western half is land
        self.assertEqual([p.contains(Point(.5, 1)) for p in land], [True])


if __name__ == "__main__":
    unittest.main()
