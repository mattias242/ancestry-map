import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { after, before } from 'node:test'
import { chromium } from 'playwright'
import { feature, scenario } from './scenario.mjs'

const WEB = new URL('../web/', import.meta.url)
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', txt: 'text/plain; charset=utf-8' }
const HEADERS = Object.fromEntries((await readFile(new URL('_headers', WEB), 'utf8')).split('\n')
  .filter(line => line.startsWith('  ')).map(line => { const [name, ...value] = line.trim().split(': '); return [name, value.join(': ')] }))
const EXAMPLE = await readFile(new URL('example.gedcom.txt', WEB))

let server, browser, address

async function open (viewport = { width: 1200, height: 800 }) {
  const context = await browser.newContext({ viewport })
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
      await page.locator('#panel h2', { hasText: name }).waitFor()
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
