import { type App, checkScreen, expect, type Page, signIn, test } from './app.ts'

async function wiki(app: App, address: string): Promise<string> {
  await app.core.wikis.create(await app.actor('ada'), { name: 'Harrow Skerry', address, preset: 'members' })
  return app.wiki(address)
}
const text = (page: Page) => page.getByRole('textbox', { name: 'Text', exact: true })
const mode = (page: Page, name: 'Visual' | 'Code') => page.getByRole('group', { name: 'Editor' }).getByRole('button', { name })
/** Opens a page in the visual editor. */
async function open(page: Page, url: string, name: string): Promise<void> {
  await page.goto(`${url}/-/enter?to=${encodeURIComponent(`/-/edit/${name}`)}`)
  await expect(mode(page, 'Visual')).toHaveAttribute('aria-pressed', 'true')
}
async function toCode(page: Page): Promise<string> {
  await mode(page, 'Code').click()
  await expect(mode(page, 'Code')).toHaveAttribute('aria-pressed', 'true')
  await expect(text(page)).toBeVisible()
  // The code editor only draws what is on the screen, so the pages of these tests are short.
  return (await text(page).locator('.cm-line').allTextContents()).join('\n').trim()
}
async function toVisual(page: Page): Promise<void> {
  await mode(page, 'Visual').click()
  await expect(mode(page, 'Visual')).toHaveAttribute('aria-pressed', 'true')
}
async function save(page: Page, url: string, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(`${url}/${name}`)
}
const count = async (app: App, wiki: string, name: string) =>
  Number((await app.sql`select count(*) from revisions r join pages p on p.id = r.page_id join wikis w on w.id = p.wiki_id where w.address = ${wiki} and p.name = ${name}`)[0]!.count)
const read = async (app: App, wiki: string, name: string) =>
  (await app.sql`select c.document from revisions r join page_contents c on c.id = r.content_id join pages p on p.id = r.page_id join wikis w on w.id = p.wiki_id where w.address = ${wiki} and p.name = ${name} order by r.number desc limit 1`)[0]!.document

const EVERYTHING = `## Crossing

Walk to the *old* **pier** by [the road](/road), past \`lamp\`.:footnote[Lit at dusk.]

:::infobox{title="Boat" color="teal"}
Leaves at nine.
:::

::::columns
:::column{width="30%"}
Left side.
:::

:::column
> Right side.
:::
::::

::::tabs
:::tab{title="Summer"}
Every hour.
:::

:::tab{title="Winter"}
Twice a day.
:::
::::

:::collapsible{title="More"}
1. One
2. Two
   - Deep
:::

:::box{color="yellow"}
Only on wide screens.
:::

| Day | Boats |
| --- | --- |
| Monday | 9 |

::toc

::image{file="gone.png" alt="A chart"}

---

\`\`\`
const a = 1
\`\`\``

test('a page with every element keeps what nobody touched', async ({ app, person }) => {
  const url = await wiki(app, 'visual')
  await app.write('ada', 'visual', 'boats', EVERYTHING, { title: 'Boats' })
  const before = await read(app, 'visual', 'boats')
  const page = await person('ada', { editor: 'visual' })
  const errors: string[] = []
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await open(page, url, 'boats')

  await expect(text(page).locator('.ws-toc')).toContainText('Crossing')
  await expect(text(page).locator('.ws-note')).toHaveText('1')
  await expect(text(page).getByText('Image not found: gone.png')).toBeVisible()
  await expect(text(page).getByRole('link', { name: 'the road' })).toHaveClass(/ws-missing/)
  await expect(text(page).getByText('Every hour.')).toBeVisible()
  await expect(text(page).getByText('Twice a day.')).toBeHidden()
  await expect(text(page).getByText('Deep')).toBeVisible()
  await text(page).getByRole('button', { name: 'Winter' }).click()
  await expect(text(page).getByText('Twice a day.')).toBeVisible()
  await expect(text(page).getByText('Every hour.')).toBeHidden()
  await checkScreen(page, 'visual editor')
  await save(page, url, 'boats')
  expect(await count(app, 'visual', 'boats')).toBe(1)

  await open(page, url, 'boats')
  await text(page).getByText('Right side.').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' And more.')
  await save(page, url, 'boats')
  const after = await read(app, 'visual', 'boats')
  expect(JSON.stringify(after)).toBe(JSON.stringify(before).replace('Right side.', 'Right side. And more.'))
  expect(errors).toEqual([])
})

