import type { ThemeValues } from '@wikistead/theme'
import sharp from 'sharp'
import { type App, checkScreen, expect, test } from './app.ts'

const picture = (color: string, width = 60, height = 40) => sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer()

/** A wiki whose theme has these values, with an image for each place. */
async function wiki(app: App, address: string, values: ThemeValues, preset: 'open' | 'private' = 'open') {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset })
  for (const [name, color, width] of [['banner.png', 'teal', 400], ['sky.png', 'orange', 60], ['logo.png', 'purple', 120]] as const) {
    await app.core.files.upload(ada, id, { pageId: null, name, description: name, data: await picture(color, width), replace: false })
  }
  await app.sql`update theme_versions set values = ${JSON.stringify(values)}::text::jsonb where theme_id = (select theme_id from wikis where id = ${id})`
  await app.write('ada', address, 'tide', 'High at noon.', { title: 'Tide' })
  return { ada, id, url: app.wiki(address) }
}

/** The color in the middle of a strip of the screen that is one pixel wide. */
async function colorAt(shot: Buffer, x: number, y: number): Promise<string> {
  const [red, green, blue] = await sharp(shot).extract({ left: Math.round(x), top: Math.round(y), width: 1, height: 1 }).removeAlpha().raw().toBuffer()
  return `${red},${green},${blue}`
}
const [TEAL, ORANGE] = ['0,128,128', '255,165,0']

for (const menuPlace of ['beside', 'top', 'left', 'hidden']) {
  test(`a banner reaches both edges with the menu ${menuPlace}`, async ({ app, page }) => {
    const { url } = await wiki(app, `banner-${menuPlace}`, { bannerImage: 'banner.png', bannerHeight: 200, menuPlace, headerLine: false, backdropImage: 'sky.png' })
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(`${url}/tide`)
      await page.waitForLoadState('networkidle')
      const header = (await page.locator('.ws-header').boundingBox())!
      expect(header.height).toBeGreaterThanOrEqual(200)
      const shot = await page.screenshot()
      for (const x of [2, width - 3]) for (const y of [header.y + 4, header.y + 190]) expect(await colorAt(shot, x, y), `${width}: ${x}, ${y}`).toBe(TEAL)
      // The sheet covers the background image, and the space beside it does not.
      expect(await colorAt(shot, 2, (await page.locator('.ws-sheet').boundingBox())!.y + 20)).toBe(menuPlace === 'left' && width > 800 ? '255,255,255' : ORANGE)
      await checkScreen(page, `${menuPlace} ${width}`)
    }
  })
}

test('only people who may see an image get it with the theme', async ({ app, person }) => {
  const { url } = await wiki(app, 'image-closed', { bannerImage: 'banner.png' }, 'private')
  const page = await person('ada')
  await page.goto(`${url}/-/enter?to=/tide`)
  const address = `${url}/-/theme/image/banner.png`
  const cookie = (await page.context().cookies(url)).map(({ name, value }) => `${name}=${value}`).join('; ')
  const member = await app.send(address, { headers: { cookie } })
  expect(member.status).toBe(302)
  expect(member.headers.location).toMatch(/\/banner\.png\?until=\d+&sign=/)
  expect(member.headers['cache-control']).toBe('private, max-age=300')
  expect((await app.send(member.headers.location!)).status).toBe(200)
  expect((await app.send(address)).status).toBe(404)
  expect((await app.send(`${url}/-/theme/image/other.png`, { headers: { cookie } })).status).toBe(404)
})

test('a replaced image shows without publishing the theme again', async ({ app }) => {
  const { ada, id, url } = await wiki(app, 'image-new', { bannerImage: 'banner.png' })
  const where = async () => (await app.send(`${url}/-/theme/image/banner.png`)).headers.location
  const before = await where()
  await app.core.files.upload(ada, id, { pageId: null, name: 'banner.png', description: 'banner', data: await picture('navy'), replace: true })
  expect(await where()).not.toBe(before)
})

test('a logo keeps its proportions, and the name comes back without it', async ({ app, browser, page }) => {
  const wrong: string[] = []
  page.on('console', (message) => { if (message.type() === 'error') wrong.push(message.text()) })
  const { ada, id, url } = await wiki(app, 'image-logo', { logo: 'logo.png', logoPlace: 'instead', logoSize: 80, bannerImage: 'banner.png', backdropImage: 'sky.png' })
  await page.goto(`${url}/tide`)
  const logo = page.locator('.ws-logo')
  await expect.poll(async () => (await logo.boundingBox())?.width).toBe(240)
  expect((await logo.boundingBox())!.height).toBe(80)
  await page.waitForLoadState('networkidle')
  expect(wrong).toEqual([])

  await page.getByRole('button', { name: 'Show without its theme' }).click()
  await expect(logo).toHaveCount(0)
  await expect(page.locator('.ws-name')).toHaveText('Harrow Skerry')
  await page.getByRole('button', { name: 'Show its theme' }).click()
  await expect(logo).toHaveCount(1)

  const { files } = await app.core.files.list(ada, id, {})
  await app.core.files.delete(ada, files.find(({ name }) => name === 'logo.png')!.id)
  // This browser keeps the image for a few minutes, another one does not have it.
  for (const width of [320, 1000]) {
    const other = await browser.newPage({ viewport: { width, height: 700 } })
    await other.goto(`${url}/tide`)
    await other.waitForLoadState('networkidle')
    // Browsers show the alternative text, which needs room.
    const name = other.locator('.ws-logo')
    await expect(name).toHaveAttribute('alt', 'Harrow Skerry')
    expect((await name.boundingBox())!.width).toBeGreaterThan(150)
    await other.locator('.ws-header').screenshot({ path: `test-results/logo-gone-${width}.png` })
    await other.getByRole('link', { name: 'Harrow Skerry' }).last().click()
    await expect(other).toHaveURL(`${url}/`)
    await other.close()
  }
})

test('a page with another theme has the logo of that theme', async ({ app, page }) => {
  const { ada, id, url } = await wiki(app, 'image-other', { logo: 'logo.png' })
  const plain = await app.core.themes.add(ada, id, { from: 'clear', name: 'Clear' })
  await app.write('ada', 'image-other', 'plain', '[Tide](/tide)', { title: 'Plain', theme: plain })
  await page.goto(`${url}/plain`)
  await expect(page.locator('.ws-logo')).toHaveCount(0)
  await page.locator('.ws-page').getByRole('link', { name: 'Tide' }).click()
  await expect(page.locator('.ws-logo')).toHaveCount(1)
  await expect(page.locator('.ws-name')).toHaveText('Harrow Skerry')
})
