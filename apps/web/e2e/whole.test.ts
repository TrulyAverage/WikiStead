import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkScreen, expect, type Page, press, test, type } from './app.ts'
import { mode, open, save, settings, text, toCode, wiki } from './visual.ts'

test.describe.configure({ mode: 'parallel' })

const MAP = join(import.meta.dirname, '../../../examples/map.png')
const tools = (page: Page) => page.getByRole('group', { name: 'Formatting' })
const image = (page: Page) => page.getByRole('dialog', { name: 'Image' })
const link = (page: Page) => page.getByRole('dialog', { name: 'Link' }).getByRole('combobox')

/** Goes to the text with the Tab key. */
async function toText(page: Page): Promise<void> {
  for (let step = 0; step < 80; step++) {
    await page.keyboard.press('Tab')
    if (await text(page).evaluate((element) => element === document.activeElement)) return
  }
  throw new Error('The Tab key does not reach the text.')
}

/** What every way of writing has to lead to. */
async function published(page: Page): Promise<void> {
  const body = page.locator('.ws-page')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Boats')
  await expect(body.locator('.ws-infobox.ws-color-teal .ws-title')).toHaveText('Harrow Skerry')
  await expect(body.locator('.ws-infobox')).toContainText('A tidal island.')
  await expect(body.locator('.ws-column')).toHaveText(['Bring oil.', 'Bring a lamp.'])
  await expect(body.locator('.ws-tab')).toHaveCount(2)
  await expect(body.locator('.ws-tab').first()).toContainText('Every hour.')
  await expect(body.getByRole('img', { name: 'Map of the island' })).toBeVisible()
  await expect(body.locator('th')).toHaveText(['Day', 'First'])
  await expect(body.locator('td')).toHaveText(['Monday', '09:00', '', ''])
  await expect(body.getByRole('link', { name: 'The old pier' })).toHaveAttribute('href', '/pier')
  await expect(body.locator('.ws-footnotes, .ws-notes, section').filter({ hasText: 'Built in 1911.' }).first()).toBeVisible()
}

