// Questions to the National Archives about one person, and how well each answer fits the tree.
//
// This module sends nothing: a question holds only what `ask` says, and lookup.mjs sends it when
// the button is pressed. People who may be alive are never part of one.
import { BIRTHS_IN, childYears, facts, isLongDead, mates, MAY_BE_ALIVE, WEDDINGS_IN, yearsOf } from './archives.mjs'
import { span } from './dates.mjs'
import { fits, nameKey, patronymic, sameName } from './names.mjs'

const COUNTY = { K: 'Blekinge län', I: 'Gotlands län', N: 'Hallands län', Z: 'Jämtlands län', L: 'Skåne län', M: 'Skåne län', Y: 'Västernorrlands län' }
/** A baptism can be this many days after the birth. */
const UNTIL_BAPTISM = 30

const fullName = ({ first, last }) => `${first} ${last}`.trim()
const filled = question => Object.fromEntries(Object.entries(question).filter(([, value]) => value))

function birthQuestion (tree, person, me, county, known) {
  const { years, parish } = me.birth
  if (!me.first || !years || !BIRTHS_IN.has(county)) return []
  const parents = tree.parents(person).filter(p => isLongDead(tree, p, known.facts(p), known.thisYear)).map(known.facts)
  const father = parents.find(p => !p.isWoman && p.first && p.last)
  const mother = parents.find(p => p.isWoman && p.first)
  if (!father && !parish) return []
  return [{
    kind: 'birth',
    title: 'Födelse',
    path: 'births',
    ask: filled({ first_name: me.first, fathers_name: father && fullName(father), mothers_name: father && mother?.first, year_min: years.first - 2, year_max: years.last + 2, place: father ? COUNTY[county] : parish.parish }),
    fit: { born: span(tree.first(person, 'BIRT', 'DATE')), parishes: parish ? [parish.parish] : [], mother, patronymic: father ? null : patronymic(me.last) }
  }]
}

function familyQuestions (tree, person, me, county, { finder, thisYear }) {
  return mates(tree, person, finder, thisYear).flatMap(({ family, mate }) => {
    const [father, mother] = me.isWoman ? [mate, me] : [me, mate]
    const years = childYears(father, mother)
    if (!father?.first || !father.last || !years) return []
    const parishes = [me, mate].flatMap(p => p ? [p.birth.parish, p.death.parish, p.near] : []).filter(Boolean).map(p => p.parish)
    const last = Math.min(years.last, thisYear - MAY_BE_ALIVE)
    const children = (family.get('CHIL') ?? []).map(e => e.value).filter(c => tree.people.has(c))
      .map(c => ({ given: tree.nameParts(c).given, years: yearsOf(tree.first(c, 'BIRT', 'DATE')) }))
    const withWhom = mate?.first ? ` med ${fullName(mate)}` : ''
    const found = []
    if (mother?.first && WEDDINGS_IN.has(county) && years.first <= last) {
      const wedding = yearsOf((family.get('MARR') ?? []).map(e => e.DATE).find(Boolean) ?? '')
      found.push({
        kind: 'wedding',
        title: 'Vigsel' + withWhom,
        path: 'weddings',
        ask: filled({ grooms_name: fullName(father), brides_name: mother.first, year_min: wedding ? wedding.first - 1 : years.first, year_max: wedding ? wedding.last + 1 : Math.min(last, father.death.years?.last ?? last), county: COUNTY[county] }),
        fit: { parishes, mother }
      })
    }
    if (BIRTHS_IN.has(county) && years.first <= last) {
      found.push({
        kind: 'children',
        title: 'Barn' + withWhom,
        path: 'births',
        ask: filled({ fathers_name: fullName(father), mothers_name: mother?.first, year_min: years.first, year_max: last, place: COUNTY[county] }),
        fit: { parishes, mother, children }
      })
    }
    return found
  })
}

/** [{kind, title, path, ask, fit}], or null for someone who may be alive. */
export function questions (tree, person, finder, thisYear = new Date().getFullYear()) {
  const known = { finder, thisYear, facts: p => facts(tree, p, finder) }
  const me = known.facts(person)
  if (!isLongDead(tree, person, me, thisYear)) return null
  const near = [person, ...tree.parents(person), ...tree.children(person)].map(p => known.facts(p).near).find(Boolean)
  return [...birthQuestion(tree, person, me, near?.county, known), ...familyQuestions(tree, person, me, near?.county, known)]
}

// --- How well an answer fits ---

/** "Persson, Anders" → "Persson" */
const familyOf = name => name?.includes(',') ? name.split(',')[0].trim() : ''

function dayNote (born, date) {
  const day = Date.parse(date) / 86400000
  if (!born || Number.isNaN(day)) return null
  if (born.from !== born.to) return day >= born.from && day <= born.to ? [1, 'inom trädets datum'] : null
  const late = day - born.from
  if (late === 0) return [4, 'samma dag som i trädet']
  if (late > 0 && late <= UNTIL_BAPTISM) return [3, `${late} ${late === 1 ? 'dag' : 'dagar'} efter trädets datum, kan vara dopdagen`]
  return [-1, 'annat datum än i trädet']
}

function motherNote (mother, hit) {
  const inBook = familyOf(hit.mothersName ?? hit.bridesName)
  if (!mother?.last || !inBook) return null
  const [a, b] = [patronymic(mother.last), patronymic(inBook)]
  const who = hit.bridesName ? ['brudens', 'bruden'] : ['moderns', 'modern']
  if (sameName(mother.last, inBook) || (a && b && fits(a.stem, b.stem))) return [2, `${who[0]} namn stämmer`]
  return a && b ? [-3, `${who[1]} heter ${inBook} i boken`] : null
}

/** Without a known father, his first name must be the one in the child's patronymic. */
function fatherNote (name, hit) {
  const given = hit.fathersName?.split(',').at(-1).trim()
  if (!name || !given) return null
  return fits(name.stem, given) ? [2, 'faderns förnamn passar efternamnet'] : [-5, 'faderns förnamn passar inte efternamnet']
}

const parishNote = (parishes, parish) => parish && parishes.some(p => nameKey(p) === nameKey(parish)) ? [2, 'samma socken'] : null

function isInTree (children, hit) {
  const year = Number(hit.date?.slice(0, 4))
  const names = (hit.childsName ?? '').split(/[\s,]+/).filter(Boolean)
  return children.some(c => c.years && year >= c.years.first - 1 && year <= c.years.last + 1 &&
    (!names.length || names.some(n => c.given.split(/\s+/).some(g => sameName(n, g)))))
}

/** The hits with {score, notes, inTree}, the best first. */
export function rank ({ fit }, hits) {
  return hits.map(hit => {
    const notes = [dayNote(fit.born, hit.date), parishNote(fit.parishes, hit.parish), motherNote(fit.mother, hit), fatherNote(fit.patronymic, hit)].filter(Boolean)
    return { ...hit, score: notes.reduce((sum, [points]) => sum + points, 0), notes: notes.map(([, text]) => text), inTree: fit.children ? isInTree(fit.children, hit) : null }
  }).sort((a, b) => b.score - a.score || String(a.date).localeCompare(String(b.date)))
}
