"""Run with: python3 -m unittest tools.test_tools -v"""
import unittest

from shapely.geometry import LineString, Point, box

from tools import basemap, gazetteer


def row(name, lat, lon, kind, code, municipality="", population=0):
    r = [""] * 19
    r[1], r[4], r[5], r[6], r[7], r[11], r[14] = name, str(lat), str(lon), kind, code, municipality, str(population)
    return r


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


class MakingTheGazetteer(unittest.TestCase):
    """Feature: Making the Swedish gazetteer"""

    def test_parish(self):
        """Scenario: A parish gets its short name and the county letter family historians use"""
        # Given two parishes that are in the same county today but were not before
        rows = [row("Kville socken", 58.118, 11.879, "A", "ADM4", "1415"),
                row("Fröjered socken", 58.652, 14.495, "A", "ADM4", "1446")]
        # When the gazetteer is made
        parishes = gazetteer.sweden(rows)["parishes"]
        # Then they are told apart by the old county letters
        self.assertEqual(parishes, [["Kville", 58.118, 11.879, "O", "1415"],
                                    ["Fröjered", 58.652, 14.495, "R", "1446"]])

    def test_parish_centre(self):
        """Scenario: A parish is placed at its church when there is one"""
        # Given a parish and its church
        rows = [row("Kville socken", 58.118, 11.879, "A", "ADM4", "1415"),
                row("Kvilles Kyrka", 58.1046, 11.8466, "S", "CH", "1415")]
        # When the gazetteer is made
        parish = gazetteer.sweden(rows)["parishes"][0]
        # Then the church's position is used
        self.assertEqual(parish[1:3], [58.105, 11.847])

    def test_kinds(self):
        """Scenario: Farms and islands are places, lakes are not, and larger places are towns too"""
        # Given a farm, an island, a lake and a town
        rows = [row("Björnö", 58, 12, "S", "FRM"), row("Tallskär", 58.1, 11.6, "T", "ISL"),
                row("Unden", 58.8, 14.4, "H", "LK"), row("Falun", 60.6, 15.6, "P", "PPLA", "2080", 37000)]
        # When the gazetteer is made
        made = gazetteer.sweden(rows)
        # Then only the lake is left out
        self.assertEqual([p[0] for p in made["places"]], ["Björnö", "Tallskär", "Falun"])
        self.assertEqual(made["towns"], [["Falun", 60.6, 15.6, "W", "2080", 37000]])

    def test_loose_towns(self):
        """Scenario: A town without a municipality is an island or a mistake, not a town"""
        # Given Storön, an island that GeoNames also lists as a town
        rows = [row("Storön", 58.17, 11.63, "P", "PPL", "", 15160)]
        # When the gazetteer is made
        # Then it is not a town
        self.assertEqual(gazetteer.sweden(rows)["towns"], [])


if __name__ == "__main__":
    unittest.main()
