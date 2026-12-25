import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { decode, parse, swedishDate } from '../web/app/gedcom.mjs'
import { feature, scenario } from './scenario.mjs'

const example = parse(await readFile(new URL('../web/example.gedcom.txt', import.meta.url), 'utf8'))

feature('Reading a GEDCOM file', () => {
  scenario('Ancestors are counted in generations from the starting person', () => {
    // Given the invented family
    // When the ancestors of the youngest are looked up
    const generations = example.generations('@I1@')
    // Then parents are one step back and grandparents two, and a father's sibling is left out
    assert.deepEqual([...generations], [['@I1@', 0], ['@I2@', 1], ['@I3@', 1], ['@I4@', 2], ['@I5@', 2]])
  })

  scenario('A person entered as their own parent does not hang the page', () => {
    // Given a tree with a loop
    const tree = parse('0 @A@ INDI\n1 FAMC @F@\n0 @F@ FAM\n1 HUSB @A@\n')
    // When the ancestors are looked up
    // Then the person is counted once
    assert.deepEqual([...tree.generations('@A@')], [['@A@', 0]])
  })

  scenario('Dates are shown in Swedish', () => {
    // Given a GEDCOM date range
    // When it is translated
    // Then both the words and the month are Swedish
    assert.equal(swedishDate('BET 3 MAY 1898 AND 1900'), 'mellan 3 maj 1898 och 1900')
  })

  scenario('Swedish letters survive in every common file encoding', () => {
    // Given the same place saved the ways different programs do
    const text = charset => `0 HEAD\n1 CHAR ${charset}\n0 @A@ INDI\n1 BIRT\n2 PLAC Öråker\n`
    const latin1 = s => Uint8Array.from(s, c => c.charCodeAt(0))
    const utf16 = s => new Uint8Array([0xff, 0xfe, ...new Uint8Array(Uint16Array.from(s, c => c.charCodeAt(0)).buffer)])
    const files = {
      utf8: new TextEncoder().encode(text('UTF-8')),
      ansi: latin1(text('ANSI')),
      utf16: utf16(text('UNICODE')),
      ansel: latin1(text('ANSEL').replace('Ö', '\u00e8O').replace('å', '\u00eaa'))
    }
    for (const [name, bytes] of Object.entries(files)) {
      // When the file is read
      const tree = parse(decode(bytes))
      // Then the place is spelled right
      assert.equal(tree.first('@A@', 'BIRT', 'PLAC'), 'Öråker', name)
    }
  })

  scenario('Something that is not a family tree is refused', () => {
    // Given a text without any people
    // When it is read
    // Then the reader says so
    assert.throws(() => parse('hello\nworld'), /inga personer/i)
  })
})
