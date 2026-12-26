import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { closest, questionsAbroad } from '../web/app/abroad.mjs'
import { parse } from '../web/app/gedcom.mjs'
import { createFinder } from '../web/app/places.mjs'
import { feature, scenario } from './scenario.mjs'

const json = async name => JSON.parse(await readFile(new URL(`../web/data/${name}.json`, import.meta.url), 'utf8'))
const finder = createFinder(await json('sweden'), await json('world'))
const person = (birth, place, death) => parse(`0 @P@ INDI\n1 NAME Ole /Hansen/\n1 SEX M\n1 BIRT\n2 DATE ${birth}\n2 PLAC ${place}${death ? `\n1 DEAT\n2 DATE ${death}` : ''}`)
const ask = tree => questionsAbroad(tree, '@P@', finder, 2026)
const paths = tree => ask(tree).map(q => q.path)

feature('Asking archives in other countries', () => {
  scenario('A Norwegian is looked for in the census of 1910', () => {
    // Given Ole, born in Norway in 1862
    // When the questions are made
    const q = ask(person('1862', 'Oslo, Norge')).find(q => q.path === 'norway')
    // Then the census is asked for his name and the years around
    assert.deepEqual(q.ask, { first_name: 'Ole', last_name: 'Hansen', year_min: 1861, year_max: 1863 })
  })

  scenario('Only the countries of the person\'s places are asked', () => {
    // Given people of different countries and times
    // When the questions are made
    // Then each goes only where the person can be found
    assert.deepEqual(paths(person('1862', 'Oslo, Norge', '1890')), ['wikitree'])
    assert.deepEqual(paths(person('1862', 'Löddeköpinge (M)')), ['wikitree'])
    assert.deepEqual(paths(person('1762', 'Antwerpen, Belgien')), ['openarchives', 'wikitree'])
    assert.deepEqual(paths(person('1960', 'Oslo, Norge')), [])
  })

  scenario('The answers from the right place come first', () => {
    // Given two answers
    const q = ask(person('1862', 'Oslo, Norge')).find(q => q.path === 'norway')
    // When they are put in order
    const [first] = closest(q, [{ name: 'Ole Hansen', born: '1861', place: 'Bergen' }, { name: 'Ole Hansen', born: '1862', place: 'Oslo' }])
    // Then the one from the same place, born the same year, is first
    assert.equal(first.place, 'Oslo')
  })
})
