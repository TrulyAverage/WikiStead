import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { type App, checkScreen, expect, press, test, type } from './app.ts'

const picture = (background: string) => sharp({ create: { width: 30, height: 30, channels: 3, background } }).png().toBuffer()
async function wiki(app: App, address: string, background: string) {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'open' })
  await app.core.files.upload(ada, id, { pageId: null, name: 'sea.png', description: '', data: await picture(background), replace: false })
  const theme = (await app.core.themes.list(ada, id)).themes[0]!
  return { ada, id, theme, url: app.wiki(address) }
}

for (const javaScript of [true, false]) {
  test(`a theme goes from one wiki to another as a file ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, person }, { outputDir }) => {
    const from = await wiki(app, javaScript ? 'file-from' : 'file-from-plain', 'teal')
    const to = await wiki(app, javaScript ? 'file-to' : 'file-to-plain', 'navy')
    await app.core.themes.publish(from.ada, from.id, from.theme.id, { values: { ink: '#112233' }, css: '.ws-sheet { background: url(sea.png) }\n.ws-box { background: url(gone.png) }', base: from.theme.versionId, note: '' })
    await app.core.themes.change(from.ada, from.id, from.theme.id, { name: 'Højde' })

    const page = await person('ada', { javaScript })
    await page.goto(`${from.url}/-/enter?to=${encodeURIComponent('/-/themes')}`)
    await page.getByRole('link', { name: 'save it as a file' }).click()
    await expect(page.getByText('gone.png: this wiki has no such image')).toBeVisible()
    if (javaScript) await checkScreen(page, 'theme-file-save')
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Save file' }).click()])
    const cookie = (await page.context().cookies(from.url)).map(({ name, value }) => `${name}=${value}`).join('; ')
    const answer = await app.send(`${from.url}/-/themes/${from.theme.id}/file/download`, { headers: { cookie } })
    expect([answer.status, answer.headers['content-disposition']]).toEqual([200, `attachment; filename="theme.theme.zip"; filename*=UTF-8''h%C3%B8jde.theme.zip`])
    const path = `${outputDir}/theme.zip`
    await download.saveAs(path)

    await page.goto(`${to.url}/-/enter?to=${encodeURIComponent('/-/themes')}`)
    await page.getByRole('link', { name: 'open the theme file' }).click()
    await page.getByLabel('Theme file').setInputFiles({ name: 'x.theme.zip', mimeType: 'application/zip', buffer: Buffer.from('hello') })
    await page.getByLabel('Name').fill('Cliff')
    await page.getByRole('button', { name: 'Open theme' }).click()
    await expect(page.getByText('This is not a ZIP file, or it is damaged.')).toBeVisible()
    await expect(page.getByLabel('Name')).toHaveValue('Cliff')
    if (javaScript) await checkScreen(page, 'theme-file-open')
    await page.getByLabel('Theme file').setInputFiles({ name: 'x.theme.zip', mimeType: 'application/zip', buffer: await readFile(path) })
    await page.getByRole('button', { name: 'Open theme' }).click()
    await expect(page.getByRole('heading', { name: 'Cliff', level: 1 })).toBeVisible()
    await expect(page.getByText('sea.png is sea-2.png')).toBeVisible()
    if (javaScript) await checkScreen(page, 'theme-file-opened')

    await page.getByRole('button', { name: 'Publish…' }).click()
    await expect(page.getByRole('heading', { name: 'Publish Cliff' })).toBeVisible()
    await page.getByRole('button', { name: /^Publish/ }).click()
    await expect.poll(async () => (await app.core.themes.list(to.ada, to.id)).themes.find(({ name }) => name === 'Cliff')).toMatchObject({ css: true, values: { ink: '#112233' } })
  })
}

test('CSS is written, mended, published and taken to another wiki without a mouse', async ({ app, person }, { outputDir }) => {
  const from = await wiki(app, 'keys-from', 'teal')
  const to = await wiki(app, 'keys-to', 'navy')
  const page = await person('ada')
  await page.goto(`${from.url}/-/enter?to=${encodeURIComponent('/-/themes')}`)
  await press(page, 'Edit its look')
  await page.locator('#tab-look').waitFor()
  await press(page, 'Look', 'ArrowRight')
  await page.locator('.cm-editor').waitFor()
  await press(page, 'CSS', '')
  await page.keyboard.type('.ws-sheet {\n  background: url(sea.png);\n}\n.ws-name { color: rgb(200 0 0) }\n@import "x";')
  await expect(page.getByText(/^Line 5/)).toBeVisible()
  await press(page, 'Line 5')
  await expect(page.getByRole('textbox', { name: 'CSS', exact: true })).toBeFocused()
  await page.keyboard.press('End')
  for (let step = 0; step < 12; step++) await page.keyboard.press('Backspace')
  await expect(page.getByText(/^Line 5/)).toBeHidden()
  await press(page, 'Publish…')
  await expect(page.getByRole('heading', { name: 'Publish Standard' })).toBeVisible()
  await press(page, 'Publish')
  await expect(page.getByRole('heading', { name: 'Versions of Standard' })).toBeVisible()
  expect((await app.core.themes.list(from.ada, from.id)).themes[0]!.css).toBe(true)

  await page.goto(`${from.url}/-/themes`)
  await press(page, 'save it as a file')
  const downloading = page.waitForEvent('download')
  await press(page, 'Save file')
  const path = `${outputDir}/keys.zip`
  await (await downloading).saveAs(path)

  await page.goto(`${to.url}/-/enter?to=${encodeURIComponent('/-/themes')}`)
  await press(page, 'open the theme file')
  await expect(page.getByRole('heading', { name: 'Open a theme file' })).toBeVisible()
  await type(page, 'Name', 'Cliff')
  const choosing = page.waitForEvent('filechooser')
  await press(page, 'Theme file')
  await (await choosing).setFiles({ name: 'keys.theme.zip', mimeType: 'application/zip', buffer: await readFile(path) })
  await press(page, 'Open theme')
  await expect(page.getByRole('heading', { name: 'Cliff', level: 1 })).toBeVisible()
  await press(page, 'Publish…')
  await expect(page.getByRole('heading', { name: 'Publish Cliff' })).toBeVisible()
  await press(page, 'Publish')
  const cliff = async () => (await app.core.themes.list(to.ada, to.id)).themes.find(({ name }) => name === 'Cliff')
  await expect(page.getByRole('heading', { name: 'Versions of Cliff' })).toBeVisible()
  expect((await cliff())?.css).toBe(true)
  await app.write('ada', 'keys-to', 'tide', 'High at noon.', { title: 'Tide', theme: (await cliff())!.id })
  await page.goto(`${to.url}/tide`)
  await expect(page.locator('.ws-name')).toHaveCSS('color', 'rgb(200, 0, 0)')
  await expect(page.locator('.ws-sheet')).toHaveCSS('background-image', /sea-2\.png/)
})
