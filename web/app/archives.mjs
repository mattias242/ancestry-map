// Ready-made searches in the Swedish National Archives (sok.riksarkivet.se) for one person.
//
// Nothing is sent from here: these are links, and a name leaves the browser only when one is
// clicked. What can be shown in the page itself is asked for by matches.mjs.
import { span } from './dates.mjs'
import { patronymic } from './names.mjs'
import { REGION } from './places.mjs'

const SITE = 'https://sok.riksarkivet.se/'
// The counties (by letter) whose church books are registered by name.
export const BIRTHS_IN = new Set(['K', 'N', 'Z', 'L', 'M', 'Y'])
export const WEDDINGS_IN = new Set(['K', 'I', 'Z', 'L', 'M', 'Y'])
const DEATHS_IN = new Set(['K', 'I', 'N', 'Z', 'L', 'M', 'Y'])
const NO_ESTATES_IN = new Set(['A', 'O', 'P', 'R', 'S', 'T'])
const CENSUSES = [1860, 1870, 1880, 1890, 1900, 1910, 1930]
const SOLDIER = /soldat|ryttare|dragon|husar|båtsman|grenadjär|korpral|artillerist/i
const LONGEST_LIFE = 100
export const MAY_BE_ALIVE = 110

const yearOf = day => Number.isFinite(day) ? new Date(day * 86400000).getUTCFullYear() : null
/** {first, last} years a date can mean, or null. An open end is closed by the known one. */
export function yearsOf (date) {
  const s = span(date)
  if (!s) return null
  const [first, last] = [yearOf(s.from), yearOf(s.to)]
  return { first: first ?? last, last: last ?? first }
}

const link = (group, register, title, note, path, query = {}) => {
  const url = new URL(path, SITE)
  for (const [key, value] of Object.entries(query)) if (value !== null && value !== undefined && value !== '') url.searchParams.set(key, value)
  return { group, register, title, note, url: url.href }
}

/** The first given name: the registers seldom have them all. */
const givenName = name => name.replace(/\(.*?\)/g, ' ').trim().split(/\s+/)[0] ?? ''
/** Persdotter is also written Persdr and Persson, so its end is left open. */
const familyName = name => patronymic(name)?.daughter ? name.replace(/(?:dotter|doter|dtr|dr)$/i, '*') : name

export function facts (tree, person, finder) {
  const { given, family } = tree.nameParts(person)
  const event = (...tags) => {
    const tag = tags.find(t => tree.first(person, t, 'DATE') || tree.first(person, t, 'PLAC'))
    return tag ? { years: yearsOf(tree.first(person, tag, 'DATE')), place: tree.first(person, tag, 'PLAC') } : { years: null, place: '' }
  }
  const parishOf = place => {
    const options = place ? finder.locate(place)?.options ?? [] : []
    return options.length === 1 && options[0].precision !== REGION && options[0].county ? options[0] : null
  }
  const placed = e => ({ ...e, parish: parishOf(e.place), country: e.place ? finder.locate(e.place)?.options[0]?.country : undefined })
  const [birth, death, home] = [event('BIRT', 'CHR', 'BAPM'), event('DEAT', 'BURI'), event('RESI', 'OCCU')].map(placed)
  return { first: givenName(given), last: family, isWoman: tree.sex(person) === 'F', birth, death, home, near: birth.parish ?? death.parish ?? home.parish }
}

export function isLongDead (tree, person, { birth, death }, thisYear) {
  if (tree.events(person, 'DEAT').length || tree.events(person, 'BURI').length) return !death.years || death.years.first <= thisYear
  if (birth.years) return birth.years.last < thisYear - MAY_BE_ALIVE
  return tree.children(person).some(c => yearsOf(tree.first(c, 'BIRT', 'DATE'))?.last < thisYear - MAY_BE_ALIVE + 15)
}

function birthSearches ({ first, birth }) {
  const { years, parish } = birth
  const found = []
  if (parish && BIRTHS_IN.has(parish.county)) {
    found.push(link('Födelse', 'fodelseregister', 'Födelse- och dopregister', 'dopdag, föräldrar och by', 'fodelseregister/',
      { Fornamn: first, DatumFran: years?.first, DatumTill: years?.last, Forsamling: parish.parish }))
  }
  return [...found, ...parishRecords('Födelse', 'Födelse', birth)]
}

