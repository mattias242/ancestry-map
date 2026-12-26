// The part of a person's panel that shows what archives and registers answer.
//
// This is the only place where anything from a tree leaves the browser, and only when a button is
// pressed: names, years and a parish or county go to our own server (web/_worker.js), which asks
// the archives named beside the button and keeps nothing. The registers on the site are searched
// in the browser (registers.mjs), and nothing is sent for them.
import { closest } from './abroad.mjs'
import { escape as esc } from './background.mjs'
import { swedishDate } from './gedcom.mjs'
import { rank } from './matches.mjs'
import { GOOD, lookInRegisters, REGISTERS } from './registers.mjs'

const SHOWN = 15
const BOOK_PAGE = 'https://sok.riksarkivet.se/bildvisning/'
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
/** The parts of a record worth reading, in order. */
const LABELS = {
  date: 'Datum', dateRefersTo: 'Datumet gäller', childsName: 'Barn', gender: 'Kön', legitimacy: 'Börd', fathersName: 'Far', fathersOccupation: 'Fars yrke',
  fathersPlaceOfResidence: 'Fars hemort', mothersName: 'Mor', mothersAge: 'Mors ålder', mothersPlaceOfResidence: 'Mors hemort', groomsName: 'Brudgum', bridesName: 'Brud',
  parish: 'Socken', witnessOfBaptism: 'Dopvittnen', note: 'Anmärkning', archive: 'Arkiv', volume: 'Volym', register: 'Register'
}

