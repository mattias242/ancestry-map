import assert from 'node:assert/strict'
import worker from '../web/_worker.js'
import { feature, scenario } from './scenario.mjs'

const SITE = 'https://example.test'
/** Ask the server, with the archives replaced by `answer`. */
async function ask (path, body, { answer = () => Response.json({ totalHits: 0, items: [] }), origin = SITE, method = 'POST' } = {}) {
  const sent = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, options) => { sent.push({ url: new URL(url), options }); return answer(new URL(url)) }
  try {
    const response = await worker.fetch(new Request(SITE + path, { method, headers: { origin, 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify(body) : undefined }), {})
    return { response, sent, body: await response.json() }
  } finally { globalThis.fetch = real }
}
const PARENTS = { fathers_name: 'Nils Persson', mothers_name: 'Elna', year_min: 1780, year_max: 1800 }

feature('The server between the page and the National Archives', () => {
  scenario('A question is passed on, and the answer comes back without the rest', async () => {
    // Given archives that know of one birth
    const answer = () => Response.json({ totalHits: 1, _links: {}, items: [{ id: 'abcDEF1234567890', type: 'BirthRecord', _links: {}, metadata: { date: '1790-05-03', childsName: 'Bengta', parish: 'Löddeköpinge', other: 'x' } }] })
    // When the page asks for the children of a couple
    const { response, sent, body } = await ask('/api/births', PARENTS, { answer })
    // Then only that question went to the archives, without telling who asked
    assert.equal(sent.length, 1)
    assert.equal(sent[0].url.origin + sent[0].url.pathname, 'https://data.riksarkivet.se/api/records/birthrecords')
    assert.deepEqual(Object.fromEntries(sent[0].url.searchParams), { fathers_name: 'Nils Persson', mothers_name: 'Elna', year_min: '1780', year_max: '1800', sort: 'date', limit: '100' })
    assert.deepEqual(Object.keys(sent[0].options.headers), ['accept'])
    // And the answer holds the birth, and is stored nowhere
    assert.deepEqual(body, { total: 1, hits: [{ id: 'abcDEF1234567890', date: '1790-05-03', childsName: 'Bengta', parish: 'Löddeköpinge' }] })
    assert.equal(response.headers.get('cache-control'), 'no-store')
  })

  scenario('Weddings and single records can be asked for', async () => {
    // Given the two other questions
    // When they are asked
    const wedding = await ask('/api/weddings', { grooms_name: 'Nils Persson', brides_name: 'Elna', county: 'Skåne län' })
    const record = await ask('/api/record', { id: 'abcDEF1234567890' }, { answer: () => Response.json({ volume: 'C I:1 s. 52', archive: 'Kyrkoarkiv', createdBy: 'x' }) })
    // Then each goes to its own part of the archives
    assert.equal(wedding.sent[0].url.pathname, '/api/records/marriagerecords')
    assert.equal(record.sent[0].url.href, 'https://data.riksarkivet.se/register/abcDEF1234567890')
    assert.deepEqual(record.body, { volume: 'C I:1 s. 52', archive: 'Kyrkoarkiv' })
  })

  scenario('It cannot be used for anything else', async () => {
    // Given questions it was not made for
    const wrong = [
      ['/api/births', { ...PARENTS, transcribed_text: 'x' }], // an unknown field
      ['/api/births', { year_min: 1780 }], // no name
      ['/api/births', { ...PARENTS, year_min: 'x' }],
      ['/api/births', { ...PARENTS, fathers_name: 'x'.repeat(200) }],
      ['/api/births', { ...PARENTS, fathers_name: { a: 1 } }],
      ['/api/births', null],
      ['/api/record', { id: '../api/records?name=x' }]
    ]
    // When they are asked
    for (const [path, body] of wrong) {
      const { response, sent } = await ask(path, body)
      // Then they are refused, and nothing reaches the archives
      assert.equal(response.status, 400, JSON.stringify(body))
      assert.equal(sent.length, 0)
    }
    assert.equal((await ask('/api/other', {})).response.status, 404)
    assert.equal((await ask('/api/births', PARENTS, { method: 'GET' })).response.status, 405)
    assert.equal((await ask('/api/births', PARENTS, { origin: 'https://evil.test' })).response.status, 403)
  })

  scenario('When the archives are down, the page is told so', async () => {
    // Given archives that fail, or answer with something else than JSON
    for (const answer of [() => { throw new Error('timeout') }, () => new Response('x', { status: 503 }), () => new Response('<html>')]) {
      // When a question is asked
      const { response, body } = await ask('/api/births', PARENTS, { answer })
      // Then the answer says that, and nothing about the question
      assert.equal(response.status, 502)
      assert.deepEqual(body, { error: 'archives' })
    }
  })
})

