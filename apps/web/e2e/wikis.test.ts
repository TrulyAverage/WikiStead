import { type App, checkScreen, createWiki, ensureAccount, expect, type Page, signIn, startApp, test } from './app.ts'

const NAMES = [
  'Nine Locks', 'W'.repeat(80), 'Wiki of the '.repeat(6).trim(), 'موسوعة الموانئ القديمة والجزر البعيدة', '古い港と遠い島々についての百科事典',
  '🌊🏝️⛵🗺️🧭⚓🐚🐙🦀🐟', '<script>alert(1)</script>', 'Skerry', 'The Lesser Garden', 'Öland',
]

async function addWikis(app: App, names: string[]): Promise<void> {
  await app.sql`update wikis set front_page_position = null`
  for (const [index, name] of names.entries()) {
    await app.sql`insert into wikis (address, name, join_policy, permissions, status, lettering, front_page_position)
      values (${`map-${index}`}, ${name}, 'request', ${JSON.stringify({ view: 'visitor', create: 'member', edit: 'member', rename: 'trusted', delete: 'moderator', upload: 'member', moderate: 'moderator', manage: 'admin' })}, 'active',
        ${['sturdy', 'narrow', 'wide', 'light', 'airy', 'bookish', 'slanted', 'typewriter'][index % 8]!}, ${index})
      on conflict (address) do update set name = excluded.name, front_page_position = excluded.front_page_position`
  }
}

test('the map holds any name at any size', async ({ page, app }) => {
  for (const names of [[], NAMES.slice(0, 3), NAMES]) {
    await addWikis(app, names)
    for (const width of [1600, 1280, 1000, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(app.url)
      const links = page.getByRole('navigation', { name: 'Wikis on this installation' }).getByRole('link')
      await expect(links).toHaveCount(names.length + 1)
      await page.evaluate(() => document.fonts.ready)
      const outside = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll('.plot')].map((plot) => ({ plot: plot.getBoundingClientRect(), link: plot.firstElementChild! }))
        const wrong = boxes.filter(({ plot, link }) => {
          const box = link.getBoundingClientRect()
          return box.left < plot.left - 1 || box.right > plot.right + 1 || box.top < plot.top - 1 || box.bottom > plot.bottom + 1
        }).map(({ link, plot }) => { const box = link.getBoundingClientRect(); return `${link.textContent}: ${[box.left - plot.left, plot.right - box.right, box.top - plot.top, plot.bottom - box.bottom].map(Math.round)}` })
        const texts = boxes.map(({ link }) => link.getBoundingClientRect())
        const heading = document.querySelector('h1')!.parentElement!.getBoundingClientRect()
        for (const [index, a] of [heading, ...texts].entries()) {
          for (const b of [heading, ...texts].slice(index + 1)) {
            if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) wrong.push(`overlap at ${index}`)
          }
        }
        return wrong
      })
      expect(outside, `${names.length} wikis at ${width} pixels`).toEqual([])
    }
    await page.setViewportSize({ width: 1280, height: 800 })
    await checkScreen(page, `front page with ${names.length} wikis`)
  }
  await expect(page.getByRole('link', { name: '<script>alert(1)</script>' })).toBeVisible()
})

