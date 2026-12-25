import { describe, test } from 'node:test'

export const feature = (name, body) => describe(`Feature: ${name}`, body)
export const scenario = (name, body) => test(`Scenario: ${name}`, body)
