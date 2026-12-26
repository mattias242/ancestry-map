import assert from 'node:assert/strict'
import worker from '../web/_worker.js'
import { feature, scenario } from './scenario.mjs'

const SITE = 'https://example.test'
/** Ask the server, with the archives replaced by `answer`. */
async function ask (path, body, { answer = () => Response.json({ totalHits: 0, items: [] }), origin = SITE, method = 'POST' } = {}) {
  const sent = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, options) => { sent.push({ url: new URL(url), options }); return answer() }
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
