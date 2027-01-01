import { checkScreen, ensureAccount, expect, PASSWORD, test } from './app.ts'

const PATHS = ['', '/reports', '/wikis', '/accounts', '/log']

test('operator screens do not exist for others', async ({ app, person, page }) => {
  const other = await person('otto')
  for (const path of PATHS) {
    for (const someone of [page, other]) expect((await someone.goto(`${app.url}/-/operator${path}`))?.status(), path).toBe(404)
  }
  const cookie = (await other.context().cookies()).map(({ name, value }) => `${name}=${value}`).join('; ')
  for (const action of ['?/approve', '/reports?/settle', '/wikis?/suspend', '/wikis?/resume', '/accounts?/suspend', '/accounts?/resume']) {
    const { status } = await app.send(`${app.url}/-/operator${action}`, { method: 'POST', headers: { cookie, origin: app.url, 'content-type': 'application/x-www-form-urlencoded' }, body: 'reason=x' })
    expect(status, action).toBe(404)
  }
})

for (const javaScript of [true, false]) {
  test(`an operator suspends a reported wiki and an account ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, person, page: visitor }) => {
    const [address, name, founder, chief] = javaScript ? ['operated', 'Harrow', 'oda', 'odin'] as const : ['operated-plain', 'Lundy', 'olaf', 'omar'] as const
    const { id } = await app.core.wikis.create(await app.actor(founder), { name, address, preset: 'open' })
    await app.write(founder, address, 'tides', 'High water.')
    await app.core.reports.send(null, id, { about: 'wiki', text: `${name} copies ours.`, ip: '10.1.1.1' })
    const theirs = await person(founder)
    await ensureAccount(app, chief)
    await app.operator(chief)
    const page = await person(chief, { javaScript })
    await page.getByRole('link', { name: 'Operator', exact: true }).click()
    await page.getByRole('navigation', { name: 'Operator' }).getByRole('link', { name: 'Reports' }).click()
    await expect(page.getByText(`${name} copies ours.`)).toBeVisible()
    if (javaScript) await checkScreen(page, 'operator-reports')
    await page.getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { name: 'Suspend this wiki' })).toBeVisible()
    if (javaScript) await checkScreen(page, 'operator-wiki')
    await page.getByLabel('Reason', { exact: true }).fill('Copied from elsewhere')
    await page.getByRole('button', { name: 'Suspend wiki' }).click()
    await expect(page.getByText('Reason: Copied from elsewhere')).toBeVisible()
    if (javaScript) await checkScreen(page, 'operator-wiki-suspended')

    for (const path of ['/', '/tides', '/-/changes', '/-/join', '/-/report', '/-/upload', '/nothing']) {
      expect((await visitor.goto(app.wiki(address) + path))?.status(), path).toBe(403)
      await expect(visitor.getByRole('heading', { name: 'This wiki is suspended' })).toBeVisible()
      await expect(visitor.getByText('Copied from elsewhere')).toHaveCount(0)
    }
    await theirs.goto(`${app.wiki(address)}/-/enter?to=%2F`)
    await expect(theirs.getByText('Reason: Copied from elsewhere')).toBeVisible()
    await page.getByRole('button', { name: 'Lift the suspension' }).click()
    await expect(page.getByRole('button', { name: 'Suspend wiki' })).toBeVisible()
    expect((await visitor.goto(`${app.wiki(address)}/tides`))?.status()).toBe(200)

    await page.getByRole('link', { name: founder }).first().click()
    await expect(page.getByText('These wikis have no other owner')).toBeVisible()
    if (javaScript) await checkScreen(page, 'operator-account')
    await page.getByLabel('Reason').fill('Threats')
    await page.getByRole('button', { name: 'Suspend account' }).click()
    await expect(page.getByText('Reason: Threats')).toBeVisible()
    await theirs.goto(app.url)
    await expect(theirs.getByRole('banner').getByRole('link', { name: founder })).toHaveCount(0)
    await theirs.goto(`${app.url}/-/sign-in`)
    await theirs.getByLabel('Username or email address').fill(founder)
    await theirs.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await theirs.getByRole('main').getByRole('button', { name: 'Sign in' }).click()
    await expect(theirs.getByText('This account is suspended. Reason: Threats')).toBeVisible()
    await page.getByRole('button', { name: 'Lift the suspension' }).click()
    await expect(page.getByRole('button', { name: 'Suspend account' })).toBeVisible()

    await page.getByRole('navigation', { name: 'Operator' }).getByRole('link', { name: 'Log' }).click()
    for (const text of [`suspended the wiki ${name} at ${address}: Copied from elsewhere`, `lifted the suspension of the wiki ${name} at ${address}`, `suspended the account of ${founder}: Threats`, `lifted the suspension of ${founder}`]) {
      await expect(page.getByText(text)).toBeVisible()
    }
    if (javaScript) await checkScreen(page, 'operator-log')
    await page.goto(`${app.url}/-/operator/accounts?name=nobody-here`)
    await expect(page.getByText('There is no account with this name or address.')).toBeVisible()
  })
}
