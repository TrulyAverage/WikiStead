import { type App, expect, type Page } from './app.ts'

export async function wiki(app: App, address: string): Promise<string> {
  await app.core.wikis.create(await app.actor('ada'), { name: 'Harrow Skerry', address, preset: 'members' })
  return app.wiki(address)
}
export const text = (page: Page) => page.getByRole('textbox', { name: 'Text', exact: true })
export const mode = (page: Page, name: 'Visual' | 'Code') => page.getByRole('group', { name: 'Editor' }).getByRole('button', { name })
export const settings = (page: Page) => page.getByRole('region', { name: 'Settings' })

/** Opens a page in the visual editor. */
export async function open(page: Page, url: string, name: string): Promise<void> {
  await page.goto(`${url}/-/enter?to=${encodeURIComponent(`/-/edit/${name}`)}`)
  await expect(mode(page, 'Visual')).toHaveAttribute('aria-pressed', 'true')
}
/** Switches to code and returns it. */
export async function toCode(page: Page): Promise<string> {
  await mode(page, 'Code').click()
  await expect(mode(page, 'Code')).toHaveAttribute('aria-pressed', 'true')
  await expect(text(page)).toBeVisible()
  // The code editor only draws what is on the screen, so the pages of these tests are short.
  return (await text(page).locator('.cm-line').allTextContents()).join('\n').trim()
}
export async function toVisual(page: Page): Promise<void> {
  await mode(page, 'Visual').click()
  await expect(mode(page, 'Visual')).toHaveAttribute('aria-pressed', 'true')
}
export async function save(page: Page, url: string, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`${url}/${name}`)
}
