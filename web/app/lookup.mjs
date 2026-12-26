// The part of a person's panel that shows what the National Archives answer.
//
// This is the only place where anything from a tree leaves the browser, and only when the button
// is pressed: names, years and a parish or county go to our own server (web/_worker.js), which asks
// the archives and keeps nothing.
import { escape as esc } from './background.mjs'
import { swedishDate } from './gedcom.mjs'
import { rank } from './matches.mjs'

const SHOWN = 15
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

/** The section before the button is pressed. */
export function lookupHtml (questions) {
  if (!questions.length) return '<p class="mut">Riksarkivets sökbara namnregister täcker inte personens län eller tid. Använd sökningarna nedan.</p>'
  return `<div id="lookup"><button class="big" id="ask">Hämta träffar</button>
<p class="mut">Letar i registren över födda och vigda efter: ${questions.map(q => esc(q.title.toLowerCase().replace(/ med .*/, ''))).filter((t, i, all) => all.indexOf(t) === i).join(', ')}. När du trycker skickas namn på personen och närmaste familjen, årtal och socken eller län via vår server till Riksarkivet. Inget sparas där.</p></div>`
}

export function startLookup (box, questions) {
  box.innerHTML = questions.map((q, i) => `<h3>${esc(q.title)}</h3><div data-answer="${i}"><p class="mut">Letar …</p></div>`).join('') +
    '<p class="mut">En träff är en möjlighet, inte ett bevis: många hette likadant. Jämför med kyrkboken innan du ändrar i trädet.</p>'
  questions.forEach(async (q, i) => {
    const place = box.querySelector(`[data-answer="${i}"]`)
    try {
      place.innerHTML = answerHtml(q, await ask(q.path, q.ask))
    } catch {
      place.innerHTML = '<p>Riksarkivet svarar inte just nu. Försök igen om en stund.</p>'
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
