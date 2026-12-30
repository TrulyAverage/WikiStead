import { expect, test } from 'vitest'
import { upgradeDocument, UnsupportedVersionError } from '../src/index.ts'

test('returns the current version unchanged', () => {
  const page = { version: 1, children: [] }
  expect(upgradeDocument(page)).toBe(page)
})

test.each([{ version: 2, children: [] }, { children: [] }, { version: '1' }, null, 'x'])('refuses %j', (input) => {
  expect(() => upgradeDocument(input)).toThrow(UnsupportedVersionError)
})

test('names the version it cannot read', () => {
  expect(() => upgradeDocument({ version: 2 })).toThrow(/2/)
})
