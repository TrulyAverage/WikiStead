import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type App, expect, type Page, test } from './app.ts'
import { mode, open, settings, text, toCode, toVisual, wiki } from './visual.ts'

test.describe.configure({ mode: 'parallel' })
const MAP = readFileSync(join(import.meta.dirname, '../../../examples/map.png'))
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Image' })

async function withImages(app: App, address: string, ...names: string[]): Promise<string> {
  const url = await wiki(app, address)
  const { id } = (await app.core.wikis.find(address))!
  for (const name of names) await app.core.files.upload(await app.actor('ada'), id, { pageId: null, name, description: '', data: MAP, replace: false })
  return url
}
/** Uploads an image, and does something else while it is on its way. */
async function meanwhile(page: Page, name: string, act: () => Promise<void>): Promise<void> {
  let go = () => {}
  const wait = new Promise<void>((resolve) => { go = resolve })
  await page.route('**/-/upload*', async (route) => { await wait; await route.continue() })
  await dialog(page).getByLabel('File').setInputFiles({ name, mimeType: 'image/png', buffer: MAP })
  await dialog(page).getByRole('button', { name: 'Add image' }).click()
  await act()
  const done = page.waitForResponse('**/-/upload*')
  go()
  await done
}

test('an image goes to the element it was chosen for', async ({ app, person }) => {
  const url = await withImages(app, 'aimed', 'a.png', 'b.png')
  await app.write('ada', 'aimed', 'page', ':::gallery\n::image{file="a.png"}\n:::\n\n::image{file="b.png"}\n\nEnd.', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  await text(page).locator('.ws-gallery .ws-image').click()
  await settings(page).getByRole('list', { name: 'Around the cursor' }).getByRole('button', { name: 'Gallery' }).click()
  await settings(page).getByRole('button', { name: 'Add image' }).click()
  await meanwhile(page, 'new-1.png', async () => { await text(page).getByText('End.').click(); await page.keyboard.press('End') })
  await expect(text(page).locator('.ws-gallery .ws-image')).toHaveCount(2)
  await page.keyboard.type(' More.')
  await text(page).locator('.ws-image').last().click()
  await settings(page).getByRole('button', { name: 'Choose image' }).click()
  await meanwhile(page, 'new-2.png', async () => { await text(page).locator('.ws-image').first().click() })
  await expect(settings(page).locator('.file')).toHaveText('a.png')
  await expect(text(page).locator('.ws-image img[src*="new"]')).toHaveCount(2)
  const code = await toCode(page)
  await toVisual(page)
  expect(code).toMatch(/^:::gallery\n::image\{file="a.png"\}\n\n?::image\{file="new-1.png"\}\n:::\n\n::image\{file="new-2.png"\}\n\nEnd\. More\.$/)

  // The element is gone by the time the image arrives.
  await text(page).locator('.ws-image').last().click()
  await settings(page).getByRole('button', { name: 'Choose image' }).click()
  await meanwhile(page, 'new-3.png', async () => { await text(page).locator('.ws-image').last().click(); await page.keyboard.press('Delete') })
  await expect(page.getByText('The image was added to the wiki')).toBeVisible()
})

test('restoring twice at once loses nothing', async ({ app, person }) => {
  const url = await wiki(app, 'twice')
  await app.write('ada', 'twice', 'page', 'Start.', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  for (const word of ['FIRST', 'SECOND']) {
    await text(page).focus()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type(` ${word}.`)
    await page.waitForTimeout(1200)
    page.once('dialog', (dialog) => void dialog.accept())
    await open(page, url, 'page')
  }
  await expect(page.getByRole('button', { name: 'Restore' })).toHaveCount(2)
  await page.getByRole('button', { name: 'Restore' }).first().dblclick()
  await expect(mode(page, 'Visual')).toHaveAttribute('aria-pressed', 'true')
  const all = async () => (await text(page).textContent())! + await page.evaluate(() => JSON.stringify(localStorage))
  await page.keyboard.press('Tab')
  await text(page).focus()
  await page.keyboard.type('!')
  await page.waitForTimeout(1200)
  expect(await all()).toContain('FIRST')
  expect(await all()).toContain('SECOND')
})

test('an editor that cannot be loaded leaves the text on the screen', async ({ app, person }) => {
  const url = await wiki(app, 'cutoff')
  await app.write('ada', 'cutoff', 'page', 'Start.', { title: 'Page' })
  const writer = await person('ada', { editor: 'code' })
  await writer.goto(`${url}/-/enter?to=/-/edit/page`)
  await expect(mode(writer, 'Code')).toHaveAttribute('aria-pressed', 'true')
  await text(writer).click()
  await writer.keyboard.press('ControlOrMeta+End')
  await writer.keyboard.insertText('\n\n:::nothing\nHours of work.\n:::')
  await writer.waitForTimeout(1200)
  await writer.evaluate(() => localStorage.setItem('editor', 'visual'))
  writer.once('dialog', (dialog) => void dialog.accept())
  await open(writer, url, 'page')
  await writer.route('**/_app/immutable/**', (route) => route.abort())
  await mode(writer, 'Code').click()
  await expect(writer.getByText('The editor could not be loaded')).toBeVisible()
  await expect(mode(writer, 'Visual')).toHaveAttribute('aria-pressed', 'true')
  await writer.getByRole('button', { name: 'Restore' }).click()
  await expect(writer.getByText('The editor could not be loaded')).toBeVisible()
  await expect(text(writer)).toHaveValue(/Hours of work\./)
})

test('signs, pasting and dialogs', async ({ app, person }) => {
  const url = await wiki(app, 'small')
  const page = await person('ada', { editor: 'visual' })
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page, url, 'page')
  await text(page).focus()
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('abc')
  await page.keyboard.press('Escape')
  let asked = false
  page.once('dialog', (dialog) => { asked = true; void dialog.accept() })
  await page.getByRole('banner').getByRole('link', { name: 'Harrow Skerry' }).click()
  await page.waitForURL(`${url}/`)
  expect(asked).toBe(false)

  await open(page, url, 'page')
  await text(page).focus()
  await page.keyboard.type('1. one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('two')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('- bullet')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Louis ')
  await page.keyboard.press('Shift+V')
  await text(page).evaluate((element) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/html', '<b>bold</b>')
    clipboardData.setData('text/plain', 'bold')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await page.keyboard.press('ControlOrMeta+Enter')
  await page.keyboard.type('One')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('Two')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Home')
  await page.keyboard.type('## ')
  expect(await toCode(page)).toBe('1. one\n2. two\n\n- bullet\n\nLouis V**bold**\n\n## One Two')
})

test('an input method over several cells', async ({ app, person }) => {
  const url = await wiki(app, 'cells')
  await app.write('ada', 'cells', 'page', '| h1 | h2 | h3 |\n| - | - | - |\n| aa | bb | cc |', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  await text(page).getByText('aa').click()
  await page.keyboard.press('Home')
  for (let step = 0; step < 6; step++) await page.keyboard.press('Shift+ArrowRight')
  const session = await page.context().newCDPSession(page)
  await session.send('Input.imeSetComposition', { text: 'みな', selectionStart: 2, selectionEnd: 2 })
  await session.send('Input.insertText', { text: '港' })
  await expect(text(page).locator('td')).toHaveText(['h1', 'h2', 'h3', '港', '', 'cc'])
})
