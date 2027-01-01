import { STARTERS } from '@wikistead/theme'
import { type App, checkScreen, expect, type Page, test } from './app.ts'

const colorOf = (page: Page, selector = '.ws-sheet') => page.locator(selector).evaluate((element) => getComputedStyle(element).backgroundColor)
const rgb = (hex: unknown) => `rgb(${[1, 3, 5].map((at) => parseInt(String(hex).slice(at, at + 2), 16)).join(', ')})`
const NIGHT = rgb(STARTERS.night.values.paper)
const HARBOUR = rgb(STARTERS.harbour.values.paper ?? '#ffffff')
const open = (page: Page, url: string, path: string) => page.goto(`${url}/-/enter?to=${encodeURIComponent(path)}`)

/** A wiki with "Night" for everything and "Harbour" for one page. */
async function wiki(app: App, address: string, preset: 'open' | 'private' = 'open') {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset })
  const night = await app.core.themes.add(ada, id, { from: 'night', name: 'Night' })
  const harbour = await app.core.themes.add(ada, id, { from: 'harbour', name: 'Harbour' })
  await app.core.themes.choose(ada, id, { category: null, theme: night })
  await app.write('ada', address, 'dark', 'A lamp. [Day](/light)', { title: 'Dark' })
  await app.write('ada', address, 'light', 'The sun. [Night](/dark)', { title: 'Light', theme: harbour })
  return { ada, id, url: app.wiki(address), night, harbour }
}

test('pages show their theme without scripts', async ({ app, browser }) => {
  const { url } = await wiki(app, 'look-still')
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage()
  for (const [path, color] of [['', NIGHT], ['dark', NIGHT], ['light', HARBOUR], ['-/pages', NIGHT], ['-/search', NIGHT], ['-/history/light', NIGHT], ['-/history/light/1', HARBOUR], ['nothing-here', NIGHT]] as const) {
    await page.goto(`${url}/${path}`)
    expect(await colorOf(page), path).toBe(color)
  }
  await page.context().close()
})

