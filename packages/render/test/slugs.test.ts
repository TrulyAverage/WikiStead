import { expect, test } from 'vitest'
import { createSlugger, slugify } from '../src/slugs.ts'

test('slugs keep letters and digits of every script', () => {
  expect(['Überblick', '概要', 'First steps!', "What's 2 + 2?", 'हिन्दी', '🎉', '❤️', ''].map(slugify)).toEqual(
    ['überblick', '概要', 'first-steps', 'what-s-2-2', 'हिन्दी', 'section', 'section', 'section'])
})

test('composed and decomposed letters give the same slug', () => {
  expect(slugify('u\u0308ber')).toBe(slugify('\u00fcber'))
})

test('repeats get a number, even when that number is already in use', () => {
  const next = createSlugger()
  expect(['Notes', 'Notes', 'Notes 2', 'Notes', 'constructor'].map(next)).toEqual(
    ['notes', 'notes-2', 'notes-2-2', 'notes-3', 'constructor'])
})
