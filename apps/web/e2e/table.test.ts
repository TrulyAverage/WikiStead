import { checkScreen, expect, test } from './app.ts'
import { open, save, settings, text, toCode, toVisual, wiki } from './visual.ts'

test('a table filled and changed with the keyboard', async ({ app, person }) => {
  const url = await wiki(app, 'tables')
  await app.write('ada', 'tables', 'page', 'Times.', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  await text(page).focus()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/table')
  await page.keyboard.press('Enter')
  const panel = settings(page)
  await expect(panel.getByText('Row 1 of 3, the header')).toBeVisible()
  await panel.getByRole('button', { name: 'Add column after' }).press('Enter')
  await panel.getByRole('button', { name: 'Add column after' }).press('Enter')
  await expect(panel.getByText('Column 3 of 4')).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  for (const [index, name] of ['Day', 'First', 'Last', 'Boat'].entries()) {
    if (index > 0) await page.keyboard.press('ArrowRight')
    await page.keyboard.type(name)
  }
  await expect(text(page).getByRole('columnheader')).toHaveText(['Day', 'First', 'Last', 'Boat'])
  for (const value of ['Ferry', 'Mail', 'None']) {
    await page.keyboard.press('Enter')
    await page.keyboard.type(value)
  }
  await expect(panel.getByText('Row 4 of 4')).toBeVisible()
  await page.keyboard.press('ArrowUp')
  await panel.getByLabel('Alignment of the column').selectOption('Right')
  await expect(text(page).locator('td.ws-cell-right')).toHaveCount(4)
  await checkScreen(page, 'table', ['empty-table-header'])
  await panel.getByRole('button', { name: 'Remove row' }).click()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.type('After.')
  const markup = '| Day | First | Last | Boat |\n| - | - | - | -: |\n| | | | Ferry |\n| | | | None |'
  expect((await toCode(page)).replace(/ +/g, ' ')).toBe(`Times.\n\n${markup}\n\nAfter.`)
  await toVisual(page)
  await save(page, url, 'page')
  await expect(page.locator('.ws-page tr')).toHaveText([/Day\s*First\s*Last\s*Boat/, 'Ferry', 'None'])
})