test('switching keeps the place and every step', async ({ app, person }) => {
  const url = await wiki(app, 'switch')
  const start = 'One.\n\n:::box\nTwo.\n:::\n\nThree.'
  await app.write('ada', 'switch', 'page', start, { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  await text(page).getByText('Two.').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Visual.')
  expect(await toCode(page)).toBe(start.replace('Two.', 'Two. Visual.'))
  await page.keyboard.press('End')
  await page.keyboard.type(' Code.')
  await toVisual(page)
  await expect(text(page).locator('.ws-box')).toHaveText('Two. Visual. Code.')
  await page.keyboard.press('Home')
  await page.keyboard.type('Here: ')
  await expect(text(page).locator('.ws-box')).toHaveText('Here: Two. Visual. Code.')
  for (let step = 0; step < 6; step++) await page.keyboard.press('ControlOrMeta+z')
  await expect(text(page).locator('.ws-box')).toHaveText('Two.')
  expect(await toCode(page)).toBe(start)

  // The choice is remembered, and a mistake keeps the code open.
  await page.reload()
  await expect(mode(page, 'Code')).toHaveAttribute('aria-pressed', 'true')
  await text(page).click()
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.insertText(':::box{color="nope"}\nx\n:::\n\n')
  await mode(page, 'Visual').click()
  await expect(page.getByText('Fix these places first, then switch.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Line 1:/ })).toBeVisible()
  await expect(mode(page, 'Code')).toHaveAttribute('aria-pressed', 'true')
})

test('unsaved work comes back in the editor that can show it', async ({ app, person }) => {
  const url = await wiki(app, 'keep')
  await app.write('ada', 'keep', 'page', 'Start.', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  page.on('dialog', (dialog) => void dialog.accept())
  await open(page, url, 'page')
  await text(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' A long evening.')
  await page.getByRole('banner').getByRole('link', { name: 'Members' }).click()
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible()
  await open(page, url, 'page')
  await page.getByRole('button', { name: 'Restore' }).click()
  await expect(text(page)).toContainText('Start. A long evening.')
  await page.keyboard.press('ControlOrMeta+z')

  // Earlier work with a mistake in it can only be shown as code.
  await toCode(page)
  await text(page).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(':::box\nNever closed.')
  await page.waitForTimeout(1200)
  await page.evaluate(() => localStorage.setItem('editor', 'visual'))
  await open(page, url, 'page')
  await page.getByRole('button', { name: 'Restore' }).first().click()
  await expect(mode(page, 'Code')).toHaveAttribute('aria-pressed', 'true')
  await expect(text(page)).toContainText('Never closed.')
  await expect(page.getByRole('button', { name: /^Line \d:/ })).toBeVisible()
})

test('a lost session and a conflict leave the visual page alone', async ({ app, person }) => {
  const url = await wiki(app, 'clash')
  await app.write('ada', 'clash', 'page', 'Noon.', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  await text(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' Mine.')
  await app.write('ada', 'clash', 'page', 'Noon. Theirs.', { title: 'Page' })

  const other = await page.context().newPage()
  await other.goto(url)
  await other.getByRole('button', { name: 'Sign out of all wikis' }).click()
  await expect(other.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('You are signed out.')).toBeVisible()
  await expect(text(page)).toContainText('Noon. Mine.')
  await signIn(other, app, 'ada')
  await other.goto(`${url}/-/enter`)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Someone else changed the same part' })).toBeVisible()
  await page.getByRole('radio', { name: 'Keep both' }).check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(mode(page, 'Visual')).toHaveAttribute('aria-pressed', 'true')
  await expect(text(page)).toContainText('Noon. Mine.')
  await expect(text(page)).toContainText('Noon. Theirs.')
  await save(page, url, 'page')
  await expect(page.locator('.ws-page p')).toHaveText(['Noon. Mine.', 'Noon. Theirs.'])
})

test('a page of 100,000 characters opens quickly', async ({ app, person }) => {
  const url = await wiki(app, 'large')
  await app.write('ada', 'large', 'page', Array.from({ length: 1000 }, (_, index) => `${index}. `.replace('.', ':') + 'Boats and tides. '.repeat(6).trim()).join('\n\n'), { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  const time = await page.evaluate(async () => {
    const pressed = (name: string) => [...document.querySelectorAll('button')].find((button) => button.textContent === name)!
    const until = async (done: () => boolean) => { while (!done()) await new Promise(requestAnimationFrame) }
    pressed('Code').click()
    await until(() => pressed('Code').getAttribute('aria-pressed') === 'true')
    const start = performance.now()
    pressed('Visual').click()
    await until(() => pressed('Visual').getAttribute('aria-pressed') === 'true')
    return performance.now() - start
  })
  expect(time).toBeLessThan(1000)
  await expect(text(page).locator('p')).not.toHaveCount(0)
})

test('writing with an input method', async ({ app, person }) => {
  const url = await wiki(app, 'ime')
  await app.write('ada', 'ime', 'page', 'Start\n\n| A | B |\n| --- | --- |\n| cell | b |\n\n- item\n-', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  const session = await page.context().newCDPSession(page)
  const compose = async () => {
    for (const part of ['m', 'み', 'みn', 'みな', 'みなt', 'みなと']) {
      await session.send('Input.imeSetComposition', { text: part, selectionStart: part.length, selectionEnd: part.length })
    }
    await session.send('Input.imeSetComposition', { text: '港', selectionStart: 1, selectionEnd: 1 })
    await session.send('Input.insertText', { text: '港' })
  }
  for (const place of [text(page).locator('p').first(), text(page).getByText('cell'), text(page).locator('li').last()]) {
    await place.click()
    await page.keyboard.press('End')
    await compose()
    await expect(place).toHaveText(/港$/)
  }
  expect(await toCode(page)).toBe('Start港\n\n| A     | B |\n| - | - |\n| cell港 | b |\n\n- item\n- 港'.replace('| A     | B |', '| A | B |'))
})

test('text with nothing around it, and elements without text', async ({ app, person }) => {
  const url = await wiki(app, 'edges')
  await app.write('ada', 'edges', 'page', '---\n\n:::box\nInside.\n:::', { title: 'Page' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'page')
  // Typing with an element selected must not replace it.
  await text(page).locator('hr').click()
  await page.keyboard.type('Below.')
  await text(page).getByText('Inside.').click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.type('Really ')
  await page.keyboard.press('ControlOrMeta+Enter')
  await page.keyboard.type('After.')
  expect(await toCode(page)).toBe('---\n\nBelow.\n\n:::box\nReally Inside.\n:::\n\nAfter.')
})
