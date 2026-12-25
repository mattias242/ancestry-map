// Looks for mistakes in a family tree: impossible dates, mixed up people and copied guesses.
//
// A date is the span of days it can mean (dates.mjs), and a rule only speaks up when every
// day in it would be wrong. So "about 1840" never gives a false alarm for a year or two.
import { exists, lacksDigit, span, YEAR } from './dates.mjs'
import { swedishDate } from './gedcom.mjs'
import { fits, nameKey, patronymic } from './names.mjs'
import { distance, REGION } from './places.mjs'

export const [IMPOSSIBLE, UNLIKELY, HINT] = [0, 1, 2]

const MONTH = YEAR / 12
const OTHERS_TREES = /web ?site|webbplats|webbsida|släktsida|släktträd|slakttrad|släktforskning|family tree|family site|wikitree|myheritage|\bgeni\b|smart match|mina förfäder|och släkt/i
// What happens in life, in order. [tag, noun]
const BIRTHS = ['BIRT', 'CHR', 'BAPM']
const LIFE = { RESI: 'bosatt', OCCU: 'yrke', EDUC: 'utbildning', CONF: 'konfirmerad', IMMI: 'invandrad', EMIG: 'utvandrad', CENS: 'folkräknad' }
// Ages of parents: [impossible below, unlikely below, unlikely above, impossible above]
const AGES = { mother: [11, 15, 50, 55], father: [12, 16, 75, 95] }
const PATRONYMICS_UNTIL = 1870
const FAR = 250 // km

const years = days => Math.floor(days / YEAR)
const surely = { before: (a, b) => a && b && a.to < b.from }

class Review {
  findings = []

  constructor (tree, finder, thisYear) {
    this.tree = tree
    this.finder = finder
    this.today = span(String(thisYear)).to
    this.spans = new Map()
  }

  add (kind, level, people, text) { this.findings.push({ kind, level, people, text }) }

  name (person) { return this.tree.name(person) }
  date (person, tag) { return this.tree.first(person, tag, 'DATE') }

  span (text) {
    if (!this.spans.has(text)) this.spans.set(text, span(text))
    return this.spans.get(text)
  }

  /** When someone was born, going by the baptism if there is no birth. */
  birth (person) { return this.span(BIRTHS.map(tag => this.date(person, tag)).find(Boolean) ?? '') }
  death (person) { return this.span(this.date(person, 'DEAT')) ?? this.lastDay(this.span(this.date(person, 'BURI'))) }
  lastDay (buried) { return buried && { from: -Infinity, to: buried.to } }

  /** "född 3 maj 1840" */
  born (person) {
    const text = BIRTHS.map(tag => this.date(person, tag)).find(Boolean)
    return text ? 'född ' + swedishDate(text) : 'okänt födelseår'
  }

  died (person) { return 'död ' + swedishDate(this.date(person, 'DEAT') || this.date(person, 'BURI')) }
}

// --- One person ---

function checkDates (r, person) {
  const written = [...r.tree.people.get(person).values()].flat().map(e => e.DATE).filter(Boolean)
  for (const date of new Set(written)) {
    if (lacksDigit(date)) r.add('date', IMPOSSIBLE, [person], `${r.name(person)}: årtalet ${swedishDate(date)} ser ut att sakna en siffra. Det räknas inte med i de andra kontrollerna.`)
    if (!exists(date)) r.add('date', IMPOSSIBLE, [person], `${r.name(person)}: datumet ${swedishDate(date)} finns inte.`)
    if (r.span(date)?.from > r.today) r.add('date', IMPOSSIBLE, [person], `${r.name(person)}: datumet ${swedishDate(date)} har inte varit än.`)
  }
}

