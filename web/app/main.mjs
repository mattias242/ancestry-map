// The start page: open a file, choose a person, show the map. What is sent, and when, is in lookup.mjs.
import { questionsAbroad } from './abroad.mjs'
import { archiveSearches, asOnMap } from './archives.mjs'
import { createMap } from './background.mjs'
import { decode, parse } from './gedcom.mjs'
import { questions } from './matches.mjs'
import { build } from './people.mjs'
import { createFinder } from './places.mjs'
import { registerQuestion } from './registers.mjs'
import { createReview } from './review.mjs'
import { createView } from './view.mjs'

const $ = id => document.getElementById(id)
const SHOWN = 12

const load = async name => {
  const response = await fetch(`data/${name}.json`)
  if (!response.ok) throw new Error(`Kartans data gick inte att hämta (${response.status}). Ladda om sidan.`)
  return response.json()
}
const base = load('basemap')
const finder = Promise.all([load('sweden'), load('world')]).then(([sweden, world]) => createFinder(sweden, world))

let tree = null
let view = null
let shown = null // the person the map starts from

function say (status, error = '') {
  $('status').textContent = status
  $('error').textContent = error
}
/** Let the browser paint the message before heavy work. */
const painted = () => new Promise(resolve => setTimeout(resolve, 30))

function showPage (id) {
  for (const page of ['start', 'review', 'app']) $(page).hidden = page !== id
  window.scrollTo(0, 0)
}
const showStart = () => showPage('start')

const review = createReview({ onPerson: person => showMap(person), onBack: () => showPage(shown ? 'app' : 'start') })
async function showReview () {
  say('Granskar trädet …')
  await painted()
  try {
    review.show(tree, await finder, shown)
    showPage('review')
    say('')
  } catch (error) {
    showStart()
    say('', error.message)
  }
}

const years = person => {
  const [born, died] = [tree.year(person, 'BIRT'), tree.year(person, 'DEAT')]
  return born || died ? ` ${born ?? '?'}–${died ?? ''}` : ''
}

/** The youngest of a line with the most ancestors: probably the one who made the tree. */
function suggestions () {
  const youngest = [...tree.people.keys()].filter(p => !tree.children(p).length).slice(0, 3000)
  const counted = youngest.map(p => [p, tree.generations(p).size]).sort((a, b) => b[1] - a[1]).map(([p]) => p)
  return counted.length ? counted : [...tree.people.keys()]
}

function listPeople (people) {
  $('who').replaceChildren(...people.slice(0, SHOWN).map(person => {
    const button = document.createElement('button')
    button.textContent = tree.name(person) + years(person)
    button.addEventListener('click', () => showMap(person))
    const item = document.createElement('li')
    item.append(button)
    return item
  }))
  if (!people.length) $('who').innerHTML = '<li class="mut">Ingen träff.</li>'
}

function choosePerson () {
  const suggested = suggestions()
  $('found').textContent = `${tree.people.size} personer i filen. Överst står de som har flest anor.`
  $('find').value = ''
  $('find').oninput = () => {
    const wanted = $('find').value.trim().toLowerCase()
    listPeople(wanted ? [...tree.people.keys()].filter(p => tree.name(p).toLowerCase().includes(wanted)) : suggested)
  }
  listPeople(suggested)
  $('choose').hidden = false
  $('find').focus()
}

async function openFile (read) {
  $('choose').hidden = true
  say('Läser filen …')
  await painted()
  try {
    tree = parse(decode(new Uint8Array(await read())))
    choosePerson()
    say('')
  } catch (error) {
    say('', error.message)
  }
}

/** What can be asked about one person, or null for someone who may be alive. */
function allQuestions (tree, person, places) {
  const found = questions(tree, person, places)
  if (!found) return null
  const wanted = registerQuestion(tree, person, places)
  return [...(wanted ? [{ kind: 'register', title: 'Avskrivna register', fit: wanted }] : []), ...found, ...questionsAbroad(tree, person, places)]
}

async function showMap (person) {
  say('Letar upp orterna …')
  await painted()
  try {
    const places = await finder
    const data = build(tree, person, places)
    const background = await base
    shown = person
    showPage('app')
    view ??= createView(createMap($('map'), background))
    view.show(data, i => archiveSearches(tree, data.ids[i], asOnMap(places, data, i)), i => allQuestions(tree, data.ids[i], asOnMap(places, data, i)))
    say('')
  } catch (error) {
    showStart()
    say('', error.message)
  }
}

$('file').addEventListener('change', () => {
  const [file] = $('file').files
  if (file) openFile(() => file.arrayBuffer())
  $('file').value = ''
})
$('example').addEventListener('click', () => openFile(async () => (await fetch('example.gedcom.txt')).arrayBuffer()))
$('reviewtree').addEventListener('click', () => { shown = null; showReview() })
$('reviewline').addEventListener('click', showReview)
$('person').addEventListener('click', () => { showStart(); choosePerson() })
$('other').addEventListener('click', () => { tree = shown = null; $('choose').hidden = true; showStart() })

const drop = $('drop')
document.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over') })
document.addEventListener('dragleave', () => drop.classList.remove('over'))
document.addEventListener('drop', e => {
  e.preventDefault()
  drop.classList.remove('over')
  const [file] = e.dataTransfer?.files ?? []
  if (file && !$('start').hidden) openFile(() => file.arrayBuffer())
})

try {
  await Promise.all([base, finder])
} catch (error) {
  say('', error.message)
}
document.body.dataset.ready = ''
