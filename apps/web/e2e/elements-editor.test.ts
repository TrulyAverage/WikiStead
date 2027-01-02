import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Field } from '@wikistead/document'
import { type App, checkScreen, expect, type Page, test } from './app.ts'
import { mode, open, save, settings, text, toCode, toVisual } from './visual.ts'

const field = (name: string, label: string, kind: Field['kind'], more: Partial<Field> = {}): Field => ({ name, label, kind, start: '', help: '', required: false, ...more })
const FIELDS = [
  field('name', 'Name', 'text', { required: true, help: 'As in the story' }), field('age', 'Age', 'number'), field('side', 'Side', 'choice', { options: ['Hero', 'Villain'], start: 'Hero' }),
  field('color', 'Color', 'color'), field('width', 'Width', 'length'), field('alive', 'Still alive', 'toggle'), field('portrait', 'Portrait', 'image'), field('link', 'Page about them', 'link'),
]
const CODE = `::::box{title="[name]" color="[color]" width="[width]"}
Age [age], [side], alive: [alive]

::image{file="[portrait]"}

[More]([link])

[content]
::::
`

async function wiki(app: App, address: string, { files = false } = {}) {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'open' })
  const publish = async (name: string, more: { label?: string; about?: string; fields?: Field[]; code?: string; css?: string }) => {
    const { element } = await app.core.elements.edit(ada, id, name)
    await app.core.elements.publish(ada, id, name, { ...element, ...more, base: element.versionId, note: '' })
  }
  await app.core.elements.add(ada, id, { from: 'empty', label: 'Card' })
  await publish('card', { about: 'Facts about someone', fields: FIELDS, code: CODE, css: '.ws-own p { color: rgb(200 0 0) }' })
  await app.core.elements.add(ada, id, { from: 'empty', label: 'Badge' })
  await publish('badge', { fields: [field('word', 'Word', 'text')], code: '**[word]**\n' })
  await app.write('ada', address, 'tide', 'High at noon.', { title: 'Tide' })
  if (files) await app.core.files.upload(ada, id, { name: 'map.png', description: '', data: readFileSync(join(import.meta.dirname, '../../../examples/map.png')) } as never)
  return { ada, id, url: app.wiki(address), publish }
}
const held = (page: Page) => text(page).locator('.ws-held')
const KEY = 'ControlOrMeta'

test('a card is added, filled in and written into', async ({ app, person }) => {
  const { url } = await wiki(app, 'card-fill')
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'mara')
  await text(page).focus()
  await page.keyboard.type('/ca')
  const list = page.getByRole('listbox', { name: 'Add' })
  await expect(list.getByRole('group', { name: 'This wiki' }).getByRole('option')).toHaveText(['Card Facts about someone'])
  await checkScreen(page, 'list with own elements', ['scrollable-region-focusable'])
  await page.keyboard.press('Enter')
  await expect(held(page)).toHaveCount(1)

  // The cursor is in its content.
  await page.keyboard.type('- One')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Two')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/box')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Inside.')

  await settings(page).getByRole('button', { name: 'Card' }).click()
  await expect(settings(page).getByRole('heading', { name: 'Card' })).toBeVisible()
  await expect(settings(page).getByText('As in the story')).toBeVisible()
  await expect(settings(page).getByText('Name is not filled in.')).toBeVisible()
  await settings(page).getByLabel('Name', { exact: true }).fill('Mara "the Keeper" [age]')
  await settings(page).getByLabel('Age', { exact: true }).fill('x')
  await expect(settings(page).getByText('Age must be a number.')).toBeVisible()
  await settings(page).getByLabel('Age', { exact: true }).fill('41')
  await settings(page).getByText('Villain').click()
  await settings(page).getByTitle('Teal').click()
  await settings(page).getByLabel('Width', { exact: true }).fill('50')
  await settings(page).getByLabel('Still alive').check()
  await settings(page).getByLabel('Page about them').pressSequentially('tid')
  await expect(settings(page).locator('datalist option')).toHaveAttribute('value', 'tide')
  await settings(page).getByLabel('Page about them').fill('tide')
  await checkScreen(page, 'fields of a card')

  await expect(held(page)).toContainText('Age 41, Villain, alive: Yes')
  await expect(held(page).locator('.ws-title').first()).toHaveText('Mara "the Keeper" [age]')
  await expect.poll(() => held(page).locator('p').first().evaluate((element) => getComputedStyle(element).color)).toBe('rgb(200, 0, 0)')

  const code = await toCode(page)
  expect(code).toBe('::::card{name="Mara &quot;the Keeper&quot; [age]" age="41" side="Villain" color="teal" width="50%" alive="true" link="tide"}\n- One\n- Two\n\n:::box\nInside.\n:::\n::::')
  await toVisual(page)
  expect(await toCode(page)).toBe(code)
  await toVisual(page)
  await page.getByLabel('Title').fill('Mara')
  await save(page, url, 'mara')
  await expect(page.locator('.ws-own-card')).toContainText('Age 41, Villain, alive: Yes')
  await expect(page.locator('.ws-own-card .ws-box .ws-box')).toHaveText('Inside.')
  await expect(page.locator('.ws-own-card').getByRole('link', { name: 'More' })).toHaveAttribute('href', '/tide')
})

