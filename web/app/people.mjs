// Builds the map's data: every direct ancestor with the places in their life.
import { swedishDate } from './gedcom.mjs'
import { choose, FARM, REGION } from './places.mjs'

const [BORN, LIVED, MARRIED, DIED, CHILD_BORN] = [0, 1, 2, 3, 4]
/** GEDCOM tag → [kind, symbol in icons.mjs, text] */
const KINDS = {
  BIRT: [BORN, 'birth', 'född'],
  CHR: [BORN, 'baptism', 'döpt'],
  BAPM: [BORN, 'baptism', 'döpt'],
  DEAT: [DIED, 'death', 'död'],
  BURI: [DIED, 'burial', 'begravd'],
  RESI: [LIVED, 'home', 'bosatt'],
  CENS: [LIVED, 'home', 'folkräknad'],
  OCCU: [LIVED, 'work', 'verksam'],
  EMIG: [LIVED, 'move', 'utvandrade'],
  IMMI: [LIVED, 'move', 'invandrade'],
  CONF: [LIVED, 'other', 'konfirmerad'],
  EDUC: [LIVED, 'other', 'utbildning'],
  PROB: [LIVED, 'other', 'bouppteckning'],
  MARR: [MARRIED, 'wedding', 'vigd']
}
/** What a self-named event is about, by words in its type. */
const TYPES = [
  [/^marr|vigsel|gift/i, KINDS.MARR],
  [/^mov|flytt|settle|emigr|immigr|passenger/i, [LIVED, 'move', 'flyttade']],
  [/milit|soldat|war\b|krig/i, [LIVED, 'soldier', 'militärtjänst']],
  [/resid|bosatt|bodde/i, KINDS.RESI]
]
const YEARS_NO_ONE_OUTLIVES = 110

/** Places that share a label or, for farms, a spot become one location. */
class Locations {
  rows = []
  index = new Map()

  add ({ lat, lon, label, precision }) {
    const key = precision === FARM ? `${lat.toFixed(2)} ${lon.toFixed(2)} ${label.split(',')[0]}` : label
    if (!this.index.has(key)) {
      this.index.set(key, this.rows.length)
      this.rows.push([lat, lon, label, precision])
    }
    return this.index.get(key)
  }
}

function describe (tag, { value, TYPE }) {
  if (tag === 'OCCU' && value) return [LIVED, 'work', `verksam (${value.split(' - ')[0]})`]
  const known = KINDS[tag] ?? TYPES.find(([words]) => words.test(TYPE ?? ''))?.[1]
  return known ?? [LIVED, 'other', TYPE ? `händelse: ${TYPE}` : 'händelse']
}

/** [{kind, symbol, text, date, place}] as written in the file. */
function writtenEvents (tree, person) {
  const own = [...tree.people.get(person)].flatMap(([tag, entries]) => entries.filter(e => e.PLAC).map(e => {
    const [kind, symbol, text] = describe(tag, e)
    return { kind, symbol, text, date: e.DATE ?? '', place: e.PLAC }
  }))
  const weddings = tree.ownFamilies(person).flatMap(f => (f.get('MARR') ?? []).filter(e => e.PLAC)
    .map(e => ({ kind: MARRIED, symbol: 'wedding', text: 'vigd', date: e.DATE ?? '', place: e.PLAC })))
  return [...own, ...weddings]
}

/** Decide where every written place is. The same text always means the same place. */
function placeAll (written, relativesOf, finder) {
  const located = new Map()
  const usedBy = new Map()
  for (const [person, events] of written) {
    for (const { place } of events) {
      if (!located.has(place)) { located.set(place, finder.locate(place)); usedBy.set(place, new Set()) }
      usedBy.get(place).add(person)
    }
  }
  const certain = place => { const l = located.get(place); return l && !l.guess && l.options.length === 1 && l.options[0].precision !== REGION ? [l.options[0]] : [] }
  const family = [...located.keys()].flatMap(certain)
  const placesOf = person => (written.get(person) ?? []).flatMap(e => certain(e.place))
  return new Map([...located].map(([place, l]) => {
    if (!l) return [place, null]
    const relatives = l.options.length > 1 || l.guess ? [...usedBy.get(place)].flatMap(p => [p, ...relativesOf(p)]).flatMap(placesOf) : []
    return [place, choose(l, relatives, family)]
  }))
}

/** Where the children were born: a hint of where the parent lived, not proof. */
function childrenEvents (children, lived, locations) {
  const born = new Map()
  for (const c of children) {
    const at = locations.add(c.found)
    born.set(at, [...(born.get(at) ?? []), c])
  }
  return [...born].filter(([at]) => !lived.has(at)).map(([at, list]) => {
    list.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999))
    const years = list.map(c => c.year).filter(Boolean)
    const names = list.slice(0, 4).map(c => c.name).join(', ') + (list.length > 4 ? ' m.fl.' : '')
    return [CHILD_BORN, at, `barn fött här: ${names}`, [...new Set([years[0], years.at(-1)])].filter(Boolean).join('–'), list[0].place, 0, 'child']
  })
}

export function build (tree, root, finder, thisYear = new Date().getFullYear()) {
  const generation = tree.generations(root)
  const people = [...generation.keys()]
  const number = new Map(people.map((p, i) => [p, i]))
  // A child outside the direct line may be alive: only name those who cannot be.
  const mayBeNamed = c => generation.has(c) || (tree.year(c, 'BIRT') ?? Infinity) < thisYear - YEARS_NO_ONE_OUTLIVES
  const childrenOf = new Map(people.map(p => [p, generation.get(p) > 1 ? tree.children(p).filter(mayBeNamed) : []]))

  const written = new Map(people.map(p => [p, writtenEvents(tree, p)]))
  for (const child of [...childrenOf.values()].flat()) {
    const place = tree.first(child, 'BIRT', 'PLAC')
    if (place && !written.has(child)) written.set(child, [{ place }])
  }
  const found = placeAll(written, p => [...tree.parents(p), ...tree.children(p)], finder)

  const locations = new Locations()
  const missing = new Map()
  const describePerson = person => {
    const events = []
    for (const e of written.get(person)) {
      const at = found.get(e.place)
      if (!at) { missing.set(e.place, [...(missing.get(e.place) ?? []), number.get(person)]); continue }
      const row = [e.kind, locations.add(at), e.text, swedishDate(e.date), e.place, Number(at.guess), e.symbol]
      if (!events.some(r => String(r) === String(row))) events.push(row)
    }
    const children = childrenOf.get(person)
      .map(c => ({ name: tree.name(c), year: tree.year(c, 'BIRT'), place: tree.first(c, 'BIRT', 'PLAC') }))
      .map(c => ({ ...c, found: found.get(c.place) }))
      .filter(c => c.found && c.found.precision !== REGION)
    const lived = new Set(events.filter(e => e[0] === LIVED).map(e => e[1]))
    return [...events, ...childrenEvents(children, lived, locations)]
  }

  const grandparents = tree.parents(root).flatMap(p => tree.parents(p))
  const lines = grandparents.map(g => tree.generations(g))
  const rows = people.map(person => [
    tree.name(person), generation.get(person), tree.year(person, 'BIRT') ?? 0, tree.year(person, 'DEAT') ?? 0,
    lines.flatMap((line, i) => line.has(person) ? [i] : []),
    tree.parents(person).map(p => number.get(p)), describePerson(person), tree.sex(person)])
  return {
    ids: people,
    p: rows,
    l: locations.rows,
    b: grandparents.map(g => tree.name(g)),
    u: [...missing].sort((a, b) => a[0].localeCompare(b[0], 'sv'))
  }
}
