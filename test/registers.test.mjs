import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { parse } from '../web/app/gedcom.mjs'
import { createFinder } from '../web/app/places.mjs'
import { bucketsFor, GOOD, inRegisters, keysOf, readRows, registerQuestion } from '../web/app/registers.mjs'
import { filesOf, READERS, writeRow } from '../tools/registers.mjs'
import { feature, scenario } from './scenario.mjs'

const json = async name => JSON.parse(await readFile(new URL(`../web/data/${name}.json`, import.meta.url), 'utf8'))
const finder = createFinder(await json('sweden'), await json('world'))
const life = (name, sex, birth, death, place = 'Löddeköpinge (M)') => [`1 NAME ${name}`, `1 SEX ${sex}`, ...(birth ? ['1 BIRT', `2 DATE ${birth}`, `2 PLAC ${place}`] : []), ...(death ? ['1 DEAT', `2 DATE ${death}`] : [])].join('\n')
const tree = (bengta = life('Bengta /Nilsdotter/', 'F', '1 MAY 1790', '3 JAN 1850')) => parse(`0 @N@ INDI\n${life('Nils /Persson/', 'M', '1755', '1820')}\n1 FAMS @F@
0 @B@ INDI\n${bengta}\n1 FAMC @F@\n1 FAMS @G@\n0 @S@ INDI\n${life('Sven /Olsson/', 'M', '1788', '1860')}\n1 FAMS @G@
0 @F@ FAM\n1 HUSB @N@\n1 CHIL @B@\n0 @G@ FAM\n1 HUSB @S@\n1 WIFE @B@`)
const ask = (t = tree(), person = '@B@') => registerQuestion(t, person, finder, 2026)
const row = more => ({ register: 'D', first: 'Bengta', last: '', date: '1850-01-03', born: '1790', place: '', parish: 'Löddeköpinge', county: 'M', kin: '', text: '', link: '', ...more })

feature('Looking in the registers that lie on the site', () => {
  scenario('A death is found by the name of the husband', () => {
    // Given a death book where the wife has no surname of her own
    const book = [row({ kin: 'make Swen Ohlsson' }), row({ kin: 'make Per Nilsson', date: '1850-03-01' })]
    // When Bengta, who was married to Sven Olsson, is looked for
    const [best, other] = inRegisters(ask(), book)
    // Then the right one is first, and says why
    assert.equal(best.date, '1850-01-03')
    assert.deepEqual(best.notes, ['född samma år', 'samma dag som i trädet', 'samma socken', 'maken stämmer'])
    // And another man's wife who died on another day fits worse, if at all
    assert.ok(!other || other.score < best.score)
  })

  scenario('The question leads to the files where the rows were put', () => {
    // Given rows written in different ways about the same woman
    const rows = [row({ last: 'Nilsdr' }), row({ last: 'Nilsson' }), row({ kin: 'make Swen Ohlsson' }), row({ kin: 'fader Nils Pehrsson' })]
    // When her files are listed
    const files = bucketsFor(ask())
    // Then every row is in one of them, and only a few are fetched
    for (const r of rows) assert.ok(keysOf(r).some(k => files.has(k)), JSON.stringify(r))
    assert.ok(files.size <= 6)
  })

  scenario('Someone of another age, or dead in another year, is not the same person', () => {
    // Given rows with the right name and the wrong years
    const wrong = [row({ last: 'Nilsdotter', born: '1760' }), row({ last: 'Nilsdotter', date: '1871-01-01' }), row({ register: 'V', last: 'Nilsdotter', date: '1700', born: '' }), row({ first: 'Karna', last: 'Nilsdotter' })]
    // When Bengta is looked for
    // Then none of them is shown
    assert.deepEqual(inRegisters(ask(), wrong), [])
  })

  scenario('A father with a common name is not enough on its own', () => {
    // Given a child of another Nils Persson, in a parish that is not in the tree
    const [hit] = inRegisters(ask(tree(life('Bengta /Nilsdotter/', 'F', '1790'))), [row({ kin: 'fader Nils Persson', parish: 'Husie', born: '', date: '1795-01-01' })])
    // When it is judged
    // Then it is among those that fit worse
    assert.ok(hit.score < GOOD)
  })

  scenario('A sailor is known by the day of birth', () => {
    // Given Sven, born 1788, in a seamen's register with a day the tree has as well
    const sailor = tree(life('Bengt /Nilsson/', 'M', '1 MAY 1790', '3 JAN 1850'))
    const book = [row({ register: 'M', first: 'Bengt', last: 'Nilsson', date: '1812', born: '1790-05-01', parish: '', county: '' })]
    // When he is looked for
    // Then the day of birth is what speaks for him
    assert.deepEqual(inRegisters(ask(sailor), book)[0].notes, ['född samma dag som i trädet'])
  })

  scenario('Nothing is asked about someone who may be alive, or without years', () => {
    // Given one born in 1960 and one without dates
    // When they are looked for
    // Then there is no question
    assert.equal(ask(tree(life('Bengta /Nilsdotter/', 'F', '1960'))), null)
    assert.equal(ask(tree(life('Bengta /Nilsdotter/', 'F'))), null)
  })
})