test('a card is moved, copied and removed with the keyboard', async ({ app, person }) => {
  const { url } = await wiki(app, 'card-keys')
  await app.write('ada', 'card-keys', 'mara', 'First.\n\n:::card{name="Mara"}\nKept.\n:::\n\n::badge{word="Hi"}', { title: 'Mara' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'mara')
  await held(page).locator('.ws-title').click()
  await expect(held(page).first()).toHaveClass(/ProseMirror-selectednode/)
  const names = () => text(page).evaluate((element) => [...element.children].map((child) => (child.classList.contains('ws-held') ? child.querySelector('.ws-title, strong')!.textContent : child.textContent)).filter(Boolean))
  await page.keyboard.press('Alt+Shift+ArrowUp')
  await expect.poll(names).toEqual(['Mara', 'First.', 'Hi'])
  await page.keyboard.press(`${KEY}+z`)
  await expect.poll(names).toEqual(['First.', 'Mara', 'Hi'])
  await page.keyboard.press(`${KEY}+c`)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press(`${KEY}+End`)
  await page.keyboard.press(`${KEY}+v`)
  await expect.poll(names).toEqual(['First.', 'Mara', 'Hi', 'Mara'])
  await page.keyboard.press('Delete')
  await expect.poll(names).toEqual(['First.', 'Mara', 'Hi'])
  // An element without content is one step for the arrow keys.
  await text(page).getByText('Kept.').click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowDown')
  await expect(held(page).nth(1)).toHaveClass(/ProseMirror-selectednode/)
  await settings(page).getByRole('button', { name: 'Duplicate' }).click()
  await expect.poll(names).toEqual(['First.', 'Mara', 'Hi', 'Hi'])
  // Nobody types into what the element shows.
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await text(page).getByText('Kept.').click()
  await page.keyboard.press('Home')
  await page.keyboard.type('Well ')
  expect(await toCode(page)).toBe('First.\n\n:::card{name="Mara"}\nWell Kept.\n:::\n\n::badge{word="Hi"}\n\n::badge{word="Hi"}')
})

test('an element that is gone stays on its page, and only there', async ({ app, person }) => {
  const { ada, id, url } = await wiki(app, 'card-gone')
  await app.write('ada', 'card-gone', 'mara', 'First.\n\n:::card{name="Mara"}\nKept.\n:::', { title: 'Mara' })
  await app.core.elements.remove(ada, id, 'card')
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'mara')
  await expect(held(page)).toContainText('This wiki has no element called "card".')
  await held(page).locator('.ws-title').click()
  await expect(settings(page)).toContainText('This wiki has no element called "card" any more.')
  await expect(page.getByRole('button', { name: 'This wiki has no element called "card".' })).toBeVisible()
  await checkScreen(page, 'editor with an element that is gone')
  await page.keyboard.press('Alt+Shift+ArrowUp')
  await page.keyboard.press(`${KEY}+c`)
  await save(page, url, 'mara')
  await expect(page.getByRole('note')).toContainText('Kept.')
  await open(page, url, 'mara')
  expect(await toCode(page)).toBe(':::card{name="Mara"}\nKept.\n:::\n\nFirst.')

  await open(page, url, 'other').catch(() => {})
  await toVisual(page)
  await text(page).focus()
  await page.keyboard.press(`${KEY}+v`)
  await expect(text(page)).toContainText('Kept.')
  await expect(page.getByText('This wiki has no element called "card". Only what was in it was pasted.')).toBeVisible()
  expect(await toCode(page)).toBe('Kept.')
})

