import { type App, checkScreen, expect, PASSWORD, type Page, startApp, test } from './app.ts'

/** Reaches a control with the Tab key alone, then uses it. */
async function press(page: Page, name: string, key = 'Enter'): Promise<void> {
  for (let step = 0; step < 80; step++) {
    await page.keyboard.press('Tab')
    const found = await page.evaluate((name) => {
      const element = document.activeElement as HTMLElement | null
      const label = element?.getAttribute('aria-label') ?? (element as HTMLInputElement | null)?.labels?.[0]?.textContent ?? element?.textContent
      return label?.trim().startsWith(name) === true && getComputedStyle(element!).outlineStyle !== 'none'
    }, name)
    if (found) return key ? page.keyboard.press(key) : undefined
  }
  throw new Error(`The Tab key does not reach "${name}".`)
}

async function type(page: Page, label: string, text: string): Promise<void> {
  await press(page, label, '')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(text)
}

/** Signs up with the keyboard and confirms the address. */
async function signUp(page: Page, app: App, username: string): Promise<void> {
  await type(page, 'Username', username)
  await type(page, 'Email address', `${username}@example.org`)
  await type(page, 'Password', PASSWORD)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('banner').getByRole('link', { name: username })).toBeVisible()
  await page.goto(await app.link(`${username}@example.org`))
  await press(page, 'Confirm address')
}

/** From sign-up to members, with the keyboard only. `wiki` is where the wiki ends up. */
async function walk(app: App, wiki: string, founder: Page, helper: Page, guest: Page, single: boolean): Promise<void> {
  await founder.goto(`${app.url}/-/sign-up`)
  await signUp(founder, app, 'wanda')
  await expect(founder.getByText('Your email address is confirmed.')).toBeVisible()
  if (single) await app.operator('wanda')
  await founder.goto(app.url)
  await press(founder, single ? 'Create the wiki' : 'Create a wiki')
  await expect(founder.getByRole('heading', { name: 'Create a wiki' })).toBeVisible()
  await type(founder, 'Name', 'Harrow Skerry')
  await press(founder, 'Create wiki')
  await founder.waitForURL(`${wiki}/`)
  await expect(founder.getByRole('banner').getByRole('link', { name: 'Harrow Skerry' })).toBeVisible()

  await press(founder, 'Members')
  await expect(founder.getByRole('heading', { name: 'Members' })).toBeVisible()
  await type(founder, 'Email address', 'xavi@example.org')
  await press(founder, 'Create invitation')
  await expect(founder.getByText('on its way')).toBeVisible()

  await helper.goto(await app.link('xavi@example.org'))
  await press(helper, 'Create an account')
  await expect(helper.getByRole('heading', { name: 'Create an account' })).toBeVisible()
  await signUp(helper, app, 'xavi')
  await expect(helper.getByRole('heading', { name: 'Join Harrow Skerry' })).toBeVisible()
  await press(helper, 'Accept invitation')
  await helper.waitForURL(`${wiki}/`)

  await founder.goto(`${wiki}/-/members`)
  await press(founder, 'Role of xavi', '')
  await founder.keyboard.type('Moderator')
  await press(founder, 'Save role of xavi')
  await expect(founder.getByText('The role of xavi is changed.')).toBeVisible()

  await guest.goto(wiki)
  await press(guest, 'Sign in to join')
  await expect(guest.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await press(guest, 'Create one')
  await expect(guest.getByRole('heading', { name: 'Create an account' })).toBeVisible()
  await signUp(guest, app, 'yuki')
  await guest.waitForURL(`${wiki}/`)
  await press(guest, 'Ask to join')
  await type(guest, 'Message to the moderators', 'Let me help')
  await press(guest, 'Send request')
  await expect(guest.getByText('You asked to join.')).toBeVisible()

  await helper.goto(`${wiki}/-/members`)
  await expect(helper.getByRole('combobox')).toHaveCount(0)
  await press(helper, 'Accept yuki')
  await expect(helper.getByRole('cell', { name: 'yuki' })).toBeVisible()
  await guest.reload()
  await expect(guest.getByRole('button', { name: 'Leave this wiki' })).toBeVisible()
}

for (const single of [false, true]) {
  test(`from sign-up to members ${single ? 'on an installation with one wiki' : 'with many wikis'}`, async ({ browser }) => {
    const app = await startApp({ SINGLE_WIKI: String(single) })
    const pages = await Promise.all([1, 2, 3].map(async () => (await browser.newContext()).newPage())) as [Page, Page, Page]
    try {
      if (single) {
        await pages[0].goto(app.url)
        await expect(pages[0].getByText('pnpm operator add your-username')).toBeVisible()
        await checkScreen(pages[0], 'not set up yet')
      }
      await walk(app, single ? app.url : app.wiki('harrow-skerry'), ...pages, single)
      if (single) {
        for (const path of ['/', '/-/members', '/-/settings', '/-/account', '/-/operator']) {
          expect((await pages[0].goto(app.url + path))!.status(), path).toBe(200)
          await checkScreen(pages[0], `single wiki ${path}`)
        }
        expect((await pages[0].goto(`${app.url}/-/enter`))!.url()).toBe(`${app.url}/`)
        await pages[0].getByRole('button', { name: 'Sign out' }).click()
        await expect(pages[0].getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()
      }
    } finally {
      await app.close()
    }
  })
}
