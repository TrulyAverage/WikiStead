import { readFile } from 'node:fs/promises'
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
  }
  return seen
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
    await type(there, 'Address', 'look-again')
    const choosing = there.waitForEvent('filechooser')
    await press(there, 'Archive')
    await (await choosing).setFiles({ name: 'skerry.zip', mimeType: 'application/zip', buffer: await readFile(archive) })
    await press(there, 'Restore wiki')
    await expect(there.getByText('Harrow Skerry is restored.')).toBeVisible({ timeout: 20_000 })

    const visitor = await (await browser.newContext()).newPage()
    const before = await look(visitor, app, 'look-keys')
    expect(JSON.stringify(before)).toContain('rgb(29, 26, 51)')
    expect(JSON.stringify(before[2])).toContain('/tides')
    expect(await look(visitor, other, 'look-again')).toEqual(before)
  } finally {
    await other.close()
  }
})

test('a theme costs a page less than 10 ms', async ({ app }) => {
  const ada = await app.actor('ada')
  for (const address of ['cost-plain', 'cost-themed']) {
    const { id } = await app.core.wikis.create(ada, { name: 'Skerry', address, preset: 'open' })
    await app.write('ada', address, 'tales:tides', 'High water at noon.')
    if (address === 'cost-plain') continue
    for (const category of [null, 'tales']) await app.core.themes.choose(ada, id, { category, theme: await app.core.themes.add(ada, id, { from: 'storybook', name: `Story ${category}` }) })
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