function checkOrder (r, person) {
  const [birth, death, burial] = [r.birth(person), r.span(r.date(person, 'DEAT')), r.span(r.date(person, 'BURI'))]
  const say = text => r.add('order', IMPOSSIBLE, [person], `${r.name(person)} ${text}.`)
  const deadBeforeBirth = surely.before(death ?? burial, birth)
  if (deadBeforeBirth) { say(`är ${r.died(person)}, före födelsen (${r.born(person)})`); return }
  if (surely.before(burial, death)) say(`är begravd ${swedishDate(r.date(person, 'BURI'))} men ${r.died(person)}`)
  if (surely.before(r.span(r.date(person, 'CHR') || r.date(person, 'BAPM')), r.span(r.date(person, 'BIRT')))) say(`är döpt ${swedishDate(r.date(person, 'CHR') || r.date(person, 'BAPM'))} men ${r.born(person)}`)
  for (const [tag, what] of Object.entries(LIFE)) {
    for (const { DATE: date = '' } of r.tree.events(person, tag)) {
      if (surely.before(r.span(date), birth)) say(`är antecknad som ${what} ${swedishDate(date)}, före födelsen (${r.born(person)})`)
      if (surely.before(r.death(person), r.span(date))) say(`är antecknad som ${what} ${swedishDate(date)}, efter sin död (${r.died(person)})`)
    }
  }
}

function checkAge (r, person) {
  const [birth, death] = [r.birth(person), r.death(person)]
  if (!birth || !death) return
  const youngest = years(death.from - birth.to)
  if (youngest <= 104 || youngest === Infinity) return
  r.add('age', youngest >= 115 ? IMPOSSIBLE : UNLIKELY, [person], `${r.name(person)} skulle ha blivit minst ${youngest} år (${r.born(person)}, ${r.died(person)}).`)
}

function checkConflicts (r, person) {
  for (const [tag, what] of [['BIRT', 'födelser'], ['DEAT', 'dödsfall']]) {
    const dates = [...new Set(r.tree.events(person, tag).map(e => e.DATE).filter(d => d && r.span(d)))]
    const apart = dates.some((a, i) => dates.slice(i + 1).some(b => Math.max(r.span(a).from - r.span(b).to, r.span(b).from - r.span(a).to) > YEAR))
    if (apart) r.add('conflict', HINT, [person], `${r.name(person)} har flera olika ${what}: ${dates.map(swedishDate).join(', ')}. Kan två personer ha blandats ihop?`)
  }
}

// --- Parents and children ---

const role = (r, parent) => r.tree.sex(parent) === 'F' ? 'modern' : 'fadern'

function checkParentAge (r, parent, children) {
  const birth = r.birth(parent)
  if (!birth) return
  const [never, seldom, late, tooLate] = AGES[r.tree.sex(parent) === 'F' ? 'mother' : 'father']
  const aged = children.map(child => ({ child, born: r.birth(child) })).filter(c => c.born)
    .map(({ child, born }) => ({ child, oldest: (born.to - birth.from) / YEAR, youngest: (born.from - birth.to) / YEAR, typical: (born.from + born.to - birth.from - birth.to) / 2 / YEAR }))
  const report = (kind, wrong, impossible) => {
    const hits = aged.filter(wrong)
    if (!hits.length) return
    const worst = hits.reduce((a, b) => Math.abs(b.typical - 30) > Math.abs(a.typical - 30) ? b : a)
    const age = Math.round(worst.typical)
    const how = age === 0 ? `ungefär samtidigt som ${role(r, parent)} ${r.name(parent)} (${r.born(parent)})`
      : age < 0 ? `${-age} år innan ${role(r, parent)} ${r.name(parent)} föddes (${r.born(parent)})`
      : `när ${role(r, parent)} ${r.name(parent)} (${r.born(parent)}) var ${Number.isFinite(age) ? 'ungefär ' + age : 'mer än ' + Math.floor(worst.youngest)} år`
    const more = hits.length > 1 ? ` Det gäller också ${hits.filter(h => h !== worst).map(h => `${r.name(h.child)} (${r.born(h.child)})`).join(', ')}.` : ''
    r.add(kind, hits.some(impossible) ? IMPOSSIBLE : UNLIKELY, [parent, ...hits.map(h => h.child)], `${r.name(worst.child)} är ${r.born(worst.child)}, ${how}.${more}`)
  }
  report('parent-young', c => c.oldest < seldom, c => c.oldest < never)
  report('parent-old', c => c.youngest > late, c => c.youngest > tooLate)
}

