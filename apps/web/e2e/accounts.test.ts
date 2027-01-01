import { type App, checkScreen, createWiki, ensureAccount, expect, PASSWORD, type Page, signIn, startApp, test } from './app.ts'

async function signUp(page: Page, app: App, username: string, start = `${app.url}/-/sign-up`): Promise<void> {
  await page.goto(start)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Email address').fill(`${username}@example.org`)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('banner').getByRole('link', { name: username })).toBeVisible()
}

for (const javaScriptEnabled of [true, false]) {
  const suffix = javaScriptEnabled ? 'js' : 'plain'
  test.describe(javaScriptEnabled ? 'with JavaScript' : 'without JavaScript', () => {
    test.use({ javaScriptEnabled })

    test('sign up, confirm, sign out, sign in', async ({ page, app }) => {
      const username = `ana-${suffix}`
      await signUp(page, app, username)
      await expect(page.getByText('Confirm your email address to take part')).toBeVisible()

      const first = await app.link(`${username}@example.org`)
      await page.getByRole('button', { name: 'Send the mail again' }).click()
      await expect(page.getByText('We sent the mail again')).toBeVisible()
      const link = await app.link(`${username}@example.org`)

      // Mail programs open links in advance. That uses nothing up.
      for (let time = 0; time < 3; time++) expect((await app.send(link)).status).toBe(200)
      await page.goto(link)
      await page.getByRole('button', { name: 'Confirm address' }).click()
      await expect(page.getByText('Your email address is confirmed.')).toBeVisible()
      await expect(page.getByText('to take part')).toBeHidden()

      await page.goto(first)
      await page.getByRole('button', { name: 'Confirm address' }).click()
      await expect(page.getByRole('alert')).toBeVisible()

      await page.getByRole('button', { name: 'Sign out of all wikis' }).click()
      await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
      await page.goto(`${app.url}/-/account`)
      await signInHere(page, username)
      await expect(page).toHaveURL(`${app.url}/-/account`)
    })

    test('a new password signs out every browser', async ({ page, app, person }) => {
      const username = `ben-${suffix}`
      const other = await person(username)
      await page.goto(`${app.url}/-/forgot`)
      await page.getByLabel('Email address').fill(`${username}@example.org`)
      await page.getByRole('button', { name: 'Send me a link' }).click()
      await expect(page.getByText('a mail with a link is on its way')).toBeVisible()
      const link = await app.link(`${username}@example.org`)
      await app.send(link)
      await page.goto(link)
      await page.getByLabel('New password').fill('another quiet harbour')
      await page.getByRole('button', { name: 'Save password' }).click()
      await expect(page.getByText('Your password is changed')).toBeVisible()
      await other.reload()
      await expect(other.getByRole('banner').getByRole('link', { name: username })).toBeHidden()
      await signInHere(page, username, PASSWORD)
      await expect(page.getByRole('alert')).toBeVisible()
      await expect(page.getByLabel('Username or email address')).toHaveValue(username)
      await signIn(page, app, username, 'another quiet harbour')
      await page.goto(link)
      await page.getByLabel('New password').fill('a third quiet harbour')
      await page.getByRole('button', { name: 'Save password' }).click()
      await expect(page.getByRole('link', { name: 'Ask for a new link' })).toBeVisible()
    })

    test('sign in from a wiki and return to the same page', async ({ page, app, person }) => {
      const address = `return-${suffix}`
      await createWiki(await person(`cleo-${suffix}`), app, address)
      await ensureAccount(app, `dana-${suffix}`)
      await page.goto(`${app.wiki(address)}/-/members?search=cleo`)
      await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click()
      await signInHere(page, `dana-${suffix}`)
      await expect(page).toHaveURL(`${app.wiki(address)}/-/members?search=cleo`)
      await expect(page.getByRole('banner').getByRole('link', { name: `dana-${suffix}` })).toBeVisible()
      // Signing out here ends the session everywhere.
      await page.getByRole('button', { name: 'Sign out of all wikis' }).click()
      await page.goto(app.url)
      await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
    })
  })
}

