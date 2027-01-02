import { compileCss } from '@wikistead/theme'
import * as fc from 'fast-check'
import { HOSTILE_SHEETS, hostileRules, hostileSheet } from '../../../packages/theme/test/hostile.ts'
import { type App, expect, type Page, test } from './app.ts'

const TEXT = '[Somewhere](/other) :::\n\n:::box{title="Box"}\nText\n:::\n\n## Head\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |'

/** Opens a page whose theme can be swapped for any CSS, the way the server would send it. */
async function open(app: App, page: Page, address: string) {
  const ada = await app.actor('ada')
  await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'open' })
  await app.write('ada', address, 'target', TEXT)
  const foreign: string[] = []
  const host = new URL(app.wiki(address)).host
  page.on('request', (request) => { if (new URL(request.url()).host !== host) foreign.push(request.url()) })
  let css = ''
  await page.route('**/hostile.css*', (route) => route.fulfill({ contentType: 'text/css', body: css }))
  await page.goto(`${app.wiki(address)}/target`)
  let count = 0
  const wear = async (next: string) => {
    css = next
    await page.evaluate((href) => new Promise<void>((resolve, reject) => {
      document.querySelector('#hostile')?.remove()
      const link = Object.assign(document.createElement('link'), { id: 'hostile', rel: 'stylesheet', href, onload: () => resolve(), onerror: () => reject(new Error('The style sheet did not load.')) })
      document.head.append(link)
    }), `/hostile.css?${count++}`)
  }
  return { foreign, wear }
}

/** Everything around the area: its size, its look, and whether a click in the middle of each control arrives there. */
const outside = (page: Page) => page.evaluate(() => {
  const parts = ['header', 'footer'].map((name) => document.querySelector<HTMLElement>(`body ${name}:not(.ws-frame *)`)!)
  return parts.map((part) => {
    part.scrollIntoView({ block: part.tagName === 'HEADER' ? 'start' : 'end', behavior: 'instant' })
    const from = part.getBoundingClientRect()
    return [part, ...part.querySelectorAll<HTMLElement>('*')].filter((element) => element.checkVisibility()).map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      const looks = ['color', 'background', 'font', 'opacity', 'visibility', 'transform', 'filter', 'cursor', 'border', 'outline', 'animation-name', 'content'].map((name) => style.getPropertyValue(name))
      const before = ['::before', '::after'].map((name) => getComputedStyle(element, name).content)
      const control = element.matches('a, button, input, summary')
      const hit = control ? document.elementFromPoint(x + width / 2, y + height / 2) : null
      const inView = y >= -1 && y + height <= innerHeight + 1
      return [element.tagName, Math.round(x), Math.round(y - from.y), Math.round(width), Math.round(height), ...looks, ...before, !control || (inView && (hit === element || element.contains(hit)))].join(' ')
    })
  })
})

async function attack(app: App, page: Page, address: string, sheets: string[]): Promise<void> {
  const { foreign, wear } = await open(app, page, address)
  const before = await outside(page)
  for (const part of before) {
    expect(part.length).toBeGreaterThan(2)
    expect(part.filter((line) => line.endsWith('false'))).toEqual([])
  }
  const top = async () => {
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
    // WebKit tints the pixel in the corner as soon as a page is long enough to scroll.
    return page.screenshot({ clip: { x: 1, y: 0, width: 1279, height: 50 } })
  }
  const bar = await top()
  // The comparison notices a sheet that did not go through the compiler.
  await wear('header { opacity: 0.5 } .ws-frame { contain: none !important } .ws-area { position: fixed; inset: 0; z-index: 9 }')
  const broken = await outside(page)
  expect(broken[0]).not.toEqual(before[0])
  expect(broken.flat().some((line) => line.endsWith('false'))).toBe(true)

  let worn = 0
  for (const sheet of sheets) {
    const { css } = compileCss(sheet)
    await wear(css)
    worn += await page.evaluate(() => document.querySelector<HTMLLinkElement>('#hostile')!.sheet!.cssRules.length)
    expect(await outside(page), sheet).toEqual(before)
    expect((await top()).equals(bar), `the bar looks different with ${sheet}`).toBe(true)
  }
  expect(worn).toBeGreaterThan(sheets.length / 2)
  expect(foreign).toEqual([])
}

test('no CSS from the collection changes what is around a wiki', async ({ app, page }) => {
  expect(HOSTILE_SHEETS.length).toBeGreaterThanOrEqual(60)
  await attack(app, page, 'hostile-known', HOSTILE_SHEETS)
})

test('no random CSS changes what is around a wiki', async ({ app, page }) => {
  await attack(app, page, 'hostile-random', await fc.sample(fc.oneof(hostileRules, hostileRules, hostileSheet), { numRuns: 200, seed: 9 }))
})