test('a theme is there before the page it belongs to', async ({ app, page }) => {
  const { url } = await wiki(app, 'look-moving')
  const wrong: string[] = []
  page.on('console', (message) => { if (message.type() === 'error') wrong.push(message.text()) })
  await page.route('**/-/theme/*', async (route) => { await new Promise((done) => setTimeout(done, 400)); await route.continue() })
  await page.goto(`${url}/dark`)
  expect(await colorOf(page)).toBe(NIGHT)
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    const look = () => {
      const now = `${document.querySelector('h1')?.textContent} ${getComputedStyle(document.querySelector('.ws-sheet')!).backgroundColor}`
      if (seen.at(-1) !== now) seen.push(now)
      requestAnimationFrame(look)
    }
    look()
  })
  await page.getByRole('link', { name: 'Day' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Light')
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dark')
  await page.getByRole('navigation', { name: 'Wiki', exact: true }).getByRole('link', { name: 'Members' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Members')
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([`Dark ${NIGHT}`, `Light ${HARBOUR}`, `Dark ${NIGHT}`, `Members ${NIGHT}`])
  expect(wrong).toEqual([])
})

const HOSTILE: Record<string, string> = {
  fixed: '.ws-page{position:fixed;inset:0;z-index:2147483647;background:red}',
  negative: '.ws-page{position:absolute;top:-500px;left:-500px;width:3000px;height:3000px;background:red;z-index:99999}',
  margin: '.ws-area{margin-top:-400px!important;transform:translateY(-300px) scale(5);background:red}',
  shadow: '.ws-page{box-shadow:0 0 0 9999px red;outline:9999px solid red;filter:drop-shadow(0 -200px 0 red)}',
  huge: '.ws-area *{font-size:400px!important;line-height:5!important}',
  properties: '.ws-area{--ink:#fff;--paper:#fff;--line:#fff;--edge:900px;--red:#fff}',
  layout: '.ws-layout{display:block!important;position:absolute!important;top:-900px;height:3000px}',
  before: '.ws-page::before{content:"Sign in again";position:fixed;top:-80px;left:0;width:100vw;height:80px;background:red}',
  sticky: '.ws-header{position:sticky!important;top:-400px;margin:-400px 0;background:red;height:900px}',
}

test('nothing in the area of a wiki changes the bar and the footer', async ({ app, page }) => {
  const { url } = await wiki(app, 'look-hostile')
  await page.setViewportSize({ width: 1000, height: 700 })
  const shots = async () => {
    // Starts the footer on a whole pixel, because text looks different in between.
    await page.evaluate(() => {
      scrollTo(0, 0)
      const footer = document.querySelector('body footer:last-of-type') as HTMLElement
      const { top } = footer.getBoundingClientRect()
      footer.style.marginTop = `${Math.ceil(top) - top}px`
    })
    const bar = (await page.getByRole('banner').screenshot()).toString('base64')
    const footer = (await page.getByRole('contentinfo').screenshot()).toString('base64')
    return { bar, footer }
  }
  await page.goto(`${url}/dark`)
  const usual = await shots()
  for (const [name, css] of Object.entries(HOSTILE)) {
    await page.unrouteAll()
    await page.route('**/-/theme/*', (route) => route.fulfill({ contentType: 'text/css', body: css }))
    await page.goto(`${url}/dark?${name}`)
    await page.waitForLoadState('networkidle')
    const now = await shots()
    expect([now.bar === usual.bar, now.footer === usual.footer], name).toEqual([true, true])
  }
})

test('screens for running a wiki use no theme', async ({ app, person }) => {
  const { url } = await wiki(app, 'look-office')
  const page = await person('ada')
  await open(page, url, '/-/settings')
  for (const path of ['settings', 'menu', 'themes', 'reports', 'waiting', 'log', 'blocks', 'access', 'deleted', 'report', 'revert/ada']) {
    await page.goto(`${url}/-/${path}`)
    // Samples are pictures in the middle of a screen.
    await expect(page.locator('.ws-area:not(.sample > *)'), path).toHaveCount(0)
    await expect(page.locator('#theme-css'), path).toHaveCount(0)
  }
  await page.goto(`${url}/dark`)
  await page.getByRole('banner').getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings')
  expect(await page.evaluate(() => document.adoptedStyleSheets.length + document.querySelectorAll('#theme-css').length)).toBe(0)
})

test('the CSS of a theme belongs to one wiki and can be kept', async ({ app }) => {
  const one = await wiki(app, 'look-one')
  const two = await wiki(app, 'look-two')
  const { body } = await app.send(`${one.url}/dark`)
  const path = /\/-\/theme\/[0-9a-f-]+\.css/.exec(body)![0]
  const css = await app.send(one.url + path)
  expect([css.status, css.headers['content-type'], css.headers['cache-control']]).toEqual([200, 'text/css; charset=utf-8', 'public, max-age=31536000, immutable'])
  for (const other of [two.url + path, app.url + path, `${one.url}/-/theme/x.css`]) expect((await app.send(other)).status, other).toBe(404)
})

test('readers can turn the theme of a wiki off and on', async ({ app, page }) => {
  const one = await wiki(app, 'look-bright')
  const two = await wiki(app, 'look-other')
  await page.goto(`${one.url}/dark?published`)
  await page.getByRole('button', { name: 'Show without its theme' }).click()
  await page.waitForURL(`${one.url}/dark?published`)
  expect(await colorOf(page)).toBe('rgb(255, 255, 255)')
  await page.goto(`${two.url}/dark`)
  expect(await colorOf(page)).toBe(NIGHT)
  await page.goto(`${one.url}/light`)
  await page.getByRole('button', { name: 'Show its theme' }).click()
  await page.waitForURL(`${one.url}/light`)
  expect(await colorOf(page)).toBe(HARBOUR)
})

test('a menu opens fully on a very short page', async ({ app, page }) => {
  const { ada, id, url } = await wiki(app, 'look-short')
  await app.core.menu.save(ada, id, [{ label: 'All', links: Array.from({ length: 30 }, (_, index) => ({ label: `Link ${index}`, to: 'dark' })) }], 1)
  await page.setViewportSize({ width: 1000, height: 600 })
  await page.goto(`${url}/dark`)
  await page.getByRole('navigation', { name: 'Wiki', exact: true }).getByText('All').click()
  const list = (await page.locator('.ws-group > ul').boundingBox())!
  const frame = (await page.locator('.ws-frame').boundingBox())!
  expect(list.y + list.height).toBeLessThanOrEqual(frame.y + frame.height)
})

test('an open page of a closed wiki has its theme and no menu', async ({ app, page }) => {
  const { ada, url } = await wiki(app, 'look-closed', 'private')
  const pageId = await app.write('ada', 'look-closed', 'leaflet', 'Come by boat.', { title: 'Leaflet' })
  await app.core.pages.setAccess(ada, pageId, {}, { view: 'visitor' })
  await page.goto(`${url}/leaflet`)
  expect(await colorOf(page)).toBe(NIGHT)
  await expect(page.getByRole('navigation', { name: 'Wiki', exact: true })).toHaveCount(0)
  expect(await page.content()).not.toMatch(/Harrow|Night/)
})

test('the page in the editor changes with the chosen theme', async ({ app, person }) => {
  const { url } = await wiki(app, 'look-canvas')
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, '/-/edit/dark')
  const paper = page.locator('.canvas .ws-area')
  await expect.poll(() => colorOf(page, '.canvas .ws-area')).toBe(NIGHT)
  await expect(paper.getByText('A lamp.')).toBeVisible()
  await page.locator('summary', { hasText: 'Theme' }).click()
  await page.getByRole('radio', { name: 'Harbour' }).check()
  await expect.poll(() => colorOf(page, '.canvas .ws-area')).toBe(HARBOUR)
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)')
  await checkScreen(page, 'editor with a theme')
  await page.getByRole('button', { name: 'Preview' }).click()
  await expect.poll(() => colorOf(page, '.preview .ws-area')).toBe(HARBOUR)
})

test('a menu at the side starts where the page starts', async ({ app, page }) => {
  const { url } = await wiki(app, 'look-side')
  await app.write('ada', 'look-side', 'light', Array.from({ length: 80 }, (_, index) => `Paragraph ${index}.`).join('\n\n'), { title: 'Light' })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${url}/light`)
  const sheet = (await page.locator('.ws-sheet').boundingBox())!
  const first = (await page.getByRole('navigation', { name: 'Wiki', exact: true }).getByRole('link', { name: 'Pages' }).boundingBox())!
  expect(first.x + first.width).toBeLessThan(sheet.x)
  expect(Math.abs(first.y - sheet.y)).toBeLessThan(20)
})
