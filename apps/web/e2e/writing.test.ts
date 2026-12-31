import { join } from 'node:path'
import { type App, checkScreen, ensureAccount, expect, press, signIn, startApp, test, type Page, type } from './app.ts'

const MAP = join(import.meta.dirname, '../../../examples/map.png')
const body = (page: Page) => page.locator('.ws-page')

/** Goes to the text box of the editor with the Tab key, once an editor has replaced the plain field. */
async function toText(page: Page): Promise<void> {
  const code = page.getByRole('group', { name: 'Editor' }).getByRole('button', { name: 'Code' })
  if (await code.getAttribute('aria-pressed') === 'false') await press(page, 'Code')
  await expect(page.getByRole('group', { name: 'Insert' })).toBeVisible()
  await press(page, 'Text', '')
}

/** From a new wiki to a page that was deleted and came back, with the keyboard only. */
async function walk(app: App, wiki: string, founder: Page, helper: Page): Promise<void> {
  await founder.goto(`${app.url}/-/create`)
  await type(founder, 'Name', 'Harrow Skerry')
  await press(founder, 'Create wiki')
  await founder.waitForURL(`${wiki}/`)
  await app.sql`insert into members (wiki_id, account_id, role) select w.id, a.id, 'member' from wikis w, accounts a where a.username = 'xavi'`

  await press(founder, 'Edit')
  await toText(founder)
  await founder.keyboard.press('ControlOrMeta+End')
  await founder.keyboard.insertText('\n\nWalk to [the pier](/guide:pier).')
  await press(founder, 'Save')
  await expect(body(founder)).toContainText('Walk to the pier (page does not exist yet).')

  await press(founder, 'the pier')
  await expect(founder.getByRole('heading', { level: 1 })).toBeVisible()
  await press(founder, 'Create this page')
  await expect(founder.getByLabel('Address')).toHaveValue('guide:pier')
  await type(founder, 'Title', 'The old pier')
  await expect(founder.getByRole('group', { name: 'Insert' })).toBeVisible()
  await press(founder, 'Image')
  const chosen = founder.waitForEvent('filechooser')
  await press(founder, 'File')
  await (await chosen).setFiles(MAP)
  await type(founder, 'Description', 'Map of the pier')
  await press(founder, 'Add image')
  await expect(founder.getByRole('textbox', { name: 'Text', exact: true })).toContainText('::image{file="map.png"')
  await toText(founder)
  await founder.keyboard.press('ControlOrMeta+Home')
  await founder.keyboard.insertText(':::infobox{title="Pier" color="teal"}\nBuilt in 1887.\n:::\n\nBoats leave at nine.\n\n')
  await founder.keyboard.press('ControlOrMeta+End')
  await founder.keyboard.insertText('\n\nThe lamp is red.')
  await press(founder, 'Save')
  await founder.waitForURL(`${wiki}/guide:pier`)
  await expect(founder.locator('.ws-infobox')).toContainText('Built in 1887.')
  await expect(founder.getByRole('img', { name: 'Map of the pier' })).toBeVisible()

  await founder.goto(wiki)
  await press(founder, 'the pier')
  await expect(founder.getByRole('heading', { level: 1, name: 'The old pier' })).toBeVisible()

  // Both open the page before either saves.
  await helper.goto(`${wiki}/-/enter?to=/guide:pier`)
  await Promise.all([founder, helper].map((page) => press(page, 'Edit')))
  await toText(helper)
  await helper.keyboard.press('ControlOrMeta+End')
  await helper.keyboard.type(' It blinks.')
  await toText(founder)
  await founder.keyboard.press('ControlOrMeta+Home')
  await founder.keyboard.insertText('Mind the gap.\n\n')
  await press(helper, 'Save')
  await expect(body(helper)).toContainText('The lamp is red. It blinks.')
  await press(founder, 'Save')
  await expect(founder.getByText('Saved together with changes by xavi.')).toBeVisible()
  await expect(body(founder)).toContainText(/Mind the gap\.[^]*The lamp is red\. It blinks\./)

  await press(founder, 'History')
  await press(founder, 'Compare', '')
  // The two newest versions are chosen already.
  await press(founder, 'Compare')
  await expect(founder.locator('ins', { hasText: 'Mind the gap.' })).toBeVisible()
  await founder.goBack()
  await press(founder, 'Version 1')
  await expect(founder.getByText('This is an old version')).toBeVisible()
  await type(founder, 'Reason', 'The lamp does not blink')
  await press(founder, 'Restore this version')
  await founder.waitForURL(`${wiki}/guide:pier`)
  await expect(body(founder)).not.toContainText('blinks')

  await press(founder, 'More')
  await press(founder, 'Rename')
  await type(founder, 'New address', 'guide:old-pier')
  await press(founder, 'Rename')
  await founder.waitForURL(`${wiki}/guide:old-pier`)
  await founder.goto(wiki)
  await press(founder, 'the pier')
  await founder.waitForURL(`${wiki}/guide:old-pier`)

  await press(founder, 'More')
  await press(founder, 'Delete')
  await type(founder, 'Reason', 'It fell into the sea')
  await press(founder, 'Delete page')
  await founder.waitForURL(`${wiki}/-/deleted`)
  expect((await helper.goto(`${wiki}/guide:old-pier`))!.status()).toBe(404)
  await press(founder, 'The old pier')
  await press(founder, 'Bring back')
  await founder.waitForURL(`${wiki}/guide:old-pier`)
  await expect(founder.getByRole('img', { name: 'Map of the pier' })).toBeVisible()
  await helper.goto(`${wiki}/guide:pier`)
  await expect(helper).toHaveURL(`${wiki}/guide:old-pier`)

  await helper.goto(`${wiki}/-/changes`)
  await expect(helper.getByRole('main').getByRole('listitem').filter({ hasText: 'The old pier' })).toHaveCount(7)
}

const SCREENS = [
  '/', '/guide:old-pier', '/nothing', '/-/edit', '/-/edit/guide:old-pier', '/-/history/guide:old-pier', '/-/history/guide:old-pier/1',
  '/-/compare/guide:old-pier?from=1&to=3', '/-/rename/guide:old-pier', '/-/delete/guide:old-pier', '/-/access/guide:old-pier', '/-/access',
  '/-/access?category=guide', '/-/pages', '/-/changes', '/-/deleted', '/-/files', '/-/files?deleted', '/-/files/view/map.png', '/-/upload', '/-/settings',
]

for (const single of [false, true]) {
  test(`from a new wiki to a restored page ${single ? 'on an installation with one wiki' : 'with many wikis'}`, async ({ browser }) => {
    test.slow()
    const app = await startApp({ SINGLE_WIKI: String(single) })
    const [founder, helper] = await Promise.all(['wanda', 'xavi'].map(async (name) => {
      const page = await (await browser.newContext()).newPage()
      await ensureAccount(app, name)
      await signIn(page, app, name)
      return page
    })) as [Page, Page]
    try {
      if (single) await app.operator('wanda')
      const wiki = single ? app.url : app.wiki('harrow-skerry')
      await walk(app, wiki, founder, helper)
      for (const path of SCREENS) {
        expect((await founder.goto(wiki + path))!.status(), path).toBe(path === '/nothing' ? 404 : 200)
        await checkScreen(founder, path)
      }
    } finally {
      await app.close()
    }
  })
}
