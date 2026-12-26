// The map view: rings for places, a person's own places, and the family tree with lines.
import { escape as esc } from './background.mjs'
import { symbol, symbols } from './icons.mjs'
import { lookupHtml, startLookup } from './lookup.mjs'
import { ancestors, deathOf, descent, homeOf, inTimeOrder, placesOf } from './tree.mjs'

const L = globalThis.L
const $ = id => document.getElementById(id)
const KINDS = ['Född', 'Bott och andra händelser', 'Vigd', 'Död eller begravd', 'Barn fött här (härlett)']
const COLOURS = ['#0072b2', '#009e73', '#b0508a', '#c4460a', '#8b9499']
const SIDES = ['#22282c', '#0b6fa4', '#c0480c']
/** On a symbol that stands for people on both sides. */
const BOTH_SIDES = '#6a4a78'
const ORDER = ['birth', 'baptism', 'home', 'work', 'move', 'soldier', 'wedding', 'child', 'other', 'death', 'burial']
const VIA = ['född', 'bott', 'vigd', 'död/begravd', 'barn fött här']
const RELATIONS = { f: 'far', m: 'mor', ff: 'farfar', fm: 'farmor', mf: 'morfar', mm: 'mormor' }
const NONE = [0, 0, 0, 0, 0]

const dot = colour => `<span class="dot" style="background:${colour}"></span>`
const years = p => p[2] || p[3] ? ` <span class="mut">${p[2] || '?'}–${p[3] || ''}</span>` : ''
const generationName = n => ['startpersonen', 'förälder', 'mor-/farförälder'][n] ?? 'generation ' + n
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

/** A ring with one arc per kind of event, and a number in it. Returns [radius, svg]. */
function ring (kinds, people) {
  const total = kinds.reduce((a, b) => a + b, 0)
  const r = Math.min(27, 11 + Math.sqrt(people) * 2.1)
  const R = r - 3
  const at = angle => `${(r + R * Math.cos(angle)).toFixed(1)} ${(r + R * Math.sin(angle)).toFixed(1)}`
  let from = -Math.PI / 2
  const arcs = kinds.map((n, kind) => {
    if (!n) return ''
    if (n === total) return `<circle cx="${r}" cy="${r}" r="${R}" fill="none" stroke="${COLOURS[kind]}" stroke-width="5"/>`
    const to = from + n / total * 2 * Math.PI
    const arc = `<path d="M${at(from)}A${R} ${R} 0 ${to - from > Math.PI ? 1 : 0} 1 ${at(to)}" fill="none" stroke="${COLOURS[kind]}" stroke-width="5"/>`
    from = to
    return arc
  }).join('')
  const text = `<text x="${r}" y="${r + 4}" text-anchor="middle" font-size="12" font-weight="600" fill="#22282c">${people}</text>`
  return [r, `<svg width="${2 * r}" height="${2 * r}" aria-hidden="true"><circle cx="${r}" cy="${r}" r="${r - 1}" fill="#fff"/>${arcs}${text}</svg>`]
}

const icon = (html, size) => L.divIcon({ className: 'mk', html, iconSize: [size, size] })

