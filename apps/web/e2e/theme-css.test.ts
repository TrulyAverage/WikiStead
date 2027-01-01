import type { Page } from '@playwright/test'
import { type App, checkScreen, expect, press, test } from './app.ts'

async function wiki(app: App, address: string, css: string, values = {}) {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'open' })
  const theme = (await app.core.themes.list(ada, id)).themes[0]!
  await app.core.themes.publish(ada, id, theme.id, { values, css, base: theme.versionId, note: '' })
  await app.write('ada', address, 'tide', ':::box\nHigh at noon. [Back home](/)\n:::', { title: 'Tide' })
  return { ada, id, theme: theme.id, url: app.wiki(address) }
}
const color = (page: Page, selector: string) => page.locator(selector).first().evaluate((element) => getComputedStyle(element).color)
const RED = 'rgb(200, 0, 0)'

test('CSS of a theme counts on pages and nowhere else', async ({ app, browser }) => {
  const { ada, id, url } = await wiki(app, 'css-pages', '.ws-area :is(h1, p) { color: rgb(200 0 0) }', { bodySize: 20 })
  const page = await browser.newPage()
  await page.goto(`${url}/tide`)
  expect(await color(page, '.ws-sheet h1')).toBe(RED)
  for (const path of ['/-/pages', '/-/search?q=tide', '/-/history/tide', '/-/changes']) {
    await page.goto(url + path)
    expect(await color(page, '#content :is(h1, p)'), path).not.toBe(RED)
  }
  // The controls still count there.
  await page.goto(`${url}/-/pages`)
  await expect(page.locator('.ws-area')).toHaveCSS('--ws-body-size', '1.25rem')

  // Following links changes the theme along the way, and nothing of it stays behind.
  const plain = await app.core.themes.add(ada, id, { from: 'standard', name: 'Plain' })
  await app.write('ada', 'css-pages', 'calm', 'Nothing here. [Tide](/tide)', { title: 'Calm', theme: plain })
  await page.goto(`${url}/calm`)
  expect(await color(page, '.ws-sheet h1')).not.toBe(RED)
  await page.getByRole('link', { name: 'Tide' }).click()
  await expect(page.getByRole('heading', { name: 'Tide' })).toBeVisible()
  await expect.poll(() => color(page, '.ws-sheet h1')).toBe(RED)
  await page.goBack()
  await expect.poll(() => color(page, '.ws-sheet h1')).not.toBe(RED)
  await page.getByRole('link', { name: 'Pages', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible()
  expect(await color(page, '#content h1')).not.toBe(RED)
  await page.close()
})

test('CSS that hides or covers everything leaves the way out', async ({ app, person, browser }) => {
  const { url } = await wiki(app, 'css-hidden', `* { visibility: hidden !important } .ws-area { height: 900000px; position: fixed; inset: -999px; background: red; z-index: 99999 }
.ws-area { animation: spin 1s infinite !important } @keyframes spin { to { rotate: 1turn } }`)
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(`${url}/tide`)
  await expect(page.getByText('High at noon')).toBeHidden()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Report this wiki' })).toBeAttached()
  await page.getByRole('link', { name: 'Report this page' }).click({ trial: true })
  await press(page, 'Show without its theme')
  await expect(page.getByText('High at noon')).toBeVisible()
  await checkScreen(page, 'without its theme')
  await page.getByRole('banner').getByRole('button', { name: 'Show its theme' }).click()
  await expect(page.getByText('High at noon')).toBeHidden()
  await context.close()

  // Without scripts as well.
  const plain = await person('ada', { javaScript: false })
  await plain.goto(`${url}/-/enter?to=/tide`)
  await plain.getByRole('banner').getByRole('button', { name: 'Show without its theme' }).click()
  await expect(plain.getByText('High at noon')).toBeVisible()
})

test('less motion and high contrast win over CSS', async ({ app, browser }) => {
  const { url } = await wiki(app, 'css-calm', `* { animation: spin 1s infinite !important; transition: all 9s !important } .ws-area::before { content: 'x'; animation: spin 1s infinite !important }
@keyframes spin { to { rotate: 1turn } } .ws-page p { color: rgb(200 0 0) !important; background: yellow !important }`)
  const page = await browser.newPage()
  await page.goto(`${url}/tide`)
  const running = () => page.evaluate(() => document.getAnimations().length)
  expect(await running()).toBeGreaterThan(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(running).toBe(0)
  await page.emulateMedia({ forcedColors: 'active' })
  expect(await color(page, '.ws-page p')).not.toBe(RED)
  await page.close()
})

test('someone sees their waiting change although CSS hides the page', async ({ app, person }) => {
  const { id, url } = await wiki(app, 'css-waiting', '.ws-area { display: none }')
  await app.sql`update wikis set approvals = 3 where id = ${id}`
  const page = await person('ben')
  await app.core.members.join(await app.actor('ben'), id)
  await app.write('ben', 'css-waiting', 'tide', 'High at one.', { title: 'Tides' })
  await page.goto(`${url}/-/enter?to=/tide`)
  await expect(page.getByText('Only you and moderators see this version.')).toBeVisible()
  await expect(page.getByText('High at one.')).toBeHidden()
  await page.getByRole('link', { name: 'See the published version' }).click()
  await page.getByRole('link', { name: 'See your waiting version' }).click()
  await page.getByRole('button', { name: 'Withdraw your version' }).click()
  await expect(page.getByText('Only you and moderators see this version.')).toHaveCount(0)
})
