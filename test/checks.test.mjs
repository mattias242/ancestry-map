import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { check, IMPOSSIBLE, UNLIKELY, HINT } from '../web/app/checks.mjs'
import { span } from '../web/app/dates.mjs'
import { parse } from '../web/app/gedcom.mjs'
import { createFinder } from '../web/app/places.mjs'
import { feature, scenario } from './scenario.mjs'

const json = async name => JSON.parse(await readFile(new URL(`../web/data/${name}.json`, import.meta.url), 'utf8'))
const finder = createFinder(await json('sweden'), await json('world'))

const EVENTS = { born: 'BIRT', baptised: 'CHR', died: 'DEAT', buried: 'BURI', lived: 'RESI' }
/** person('A', 'Anna /Ek/', 'F', { born: '1840', at: 'Mora' }) → GEDCOM lines. */
function person (id, name, sex, { at, sources = [], ...events } = {}) {
  const lines = Object.entries(events).flatMap(([event, dates]) => [dates].flat().map(date =>
    `1 ${EVENTS[event]}\n2 DATE ${date}${event === 'born' && at ? `\n2 PLAC ${at}` : ''}`))
  return [`0 @${id}@ INDI`, `1 NAME ${name}`, `1 SEX ${sex}`, ...lines, ...sources.map(s => `1 SOUR @${s}@`)].join('\n')
}
const family = (id, husband, wife, children, married) => [`0 @${id}@ FAM`, husband && `1 HUSB @${husband}@`, wife && `1 WIFE @${wife}@`,
  ...children.map(c => `1 CHIL @${c}@`), married && `1 MARR\n2 DATE ${married}`].filter(Boolean).join('\n')
/** Parse the records, linking people to their families as real files do. */
function treeOf (...records) {
  const links = new Map()
  for (const record of records) {
    const id = /^0 (@\w+@) FAM/.exec(record)?.[1]
    if (!id) continue
    for (const [, role, who] of record.matchAll(/^1 (HUSB|WIFE|CHIL) (@\w+@)/gm)) {
      links.set(who, [...(links.get(who) ?? []), `1 ${role === 'CHIL' ? 'FAMC' : 'FAMS'} ${id}`])
    }
  }
  return parse(records.map(r => [r, ...(links.get(/^0 (@\w+@) INDI/.exec(r)?.[1]) ?? [])].join('\n')).join('\n'))
}
const found = (...records) => check(treeOf(...records), finder, 2026)
const only = (findings, kind) => {
  assert.deepEqual(findings.map(f => f.kind), [kind], findings.map(f => f.text).join('\n'))
  return findings[0]
}

feature('Reading how exact a date is', () => {
  scenario('A year alone can be any day of that year', () => {
    // Given a year and a full date in it
    // When both are read
    const [year, day] = [span('1840'), span('3 MAY 1840')]
    // Then the day is inside the year, and is a single day
    assert.ok(year.from < day.from && day.to < year.to)
    assert.equal(day.from, day.to)
  })

  scenario('Approximate and open dates are wider', () => {
    // When dates are written as about, before, after and between
    // Then they cover what they may mean
    assert.ok(span('ABT 1840').from < span('1838').from)
    assert.equal(span('BEF 1840').from, -Infinity)
    assert.equal(span('AFT 1840').to, Infinity)
    assert.equal(span('BET 1840 AND 1842').to, span('1842').to)
    assert.equal(span('okänt'), null)
  })
})

