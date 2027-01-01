import { readFile } from 'node:fs/promises'
import type { Browser } from '@playwright/test'
import { checkTheme, FONTS, themeSettings, type ThemeValues } from '@wikistead/theme'
import sharp from 'sharp'
import { type App, ensureAccount, expect, type Page, press, signIn, startApp, test, type } from './app.ts'

test.describe.configure({ mode: 'parallel' })

/** Chooses one of several with the arrow keys. The focus is on any of them. */
async function pick(page: Page, name: string): Promise<void> {
  for (let step = 0; step < 12 && !await page.getByRole('radio', { name }).isChecked(); step++) await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('radio', { name })).toBeChecked()
}

/** What a visitor sees of the look of a wiki. */
async function look(page: Page, app: App, address: string): Promise<unknown[]> {
  const seen: unknown[] = []
  for (const path of ['/', '/tides', '/-/changes']) {
    await page.goto(app.wiki(address) + path)
    seen.push(await page.getByRole('navigation', { name: 'Wiki', exact: true }).getByRole('link').evaluateAll((links) => links.map((link) => [link.textContent, link.getAttribute('href')])))
    seen.push(await page.locator('.ws-area').evaluate((area) => [area, ...area.querySelectorAll('.ws-header, .ws-name, .ws-menu, .ws-sheet, h1')].map((element) => {
      const { color, backgroundColor, fontFamily, fontSize, borderTopWidth } = getComputedStyle(element)
      const { width, x } = element.getBoundingClientRect()
      return [element.className, color, backgroundColor, fontFamily, fontSize, borderTopWidth, Math.round(width), Math.round(x)].join(' ')
    })))
    // The image behind the header, with the size that it has once it has arrived.
    seen.push(await page.locator('.ws-layout').evaluate(async (layout) => {
      const address = /url\("?([^")]+)/.exec(getComputedStyle(layout, '::before').backgroundImage)?.[1]
      if (!address) return null
      const image = new Image()
      image.src = address
      await image.decode()
      return `${new URL(address, location.href).pathname} ${image.naturalWidth} ${image.naturalHeight}`
    }))
  }
  return seen
}

const picture = (background: string, width = 400, height = 200) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer()

/** Exports a wiki with the keyboard, restores it on another installation and checks that it looks the same. Returns its look. */
async function takeAlong(page: Page, browser: Browser, app: App, from: string, to: string): Promise<unknown[]> {
  await press(page, 'Settings')
  await press(page, 'Export this wiki')
  await expect(page.getByRole('heading', { name: 'Export Harrow Skerry' })).toBeVisible()
  await press(page, 'Export this wiki')
  await expect(page.getByRole('link', { name: 'Download the archive' })).toBeVisible({ timeout: 20_000 })
  const downloading = page.waitForEvent('download')
  await press(page, 'Download the archive')
  const archive = await (await downloading).path()

  const other = await startApp()
  try {
    await ensureAccount(other, 'lee')
    const there = await (await browser.newContext()).newPage()
    await signIn(there, other, 'lee')
    await there.goto(`${other.url}/-/restore`)
    await type(there, 'Address', to)
    const choosing = there.waitForEvent('filechooser')
    await press(there, 'Archive')
    await (await choosing).setFiles({ name: 'skerry.zip', mimeType: 'application/zip', buffer: await readFile(archive) })
    await press(there, 'Restore wiki')
    await expect(there.getByText('Harrow Skerry is restored.')).toBeVisible({ timeout: 20_000 })

    const visitor = await (await browser.newContext()).newPage()
    const before = await look(visitor, app, from)
    expect(await look(visitor, other, to)).toEqual(before)
    return before
  } finally {
    await other.close()
  }
}

test('a wiki gets its look with the keyboard alone, and has it again somewhere else', async ({ app, person, browser }) => {
  test.slow()
  const page = await person('kim')
  const url = app.wiki('look-keys')
  await page.goto(`${app.url}/-/create`)
  await type(page, 'Name', 'Harrow Skerry')
  await type(page, 'Address', 'look-keys')
  await press(page, 'Create wiki')
  await page.waitForURL(`${url}/`)

  await press(page, 'Settings')
  await press(page, 'Themes')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Themes')
  for (const name of ['Night shift', 'Storybook']) {
    await press(page, 'Standard', '')
    await page.keyboard.press('Space')
    await pick(page, name)
    await press(page, 'Add theme')
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  }
  await press(page, 'The whole wiki', '')
  await page.keyboard.type('Night')
  await press(page, 'Save where themes are used')
  await expect(page.getByText('Saved.')).toBeVisible()

  await press(page, 'Settings')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings')
  await press(page, 'Menu')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Menu')
  await press(page, 'Add a link')
  await expect(page.getByRole('group', { name: 'Line 4', exact: true })).toBeVisible()
  await page.getByRole('group', { name: 'Line 3', exact: true }).getByLabel('Leads to').focus()
  await type(page, 'Name', 'Tides')
  await type(page, 'Leads to', 'tides')
  await press(page, 'Save menu')
  await expect(page.getByText('Menu saved.')).toBeVisible()

  await page.goto(`${url}/-/edit/tides`)
  await type(page, 'Title', 'Tides')
  await press(page, 'Theme')
  await press(page, 'Same as the wiki', '')
  await pick(page, 'Storybook')
  await press(page, 'Text', '')
  await page.keyboard.type('High water at noon.')
  await press(page, 'Save')
  await page.waitForURL(`${url}/tides`)

  const before = await takeAlong(page, browser, app, 'look-keys', 'look-again')
  expect(JSON.stringify(before)).toContain('rgb(29, 26, 51)')
  expect(JSON.stringify(before[3])).toContain('/tides')
})