for (const touch of [false, true]) {
  test(`a styled page without code, ${touch ? 'on a phone' : 'with the mouse'}`, async ({ app, browser, person }) => {
    test.slow()
    const address = touch ? 'whole-touch' : 'whole-mouse'
    const signedIn = await person('ada', { editor: 'visual' })
    const context = await browser.newContext({ ...(touch ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {}), storageState: await signedIn.context().storageState() })
    const page = await context.newPage()
    const use = (target: ReturnType<Page['locator']>) => (touch ? target.tap() : target.click())
    const url = app.wiki(address)
    await page.goto(`${app.url}/-/create`)
    await page.getByLabel('Name', { exact: true }).fill('Harrow Skerry')
    await page.getByLabel('Address', { exact: true }).fill(address)
    await use(page.getByRole('button', { name: 'Create wiki' }))
    await page.waitForURL(`${url}/`)
    await app.write('ada', address, 'pier', 'Old.', { title: 'The old pier' })
    if (touch) await use(page.getByRole('navigation', { name: 'Wiki', exact: true }).getByText('Menu', { exact: true }))
    await use(page.getByRole('link', { name: 'Members' }))
    await page.getByLabel('Email address (optional)').fill(`${address}@example.org`)
    await use(page.getByRole('button', { name: 'Create invitation' }))
    await expect(page.getByText('on its way')).toBeVisible()

    await page.goto(`${url}/-/edit/boats`)
    await expect(mode(page, 'Visual')).toHaveAttribute('aria-pressed', 'true')
    await page.getByLabel('Title', { exact: true }).fill('Boats')
    const add = async (name: string) => {
      await use(tools(page).getByText('Add', { exact: true }))
      await use(tools(page).getByRole('list', { name: 'Elements' }).getByRole('button', { name, exact: true }))
    }
    /** Shows the settings, which are in a sheet on a phone, for as long as it takes. */
    const style = async (change: () => Promise<void>) => {
      if (touch) await use(tools(page).getByRole('button', { name: 'Settings' }))
      await change()
      if (touch) await use(settings(page).getByRole('button', { name: 'Close' }))
    }
    const below = () => page.keyboard.press('ControlOrMeta+Enter')

    await use(text(page).locator('p').first())
    await add('Info box')
    await page.keyboard.type('A tidal island.')
    await style(async () => {
      await settings(page).getByLabel('Title').fill('Harrow Skerry')
      await settings(page).getByRole('radio', { name: 'Teal' }).check()
    })
    await use(text(page).getByText('A tidal island.'))
    await below()
    await add('Columns')
    await page.keyboard.type('Bring oil.')
    await use(text(page).locator('.ws-column').last())
    await page.keyboard.type('Bring a lamp.')
    await below()
    await add('Tabs')
    await page.keyboard.type('Every hour.')
    await use(text(page).getByText('Every hour.'))
    await below()
    await use(tools(page).getByRole('button', { name: 'Image' }))
    await image(page).getByLabel('File').setInputFiles(MAP)
    await image(page).getByLabel('Description').fill('Map of the island')
    await use(image(page).getByRole('button', { name: 'Add image' }))
    await expect(text(page).locator('.ws-image img')).toBeVisible()
    await use(text(page).locator('.ws-image'))
    await add('Table')
    for (const [index, value] of ['Day', 'First', 'Monday', '09:00'].entries()) {
      await use(text(page).locator('th, td').nth(index))
      await page.keyboard.type(value)
    }
    await below()
    await page.keyboard.type('See ')
    await use(tools(page).getByRole('button', { name: 'Link' }))
    await link(page).pressSequentially('pier')
    await use(page.getByRole('option').filter({ hasText: 'The old pier' }).first())
    await add('Footnote')
    await expect(page.getByRole('textbox', { name: 'Text of the footnote' })).toBeFocused()
    await page.keyboard.type('Built in 1911.')
    await page.keyboard.press('Escape')
    await expect(mode(page, 'Visual')).toHaveAttribute('aria-pressed', 'true')
    await use(page.getByRole('button', { name: 'Save' }))
    await page.waitForURL(`${url}/boats`)
    await published(page)
    await context.close()
  })
}

test('a styled page without code, with the keyboard', async ({ app, person }) => {
  test.slow()
  const page = await person('ada', { editor: 'visual' })
  const url = app.wiki('whole-keys')
  await page.goto(`${app.url}/-/create`)
  await type(page, 'Name', 'Harrow Skerry')
  await type(page, 'Address', 'whole-keys')
  await press(page, 'Create wiki')
  await page.waitForURL(`${url}/`)
  await app.write('ada', 'whole-keys', 'pier', 'Old.', { title: 'The old pier' })
  await press(page, 'Members')
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible()
  await type(page, 'Email address', 'keys@example.org')
  await press(page, 'Create invitation')
  await expect(page.getByText('on its way')).toBeVisible()

  await page.goto(`${url}/-/edit/boats`)
  await expect(mode(page, 'Visual')).toHaveAttribute('aria-pressed', 'true')
  await type(page, 'Title', 'Boats')
  await toText(page)
  const add = async (name: string) => {
    await page.keyboard.type(`/${name}`)
    await expect(page.getByRole('listbox', { name: 'Add' }).getByRole('option').first()).toBeVisible()
    await page.keyboard.press('Enter')
  }
  const below = () => page.keyboard.press('ControlOrMeta+Enter')
  await add('info')
  await page.keyboard.type('A tidal island.')
  await type(page, 'Title', 'Harrow Skerry')
  const color = settings(page).getByRole('group', { name: 'Color' })
  for (let step = 0; step < 4 && await color.locator(':focus').count() === 0; step++) await page.keyboard.press('Tab')
  for (let step = 0; step < 12 && !await settings(page).getByRole('radio', { name: 'Teal' }).isChecked(); step++) await page.keyboard.press('ArrowRight')
  await expect(settings(page).getByRole('radio', { name: 'Teal' })).toBeChecked()
  await toText(page)
  await below()
  await add('columns')
  await page.keyboard.type('Bring oil.')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.type('Bring a lamp.')
  await below()
  await add('tabs')
  await page.keyboard.type('Every hour.')
  await below()
  await add('image')
  const chosen = page.waitForEvent('filechooser')
  await press(page, 'File')
  await (await chosen).setFiles(MAP)
  await type(page, 'Description', 'Map of the island')
  await press(page, 'Add image')
  await expect(text(page).locator('.ws-image img')).toBeVisible()
  await expect(text(page)).toBeFocused()
  await page.keyboard.press('ControlOrMeta+End')
  await below()
  await add('table')
  for (const [index, value] of ['Day', 'First', 'Monday', '09:00'].entries()) {
    if (index > 0) await page.keyboard.press('ArrowRight')
    await page.keyboard.type(value)
  }
  await below()
  await page.keyboard.type('See ')
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('pier')
  await expect(page.getByRole('option').first()).toContainText('The old pier')
  await page.keyboard.press('Enter')
  await expect(text(page)).toBeFocused()
  await page.keyboard.type(' ')
  await add('footnote')
  await expect(page.getByRole('textbox', { name: 'Text of the footnote' })).toBeFocused()
  await page.keyboard.type('Built in 1911.')
  await page.keyboard.press('Escape')
  await press(page, 'Save')
  await page.waitForURL(`${url}/boats`)
  await published(page)
})