feature('Finding mistakes in time', () => {
  scenario('A mother who was two years old', () => {
    // Given a mother born 1840 and a daughter born 1842
    const findings = found(person('M', 'Anna /Ek/', 'F', { born: '1840' }), person('D', 'Eva /Ek/', 'F', { born: '1842' }), family('F', null, 'M', ['D']))
    // When the tree is checked
    const finding = only(findings, 'parent-young')
    // Then it is impossible, and the text says who, when and how old
    assert.equal(finding.level, IMPOSSIBLE)
    assert.match(finding.text, /Eva Ek.*1842.*Anna Ek.*1840.*2 år/)
    assert.deepEqual(finding.people, ['@M@', '@D@'])
  })

  scenario('Several children with the same impossible parent are one finding', () => {
    // Given a mother with a birth year after both children's
    const findings = found(person('M', 'Anna /Ek/', 'F', { born: '1860' }), person('A', 'Eva /Ek/', 'F', { born: '1842' }), person('B', 'Ida /Ek/', 'F', { born: '1845' }), family('F', null, 'M', ['A', 'B']))
    // When the tree is checked
    // Then the mother is reported once, with both children
    assert.deepEqual(only(findings, 'parent-young').people, ['@M@', '@A@', '@B@'])
  })

  scenario('A young mother is unlikely, and an ordinary one is fine', () => {
    // Given mothers of 13, 25 and 60
    const mother = born => found(person('M', 'Anna /Ek/', 'F', { born }), person('D', 'Eva /Ek/', 'F', { born: '1 JUN 1850' }), family('F', null, 'M', ['D']))
    // When the trees are checked
    // Then 13 is unlikely, 25 passes and 60 is impossible
    assert.equal(only(mother('1 JAN 1837'), 'parent-young').level, UNLIKELY)
    assert.deepEqual(mother('1825'), [])
    assert.equal(only(mother('1790'), 'parent-old').level, IMPOSSIBLE)
  })

  scenario('An inexact date gets the benefit of the doubt', () => {
    // Given a mother born about 1840 and a child born 1853
    const findings = found(person('M', 'Anna /Ek/', 'F', { born: 'ABT 1840' }), person('D', 'Eva /Ek/', 'F', { born: '1853' }), family('F', null, 'M', ['D']))
    // When the tree is checked
    // Then nothing is reported, since she may have been 18
    assert.deepEqual(findings, [])
  })

  scenario('Children born after a parent died', () => {
    // Given parents who died in January 1850
    const child = born => found(person('P', 'Per /Ek/', 'M', { died: '1 JAN 1850' }), person('M', 'Anna /Ek/', 'F', { died: '1 JAN 1850' }), person('D', 'Eva /Ek/', 'F', { born }), family('F', 'P', 'M', ['D']))
    // When a child is born five months or two years later
    // Then only the mother is reported in the first case, and both in the second
    assert.deepEqual(child('1 JUN 1850').map(f => f.people[0]), ['@M@'])
    assert.deepEqual(child('1852').map(f => f.kind), ['parent-dead', 'parent-dead'])
  })

  scenario('The events of a life in the wrong order', () => {
    // When someone dies before birth, is buried before death, or lives on after it
    // Then each is reported
    only(found(person('A', 'Eva /Ek/', 'F', { born: '1850', died: '1840' })), 'order')
    only(found(person('A', 'Eva /Ek/', 'F', { died: '5 MAY 1850', buried: '1 MAY 1850' })), 'order')
    only(found(person('A', 'Eva /Ek/', 'F', { died: '1850', lived: '1870' })), 'order')
    assert.deepEqual(found(person('A', 'Eva /Ek/', 'F', { born: '1800', baptised: '1800', died: '1850', buried: '1850' })), [])
  })

  scenario('A life that is too long', () => {
    // When someone became 107 or 140 years old
    // Then the first is unlikely and the second impossible
    assert.equal(only(found(person('A', 'Eva /Ek/', 'F', { born: '1700', died: '1807' })), 'age').level, UNLIKELY)
    assert.equal(only(found(person('A', 'Eva /Ek/', 'F', { born: '1700', died: '1840' })), 'age').level, IMPOSSIBLE)
  })

  scenario('Siblings born too close', () => {
    // Given a mother with children born four months apart, or twins
    const siblings = (a, b) => found(person('M', 'Anna /Ek/', 'F'), person('A', 'Eva /Ek/', 'F', { born: a }), person('B', 'Ida /Ek/', 'F', { born: b }), family('F', null, 'M', ['A', 'B']))
    // When the tree is checked
    // Then the first is reported, and the twins are not
    only(siblings('1 JAN 1850', '1 MAY 1850'), 'siblings-close')
    assert.deepEqual(siblings('1 JAN 1850', '2 JAN 1850'), [])
  })

  scenario('Weddings', () => {
    // Given a couple
    const wedding = date => found(person('H', 'Per /Ek/', 'M', { born: '1820', died: '1880' }), person('W', 'Anna /Ek/', 'F', { born: '1825' }), family('F', 'H', 'W', [], date))
    // When they marry as children, after a death, or as adults
    // Then only the last passes
    assert.equal(only(wedding('1832'), 'wedding').people.length, 2)
    only(wedding('1885'), 'wedding')
    assert.deepEqual(wedding('1850'), [])
  })

  scenario('Dates that do not exist or have not been', () => {
    // When a date is 31 February, or in the future
    // Then it is reported, but not 30 February 1712, which Sweden had
    only(found(person('A', 'Eva /Ek/', 'F', { born: '31 FEB 1850' })), 'date')
    only(found(person('A', 'Eva /Ek/', 'F', { born: '2150' })), 'date')
    assert.deepEqual(found(person('A', 'Eva /Ek/', 'F', { born: '30 FEB 1712' })), [])
  })

  scenario('A year that has lost a digit', () => {
    // Given a mother born in the year 184, and a child born in 1865
    const findings = found(person('M', 'Anna /Ek/', 'F', { born: '184' }), person('D', 'Eva /Ek/', 'F', { born: '1865' }), family('F', null, 'M', ['D']))
    // When the tree is checked
    // Then the year is reported, and not that she was 1681 years old
    assert.match(only(findings, 'date').text, /184.*sakna en siffra/)
  })

  scenario('One mistake is reported once', () => {
    // Given a father born and dead long before his child
    const findings = found(person('P', 'Per /Ek/', 'M', { born: '1500', died: '1570' }), person('D', 'Eva /Ek/', 'F', { born: '1700' }), family('F', 'P', null, ['D']))
    // When the tree is checked
    // Then his age is reported, and not his death as well
    only(findings, 'parent-old')
  })

  scenario('Two different births for one person', () => {
    // When two births are recorded nine years apart
    // Then it is a hint that two people were merged
    assert.equal(only(found(person('A', 'Eva /Ek/', 'F', { born: ['1840', '1849'] })), 'conflict').level, HINT)
    assert.deepEqual(found(person('A', 'Eva /Ek/', 'F', { born: ['1840', '3 MAY 1840'] })), [])
  })
})

