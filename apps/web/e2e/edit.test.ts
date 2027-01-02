import { type App, checkScreen, expect, type Page, signIn, test } from './app.ts'

async function wiki(app: App, address: string, ...members: string[]): Promise<string> {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'members' })
  for (const name of members) {
    const { accountId } = await app.actor(name)
    await app.sql`insert into members (wiki_id, account_id, role) values (${id}, ${accountId}, 'member')`
  }
  return app.wiki(address)
}

/** Opens a screen of a wiki as someone who is signed in. */
const open = (page: Page, url: string, path: string) => page.goto(`${url}/-/enter?to=${encodeURIComponent(path)}`)
const text = (page: Page) => page.getByRole('textbox', { name: 'Text', exact: true })

async function write(page: Page, value: string): Promise<void> {
  // Until the code editor has loaded, a plain field stands in for it.
  await expect(page.getByRole('group', { name: 'Insert' })).toBeVisible()
  await text(page).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(value)
}
const revisions = async (app: App, wiki: string, name: string) =>
  (await app.sql`select r.number, r.kind, r.summary from revisions r join pages p on p.id = r.page_id join wikis w on w.id = p.wiki_id where w.address = ${wiki} and p.name = ${name} order by r.number`)

test('writing a page and changing it', async ({ app, person }) => {
  const url = await wiki(app, 'write')
  const page = await person('ada')
  const errors: string[] = []
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await open(page, url, '/-/pages')
  await page.getByRole('link', { name: 'Write a new page' }).click()
  await page.getByLabel('Title').fill('First steps: part 1')
  await expect(page.getByLabel('Address')).toHaveValue('first-steps-part-1')
  await page.getByLabel('Address').fill('Guide: First Steps')
  await page.getByLabel('Title').fill('First steps')
  await expect(page.getByLabel('Address')).toHaveValue('Guide: First Steps')
  await write(page, ':::infobox{title="Boat" color="teal"}\nLeaves at nine.\n:::\n\nWalk to the *pier*.')
  await page.getByLabel('Tags').fill('Boats, First Aid')
  await checkScreen(page, 'editor for a new page')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`${url}/guide:first-steps`)
  await expect(page.locator('.ws-infobox')).toContainText('Leaves at nine.')
  await expect(page.getByRole('link', { name: 'first-aid' })).toBeVisible()

  await page.getByRole('link', { name: 'Edit' }).click()
  await expect(text(page)).toContainText('Walk to the *pier*.')
  await write(page, 'Swim.')
  await page.getByLabel('What you changed').fill('No boat')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`${url}/guide:first-steps`)
  await expect(page.locator('.ws-page')).toHaveText('Swim.')

  await page.getByRole('link', { name: 'Edit' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`${url}/guide:first-steps`)
  expect((await revisions(app, 'write', 'first-steps')).map(({ kind, summary }) => [kind, summary])).toEqual([['create', ''], ['edit', 'No boat']])

  await page.goto(`${url}/-/edit`)
  await page.getByLabel('Title').fill('Again')
  await page.getByLabel('Address').fill('guide:first-steps')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('There is already a page at this address.')).toBeVisible()
  await expect(page.getByLabel('Address')).toBeFocused()
  // Chrome gives text it inserts by command a style attribute of its own, which the policy blocks.
  expect(errors.filter((error) => !/409|Applying inline style|Viewport argument/.test(error))).toEqual([])
})

