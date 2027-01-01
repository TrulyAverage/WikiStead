import type { Page } from '@playwright/test'
import type { ThemeValues } from '@wikistead/theme'
import sharp from 'sharp'
import { type App, checkScreen, expect, test } from './app.ts'

async function wiki(app: App, address: string, values?: ThemeValues) {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'open' })
  const theme = (await app.core.themes.list(ada, id)).themes[0]!
  if (values) await app.core.themes.publish(ada, id, theme.id, { values, css: '', base: theme.versionId, note: '' })
  await app.write('ada', address, 'tide', 'High at noon.\n\n:::box\nCareful\n:::', { title: 'Tide' })
  return { ada, id, theme: theme.id, url: app.wiki(address), edit: `${app.wiki(address)}/-/themes/${theme.id}` }
}
const open = async (page: Page, { url, edit }: { url: string; edit: string }, more = '') => page.goto(`${url}/-/enter?to=${encodeURIComponent(new URL(edit).pathname + more)}`)
const css = (page: Page, selector: string, property: string) => page.locator(selector).first().evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), property)

test('a theme is changed without JavaScript, and readers see nothing of it', async ({ app, browser, person }) => {
  const place = await wiki(app, 'editor-plain')
  const page = await person('ada', { javaScript: false })
  await page.goto(`${place.url}/-/enter?to=/-/themes`)
  await page.getByRole('link', { name: 'Edit its look (Standard)' }).click()
  await expect(page.getByRole('heading', { name: 'Standard', level: 1 })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Preview of the page' }).getByText('A box', { exact: true })).toBeVisible()

  await page.getByRole('textbox', { name: 'Page', exact: true }).fill('#10181c')
  await page.getByLabel('Text, chosen from all colors', { exact: true }).fill('#e8e8e8')
  await page.getByLabel('Size of text').fill('20')
  await page.getByLabel('Font of text').selectOption('Literata')
  await page.getByLabel('On the left', { exact: true }).check()
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Your draft is saved.')).toBeVisible()
  expect(await css(page, '.ws-page', 'background-color')).toBe('rgb(16, 24, 28)')
  expect(await css(page, '.ws-page', 'color')).toBe('rgb(232, 232, 232)')
  expect(await css(page, '.ws-page > p', 'font-size')).toBe('20px')
  expect(await css(page, '.ws-page > p', 'font-family')).toContain('WS Literata')
  await expect(page.getByLabel('On the left', { exact: true })).toBeChecked()
  await expect(page.getByRole('textbox', { name: 'Text', exact: true })).toHaveValue('#e8e8e8')
  // Headings follow the text until they get a color of their own.
  await expect(page.getByLabel('Color of headings', { exact: true })).toHaveValue('#e8e8e8')
  // The bar at the top keeps its look.
  expect(await css(page, 'body', 'background-color')).toBe('rgb(255, 255, 255)')

  await page.getByLabel('Page to show').selectOption('A page of the wiki')
  await page.getByLabel('Its address').fill('tide')
  await page.getByLabel('Size of text').fill('21')
  await page.getByRole('button', { name: 'Save and show' }).click()
  await expect(page.getByText('High at noon.')).toBeVisible()
  expect(await css(page, '.ws-page > p', 'font-size')).toBe('21px')
  await page.getByLabel('Page to show').selectOption('A list')
  await page.getByRole('button', { name: 'Save and show' }).click()
  await expect(page.getByText('People and places')).toBeVisible()
  await page.goto(`${place.edit}?show=page&page=nowhere`)
  await expect(page.getByText('There is no page at this address that you can read.')).toBeVisible()

  const reader = await browser.newPage()
  await reader.goto(`${place.url}/tide`)
  expect(await css(reader, '.ws-page', 'background-color')).toBe('rgb(255, 255, 255)')
  await reader.close()
  await page.goto(`${place.url}/-/themes`)
  await expect(page.getByText('Draft by you')).toBeVisible()

  await page.goto(place.edit)
  await page.getByText('Discard draft').click()
  await page.getByRole('button', { name: 'Discard it' }).click()
  await expect(page.getByLabel('Size of text')).toHaveValue('17')
})

test('a wrong value is named at its setting, and the others stay as typed', async ({ app, person }) => {
  const page = await person('ada', { javaScript: false })
  await open(page, await wiki(app, 'editor-wrong'))
  await page.getByLabel('Links', { exact: true }).fill('blue')
  await page.getByLabel('Size of text').fill('99')
  await page.getByLabel('Round corners of the page').fill('12')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByRole('alert')).toContainText('Some settings need another value.')
  const link = page.getByLabel('Links', { exact: true })
  await expect(link).toHaveValue('blue')
  await expect(link).toHaveAttribute('aria-invalid', 'true')
  await expect(link).toHaveAccessibleDescription(/^Links must be a code/)
  await expect(page.getByLabel('Size of text')).toHaveAccessibleDescription(/must be a whole number from 14 to 24/)
  await expect(page.getByLabel('Round corners of the page')).toHaveValue('12')
  await link.fill('#0000aa')
  await page.getByLabel('Size of text').fill('19')
  // Enter saves. It does not press the first button among the settings.
  await page.getByLabel('Size of text').press('Enter')
  await expect(page.getByText('Your draft is saved.')).toBeVisible()
  await expect(page.getByLabel('Size of text')).toHaveValue('19')
  await expect(page.getByLabel('Round corners of the page')).toHaveValue('12')
})

