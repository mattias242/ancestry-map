// Swedish first names and patronymics: is Persson a son of Pehr?

const VARIANTS = ['per pehr peder petter peter petrus pär pelle', 'olof olov olaf ola olle oluf olaus ol ohl', 'johan johannes jan jon john jöns johansson joen joan jean hans jonas jöran',
  'anders andreas andrea', 'nils nicolaus niklas nicklas nels', 'lars laurentius lasse lorens lorentz', 'karl carl carolus', 'erik eric erich ericus er', 'mats mattias matts mathias matthias mattes',
  'sven svend swen', 'jakob jacob jeppe', 'mikael mickel michael mikkel', 'kristoffer christoffer christopher kristofer', 'göran jöran georg jörgen örjan', 'henrik hindrik hinrik henric',
  'bengt benkt benedikt', 'håkan haquin håkon', 'gustaf gustav gösta', 'daniel dan', 'samuel samul', 'rasmus erasmus', 'tor tord tore ture', 'knut kanut', 'gunnar gunne', 'filip philip',
  'esbjörn esbern esber', 'arvid arfved arved', 'bertil bertel', 'torbjörn torbern', 'elof elov', 'björn biörn', 'hans hannes', 'botvid', 'kristian christian']

const simple = name => name.toLowerCase().normalize('NFC').replace(/[^\p{L}]/gu, '').replace(/hv|fv|w/g, 'v').replace(/th/g, 't').replace(/ch|ck|c/g, 'k').replace(/ph/g, 'f')
  .replace(/x/g, 'ks').replace(/hr/g, 'r').replace(/(.)\1+/g, '$1')
const groupsOf = Map.groupBy(VARIANTS.flatMap((names, group) => names.split(' ').map(name => [simple(name), group])), ([name]) => name)

export const sameName = (a, b) => {
  const [x, y] = [simple(a), simple(b)]
  if (x === y) return true
  const groups = (groupsOf.get(y) ?? []).map(([, g]) => g)
  return (groupsOf.get(x) ?? []).some(([, g]) => groups.includes(g))
}
/** Spellings of the same name give the same key. */
export const nameKey = name => name.split(/\s+/).map(simple).filter(Boolean).join(' ')

/** "Pehrsdotter" → {stem: 'Pehr', daughter: true}; null for other names. */
export function patronymic (surname) {
  const m = /^(\p{L}{2,}?)(son|sson|dotter|sdotter|doter|sdoter|dtr|sdtr|sdr)$/iu.exec(surname.trim())
  return m && { stem: m[1], daughter: !/son$/i.test(m[2]) }
}

/** At most one letter added, lost or changed. */
function almost (a, b) {
  if (Math.min(a.length, b.length) < 3 || Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  const [x, y] = [a.slice(start), b.slice(start)]
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y
}

/** Can someone with these given names be the father in the patronymic? Spelling is forgiven. */
export function fits (stem, givenNames) {
  const stems = [stem, stem + 's', stem.replace(/s$/i, ''), stem + 'e', stem + 'a']
  return givenNames.split(/[\s-]+/).filter(Boolean).some(name => stems.some(s => sameName(s, name) || almost(simple(s), simple(name))) ||
    (stem.length >= 4 && simple(name).startsWith(simple(stem))))
}
