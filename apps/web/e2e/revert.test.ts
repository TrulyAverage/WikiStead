import { type App, checkScreen, expect, test } from './app.ts'
import { mode, text } from './visual.ts'

/** A wiki by `owner` that `vandal` has damaged. */
async function prepare(app: App, wiki: string, owner: string, vandal: string): Promise<void> {
  const [from, to] = [await app.actor(owner), await app.actor(vandal)]
  const { id } = await app.core.wikis.create(from, { name: wiki, address: wiki, preset: 'members' })
  await app.core.members.acceptInvitation(to, new URL((await app.core.members.invite(from, id)).url).searchParams.get('token')!)
  await app.write(owner, wiki, 'tides', 'High water at noon.', { title: 'Tides' })
  await app.write(owner, wiki, 'bay', 'A quiet bay.', { title: 'Bay' })
  await app.write(vandal, wiki, 'tides', 'Rubbish.', { title: 'Tides' })
  await app.write(vandal, wiki, 'bay', 'Rubbish.', { title: 'Bay' })
  await app.write(owner, wiki, 'bay', 'A quiet bay in the north.', { title: 'Bay' })
  await app.write(vandal, wiki, 'spam', 'Buy this.', { title: 'Spam' })
}

for (const javaScript of [true, false]) {
  test(`everything someone did goes back and forth ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, person, page: visitor }) => {
    const [address, owner, vandal] = javaScript ? ['revert-one', 'rosa', 'ralf'] as const : ['revert-plain', 'rita', 'rolf'] as const
    await prepare(app, address, owner, vandal)
    const wiki = app.wiki(address)
    const page = await person(owner, { javaScript })
    await page.goto(`${wiki}/-/enter?to=${encodeURIComponent('/-/changes')}`)
    await page.getByLabel('Person').fill(vandal)
    await page.getByRole('button', { name: 'Filter' }).click()
    await page.getByRole('link', { name: `Revert changes by ${vandal}` }).click()
    await expect(page.getByText('1 edit, 1 new page.')).toBeVisible()
    await expect(page.getByText('It was changed again since.')).toBeVisible()
    if (javaScript) await checkScreen(page, 'revert preview')
    await page.getByLabel('Also block this person').check()
    await page.getByRole('button', { name: /^Revert 2 changes/ }).click()
    await expect(page.getByText('Write at least 1 character', { exact: false }).or(page.getByRole('textbox', { name: 'Reason' }).and(page.locator('[aria-invalid]')))).toBeVisible()
    if (!javaScript) await expect(page.getByLabel('Also block this person')).toBeChecked()
    await page.getByLabel('Reason').fill('Spam')
    await page.getByLabel('Length').selectOption('A week')
    await page.getByRole('button', { name: javaScript ? 'Revert 2 changes and block' : 'Revert 2 changes' }).click()
    await expect(page.getByRole('heading', { name: `Changes by ${vandal}, reverted` })).toBeVisible()
    if (javaScript) await checkScreen(page, 'revert done')
    await visitor.goto(`${wiki}/tides`)
    await expect(visitor.getByText('High water at noon.')).toBeVisible()
    expect((await visitor.goto(`${wiki}/spam`))?.status()).toBe(404)

    await page.getByRole('main').getByRole('link', { name: vandal }).first().click()
    await expect(page.getByText('Reason: Spam')).toBeVisible()
    if (javaScript) await checkScreen(page, 'profile')
    await page.getByRole('link', { name: `Reverted by ${owner}` }).click()
    await page.getByLabel('Also lift the block').check()
    await page.getByRole('button', { name: 'Undo this revert' }).click()
    await expect(page.getByText('Everything is as it was before the revert.')).toBeVisible()
    await visitor.goto(`${wiki}/spam`)
    await expect(visitor.getByText('Buy this.')).toBeVisible()
    await page.goto(`${wiki}/-/blocks`)
    await expect(page.getByText('Nobody is blocked.', { exact: false })).toBeVisible()
  })
}

test('someone who is blocked while writing sees why, and keeps the text', async ({ app, person }) => {
  await prepare(app, 'block-writing', 'runa', 'remo')
  const wiki = app.wiki('block-writing')
  const writer = await person('remo')
  await writer.goto(`${wiki}/-/enter?to=${encodeURIComponent('/-/edit/tides')}`)
  await expect(mode(writer, 'Code')).toHaveAttribute('aria-pressed', 'true')
  await text(writer).fill('A long text I worked on.')

  const owner = await person('runa')
  await owner.goto(`${wiki}/-/enter?to=${encodeURIComponent('/-/members')}`)
  await owner.getByRole('link', { name: 'remo', exact: true }).click()
  await owner.getByRole('link', { name: 'Block', exact: true }).click()
  await checkScreen(owner, 'block someone')
  await owner.getByLabel('Reason').fill('Please talk to us first')
  await owner.getByLabel('Length').selectOption('Until a date')
  await owner.getByLabel('Date').fill('2099-01-05')
  await owner.getByRole('button', { name: 'Block', exact: true }).click()
  await expect(owner.getByText('until 5 January 2099')).toBeVisible()
  await owner.goto(`${wiki}/-/blocks`)
  await expect(owner.getByText('Please talk to us first')).toBeVisible()
  await checkScreen(owner, 'blocked people')

  await writer.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(writer.getByRole('alert')).toContainText('Please talk to us first')
  await expect(text(writer)).toContainText('A long text I worked on.')
  writer.on('dialog', (dialog) => void dialog.accept())
  await writer.reload()
  await expect(writer.getByRole('complementary', { name: 'You are blocked' })).toContainText('Please talk to us first')
  await writer.getByRole('button', { name: 'Restore' }).click()
  await expect(text(writer)).toContainText('A long text I worked on.')

  await owner.getByRole('button', { name: 'Lift the block of remo' }).click()
  await expect(owner.getByText('Nobody is blocked.', { exact: false })).toBeVisible()
  await writer.getByRole('button', { name: 'Save', exact: true }).click()
  await writer.waitForURL(`${wiki}/tides`)
})

test('a person nobody knows has no profile', async ({ app, page }) => {
  await prepare(app, 'profile-none', 'rhea', 'rory')
  const response = await page.goto(`${app.wiki('profile-none')}/-/person/nobody-here`)
  expect(response?.status()).toBe(404)
  await page.goto(`${app.wiki('profile-none')}/-/person/rory`)
  await expect(page.getByText('Member since')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Revert changes' })).toHaveCount(0)
})

test('someone who is blocked on a private wiki can report it, leave it and keeps their text', async ({ app, person }) => {
  const rike = await app.actor('rike')
  const { id } = await app.core.wikis.create(rike, { name: 'Harrow', address: 'block-private', preset: 'private' })
  const { url } = await app.core.members.invite(rike, id)
  const rune = await app.actor('roni')
  await app.core.members.acceptInvitation(rune, new URL(url).searchParams.get('token')!)
  const wiki = app.wiki('block-private')
  const writer = await person('roni', { javaScript: false })
  await writer.goto(`${wiki}/-/enter?to=${encodeURIComponent('/-/edit/tides')}`)
  await writer.getByLabel('Text').fill('A long text I worked on.')
  await app.core.blocks.block(rike, id, rune.accountId, { reason: 'Please talk to us first', until: null })
  await writer.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(writer.getByRole('alert')).toContainText('Please talk to us first')
  await expect(writer.getByLabel('Text')).toHaveValue('A long text I worked on.')

  await writer.goto(`${wiki}/-/report`)
  await writer.getByLabel('What is wrong?').fill('Threats')
  await writer.getByRole('button', { name: 'Send report' }).click()
  await expect(writer.getByText('Your report is sent.')).toBeVisible()
  await writer.goto(`${wiki}/-/leave`)
  await writer.getByRole('button', { name: /Leave/ }).click()
  await writer.goto(`${wiki}/-/leave`)
  await expect(writer.getByRole('button', { name: /^Leave/ })).toHaveCount(0)
})

test('odd addresses do not break the screens for moderators', async ({ app, person }) => {
  await prepare(app, 'odd-addresses', 'runar', 'rurik')
  const page = await person('runar')
  const wiki = app.wiki('odd-addresses')
  await page.goto(`${wiki}/-/enter?to=%2F`)
  const before = '999999999999999_00000000-0000-4000-8000-000000000000'
  for (const path of [`waiting?before=${before}`, `changes?before=${before}`, `log?before=${before}`, `reports?before=${before}`, 'changes?person=%00', 'waiting?person=%00', 'revert/rurik?range=dates&from=0000-01-01&to=2026-01-01']) {
    expect((await page.goto(`${wiki}/-/${path}`))!.status(), path).toBeLessThan(500)
  }
})