test('a theme is made with the keyboard alone, and has its look again somewhere else', async ({ app, person, browser }) => {
  test.slow()
  await app.core.wikis.create(await app.actor('mia'), { name: 'Harrow Skerry', address: 'theme-keys', preset: 'open' })
  await app.write('mia', 'theme-keys', 'tides', 'High water at noon.')
  const page = await person('mia')
  await page.goto(`${app.wiki('theme-keys')}/-/enter?to=/-/themes`)
  await press(page, 'Edit its look')
  await expect(page.getByRole('tab', { name: 'Colors' })).toBeVisible()
  /** Opens a part with the arrow keys. */
  const parts = page.getByRole('tablist', { name: 'Parts of the theme' })
  const open = async (name: string) => {
    for (let step = 0; step < 7 && await parts.getByRole('tab', { selected: true }).textContent() !== name; step++) {
      await parts.getByRole('tab', { selected: true }).focus()
      await page.keyboard.press('ArrowRight')
    }
    await expect(page.getByRole('tab', { name, exact: true })).toBeFocused()
  }

  await press(page, 'Page, chosen from all colors', '')
  await page.keyboard.press('Tab')
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('#10181c')
  await expect(page.getByText(/^\d+ warnings$/).last()).toBeVisible()
  // Each button settles one warning, until none is left that a single color can settle.
  const offers = page.getByRole('button', { name: /^Use #/ })
  for (let left = await offers.count(); left > 0; left = await offers.count()) {
    await press(page, 'Use #')
    await expect.poll(() => offers.count()).toBeLessThan(left)
  }
  await open('Text')
  await press(page, 'Font of text', '')
  await page.keyboard.type('Literata')
  await press(page, 'Font of headings', '')
  await page.keyboard.type('Archivo')
  await open('Menu')
  await press(page, 'Beside the name', '')
  await pick(page, 'On the left')

  await open('Header')
  await press(page, 'Choose an image')
  const choosing = page.waitForEvent('filechooser')
  await press(page, 'File')
  await (await choosing).setFiles({ name: 'sea.png', mimeType: 'image/png', buffer: await picture('navy') })
  await press(page, 'Add image')
  await expect(page.getByRole('group', { name: 'Banner', exact: true }).getByText('sea.png')).toBeVisible()
  await expect(page.getByText(/^Draft saved at/)).toBeVisible()
  await press(page, 'Publish…')
  await expect(page.getByRole('heading', { name: 'Publish Standard' })).toBeVisible()
  await type(page, 'Note', 'Night and sea')
  await press(page, 'Publish')
  await expect(page.getByRole('status')).toContainText('Version 2 is published.')

  const before = JSON.stringify(await takeAlong(page, browser, app, 'theme-keys', 'theme-again'))
  for (const part of ['rgb(16, 24, 28)', 'WS Literata', 'WS Archivo', '/-/theme/image/sea.png 400 200']) expect(before).toContain(part)
})

/** Random numbers that are the same every time. */
function numbers(seed: number) {
  let state = seed
  return (below: number) => {
    state = (state * 48271) % 2147483647
    return state % below
  }
}

const IMAGES = ['wide.png', 'tall.png', 'tiny.png']
function anyTheme(random: (below: number) => number): ThemeValues {
  const chosen = Object.entries(themeSettings).filter(() => random(4) > 0).map(([name, setting]) => {
    switch (setting.kind) {
      case 'color': return [name, `#${random(0x1000000).toString(16).padStart(6, '0')}`]
      case 'number': return [name, [setting.min, setting.max, setting.min + random(setting.max - setting.min + 1)][random(3)]!]
      case 'choice': return [name, setting.options[random(setting.options.length)]!.value]
      case 'toggle': return [name, random(2) === 1]
      case 'image': return [name, IMAGES[random(IMAGES.length)]!]
      case 'font': return [name, Object.keys(FONTS)[random(Object.keys(FONTS).length)]!]
    }
  })
  const result = checkTheme(Object.fromEntries(chosen))
  if (!result.ok) throw new Error(result.problems[0]!.message)
  return result.values
}

/** What is wrong with the page on the screen: too wide, too narrow, or text that cannot be seen. */
const findFaults = (page: Page) => page.evaluate(() => {
  const faults: string[] = []
  const screen = document.documentElement.clientWidth
  if (document.documentElement.scrollWidth > screen) faults.push(`${document.documentElement.scrollWidth} wide`)
  const wide = document.querySelector('.ws-page')!.getBoundingClientRect().width
  if (wide < 180) faults.push(`the page is ${wide} wide`)
  const walker = document.createTreeWalker(document.querySelector('.ws-area')!, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const text = walker.currentNode as Text
    const element = text.parentElement!
    if (!text.data.trim() || !element.checkVisibility() || element.closest('.hidden, [hidden], style')) continue
    const range = document.createRange()
    range.selectNodeContents(text)
    element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    const rect = [...range.getClientRects()].find(({ width, height }) => width > 1 && height > 1)
    const top = rect && document.elementFromPoint(rect.left + Math.min(3, rect.width / 2), rect.top + rect.height / 2)
    if (!top || !(element.contains(top) || top.contains(element))) faults.push(`“${text.data.trim().slice(0, 30)}” is hidden by ${top?.className || top?.tagName} at ${rect && [rect.left, rect.top, rect.width, rect.height].map(Math.round)}`)
  }
  return faults
})

for (const part of [0, 1, 2, 3]) {
  test(`no theme hides text or is too wide, part ${part + 1}`, async ({ app, page }) => {
    const address = `any-${part}`
    const ada = await app.actor('ada')
    const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry and the islands', address, preset: 'open' })
    for (const [name, width, height] of [['wide.png', 1600, 200], ['tall.png', 90, 900], ['tiny.png', 4, 4]] as const) {
      await app.core.files.upload(ada, id, { pageId: null, name, description: '', data: await picture('teal', width, height), replace: false })
    }
    await app.write('ada', address, 'tour', await readFile(new URL('../../../examples/tour.md', import.meta.url), 'utf8'), { title: 'Every element', tags: ['all'] })
    const theme = (await app.core.themes.list(ada, id)).themes[0]!
    const random = numbers(20270101 + part)
    const faults: unknown[] = []
    for (let round = 0; round < 15; round++) {
      const values = anyTheme(random)
      // Written directly, because nobody may publish this often.
      const [version] = await app.sql`insert into theme_versions (id, theme_id, number, values, note) values (gen_random_uuid(), ${theme.id}, ${round + 2}, ${JSON.stringify(values)}::text::jsonb, '') returning id`
      await app.sql`update themes set version_id = ${version!.id} where id = ${theme.id}`
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 800 })
        await page.goto(`${app.wiki(address)}/tour`)
        const found = await findFaults(page)
        if (found.length > 0) faults.push({ round, width, found, values })
      }
    }
    expect(faults).toEqual([])
  })
}

