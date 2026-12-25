# ancestry-map

Draws a family tree on a map: where your direct ancestors were born, lived, married and died.
It reads a GEDCOM file and writes one HTML file that works offline. The page's text is in Swedish.

- Click a place to see who belongs to it, and a person to see their places in order.
- Switch to the family tree view to see lines between the places of that person's ancestors.
- Filter by kind of event, branch and number of generations.

## Keep your family data out of git

This repository is public, and a family tree holds living people. `.gitignore` leaves out `*.ged`,
`*.local.json`, `out/`, `cache/` and `sources/`. Keep your tree, your config and the finished map
in those places. The finished HTML file holds the names, dates and places of the person you start
from and all their ancestors, living ones too, so think before you share it.

## Use

You need Python 3.10 or later.

```sh
pip install -r requirements.txt
cp examples/example.json tree.local.json        # then edit it, see below
./fetch-sources.sh 17.5 59.0 19.2 59.7         # west south east north of the detailed coastline
python3 -m ancestry_map.basemap --config tree.local.json
python3 -m ancestry_map tree.ged --config tree.local.json --online
```

The map is written to `out/map.html`. The detailed coastline is optional: leave out the four numbers,
or set `basemap.detail` in the config to the same numbers to use it.

`--online` looks farms up at OpenStreetMap's Nominatim, one a second, and saves the answers in
`cache/`. It sends place names, never people. Without it only GeoNames and saved answers are used.

To try it with an invented family, once the background map is made:

```sh
python3 -m ancestry_map examples/example.gedcom.txt --config examples/example.json
```

## The config

Place names in family trees are written in many ways, so you say which parishes to look for.
Places that could not be placed are printed, and listed on the page.

| Key | What it is |
|---|---|
| `root` | GEDCOM id of the person to start from |
| `title`, `view` | Heading, and the first view as `[[south, west], [north, east]]` |
| `parishes` | `key`, `match` (regular expression), `lat`, `lon`, `label`. The first match wins. `town: true` never looks for a farm; `radius_km` is how far away a farm may be (13) |
| `regions` | Exact place names that only name an area |
| `ignore` | Exact place names too vague to show |
| `farm_aliases` | Spelling in the tree → spelling on the map |
| `bare_farms` | Farm names written without a parish → parish key. Shown as "tolkad" (interpreted) |
| `overrides` | Rules tried first, by `match`: `lat`/`lon`/`label`, or `parish` with an optional `farm`, or `place` (read as this instead), or `skip: true`. `guess: true` marks it as interpreted |
| `notes` | Person id → places found only in notes or occupations |
| `marriage_in_events` | Ids of people whose general events with a place are weddings |
| `basemap` | `bounds` and `detail` (west, south, east, north), `countries` (GeoNames codes), `extra_towns` (`[name, lat, lon, population]`) |

For other countries than Sweden, set `basemap.countries` and run `COUNTRIES="SE NO" ./fetch-sources.sh`.
The Nominatim lookup only searches Sweden.

## Tests

```sh
python3 -m unittest discover -s tests
```

## Data and licences

The code is under the Mozilla Public License 2.0. Leaflet is included under its own licence
(`ancestry_map/vendor/leaflet/LICENSE`). Map data: © OpenStreetMap contributors (ODbL), GeoNames
(CC BY 4.0) and Natural Earth (public domain).