function checkParentDead (r, parent, children) {
  const death = r.death(parent)
  if (!death) return
  // A father can die before the birth, a mother cannot.
  const limit = death.to + (r.tree.sex(parent) === 'F' ? 1 : 10 * MONTH)
  const reported = r.findings.filter(f => f.level === IMPOSSIBLE && f.kind.startsWith('parent-') && f.people[0] === parent).flatMap(f => f.people)
  const late = children.filter(child => r.birth(child)?.from > limit && !reported.includes(child))
  if (!late.length) return
  r.add('parent-dead', IMPOSSIBLE, [parent, ...late], `${late.map(c => `${r.name(c)} (${r.born(c)})`).join(', ')} ${late.length > 1 ? 'är födda' : 'är född'} efter att ${role(r, parent)} ${r.name(parent)} dog (${r.died(parent)}).`)
}

function checkSiblingDates (r, mother, children) {
  const born = children.map(child => ({ child, at: r.span(r.date(child, 'BIRT')) })).filter(c => c.at && Number.isFinite(c.at.from + c.at.to)).sort((a, b) => a.at.from - b.at.from)
  born.slice(1).forEach((b, i) => {
    const a = born[i]
    const [least, most] = [b.at.from - a.at.to, b.at.to - a.at.from]
    if (least > 3 && most < 8 * MONTH) r.add('siblings-close', least < 6 * MONTH ? IMPOSSIBLE : UNLIKELY, [b.child, a.child, mother], `${r.name(a.child)} (${r.born(a.child)}) och ${r.name(b.child)} (${r.born(b.child)}) har samma mor, ${r.name(mother)}, men är födda med bara ungefär ${Math.round(least / MONTH)} månader emellan.`)
  })
}

function checkSiblingNames (r, children) {
  const byName = Map.groupBy(children.filter(c => r.tree.nameParts(c).given), c => nameKey(r.tree.nameParts(c).given))
  for (const same of byName.values()) {
    if (same.length < 2) continue
    const [first, second] = same.toSorted((a, b) => (r.birth(a)?.from ?? 0) - (r.birth(b)?.from ?? 0))
    const [death, birth] = [r.death(first), r.birth(second)]
    if (birth && r.birth(first)?.to >= birth.from) {
      r.add('duplicate', HINT, [first, second], `Syskonen ${r.name(first)} (${r.born(first)}) och ${r.name(second)} (${r.born(second)}) har samma förnamn och födelseår. Kan det vara samma person?`)
      continue
    }
    // Naming a child after a dead sibling was common. Only a first child known to be alive is strange.
    if (!death || !birth || death.from <= birth.to) continue
    r.add('sibling-name', UNLIKELY, [first, second], `Syskonen ${r.name(first)} (${r.born(first)}) och ${r.name(second)} (${r.born(second)}) har samma förnamn, fast den första levde när den andra föddes. Kan det vara samma person?`)
  }
}

function checkPatronymic (r, child) {
  const { family, given } = r.tree.nameParts(child)
  const found = patronymic(family || given.split(' ').at(-1))
  const born = r.birth(child)
  // A woman with a -son name often has it from her husband.
  if (!found || (!found.daughter && r.tree.sex(child) === 'F') || !born || born.to > span(String(PATRONYMICS_UNTIL)).to) return
  const father = r.tree.parents(child).find(p => r.tree.sex(p) !== 'F')
  if (!father) return
  const his = r.tree.nameParts(father)
  if (!his.given || /okänd|unknown|^\W*$|^n\.? ?n\b/i.test(his.given) || fits(found.stem, his.given)) return
  // A son could take over his father's -son name in the 19th century.
  if (!found.daughter && nameKey(his.family) === nameKey(family) && born.to > span('1800').from) return
  r.add('patronymic', HINT, [child, father], `${r.name(child)} (${r.born(child)}) har ett efternamn som inte passar med faderns förnamn: ${r.name(father)}. Kan det vara fel far?`)
}

