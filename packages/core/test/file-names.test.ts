import { expect, test } from 'vitest'
import { createFileNames } from '../src/archive/file-names.ts'

test('names can be unpacked everywhere', () => {
  const name = createFileNames()
  expect(name(['pages', 'guide'], 'start', '.md')).toBe('pages/guide/start.md')
  // Windows takes these for the same name.
  expect(name(['pages', 'guide'], 'ſtart', '.md')).toBe('pages/guide/ſtart-2.md')
  expect(name(['pages'], 'start', '.md')).toBe('pages/start.md')
  expect(name(['pages', 'aux'], 'lpt1', '.md')).toBe('pages/aux_/lpt1_.md')
  // A number that is added does not take a name from someone else.
  expect([name(['a'], 'x-2', ''), name(['a'], 'x', ''), name(['a'], 'X', '')]).toEqual(['a/x-2', 'a/x', 'a/X-3'])
  const long = name(['pages'], '潮'.repeat(100), '.md')
  expect(Buffer.byteLength(long.split('/')[1]!)).toBeLessThan(255)
  expect(long).not.toContain('\ufffd')
  expect(name(['pages'], `${'潮'.repeat(99)}満`, '.md')).toBe(long.replace('.md', '-2.md'))
})