/** Statistics Sweden's yearly copies of the church books, as pictures for each parish. */
function parishRecords (group, document, { years, parish }) {
  if (!parish || !years || years.last < 1860 || years.first > 1949) return []
  return [link(group, 'scb-' + document, `Socknens lista över ${{ Födelse: 'födda', Död: 'döda' }[document]}`, 'bilder, år för år 1860–1949', 'scb-fodda-vigda-doda/',
    { Forsamling: parish.parish, DatumFran: years.first, DatumTill: years.last, Dokument: document })]
}

/** The other one in each of the person's families, or undefined if unknown or perhaps alive. */
export function mates (tree, person, finder, thisYear) {
  return tree.ownFamilies(person).map(family => {
    const id = ['HUSB', 'WIFE'].flatMap(role => (family.get(role) ?? []).map(e => e.value)).find(p => p !== person && tree.people.has(p))
    const mate = id && facts(tree, id, finder)
    return { family, mate: mate && isLongDead(tree, id, mate, thisYear) ? mate : undefined }
  })
}

function familySearches (tree, person, me, finder, thisYear) {
  return mates(tree, person, finder, thisYear).flatMap(({ family, mate: other }, i) => {
    const [father, mother] = me.isWoman ? [other, me] : [me, other]
    const county = (me.near ?? other?.near)?.county
    const suffix = i ? `-${i + 1}` : ''
    const withWhom = other?.first ? ` med ${other.first} ${other.last}`.trimEnd() : ''
    const found = []
    if (WEDDINGS_IN.has(county) && father && mother) {
      const years = yearsOf((family.get('MARR') ?? []).map(e => e.DATE).find(Boolean) ?? '')
      found.push(link('Familj', 'vigselregister' + suffix, `Vigsel${withWhom}`, 'vigseldag och hemsocknar', 'vigselregister/',
        { Brudgum_fornamn: father.first, Brudgum_efternamn: familyName(father.last), Brud_fornamn: mother.first, Brud_efternamn: familyName(mother.last), DatumFran: years?.first, DatumTill: years?.last }))
    }
    const years = childYears(father, mother)
    if (!father?.first || !years) return found
    if (BIRTHS_IN.has(county)) {
      found.push(link('Familj', 'fodelseregister-barn' + suffix, `Barn${withWhom}`, 'hittar även barn som saknas i trädet', 'fodelseregister/',
        { Far_fornamn: father.first, Far_efternamn: familyName(father.last), Mor_fornamn: mother?.first, DatumFran: years.first, DatumTill: years.last }))
    }
    if (DEATHS_IN.has(county)) {
      found.push(link('Familj', 'dodregister-barn' + suffix, 'Barn som dog unga', 'dödsorsak, med fadern som anhörig', 'dodregister/',
        { Anhorig_fornamn: father.first, Anhorig_efternamn: familyName(father.last), DatumFran: years.first, DatumTill: years.last + 20 }))
    }
    return found
  })
}

/** The years a couple could have children. */
export function childYears (father, mother) {
  const [his, hers] = [father?.birth.years, mother?.birth.years]
  if (!his && !hers) return null
  const last = [hers ? hers.last + 50 : his.last + 70, mother?.death.years?.last, father?.death.years && father.death.years.last + 1].filter(Number.isFinite)
  return { first: hers ? hers.first + 15 : his.first + 16, last: Math.min(...last) }
}

function deathSearches ({ first, last, death, near }) {
  const { years, parish } = death
  const county = (parish ?? near)?.county
  const name = { Fornamn: first, Efternamn: familyName(last) }
  const found = []
  if (DEATHS_IN.has(county)) found.push(link('Död och arv', 'dodregister', 'Död- och begravningsregister', 'ålder och dödsorsak', 'dodregister/', { ...name, DatumFran: years?.first, DatumTill: years?.last }))
  found.push(...parishRecords('Död och arv', 'Död', death))
  if (county && !NO_ESTATES_IN.has(county)) found.push(link('Död och arv', 'bouppteckningar', 'Bouppteckning', 'arvingar, ägodelar och skulder', 'bouppteckningar/', { ...name, DatumFran: years?.first, DatumTill: years && years.last + 2 }))
  return found
}