test('creating a wiki', async ({ app, person }) => {
  const page = await person('jo')
  await page.goto(app.url)
  await page.getByRole('link', { name: 'Create a wiki' }).click()
  await expect(page.getByRole('radio', { name: 'Members' })).toBeChecked()
  await page.getByLabel('Name', { exact: true }).fill("Bjørn's Çafé & Garden")
  await expect(page.getByLabel('Address', { exact: true })).toHaveValue('bj-rns-cafe-garden')
  await page.getByLabel('Address', { exact: true }).fill('www')
  await page.getByLabel('Name', { exact: true }).fill('The Garden')
  await expect(page.getByLabel('Address', { exact: true })).toHaveValue('www')
  await page.getByRole('radio', { name: 'Open' }).check()
  await page.getByRole('button', { name: 'Create wiki' }).click()
  await expect(page.getByLabel('Address', { exact: true })).toBeFocused()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('The Garden')
  await expect(page.getByRole('radio', { name: 'Open' })).toBeChecked()
  await checkScreen(page, 'create form with a mistake')
  await page.getByLabel('Address', { exact: true }).fill('the-garden')
  await page.getByRole('button', { name: 'Create wiki' }).dblclick()
  await page.waitForURL(`${app.wiki('the-garden')}/`)
  await expect(page.getByRole('banner').getByRole('link', { name: 'jo', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible()
  await checkScreen(page, 'wiki home')
  expect(await app.sql`select 1 from wikis where name = 'The Garden'`).toHaveLength(1)
})

test('creating a wiki without JavaScript, starting from a free address', async ({ app, person }) => {
  const page = await person('kai', { javaScript: false })
  await page.goto(app.wiki('free-spot'))
  await expect(page.getByRole('heading', { name: 'There is no wiki here yet' })).toBeVisible()
  await page.getByRole('link', { name: 'Create a wiki here' }).click()
  await expect(page.getByLabel('Address', { exact: true })).toHaveValue('free-spot')
  await page.getByRole('radio', { name: 'Private' }).check()
  await page.getByLabel('Name', { exact: true }).fill('   ')
  await page.getByRole('button', { name: 'Create wiki' }).click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('radio', { name: 'Private' })).toBeChecked()
  await page.getByLabel('Name', { exact: true }).fill('Free Spot')
  await page.getByRole('button', { name: 'Create wiki' }).click()
  await page.waitForURL(`${app.wiki('free-spot')}/`)
})

test('an operator approves wikis and picks the front page', async ({ browser }) => {
  const app = await startApp({ APPROVE_WIKIS: 'true' })
  const open = async (username: string): Promise<Page> => {
    const page = await (await browser.newContext()).newPage()
    await ensureAccount(app, username)
    await signIn(page, app, username)
    return page
  }
  try {
    const [founder, visitor, operator] = [await open('lena'), await open('max'), await open('nora')]
    await app.operator('nora')
    for (const address of ['slow-boat', 'spam-boat']) {
      await founder.goto(`${app.url}/-/create`)
      await expect(founder.getByText('check new wikis before they open')).toBeVisible()
      await createWiki(founder, app, address)
      await expect(founder.getByText('This wiki is waiting for approval')).toBeVisible()
    }
    await visitor.goto(app.wiki('slow-boat'))
    await expect(visitor.getByRole('heading', { name: 'This wiki is waiting for approval' })).toBeVisible()
    await checkScreen(visitor, 'waiting wiki')
    expect((await visitor.goto(`${app.url}/-/operator`))!.status()).toBe(404)
    expect((await app.send(`${app.url}/-/operator`)).status).toBe(404)

    await operator.goto(app.url)
    await operator.getByRole('link', { name: 'Operator' }).click()
    await checkScreen(operator, 'operator')
    await operator.getByRole('button', { name: 'Approve' }).first().click()
    await expect(operator.getByRole('button', { name: 'Approve' })).toHaveCount(1)
    await operator.getByRole('button', { name: 'Decline and delete' }).click()
    await expect(operator.getByText('None.')).toBeVisible()
    await operator.getByLabel('Wikis on the map').fill('slow-boat\nmissing')
    await operator.getByRole('button', { name: 'Save' }).click()
    await expect(operator.getByLabel('Wikis on the map')).toHaveAttribute('aria-invalid', 'true')
    await expect(operator.getByLabel('Wikis on the map')).toHaveValue('slow-boat\nmissing')
    await operator.getByLabel('Wikis on the map').fill('slow-boat')
    await operator.getByRole('button', { name: 'Save' }).click()
    await expect(operator.getByText('The front page is updated.')).toBeVisible()
    await visitor.goto(app.url)
    await visitor.getByRole('link', { name: 'slow-boat' }).click()
    await expect(visitor.getByRole('banner').getByRole('link', { name: 'slow-boat' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('choosing a license for the content', async ({ app, person, page: visitor }) => {
  const page = await person('ada')
  await page.goto(`${app.url}/-/create`)
  await page.getByLabel('Name', { exact: true }).fill('Licensed')
  await page.getByLabel('Address', { exact: true }).fill('licensed')
  await page.getByLabel('License of the content').selectOption('CC BY 4.0')
  await page.getByRole('button', { name: 'Create wiki' }).click()
  await page.waitForURL(`${app.wiki('licensed')}/`)
  await expect(page.getByRole('main').getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/')
  await page.getByRole('banner').getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByLabel('License of the content')).toHaveValue('cc-by-4.0')
  await expect(page.getByText('applies to text written from then on')).toBeVisible()
  await page.getByLabel('License of the content').selectOption('All rights reserved')
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Settings saved.')).toBeVisible()
  await page.goto(`${app.wiki('licensed')}/-/edit/home`)
  await expect(page.getByText('you keep all rights to it')).toBeVisible()
  await visitor.goto(app.wiki('licensed'))
  await expect(visitor.getByText('License: CC BY 4.0')).toBeVisible()
  await app.write('ada', 'licensed', 'home', 'New words.')
  await visitor.reload()
  await expect(visitor.getByText('License: All rights reserved')).toBeVisible()
  await expect(visitor.getByText('Text from other versions: CC BY 4.0')).toBeVisible()
})