test('a setting goes back to what readers see, and then to the default', async ({ app, person }) => {
  const page = await person('ada', { javaScript: false })
  await open(page, await wiki(app, 'editor-back', { bodySize: 18, menuPlace: 'top' }))
  const size = page.getByLabel('Size of text')
  await size.fill('22')
  await page.getByLabel('Space between lines').fill('150')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await page.getByRole('button', { name: 'Back to 18 for Size of text' }).click()
  await expect(size).toHaveValue('18')
  await expect(page.getByLabel('Space between lines')).toHaveValue('150')
  await page.getByRole('button', { name: 'Back to 17 for Size of text' }).click()
  await expect(size).toHaveValue('17')
  await page.getByRole('button', { name: 'Back to Beside the name for Place of the menu' }).click()
  await expect(page.getByLabel('Beside the name').last()).toBeChecked()
})

test('the editor is for people who manage the wiki', async ({ app, person }) => {
  const place = await wiki(app, 'editor-closed')
  const page = await person('ben')
  await open(page, place)
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Standard')
  const cookie = (await page.context().cookies(place.url)).map(({ name, value }) => `${name}=${value}`).join('; ')
  expect((await app.send(`${place.edit}/draft.css`, { headers: { cookie } })).status).toBe(403)
  expect((await app.send(`${place.edit}/draft.css`)).status).toBe(401)
})

