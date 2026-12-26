// Looks for a person in the registers that lie on the site itself (web/data/registers, made by
// tools/registers.mjs from the National Archives' open files).
//
// The files are fetched whole and read here in the browser, so no name is sent anywhere: a file
// holds everyone whose surname and initial happen to give the same number.
import { facts, isLongDead, mates, yearsOf } from './archives.mjs'
import { span } from './dates.mjs'
import { nameKey, surnameKey, variantKey } from './names.mjs'

export const BUCKETS = 1024
export const COLUMNS = ['register', 'first', 'last', 'date', 'born', 'place', 'parish', 'county', 'kin', 'text', 'link']
export const REGISTERS = {
  D: 'Död- och begravningsböcker', M: 'Inskrivna sjömän', S: 'Sjömäns resor', F: 'Jämtlands fältjägare', V: 'Domböcker, Västra härad i Småland', B: 'Domböcker, Medelstads härad i Blekinge',
  R: 'Namninsamlingen för kvinnors rösträtt 1913–1914', W: 'Göteborgs förening för kvinnors rösträtt', P: 'Intagna på fångvården i Östersund', H: 'Vårdade på Kurhuset i Östersund',
  K: 'Kolerasjuka på Sahlgrenska 1834', G: 'Fattiga i Göteborg 1794'
}
const LONGEST_LIFE = 105
/** An age is often rounded; a written day of birth is not. */
const AGE_MAY_BE_WRONG = 3
/** Points for a row worth showing first: a relative with a common name is not enough. */
export const GOOD = 4

// --- Which file a row is in ---

function bucket (key) {
  let hash = 2166136261
  for (const letter of key) hash = Math.imul(hash ^ letter.codePointAt(0), 16777619) >>> 0
  return hash % BUCKETS
}
const bucketOf = (given, surname) => bucket(surnameKey(surname) + '|' + variantKey(given)[0])
const words = text => text.split(/\s+/).filter(Boolean)
/** The files a row belongs in: by the surname, or by that of the relative when there is none. */
export function keysOf ({ first, last, kin }, others = []) {
  const surnames = last ? [last] : kin.split('; ').map(k => words(k).at(-1)).filter(Boolean)
  return [...new Set([...surnames, ...others].filter(s => surnameKey(s)).map(s => bucketOf(words(first)[0], s)))]
}
export const readRows = text => text.split('\n').filter(Boolean).map(line => Object.fromEntries(line.split('\t').map((value, i) => [COLUMNS[i], value])))

// --- What to look for ---

/** {me, father, spouses, parishes, counties}, or null for someone who may be alive or has no years. */
export function registerQuestion (tree, person, finder, thisYear = new Date().getFullYear()) {
  const me = facts(tree, person, finder)
  if (!isLongDead(tree, person, me, thisYear) || !me.first || (!me.birth.years && !me.death.years)) return null
  const father = tree.parents(person).map(p => ({ id: p, ...facts(tree, p, finder) })).find(p => !p.isWoman && p.first && p.last && isLongDead(tree, p.id, p, thisYear))
  const spouses = mates(tree, person, finder, thisYear).map(m => m.mate).filter(m => m?.first && m.last)
  if (!me.last && !father && !spouses.length) return null
  const places = [me.birth, me.death, me.home, ...spouses.flatMap(s => [s.birth, s.death])].map(e => e.parish).filter(Boolean)
  const day = (...tags) => { const s = span(tags.map(t => tree.first(person, t, 'DATE')).find(Boolean) ?? ''); return s && s.from === s.to ? s.from : null }
  return {
    given: words(tree.nameParts(person).given.replace(/\(.*?\)/g, ' ')).slice(0, 2),
    last: me.last,
    isWoman: me.isWoman,
    born: me.birth.years && { ...me.birth.years, day: day('BIRT') },
    died: me.death.years && { ...me.death.years, day: day('DEAT') },
    father,
    spouses,
    parishes: new Set(places.map(p => nameKey(p.parish))),
    counties: new Set(places.map(p => p.county))
  }
}

const surnamesOf = ({ last, father, spouses }) => [last, father?.last, ...spouses.map(s => s.last)].filter(Boolean)
export const bucketsFor = q => new Set(q.given.flatMap(given => variantKey(given) ? surnamesOf(q).map(s => bucketOf(given, s)) : []))

// --- How well a row fits: [points, reason], null for nothing to say, false for someone else ---

