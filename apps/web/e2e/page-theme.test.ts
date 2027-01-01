import { type App, checkScreen, expect, type Page, test } from './app.ts'

async function wiki(app: App, address: string) {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'members' })
  const { accountId } = await app.actor('bea')
  await app.sql`insert into members (wiki_id, account_id, role) values (${id}, ${accountId}, 'member')`
  const add = (from: string, name: string) => app.core.themes.add(ada, id, { from, name })
  return { ada, id, url: app.wiki(address), night: await add('night', 'Night shift'), harbour: await add('harbour', 'Harbour') }
}
const open = (page: Page, url: string, path: string) => page.goto(`${url}/-/enter?to=${encodeURIComponent(path)}`)

for (const javaScript of [true, false]) {
  test(`an author chooses a theme for a page ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, person }) => {
    const name = `choose${Number(javaScript)}`
    const { url, ada, id, night } = await wiki(app, name)
    await app.write('ada', name, 'tides', 'High at noon.', { title: 'Tides' })
    const page = await person('bea', { javaScript })
    await open(page, url, '/-/edit/tides')
    await expect(page.locator('summary', { hasText: 'Theme' })).toContainText('Same as the wiki')
    await page.locator('summary', { hasText: 'Theme' }).click()
    await expect(page.getByRole('radio', { name: 'Same as the wiki' })).toBeChecked()
    if (javaScript) await checkScreen(page, 'editor with the list of themes')
    await page.getByRole('radio', { name: 'Night shift' }).check()
    await page.getByRole('button', { name: 'Preview' }).click()
    if (javaScript) await page.getByRole('button', { name: 'Back to writing' }).click()
    await page.getByRole('button', { name: 'Save' }).click()
    await page.waitForURL(`${url}/tides`)
    await page.goto(`${url}/-/compare/tides?from=1&to=2`)
    await expect(page.getByText('Theme: Night shift, was none of its own')).toBeVisible()

    // An admin keeps it for admins. Who edits the page can leave it there.
    await app.core.themes.change(ada, id, night, { adminsOnly: true })
    await page.goto(`${url}/-/edit/tides`)
    await expect(page.locator('summary', { hasText: 'Theme' })).toContainText('Night shift')
    await page.getByLabel('Tags').fill('sea')
    await page.getByRole('button', { name: 'Save' }).click()
    await page.waitForURL(`${url}/tides`)
    const found = await app.core.pages.find(null, id, { category: '', name: 'tides' })
    expect(found.kind === 'page' && found.page).toMatchObject({ revision: 3, theme: night })
  })
}

test('two people who choose different themes are asked which one to keep', async ({ app, person }) => {
  const { url, id, night, harbour } = await wiki(app, 'two-themes')
  await app.write('ada', 'two-themes', 'tides', 'High at noon.', { title: 'Tides' })
  const page = await person('bea')
  await open(page, url, '/-/edit/tides')
  await page.locator('summary', { hasText: 'Theme' }).click()
  await page.getByRole('radio', { name: 'Night shift' }).check()
  await app.write('ada', 'two-themes', 'tides', 'High at noon.', { title: 'Tides', theme: harbour })
  await page.getByRole('button', { name: 'Save' }).click()
  const choice = page.getByRole('group', { name: 'Theme' })
  await expect(choice).toContainText('Night shift')
  await expect(choice).toContainText('Harbour')
  await choice.getByRole('radio', { name: 'Keep mine' }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`${url}/tides`)
  const found = await app.core.pages.find(null, id, { category: '', name: 'tides' })
  expect(found.kind === 'page' && found.page.theme).toBe(night)
})
