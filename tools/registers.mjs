// Makes web/data/registers from the registers of persons that the Swedish National Archives give
// away (CC0 or no copyright): https://sok.riksarkivet.se/data-api/nedladdningsbara-datamangder
//
//   node tools/registers.mjs <folder with the unpacked csv files, one subfolder per register>
//
// The rows are spread over files by surname and initial, as web/app/registers.mjs asks for them.
// Left out: rows without a name, and everything about people who may be alive.
import { createReadStream } from 'node:fs'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { BUCKETS, COLUMNS, keysOf } from '../web/app/registers.mjs'

/** Nothing later than this is kept: neither births nor events. */
const LAST_BIRTH = 1915
const LAST_EVENT = 1926
const COUNTIES = { 'Blekinge län': 'K', 'Gotlands län': 'I', 'Hallands län': 'N', 'Jämtlands län': 'Z', 'Kristianstads län': 'L', 'Malmöhus län': 'M', 'Västernorrlands län': 'Y', 'Kalmar län': 'H', 'Skaraborgs län': 'R', 'Västerbottens län': 'AC' }
const FOLDERS = { D: 'dead', M: 'sea', S: 'sea', F: 'soldiers', V: 'vastra', B: 'medelstad', R: 'vote', W: 'fkpr', P: 'prison', H: 'kurhus', K: 'kolera', G: 'poor' }

function clean (value) {
  const text = (value || '').replace(/\s+/g, ' ').trim()
  return /^(?:NULL|<okänd>|-|\?+)$/i.test(text) ? '' : text
}
/** "Kristianopel Blekinge län" → "Kristianopel" */
const parishIn = text => clean(text).replace(/ (?:\S+ och )?\S+ län$/, '')
const joined = (...parts) => parts.map(clean).filter(Boolean).join(' · ')
const spaced = (...parts) => parts.map(clean).filter(Boolean).join(' ')
/** 18181202, 1818-12-02 and 18180000 → 1818-12-02 and 1818 */
function dateOf (value = '') {
  const [, year, month, day] = /^(1[5-9]\d\d)(?:-?(\d\d)-?(\d\d))?/.exec(value.trim()) ?? []
  return !year ? '' : !month || month === '00' || day === '00' ? year : `${year}-${month}-${day}`
}
const yearOf = date => Number(date.slice(0, 4))
const bornBy = (date, age) => date && /^\d{1,3}$/.test(clean(age)) ? String(yearOf(date) - Number(age)) : ''

function row (register, values) {
  const r = Object.fromEntries(COLUMNS.map(c => [c, clean(values[c])]))
  r.register = register
  const isNamed = /\p{L}{2}/u.test(r.first) && (/\p{L}{2}/u.test(r.last) || r.kin)
  return isNamed && r.date && yearOf(r.date) <= LAST_EVENT && !(yearOf(r.born) > LAST_BIRTH) ? [r] : []
}

const death = l => {
  const date = dateOf(l.Datum) || dateOf(l.Begravningsdatum)
  const relative = clean(l.Anhorig_efternamn) || clean(l.Anhorig_fornamn) ? spaced(clean(l.Anhorig_relation).replace(/^avliden /i, '').toLowerCase().replace(/\s.*/, '') || 'anhörig', l.Anhorig_fornamn, l.Anhorig_efternamn) : ''
  return row('D', { first: l.Fornamn, last: l.Efternamn, date, born: bornBy(date, clean(l.Ar) || clean(l.Alder)), place: l.Hemort, parish: l.Forsamling, county: COUNTIES[l.Lan], kin: relative, text: joined(l.Yrke, l.Dodsorsak), link: /^[A-Z]\d{7}(?:_\d{5})?$/.test(clean(l.BildID)) ? l.BildID : '' })
}
const seaman = l => row('M', {
  first: l.Foernamn, last: l.Efternamn1, date: dateOf(l.Inskrivdat), born: dateOf(l.Foedelsedat), place: l.Hemfoers, parish: parishIn(l.Foedelsefoers), kin: [clean(l.Far) && 'far: ' + clean(l.Far), clean(l.Mor) && 'mor: ' + clean(l.Mor)].filter(Boolean).join('; '),
  text: joined(clean(l.Sjoemanshus) && `Inskriven vid ${clean(l.Sjoemanshus)} sjömanshus`, clean(l.Inskrivnr) && `nr ${clean(l.Inskrivnr)}`, l.Arkisnr, l.Volym)
})
const few = values => { const all = [...new Set(values.map(clean).filter(Boolean))]; return all.slice(0, 3).join(', ') + (all.length > 3 ? ' m.fl.' : '') }

