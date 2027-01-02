import { expect, test } from 'vitest'
import { checkFields } from '../src/index.ts'

const good = { name: 'side', label: 'Side', kind: 'choice', start: 'hero', help: 'Who they fight for', required: false, options: ['hero', 'villain'] }
const check = (...fields: unknown[]) => {
  const result = checkFields(fields)
  return result.ok ? [] : result.problems
}

test('well-formed fields pass, in a clean copy', () => {
  expect(checkFields([{ ...good, label: '  Side ', extra: 1 }, { name: 'bio', label: 'Bio', kind: 'text', start: '', help: '', required: true, options: ['x'] }])).toEqual({
    ok: true, fields: [good, { name: 'bio', label: 'Bio', kind: 'text', start: '', help: '', required: true }],
  })
  expect(checkFields([])).toEqual({ ok: true, fields: [] })
})

test.each([
  [{ name: 'Side' }, 'name'], [{ name: '' }, 'name'], [{ name: 'content' }, 'name'], [{ name: 5 }, 'name'],
  [{ label: ' ' }, 'label'], [{ label: 'x'.repeat(61) }, 'label'], [{ label: 'a\nb' }, 'label'],
  [{ kind: 'date' }, 'kind'], [{ start: 'neither' }, 'start'], [{ start: 1 }, 'start'], [{ start: 'x'.repeat(2001) }, 'start'],
  [{ help: 'x'.repeat(301) }, 'help'], [{ options: [] }, 'options'], [{ options: ['a', 'a'] }, 'options'], [{ options: ['a', ''] }, 'options'],
  [{ options: Array.from({ length: 51 }, String) }, 'options'], [{ options: 'hero' }, 'options'], [{ options: ['x'.repeat(101)], start: '' }, 'options'],
] as const)('%o is refused', (change, part) => {
  expect(check({ name: 'first', label: 'First', kind: 'text', start: '', help: '', required: false }, { ...good, ...change })).toEqual([{ field: 1, part, message: expect.any(String) }])
})

test('two fields cannot share a name, and there is a limit', () => {
  expect(check(good, good)).toEqual([{ field: 1, part: 'name', message: 'Another field is already called side.' }])
  expect(check(...Array.from({ length: 31 }, (_, index) => ({ ...good, name: `f${index}` })))).toEqual([{ field: 30, part: 'name', message: 'An element can have 30 fields.' }])
  for (const value of [null, 'x', [1], [null]]) expect(checkFields(value).ok).toBe(false)
})