test('the same without JavaScript', async ({ app, person }) => {
  const url = await wiki(app, 'noscript')
  const page = await person('ada', { javaScript: false })
  await open(page, url, '/tides')
  await page.getByRole('link', { name: 'Create this page' }).click()
  await expect(page.getByLabel('Title')).toHaveValue('Tides')
  await page.getByLabel('Text', { exact: true }).fill('High at noon.\n\n:::box\nCareful')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText(/^Line 3:/)).toBeVisible()
  await expect(page.getByLabel('Text', { exact: true })).toHaveValue('High at noon.\n\n:::box\nCareful')
  await page.getByLabel('Text', { exact: true }).fill('High at noon.\n\n:::box\nCareful\n:::\n\n::image{file="a.png"}')
  await page.getByRole('button', { name: 'Preview' }).click()
  await expect(page.locator('.ws-box')).toHaveText('Careful')
  await expect(page.getByText('1 image has no description')).toBeVisible()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.ws-box')).toHaveText('Careful')

  await page.getByRole('link', { name: 'Edit' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  expect(await revisions(app, 'noscript', 'tides')).toHaveLength(1)

  // Someone else changes the same line, then the session ends.
  await page.getByRole('link', { name: 'Edit' }).click()
  await page.getByLabel('Text', { exact: true }).fill('High at one.')
  await app.write('ada', 'noscript', 'tides', 'High at two.', { title: 'Tides' })
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Someone else changed the same part' })).toBeVisible()
  await page.getByRole('radio', { name: 'Keep both' }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByLabel('Text', { exact: true })).toHaveValue(/High at (one|two)\.\n\nHigh at (one|two)\./)
  const cookies = await page.context().cookies()
  await page.context().clearCookies()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('You are signed out.')).toBeVisible()
  await expect(page.getByLabel('Text', { exact: true })).toHaveValue(/High at one/)
  await page.context().addCookies(cookies)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.ws-page')).toContainText('High at one.')
})

test('mistakes in the text are shown while writing', async ({ app, person }) => {
  const url = await wiki(app, 'lint')
  const page = await person('ada')
  await open(page, url, '/-/edit/notes')
  await write(page, `${'line\n'.repeat(11)}:::box{color="nope"}\nx\n:::`)
  const problem = page.getByRole('button', { name: /^Line 12:/ })
  await expect(problem).toBeVisible()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(problem).toHaveCount(1)
  await expect(page.getByLabel('Title')).toHaveValue('Notes')
  await page.keyboard.press('ControlOrMeta+Home')
  await problem.click()
  await expect(text(page)).toBeFocused()
  await page.keyboard.press('Home')
  await page.keyboard.insertText('HERE')
  await expect(text(page)).toContainText('HERE:::box')
  await checkScreen(page, 'editor with a problem')
})

test('buttons insert formatting and elements', async ({ app, person }) => {
  const url = await wiki(app, 'buttons')
  const page = await person('ada')
  await open(page, url, '/-/edit/notes')
  await write(page, 'tide')
  await page.keyboard.press('ControlOrMeta+a')
  await page.getByRole('button', { name: 'Bold' }).click()
  await expect(text(page)).toHaveText('**tide**')
  await page.keyboard.press('ControlOrMeta+End')
  const elements = await (async () => {
    await page.getByText('Add', { exact: true }).click()
    return page.getByRole('list', { name: 'Elements' }).getByRole('button').allTextContents()
  })()
  expect(elements).toEqual(expect.arrayContaining(['Box', 'Info box', 'Columns', 'Tabs', 'Collapsible section', 'Table', 'Table of contents']))
  await page.keyboard.press('Escape')
  for (const name of elements) {
    await page.getByText('Add', { exact: true }).click()
    await page.getByRole('list', { name: 'Elements' }).getByRole('button', { name, exact: true }).click()
    await page.keyboard.press('ControlOrMeta+End')
  }
  await page.getByRole('button', { name: 'Preview' }).click()
  for (const selector of ['.ws-box', '.ws-infobox', '.ws-columns', '.ws-tabs', '.ws-collapsible', 'table', '.ws-gallery', '.ws-notes']) await expect(page.locator(selector).first(), selector).toBeAttached()
  await checkScreen(page, 'preview')
  await page.getByRole('button', { name: 'Back to writing' }).click()
  await expect(text(page)).toContainText('**tide**')
})

