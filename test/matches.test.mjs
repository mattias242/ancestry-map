import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { archiveSearches } from '../web/app/archives.mjs'
import { parse } from '../web/app/gedcom.mjs'
import { questions, rank } from '../web/app/matches.mjs'
import { createFinder } from '../web/app/places.mjs'
import { feature, scenario } from './scenario.mjs'

const json = async name => JSON.parse(await readFile(new URL(`../web/data/${name}.json`, import.meta.url), 'utf8'))
const finder = createFinder(await json('sweden'), await json('world'))

const life = (name, sex, birth, death, place = 'Löddeköpinge (M)') => [`1 NAME ${name}`, `1 SEX ${sex}`,
  ...(birth ? ['1 BIRT', `2 DATE ${birth}`, `2 PLAC ${place}`] : []), ...(death ? ['1 DEAT', `2 DATE ${death}`] : [])].join('\n')
/** Nils and Elna with their child Bengta; the parts can be replaced. */
const family = ({ father = life('Nils /Persson/', 'M', '1755', '1820'), mother = life('Elna /Olsdotter/', 'F', '1760', '1830'), child = life('Bengta /Nilsdotter/', 'F', '1 MAY 1790', '1850') } = {}) =>
  parse(`0 @N@ INDI\n${father}\n1 FAMS @F@\n0 @E@ INDI\n${mother}\n1 FAMS @F@\n0 @B@ INDI\n${child}\n1 FAMC @F@\n0 @F@ FAM\n1 HUSB @N@\n1 WIFE @E@\n1 CHIL @B@`)
const ask = (tree, person, kind) => questions(tree, person, finder, 2026).find(q => q.kind === kind)

feature('Asking the National Archives about one person', () => {
  scenario('The birth is looked for with the father\'s name', () => {
    // Given Bengta, born in Skåne in 1790
    // When her birth is asked for
    const q = ask(family(), '@B@', 'birth')
    // Then the question holds her and her parents' names, the years around and the county
    assert.equal(q.path, 'births')
    assert.deepEqual(q.ask, { first_name: 'Bengta', fathers_name: 'Nils Persson', mothers_name: 'Elna', year_min: 1788, year_max: 1792, place: 'Skåne län' })
  })

  scenario('Without a known father the parish is needed', () => {
    // Given a woman without parents in the tree
    const tree = parse(`0 @B@ INDI\n${life('Bengta /Nilsdotter/', 'F', '1790', '1850')}`)
    // When her birth is asked for
    // Then it is in her parish
    assert.deepEqual(ask(tree, '@B@', 'birth').ask, { first_name: 'Bengta', year_min: 1788, year_max: 1792, place: 'Löddeköpinge' })
  })

  scenario('A baptism some days after the birth is the same child', () => {
    // Given Bengta, born 1 May 1790, and two births in the books
    const q = ask(family(), '@B@', 'birth')
    const right = { id: '1', date: '1790-05-03', childsName: 'Bengta', fathersName: 'Pehrsson, Nils', mothersName: 'Ohlsdotter, Elna', parish: 'Löddeköpinge' }
    const other = { id: '2', date: '1789-01-20', childsName: 'Bengta', fathersName: 'Persson, Nils', mothersName: 'Svensdotter, Elna', parish: 'Husie' }
    // When they are ranked
    const [first, second] = rank(q, [other, right])
    // Then the right one is first, and says why
    assert.equal(first.id, '1')
    assert.deepEqual(first.notes, ['2 dagar efter trädets datum, kan vara dopdagen', 'samma socken', 'moderns namn stämmer'])
    // And the other says what does not fit
    assert.ok(second.notes.includes('modern heter Svensdotter i boken'))
    assert.ok(second.score < first.score)
  })

  scenario('An unknown father must fit the patronymic', () => {
    // Given Bengta Nilsdotter without parents in the tree, and two births in her parish
    const tree = parse(`0 @B@ INDI\n${life('Bengta /Nilsdotter/', 'F', '1790', '1850')}`)
    const book = (id, fathersName) => ({ id, date: '1790-05-03', childsName: 'Bengta', fathersName, parish: 'Löddeköpinge' })
    // When they are ranked
    const [first, second] = rank(ask(tree, '@B@', 'birth'), [book('1', 'Olsson, Sven'), book('2', 'Persson, Nils')])
    // Then the daughter of a Nils is first, and that of a Sven does not fit
    assert.equal(first.id, '2')
    assert.ok(first.notes.includes('faderns förnamn passar efternamnet'))
    assert.ok(second.score < 0)
  })

  scenario('Children who are missing from the tree stand out', () => {
    // Given Nils and Elna, who have only Bengta in the tree
    const q = ask(family(), '@N@', 'children')
    assert.deepEqual(q.ask, { fathers_name: 'Nils Persson', mothers_name: 'Elna', year_min: 1775, year_max: 1810, place: 'Skåne län' })
    const book = (id, childsName, date) => ({ id, childsName, date, fathersName: 'Persson, Nils', mothersName: 'Olsdotter, Elna', parish: 'Löddeköpinge' })
    // When Bengta and a Per are found in the books
    const found = rank(q, [book('1', 'Bengta', '1790-05-01'), book('2', 'Per', '1793-02-02')])
    // Then only Per is missing from the tree
    assert.deepEqual(found.map(h => [h.id, h.inTree]).sort(), [['1', true], ['2', false]])
  })

  scenario('The wedding is asked for with both names', () => {
    // Given Nils and Elna
    // When their wedding is asked for
    // Then it is in the years they could marry
    const q = ask(family(), '@E@', 'wedding')
    assert.equal(q.path, 'weddings')
    assert.deepEqual(q.ask, { grooms_name: 'Nils Persson', brides_name: 'Elna', year_min: 1775, year_max: 1810, county: 'Skåne län' })
  })

  scenario('Nothing is asked where the registers have nothing', () => {
    // Given a woman from Bohuslän, and one from nowhere known
    for (const place of ['Kville (O)', 'Okända byn']) {
      const tree = parse(`0 @B@ INDI\n${life('Bengta /Nilsdotter/', 'F', '1790', '1850', place)}`)
      // When questions are made
      // Then there are none
      assert.deepEqual(questions(tree, '@B@', finder, 2026), [])
    }
  })

  scenario('No one who may be alive is part of a question', () => {
    // Given a man who died in 2010, whose wife is not known to be dead
    const tree = family({ father: life('Nils /Persson/', 'M', '1910', '2010'), mother: life('Elna /Olsdotter/', 'F', '1945'), child: life('Bengta /Nilsdotter/', 'F', '1970') })
    // When questions and links are made
    // Then his wife and daughter are in none of them
    const asked = JSON.stringify([questions(tree, '@N@', finder, 2026), archiveSearches(tree, '@N@', finder, 2026)])
    assert.equal(/Elna|Olsdotter|Bengta/.test(asked), false)
    // And there are none about them
    assert.equal(questions(tree, '@E@', finder, 2026), null)
    assert.equal(questions(tree, '@B@', finder, 2026), null)
  })
})
