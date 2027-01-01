import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type App, checkScreen, expect, type Page, test } from './app.ts'

const TOUR = readFileSync(join(import.meta.dirname, '../../../examples/tour.md'), 'utf8')

async function wiki(app: App, address: string, preset: 'members' | 'private' = 'members', name = 'Harrow Skerry'): Promise<string> {
  await app.core.wikis.create(await app.actor('ada'), { name, address, preset })
  return app.wiki(address)
}

/** Collects everything the browser complains about. */
function complaints(page: Page): string[] {
  const found: string[] = []
  page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') found.push(message.text()) })
  page.on('pageerror', (error) => found.push(String(error)))
  return found
}

test('a page shows every element under the security policy', async ({ page, app }) => {
  const url = await wiki(app, 'tour')
  await app.write('ada', 'tour', 'tour', TOUR, { title: 'Harrow Skerry', tags: ['islands', 'tides'] })
  await app.write('ada', 'tour', 'causeway-rules', ':::box{color="#123456" border="thick"}\nMind the posts.\n:::', { title: 'Causeway rules' })
  const found = complaints(page)
  expect((await page.goto(`${url}/tour`))!.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: 'Harrow Skerry' })).toBeVisible()
  await expect(page).toHaveTitle('Harrow Skerry – Harrow Skerry')
  for (const selector of ['.ws-infobox', '.ws-toc', '.ws-box', '.ws-table table', '.ws-columns', '.ws-tabs', '.ws-collapsible', '.ws-gallery', '.ws-code', '.ws-notes', 'blockquote', 'hr', 'ol li ul']) {
    expect(await page.locator(`.ws-page ${selector}`).count(), selector).toBeGreaterThan(0)
  }
  // The width comes from a rule made for this page.
  const [column, columns] = await page.evaluate(() => ['.ws-column', '.ws-columns'].map((name) => document.querySelector(name)!.getBoundingClientRect().width)) as [number, number]
  expect(column / columns).toBeGreaterThan(0.5)
  await expect(page.getByRole('link', { name: 'mainland harbour (page does not exist yet)' })).toBeVisible()
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /^Harrow Skerry is an invented island/)
  await expect(page.getByRole('contentinfo').or(page.getByRole('main')).getByRole('link', { name: 'islands' })).toBeVisible()
  await checkScreen(page, 'tour')

  // Following a link replaces the rules of the last page.
  await page.goto(`${url}/tour`)
  await page.getByRole('link', { name: 'causeway rules' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Causeway rules' })).toBeVisible()
  await expect(page.locator('.ws-box')).toHaveCSS('border-color', 'rgb(18, 52, 86)')
  await page.reload()
  await expect(page.locator('.ws-box')).toHaveCSS('border-color', 'rgb(18, 52, 86)')
  expect(found).toEqual([])
})

