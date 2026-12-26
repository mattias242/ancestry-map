import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { after, before } from 'node:test'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import worker from '../web/_worker.js'
import { feature, scenario } from './scenario.mjs'

const WEB = new URL('../web/', import.meta.url)
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', txt: 'text/plain; charset=utf-8' }
const HEADERS = Object.fromEntries((await readFile(new URL('_headers', WEB), 'utf8')).split('\n')
  .filter(line => line.startsWith('  ')).map(line => { const [name, ...value] = line.trim().split(': '); return [name, value.join(': ')] }))
const EXAMPLE = await readFile(new URL('example.gedcom.txt', WEB))

let server, browser, address
/** What the archives answer: replaced in the scenarios that ask. */
let archives = () => { throw new Error('not expected') }
const realFetch = globalThis.fetch
globalThis.fetch = (url, options) => /^https:\/\/(?:data\.riksarkivet\.se|api\.wikitree\.com)\//.test(url) ? Promise.resolve().then(() => archives(new URL(url))) : realFetch(url, options)

async function askServer (request, response) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const answer = await worker.fetch(new Request(address + request.url.slice(1), { method: request.method, headers: request.headers, body: Buffer.concat(chunks) }), {})
  response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text())
}

async function open (viewport = { width: 1200, height: 800 }) {
  const context = await browser.newContext({ viewport })
  context.setDefaultTimeout(8000)
  const page = await context.newPage()
  page.problems = []
  page.on('pageerror', e => page.problems.push(e.message))
  page.on('console', m => { if (m.type() === 'error') page.problems.push(m.text()) })
  await page.goto(address)
  await page.locator('body[data-ready]').waitFor()
  return page
}

const upload = (page, buffer, name = 'tree.ged') => page.setInputFiles('#file', { name, mimeType: 'text/plain', buffer: Buffer.from(buffer) })

async function openTree (page, buffer = EXAMPLE, person = 'Exempel') {
  await upload(page, buffer)
  await page.locator('#who').getByRole('button', { name: person }).click()
  await page.locator('.mk').first().waitFor()
}

before(async () => {
  server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://x').pathname.slice(1) || 'index.html'
    if (path.startsWith('api/')) return askServer(request, response)
    try {
      const body = await readFile(new URL(path, WEB))
      response.writeHead(200, { ...HEADERS, 'content-type': TYPES[path.split('.').at(-1)] ?? 'application/octet-stream' }).end(body)
    } catch { response.writeHead(path === 'favicon.ico' ? 204 : 404).end() }
  }).listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  address = `http://127.0.0.1:${server.address().port}/`
  browser = await chromium.launch()
})
after(async () => { await browser.close(); server.close() })

feature('Uploading a family tree', () => {
  scenario('A GEDCOM file becomes a map', async () => {
    // Given the page
    const page = await open()
    // When a file is chosen, and the person to start from
    await openTree(page)
    // Then the map and the summary are shown
    assert.match(await page.locator('#sum').innerText(), /4 anor/)
    assert.match(await page.locator('h1:visible').innerText(), /Exempel Påhittad/)
    assert.deepEqual(page.problems, [])
  })

  scenario('The file never leaves the computer', async () => {
    // Given a page that has loaded and then lost its network
    const page = await open()
    await page.context().setOffline(true)
    const requests = []
    page.on('request', r => requests.push(r.url()))
    // When a file is opened and looked at
    await openTree(page)
    await page.click('#mytree')
    // Then everything works, and nothing was asked of any server
    assert.ok(await page.locator('.mk').count() > 1)
    assert.deepEqual(requests, [])
  })

  scenario('A file that is not a family tree gets an explanation', async () => {
    // Given the page
    const page = await open()
    // When a file of another kind is chosen
    await upload(page, 'hello', 'notes.txt')
    // Then the page says what is wrong, and another file can be chosen
    await page.getByRole('alert').getByText(/inga personer/i).waitFor()
    assert.ok(await page.locator('label[for=file]').isVisible())
  })

  scenario('A file can be dropped on the page', async () => {
    // Given the page
    const page = await open()
    // When a file is dropped on it
    const data = await page.evaluateHandle(text => { const d = new DataTransfer(); d.items.add(new File([text], 'x.ged')); return d }, EXAMPLE.toString())
    await page.dispatchEvent('#drop', 'drop', { dataTransfer: data })
    // Then the page asks who to start from
    await page.locator('#who').getByRole('button', { name: 'Exempel' }).waitFor()
  })

  scenario('The page can be tried without a file of one\'s own', async () => {
    // Given the page
    const page = await open()
    // When the example is chosen
    await page.getByRole('button', { name: /påhittad släkt/i }).click()
    // Then the invented family can be opened
    await page.locator('#who').getByRole('button', { name: 'Exempel' }).waitFor()
  })
})

