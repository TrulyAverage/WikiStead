import type { Locator } from '@playwright/test'
import { checkScreen, expect, type Page, test } from './app.ts'
import { open, settings, text, toCode, wiki } from './visual.ts'

const PAGE = 'Start.\n\n:::box\nIn the box.\n:::\n\n::::columns\n:::column\nLeft.\n:::\n\n:::column\nRight.\n:::\n::::'
const MOVED = 'Start.\n\n:::::columns\n:::column\nLeft.\n:::\n\n::::column\nRight.\n\n:::box\nIn the box.\n:::\n::::\n:::::'
const said = (page: Page) => page.getByRole('status', { name: 'What moved' })
const handle = (page: Page) => page.locator('.ws-handle')

/** Takes an element by its handle and moves the pointer to a part of another. */
async function drag(page: Page, from: { element: Locator; x: number; y: number }, to: Locator, x: number, y: number): Promise<void> {
  await from.element.hover({ position: { x: from.x, y: from.y } })
  const grip = (await handle(page).boundingBox())!
  await page.mouse.move(grip.x + 10, grip.y + 10, { steps: 4 })
  await page.mouse.down()
  const target = (await to.boundingBox())!
  await page.mouse.move(target.x + target.width * x, target.y + target.height * y, { steps: 6 })
  await page.waitForTimeout(60)
}

test('dragging a box into a column and back', async ({ app, person }) => {
  const url = await wiki(app, 'drag')
  await app.write('ada', 'drag', 'page', PAGE, { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  const box = text(page).locator('.ws-box')
  await drag(page, { element: box, x: 60, y: 3 }, text(page).getByText('Right.'), 0.3, 0.9)
  await expect(page.locator('.ws-drop:not([hidden])')).toBeVisible()
  await expect(box).toHaveClass(/ProseMirror-selectednode/)
  await page.mouse.up()
  await expect(text(page).locator('.ws-column').nth(1).locator('.ws-box')).toHaveCount(1)
  await expect(said(page)).toHaveText('Box moved into Column, now 2 of 2')
  await checkScreen(page, 'moved box')
  await drag(page, { element: box, x: 60, y: 3 }, text(page).getByText('Start.'), 0.3, 0.9)
  await page.mouse.up()
  await expect(said(page)).toHaveText('Box moved out of Column')
  await page.keyboard.press('ControlOrMeta+z')
  expect(await toCode(page)).toBe(MOVED)
})

test('a drag that ends elsewhere changes nothing', async ({ app, person }) => {
  const url = await wiki(app, 'nodrag')
  await app.write('ada', 'nodrag', 'page', PAGE, { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  const box = { element: text(page).locator('.ws-box'), x: 60, y: 3 }
  await drag(page, box, page.getByRole('heading', { level: 1 }), 0.5, 0.5)
  await page.mouse.up()
  await drag(page, box, text(page).getByText('Right.'), 0.3, 0.9)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(page.locator('.ws-drop:not([hidden])')).toHaveCount(0)
  // A click only selects.
  await box.element.hover({ position: { x: 60, y: 3 } })
  await handle(page).click()
  await expect(settings(page).getByRole('heading', { name: 'Box' })).toBeVisible()
  expect(await toCode(page)).toBe(PAGE)
})

test('dragging tabs, and into a tab that is closed', async ({ app, person }) => {
  const url = await wiki(app, 'tabdrag')
  await app.write('ada', 'tabdrag', 'page', 'Loose.\n\n::::tabs\n:::tab{title="One"}\nFirst.\n:::\n\n:::tab{title="Two"}\nSecond.\n:::\n::::', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  const tab = (name: string) => text(page).getByRole('button', { name })
  await drag(page, { element: text(page).getByText('Loose.'), x: 10, y: 8 }, tab('Two'), 0.5, 0.5)
  await expect(tab('Two')).toHaveAttribute('aria-pressed', 'true')
  const second = (await text(page).getByText('Second.').boundingBox())!
  await page.mouse.move(second.x + 20, second.y + second.height - 2, { steps: 4 })
  await page.waitForTimeout(60)
  await page.mouse.up()
  await expect(text(page).locator('.ws-tab').nth(1)).toHaveText(/Second.Loose.$/)

  await tab('Two').click()
  await settings(page).getByRole('list', { name: 'Around the cursor' }).getByRole('button', { name: 'Tab', exact: true }).click()
  const grip = (await handle(page).boundingBox())!
  await page.mouse.move(grip.x + 10, grip.y + 10)
  await page.mouse.down()
  const first = (await tab('One').boundingBox())!
  await page.mouse.move(first.x + 4, first.y + first.height / 2, { steps: 5 })
  await page.waitForTimeout(60)
  await page.mouse.up()
  expect(await toCode(page)).toBe('::::tabs\n:::tab{title="Two"}\nSecond.\n\nLoose.\n:::\n\n:::tab{title="One"}\nFirst.\n:::\n::::')
})

test('moving with the keyboard', async ({ app, person }) => {
  const url = await wiki(app, 'movekeys')
  await app.write('ada', 'movekeys', 'page', PAGE, { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  await text(page).getByText('In the box.').click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(settings(page).getByRole('heading', { name: 'Box' })).toBeVisible()
  await page.keyboard.press('Alt+Shift+ArrowUp')
  await expect(said(page)).toHaveText('Box moved up, now 1 of 3')
  await page.keyboard.press('Alt+Shift+ArrowDown')
  await expect(said(page)).toHaveText('Box moved down, now 2 of 3')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Now ')
  await page.keyboard.press('Alt+Shift+ArrowDown')
  await expect(said(page)).toHaveText('Paragraph moved out of Box')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Delete')
  expect(await toCode(page)).toBe('Start.\n\n::::columns\n:::column\nLeft.\n:::\n\n:::column\nRight.\n:::\n::::')
})

test('rearranging a page by tapping', async ({ app, browser, person }) => {
  const url = await wiki(app, 'movetap')
  await app.write('ada', 'movetap', 'page', PAGE, { title: 'Page' })
  const signedIn = await person('ada', { editor: 'visual' })
  await signedIn.goto(`${url}/-/enter`)
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: await signedIn.context().storageState() })
  const page = await context.newPage()
  await open(page, url, 'page')
  await text(page).getByText('In the box.').tap()
  await page.getByRole('group', { name: 'Formatting' }).getByRole('button', { name: 'Settings' }).tap()
  await settings(page).getByRole('button', { name: 'Box' }).tap()
  await settings(page).getByRole('button', { name: 'Move up' }).tap()
  await expect(said(page)).toHaveText('Box moved up, now 1 of 3')
  await settings(page).getByRole('button', { name: 'Close' }).tap()
  await expect(handle(page)).toBeVisible()
  expect(await toCode(page)).toMatch(/^:::box/)
  await context.close()
})
