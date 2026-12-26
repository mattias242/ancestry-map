import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { parse } from '../web/app/gedcom.mjs'
import { build } from '../web/app/people.mjs'
import { createFinder } from '../web/app/places.mjs'
import { inTimeOrder } from '../web/app/tree.mjs'
import { feature, scenario } from './scenario.mjs'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')
const finder = createFinder(JSON.parse(await read('../web/data/sweden.json')), JSON.parse(await read('../web/data/world.json')))
const example = parse(await read('../web/example.gedcom.txt'))
const data = build(example, '@I1@', finder, 2026)

feature("Describing the ancestors' lives", () => {
  scenario('Every ancestor is included and linked to their parents', () => {
    // Given the invented family
    // When the map's data is built
    // Then all five are there, and the starting person points to both parents
    assert.deepEqual(data.p.map(p => p[0]), ['Exempel Påhittad', 'Far Påhittad', 'Mor Uppdiktad', 'Farfar Påhittad', 'Farmor Hittepå'])
    assert.deepEqual(data.p[0][5], [1, 2])
  })

  scenario('Places that could not be found are reported', () => {
    // Given a grandmother born in an unknown village
    // When the map's data is built
    // Then the village is listed together with her
    assert.deepEqual(data.u, [['Okända byn', [4]]])
  })

  scenario('A child outside the direct line who may be alive is not named', () => {
    // Given grandparents with one child in the direct line and one born in 1990
    // When the map's data is built
    const text = JSON.stringify(data)
    // Then only the child in the direct line is named
    assert.match(text, /barn fött här: Far Påhittad/)
    assert.doesNotMatch(text, /Levande/)
  })

  scenario('An ambiguous place is taken to be the one nearest the family, and marked as interpreted', () => {
    // Given a man born in Horn, a parish in both Västergötland and Östergötland, whose child was born near the latter
    const tree = parse(`0 @A@ INDI
1 NAME Barn /X/
1 BIRT
2 PLAC Kisa, Östergötland
1 FAMC @F@
0 @B@ INDI
1 NAME Far /X/
1 SEX M
1 BIRT
2 PLAC Horn
1 FAMS @F@
0 @F@ FAM
1 HUSB @B@
1 CHIL @A@`)
    // When the map's data is built
    const { p, l } = build(tree, '@A@', finder, 2026)
    // Then he is placed in Östergötland, and the page can say that it is a guess
    const [, location, , , , guess] = p[1][6].find(e => e[0] === 0)
    assert.ok(l[location][1] > 15, l[location][2])
    assert.equal(guess, 1)
  })

  scenario('A life is told in the order it was lived', () => {
    // Given events of many kinds, one of them without a year
    const event = (kind, date) => [kind, 0, '', date, '', 0, '']
    const events = [event(3, '1870'), event(1, '1840'), event(4, '1829–1835'), event(1, ''), event(2, '3 maj 1828'), event(0, 'omkring 1800')]
    // When they are put in order
    // Then birth is first and death last, and the rest go by year, with the undated after the birth
    assert.deepEqual(inTimeOrder(events).map(e => e[3]), ['omkring 1800', '', '3 maj 1828', '1829–1835', '1840', '1870'])
  })

  scenario('Every kind of event has its own symbol', () => {
    // Given a man with many kinds of events, some of them of a named type
    const events = [['BAPM', 1800], ['CONF', 1815], ['OCCU smed', 1825], ['RESI', 1826], ['EMIG', 1830], ['BURI', 1870]]
    const typed = [['Move', 1831], ['Military Service', 1822], ['Marriage', 1828], ['Sports', 1829]]
    const tree = parse(['0 @A@ INDI', '1 NAME Sven /X/',
      ...events.flatMap(([tag, year]) => ['1 ' + tag, '2 DATE ' + year, '2 PLAC Mora']),
      ...typed.flatMap(([type, year]) => ['1 EVEN', '2 TYPE ' + type, '2 DATE ' + year, '2 PLAC Mora'])].join('\n'))
    // When the map's data is built
    const symbols = Object.fromEntries(build(tree, '@A@', finder, 2026).p[0][6].map(e => [e[3], [e[6], e[2]]]))
    // Then each event has a symbol and a word that say what it was
    assert.deepEqual(symbols, {
      1800: ['baptism', 'döpt'], 1815: ['other', 'konfirmerad'], 1825: ['work', 'verksam (smed)'], 1826: ['home', 'bosatt'], 1830: ['move', 'utvandrade'], 1870: ['burial', 'begravd'],
      1831: ['move', 'flyttade'], 1822: ['soldier', 'militärtjänst'], 1828: ['wedding', 'vigd'], 1829: ['other', 'händelse: Sports']
    })
  })
})
