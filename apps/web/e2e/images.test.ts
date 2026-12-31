import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { type App, checkScreen, expect, type Page, test } from './app.ts'

const picture = (color: string, width = 60) => sharp({ create: { width, height: 40, channels: 3, background: color } }).png().toBuffer()
const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'image/png', buffer })
const open = (page: Page, url: string, path: string) => page.goto(`${url}/-/enter?to=${encodeURIComponent(path)}`)
const text = (page: Page) => page.getByRole('textbox', { name: 'Text', exact: true })

async function wiki(app: App, address: string): Promise<string> {
  await app.core.wikis.create(await app.actor('ada'), { name: 'Harrow Skerry', address, preset: 'members' })
  return app.wiki(address)
}
const loaded = (page: Page, selector: string) =>
  expect.poll(() => page.locator(selector).evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBeGreaterThan(0)

test('adding an image while writing', async ({ app, person, page: visitor }) => {
  const url = await wiki(app, 'draw')
  await app.write('ada', 'draw', 'tides', 'First line.', { title: 'Tides' })
  const page = await person('ada')
  await open(page, url, '/-/edit/tides')
  await page.getByRole('button', { name: 'Image', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Image' })
  await expect(dialog.getByText('There are no images yet.')).toBeVisible()
  await dialog.getByLabel('File').setInputFiles(file('Old Pier.png', await picture('teal')))
  await expect(dialog.getByLabel('Name')).toHaveValue('Old Pier.png')
  await dialog.getByLabel('Description').fill('A pier with a "red" lamp')
  await checkScreen(page, 'image dialog')
  await dialog.getByRole('button', { name: 'Add image' }).click()
  await expect(dialog).toBeHidden()
  await expect(text(page)).toContainText('::image{file="old-pier.png"')

  // The same name again is refused, and the form comes back with everything in it.
  await page.getByRole('button', { name: 'Image', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Insert old-pier.png' })).toBeVisible()
  await dialog.getByLabel('File').setInputFiles(file('old pier.png', await picture('red')))
  await dialog.getByLabel('Description').fill('Another')
  await dialog.getByRole('button', { name: 'Add image' }).click()
  await expect(dialog.getByText('There is already an image named old-pier.png.')).toBeVisible()
  await expect(dialog.getByLabel('Description')).toHaveValue('Another')
  await dialog.getByLabel('Name', { exact: true }).fill('red-pier')
  await dialog.getByRole('button', { name: 'Add image' }).click()
  await expect(text(page)).toContainText('red-pier.png')

  await page.getByRole('button', { name: 'Image', exact: true }).click()
  await dialog.getByRole('button', { name: 'Insert red-pier.png' }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`${url}/tides`)
  await expect(page.getByRole('img', { name: 'A pier with a "red" lamp' })).toBeVisible()
  await visitor.goto(`${url}/tides`)
  await expect(visitor.locator('.ws-page img')).toHaveCount(3)
  await loaded(visitor, '.ws-page img >> nth=0')
})

test('pasting an image', async ({ app, person }) => {
  const url = await wiki(app, 'paste')
  const page = await person('ada')
  await open(page, url, '/-/edit/tides')
  await expect(page.getByRole('group', { name: 'Insert' })).toBeVisible()
  const bytes = [...await picture('navy')]
  for (const kind of ['paste', 'drop']) {
    await text(page).evaluate((element, { bytes, kind }) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' }))
      const { x, y } = element.getBoundingClientRect()
      element.dispatchEvent(kind === 'paste'
        ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
        : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true, clientX: x + 20, clientY: y + 20 }))
    }, { bytes, kind })
    const dialog = page.getByRole('dialog', { name: 'Image' })
    await expect(dialog.getByText('image.png')).toBeVisible()
    await expect(dialog.getByText('Until this page is saved, everyone who can read the wiki can see its images.')).toBeVisible()
    await dialog.getByLabel('Name').fill(`${kind}ed`)
    await dialog.getByRole('button', { name: 'Add image' }).click()
    await expect(text(page)).toContainText(`${kind}ed.png`)
  }
})

test('writing goes on while an image is sent', async ({ app, person }) => {
  const url = await wiki(app, 'slow')
  const page = await person('ada')
  await open(page, url, '/-/edit/tides')
  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/-/upload*', async (route) => { await held; await route.continue() })
  await page.getByRole('button', { name: 'Image', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Image' })
  await dialog.getByLabel('File').setInputFiles(file('pier.png', await picture('teal')))
  await dialog.getByRole('button', { name: 'Add image' }).click()
  await expect(page.getByRole('progressbar', { name: 'Sending pier.png' })).toBeVisible()
  await text(page).click()
  await page.keyboard.type('Meanwhile')
  release()
  await expect(text(page)).toContainText('pier.png')
  await page.keyboard.type(' more')
  await expect(text(page)).toContainText('Meanwhile more')
  await expect(page.getByRole('progressbar')).toBeHidden()
})

test('images without JavaScript', async ({ app, person }) => {
  const url = await wiki(app, 'still')
  await app.write('ada', 'still', 'tides', 'x', { title: 'Tides' })
  const page = await person('ada', { javaScript: false })
  await open(page, url, '/-/edit/tides')
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: 'Add an image' }).click()])
  await popup.getByLabel('File').setInputFiles(file('note.png', Buffer.from('not an image')))
  await popup.getByRole('button', { name: 'Add image' }).click()
  await expect(popup.getByText('This is not an image')).toBeVisible()
  await popup.getByLabel('File').setInputFiles(file('Pier.png', Buffer.concat([await picture('teal'), Buffer.alloc(10_100_000)])))
  await popup.getByRole('button', { name: 'Add image' }).click()
  await expect(popup.getByText('This file is too large. The limit is 10 MB.')).toBeVisible()
  await popup.getByLabel('File').setInputFiles(file('Pier.png', await picture('teal')))
  await popup.getByLabel('Description').fill('A pier')
  await popup.getByRole('button', { name: 'Add image' }).click()
  await popup.waitForURL(`${url}/-/files/view/pier.png`)
  await expect(popup.getByText('::image{file="pier.png" alt="A pier"}')).toBeVisible()
  await expect(popup.getByRole('link', { name: 'Tides' })).toBeVisible()
})