feature('Finding mistakes in the family', () => {
  scenario('Someone who is their own ancestor', () => {
    // Given a father who is also his own grandson
    // When the tree is checked
    const findings = found(person('A', 'Per /Ek/', 'M'), person('B', 'Nils /Ek/', 'M'), family('F', 'A', null, ['B']), family('G', 'B', null, ['A']))
    // Then the loop is reported once
    assert.equal(only(findings, 'loop').people.length, 2)
  })

  scenario('A wife or husband who is also a sibling', () => {
    // Given siblings entered as a couple
    // When the tree is checked
    // Then it is reported
    only(found(person('P', 'Per /Ek/', 'M'), person('A', 'Nils /Ek/', 'M'), person('B', 'Eva /Ek/', 'F'), family('F', 'P', null, ['A', 'B']), family('G', 'A', 'B', [])), 'couple-kin')
  })

  scenario('The same person entered twice', () => {
    // Given two people with the same name, spelled differently, and the same birthday
    const findings = found(person('A', 'Eva Lisa /Hvid/', 'F', { born: '3 MAY 1840' }), person('B', 'Eva Lisa /Vid/', 'F', { born: '3 MAY 1840' }))
    // When the tree is checked
    // Then they may be the same
    only(findings, 'duplicate')
  })

  scenario('Siblings with the same name', () => {
    // Given a child named after a dead sibling, and one named after a living one
    const siblings = died => found(person('P', 'Per /Ek/', 'M'), person('A', 'Eva /Ek/', 'F', { born: '1840', died }), person('B', 'Eva /Ek/', 'F', { born: '1845' }), family('F', 'P', null, ['A', 'B']))
    // When the trees are checked
    // Then only the second is reported
    assert.deepEqual(siblings('1842'), [])
    only(siblings('1900'), 'sibling-name')
  })

  scenario('Siblings with the same name and birth year are one person entered twice', () => {
    // Given two siblings called Eva, born the same year but with different family names
    const findings = found(person('P', 'Per /Ek/', 'M'), person('A', 'Eva /Ek/', 'F', { born: '1840', died: '1900' }), person('B', 'Eva /Alm/', 'F', { born: '1840' }), family('F', 'P', null, ['A', 'B']))
    // When the tree is checked
    // Then they are reported as the same person, once
    only(findings, 'duplicate')
  })

  scenario('A patronymic that does not fit the father', () => {
    // Given a father called Pehr
    const child = (name, sex) => found(person('P', 'Pehr /Nilsson/', 'M', { born: '1770' }), person('C', name, sex, { born: '1800' }), family('F', 'P', null, ['C']))
    // When his children are called Persson, Pettersdotter and Andersdotter
    // Then only the last is a hint that the father may be wrong
    assert.deepEqual(child('Eva /Persdoter/', 'F'), [])
    assert.deepEqual(child('Eva /Peerdotter/', 'F'), [])
    assert.deepEqual(child('Olof /Persson/', 'M'), [])
    assert.deepEqual(child('Eva /Pettersdotter/', 'F'), [])
    assert.match(only(child('Eva /Andersdotter/', 'F'), 'patronymic').text, /Andersdotter.*Pehr/)
  })

  scenario('Short forms in a patronymic are understood', () => {
    // Given children called Ersdotter and Ohlsson
    const child = (father, name, sex) => found(person('P', father, 'M'), person('C', name, sex, { born: '1780' }), family('F', 'P', null, ['C']))
    // When their fathers are Erik and Olof
    // Then nothing is reported
    assert.deepEqual(child('Erik /Ek/', 'Eva /Ersdotter/', 'F'), [])
    assert.deepEqual(child('Olof /Ek/', 'Nils /Ohlsson/', 'M'), [])
  })

  scenario('A woman with a -son name may have it from her husband', () => {
    // Given a daughter called Andersson whose father is called Pehr
    // When the tree is checked
    // Then nothing is reported
    assert.deepEqual(found(person('P', 'Pehr /Nilsson/', 'M'), person('C', 'Eva /Andersson/', 'F', { born: '1800' }), family('F', 'P', null, ['C'])), [])
  })

  scenario('A family name is not taken for a patronymic', () => {
    // Given a son born in 1890, when -son had become a family name
    // When the tree is checked
    // Then nothing is reported
    assert.deepEqual(found(person('P', 'Karl /Andersson/', 'M', { born: '1860' }), person('C', 'Olof /Andersson/', 'M', { born: '1890' }), family('F', 'P', null, ['C'])), [])
  })

  scenario('A child born far from all its siblings', () => {
    // Given siblings born in Leksand, and one in Skåne between them
    const child = (id, born, at) => person(id, `${id} /Ek/`, 'F', { born, at })
    const findings = found(person('P', 'Per /Ek/', 'M'), child('A', '1840', 'Leksand, Dalarna'), child('B', '1842', 'Alstad, Skåne'), child('C', '1844', 'Leksand, Dalarna'), family('F', 'P', null, ['A', 'B', 'C']))
    // When the tree is checked
    // Then the odd one out is pointed at, with the distance
    const finding = only(findings, 'far')
    assert.equal(finding.people[0], '@B@')
    assert.match(finding.text, /\d{3} km/)
  })
})

feature('Finding what was copied from others', () => {
  const sources = ['0 @S1@ SOUR\n1 TITL Exempel Web Site', '0 @S2@ SOUR\n1 TITL Leksand C:12']

  scenario('A person whose only source is somebody else\'s tree', () => {
    // Given one person with only a family site as source, and one with a church book too
    const findings = found(person('A', 'Eva /Ek/', 'F', { sources: ['S1'] }), person('B', 'Ida /Ek/', 'F', { sources: ['S1', 'S2'] }), ...sources)
    // When the tree is checked
    // Then the first is listed, with the site's name
    const finding = only(findings, 'copied')
    assert.deepEqual(finding.people, ['@A@'])
    assert.match(finding.text, /Exempel Web Site/)
  })

  scenario('A mistake in copied data says so', () => {
    // Given an impossible life with only a family site as source
    const findings = found(person('A', 'Eva /Ek/', 'F', { born: '1850', died: '1840', sources: ['S1'] }), ...sources)
    // When the tree is checked
    // Then the finding is marked as copied, and comes first
    assert.equal(findings[0].kind, 'order')
    assert.equal(findings[0].copied, true)
  })
})
