import { type App, checkScreen, expect, type Page, test } from './app.ts'

async function wiki(app: App, address: string) {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'open' })
  await app.core.elements.add(ada, id, { from: 'card', label: 'Card' })
  const publish = async (name: string, more: { code?: string; css?: string }) => {
    const { element } = await app.core.elements.edit(ada, id, name)
    await app.core.elements.publish(ada, id, name, { ...element, ...more, base: element.versionId, note: '' })
  }
  await publish('card', { css: 'p { color: rgb(200 0 0) }\n.ws-infobox { rotate: 1deg }\n' })
  return { ada, id, url: app.wiki(address), publish }
}
const color = (page: Page, selector: string) => page.locator(selector).first().evaluate((element) => getComputedStyle(element).color)
const RED = 'rgb(200, 0, 0)'
const MARA = ':::card{name="Mara Lind" side="Villain" link="tide"}\nKeeper of the light.\n:::\n'

for (const javaScript of [true, false]) {
  test(`a page shows an element ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, person }) => {
    const address = `own${Number(javaScript)}`
    const { ada, id, url, publish } = await wiki(app, address)
    await app.write('ada', address, 'tide', 'High at noon.', { title: 'Tide' })
    await app.write('ada', address, 'mara', `${MARA}\nAfter it.\n`, { title: 'Mara' })
    const page = await person('bea', { javaScript })
    await page.goto(`${url}/-/enter?to=/mara`)
    await expect(page.locator('.ws-own-card')).toContainText('Keeper of the light.')
    await expect(page.locator('.ws-own-card .ws-infobox')).toContainText('Side: Villain')
    await expect(page.locator('.ws-own-card').getByRole('link', { name: 'More about Mara Lind' })).toHaveAttribute('href', '/tide')
    expect(await color(page, '.ws-own-card p')).toBe(RED)
    // What is around the element stays as it is.
    expect(await page.getByText('After it.').evaluate((element) => getComputedStyle(element).color)).not.toBe(RED)
    if (javaScript) await checkScreen(page, 'page with an element')

    // A new version reaches the page at once.
    await publish('card', { css: '', code: '[name]!\n\n[content]\n' })
    await page.reload()
    await expect(page.locator('.ws-own-card')).toContainText('Mara Lind!')
    expect(await color(page, '.ws-own-card p')).not.toBe(RED)

    await app.core.elements.remove(ada, id, 'card')
    await page.reload()
    const notice = page.getByRole('note')
    await expect(notice).toContainText('This wiki has no element called "card".')
    await expect(notice).toContainText('name: Mara Lind')
    await expect(notice).toContainText('Keeper of the light.')
    if (javaScript) await checkScreen(page, 'page with an element that is gone')
  })
}

test('style sheets of elements come and go with pages', async ({ app, browser }) => {
  const { ada, id, url } = await wiki(app, 'own-sheets')
  await app.write('ada', 'own-sheets', 'mara', `[Calm](/calm)\n\n${MARA}`, { title: 'Mara' })
  await app.write('ada', 'own-sheets', 'calm', '[Mara](/mara)', { title: 'Calm' })
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('console', (message) => { if (message.type() === 'error' && !message.text().startsWith('Viewport argument')) errors.push(message.text()) })
  await page.goto(`${url}/calm`)
  await page.getByRole('link', { name: 'Mara' }).click()
  await expect.poll(() => color(page, '.ws-own-card p')).toBe(RED)
  await expect(page.locator('link.element-css')).toHaveCount(1)
  const [sheet] = await page.locator('link.element-css').all()
  const answer = await app.send(new URL((await sheet!.getAttribute('href'))!, url).href)
  expect(answer.headers['cache-control']).toContain('immutable')
  await page.getByRole('link', { name: 'Calm' }).click()
  await expect(page.locator('link.element-css')).toHaveCount(0)

  // The theme wins over an element.
  const theme = (await app.core.themes.list(ada, id)).themes[0]!
  await app.core.themes.publish(ada, id, theme.id, { values: {}, css: '.ws-page p { color: rgb(0 0 200) }', base: theme.versionId, note: '' })
  await page.goto(`${url}/mara`)
  await expect.poll(() => color(page, '.ws-own-card p')).toBe('rgb(0, 0, 200)')
  await page.waitForTimeout(300)
  expect(await color(page, '.ws-own-card p')).toBe('rgb(0, 0, 200)')
  expect(errors).toEqual([])
  await page.close()
})

test('the looks of elements can be switched off', async ({ app, browser }) => {
  const { id, url } = await wiki(app, 'own-off')
  await app.write('ada', 'own-off', 'mara', MARA, { title: 'Mara' })
  const page = await browser.newPage()
  await page.goto(`${url}/mara`)
  expect(await color(page, '.ws-own-card p')).toBe(RED)
  // A reader does it for themselves, although the theme has nothing to switch off.
  await page.getByRole('banner').getByRole('button', { name: 'Show without its theme' }).click()
  await expect.poll(() => color(page, '.ws-own-card p')).not.toBe(RED)
  await page.getByRole('banner').getByRole('button', { name: 'Show its theme' }).click()
  await expect.poll(() => color(page, '.ws-own-card p')).toBe(RED)
  // An operator does it for everyone.
  await app.operator('chief')
  await app.actor('chief')
  await app.operator('chief')
  await app.core.operator.switchCssOff(await app.actor('chief'), id, 'x')
  await page.reload()
  expect(await color(page, '.ws-own-card p')).not.toBe(RED)
  await expect(page.locator('link.element-css')).toHaveCount(0)
  await page.close()
})
