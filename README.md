# Släktkarta (ancestry-map)

A web page that draws a family tree on a map. Open a GEDCOM file and see where your direct
ancestors were born, lived, married and died. The page's text is in Swedish.

- Click a place to see who belongs to it, and a person to see their places in order, with a symbol for each kind of event.
- Switch to the family tree view to see lines between the places of that person's ancestors, with a star where someone was born and a cross where someone died.
- Filter by kind of event, branch and number of generations.

## Reviewing the tree

`web/app/checks.mjs` looks for mistakes, such as those that spread when matched people are copied
between trees: parents too young, too old or dead, lives in the wrong order, loops, duplicates,
siblings with the same name, patronymics that do not fit the father, births far from all siblings,
and people whose only sources are other people's trees. A date is read as every day it can mean, so
a finding called impossible holds however "about 1840" is read. The list can be saved as a CSV file.

## Searching the archives

`web/app/archives.mjs` makes links to searches in the Swedish National Archives (sok.riksarkivet.se) for
one person: births, weddings, children, deaths, estate inventories, censuses, seamen, prisoners and
courts. Only registers that cover the person's years and county are shown, and nobody who may be alive
has any. A link is only sent when it is clicked, and then holds the names, years and parish in that search.

### Answers in the page

Other sites' pages may not read the archives' APIs, so `web/_worker.js`, the site's only server code, passes on one
question at a time. It needs no keys:

| Question | Goes to | Asked for |
| --- | --- | --- |
| Births, weddings | [data.riksarkivet.se](https://data.riksarkivet.se) (CC0) | Skåne, Blekinge, Halland, Jämtland, Västernorrland; weddings on Gotland |
| Census of Norway 1910 | [api.digitalarkivet.no](https://xml.arkivverket.no/folketellinger/API_1910_koord.pdf) (CC BY 3.0 NO) | people with a place in Norway, alive in 1910 |
| Church books and registers | [Open Archives](https://api.openarchieven.nl/) | people with a place in the Netherlands or Belgium |
| Other people's trees | [WikiTree](https://github.com/wikitree/wikitree-api) | anyone who died long ago, with a button of its own |

`web/app/matches.mjs` and `web/app/abroad.mjs` make the questions and rank the answers.

### Registers on the site

`web/data/registers/` holds about 1.17 million rows from [files the National Archives give away](https://sok.riksarkivet.se/data-api/nedladdningsbara-datamangder)
(CC0 or out of copyright): deaths in 296 parishes (Skåne, Blekinge, Halland, Gotland, Jämtland, Västernorrland), seamen
and their voyages, the soldiers of Jämtland, court books of Västra and Medelstad districts, the petition for women's
suffrage 1913–1914, and smaller registers from Göteborg and Östersund. Births after 1915 and events after 1926 are left
out. `web/app/registers.mjs` fetches the few files a name can be in and searches them in the browser, so no question is
sent. To remake them, unpack the csv files into the folders named in `tools/registers.mjs`, and run
`node --max-old-space-size=6000 tools/registers.mjs <folder>`.

## The file stays in the browser

The file is read by JavaScript in the browser, and gone when the page is closed. Something is sent only when you
press a search button for a person who died long ago: names, years and a parish or county for that person and the
closest family, to the archives named beside the button. The server keeps and logs nothing. The security headers in `web/_headers` stop the page from sending
anything to other sites, and a browser test opens a tree with the network switched off.

## How places are found

`web/app/places.mjs` reads a place from large to small: country, county, province and municipality
narrow the search, then a parish or town is looked up, then a farm near it. Old spellings and names
without å, ä and ö are understood.

- A place at the centre of a parish, town or area is marked "ungefärlig" (approximate).
- A name that fits several places is taken to be the one nearest the family, and marked "tolkad" (interpreted).
- A place that cannot be found is listed on the page, not guessed.

It knows Swedish parishes, towns and farms, and cities with over 15,000 inhabitants elsewhere.

## Run it

You need Node 22 and Python 3.

```sh
npm install --ignore-scripts
npm run serve      # http://localhost:8000
npm test           # every scenario, the browser ones too (npx playwright install chromium first)
```

## Publishing

The site is https://ancestry-map.neomeda.eu, on Cloudflare Pages (project `ancestry-map`). CI publishes
`web/` on every push to `main` once all tests are green. It needs the repository secrets
`CLOUDFLARE_API_TOKEN` (permission: Account, Cloudflare Pages, Edit) and `CLOUDFLARE_ACCOUNT_ID`;
without them it only warns.

## The map data

`web/data/` is made from open data by the Python scripts in `tools/`, and committed. To remake it:

```sh
pip install -r requirements.txt
./fetch-sources.sh 11.1 57.75 12.1 58.45
python3 -m tools.gazetteer
python3 -m tools.basemap
python3 -m unittest tools.test_tools
```

## Keep family data out of git

This repository is public, and a family tree holds living people. `.gitignore` leaves out `*.ged`
and screenshots. Tests only use the invented family in `web/example.gedcom.txt`.

## Licences

The code is under the Mozilla Public License 2.0. Leaflet is included under its own licence
(`web/vendor/leaflet/LICENSE`). Map data: © OpenStreetMap contributors (ODbL), GeoNames (CC BY 4.0)
and Natural Earth (public domain). Registers: the Swedish National Archives (CC0).
