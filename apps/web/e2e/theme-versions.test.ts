import type { Page } from '@playwright/test'
import type { ThemeValues } from '@wikistead/theme'
import { type App, checkScreen, expect, test } from './app.ts'

async function wiki(app: App, address: string, values?: ThemeValues) {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'open' })
  const theme = (await app.core.themes.list(ada, id)).themes[0]!
  const ben = await app.actor('ben')
  await app.sql`insert into members (wiki_id, account_id, role) values (${id}, ${ben!.accountId}, 'admin')`
  const place = { ada, ben, id, theme: theme.id, first: theme.versionId, url: app.wiki(address), path: `/-/themes/${theme.id}` }
  if (values) await app.core.themes.saveDraft(ada, id, theme.id, { values, css: '', base: theme.versionId, saved: 0 })
  await app.write('ada', address, 'tide', 'High at noon. [Back home](/)', { title: 'Tide' })
  return place
}
const open = (page: Page, { url }: { url: string }, path: string) => page.goto(`${url}/-/enter?to=${encodeURIComponent(path)}`)
const size = (page: Page) => page.locator('.ws-page > p').first().evaluate((element) => getComputedStyle(element).fontSize)

test('a theme is published with a note, and an earlier version brought back, without JavaScript', async ({ app, browser, person }) => {
  const place = await wiki(app, 'versions-plain')
  const page = await person('ada', { javaScript: false })
  await open(page, place, place.path)
  await page.getByLabel('Size of text').fill('19')
  await page.getByRole('textbox', { name: 'Soft text', exact: true }).fill('#c0c0c0')
  await page.getByRole('button', { name: 'Publish…' }).click()
  await expect(page.getByRole('heading', { name: 'Publish Standard' })).toBeVisible()
  await expect(page.getByText('Size of text: 17, now 19')).toBeVisible()
  await expect(page.getByText('The whole wiki')).toBeVisible()
  await expect(page.getByText('Soft text is hard to read on the page')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Publish anyway' })).toBeVisible()
  await page.getByRole('link', { name: 'Colors, Soft text' }).click()
  await page.getByRole('button', { name: 'Back to #575e64 for Soft text' }).click()
  await page.getByRole('button', { name: 'Publish…' }).click()
  await page.getByLabel('Note').fill('Larger for the board at the pier')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Version 2 is published.')
  await expect(page.getByText('Larger for the board at the pier')).toBeVisible()
  await expect(page.getByText('Changed: Size of text')).toBeVisible()

  const reader = await browser.newPage()
  await reader.goto(`${place.url}/tide`)
  expect(await size(reader)).toBe('19px')
  await page.goto(`${place.url}/-/log`)
  await expect(page.getByText('published version 2 of the theme Standard')).toBeVisible()

  await page.goto(`${place.url}${place.path}/versions`)
  await page.getByRole('link', { name: 'Version 1', exact: true }).click()
  expect(await size(page)).toBe('17px')
  await page.goBack()
  await page.getByRole('button', { name: 'Bring back version 1' }).click()
  await expect(page.getByRole('status')).toContainText('Version 3 is published.')
  await expect(page.getByText('Version 1 again')).toBeVisible()
  await reader.reload()
  expect(await size(reader)).toBe('17px')
  await reader.close()
  await page.goto(`${place.url}${place.path}/publish`)
  await expect(page.getByText('Readers already see everything you changed in this theme.')).toBeVisible()
})

for (const javaScript of [true, false]) {
  test(`changes by two admins are joined ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, browser, person }) => {
    const place = await wiki(app, `versions-two-${javaScript ? 'js' : 'plain'}`, { bodySize: 19, corners: 6 })
    await app.core.themes.publish(place.ben, place.id, place.theme, { values: { bodySize: 22, ink: '#102030' }, css: '', base: place.first, note: '' })
    const page = await person('ada', { javaScript })
    await open(page, place, place.path)
    await expect(page.getByText('published another version after you started')).toBeVisible()
    await page.goto(`${place.url}${place.path}/publish`)
    await expect(page.getByText('ben published version 2 after you started.')).toBeVisible()
    await expect(page.getByText('Text: #102030')).toBeVisible()
    await expect(page.getByText('Round corners of the page: 0, now 6')).toBeVisible()
    if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/conflict.png`, fullPage: true })
    if (javaScript) await checkScreen(page, 'publishing with a conflict')
    await page.getByLabel('Note').fill('Both')
    const both = page.getByRole('group', { name: 'Size of text' })
    await expect(both.getByLabel('Yours: 19')).not.toBeChecked()
    await both.getByLabel('From ben: 22').check()
    await page.getByRole('button', { name: 'Look at it in the editor first' }).click()
    await expect(page.getByRole('heading', { name: 'Standard', level: 1, exact: true })).toBeVisible()
    const stored = (await app.core.themes.edit(place.ada, place.id, place.theme)).draft!.values
    expect(stored).toEqual({ bodySize: 22, ink: '#102030', corners: 6 })
    await page.getByRole('button', { name: 'Publish…' }).click()
    await expect(page.getByText('Round corners of the page: 0, now 6')).toBeVisible()
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await expect(page.getByText('Version 3 is published.')).toBeVisible()
    const reader = await browser.newPage()
    await reader.goto(`${place.url}/tide`)
    expect(await size(reader)).toBe('22px')
    await reader.close()
  })
}

