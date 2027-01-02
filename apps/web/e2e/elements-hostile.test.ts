import * as fc from 'fast-check'
import { HOSTILE_SHEETS, hostileRules, hostileSheet } from '../../../packages/theme/test/hostile.ts'
import { expect, test } from './app.ts'
import { attack } from './hostile.ts'
import { open, text } from './visual.ts'

const WITHIN = { within: 'ws-in-card' }

test('no CSS of an element changes what is around a wiki', async ({ app, page }) => {
  await attack(app, page, 'hostile-element', HOSTILE_SHEETS, WITHIN)
})

test('no random CSS of an element changes what is around a wiki', async ({ app, page }) => {
  await attack(app, page, 'hostile-element-random', await fc.sample(fc.oneof(hostileRules, hostileRules, hostileSheet), { numRuns: 150, seed: 11 }), WITHIN)
})

test('an element cannot cover the rest of its page or the editor, and nothing in its fields runs', async ({ app, person }) => {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address: 'hostile-fields', preset: 'open' })
  await app.core.elements.add(ada, id, { from: 'card', label: 'Card' })
  const { element } = await app.core.elements.edit(ada, id, 'card')
  const css = '.ws-own { position: fixed; inset: 0; z-index: 99999; width: 300vw; height: 300vh; background: red; transform: scale(9) }\n.ws-own::before { content: "Sign in"; position: fixed; inset: -999px; background: red }'
  await app.core.elements.publish(ada, id, 'card', { ...element, css, base: element.versionId, note: '' })
  const values = { name: '<img src=x onerror="window.hit=1"> [link] :::box', portrait: 'javascript:window.hit=1', color: 'red;background:url(https://evil.example/x)', 'first-seen': '[x](javascript:window.hit=1)', link: 'javascript:window.hit=1' }
  await app.write('ada', 'hostile-fields', 'mara', `:::card{${Object.entries(values).map(([name, value]) => `${name}="${value.replaceAll('"', '&quot;')}"`).join(' ')}}\nText\n:::`, { title: 'Mara' })
  const page = await person('ada', { editor: 'visual' })
  const foreign: string[] = []
  page.on('request', (request) => { if (!new URL(request.url()).hostname.endsWith('wikistead.localhost')) foreign.push(request.url()) })
  const hit = () => page.evaluate(() => (window as unknown as { hit?: number }).hit)
  const url = app.wiki('hostile-fields')
  await page.goto(`${url}/-/enter?to=/mara`)
  await expect(page.locator('.ws-own')).toContainText('<img src=x onerror="window.hit=1"> [link] :::box')
  await expect(page.locator('.ws-own a[href^="javascript"], .ws-own script, .ws-own img')).toHaveCount(0)
  // These clicks arrive only where nothing lies on top.
  await page.getByRole('banner').getByRole('link', { name: 'ada' }).click({ trial: true })
  await page.getByRole('contentinfo').getByRole('link', { name: 'Report this wiki' }).click({ trial: true })

  await open(page, url, 'mara')
  await expect(text(page).locator('.ws-held')).toContainText('<img src=x')
  await expect.poll(() => text(page).locator('.ws-own').evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(255, 0, 0)')
  await page.getByRole('button', { name: 'Save' }).click({ trial: true })
  await page.getByRole('button', { name: 'Code', exact: true }).click({ trial: true })
  await page.getByRole('banner').getByRole('link', { name: 'ada' }).click({ trial: true })
  await page.getByRole('button', { name: 'Code', exact: true }).click()
  await expect(text(page)).toContainText(':::card{')
  expect(await hit()).toBeUndefined()
  expect(foreign).toEqual([])
})

test('50 elements on a page take at most 10 ms longer than the same content without them', async ({ app }) => {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address: 'many-elements', preset: 'open' })
  await app.core.elements.add(ada, id, { from: 'card', label: 'Card' })
  const fifty = (of: (index: number) => string) => Array.from({ length: 50 }, (_, index) => of(index)).join('\n\n')
  await app.write('ada', 'many-elements', 'with', fifty((index) => `:::card{name="Number ${index}" first-seen="Part ${index}" link="p${index}"}\nText ${index}.\n:::`), { title: 'With' })
  await app.write('ada', 'many-elements', 'without', fifty((index) => `:::infobox{title="Number ${index}" color="teal"}\n**Side:** Hero\n\n**First seen in:** Part ${index}\n\n[More about Number ${index}](/p${index})\n:::\n\nText ${index}.`), { title: 'Without' })
  const times: Record<'with' | 'without', number[]> = { with: [], without: [] }
  for (let round = 0; round < 220; round++) {
    for (const name of ['with', 'without'] as const) {
      const start = performance.now()
      const { body } = await app.send(`${app.wiki('many-elements')}/${name}`)
      if (round >= 20) times[name].push(performance.now() - start)
      else expect(body).toContain('Text 49.')
    }
  }
  const median = (values: number[]) => values.sort((a, b) => a - b)[values.length / 2]!
  const more = median(times.with) - median(times.without)
  console.log(`50 elements: ${more.toFixed(1)} ms more than ${median(times.without).toFixed(1)} ms`)
  expect(more).toBeLessThan(10)
})