const dayOf = date => /^\d{4}-\d\d-\d\d$/.test(date) && !Number.isNaN(Date.parse(date)) ? Date.parse(date) / 86400000 : null
const outside = (year, { first, last }) => Math.max(first - year, year - last, 0)

function bornNote ({ born }, row) {
  if (!born || !row.born) return null
  const day = dayOf(row.born)
  if (day !== null && born.day === day) return [5, 'född samma dag som i trädet']
  const off = outside(Number(row.born.slice(0, 4)), born)
  if (off > (row.born.length > 4 ? 1 : AGE_MAY_BE_WRONG)) return false
  return off ? [0, `född ${row.born.slice(0, 4)} enligt registret`] : [1, 'född samma år']
}

function lifeNote ({ born, died }, row) {
  const year = Number(row.date.slice(0, 4))
  const span = { first: born?.first ?? died.first - LONGEST_LIFE, last: died?.last ?? born.last + LONGEST_LIFE }
  if (row.register !== 'D') return outside(year, span) ? false : null
  if (!died) return outside(year, span) ? false : null
  const day = dayOf(row.date)
  if (day !== null && died.day === day) return [5, 'samma dag som i trädet']
  if (outside(year, died) > 1) return false
  return outside(year, died) ? null : [2, 'samma år som i trädet']
}

const parishNote = ({ parishes }, row) => [row.parish, row.place].some(p => p && parishes.has(nameKey(p))) ? [3, 'samma socken'] : null
const countyNote = ({ counties, parishes }, row) => row.county && counties.size && !counties.has(row.county) && !parishes.has(nameKey(row.parish)) ? [-2, 'annat län'] : null

const sameKey = (a, b) => variantKey(a) === variantKey(b)
/** The relative in the row, compared with the father or the spouses in the tree. */
function kinNote ({ father, spouses, isWoman }, row) {
  const notes = row.kin.split('; ').filter(Boolean).map(text => {
    const [role, given = '', ...rest] = words(text)
    const isFather = /^(?:fader|far:)$/i.test(role)
    const known = isFather ? [father].filter(Boolean) : /^(?:make|maka|man|hustru)$/i.test(role) ? spouses : []
    if (!known.length || !given || !rest.length) return null
    const who = isFather ? 'fadern' : isWoman ? 'maken' : 'makan'
    // After the name there can be an occupation: "Nils Persson båtsman".
    return known.some(k => sameKey(k.first, given) && rest.some(word => surnameKey(k.last) === surnameKey(word))) ? [3, `${who} stämmer`] : [-4, `${who} heter ${[given, ...rest].join(' ')} i registret`]
  }).filter(Boolean)
  return notes.sort((a, b) => b[0] - a[0])[0] ?? null
}

/** A row without a surname, or with another one, needs a relative who fits. */
function isNamed (q, row, kin) {
  if (!words(row.first).slice(0, 2).some(a => q.given.some(b => sameKey(a, b)))) return false
  const key = surnameKey(row.last)
  if (row.last && q.last && key === surnameKey(q.last)) return true
  if (!row.last) return kin?.[0] > 0
  // A woman can be written with her husband's surname, a child with the father's.
  return surnamesOf(q).some(s => surnameKey(s) === key) && (q.isWoman || !q.last || kin?.[0] > 0)
}

const isSame = (a, b) => COLUMNS.every(c => a[c] === b[c])

/** The rows that can be this person, with {score, notes}, the best first. */
export function inRegisters (q, rows) {
  return rows.flatMap(row => {
    const kin = kinNote(q, row)
    if (!isNamed(q, row, kin)) return []
    const all = [bornNote(q, row), lifeNote(q, row), parishNote(q, row), countyNote(q, row), kin]
    if (all.includes(false)) return []
    const notes = all.filter(Boolean)
    return [{ ...row, score: notes.reduce((sum, [points]) => sum + points, 0), notes: notes.map(([, text]) => text) }]
  }).sort((a, b) => b.score - a.score || a.date.localeCompare(b.date)).filter((row, i, all) => !i || !isSame(row, all[i - 1]))
}

async function readFile (number) {
  const response = await fetch(`data/registers/${number}.bin`)
  if (!response.ok) throw new Error('registers')
  return readRows(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text())
}

export async function lookInRegisters (q) {
  const files = await Promise.all([...bucketsFor(q)].map(readFile))
  return inRegisters(q, files.flat())
}
