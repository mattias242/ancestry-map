// The site's only server code: passes one question at a time on to the National Archives' open API
// (data.riksarkivet.se, CC0), which other sites' pages may not read themselves.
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

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })

async function askArchives (path, params = {}) {
  const url = new URL(path, ARCHIVES)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error('archives')
  return response.json()
}

const isText = value => typeof value === 'string' && value.trim() !== '' && value.length <= 80
const isYear = value => Number.isInteger(value) && value >= 1500 && value <= 2100

function isValid (question, { names, places }) {
  const fields = Object.entries(question)
  return fields.some(([key]) => names.includes(key)) &&
    fields.every(([key, value]) => YEARS.includes(key) ? isYear(value) : [...names, ...places].includes(key) && isText(value))
}

async function search (question, kind) {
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