/** One row for all the voyages of the same man: same name, birth and home. */
function voyages (lines) {
  const men = Map.groupBy(lines.filter(l => clean(l.Foernamn).length > 2 && clean(l.Efternamn1) && dateOf(l.Foedelsedat)), l => [l.Foernamn, l.Efternamn1, l.Foedelsedat, l.Foedelsefoers || l.Hemfoers].join('|'))
  return [...men.values()].flatMap(list => {
    const years = list.map(l => dateOf(l.Paamoenstdat) || dateOf(l.Avmoenstdat)).filter(Boolean).map(yearOf).sort((a, b) => a - b)
    if (!years.length) return []
    const [l] = list
    const when = years[0] === years.at(-1) ? years[0] : `${years[0]}–${years.at(-1)}`
    return row('S', { first: l.Foernamn, last: l.Efternamn1, date: String(years[0]), born: dateOf(l.Foedelsedat), place: l.Hemfoers, parish: parishIn(l.Foedelsefoers), text: joined(`Till sjöss ${when}`, few(list.map(x => x.Befattning_Yrke)), few(list.map(x => x.Fartyg)), few(list.map(x => x.Arkiv)), l.Arkisnr) })
  })
}

const soldier = l => row('F', {
  first: l.Foernamn, last: clean(l.Soldatens_familjenamn) || l.Soldatnamn, date: dateOf(l.From_tjaenst), born: dateOf(l.Soldatens_foedelsedatum), place: l.Bygaard_foer_roten, parish: clean(l.Rotens_socken).replace(/ (?:tl|sn).*$/, ''), county: 'Z',
  text: joined(clean(l.Soldatnamn) !== clean(l.Soldatens_familjenamn) && `Soldatnamn ${clean(l.Soldatnamn)}`, l.Befattning_regemente, l.Kompani, `${dateOf(l.From_tjaenst).slice(0, 4)}–${dateOf(l.Slutdatum_tjaenstgoeringsperiod).slice(0, 4)}`, clean(l.Soldatens_doedsdatum) && `död ${dateOf(l.Soldatens_doedsdatum)}`)
}).map(r => Object.defineProperty(r, 'alias', { value: clean(l.Soldatnamn) }))