test('unsaved work comes back', async ({ app, person }) => {
  const url = await wiki(app, 'draft')
  const page = await person('ada')
  await open(page, url, '/-/edit/home')
  await write(page, 'A long evening of work.')
  await page.waitForTimeout(1200)
  const next = await page.context().newPage()
  await page.close()
  await next.goto(`${url}/-/edit/home`)
  await expect(next.getByText('You have unsaved work')).toBeVisible()
  await checkScreen(next, 'draft offer')
  await next.getByRole('button', { name: 'Restore' }).click()
  await expect(text(next)).toHaveText('A long evening of work.')

  // Leaving asks first.
  let asked = 0
  next.on('dialog', (dialog) => { asked++; void dialog.dismiss() })
  await next.getByRole('banner').getByRole('link', { name: 'Harrow Skerry' }).click()
  await expect.poll(() => asked).toBe(1)
  await expect(text(next)).toHaveText('A long evening of work.')

  await next.getByRole('button', { name: 'Save' }).click()
  await expect(next.locator('.ws-page')).toHaveText('A long evening of work.')
  await next.goto(`${url}/-/edit/home`)
  await expect(text(next)).toHaveText('A long evening of work.')
  await expect(next.getByText('You have unsaved work')).toBeHidden()

  await write(next, 'Never mind.')
  await next.waitForTimeout(1200)
  const last = await next.context().newPage()
  await last.goto(`${url}/-/edit/home`)
  await last.getByRole('button', { name: 'Discard' }).click()
  await last.reload()
  await expect(text(last)).toHaveText('A long evening of work.')
  await expect(last.getByText('You have unsaved work')).toBeHidden()
})

test('leaving right after typing keeps the text', async ({ app, person }) => {
  const url = await wiki(app, 'hasty')
  const page = await person('ada')
  page.on('dialog', (dialog) => void dialog.accept())
  for (const pause of [0, 1300]) {
    await open(page, url, '/-/edit/home')
    await write(page, `Hours of work, ${pause}.`)
    await page.waitForTimeout(1200)
    await text(page).press('End')
    await page.keyboard.type(' And a word.')
    await page.getByRole('banner').getByRole('link', { name: 'Harrow Skerry' }).click()
    await expect(page.getByRole('navigation', { name: 'Page' })).toBeVisible()
    await page.waitForTimeout(pause)
    await page.goto(`${url}/-/edit/home`)
    await page.getByRole('button', { name: 'Restore' }).first().click()
    await expect(text(page)).toHaveText(`Hours of work, ${pause}. And a word.`)
    await page.evaluate(() => localStorage.clear())
  }
})

test('typing before answering keeps earlier work', async ({ app, person }) => {
  const url = await wiki(app, 'earlier')
  const page = await person('ada')
  page.on('dialog', (dialog) => void dialog.accept())
  await open(page, url, '/-/edit/home')
  await write(page, 'Hours of work.')
  await page.goto(`${url}/-/edit/home`)
  await expect(page.getByText('You have unsaved work')).toBeVisible()
  await write(page, 'One letter.')
  await page.goto(`${url}/-/edit/home`)
  const offers = page.getByRole('list', { name: 'Unsaved work' }).getByRole('listitem')
  await expect(offers).toHaveCount(2)
  await checkScreen(page, 'two drafts')
  await offers.last().getByRole('button', { name: 'Restore' }).click()
  await expect(text(page)).toHaveText('Hours of work.')
  await expect(offers).toHaveCount(1)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.ws-page')).toHaveText('Hours of work.')

  // What was not answered yet is still there after saving.
  await page.goto(`${url}/-/edit/home`)
  await expect(offers).toHaveCount(1)
  await write(page, 'Third.')
  await offers.first().getByRole('button', { name: 'Restore' }).click()
  await expect(text(page)).toHaveText('One letter.')
  await offers.first().getByRole('button', { name: 'Restore' }).click()
  await expect(text(page)).toHaveText('Third.')
  await offers.first().getByRole('button', { name: 'Discard' }).click()
  await expect(offers).toHaveCount(0)
})

test('a preview does not close the editor when rights have changed', async ({ app, person }) => {
  const url = await wiki(app, 'glance', 'bea')
  const page = await person('bea')
  await open(page, url, '/-/edit/home')
  await write(page, 'Hours of work.')
  // Asked for if the screen loads its data again.
  await page.route('**/__data.json*', async (route) => {
    await app.sql`update wikis set permissions = jsonb_set(permissions, '{edit}', '"admin"') where address = 'glance'`
    await route.continue()
  })
  await page.getByRole('button', { name: 'Preview' }).click()
  await page.getByRole('button', { name: 'Back to writing' }).click()
  await expect(text(page)).toHaveText('Hours of work.')
})

test('a full browser storage is pointed out', async ({ app, person }) => {
  const url = await wiki(app, 'full')
  const page = await person('ada')
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') } })
  await open(page, url, '/-/edit/home')
  await write(page, 'Work.')
  await expect(page.getByText('Your browser is not keeping a copy of this text')).toBeVisible()
})