test('every spelling leads to one address', async ({ page, app }) => {
  const url = await wiki(app, 'spell')
  await app.write('ada', 'spell', 'guide:côte-sauvage', 'x', { title: 'Coast' })
  for (const path of ['Guide:Côte Sauvage', 'guide:co\u0302te_sauvage', 'GUIDE:CÔTE-SAUVAGE', '%47uide:c%C3%B4te%20sauvage']) {
    const answer = await app.send(`${url}/${path.includes('%') ? path : encodeURI(path)}`)
    expect([answer.status, answer.headers.location], path).toEqual([308, `/${encodeURI('guide:côte-sauvage')}`])
  }
  expect((await app.send(`${url}/home?from=x`)).headers.location).toBe('/?from=x')
  await page.goto(`${url}/${encodeURI('guide:côte-sauvage')}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Coast' })).toBeVisible()
  expect((await app.send(`${url}/a:b:c`)).status).toBe(404)
  expect((await app.send(`${url}/%ff`)).status).toBe(400)

  const ada = await app.actor('ada')
  const { id } = (await app.core.wikis.find('spell'))!
  const found = await app.core.pages.find(ada, id, { category: 'guide', name: 'côte-sauvage' })
  if (found.kind === 'page') await app.core.pages.rename(ada, found.page.id, { to: { category: '', name: 'coast' }, keepRedirect: true, summary: '' })
  const old = await app.send(`${url}/${encodeURI('guide:côte-sauvage')}`)
  expect([old.status, old.headers.location]).toEqual([302, '/coast'])
})

test('hidden and missing pages give the same answer', async ({ page, app, person }) => {
  const url = await wiki(app, 'veil')
  const pageId = await app.write('ada', 'veil', 'plans', 'Buy the lighthouse.', { title: 'Secret plans' })
  await app.core.pages.setAccess(await app.actor('ada'), pageId, {}, { view: 'admin' })
  await app.write('ada', 'veil', 'open', '[one](/plans) [two](/gone)')
  const answers = await Promise.all(['plans', 'glans'].map((path) => app.send(`${url}/${path}`)))
  expect(answers.map(({ status }) => status)).toEqual([404, 404])
  const clean = (text: string) => text.replaceAll(/[pg]lans/g, 'X').replaceAll(/nonce[-="]+[^"' ]+/g, '').replaceAll(/__sveltekit_\w+/g, '')
  expect(clean(answers[0]!.body)).toBe(clean(answers[1]!.body))
  await page.goto(`${url}/open`)
  await expect(page.getByRole('link', { name: '(page does not exist yet)' })).toHaveCount(2)

  await page.goto(`${url}/glans`)
  await expect(page.getByRole('heading', { name: 'There is no page at this address yet' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Create this page' })).toBeHidden()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Harrow Skerry' })).toBeVisible()
  await checkScreen(page, 'missing page')
  const ada = await person('ada')
  await ada.goto(`${url}/-/enter?to=/glans`)
  await expect(ada.getByRole('link', { name: 'Create this page' })).toHaveAttribute('href', '/-/edit/glans')
  await ada.goto(`${url}/plans`)
  await expect(ada.getByRole('heading', { name: 'Secret plans' })).toBeVisible()
})

test('tabs work with the keyboard and open for links', async ({ page, app }) => {
  const url = await wiki(app, 'tabs')
  await app.write('ada', 'tabs', 'tabs', '[To the deep](#deep)\n\n::::tabs\n:::tab{title="First"}\none\n:::\n\n:::tab{title="Second"}\n## Deep\n\ntwo\n:::\n::::\n\n:::collapsible{title="More"}\n## Hidden\n\nthree\n:::')
  await page.goto(`${url}/tabs`)
  const [first, second] = ['First', 'Second'].map((name) => page.getByRole('tab', { name })) as [ReturnType<Page['getByRole']>, ReturnType<Page['getByRole']>]
  await expect(first).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('two')).toBeHidden()
  await first.focus()
  await page.keyboard.press('ArrowRight')
  await expect(second).toBeFocused()
  await expect(second).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('one', { exact: true })).toBeHidden()
  await expect(page.getByRole('tabpanel', { name: 'Second' })).toContainText('two')
  await checkScreen(page, 'tabs')
  await page.keyboard.press('Home')
  await expect(first).toBeFocused()
  await page.getByRole('link', { name: 'To the deep' }).click()
  await expect(page.getByRole('heading', { name: 'Deep' })).toBeVisible()
  await page.goto(`${url}/tabs#s-hidden`)
  await expect(page.getByRole('heading', { name: 'Hidden' })).toBeVisible()
  await page.emulateMedia({ media: 'print' })
  for (const text of ['one', 'two']) await expect(page.getByText(text, { exact: true })).toBeVisible()
})

test('pages can be read without JavaScript', async ({ app, browser }) => {
  const url = await wiki(app, 'plain')
  await app.write('ada', 'plain', 'tabs', '::::tabs\n:::tab{title="First"}\none\n:::\n\n:::tab{title="Second"}\ntwo\n:::\n::::')
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage()
  await page.goto(`${url}/tabs`)
  for (const text of ['First', 'one', 'Second', 'two']) await expect(page.getByText(text, { exact: true })).toBeVisible()
  await page.context().close()
})

test('a private wiki shows only what is open', async ({ page, app }) => {
  const url = await wiki(app, 'hush', 'private', 'Unlisted Harbour')
  const pageId = await app.write('ada', 'hush', 'leaflet', 'Come by boat. [Start](/) [Next](/leaflet)', { title: 'Leaflet' })
  await app.core.pages.setAccess(await app.actor('ada'), pageId, {}, { view: 'visitor' })
  await page.goto(url)
  await expect(page.getByRole('heading', { name: 'This wiki is private' })).toBeVisible()
  expect(await page.content()).not.toContain('Unlisted Harbour')
  for (const path of ['leaflets', '-/pages', '-/tags', '-/tags/x']) {
    const { status, body } = await app.send(`${url}/${path}`)
    expect([status, body.includes('This wiki is private'), body.includes('Unlisted')], path).toEqual([403, true, false])
  }
  expect((await page.goto(`${url}/leaflet`))!.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: 'Leaflet' })).toBeVisible()
  await expect(page.getByRole('banner').getByRole('link', { name: 'hush.wikistead.localhost' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Wiki', exact: true })).toBeHidden()
  await expect(page.getByRole('link', { name: '(page does not exist yet)' })).toHaveCount(1)
  expect(await page.content()).not.toContain('Unlisted Harbour')
  await checkScreen(page, 'open page of a private wiki')
})

test('lists of pages and tags', async ({ page, app }) => {
  const url = await wiki(app, 'lists')
  for (let index = 10; index < 63; index++) await app.write('ada', 'lists', `lock:number-${index}`, 'x', { title: `Lock ${index}`, tags: index % 2 ? ['odd'] : [] })
  await page.goto(url)
  await page.getByRole('navigation', { name: 'Wiki', exact: true }).getByRole('link', { name: 'Pages' }).click()
  await expect(page.getByRole('link', { name: 'How to write here' })).toBeVisible()
  await page.getByRole('link', { name: 'lock 53', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Lock 10' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'How to write here' })).toBeHidden()
  await checkScreen(page, 'all pages')
  await page.getByRole('link', { name: 'More pages' }).click()
  await expect(page.getByRole('link', { name: 'Lock 62' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Lock 10' })).toBeHidden()
  await page.getByRole('link', { name: 'Tags' }).click()
  await checkScreen(page, 'tags')
  await page.getByRole('link', { name: 'odd 26' }).click()
  await expect(page.getByRole('heading', { name: 'Pages tagged odd' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Lock 11' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Lock 12' })).toBeHidden()
  await checkScreen(page, 'pages with a tag')
})
