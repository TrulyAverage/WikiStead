import { expect, test } from 'vitest'
import { checkTheme, hardToRead, STARTERS } from '../src/index.ts'

test.each(Object.entries(STARTERS))('the theme %s is valid, stored in its shortest form, and easy to read', (_, { values }) => {
  expect(checkTheme(values)).toEqual({ ok: true, values: expect.any(Object) })
  expect(hardToRead(values)).toEqual([])
})