feature('Exploring the map', () => {
  scenario('Another person can be the starting point', async () => {
    // Given a map that starts from the youngest
    const page = await open()
    await openTree(page)
    // When someone else is searched for and chosen
    await page.getByRole('button', { name: 'Byt person' }).click()
    await page.fill('#find', 'far påh')
    await page.locator('#who').getByRole('button', { name: /^Far Påhittad/ }).click()
    // Then the map shows that person's ancestors
    await page.locator('#sum').getByText(/2 anor/).waitFor()
    assert.match(await page.locator('h1:visible').innerText(), /Far Påhittad/)
  })

  scenario('Every person opens in both views', async () => {
    // Given a map
    const page = await open()
    await openTree(page)
    for (const name of ['Far Påhittad', 'Farmor Hittepå']) {
      // When a person is searched for
      await page.fill('#q', name)
      await page.locator('#res button').first().click()
      // Then their places and their tree can be shown
      await page.locator('#panel h2', { hasText: new RegExp('^' + name) }).waitFor()
      await page.click('[data-m=tree]')
      await page.locator('[data-m=tree][aria-pressed=true]').waitFor()
      await page.click('[data-m=own]')
    }
    assert.deepEqual(page.problems, [])
  })

  scenario('Text in the tree cannot run as code', async () => {
    // Given a name and a place that contain HTML
    const evil = '<img src=x onerror="document.body.dataset.hacked=1">'
    const page = await open()
    // When the tree is opened and the person shown
    await openTree(page, `0 @A@ INDI\n1 NAME Elak ${evil}\n1 BIRT\n2 PLAC ${evil}, Leksand\n`, 'Elak')
    await page.click('#mytree')
    // Then it is only shown as text
    assert.equal(await page.evaluate(() => document.body.dataset.hacked), undefined)
    assert.equal(await page.locator('img[src=x]').count(), 0)
  })

  scenario('The page fits a phone', async () => {
    // Given a phone
    const page = await open({ width: 390, height: 800 })
    const width = () => page.evaluate(() => document.documentElement.scrollWidth)
    assert.equal(await width(), 390)
    // When a map is opened
    await openTree(page)
    // Then nothing sticks out to the side
    assert.equal(await width(), 390)
  })
})