async function signInHere(page: Page, username: string, password = PASSWORD): Promise<void> {
  await page.getByLabel('Username or email address').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click()
}

test('a code made for someone else signs nobody in', async ({ page, app, person }) => {
  const attacker = await person('mallory')
  await createWiki(attacker, app, 'handoff')
  // The attacker gets a code for their own account and sends the link on instead of using it.
  const state = 's'.repeat(43)
  const cookie = (await attacker.context().cookies(app.url)).map(({ name, value }) => `${name}=${value}`).join('; ')
  const link = String((await app.send(`${app.url}/-/authorize?wiki=handoff&state=${state}&to=/`, { headers: { cookie } })).headers.location)
  expect(link).toContain(`${app.wiki('handoff')}/-/session?code=`)

  // Once with a browser that never began to sign in, once with one that did.
  await page.goto(link)
  await expect(page.getByRole('banner').getByRole('link', { name: 'mallory' })).toBeHidden()
  await page.goto(`${app.wiki('handoff')}/-/enter?to=/`)
  await page.goto(link)
  await page.goto(app.wiki('handoff'))
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()
})

test('signing in never leads to another site', async ({ page, app }) => {
  await ensureAccount(app, 'erin')
  for (const next of ['https://evil.example/', '//evil.example', '/\\evil.example', '/%09/evil.example']) {
    await page.context().clearCookies()
    await page.goto(`${app.url}/-/sign-in?next=${encodeURIComponent(next)}`)
    await signInHere(page, 'erin')
    await expect(page.getByRole('banner').getByRole('link', { name: 'erin' })).toBeVisible()
    expect(new URL(page.url()).origin, next).toBe(app.url)
  }
})

test('the session cookie stays out of reach', async ({ app, person }) => {
  const page = await person('faye')
  const cookies = await page.context().cookies()
  expect(cookies).toHaveLength(1)
  expect(cookies[0]).toMatchObject({ name: 'session', httpOnly: true, sameSite: 'Lax', domain: 'wikistead.localhost', path: '/' })
})

test('mistakes keep what was typed and name the field', async ({ page, app }) => {
  await ensureAccount(app, 'gabe')
  await page.goto(`${app.url}/-/sign-up`)
  await page.getByLabel('Username').fill('gabe')
  await page.getByLabel('Email address').fill('gabe-two@example.org')
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByLabel('Username')).toBeFocused()
  await expect(page.getByLabel('Username')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByLabel('Email address')).toHaveValue('gabe-two@example.org')
  await page.getByRole('button', { name: 'Show password' }).click()
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text')
})

test('changing the password and signing out other devices', async ({ app, person }) => {
  const page = await person('hana')
  const other = await person('hana')
  await page.goto(`${app.url}/-/account`)
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await page.getByRole('button', { name: 'Sign out the other devices' }).click()
  await expect(page.getByText('Every other device is signed out')).toBeVisible()
  await other.reload()
  await expect(other.getByRole('link', { name: 'Sign in' })).toBeVisible()

  await page.getByLabel('Current password').fill('wrong password')
  await page.getByLabel('New password').fill('another quiet harbour')
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByLabel('Current password')).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('Current password').fill(PASSWORD)
  await page.getByLabel('New password').fill('another quiet harbour')
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByText('Your password is changed')).toBeVisible()

  await page.getByLabel('New email address').fill('hana-new@example.org')
  await page.getByLabel('Your password').fill('another quiet harbour')
  await page.getByRole('button', { name: 'Change address' }).click()
  await expect(page.getByText('The address changes once you open it')).toBeVisible()
  await checkScreen(page, 'account')
  await page.goto(await app.link('hana-new@example.org'))
  await page.getByRole('button', { name: 'Confirm address' }).click()
  await expect(page.getByText('hana-new@example.org')).toBeVisible()
})