function checkDistances (r, children) {
  if (!r.finder) return
  const placed = children.map(child => ({ child, text: r.tree.first(child, 'BIRT', 'PLAC') })).map(c => ({ ...c, at: c.text && r.finder.locate(c.text) }))
    .filter(c => c.at && !c.at.guess && c.at.options.length === 1 && c.at.options[0].precision !== REGION).map(c => ({ ...c, at: c.at.options[0] }))
  if (placed.length < 3) return
  for (const c of placed) {
    const others = placed.filter(o => o !== c)
    const nearest = Math.min(...others.map(o => distance(o.at, c.at)))
    const together = others.every(o => distance(o.at, others[0].at) < 60)
    if (together && nearest > FAR) r.add('far', HINT, [c.child], `${r.name(c.child)} är född i ”${c.text}”, ${Math.round(nearest / 10) * 10} km från alla sina syskon (”${others[0].text}”). Kan det vara en annan person med samma namn?`)
  }
}

// --- Couples ---

function checkCouple (r, family) {
  const [husband, wife] = ['HUSB', 'WIFE'].map(tag => (family.get(tag) ?? []).map(e => e.value).find(p => r.tree.people.has(p)))
  const couple = [husband, wife].filter(Boolean)
  const wedding = (family.get('MARR') ?? []).map(e => e.DATE).find(Boolean) ?? ''
  const when = r.span(wedding)
  const problems = []
  let level = UNLIKELY
  for (const person of couple) {
    const birth = r.birth(person)
    const oldest = when && birth ? (when.to - birth.from) / YEAR : Infinity
    if (oldest < 15) {
      problems.push(oldest < 0 ? `${r.name(person)} inte var född (${r.born(person)})` : `${r.name(person)} var högst ${Math.floor(oldest)} år (${r.born(person)})`)
      if (oldest < 10) level = IMPOSSIBLE
    }
    if (surely.before(r.death(person), when)) { problems.push(`${r.name(person)} var död (${r.died(person)})`); level = IMPOSSIBLE }
  }
  if (problems.length) r.add('wedding', level, couple, `Vigseln ${swedishDate(wedding)} mellan ${couple.map(p => r.name(p)).join(' och ')} skedde när ${problems.join(' och ')}.`)
  if (r.tree.sex(husband) === 'F' && r.tree.sex(wife) === 'M') r.add('sex', HINT, couple, `${r.name(husband)} står som man i äktenskapet men som kvinna i sina uppgifter, och tvärtom för ${r.name(wife)}.`)
  if (couple.length < 2) return
  const [his, hers] = couple.map(p => r.tree.parents(p))
  if (husband === wife || his.includes(wife) || hers.includes(husband) || (his.length && his.length === hers.length && his.every(p => hers.includes(p)))) {
    r.add('couple-kin', UNLIKELY, couple, `${r.name(husband)} och ${r.name(wife)} står som ett par, men också som ${his.includes(wife) || hers.includes(husband) ? 'förälder och barn' : 'syskon'}.`)
  }
}

// --- The whole tree ---