feature('Reviewing the tree', () => {
  const broken = `0 @M@ INDI\n1 NAME Anna /Ek/\n1 SEX F\n1 BIRT\n2 DATE 1840\n1 FAMS @F@
0 @D@ INDI\n1 NAME Eva /Ek/\n1 SEX F\n1 BIRT\n2 DATE 1842\n2 PLAC Leksand\n1 FAMC @F@
0 @X@ INDI\n1 NAME Annan /Släkt/\n1 BIRT\n2 DATE 1850\n1 DEAT\n2 DATE 1840
0 @F@ FAM\n1 WIFE @M@\n1 CHIL @D@\n`

  scenario('The mistakes in a tree are listed', async () => {
    // Given a tree with a mother aged two and a death before a birth
    const page = await open()
    await upload(page, broken)
    // When the tree is reviewed
    await page.getByRole('button', { name: 'Granska trädet' }).click()
    // Then both are listed, with an explanation
    await page.locator('#findings').getByText(/Anna Ek.*2 år/).waitFor()
    assert.equal(await page.locator('#findings li').count(), 2)
    assert.deepEqual(page.problems, [])
  })

  scenario('The list can be narrowed to one person\'s ancestors', async () => {
    // Given the map of the daughter
    const page = await open()
    await openTree(page, broken, 'Eva')
    // When the review is opened from the map
    await page.getByRole('button', { name: 'Granska uppgifterna' }).click()
    await page.locator('#findings li').first().waitFor()
    // Then only her line is shown, until the whole tree is asked for
    assert.equal(await page.locator('#findings li').count(), 1)
    await page.getByLabel(/Bara direkta anor/).uncheck()
    assert.equal(await page.locator('#findings li').count(), 2)
    // And the way back to the map is there
    await page.getByRole('button', { name: 'Tillbaka till kartan' }).click()
    assert.ok(await page.locator('#map').isVisible())
  })

  scenario('The list can be saved, without leaving the browser', async () => {
    // Given a review without a network
    const page = await open()
    await page.context().setOffline(true)
    await upload(page, broken)
    await page.getByRole('button', { name: 'Granska trädet' }).click()
    // When it is saved
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Spara listan' }).click()])
    // Then the file has one row for each finding, below a heading
    const text = await readFile(await download.path(), 'utf8')
    assert.equal(text.trim().split('\r\n').length, 3)
    assert.match(text, /Omöjligt;.*Anna Ek/)
  })

  scenario('The invented family shows what a review finds', async () => {
    // Given the invented family, where a woman born in 1845 has a child born in 1990
    const page = await open()
    await page.getByRole('button', { name: /påhittad släkt/i }).click()
    // When it is reviewed
    await page.getByRole('button', { name: 'Granska trädet' }).click()
    // Then her age is pointed out
    await page.locator('#findings').getByText(/Farmor Hittepå.*145 år/).waitFor()
  })

  scenario('A tree without mistakes says so', async () => {
    // Given a mother aged 25
    const page = await open()
    await upload(page, broken.replace('1842', '1865').replace('2 DATE 1850', '2 DATE 1800'))
    // When it is reviewed
    await page.getByRole('button', { name: 'Granska trädet' }).click()
    // Then the page says that nothing was found
    await page.getByText('Inga misstänkta fel hittades').waitFor()
  })
})

feature('A life on the map', () => {
  scenario('Each event has its own symbol, on the map and in the list', async () => {
    // Given a map
    const page = await open()
    await openTree(page)
    const symbols = where => page.locator(`${where} [data-symbol]`).evaluateAll(all => all.map(e => e.dataset.symbol))
    const show = async name => {
      await page.fill('#q', name)
      await page.locator('#res button', { hasText: new RegExp('^' + name) }).click()
    }
    // When a man who was born, married and died in three places is shown
    await show('Far Påhittad')
    // Then the map has a symbol at each of them, and the list the same ones
    assert.deepEqual((await symbols('#map')).sort(), ['birth', 'death', 'wedding'])
    assert.deepEqual(await symbols('#panel'), ['birth', 'wedding', 'death'])
    // And his father, who was born and had a child in one place, has both in one marker
    await show('Farfar Påhittad')
    assert.deepEqual(await symbols('#map .mk'), ['birth', 'child'])
    assert.equal(await page.locator('#map .mk').count(), 1)
    assert.match(await page.locator('#map .mk').getAttribute('title'), /Tällberg.*: född, barn fött här/)
    assert.deepEqual(page.problems, [])
  })

  scenario('Another person\'s death does not look like the starting person\'s', async () => {
    // Given a son born in the place where his father died
    const page = await open()
    await openTree(page, '0 @S@ INDI\n1 NAME Son /Ek/\n1 BIRT\n2 DATE 1830\n2 PLAC Mora, Dalarna\n1 FAMC @F@\n0 @P@ INDI\n1 NAME Per /Ek/\n1 SEX M\n1 DEAT\n2 DATE 1870\n2 PLAC Mora, Dalarna\n1 FAMS @F@\n0 @F@ FAM\n1 HUSB @P@\n1 CHIL @S@\n', 'Son')
    // When the family tree is shown
    await page.click('#mytree')
    // Then the star has the son's colour and the cross that of the father's side
    const colours = await page.locator('#map .mk [data-symbol]').evaluateAll(all => all.map(e => [e.dataset.symbol, e.querySelector('circle').getAttribute('fill')]))
    assert.deepEqual(colours, [['birth', '#22282c'], ['death', '#0b6fa4']])
  })

  scenario('The family tree shows where each ancestor was born and died', async () => {
    // Given a son born in Mora, whose father was born in Leksand and died in Orsa
    const page = await open()
    await openTree(page, '0 @S@ INDI\n1 NAME Son /Ek/\n1 SEX M\n1 BIRT\n2 DATE 1830\n2 PLAC Mora, Dalarna\n1 FAMC @F@\n0 @P@ INDI\n1 NAME Per /Ek/\n1 SEX M\n1 BIRT\n2 DATE 1800\n2 PLAC Leksand, Dalarna\n1 DEAT\n2 DATE 1870\n2 PLAC Orsa, Dalarna\n1 FAMS @F@\n0 @F@ FAM\n1 HUSB @P@\n1 CHIL @S@\n', 'Son')
    // When the family tree is shown
    await page.click('#mytree')
    // Then the map has a star at each birth and a cross at the death
    const symbolsAt = name => page.locator(`#map .mk[title^="${name}"] [data-symbol]`).evaluateAll(all => all.map(e => e.dataset.symbol))
    assert.deepEqual(await symbolsAt('Son Ek, Mora'), ['birth'])
    assert.deepEqual(await symbolsAt('Leksand'), ['birth'])
    assert.deepEqual(await symbolsAt('Orsa'), ['death'])
    // And a click on the cross tells who died there
    await page.locator('#map .mk[title^="Orsa"]').click()
    assert.match(await page.locator('#tl').innerText(), /Orsa[^]*Per Ek[^]*Leksand[^]*född[^]*Orsa[^]*död/)
    assert.deepEqual(page.problems, [])
  })
})

