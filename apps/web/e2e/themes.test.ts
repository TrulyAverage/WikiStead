import { readFile } from 'node:fs/promises'
import { STARTERS } from '@wikistead/theme'
import { type App, checkScreen, expect, type Page, test } from './app.ts'

async function wiki(app: App, address: string) {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'open' })
  await app.write('ada', address, 'tale:crossing', 'The water came early.', { title: 'The crossing' })
  return { ada, id, url: app.wiki(address) }
}
const paper = (page: Page) => page.locator('.ws-sheet').evaluate((element) => getComputedStyle(element).backgroundColor)

for (const javaScript of [true, false]) {
  test(`an admin adds, uses and removes themes ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, person }) => {
    const address = `themes-${Number(javaScript)}`
    const { url, ada, id } = await wiki(app, address)
    const page = await person('ada', { javaScript })
    await page.goto(`${url}/-/enter?to=${encodeURIComponent('/-/settings')}`)
    await page.getByRole('link', { name: 'Themes' }).click()
    const card = (name: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) })
    await expect(card('Standard')).toContainText('The whole wiki')

    const add = async (starter: string, name = '') => {
      await page.getByRole('radio', { name: new RegExp(`^${starter}`) }).check()
      await page.getByLabel('Name of the new theme').fill(name)
      await page.getByRole('button', { name: 'Add theme' }).click()
      await expect(card(name || starter)).toBeVisible()
    }
    await add('Night shift')
    await add('Clear', 'Easy reading')
    if (javaScript) await checkScreen(page, 'themes')
    await page.getByLabel('The whole wiki').selectOption({ label: 'Night shift' })
    await page.getByLabel('Category tale').selectOption({ label: 'Easy reading' })
    await page.getByRole('button', { name: 'Save where themes are used' }).click()
    await expect(page.getByText('Saved.')).toBeVisible()
    await expect(card('Night shift')).toContainText('The whole wiki')
    await expect(card('Easy reading')).toContainText('Category tale')
    await app.write('ada', address, 'tides', 'Noon.', { title: 'Tides', theme: (await app.core.themes.list(ada, id)).themes[2]!.id })
    await page.goto(url)
    expect(await paper(page)).toBe('rgb(29, 26, 51)')

    // The theme of the whole wiki stays. Any other can go, and the screen says what uses it.
    await page.goto(`${url}/-/themes`)
    await card('Night shift').getByText('Change', { exact: true }).click()
    await expect(card('Night shift')).toContainText('Choose another theme for the whole wiki')
    await card('Easy reading').getByText('Change', { exact: true }).click()
    await card('Easy reading').getByLabel('Name', { exact: true }).fill('Night shift')
    await card('Easy reading').getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('There is already a theme with this name.')).toBeVisible()
    await card('Easy reading').getByLabel('Name', { exact: true }).fill('Large print')
    await card('Easy reading').getByRole('checkbox', { name: 'Only admins can choose it' }).check()
    await card('Easy reading').getByRole('button', { name: 'Save', exact: true }).click()
    await expect(card('Large print')).toContainText('Only admins can choose it')
    await card('Large print').getByText('Change', { exact: true }).click()
    await expect(card('Large print')).toContainText('The category tale and 1 page use it')
    await card('Large print').getByRole('button', { name: 'Remove "Large print"' }).click()
    await expect(card('Large print')).toHaveCount(0)
    expect((await app.core.themes.list(ada, id)).themes.map(({ name }) => name)).toEqual(['Standard', 'Night shift'])
  })
}

test('samples show what a theme does', async ({ app, person }) => {
  const { url, ada, id } = await wiki(app, 'themes-samples')
  await app.core.themes.add(ada, id, { from: 'night', name: 'Night' })
  const page = await person('ada')
  await page.goto(`${url}/-/enter?to=${encodeURIComponent('/-/themes')}`)
  const color = (at: string) => page.locator(at).evaluate((element) => getComputedStyle(element.querySelector('.ws-sheet')!).backgroundColor)
  expect(await color('li:nth-child(1) .sample')).toBe('rgb(255, 255, 255)')
  expect(await color('li:nth-child(2) .sample')).toBe('rgb(29, 26, 51)')
  expect(await color('label:has([value="terminal"]) .sample')).toBe('rgb(20, 33, 27)')
  // Nothing in a sample can be reached or is read out.
  await expect(page.getByRole('link', { name: 'a link' })).toHaveCount(0)
})

test.describe('every finished theme', () => {
  test.describe.configure({ mode: 'parallel' })
  for (const starter of Object.keys(STARTERS)) {
    test(`${starter} is readable on every kind of screen`, async ({ app, person }) => {
      const address = `ready-${starter}`
      const { url, ada, id } = await wiki(app, address)
      await app.core.themes.choose(ada, id, { category: null, theme: await app.core.themes.add(ada, id, { from: starter, name: 'Chosen' }) })
      await app.write('ada', address, 'tour', await readFile(new URL('../../../examples/tour.md', import.meta.url), 'utf8'), { title: 'Every element', tags: ['all'] })
      const page = await person('ada', { editor: 'visual' })
      await page.goto(`${url}/-/enter?to=/tour`)
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 900 })
        for (const path of ['tour', '-/changes', '-/edit/tour']) {
          await page.goto(`${url}/${path}`)
          if (path === '-/edit/tour') await expect(page.locator('.canvas').getByText('The causeway is')).toBeVisible()
          // The cells of a table in the editor take the focus, which the check does not see.
          await checkScreen(page, `${path} at ${width}`, path === '-/edit/tour' ? ['scrollable-region-focusable'] : [])
        }
      }
    })
  }
})

test('the bar above a box is as wide as the box', async ({ app, page }) => {
  const { url, ada, id } = await wiki(app, 'themes-bar')
  await app.core.themes.choose(ada, id, { category: null, theme: await app.core.themes.add(ada, id, { from: 'arcade', name: 'Arcade' }) })
  await app.write('ada', 'themes-bar', 'box', ':::box{title="Mind the gap" color="orange"}\nText.\n:::', { title: 'Box' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`${url}/box`)
  const [box, title] = await page.locator('.ws-page').evaluate((element) => ['.ws-box', '.ws-title'].map((name) => element.querySelector(name)!.clientWidth))
  expect(title).toBe(box)
})

test('a browser does not keep the look of an older version of the website', async ({ app }) => {
  const { url, ada, id } = await wiki(app, 'themes-kept')
  await app.core.themes.choose(ada, id, { category: null, theme: await app.core.themes.add(ada, id, { from: 'night', name: 'Night' }) })
  const link = /<link id="theme-css"[^>]* href="([^"]*)"/.exec((await app.send(`${url}/`)).body)![1]!
  const built = JSON.parse((await app.send(`${app.url}/_app/version.json`)).body).version
  // An update can change what a theme produces, so it also changes the address.
  expect(link).toMatch(new RegExp(`^/-/theme/[0-9a-f-]{36}\\.css\\?${built}(&controls)?$`))
  expect((await app.send(url + link)).headers['cache-control']).toContain('immutable')
})

test('an admin with an old screen does not undo what another one chose', async ({ app, person }) => {
  const { url, ada, id } = await wiki(app, 'themes-two')
  const night = await app.core.themes.add(ada, id, { from: 'night', name: 'Night' })
  const clear = await app.core.themes.add(ada, id, { from: 'clear', name: 'Clear' })
  const page = await person('ada')
  await page.goto(`${url}/-/enter?to=${encodeURIComponent('/-/themes')}`)
  await app.core.themes.choose(ada, id, { category: 'tale', theme: clear })
  await page.getByLabel('The whole wiki').selectOption({ label: 'Night' })
  await page.getByRole('button', { name: 'Save where themes are used' }).click()
  await expect(page.getByText('Saved.')).toBeVisible()
  const { categories, themes } = await app.core.themes.list(ada, id)
  expect(categories).toEqual([{ name: 'tale', theme: clear }])
  expect(themes.find(({ usedBy }) => usedBy.wiki)!.id).toBe(night)
  await expect(page.getByLabel('Category tale')).toHaveValue(clear)
})
