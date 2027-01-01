import { checkScreen, expect, test } from './app.ts'

const USUAL = [/^Pages$/, /^Recent changes$/, /^Members$/]

for (const javaScript of [true, false]) {
  test(`an admin fills the menu ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, person }) => {
    const address = `menu${Number(javaScript)}`
    const ada = await app.actor('ada')
    const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'open' })
    const url = app.wiki(address)
    const page = await person('ada', { javaScript })
    await page.goto(`${url}/-/enter?to=${encodeURIComponent('/-/settings')}`)
    await page.getByRole('link', { name: 'Menu', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Menu')
    const line = (number: number) => page.getByRole('group', { name: `Line ${number}`, exact: true })
    await expect(line(3).getByLabel('Name')).toHaveValue('Members')
    if (javaScript) await checkScreen(page, 'menu screen')

    await line(3).getByRole('button', { name: 'Remove' }).click()
    await expect(line(3)).toHaveCount(0)
    await page.getByRole('button', { name: 'Add a group' }).click()
    await line(3).getByLabel('Name').fill('Ports')
    await line(3).getByRole('button', { name: 'Add a link to this group' }).click()
    await line(4).getByLabel('Name').fill('North')
    await line(4).getByLabel('Leads to').fill('javascript:alert(1)')
    await page.getByRole('button', { name: 'Save menu' }).last().click()
    await expect(page.getByText('"North" needs the address of a page')).toBeVisible()
    await expect(line(3).getByLabel('Name')).toHaveValue('Ports')
    await line(4).getByLabel('Leads to').fill('Port: North Quay')
    await page.getByRole('button', { name: 'Add a link', exact: true }).click()
    await line(5).getByLabel('Name').fill('Weather')
    await line(5).getByLabel('Leads to').fill('https://weather.example/skerry')
    await line(5).getByRole('button', { name: 'Put into "Ports"' }).click()
    await line(5).getByRole('button', { name: 'Move up' }).click()
    await expect(line(4).getByLabel('Name')).toHaveValue('Weather')
    await line(2).getByRole('button', { name: 'Move up' }).click()
    await page.getByRole('button', { name: 'Save menu' }).last().click()
    await expect(page.getByText('Menu saved.')).toBeVisible()
    expect((await app.core.menu.read(ada, id)).entries).toEqual([
      { label: 'Recent changes', to: '/-/changes' }, { label: 'Pages', to: '/-/pages' },
      { label: 'Ports', links: [{ label: 'Weather', to: 'https://weather.example/skerry' }, { label: 'North', to: 'port:north-quay' }] },
    ])

    await page.goto(url)
    const menu = page.getByRole('navigation', { name: 'Wiki', exact: true })
    await menu.getByText('Ports', { exact: true }).click()
    await expect(menu.getByRole('link', { name: 'Weather' })).toHaveAttribute('href', 'https://weather.example/skerry')
    await menu.getByRole('link', { name: 'North' }).click()
    await page.waitForURL(`${url}/port:north-quay`)

    await page.goto(`${url}/-/menu`)
    await page.getByRole('button', { name: 'Use the usual menu' }).click()
    await expect(page.getByText('Menu saved.')).toBeVisible()
    await page.goto(url)
    await expect(menu.getByRole('link')).toHaveText(USUAL)
  })
}

test('two admins do not overwrite each other', async ({ app, person }) => {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Skerry', address: 'menu-twice', preset: 'open' })
  const page = await person('ada')
  await page.goto(`${app.wiki('menu-twice')}/-/enter?to=${encodeURIComponent('/-/menu')}`)
  await page.getByRole('group', { name: 'Line 1', exact: true }).getByLabel('Name').fill('Everything')
  await app.core.menu.save(ada, id, [{ label: 'Tides', to: 'tides' }], 1)
  await page.getByRole('button', { name: 'Save menu' }).last().click()
  await expect(page.getByRole('alert')).toContainText('Someone else changed the menu')
  await expect(page.getByRole('region', { name: 'Now saved' })).toContainText('Tides')
  await page.getByRole('button', { name: 'Save menu' }).last().click()
  await expect(page.getByText('Menu saved.')).toBeVisible()
  expect((await app.core.menu.read(ada, id)).entries[0]).toEqual({ label: 'Everything', to: '/-/pages' })
})

test('on a phone the menu opens with a button and closes with Escape', async ({ app, page }) => {
  await app.core.wikis.create(await app.actor('ada'), { name: 'Harrow Skerry', address: 'pocket', preset: 'open' })
  await page.setViewportSize({ width: 320, height: 600 })
  await page.goto(app.wiki('pocket'))
  const menu = page.getByRole('navigation', { name: 'Wiki', exact: true })
  await expect(menu.getByRole('link', { name: 'Pages' })).toBeHidden()
  await menu.getByText('Menu', { exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(menu.getByRole('link', { name: 'Pages' })).toBeVisible()
  await checkScreen(page, 'open menu')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Escape')
  await expect(menu.getByRole('link', { name: 'Pages' })).toBeHidden()
  await expect(menu.locator('summary', { hasText: 'Menu' })).toBeFocused()
})