export function createView (map) {
  const rings = L.layerGroup().addTo(map)
  const lines = L.layerGroup().addTo(map)
  const lineRenderer = L.svg({ padding: 0.5 })
  const shown = [1, 1, 1, 1, 0]
  let data = { p: [], l: [], b: [], u: [] }
  let searchesFor = () => null
  let questionsFor = () => null
  let asked = null
  let selected = null // a person
  let place = null // the locations whose people are listed
  let mode = 'own'
  let depth = 5
  let withDescent = false

  const spot = location => data.l[location].slice(0, 2)
  const personButton = i => `<button class="lnk" data-p="${i}">${esc(data.p[i][0])}</button>`
  const badge = event => (data.l[event[1]][3] ? ' <span class="warn">ungefärlig</span>' : '') + (event[5] ? ' <span class="warn">tolkad</span>' : '')
  const included = p => p[1] <= Number($('ge').value) && ($('br').value === '' || p[4].includes(Number($('br').value)))
  const scrollTo = element => { $('side').scrollTop = Math.max(0, element.offsetTop - 20) }

  // --- Rings for all places ---

  function groups () {
    const byPlace = new Map()
    data.p.forEach((p, i) => {
      if (!included(p)) return
      for (const [kind, location] of p[6]) {
        if (!shown[kind]) continue
        if (!byPlace.has(location)) byPlace.set(location, { places: [location], kinds: [...NONE], people: new Set(), counted: new Set() })
        const g = byPlace.get(location)
        g.people.add(i)
        if (!g.counted.has(`${i} ${kind}`)) g.kinds[kind]++
        g.counted.add(`${i} ${kind}`)
      }
    })
    return [...byPlace.values()].sort((a, b) => b.people.size - a.people.size)
  }

  function clusters (zoom) {
    const found = []
    for (const g of groups()) {
      const at = map.project(spot(g.places[0]), zoom)
      const near = found.find(c => c.at.distanceTo(at) < (zoom >= 13.5 ? 4 : 38))
      if (!near) { found.push({ ...g, at }); continue }
      near.places.push(...g.places)
      g.kinds.forEach((n, kind) => { near.kinds[kind] += n })
      g.people.forEach(i => near.people.add(i))
    }
    return found
  }

  function openCluster (cluster, zoom) {
    if (cluster.places.length > 1 && zoom < 13.5) {
      const bounds = L.latLngBounds(cluster.places.map(spot))
      const small = bounds.getNorthEast().distanceTo(bounds.getSouthWest()) < 1500
      map.fitBounds(bounds.pad(0.25), { maxZoom: Math.max(zoom + 2, small ? 14 : 0) })
    }
    showPlace(cluster.places)
  }

  function drawRings () {
    rings.clearLayers()
    if (selected !== null) return
    const zoom = map.getZoom()
    for (const cluster of clusters(zoom)) {
      const [r, svg] = ring(cluster.kinds, cluster.people.size)
      const others = cluster.places.length - 1
      const text = data.l[cluster.places[0]][2] + (others ? ` och ${plural(others, 'plats', 'platser')} till` : '') + ': ' + plural(cluster.people.size, 'person', 'personer')
      L.marker(spot(cluster.places[0]), { alt: text, icon: icon(svg, 2 * r) })
        .bindTooltip(esc(text), { direction: 'top', offset: [0, -r] })
        .on('click', () => openCluster(cluster, zoom)).addTo(rings)
    }
  }

  function showPlace (places) {
    place = places
    const wanted = new Set(places)
    const rows = data.p.flatMap((p, i) => included(p) ? p[6].filter(e => shown[e[0]] && wanted.has(e[1])).map(e => ({ i, e, p })) : [])
    if (!rows.length) { place = null; showAll(); return }
    rows.sort((a, b) => (a.p[2] || a.p[3] || 9e3) - (b.p[2] || b.p[3] || 9e3))
    const one = places.length === 1
    const [lat, lon, label, approximate] = data.l[places[0]]
    const link = `<p class="mut">${approximate ? 'Ungefärligt läge. ' : ''}<a href="https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=14/${lat}/${lon}" target="_blank" rel="noopener">Öppna i OpenStreetMap</a></p>`
    const row = ({ i, e, p }) => `<li>${dot(COLOURS[e[0]])}${personButton(i)}${years(p)}<br><span class="mut">${esc(e[2])} ${esc(e[3])}${one ? '' : ', ' + esc(data.l[e[1]][2])}</span>${badge(e)}</li>`
    $('panel').innerHTML = `<h2>${one ? esc(label) : places.length + ' platser i området'}</h2>${one ? link : ''}<ul>${rows.map(row).join('')}</ul>`
  }

  function showAll () {
    selected = null
    mode = 'own'
    lines.clearLayers()
    $('panel').innerHTML = `<button class="big" id="mytree">Visa släktträdet med linjer</button>
<p class="mut">Klicka på en ring för att se vilka personer som hör till platsen. Välj sedan en person för att se hens orter i ordning.</p>`
    drawRings()
  }

  // --- One person ---

  const personHead = i => {
    const button = (value, text) => `<button data-m="${value}" aria-pressed="${mode === value}">${text}</button>`
    const p = data.p[i]
    return `<button class="lnk" id="back">Tillbaka till alla</button><h2 style="margin-top:8px">${esc(p[0])}</h2>
<p class="mut">${p[2] || '?'}–${p[3] || ''} · ${generationName(p[1])}</p>
<div class="seg" role="group" aria-label="Visning">${button('own', 'Egna orter')}${button('tree', 'Släktträd')}</div>`
  }

  function drawLife (events) {
    const route = events.map(e => spot(e[1])).filter((at, k, all) => !k || String(at) !== String(all[k - 1]))
    if (route.length > 1) L.polyline(route, { color: '#22282c', weight: 2, dashArray: '6 5', interactive: false }).addTo(lines)
    const byPlace = Map.groupBy(events, e => e[1])
    for (const [location, here] of byPlace) {
      const once = [...Map.groupBy(here, e => e[6]).values()].map(([e]) => e)
      const words = [...new Set(here.map(e => e[0] === 4 ? 'barn fött här' : e[2]))]
      const text = data.l[location][2] + ': ' + words.join(', ')
      const [width, height, html] = symbols(once.map(e => [e[6], COLOURS[e[0]]]))
      L.marker(spot(location), { title: text, alt: text, icon: L.divIcon({ className: 'mk', html, iconSize: [width, height] }) })
        .bindTooltip(esc(text), { permanent: byPlace.size < 5, direction: 'top', offset: [0, -height / 2] }).addTo(lines)
    }
    if (route.length) map.fitBounds(L.latLngBounds(route).pad(0.35), { maxZoom: 11 })
  }

  function archives (i) {
    const searches = searchesFor(i)
    asked = questionsFor(i)
    const title = '<h2 class="part">Sök i arkiv och register</h2>'
    if (!searches) return title + '<p class="mut">Personen kan vara i livet, så här finns inga sökningar.</p>'
    const row = s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a><br><span class="mut">${esc(s.note)}</span></li>`
    const groups = [...Map.groupBy(searches, s => s.group)].map(([name, list]) => `<h3>${name}</h3><ul>${list.map(row).join('')}</ul>`)
    return `${title}${lookupHtml(asked ?? [])}<h3>Sök vidare hos Riksarkivet</h3><p class="mut">Färdiga sökningar som öppnas i en ny flik. När du klickar skickas namn, årtal och socken i just den sökningen till Riksarkivet, inget annat. Första gången kan Riksarkivet be dig visa att du är en människa.</p>
${groups.join('')}<p class="mut">Får du ingen träff? Prova en annan stavning (Per, Pehr, Pär) eller ta bort årtalen.</p>`
  }

  function showLife (i) {
    selected = i
    lines.clearLayers()
    drawRings()
    const p = data.p[i]
    const events = inTimeOrder(p[6])
    drawLife(events)
    const row = e => `<li>${symbol(e[6], COLOURS[e[0]])} <b>${esc(data.l[e[1]][2])}</b>${badge(e)}<br><span class="mut">${esc(e[2])} ${esc(e[3])}</span><br><span class="mut">I trädet: ”${esc(e[4])}”</span></li>`
    const relatives = (title, list) => `<p><b>${title}:</b> ${list.map(k => personButton(k) + years(data.p[k])).join(', ')}</p>`
    const children = data.p.flatMap((q, k) => q[5].includes(i) ? [k] : [])
    $('panel').innerHTML = personHead(i) +
      (events.length ? `<ul>${events.map(row).join('')}</ul>` : '<p>Trädet har ingen ort som går att placera för den här personen.</p>') +
      (p[5].length ? relatives('Föräldrar', p[5]) : '<p class="mut">Inga föräldrar inlagda.</p>') +
      (children.length ? relatives('Barn i den direkta linjen', children) : '') + archives(i)
    scrollTo($('panel'))
  }

  // --- The family tree ---

  function curve (a, b, bend) {
    const [p, q] = [map.project(a, 8), map.project(b, 8)]
    const d = q.subtract(p)
    const c = L.point((p.x + q.x) / 2 - d.y * bend, (p.y + q.y) / 2 + d.x * bend)
    return Array.from({ length: 21 }, (_, i) => {
      const u = i / 20
      const v = 1 - u
      return map.unproject(L.point(v * v * p.x + 2 * u * v * c.x + u * u * q.x, v * v * p.y + 2 * u * v * c.y + u * u * q.y), 8)
    })
  }

  /** Lines between the same two places are drawn as one. */
  function treeLines (nodes, root) {
    const found = new Map()
    let staying = 0
    const link = (a, b, side, text, dashed, g) => {
      if (a[1] === b[1]) { staying++; return }
      const key = `${a[1]} ${b[1]} ${side}`
      if (!found.has(key)) found.set(key, { from: a[1], to: b[1], side, texts: [], dashed: true, g })
      const line = found.get(key)
      line.texts.push(text)
      line.dashed &&= dashed || a[0] !== 0 || b[0] !== 0
      line.g = Math.min(line.g, g)
    }
    for (const { i, g, side, home, up } of nodes) {
      if (!home || !up) continue
      const role = g - up.g > 1 ? '' : data.p[i][7] === 'F' ? 'mor ' : 'far '
      link(up.home, home, side, `${data.p[up.i][0]} → ${role}${data.p[i][0]}`, g - up.g > 1, g)
    }
    const below = withDescent ? descent(data.p, root).filter(i => homeOf(data.p[i])) : []
    let last = homeOf(data.p[root]) ? root : null
    for (const i of below) {
      if (last !== null) link(homeOf(data.p[last]), homeOf(data.p[i]), 0, `${data.p[last][0]} → barn ${data.p[i][0]}`, false, 1)
      last = i
    }
    return { links: [...found.values()].sort((a, b) => b.g - a.g), staying, below: below.map(i => ({ i, g: 0, side: 0, home: homeOf(data.p[i]), below: true })) }
  }

  function drawLine ({ from, to, side, texts, dashed, g }) {
    const points = curve(spot(from), spot(to), [0.05, 0.13, -0.13][side])
    const more = texts.length > 5 ? `<br>och ${texts.length - 5} till` : ''
    const tip = texts.slice(0, 5).map(esc).join('<br>') + more + `<br><span class="mut">${esc(data.l[from][2] + ' → ' + data.l[to][2])}</span>`
    L.polyline(points, { renderer: lineRenderer, color: SIDES[side], weight: Math.max(1.6, 5 - g * 0.6), opacity: 0.75, dashArray: dashed ? '6 6' : null, interactive: false }).addTo(lines)
    L.polyline(points, { renderer: lineRenderer, color: '#000', opacity: 0, weight: 16 }).bindTooltip(tip, { sticky: true }).addTo(lines)
  }

  /** One marker for a place: a symbol for each kind of event, in the colour of the side of the family. */
  function drawTreePlace (location, here, root) {
    const isRoot = here.some(({ n, events }) => n.i === root && events.includes(n.home))
    const label = data.l[location][2]
    const [{ n: first, events: its }] = here
    const who = here.length === 1 ? `${data.p[first.i][0]}, ${its.map(e => VIA[e[0]]).join(', ')}` : `${here.length} personer`
    const text = isRoot ? `${data.p[root][0]}, ${label}` : `${label}: ${who}`
    const sides = new Map()
    for (const { n, events } of here) {
      for (const e of events) {
        if (!sides.has(e[6])) sides.set(e[6], new Set())
        sides.get(e[6]).add(n.side)
      }
    }
    const colourOf = found => found.has(0) ? SIDES[0] : found.has(1) && found.has(2) ? BOTH_SIDES : SIDES[Math.max(...found)]
    const [width, height, html] = symbols(ORDER.filter(name => sides.has(name)).map(name => [name, colourOf(sides.get(name))]), 0.77)
    L.marker(spot(location), { title: text, alt: text, zIndexOffset: isRoot ? 1000 : 0, icon: L.divIcon({ className: 'mk', html, iconSize: [width, height] }) })
      .bindTooltip(esc(text), { direction: 'top', offset: [0, -height / 2], permanent: isRoot })
      .on('click', () => listTreePlace(location, here.map(({ n }) => n))).addTo(lines)
  }

  const treeRow = n => {
    const relation = n.rel ? RELATIONS[n.rel] ?? n.rel : n.below ? 'i linjen ner till startpersonen' : ''
    const events = [...new Set([n.home, deathOf(data.p[n.i])])].filter(Boolean)
    const where = events.map(e => `${esc(data.l[e[1]][2])} (${VIA[e[0]]})`).join(' · ') || 'ingen ort'
    return `<li>${dot(SIDES[n.side])}<span class="mut">${relation} </span>${personButton(n.i)}${years(data.p[n.i])}<br><span class="mut">${where}</span>${n.home ? badge(n.home) : ''}</li>`
  }

  function listTreePlace (location, nodes) {
    $('tl').innerHTML = `<button class="lnk" id="tall">Visa hela trädet som lista</button><h2 style="margin-top:8px">${esc(data.l[location][2])}</h2><ul>${nodes.map(treeRow).join('')}</ul>`
    $('tall').onclick = () => drawTree(selected, false)
    scrollTo($('tl'))
  }

  function listTree (nodes, staying) {
    const without = nodes.filter(n => !n.home).length
    const summary = `<p class="mut">${nodes.length - 1} anor i trädet${without ? `, varav ${without} utan ort` : ''}.${staying ? ` ${staying} led stannar på samma ort och har ingen linje.` : ''}</p>`
    const title = g => ['', 'Föräldrar', 'Mor- och farföräldrar'][g] ?? 'Generation ' + g
    const generations = [...Map.groupBy(nodes.slice(1), n => n.g)]
    $('tl').innerHTML = summary + generations.map(([g, list]) => `<h3>${title(g)} (${list.length})</h3><ul>${list.map(treeRow).join('')}</ul>`).join('')
  }

  function drawTree (root, fitted) {
    lines.clearLayers()
    const deepest = Number($('dep')?.value ?? 0)
    if ($('dv')) $('dv').textContent = deepest
    const nodes = ancestors(data.p, root).filter(n => n.g <= deepest)
    const { links, staying, below } = treeLines(nodes, root)
    links.forEach(drawLine)
    const byPlace = placesOf([...nodes, ...below], data.p)
    byPlace.forEach(([location, here]) => drawTreePlace(location, here, root))
    listTree(nodes, staying)
    if (fitted && byPlace.length) map.fitBounds(L.latLngBounds(byPlace.map(([location]) => spot(location))).pad(0.15), { maxZoom: 11 })
  }

  function showTree (i) {
    selected = i
    mode = 'tree'
    place = null
    drawRings()
    const deepest = Math.max(...ancestors(data.p, i).map(n => n.g))
    const slider = `<label class="l" for="dep">Generationer i trädet: <span id="dv"></span></label><input type="range" id="dep" min="1" max="${deepest}" value="${Math.min(depth, deepest)}">`
    const key = (colour, text) => `<span class="key" style="color:${colour}"></span>${text}`
    $('panel').innerHTML = personHead(i) + (deepest ? slider : '<p>Inga föräldrar är inlagda för den här personen.</p>') +
      (data.p[i][1] ? `<label class="ck"><input type="checkbox" id="down" ${withDescent ? 'checked' : ''}>Visa även linjen ner till startpersonen</label>` : '') +
      `<p class="mut">${key(SIDES[1], 'Farssidan')} &nbsp; ${key(SIDES[2], 'Morssidan')} &nbsp; ${key(BOTH_SIDES, 'Båda')}<br>${symbol('birth', SIDES[0])} född &nbsp; ${symbol('death', SIDES[0])} död &nbsp; ${symbol('home', SIDES[0])} annan händelse, när födelseorten saknas<br><span class="key" style="border-top-style:dashed"></span>Streckad: annan ort än födelseort, eller en person utan ort har hoppats över</p><div id="tl"></div>`
    $('dep')?.addEventListener('input', e => { depth = Number(e.target.value); drawTree(i, true) })
    $('down')?.addEventListener('change', e => { withDescent = e.target.checked; drawTree(i, true) })
    drawTree(i, true)
    scrollTo($('panel'))
  }

  const showPerson = i => mode === 'tree' ? showTree(i) : showLife(i)

  // --- The whole page ---

  /** Show where most of it is: a few emigrants should not shrink the map to a globe. */
  function fit () {
    if (!data.l.length) { map.setView([62, 16], 4.5); return }
    const cut = data.l.length > 20 ? Math.floor(data.l.length * 0.06) : 0
    const range = k => { const all = data.l.map(l => l[k]).sort((a, b) => a - b); return [all[cut], all.at(-1 - cut)] }
    const [[south, north], [west, east]] = [range(0), range(1)]
    map.fitBounds(L.latLngBounds([[south, west], [north, east]]).pad(0.1), { maxZoom: 11 })
  }

  function update () {
    const counts = KINDS.map((_, kind) => data.p.filter(p => included(p) && p[6].some(e => e[0] === kind)).length)
    counts.forEach((n, kind) => { $('n' + kind).textContent = n })
    $('gv').textContent = $('ge').value
    lines.clearLayers()
    selected = null
    drawRings()
    if (place) showPlace(place)
    else showAll()
  }

  function search () {
    const wanted = $('q').value.trim().toLowerCase()
    const hits = wanted.length < 2 ? [] : data.p.flatMap((p, i) => p[0].toLowerCase().includes(wanted) ? [i] : []).slice(0, 12)
    const row = i => `<li><button data-p="${i}">${esc(data.p[i][0])}${years(data.p[i])}${data.p[i][6].length ? '' : ' <span class="mut">(ingen ort)</span>'}</button></li>`
    $('res').innerHTML = hits.map(row).join('') || (wanted.length < 2 ? '' : '<li class="mut">Ingen träff bland de direkta anorna.</li>')
  }

  $('types').insertAdjacentHTML('beforeend', KINDS.map((text, kind) => `<label class="ck"><input type="checkbox" data-t="${kind}" ${shown[kind] ? 'checked' : ''}>${dot(COLOURS[kind])}${text}<span class="n" id="n${kind}"></span></label>`).join(''))
  $('types').addEventListener('change', e => { shown[e.target.dataset.t] = Number(e.target.checked); update() })
  $('br').addEventListener('change', update)
  $('ge').addEventListener('input', update)
  $('q').addEventListener('input', search)
  $('app').addEventListener('click', e => {
    const button = e.target.closest('button')
    if (!button) return
    if (button.dataset.m) { mode = button.dataset.m; showPerson(selected) }
    if (button.dataset.p) { $('res').innerHTML = ''; showPerson(Number(button.dataset.p)) }
    if (button.id === 'ask') startLookup($('lookup'), asked)
    if (button.id === 'ask-trees') startLookup($('trees'), asked, true)
    if (button.id === 'mytree') showTree(0)
    if (button.id === 'back') { place = null; showAll(); fit() }
  })
  map.on('zoomend', drawRings)

  return {
    show (built, archiveSearches, archiveQuestions) {
      data = built
      searchesFor = archiveSearches
      questionsFor = archiveQuestions
      place = null
      const placed = data.p.slice(1).filter(p => p[6].length).length
      $('title').textContent = data.p[0][0] + ': anor på kartan'
      $('sum').textContent = `${placed} av ${data.p.length - 1} anor har minst en ort som går att visa.`
      $('br').innerHTML = '<option value="">Alla grenar</option>' + data.b.map((b, i) => `<option value="${i}">${esc(b)} och anor</option>`).join('')
      const deepest = Math.max(1, ...data.p.filter(p => p[6].length).map(p => p[1]))
      $('ge').max = deepest
      $('ge').value = deepest
      $('q').value = ''
      $('res').innerHTML = ''
      $('un').innerHTML = data.u.map(([text, people]) => `<li>”${esc(text)}”: ${[...new Set(people)].map(personButton).join(', ')}</li>`).join('') || '<li class="mut">Alla orter är placerade.</li>'
      map.invalidateSize()
      update()
      fit()
      $('side').scrollTop = 0
    }
  }
}