feature('The server between the page and the other archives', () => {
  scenario('The Norwegian census is asked for each year, and answers in one form', async () => {
    // Given a census that knows of one man, born in 1862
    const answer = url => Response.json(url.searchParams.get('fodselsaar') === '1862'
      ? { total_found: 1, results: [{ pfid: 'pf01036351003393', fornavn: 'Ole', etternavn: 'Johansen', fodselsaar: '1862', fodselsdato: '07-16', fodested: 'Eidsberg', bosted: 'Fredheim', stilling_stand: 'Skomaker', relaterte_personer: [{ fornavn: 'Theoline', etternavn: 'Pedersdatter', fodselsaar: '1863' }] }] }
      : { total_found: 0, results: [] })
    // When he is asked for
    const { sent, body } = await ask('/api/norway', { first_name: 'Ole', last_name: 'Johansen', year_min: 1861, year_max: 1863 }, { answer })
    // Then there is one question a year
    assert.deepEqual(sent.map(s => s.url.searchParams.get('fodselsaar')), ['1861', '1862', '1863'])
    assert.equal(sent[0].url.origin, 'https://api.digitalarkivet.no')
    // And he comes with his household and a link
    assert.deepEqual(body, { total: 1, hits: [{ name: 'Ole Johansen', born: '1862-07-16', place: 'Eidsberg', note: 'Bodde 1910: Fredheim · Skomaker · Hushåll: Theoline Pedersdatter 1863', url: 'https://www.digitalarkivet.no/en/census/person/pf01036351003393' }] })
  })

  scenario('Open Archives and WikiTree answer in the same form', async () => {
    // Given one answer from each
    const dutch = { response: { number_found: 1, docs: [{ personname: 'Jan Janssens', relationtype: 'Bruidegom', eventtype: 'Huwelijk', eventdate: { day: 24, month: 7, year: 1821 }, eventplace: ['Kampenhout'], archive_org: 'Rijksarchief', url: 'https://www.openarchieven.nl/abl:1' }] } }
    const profile = { Name: 'Persson-1', FirstName: 'Anders', LastNameAtBirth: 'Persson', BirthDate: '1790-07-00', DeathDate: '0000-00-00', BirthLocation: 'Falun', IsLiving: 0 }
    const wiki = [{ status: 0, total: 2, matches: [profile, { ...profile, Name: 'Persson-2', IsLiving: 1 }] }]
    // When both are asked
    const a = await ask('/api/openarchives', { first_name: 'Jan', last_name: 'Janssens', year_min: 1800, year_max: 1850 }, { answer: () => Response.json(dutch) })
    const b = await ask('/api/wikitree', { first_name: 'Anders', last_name: 'Persson', year_min: 1790, year_max: 1790 }, { answer: () => Response.json(wiki) })
    // Then the answers look alike, and the living are left out
    assert.equal(a.sent[0].url.searchParams.get('name'), 'Jan Janssens 1800-1850')
    assert.deepEqual(a.body.hits, [{ name: 'Jan Janssens', date: '1821-07-24', place: 'Kampenhout', note: 'Huwelijk · Bruidegom · Rijksarchief', url: 'https://www.openarchieven.nl/abl:1' }])
    assert.deepEqual(b.body.hits, [{ name: 'Anders Persson', born: '1790-07', place: 'Falun', url: 'https://www.wikitree.com/wiki/Persson-1' }])
  })

  scenario('Links to anywhere else are not passed on, and half questions are refused', async () => {
    // Given an answer with a dangerous link, and a question without years
    const bad = { response: { number_found: 1, docs: [{ personname: 'Jan', url: 'javascript:alert(1)' }] } }
    // When they are asked
    const { body } = await ask('/api/openarchives', { first_name: 'Jan', last_name: 'Janssens', year_min: 1800, year_max: 1850 }, { answer: () => Response.json(bad) })
    const half = await ask('/api/norway', { first_name: 'Ole', last_name: 'Johansen' })
    const wide = await ask('/api/norway', { first_name: 'Ole', last_name: 'Johansen', year_min: 1700, year_max: 1900 })
    // Then the link is gone, and nothing was sent for the others
    assert.equal(body.hits[0].url, undefined)
    assert.deepEqual([half.response.status, wide.response.status, half.sent.length + wide.sent.length], [400, 400, 0])
  })

  scenario('An archive that says no is an archive that does not answer', async () => {
    // Given WikiTree saying that too many have asked
    const answer = () => new Response('[{"status":"Limit exceeded."}]', { status: 429 })
    // When it is asked
    const { response } = await ask('/api/wikitree', { first_name: 'Anders', last_name: 'Persson', year_min: 1790, year_max: 1790 }, { answer })
    // Then the page is told so
    assert.equal(response.status, 502)
  })
})
