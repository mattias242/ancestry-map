// The list of possible mistakes in the tree, with filters and a file to save.
import { check } from './checks.mjs'
import { escape as esc } from './background.mjs'

const $ = id => document.getElementById(id)
const LEVELS = ['Omöjligt', 'Osannolikt', 'Värt att kolla']
const KINDS = {
  date: 'Datum som inte finns', order: 'Livets händelser i fel ordning', age: 'Orimlig ålder', 'parent-young': 'För ung förälder', 'parent-old': 'För gammal förälder',
  'parent-dead': 'Född efter förälderns död', 'siblings-close': 'Syskon för tätt', wedding: 'Vigslar', loop: 'Ana till sig själv', 'couple-kin': 'Par som är nära släkt', sex: 'Kön och roll',
  duplicate: 'Möjliga dubbletter', 'sibling-name': 'Syskon med samma namn', patronymic: 'Efternamn och far', far: 'Född långt från syskonen', conflict: 'Olika uppgifter om samma sak',
  copied: 'Bara andras träd som källa'
}
const PAGE = 100

/** A cell for Excel: quoted when needed, and never read as a formula. */
const cell = text => {
  const safe = /^[=+\-@\t]/.test(text) ? "'" + text : text
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function createReview ({ onPerson, onBack }) {
  let tree = null
  let findings = []
  let line = null // the ancestors of the map's person
  let limit = PAGE

  const inLine = f => !line || !$('lineonly').checked || f.people.some(p => line.has(p))
  const levelShown = f => $('level' + f.level).checked
  const selected = () => findings.filter(f => inLine(f) && levelShown(f) && ($('kinds').value === '' || $('kinds').value === f.kind))

  const row = f => `<li><b class="level${f.level}">${LEVELS[f.level]}</b> <span class="mut">${KINDS[f.kind]}</span>${f.copied && f.kind !== 'copied' ? ' <span class="warn">från andras träd</span>' : ''}
<p>${esc(f.text)}</p><p class="mut">Visa på kartan: ${f.people.slice(0, 6).map(p => `<button class="lnk" data-id="${esc(p)}">${esc(tree.name(p))}</button>`).join(', ')}</p></li>`

  function draw () {
    const narrowed = findings.filter(inLine)
    LEVELS.forEach((_, level) => { $('levelcount' + level).textContent = narrowed.filter(f => f.level === level).length })
    const list = selected()
    $('findings').innerHTML = list.slice(0, limit).map(row).join('')
    $('more').hidden = list.length <= limit
    $('more').textContent = `Visa fler (${list.length - limit} kvar)`
    $('save').disabled = !list.length
    const wrong = narrowed.filter(f => f.kind !== 'copied').length
    $('reviewsum').textContent = `${line && $('lineonly').checked ? line.size : tree.people.size} personer granskade. ` + (wrong ? wrong === 1 ? 'En sak ser konstig ut.' : `${wrong} saker ser konstiga ut.` : 'Inga misstänkta fel hittades.')
  }

  function save () {
    const rows = selected().map(f => [LEVELS[f.level], KINDS[f.kind], f.text, f.copied ? 'ja' : ''])
    // The mark in front tells Excel that the letters are UTF-8.
    const text = '\ufeff' + [['Hur säkert', 'Typ', 'Vad', 'Från andras träd'], ...rows].map(r => r.map(cell).join(';')).join('\r\n') + '\r\n'
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
    link.download = 'granskning.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  }

  const redraw = () => { limit = PAGE; draw() }
  $('levels').insertAdjacentHTML('beforeend', LEVELS.map((text, level) => `<label class="ck"><input type="checkbox" id="level${level}" checked>${text}<span class="n" id="levelcount${level}"></span></label>`).join(''))
  for (const id of ['levels', 'narrow']) $(id).addEventListener('change', redraw)
  $('more').addEventListener('click', () => { limit += PAGE; draw() })
  $('save').addEventListener('click', save)
  $('reviewback').addEventListener('click', onBack)
  $('findings').addEventListener('click', e => {
    const button = e.target.closest('[data-id]')
    if (button) onPerson(button.dataset.id)
  })

  return {
    /** `root`: the person of the map the review was opened from, if any. */
    show (opened, finder, root) {
      if (tree !== opened) findings = check(opened, finder)
      tree = opened
      line = root && new Set(tree.generations(root).keys())
      $('reviewback').textContent = root ? 'Tillbaka till kartan' : 'Tillbaka'
      $('linelabel').hidden = !root
      $('linelabel').querySelector('span').textContent = root ? `Bara direkta anor till ${tree.name(root)}` : ''
      $('lineonly').checked = Boolean(root)
      const kinds = Map.groupBy(findings, f => f.kind)
      $('kinds').innerHTML = '<option value="">Alla</option>' + Object.entries(KINDS).filter(([kind]) => kinds.has(kind)).map(([kind, text]) => `<option value="${kind}">${text} (${kinds.get(kind).length})</option>`).join('')
      redraw()
    }
  }
}
