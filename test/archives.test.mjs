import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { archiveSearches, asOnMap } from '../web/app/archives.mjs'
import { parse } from '../web/app/gedcom.mjs'
import { createFinder } from '../web/app/places.mjs'
import { feature, scenario } from './scenario.mjs'

const json = async name => JSON.parse(await readFile(new URL(`../web/data/${name}.json`, import.meta.url), 'utf8'))
const finder = createFinder(await json('sweden'), await json('world'))

const event = (tag, date, place) => [`1 ${tag}`, date && `2 DATE ${date}`, place && `2 PLAC ${place}`].filter(Boolean).join('\n')
/** The searches for @A@, by the name of the register. */
function searches (lines, others = '') {
  const found = archiveSearches(parse(`0 @A@ INDI\n${lines}\n${others}`), '@A@', finder, 2026)
  return found && new Map(found.map(s => [s.register, { ...s, query: Object.fromEntries(new URL(s.url).searchParams) }]))
}
const life = (name, sex, birth, death, place) => [`1 NAME ${name}`, `1 SEX ${sex}`, birth && event('BIRT', birth, place), death && event('DEAT', death, place)].filter(Boolean).join('\n')

feature('Looking a person up in the National Archives', () => {
  scenario('Someone born in Skåne is found in the birth and death registers', () => {
    // Given a woman born and dead in a county whose church books are registered
    const found = searches(life('Elna /Persdotter/', 'F', '3 MAY 1790', '1850', 'Löddeköpinge (M)'))
    // When her searches are made
    // Then they hold her name, parish and years, and the ending of the patronymic is left open
    assert.deepEqual(found.get('fodelseregister').query, { Fornamn: 'Elna', DatumFran: '1790', DatumTill: '1790', Forsamling: 'Löddeköpinge' })
    assert.deepEqual(found.get('dodregister').query, { Fornamn: 'Elna', Efternamn: 'Pers*', DatumFran: '1850', DatumTill: '1850' })
    assert.ok([...found.values()].every(s => s.url.startsWith('https://sok.riksarkivet.se/')))
  })

  scenario('Where there is no register, the way to the church books is shown', () => {
    // Given a man born in Bohuslän, which the registers do not cover
    const found = searches(life('Olof /Persson/', 'M', '1790', '1850', 'Kville (O)'))
    // When his searches are made
    // Then the parish's own books are there, and the empty registers are not
    assert.deepEqual(found.get('kyrkoarkiv').query, { Arkivsok: 'Kville' })
    for (const register of ['fodelseregister', 'dodregister', 'bouppteckningar']) assert.equal(found.has(register), false, register)
  })

  scenario('An estate inventory is made within a few years of the death', () => {
    // Given a man who died in Dalarna in 1850
    const found = searches(life('Olof /Persson/', 'M', '1790', '1850', 'Leksand, Dalarna'))
    // When his searches are made
    // Then the inventory is looked for in that year and the two after it
    assert.deepEqual(found.get('bouppteckningar').query, { Fornamn: 'Olof', Efternamn: 'Persson', DatumFran: '1850', DatumTill: '1852' })
  })

  scenario('A place name shared by several is read as on the map', () => {
    // Given a birthplace that is the name of several parishes, and a map that has settled for one
    const tree = parse(`0 @A@ INDI\n${life('Olof /Persson/', 'M', '1790', '1850', 'Ekeby')}`)
    const [, second] = finder.locate('Ekeby').options
    assert.ok(second.county)
    const map = { l: [[second.lat, second.lon, second.label, second.precision]], p: [['', 0, '', '', '', -1, [['b', 0, '', '', 'Ekeby', 1]]]] }
    // When his searches are made with the map's reading
    const found = archiveSearches(tree, '@A@', asOnMap(finder, map, 0), 2026)
    // Then they are for the parish there
    assert.equal(new URL(found.find(s => s.register === 'kyrkoarkiv').url).searchParams.get('Arkivsok'), 'Ekeby')
    // And without it, no parish is guessed
    assert.equal(archiveSearches(tree, '@A@', finder, 2026).some(s => s.register === 'kyrkoarkiv'), false)
  })

  scenario('Only the censuses in a person\'s life are searched', () => {
    // Given a woman who lived 1865 to 1895
    const found = searches(life('Eva /Ek/', 'F', '1865', '1895', 'Leksand'))
    // When her searches are made
    // Then only the censuses of 1870 to 1890 are, and her birth year may be a year off
    assert.deepEqual(found.get('folkrakningar').query, { Fornamn: 'Eva', Efternamn: 'Ek', DatumFran: '1864', DatumTill: '1866', Folk1870: 'true', Folk1880: 'true', Folk1890: 'true' })
    // And someone who died before the first census has none
    assert.equal(searches(life('Eva /Ek/', 'F', '1765', '1795', 'Leksand')).has('folkrakningar'), false)
  })

  scenario('Children missing from the tree can be looked for', () => {
    // Given a couple in Skåne
    const found = searches(life('Nils /Persson/', 'M', '1790', '1850', 'Löddeköpinge (M)') + '\n1 FAMS @F@',
      `0 @B@ INDI\n${life('Elna /Olsdotter/', 'F', '1795', '1860', 'Löddeköpinge (M)')}\n1 FAMS @F@\n0 @F@ FAM\n1 HUSB @A@\n1 WIFE @B@`)
    // When his searches are made
    // Then births are looked for with both parents, in the years she could have children
    assert.deepEqual(found.get('fodelseregister-barn').query, { Far_fornamn: 'Nils', Far_efternamn: 'Persson', Mor_fornamn: 'Elna', DatumFran: '1810', DatumTill: '1845' })
    // And deaths with him as the relative
    assert.deepEqual(found.get('dodregister-barn').query, { Anhorig_fornamn: 'Nils', Anhorig_efternamn: 'Persson', DatumFran: '1810', DatumTill: '1865' })
  })

  scenario('Crimes and the sea are only looked for where they fit', () => {
    // Given a man born in 1850, and a woman born in 1700
    const man = searches(life('Olof /Persson/', 'M', '1850', '1910', 'Leksand'))
    const woman = searches(life('Eva /Ek/', 'F', '1700', '1760', 'Leksand'))
    // When their searches are made
    // Then the prisoners released from 1876 and the seamen are for him only
    assert.deepEqual(man.get('frigivna-straffarbetsfangar').query, { Fornamn: 'Olof', Efternamn: 'Persson', Fodd: '1850' })
    assert.ok(man.has('sjomanshus'))
    assert.equal(woman.has('frigivna-straffarbetsfangar') || woman.has('sjomanshus'), false)
    // And both can be looked for in court records and other transcribed text
    assert.equal(woman.get('text').query.Sokord, 'Eva Ek Leksand')
  })

  scenario('Someone who may be alive is never looked up', () => {
    // Given people without a death: one born in 1950, one of unknown age, and one born in 1850
    // When their searches are made
    // Then only the last has any
    assert.equal(searches(life('Eva /Ek/', 'F', '1950', null, 'Leksand')), null)
    assert.equal(searches(life('Eva /Ek/', 'F')), null)
    assert.ok(searches(life('Eva /Ek/', 'F', '1850', null, 'Leksand')).size > 0)
  })

  scenario('A person of unknown age with a child born long ago can be looked up', () => {
    // Given a mother without dates, whose child was born in 1840
    const found = searches('1 NAME Eva /Ek/\n1 SEX F\n1 FAMS @F@', `0 @B@ INDI\n${life('Olof /Ek/', 'M', '1840')}\n0 @F@ FAM\n1 WIFE @A@\n1 CHIL @B@`)
    // When her searches are made
    // Then there are some
    assert.ok(found.size > 0)
  })
})
