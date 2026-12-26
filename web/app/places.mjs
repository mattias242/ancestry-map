// Finds the places of a family tree in a gazetteer.
//
// A place is written from small to large: "Tällberg, Leksand, Dalarna, Sverige". The large
// parts (country, county, province, municipality) narrow the search, the last parish or town
// is the area, and what stands before it is a farm to look for near that area.

export const FARM = 0
export const PARISH = 1 // the centre of a parish or town: approximate
export const REGION = 2

const COUNTIES = {
  AB: 'Stockholms län', A: 'Stockholms stad', C: 'Uppsala län', D: 'Södermanlands län', E: 'Östergötlands län', F: 'Jönköpings län',
  G: 'Kronobergs län', H: 'Kalmar län', I: 'Gotlands län', K: 'Blekinge län', L: 'Kristianstads län', M: 'Malmöhus län',
  N: 'Hallands län', O: 'Göteborgs och Bohus län', P: 'Älvsborgs län', R: 'Skaraborgs län', S: 'Värmlands län', T: 'Örebro län',
  U: 'Västmanlands län', W: 'Dalarnas län', X: 'Gävleborgs län', Y: 'Västernorrlands län', Z: 'Jämtlands län',
  AC: 'Västerbottens län', BD: 'Norrbottens län'
}
const PROVINCES = {
  'Västra Götaland': 'O P R', Skåne: 'L M', Blekinge: 'K', Halland: 'N', Småland: 'F G H', Öland: 'H', Gotland: 'I',
  Östergötland: 'E', Västergötland: 'P R O', Bohuslän: 'O', Dalsland: 'P', Närke: 'T', Värmland: 'S T', Södermanland: 'D AB',
  Västmanland: 'U T', Uppland: 'C AB U X', Dalarna: 'W', Gästrikland: 'X', Hälsingland: 'X', Medelpad: 'Y', Ångermanland: 'Y AC',
  Jämtland: 'Z', Härjedalen: 'Z', Västerbotten: 'AC BD', Norrbotten: 'BD', Lappland: 'AC BD'
}
const OTHER_REGION_NAMES = { Kopparberg: 'W', Dalecarlia: 'W', Scania: 'L M', Sörmland: 'D AB' }
// These are towns too, so without "län" they only mean the county when something stands before them.
const COUNTY_TOWNS = new Set(['stockholm', 'uppsala', 'jonkoping', 'kalmar', 'kristianstad', 'orebro', 'kopparberg'])
const COUNTRY_WORDS = {
  sverige: 'SE', sweden: 'SE', sverge: 'SE', swe: 'SE', norge: 'NO', norway: 'NO', danmark: 'DK', usa: 'US', us: 'US', 'u.s.a.': 'US',
  amerika: 'US', england: 'GB', skottland: 'GB', scotland: 'GB', wales: 'GB', storbritannien: 'GB', holland: 'NL', tyskland: 'DE', preussen: 'DE', prussia: 'DE'
}
const CITY_NAMES = {
  köpenhamn: 'copenhagen', københavn: 'copenhagen', helsingfors: 'helsinki', åbo: 'turku', kristiania: 'oslo', christiania: 'oslo', danzig: 'gdańsk',
  reval: 'tallinn', warszawa: 'warsaw', rom: 'rome', prag: 'prague', wien: 'vienna', münchen: 'munich', köln: 'cologne', hannover: 'hanover', bryssel: 'brussels'
}
const LANGUAGES = ['sv', 'en', 'no', 'da', 'de', 'fi']
const SUFFIX = /\s+(?:s:n|sn|socken|sogn|kyrksocken|sokn|förs\.?|församling|parish|kommun|stad|by)$/i
const PARISH_WORD = /\s(?:s:n|sn|socken|sogn|sokn|kyrksocken|förs\.?|församling|parish)$/i
const DISTRICT = /\s(?:hd|hd\.|härad|härads|bergslag|bergslags|skeppslag|tingslag|prost\.?|prosteri|pastorat)$/i
const AREA_ONLY = /^(?:socken|sn|kyrka|förs\.?|församling|okänd|unknown|\W*)$/i
const DIRECTIONS = /^(?:västra|östra|norra|södra|stora|lilla|gamla|nya|v|ö|n|s|st|l)\.?\s+/i
const NOISE = /(^|[^\p{L}])(?:gård|hammare|hammar|hammarebruk|bruk|bruks|södra|norra|nedre|övre|lilla|stora|västra|vestra|östra|östergård|övergård|nordgård|norrgård|södergård|västergård|mellangård|backstuga|torp|nr|\d+[:\d]*)(?=$|[^\p{L}])/giu