test('a setting that both changed has to be chosen, and what was seen is what is published', async ({ app, person }) => {
  const place = await wiki(app, 'versions-choose')
  const other = { values: { bodySize: 22 }, css: '', base: place.first, note: '' }
  const { number } = await app.core.themes.publish(place.ben, place.id, place.theme, other)
  expect(number).toBe(2)
  await app.core.themes.saveDraft(place.ada, place.id, place.theme, { values: { bodySize: 19 }, css: '', base: place.first, saved: 0 })
  const page = await person('ada', { javaScript: false })
  await open(page, place, `${place.path}/publish`)
  // A browser would already ask for the choice.
  await page.getByLabel('Note').evaluate((field: HTMLInputElement) => { field.form!.noValidate = true })
  await page.getByLabel('Note').fill('Smaller')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Choose a value for “Size of text”.')
  await expect(page.getByLabel('Note')).toHaveValue('Smaller')
  // The draft changes in another window before the button is pressed.
  const { draft } = await app.core.themes.edit(place.ada, place.id, place.theme)
  await app.core.themes.saveDraft(place.ada, place.id, place.theme, { ...draft!, values: { bodySize: 15 } })
  await page.getByLabel('Yours: 19').check()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('The theme changed in the meantime.')
  await page.getByLabel('Yours: 15').check()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Version 3 is published.')).toBeVisible()
  expect((await app.core.themes.list(place.ada, place.id)).themes[0]!.values).toEqual({ bodySize: 15 })
})

test('a theme that nobody uses says so, and an open page gets the new look with the next link', async ({ app, browser, person }) => {
  const place = await wiki(app, 'versions-unused')
  await app.core.themes.add(place.ada, place.id, { from: 'standard', name: 'Spare' })
  const spare = (await app.core.themes.list(place.ada, place.id)).themes.find(({ name }) => name === 'Spare')!
  await app.core.themes.saveDraft(place.ada, place.id, spare.id, { values: { ...spare.values, bodySize: 23 }, css: '', base: spare.versionId, saved: 0 })
  const page = await person('ada')
  await open(page, place, `/-/themes/${spare.id}/publish`)
  await expect(page.getByText('Nothing uses this theme yet')).toBeVisible()

  const reader = await browser.newPage()
  await reader.goto(`${place.url}/tide`)
  expect(await size(reader)).toBe('17px')
  await app.core.themes.publish(place.ada, place.id, place.theme, { values: { bodySize: 24 }, css: '', base: place.first, note: '' })
  await reader.evaluate(() => { (window as unknown as { stayed: boolean }).stayed = true })
  await reader.getByRole('link', { name: 'Back home' }).click()
  await expect(reader).toHaveURL(`${place.url}/`)
  await expect.poll(() => reader.locator('.ws-page').first().evaluate((element) => getComputedStyle(element).fontSize)).toBe('24px')
  expect(await reader.evaluate(() => (window as unknown as { stayed: boolean }).stayed)).toBe(true)
  await reader.close()
})

test('the screens for publishing and versions can be used on every screen', async ({ app, person }) => {
  const place = await wiki(app, 'versions-screens', { bodySize: 19, softInk: '#c0c0c0' })
  const page = await person('ada')
  await open(page, place, `${place.path}/publish`)
  if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/publish.png`, fullPage: true })
  await checkScreen(page, 'publishing')
  await page.getByRole('button', { name: 'Publish anyway' }).click()
  await expect(page.getByRole('status')).toContainText('Version 2 is published.')
  if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/versions.png` })
  await checkScreen(page, 'versions')
  await page.getByRole('link', { name: 'Version 1', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Bring back' })).toBeVisible()
  await checkScreen(page, 'one version')
  expect((await page.goto(`${place.url}${place.path}/versions/9`))!.status()).toBe(404)
})