feature('Making the registers from the National Archives\' files', () => {
  scenario('A death becomes a row with the year of birth and a link to the page', () => {
    // Given a line in the death register
    const line = { Fornamn: 'Bengta', Efternamn: 'NULL', Forsamling: 'Löddeköpinge', Lan: 'Malmöhus län', Datum: '1850-01-03', Hemort: 'Nr 7', Ar: '59', Yrke: 'änka', Dodsorsak: 'lungsot', Anhorig_relation: 'make', Anhorig_fornamn: 'Sven', Anhorig_efternamn: 'Olsson', BildID: 'C0064641_00135' }
    // When it is read
    const [r] = READERS.D([line])
    // Then it holds what is needed to find and judge it
    assert.deepEqual(r, { register: 'D', first: 'Bengta', last: '', date: '1850-01-03', born: '1791', place: 'Nr 7', parish: 'Löddeköpinge', county: 'M', kin: 'make Sven Olsson', text: 'änka · lungsot', link: 'C0064641_00135' })
    // And it survives being written and read again
    assert.deepEqual(readRows(writeRow(r)), [r])
  })

  scenario('Many voyages become one row', () => {
    // Given two voyages of the same man
    const voyage = (year, ship) => ({ Foernamn: 'Olof', Efternamn1: 'Olsson', Foedelsedat: '1860', Foedelsefoers: 'Kristianopel Blekinge län', Sjoemanshus: 'Karlskrona', Befattning_Yrke: 'Kock', Paamoenstdat: `${year}-04-09`, Fartyg: ship })
    // When they are read
    const rows = READERS.S([voyage(1878, 'Nicolina'), voyage(1880, 'Freja')])
    // Then there is one row with both ships
    assert.equal(rows.length, 1)
    assert.equal(rows[0].date, '1878')
    assert.equal(rows[0].parish, 'Kristianopel')
    assert.match(rows[0].text, /1878–1880.*Nicolina, Freja/)
  })

  scenario('The nameless and those who may be alive are left out', () => {
    // Given a child without a name, a death in 1970 and a sailor born in 1925
    const death = { Fornamn: 'Eva', Efternamn: 'Olsson', Datum: '1970-01-01' }
    // When they are read
    // Then there are no rows
    assert.deepEqual(READERS.D([{ ...death, Fornamn: 'NULL', Datum: '1850-01-01' }, death]), [])
    assert.deepEqual(READERS.M([{ Foernamn: 'Olof', Efternamn1: 'Olsson', Foedelsedat: '19250101', Inskrivdat: '19400101' }]), [])
  })

  scenario('A row lies in every file it can be asked for in', () => {
    // Given a soldier with a soldier's name and a patronymic
    const [soldier] = READERS.F([{ Soldatnamn: 'Krantz', Foernamn: 'Lars', Soldatens_familjenamn: 'Halfwardsson', From_tjaenst: '18390109', Slutdatum_tjaenstgoeringsperiod: '18521231', Kompani: 'Offerdals kompani', Soldatens_foedelsedatum: '18181202', Rotens_socken: 'Alsen tl/sn' }])
    // When the files are made
    // Then the row is in two of them
    assert.equal(filesOf(soldier).length, 2)
    assert.equal(soldier.born, '1818-12-02')
    assert.equal(soldier.parish, 'Alsen')
    // And one without a name of his own as a soldier is there too
    const [plain] = READERS.F([{ Soldatnamn: 'Andersson', Foernamn: 'Anders', Soldatens_familjenamn: 'Andersson', From_tjaenst: '16460000' }])
    assert.deepEqual([plain.last, plain.date, filesOf(plain).length], ['Andersson', '1646', 1])
  })
})