const letters = s => s.toLowerCase().replace(/ø/g, 'ö').replace(/æ/g, 'ä').replace(/[^\p{L}]/gu, '')
const plain = s => letters(s).replace(/[åä]/g, 'a').replace(/ö/g, 'o').replace(/é/g, 'e')
/** Old and new spellings of a name come out the same: Hvetlanda/Vetlanda, Carlscrona/Karlskrona. */
const sound = s => letters(s).replace(/hv|fv|w/g, 'v').replace(/qv|qu/g, 'kv').replace(/f$/, 'v').replace(/ä|é/g, 'e').replace(/th/g, 't')
  .replace(/dt/g, 't').replace(/x/g, 'ks').replace(/c(?!h)/g, 'k').replace(/(.)\1+/g, '$1')
export const distance = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos(a.lat * Math.PI / 180))
const point = (item, label, precision) => ({ lat: item.lat, lon: item.lon, label, precision })

const KEYS = [letters, sound, plain]

/** Names → items: by exact letters first, then by sound, then without å, ä and ö; each also without a genitive s. */
class Index {
  constructor (items) {
    this.maps = KEYS.map(key => Map.groupBy(items, item => key(item.name)))
  }

  /** The first way of reading the name that gives something `accept` keeps. */
  find (name, accept = () => true) {
    if (letters(name).length < 2) return []
    for (const [i, key] of KEYS.entries()) {
      const wanted = key(name)
      for (const k of wanted.endsWith('s') ? [wanted, wanted.slice(0, -1)] : [wanted]) {
        const found = (this.maps[i].get(k) ?? []).filter(accept)
        if (found.length) return found
      }
    }
    return []
  }
}

function countryNames () {
  const names = new Map(Object.entries(COUNTRY_WORDS))
  const labels = new Map()
  for (const language of LANGUAGES) {
    const display = new Intl.DisplayNames([language], { type: 'region', fallback: 'none' })
    for (let a = 65; a < 91; a++) {
      for (let b = 65; b < 91; b++) {
        const code = String.fromCharCode(a, b)
        const name = display.of(code)
        if (!name) continue
        if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), code)
        if (language === 'sv') labels.set(code, name)
      }
    }
  }
  return { names, labels }
}

const regionKey = name => plain(name.replace(/&/g, ' och ').replace(/\s+(?:län|lan|l\.?|county)$/i, '').replace(/s(?=\s|$)/g, ''))

/** Provinces and counties by name, however they are written: "Göteborg & Bohus", "Kristianstads l." */
function swedishRegions () {
  const named = [...Object.entries(COUNTIES).map(([letter, label]) => [label, letter, label]),
    ...Object.entries(PROVINCES).map(([name, list]) => [name, list, name]),
    ...Object.entries(OTHER_REGION_NAMES).map(([name, list]) => [name, list, name])]
  return new Map(named.map(([name, list, label]) => [regionKey(name), { counties: list.split(' '), label }]))
}

const middle = items => ({ lat: items.reduce((n, i) => n + i.lat, 0) / items.length, lon: items.reduce((n, i) => n + i.lon, 0) / items.length })