async function ask (path, question) {
  const response = await fetch('api/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(question) })
  if (!response.ok) throw new Error(path)
  return response.json()
}

/** "Persson, Anders" → "Anders Persson" */
const inOrder = name => (name ?? '').split(',').map(s => s.trim()).reverse().join(' ').trim()

/** "1790-05-03" → "3 maj 1790"; unknown parts are ?? in the archives. */
function dateText (date = '') {
  const [year, month, day] = date.split('-')
  return swedishDate([Number(day) || '', MONTHS[Number(month) - 1] ?? '', year].filter(Boolean).join(' '))
}

function hitRow (hit) {
  const parents = [hit.fathersName, hit.mothersName].filter(Boolean).map(inOrder).join(' och ')
  const who = hit.groomsName || hit.bridesName ? [hit.groomsName, hit.bridesName].map(n => inOrder(n) || 'okänd').join(' och ') : inOrder(hit.childsName) || 'Barn utan namn'
  const tree = hit.inTree === null ? '' : hit.inTree ? ' <span class="ok">finns i trädet</span>' : ' <span class="warn">saknas i trädet?</span>'
  return `<li><b>${esc(who)}</b>${tree}<br>${esc([dateText(hit.date), hit.parish].filter(Boolean).join(', '))}${parents ? `<br><span class="mut">Föräldrar: ${esc(parents)}</span>` : ''}${
    hit.notes.length ? `<br><span class="mut">${esc(hit.notes.join(' · '))}</span>` : ''}<br><button class="lnk" data-record="${esc(hit.id)}">Visa hela posten</button></li>`
}

function answerHtml (question, { total, hits }) {
  if (!hits.length) return '<p class="mut">Inga träffar. Boken kan saknas i registret, eller namnet vara skrivet på ett annat sätt.</p>'
  const ranked = rank(question, hits)
  const list = some => `<ul>${some.map(hitRow).join('')}</ul>`
  const best = ranked.slice(0, SHOWN)
  const [good, poor] = [best.filter(h => h.score >= 0), best.filter(h => h.score < 0)]
  const more = total > best.length ? `<p class="mut">Visar de ${best.length} som passar bäst av ${total}${total > hits.length ? `, bland de ${hits.length} äldsta` : ''}.</p>` : ''
  return (good.length ? list(good) : '<p class="mut">Ingen träff passar bra.</p>') + (poor.length ? `<details><summary>Passar sämre (${poor.length})</summary>${list(poor)}</details>` : '') + more
}

function recordHtml (record) {
  const rows = Object.entries(LABELS).filter(([key]) => record[key]).map(([key, label]) => `<dt>${label}</dt><dd>${esc(/Name$/.test(key) ? inOrder(record[key]) : key === 'date' ? dateText(record[key]) : record[key])}</dd>`)
  return `<dl class="record">${rows.join('')}</dl>`
}

const link = (url, text) => `<br><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>`
const small = text => text ? `<br><span class="mut">${esc(text)}</span>` : ''

function registerRow (row) {
  const born = row.born && `född ${row.born.length > 4 ? dateText(row.born) : row.born}`
  return `<li><b>${esc(`${row.first} ${row.last}`.trim())}</b><br><span class="reg">${esc(REGISTERS[row.register])}</span><br>${esc([dateText(row.date), row.place, row.parish, born].filter(Boolean).join(', '))}${
    small(row.text)}${small(row.kin && 'Anhörig: ' + row.kin)}${small(row.notes.join(' · '))}${row.link ? link(BOOK_PAGE + row.link, 'Se sidan i kyrkboken') : ''}</li>`
}

function registersHtml (rows) {
  const [good, poor] = [rows.filter(r => r.score >= GOOD), rows.filter(r => r.score < GOOD).slice(0, SHOWN)]
  const list = some => `<ul>${some.map(registerRow).join('')}</ul>`
  if (!rows.length) return '<p class="mut">Inga träffar. Registren täcker bara vissa län och grupper.</p>'
  return (good.length ? list(good.slice(0, SHOWN)) : '<p class="mut">Ingen träff passar bra.</p>') + (poor.length ? `<details><summary>Passar sämre (${poor.length})</summary>${list(poor)}</details>` : '')
}

function peopleHtml (question, { total, hits }) {
  if (!hits.length) return '<p class="mut">Inga träffar.</p>'
  const shown = closest(question, hits).slice(0, SHOWN)
  const years = hit => [hit.date && dateText(hit.date), hit.born && `född ${dateText(hit.born)}`, hit.died && `död ${dateText(hit.died)}`, hit.place].filter(Boolean).join(', ')
  const rows = shown.map(hit => `<li><b>${esc(hit.name)}</b><br>${esc(years(hit))}${small(hit.note)}${hit.url ? link(hit.url, 'Öppna posten') : ''}</li>`)
  return `<ul>${rows.join('')}</ul>${total > shown.length ? `<p class="mut">Visar ${shown.length} av ${total}.</p>` : ''}`
}

/** What a question answers, as HTML. */
async function answer (question) {
  if (question.kind === 'register') return registersHtml(await lookInRegisters(question.fit))
  const found = await ask(question.path, question.ask)
  return question.kind === 'people' ? peopleHtml(question, found) : answerHtml(question, found)
}

const isTree = question => question.path === 'wikitree'
const unique = list => [...new Set(list)]
const listed = list => new Intl.ListFormat('sv').format(unique(list))

/** The section before a button is pressed. */
export function lookupHtml (questions) {
  if (!questions.length) return '<p class="mut">Det finns för få uppgifter om personen för att leta i registren här. Använd sökningarna nedan.</p>'
  const [trees, archives] = [questions.filter(isTree), questions.filter(q => !isTree(q))]
  const abroad = archives.filter(q => q.kind === 'people')
  const home = archives.some(q => q.path && q.kind !== 'people')
  const consent = [
    home && 'Namn på personen och närmaste familjen, årtal och socken eller län skickas via vår server till Riksarkivet.',
    abroad.length && `Personens namn och årtal skickas via vår server till ${listed(abroad.map(q => q.receiver))}.`,
    home || abroad.length ? 'Inget sparas hos oss.' : 'Inget skickas: registren ligger här på sajten och söks igenom i din webbläsare.'
  ].filter(Boolean).join(' ')
  return (archives.length ? `<div id="lookup"><button class="big" id="ask">Hämta träffar</button>
<p class="mut">Letar i: ${esc(listed(archives.map(q => q.title.toLowerCase().replace(/ med .*/, ''))))}. ${esc(consent)}</p></div>` : '') +
    (trees.length ? `<div id="trees"><button class="big" id="ask-trees">Sök i andras släktträd</button>
<p class="mut">Personens namn och födelseår skickas via vår server till WikiTree i USA, där släktforskare delar sina träd.</p></div>` : '')
}

export function startLookup (box, all, trees = false) {
  const questions = all.filter(q => isTree(q) === trees)
  box.innerHTML = questions.map((q, i) => `<h3>${esc(q.title)}</h3><div data-answer="${i}"><p class="mut">Letar …</p></div>`).join('') +
    `<p class="mut">${trees ? 'Andras träd kan ha fel. Leta efter källan innan du använder något därifrån.' : 'En träff är en möjlighet, inte ett bevis: många hette likadant. Jämför med kyrkboken innan du ändrar i trädet.'}</p>`
  questions.forEach(async (q, i) => {
    const place = box.querySelector(`[data-answer="${i}"]`)
    try {
      place.innerHTML = await answer(q)
    } catch {
      place.innerHTML = `<p>${esc(q.kind === 'register' ? 'Registren gick inte att läsa' : `${q.receiver ? q.receiver[0].toUpperCase() + q.receiver.slice(1) : 'Riksarkivet'} svarar inte`)} just nu. Försök igen om en stund.</p>`
    }
  })
  box.onclick = async e => {
    const button = e.target.closest('[data-record]')
    if (!button) return
    button.disabled = true
    try {
      button.outerHTML = recordHtml(await ask('record', { id: button.dataset.record }))
    } catch {
      button.disabled = false
      button.textContent = 'Riksarkivet svarar inte. Försök igen'
    }
  }
}