const each = make => lines => lines.flatMap(make)
/** register → its lines as rows. `more` holds the lines of the register's other files. */
export const READERS = {
  D: each(death),
  M: each(seaman),
  S: voyages,
  F: each(soldier),
  V: (lines, { Paragraf = [] } = {}) => {
    const cases = new Map(Paragraf.map(p => [p.Id, p]))
    return lines.flatMap(l => row('V', { first: l.Fnamn, last: l.Enamn, date: l.ParagrafId?.slice(0, 10), place: l.Plats, parish: l.Socken, county: 'F', text: joined(cases.get(l.ParagrafId)?.Arende, l.Roll, l.Titel, l.Anteckning) }))
  },
  B: (lines, { maal = [] } = {}) => {
    const cases = new Map(maal.map(m => [m.Loepnr, clean(m.Maal_referat)]))
    return lines.flatMap(l => row('B', { first: l['Norm_förnamn'], last: l.Normefternamn, date: l.Ting_dag, place: l.Normplats, parish: l['Norm_församling'], county: 'K', text: joined(l['Mål_typ'], l.Norm_titel, cases.get(l['Löpnr'])?.slice(0, 200)) }))
  },
  R: each(l => row('R', { first: l['Förnamn'], last: l.Efternamn, date: '1913', born: /1[89]\d\d/.exec(l['Födelseuppgift'] ?? '')?.[0], place: l.Adress, parish: l.Ortens_namn, county: COUNTIES[l['Volymens_län']], text: joined(l.Titel, l.Yrke) })),
  W: each(l => row('W', { first: l.FOERNAMN, last: l.EFTERNAMN, date: Object.keys(l).find(k => /^19\d\d$/.test(k) && clean(l[k])), place: l.ADRESS, parish: 'Göteborg', county: 'O', text: joined(l.TITEL_YRKE, l.ANTECKNINGAR) })),
  P: each(l => row('P', { first: l.first, last: l.last, date: dateOf(l.year), born: bornBy(dateOf(l.year), l.age), place: l.home, text: joined(l.crime, `s. ${l.page}`) })),
  H: each(l => row('H', { first: l['FÖRNAMN'], last: l.EFTERNAMN, date: dateOf(l.INSKRIVNINGSDATUM), born: bornBy(dateOf(l.INSKRIVNINGSDATUM), clean(l['ÅLDER']).replace(/ år.*/, '')), place: l['HEMORT, BY'], parish: l['HEMORT, SOCKEN'], county: 'Z', text: joined(l.TITEL, l.SJUKDOM, l.UTSKRIVNINGSSTATUS, l.ARKIV) })),
  K: each(l => row('K', { first: l.FORNAMN, last: l.EFTERNAMN, date: dateOf(l.IN_NORM), parish: 'Göteborg', county: 'O', text: joined(`Inlagd ${l.IN_NORM}`, `utskriven eller död ${l.UT_NORM}`) })),
  G: each(l => { const [last, first] = (l.Namn ?? '').split(','); return row('G', { first: first?.replace(/\(.*/, ''), last, date: dateOf(l.Datum), parish: 'Göteborg', county: 'O', text: joined(/\((.*?)\)/.exec(l.Namn ?? '')?.[1], `Rote ${l.Rote}, nr ${l.Nr}`) }) })
}
const PRISON = ['last', 'first', 'age', 'home', 'crime', 'page', 'year']

export const writeRow = r => COLUMNS.map(c => r[c]).join('\t')

/** The numbers of the files a row goes in; a soldier can be asked for by either name. */
export const filesOf = r => keysOf(r, r.alias ? [r.alias] : [])

/** The archives' files have semicolons between the values, quotes around some, and one row can span lines. */
async function * read (file, encoding, names) {
  let pending = ''
  const text = Readable.toWeb(createReadStream(file)).pipeThrough(new TextDecoderStream(encoding))
  const lines = createInterface({ input: Readable.fromWeb(text), crlfDelay: Infinity })
  for await (const line of lines) {
    pending = pending ? pending + ' ' + line : line
    if ((pending.match(/"/g)?.length ?? 0) % 2) continue
    const values = pending.includes('"') ? [...pending.matchAll(/(?:^|;)(?:"((?:[^"]|"")*)"|([^;]*))/g)].map(m => m[1]?.replaceAll('""', '"') ?? m[2]) : pending.split(';')
    pending = ''
    if (names) yield Object.fromEntries(names.map((n, i) => [n, values[i] ?? '']))
    else names = values
  }
}

async function csvFiles (folder) {
  return (await readdir(folder, { recursive: true })).filter(f => f.endsWith('.csv')).sort().map(f => join(folder, f))
}
const all = async (file, register) => Array.fromAsync(read(file, register === 'K' ? 'utf-8' : 'windows-1252', register === 'P' ? PRISON : undefined))
const nameOf = file => file.split('/').at(-1).replace('.csv', '')
/** Of folders with several kinds of files: the one with the persons. */
const MAIN = { M: 'Matrikel', S: 'Liggare', F: 'FAELJAEGARE', V: 'Person', B: 'personposter' }

async function main (source, target) {
  const files = Array.from({ length: BUCKETS }, () => [])
  for (const [register, folder] of Object.entries(FOLDERS)) {
    const found = await csvFiles(join(source, folder))
    const side = {}
    if ('VB'.includes(register)) for (const f of found.filter(f => nameOf(f) !== MAIN[register])) side[nameOf(f)] = await all(f, register)
    let count = 0
    for (const file of found.filter(f => !MAIN[register] || nameOf(f) === MAIN[register])) {
      for (const r of READERS[register](await all(file, register), side)) {
        count++
        for (const key of filesOf(r)) files[key].push(writeRow(r))
      }
    }
    console.log(register, count)
  }
  await rm(target, { recursive: true, force: true })
  await mkdir(target, { recursive: true })
  const sizes = await Promise.all(files.map(async (rows, i) => {
    const packed = gzipSync([...new Set(rows)].sort().join('\n'), { level: 9 })
    await writeFile(join(target, `${i}.bin`), packed)
    return packed.length
  }))
  console.log('bytes', sizes.reduce((a, b) => a + b), 'largest', Math.max(...sizes))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv[2], new URL('../web/data/registers', import.meta.url).pathname)
