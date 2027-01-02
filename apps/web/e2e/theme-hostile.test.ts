import * as fc from 'fast-check'
import { HOSTILE_SHEETS, hostileRules, hostileSheet } from '../../../packages/theme/test/hostile.ts'
import { expect, test } from './app.ts'
import { attack } from './hostile.ts'

test('no CSS from the collection changes what is around a wiki', async ({ app, page }) => {
  expect(HOSTILE_SHEETS.length).toBeGreaterThanOrEqual(60)
  await attack(app, page, 'hostile-known', HOSTILE_SHEETS)
})

test('no random CSS changes what is around a wiki', async ({ app, page }) => {
  await attack(app, page, 'hostile-random', await fc.sample(fc.oneof(hostileRules, hostileRules, hostileSheet), { numRuns: 200, seed: 9 }))
})
