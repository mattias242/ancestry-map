// Questions to other archives and trees than the National Archives. Like matches.mjs, this module
// sends nothing: lookup.mjs does, when a button is pressed.
import { facts, isLongDead } from './archives.mjs'
import { nameKey } from './names.mjs'

const CENSUS = 1910
const LONGEST_LIFE = 100
/** A census that knows only the year of birth is asked for so many years at the most. */
const MOST_YEARS = 5

/** [{kind: 'people', title, receiver, path, ask, fit}]; none for someone who may be alive. */
export function questionsAbroad (tree, person, finder, thisYear = new Date().getFullYear()) {
  const me = facts(tree, person, finder)
  const born = me.birth.years
  if (!isLongDead(tree, person, me, thisYear) || !me.first || !me.last || !born) return []
  const until = me.death.years?.last ?? born.last + LONGEST_LIFE
  const events = [me.birth, me.death, me.home]
  const countries = new Set(events.map(e => e.country).filter(Boolean))
  const name = { first_name: me.first, last_name: me.last }
  const fit = { born: born.first === born.last ? born.first : null, places: events.map(e => nameKey(e.place.split(',')[0])).filter(Boolean) }
  const question = (title, receiver, path, first, last) => ({ kind: 'people', title, receiver, path, ask: { ...name, year_min: first, year_max: last }, fit })
  const found = []
  if (countries.has('NO') && born.first <= CENSUS && until >= CENSUS && born.last - born.first <= MOST_YEARS - 3) {
    found.push(question('Norska folkräkningen 1910', 'norska Digitalarkivet', 'norway', born.first - 1, born.last + 1))
  }
  if (countries.has('NL') || countries.has('BE')) found.push(question('Nederländska och belgiska arkiv', 'Open Archives i Nederländerna', 'openarchives', born.first, Math.min(until, thisYear)))
  return [...found, question('Andras släktträd på WikiTree', 'WikiTree i USA', 'wikitree', born.first, born.last)]
}

/** The hits, those of the right place and year first. */
export function closest ({ fit }, hits) {
  const score = hit => fit.places.filter(p => nameKey(hit.place ?? '').includes(p)).length * 2 + (fit.born && Number(hit.born?.slice(0, 4)) === fit.born ? 1 : 0)
  return hits.map(hit => ({ ...hit, score: score(hit) })).sort((a, b) => b.score - a.score)
}
