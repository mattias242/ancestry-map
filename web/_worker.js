// The site's only server code: passes one question at a time on to archives with an open API, which
// other sites' pages may not read themselves. They are the Swedish National Archives
// (data.riksarkivet.se, CC0), the Norwegian census of 1910 (api.digitalarkivet.no, CC BY 3.0 NO),
// Open Archives (api.openarchieven.nl) and WikiTree (api.wikitree.com).
//
// It keeps nothing and logs nothing. Questions come as POST, so that no name ends up in an address.
// Only /api/* comes here (see _routes.json); the rest of the site is plain files.

const ARCHIVES = 'https://data.riksarkivet.se/'
const YEARS = ['year_min', 'year_max']
const QUESTIONS = {
  '/api/births': {
    path: 'api/records/birthrecords',
    names: ['first_name', 'fathers_name', 'mothers_name'],
    places: ['place'],
    keep: ['date', 'childsName', 'fathersName', 'mothersName', 'parish']
  },
  '/api/weddings': {
    path: 'api/records/marriagerecords',
    names: ['grooms_name', 'brides_name'],
    places: ['county'],
    keep: ['date', 'groomsName', 'bridesName', 'parish']
  }
}
/** What to leave out of a single record: what is about the register, not the event. */
const NOT_SHOWN = new Set(['caption', 'createdBy', 'type'])
const LIMIT = 100

const PEOPLE = { names: ['first_name', 'last_name'], places: [], needsAll: true }
const APP = 'ancestry-map'
/** The census only knows whole years of birth, so a question is asked once for each. */
const MOST_YEARS = 5

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })

async function get (address, params = {}) {
  const url = new URL(address)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error('archives')
  return response.json()
}
const askArchives = (path, params) => get(new URL(path, ARCHIVES), params)

// --- The other archives: each answer becomes {name, born, died, date, place, note, url} ---

const joined = (separator, ...parts) => parts.filter(Boolean).join(separator)
const filled = hit => Object.fromEntries(Object.entries(hit).filter(([, value]) => value))
const linkTo = (host, url) => typeof url === 'string' && url.startsWith(`https://${host}/`) ? url : undefined
/** "1790-07-00" → "1790-07" */
const known = date => date?.replace(/^0000.*|(?:-00)+$/g, '')
const nameIn = p => joined(' ', p.fornavn, p.etternavn)

async function norway ({ first_name: first, last_name: last, year_min: from, year_max: to }) {
  const years = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const answers = await Promise.all(years.map(year => get('https://api.digitalarkivet.no/v1/census/1910/search_person_advanced', { fornavn: first, etternavn: last, fodselsaar: year })))
  const hits = answers.flatMap(a => a.results).map(p => {
    const household = (p.relaterte_personer ?? []).map(r => joined(' ', nameIn(r), r.fodselsaar)).join(', ')
    return filled({
      name: nameIn(p), born: joined('-', p.fodselsaar, p.fodselsdato), place: p.fodested,
      note: joined(' · ', p.bosted && `Bodde 1910: ${p.bosted}`, p.stilling_stand, household && `Hushåll: ${household}`),
      url: /^pf\d+$/.test(p.pfid) ? `https://www.digitalarkivet.no/en/census/person/${p.pfid}` : undefined
    })
  })
  return { total: answers.reduce((sum, a) => sum + (a.total_found ?? a.count), 0), hits }
}

async function openArchives ({ first_name: first, last_name: last, year_min: from, year_max: to }) {
  const { response } = await get('https://api.openarchieven.nl/1.1/records/search.json', { name: `${first} ${last} ${from}-${to}`, number_show: LIMIT })
  const day = ({ year, month, day } = {}) => joined('-', ...[year, month, day].map(n => n && String(n).padStart(2, '0')))
  return {
    total: response.number_found,
    hits: response.docs.map(d => filled({
      name: d.personname, date: day(d.eventdate ?? undefined), place: [d.eventplace ?? []].flat().join(', '),
      note: joined(' · ', d.eventtype, d.relationtype, d.archive_org), url: linkTo('www.openarchieven.nl', d.url)
    }))
  }
}

async function wikiTree ({ first_name: first, last_name: last, year_min: from, year_max: to }) {
  const [{ total, matches = [] }] = await get('https://api.wikitree.com/api.php', {
    action: 'searchPerson', FirstName: first, LastName: last, BirthDate: Math.round((from + to) / 2), dateSpread: Math.min(20, Math.ceil((to - from) / 2) + 2), dateInclude: 'both',
    limit: LIMIT, appId: APP, fields: 'Name,FirstName,LastNameAtBirth,BirthDate,DeathDate,BirthLocation,DeathLocation,IsLiving'
  })
  const hits = matches.filter(p => p.IsLiving === 0 && p.Name).map(p => filled({
    name: joined(' ', p.FirstName, p.LastNameAtBirth), born: known(p.BirthDate), died: known(p.DeathDate), place: p.BirthLocation,
    note: p.DeathLocation && `Död i ${p.DeathLocation}`, url: `https://www.wikitree.com/wiki/${encodeURIComponent(p.Name)}`
  }))
  return { total: total ?? hits.length, hits }
}

const isText = value => typeof value === 'string' && value.trim() !== '' && value.length <= 80
const isYear = value => Number.isInteger(value) && value >= 1500 && value <= 2100

function isValid (question, { names, places, needsAll, years = Infinity }) {
  const fields = Object.entries(question)
  if (needsAll && ![...names, ...YEARS].every(key => key in question)) return false
  if (needsAll && !(question.year_max >= question.year_min && question.year_max - question.year_min < years)) return false
  return fields.some(([key]) => names.includes(key)) &&
    fields.every(([key, value]) => YEARS.includes(key) ? isYear(value) : [...names, ...places].includes(key) && isText(value))
}

Object.assign(QUESTIONS, {
  '/api/norway': { ...PEOPLE, years: MOST_YEARS, search: norway },
  '/api/openarchives': { ...PEOPLE, search: openArchives },
  '/api/wikitree': { ...PEOPLE, search: wikiTree }
})

async function search (question, kind) {
  if (kind.search) return kind.search(question)
  const found = await askArchives(kind.path, { ...question, sort: 'date', limit: LIMIT })
  const hits = found.items.map(({ id, metadata }) => ({ id, ...Object.fromEntries(kind.keep.filter(k => metadata[k]).map(k => [k, metadata[k]])) }))
  return { total: found.totalHits, hits }
}

async function record (id) {
  const found = await askArchives('register/' + id)
  return Object.fromEntries(Object.entries(found).filter(([key, value]) => typeof value === 'string' && !NOT_SHOWN.has(key)))
}

export default {
  async fetch (request) {
    const { pathname, origin } = new URL(request.url)
    const kind = QUESTIONS[pathname]
    if (!kind && pathname !== '/api/record') return reply({ error: 'unknown' }, 404)
    if (request.method !== 'POST') return reply({ error: 'method' }, 405)
    if (request.headers.get('origin') !== origin) return reply({ error: 'origin' }, 403)
    const question = await request.json().catch(() => null)
    if (!question || typeof question !== 'object') return reply({ error: 'question' }, 400)
    if (kind ? !isValid(question, kind) : !/^[A-Za-z0-9]{10,40}$/.test(question.id)) return reply({ error: 'question' }, 400)
    try {
      return reply(kind ? await search(question, kind) : await record(question.id))
    } catch {
      return reply({ error: 'archives' }, 502)
    }
  }
}
