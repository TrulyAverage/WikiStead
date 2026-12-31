import { coreRegistry } from '@wikistead/document'
import { checkScreen, expect, test } from './app.ts'
import { mode, open, settings, text, toCode, toVisual, wiki } from './visual.ts'

test('styling a box without touching its text', async ({ app, person }) => {
  const url = await wiki(app, 'style')
  await app.write('ada', 'style', 'page', '::::columns\n:::column\nLeft.\n:::\n\n:::column\nRight.\n:::\n::::\n\n:::box\nFirst.\n:::\n\n:::box\nSecond.\n:::', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await page.setViewportSize({ width: 1280, height: 900 })
  await open(page, url, 'page')
  const panel = settings(page)
  await text(page).getByText('Second.').click()
  await expect(panel.getByRole('heading', { name: 'Box' })).toBeVisible()
  await panel.getByLabel('Title').click()
  await page.keyboard.type('Boat times')
  await panel.getByRole('radio', { name: 'Teal' }).check()
  await panel.getByRole('radio', { name: 'Thick' }).check({ force: true })
  await panel.getByLabel('Width', { exact: true }).fill('60')
  await checkScreen(page, 'settings of a box')
  const box = text(page).locator('.ws-box').last()
  await expect(box).toHaveClass(/ws-color-teal/)
  await expect(box.locator('.ws-title')).toHaveText('Boat times')

  // A title of ten letters is one step.
  await panel.getByLabel('Title').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' now')
  await text(page).getByText('Second.').click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(box.locator('.ws-title')).toHaveText('Boat times')

  await panel.getByRole('radio', { name: 'Other' }).check()
  await panel.getByLabel('Color code').fill('#fff2a0')
  await expect(panel.getByText('This color is hard to see as a line on the page.')).toBeVisible()
  await panel.getByLabel('Color code').fill('#fff')
  await expect(panel.getByText('Color must be one of')).toBeVisible()
  await panel.getByRole('radio', { name: 'None' }).last().focus()
  await panel.getByRole('radio', { name: 'Teal' }).check()

  await panel.getByRole('button', { name: 'Edit its code' }).click()
  await expect(mode(page, 'Code')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('End')
  await page.keyboard.insertText('HERE')
  await expect(text(page).locator('.cm-line').filter({ hasText: 'HERE' })).toHaveText(':::box{title="Boat times" color="teal" border="thick" width="60%"}HERE')
  await page.keyboard.press('ControlOrMeta+z')
  await toVisual(page)

  // The way out of a column to the columns.
  await text(page).getByText('Right.').click()
  await expect(panel.getByRole('heading', { name: 'Column' })).toBeVisible()
  await panel.getByRole('list', { name: 'Around the cursor' }).getByRole('button', { name: 'Columns' }).click()
  await expect(panel.getByRole('heading', { name: 'Columns' })).toBeVisible()
  await panel.getByRole('button', { name: 'Add column' }).click()
  await page.keyboard.type('Third.')
  await expect(text(page).locator('.ws-column')).toHaveText(['Left.', 'Right.', 'Third.'])
})

test('a title that has to be there', async ({ app, person }) => {
  const url = await wiki(app, 'title')
  await app.write('ada', 'title', 'page', '::::tabs\n:::tab{title="Summer"}\nEvery hour.\n:::\n\n:::tab{title="Winter"}\nTwice.\n:::\n::::', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  await text(page).getByText('Every hour.').click()
  await settings(page).getByLabel('Title').fill('')
  await expect(settings(page).getByText('Title is required.')).toBeVisible()
  await expect(text(page).getByRole('button', { name: 'Summer' })).toBeVisible()
  await settings(page).getByRole('button', { name: 'Move down' }).click()
  expect(await toCode(page)).toBe('::::tabs\n:::tab{title="Winter"}\nTwice.\n:::\n\n:::tab{title="Summer"}\nEvery hour.\n:::\n::::')
})

test('every setting of every element has a control', async ({ app, person }) => {
  const url = await wiki(app, 'controls')
  const style = '\nHere.\n:::'
  const pages: Record<string, string> = {
    heading: '## Here.', list: '- Here.', code: '```\nHere.\n```', box: `:::box${style}`, infobox: `:::infobox${style}`, collapsible: `:::collapsible{title="T"}${style}`,
    columns: `::::columns\n:::column${style}\n::::`, column: `::::columns\n:::column${style}\n::::`, tabs: `::::tabs\n:::tab{title="T"}${style}\n::::`, tab: `::::tabs\n:::tab{title="T"}${style}\n::::`,
    tableCell: '| Here. |\n| --- |', image: '::image{file="Here."}', gallery: ':::gallery\n::image{file="Here."}\n:::', toc: '## Here.\n\n::toc',
  }
  expect(Object.keys(pages).sort()).toEqual(coreRegistry.all().filter((element) => Object.keys(element.settings).length > 0).map(({ type }) => type).sort())
  const page = await person('ada', { editor: 'visual' })
  for (const [type, markup] of Object.entries(pages)) {
    await app.write('ada', 'controls', type.toLowerCase(), markup)
    await open(page, url, type.toLowerCase())
    await (type === 'toc' ? text(page).locator('.ws-toc') : text(page).getByText('Here.').first()).click()
    const { label, settings: declared } = coreRegistry.get(type)!
    if (!await settings(page).getByRole('heading', { name: label, exact: true }).isVisible()) await settings(page).getByRole('list', { name: 'Around the cursor' }).getByRole('button', { name: label, exact: true }).click()
    await expect(settings(page).getByRole('heading', { name: label, exact: true })).toBeVisible()
    for (const declaration of Object.values(declared)) {
      const name = declaration.label
      // Alignment belongs to a whole column.
      if (type === 'tableCell') {
        await expect(settings(page).getByLabel('Alignment of the column')).toBeVisible()
        continue
      }
      const roles = { text: 'textbox', number: 'spinbutton', toggle: 'checkbox', color: 'group', length: 'textbox', image: 'group' } as const
      const role = declaration.kind === 'choice' ? 'group' : roles[declaration.kind]
      await expect(settings(page).getByRole(role, { name, exact: true }), `${type}: ${name}`).toBeVisible()
    }
  }
  await checkScreen(page, 'settings of a table of contents')
})

test('settings on a phone', async ({ app, browser, person }) => {
  const url = await wiki(app, 'phone')
  await app.write('ada', 'phone', 'page', `${'Above.\n\n'.repeat(20)}:::box{phone="hide"}\nOnly on wide screens.\n:::\n\n${'Below.\n\n'.repeat(20)}`, { title: 'Page' })
  const signedIn = await person('ada', { editor: 'visual' })
  await signedIn.goto(`${url}/-/enter`)
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: await signedIn.context().storageState() })
  const page = await context.newPage()
  await open(page, url, 'page')
  const inside = text(page).getByText('Only on wide screens.')
  await inside.tap()
  await expect(settings(page)).toBeHidden()
  await page.getByRole('button', { name: 'Settings' }).tap()
  await expect(settings(page)).toBeVisible()
  await expect(settings(page).getByRole('radio', { name: 'Hide' })).toBeChecked()
  const box = (await inside.boundingBox())!
  expect(box.y + box.height).toBeLessThan((await settings(page).boundingBox())!.y)
  await settings(page).getByRole('radio', { name: 'Stack' }).check({ force: true })
  await expect(text(page).locator('.ws-phone-hide')).toHaveCount(0)
  await settings(page).getByRole('radio', { name: 'Stack' }).press('Escape')
  await expect(settings(page)).toBeHidden()
  await expect(text(page)).toBeFocused()
  await context.close()
})
