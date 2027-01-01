import { expect, test } from 'vitest'
import { readRange } from '../src/lib/server/range.ts'

test.each([
  ['bytes=0-99', { start: 0, end: 99 }], ['bytes=100-', { start: 100, end: 999 }], ['bytes=-10', { start: 990, end: 999 }], ['bytes=-5000', { start: 0, end: 999 }],
  ['bytes=900-5000', { start: 900, end: 999 }], ['bytes=1000-', 'outside'], ['bytes=-0', 'outside'], ['bytes=5-2', null], ['bytes=-', null], ['bytes=0-1,5-6', null], ['lines=1-2', null],
] as const)('%s of 1000 bytes', (header, range) => expect(readRange(header, 1000)).toEqual(range))
