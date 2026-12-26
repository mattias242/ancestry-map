// Minimal GEDCOM 5.5 reader: the people, families and events the map needs.

const LINE = /^\s*(\d+) (@[^@]+@ )?(\S+) ?(.*)$/
const EVENT_KEYS = new Set(['DATE', 'PLAC', 'TYPE'])

// ANSEL puts the accent before the letter; Unicode puts it after.
const ANSEL_ACCENTS = { 0xe1: '\u0300', 0xe2: '\u0301', 0xe3: '\u0302', 0xe4: '\u0303', 0xe8: '\u0308', 0xea: '\u030a', 0xf0: '\u0327' }
const ANSEL_LETTERS = { 0xa2: 'Ø', 0xa5: 'Æ', 0xb2: 'ø', 0xb5: 'æ', 0xcf: 'ß', 0xa1: 'Ł', 0xb1: 'ł', 0xa3: 'Đ', 0xb3: 'đ' }

function decodeAnsel (bytes) {
  let text = ''
  let accents = ''
  for (const b of bytes) {
    if (ANSEL_ACCENTS[b]) { accents = ANSEL_ACCENTS[b] + accents; continue }
    text += (ANSEL_LETTERS[b] ?? (b < 0x80 ? String.fromCharCode(b) : '\ufffd')) + accents
    accents = ''
  }
  return text.normalize('NFC')
}

function utf8OrAnsi (bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

export function decode (bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  const head = new TextDecoder('windows-1252').decode(bytes.subarray(0, 4000))
  const charset = /^\s*1 CHAR (\S+)/m.exec(head)?.[1].toUpperCase()
  // Many programs say ANSEL but write UTF-8, so valid UTF-8 with non-ASCII letters wins.
  if (charset === 'ANSEL') {
    const text = utf8OrAnsi(bytes)
    const isUtf8 = new TextEncoder().encode(text).length === bytes.length && /[^\0-\x7f]/.test(text)
    return isUtf8 ? text : decodeAnsel(bytes)
  }
  return utf8OrAnsi(bytes)
}

export const year = date => Number(/\b(1\d{3}|20\d\d)\b/.exec(date)?.[1]) || null

const WORDS = [['BET ABT ', 'mellan ca '], ['BET ', 'mellan '], [' AND ', ' och '], ['ABT ', 'ca '], ['EST ', 'ca '], ['CAL ', 'ca '], ['Ungefär ', 'ca '],
  ['BEF ', 'före '], ['AFT ', 'efter '], ['FROM ', 'från '], ['TO ', 'till ']]
const MONTHS = { JAN: 'jan', FEB: 'feb', MAR: 'mar', APR: 'apr', MAY: 'maj', JUN: 'jun', JUL: 'jul', AUG: 'aug', SEP: 'sep', OCT: 'okt', NOV: 'nov', DEC: 'dec' }

export function swedishDate (date) {
  for (const [from, to] of WORDS) date = date.replace(from, to)
  return date.replace(/\b[A-Z]{3}\b/g, m => MONTHS[m] ?? m)
}

class Tree {
  constructor (people, families, sources) {
    this.people = people
    this.families = families
    /** Source id → title. */
    this.sources = sources
  }

  events (person, tag) { return this.people.get(person)?.get(tag) ?? [] }

  /** The first non-empty `key` among the person's `tag` events, or ''. */
  first (person, tag, key) { return this.events(person, tag).find(e => e[key])?.[key] ?? '' }

  name (person) { return this.first(person, 'NAME', 'value').replace(/\//g, ' ').replace(/\s+/g, ' ').trim() || 'Okänd' }
  /** {given, family}: the family name stands between slashes. */
  nameParts (person) {
    const [given, family = ''] = this.first(person, 'NAME', 'value').split('/')
    return { given: given.trim(), family: family.trim() }
  }

  sex (person) { return this.first(person, 'SEX', 'value') }
  year (person, tag) { return year(this.first(person, tag, 'DATE')) }

  /** Father then mother, from the first family the person is a child in. */
  parents (person) {
    const family = this.families.get(this.first(person, 'FAMC', 'value'))
    return ['HUSB', 'WIFE'].flatMap(role => (family?.get(role) ?? []).map(e => e.value)).filter(p => this.people.has(p))
  }

  ownFamilies (person) { return this.events(person, 'FAMS').map(e => this.families.get(e.value)).filter(Boolean) }

  children (person) {
    return [...new Set(this.ownFamilies(person).flatMap(f => (f.get('CHIL') ?? []).map(e => e.value)))].filter(c => this.people.has(c))
  }

  /** Titles of everything cited for the person or an event in their life. */
  sourcesOf (person) {
    const cited = [...this.people.get(person)].flatMap(([tag, entries]) => entries.flatMap(e => tag === 'SOUR' ? [e.value] : e.SOUR ?? []))
    return [...new Set(cited.map(id => this.sources.get(id) ?? id))]
  }

  /** Map of person → generations back from `root`, breadth first; the shortest path wins. */
  generations (root) {
    const found = new Map([[root, 0]])
    for (const [person, back] of found) {
      for (const parent of this.parents(person)) if (!found.has(parent)) found.set(parent, back + 1)
    }
    return found
  }
}

export function parse (text) {
  const people = new Map()
  const families = new Map()
  const sources = new Map()
  let record = null
  let event = null
  for (const line of text.replace(/^\ufeff/, '').split(/\r\n|\r|\n/)) {
    const m = LINE.exec(line)
    if (!m) continue
    const [level, id, tag, value] = [Number(m[1]), (m[2] ?? '').trim(), m[3], m[4].trim()]
    if (level === 0) {
      record = new Map()
      record.id = id
      record.isSource = tag === 'SOUR'
      event = null
      if (tag === 'INDI') people.set(id, record)
      else if (tag === 'FAM') families.set(id, record)
    } else if (level === 1 && record) {
      event = { value }
      if (record.isSource && tag === 'TITL') sources.set(record.id, value)
      record.set(tag, [...(record.get(tag) ?? []), event])
    } else if (level === 2 && event && EVENT_KEYS.has(tag)) event[tag] = value
    else if (level === 2 && event && tag === 'SOUR') event.SOUR = [...(event.SOUR ?? []), value]
  }
  if (!people.size) throw new Error('Filen innehåller inga personer. Är det en GEDCOM-fil?')
  return new Tree(people, families, sources)
}