test('an account survives when no mail can be sent', async ({ page }) => {
  const app = await startApp({ SMTP_URL: 'smtp://127.0.0.1:1' })
  try {
    await signUp(page, app, 'iris')
    await expect(page.getByRole('alert')).toContainText('the mail could not be sent')
    await checkScreen(page, 'mail failed')
    await page.getByRole('button', { name: 'Send the mail again' }).click()
    await expect(page.getByRole('alert')).toContainText('could not be sent')
  } finally {
    await app.close()
  }
})

test('account screens are accessible and fit small phones', async ({ page, app }) => {
  for (const path of ['/-/sign-in', '/-/sign-up', '/-/forgot', '/-/verify?token=x', '/-/reset?token=x', '/-/invitation?token=x', '/-/nothing']) {
    await page.goto(app.url + path)
    await checkScreen(page, path)
  }
})

test('signing in on a wiki after a long wait leads on', async ({ page, app, person }) => {
  await createWiki(await person('lars'), app, 'slow-door')
  await ensureAccount(app, 'mona')
  await page.goto(`${app.wiki('slow-door')}/-/enter?to=/-/members`)
  await page.context().clearCookies()
  await signInHere(page, 'mona')
  await expect(page.getByRole('heading', { name: 'Signing in took too long' })).toBeVisible()
  await checkScreen(page, 'signing in took too long')
  await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click()
  await expect(page.getByRole('banner').getByRole('link', { name: 'mona' })).toBeVisible()
  await expect(page).toHaveURL(`${app.wiki('slow-door')}/`)
})

test('the session cookie outlives the session, which the server ends', async ({ page, app }) => {
  await ensureAccount(app, 'nils')
  await signIn(page, app, 'nils')
  const [cookie] = await page.context().cookies(app.url)
  expect(cookie!.expires - Date.now() / 1000).toBeGreaterThan(300 * 24 * 60 * 60)
})

test('confirming one account while signed in to another says so', async ({ app, person, browser }) => {
  const page = await person('otto')
  const other = await (await browser.newContext()).newPage()
  await signUp(other, app, 'petra')
  await page.goto(await app.link('petra@example.org'))
  await page.getByRole('button', { name: 'Confirm address' }).click()
  await expect(page.getByText('You are signed in to another account')).toBeVisible()
  await checkScreen(page, 'confirmed another account')
})

test('deleting an account', async ({ app, person, page: visitor }) => {
  const page = await person('leaver')
  await app.core.wikis.create(await app.actor('leaver'), { name: 'Left behind', address: 'left-behind', preset: 'members' })
  await app.write('leaver', 'left-behind', 'tides', 'Noon.', { title: 'Tides' })
  await page.goto(`${app.url}/-/account`)
  await page.getByRole('link', { name: 'Delete your account' }).click()
  await expect(page.getByText('You are the only owner of these wikis')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Left behind' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Delete account' })).toBeHidden()
  await checkScreen(page, 'delete account, refused')

  const { accountId } = await app.actor('heir')
  await app.sql`insert into members (wiki_id, account_id, role) select id, ${accountId}, 'owner' from wikis where address = 'left-behind'`
  await page.reload()
  await checkScreen(page, 'delete account')
  await page.getByLabel('Your password').fill('not my password')
  await page.getByRole('button', { name: 'Delete account' }).click()
  await expect(page.getByText('This is not your current password.')).toBeVisible()
  await page.getByLabel('Your password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Delete account' }).click()
  await expect(page.getByText('Your account is deleted.')).toBeVisible()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()

  await visitor.goto(`${app.wiki('left-behind')}/tides`)
  await expect(visitor.getByText('by Deleted account')).toBeVisible()
  await visitor.goto(`${app.wiki('left-behind')}/-/history/tides`)
  await visitor.getByRole('link', { name: 'Deleted account' }).click()
  await expect(visitor.getByRole('heading', { name: 'Deleted account' })).toBeVisible()
  await expect(visitor.getByRole('main').getByRole('listitem').filter({ hasText: 'Tides' })).toBeVisible()
  expect((await visitor.content()).includes('leaver')).toBe(false)
})
