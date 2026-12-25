import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createFinder } from '../web/app/places.mjs'
import { feature, scenario } from './scenario.mjs'

const json = async name => JSON.parse(await readFile(new URL(`../web/data/${name}.json`, import.meta.url), 'utf8'))
const finder = createFinder(await json('sweden'), await json('world'))
const [FARM, PARISH, REGION] = [0, 1, 2]
const near = (found, lat, lon, km = 6) => {
  assert.ok(found, 'nothing was found')
  const d = Math.hypot((found.lat - lat) * 111, (found.lon - lon) * 111 * Math.cos(lat * Math.PI / 180))
  assert.ok(d < km, `${found.label} is ${d.toFixed(1)} km away`)
}
const sure = text => { const r = finder.locate(text); assert.equal(r?.options.length, 1, `${text}: ${r?.options.map(o => o.label)}`); return r.options[0] }

feature('Finding Swedish places', () => {
  scenario('A farm is found in the parish it is written with', () => {
    // When a common farm name is written with its parish
    const found = sure('Tällberg, Leksand, Dalarna, Sverige')
    // Then the farm in that parish is chosen, with an exact position
    near(found, 60.82, 15.0)
    assert.equal(found.precision, FARM)
  })

  scenario('An unknown farm is placed at the parish centre', () => {
    // When the farm is not in the gazetteer
    const found = sure('Påhittegården, Leksand')
    // Then the position is that of the parish, and approximate
    near(found, 60.73, 14.99)
    assert.equal(found.precision, PARISH)
  })

  scenario('Parishes with the same name are told apart by county or province', () => {
    // Given that Horn is a parish both in Västergötland and in Östergötland
    // When the county letter, the province or the municipality is written
    // Then the right one is chosen
    near(sure('Horn (E)'), 57.9, 15.84)
    near(sure('Horn, Västergötland'), 58.52, 13.89)
    near(sure('Horn, Kinda'), 57.9, 15.84)
    near(sure('Horn, Skaraborgs län, Sweden'), 58.52, 13.89)
    near(sure('Kalmar, Håbo'), 59.54, 17.52)
  })

  scenario('A parish name that fits several places is not chosen blindly', () => {
    // When nothing tells them apart
    const { options } = finder.locate('Horn')
    // Then both are offered
    assert.equal(options.length, 2)
  })

  scenario('Common ways to write a parish are understood', () => {
    // When the parish is written with a suffix, an old spelling or without a comma
    // Then it is still found
    near(sure('Leksands socken'), 60.73, 14.99)
    near(sure('Leksand sn (W)'), 60.73, 14.99)
    near(sure('Hvetlanda, Småland'), 57.43, 15.08)
    near(sure('Tällberg Leksand'), 60.82, 15.0)
    near(sure('Alstad, Skåne'), 55.45, 13.2)
  })

  scenario('A town is found', () => {
    // When a town is written, with or without a county
    // Then it is placed there
    near(sure('Gävle'), 60.675, 17.142, 3)
    near(sure('Falun, Dalarna'), 60.6, 15.63)
  })

  scenario('A province alone is shown as an area', () => {
    // When only the province is known
    // Then the precision is that of a region
    assert.equal(sure('Dalarna, Sverige').precision, REGION)
  })

  scenario('Sweden alone, or nonsense, is not placed', () => {
    // When the text says too little
    // Then nothing is guessed
    for (const text of ['Sverige', 'Sweden', '', '?', 'Xyzzyköping']) assert.equal(finder.locate(text), null, text)
  })
})

feature('Reading the many ways counties and parishes are written', () => {
  scenario('A county is not mistaken for the town it is named after', () => {
    // When the county is written in short, in English or without its last word
    // Then the parish before it is the place
    for (const county of ['Göteborg och Bohus, Sweden', 'Göteborgs och Bohus', 'Göteborg & Bohus (O)', 'Göteborg och Bohus län']) {
      near(sure(`Kville, ${county}`), 58.57, 11.37)
    }
    near(sure('Hardemo, Örebro, Sweden'), 59.11, 15.01)
    near(sure('Hardemo, Örebro County, Sweden'), 59.11, 15.01)
    near(sure('Fröjered, Skaraborg'), 58.25, 14.02)
  })

  scenario('Names written without Swedish letters are understood', () => {
    // When å, ä and ö have become a and o
    // Then the parish is still found
    near(sure('Frojered, Skaraborg, Sweden'), 58.25, 14.02)
    near(sure('Loddekopinge, Malmohus, Sweden'), 55.76, 13.02)
  })

  scenario('A parish that has changed county is found by its old county', () => {
    // Given that Överenhörna was in Södermanland's county but is in Stockholm's today
    // When the old county is written
    // Then the parish is found
    near(sure('Överenhörna, Södermanlands l. (D)'), 59.3, 17.4)
  })

  scenario('A word that says parish decides which name is the parish', () => {
    // When larger districts follow the parish
    // Then the one marked as a parish is chosen
    near(sure('Fryksände sn, Fryksdals övre hd, Värmland'), 60.14, 13.01)
    near(sure('Hardemo socken, Kumla, Närke'), 59.11, 15.01)
    near(sure('Näs sn på Gotland'), 57.11, 18.27)
  })

  scenario('A farm far from the church but in the parish is found', () => {
    // Given that Grövelsjön is 35 km from the church in Idre, a large parish
    // When the farm is written
    const found = sure('Grövelsjön, Idre (W)')
    // Then it is placed where it is, not at the church
    near(found, 62.1, 12.3)
  })

  scenario('A municipality written with a parish next door does not lose the parish', () => {
    // Given that Tidersrum is in Kinda, beside Ydre
    // When the wrong municipality is written
    // Then the parish is found, not the middle of the municipality
    near(sure('Tidersrum, Ydre'), 57.92, 15.48)
  })

  scenario('Provinces and counties are written nicely', () => {
    // When a county is written in short
    // Then the page shows its full name
    assert.equal(sure('Kville (O)').label, 'Kville, Göteborgs och Bohus län')
    assert.equal(sure('Leksand, dalarna').label, 'Leksand, Dalarna')
  })
})

feature('Finding places abroad', () => {
  scenario('An emigrant is found in the right state', () => {
    // Given that there are several cities called Portland
    // When the state is written
    // Then the city in that state is chosen
    near(sure('Portland, Maine, USA'), 43.66, -70.26, 15)
    near(sure('Portland, Multnomah, Oregon, United States'), 45.52, -122.68, 15)
  })

  scenario('A country alone is shown as an area', () => {
    // When only the country is known, in Swedish or English
    // Then the precision is that of a region
    for (const text of ['Luxemburg', 'Luxembourg']) {
      const found = sure(text)
      near(found, 49.6, 6.1, 30)
      assert.equal(found.precision, REGION)
    }
  })

  scenario('A city written with the neighbouring country is found, and marked as interpreted', () => {
    // Given that Maastricht is in the Netherlands, just across the border from Belgium
    // When it is written as Belgian
    const found = finder.locate('Maastricht, Belgien')
    // Then the city is chosen as a guess
    near(found.options[0], 50.85, 5.69)
    assert.equal(found.guess, true)
  })

  scenario('A city abroad is not mistaken for a Swedish farm', () => {
    // When the country is written
    // Then only that country is searched
    near(sure('Bergen, Norge'), 60.39, 5.32, 15)
    near(sure('Köpenhamn, Danmark'), 55.68, 12.57, 15)
  })
})