test('text survives a lost session, a lost role and a lost connection', async ({ app, person }) => {
  const url = await wiki(app, 'lost', 'bea')
  const page = await person('bea')
  await open(page, url, '/-/edit/home')
  await write(page, 'Hours of work.')
  const save = page.getByRole('button', { name: 'Save' })

  await page.context().setOffline(true)
  await save.click()
  await expect(page.getByText('The website cannot be reached')).toBeVisible()
  await page.context().setOffline(false)

  const other = await page.context().newPage()
  await other.goto(url)
  await other.getByRole('button', { name: 'Sign out of all wikis' }).click()
  await expect(other.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()
  await save.click()
  await expect(page.getByText('You are signed out.')).toBeVisible()
  await expect(text(page)).toHaveText('Hours of work.')
  await signIn(other, app, 'bea')
  await other.goto(`${url}/-/enter`)

  await app.sql`update members set role = 'member' where role = 'member'`
  await app.sql`update wikis set permissions = jsonb_set(permissions, '{edit}', '"admin"') where address = 'lost'`
  await save.click()
  await expect(page.getByRole('alert')).toContainText('You may not')
  await expect(text(page)).toHaveText('Hours of work.')
  await app.sql`update wikis set permissions = jsonb_set(permissions, '{edit}', '"member"') where address = 'lost'`
  await save.click()
  await expect(page.locator('.ws-page')).toHaveText('Hours of work.')
})

test('two people edit one page', async ({ app, person }) => {
  const url = await wiki(app, 'together', 'bea')
  await app.write('ada', 'together', 'tides', 'Morning.\n\nNoon.\n\nNight.', { title: 'Tides' })
  const [ada, bea] = await Promise.all([person('ada'), person('bea')])
  await Promise.all([open(ada, url, '/-/edit/tides'), open(bea, url, '/-/edit/tides')])
  await write(ada, 'Early morning.\n\nNoon.\n\nNight.')
  await write(bea, 'Morning.\n\nNoon.\n\nLate night.')
  await ada.getByRole('button', { name: 'Save' }).click()
  await expect(ada.locator('.ws-page')).toContainText('Early morning.')
  await bea.getByRole('button', { name: 'Save' }).click()
  await expect(bea.locator('.ws-page')).toHaveText(/Early morning\.\s*Noon\.\s*Late night\./)
  await expect(bea.getByText('Saved together with changes by ada.')).toBeVisible()
  await expect(bea.getByRole('link', { name: 'See what changed' })).toHaveAttribute('href', '/-/compare/tides?from=2&to=3')
  await checkScreen(bea, 'page after merging')

  await Promise.all([open(ada, url, '/-/edit/tides'), open(bea, url, '/-/edit/tides')])
  await write(ada, 'Early morning.\n\nHigh noon.\n\nLate night.')
  await write(bea, 'Early morning.\n\nJust after noon.\n\nLate night.')
  await bea.getByLabel('Title').fill('Tides and times')
  await bea.getByLabel('What you changed').fill('Precise')
  await ada.getByRole('button', { name: 'Save' }).click()
  await expect(ada.locator('.ws-page')).toContainText('High noon.')
  await bea.getByRole('button', { name: 'Save' }).click()
  await expect(bea.getByRole('heading', { name: 'Someone else changed the same part' })).toBeFocused()
  await expect(bea.getByRole('group', { name: 'Difference 1' })).toContainText('Version by ada')
  for (const radio of await bea.getByRole('radio').all()) await expect(radio).not.toBeChecked()
  await checkScreen(bea, 'conflict')
  await bea.getByRole('radio', { name: 'Keep theirs' }).check()
  await bea.context().setOffline(true)
  await bea.getByRole('button', { name: 'Continue' }).click()
  await expect(bea.getByText('The website cannot be reached')).toBeVisible()
  await bea.context().setOffline(false)
  await bea.getByRole('button', { name: 'Continue' }).click()
  await expect(text(bea)).toContainText('High noon.')
  await expect(bea.getByLabel('Title')).toHaveValue('Tides and times')
  await expect(bea.getByLabel('What you changed')).toHaveValue('Precise')
  await bea.getByRole('button', { name: 'Save' }).click()
  await expect(bea.getByRole('heading', { level: 1, name: 'Tides and times' })).toBeVisible()
  await expect(bea.locator('.ws-page')).toContainText('High noon.')
})

test('a very long page can be saved', async ({ app, person }) => {
  const url = await wiki(app, 'long')
  const page = await person('ada')
  await app.write('ada', 'long', 'long', 'x', { title: 'Long' })
  await open(page, url, '/-/edit/long')
  await expect(page.getByRole('group', { name: 'Insert' })).toBeVisible()
  // Pasted, because typing this much through the browser takes minutes.
  await text(page).click()
  await page.keyboard.press('ControlOrMeta+a')
  await text(page).evaluate((element) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', `${'古い港と遠い島々について。'.repeat(3)}\n\n`.repeat(10_000))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`${url}/long`, { timeout: 20_000 })
  await expect(page.locator('.ws-page p')).toHaveCount(10_000)

  const headers = { origin: url, 'content-type': 'application/x-www-form-urlencoded' }
  expect((await app.send(`${url}/-/edit/long?/save`, { method: 'POST', headers, body: 'x'.repeat(5_000_001) })).status).toBe(413)
  expect((await app.send(`${url}/-/join`, { method: 'POST', headers, body: `a=${'x'.repeat(64_000)}` })).status).toBe(413)
})

test('writing with the keyboard only', async ({ app, person }) => {
  const url = await wiki(app, 'keys')
  const page = await person('ada')
  await open(page, url, '/-/edit')
  const tabTo = async (name: string) => {
    for (let step = 0; step < 60; step++) {
      await page.keyboard.press('Tab')
      const found = await page.evaluate((name) => {
        let element = document.activeElement
        while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement
        const label = element?.getAttribute('aria-label') ?? (element as HTMLInputElement)?.labels?.[0]?.textContent ?? element?.textContent
        return label?.trim() === name
      }, name)
      if (found) return
    }
    throw new Error(`The Tab key does not reach "${name}".`)
  }
  await tabTo('Title')
  await page.keyboard.type('Lamp oil')
  await tabTo('Text')
  await page.keyboard.type('Fill it at dusk.')
  await tabTo('Tags')
  await page.keyboard.type('oil')
  await tabTo('Save')
  await page.keyboard.press('Enter')
  await page.waitForURL(`${url}/lamp-oil`)
  await expect(page.locator('.ws-page')).toHaveText('Fill it at dusk.')
})

for (const editor of ['visual', 'code'] as const) {
  test(`someone who types while the ${editor} editor loads goes on at the same place`, async ({ app, person }) => {
    const url = await wiki(app, `early-${editor}`)
    await app.write('ada', `early-${editor}`, 'oil', 'First.\n\nSecond.', { title: 'Oil' })
    const page = await person('ada', { editor })
    let go = () => {}
    const loaded = new Promise<void>((resolve) => { go = resolve })
    await page.route('**/-/look-up/elements*', async (route) => { await loaded; await route.continue() })
    await page.goto(`${url}/-/enter?to=/-/edit/oil`)
    const field = page.locator('textarea#text')
    await field.focus()
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' Fill ')
    go()
    await expect(page.getByRole('group', { name: 'Editor' }).getByRole('button', { name: editor === 'visual' ? 'Visual' : 'Code' })).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.type('it.')
    await page.getByRole('button', { name: 'Save' }).click()
    await page.waitForURL(`${url}/oil`)
    await expect(page.locator('.ws-page p').last()).toHaveText('Second. Fill it.')
  })
}

test('people who may not write are told so', async ({ app, person, page }) => {
  const url = await wiki(app, 'closed')
  const { status, headers } = await app.send(`${url}/-/edit/home`)
  expect([status, headers.location]).toEqual([303, `/-/enter?to=${encodeURIComponent('/-/edit/home')}`])
  const guest = await person('gil')
  await open(guest, url, '/-/edit/home')
  await expect(guest.getByText('You may not edit this page.')).toBeVisible()
  await guest.goto(`${url}/-/edit/new-page`)
  await expect(guest.getByRole('heading', { name: 'There is no page at this address yet' })).toBeVisible()
  await page.goto(`${url}/`)
  await expect(page.getByRole('link', { name: 'Edit' })).toBeHidden()
})