test('a visual editor and a code editor on one page', async ({ app, person }) => {
  const url = await wiki(app, 'both')
  await app.actor('bea')
  await app.sql`insert into members (wiki_id, account_id, role) select w.id, a.id, 'member' from wikis w, accounts a where a.username = 'bea' and w.address = 'both'`
  await app.write('ada', 'both', 'page', ':::box\nMorning.\n:::\n\nNoon.\n\nNight.', { title: 'Page' })
  const [ada, bea] = await Promise.all([person('ada', { editor: 'visual' }), person('bea')])
  const start = async () => {
    await open(ada, url, 'page')
    await bea.goto(`${url}/-/enter?to=/-/edit/page`)
    await expect(mode(bea, 'Code')).toHaveAttribute('aria-pressed', 'true')
    await expect(bea.getByRole('group', { name: 'Insert' })).toBeVisible()
  }
  await start()
  await text(ada).getByText('Morning.').click()
  await settings(ada).getByRole('radio', { name: 'Teal' }).check()
  await text(bea).click()
  await bea.keyboard.press('ControlOrMeta+End')
  await bea.keyboard.type(' Late.')
  await save(bea, url, 'page')
  await ada.getByRole('button', { name: 'Save' }).click()
  await expect(ada.getByText('Saved together with changes by bea.')).toBeVisible()
  await expect(ada.locator('.ws-page')).toHaveText(/Morning\.\s*Noon\.\s*Night\. Late\./)
  await expect(ada.locator('.ws-box')).toHaveClass(/ws-color-teal/)

  await start()
  await text(ada).getByText('Noon.').click()
  await ada.keyboard.press('End')
  await ada.keyboard.type(' From ada.')
  await text(bea).getByText('Noon.').click()
  await bea.keyboard.press('End')
  await bea.keyboard.type(' From bea.')
  await save(ada, url, 'page')
  await bea.getByRole('button', { name: 'Save' }).click()
  await expect(bea.getByRole('heading', { name: 'Someone else changed the same part' })).toBeVisible()
  await bea.getByRole('radio', { name: 'Keep both' }).check()
  await bea.getByRole('button', { name: 'Continue' }).click()
  expect(await toCode(bea)).toMatch(/Noon\. From (ada|bea)\.\n\nNoon\. From (ada|bea)\.\n\nNight\. Late\.$/)
  await bea.getByRole('button', { name: 'Save' }).click()
  await expect(bea.locator('.ws-page')).toContainText('From ada.')
  await expect(bea.locator('.ws-page')).toContainText('From bea.')
})