test('looking at images and replacing one', async ({ app, person, page: visitor }) => {
  const url = await wiki(app, 'replace')
  const ada = await app.actor('ada')
  const { id } = (await app.core.wikis.find('replace'))!
  const map = await readFile(join(import.meta.dirname, '../../../examples/map.png'))
  await app.core.files.upload(ada, id, { pageId: null, name: 'map.png', description: 'Map of the island', data: map, replace: false })
  await visitor.goto(`${url}/-/pages`)
  await visitor.getByRole('link', { name: 'Images' }).click()
  await expect(visitor.getByRole('link', { name: 'Add an image' })).toBeHidden()
  await loaded(visitor, 'main img')
  await checkScreen(visitor, 'images')
  await visitor.getByRole('link', { name: 'map.png' }).click()
  await expect(visitor.getByRole('img', { name: 'Map of the island' })).toBeVisible()
  await expect(visitor.getByRole('main').getByRole('button')).toHaveCount(0)
  expect((await app.send(`${url}/-/upload`)).status).toBe(303)

  const page = await person('ada')
  await open(page, url, '/-/files/view/map.png')
  await checkScreen(page, 'image')
  await page.getByLabel('New file').setInputFiles(file('anything.png', await picture('red', 90)))
  await page.getByRole('button', { name: 'Replace image' }).click()
  await expect(page.getByText('90 × 40')).toHaveCount(2)
  await page.getByRole('button', { name: 'Show version 1 again' }).click()
  await expect(page.getByText('90 × 40')).toHaveCount(1)
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(3)

  await page.getByRole('button', { name: 'Delete image' }).click()
  await page.waitForURL(`${url}/-/files`)
  await expect(page.getByText('There are no images yet.')).toBeVisible()
  expect((await visitor.goto(`${url}/-/files/view/map.png`))!.status()).toBe(404)
  await page.getByRole('link', { name: 'Deleted images' }).click()
  await page.getByRole('button', { name: 'Bring back map.png' }).click()
  await expect(page.getByText('There are no deleted images.')).toBeVisible()
  expect((await visitor.goto(`${url}/-/files/view/map.png`))!.status()).toBe(200)
})

test('the host for images serves nothing else', async ({ app }) => {
  const host = app.url.replace('//', '//files.')
  for (const path of ['/', '/tides', '/-/sign-in', '/-/pages', '/-/files', '/-/session']) {
    const { status, headers } = await app.send(host + path)
    expect([status, headers['set-cookie']], path).toEqual([404, undefined])
  }
  expect((await app.send(`${host}/-/sign-in`, { method: 'POST', headers: { origin: host }, body: '' })).status).toBe(405)
})