for (const scripts of ['with', 'without']) {
  test(`the editor can be used on every screen ${scripts} scripts`, async ({ app, person }) => {
    const place = await wiki(app, `editor-screen-${scripts}`, { paper: '#10181c', ink: '#e8e8e8', softInk: '#b0b8bc', link: '#8cc4ff', missing: '#ff9a8a', codePaper: '#1c262b' })
    const page = await person('ada')
    // The check itself needs JavaScript, so here only the scripts of the website are missing.
    if (scripts === 'without') await page.route(/\.js$/, (route) => route.abort())
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      await open(page, place)
      if (scripts === 'with') await live(page)
      if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/editor-${scripts}-${width}.png` })
      await checkScreen(page, `editor at ${width}`)
      await expect(page.locator('.ws-area:not(.draft)')).toHaveCount(0)
    }
  })
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })
const live = (page: Page) => expect(tab(page, 'Colors')).toBeVisible()
const setSlider = (page: Page, name: string, value: string) => page.getByRole('slider', { name }).fill(value)

test('the page changes with every input, and the draft saves itself', async ({ app, person }) => {
  const page = await person('ada')
  await open(page, await wiki(app, 'editor-live'))
  await live(page)
  await tab(page, 'Text').click()
  await setSlider(page, 'Size of text', '22')
  expect(await css(page, '.ws-page > p', 'font-size')).toBe('22px')
  await expect(page.getByText('Not saved yet')).toBeVisible()
  await expect(page.getByLabel('Size of text', { exact: true })).toHaveValue('22')
  // A wrong value leaves the page as it was.
  await page.getByLabel('Size of text', { exact: true }).fill('99')
  await expect(page.getByLabel('Size of text', { exact: true })).toHaveAccessibleDescription(/whole number from 14 to 24/)
  expect(await css(page, '.ws-page > p', 'font-size')).toBe('22px')
  await page.getByRole('button', { name: 'Back to 17 for Size of text' }).click()
  await expect(page.getByLabel('Size of text', { exact: true })).toBeFocused()
  expect(await css(page, '.ws-page > p', 'font-size')).toBe('17px')
  await setSlider(page, 'Size of text', '21')
  await page.getByRole('textbox', { name: 'Color of headings', exact: true }).fill('#aa0000')
  await expect(page.getByText(/^Draft saved at/)).toBeVisible()
  await page.getByLabel('Page to show').selectOption('A page of the wiki')
  await page.getByLabel('Its address').fill('tide')
  await page.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(page.getByText('High at noon.')).toBeVisible()
  expect(await css(page, '.ws-page > p', 'font-size')).toBe('21px')
  await page.reload()
  await live(page)
  expect(await css(page, '.ws-page > p', 'font-size')).toBe('21px')
  expect(await css(page, '.ws-sheet h1', 'color')).toBe('rgb(170, 0, 0)')
})

test('a click on the page leads to the controls of that part', async ({ app, person }) => {
  const page = await person('ada')
  await page.setViewportSize({ width: 1400, height: 900 })
  await open(page, await wiki(app, 'editor-click', { menuPlace: 'top' }))
  await live(page)
  const click = async (selector: string, at?: { x: number; y: number }) => {
    const target = page.locator(selector).first()
    await target.scrollIntoViewIfNeeded()
    const box = (await target.boundingBox())!
    await page.mouse.move(box.x + (at?.x ?? 8), box.y + (at?.y ?? 8))
    await expect(page.locator('.around')).toBeVisible()
    await page.mouse.click(box.x + (at?.x ?? 8), box.y + (at?.y ?? 8))
  }
  await click('.ws-header', { x: 400, y: 20 })
  await expect(tab(page, 'Header')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('#set-bannerImage')).toBeFocused()
  await click('.ws-menu')
  await expect(page.getByLabel('On top', { exact: true })).toBeFocused()
  await click('.ws-page > p')
  await expect(page.getByLabel('Font of text')).toBeFocused()
  await click('.ws-box')
  await expect(tab(page, 'Elements')).toHaveAttribute('aria-selected', 'true')
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('set-boxFill')
})

test('the tabs work with the keyboard', async ({ app, person }) => {
  const page = await person('ada')
  await open(page, await wiki(app, 'editor-keys'))
  await live(page)
  await tab(page, 'Colors').focus()
  await page.keyboard.press('ArrowLeft')
  await expect(tab(page, 'Elements')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(tab(page, 'Text')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Font of text')).toBeFocused()
})

test('without a connection, the draft is saved as soon as it is back', async ({ app, person }) => {
  const place = await wiki(app, 'editor-offline')
  const page = await person('ada')
  await open(page, place)
  await live(page)
  await tab(page, 'Text').click()
  await page.context().setOffline(true)
  await setSlider(page, 'Size of text', '23')
  await expect(page.getByRole('alert')).toContainText('Your draft is not saved.')
  // Leaving would lose it.
  let asked = ''
  page.once('dialog', (dialog) => { asked = dialog.message(); void dialog.dismiss() })
  await page.getByRole('link', { name: 'All themes' }).click()
  await expect.poll(() => asked).toContain('Leave without saving?')
  await page.context().setOffline(false)
  await expect(page.getByText(/^Draft saved at/)).toBeVisible()
  expect((await app.core.themes.edit(place.ada, place.id, place.theme)).draft!.values).toEqual({ bodySize: 23 })
})

test('a second window does not overwrite the draft', async ({ app, person }) => {
  const place = await wiki(app, 'editor-twice')
  const first = await person('ada')
  await open(first, place)
  await live(first)
  const second = await first.context().newPage()
  await second.goto(place.edit)
  await live(second)
  const change = async (page: Page, size: string) => {
    await tab(page, 'Text').click()
    await setSlider(page, 'Size of text', size)
  }
  const stored = async () => (await app.core.themes.edit(place.ada, place.id, place.theme)).draft!.values
  await change(first, '20')
  await expect(first.getByText(/^Draft saved at/)).toBeVisible()
  await change(second, '15')
  await expect(second.getByRole('alert')).toContainText('You changed this theme in another window')
  expect(await stored()).toEqual({ bodySize: 20 })
  await second.getByRole('button', { name: 'Keep what is here' }).click()
  await expect(second.getByText(/^Draft saved at/)).toBeVisible()
  expect(await stored()).toEqual({ bodySize: 15 })
  await setSlider(first, 'Size of text', '24')
  await expect(first.getByRole('alert')).toBeVisible()
  await first.getByRole('button', { name: 'Load the other draft' }).click()
  await expect(first.getByLabel('Size of text', { exact: true })).toHaveValue('15')
})

test('changes show without a delay', async ({ app, person }) => {
  const page = await person('ada')
  await open(page, await wiki(app, 'editor-fast'))
  await live(page)
  await tab(page, 'Text').click()
  const times = await page.getByRole('slider', { name: 'Size of text' }).evaluate(async (slider: HTMLInputElement) => {
    const times: number[] = []
    for (let change = 0; change < 50; change++) {
      await new Promise((done) => requestAnimationFrame(done))
      const start = performance.now()
      slider.value = String(14 + (change % 11))
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      await Promise.resolve()
      // Reading a size makes the browser lay out the whole page.
      void document.querySelector('.ws-page')!.getBoundingClientRect().height
      times.push(performance.now() - start)
    }
    return times.sort((a, b) => a - b)
  })
  test.info().annotations.push({ type: 'times', description: `half ${times[25]!.toFixed(1)}, all ${times[49]!.toFixed(1)}` })
  console.log(test.info().annotations[0]!.description)
  expect(times[25]!).toBeLessThan(16)
  expect(times[49]!).toBeLessThan(50)
})

const picture = (background: string) => sharp({ create: { width: 400, height: 200, channels: 3, background } }).png().toBuffer()

for (const javaScript of [true, false]) {
  test(`pale text is warned about and repaired with one button ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, person }) => {
    const place = await wiki(app, `editor-pale-${javaScript ? 'js' : 'plain'}`)
    const page = await person('ada', { javaScript })
    await open(page, place)
    if (javaScript) await live(page)
    const soft = page.getByRole('textbox', { name: 'Soft text', exact: true })
    await expect(page.getByText('1 warning')).toHaveCount(0)
    await soft.fill('#c0c0c0')
    if (!javaScript) await page.getByRole('button', { name: 'Save draft' }).click()
    await expect(page.getByText('Soft text is hard to read on the page and on boxes of every color.')).toBeVisible()
    if (javaScript) {
      await expect(page.getByRole('status').filter({ hasText: '1 warning' })).toHaveCount(1)
      if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/a warning.png`, fullPage: false })
      await checkScreen(page, 'editor with a warning')
      await tab(page, 'Menu').click()
      await page.getByRole('link', { name: 'Colors, Soft text' }).click()
      await expect(soft).toBeFocused()
    }
    const fix = page.getByRole('button', { name: /^Use #[0-9a-f]{6} for Soft text/ })
    const color = (await fix.textContent())!.match(/#[0-9a-f]{6}/)![0]
    await fix.click()
    await expect(soft).toHaveValue(color)
    await expect(page.getByText('Soft text is hard to read')).toHaveCount(0)
  })
}

test('images are chosen, uploaded and removed', async ({ app, person }) => {
  const place = await wiki(app, 'editor-images')
  await app.core.files.upload(place.ada, place.id, { pageId: null, name: 'sea.png', description: 'Sea', data: await picture('navy'), replace: false })
  const page = await person('ada')
  await open(page, place)
  await live(page)
  await tab(page, 'Header').click()
  const banner = page.getByRole('group', { name: 'Banner', exact: true })
  await banner.getByRole('button', { name: 'Choose an image' }).click()
  await page.getByRole('button', { name: 'Choose sea.png' }).click()
  await expect(banner.getByText('sea.png')).toBeVisible()
  await expect(banner.getByRole('button', { name: 'Choose another' })).toBeFocused()
  expect(await page.locator('.ws-layout').evaluate((layout) => getComputedStyle(layout, '::before').backgroundImage)).toContain('/-/theme/image/sea.png')

  const logo = page.getByRole('group', { name: 'Logo', exact: true })
  await logo.getByRole('button', { name: 'Choose an image' }).click()
  await page.getByLabel('File', { exact: true }).setInputFiles({ name: 'mark.png', mimeType: 'image/png', buffer: await picture('gold') })
  await page.getByRole('button', { name: 'Add image' }).click()
  await expect(page.locator('.ws-logo')).toBeVisible()
  await expect(logo.getByText('mark.png')).toBeVisible()
  if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/images.png`, fullPage: false })
  await checkScreen(page, 'editor with images')
  await banner.getByRole('button', { name: 'Remove' }).click()
  expect(await page.locator('.ws-layout').evaluate((layout) => getComputedStyle(layout, '::before').backgroundImage)).toBe('none')
  await expect(page.getByText(/^Draft saved at/)).toBeVisible()
  expect((await app.core.themes.edit(place.ada, place.id, place.theme)).draft!.values).toEqual({ logo: 'mark.png' })
  expect((await app.core.files.find(place.ada, place.id, 'mark.png')).page).toBeNull()
})

test('an image that only some readers can see is named, and one that is gone', async ({ app, person }) => {
  const place = await wiki(app, 'editor-limited', { bannerImage: 'hidden.png', logo: 'gone.png' })
  const pageId = await app.write('ada', 'editor-limited', 'plans', 'Secret.')
  await app.core.files.upload(place.ada, place.id, { pageId, name: 'hidden.png', description: 'Sea', data: await picture('navy'), replace: false })
  await app.core.pages.setAccess(place.ada, pageId, {}, { view: 'member' })
  const page = await person('ada')
  await open(page, place)
  await live(page)
  await expect(page.getByText('Some readers of this wiki cannot see this image.')).toBeVisible()
  await expect(page.getByText('There is no image with this name any more.')).toBeVisible()
})