test('a theme costs a page less than 10 ms', async ({ app }) => {
  const ada = await app.actor('ada')
  for (const address of ['cost-plain', 'cost-themed']) {
    const { id } = await app.core.wikis.create(ada, { name: 'Skerry', address, preset: 'open' })
    await app.write('ada', address, 'tales:tides', 'High water at noon.')
    if (address === 'cost-plain') continue
    for (const name of ['sea.png', 'sky.png', 'mark.png']) await app.core.files.upload(ada, id, { pageId: null, name, description: '', data: await picture('navy'), replace: false })
    for (const category of [null, 'tales']) {
      const theme = await app.core.themes.add(ada, id, { from: 'storybook', name: `Story ${category}` })
      await app.core.themes.choose(ada, id, { category, theme })
      const { versionId, values } = (await app.core.themes.edit(ada, id, theme)).theme
      await app.core.themes.publish(ada, id, theme, { values: { ...values, bannerImage: 'sea.png', backdropImage: 'sky.png', logo: 'mark.png' }, css: '', base: versionId, note: '' })
    }
  }
  const times = { 'cost-plain': [] as number[], 'cost-themed': [] as number[] }
  // One after the other, so that whatever else the computer does slows down both.
  for (let round = 0; round < 210; round++) {
    for (const address of ['cost-plain', 'cost-themed'] as const) {
      const start = performance.now()
      expect((await app.send(`${app.wiki(address)}/tales:tides`)).status).toBe(200)
      if (round >= 10) times[address].push(performance.now() - start)
    }
  }
  const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length / 2]!
  console.log(`A page takes ${middle(times['cost-plain']).toFixed(1)} ms, and ${middle(times['cost-themed']).toFixed(1)} ms with a theme.`)
  expect(middle(times['cost-themed']) - middle(times['cost-plain'])).toBeLessThan(10)
})