test('the code editor completes names and shows hints', async ({ app, person }) => {
  const { url, publish } = await wiki(app, 'card-code')
  const page = await person('ada', { editor: 'code' })
  await page.goto(`${url}/-/enter?to=/-/edit/mara`)
  await expect(mode(page, 'Code')).toHaveAttribute('aria-pressed', 'true')
  await text(page).click()
  await page.keyboard.type(':::ca')
  const list = page.getByRole('listbox')
  // Right after the list opens, Enter still belongs to the text.
  const accept = async () => {
    await page.waitForTimeout(150)
    await page.keyboard.press('Enter')
  }
  await expect(list.getByRole('option').first()).toContainText('card')
  await accept()
  await page.keyboard.type('{si')
  await expect(list.getByRole('option').first()).toContainText('side')
  await accept()
  await page.keyboard.type('Vi')
  await expect(list.getByRole('option').first()).toContainText('Villain')
  await accept()
  await page.keyboard.press('End')
  await page.keyboard.type('}')
  await page.keyboard.press('Enter')
  await page.keyboard.type(':::')
  await page.keyboard.press('Enter')
  await page.keyboard.type('End.')
  await expect(page.getByRole('button', { name: 'Line 1: Name is not filled in.' })).toBeVisible()
  await expect(page.getByText('One thing to check. You can save anyway.')).toBeVisible()

  // Someone else changes the element meanwhile.
  await publish('card', { fields: [field('title', 'Title', 'text')], code: '[title]\n' })
  await toVisual(page)
  await expect(held(page)).toContainText('Villain')
  await page.getByLabel('Title').fill('Mara')
  await save(page, url, 'mara')
  await expect(page.locator('.ws-page')).toContainText('End.')
})

test('the menus list own elements with what they are for', async ({ app, person }) => {
  const { url } = await wiki(app, 'card-menu')
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'mara')
  await text(page).click()
  const choose = async (name: RegExp) => {
    await page.locator('summary', { hasText: 'Add' }).click()
    await page.getByRole('list', { name: 'This wiki' }).getByRole('button', { name }).click()
  }
  await choose(/^Card Facts about someone$/)
  await expect(held(page)).toHaveCount(1)
  await toCode(page)
  await page.keyboard.press(`${KEY}+End`)
  await choose(/^Badge$/)
  await expect(text(page)).toContainText('::badge{word=""}')
  await toVisual(page)
  await expect(held(page)).toHaveCount(2)
  await expect(held(page).nth(1)).toContainText('Badge shows nothing yet. Fill in its fields.')
})

test('fifty cards do not slow down typing', async ({ app, person }) => {
  const { url } = await wiki(app, 'card-many')
  await app.write('ada', 'card-many', 'all', Array.from({ length: 50 }, (_, index) => `:::card{name="Number ${index}" color="teal"}\nText ${index}.\n:::`).join('\n\n'), { title: 'All' })
  const page = await person('ada', { editor: 'visual' })
  await open(page, url, 'all')
  await expect(held(page)).toHaveCount(50)
  await text(page).getByText('Text 25.').click()
  await page.waitForTimeout(1000)
  const times = await page.evaluate(() => new Promise<number[]>((resolve) => {
    const times: number[] = []
    const next = () => {
      const start = performance.now()
      document.execCommand('insertText', false, 'x')
      void document.body.offsetHeight
      setTimeout(() => {
        times.push(performance.now() - start)
        if (times.length < 40) requestAnimationFrame(next)
        else resolve(times)
      })
    }
    next()
  }))
  await expect(text(page)).toContainText('x'.repeat(40))
  console.log(`slowest key: ${Math.max(...times).toFixed(1)} ms`)
  expect(Math.max(...times)).toBeLessThan(50)
})

test('only people who may read a wiki or edit one of its pages get its elements', async ({ app, person }) => {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Hidden', address: 'card-private', preset: 'private' })
  await app.core.elements.add(ada, id, { from: 'card', label: 'Card' })
  const write = async (name: string, rules: object) => {
    await app.core.pages.setAccess(ada, await app.write('ada', 'card-private', name, 'Text', { title: name }), {}, rules)
  }
  await write('shared', { view: 'user', edit: 'user' })
  await write('shown', { view: 'visitor' })
  const answers = async (page: Page) => {
    const found: Record<string, number> = {}
    for (const name of ['', 'shared', 'shown', 'nothing', '::']) {
      await page.goto(`${app.wiki('card-private')}/shown`)
      found[name] = await page.evaluate(async (name) => (await fetch(`/-/look-up/elements?page=${encodeURIComponent(name)}`)).status, name)
    }
    return found
  }
  const page = await person('bea')
  await page.goto(`${app.wiki('card-private')}/-/enter?to=/shown`)
  expect(await answers(page)).toEqual({ '': 403, shared: 200, shown: 403, nothing: 403, '::': 403 })
  await page.context().clearCookies()
  expect(await answers(page)).toEqual({ '': 401, shared: 401, shown: 401, nothing: 401, '::': 401 })
})