function everydaySearches (tree, person, { first, last, isWoman, birth, death }) {
  const born = birth.years
  if (!born) return []
  const until = death.years?.last ?? born.last + LONGEST_LIFE
  const name = { Fornamn: first, Efternamn: familyName(last) }
  const found = []
  const censuses = CENSUSES.filter(year => year >= born.first && year <= until)
  if (censuses.length) {
    found.push(link('Vardag', 'folkrakningar', `Folkräkningar ${censuses[0]}–${censuses.at(-1)}`, 'hushåll, yrke och hemort', 'folkrakningar/',
      { ...name, DatumFran: born.first - 1, DatumTill: born.last + 1, ...Object.fromEntries(censuses.map(year => ['Folk' + year, 'true'])) }))
  }
  if (!isWoman && until >= 1750 && born.first <= 1900) found.push(link('Vardag', 'sjomanshus', 'Sjömanshus', 'för den som gick till sjöss', 'sjomanshus/', { ...name, DatumFran: born.first - 1, DatumTill: born.last + 1 }))
  if (tree.events(person, 'OCCU').some(e => SOLDIER.test(e.value))) found.push(link('Vardag', 'generalmonsterrullor', 'Generalmönsterrullor', 'soldater, ordnade efter regemente och kompani', 'generalmonsterrullor'))
  if (!isWoman && until >= 1876 && born.first <= 1915) found.push(link('Brott och domstol', 'frigivna-straffarbetsfangar', 'Frigivna straffarbetsfångar', 'brott, straff och ofta foto, 1876–1939', 'frigivna-straffarbetsfangar/', { ...name, Fodd: born.first === born.last ? born.first : null }))
  return found
}

function wideSearches ({ first, last, near }) {
  const parish = near?.parish
  const found = [
    link('Brott och domstol', 'text', 'Domböcker och annan handskrift', 'text som är tolkad av AI, så prova andra stavningar', '', { Sokord: [first, last, parish].filter(Boolean).join(' '), TranskriberadText: 'true' }),
    link('Brott och domstol', 'domstolsarkiv', 'Domstolsarkiv', 'brott, tvister, arv och köp; välj det härad som socknen hör till', 'domstolsarkiv')]
  if (parish) {
    found.push(link('Socknen', 'kyrkoarkiv', `Kyrkböcker för ${parish}`, 'födda, vigda, döda, flyttade och husförhör, som bilder', 'kyrkoarkiv', { Arkivsok: parish }),
      link('Socknen', 'rosenberg', `Gårdar och byar i ${parish}`, 'Rosenbergs lexikon från 1880-talet, med härad', 'rosenberg/', { Forsamling: parish }))
  }
  return found
}

/** A finder that reads the places of person number i as the map does, where a name fits several. */
export function asOnMap (finder, { l, p }, i) {
  const chosen = new Map(p[i][6].map(([, location,,, text]) => [text, l[location]]))
  return {
    locate (text) {
      const found = finder.locate(text)
      const at = chosen.get(text)
      const same = at && found?.options.find(o => o.lat === at[0] && o.lon === at[1])
      return same ? { ...found, options: [same] } : found
    }
  }
}

/** [{group, register, title, note, url}], or null for someone who may be alive. */
export function archiveSearches (tree, person, finder, thisYear = new Date().getFullYear()) {
  const me = facts(tree, person, finder)
  if (!isLongDead(tree, person, me, thisYear)) return null
  if (!me.first || /^(?:okänd|unknown|\W+)$/i.test(me.first)) return wideSearches(me).filter(s => s.group === 'Socknen')
  const all = [...birthSearches(me), ...familySearches(tree, person, me, finder, thisYear), ...deathSearches(me), ...everydaySearches(tree, person, me), ...wideSearches(me)]
  return [...Map.groupBy(all, s => s.group).values()].flat()
}