test('the edit screen with every element selected', async ({ app, person }) => {
  test.slow()
  const url = await wiki(app, 'screens')
  await app.core.files.upload(await app.actor('ada'), (await app.core.wikis.find('screens'))!.id, { pageId: null, name: 'map.png', description: 'Map', data: readFileSync(MAP), replace: false })
  const page = await person('ada', { editor: 'visual' })
  await app.write('ada', 'screens', 'page', [
    '## Heading', 'Text:footnote[A note.] and [a link](/pier).', '- Item', '> Quoted', '```\ncode\n```', '---', ':::box{title="B" color="teal"}\nBoxed\n:::', ':::infobox{title="I"}\nFacts\n:::', ':::collapsible{title="C" open="true"}\nHidden\n:::',
    '::::columns\n:::column\nLeft\n:::\n\n:::column\nRight\n:::\n::::', '::::tabs\n:::tab{title="T"}\nTabbed\n:::\n::::', '| Head |\n| - |\n| Cell |', '::image{file="map.png" alt="Map"}', ':::gallery\n::image{file="map.png" alt="Map"}\n:::', '::toc',
  ].join('\n\n'), { title: 'Page' })
  await open(page, url, 'page')
  const main = text(page)
  // These say what a page may look like. Their rules are tested where the page is read.
  const except = ['heading-order']
  for (const [name, target] of Object.entries({
    heading: main.locator('h2').first(), paragraph: main.getByText('and', { exact: false }).first(), item: main.getByText('Item'), quote: main.getByText('Quoted'), code: main.getByText('code', { exact: true }), divider: main.locator('hr'), box: main.getByText('Boxed'),
    infobox: main.getByText('Facts'), collapsible: main.getByText('Hidden'), column: main.getByText('Left'), tab: main.getByText('Tabbed'), table: main.getByText('Cell'), image: main.locator('.ws-image').first(), gallery: main.locator('.ws-gallery .ws-image'), toc: main.locator('.ws-toc'), note: main.locator('.ws-note'),
  })) {
    await target.click({ force: name === 'divider' })
    await checkScreen(page, name, except)
  }
  for (const menu of ['Text', 'Add', 'More']) {
    await tools(page).getByText(menu, { exact: true }).click()
    await checkScreen(page, `menu ${menu}`, except)
    await page.keyboard.press('Escape')
  }
  await tools(page).getByRole('button', { name: 'Image' }).click()
  await checkScreen(page, 'image dialog', except)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await main.getByText('Boxed').click()
  await tools(page).getByRole('button', { name: 'Settings' }).click()
  await checkScreen(page, 'settings sheet', except)
})

test('speed on a page of 100,000 characters', async ({ app, person }) => {
  const url = await wiki(app, 'speed')
  await app.write('ada', 'speed', 'page', Array.from({ length: 1000 }, (_, index) => (index % 10 ? `${index}: ${'Boats and tides. '.repeat(6).trim()}` : `:::box{title="Box ${index}"}\n${'Boats and tides. '.repeat(5).trim()}\n:::`)).join('\n\n'), { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await page.addInitScript(() => performance.setResourceTimingBufferSize(1000))
  await open(page, url, 'page')
  const opened = await page.evaluate(() => performance.now())
  const bytes = await page.evaluate(() => performance.getEntriesByType('resource').filter(({ name }) => name.includes('.js')).reduce((sum, entry) => sum + (entry as PerformanceResourceTiming).encodedBodySize, 0))
  await text(page).locator('p').nth(500).click()
  const times = await page.evaluate(async () => {
    const times: number[] = []
    addEventListener('keydown', () => {
      const start = performance.now()
      requestAnimationFrame(() => setTimeout(() => times.push(performance.now() - start)))
    }, true)
    ;(window as unknown as { times: number[] }).times = times
    return times
  }).then(async () => {
    await page.keyboard.type('Boats leave at nine.', { delay: 60 })
    return page.evaluate(() => (window as unknown as { times: number[] }).times)
  })
  const middle = times.sort((a, b) => a - b)[Math.floor(times.length / 2)]!
  expect(opened, 'opening').toBeLessThan(1000)
  expect(middle, 'a key').toBeLessThan(50)
  expect(bytes, 'scripts').toBeLessThan(350 * 1024)
})