/** Put commas where people leave them out: "Näs sn på Gotland" → "Näs sn, Gotland". */
const withCommas = text => text.replace(/\s(?:på|i|hos)\s+/gi, ', ')
  .replace(/(\s(?:sn|socken|sogn|sokn|förs\.?|församling))\s+(?=\p{L})/giu, '$1, ')

const split = text => withCommas(text).split(/[,;/()[\]]|\s+-\s+/)
  .map(part => part.replace(/[?"”]/g, '').replace(/\s+/g, ' ').trim())
  .filter(part => part && !DISTRICT.test(part))

export function createFinder (sweden, world) {
  const parishes = sweden.parishes.map(([name, lat, lon, county, municipality]) => ({ name, lat, lon, county, municipality, parish: true }))
  const towns = sweden.towns.map(([name, lat, lon, county, municipality]) => ({ name, lat, lon, county, municipality }))
  const municipalityNames = new Map(sweden.municipalities.map(m => [m[3], m[0]]))
  // Municipalities are listed in the genitive: "Munkedals", "Härjedalens kommun", but also "Mönsterås".
  const municipalities = new Index(sweden.municipalities.flatMap(([name, , , code]) => [...new Set([name, name.replace(/s?( kommun)?$/, '')])].map(n => ({ name: n, code }))))
  const areas = new Index([...towns, ...parishes]) // the town first: it is where a town's parish is meant
  // "Alstad" for Västra Alstad, tried when the name alone gives nothing.
  const shortAreas = new Index(parishes.filter(p => DIRECTIONS.test(p.name)).map(p => ({ ...p, name: p.name.replace(DIRECTIONS, ''), full: p.name })))
  const spots = sweden.places.map(([name, lat, lon]) => ({ name, lat, lon }))
  const farms = new Index(spots)
  const plainFarms = new Index(spots.map(f => ({ ...f, name: f.name.replace(NOISE, '$1') })).filter(f => letters(f.name).length > 2))
  const cities = world.cities.map(([name, lat, lon, country, state, population]) => ({ name, lat, lon, country, state, population }))
  const cityIndex = new Index(cities)
  const { names: countries, labels: countryLabels } = countryNames()
  const stateList = Object.entries(world.states).flatMap(([country, all]) => Object.entries(all).map(([code, name]) => ({ country, code, name })))
  const states = new Map(stateList.map(s => [s.name.toLowerCase(), s]))
  const regions = swedishRegions()
  const cache = new Map()

  /** Is this one of the large parts? Then note it in `hint`. */
  function isLarge (word, hint, isLast) {
    if (COUNTIES[word] && (!hint.country || hint.country === 'SE')) {
      hint.counties ??= [word]
      hint.region ??= COUNTIES[word]
      return true
    }
    const country = countries.get(word.toLowerCase())
    if (country) { hint.country ??= country; return true }
    const state = states.get(word.toLowerCase()) ?? stateList.find(s => s.country === hint.country && s.code === word)
    if (state && (!hint.country || hint.country === state.country)) {
      hint.state ??= state
      hint.country ??= state.country
      return true
    }
    const region = regions.get(regionKey(word))
    if (!region) return false
    if (COUNTY_TOWNS.has(plain(word))) {
      if (isLast) return false
      hint.town ??= word
    }
    hint.counties ??= region.counties
    hint.region ??= region.label
    return true
  }

  /** Names from small to large, and what the large parts said. */
  function read (text) {
    const hint = {}
    const names = []
    const parts = split(text)
    for (let i = parts.length - 1; i >= 0; i--) {
      if (isLarge(parts[i], hint, i === 0)) continue
      // "Kville Bohuslän": the last word can be a large part too.
      const words = parts[i].split(' ')
      while (words.length > 1 && isLarge(words.at(-1), hint, false)) words.pop()
      names.unshift(words.join(' '))
    }
    return { names, hint }
  }

  const inside = hint => parishes.filter(p => (!hint.counties || hint.counties.includes(p.county)) &&
    (!hint.municipality || hint.municipality.includes(p.municipality)))

  const label = (area, hint) => `${area.full ?? area.name}, ${hint.region ?? COUNTIES[area.county] ?? municipalityNames.get(area.municipality)}`

  /** The areas a name can mean. Borders have moved and people misremember, so next door is close enough. */
  function areasNamed (name, hint, accept = () => true) {
    const wanted = name.replace(SUFFIX, '')
    const strict = a => accept(a) && (!hint.counties || hint.counties.includes(a.county)) &&
      (!hint.municipality || hint.municipality.includes(a.municipality))
    const nearby = a => accept(a) && hint.inside.some(p => distance(p, a) < 25)
    for (const [index, test] of [[areas, strict], [shortAreas, strict], [areas, nearby]]) {
      const found = index.find(wanted, test)
      // A town and a parish of the same name side by side are one.
      if (found.length) return found.filter((a, i) => !found.slice(0, i).some(b => distance(a, b) < 15))
    }
    return []
  }

  const parishOf = spot => parishes.reduce((best, p) => distance(spot, p) < distance(spot, best) ? p : best)

  function farmNear (names, area) {
    const belongs = f => distance(area, f) < 15 || (distance(area, f) < 50 && parishOf(f).name === area.name)
    for (const name of names) {
      if (AREA_ONLY.test(name)) continue
      for (const [index, wanted] of [[farms, name], [farms, name.replace(SUFFIX, '')], [plainFarms, name.replace(NOISE, '$1')]]) {
        const nearest = index.find(wanted, belongs).sort((a, b) => distance(area, a) - distance(area, b))[0]
        if (nearest) return { ...nearest, name: name.replace(SUFFIX, '') }
      }
    }
    return null
  }

  function inAreas (found, smaller, hint) {
    const options = found.map(area => {
      const farm = farmNear(smaller, area)
      const at = farm ? point(farm, `${farm.name}, ${label(area, hint)}`, FARM) : point(area, label(area, hint), PARISH)
      return { farm, at: { ...at, parish: area.full ?? area.name, county: area.county } }
    })
    const withFarm = options.filter(o => o.farm)
    return (withFarm.length ? withFarm : options).map(o => o.at)
  }

  /** "Tällberg Leksand": the area can be the last or the first words of a part without a comma. */
  function areaInWords (name, smaller, hint) {
    const words = name.replace(SUFFIX, '').split(' ')
    for (let k = 1; k < words.length; k++) {
      for (const [area, rest] of [[words.slice(k), words.slice(0, k)], [words.slice(0, -k), words.slice(-k)]]) {
        if (letters(area.join('')).length < 4) continue
        const found = areasNamed(area.join(' '), hint)
        if (!found.length) continue
        const options = inAreas(found, [...smaller, rest.join(' ')], hint)
        const isOneName = !smaller.length && options[0].precision !== FARM && farms.find(name).length
        return isOneName ? null : options
      }
    }
    return null
  }

  /** A town that is also a municipality often only says roughly where the parish before it is. */
  function parishBefore (town, smaller, hint) {
    if (town.parish || !municipalities.find(town.name).length) return null
    for (let i = smaller.length - 1; i >= 0; i--) {
      const found = areasNamed(smaller[i], hint, a => a.parish && distance(a, town) < 45)
      if (found.length) return inAreas(found, smaller.slice(0, i), hint)
    }
    return null
  }

  function inParishOrTown (names, hint) {
    const marked = names.findLastIndex(name => PARISH_WORD.test(name) && areasNamed(name, hint).length)
    if (marked >= 0) return inAreas(areasNamed(names[marked], hint), names.slice(0, marked), hint)
    for (let i = names.length - 1; i >= 0; i--) {
      const smaller = names.slice(0, i)
      const found = areasNamed(names[i], hint)
      const options = found.length ? parishBefore(found[0], smaller, hint) ?? inAreas(found, smaller, hint) : areaInWords(names[i], smaller, hint)
      if (options) return options
    }
    return null
  }

  function inSweden (names, hint) {
    for (const name of names) {
      const wanted = name.replace(SUFFIX, '')
      const spelledSo = item => letters(item.name) === letters(wanted)
      const [found, sameName] = [municipalities.find(wanted), areas.find(wanted)]
      // Håbo is a municipality, though it sounds like the town Habo.
      const isOnlyMunicipality = !sameName.length || (found.some(spelledSo) && !sameName.some(spelledSo))
      if (!found.length || !isOnlyMunicipality) continue
      hint.municipality ??= found.map(m => m.code)
      names = names.filter(n => n !== name)
    }
    const narrowed = hint.counties || hint.municipality
    hint.inside = narrowed ? inside(hint) : []
    const options = inParishOrTown(names, hint)
    if (options) return { options }
    // No parish: a farm in the municipality or county, or anywhere, is a guess.
    const within = f => !narrowed || hint.inside.some(p => distance(p, f) < 10)
    const loose = names.filter(n => !AREA_ONLY.test(n)).map(n => farms.find(n, within)).find(f => f.length)
    if (loose) return { guess: true, options: loose.map(f => point(f, [f.name, hint.region].filter(Boolean).join(', '), FARM)) }
    if (!hint.inside.length) return null
    return { options: [point(middle(hint.inside), hint.region ?? municipalityNames.get(hint.municipality[0]), REGION)] }
  }

  function abroad (names, hint) {
    const here = c => (!hint.country || c.country === hint.country) && (!hint.state || c.state === hint.state.code)
    const place = [hint.state?.name, countryLabels.get(hint.country)].filter(Boolean).join(', ')
    const near = hint.country ? cities.filter(here).slice(0, 5) : []
    const nextDoor = c => near.some(n => distance(n, c) < 200)
    for (const [accept, guess] of [[here, !hint.country], [nextDoor, true]]) {
      for (const name of names) {
        const known = CITY_NAMES[name.toLowerCase()] ?? name
        const city = cityIndex.find(known, c => accept(c) && (hint.country || c.population >= 100000)).toSorted((a, b) => b.population - a.population)[0]
        if (city) return { guess, options: [point(city, `${name}, ${here(city) && place ? place : countryLabels.get(city.country)}`, PARISH)].map(o => ({ ...o, country: city.country })) }
      }
    }
    return near.length ? { options: [{ ...point(middle(near), place, REGION), country: hint.country }] } : null
  }

  function search (text) {
    const { names, hint } = read(text)
    if (hint.country && hint.country !== 'SE') return abroad(names, hint)
    const found = names.length || hint.counties ? inSweden(names, hint) : null
    // "Storgatan 3, Uppsala": the county's name was the town after all.
    if (hint.town && (!found || found.guess || found.options[0].precision === REGION)) return inSweden([...names, hint.town], { inside: [] })
    return found ?? (hint.country ? null : abroad(names, hint))
  }

  return {
    /** {options: [{lat, lon, label, precision, parish, county, country}], guess} or null; a country is only given abroad. More than one option means the text is ambiguous. */
    locate (text) {
      if (!cache.has(text)) cache.set(text, search(text))
      return cache.get(text)
    }
  }
}

/** Choose the option nearest the places already known: the relatives' if any, else the whole family's. */
export function choose (located, relatives, family) {
  if (located.options.length === 1) return { ...located.options[0], guess: Boolean(located.guess) }
  const known = relatives.length ? relatives : family
  if (!known.length) return null
  const gap = option => Math.min(...known.map(k => distance(k, option)))
  const best = located.options.map(o => ({ o, d: gap(o) })).sort((a, b) => a.d - b.d)[0]
  // A farm without a parish is only believed close to the family.
  return located.guess && best.d > 40 ? null : { ...best.o, guess: true }
}