/** People who are their own ancestors, one group for each loop. */
function checkLoops (r) {
  const done = new Set()
  for (const start of r.tree.people.keys()) {
    const path = []
    const onPath = new Set()
    const stack = [[start, 0]]
    while (stack.length) {
      const top = stack.at(-1)
      const [person, next] = top
      if (next === 0) {
        if (done.has(person)) { stack.pop(); continue }
        path.push(person)
        onPath.add(person)
      }
      const parent = r.tree.parents(person)[next]
      top[1]++
      if (parent === undefined) {
        stack.pop()
        path.pop()
        onPath.delete(person)
        done.add(person)
      } else if (onPath.has(parent)) {
        const loop = path.slice(path.indexOf(parent))
        r.add('loop', IMPOSSIBLE, loop, `${loop.map(p => r.name(p)).join(' → ')} → ${r.name(parent)}: personerna är anor till sig själva.`)
      } else if (!done.has(parent)) stack.push([parent, 0])
    }
  }
}

function checkDuplicates (r) {
  const named = [...r.tree.people.keys()].filter(p => { const { given, family } = r.tree.nameParts(p); return given && family })
  const reported = new Set(r.findings.filter(f => f.kind === 'duplicate').map(f => f.people.toSorted().join()))
  for (const same of Map.groupBy(named, p => nameKey(r.name(p))).values()) {
    const left = same.filter(p => r.birth(p))
    for (const [i, a] of left.entries()) {
      const twins = left.slice(i + 1).filter(b => isSamePerson(r, a, b))
      if (!twins.length || reported.has([a, ...twins].sort().join())) continue
      r.add('duplicate', HINT, [a, ...twins], `${r.name(a)} (${r.born(a)}) kan finnas ${twins.length > 1 ? twins.length + 1 + ' gånger' : 'två gånger'} i trädet: samma namn och ${isExact(r.birth(a)) ? 'födelsedag' : 'födelseår, och samma närmaste släkt eller ort'}.`)
      break
    }
  }
}

const isExact = s => s.from === s.to

function isSamePerson (r, a, b) {
  const [x, y] = [r.birth(a), r.birth(b)]
  if (isExact(x) && isExact(y)) return x.from === y.from
  if (x.to < y.from || y.to < x.from || x.to - x.from > YEAR || y.to - y.from > YEAR) return false
  const kin = p => new Set([...r.tree.parents(p), ...r.tree.children(p)].map(k => nameKey(r.name(k))))
  const place = p => r.tree.first(p, 'BIRT', 'PLAC').toLowerCase()
  return !kin(a).isDisjointFrom(kin(b)) || (place(a) !== '' && place(a) === place(b))
}

/** Everyone whose only sources are other people's trees → those sources. */
function copiedPeople (tree) {
  return new Map([...tree.people.keys()].map(p => [p, tree.sourcesOf(p)]).filter(([, titles]) => titles.length && titles.every(t => OTHERS_TREES.test(t))))
}

export function check (tree, finder = null, thisYear = new Date().getFullYear()) {
  const r = new Review(tree, finder, thisYear)
  for (const person of tree.people.keys()) {
    checkDates(r, person)
    checkOrder(r, person)
    checkAge(r, person)
    checkConflicts(r, person)
    checkPatronymic(r, person)
    const children = tree.children(person)
    if (!children.length) continue
    checkParentAge(r, person, children)
    checkParentDead(r, person, children)
    if (tree.sex(person) === 'F') checkSiblingDates(r, person, children)
  }
  for (const family of tree.families.values()) {
    const children = (family.get('CHIL') ?? []).map(e => e.value).filter(c => tree.people.has(c))
    checkCouple(r, family)
    checkSiblingNames(r, children)
    checkDistances(r, children)
  }
  checkLoops(r)
  checkDuplicates(r)

  const copied = copiedPeople(tree)
  const findings = r.findings.map(f => ({ ...f, copied: f.people.some(p => copied.has(p)) })).sort((a, b) => a.level - b.level || b.copied - a.copied)
  const listed = [...copied].map(([person, titles]) => ({ kind: 'copied', level: HINT, people: [person], copied: true, text: `${tree.name(person)} (${r.born(person)}) har bara andras släktträd som källa: ${titles.join(', ')}.` }))
  return [...findings, ...listed]
}