feature('Looking a person up in the archives', () => {
  scenario('A person has ready-made searches, and nothing is sent until one is clicked', async () => {
    // Given a map
    const page = await open()
    const requests = []
    page.on('request', r => requests.push(r.url()))
    await openTree(page)
    // When a person who died long ago is shown
    await page.fill('#q', 'Far Påhittad')
    await page.locator('#res button').first().click()
    // Then there are links to the National Archives, which open in a new tab
    const link = page.locator('#panel a', { hasText: 'Folkräkningar' })
    assert.match(await link.getAttribute('href'), /^https:\/\/sok\.riksarkivet\.se\/folkrakningar\/\?Fornamn=Far/)
    assert.equal(await link.getAttribute('target'), '_blank')
    assert.match(await link.getAttribute('rel'), /noreferrer/)
    // And the page says what a click sends, and has itself sent nothing
    await page.locator('#panel').getByText(/När du klickar skickas/).waitFor()
    assert.deepEqual(requests, [])
  })

  // An invented couple in Skåne with one child
  const COUPLE = ['0 HEAD', '1 CHAR UTF-8', '0 @N@ INDI', '1 NAME Nils /Påhittad/', '1 SEX M', '1 BIRT', '2 DATE 1755', '2 PLAC Löddeköpinge (M)', '1 DEAT', '2 DATE 1820', '1 FAMS @F@',
    '0 @E@ INDI', '1 NAME Elna /Olsdotter/', '1 SEX F', '1 BIRT', '2 DATE 1760', '1 FAMS @F@',
    '0 @B@ INDI', '1 NAME Bengta /Påhittad/', '1 SEX F', '1 BIRT', '2 DATE 1 MAY 1790', '2 PLAC Löddeköpinge (M)', '1 DEAT', '2 DATE 1850', '1 FAMC @F@',
    '0 @F@ FAM', '1 HUSB @N@', '1 WIFE @E@', '1 CHIL @B@', '0 TRLR'].join('\n')

  async function showNils () {
    const page = await open()
    const requests = []
    page.on('request', r => requests.push(r))
    await openTree(page, COUPLE, 'Bengta')
    await page.fill('#q', 'Nils')
    await page.locator('#res button').first().click()
    return { page, requests }
  }

  scenario('A press fetches answers, and shows children missing from the tree', async () => {
    // Given Nils, whose tree has one child, and archives that know of two
    const birth = (id, childsName, date) => ({ id, metadata: { date, childsName, fathersName: 'Påhittad, Nils', mothersName: 'Olsdotter, Elna', parish: 'Löddeköpinge' } })
    archives = url => Response.json(url.pathname.startsWith('/register/')
      ? { childsName: 'Per', archive: 'Löddeköpinge kyrkoarkiv', witnessOfBaptism: '<img src=x onerror=alert(1)>' }
      : url.pathname.endsWith('birthrecords') ? { totalHits: 2, items: [birth('aaaaaaaaaaaa', 'Bengta', '1790-05-03'), birth('bbbbbbbbbbbb', 'Per', '1793-02-??')] } : { totalHits: 0, items: [] })
    const { page, requests } = await showNils()
    // And nothing has been sent when he is shown
    assert.equal(requests.length, 0)
    // When the button is pressed
    await page.click('#ask')
    // Then both children are listed, and only Per is marked as missing
    const per = page.locator('#lookup li', { hasText: 'saknas i trädet?' })
    assert.match(await per.innerText(), /Per[\s\S]*feb 1793, Löddeköpinge/)
    assert.match(await page.locator('#lookup li', { hasText: 'finns i trädet' }).innerText(), /Bengta/)
    // And only the site's own server was asked, about the family alone
    const [asked, files] = [requests.filter(r => r.method() === 'POST'), requests.filter(r => r.method() === 'GET')]
    assert.ok(asked.length && asked.every(r => r.url().startsWith(address + 'api/')))
    assert.equal(asked.some(r => /Bengta|HEAD/.test(r.postData())), false)
    // And the registers on the site were fetched by number, without a name
    assert.ok(files.length && files.every(r => /\/data\/registers\/\d+\.bin$/.test(r.url())))
    // And the whole record can be read, as plain text
    await per.getByRole('button').click()
    await page.getByText('<img src=x onerror=alert(1)>').waitFor()
    assert.deepEqual(page.problems, [])
  })

  scenario('The registers on the site show who died, and where to read it', async () => {
    // Given a register with Nils's death, one with a namesake of another age, and archives without answers
    archives = () => Response.json({ totalHits: 0, items: [] })
    const row = (...values) => values.join('\t')
    const register = [row('D', 'Nils', 'Påhittad', '1820-04-02', '1755', 'Nr 4', 'Löddeköpinge', 'M', '', 'åbo · <b>feber</b>', 'C0000001_00012'), row('D', 'Nils', 'Påhittad', '1820-04-02', '1790', '', 'Husie', 'M', '', 'dräng', '')].join('\n')
    const { page } = await showNils()
    await page.route('**/data/registers/*.bin', route => route.fulfill({ body: gzipSync(register) }))
    // When the button is pressed
    await page.click('#ask')
    // Then the right death is shown, with its reasons and a link to the page in the book
    const hit = page.locator('#lookup li', { hasText: 'Död- och begravningsböcker' })
    assert.match(await hit.innerText(), /Nils Påhittad[\s\S]*2 apr 1820[\s\S]*Löddeköpinge[\s\S]*<b>feber<\/b>[\s\S]*samma socken/)
    assert.equal(await hit.locator('a').getAttribute('href'), 'https://sok.riksarkivet.se/bildvisning/C0000001_00012')
    assert.equal(await hit.count(), 1)
    assert.deepEqual(page.problems, [])
  })

  scenario('Other people\'s trees are only asked with a button of their own', async () => {
    // Given WikiTree with one Nils
    const asked = []
    archives = url => {
      asked.push(url.hostname)
      return url.hostname === 'api.wikitree.com' ? Response.json([{ total: 1, matches: [{ Name: 'Påhittad-1', FirstName: 'Nils', LastNameAtBirth: 'Påhittad', BirthDate: '1755-00-00', IsLiving: 0 }] }]) : Response.json({ totalHits: 0, items: [] })
    }
    const { page } = await showNils()
    // When the first button is pressed
    await page.click('#ask')
    await page.locator('#lookup').getByText('Inga träffar').first().waitFor()
    // Then WikiTree is not asked
    assert.equal(asked.includes('api.wikitree.com'), false)
    // When the other one is pressed
    await page.click('#ask-trees')
    // Then its answer is shown with a link
    assert.match(await page.locator('#trees li a').getAttribute('href'), /^https:\/\/www\.wikitree\.com\/wiki\/P/)
  })

  scenario('When the archives are down, the page says so', async () => {
    // Given archives that do not answer
    archives = () => { throw new Error('down') }
    const { page } = await showNils()
    // When the button is pressed
    await page.click('#ask')
    // Then that is said, and the links are still there
    await page.getByText('Riksarkivet svarar inte just nu').first().waitFor()
    assert.ok(await page.locator('#panel a[target=_blank]').count() > 0)
  })
})
