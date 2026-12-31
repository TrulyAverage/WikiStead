import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from './app.ts'
import { mode, open, settings, text, toCode, toVisual, wiki } from './visual.ts'

const MAP = join(import.meta.dirname, '../../../examples/map.png')
const BOX = ':::box{title="Oil" color="red"}\nBring **two** cans.\n:::'

/** Pastes what another program would put on the clipboard. */
async function paste(page: Page, data: Record<string, string>): Promise<void> {
  await text(page).evaluate((element, data) => {
    const clipboardData = new DataTransfer()
    for (const [type, value] of Object.entries(data)) clipboardData.setData(type, value)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, data)
}
async function selectBox(page: Page): Promise<void> {
  await text(page).locator('.ws-box').getByText('Bring').click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(settings(page).getByRole('heading', { name: 'Box' })).toBeVisible()
}

test('a box goes from one page to another, and into code', async ({ app, person }) => {
  const url = await wiki(app, 'copies')
  await app.write('ada', 'copies', 'page', BOX, { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  await selectBox(page)
  await page.keyboard.press('ControlOrMeta+c')
  await open(page, url, 'other')
  await text(page).focus()
  await page.keyboard.type('Before.')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(text(page).locator('.ws-box')).toHaveCount(1)
  expect(await toCode(page)).toBe(`Before.\n\n${BOX}`)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(text(page).locator('.cm-line')).toHaveText(BOX.split('\n'))
})

test('an image is cut and pasted into a box', async ({ app, person }) => {
  const url = await wiki(app, 'cuts')
  const ada = await app.actor('ada')
  const { id } = (await app.core.wikis.find('cuts'))!
  await app.core.files.upload(ada, id, { pageId: null, name: 'map.png', description: 'Map', data: readFileSync(MAP), replace: false })
  await app.write('ada', 'cuts', 'page', '::image{file="map.png" alt="Map"}\n\n:::box\nHere.\n:::', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  await text(page).locator('.ws-image').click()
  await page.keyboard.press('ControlOrMeta+x')
  await expect(text(page).locator('.ws-image')).toHaveCount(0)
  await text(page).getByText('Here.').click()
  await page.keyboard.press('End')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(text(page).locator('.ws-box .ws-image img')).toBeVisible()
  expect(await toCode(page)).toContain('Here.\n\n::image{file="map.png" alt="Map"}\n:::')
})

test('copying from a page that is being read', async ({ app, person }) => {
  const url = await wiki(app, 'reading')
  await app.write('ada', 'reading', 'pier', 'x', { title: 'Pier' })
  await app.write('ada', 'reading', 'page', '## Times\n\nSee [the pier](/pier) or [the lamp](/lamp):footnote[Lit at dusk.].\n\n- One\n- Two\n\n| A | B |\n| - | - |\n| 1 | 2 |', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await page.goto(`${url}/page`)
  await page.evaluate(() => getSelection()!.selectAllChildren(document.querySelector('.ws-page')!))
  await page.keyboard.press('ControlOrMeta+c')
  await open(page, url, 'other')
  await text(page).focus()
  await page.keyboard.press('ControlOrMeta+v')
  expect(await toCode(page)).toContain('## Times\n\nSee [the pier](/pier) or [the lamp](/lamp).\n\n- One\n- Two\n\n| A | B |\n| - | - |\n| 1 | 2 |')
})

test('pasting from elsewhere', async ({ app, person }) => {
  const url = await wiki(app, 'pastes')
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  await text(page).focus()
  await paste(page, { 'text/html': '<h1>Boats</h1><p>All <b>red</b>.</p><img src="https://example.org/a.png">', 'text/plain': 'Boats\n\nAll red.' })
  await expect(page.getByText('1 image was not pasted. Add it with Image.')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(text(page).locator('h2')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(text(page).locator('h2')).toHaveText('Boats')
  await paste(page, { 'text/plain': 'a'.repeat(500_001) })
  await expect(page.getByText('This was not pasted, because the page would be too large.')).toBeVisible()
  expect(await toCode(page)).toBe('## Boats\n\nAll **red**.')
  await toVisual(page)

  // Without formatting.
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('ControlOrMeta+Shift+v')
  await expect(text(page)).toContainText('All **red**.')
  await expect(text(page).locator('h2')).toHaveCount(0)
  await mode(page, 'Code').click()
})

test('pasting into a footnote', async ({ app, person }) => {
  const url = await wiki(app, 'notepaste')
  await app.write('ada', 'notepaste', 'page', 'Lamp:footnote[Lit.]', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  await text(page).locator('.ws-note').click()
  const note = page.getByRole('textbox', { name: 'Text of the footnote' })
  await expect(note).toBeFocused()
  await page.keyboard.press('ControlOrMeta+a')
  await note.evaluate((element) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/html', '<h2>At</h2><p><i>dusk</i></p>')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  expect(await toCode(page)).toBe('Lamp:footnote[At *dusk*]')
})
