import { type App, checkScreen, expect, type Page, press, test } from './app.ts'

const PAGE = `::::columns
:::column
Left
:::

:::column
Right
:::
::::

:::box{phone="hide"}
Only on large screens
:::`

async function preview(app: App, page: Page, address: string): Promise<void> {
  await app.core.wikis.create(await app.actor('ada'), { name: 'Harrow Skerry', address, preset: 'members' })
  await app.write('ada', address, 'tides', PAGE)
  await page.goto(`${app.wiki(address)}/-/enter?to=/-/edit/tides`)
  await expect(page.getByRole('group', { name: 'Insert' })).toBeVisible()
  await page.getByRole('button', { name: 'Preview' }).click()
}
const direction = (page: Page) => page.locator('.ws-page .ws-columns').evaluate((element) => getComputedStyle(element).flexDirection)
const width = (page: Page) => page.locator('.preview .ws-canvas').evaluate((element) => element.getBoundingClientRect().width)

test('a preview shows the page on a phone, a tablet and a desktop', async ({ app, person }) => {
  const page = await person('ada')
  await page.setViewportSize({ width: 1280, height: 800 })
  await preview(app, page, 'widths')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const hidden = page.locator('.ws-page .ws-box')
  await expect(button('Desktop')).toHaveAttribute('aria-pressed', 'true')
  expect([await width(page), await direction(page)]).toEqual([1120, 'row'])
  await expect(hidden).toBeVisible()

  await press(page, 'Phone')
  await expect(button('Phone')).toHaveAttribute('aria-pressed', 'true')
  expect([await width(page), await direction(page)]).toEqual([360, 'column'])
  await expect(hidden).toBeHidden()
  await checkScreen(page, 'preview of a phone')

  await button('Tablet').click()
  expect([await width(page), await direction(page)]).toEqual([768, 'row'])
  await expect(hidden).toBeVisible()
  await checkScreen(page, 'preview of a tablet')
})

test('a preview on a phone starts with the phone', async ({ app, person }) => {
  const page = await person('ada')
  await page.setViewportSize({ width: 390, height: 844 })
  await preview(app, page, 'widths-small')
  await expect(page.getByRole('button', { name: 'Phone', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Desktop', exact: true }).click()
  expect(await width(page)).toBe(1120)
  await checkScreen(page, 'preview of a desktop on a phone')
})
